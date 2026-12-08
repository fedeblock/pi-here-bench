import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseExperiment } from '../src/experiment.mjs';
import { makeSetSuite } from '../src/sets/suite.mjs';
import { configureSets, findSuite, getSuite, listSuites, suiteDirOf } from '../src/suites.mjs';

const RULES = JSON.stringify({ rules: [{ type: 'text', expected: 'Madrid' }, { type: 'contains', all: ['Mad'] }] });

function makeRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'phb-sset-'));
  t.after(() => {
    configureSets(null);
    rmSync(root, { recursive: true, force: true });
  });
  const dir = join(root, 'sets', 'mi-set');
  const put = (rel, text) => {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), text);
  };
  put('set.json', '{"title":"Mi set"}');
  put('tasks/capital/prompt.md', 'Capital de España?');
  put('tasks/capital/check.json', RULES);
  put('tasks/capital/reference.txt', 'Madrid');
  put('tasks/capital/files/datos.txt', 'datos de entrada');
  put('tasks/capital/files/sub/otro.txt', 'otro');
  put('tasks/rio/prompt.md', 'Río de Madrid?');
  put('tasks/rio/check.mjs', 'export function check() {}');
  return { root, dir, put, sets: join(root, 'sets') };
}
const answer = (t, text) => {
  const dir = mkdtempSync(join(tmpdir(), 'phb-ans-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'answer.txt');
  if (text !== null) writeFileSync(path, text);
  return path;
};

test('una suite de set expone el contrato completo', (t) => {
  const { dir } = makeRoot(t);
  const suite = makeSetSuite(dir);
  for (const key of ['defaultTasks', 'hashSuite', 'loadTask', 'buildPrompt', 'promptVersion', 'gradeFn', 'solutionFile', 'usesRhino', 'prepareWork', 'readAllow', 'prompts']) {
    assert.ok(key in suite, key);
  }
  assert.equal(suite.kind, 'set');
  assert.equal(suite.public, false);
  assert.equal(suite.usesRhino, false);
  assert.deepEqual(suite.prompts, ['solve', 'solve-tmp']);
  assert.deepEqual(suite.readAllow(dir), []);
  assert.equal(suite.promptVersion, 1);
  assert.equal(suite.hashSuite(dir).length, 64);
  const task = suite.loadTask(dir, 'capital');
  assert.equal(suite.solutionFile(task), 'answer.txt');
  assert.ok(suite.buildPrompt(task, 'solve').includes('Capital de España?'));
});

test('defaultTasks sale de las carpetas', (t) => {
  const { dir, put } = makeRoot(t);
  assert.deepEqual(makeSetSuite(dir).defaultTasks, ['capital', 'rio']);
  put('tasks/zeta/prompt.md', 'p');
  assert.deepEqual(makeSetSuite(dir).defaultTasks, ['capital', 'rio', 'zeta']);
});

test('prepareWork copia files/ y no copia check, reference ni prompt', (t) => {
  const { dir } = makeRoot(t);
  const suite = makeSetSuite(dir);
  const work = mkdtempSync(join(tmpdir(), 'phb-swork-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  suite.prepareWork(work, suite.loadTask(dir, 'capital'), dir);
  assert.equal(readFileSync(join(work, 'datos.txt'), 'utf8'), 'datos de entrada');
  assert.equal(readFileSync(join(work, 'sub', 'otro.txt'), 'utf8'), 'otro');
  for (const name of ['check.json', 'check.mjs', 'reference.txt', 'prompt.md', 'files']) assert.equal(existsSync(join(work, name)), false, name);
  const bare = mkdtempSync(join(tmpdir(), 'phb-swork-'));
  t.after(() => rmSync(bare, { recursive: true, force: true }));
  suite.prepareWork(bare, suite.loadTask(dir, 'rio'), dir);
});

test('gradeFn: respuesta correcta pasa con testsPassed = testsTotal', async (t) => {
  const { dir } = makeRoot(t);
  const suite = makeSetSuite(dir);
  const task = suite.loadTask(dir, 'capital');
  const good = await suite.gradeFn(answer(t, 'Madrid\n'), task, { suiteDir: dir });
  assert.deepEqual({ pass: good.pass, testsPassed: good.testsPassed, testsTotal: good.testsTotal, slow: good.slow }, { pass: true, testsPassed: 2, testsTotal: 2, slow: false });
  assert.equal(good.bytes, 7);
  const half = await suite.gradeFn(answer(t, 'Mad'), task, { suiteDir: dir });
  assert.deepEqual({ pass: half.pass, testsPassed: half.testsPassed, testsTotal: half.testsTotal }, { pass: false, testsPassed: 1, testsTotal: 2 });
});

test('gradeFn: respuesta ausente, vacía, binaria y de 2 MiB no pasan y no lanzan', async (t) => {
  const { dir } = makeRoot(t);
  const suite = makeSetSuite(dir);
  const task = suite.loadTask(dir, 'capital');
  for (const [label, text] of [['ausente', null], ['vacía', ''], ['espacios', '  \n'], ['binaria', 'Madrid\0'], ['enorme', 'Madrid'.padEnd(2 * 1024 * 1024, 'x')]]) {
    const result = await suite.gradeFn(answer(t, text), task, { suiteDir: dir });
    assert.equal(result.pass, false, label);
    assert.equal(result.testsPassed, 0, label);
    assert.equal(result.testsTotal, 2, label);
    assert.equal(typeof result.reason, 'string', label);
  }
});

test('getSuite resuelve un set tras configureSets y lanza para un id desconocido nombrando sets/', (t) => {
  const { sets } = makeRoot(t);
  assert.throws(() => getSuite('mi-set'), /sets\//);
  configureSets(sets);
  assert.equal(getSuite('mi-set').kind, 'set');
  assert.equal(findSuite('mi-set').kind, 'set');
  assert.equal(findSuite('no-existe'), undefined);
  assert.equal(findSuite('../x'), undefined);
  assert.throws(() => getSuite('no-existe'), /sets\//);
  assert.equal(getSuite('codegolf-js').usesRhino, true);
  assert.equal(findSuite('codegolf-js').kind, undefined);
});

test('un set no puede llamarse como una suite incluida', (t) => {
  const { root, sets } = makeRoot(t);
  mkdirSync(join(sets, 'codegolf-js'), { recursive: true });
  writeFileSync(join(sets, 'codegolf-js', 'set.json'), '{}');
  configureSets(sets);
  assert.equal(getSuite('codegolf-js').usesRhino, true, 'sigue siendo la suite incluida');
  assert.ok(!listSuites().some((s) => s.id === 'codegolf-js' && s.kind === 'set'));
  assert.equal(suiteDirOf(root, 'codegolf-js'), join(root, 'data', 'suites', 'codegolf-js'));
});

test('suiteDirOf distingue data/suites de sets', (t) => {
  const { root, sets } = makeRoot(t);
  configureSets(sets);
  assert.equal(suiteDirOf(root, 'polyglot-js'), join(root, 'data', 'suites', 'polyglot-js'));
  assert.equal(suiteDirOf(root, 'mi-set'), join(root, 'sets', 'mi-set'));
});

test('listSuites incluye los sets con su kind', (t) => {
  const { sets } = makeRoot(t);
  assert.deepEqual(listSuites().map((s) => s.id), ['codegolf-js', 'polyglot-js']);
  configureSets(sets);
  const all = listSuites();
  assert.deepEqual(all.map((s) => [s.id, s.kind, s.taskCount]), [['codegolf-js', 'suite', 10], ['polyglot-js', 'suite', 48], ['mi-set', 'set', 2]]);
});

test('un experimento con prompt "solve-tmp" y tasks "default" es válido para un set', (t) => {
  const { sets } = makeRoot(t);
  const raw = (prompt) => ({
    name: 'x', suites: [{ id: 'mi-set', tasks: 'default' }], reps: 1, timeLimitSec: 60,
    fixed: { model: 'ollama/m', thinking: 'medium', ...(prompt ? { prompt } : {}) }, variable: 'preset', values: ['bare'], reference: 'bare',
  });
  assert.throws(() => parseExperiment(raw('solve')), /desconocida/);
  configureSets(sets);
  assert.deepEqual(parseExperiment(raw('solve-tmp')).suites, [{ id: 'mi-set', tasks: ['capital', 'rio'] }]);
  assert.throws(() => parseExperiment(raw('golf')), /solve/);
});

test('prepareWork no copia archivos ocultos ni de copia (los mismos que el hash ignora)', (t) => {
  const { dir, put } = makeRoot(t);
  put('tasks/capital/files/.secreto', 'x');
  put('tasks/capital/files/nota.txt~', 'x');
  const suite = makeSetSuite(dir);
  const work = mkdtempSync(join(tmpdir(), 'phb-swork-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  suite.prepareWork(work, suite.loadTask(dir, 'capital'), dir);
  assert.equal(existsSync(join(work, 'datos.txt')), true);
  assert.equal(existsSync(join(work, '.secreto')), false);
  assert.equal(existsSync(join(work, 'nota.txt~')), false);
});
