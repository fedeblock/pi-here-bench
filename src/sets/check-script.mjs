// The script criterion of a custom set: the author's `check.mjs` runs under the
// grader's sandbox (no network, writes only to a temporary folder, no child
// processes), with a time limit, and its verdict is believed only whole.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BenchBreakdown, Interrupted } from '../errors.mjs';
import { isIgnored } from './load.mjs';
import { polyglotGraderProfile } from '../sandbox.mjs';
import { RUN_TOKEN_VAR, sweep } from '../sweep.mjs';

const HARNESS = fileURLToPath(new URL('./check-harness.mjs', import.meta.url));
const MAX_OUTPUT_BYTES = 1024 * 1024;
const DRAIN_MS = 500;
const MAX_MESSAGE = 500;

function killGroup(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // already gone
  }
}

function execute({ node, workDir, profilePath, args, timeLimitMs, signal, token, nonce }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Interrupted('Calificación interrumpida'));
    const child = spawn('/usr/bin/sandbox-exec', ['-f', profilePath, node, ...args], {
      cwd: workDir,
      env: { PATH: `${dirname(node)}:/usr/bin:/bin`, HOME: workDir, TMPDIR: workDir, LANG: 'en_US.UTF-8', PHB_NONCE: nonce, [RUN_TOKEN_VAR]: token },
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
    child.stderr.on('data', () => {});
    child.on('error', (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new BenchBreakdown(`No arranca sandbox-exec: ${error.message}`));
    });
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

const isCount = (value) => Number.isInteger(value) && value >= 0;

// The verdict, or null when it is not a well-formed one. Passing means every rule passed.
function believe(stdout, nonce) {
  const marker = `__PHB_${nonce}__`;
  const line = stdout.split('\n').find((one) => one.startsWith(marker));
  if (line === undefined) return null;
  let verdict;
  try {
    verdict = JSON.parse(line.slice(marker.length));
  } catch {
    return null;
  }
  if (verdict === null || typeof verdict !== 'object' || typeof verdict.pass !== 'boolean') return null;
  if (!isCount(verdict.passed) || !isCount(verdict.total) || verdict.total < 1 || verdict.passed > verdict.total) return null;
  if (verdict.pass && verdict.passed !== verdict.total) return null;
  const message = typeof verdict.message === 'string' ? verdict.message.slice(0, MAX_MESSAGE) : undefined;
  return { pass: verdict.pass, passed: verdict.passed, total: verdict.total, ...(message === undefined ? {} : { message }) };
}

/**
 * Runs `<taskDir>/check.mjs` on the answer. Never throws on a bad script: that is a
 * failed task (`sin_resultado`, `tiempo`, `salida`); only the bench's own faults throw.
 */
export async function runCheckScript({ taskDir, answerPath, node = process.execPath, timeLimitMs = 30000, signal, sweepFn = sweep }) {
  if (signal?.aborted) throw new Interrupted('Calificación interrumpida');
  const nodeReal = realpathSync(node);
  const base = realpathSync(mkdtempSync(join(realpathSync(tmpdir()), 'phb-check-')));
  try {
    const workDir = join(base, 'work');
    mkdirSync(workDir);
    const profilePath = join(base, 'profile.sb');
    writeFileSync(profilePath, polyglotGraderProfile(workDir, workDir, nodeReal));
    cpSync(taskDir, join(workDir, 'task'), { recursive: true, filter: (from) => from === taskDir || !isIgnored(basename(from)) });
    copyFileSync(answerPath, join(workDir, 'answer.txt'));
    copyFileSync(HARNESS, join(workDir, 'harness.mjs'));
    const token = randomBytes(16).toString('hex');
    const nonce = randomBytes(16).toString('hex');
    let run;
    let swept;
    try {
      run = await execute({
        node: nodeReal, workDir, profilePath, args: ['harness.mjs', join(workDir, 'task'), join(workDir, 'answer.txt')],
        timeLimitMs, signal, token, nonce,
      });
    } finally {
      swept = await sweepFn(workDir, token);
    }
    if (swept.left.length) throw new BenchBreakdown(`Siguen procesos de la calificación: ${swept.left.join(', ')}`);
    const failed = (reason) => ({ pass: false, passed: 0, total: 1, reason });
    if (run.timedOut) return failed('tiempo');
    if (run.overflow) return failed('salida');
    const verdict = run.code === 0 ? believe(run.stdout, nonce) : null;
    return verdict ?? failed('sin_resultado');
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}
