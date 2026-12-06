import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BenchBreakdown, Interrupted } from '../src/errors.mjs';
import { DEFAULT_TASKS, ExperimentError, parseExperiment } from '../src/experiment.mjs';

const ok = () => ({ name: 'x', suites: [{ id: 'codegolf-js', tasks: 'default' }], reps: 3,
  timeLimitSec: 1800, fixed: { model: 'ollama/qwen3.8-pi-adapted:q8_0', thinking: 'medium', autoReply: false },
  variable: 'preset', values: ['bare', 'superpowers'], reference: 'bare' });
const varyAutoReply = () => ({ ...ok(), variable: 'autoReply', values: [false, true], reference: false,
  fixed: { model: ok().fixed.model, thinking: 'medium', preset: 'bare' } });

test('expands default tasks', () => assert.equal(parseExperiment(ok()).suites[0].tasks.length, 10));
test('rejects model as variable', () => assert.throws(() => parseExperiment({ ...ok(), variable: 'model' }), ExperimentError));
test('rejects a varied key also present in fixed', () => assert.throws(() => parseExperiment({ ...ok(), fixed: { ...ok().fixed, preset: 'bare' } }), /dos variables|fixed/));
test('requires fixed.preset when preset is not the variable', () => assert.throws(() => parseExperiment({ ...ok(), variable: 'autoReply', values: [false, true], reference: false, fixed: { model: ok().fixed.model, thinking: 'medium' } }), /preset/));
test('blocks thinking variable and xhigh, citing DT-1', () => {
  assert.throws(() => parseExperiment({ ...ok(), fixed: { ...ok().fixed, thinking: 'xhigh' } }), /DT-1/);
  assert.throws(() => parseExperiment({ ...ok(), variable: 'thinking', values: ['low', 'medium'], reference: 'low', fixed: { model: ok().fixed.model, autoReply: false, preset: 'bare' } }), /DT-1/);
});
test('rejects high, non-ollama models, unknown reference, duplicate values, unsafe name', () => {
  for (const bad of [{ fixed: { ...ok().fixed, thinking: 'high' } }, { fixed: { ...ok().fixed, model: 'songe/x' } },
    { reference: 'nope' }, { values: ['bare', 'bare'] }, { name: '../x' }])
    assert.throws(() => parseExperiment({ ...ok(), ...bad }), ExperimentError);
});

test('returns the experiment shape without mutating the input', () => {
  const raw = ok();
  assert.deepEqual(parseExperiment(raw), { ...ok(), suites: [{ id: 'codegolf-js', tasks: DEFAULT_TASKS }], presets: {} });
  assert.deepEqual(raw, ok());
});
test('DEFAULT_TASKS is the list from the spec', () =>
  assert.deepEqual(DEFAULT_TASKS, ['02', '05', '10', '20', '22', '25', '27', '28', '29', '31']));
test('keeps explicit tasks and inline presets', () => {
  const presets = { solo: { tools: ['read'] } };
  const exp = parseExperiment({ ...ok(), suites: [{ id: 'codegolf-js', tasks: ['02'] }], values: ['bare', 'solo'], presets });
  assert.deepEqual(exp.suites[0].tasks, ['02']);
  assert.deepEqual(exp.presets, presets);
});
test('fixed.autoReply defaults to false when it is not the variable', () => {
  const { autoReply, ...fixed } = ok().fixed;
  assert.equal(parseExperiment({ ...ok(), fixed }).fixed.autoReply, false);
});
test('the varied key stays absent from fixed', () => {
  const exp = parseExperiment(varyAutoReply());
  assert.equal(Object.hasOwn(exp.fixed, 'autoReply'), false);
  assert.equal(exp.reference, false);
});
test('accepts a single preset, but not an empty list nor a single autoReply value', () => {
  assert.deepEqual(parseExperiment({ ...ok(), values: ['bare'] }).values, ['bare']);
  assert.throws(() => parseExperiment({ ...ok(), values: [] }), ExperimentError);
  assert.throws(() => parseExperiment({ ...varyAutoReply(), values: [false] }), ExperimentError);
});
test('rejects invalid fields', () => {
  for (const bad of [{ reps: 0 }, { reps: 1.5 }, { reps: '3' }, { timeLimitSec: -1 },
    { values: 'bare' }, { values: ['bare', 1] }, { suites: [] }, { suites: [{ tasks: 'default' }] },
    { suites: [{ id: 'codegolf-js', tasks: [] }] }, { suites: [{ id: 'codegolf-js', tasks: 'all' }] },
    { fixed: undefined }, { fixed: { ...ok().fixed, autoReply: 'no' } }, { fixed: { model: ok().fixed.model } },
    { fixed: { thinking: 'medium' } }, { presets: [] }, { name: 'Con Espacios' }, { name: undefined },
    { reference: undefined }])
    assert.throws(() => parseExperiment({ ...ok(), ...bad }), ExperimentError, JSON.stringify(bad));
  assert.throws(() => parseExperiment({ ...varyAutoReply(), values: ['false', 'true'], reference: 'false' }), ExperimentError);
  assert.throws(() => parseExperiment(null), ExperimentError);
});

const rejects = (raw, message) =>
  assert.throws(() => parseExperiment(raw), (err) => err instanceof ExperimentError && message.test(err.message));

test('rejects unknown keys, naming the key', () => {
  rejects({ ...ok(), timeLimit: 60 }, /clave desconocida.*`timeLimit`/);
  rejects({ ...ok(), fixed: { ...ok().fixed, autoreply: true } }, /clave desconocida.*`autoreply`.*`fixed`/);
  rejects({ ...ok(), suites: [{ id: 'codegolf-js', tasks: 'default', task: ['02'] }] }, /clave desconocida.*`task`.*suite/);
});
test('rejects duplicate suite ids, naming the id', () => {
  const suite = { id: 'codegolf-js', tasks: 'default' };
  rejects({ ...ok(), suites: [suite, { ...suite, tasks: ['02'] }] }, /suite `codegolf-js` está repetida/);
});
test('rejects duplicate task ids within a suite, naming the id', () =>
  rejects({ ...ok(), suites: [{ id: 'codegolf-js', tasks: ['02', '05', '02'] }] }, /tarea `02` está repetida/));
test('allows the same task id in different suites', () => {
  const suites = [{ id: 'a', tasks: ['02'] }, { id: 'b', tasks: ['02'] }];
  assert.deepEqual(parseExperiment({ ...ok(), suites }).suites, suites);
});

test('the shipped example is valid', () => {
  const raw = JSON.parse(readFileSync(new URL('../experiments/superpowers-contra-bare.json', import.meta.url), 'utf8'));
  assert.deepEqual(parseExperiment(raw).values, ['bare', 'superpowers']);
});

test('BenchBreakdown is not fatal unless asked', () => {
  assert.equal(new BenchBreakdown('x').fatal, false);
  assert.equal(new BenchBreakdown('x', { fatal: true }).fatal, true);
  assert.equal(new BenchBreakdown('x').message, 'x');
  assert.ok(new BenchBreakdown('x') instanceof Error);
  assert.ok(new Interrupted() instanceof Error);
});

test('accepts an optional prompt variant and command limit, and rejects bad ones', () => {
  const fixed = { ...ok().fixed, prompt: 'solve', commandTimeoutSec: 600 };
  assert.deepEqual(parseExperiment({ ...ok(), fixed }).fixed, fixed);
  for (const bad of [{ prompt: 'x' }, { commandTimeoutSec: 0 }, { commandTimeoutSec: '600' }])
    assert.throws(() => parseExperiment({ ...ok(), fixed: { ...ok().fixed, ...bad } }), ExperimentError);
});

test('"default" tasks come from the suite, and a prompt the suite does not offer is rejected', async () => {
  const { SUITES } = await import('../src/suites.mjs');
  SUITES['fake-suite'] = { defaultTasks: ['a', 'b'], prompts: ['solve'] };
  try {
    const parsed = parseExperiment({ ...ok(), suites: [{ id: 'fake-suite', tasks: 'default' }], fixed: { ...ok().fixed, prompt: 'solve' } });
    assert.deepEqual(parsed.suites, [{ id: 'fake-suite', tasks: ['a', 'b'] }]);
    assert.throws(() => parseExperiment({ ...ok(), suites: [{ id: 'fake-suite', tasks: 'default' }], fixed: { ...ok().fixed, prompt: 'golf' } }), ExperimentError);
    assert.throws(() => parseExperiment({ ...ok(), suites: [{ id: 'no-such', tasks: 'default' }] }), ExperimentError);
  } finally {
    delete SUITES['fake-suite'];
  }
});
