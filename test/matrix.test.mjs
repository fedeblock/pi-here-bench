import test from 'node:test';
import assert from 'node:assert/strict';
import { ExperimentError } from '../src/errors.mjs';
import { plan, safeSegment } from '../src/matrix.mjs';

const experiment = (overrides = {}) => ({
  name: 'x', suites: [{ id: 'codegolf-js', tasks: ['02', '05'] }], reps: 2, ...overrides,
});
const arms = [{ id: 'bare' }, { id: 'superpowers' }];

test('2 arms, 2 tasks, 2 reps: 8 runs, repetition then task then arm, arms shifted by task and repetition', () => {
  const runs = plan(experiment(), arms);
  assert.deepEqual(runs.map((run) => run.key), [
    'codegolf-js/02/r1/bare', 'codegolf-js/02/r1/superpowers',
    'codegolf-js/05/r1/superpowers', 'codegolf-js/05/r1/bare',
    'codegolf-js/02/r2/superpowers', 'codegolf-js/02/r2/bare',
    'codegolf-js/05/r2/bare', 'codegolf-js/05/r2/superpowers',
  ]);
  assert.equal(new Set(runs.map((run) => run.key)).size, 8);
  assert.deepEqual(runs[2], { key: 'codegolf-js/05/r1/superpowers', suite: 'codegolf-js', task: '05', rep: 1, arm: arms[1] });
});

test('three arms rotate one place per block', () => {
  const three = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const order = plan(experiment({ reps: 1, suites: [{ id: 's', tasks: ['01', '02', '03'] }] }), three)
    .map((run) => run.arm.id).join('');
  assert.equal(order, 'abcbcacab');
});

test('every suite is planned, in order', () => {
  const runs = plan(experiment({ reps: 1, suites: [{ id: 's1', tasks: ['01'] }, { id: 's2', tasks: ['01'] }] }), arms);
  assert.deepEqual(runs.map((run) => run.key), ['s1/01/r1/bare', 's1/01/r1/superpowers', 's2/01/r1/superpowers', 's2/01/r1/bare']);
});

test('ids that are not safe path segments are refused', () => {
  for (const bad of ['..', '.', '', 'a/b', 'a\\b', '.hidden', 'x.partial', 'a b', 'ñ', 'a\0b', 'x'.repeat(101)]) {
    assert.throws(() => safeSegment(bad, 'id'), ExperimentError, JSON.stringify(bad));
  }
  for (const good of ['02', 'bare', 'super-powers_1.2', 'true']) assert.equal(safeSegment(good, 'id'), good);
  assert.throws(() => plan(experiment({ suites: [{ id: '../x', tasks: ['02'] }] }), arms), ExperimentError);
  assert.throws(() => plan(experiment({ suites: [{ id: 's', tasks: ['../02'] }] }), arms), ExperimentError);
  assert.throws(() => plan(experiment(), [{ id: 'a/b' }, { id: 'c' }]), ExperimentError);
});

test('arm ids that the file system would take as one are refused', () => {
  assert.throws(() => plan(experiment(), [{ id: 'Bare' }, { id: 'bare' }]), ExperimentError);
});

test('with an even number of tasks, each task still alternates its arm order across repetitions', () => {
  const runs = plan(experiment({ reps: 2, suites: [{ id: 's', tasks: ['01', '02', '03', '04'] }] }), arms);
  for (const task of ['01', '02', '03', '04']) {
    const firsts = [1, 2].map((rep) => runs.find((run) => run.task === task && run.rep === rep).arm.id);
    assert.notEqual(firsts[0], firsts[1], task);
  }
});
