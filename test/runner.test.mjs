import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BenchBreakdown, Interrupted } from '../src/errors.mjs';
import { fingerprint } from '../src/preflight.mjs';
import { makeConductor, runExperiment } from '../src/runner.mjs';
import { metrics, readSession } from '../src/session.mjs';
import { openStore } from '../src/store.mjs';
import { RUN_TOKEN_VAR } from '../src/sweep.mjs';

const FAKE_PI = fileURLToPath(new URL('./fake-pi.mjs', import.meta.url));
const SESSION = fileURLToPath(new URL('./fixtures/session-terminado.jsonl', import.meta.url));
const JARS = fileURLToPath(new URL('../data/rhino', import.meta.url));
const DIGEST = 'a'.repeat(64);
const MANIFEST = { experiment: { name: 'x' }, model: { digest: DIGEST } };
const EXPERIMENT = { name: 'x', suites: [{ id: 's', tasks: ['01', '02'] }], reps: 1, timeLimitSec: 60 };
const ARMS = [{ id: 'a' }, { id: 'b' }];
const RESULT = {
  end: 'terminó', deliverable: 'pasa', firstPassMs: 10, bestBytes: 5, finalPass: true, score: 1, testsPassed: 1,
  testsTotal: 1, slowGrading: false, gradingMs: 3, wallMs: 20, metrics: {}, dialogs: [], nudges: 0, extensionErrors: [],
};

const tick = () => new Promise((resolve) => setImmediate(resolve));
const until = async (condition) => {
  for (let k = 0; k < 500 && !condition(); k++) await tick();
  assert.ok(condition(), 'no ocurrió');
};

function box(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'runner-test-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const store = () => openStore(join(base, 'results'), 'x', MANIFEST, fingerprint(MANIFEST));
  const signals = new EventEmitter();
  let now = 1_000_000;
  const beats = new Set();
  const calls = [];
  const lines = [];
  // Each call takes the next behaviour; by default it returns a result at once.
  const behaviours = [];
  const conduct = async (run, { signal, attempt }) => {
    calls.push({ key: run.key, attempt });
    const behave = behaviours.shift() ?? (async () => {});
    await behave({ signal, run });
    const filesDir = mkdtempSync(join(base, 'files-'));
    writeFileSync(join(filesDir, 'session.jsonl'), `${run.key}\n`);
    return { result: { ...RESULT }, filesDir, dispose: () => rmSync(filesDir, { recursive: true, force: true }) };
  };
  const deps = (overrides = {}) => {
    const opened = store();
    return {
      arms: ARMS, store: opened, conduct, signals, pauseFile: join(opened.dir, 'PAUSE'),
      warm: async () => ({ digest: DIGEST, contextLength: 4096 }), expected: { digest: DIGEST, contextWindow: 4096 },
      now: () => now,
      heartbeat: (beat) => {
        beats.add(beat);
        return () => beats.delete(beat);
      },
      log: (line) => lines.push(line),
      ...overrides,
    };
  };
  const advance = (ms) => {
    now += ms;
    for (const beat of [...beats]) beat();
  };
  // A behaviour that waits until `release` is called.
  const gate = () => {
    let release;
    const opened = new Promise((resolve) => { release = resolve; });
    let entered = false;
    return { behave: async (context) => { entered = true; await opened; context.gate = true; }, release: () => release(), entered: () => entered };
  };
  return { base, store, signals, calls, lines, behaviours, deps, advance, gate, beats };
}

test('runs every run in order and saves a full record for each', async (t) => {
  const b = box(t);
  const outcome = await runExperiment(EXPERIMENT, b.deps());
  assert.deepEqual(outcome, { status: 'completo', done: 4, total: 4 });
  assert.deepEqual(b.calls.map((call) => call.key), ['s/01/r1/a', 's/01/r1/b', 's/02/r1/b', 's/02/r1/a']);
  const records = b.store().records();
  assert.equal(records.length, 4);
  const first = records.find((record) => record.key === 's/01/r1/a');
  assert.deepEqual(Object.keys(first).sort(), [
    'arm', 'attempt', 'bestBytes', 'deliverable', 'dialogs', 'end', 'extensionErrors', 'finalPass', 'finishedAt', 'firstPassMs',
    'gradingMs', 'key', 'metrics', 'nudges', 'rep', 'score', 'slowGrading', 'suite', 'task', 'testsPassed', 'testsTotal', 'wallMs',
  ]);
  assert.deepEqual([first.suite, first.task, first.rep, first.arm, first.attempt], ['s', '01', 1, 'a', 1]);
  assert.match(first.finishedAt, /^\d{4}-\d\d-\d\dT/);
  assert.equal(b.signals.listenerCount('SIGINT'), 0);
  assert.equal(b.beats.size, 0);
});

test('a resume skips what is done, and removes a PAUSE left from before', async (t) => {
  const b = box(t);
  b.store().save({ key: 's/01/r1/a', finishedAt: 'x' }, mkdtempSync(join(b.base, 'f-')));
  const deps = b.deps();
  writeFileSync(deps.pauseFile, '');
  const outcome = await runExperiment(EXPERIMENT, deps);
  assert.equal(outcome.status, 'completo');
  assert.deepEqual(b.calls.map((call) => call.key), ['s/01/r1/b', 's/02/r1/b', 's/02/r1/a']);
  assert.ok(!existsSync(deps.pauseFile));
});

test('PAUSE stops after the run in progress, which is saved', async (t) => {
  const b = box(t);
  const deps = b.deps();
  const g = b.gate();
  b.behaviours.push(g.behave);
  const running = runExperiment(EXPERIMENT, deps);
  await until(g.entered);
  writeFileSync(deps.pauseFile, '');
  g.release();
  assert.deepEqual(await running, { status: 'pausado', done: 1, total: 4 });
  assert.equal(b.calls.length, 1);
  assert.deepEqual(b.store().records().map((record) => record.key), ['s/01/r1/a']);
});

test('SIGINT during the grading lets the run finish and be saved, then stops', async (t) => {
  const b = box(t);
  const g = b.gate();
  b.behaviours.push(g.behave);
  const running = runExperiment(EXPERIMENT, b.deps());
  await until(g.entered);
  b.signals.emit('SIGINT');
  g.release();
  assert.deepEqual(await running, { status: 'pausado', done: 1, total: 4 });
  assert.equal(b.calls.length, 1);
  assert.equal(b.store().records().length, 1);
  assert.equal(b.signals.listenerCount('SIGINT'), 0);
});

test('a second SIGINT aborts the run, which is not saved', async (t) => {
  const b = box(t);
  let seen;
  b.behaviours.push(async ({ signal }) => {
    seen = signal;
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Interrupted('Corrida interrumpida')), { once: true }));
  });
  const running = runExperiment(EXPERIMENT, b.deps());
  await until(() => seen);
  b.signals.emit('SIGINT');
  await tick();
  assert.equal(seen.aborted, false, 'el primer Ctrl-C no corta');
  b.signals.emit('SIGINT');
  assert.deepEqual(await running, { status: 'pausado', done: 0, total: 4, interrupted: true });
  assert.equal(b.store().records().length, 0);
  assert.equal(b.calls.length, 1);
});

test('SIGTERM aborts at once', async (t) => {
  const b = box(t);
  let seen;
  b.behaviours.push(async ({ signal }) => {
    seen = signal;
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Interrupted('x')), { once: true }));
  });
  const running = runExperiment(EXPERIMENT, b.deps());
  await until(() => seen);
  b.signals.emit('SIGTERM');
  assert.equal((await running).interrupted, true);
  assert.equal(b.store().records().length, 0);
});

test('a heartbeat gap of 60 s (the Mac slept) makes the run a breakdown: retried, and the first try does not count', async (t) => {
  const b = box(t);
  let first;
  b.behaviours.push(async ({ signal }) => {
    first = signal;
    await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Interrupted('x')), { once: true }));
  });
  const running = runExperiment({ ...EXPERIMENT, suites: [{ id: 's', tasks: ['01'] }] }, b.deps());
  await until(() => first);
  b.advance(1000);
  assert.equal(first.aborted, false);
  b.advance(60_000);
  assert.deepEqual(await running, { status: 'completo', done: 2, total: 2 });
  assert.deepEqual(b.calls.map((call) => [call.key, call.attempt]), [['s/01/r1/a', 1], ['s/01/r1/a', 2], ['s/01/r1/b', 1]]);
  const record = b.store().records().find((r) => r.key === 's/01/r1/a');
  assert.equal(record.attempt, 2);
  assert.ok(b.lines.some((line) => /durmió/.test(line)), b.lines.join('\n'));
});

test('a sleep noticed only when the run returns still discards it', async (t) => {
  const b = box(t);
  let clock = 0;
  b.behaviours.push(async () => { clock += 45_000; });
  const outcome = await runExperiment({ ...EXPERIMENT, suites: [{ id: 's', tasks: ['01'] }] }, b.deps({ now: () => clock }));
  assert.equal(outcome.status, 'completo');
  assert.equal(b.store().records().find((r) => r.key === 's/01/r1/a').attempt, 2);
});

test('a breakdown is retried up to twice; the third in a row stops the experiment', async (t) => {
  const b = box(t);
  const breakdown = (message) => async () => { throw new BenchBreakdown(message); };
  b.behaviours.push(breakdown('uno'), breakdown('dos'));
  const one = await runExperiment(EXPERIMENT, b.deps());
  assert.equal(one.status, 'completo');
  assert.equal(b.store().records().find((r) => r.key === 's/01/r1/a').attempt, 3);

  const c = box(t);
  c.behaviours.push(breakdown('uno'), breakdown('dos'), breakdown('Ollama no responde'));
  const stopped = await runExperiment(EXPERIMENT, c.deps());
  assert.equal(stopped.status, 'detenido');
  assert.match(stopped.reason, /Ollama no responde/);
  assert.deepEqual([stopped.done, stopped.total], [0, 4]);
  assert.equal(c.calls.length, 3);
  assert.equal(c.store().records().length, 0);
});

test('a fatal breakdown, or a bug, stops without retrying', async (t) => {
  for (const error of [new BenchBreakdown('pi no cargó lo que declara', { fatal: true }), new TypeError('x is undefined')]) {
    const b = box(t);
    b.behaviours.push(async () => { throw error; });
    const outcome = await runExperiment(EXPERIMENT, b.deps());
    assert.equal(outcome.status, 'detenido');
    assert.match(outcome.reason, new RegExp(error.message));
    assert.equal(b.calls.length, 1);
  }
});

test('the model is warmed before each run; another digest or context stops the experiment', async (t) => {
  const b = box(t);
  let warms = 0;
  await runExperiment(EXPERIMENT, b.deps({ warm: async () => { warms++; return { digest: DIGEST, contextLength: 4096 }; } }));
  assert.equal(warms, 4);

  for (const warmed of [{ digest: 'b'.repeat(64), contextLength: 4096 }, { digest: DIGEST, contextLength: 2048 }]) {
    const c = box(t);
    const outcome = await runExperiment(EXPERIMENT, c.deps({ warm: async () => warmed }));
    assert.equal(outcome.status, 'detenido');
    assert.match(outcome.reason, /digest|contexto/);
    assert.equal(c.calls.length, 0);
  }
});

// ---- the conductor, with the fake pi and the real grader ----

test('the conductor copies what the run left before destroying it, grades the copies and reads the session', async (t) => {
  const b = box(t);
  const session = readFileSync(SESSION, 'utf8');
  const loaded = metrics(readSession(SESSION));
  const arm = { id: 'bare', model: 'ollama/fake-model', thinking: 'medium', autoReply: false, skillNames: loaded.loadedSkills, tools: [], piArgs: [] };
  const task = { id: '01', rhino: '1.7R4', bestSize: 20, tests: [{ input: [1, 2], output: 3 }] };
  const destroyed = [];
  const prepare = () => {
    const holder = realpathSync(mkdtempSync(join(b.base, 'run-')));
    const dir = join(holder, 'run');
    const [workDir, sessionDir] = ['work', 'sessions'].map((name) => join(dir, name));
    for (const path of [dir, workDir, sessionDir]) mkdirSync(path);
    const token = randomBytes(16).toString('hex');
    const sessionFile = join(sessionDir, 's.jsonl');
    const script = {
      state: { sessionFile },
      steps: [
        { write: { path: 'solution.js', content: 'function g(a,b){return a+b+1}' } },
        { write: { path: 'solution.js', content: 'function g(a,b){return a+b}' } },
        { write: { path: sessionFile, content: session } },
        { settle: true },
      ],
    };
    return {
      dir, workDir, sessionDir, token, prompt: 'p',
      argv: [process.execPath, FAKE_PI],
      env: { PATH: process.env.PATH, FAKE_PI_SCRIPT: JSON.stringify(script), [RUN_TOKEN_VAR]: token },
      destroy: () => {
        destroyed.push(readdirSync(join(holder, 'out', 'snapshots')).length);
        rmSync(holder, { recursive: true, force: true });
        throw new BenchBreakdown('no se pudo borrar (simulado)');
      },
    };
  };
  const notes = [];
  const conduct = makeConductor({
    tasks: { s: { '01': task } }, contextWindow: 65536, timeLimitMs: 20000, jarDir: JARS,
    proxy: { port: 1, waitIdle: async () => true }, prepare, log: (line) => notes.push(line),
  });
  const { result, filesDir, dispose } = await conduct({ key: 's/01/r1/bare', suite: 's', task: '01', rep: 1, arm }, { signal: new AbortController().signal });
  t.after(dispose);
  assert.deepEqual(destroyed, [2], 'destroy después de copiar las dos copias');
  assert.ok(notes.some((line) => /no se pudo borrar/.test(line)), 'el fallo de destroy se informa');
  assert.equal(result.end, 'terminó');
  assert.equal(result.deliverable, 'pasa');
  assert.equal(result.bestBytes, 'function g(a,b){return a+b}'.length);
  assert.equal(result.finalPass, true);
  assert.equal(result.testsPassed, 1);
  assert.equal(typeof result.wallMs, 'number');
  assert.equal(result.metrics.turns, loaded.turns);
  assert.deepEqual(readdirSync(filesDir).sort(), ['grading.json', 'session.jsonl', 'snapshots']);
  assert.equal(readdirSync(join(filesDir, 'snapshots')).length, 2);
  const grading = JSON.parse(readFileSync(join(filesDir, 'grading.json'), 'utf8'));
  assert.ok(grading.every((entry) => entry.path.startsWith('snapshots/')), JSON.stringify(grading));
  assert.equal(readFileSync(join(filesDir, 'session.jsonl'), 'utf8'), session);
});

test('the conductor stops the experiment when pi did not load what the arm declares, before grading', async (t) => {
  const b = box(t);
  const session = readFileSync(SESSION, 'utf8');
  const arm = { id: 'bare', model: 'ollama/fake-model', thinking: 'medium', autoReply: false, skillNames: ['otra'], tools: [], piArgs: [] };
  let graded = false;
  const prepare = () => {
    const holder = realpathSync(mkdtempSync(join(b.base, 'run-')));
    const dir = join(holder, 'run');
    const [workDir, sessionDir] = ['work', 'sessions'].map((name) => join(dir, name));
    for (const path of [dir, workDir, sessionDir]) mkdirSync(path);
    const token = randomBytes(16).toString('hex');
    const sessionFile = join(sessionDir, 's.jsonl');
    const script = { state: { sessionFile }, steps: [{ write: { path: 'solution.js', content: 'x' } }, { write: { path: sessionFile, content: session } }, { settle: true }] };
    return {
      dir, workDir, sessionDir, token, prompt: 'p', argv: [process.execPath, FAKE_PI],
      env: { PATH: process.env.PATH, FAKE_PI_SCRIPT: JSON.stringify(script), [RUN_TOKEN_VAR]: token },
      destroy: () => rmSync(holder, { recursive: true, force: true }),
    };
  };
  const conduct = makeConductor({
    tasks: { s: { '01': { id: '01', rhino: '1.7R4', bestSize: 1, tests: [] } } }, contextWindow: 65536, timeLimitMs: 20000, jarDir: JARS,
    proxy: { port: 1, waitIdle: async () => true }, prepare, log: () => {}, gradeFn: async () => { graded = true; return {}; },
  });
  await assert.rejects(conduct({ key: 's/01/r1/bare', suite: 's', task: '01', rep: 1, arm }, { signal: new AbortController().signal }),
    (error) => error instanceof BenchBreakdown && error.fatal && /otra/.test(error.message));
  assert.equal(graded, false);
  assert.deepEqual(readdirSync(b.base).filter((name) => name.startsWith('run-')), []);
});
