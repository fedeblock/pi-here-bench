// One run: pi started in its RunEnv, the prompt, the time limit, and nothing
// of the run alive afterwards.
//
// Everything under `runEnv.dir` is the model's: names and contents can change
// while they are read. Only regular files are read, never through a link, never
// blocking and never past a size. What the driver keeps (copies of
// `solution.js`, the session) goes next to the run folder, where the run's
// profile lets nothing be written:
//
//   <holder>/run/                    runEnv.dir
//   <holder>/out/snapshots/<atMs>.js
//   <holder>/out/session.jsonl
//
// `runEnv.destroy()` removes them too: the caller copies them first.
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, realpathSync, writeSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { BenchBreakdown, Interrupted } from './errors.mjs';
import { startRpc } from './rpc.mjs';
import { RUN_TOKEN_VAR, sweep } from './sweep.mjs';

export const NUDGE = 'Continúa con tus propios supuestos hasta guardar la solución.';
export const MAX_NUDGES = 3;

const DIALOGS = ['select', 'confirm', 'input', 'editor'];
const STARTUP_MS = 60 * 1000; // get_state, before the clock
const STDERR_SETTLE_MS = 300; // error output of the start may come after the get_state answer
const COMMAND_MS = 30 * 1000;
const STATS_MS = 5 * 1000;
const EXIT_MS = 5 * 1000;
const IDLE_MS = 30 * 1000;
const SOLUTION_MAX = 1024 * 1024;
const SESSION_MAX = 1024 * 1024 * 1024;
const SHOWN = 2000;

const fatal = (message) => new BenchBreakdown(message, { fatal: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// pi prints its startup diagnostics as `Error: …` and `Warning: …` (colours
// aside). Only an error line is fatal: a failed extension load prints one and exits 1.
const errorLines = (text) => text.replace(/\x1b\[[0-9;]*m/g, '').split('\n').filter((line) => line.startsWith('Error:'));
const tail = (text) => (text ? `\nSalida de error: ${text.slice(-SHOWN)}` : '');

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((done, fail) => {
    resolve = done;
    reject = fail;
  });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

// ---- reading what the run left ----

// A real folder, not a link to one.
const isFolder = (path) => lstatSync(path, { throwIfNoEntry: false })?.isDirectory() === true;

// An open descriptor of a regular file, or null. Opening never follows a link
// and never waits (a FIFO opens at once and is then refused).
function openRegular(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  } catch {
    return null;
  }
  try {
    if (fstatSync(fd).isFile()) return fd;
  } catch { /* refused below */ }
  closeSync(fd);
  return null;
}

// Calls `onChunk` with what the file holds, at most `max` bytes; false if
// there was more.
function readAll(fd, max, onChunk) {
  const buffer = Buffer.allocUnsafe(64 * 1024);
  let total = 0;
  for (;;) {
    const count = readSync(fd, buffer, 0, buffer.length, null);
    if (count === 0) return true;
    total += count;
    if (total > max) return false;
    onChunk(buffer.subarray(0, count));
  }
}

// The content of `<workDir>/solution.js` if it is a regular file in a real
// folder, else null.
function readSolution(workDir, file = 'solution.js') {
  if (!isFolder(workDir)) return null;
  const fd = openRegular(join(workDir, file));
  if (fd === null) return null;
  try {
    const chunks = [];
    return readAll(fd, SOLUTION_MAX, (chunk) => chunks.push(Buffer.from(chunk))) ? Buffer.concat(chunks) : null;
  } catch {
    return null;
  } finally {
    closeSync(fd);
  }
}

// `file` inside `folder`, every folder on the way a real one.
function insideByFolders(folder, file) {
  const rel = relative(folder, file);
  if (!rel || rel.startsWith('..') || rel.startsWith(sep)) return false;
  let path = folder;
  for (const part of rel.split(sep).slice(0, -1)) {
    path = join(path, part);
    if (!isFolder(path)) return false;
  }
  return isFolder(folder);
}

// The session pi named, or else the newest `.jsonl` under the session folder.
function findSession(sessionDir, named) {
  if (typeof named === 'string' && named) return insideByFolders(sessionDir, named) ? named : null;
  let newest = null;
  const visit = (folder, depth) => {
    let names;
    try {
      names = readdirSync(folder);
    } catch {
      return;
    }
    for (const name of names) {
      const path = join(folder, name);
      const stat = lstatSync(path, { throwIfNoEntry: false });
      if (stat?.isDirectory() && depth < 3) visit(path, depth + 1);
      else if (stat?.isFile() && name.endsWith('.jsonl') && (!newest || stat.mtimeMs > newest.mtimeMs)) newest = { path, mtimeMs: stat.mtimeMs };
    }
  };
  if (isFolder(sessionDir)) visit(sessionDir, 0);
  return newest?.path ?? null;
}

// Copies a regular file to `to` (created new); false if it is not one or is too large.
function copyRegular(from, to, max) {
  const fd = openRegular(from);
  if (fd === null) return false;
  let out;
  try {
    out = openSync(to, 'wx', 0o600);
    const complete = readAll(fd, max, (chunk) => writeSync(out, chunk));
    if (complete) return true;
  } catch (error) {
    if (out === undefined) throw new BenchBreakdown(`No se pudo copiar la sesión a ${to}: ${error.message}`);
  } finally {
    closeSync(fd);
    if (out !== undefined) closeSync(out);
  }
  return false;
}

// Copies of `solution.js`, each time its content changes. Times are whole
// milliseconds from the prompt, never past `limitMs`. Once frozen (at the
// deadline), nothing more is read: what the run writes later does not count.
function snapshotStore(outDir, workDir, limitMs, file) {
  const folder = join(outDir, 'snapshots');
  mkdirSync(folder);
  const snapshots = [];
  let last = null;
  let frozen = null;
  const store = {
    snapshots,
    // The path of the copy that holds the file now, or null if there is none.
    take(atMs) {
      if (frozen) return frozen.path;
      const content = readSolution(workDir, file);
      if (content === null) return null;
      if (last?.content.equals(content)) return last.path;
      const at = Math.min(Math.max(0, Math.floor(atMs)), Math.floor(limitMs));
      let path = join(folder, `${at}.js`);
      for (let k = 1; snapshots.some((snapshot) => snapshot.path === path); k++) path = join(folder, `${at}-${k}.js`);
      let fd;
      try {
        fd = openSync(path, 'wx', 0o600);
        writeSync(fd, content);
      } catch (error) {
        throw new BenchBreakdown(`No se pudo guardar la copia ${path}: ${error.message}`);
      } finally {
        if (fd !== undefined) closeSync(fd);
      }
      last = { content, path };
      snapshots.push({ atMs: at, path });
      return path;
    },
    freeze(atMs) {
      if (!frozen) frozen = { path: store.take(atMs) };
      return frozen.path;
    },
  };
  return store;
}

// ---- the run ----

export async function driveRun({ runEnv, arm, timeLimitMs, signal, graceMs = 10000, idle }) {
  if (!Number.isFinite(timeLimitMs) || timeLimitMs <= 0) throw new TypeError(`timeLimitMs no válido: ${timeLimitMs}`);
  if (!Number.isFinite(graceMs) || graceMs < 0) throw new TypeError(`graceMs no válido: ${graceMs}`);
  if (typeof idle !== 'function') throw new TypeError('falta idle (Proxy.waitIdle)');
  const { token } = runEnv;
  if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token) || runEnv.env?.[RUN_TOKEN_VAR] !== token) {
    throw new TypeError(`El RunEnv no lleva su token en ${RUN_TOKEN_VAR}`);
  }
  if (signal?.aborted) throw new Interrupted('Ejecución interrumpida antes de empezar');

  // lsof reports real paths.
  const dir = realpathSync(runEnv.dir);
  const outDir = join(dirname(dir), 'out');
  try {
    mkdirSync(outDir);
  } catch (error) {
    throw new BenchBreakdown(`No se pudo crear ${outDir} (${error.code}): cada RunEnv sirve para un solo arranque de pi`);
  }
  const store = snapshotStore(outDir, runEnv.workDir, timeLimitMs, runEnv.solutionFile);

  const dialogs = [];
  const extensionErrors = [];
  let t0 = null;
  let settled = deferred();
  const trouble = deferred(); // the event listener failed

  let onAbort;
  const interrupted = new Promise((_, reject) => {
    onAbort = () => reject(new Interrupted('Ejecución interrumpida'));
    signal?.addEventListener('abort', onAbort, { once: true });
  });
  interrupted.catch(() => {});
  // Stops waiting when the listener fails or the signal aborts.
  const guard = (promise) => Promise.race([promise, trouble.promise, interrupted]);

  const rpc = startRpc(runEnv.argv, { cwd: runEnv.workDir, env: runEnv.env });
  let gone = false;
  rpc.exited.then(() => { gone = true; });

  const handle = (event) => {
    if (event.type === 'response') return; // late answer to a request that timed out
    if (event.type === 'extension_ui_request' && DIALOGS.includes(event.method)) {
      dialogs.push({ method: event.method, title: typeof event.title === 'string' ? event.title : String(event.title ?? '') });
      rpc.send({ type: 'extension_ui_response', id: event.id, cancelled: true });
    } else if (event.type === 'extension_error') {
      extensionErrors.push(`${event.extensionPath ?? '?'} (${event.event ?? '?'}): ${event.error ?? ''}`.slice(0, SHOWN));
    } else if (event.type === 'tool_execution_end' && t0 !== null) {
      const at = performance.now() - t0;
      if (at < timeLimitMs) store.take(at); // later ones wait for the deadline, which freezes the copies

    } else if (event.type === 'agent_settled') {
      settled.resolve(event);
    }
  };
  rpc.onEvent((event) => {
    try {
      handle(event);
    } catch (error) {
      trouble.reject(error instanceof BenchBreakdown ? error : new BenchBreakdown(`Fallo al atender un evento de pi: ${error.message}`));
    }
  });

  let deadlineTimer;
  let outcome;
  let failure;
  try {
    outcome = await conduct();
  } catch (error) {
    failure = error;
  }
  clearTimeout(deadlineTimer);
  signal?.removeEventListener('abort', onAbort);

  // Nothing of the run may outlive this: pi's group while it is there, then
  // every process that carries the run's token, wherever it works. One working
  // under the run folder without the token is reported, never killed.
  if (!gone) rpc.killGroup();
  await Promise.race([rpc.exited, sleep(EXIT_MS)]);
  const { left } = await sweep(dir, token);
  if (left.length) {
    const why = failure ? ` (antes: ${failure.message})` : '';
    throw new BenchBreakdown(`Siguen procesos de la ejecución, o sin su token en ${dir} (no se matan): ${left.join(', ')}${why}`);
  }
  if (failure) {
    if (!(failure instanceof Interrupted)) await idle(IDLE_MS);
    throw failure;
  }
  if (!(await idle(IDLE_MS))) throw new BenchBreakdown(`Ollama no quedó ocioso ${IDLE_MS / 1000} s después de la ejecución`);

  // With no process left, the file cannot change while it is read. After a
  // deadline, this is the copy taken then.
  const finalPath = store.take(outcome.wallMs);
  const session = findSession(runEnv.sessionDir, outcome.sessionFile);
  const sessionCopy = join(outDir, 'session.jsonl');
  const sessionFile = session && copyRegular(session, sessionCopy, SESSION_MAX) ? sessionCopy : null;

  return {
    timedOut: outcome.timedOut,
    wallMs: outcome.wallMs,
    snapshots: store.snapshots,
    finalPath,
    dialogs,
    nudges: outcome.nudges,
    sessionFile,
    stats: outcome.stats,
    extensionErrors,
  };

  async function startFailure(error) {
    await Promise.race([rpc.exited, sleep(1000)]);
    const stderr = rpc.stderr.trim();
    const message = `pi no arrancó: ${error.message}${error.message.includes(stderr) ? '' : tail(stderr)}`;
    return errorLines(stderr).length ? fatal(message) : new BenchBreakdown(message);
  }

  async function conduct() {
    let state;
    try {
      state = await guard(rpc.request({ type: 'get_state' }, { timeoutMs: STARTUP_MS }));
      await guard(sleep(STDERR_SETTLE_MS));
    } catch (error) {
      if (error instanceof Interrupted) throw error;
      throw await startFailure(error);
    }
    if (extensionErrors.length) throw fatal(`Una extensión falló al arrancar: ${extensionErrors.join('; ')}`);
    const errors = errorLines(rpc.stderr);
    if (errors.length) throw fatal(`pi informó de un error al arrancar: ${errors.join('; ').slice(0, SHOWN)}`);
    if (gone) throw await startFailure(new Error('terminó antes del prompt'));

    const slash = arm.model.indexOf('/');
    const [provider, id] = [arm.model.slice(0, slash), arm.model.slice(slash + 1)];
    const model = state.data?.model;
    if (!state.success || model?.provider !== provider || model?.id !== id) {
      throw fatal(`pi usa el modelo ${model?.provider}/${model?.id}, no el pedido ${arm.model}`);
    }
    if (state.data.thinkingLevel !== arm.thinking) {
      throw fatal(`pi usa el razonamiento ${state.data.thinkingLevel}, no el pedido ${arm.thinking}`);
    }

    t0 = performance.now();
    // At the deadline, the file as it is then is the last that counts.
    let deadlineAt;
    const deadline = new Promise((resolve) => {
      deadlineTimer = setTimeout(() => {
        deadlineAt = performance.now() - t0;
        try {
          store.freeze(deadlineAt);
        } catch (error) {
          trouble.reject(error);
        }
        resolve('deadline');
      }, timeLimitMs);
    });
    const exited = rpc.exited.then(() => 'exited');
    let message = runEnv.prompt;
    let nudges = 0;
    let wallMs;
    let timedOut = false;
    for (;;) {
      settled = deferred();
      const answer = await guard(Promise.race([rpc.request({ type: 'prompt', message }, { timeoutMs: COMMAND_MS }), deadline]));
      if (answer === 'deadline') {
        timedOut = true;
        break;
      }
      if (!answer.success || answer.data?.disposition !== 'started') {
        throw new BenchBreakdown(`pi no empezó con el prompt: ${JSON.stringify(answer).slice(0, SHOWN)}`);
      }
      const how = await guard(Promise.race([settled.promise, deadline, exited]));
      if (how === 'exited') {
        const { code, signal: by } = await rpc.exited;
        throw new BenchBreakdown(`pi terminó sin agent_settled (código ${code}, señal ${by})${tail(rpc.stderr)}`);
      }
      if (how === 'deadline') {
        timedOut = true;
        break;
      }
      wallMs = performance.now() - t0;
      const timeLeft = wallMs < timeLimitMs;
      if (!arm.autoReply || nudges >= MAX_NUDGES || !timeLeft || readSolution(runEnv.workDir, runEnv.solutionFile) !== null) break;
      nudges++;
      message = NUDGE;
    }

    if (!timedOut) clearTimeout(deadlineTimer);
    let answered = true;
    if (timedOut) {
      wallMs = deadlineAt;
      answered = await stop();
    }
    let stats = null;
    if (answered && !gone) {
      const reply = await guard(rpc.request({ type: 'get_session_stats' }, { timeoutMs: STATS_MS }))
        .catch((error) => { if (error instanceof Interrupted) throw error; return null; });
      if (reply?.success) stats = reply.data ?? null;
    }
    return { timedOut, wallMs, nudges, stats, sessionFile: state.data.sessionFile };
  }

  // `clear_queue` first: `abort` would go on with the queued messages. abort
  // answers once pi is idle; the grace covers both.
  async function stop() {
    const until = performance.now() + graceMs;
    const remaining = () => Math.max(1, until - performance.now());
    const tolerate = (error) => {
      if (error instanceof Interrupted) throw error;
      return null;
    };
    await guard(rpc.request({ type: 'clear_queue' }, { timeoutMs: remaining() })).catch(tolerate);
    const reply = await guard(rpc.request({ type: 'abort' }, { timeoutMs: remaining() })).catch(tolerate);
    return reply !== null;
  }
}
