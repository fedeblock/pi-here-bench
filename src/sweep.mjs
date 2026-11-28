// Processes of a run found by their working folder. pi's bash children leave
// its process group, so killing the group misses them; their working folder
// under the run's is what proves they belong to it.
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';

// Commands run outside the sandbox get this environment, never the run's.
export const SYSTEM_ENV = { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LANG: 'C' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// A Ctrl-C in the terminal reaches these helpers too: they ignore it (an
// ignored signal survives exec), and one killed anyway is an error, never an
// empty answer.
export function runSystem(file, args) {
  try {
    return execFileSync('/bin/sh', ['-c', 'trap "" INT TERM; exec "$0" "$@"', file, ...args],
      { env: SYSTEM_ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
  } catch (error) {
    if (error.signal || typeof error.stdout !== 'string') throw new Error(`${basename(file)} no terminó bien (${error.signal ?? error.message})`);
    return error.stdout; // lsof exits 1 when part of it finds nothing
  }
}

// Processes whose working folder is `dir` or inside it. `dir` must be a real
// path (no links on the way), as lsof reports them.
export function processesIn(dir) {
  const found = [];
  let pid = null;
  for (const line of runSystem('/usr/sbin/lsof', ['-n', '-w', '-d', 'cwd', '-Fpn']).split('\n')) {
    if (line.startsWith('p')) pid = Number(line.slice(1));
    else if (line.startsWith('n') && pid !== process.pid) {
      const path = line.slice(1);
      if (path === dir || path.startsWith(`${dir}/`)) found.push(pid);
    }
  }
  return [...new Set(found)];
}

// SIGKILL to every process working under `dir`, until none is left or the
// rounds run out. `left` is empty only when lsof said so: a listing that failed
// is left as `desconocido: …`.
export async function sweep(dir, { rounds = 10, pauseMs = 200 } = {}) {
  const killed = new Set();
  let left = [];
  for (let round = 0; round <= rounds; round++) {
    try {
      left = processesIn(dir);
    } catch (error) {
      left = [`desconocido: ${error.message}`];
      await sleep(pauseMs);
      continue;
    }
    if (!left.length || round === rounds) break;
    for (const pid of left) {
      killed.add(pid);
      try {
        process.kill(pid, 'SIGKILL');
      } catch { /* already gone */ }
    }
    await sleep(pauseMs);
  }
  return { killed: [...killed], left };
}
