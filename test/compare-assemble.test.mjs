import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { computeReport } from '../src/compare/assemble.mjs';

const record = (task, solved) => ({
  key: `s/${task}/r1/bare`, suite: 's', task, rep: 1, arm: 'bare', end: 'terminó', deliverable: solved ? 'pasa' : 'no_pasa',
  finalPass: solved, firstPassMs: solved ? 1000 : null, wallMs: 2000, testsPassed: solved ? 2 : 0, testsTotal: 2,
  metrics: { modelMs: 1000, tokensIn: 1, tokensOut: 10, tokensCache: 0 },
});

const config = (digest = 'a'.repeat(64)) => ({
  bench: {}, pi: '1.7.0', ollama: '0.40', node: 'v24',
  model: { digest, quantization: 'Q8_0', contextLength: 65536, parameters: [] },
  armInfo: { preset: 'bare', extensions: [], skills: [], known: true },
});

const series = (id, model, solvedOf, { arm = 'bare', suite = 'polyglot-js', digest } = {}) => ({
  id, name: id, model, arm, suite, suiteHash: 'h1', promptVersion: 1, promptVariant: null,
  settings: { timeLimitSec: 900, thinking: 'medium', commandTimeoutSec: 600, reps: 1 }, config: config(digest),
  records: solvedOf.map((ok, i) => record(`t${i + 1}`, ok)),
});

const group = (suite, label, list) => ({
  key: `${suite}|h1|1|`, suite, suiteHash: 'h1', label, series: list,
  tasks: list[0].records.map((r) => `${r.task}/r1`), dropped: [], warnings: [],
});

const golfOf = (n, ok) => Array.from({ length: n }, (_, i) => i < ok);

test('dos grupos con un modelo en ambos: una fila por serie y un total que suma recuentos, sin porcentaje', () => {
  const golf = group('codegolf-js', 'codegolf-js · enunciado por defecto', [series('resuelve-qwen4', 'qwen4', golfOf(30, 21), { suite: 'codegolf-js' })]);
  const poly = group('polyglot-js', 'polyglot-js · enunciado por defecto', [series('polyglot-qwen4', 'qwen4', golfOf(48, 6))]);
  const report = computeReport({ groups: [golf, poly], warnings: [] }, { suitesDir: '/no/existe' });
  assert.equal(report.groups.length, 2);
  assert.equal(report.byModel.rows.length, 2);
  assert.deepEqual(report.byModel.rows.map((r) => [r.model, r.solved, r.n]), [['qwen4', 21, 30], ['qwen4', 6, 48]]);
  assert.deepEqual(report.byModel.totals, [{ model: 'qwen4', arm: 'bare', solved: 27, n: 78 }]);
  assert.ok(!JSON.stringify(report.byModel.totals).includes('rate'));
});

test('un solo grupo: byModel es null', () => {
  const only = group('polyglot-js', 'p', [series('a', 'm1', [true]), series('b', 'm2', [false])]);
  assert.equal(computeReport({ groups: [only], warnings: [] }, { suitesDir: '/no/existe' }).byModel, null);
});

test('dos series del mismo modelo y brazo en un grupo: sin total para ese modelo', () => {
  const g1 = group('codegolf-js', 'g1', [series('a1', 'm', [true], { suite: 'codegolf-js' }), series('a2', 'm', [true], { suite: 'codegolf-js' })]);
  const g2 = group('polyglot-js', 'g2', [series('b', 'm', [true])]);
  const { byModel } = computeReport({ groups: [g1, g2], warnings: [] }, { suitesDir: '/no/existe' });
  assert.deepEqual(byModel.totals, []);
  assert.equal(byModel.rows.length, 3);
});

test('mismo modelo con dos huellas: aviso', () => {
  const g1 = group('codegolf-js', 'g1', [series('a', 'm', [true], { suite: 'codegolf-js', digest: 'a'.repeat(64) })]);
  const g2 = group('polyglot-js', 'g2', [series('b', 'm', [true], { digest: 'b'.repeat(64) })]);
  const { byModel } = computeReport({ groups: [g1, g2], warnings: [] }, { suitesDir: '/no/existe' });
  assert.ok(byModel.warnings.some((w) => /m/.test(w) && /huellas/.test(w) && w.includes('aaaaaaaaaaaa') && w.includes('bbbbbbbbbbbb')));
});

test('más de 8 combinaciones de modelo y brazo: lanza', () => {
  const many = Array.from({ length: 9 }, (_, i) => series(`s${i}`, `m${i}`, [true]));
  assert.throws(() => computeReport({ groups: [group('polyglot-js', 'p', many)], warnings: [] }, { suitesDir: '/no/existe' }), /8/);
});

test('entities sigue el orden de primera aparición', () => {
  const g1 = group('codegolf-js', 'g1', [series('a', 'zeta', [true], { suite: 'codegolf-js' }), series('b', 'alfa', [true], { suite: 'codegolf-js' })]);
  const g2 = group('polyglot-js', 'g2', [series('c', 'alfa', [true]), series('d', 'nuevo', [true])]);
  assert.deepEqual(computeReport({ groups: [g1, g2], warnings: [] }, { suitesDir: '/no/existe' }).entities, ['zeta/bare', 'alfa/bare', 'nuevo/bare']);
});

test('la referencia se pide por tarea sin /rN y con la suite del grupo; la configuración, una tabla por grupo', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'assemble-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const folder = join(base, 'polyglot-js', 'tasks', 't1');
  mkdirSync(join(folder, 'hidden'), { recursive: true });
  writeFileSync(join(base, 'polyglot-js', 'suite.json'), JSON.stringify({ id: 'polyglot-js', hash: 'h1', commit: 'c1' }));
  writeFileSync(join(folder, 'task.json'), JSON.stringify({ id: 't1', name: 'T1', instructions: 'hazlo', solutionFile: 'a.js', specFile: 'a.spec.js' }));
  writeFileSync(join(folder, 'hidden', 'a.spec.js'), "test('uno', () => {});");
  const g = group('polyglot-js', 'p', [series('a', 'm', [true])]);
  const report = computeReport({ groups: [g], warnings: ['aviso'] }, { suitesDir: base });
  assert.equal(report.groups[0].reference.byTask.t1.tests.count, 1);
  assert.equal(report.groups[0].label, 'p');
  assert.equal(report.config.groups.length, 1);
  assert.equal(report.config.groups[0].table.columns[0].id, 'a');
  assert.deepEqual(report.warnings, ['aviso']);
});

test('dos series del mismo modelo y brazo en un grupo tienen entidades distintas, y cuentan para el tope', () => {
  const g = group('polyglot-js', 'p', [series('m1-a', 'm', [true]), series('m1-b', 'm', [true])]);
  const report = computeReport({ groups: [g], warnings: [] }, { suitesDir: '/no/existe' });
  assert.equal(report.entities.length, 2);
  const [a, b] = report.groups[0].perSeries;
  assert.notEqual(a.entity, b.entity);
  const nine = Array.from({ length: 9 }, (_, i) => series(`s${i}`, 'm', [true]));
  assert.throws(() => computeReport({ groups: [group('polyglot-js', 'p', nine)], warnings: [] }, { suitesDir: '/no/existe' }), /8/);
});
