import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { computeReport } from '../src/compare/assemble.mjs';
import { renderReport } from '../src/compare/html.mjs';
import { loadReference } from '../src/compare/reference.mjs';
import { hashSet } from '../src/sets/load.mjs';
import { describeRule } from '../src/sets/rules.mjs';
import { unpublishableSets } from '../src/sets/privacy.mjs';

const PROMPT = 'SENTINELA-PROMPT capital de España';
const EXPECTED = 'SENTINELA-ESPERADA';
const REFERENCE = 'SENTINELA-REFERENCIA';

function makeSets(t, meta = {}) {
  const root = mkdtempSync(join(tmpdir(), 'phb-priv-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sets = join(root, 'sets');
  const dir = join(sets, 'mi-set');
  const put = (rel, text) => {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  put('set.json', JSON.stringify(meta));
  put('tasks/t1/prompt.md', PROMPT);
  put('tasks/t1/check.json', JSON.stringify({ rules: [{ type: 'text', expected: EXPECTED }, { type: 'choice', options: ['A', 'B'], expected: 'B' }] }));
  put('tasks/t1/reference.txt', REFERENCE);
  return { sets, dir, put, hash: hashSet(dir) };
}

const rec = (task) => ({
  key: `s/${task}/r1/bare`, suite: 's', task, rep: 1, arm: 'bare', end: 'terminó', deliverable: 'pasa', finalPass: true, firstPassMs: 1000, wallMs: 2000,
  testsPassed: 2, testsTotal: 2, metrics: { modelMs: 1000, tokensIn: 1, tokensOut: 10, tokensCache: 0 },
});
const group = (hash) => ({
  key: 'mi-set', suite: 'mi-set', suiteHash: hash, label: 'mi-set', tasks: ['t1/r1'], dropped: [], warnings: [],
  series: [{
    id: 'a', name: 'a', model: 'qwen4', arm: 'bare', suite: 'mi-set', suiteHash: hash, promptVersion: 1, promptVariant: null,
    settings: { timeLimitSec: 900, thinking: 'medium', commandTimeoutSec: 600, reps: 1 },
    config: { bench: {}, model: { parameters: [] }, armInfo: { extensions: [], skills: [], known: true } },
    records: [rec('t1')],
  }],
});

test('reference de un set privado no incluye prompt, reglas ni respuestas', (t) => {
  const { sets, hash } = makeSets(t);
  const ref = loadReference({ suite: 'mi-set', suiteHash: hash, tasks: ['t1'], suitesDir: '/no/existe', setsDir: sets });
  assert.deepEqual(ref.byTask, {});
  assert.equal(ref.source, null);
  assert.match(ref.note, /set privado/);
  assert.ok(!JSON.stringify(ref).includes('SENTINELA'));
});

test('un set público incluye el prompt y las reglas pero no reference.txt', (t) => {
  const { sets, hash } = makeSets(t, { public: true });
  const ref = loadReference({ suite: 'mi-set', suiteHash: hash, tasks: ['t1'], suitesDir: '/no/existe', setsDir: sets });
  const task = ref.byTask.t1;
  assert.ok(task.text.includes(PROMPT));
  assert.equal(task.tests.count, 2);
  assert.ok(task.tests.titles.some((line) => line.includes(EXPECTED)));
  assert.ok(!JSON.stringify(ref).includes(REFERENCE));
  assert.match(ref.source, /set/i);
});

test('un set borrado, editado o con un id raro no da referencia ni rompe', (t) => {
  const { sets, dir } = makeSets(t, { public: true });
  const ask = (suite, hash, setsDir = sets) => loadReference({ suite, suiteHash: hash, tasks: ['t1', '../x'], suitesDir: '/no/existe', setsDir });
  assert.match(ask('no-existe', 'h').note, /sin referencia/);
  assert.match(ask('mi-set', 'otro-hash').note, /no coincide/);
  assert.match(ask('../x', 'h').note, /sin referencia/);
  assert.deepEqual(ask('mi-set', hashSet(dir)).byTask.t1.name, 't1');
  assert.equal(Object.keys(ask('mi-set', hashSet(dir)).byTask).length, 1, 'el id "../x" se descarta');
  assert.match(loadReference({ suite: 'mi-set', suiteHash: 'h', tasks: ['t1'], suitesDir: '/no/existe' }).note, /sin referencia/, 'sin setsDir');
});

test('compare con un set privado: el HTML no contiene un texto centinela del prompt, de las reglas ni de reference.txt', (t) => {
  const { sets, hash } = makeSets(t);
  const html = renderReport(computeReport({ groups: [group(hash)], warnings: [] }, { suitesDir: '/no/existe', setsDir: sets }));
  assert.ok(!html.includes('SENTINELA'));
  assert.match(html, /set privado/);
});

test('compare con un set público muestra el prompt y las reglas, nunca reference.txt', (t) => {
  const { sets, hash } = makeSets(t, { public: true });
  const html = renderReport(computeReport({ groups: [group(hash)], warnings: [] }, { suitesDir: '/no/existe', setsDir: sets }));
  assert.ok(html.includes(PROMPT));
  assert.ok(html.includes(EXPECTED));
  assert.ok(!html.includes(REFERENCE));
});

test('unpublishableSets nombra los sets privados o borrados y deja pasar las suites incluidas', (t) => {
  const priv = makeSets(t);
  const pub = makeSets(t, { public: true });
  assert.deepEqual(unpublishableSets(['codegolf-js', 'polyglot-js'], priv.sets), []);
  assert.deepEqual(unpublishableSets(['mi-set'], pub.sets), []);
  const refused = unpublishableSets(['codegolf-js', 'mi-set', 'fantasma'], priv.sets);
  assert.equal(refused.length, 2);
  assert.match(refused[0], /mi-set.*privado/);
  assert.match(refused[1], /fantasma.*ya no existe/);
  assert.equal(unpublishableSets(['mi-set'], pub.sets.replace('sets', 'otra')).length, 1);
});

test('describeRule resume cada tipo de regla', () => {
  assert.match(describeRule({ type: 'text', expected: 'Madrid' }), /Madrid/);
  assert.match(describeRule({ type: 'choice', options: ['A', 'B'], expected: 'B' }), /B/);
  assert.match(describeRule({ type: 'number', expected: 3.5, abs: 0.1 }), /3\.5/);
  assert.match(describeRule({ type: 'contains', all: ['x'], none: ['y'] }), /x.*y/);
  assert.match(describeRule({ type: 'regex', pattern: '^a', flags: 'i' }), /\^a/);
  assert.match(describeRule({ type: 'json', fields: { 'a.b': { type: 'text', expected: 'z' } } }), /a\.b/);
});

test('un set público muestra también las tareas con guiones al final o dobles', (t) => {
  const { sets, dir, put } = makeSets(t, { public: true });
  put('tasks/q1-/prompt.md', 'p');
  put('tasks/q1-/check.json', JSON.stringify({ rules: [{ type: 'text', expected: 'x' }] }));
  put('tasks/a--b/prompt.md', 'p');
  put('tasks/a--b/check.json', JSON.stringify({ rules: [{ type: 'text', expected: 'x' }] }));
  const ref = loadReference({ suite: 'mi-set', suiteHash: hashSet(dir), tasks: ['t1', 'q1-', 'a--b'], suitesDir: '/no/existe', setsDir: sets });
  assert.deepEqual(Object.keys(ref.byTask).sort(), ['a--b', 'q1-', 't1']);
});
