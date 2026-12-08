import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { BenchBreakdown, Interrupted } from '../errors.mjs';
import { polyglotGraderProfile } from '../sandbox.mjs';
import { RUN_TOKEN_VAR, sweep } from '../sweep.mjs';

const DEFAULT_TIME_LIMIT_MS = 60000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
// After the main process is gone, how long the pipes may stay open (a child that left the group holds them).
const DRAIN_MS = 1000;

/** Turns on the tests an exercise skips: a stub that does nothing would pass them. */
export function unskip(spec) {
  return spec
    .replace(/\bxtest\(/g, 'test(')
    .replace(/\bxit\(/g, 'it(')
    .replace(/\bxdescribe\(/g, 'describe(')
    .replace(/\b(test|it|describe)\.skip\(/g, '$1(');
}

function killGroup(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // already gone
  }
}

// Jest under sandbox-exec, in its own process group, killed on the limit or on `signal`.
function execute({ node, workDir, profilePath, timeLimitMs, signal, token }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Interrupted('Calificación interrumpida'));
    const argv = ['-f', profilePath, node, 'node_modules/jest/bin/jest.js', '--runInBand', '--ci', '--silent', '--json',
      '--cacheDirectory=.jest-cache'];
    const child = spawn('/usr/bin/sandbox-exec', argv, {
      cwd: workDir,
      env: { PATH: `${dirname(node)}:/usr/bin:/bin`, HOME: workDir, TMPDIR: workDir, LANG: 'en_US.UTF-8', NODE_ENV: 'test', [RUN_TOKEN_VAR]: token },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const out = [];
    let size = 0;
    let timedOut = false;
    let overflow = false;
    const timer = setTimeout(() => { timedOut = true; killGroup(child); }, timeLimitMs);
    const onAbort = () => killGroup(child);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (chunk) => {
      if (overflow) return;
      size += chunk.length;
      if (size > MAX_OUTPUT_BYTES) {
        overflow = true;
        killGroup(child);
        return;
      }
      out.push(chunk);
    });
    child.stderr.on('data', () => {}); // progress and failure details: not kept
    child.on('error', (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new BenchBreakdown(`No arranca sandbox-exec: ${error.message}`));
    });
    // Settled on `exit` plus a short drain, not on `close`: a process that left
    // the group and holds the pipes open would otherwise hold the grading too.
    let settled = false;
    const settle = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killGroup(child);
      child.stdout.destroy();
      child.stderr.destroy();
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(new Interrupted('Calificación interrumpida'));
      resolve({ stdout: Buffer.concat(out).toString('utf8'), code, timedOut, overflow });
    };
    child.on('exit', (code) => setTimeout(() => settle(code), DRAIN_MS).unref());
    child.on('close', (code) => settle(code));
  });
}

function parseResult(stdout) {
  for (const text of [stdout, stdout.slice(stdout.indexOf('{'))]) {
    try {
      const value = JSON.parse(text);
      if (value && typeof value === 'object') return value;
    } catch {
      // next
    }
  }
  return null;
}

/**
 * Grades the model's file for `task` against the hidden spec. A spec that
 * cannot run, or has no tests, is "no pasa" (`sin_correr`), not a bench fault.
 */
export async function grade(solutionPath, task, { suiteDir, timeLimitMs = DEFAULT_TIME_LIMIT_MS, signal, nodePath = process.execPath, sweepFn = sweep } = {}) {
  if (signal?.aborted) throw new Interrupted('Calificación interrumpida');
  const exercise = join(suiteDir, 'tasks', task.id);
  const modules = join(suiteDir, 'deps', 'node_modules');
  if (!existsSync(modules)) throw new BenchBreakdown(`Faltan las dependencias de npm en ${modules}: importa la suite de nuevo`);
  const node = realpathSync(nodePath);
  const solution = readFileSync(solutionPath);

  const base = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'phb-pgrade-')));
  try {
    const workDir = join(base, 'work');
    mkdirSync(workDir);
    const profilePath = join(base, 'profile.sb'); // outside the folder jest can read
    const modulesReal = realpathSync(modules);
    const spec = unskip(readFileSync(join(exercise, 'hidden', task.specFile), 'utf8'));
    // Only a spec that starts programs itself (grep's) may have a solution that can; none else.
    writeFileSync(profilePath, polyglotGraderProfile(workDir, modulesReal, node, { children: /child_process/.test(spec) }));
    cpSync(join(exercise, 'files'), workDir, { recursive: true });
    writeFileSync(join(workDir, task.solutionFile), solution);
    writeFileSync(join(workDir, task.specFile), spec);
    symlinkSync(modulesReal, join(workDir, 'node_modules'));

    // Whatever the run started and left behind dies with the grading.
    const token = randomBytes(16).toString('hex');
    let run;
    let swept;
    try {
      run = await execute({ node, workDir, profilePath, timeLimitMs, signal, token });
    } finally {
      swept = await sweepFn(workDir, token);
    }
    // What cannot be removed, or cannot be listed, is not a result: the grading would be unreliable.
    if (swept.left.length) throw new BenchBreakdown(`Siguen procesos de la calificación: ${swept.left.join(', ')}`);
    const result = (pass, testsPassed, testsTotal, reason) =>
      ({ pass, testsPassed, testsTotal, bytes: solution.length, slow: false, ...(reason ? { reason } : {}) });
    if (run.timedOut) return result(false, 0, 0, 'tiempo');
    if (run.overflow) return result(false, 0, 0, 'salida');
    const report = parseResult(run.stdout);
    const total = report?.numTotalTests;
    if (!Number.isInteger(total) || total === 0 || report.numRuntimeErrorTestSuites > 0) {
      return result(false, Number.isInteger(report?.numPassedTests) ? report.numPassedTests : 0, Number.isInteger(total) ? total : 0, 'sin_correr');
    }
    // The report comes through the same process as the solution, so it is only
    // believed whole: Jest's own exit code, its success flag, exactly the one
    // spec we put there, and every test accounted for as passed.
    const names = Array.isArray(report.testResults) ? report.testResults : [];
    const believed = run.code === 0 && report.success === true && report.numFailedTests === 0 && report.numPassedTests === total
      && names.length === 1 && typeof names[0]?.name === 'string' && names[0].name.endsWith(`/${task.specFile}`);
    return result(believed, Number.isInteger(report.numPassedTests) ? report.numPassedTests : 0, total);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
