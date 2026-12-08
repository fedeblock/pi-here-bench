import test from 'node:test';
import assert from 'node:assert/strict';
import { computeMetrics } from '../src/compare/metrics.mjs';

let counter = 0;
const rec = (task, extra = {}) => {
  const { metrics, ...rest } = extra;
  return {
    key: `s/${task}/r1/bare`, suite: 's', task, rep: 1, arm: 'bare', end: 'terminó', deliverable: 'pasa',
    finalPass: true, firstPassMs: 10000, wallMs: 20000, testsPassed: 5, testsTotal: 5,
    metrics: { modelMs: 10000, tokensIn: 100, tokensOut: 500, tokensCache: 50, ...metrics },
    finishedAt: `2026-12-07T10:00:${String(counter++ % 60).padStart(2, '0')}Z`, ...rest,
  };
};
const fail = (task, extra = {}) => rec(task, { deliverable: 'no_pasa', finalPass: false, firstPassMs: null, testsPassed: 0, ...extra });
const serie = (id, records, model = id) => ({ id, name: id, model, records });
const aligned = (series, tasks) => ({ series, tasks: tasks ?? series[0].records.map((r) => `${r.task}/r1`), dropped: [], warnings: [] });
const walk = (value, visit) => {
  visit(value);
  if (value && typeof value === 'object') for (const inner of Object.values(value)) walk(inner, visit);
};

test('una ejecución cortada por tiempo que sí resolvió cuenta como resuelta, con su firstPassMs', () => {
  const m = computeMetrics(aligned([serie('a', [rec('t1', { end: 'sin_tiempo', firstPassMs: 157146, wallMs: 900000 })])]));
  const [a] = m.perSeries;
  assert.equal(a.solved, 1);
  assert.equal(a.timeouts, 1);
  assert.equal(a.firstPassSec.median, 157.146);
  assert.equal(a.failures.timeoutUnsolved, 0);
});

test('finalPass falso con deliverable pasa: resuelta, pero no con archivo final', () => {
  const [a] = computeMetrics(aligned([serie('a', [rec('t1', { finalPass: false })])])).perSeries;
  assert.equal(a.solved, 1);
  assert.equal(a.solvedFinal, 0);
  assert.equal(a.failures.finalFails, 1);
});

test('una serie sin resueltas no produce NaN, Infinity ni undefined', () => {
  const m = computeMetrics(aligned([serie('a', [fail('t1'), fail('t2', { end: 'sin_tiempo', wallMs: 900000 })])]));
  const [a] = m.perSeries;
  assert.equal(a.rate.value, 0);
  assert.equal(a.firstPassSec.median, null);
  assert.equal(a.tokensPerSolved, null);
  assert.equal(a.secPerSolved, null);
  walk(m, (v) => {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), `número no finito: ${v}`);
    assert.notEqual(v, undefined);
  });
});

test('modelMs 0 no entra en tok/s', () => {
  const [a] = computeMetrics(aligned([serie('a', [rec('t1', { metrics: { modelMs: 0 } })])])).perSeries;
  assert.equal(a.tokPerSec.n, 0);
  assert.equal(a.tokPerSec.median, null);
});

test('tok/s es tokensOut / modelMs en segundos', () => {
  const [a] = computeMetrics(aligned([serie('a', [rec('t1', { metrics: { tokensOut: 400, modelMs: 8000 } })])])).perSeries;
  assert.equal(a.tokPerSec.median, 50);
});

test('coste por solución suma todas las ejecuciones y divide por las resueltas', () => {
  // 2 resueltas (500 y 300 tokens) y un fallo (1200): (500+300+1200)/2 = 1000
  const [a] = computeMetrics(aligned([serie('a', [
    rec('t1', { metrics: { tokensOut: 500 } }), rec('t2', { metrics: { tokensOut: 300 } }), fail('t3', { metrics: { tokensOut: 1200 } }),
  ])])).perSeries;
  assert.equal(a.tokensPerSolved, 1000);
  // wallMs 20000 x 3 = 60 s / 2 resueltas
  assert.equal(a.secPerSolved, 30);
});

test('tokens de salida: las cortadas por tiempo y los errores del modelo no cuentan', () => {
  const [a] = computeMetrics(aligned([serie('a', [
    rec('t1', { metrics: { tokensOut: 100 } }),
    fail('t2', { end: 'sin_tiempo', metrics: { tokensOut: 0 } }),
    fail('t3', { end: 'error_modelo', metrics: { tokensOut: 0 } }),
    rec('t4', { metrics: { tokensOut: 300 } }),
  ])])).perSeries;
  assert.equal(a.tokensOut.n, 2);
  assert.equal(a.tokensOut.median, 200);
});

test('cada ejecución no resuelta va a una sola cubeta de fallo', () => {
  const [a] = computeMetrics(aligned([serie('a', [
    rec('t1'),
    fail('t2', { end: 'error_modelo' }),
    fail('t3', { end: 'sin_tiempo' }),
    fail('t4', { testsPassed: 0 }),
    fail('t5', { testsPassed: 3 }),
  ])])).perSeries;
  assert.deepEqual(a.failures, { timeoutUnsolved: 1, finalFails: 0, partial: 1, zero: 1, modelError: 1 });
  const unsolved = a.failures.timeoutUnsolved + a.failures.partial + a.failures.zero + a.failures.modelError;
  assert.equal(a.solved + unsolved, a.n);
});

test('la matriz tiene una fila por tarea y una celda por serie, en orden', () => {
  const m = computeMetrics(aligned([
    serie('a', [rec('t1'), fail('t2', { testsPassed: 2 })]),
    serie('b', [fail('t1', { end: 'sin_tiempo' }), fail('t2')]),
  ]));
  assert.deepEqual(m.matrix.map((row) => row.task), ['t1/r1', 't2/r1']);
  assert.deepEqual(m.matrix[0].cells.map((c) => [c.id, c.state]), [['a', 'pasa'], ['b', 'cortada']]);
  assert.deepEqual(m.matrix[1].cells.map((c) => [c.id, c.state, c.passed, c.total]), [['a', 'parcial', 2, 5], ['b', 'no_pasa', 0, 5]]);
});

test('14 y 13 de 48: la nota dice que los intervalos se solapan', () => {
  const many = (solved) => Array.from({ length: 48 }, (_, i) => (i < solved ? rec(`t${i}`) : fail(`t${i}`)));
  const m = computeMetrics(aligned([serie('a', many(14)), serie('b', many(13))]));
  assert.match(m.notes.capability, /se solapan/);
  assert.equal(m.perSeries[0].rate.value, 14 / 48);
});

test('tiempo perdido: solo las resueltas que llegaron al límite o cuyo archivo final falla', () => {
  const [a] = computeMetrics(aligned([serie('a', [
    rec('t1', { firstPassMs: 5000, wallMs: 20000 }), // terminó bien: no cuenta
    rec('t2', { firstPassMs: 5000, wallMs: 900000, end: 'sin_tiempo' }),
    rec('t3', { firstPassMs: 10000, wallMs: 40000, finalPass: false }),
  ])])).perSeries;
  assert.equal(a.wastedSec.n, 2);
  assert.equal(a.wastedSec.median, (895 + 30) / 2);
});

test('perSeries lleva arm y suite de la serie', () => {
  const [a] = computeMetrics(aligned([{ ...serie('a', [rec('t1')]), arm: 'superpowers', suite: 'polyglot-js' }])).perSeries;
  assert.equal(a.arm, 'superpowers');
  assert.equal(a.suite, 'polyglot-js');
});

test('la matriz solo acepta números en passed y total', () => {
  const forged = serie('a', [fail('t1', { testsPassed: '<img src=x onerror=1>', testsTotal: { x: 1 } })]);
  const { matrix } = computeMetrics(aligned([forged]));
  assert.deepEqual([matrix[0].cells[0].passed, matrix[0].cells[0].total], [0, 0]);
});
