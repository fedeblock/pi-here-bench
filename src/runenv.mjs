// The disposable environment of one run. The model working in it is untrusted
// and has a shell: it gets copies of the little pi needs, only the prompt of the
// task, and an environment built here from nothing. The files under `~/.pi` are
// only read.
//
//   <root>/run-XXXXXX/    only the bench writes here
//     profile.sb
//     run/                `RunEnv.dir`, all the run can write
//       work/ agent/ sessions/ tmp/ home/ bin/
import { randomBytes, randomUUID } from 'node:crypto';
import {
  chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync,
  symlinkSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { commandLimitSource } from './command-limit.mjs';
import { BenchBreakdown } from './errors.mjs';
import { remoteModel, remoteModels } from './providers.mjs';
import { jarName, writeRhinoShim } from './rhino.mjs';
import { defaultReadAllow, isWithin, runProfile } from './sandbox.mjs';
import { getSuite } from './suites.mjs';
import { RUN_TOKEN_VAR } from './sweep.mjs';

export const DEFAULT_ROOT = '/private/tmp/pi-here-bench';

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

function runModels(path, { model, thinking }, contextWindow, proxyPort, proxyToken) {
  const remote = remoteModel(model);
  if (remote) return remoteModels(remote, contextWindow, proxyPort, proxyToken);
  const id = /^ollama\/(.+)$/.exec(model)?.[1];
  if (!id) throw fatal(`El modelo de la rama debe ser "ollama/...", no \`${model}\``);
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
  if (!isAbsolute(root)) throw fatal(`La carpeta de ejecuciones debe ser una ruta absoluta, no \`${root}\``);
  let stat;
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    stat = lstatSync(root);
  } catch (error) {
    throw fatal(`No se puede crear la carpeta de ejecuciones ${root}: ${error.code}`);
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

// Removing what a run left happens in this process alone: nothing the run wrote,
// names included, reaches a program. Node has no `*at` calls, so every folder is
// moved to the top of the holder before looking into it: there the run's
// profile, which goes by the path a file has now, lets nothing be changed, and
// no path grows past PATH_MAX however deep the tree was.
// Returns what could not be removed, the first cause first.
function emptyOut(holder, device) {
  const failures = [];
  const attempt = (path, action) => {
    try {
      action();
    } catch (error) {
      if (error.code !== 'ENOENT') failures.push(`${JSON.stringify(path)} (${error.code ?? error.message})`);
    }
  };
  const aside = (path) => {
    const to = join(holder, randomUUID());
    renameSync(path, to);
    return to;
  };
  const pending = [holder];
  while (pending.length) {
    const folder = pending.pop();
    attempt(folder, () => {
      // Never out of the holder: no link on the way, no other volume.
      if (realpathSync.native(folder) !== folder || lstatSync(folder).dev !== device) throw new Error('fuera de la ejecución');
      for (const name of readdirSync(folder)) {
        const found = join(folder, name);
        attempt(found, () => {
          // At the top, first out of the run's reach and only then looked at.
          const path = folder === holder ? aside(found) : found;
          const stat = lstatSync(path);
          if (stat.dev !== device) throw new Error('en otro volumen');
          if (!stat.isDirectory()) return unlinkSync(path); // a link, never its target
          chmodSync(path, 0o700);
          pending.push(folder === holder ? path : aside(path));
        });
      }
      if (folder !== holder) rmdirSync(folder);
    });
  }
  return failures;
}

// `made` is the `lstat` of the holder when the bench created it. Call it once no
// process of the run is left: one still alive can put new things where it writes.
function remove(holder, made) {
  const top = lstatSync(holder, { throwIfNoEntry: false });
  if (!top) return;
  if (!top.isDirectory() || top.dev !== made.dev || top.ino !== made.ino) {
    throw new BenchBreakdown(`${holder} ya no es la carpeta que creó el banco: no se borra`);
  }
  const failures = emptyOut(holder, made.dev);
  try {
    rmdirSync(holder);
  } catch (error) {
    const cause = failures[0] ?? error.code;
    throw new BenchBreakdown(`No se pudo borrar la carpeta de la ejecución ${holder}; quedó ${cause}`);
  }
}

// Only `task`'s prompt reaches the run: its tests and best size stay outside.
export function prepareRun({
  arm, task, contextWindow, proxyPort, proxyToken, home, jarDir, root = DEFAULT_ROOT, suite = getSuite('codegolf-js'), suiteDir = null,
}) {
  if (!Number.isInteger(contextWindow) || contextWindow <= 0) {
    throw fatal(`Contexto efectivo no válido: ${JSON.stringify(contextWindow)}`);
  }
  const original = join(home, '.pi', 'agent');
  const models = runModels(join(original, 'models.json'), arm, contextWindow, proxyPort, proxyToken);
  const settings = runSettings(join(original, 'settings.json'));
  let tools; // pi, rg and fd
  let pi; // started by its path: nothing is looked up where the run can write
  try {
    tools = realpathSync(join(original, 'bin'));
    pi = realpathSync(join(tools, 'pi'));
  } catch (error) {
    throw fatal(`No está pi en ${join(original, 'bin')}: ${error.code}`);
  }
  const prompt = suite.buildPrompt(task, arm.prompt);
  checkResourceFolders(original);
  const allowed = armReads(arm, original);

  const holder = mkdtempSync(join(openRoot(root), 'run-'));
  const made = lstatSync(holder);
  try {
    chmodSync(holder, 0o700);
    const dir = join(holder, 'run');
    const [workDir, agentDir, sessionDir, tmpDir, homeDir, binDir] =
      ['work', 'agent', 'sessions', 'tmp', 'home', 'bin'].map((name) => join(dir, name));
    for (const path of [dir, workDir, agentDir, sessionDir, tmpDir, homeDir]) mkdirSync(path, { mode: 0o700 });

    writeFileSync(join(agentDir, 'models.json'), `${JSON.stringify(models, null, 2)}\n`);
    writeFileSync(join(agentDir, 'settings.json'), `${JSON.stringify(settings, null, 2)}\n`);
    const limit = [];
    if (arm.commandTimeoutSec) {
      const file = join(agentDir, 'command-limit.mjs');
      writeFileSync(file, commandLimitSource(arm.commandTimeoutSec));
      limit.push('-e', file);
    }
    // So pi finds rg and fd there instead of trying to download them.
    symlinkSync(tools, join(agentDir, 'bin'));
    if (suite.usesRhino) writeRhinoShim(binDir, task.rhino, join(jarDir, jarName(task.rhino)));
    suite.prepareWork(workDir, task, suiteDir);

    // Every program of the run inherits it: that is how its processes are found.
    const token = randomBytes(16).toString('hex');
    const profilePath = join(holder, 'profile.sb');
    const readAllow = [...defaultReadAllow(home), ...allowed, ...suite.readAllow(suiteDir)];
    writeFileSync(profilePath, runProfile({ home, runDir: dir, readAllow, port: proxyPort }));

    return {
      dir,
      workDir,
      agentDir,
      sessionDir,
      tmpDir,
      profilePath,
      prompt,
      solutionFile: suite.solutionFile(task),
      // `--no-approve`: nothing found in the work folder is trusted.
      argv: ['/usr/bin/sandbox-exec', '-f', profilePath, pi, ...arm.piArgs, ...limit, '--mode', 'rpc', '--session-dir', sessionDir, '--no-approve'],
      env: {
        // For the programs inside: `rhino` first, then rg, fd and Node.
        PATH: [binDir, tools, dirname(realpathSync(process.execPath)), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
        // Not the user's: git and others fail on what they may not read there.
        HOME: homeDir,
        TMPDIR: tmpDir,
        LANG: 'en_US.UTF-8',
        PI_CODING_AGENT_DIR: agentDir,
        PI_OFFLINE: '1',
        PI_TELEMETRY: '0',
        [RUN_TOKEN_VAR]: token,
      },
      token,
      destroy: () => remove(holder, made),
    };
  } catch (error) {
    remove(holder, made);
    throw error;
  }
}
