// A custom set through the real runner, the real set suite and the real grader, with a
// fake pi that writes the answer. Nothing reaches Ollama or the real `~/.pi`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { BenchBreakdown } from '../src/errors.mjs';
import { parseExperiment } from '../src/experiment.mjs';
import { fingerprint, loadSuites } from '../src/preflight.mjs';
import { makeConductor, runExperiment } from '../src/runner.mjs';
import { metrics, readSession } from '../src/session.mjs';
import { openStore } from '../src/store.mjs';
import { RUN_TOKEN_VAR } from '../src/sweep.mjs';
import { configureSets, getSuite, suiteDirOf } from '../src/suites.mjs';

const FAKE_PI = fileURLToPath(new URL('./fake-pi.mjs', import.meta.url));
const SESSION = fileURLToPath(new URL('./fixtures/session-terminado.jsonl', import.meta.url));
const DIGEST = 'a'.repeat(64);
const PROMPT_SENTINEL = 'SENTINELA-PROMPT';
const EXPECTED_SENTINEL = 'SENTINELA-ESPERADA';

function makeRoot(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'phb-sexp-')));
  t.after(() => {
    configureSets(null);
    rmSync(base, { recursive: true, force: true });
  });
  const root = join(base, 'project');
  const dir = join(root, 'sets', 'mi-set');
  const put = (rel, text) => {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  put('set.json', '{"title":"Mi set"}');
  put('tasks/acierta/prompt.md', `${PROMPT_SENTINEL}: capital de España. Lee datos.txt`);
  put('tasks/acierta/check.json', JSON.stringify({ rules: [{ type: 'text', expected: 'Madrid' }, { type: 'contains', all: ['Mad'] }] }));
  put('tasks/acierta/reference.txt', EXPECTED_SENTINEL);
  put('tasks/acierta/files/datos.txt', 'entrada');
  put('tasks/falla/prompt.md', 'Capital de Portugal');
  put('tasks/falla/check.json', JSON.stringify({ rules: [{ type: 'text', expected: 'Lisboa' }, { type: 'contains', all: ['Lis'] }] }));
  configureSets(join(root, 'sets'));
  return { base, root, dir, put };
}

const experiment = () => parseExperiment({
  name: 'mi-serie', suites: [{ id: 'mi-set', tasks: 'default' }], reps: 1, timeLimitSec: 60,
  fixed: { model: 'ollama/fake-model', thinking: 'medium', prompt: 'solve' }, variable: 'preset', values: ['bare'], reference: 'bare',
});

async function runSet(t, { root, base }) {
  const session = readFileSync(SESSION, 'utf8');
  const loaded = metrics(readSession(SESSION));
  const arm = { id: 'bare', model: 'ollama/fake-model', thinking: 'medium', autoReply: false, skillNames: loaded.loadedSkills, tools: [], piArgs: [], prompt: 'solve' };
  const EXPERIMENT = experiment();
  const { suites, tasks } = loadSuites(EXPERIMENT, root);
  const manifest = { experiment: EXPERIMENT, model: { digest: DIGEST }, suites };
  const suite = getSuite('mi-set');
  const seen = { prompts: [], copied: [] };
  const answers = { acierta: 'Madrid\n', falla: 'Barcelona\n' };
  const prepare = ({ task, suiteDir }) => {
    const holder = realpathSync(mkdtempSync(join(base, 'run-')));
    const dir = join(holder, 'run');
    const [workDir, sessionDir] = ['work', 'sessions'].map((name) => join(dir, name));
    for (const path of [dir, workDir, sessionDir]) mkdirSync(path);
    suite.prepareWork(workDir, task, suiteDir);
    seen.copied.push(existsSync(join(workDir, 'datos.txt')));
    const prompt = suite.buildPrompt(task, 'solve');
    seen.prompts.push(prompt);
    const token = randomBytes(16).toString('hex');
    const sessionFile = join(sessionDir, 's.jsonl');
    const script = { state: { sessionFile }, steps: [{ write: { path: suite.solutionFile(task), content: answers[task.id] } }, { write: { path: sessionFile, content: session } }, { settle: true }] };
    return {
      dir, workDir, sessionDir, token, prompt, solutionFile: suite.solutionFile(task), argv: [process.execPath, FAKE_PI],
      env: { PATH: process.env.PATH, FAKE_PI_SCRIPT: JSON.stringify(script), [RUN_TOKEN_VAR]: token },
      destroy: () => rmSync(holder, { recursive: true, force: true }),
    };
  };
  const conduct = makeConductor({
    tasks, contextWindow: 65536, timeLimitMs: 20000, jarDir: '/no/jars', suiteDirs: { 'mi-set': suiteDirOf(root, 'mi-set') },
    openProxy: async () => ({ port: 1, waitIdle: async () => true, close: async () => {} }), prepare, log: () => {},
  });
  const store = openStore(join(base, 'results'), 'mi-serie', manifest, fingerprint(manifest));
  const outcome = await runExperiment(EXPERIMENT, {
    arms: [arm], store, conduct, signals: new EventEmitter(), pauseFile: join(store.dir, 'PAUSE'),
    warm: async () => ({ digest: DIGEST, contextLength: 65536 }), expected: { digest: DIGEST, contextWindow: 65536 },
    now: () => Date.now(), heartbeat: () => () => {}, log: () => {},
  });
  return { outcome, store, manifest, seen, suites };
}

test('un experimento con un set de dos tareas corre de extremo a extremo: una pasa y otra no, con sus reglas contadas', async (t) => {
  const b = makeRoot(t);
  const { outcome, store, manifest, seen } = await runSet(t, b);
  assert.deepEqual(outcome, { status: 'completo', done: 2, total: 2 });
  const records = store.records();
  const pass = records.find((record) => record.task === 'acierta');
  const fail = records.find((record) => record.task === 'falla');
  assert.deepEqual([pass.deliverable, pass.finalPass, pass.testsPassed, pass.testsTotal], ['pasa', true, 2, 2]);
  assert.deepEqual([fail.deliverable, fail.finalPass, fail.testsPassed, fail.testsTotal], ['no_pasa', false, 0, 2]);
  assert.equal(pass.suite, 'mi-set');
  assert.equal(pass.score, 0, 'un set no tiene puntaje de golf');
  assert.deepEqual(manifest.suites, [{ id: 'mi-set', hash: manifest.suites[0].hash }]);
  assert.match(manifest.suites[0].hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(seen.copied.sort(), [false, true], 'files/ se copia solo en la tarea que lo tiene');
  const prompt = seen.prompts.find((one) => one.includes(PROMPT_SENTINEL));
  assert.ok(prompt.includes('./answer.txt'));
  for (const one of seen.prompts) assert.ok(!one.includes(EXPECTED_SENTINEL) && !one.includes('Madrid') && !one.includes('Lisboa'), 'ni la referencia ni las reglas llegan al modelo');
});

test('la copia de la respuesta se guarda en la ejecución y se califica', async (t) => {
  const b = makeRoot(t);
  const { store } = await runSet(t, b);
  const runDir = join(store.dir, 'runs', 'mi-set', 'acierta', 'r1', 'bare');
  const grading = JSON.parse(readFileSync(join(runDir, 'grading.json'), 'utf8'));
  assert.ok(grading.length >= 1);
  assert.ok(grading.every((entry) => entry.path.startsWith('snapshots/') && entry.pass === true));
  assert.equal(readFileSync(join(runDir, 'snapshots', grading[0].path.replace('snapshots/', '')), 'utf8'), 'Madrid\n');
});

test('editar el set cambia el hash del manifiesto: la reanudación se rechaza y un set borrado no arranca', async (t) => {
  const b = makeRoot(t);
  const { manifest, store } = await runSet(t, b);
  assert.ok(store.records().length === 2);
  b.put('tasks/falla/prompt.md', 'Otra pregunta');
  const { suites } = loadSuites(experiment(), b.root);
  assert.notEqual(suites[0].hash, manifest.suites[0].hash);
  const edited = { ...manifest, suites };
  assert.notEqual(fingerprint(edited), fingerprint(manifest));
  assert.throws(() => openStore(join(b.base, 'results'), 'mi-serie', edited, fingerprint(edited)), (error) => error.name === 'ManifestMismatch' && /suites\[0\]\.hash/.test(error.message));
  const parsed = experiment();
  rmSync(b.dir, { recursive: true, force: true });
  assert.throws(() => loadSuites(parsed, b.root), (error) => error instanceof BenchBreakdown && error.fatal && /mi-set/.test(error.message));
});

test('un set con un check.json roto en una tarea se rechaza antes de empezar, nombrando la tarea', (t) => {
  const b = makeRoot(t);
  b.put('tasks/falla/check.json', '{roto');
  assert.throws(() => loadSuites(experiment(), b.root), (error) => error instanceof BenchBreakdown && error.fatal && /falla/.test(error.message) && /check\.json/.test(error.message));
});

test('report --publish se niega con un set privado o borrado y no escribe nada', async (t) => {
  const b = makeRoot(t);
  await runSet(t, b);
  const out = join(b.base, 'publicar');
  const bin = fileURLToPath(new URL('../bin/pi-here-bench.mjs', import.meta.url));
  // The CLI looks for sets in its own project folder, where `mi-set` does not exist.
  const gone = spawnSync(process.execPath, [bin, 'report', 'mi-serie', '--results', join(b.base, 'results'), '--publish', out], { encoding: 'utf8' });
  assert.equal(gone.status, 1, gone.stderr);
  assert.match(gone.stderr, /No se publica.*mi-set.*ya no existe/);
  assert.equal(existsSync(out), false);
});
