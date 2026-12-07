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

// ---- varias suites, configuración y grupos ----
import { alignGroups, groupSeries } from '../src/compare/load.mjs';

function multi(t, name, { suites, arms = [{ id: 'bare' }], manifestExtra = {}, skip = [] }) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'compare-multi-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const dir = join(base, name);
  mkdirSync(dir, { recursive: true });
  const manifest = {
    experiment: {
      name, suites: suites.map((s) => ({ id: s.id, tasks: s.tasks })), reps: 1, timeLimitSec: 900,
      fixed: { model: 'ollama/m:q8', thinking: 'medium', autoReply: false, commandTimeoutSec: 600 },
      variable: 'preset', values: arms.map((a) => a.id), reference: arms[0].id, presets: {},
    },
    suites: suites.map((s) => ({ id: s.id, hash: s.hash ?? `h-${s.id}` })),
    prompt: { version: 1 },
    ...manifestExtra,
  };
  if (manifestExtra.arms === undefined && arms.some((a) => a.preset)) manifest.arms = arms;
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ manifest, fingerprint: 'f' }));
  for (const s of suites) {
    for (const task of s.tasks) {
      if (skip.includes(`${s.id}/${task}`)) continue;
      for (const arm of arms) {
        const run = join(dir, 'runs', s.id, task, 'r1', arm.id);
        mkdirSync(run, { recursive: true });
        writeFileSync(join(run, 'record.json'), JSON.stringify(record(s.id, task, arm.id)));
      }
    }
  }
  return dir;
}

const TWO = [{ id: 'polyglot-js', tasks: ['x', 'y'] }, { id: 'codegolf-js', tasks: ['01', '02'] }];

test('una carpeta con dos suites da una serie por suite, con sus registros', (t) => {
  const dir = multi(t, 'mix', { suites: TWO, skip: ['codegolf-js/02'] });
  const series = loadSeries([dir]);
  assert.deepEqual(series.map((s) => s.id).sort(), ['mix/codegolf-js', 'mix/polyglot-js']);
  const golf = series.find((s) => s.suite === 'codegolf-js');
  const poly = series.find((s) => s.suite === 'polyglot-js');
  assert.equal(golf.records.length, 1);
  assert.equal(poly.records.length, 2);
  assert.equal(golf.partial, true);
  assert.equal(poly.partial, false);
  assert.ok(golf.records.every((r) => r.suite === 'codegolf-js'));
});

test('una carpeta de una suite y un brazo conserva su id de siempre', (t) => {
  const [one] = loadSeries([multi(t, 'solo', { suites: [TWO[0]] })]);
  assert.equal(one.id, 'solo');
});

test('config trae versiones y huellas y nada de rutas', (t) => {
  const dir = multi(t, 'sp', {
    suites: [TWO[0]],
    arms: [{
      id: 'bare', preset: 'bare', thinking: 'medium', autoReply: false, tools: ['read'],
      piArgs: ['--extension', '~/.pi/x'],
      extensions: [{ path: '~/.pi/x', package: '@tsubus/pi-superpowers', version: '7.0.2', hash: 'abc' }],
      skills: [{ name: 'brainstorming', path: '~/.pi/y', hash: 'def' }],
    }],
    manifestExtra: { pi: { version: '1.7.0' }, ollama: { version: '0.40', server: ['--x /Users/a'] }, node: { version: 'v24' }, bench: { commit: 'c0ffee', dirty: false }, model: { name: 'ollama/m:q8', digest: 'd1', quantization: 'Q8_0', contextLength: 65536, parameters: ['temperature 1'], piEntry: { x: '/Users/a' } } },
  });
  const [one] = loadSeries([dir]);
  const text = JSON.stringify(one.config);
  assert.ok(!text.includes('~/') && !text.includes('/Users/') && !text.includes('piArgs'));
  assert.ok(text.includes('7.0.2'));
  assert.equal(one.config.armInfo.extensions[0].package, '@tsubus/pi-superpowers');
  assert.equal(one.config.armInfo.skills[0].name, 'brainstorming');
  assert.equal(one.config.pi, '1.7.0');
  assert.equal(one.config.model.digest, 'd1');
});

test('config con un manifiesto antiguo no lanza', (t) => {
  const [one] = loadSeries([multi(t, 'old', { suites: [TWO[0]] })]);
  assert.equal(one.config.pi, undefined);
  assert.equal(one.config.model.digest, undefined);
  assert.deepEqual(one.config.armInfo.extensions, []);
  assert.deepEqual(one.config.armInfo.skills, []);
});

test('groupSeries separa por suite, huella, versión y variante', (t) => {
  const series = [
    ...loadSeries([multi(t, 'a', { suites: [TWO[0]] })]),
    ...loadSeries([multi(t, 'b', { suites: [TWO[0]] })]),
    ...loadSeries([multi(t, 'c', { suites: [{ ...TWO[0], hash: 'otra' }] })]),
    ...loadSeries([multi(t, 'd', { suites: [TWO[1]] })]),
  ];
  const groups = groupSeries(series);
  assert.equal(groups.length, 3);
  assert.deepEqual(groups.map((g) => g.series.length).sort(), [1, 1, 2]);
  const labels = groups.map((g) => g.label);
  assert.equal(new Set(labels).size, 3);
  assert.ok(labels.some((l) => /huella/.test(l)));
  assert.ok(labels.some((l) => /codegolf-js · enunciado por defecto/.test(l)));
});

test('alignGroups alinea cada grupo por separado', (t) => {
  const dir = multi(t, 'mix', { suites: TWO, skip: ['polyglot-js/y'] });
  const other = multi(t, 'otro', { suites: [TWO[0]] });
  const { groups } = alignGroups(loadSeries([dir, other]));
  assert.equal(groups.length, 2);
  const poly = groups.find((g) => g.suite === 'polyglot-js');
  const golf = groups.find((g) => g.suite === 'codegolf-js');
  assert.equal(poly.series.length, 2);
  assert.deepEqual(poly.tasks, ['x/r1']);
  assert.deepEqual(golf.tasks, ['01/r1', '02/r1']);
  assert.ok(poly.label && golf.label);
});

test('alignGroups: un grupo sin tareas comunes lanza, y un ensayo también', (t) => {
  const a = multi(t, 'a', { suites: [{ id: 'polyglot-js', tasks: ['x'] }] });
  const b = multi(t, 'b', { suites: [{ id: 'polyglot-js', tasks: ['y'] }] });
  assert.throws(() => alignGroups(loadSeries([a, b])), /en común/);
  const r = multi(t, 'r', { suites: [TWO[0]], manifestExtra: { rehearsal: { upstream: 'falso' } } });
  assert.throws(() => alignGroups(loadSeries([r])), /ensayo/);
  assert.throws(() => alignGroups([]), /No hay series/);
});

test('una carpeta de dos suites a mitad de corrida se compara: el grupo sin corridas se descarta con aviso', (t) => {
  const dir = multi(t, 'mitad', { suites: TWO, skip: ['polyglot-js/x', 'polyglot-js/y'] });
  const { groups, warnings } = alignGroups(loadSeries([dir]));
  assert.equal(groups.length, 1);
  assert.equal(groups[0].suite, 'codegolf-js');
  assert.ok(warnings.some((w) => /polyglot-js/.test(w) && /sin corridas/.test(w)));
});

test('si ningún grupo tiene corridas sigue lanzando', (t) => {
  const dir = multi(t, 'vacia', { suites: [TWO[0]], skip: ['polyglot-js/x', 'polyglot-js/y'] });
  assert.throws(() => alignGroups(loadSeries([dir])), /en común/);
});
