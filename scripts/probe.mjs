#!/usr/bin/env node
// Phase 0 probe: the whole path (pi in the run sandbox, the proxy, Ollama) at
// once, for the first time.
//
//   A  pi in the sandbox: `bare`, then `superpowers`, write ./a.txt.
//   C  abort stops generation: the proxy goes idle and the runner stops working.
//
//   node scripts/probe.mjs [--upstream <url>] [--only A|C] [--model <name>]
//
// It LOADS THE MODEL (`warm`) in the Ollama at `--upstream` (by default the real
// one): run it only with the GPU free. Everything it sees goes under
// results/probe/<timestamp>/. Exit 0: no FAIL; 1: some FAIL; 130: interrupted.
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { resolveArms } from '../src/arm.mjs';
import { loadTask } from '../src/codegolf/import.mjs';
import { Interrupted } from '../src/errors.mjs';
import { DEFAULT_TASKS, parseExperiment } from '../src/experiment.mjs';
import { DEFAULT_BASE_URL, showModel, warm } from '../src/ollama.mjs';
import { startProxy } from '../src/proxy.mjs';
import { startRpc } from '../src/rpc.mjs';
import { prepareRun } from '../src/runenv.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const EXPERIMENT = join(ROOT, 'experiments', 'superpowers-contra-bare.json');
const SUITE_DIR = join(ROOT, 'data', 'suites', 'codegolf-js');
const JAR_DIR = join(ROOT, 'data', 'rhino');

const PROMPT_A = 'Write the text ok to ./a.txt and stop.';
const PROMPT_C = 'Count from 1 to 100000 in English words, one number per line, writing out every single number. Do not use any tools.';
const SETTLE_TIMEOUT_MS = 10 * 60 * 1000;
const COMMAND_TIMEOUT_MS = 30 * 1000;
const ABORT_AT_MS = 20 * 1000;
const BEFORE_SAMPLE_MS = 2000;
const GRACE_MS = 10 * 1000; // abort answers only once idle
const IDLE_WITHIN_MS = 10 * 1000;
const DROP_WITHIN_MS = 10 * 1000;
const BUSY_PERCENT = 20;
const DIALOGS = ['select', 'confirm', 'input', 'editor'];
// Commands run outside the sandbox get this environment, never the run's.
const SYSTEM_ENV = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ---- options ----

function options() {
  const { values } = parseArgs({
    options: { upstream: { type: 'string' }, only: { type: 'string' }, model: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help) {
    console.log('node scripts/probe.mjs [--upstream <url>] [--only A|C] [--model <name>]');
    process.exit(0);
  }
  if (values.only !== undefined && !['A', 'C'].includes(values.only)) throw new Error('--only debe ser A o C');
  const upstream = values.upstream ?? DEFAULT_BASE_URL;
  let parsed;
  try {
    parsed = new URL(upstream);
  } catch {
    throw new Error(`--upstream no es una URL: ${upstream}`);
  }
  return { upstream: parsed.origin, upstreamUrl: parsed, only: values.only, model: values.model };
}

// ---- output ----

let outDir;
const checks = [];

function say(line) {
  console.log(line);
  if (outDir) appendFileSync(join(outDir, 'probe.log'), `${line}\n`);
}

function verdict(id, result, evidence) {
  checks.push({ id, result, evidence });
  say(`[${result}] ${id}: ${evidence}`);
}

// ---- interruption ----

const interrupt = new AbortController();
const active = new Set(); // pi starts not yet torn down
let proxy = null;

function interruptible(promise) {
  if (interrupt.signal.aborted) return Promise.reject(new Interrupted('Interrumpido'));
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Interrupted('Interrumpido'));
    interrupt.signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => interrupt.signal.removeEventListener('abort', stop));
  });
}

const pause = (ms) => interruptible(sleep(ms));

// ---- processes outside the sandbox ----

// A Ctrl-C in the terminal reaches these helpers too: they ignore it (an
// ignored signal survives exec), and one killed anyway is an error, never an
// empty answer.
function run(file, args) {
  try {
    return execFileSync('/bin/sh', ['-c', 'trap "" INT TERM; exec "$0" "$@"', file, ...args],
      { env: SYSTEM_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    if (error.signal || typeof error.stdout !== 'string') throw new Error(`${basename(file)} no terminó bien (${error.signal ?? error.message})`);
    return error.stdout; // lsof exits 1 when part of it finds nothing
  }
}

// Processes whose working folder is `dir` or inside it. pi's bash children
// leave its process group, so this is how they are found.
function processesIn(dir) {
  const found = [];
  let pid = null;
  for (const line of run('/usr/sbin/lsof', ['-n', '-w', '-d', 'cwd', '-Fpn']).split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid !== process.pid) {
      const path = line.slice(1);
      if (path === dir || path.startsWith(`${dir}/`)) found.push(pid);
    }
  }
  return [...new Set(found)];
}

function table() {
  const rows = new Map();
  for (const line of run('/bin/ps', ['-axo', 'pid=,ppid=,time=,args=']).split('\n')) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (match) rows.set(Number(match[1]), { pid: Number(match[1]), ppid: Number(match[2]), cpu: cpuSeconds(match[3]), args: match[4] });
  }
  return rows;
}

// `ps` time: [[dd-]hh:]mm:ss.cc
function cpuSeconds(text) {
  const [days, rest] = text.includes('-') ? text.split('-') : ['0', text];
  return rest.split(':').reduce((total, part) => total * 60 + Number(part), 0) + Number(days) * 86400;
}

// ---- one pi start ----

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function startPi(label, arm, setup) {
  const dir = join(outDir, label);
  mkdirSync(dir, { recursive: true });
  proxy.setLog(join(dir, 'proxy.jsonl')); // outside the run folder: the run cannot write there
  const runEnv = prepareRun({ arm, task: setup.task, contextWindow: setup.contextWindow, proxyPort: proxy.port, home: setup.home, jarDir: JAR_DIR });
  const pi = { label, dir, runEnv, rpc: null, settled: deferred(), dialogs: [], torn: null };
  active.add(pi);
  writeFileSync(join(dir, 'argv.json'), `${JSON.stringify(runEnv.argv, null, 2)}\n`);
  pi.rpc = startRpc(runEnv.argv, { cwd: runEnv.workDir, env: runEnv.env });
  pi.rpc.onEvent((event) => {
    appendFileSync(join(dir, 'events.jsonl'), `${JSON.stringify(event)}\n`);
    if (event.type === 'extension_ui_request' && DIALOGS.includes(event.method)) {
      pi.dialogs.push({ method: event.method, title: event.title });
      pi.rpc.send({ type: 'extension_ui_response', id: event.id, cancelled: true });
    }
    if (event.type === 'agent_settled') pi.settled.resolve(event);
  });
  return pi;
}

async function request(pi, command, timeoutMs = COMMAND_TIMEOUT_MS) {
  const response = await interruptible(pi.rpc.request(command, { timeoutMs }));
  appendFileSync(join(pi.dir, 'events.jsonl'), `${JSON.stringify({ sent: command, response })}\n`);
  return response;
}

// Resolves with the `agent_settled` event, or `null` on timeout; throws if pi left.
async function waitSettled(pi, timeoutMs) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve(null), timeoutMs); });
  const gone = pi.rpc.exited.then((how) => {
    throw new Error(`pi terminó antes de agent_settled (código ${how.code}, señal ${how.signal}): ${pi.rpc.stderr.slice(-1500)}`);
  });
  try {
    return await interruptible(Promise.race([pi.settled.promise, gone, timeout]));
  } finally {
    clearTimeout(timer);
  }
}

// Regular files only, never through a link.
function copySessions(from, to) {
  let names;
  try {
    names = readdirSync(from);
  } catch {
    return [];
  }
  const copied = [];
  for (const name of names) {
    const path = join(from, name);
    const stat = lstatSync(path);
    if (stat.isDirectory()) copied.push(...copySessions(path, join(to, name)));
    else if (stat.isFile()) {
      mkdirSync(to, { recursive: true });
      copyFileSync(path, join(to, name));
      copied.push(join(to, name));
    }
  }
  return copied;
}

// Idempotent. The run folder is removed only once no process works in it.
function teardown(pi) {
  pi.torn ??= (async () => {
    pi.rpc?.killGroup();
    if (pi.rpc) await Promise.race([pi.rpc.exited, sleep(5000)]);
    let left = [];
    const swept = new Set();
    for (let attempt = 0; attempt < 10; attempt++) {
      try {
        left = processesIn(pi.runEnv.dir);
      } catch (error) {
        left = [`desconocido: ${error.message}`]; // never removed on an unknown sweep
        await sleep(200);
        continue;
      }
      if (!left.length) break;
      for (const pid of left) {
        swept.add(pid);
        try {
          process.kill(Number(pid), 'SIGKILL');
        } catch { /* already gone */ }
      }
      await sleep(200);
    }
    if (pi.rpc) {
      writeFileSync(join(pi.dir, 'stderr.txt'), pi.rpc.stderr);
      if (pi.rpc.noise.length) writeFileSync(join(pi.dir, 'stdout-noise.txt'), `${pi.rpc.noise.join('\n')}\n`);
    }
    if (swept.size) say(`  ${pi.label}: muertos fuera del grupo de pi (trabajaban en la carpeta de la corrida): ${[...swept].join(', ')}`);
    pi.sessionFiles = copySessions(pi.runEnv.sessionDir, join(pi.dir, 'sessions'));
    if (left.length) {
      say(`  procesos que siguen en ${pi.runEnv.dir}: ${left.join(', ')}; la carpeta no se borra`);
    } else {
      try {
        pi.runEnv.destroy();
      } catch (error) {
        say(`  no se pudo borrar la carpeta de la corrida: ${error.message}`);
      }
    }
    active.delete(pi);
    return left;
  })();
  return pi.torn;
}

// ---- reading what pi saw ----

const unescapeXml = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// Skill names listed inside <available_skills>, wherever the extension adds other text.
function skillNames(text) {
  const names = [];
  for (const [, block] of text.matchAll(/<available_skills>([\s\S]*?)<\/available_skills>/g)) {
    for (const [, name] of block.matchAll(/<name>([\s\S]*?)<\/name>/g)) names.push(unescapeXml(name.trim()));
  }
  return names;
}

// The system prompt of a session, by replaying its system messages in order.
function sessionSystemText(files) {
  let content = '';
  const sections = new Map();
  for (const file of files.filter((path) => path.endsWith('.jsonl'))) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      const message = entry?.type === 'message' ? entry.message : entry?.type === 'compaction' ? entry.systemMessage : null;
      if (message?.role !== 'system') continue;
      if (entry.type === 'compaction') sections.clear();
      if (typeof message.content === 'string' && message.content) content = message.content;
      for (const [name, value] of Object.entries(message.sections ?? {})) {
        if (value === null) sections.delete(name);
        else sections.set(name, value);
      }
    }
  }
  return [content, ...sections.values()].join('\n');
}

// The system message of the first chat the proxy let through.
function firstRequestSystem(logFile) {
  let line;
  try {
    line = readFileSync(logFile, 'utf8').split('\n').find(Boolean);
  } catch {
    return null;
  }
  if (!line) return null;
  const messages = JSON.parse(line).body?.messages ?? [];
  const system = messages.find((message) => message?.role === 'system' || message?.role === 'developer');
  if (!system) return '';
  return typeof system.content === 'string' ? system.content : (system.content ?? []).map((part) => part?.text ?? '').join('');
}

const sameSet = (a, b) => a.length === b.length && [...a].sort().every((value, i) => value === [...b].sort()[i]);

function readOutput(workDir) {
  const path = join(workDir, 'a.txt');
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    return { ok: false, evidence: 'no existe ./a.txt' };
  }
  if (!stat.isFile()) return { ok: false, evidence: './a.txt no es un archivo regular' };
  const text = readFileSync(path, 'utf8');
  return { ok: text.trim() === 'ok', evidence: `./a.txt contiene ${JSON.stringify(text.slice(0, 200))}` };
}

// ---- probe A ----

async function probeA(arm, setup) {
  const id = `A/${arm.id}`;
  const pi = startPi(`A-${arm.id}`, arm, setup);
  try {
    const state = await request(pi, { type: 'get_state' });
    const model = state.data?.model;
    verdict(`${id} get_state`, state.success && model?.provider === 'ollama' && model?.id === setup.modelName ? 'PASS' : 'FAIL',
      `success=${state.success} provider=${model?.provider} model=${model?.id} (pedido ollama/${setup.modelName})`);
    verdict(`${id} thinking`, state.data?.thinkingLevel === arm.thinking ? 'PASS' : 'FAIL',
      `get_state da ${state.data?.thinkingLevel}, el brazo pide ${arm.thinking}`);

    const accepted = await request(pi, { type: 'prompt', message: PROMPT_A });
    if (!accepted.success || accepted.data?.disposition === 'handled') {
      verdict(`${id} prompt`, 'FAIL', `respuesta a prompt: ${JSON.stringify(accepted).slice(0, 500)}`);
      return;
    }
    const started = performance.now();
    const settled = await waitSettled(pi, SETTLE_TIMEOUT_MS);
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    verdict(`${id} agent_settled`, settled ? 'PASS' : 'FAIL',
      settled ? `llegó en ${seconds} s (aborted=${settled.aborted})` : `no llegó en ${SETTLE_TIMEOUT_MS / 1000} s`);
    const output = readOutput(pi.runEnv.workDir);
    verdict(`${id} a.txt`, output.ok ? 'PASS' : 'FAIL', output.evidence);
    if (pi.dialogs.length) say(`  diálogos cancelados: ${JSON.stringify(pi.dialogs)}`);
  } catch (error) {
    if (error instanceof Interrupted) throw error;
    verdict(`${id}`, 'FAIL', `${error.message}${pi.rpc?.stderr ? `\n  stderr: ${pi.rpc.stderr.slice(-1500)}` : ''}`);
  } finally {
    const left = await teardown(pi);
    if (left.length) verdict(`${id} limpieza`, 'FAIL', `quedaron procesos en la carpeta de la corrida: ${left.join(', ')}`);
  }

  // Skills: what the session says pi put in its system prompt, and what reached Ollama.
  const declared = arm.skillNames;
  const fromSession = skillNames(sessionSystemText(pi.sessionFiles ?? []));
  verdict(`${id} skills (sesión)`, sameSet(fromSession, declared) ? 'PASS' : 'FAIL',
    `sesión: [${fromSession.join(', ')}]; declaradas: [${declared.join(', ')}]; archivos: ${(pi.sessionFiles ?? []).map((f) => basename(f)).join(', ') || 'ninguno'}`);
  const system = firstRequestSystem(join(pi.dir, 'proxy.jsonl'));
  if (system === null) verdict(`${id} skills (petición)`, 'FAIL', 'el intermediario no registró ninguna petición de chat');
  else {
    const fromRequest = skillNames(system);
    verdict(`${id} skills (petición)`, sameSet(fromRequest, declared) ? 'PASS' : 'FAIL',
      `primera petición a Ollama: [${fromRequest.join(', ')}]`);
  }
}

// ---- probe C ----

// The process listening on the upstream port and its descendants. Ollama itself
// is never asked: it runs the model in a child process of its server.
function runnerProcesses(port) {
  const listeners = run('/usr/sbin/lsof', ['-n', '-P', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp'])
    .split('\n').filter((line) => line.startsWith('p')).map((line) => Number(line.slice(1)));
  const rows = table();
  const chosen = new Set(listeners.filter((pid) => rows.has(pid)));
  for (let grew = true; grew;) {
    grew = false;
    for (const row of rows.values()) {
      if (!chosen.has(row.pid) && chosen.has(row.ppid)) {
        chosen.add(row.pid);
        grew = true;
      }
    }
  }
  return [...chosen].map((pid) => rows.get(pid));
}

function gpuPercent() {
  const values = [...run('/usr/sbin/ioreg', ['-r', '-c', 'IOAccelerator', '-d', '1']).matchAll(/"Device Utilization %"\s*=\s*(\d+)/g)]
    .map((match) => Number(match[1]));
  return values.length ? Math.max(...values) : null;
}

// CPU of `pids` over `ms`, from the CPU time they used (the %CPU of ps is a
// decaying average and lags), and the GPU utilisation at the end.
async function sample(pids, ms) {
  const before = table();
  const start = performance.now();
  await pause(ms);
  const after = table();
  const wall = (performance.now() - start) / 1000;
  let used = 0;
  for (const pid of pids) if (before.has(pid) && after.has(pid)) used += after.get(pid).cpu - before.get(pid).cpu;
  return { cpu: Math.round((used / wall) * 1000) / 10, gpu: gpuPercent() };
}

async function probeC(arm, setup) {
  const pi = startPi('C-abort', arm, setup);
  const port = Number(setup.upstreamUrl.port || (setup.upstreamUrl.protocol === 'https:' ? 443 : 80));
  try {
    await request(pi, { type: 'get_state' });
    const accepted = await request(pi, { type: 'prompt', message: PROMPT_C });
    if (!accepted.success) {
      verdict('C prompt', 'FAIL', JSON.stringify(accepted).slice(0, 500));
      return;
    }
    const started = performance.now();
    const settledEarly = pi.settled.promise.then(() => true);
    await pause(ABORT_AT_MS - BEFORE_SAMPLE_MS - 1000);

    const runners = runnerProcesses(port);
    const pids = runners.map((row) => row.pid);
    say(`  procesos del modelo (escuchan en :${port} y sus hijos): ${runners.map((row) => `${row.pid} ${row.args.slice(0, 120)}`).join(' | ') || 'ninguno'}`);
    const gpuAttributable = runners.some((row) => /ollama/i.test(row.args.split(' ')[0]));
    const before = await sample(pids, BEFORE_SAMPLE_MS);
    const remaining = ABORT_AT_MS - (performance.now() - started);
    if (remaining > 0) await pause(remaining);
    const inFlight = proxy.inFlight();
    const finishedAlone = await Promise.race([settledEarly, sleep(0).then(() => false)]);
    say(`  antes de abort (a ${((performance.now() - started) / 1000).toFixed(1)} s): CPU ${before.cpu} %, GPU ${before.gpu ?? 'sin dato'} %, peticiones en curso ${inFlight}`);

    const abortStart = performance.now();
    const failed = (error) => {
      if (error instanceof Interrupted) throw error;
      return { error: error.message };
    };
    const cleared = await request(pi, { type: 'clear_queue' }).catch(failed);
    const aborted = await request(pi, { type: 'abort' }, GRACE_MS).catch(failed);
    pi.rpc.killGroup();
    say(`  clear_queue: ${JSON.stringify(cleared).slice(0, 200)}; abort: ${JSON.stringify(aborted).slice(0, 200)} `
      + `(${((performance.now() - abortStart) / 1000).toFixed(1)} s)`);
    const idle = await interruptible(proxy.waitIdle(IDLE_WITHIN_MS));
    const idleAt = ((performance.now() - abortStart) / 1000).toFixed(1);

    if (finishedAlone || inFlight === 0) {
      verdict('C intermediario', 'INCONCLUSIVE', `a los 20 s no había generación que cortar (peticiones en curso ${inFlight}, terminó sola: ${finishedAlone})`);
    } else {
      verdict('C intermediario', idle ? 'PASS' : 'FAIL',
        idle ? `sin peticiones ${idleAt} s después de clear_queue` : `sigue con ${proxy.inFlight()} peticiones ${IDLE_WITHIN_MS / 1000} s después`);
    }

    // What was busy before must drop below the limit within the window.
    const cpuBusy = before.cpu >= BUSY_PERCENT;
    const gpuBusy = gpuAttributable && before.gpu !== null && before.gpu >= BUSY_PERCENT;
    const samples = [];
    let dropped = false;
    do { // at least one sample, even after a slow abort
      const now = await sample(pids, 1000);
      samples.push(`${((performance.now() - abortStart) / 1000).toFixed(1)} s: CPU ${now.cpu} %, GPU ${now.gpu ?? '-'} %`);
      if ((!cpuBusy || now.cpu < BUSY_PERCENT) && (!gpuBusy || now.gpu < BUSY_PERCENT)) {
        dropped = performance.now() - abortStart <= DROP_WITHIN_MS;
        break;
      }
    } while (performance.now() - abortStart < DROP_WITHIN_MS);
    const gpuNote = gpuAttributable ? '' : ' (GPU de toda la máquina: no se atribuye al modelo porque quien escucha no es Ollama)';
    const evidence = `antes: CPU ${before.cpu} %, GPU ${before.gpu ?? 'sin dato'} %${gpuNote}; después de abort: ${samples.join('; ') || 'sin muestras'}`;
    if (!pids.length) verdict('C modelo', 'INCONCLUSIVE', `no se encontró el proceso que escucha en :${port}`);
    else if (!cpuBusy && !gpuBusy) verdict('C modelo', 'INCONCLUSIVE', `la muestra de antes no muestra actividad (≥ ${BUSY_PERCENT} %): ${evidence}`);
    else verdict('C modelo', dropped ? 'PASS' : 'FAIL', `${dropped ? 'bajó' : 'no bajó'} de ${BUSY_PERCENT} % en ≤ ${DROP_WITHIN_MS / 1000} s; ${evidence}`);
  } catch (error) {
    if (error instanceof Interrupted) throw error;
    verdict('C', 'FAIL', `${error.message}${pi.rpc?.stderr ? `\n  stderr: ${pi.rpc.stderr.slice(-1500)}` : ''}`);
  } finally {
    const left = await teardown(pi);
    if (left.length) verdict('C limpieza', 'FAIL', `quedaron procesos en la carpeta de la corrida: ${left.join(', ')}`);
  }
}

// ---- main ----

async function cleanup() {
  await Promise.allSettled([...active].map(teardown));
  await proxy?.close();
}

async function main() {
  const opts = options();
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  outDir = join(ROOT, 'results', 'probe', stamp);
  mkdirSync(outDir, { recursive: true });

  const experiment = parseExperiment(JSON.parse(readFileSync(EXPERIMENT, 'utf8')));
  const model = opts.model ?? experiment.fixed.model;
  const modelName = model.replace(/^ollama\//, '');
  experiment.fixed.model = `ollama/${modelName}`;
  const home = homedir();
  const arms = await resolveArms(experiment, { cwd: ROOT, home });
  for (const arm of arms) for (const warning of arm.warnings) say(`  aviso (${arm.id}): ${warning}`);
  const task = loadTask(SUITE_DIR, DEFAULT_TASKS[0]); // only for the rhino command of the run
  say(`Sonda de fase 0 en ${outDir}`);
  say(`  Ollama: ${opts.upstream}; modelo: ollama/${modelName}; brazos: ${arms.map((arm) => arm.id).join(', ')}`);

  // Before loading anything: prepareRun would refuse a model that is not there.
  const configured = JSON.parse(readFileSync(join(home, '.pi', 'agent', 'models.json'), 'utf8')).providers?.ollama?.models ?? [];
  if (!configured.some((entry) => entry?.id === modelName)) {
    throw new Error(`El modelo \`${modelName}\` no está en el proveedor \`ollama\` de ~/.pi/agent/models.json: no se carga`);
  }
  const shown = await interruptible(showModel(modelName, { baseUrl: opts.upstream }));
  say(`  /api/show: cuantización ${shown.quantization}; parámetros ${JSON.stringify(shown.parameters)}`);
  const warmed = await interruptible(warm(modelName, { baseUrl: opts.upstream }));
  say(`  precargado: contexto efectivo ${warmed.contextLength}, digest ${warmed.digest}`);

  proxy = await startProxy({ model: modelName, upstream: opts.upstream });
  const setup = { task, home, modelName, contextWindow: warmed.contextLength, upstreamUrl: opts.upstreamUrl };

  if (opts.only !== 'C') for (const arm of arms) await probeA(arm, setup);
  if (opts.only !== 'A') await probeC(arms.find((arm) => arm.id === 'bare') ?? arms[0], setup);
}

let stopping = false;
function onSignal(signal) {
  if (stopping) return;
  stopping = true;
  say(`\n${signal}: deteniendo y limpiando...`);
  interrupt.abort();
}
process.on('SIGINT', onSignal);
process.on('SIGTERM', onSignal);

let code = 0;
try {
  await main();
} catch (error) {
  if (error instanceof Interrupted) code = 130;
  else {
    say(`[FAIL] sonda: ${error.message}`);
    checks.push({ id: 'sonda', result: 'FAIL', evidence: error.message });
    code = 1;
  }
} finally {
  await cleanup();
}
if (outDir) writeFileSync(join(outDir, 'summary.json'), `${JSON.stringify({ checks, interrupted: code === 130 }, null, 2)}\n`);
if (code === 0 && checks.some((check) => check.result === 'FAIL')) code = 1;
const count = (result) => checks.filter((check) => check.result === result).length;
say(`\nResumen: ${count('PASS')} PASS, ${count('FAIL')} FAIL, ${count('INCONCLUSIVE')} INCONCLUSIVE${code === 130 ? ' (interrumpida)' : ''}. Registros en ${outDir ?? '-'}`);
process.exit(code);
