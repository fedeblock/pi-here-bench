import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseExperiment } from '../src/experiment.mjs';
import { buildExperiments, DEFAULTS, slug, writeExperiments } from '../src/tui/experiments.mjs';

test('slug: minúsculas, guiones, sin bordes', () => {
  assert.equal(slug('qwen38-adaptado-bench:q8_0'), 'qwen38-adaptado-bench-q8-0');
  assert.equal(slug('  Inkling:26B/a5b  '), 'inkling-26b-a5b');
});

test('dos modelos por dos suites dan cuatro experimentos válidos con nombres distintos', () => {
  const list = buildExperiments({
    models: ['qwen4-bench:q8_0', 'inkling-bench:26b-a5b'],
    suites: [{ id: 'polyglot-js', tasks: 'default' }, { id: 'codegolf-js', tasks: 'default' }],
    settings: DEFAULTS,
  });
  assert.equal(list.length, 4);
  assert.equal(new Set(list.map((item) => item.name)).size, 4);
  for (const { name, experiment } of list) {
    assert.equal(experiment.name, name);
    assert.doesNotThrow(() => parseExperiment(JSON.parse(JSON.stringify(experiment))));
  }
  const first = list[0].experiment;
  assert.equal(first.fixed.model, 'ollama/qwen4-bench:q8_0');
  assert.deepEqual(first.values, ['bare']);
  assert.equal(first.variable, 'preset');
  assert.equal(first.timeLimitSec, 900);
});

test('los ajustes se aplican', () => {
  const [{ experiment }] = buildExperiments({
    models: ['m:q8'], suites: [{ id: 'polyglot-js', tasks: 'default' }],
    settings: { ...DEFAULTS, reps: 2, timeLimitSec: 600, commandTimeoutSec: 300, thinking: 'low' },
  });
  assert.equal(experiment.reps, 2);
  assert.equal(experiment.timeLimitSec, 600);
  assert.equal(experiment.fixed.commandTimeoutSec, 300);
  assert.equal(experiment.fixed.thinking, 'low');
});

test('modelos que chocan tras slug lanzan', () => {
  assert.throws(() => buildExperiments({
    models: ['a:b', 'a-b'], suites: [{ id: 'polyglot-js', tasks: 'default' }], settings: DEFAULTS,
  }), /repetid|chocan|mismo nombre/i);
});

test('writeExperiments escribe, repite sin cambios y no pisa un archivo distinto', (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'tui-exp-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const list = buildExperiments({ models: ['m:q8'], suites: [{ id: 'polyglot-js', tasks: 'default' }], settings: DEFAULTS });
  const [path] = writeExperiments(list, join(dir, 'generados'));
  assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), list[0].experiment);
  assert.doesNotThrow(() => writeExperiments(list, join(dir, 'generados')));
  writeFileSync(path, '{"otro": true}');
  assert.notEqual(writeExperiments(list, join(dir, 'generados'))[0], path);
  assert.equal(readFileSync(path, 'utf8'), '{"otro": true}');
});

test('otros ajustes con el mismo nombre crean la serie -2 y repetirlos la reanuda', (t) => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'tui-exp-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const make = (timeLimitSec) => buildExperiments({ models: ['m:q8'], suites: [{ id: 'polyglot-js', tasks: 'default' }], settings: { ...DEFAULTS, timeLimitSec } });
  const [first] = writeExperiments(make(900), dir);
  const [second] = writeExperiments(make(1800), dir);
  assert.notEqual(first, second);
  assert.match(second, /-2\.json$/);
  assert.equal(JSON.parse(readFileSync(second, 'utf8')).name, 'polyglot-js-m-q8-2');
  assert.equal(JSON.parse(readFileSync(first, 'utf8')).timeLimitSec, 900);
  assert.equal(writeExperiments(make(1800), dir)[0], second);
});
