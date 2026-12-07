import test from 'node:test';
import assert from 'node:assert/strict';
import { homedir, hostname, userInfo } from 'node:os';
import { ANALYSES, renderReport } from '../src/compare/html.mjs';
import { computeMetrics } from '../src/compare/metrics.mjs';

let tick = 0;
const rec = (task, extra = {}) => {
  const { metrics, ...rest } = extra;
  return {
    task, rep: 1, arm: 'bare', end: 'terminó', deliverable: 'pasa', finalPass: true, firstPassMs: 10000, wallMs: 20000,
    testsPassed: 5, testsTotal: 5, metrics: { modelMs: 10000, tokensIn: 100, tokensOut: 500, tokensCache: 50, ...metrics },
    finishedAt: `t${tick++}`, ...rest,
  };
};
const fail = (task, extra = {}) => rec(task, { deliverable: 'no_pasa', finalPass: false, firstPassMs: null, testsPassed: 1, ...extra });

const metricsOf = (specs, tasks = ['t1', 't2', 't3']) => {
  const series = specs.map(([id, model, records]) => ({ id, name: id, model, records }));
  return computeMetrics({ series, tasks: tasks.map((task) => `${task}/r1`), dropped: [], warnings: [] });
};
const basic = () => metricsOf([
  ['a', 'qwen3.8:q8_0', [rec('t1'), rec('t2'), fail('t3')]],
  ['b', 'inkling-bench:26b', [rec('t1'), fail('t2', { end: 'sin_tiempo' }), fail('t3')]],
]);

test('hay una sección por análisis pedido y ninguna más', () => {
  const html = renderReport(basic(), { analyses: ['capacidad', 'tokens'] });
  assert.equal((html.match(/<section id="/g) ?? []).length, 2);
  assert.match(html, /<section id="capacidad"/);
  assert.match(html, /<section id="tokens"/);
  assert.doesNotMatch(html, /<section id="tiempo"/);
});

test('por omisión están todos los análisis', () => {
  const html = renderReport(basic());
  for (const name of ANALYSES) assert.match(html, new RegExp(`<section id="${name}"`));
});

test('un análisis desconocido lanza', () => {
  assert.throws(() => renderReport(basic(), { analyses: ['otro'] }), /otro/);
});

test('nombres con HTML se ocultan y los válidos con : y . se muestran', () => {
  const html = renderReport(metricsOf([
    ['a', '<script>alert(1)</script>', [rec('t1')]],
    ['b', 'qwen3.8:q8_0', [rec('t1')]],
  ], ['t1']));
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;oculto&gt;|<oculto>|oculto/);
  assert.match(html, /qwen3\.8:q8_0/);
});

test('no se cuelan rutas, usuario ni equipo, ni siquiera en un nombre de tarea', () => {
  const sneaky = `${homedir()}/x`;
  const html = renderReport(metricsOf([['a', 'm', [rec(sneaky)]], ['b', 'm2', [rec(sneaky)]]], [sneaky]));
  for (const secret of [homedir(), userInfo().username, hostname()]) {
    assert.ok(!html.includes(secret), `el HTML contiene ${secret}`);
  }
});

test('sin recursos externos ni scripts remotos', () => {
  const html = renderReport(basic());
  assert.doesNotMatch(html, /<script[^>]*src/i);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.doesNotMatch(html, /@import/);
});

test('una serie sin resueltas se dibuja sin NaN, undefined ni Infinity', () => {
  const html = renderReport(metricsOf([
    ['a', 'm1', [fail('t1'), fail('t2')]],
    ['b', 'm2', [rec('t1'), rec('t2')]],
  ], ['t1', 't2']));
  assert.doesNotMatch(html, /NaN|undefined|Infinity/);
  assert.match(html, /sin datos/);
});

test('cada análisis lleva su tabla y su nota de qué no se puede concluir', () => {
  const html = renderReport(basic());
  assert.equal((html.match(/<table/g) ?? []).length >= ANALYSES.length, true);
  assert.match(html, /No se puede concluir/);
});
