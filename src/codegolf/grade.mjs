import { spawn } from 'node:child_process';
import { createHash, randomInt } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BenchBreakdown, Interrupted } from '../errors.mjs';
import { RHINO, resolveJava, rhinoArgv, verifiedJar } from '../rhino.mjs';
import { graderProfile } from '../sandbox.mjs';

const HARNESS = new URL('./harness.js', import.meta.url);
const DEFAULT_TIME_LIMIT_MS = 150000;
const SLOW_MS = 20000; // the public judge's limit per run
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;
const ENV = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'en_US.UTF-8' };
const MARK = { start: '__PHB_START__', end: '__PHB_END__', exc: '__PHB_EXC__', noG: '__PHB_NOG__' };
const CASE = /^__PHB_CASE__ (\d+)$/;

export const score = (bytes, best, pass) => (pass ? (best / bytes) ** 2 : 0);

// A random order; with more than one case, different from `avoid`.
function permutation(n, avoid) {
  for (;;) {
    const order = Array.from({ length: n }, (_, k) => k);
    for (let k = n - 1; k > 0; k--) {
      const j = randomInt(k + 1);
      [order[k], order[j]] = [order[j], order[k]];
    }
    if (!avoid || n < 2 || order.some((value, k) => value !== avoid[k])) return order;
  }
}

function killGroup(child) {
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {
    // already gone
  }
}

// One JVM run under sandbox-exec, in its own process group. Its group is
// killed on `signal`: nothing else would stop it if the bench leaves.
function execute({ argv, javaPath, workDir, profilePath, timeLimitMs, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Interrupted('Calificación interrumpida'));
    const started = Date.now();
    const child = spawn('sandbox-exec', ['-f', profilePath, javaPath, ...argv.slice(1)],
      { cwd: workDir, env: ENV, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = { stdout: [], stderr: [] };
    let size = 0;
    let timedOut = false;
    let overflow = false;
    const timer = setTimeout(() => { timedOut = true; killGroup(child); }, timeLimitMs);
    const onAbort = () => killGroup(child);
    signal?.addEventListener('abort', onAbort, { once: true });
    for (const name of ['stdout', 'stderr']) {
      child[name].on('data', (chunk) => {
        if (overflow) return;
        size += chunk.length;
        if (size > MAX_OUTPUT_BYTES) {
          overflow = true;
          killGroup(child);
          return;
        }
        chunks[name].push(chunk);
      });
    }
    child.on('error', (error) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(new BenchBreakdown(`No arranca sandbox-exec: ${error.message}`));
    });
    child.on('close', (code, by) => {
      clearTimeout(timer);
      killGroup(child);
      signal?.removeEventListener('abort', onAbort);
      if (signal?.aborted) return reject(new Interrupted('Calificación interrumpida'));
      resolve({
        stdout: Buffer.concat(chunks.stdout).toString('utf8'),
        stderr: Buffer.concat(chunks.stderr).toString('utf8'),
        code, signal: by, timedOut, overflow, ms: Date.now() - started,
      });
    });
  });
}

// Splits a stream into what came before the first case marker, each case's
// lines by position, and what came after the end marker.
function split(text) {
  const lines = text.split('\n');
  const partial = lines.pop(); // text after the last newline
  const parts = { prelude: [], cases: new Map(), tail: [], ended: false };
  let current = parts.prelude;
  for (const line of lines) {
    const mark = CASE.exec(line);
    if (mark && !parts.ended) {
      current = [];
      parts.cases.set(Number(mark[1]), current);
    } else if (line === MARK.end && !parts.ended) {
      parts.ended = true;
      current = parts.tail;
    } else {
      current.push(line);
    }
  }
  if (partial) current.push(partial);
  return parts;
}

// Compares one run with the expected outputs, which never leave Node.
function evaluate(run, order, expected) {
  const { stdout } = run;
  const startLine = `${MARK.start}\n`;
  if (!stdout.startsWith(startLine)) {
    if (run.overflow) return { reason: 'salida', testsPassed: 0, overflow: true };
    const detail = run.stderr.trim().slice(0, 500) || `código ${run.code}, señal ${run.signal}`;
    throw new BenchBreakdown(`El calificador no llegó a cargar la solución${run.timedOut ? ' (tiempo agotado)' : ''}: ${detail}`);
  }
  const out = split(stdout.slice(startLine.length));
  const byOriginal = new Map([...out.cases].map(([position, lines]) => [order[position], lines]));
  let testsPassed = 0;
  let exception = out.prelude.includes(MARK.exc);
  for (const [index, lines] of byOriginal) {
    if (lines.length === 1 && lines[0] === expected[index]) testsPassed++;
    if (lines.at(-1) === MARK.exc) exception = true;
  }
  let reason;
  if (run.timedOut) reason = 'tiempo';
  else if (run.overflow) reason = 'salida';
  else if (out.prelude.includes(MARK.noG)) reason = 'sin_g';
  else if (exception || !out.ended) reason = 'excepción';
  else if (testsPassed < expected.length || out.prelude.length || out.tail.length || out.cases.size !== expected.length) reason = 'salida';
  return { reason, testsPassed, overflow: run.overflow, err: split(run.stderr) };
}

// stderr in the original case order, so two runs can be compared.
function normalizedStderr({ err }, order) {
  const cases = [...err.cases].map(([position, lines]) => [order[position], lines]).sort(([a], [b]) => a - b);
  return JSON.stringify([err.prelude, cases, err.ended, err.tail]);
}

export async function grade(solutionPath, task, { jarDir, timeLimitMs = DEFAULT_TIME_LIMIT_MS, javaPath = 'java', signal } = {}) {
  if (signal?.aborted) throw new Interrupted('Calificación interrumpida');
  const version = task.rhino;
  if (!Object.hasOwn(RHINO, version)) throw new BenchBreakdown(`Tarea ${task.id}: versión de Rhino desconocida ${JSON.stringify(version)}`);
  const jar = verifiedJar(jarDir, version);
  const java = resolveJava(javaPath);
  const solution = readFileSync(solutionPath);
  const inputs = task.tests.map((item) => item.input);
  const expected = task.tests.map((item) => JSON.stringify(item.output));
  const testsTotal = expected.length;

  const base = mkdtempSync(join(realpathSync(tmpdir()), 'phb-grade-'));
  try {
    const workDir = join(base, 'work');
    mkdirSync(workDir);
    const profilePath = join(base, 'profile.sb'); // outside the folder the JVM can read
    writeFileSync(profilePath, graderProfile(workDir, java));
    writeFileSync(join(workDir, 'solution.js'), solution);
    copyFileSync(HARNESS, join(workDir, 'harness.js'));
    writeFileSync(join(workDir, 'rhino.jar'), jar);

    let slow = false;
    const runOnce = async (order, opt) => {
      writeFileSync(join(workDir, 'inputs.json'), JSON.stringify(order.map((index) => inputs[index])));
      const argv = [...rhinoArgv(version, 'rhino.jar', { opt }), 'harness.js'];
      const run = await execute({ argv, javaPath: java.bin, workDir, profilePath, timeLimitMs, signal });
      if (run.ms > SLOW_MS) slow = true;
      return evaluate(run, order, expected);
    };
    const result = (pass, testsPassed, reason) => ({ pass, testsPassed, testsTotal, bytes: solution.length, slow, ...(reason ? { reason } : {}) });

    const first = permutation(testsTotal);
    let opt = RHINO[version].opt;
    let run1 = await runOnce(first, opt);
    // 1.7.7 compiles to bytecode; a stack overflow or an engine fault there gets an interpreted retry.
    if (run1.reason === 'excepción' && opt >= 0) {
      opt = -1;
      run1 = await runOnce(first, opt);
    }
    if (run1.reason) return result(false, run1.testsPassed, run1.reason);

    const second = permutation(testsTotal, first);
    const run2 = await runOnce(second, opt);
    if (run2.reason === 'tiempo' || run2.overflow) return result(false, run2.testsPassed, run2.reason);
    if (run2.reason || normalizedStderr(run1, first) !== normalizedStderr(run2, second)) {
      return result(false, run2.testsPassed, 'no_determinista');
    }
    return result(true, testsTotal);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const contentHash = (path) => {
  try {
    return createHash('sha256').update(readFileSync(path)).digest('hex');
  } catch (error) {
    throw new BenchBreakdown(`No se puede leer ${path}: ${error.message}`);
  }
};

// Grades only what the metrics need: oldest first until one passes, then
// smallest first until one passes, then the final file. Equal content is graded once.
export async function gradeSnapshots(snapshots, finalPath, task, opts = {}) {
  const started = Date.now();
  const gradeFn = opts.gradeFn ?? grade;
  const cache = new Map();
  const results = [];
  const gradeOne = async ({ path, atMs }) => {
    const hash = contentHash(path);
    if (!cache.has(hash)) {
      const r = await gradeFn(path, task, opts);
      cache.set(hash, r);
      results.push({ path, ...(atMs === undefined ? {} : { atMs }), ...r });
    }
    return cache.get(hash);
  };

  const sized = snapshots.map((snapshot) => ({ ...snapshot, bytes: readFileSync(snapshot.path).length }));
  let firstPassMs = null;
  for (const snapshot of [...sized].sort((a, b) => a.atMs - b.atMs)) {
    if ((await gradeOne(snapshot)).pass) {
      firstPassMs = snapshot.atMs;
      break;
    }
  }
  let best = null;
  if (firstPassMs !== null) {
    for (const snapshot of [...sized].sort((a, b) => a.bytes - b.bytes || a.atMs - b.atMs)) {
      const r = await gradeOne(snapshot);
      if (r.pass) {
        best = r;
        break;
      }
    }
  }
  const hasFinal = finalPath !== null && existsSync(finalPath);
  const final = hasFinal ? await gradeOne({ path: finalPath }) : null;
  if (final?.pass && (!best || final.bytes < best.bytes)) best = final;

  const counted = best ?? final;
  const bestBytes = best ? best.bytes : null;
  return {
    deliverable: best ? 'pasa' : (hasFinal || snapshots.length ? 'no_pasa' : 'sin_archivo'),
    firstPassMs,
    bestBytes,
    finalPass: Boolean(final?.pass),
    // A suite without a best known size has no golf score.
    score: best && task.bestSize ? score(best.bytes, task.bestSize, true) : 0,
    testsPassed: counted ? counted.testsPassed : 0,
    testsTotal: counted ? counted.testsTotal : (task.tests?.length ?? 0),
    slow: results.some((r) => r.slow),
    gradingMs: Date.now() - started,
    results,
  };
}
