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

// ---- referencia de tests y configuración ----
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

function suitesWith(t, suite, tasks, { commit = 'c1' } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'html-ref-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, suite), { recursive: true });
  writeFileSync(join(base, suite, 'suite.json'), JSON.stringify({ id: suite, hash: 'h1', commit }));
  for (const [id, files] of Object.entries(tasks)) {
    mkdirSync(join(base, suite, 'tasks', id, 'hidden'), { recursive: true });
    for (const [file, content] of Object.entries(files)) writeFileSync(join(base, suite, 'tasks', id, file), content);
  }
  return base;
}
const polyTask = (instructions, titles) => ({
  'task.json': JSON.stringify({ id: 't1', name: 'Tarea uno', instructions, solutionFile: 'a.js', specFile: 'a.spec.js' }),
  'hidden/a.spec.js': titles.map((title) => `test(${JSON.stringify(title)}, () => {});`).join('\n'),
});
const oneGroup = (suitesDir, extra = {}) => computeReport({
  groups: [mgroup('polyglot-js', 'polyglot-js · enunciado por defecto', [mseries('a', 'qwen4', [true, false], 'polyglot-js', extra)])],
  warnings: [],
}, { suitesDir });

test('por tarea trae un details por tarea con enunciado, tests, resultados por serie y fuente', (t) => {
  const dir = suitesWith(t, 'polyglot-js', { t1: polyTask('Haz el zipper.', ['sube', 'baja']), t2: polyTask('Otra.', ['x']) }, { commit: 'abc123' });
  const html = renderReport(oneGroup(dir), { analyses: ['por-tarea'] });
  assert.equal((html.match(/<details class="task"/g) ?? []).length, 2);
  assert.match(html, /Tarea uno/);
  assert.match(html, /Haz el zipper\./);
  assert.match(html, /2 tests/);
  assert.match(html, /<li>sube<\/li>/);
  assert.match(html, /a 2\/2/);
  assert.match(html, /Aider-AI\/polyglot-benchmark[^<]*abc123/);
});

test('títulos y enunciados con HTML se escapan y no pueden cerrar el pre', (t) => {
  const dir = suitesWith(t, 'polyglot-js', { t1: polyTask('</pre><script>alert(1)</script>', ['<img src=x onerror=1>']), t2: polyTask('ok', ['y']) });
  const html = renderReport(oneGroup(dir), { analyses: ['por-tarea'] });
  assert.doesNotMatch(html, /<script>alert|<img src=x/);
  assert.match(html, /&lt;\/pre&gt;&lt;script&gt;/);
});

test('más de 60 títulos se cortan con … y N más', (t) => {
  const titles = Array.from({ length: 70 }, (_, i) => `caso ${i}`);
  const dir = suitesWith(t, 'polyglot-js', { t1: polyTask('x', titles), t2: polyTask('y', ['z']) });
  const html = renderReport(oneGroup(dir), { analyses: ['por-tarea'] });
  assert.equal((html.match(/<li>caso /g) ?? []).length, 60);
  assert.match(html, /… y 10 más/);
});

test('sin suite importada: sin referencia y con la nota, sin romper', () => {
  const html = renderReport(oneGroup('/no/existe'), { analyses: ['por-tarea'] });
  assert.match(html, /sin referencia/);
  assert.match(html, /no está importada/);
});

test('golf muestra casos de prueba como entrada → salida', (t) => {
  const task = { 'task.json': JSON.stringify({ id: '02', name: 'Suma', statement: 'Suma dos.' }), 'tests.jsonl': '{"input":["1","9"],"output":10}\n{"input":["2","9"],"output":11}' };
  const dir = suitesWith(t, 'codegolf-js', { t1: task, t2: task });
  const report = computeReport({ groups: [mgroup('codegolf-js', 'g', [mseries('a', 'm', [true, true], 'codegolf-js')])], warnings: [] }, { suitesDir: dir });
  const html = renderReport(report, { analyses: ['por-tarea'] });
  assert.match(html, /2 tests/);
  assert.match(html, /1 9 → 10/);
});

const withExtension = {
  arm: 'superpowers',
  config: {
    bench: { commit: 'c0ffee1234567', dirty: false }, pi: '1.7.0', ollama: '0.40.19', node: 'v24.18.0',
    model: { digest: 'a'.repeat(64), quantization: 'Q8_0', contextLength: 65536, parameters: ['temperature 0.8'] },
    armInfo: {
      preset: 'superpowers', thinking: 'medium', autoReply: false, tools: ['read'], known: true,
      extensions: [{ package: '@tsubus/pi-superpowers', version: '7.0.2', hash: 'b'.repeat(64) }],
      skills: [{ name: 'brainstorming', hash: 'c'.repeat(64) }],
    },
  },
};

test('configuracion: una columna por serie, extensiones y skills con versión y huella, y ≠ donde difieren', () => {
  const report = computeReport({
    groups: [mgroup('polyglot-js', 'p', [mseries('bare', 'qwen4', [true], 'polyglot-js'), mseries('sp', 'qwen4', [true], 'polyglot-js', withExtension)])],
    warnings: [],
  }, { suitesDir: '/no/existe' });
  const html = renderReport(report, { analyses: ['configuracion'] });
  assert.match(html, /<section id="configuracion"/);
  assert.match(html, /@tsubus\/pi-superpowers 7\.0\.2 \(bbbbbbbbbbbb\)/);
  assert.match(html, /brainstorming \(cccccccccccc\)/);
  assert.match(html, /<tr class="differs"><td>≠ Extensiones/);
  assert.match(html, /Diferencias: [^<]*Extensiones/);
  assert.doesNotMatch(html, /\/Users\/|~\/|piArgs/);
});

test('configuracion: valores hostiles salen ocultos y sin el análisis la sección no aparece', () => {
  const hostile = { ...withExtension, config: { ...withExtension.config, armInfo: { ...withExtension.config.armInfo, extensions: [{ package: '<script>x</script>', version: '1', hash: 'abcdef12' }] } } };
  const report = computeReport({ groups: [mgroup('polyglot-js', 'p', [mseries('sp', 'qwen4', [true], 'polyglot-js', hostile)])], warnings: [] }, { suitesDir: '/no/existe' });
  assert.doesNotMatch(renderReport(report, { analyses: ['configuracion'] }), /<script>x/);
  assert.doesNotMatch(renderReport(report, { analyses: ['capacidad'] }), /id="configuracion"/);
});

test('los tests pasados de una tarea se escapan aunque el registro traiga texto', (t) => {
  const dir = suitesWith(t, 'polyglot-js', { t1: polyTask('x', ['a']), t2: polyTask('y', ['b']) });
  const report = oneGroup(dir);
  report.groups[0].matrix[0].cells[0].passed = '<img src=x onerror=1>';
  report.groups[0].matrix[0].cells[0].total = '<b>';
  const html = renderReport(report, { analyses: ['por-tarea'] });
  assert.doesNotMatch(html, /<img src=x|<b>/);
});

test('dos series del mismo modelo y brazo en un grupo se distinguen por color', () => {
  const g = mgroup('polyglot-js', 'p', [mseries('m1-a', 'm', [true], 'polyglot-js'), mseries('m1-b', 'm', [true], 'polyglot-js')]);
  const html = renderReport(computeReport({ groups: [g], warnings: [] }, { suitesDir: '/no/existe' }), { analyses: ['capacidad'] });
  const colors = [...html.matchAll(/class="sw" style="background:(var\(--s\d\))"/g)].map((m) => m[1]);
  assert.equal(colors.length, 2);
  assert.notEqual(colors[0], colors[1]);
});

test('la vista por modelo habla de corridas, no de tareas', () => {
  const html = renderReport(twoGroups());
  assert.match(html, /27 de 78 corridas/);
  assert.doesNotMatch(html, /78 tareas/);
});
