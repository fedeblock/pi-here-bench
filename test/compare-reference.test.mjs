import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadReference } from '../src/compare/reference.mjs';

function suite(t, id, { hash = 'h1', commit, tasks = {} } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'compare-ref-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'suite.json'), JSON.stringify({ id, hash, ...(commit ? { commit } : {}) }));
  for (const [task, files] of Object.entries(tasks)) {
    const folder = join(dir, 'tasks', task);
    mkdirSync(join(folder, 'hidden'), { recursive: true });
    for (const [name, content] of Object.entries(files)) writeFileSync(join(folder, name), content);
  }
  return base;
}

const golfTask = (cases) => ({
  'task.json': JSON.stringify({ id: '02', name: 'Suma', statement: 'Suma dos números.' }),
  'tests.jsonl': cases.map((c) => JSON.stringify(c)).join('\n'),
});

test('golf: enunciado, recuento de casos y tres ejemplos', (t) => {
  const cases = [1, 2, 3, 4, 5].map((n) => ({ input: [String(n), '9'], output: n + 9 }));
  const suitesDir = suite(t, 'codegolf-js', { tasks: { '02': golfTask(cases) } });
  const ref = loadReference({ suite: 'codegolf-js', suiteHash: 'h1', tasks: ['02'], suitesDir });
  assert.equal(ref.note, null);
  assert.match(ref.source, /go-codegolf-benchmark/);
  const one = ref.byTask['02'];
  assert.equal(one.name, 'Suma');
  assert.equal(one.text, 'Suma dos números.');
  assert.equal(one.tests.count, 5);
  assert.equal(one.tests.examples.length, 3);
  assert.deepEqual(one.tests.examples[0], { input: '1 9', output: '10' });
  assert.equal(one.tests.titles, null);
});

const spec = `
test('a b', () => {});
it("c", () => {});
xtest(\`d\`, () => {});
test.skip('e', () => {});
test(\`con \${x}\`, () => {});
`;
const polyTask = (specText) => ({
  'task.json': JSON.stringify({ id: 'zipper', name: 'Zipper', instructions: 'Haz un zipper.', solutionFile: 'zipper.js', specFile: 'zipper.spec.js' }),
  ...(specText === null ? {} : { 'hidden/zipper.spec.js': specText }),
});

test('polyglot: títulos de test, it, xtest y skip con los tres tipos de comillas', (t) => {
  const suitesDir = suite(t, 'polyglot-js', { commit: 'abc123', tasks: { zipper: polyTask(spec) } });
  const ref = loadReference({ suite: 'polyglot-js', suiteHash: 'h1', tasks: ['zipper'], suitesDir });
  assert.deepEqual(ref.byTask.zipper.tests.titles, ['a b', 'c', 'd', 'e']);
  assert.equal(ref.byTask.zipper.tests.count, 4);
  assert.equal(ref.byTask.zipper.text, 'Haz un zipper.');
  assert.match(ref.source, /Aider-AI\/polyglot-benchmark.*abc123/);
});

test('polyglot sin spec legible: count null', (t) => {
  const suitesDir = suite(t, 'polyglot-js', { tasks: { zipper: polyTask(null) } });
  const ref = loadReference({ suite: 'polyglot-js', suiteHash: 'h1', tasks: ['zipper'], suitesDir });
  assert.equal(ref.byTask.zipper.tests.count, null);
  assert.equal(ref.byTask.zipper.tests.titles, null);
});

test('un enunciado de 10000 caracteres se recorta a 4000 más …', (t) => {
  const task = { 'task.json': JSON.stringify({ id: '02', name: 'X', statement: 'a'.repeat(10000) }), 'tests.jsonl': '' };
  const suitesDir = suite(t, 'codegolf-js', { tasks: { '02': task } });
  const { text } = loadReference({ suite: 'codegolf-js', suiteHash: 'h1', tasks: ['02'], suitesDir }).byTask['02'];
  assert.equal(text.length, 4001);
  assert.ok(text.endsWith('…'));
});

test('hash distinto, suite ausente y suite.json corrupto: sin referencia y con nota, sin lanzar', (t) => {
  const suitesDir = suite(t, 'codegolf-js', { hash: 'otro', tasks: { '02': golfTask([]) } });
  const wrong = loadReference({ suite: 'codegolf-js', suiteHash: 'h1', tasks: ['02'], suitesDir });
  assert.deepEqual(wrong.byTask, {});
  assert.match(wrong.note, /no coincide/);
  const missing = loadReference({ suite: 'polyglot-js', suiteHash: 'h1', tasks: ['zipper'], suitesDir });
  assert.deepEqual(missing.byTask, {});
  assert.match(missing.note, /no está importada/);
  writeFileSync(join(suitesDir, 'codegolf-js', 'suite.json'), '{roto');
  const broken = loadReference({ suite: 'codegolf-js', suiteHash: 'h1', tasks: ['02'], suitesDir });
  assert.deepEqual(broken.byTask, {});
  assert.ok(broken.note);
});

test('una tarea con task.json roto no impide las demás, y un id con .. no sale de la carpeta', (t) => {
  const suitesDir = suite(t, 'codegolf-js', { tasks: { '01': { 'task.json': '{roto', 'tests.jsonl': '' }, '02': golfTask([{ input: ['1'], output: 1 }]) } });
  const ref = loadReference({ suite: 'codegolf-js', suiteHash: 'h1', tasks: ['01', '02', '../../x'], suitesDir });
  assert.deepEqual(Object.keys(ref.byTask), ['02']);
});
