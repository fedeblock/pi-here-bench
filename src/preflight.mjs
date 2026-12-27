// Everything checked once before an experiment runs, and the manifest published
// with its results. All that can refuse does so before the model is loaded.
//
// The manifest is published: no home paths, user or host names or secrets. Its
// fingerprint decides whether results may be resumed, so nothing in it may
// change on an unchanged machine: no times, free memory, ports or temp paths.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { basename, delimiter, dirname, join, relative, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { resolveArms } from './arm.mjs';
import { BenchBreakdown } from './errors.mjs';
import { getSuite, suiteDirOf } from './suites.mjs';
import * as ollamaApi from './ollama.mjs';
import { apiKey as providerKey, REMOTE_CONTEXT, REMOTE_MAX_TOKENS, remoteModel, verifyModel } from './providers.mjs';
import { fetchJars as downloadJars, resolveJava, RHINO, rhinoArgv, verifiedJar } from './rhino.mjs';
import { prepareRun } from './runenv.mjs';

const CODE_ROOT = fileURLToPath(new URL('..', import.meta.url));
const SONGE_JOB = 'ai.souslabs.songe';
const GPU_SAMPLES = 5;
const GPU_INTERVAL_MS = 1000;
const GPU_BUSY_PERCENT = 20;
// `pi` 1.6.1 and 1.7.0, provider-composer.js: `maxTokens: definition.maxTokens ?? 16384`.
const PI_MAX_TOKENS = 16384;
// Finder and git rewrite these on their own: they would block resuming.
const IGNORED = new Set(['.DS_Store', '.git']);
const RESOURCE_FOLDERS = ['npm', 'extensions', 'skills'];
// By name only. Not `maxTokens` or `reserveTokens`, which are counts.
const SECRET_NAME = /api[-_]?key|secret|passw|credential|authorization|(auth|access|bearer)[-_]?token|(^|[-_])token$/i;
const HIDDEN = '<oculto>';

const fatal = (message) => new BenchBreakdown(message, { fatal: true });
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const sortKeys = (value) => {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]));
};

// Recorded for information only: the bench is identified by the content of
// its code (`bench.source`), so a commit of the same code, or of docs, does not
// stop a resume.
const INFORMATIONAL = ['commit', 'dirty'];

/** The part of the manifest that decides whether results may be mixed. */
export function identifying(manifest) {
  if (!isObject(manifest?.bench)) return manifest;
  const bench = Object.fromEntries(Object.entries(manifest.bench).filter(([key]) => !INFORMATIONAL.includes(key)));
  return { ...manifest, bench };
}

/** SHA-256 of the identifying part of the manifest, as JSON with its keys sorted. */
export const fingerprint = (manifest) => sha256(JSON.stringify(sortKeys(identifying(manifest))));

const runCommand = (command, args) => spawnSync(command, args, { encoding: 'utf8', timeout: 30 * 1000 });

// The output of a command that must work.
function output(run, command, args, what) {
  const result = run(command, args);
  if (result.status !== 0) {
    const why = result.error?.message ?? (result.stderr?.trim().slice(0, 300) || `código ${result.status}`);
    throw fatal(`${what}: \`${command}\` falló: ${why}`);
  }
  return result.stdout;
}

// Reports a failure of `action` as something that stops the experiment.
async function must(what, action) {
  try {
    return await action();
  } catch (error) {
    throw fatal(what ? `${what}: ${error.message}` : error.message);
  }
}

// ---- suites and tasks ----

export function loadSuites(experiment, root) {
  const tasks = {};
  const suites = experiment.suites.map(({ id, tasks: ids }) => {
    let suite;
    try {
      suite = getSuite(id);
    } catch (error) {
      throw fatal(error.message);
    }
    const dir = suiteDirOf(root, id);
    let hash;
    if (suite.kind === 'set') {
      // A set has no importer: its hash is the one of its files, now.
      try {
        hash = suite.hashSuite(dir);
      } catch (error) {
        throw fatal(`El set \`${id}\` no se puede leer: ${error.message}`);
      }
    } else {
      try {
        ({ hash } = JSON.parse(readFileSync(join(dir, 'suite.json'), 'utf8')));
      } catch {
        // reported below
      }
      if (typeof hash !== 'string' || !hash) {
        throw fatal(`La suite \`${id}\` no está importada: ejecuta \`node bin/pi-here-bench.mjs import ${suite.importName}\``);
      }
      // Recomputed: suite.json is only what the importer saw then.
      const now = suite.hashSuite(dir);
      if (now !== hash) {
        throw fatal(`La suite \`${id}\` cambió desde que se importó (hash ${now}, suite.json dice ${hash}): `
          + `vuelve a importarla con \`node bin/pi-here-bench.mjs import ${suite.importName}\``);
      }
    }
    tasks[id] = {};
    for (const task of ids) {
      try {
        tasks[id][task] = suite.loadTask(dir, task);
      } catch (error) {
        throw fatal(`Suite \`${id}\`, tarea ${task}: ${error.message}`);
      }
    }
    return { id, hash };
  });
  return { suites, tasks };
}

// ---- other users of the machine ----

function checkPiSessions(run) {
  const result = run('/usr/bin/pgrep', ['-x', 'pi']);
  if (result.status === 1) return;
  if (result.status !== 0) throw fatal(`No se pudo comprobar si hay sesiones de \`pi\`: pgrep terminó con ${result.status}`);
  const pids = result.stdout.trim().split('\n').join(', ');
  throw fatal(`Hay otra sesión de \`pi\` activa (pid ${pids}): ciérrala antes de correr el banco`);
}

// Songe trains and tunes models when the machine is idle. Only `status` is ever
// run: pausing is the user's decision.
function checkSonge(run, { home, env }) {
  const folders = [...(env.PATH ?? '').split(delimiter).filter(Boolean), join(home, '.local', 'bin')];
  const command = folders.map((folder) => join(folder, 'songe')).find((path) => existsSync(path));
  if (!command) {
    if (run('/bin/launchctl', ['list', SONGE_JOB]).status !== 0) return;
    throw fatal(`El trabajo ${SONGE_JOB} está cargado pero no se encuentra el comando \`songe\` para comprobar que está en pausa`);
  }
  const text = output(run, command, ['status'], 'No se pudo consultar `songe status`').replace(/\x1b\[[0-9;]*m/g, '');
  const now = /^now\s+(.*)$/m.exec(text)?.[1].trim();
  if (!now?.startsWith('Paused')) {
    throw fatal(`Songe está instalado y su aprendizaje no está en pausa (\`now\`: ${now ?? 'sin dato'}): `
      + 'ejecuta `songe pause` antes de correr el banco (y `songe resume` al terminar)');
  }
}

// The median, so that one spike (a window redrawn) does not fail it.
async function checkGpu(run, sleep) {
  const samples = [];
  for (let k = 0; k < GPU_SAMPLES; k++) {
    if (k) await sleep(GPU_INTERVAL_MS);
    const text = output(run, '/usr/sbin/ioreg', ['-r', '-d', '1', '-c', 'IOAccelerator'], 'No se pudo medir la GPU');
    const values = [...text.matchAll(/"Device Utilization %"\s*=\s*(\d+)/g)].map((match) => Number(match[1]));
    if (!values.length) throw fatal('No se pudo medir la GPU: ioreg no informa "Device Utilization %"');
    samples.push(Math.max(...values));
  }
  const median = samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];
  if (median >= GPU_BUSY_PERCENT) {
    throw fatal(`La GPU está ocupada (mediana ${median} % en ${GPU_SAMPLES} muestras) antes de cargar el modelo, `
      + 'y los tiempos saldrían falsos. Detén lo que la use (Songe: `songe pause`; otras peticiones a Ollama, '
      + 'otras aplicaciones con modelos, vídeo o juegos) y vuelve a intentarlo');
  }
}

// ---- the machine and the tools ----

function checkSandbox(run) {
  output(run, '/usr/bin/sandbox-exec', ['-p', '(version 1)(allow default)', '/usr/bin/true'], 'No funciona sandbox-exec');
}

async function checkJava(run, jarDir, fetchJars) {
  await must('', async () => {
    await fetchJars(jarDir);
    for (const version of Object.keys(RHINO)) verifiedJar(jarDir, version);
  });
  const { bin } = await must('', () => resolveJava());
  const result = run(bin, ['-version']);
  // Only the version line: the rest can quote options, with paths.
  const version = result.stderr?.split('\n').find((line) => line.includes('version "'));
  if (result.status !== 0 || !version) throw fatal('Java no responde a `-version`');
  return version.trim();
}

/** The pi version installed under `home`. */
export function piVersion(home = homedir()) {
  const path = join(home, '.pi', 'agent', 'install', 'current-version');
  let version;
  try {
    version = readFileSync(path, 'utf8').trim();
  } catch (error) {
    throw fatal(`No se puede leer la versión de pi en ${path}: ${error.code}`);
  }
  if (!version) throw fatal(`${path} no dice la versión de pi`);
  return version;
}

// The settings of the process that runs the model, a child of the server
// listening on `baseUrl`'s port: the allowed flags below, never the model, the
// port, the host or a path (those change between loads or name the user). Sorted, so
// that two loads of the same model give the same list. Null if none was found.
// By allowlist: the manifest is published, and an unknown flag could carry a
// secret. Only settings that change results or speed, with simple values.
const SERVER_FLAGS = new Set([
  '--ctx-size', '-c', '--batch-size', '-b', '--ubatch-size', '-ub', '--parallel', '-np', '--flash-attn', '-fa',
  '--context-shift', '--no-context-shift', '--keep', '--cache-type-k', '-ctk', '--cache-type-v', '-ctv',
  '--n-gpu-layers', '--gpu-layers', '-ngl', '--threads', '-t', '--threads-batch', '-tb',
  '--mmap', '--no-mmap', '--mlock', '--rope-scaling', '--rope-scale', '--rope-freq-base', '--rope-freq-scale',
  '--yarn-orig-ctx', '--yarn-ext-factor', '--yarn-attn-factor', '--yarn-beta-slow', '--yarn-beta-fast',
  '--chat-template', '--jinja', '--no-jinja', '--reasoning-format', '--reasoning-budget',
]);
// Numbers, on/off/auto and short identifiers: nothing with `/` or `=`.
const SIMPLE_VALUE = /^(-?\d+(\.\d+)?|[A-Za-z][A-Za-z0-9_.-]{0,31})$/;

function modelServer(run, baseUrl) {
  const port = new URL(baseUrl).port || '80';
  const listening = output(run, '/usr/sbin/lsof', ['-n', '-P', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'], 'No se pudo ver quién sirve Ollama')
    .split('\n').filter((line) => /^p\d+$/.test(line)).map((line) => Number(line.slice(1)));
  const rows = output(run, '/bin/ps', ['-axo', 'pid=,ppid=,command='], 'No se pudo leer la lista de procesos').split('\n')
    .map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)).filter(Boolean)
    .map(([, pid, ppid, command]) => ({ pid: Number(pid), ppid: Number(ppid), words: command.trim().split(/\s+/) }));
  const runners = rows.filter((row) => listening.includes(row.ppid)
    && (basename(row.words[0]) === 'llama-server' || (basename(row.words[0]) === 'ollama' && row.words[1] === 'runner')));
  if (!runners.length) return null;
  const flags = new Set();
  for (const { words } of runners) {
    for (let k = 1; k < words.length; k++) {
      const word = words[k];
      if (!/^--?[A-Za-z]/.test(word)) continue;
      const next = words[k + 1];
      const value = next !== undefined && !/^--?[A-Za-z]/.test(next) ? next : null;
      if (value !== null) k++;
      if (!SERVER_FLAGS.has(word) || (value !== null && !SIMPLE_VALUE.test(value))) continue;
      flags.add(value === null ? word : `${word} ${value}`);
    }
  }
  return [...flags].sort();
}

function machine(run) {
  const [chip, memory] = output(run, '/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string', 'hw.memsize'], 'No se pudo leer el equipo').split('\n');
  const system = output(run, '/usr/bin/sw_vers', [], 'No se pudo leer la versión de macOS');
  const field = (name) => new RegExp(`^${name}:\\s*(.*)$`, 'm').exec(system)?.[1];
  return { chip, memoryBytes: Number(memory), macOS: `${field('ProductVersion')} (${field('BuildVersion')})` };
}

// ---- what a run gets ----

// A run folder prepared and removed per arm: the same rules as a real run (the
// model in models.json, resources inside the pi folders), and the exact
// models.json and settings.json pi will read.
function rehearse(arms, { task, suite, suiteDir, home, jarDir, runsRoot }) {
  let files;
  for (const arm of arms) {
    // The context and the port are placeholders: neither is recorded.
    const runEnv = prepareRun({ arm, task, contextWindow: 1, proxyPort: 1, home, jarDir, root: runsRoot, suite, suiteDir });
    try {
      const read = (name) => JSON.parse(readFileSync(join(runEnv.agentDir, name), 'utf8'));
      files ??= { models: read('models.json'), settings: read('settings.json') };
    } finally {
      runEnv.destroy();
    }
  }
  const [name, config] = Object.entries(files.models.providers)[0];
  if (name !== 'ollama') return { piEntry: config.modelOverrides, piProvider: { name }, piSettings: files.settings };
  const { models: [entry], baseUrl, apiKey, ...provider } = config;
  const { contextWindow, ...piEntry } = entry;
  return { piEntry, piProvider: provider, piSettings: files.settings };
}

// ---- content hashes ----

// Names and contents of a file or of everything under a folder, in a fixed order.
// A link to a file counts as that file; other links count as where they point.
function hashTree(...paths) {
  const hash = createHash('sha256');
  const add = (kind, name, content) => hash.update(`${kind}\0${name}\0${content.length}\0`).update(content);
  const visit = (path, name) => {
    const stat = lstatSync(path);
    if (stat.isDirectory()) {
      for (const child of readdirSync(path).sort()) {
        if (!IGNORED.has(child)) visit(join(path, child), name ? `${name}/${child}` : child);
      }
    } else if (stat.isFile() || (stat.isSymbolicLink() && statSync(path, { throwIfNoEntry: false })?.isFile())) {
      add('f', name, readFileSync(path));
    } else if (stat.isSymbolicLink()) {
      add('l', name, Buffer.from(readlinkSync(path)));
    }
  };
  for (const path of paths) visit(path, '');
  return hash.digest('hex');
}

// What an extension is made of: the package that holds it (the outermost one in
// its resource folder), else its subfolder there, else the file alone.
function extensionUnit(path, folder) {
  let pack = null;
  for (let dir = dirname(path); dir !== folder && dir !== dirname(dir); dir = dirname(dir)) {
    if (existsSync(join(dir, 'package.json'))) pack = dir;
  }
  if (pack) {
    let info = {};
    try {
      const { name, version } = JSON.parse(readFileSync(join(pack, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
      info = { ...(name ? { package: name } : {}), ...(version ? { version } : {}) };
    } catch {
      // its content is hashed anyway
    }
    return { unit: pack, info };
  }
  const parts = relative(folder, path).split(sep);
  return { unit: parts.length > 1 ? join(folder, parts[0]) : path, info: {} };
}

function armEntries(arms, home) {
  const folders = RESOURCE_FOLDERS.map((name) => join(home, '.pi', 'agent', name))
    .filter((path) => existsSync(path))
    .map((path) => realpathSync.native(path));
  // `prepareRun` already refused anything outside these.
  const folderOf = (path) => folders.find((folder) => path.startsWith(`${folder}${sep}`));

  return arms.map((arm) => ({
    id: arm.id,
    preset: arm.presetName,
    thinking: arm.thinking,
    autoReply: arm.autoReply,
    tools: arm.tools,
    piArgs: arm.piArgs,
    extensions: arm.extensions.map((path) => {
      const { unit, info } = extensionUnit(path, folderOf(path));
      return { path, ...info, hash: hashTree(unit) };
    }),
    skills: arm.skills.map((path, k) => ({ name: arm.skillNames[k], path, hash: hashTree(path) })),
  }));
}

// What runs: the code and the exact dependencies. Not docs, scripts or experiments.
const CODE = ['src', 'bin', 'package-lock.json'];

function benchVersion(run, codeRoot) {
  const git = (...args) => output(run, '/usr/bin/git', ['--no-optional-locks', '-C', codeRoot, ...args], 'No se pudo leer el commit del banco').trim();
  return {
    // Information only (see `identifying`).
    commit: git('rev-parse', 'HEAD'),
    dirty: git('status', '--porcelain', '--', ...CODE) !== '',
    // Uncommitted changes included.
    source: hashTree(...CODE.map((name) => join(codeRoot, name))),
  };
}

// A rehearsal runs real pi against a fake Ollama on this machine, never the
// real one: the port of Ollama is refused, and so is any other machine.
const REHEARSAL = { upstream: 'Ollama falso en 127.0.0.1', skipped: ['otras sesiones de pi', 'Songe', 'GPU'] };

function rehearsalUpstream(baseUrl) {
  let url;
  try {
    url = new URL(baseUrl);
  } catch {
    throw fatal(`Un ensayo necesita la URL de un Ollama falso, no ${JSON.stringify(baseUrl)}`);
  }
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || !url.port || url.port === '11434') {
    throw fatal(`Un ensayo solo corre contra un Ollama falso en http://127.0.0.1:<puerto>, nunca el 11434: ${url.origin}`);
  }
  return url.origin;
}

// ---- publishing ----

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Rewrites every string of the manifest: home paths as `~`, the user and host
// names and the values of secret-looking options hidden.
function publishable(manifest, { home, identity }) {
  const real = (path) => (existsSync(path) ? realpathSync.native(path) : path);
  const agent = join(home, '.pi', 'agent');
  const prefixes = [[agent, '~/.pi/agent'], [home, '~']]
    .flatMap(([path, label]) => [path, real(path), join('/System/Volumes/Data', real(path))].map((spelling) => [spelling, label]))
    .sort(([a], [b]) => b.length - a.length);
  const short = identity.host.split('.')[0];
  // Very short names would rewrite ordinary words.
  const names = [[identity.host, '<equipo>'], [short, '<equipo>'], [identity.user, '<usuario>']]
    .filter(([name]) => name.length >= 4);

  const text = (value) => {
    let result = value;
    for (const [path, label] of prefixes) result = result.replaceAll(path, label);
    for (const [name, label] of names) result = result.replace(new RegExp(escaped(name), 'gi'), label);
    return result;
  };
  // `--x-key value` and `--x-key=value`.
  const list = (items) => items.map((item, k) => {
    if (typeof item !== 'string') return clean(item);
    const previous = items[k - 1];
    if (typeof previous === 'string' && previous.startsWith('--') && !previous.includes('=') && SECRET_NAME.test(previous)
      && !item.startsWith('--')) return HIDDEN;
    const joined = /^(--[^=]+)=/.exec(item);
    return joined && SECRET_NAME.test(joined[1]) ? `${joined[1]}=${HIDDEN}` : text(item);
  });
  const clean = (value) => {
    if (Array.isArray(value)) return list(value);
    if (typeof value === 'string') return text(value);
    if (!isObject(value)) return value;
    return Object.fromEntries(Object.entries(value)
      .map(([key, item]) => [text(key), SECRET_NAME.test(key) ? HIDDEN : clean(item)]));
  };
  return clean(manifest);
}

// ---- preflight ----

/**
 * Checks that `experiment` (already parsed) can run, loads its model and
 * describes everything that decides its results.
 *
 * Returns `{arms, tasks, contextWindow, manifest, fingerprint}`, with `tasks`
 * as `tasks[suiteId][taskId]`. `root` is the bench's folder, with `data/`.
 * The other options exist for the tests.
 */
export async function preflight(experiment, {
  root, env = process.env, home = homedir(), cwd = process.cwd(), baseUrl, runsRoot,
  run = runCommand, sleep = delay, ollama = ollamaApi, fetchJars = downloadJars,
  identity = { user: userInfo().username, host: hostname() }, codeRoot = CODE_ROOT, rehearsal = false, verify = verifyModel,
} = {}) {
  if (rehearsal) rehearsalUpstream(baseUrl);
  const jarDir = join(root, 'data', 'rhino');
  const model = experiment.fixed.model;
  const name = model.replace(/^ollama\//, '');
  const remote = remoteModel(model);
  if (remote && rehearsal) throw fatal('No hay ensayo para modelos de un proveedor comercial');

  const { suites, tasks } = loadSuites(experiment, root);
  const arms = await resolveArms(experiment, { env, home, cwd });
  // Neither the GPU nor Ollama take part in a remote run.
  if (!rehearsal && !remote) {
    checkPiSessions(run);
    checkSonge(run, { home, env });
  }
  checkSandbox(run);
  const usesRhino = experiment.suites.some(({ id }) => getSuite(id).usesRhino);
  const java = usesRhino ? await checkJava(run, jarDir, fetchJars) : null;
  const pi = piVersion(home);
  const task = Object.values(tasks[suites[0].id])[0];
  const given = rehearse(arms, {
    task, suite: getSuite(suites[0].id), suiteDir: suiteDirOf(root, suites[0].id), home, jarDir, runsRoot,
  });
  // Read before the model is loaded: a failure here must not cost the load.
  const described = {
    bench: benchVersion(run, codeRoot),
    machine: machine(run),
    arms: armEntries(arms, home),
  };

  if (remote) await verify(remote, providerKey(remote.provider, { env, root }));
  const settled = remote ? remoteSide(remote) : await localSide();
  return finish(settled);

  async function localSide() {
    const version = await must('Ollama no está disponible', () => ollama.ollamaVersion({ baseUrl }));
    const shown = await must(`El modelo \`${name}\` no está disponible en Ollama`, () => ollama.showModel(name, { baseUrl }));
    const alone = (others = []) => {
      if (others.length) throw fatal(ollamaApi.otherModelsMessage(others));
    };
    alone(await must('Ollama no está disponible', () => ollama.otherModels(name, { baseUrl })));
    if (!rehearsal) await checkGpu(run, sleep);
    const warmed = await must(`No se pudo cargar \`${name}\``, () => ollama.warm(name, { baseUrl }));
    // Again: one loaded meanwhile would have its runner's settings recorded below.
    alone(warmed.others);
    if (!warmed.digest) throw fatal(`Ollama no informa el digest de \`${name}\``);
    if (shown.digest && shown.digest !== warmed.digest) {
      throw fatal(`El digest de \`${name}\` cambió al cargarlo: algo está modificando el modelo`);
    }
    const server = modelServer(run, baseUrl ?? ollamaApi.DEFAULT_BASE_URL);
    if (server === null && !rehearsal) {
      throw fatal(`No se encontró el proceso del modelo (llama-server) bajo el servidor de Ollama: no se pueden anotar sus ajustes`);
    }

    return {
      contextWindow: warmed.contextLength,
      facts: {
        ollama: { version, server },
        model: {
          name: model,
          digest: warmed.digest,
          quantization: shown.quantization,
          // Ollama lists them in a different order each time.
          parameters: shown.parameters.split('\n').map((line) => line.trim().replace(/\s+/, ' ')).filter(Boolean).sort(),
          contextLength: warmed.contextLength,
          // What pi asks for per answer; it asks for less when less context is left.
          maxOutputTokens: given.piEntry.maxTokens === undefined
            ? { value: PI_MAX_TOKENS, source: 'valor por defecto de pi' }
            : { value: given.piEntry.maxTokens, source: 'models.json' },
          piEntry: given.piEntry,
          piProvider: given.piProvider,
        },
      },
    };
  }

  function finish({ contextWindow, facts }) {
    const manifest = publishable({
      experiment: {
        name: experiment.name,
        suites: experiment.suites,
        reps: experiment.reps,
        timeLimitSec: experiment.timeLimitSec,
        fixed: experiment.fixed,
        variable: experiment.variable,
        values: experiment.values,
        reference: experiment.reference,
      },
      bench: described.bench,
      pi: { version: pi },
      ...(facts.ollama ? { ollama: facts.ollama } : { api: facts.api }),
      node: { version: process.version },
      model: facts.model,
      piSettings: given.piSettings,
      suites,
      prompt: { version: getSuite(suites[0].id).promptVersion, ...(experiment.fixed.prompt ? { variant: experiment.fixed.prompt } : {}) },
      grader: usesRhino ? {
        harness: sha256(readFileSync(join(CODE_ROOT, 'src', 'codegolf', 'harness.js'))),
        java,
        rhino: Object.fromEntries(Object.entries(RHINO).map(([key, spec]) =>
          [key, { sha256: spec.sha256, argv: rhinoArgv(key, 'rhino.jar') }])),
      } : {},
      arms: described.arms,
      machine: described.machine,
      // Results of a rehearsal can never be taken for, or mixed with, real ones.
      ...(rehearsal ? { rehearsal: REHEARSAL } : {}),
    }, { home, identity });

    return { arms, tasks, contextWindow, manifest, fingerprint: fingerprint(manifest) };
  }

  // A provider only says that the model exists: its name stands for the digest.
  function remoteSide({ provider, id }) {
    return {
      contextWindow: REMOTE_CONTEXT,
      facts: {
        api: { provider },
        model: {
          name: model, digest: id, quantization: null, parameters: [], contextLength: REMOTE_CONTEXT,
          maxOutputTokens: { value: REMOTE_MAX_TOKENS, source: 'banco' }, piEntry: given.piEntry, piProvider: given.piProvider,
        },
      },
    };
  }
}
