import assert from 'node:assert/strict';
import test from 'node:test';
import { BenchBreakdown } from '../src/errors.mjs';
import { DEFAULT_TASKS } from '../src/experiment.mjs';
import { getSuite } from '../src/suites.mjs';

test('codegolf-js is registered with what the bench used to assume', () => {
  const suite = getSuite('codegolf-js');
  assert.deepEqual(suite.defaultTasks, DEFAULT_TASKS);
  assert.equal(suite.solutionFile({}), 'solution.js');
  assert.equal(suite.usesRhino, true);
  assert.deepEqual(suite.prompts, ['golf', 'solve', 'solve-tmp']);
  assert.deepEqual(suite.readAllow('/x'), []);
  for (const name of ['loadTask', 'buildPrompt', 'gradeFn', 'prepareWork']) assert.equal(typeof suite[name], 'function', name);
});

test('an unknown suite is a bench breakdown that names the known ones', () => {
  assert.throws(() => getSuite('nope'), (error) => error instanceof BenchBreakdown && /Suite desconocida `nope`: solo están codegolf-js/.test(error.message));
});
