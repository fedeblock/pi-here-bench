// The disposable environment of one run. The model working in it is untrusted
// and has a shell: it gets copies of the little pi needs, only the prompt of the
// task, and an environment built here from nothing. The files under `~/.pi` are
// only read.
//
//   <root>/run-XXXXXX/    only the bench writes here
//     profile.sb
//     run/                `RunEnv.dir`, all the run can write
//       work/ agent/ sessions/ tmp/ home/ bin/
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { buildPrompt } from './codegolf/prompt.mjs';
import { BenchBreakdown } from './errors.mjs';
import { jarName, writeRhinoShim } from './rhino.mjs';
import { defaultReadAllow, isWithin, runProfile } from './sandbox.mjs';

const DEFAULT_ROOT = '/private/tmp/pi-here-bench';

// What is copied from models.json is listed, never what is left out: keys,
// headers (pi can run a command to fill them) and other addresses stay behind.
const PROVIDER_FIELDS = ['api', 'compat'];
const MODEL_FIELDS = ['id', 'name', 'reasoning', 'thinkingLevelMap', 'input', 'inputLimits', 'cost', 'promptCache',
  'contextWindow', 'maxTokens', 'samplingParams', 'samplingParamsByThinkingLevel', 'compat'];
// The same for settings.json: other keys load resources, run commands, change the
// tools or reach elsewhere. The model and thinking come as options.
const SETTINGS_KEYS = ['compaction', 'retry', 'httpIdleTimeoutMs'];
// Where the extensions and skills of an arm may be, under `~/.pi/agent`.
const RESOURCE_FOLDERS = ['npm', 'extensions', 'skills'];

const fatal = (message) => new BenchBreakdown(message, { fatal: true });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const pick = (object, keys) => Object.fromEntries(keys.filter((key) => Object.hasOwn(object, key)).map((key) => [key, object[key]]));

function readConfig(path, { optional = false } = {}) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (error) {
    if (optional && error.code === 'ENOENT') return {};
    throw fatal(`No se puede leer ${path}: ${error.code}`);
  }
  let value;
  try {
    value = JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    // Without the parser's message: it quotes the file, which may hold keys.
  }
  if (!isObject(value)) throw fatal(`${path} no contiene un objeto JSON válido`);
  return value;
}

function runModels(path, { model, thinking }, contextWindow, proxyPort) {
  const id = /^ollama\/(.+)$/.exec(model)?.[1];
  if (!id) throw fatal(`El modelo del brazo debe ser "ollama/...", no \`${model}\``);
  const provider = readConfig(path).providers?.ollama;
  const original = provider?.models?.find?.((entry) => entry?.id === id);
  if (!original) throw fatal(`El modelo \`${id}\` no está en el proveedor \`ollama\` de ${path}`);
  const entry = { ...pick(original, MODEL_FIELDS), contextWindow };
  if (thinking === 'xhigh') entry.thinkingLevelMap = { ...entry.thinkingLevelMap, xhigh: 'xhigh' };
  const ollama = { ...pick(provider, PROVIDER_FIELDS), baseUrl: `http://127.0.0.1:${proxyPort}/v1`, apiKey: 'ollama', models: [entry] };
  return { providers: { ollama } };
}

const runSettings = (path) =>
  ({ ...pick(readConfig(path, { optional: true }), SETTINGS_KEYS), enableInstallTelemetry: false });

// `/private/tmp` is shared: another user could have made the folder first.
function openRoot(root) {
  if (!isAbsolute(root)) throw fatal(`La carpeta de corridas debe ser una ruta absoluta, no \`${root}\``);
  let stat;
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    stat = lstatSync(root);
  } catch (error) {
    throw fatal(`No se puede crear la carpeta de corridas ${root}: ${error.code}`);
  }
  if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o022) {
    throw fatal(`${root} debe ser una carpeta (no un enlace) propia y sin permiso de escritura para otros`);
  }
  return realpathSync.native(root);
}

// `defaultReadAllow` opens `npm` and `extensions` whole, and arms are checked
// against the three: none may be a link out of the agent folder.
function checkResourceFolders(agent) {
  for (const folder of RESOURCE_FOLDERS.map((name) => join(agent, name))) {
    if (!existsSync(folder)) continue;
    const real = realpathSync.native(folder);
    if (!isWithin(real, agent) || isWithin(agent, real)) {
      throw fatal(`${folder} es un enlace que sale de ~/.pi/agent o lo abarca: debe llevar a una carpeta dentro de él`);
    }
  }
}

// What the run reads besides the defaults for the extensions and skills of an
// arm. Their real paths must be inside the resource folders; no folder is opened
// for what it holds around them, which could be anything.
function armReads({ extensions, skills }, agent) {
  const folders = RESOURCE_FOLDERS.map((name) => join(agent, name));
  const ownSkills = folders.at(-1);
  const extra = [];
  for (const path of [...extensions, ...skills]) {
    let real;
    try {
      real = realpathSync.native(path);
    } catch (error) {
      throw fatal(`No se puede leer la extensión o skill ${path}: ${error.code}`);
    }
    // Strictly inside: a whole resource folder is not one resource.
    const folder = folders.find((candidate) => isWithin(real, candidate) && !isWithin(candidate, real));
    if (!folder) {
      throw fatal(`${path} no está dentro de ~/.pi/agent/{${RESOURCE_FOLDERS.join(',')}}: instálalo como paquete de pi (pi install)`);
    }
    // `npm` and `extensions` are among the defaults; of `skills`, only this one.
    if (folder === ownSkills) extra.push(real);
  }
  return [...new Set(extra)];
}

// Cleaning runs outside the run's sandbox on files an untrusted model shaped
// (and may still be changing): this profile keeps every write inside `HOLDER`,
// whatever links it meets.
const CLEANUP_PROFILE = '(version 1)(allow default)(deny file-write* (require-not (subpath (param "HOLDER"))))';
const CLEANUP_TIMEOUT_MS = 60000;

// Shell commands that undo the flags and access lists the run may have set,
// which stop `rm`. Each may block undoing the other, hence the repeat.
const unlock = (chmod) => `/usr/bin/chflags -h nouchg,nouappnd "$@"; ${chmod} -N "$@"; /usr/bin/chflags -h nouchg,nouappnd "$@"`;
// Clears the flags of a path without `stat` and without following a link, which
// `chflags` cannot do: setattrlist(2) (221) of ATTR_CMN_FLAGS, FSOPT_NOFOLLOW.
const CLEAR_FLAGS = `/usr/bin/perl -e 'my $want = pack("SSLLLLL", 5, 0, 0x40000, 0, 0, 0, 0); my $none = pack("L", 0); `
  + `syscall(221, $ARGV[0], $want, $none, 4, 1)'`;
// For a folder, also what is in it, by name: an access list can deny even `stat`,
// and then `find` would not enter a folder nor `chflags` clear the flags. Links are
// left to their own pass, which does not follow them. (A hidden one is followed
// here: the cleanup profile stops any change outside.)
const UNLOCK_FOLDER = `${unlock('/bin/chmod')}; /bin/chmod u+rwx "$1"; for f in "$1"/* "$1"/.[!.]* "$1"/..?*; do `
  + `${CLEAR_FLAGS} "$f"; [ -L "$f" ] || /bin/chmod -N "$f"; done`;
// `chmod -h` (the link, not its target) is for links alone: on a named pipe it
// waits forever for the other end.
const UNLOCK_LINKS = unlock('/bin/chmod -h');
const UNLOCK_FILES = unlock('/bin/chmod');

function remove(holder) {
  const gone = () => !lstatSync(holder, { throwIfNoEntry: false });
  const clean = (...argv) => spawnSync('/usr/bin/sandbox-exec', ['-D', `HOLDER=${holder}`, '-p', CLEANUP_PROFILE, ...argv],
    { stdio: 'ignore', timeout: CLEANUP_TIMEOUT_MS, killSignal: 'SIGKILL' });
  const unlockAll = (script, end, ...which) => clean('/usr/bin/find', holder, ...which, '-execdir', '/bin/sh', '-c', script, 'sh', '{}', end);
  if (gone()) return;
  clean('/bin/rm', '-rf', holder);
  if (gone()) return;
  // `find` handles a folder before entering it (one at a time: `;`), so folders
  // locked one inside another open in turn. It does not follow links.
  unlockAll(UNLOCK_FOLDER, ';', '-type', 'd');
  unlockAll(UNLOCK_LINKS, '+', '-type', 'l');
  unlockAll(UNLOCK_FILES, '+', '!', '-type', 'd', '!', '-type', 'l');
  clean('/bin/rm', '-rf', holder);
  if (!gone()) throw new BenchBreakdown(`No se pudo borrar la carpeta de la corrida ${holder}`);
}

// Only `task`'s prompt reaches the run: its tests and best size stay outside.
export function prepareRun({ arm, task, contextWindow, proxyPort, home, jarDir, root = DEFAULT_ROOT }) {
  if (!Number.isInteger(contextWindow) || contextWindow <= 0) {
    throw fatal(`Contexto efectivo no válido: ${JSON.stringify(contextWindow)}`);
  }
  const original = join(home, '.pi', 'agent');
  const models = runModels(join(original, 'models.json'), arm, contextWindow, proxyPort);
  const settings = runSettings(join(original, 'settings.json'));
  let tools; // pi, rg and fd
  try {
    tools = realpathSync(join(original, 'bin'));
  } catch (error) {
    throw fatal(`No está la carpeta de herramientas de pi, ${join(original, 'bin')}: ${error.code}`);
  }
  const prompt = buildPrompt(task);
  checkResourceFolders(original);
  const allowed = armReads(arm, original);

  const holder = mkdtempSync(join(openRoot(root), 'run-'));
  try {
    chmodSync(holder, 0o700);
    const dir = join(holder, 'run');
    const [workDir, agentDir, sessionDir, tmpDir, homeDir, binDir] =
      ['work', 'agent', 'sessions', 'tmp', 'home', 'bin'].map((name) => join(dir, name));
    for (const path of [dir, workDir, agentDir, sessionDir, tmpDir, homeDir]) mkdirSync(path, { mode: 0o700 });

    writeFileSync(join(agentDir, 'models.json'), `${JSON.stringify(models, null, 2)}\n`);
    writeFileSync(join(agentDir, 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
    // So pi finds rg and fd there instead of trying to download them.
    symlinkSync(tools, join(agentDir, 'bin'));
    writeRhinoShim(binDir, task.rhino, join(jarDir, jarName(task.rhino)));

    const profilePath = join(holder, 'profile.sb');
    const readAllow = [...defaultReadAllow(home), ...allowed];
    writeFileSync(profilePath, runProfile({ home, runDir: dir, readAllow, port: proxyPort }));

    return {
      dir,
      workDir,
      agentDir,
      sessionDir,
      tmpDir,
      profilePath,
      prompt,
      // `--no-approve`: nothing found in the work folder is trusted.
      argv: ['sandbox-exec', '-f', profilePath, 'pi', ...arm.piArgs, '--mode', 'rpc', '--session-dir', sessionDir, '--no-approve'],
      env: {
        // `tools` before Node's folder, so no other `pi` installed there wins.
        PATH: [binDir, tools, dirname(realpathSync(process.execPath)), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
        // Not the user's: git and others fail on what they may not read there.
        HOME: homeDir,
        TMPDIR: tmpDir,
        LANG: 'en_US.UTF-8',
        PI_CODING_AGENT_DIR: agentDir,
        PI_OFFLINE: '1',
        PI_TELEMETRY: '0',
      },
      destroy: () => remove(holder),
    };
  } catch (error) {
    remove(holder);
    throw error;
  }
}
