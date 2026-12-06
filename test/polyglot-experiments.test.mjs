import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { parseExperiment } from '../src/experiment.mjs';

const load = (name) => parseExperiment(JSON.parse(readFileSync(new URL(`../experiments/${name}.json`, import.meta.url), 'utf8')));

test('the four Polyglot series parse: 48 exercises, one repetition, the same limits, the model of each "resuelve" series', () => {
  const models = {
    'polyglot-qwen4': 'ollama/qwen4-bench:35b-a3b-nvfp4',
    'polyglot-qwen38-adaptado': 'ollama/qwen38-adaptado-bench:q8_0',
    'polyglot-qwen38-mlx': 'ollama/qwen38-bench:27b-mlx',
    'polyglot-inkling': 'ollama/inkling-bench:26b-a5b',
  };
  for (const [name, model] of Object.entries(models)) {
    const experiment = load(name);
    assert.equal(experiment.suites[0].id, 'polyglot-js', name);
    assert.equal(experiment.suites[0].tasks.length, 48, name);
    assert.deepEqual([experiment.reps, experiment.timeLimitSec, experiment.fixed.commandTimeoutSec, experiment.fixed.thinking], [1, 900, 600, 'medium'], name);
    assert.equal(experiment.fixed.model, model, name);
    const resuelve = JSON.parse(readFileSync(new URL(`../experiments/${name.replace('polyglot', 'resuelve')}.json`, import.meta.url), 'utf8'));
    assert.equal(resuelve.fixed.model, model, `${name} uses the same model as its "resuelve" series`);
  }
});

test('the smoke experiment is one exercise of 600 s on qwen4', () => {
  const smoke = load('humo-polyglot-qwen4');
  assert.deepEqual(smoke.suites, [{ id: 'polyglot-js', tasks: ['affine-cipher'] }]);
  assert.equal(smoke.timeLimitSec, 600);
  assert.equal(smoke.fixed.model, 'ollama/qwen4-bench:35b-a3b-nvfp4');
});
