// One bench on the machine at a time, whatever the experiment: two would load
// the GPU together, and one could remove what the other is saving.
import { spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { dirname } from 'node:path';
import { BenchBreakdown } from './errors.mjs';

const BENCH_SCRIPT = 'pi-here-bench.mjs';

// Whether `pid` is alive and still a bench (a pid can be reused by anything).
function benchAlive(pid) {
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error.code !== 'EPERM') return false;
  }
  const result = spawnSync('/bin/ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' });
  return result.status === 0 && result.stdout.includes(BENCH_SCRIPT);
}

function readLock(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/** The holder `{pid, experiment, startedAt}` of the lock at `path` if a bench is alive, else `null`. Never writes. */
export function runningBench(path, { isBench = benchAlive } = {}) {
  const holder = readLock(path);
  return holder && Number.isInteger(holder.pid) && isBench(holder.pid) ? holder : null;
}

/** Takes the lock at `path` or throws a fatal BenchBreakdown. Returns `release`. */
export function acquireLock(path, { experiment, isBench = benchAlive } = {}) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const mine = { pid: process.pid, experiment, startedAt: new Date().toISOString() };
  for (let attempt = 0; ; attempt++) {
    let fd;
    try {
      fd = openSync(path, 'wx', 0o600);
    } catch (error) {
      if (error.code !== 'EEXIST') throw new BenchBreakdown(`No se pudo crear el cerrojo ${path}: ${error.code}`, { fatal: true });
      const holder = readLock(path);
      if (holder && Number.isInteger(holder.pid) && isBench(holder.pid)) {
        throw new BenchBreakdown(`Ya corre otro banco en este equipo (pid ${holder.pid}, experimento \`${holder.experiment}\`, `
          + `desde ${holder.startedAt ?? '?'}): espera a que termine o páusalo`, { fatal: true });
      }
      if (attempt > 0) throw new BenchBreakdown(`No se pudo tomar el cerrojo ${path}`, { fatal: true });
      rmSync(path, { force: true }); // left by a bench that is gone
      continue;
    }
    try {
      writeSync(fd, `${JSON.stringify(mine)}\n`);
    } finally {
      closeSync(fd);
    }
    return () => {
      if (readLock(path)?.pid === process.pid) rmSync(path, { force: true });
    };
  }
}
