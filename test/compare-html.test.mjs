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

// ---- varios grupos: vista por modelo y colores por entidad ----
import { computeReport } from '../src/compare/assemble.mjs';

const mrec = (task, solved) => ({
  key: `s/${task}/r1/bare`, suite: 's', task, rep: 1, arm: 'bare', end: 'terminó', deliverable: solved ? 'pasa' : 'no_pasa',
  finalPass: solved, firstPassMs: solved ? 1000 : null, wallMs: 2000, testsPassed: solved ? 2 : 0, testsTotal: 2,
  metrics: { modelMs: 1000, tokensIn: 1, tokensOut: 10, tokensCache: 0 },
});
const mseries = (id, model, oks, suite, extra = {}) => ({
  id, name: id, model, arm: 'bare', suite, suiteHash: 'h1', promptVersion: 1, promptVariant: null,
  settings: { timeLimitSec: 900, thinking: 'medium', commandTimeoutSec: 600, reps: 1 },
  config: { bench: {}, model: { parameters: [] }, armInfo: { extensions: [], skills: [], known: true } },
  records: oks.map((ok, i) => mrec(`t${i + 1}`, ok)), ...extra,
});
const mgroup = (suite, label, list) => ({
  key: `${suite}`, suite, suiteHash: 'h1', label, series: list, tasks: list[0].records.map((r) => `${r.task}/r1`), dropped: [], warnings: [],
});
const flags = (n, ok) => Array.from({ length: n }, (_, i) => i < ok);
const twoGroups = (extra = {}) => computeReport({
  groups: [
    mgroup('codegolf-js', 'codegolf-js · enunciado resuelve', [mseries('resuelve-qwen4', 'qwen4', flags(30, 21), 'codegolf-js'), mseries('resuelve-otro', 'otro', flags(30, 25), 'codegolf-js')]),
    mgroup('polyglot-js', 'polyglot-js · enunciado por defecto', [mseries('polyglot-qwen4', 'qwen4', flags(48, 6), 'polyglot-js')]),
  ],
  warnings: [], ...extra,
}, { suitesDir: '/no/existe' });

test('con dos grupos hay un bloque por grupo con su etiqueta y los id son únicos', () => {
  const html = renderReport(twoGroups());
  assert.equal((html.match(/class="group"/g) ?? []).length, 2);
  assert.match(html, /codegolf-js · enunciado resuelve/);
  assert.match(html, /polyglot-js · enunciado por defecto/);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.match(html, /id="g0-capacidad"/);
  assert.match(html, /id="g1-capacidad"/);
});

test('la vista por modelo aparece solo con más de un grupo, y suma recuentos sin porcentaje', () => {
  const html = renderReport(twoGroups());
  assert.match(html, /<section id="por-modelo"/);
  assert.match(html, /27 de 78/);
  assert.match(html, /suma de recuentos/);
  const total = html.split('<tr>').map((row) => row.split('</tr>')[0]).find((row) => row.includes('Total del modelo'));
  assert.ok(total && !total.includes('%'));
  const one = computeReport({ groups: [mgroup('polyglot-js', 'p', [mseries('a', 'm', [true], 'polyglot-js')])], warnings: [] }, { suitesDir: '/no/existe' });
  assert.doesNotMatch(renderReport(one), /id="por-modelo"/);
  assert.doesNotMatch(renderReport(basic()), /id="por-modelo"/);
});

test('el mismo modelo tiene el mismo color en los dos grupos', () => {
  const html = renderReport(twoGroups(), { analyses: ['capacidad'] });
  const colorIn = (id) => {
    const section = html.slice(html.indexOf(`id="${id}"`));
    return /<rect x="\d+" y="12" width="[\d.]+" height="16" rx="3" fill="(var\(--s\d\))"/.exec(section)?.[1];
  };
  assert.ok(colorIn('g0-capacidad'));
  assert.equal(colorIn('g0-capacidad'), colorIn('g1-capacidad'));
});

test('desactivar un análisis lo quita de todos los grupos', () => {
  const html = renderReport(twoGroups(), { analyses: ['capacidad'] });
  assert.doesNotMatch(html, /-tiempo"/);
  assert.equal((html.match(/-capacidad"/g) ?? []).length, 2);
});

test('una etiqueta de grupo hostil se oculta y los avisos de huellas se escapan', () => {
  const report = twoGroups();
  report.groups[0].label = '<script>alert(1)</script>';
  report.byModel.warnings = ['<img src=x onerror=alert(1)>'];
  const html = renderReport(report);
  assert.doesNotMatch(html, /<script>alert|<img src=x/);
  assert.match(html, /oculto/);
  assert.match(html, /&lt;img src=x/);
});

test('más de 8 entidades lanza', () => {
  const report = twoGroups();
  report.entities = Array.from({ length: 9 }, (_, i) => `m${i}/bare`);
  assert.throws(() => renderReport(report), /8/);
});
