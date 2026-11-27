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
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPrompt } from './codegolf/prompt.mjs';
import { BenchBreakdown } from './errors.mjs';
import { jarName, writeRhinoShim } from './rhino.mjs';
import { defaultReadAllow, isWithin, runProfile } from './sandbox.mjs';

const DEFAULT_ROOT = '/private/tmp/pi-here-bench';

// The tests, best sizes and published solutions, and the results of earlier runs.
const PRIVATE_FOLDERS = ['data/suites', 'results'].map((path) => fileURLToPath(new URL(`../${path}`, import.meta.url)));

// What is copied from models.json is listed, never what is left out: keys,
// headers (pi can run a command to fill them) and other addresses stay behind.
const PROVIDER_FIELDS = ['api', 'compat'];
const MODEL_FIELDS = ['id', 'name', 'reasoning', 'thinkingLevelMap', 'input', 'inputLimits', 'cost', 'promptCache',
  'contextWindow', 'maxTokens', 'samplingParams', 'samplingParamsByThinkingLevel', 'compat'];
// `packages` would load resources of its own; `defaultTools` would change the
// tools of the arms that do not list theirs.
const DROPPED_SETTINGS = ['packages', 'defaultTools'];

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
    value = JSON.parse(text.replace(/^﻿/, ''));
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

function runSettings(path) {
  const settings = readConfig(path, { optional: true });
  for (const key of DROPPED_SETTINGS) delete settings[key];
  return settings;
}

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

// The extension and skill folders of an arm, none of them inside or above what
// the run must not see. `runProfile` also keeps home and credentials out.
function armFolders({ extensions, skills }, privateFolders) {
  const folders = [...new Set([...extensions.map((path) => dirname(path)), ...skills])];
  // Also as spelled through the data volume, whose root is not `/`.
  const secrets = privateFolders.flatMap((path) => [path, join('/System/Volumes/Data', path)]);
  for (const folder of folders) {
    let real;
    try {
      real = realpathSync.native(folder);
    } catch (error) {
      throw fatal(`No se puede leer la carpeta ${folder} del brazo: ${error.code}`);
    }
    if (secrets.some((secret) => isWithin(secret, real) || isWithin(real, secret))) {
      throw fatal(`La carpeta ${folder} del brazo dejaría a la corrida ver los tests, los resultados u otras corridas`);
    }
  }
  return folders;
}

// Cleaning runs outside the run's sandbox on files an untrusted model shaped
// (and may still be changing): this profile keeps every write inside `HOLDER`,
// whatever links it meets.
const CLEANUP_PROFILE = '(version 1)(allow default)(deny file-write* (require-not (subpath (param "HOLDER"))))';
const CLEANUP_TIMEOUT_MS = 60000;

// Shell commands that undo the flags and access lists the run may have set,
// which stop `rm`. Each may block undoing the other, hence the repeat.
const unlock = (chmod) => `/usr/bin/chflags -h nouchg,nouappnd "$@"; ${chmod} -N "$@"; /usr/bin/chflags -h nouchg,nouappnd "$@"`;
// `chmod -h` (the link, not its target) is for links alone: on a named pipe it
// waits forever for the other end.
// For a folder, also the access lists of what is in it, by name: one of them can
// deny even `stat`, and then `find` would not know the entry is there.
const UNLOCK_FOLDER = `${unlock('/bin/chmod')}; /bin/chmod u+rwx "$1"; for f in "$1"/* "$1"/.[!.]* "$1"/..?*; do /bin/chmod -N "$f"; done`;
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
  const runs = openRoot(root);
  const allowed = armFolders(arm, [...PRIVATE_FOLDERS, runs]);

  const holder = mkdtempSync(join(runs, 'run-'));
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
