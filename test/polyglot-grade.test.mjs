import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { gradeSnapshots } from '../src/codegolf/grade.mjs';
import { BenchBreakdown } from '../src/errors.mjs';
import { grade, unskip } from '../src/polyglot/grade.mjs';
import { polyglotGraderProfile } from '../src/sandbox.mjs';

const REAL = new URL('../data/suites/polyglot-js', import.meta.url).pathname;

// A suite whose "jest" is a script: it reads what the grader left in its folder
// and answers with the JSON Jest would print.
const FAKE_JEST = `
const fs = require('node:fs');
const solution = fs.readFileSync('bob.js', 'utf8');
const spec = fs.readFileSync('bob.spec.js', 'utf8');
const out = (o) => {
  const report = { numFailedTests: 0, numPassedTests: 0, numTotalTests: 0, numRuntimeErrorTestSuites: 0, ...o };
  report.success ??= report.numFailedTests === 0 && report.numTotalTests > 0;
  report.testResults ??= [{ name: process.cwd() + '/bob.spec.js' }];
  process.stdout.write(JSON.stringify(report));
  process.exitCode ??= report.numFailedTests ? 1 : 0;
};
if (/HANG/.test(solution)) setInterval(() => {}, 1000);
else if (/FLOOD/.test(solution)) { const b = 'x'.repeat(1 << 20); for (let i = 0; i < 40; i++) process.stdout.write(b); }
else if (/CRASH/.test(solution)) process.exit(1);
else if (/FORGED-EXIT/.test(solution)) { out({ numPassedTests: 5, numTotalTests: 5 }); process.exitCode = 1; }
else if (/FORGED-SUCCESS/.test(solution)) out({ numPassedTests: 5, numTotalTests: 5, success: false });
else if (/FORGED-NAME/.test(solution)) out({ numPassedTests: 5, numTotalTests: 5, testResults: [{ name: '/elsewhere/other.spec.js' }] });
else if (/FORGED-STRING/.test(solution)) out({ numPassedTests: '<img src=x onerror=1>', numTotalTests: 5, success: false });
else if (/FORGED-TWO/.test(solution)) out({ numPassedTests: 5, numTotalTests: 5, testResults: [{ name: process.cwd() + '/bob.spec.js' }, { name: 'x' }] });
else if (/ESCAPE/.test(solution)) {
  const marker = fs.readFileSync('marker.txt', 'utf8');
  require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', marker], { detached: true, stdio: 'inherit' }).unref();
  setInterval(() => {}, 1000);
}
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
  // The comment stands for a spec that starts programs itself: only then may a solution.
  writeFileSync(join(task, 'hidden', 'bob.spec.js'), "// child_process\nxtest('a', () => {});\nxit('b', () => {});\n");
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

test('a report that does not hold up is not believed: wrong exit code, success flag, spec name or number of suites', async (t) => {
  const { dir, solution, task } = suite(t);
  for (const text of ['// FORGED-EXIT', '// FORGED-SUCCESS', '// FORGED-NAME', '// FORGED-TWO']) {
    const result = await grade(solution(text), task, { suiteDir: dir });
    assert.equal(result.pass, false, text);
  }
});

test('a forged report with a non-numeric count never reaches the record as text', async (t) => {
  const { dir, solution, task } = suite(t);
  const result = await grade(solution('// FORGED-STRING'), task, { suiteDir: dir });
  assert.equal(result.pass, false);
  assert.ok(Number.isInteger(result.testsPassed), `testsPassed = ${JSON.stringify(result.testsPassed)}`);
});

test('a process that leaves the process group and keeps the pipes open cannot hold the grading, and is killed', async (t) => {
  const { dir, solution, task } = suite(t);
  const marker = `PHB_ESCAPEE_${Math.random().toString(16).slice(2)}`;
  writeFileSync(join(dir, 'tasks', 'bob', 'files', 'marker.txt'), marker);
  const started = Date.now();
  const result = await grade(solution('// ESCAPE'), task, { suiteDir: dir, timeLimitMs: 800 });
  assert.deepEqual([result.pass, result.reason], [false, 'tiempo']);
  assert.ok(Date.now() - started < 10000, 'returned');
  await new Promise((resolve) => setTimeout(resolve, 300));
  const listing = spawnSync('/bin/ps', ['-axo', 'command='], { encoding: 'utf8' }).stdout;
  assert.equal(listing.includes(marker), false, 'no escapee left');
});

test('processes of the grading that could not be removed make it a bench fault, not a result', async (t) => {
  const { dir, solution, task } = suite(t);
  await assert.rejects(grade(solution('// PASS'), task, { suiteDir: dir, sweepFn: async () => ({ killed: [], left: ['123 (node)'] }) }),
    (error) => error instanceof BenchBreakdown && /123 \(node\)/.test(error.message));
});

test('a polyglot run with no file at all is "sin_archivo", and a pass has no golf score', async (t) => {
  const { dir, solution, task } = suite(t);
  const none = await gradeSnapshots([], null, task, { suiteDir: dir, gradeFn: grade });
  assert.deepEqual([none.deliverable, none.score, none.testsPassed, none.testsTotal], ['sin_archivo', 0, 0, 0]);
  const path = solution('// PASS');
  const passed = await gradeSnapshots([{ path, atMs: 5 }], path, task, { suiteDir: dir, gradeFn: grade });
  assert.deepEqual([passed.deliverable, passed.score, passed.testsPassed, passed.testsTotal], ['pasa', 0, 5, 5]);
});

test('by default the grading profile gives no child processes at all, so none can outlive the group kill', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'phb-pprof3-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, 'work'));
  mkdirSync(join(base, 'modules'));
  const node = realpathSync(process.execPath);
  const profile = join(base, 'p.sb');
  writeFileSync(profile, polyglotGraderProfile(join(base, 'work'), join(base, 'modules'), node));
  const detached = spawnSync('/usr/bin/sandbox-exec', ['-f', profile, node, '-e',
    "const c = require('child_process').spawn(process.execPath, ['-e', '1'], { detached: true, stdio: 'ignore' }); c.on('error', () => process.exit(7)); c.on('exit', (code) => process.exit(code === 0 ? 0 : 8));"],
  { cwd: join(base, 'work'), encoding: 'utf8', env: { PATH: `${dirname(node)}:/usr/bin:/bin` } });
  assert.notEqual(detached.status, 0, 'a detached child does not start');
});

test('an interrupted grading throws instead of reporting a result', async (t) => {
  const { dir, solution, task } = suite(t);
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(grade(solution('// PASS'), task, { suiteDir: dir, signal: controller.signal }), /interrumpida/);
});

test('the grader profile denies flags and access lists on what it may write, like the run profile', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'phb-pprof2-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, 'work'));
  mkdirSync(join(base, 'modules'));
  const text = polyglotGraderProfile(join(base, 'work'), join(base, 'modules'), realpathSync(process.execPath));
  assert.match(text, /\(deny file-write-acl file-write-flags \(subpath /);
  assert.match(text, /SYS_open_extended SYS_mkdir_extended SYS_mkfifo_extended SYS_umask_extended/);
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
  writeFileSync(profile, polyglotGraderProfile(work, modules, node, { children: true }));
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
