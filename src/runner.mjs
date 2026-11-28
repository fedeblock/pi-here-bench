// An experiment from its first pending run to its last, and one run from its
// RunEnv to its record.
//
// A run counts only once its record is saved, whole. Pausing waits for the run
// in progress (its grading too); a second Ctrl-C, SIGTERM or SIGHUP aborts it,
// and an aborted run is not a result. A bench breakdown is retried up to twice;
// a fatal one, or any other error, stops the experiment at once.
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { gradeSnapshots } from './codegolf/grade.mjs';
import { driveRun } from './driver.mjs';
import { BenchBreakdown, Interrupted } from './errors.mjs';
import { plan } from './matrix.mjs';
import { prepareRun } from './runenv.mjs';
import { checkLoaded, endState, metrics, readSession } from './session.mjs';

export const MAX_ATTEMPTS = 3; // the first and 2 retries
export const SLEEP_GAP_MS = 30 * 1000;
const BEAT_MS = 1000;
const IDLE_BEFORE_MS = 30 * 1000;
const HARD_SIGNALS = ['SIGTERM', 'SIGHUP'];

const everySecond = (beat) => {
  const timer = setInterval(beat, BEAT_MS);
  return () => clearInterval(timer);
};

// Rejects as soon as `signal` aborts, whatever `promise` does.
function abortable(promise, signal) {
  if (signal.aborted) return Promise.reject(new Interrupted('Interrumpido'));
  return new Promise((resolve, reject) => {
    const stop = () => reject(new Interrupted('Interrumpido'));
    signal.addEventListener('abort', stop, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
  });
}

/**
 * Runs what is pending of `experiment`. Resolves with `{status, done, total}`:
 * `completo`, `pausado` (with `interrupted: true` if a run was aborted) or
 * `detenido` (with `reason`).
 *
 * deps: `arms`, `store` (openStore), `conduct(run, {signal, attempt})` →
 * `{result, filesDir, dispose}`, `warm()` → `{digest, contextLength}`,
 * `expected` `{digest, contextWindow}`, `pauseFile`, and for the tests
 * `signals` (process), `now` (wall clock), `heartbeat(beat)` → stop, `log`.
 */
export async function runExperiment(experiment, {
  arms, store, conduct, warm, expected, pauseFile,
  signals = process, now = Date.now, heartbeat = everySecond, log = console.log,
}) {
  const runs = plan(experiment, arms);
  const total = runs.length;
  const done = () => runs.filter((run) => store.done.has(run.key)).length;
  const pending = runs.filter((run) => !store.done.has(run.key));
  rmSync(pauseFile, { force: true });

  let pauseAsked = false;
  const hard = new AbortController();
  const onInterrupt = () => {
    if (!pauseAsked) {
      pauseAsked = true;
      log('Ctrl-C: se termina la corrida en curso (con su calificación) y se sale. Otro Ctrl-C la aborta y no se guarda.');
      return;
    }
    if (!hard.signal.aborted) log('Segundo Ctrl-C: se aborta la corrida en curso; queda interrumpida y no se guarda.');
    hard.abort();
  };
  const onHard = (name) => () => {
    if (!hard.signal.aborted) log(`${name}: se aborta la corrida en curso; no se guarda.`);
    hard.abort();
  };
  const hardHandlers = HARD_SIGNALS.map((name) => [name, onHard(name)]);
  signals.on('SIGINT', onInterrupt);
  for (const [name, handler] of hardHandlers) signals.on(name, handler);

  const pauseWanted = () => pauseAsked || existsSync(pauseFile);
  const interrupted = () => ({ status: 'pausado', done: done(), total, interrupted: true });
  const stopped = (reason) => {
    log(`Experimento detenido: ${reason}`);
    return { status: 'detenido', done: done(), total, reason };
  };

  try {
    for (const run of pending) {
      if (pauseWanted()) return { status: 'pausado', done: done(), total };
      const label = `[${done() + 1}/${total}] ${run.key}`;
      for (let attempt = 1; ; attempt++) {
        let slept = false;
        let output = null;
        try {
          const warmed = await abortable(warm(), hard.signal);
          if (warmed.digest !== expected.digest) {
            throw new BenchBreakdown(`El modelo cambió: digest ${warmed.digest}, el experimento usa ${expected.digest}`, { fatal: true });
          }
          if (warmed.contextLength !== expected.contextWindow) {
            throw new BenchBreakdown(`El contexto efectivo cambió: ${warmed.contextLength}, el experimento usa ${expected.contextWindow}`, { fatal: true });
          }
          // A pause asked while the model loaded: the run has not started.
          if (pauseWanted()) return { status: 'pausado', done: done(), total };
          log(`${label}${attempt > 1 ? ` (intento ${attempt})` : ''}: empieza`);

          // The Mac slept if the wall clock jumped between two beats.
          const sleepy = new AbortController();
          let last = now();
          const beat = () => {
            const at = now();
            if (at - last > SLEEP_GAP_MS && !slept) {
              slept = true;
              sleepy.abort();
            }
            last = at;
          };
          const stop = heartbeat(beat);
          try {
            output = await conduct(run, { signal: AbortSignal.any([hard.signal, sleepy.signal]), attempt });
          } finally {
            stop();
            beat();
          }
          if (slept) throw new BenchBreakdown('El equipo durmió durante la corrida: sus tiempos no valen');

          const { result } = output;
          store.save({
            key: run.key, suite: run.suite, task: run.task, rep: run.rep, arm: run.arm.id,
            ...result, attempt, finishedAt: new Date(now()).toISOString(),
          }, output.filesDir);
          log(`${label}: ${result.end}, ${result.deliverable}${result.bestBytes === null ? '' : `, ${result.bestBytes} bytes`}`
            + ` (${Math.round(result.wallMs / 1000)} s)`);
          break;
        } catch (caught) {
          let error = caught;
          if (hard.signal.aborted) {
            log(`${label}: interrumpida, no se guarda`);
            return interrupted();
          }
          if (slept && error instanceof Interrupted) error = new BenchBreakdown('El equipo durmió durante la corrida: sus tiempos no valen');
          if (!(error instanceof BenchBreakdown)) return stopped(`${run.key}: fallo del banco (${error.name}): ${error.message}`);
          if (error.fatal) return stopped(`${run.key}: ${error.message}`);
          log(`${label}: avería del banco (intento ${attempt} de ${MAX_ATTEMPTS}): ${error.message}`);
          if (attempt >= MAX_ATTEMPTS) return stopped(`${run.key}: ${MAX_ATTEMPTS} averías seguidas; la última: ${error.message}`);
        } finally {
          output?.dispose();
        }
      }
    }
    return { status: 'completo', done: done(), total };
  } finally {
    signals.off('SIGINT', onInterrupt);
    for (const [name, handler] of hardHandlers) signals.off(name, handler);
  }
}

// ---- one run ----

// Copies the regular files the driver left in `<holder>/out` (nothing of the
// run can write there) into `to`.
function copyOut(outDir, drive, to) {
  const copy = (from, target) => {
    if (!lstatSync(from).isFile()) throw new BenchBreakdown(`${from} no es un archivo normal`);
    copyFileSync(from, target, constants.COPYFILE_EXCL);
  };
  const snapshots = join(to, 'snapshots');
  mkdirSync(snapshots);
  const moved = (path) => join(snapshots, basename(path));
  for (const snapshot of drive.snapshots) {
    if (dirname(snapshot.path) !== join(outDir, 'snapshots')) throw new BenchBreakdown(`Copia fuera de ${outDir}: ${snapshot.path}`);
    copy(snapshot.path, moved(snapshot.path));
  }
  if (drive.sessionFile) copy(drive.sessionFile, join(to, 'session.jsonl'));
  return {
    snapshots: drive.snapshots.map(({ atMs, path }) => ({ atMs, path: moved(path) })),
    finalPath: drive.finalPath && moved(drive.finalPath),
    sessionFile: drive.sessionFile ? join(to, 'session.jsonl') : null,
  };
}

/**
 * The production conductor: prepares the RunEnv, drives pi, keeps copies of
 * what it left, removes it, reads the session and grades the copies.
 * `prepare`, `drive`, `gradeFn` and `stagingRoot` exist for the tests.
 */
export function makeConductor({
  tasks, contextWindow, timeLimitMs, proxy, home, jarDir, log,
  prepare = prepareRun, drive = driveRun, gradeFn, stagingRoot = tmpdir(),
}) {
  return async (run, { signal }) => {
    const task = tasks[run.suite]?.[run.task];
    if (!task) throw new BenchBreakdown(`No está cargada la tarea ${run.suite}/${run.task}`, { fatal: true });
    if (!(await proxy.waitIdle(IDLE_BEFORE_MS))) throw new BenchBreakdown('Ollama sigue ocupado antes de empezar la corrida');
    const staging = mkdtempSync(join(stagingRoot, 'phb-files-'));
    let kept = false;
    try {
      const runEnv = prepare({ arm: run.arm, task, contextWindow, proxyPort: proxy.port, home, jarDir });
      let driven;
      let copies;
      let failure;
      try {
        driven = await drive({ runEnv, arm: run.arm, timeLimitMs, signal, idle: (ms) => proxy.waitIdle(ms) });
        copies = copyOut(join(dirname(runEnv.dir), 'out'), driven, staging);
      } catch (error) {
        failure = error;
      }
      // Only now: it removes the copies of the driver too.
      try {
        runEnv.destroy();
      } catch (error) {
        log(`Aviso del banco (no afecta a la corrida): ${error.message}`);
      }
      if (failure) throw failure;

      if (!copies.sessionFile) throw new BenchBreakdown('pi no dejó una sesión que leer');
      const entries = readSession(copies.sessionFile);
      const measured = metrics(entries);
      checkLoaded(run.arm, measured);
      const end = endState(entries, driven, contextWindow);

      const graded = await gradeSnapshots(copies.snapshots, copies.finalPath, task, { jarDir, signal, ...(gradeFn ? { gradeFn } : {}) });
      const relative = (path) => `snapshots/${basename(path)}`;
      writeFileSync(join(staging, 'grading.json'),
        `${JSON.stringify(graded.results.map((entry) => ({ ...entry, path: relative(entry.path) })), null, 2)}\n`);
      kept = true;
      return {
        result: {
          end,
          deliverable: graded.deliverable,
          firstPassMs: graded.firstPassMs,
          bestBytes: graded.bestBytes,
          finalPass: graded.finalPass,
          score: graded.score,
          testsPassed: graded.testsPassed,
          testsTotal: graded.testsTotal,
          slowGrading: graded.slow,
          gradingMs: graded.gradingMs,
          wallMs: Math.round(driven.wallMs),
          metrics: measured,
          dialogs: driven.dialogs,
          nudges: driven.nudges,
          extensionErrors: driven.extensionErrors,
        },
        filesDir: staging,
        dispose: () => rmSync(staging, { recursive: true, force: true }),
      };
    } finally {
      if (!kept) rmSync(staging, { recursive: true, force: true });
    }
  };
}

