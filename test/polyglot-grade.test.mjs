import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { grade, unskip } from '../src/polyglot/grade.mjs';
import { polyglotGraderProfile } from '../src/sandbox.mjs';

const REAL = new URL('../data/suites/polyglot-js', import.meta.url).pathname;

// A suite whose "jest" is a script: it reads what the grader left in its folder
// and answers with the JSON Jest would print.
const FAKE_JEST = `
const fs = require('node:fs');
const solution = fs.readFileSync('bob.js', 'utf8');
const spec = fs.readFileSync('bob.spec.js', 'utf8');
const out = (o) => process.stdout.write(JSON.stringify({ numFailedTests: 0, numPassedTests: 0, numTotalTests: 0, numRuntimeErrorTestSuites: 0, ...o }));
if (/HANG/.test(solution)) setInterval(() => {}, 1000);
else if (/FLOOD/.test(solution)) { const b = 'x'.repeat(1 << 20); for (let i = 0; i < 40; i++) process.stdout.write(b); }
else if (/CRASH/.test(solution)) process.exit(1);
else if (/NOTEST/.test(solution)) out({});
else if (/xtest\\(|\\.skip\\(/.test(spec)) out({ numFailedTests: 1, numTotalTests: 1 });
else if (/FAIL/.test(solution)) out({ numFailedTests: 2, numPassedTests: 3, numTotalTests: 5 });
else if (/SUITEERR/.test(solution)) out({ numPassedTests: 3, numTotalTests: 3, numRuntimeErrorTestSuites: 1 });
else out({ numPassedTests: 5, numTotalTests: 5 });
`;

function suite(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'phb-pgrade-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const task = join(dir, 'tasks', 'bob');
  mkdirSync(join(task, 'files'), { recursive: true });
  mkdirSync(join(task, 'hidden'));
  writeFileSync(join(task, 'files', 'bob.js'), '// stub\n');
  writeFileSync(join(task, 'files', 'package.json'), '{}');
  writeFileSync(join(task, 'files', 'babel.config.js'), 'module.exports = {};\n');
  writeFileSync(join(task, 'hidden', 'bob.spec.js'), "xtest('a', () => {});\nxit('b', () => {});\n");
  mkdirSync(join(dir, 'deps', 'node_modules', 'jest', 'bin'), { recursive: true });
  writeFileSync(join(dir, 'deps', 'node_modules', 'jest', 'bin', 'jest.js'), FAKE_JEST);
  const solution = (text) => {
    const path = join(dir, `sol-${Math.random().toString(16).slice(2)}.js`);
    writeFileSync(path, text);
    return path;
  };
  return { dir, solution, task: { id: 'bob', solutionFile: 'bob.js', specFile: 'bob.spec.js' } };
}

test('unskip turns every skipped test on, and nothing else', () => {
  assert.equal(unskip("xtest('a');\nxit('b');\nxdescribe('c');\ntest.skip('d');\nit.skip('e');\ndescribe.skip('f');"),
    "test('a');\nit('b');\ndescribe('c');\ntest('d');\nit('e');\ndescribe('f');");
  assert.equal(unskip("xtestX('a'); mixtest('b'); xit.each"), "xtestX('a'); mixtest('b'); xit.each", 'only whole calls');
});

test('a solution that passes every test passes, with the spec unskipped and the model\'s file graded', async (t) => {
  const { dir, solution, task } = suite(t);
  const result = await grade(solution('// PASS'), task, { suiteDir: dir });
  assert.deepEqual([result.pass, result.testsPassed, result.testsTotal, result.bytes], [true, 5, 5, 7]);
});

test('failed tests, a suite that does not run and a spec with no tests are all "no pasa", not breakdowns', async (t) => {
  const { dir, solution, task } = suite(t);
  const failing = await grade(solution('// FAIL'), task, { suiteDir: dir });
  assert.deepEqual([failing.pass, failing.testsPassed, failing.testsTotal], [false, 3, 5]);
  for (const [text, reason] of [['// NOTEST', 'sin_correr'], ['// CRASH', 'sin_correr'], ['// SUITEERR', 'sin_correr']]) {
    const result = await grade(solution(text), task, { suiteDir: dir });
    assert.deepEqual([result.pass, result.reason], [false, reason], text);
  }
});

test('a hanging Jest is killed at the time limit, and a flood of output is cut', async (t) => {
  const { dir, solution, task } = suite(t);
  const started = Date.now();
  const hung = await grade(solution('// HANG'), task, { suiteDir: dir, timeLimitMs: 700 });
  assert.deepEqual([hung.pass, hung.reason], [false, 'tiempo']);
  assert.ok(Date.now() - started < 8000);
  const flood = await grade(solution('// FLOOD'), task, { suiteDir: dir, timeLimitMs: 20000 });
  assert.deepEqual([flood.pass, flood.reason], [false, 'salida']);
});

test('an interrupted grading throws instead of reporting a result', async (t) => {
  const { dir, solution, task } = suite(t);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(grade(solution('// PASS'), task, { suiteDir: dir, signal: controller.signal }), /interrumpida/);
});

test('the grader profile lets node read only its folders and gives it no network', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'phb-pprof-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const work = join(base, 'work');
  const modules = join(base, 'modules');
  mkdirSync(work);
  mkdirSync(modules);
  writeFileSync(join(work, 'inside.txt'), 'in');
  writeFileSync(join(modules, 'pkg.txt'), 'pkg');
  writeFileSync(join(base, 'outside.txt'), 'secret');
  const node = realpathSync(process.execPath);
  const profile = join(base, 'profile.sb');
  writeFileSync(profile, polyglotGraderProfile(work, modules, node));
  const run = (code) => spawnSync('/usr/bin/sandbox-exec', ['-f', profile, node, '-e', code], { cwd: work, encoding: 'utf8' });
  assert.equal(run("require('fs').readFileSync('inside.txt')").status, 0, 'reads its folder');
  assert.equal(run(`require('fs').readFileSync(${JSON.stringify(join(modules, 'pkg.txt'))})`).status, 0, 'reads the packages');
  assert.notEqual(run(`require('fs').readFileSync(${JSON.stringify(join(base, 'outside.txt'))})`).status, 0, 'cannot read outside');
  assert.notEqual(run("require('fs').writeFileSync(" + JSON.stringify(join(base, 'new.txt')) + ", 'x')").status, 0, 'cannot write outside');
  assert.equal(run("require('fs').writeFileSync('made.txt', 'x')").status, 0, 'writes its folder');
  const child = spawnSync('/usr/bin/sandbox-exec', ['-f', profile, node, '-e',
    "const r = require('child_process').spawnSync('node', ['-e', '1']); process.exit(r.status === 0 ? 0 : 3)"],
  { cwd: work, encoding: 'utf8', env: { PATH: `${dirname(node)}:/usr/bin:/bin` } });
  assert.equal(child.status, 0, 'a child node can run');
  const other = run("const r = require('child_process').spawnSync('/bin/ls'); process.exit(r.error || r.status !== 0 ? 5 : 0)");
  assert.equal(other.status, 5, 'but nothing else');
  const net = run("const s = require('net').connect(80, '1.1.1.1'); s.on('error', () => process.exit(7)); s.on('connect', () => process.exit(0)); setTimeout(() => process.exit(9), 3000)");
  assert.equal(net.status, 7, 'no network');
});

test('with the real suite: the reference solution passes and the stub does not', { skip: !existsSync(join(REAL, 'suite.json')) }, async () => {
  const proof = join(REAL, 'tasks', 'two-bucket', 'hidden', 'proof.ci.js');
  const task = JSON.parse(readFileSync(join(REAL, 'tasks', 'two-bucket', 'task.json'), 'utf8'));
  const pass = await grade(proof, task, { suiteDir: REAL });
  assert.equal(pass.pass, true, JSON.stringify(pass));
  const stub = await grade(join(REAL, 'tasks', 'two-bucket', 'files', task.solutionFile), task, { suiteDir: REAL });
  assert.equal(stub.pass, false);
});
