import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alignSeries, loadSeries } from '../src/compare/load.mjs';

const manifestOf = (name, tasks, { suite = 'polyglot-js', hash = 'h1', prompt = 1, variant, model = 'ollama/m:q8', values = ['bare'], extra = {}, rehearsal } = {}) => ({
  experiment: {
    name, suites: [{ id: suite, tasks }], reps: 1, timeLimitSec: 900,
    fixed: { model, thinking: 'medium', autoReply: false, commandTimeoutSec: 600, ...extra },
    variable: 'preset', values, reference: values[0], presets: {},
  },
  suites: [{ id: suite, hash }],
  prompt: { version: prompt, ...(variant ? { variant } : {}) },
  ...(rehearsal ? { rehearsal } : {}),
});

const record = (suite, task, arm = 'bare', extra = {}) => ({
  key: `${suite}/${task}/r1/${arm}`, suite, task, rep: 1, arm, end: 'terminó', deliverable: 'pasa',
  finalPass: true, firstPassMs: 1000, wallMs: 2000, testsPassed: 1, testsTotal: 1,
  metrics: { modelMs: 1500, tokensIn: 1, tokensOut: 10, tokensCache: 0 }, finishedAt: '2026-12-07T10:00:00.000Z', ...extra,
});

function folder(t, name, { tasks, done = tasks, arms = ['bare'], ...options } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'compare-load-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, name);
  const suite = options.suite ?? 'polyglot-js';
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ manifest: manifestOf(name, tasks, { ...options, values: arms }), fingerprint: 'f' }));
  for (const task of done) {
    for (const arm of arms) {
      const run = join(dir, 'runs', suite, task, 'r1', arm);
      mkdirSync(run, { recursive: true });
      writeFileSync(join(run, 'record.json'), JSON.stringify(record(suite, task, arm)));
    }
  }
  return dir;
}

test('dos series con las mismas tareas se alinean', (t) => {
  const a = folder(t, 'a', { tasks: ['x', 'y'] });
  const b = folder(t, 'b', { tasks: ['x', 'y'] });
  const aligned = alignSeries(loadSeries([a, b]));
  assert.equal(aligned.series.length, 2);
  assert.deepEqual(aligned.tasks, ['x/r1', 'y/r1']);
  assert.deepEqual(aligned.dropped, []);
  assert.equal(aligned.series[0].model, 'm:q8');
  assert.equal(aligned.series[0].id, 'a');
});

test('una tarea que una serie no hizo se descarta y se lista', (t) => {
  const a = folder(t, 'a', { tasks: ['x', 'y'] });
  const b = folder(t, 'b', { tasks: ['x', 'y'], done: ['x'] });
  const aligned = alignSeries(loadSeries([a, b]));
  assert.deepEqual(aligned.tasks, ['x/r1']);
  assert.deepEqual(aligned.dropped, ['y/r1']);
  assert.equal(aligned.series[0].records.length, 1);
  assert.ok(aligned.warnings.some((w) => /parcial/i.test(w)));
});

test('suites distintas: se niega', (t) => {
  const a = folder(t, 'a', { tasks: ['x'] });
  const b = folder(t, 'b', { tasks: ['x'], suite: 'codegolf-js' });
  assert.throws(() => alignSeries(loadSeries([a, b])), /suite/);
});

test('huella de suite o enunciado distintos: se niega', (t) => {
  const a = folder(t, 'a', { tasks: ['x'] });
  assert.throws(() => alignSeries(loadSeries([a, folder(t, 'b', { tasks: ['x'], hash: 'h2' })])), /huella|versi/i);
  assert.throws(() => alignSeries(loadSeries([a, folder(t, 'c', { tasks: ['x'], prompt: 2 })])), /huella|versi/i);
});

test('un ensayo se rechaza', (t) => {
  const a = folder(t, 'a', { tasks: ['x'] });
  const b = folder(t, 'b', { tasks: ['x'], rehearsal: { upstream: 'falso' } });
  assert.throws(() => alignSeries(loadSeries([a, b])), /ensayo/);
});

test('sin tareas en común: se niega', (t) => {
  const a = folder(t, 'a', { tasks: ['x'] });
  const b = folder(t, 'b', { tasks: ['y'] });
  assert.throws(() => alignSeries(loadSeries([a, b])), /en común/);
});

test('ajustes distintos avisan pero no impiden', (t) => {
  const a = folder(t, 'a', { tasks: ['x'] });
  const b = folder(t, 'b', { tasks: ['x'], extra: { thinking: 'low' } });
  const aligned = alignSeries(loadSeries([a, b]));
  assert.ok(aligned.warnings.some((w) => /thinking/.test(w)));
});

test('una carpeta con dos brazos da dos series', (t) => {
  const a = folder(t, 'a', { tasks: ['x'], arms: ['bare', 'sp'] });
  const series = loadSeries([a]);
  assert.deepEqual(series.map((s) => s.id), ['a/bare', 'a/sp']);
});

test('carpeta sin manifest: error que nombra la carpeta', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'compare-load-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  assert.throws(() => loadSeries([join(base, 'nada')]), /nada/);
});

test('enunciados con otra variante (solve contra el de golf): se niega', (t) => {
  const golf = folder(t, 'a', { tasks: ['x'] });
  const solve = folder(t, 'b', { tasks: ['x'], variant: 'solve' });
  assert.throws(() => alignSeries(loadSeries([golf, solve])), /enunciado/i);
  assert.doesNotThrow(() => alignSeries(loadSeries([solve, folder(t, 'c', { tasks: ['x'], variant: 'solve' })])));
});
