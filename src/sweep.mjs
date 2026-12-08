// Processes of a run. Each run gets a random token in its environment, which
// every program it starts inherits: a process that carries it is the run's,
// wherever it works. pi's bash children leave its process group, so killing
// the group misses them. A process working under the run folder without the
// token proves nothing (the user's shell may have gone there): it is never
// killed, only reported.
import { execFileSync } from 'node:child_process';
import { basename } from 'node:path';

// The variable that carries the token of a run.
export const RUN_TOKEN_VAR = 'PI_HERE_BENCH_RUN';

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

function checkToken(token) {
  if (typeof token !== 'string' || !/^[0-9a-f]{32}$/.test(token)) throw new TypeError(`Token de ejecución no válido: ${JSON.stringify(token)}`);
}

// Processes whose environment holds the token. `ps -E` prints it after the
// arguments; the environment is the one each program started with.
export function tokenCarriers(token) {
  checkToken(token);
  const mark = new RegExp(`(^| )${RUN_TOKEN_VAR}=${token}( |$)`);
  const found = [];
  for (const line of runSystem('/bin/ps', ['-E', '-ww', '-axo', 'pid=,command=']).split('\n')) {
    const match = /^\s*(\d+) (.*)$/.exec(line);
    if (match && Number(match[1]) !== process.pid && mark.test(match[2])) found.push(Number(match[1]));
  }
  return found;
}

// `pid (command)`, without the environment.
function describe(pids) {
  const names = new Map();
  for (const line of runSystem('/bin/ps', ['-ww', '-axo', 'pid=,command=']).split('\n')) {
    const match = /^\s*(\d+) (.*)$/.exec(line);
    if (match) names.set(Number(match[1]), match[2].slice(0, 200));
  }
  return pids.map((pid) => `${pid} (${names.get(pid) ?? '?'})`);
}

// SIGKILL to every carrier of `token`, until none is left or the rounds run
// out. `left` names what is still there: carriers, processes working under
// `dir` without the token (never killed), or `desconocido: …` when a listing
// failed. Empty only when ps and lsof said so.
export async function sweep(dir, token, { rounds = 10, pauseMs = 200 } = {}) {
  checkToken(token);
  const killed = new Set();
  let left = [];
  for (let round = 0; round <= rounds; round++) {
    let carriers;
    let strangers;
    try {
      carriers = tokenCarriers(token);
      strangers = processesIn(dir).filter((pid) => !carriers.includes(pid));
      if (!carriers.length || round === rounds) {
        left = describe([...carriers, ...strangers]);
        break;
      }
    } catch (error) {
      left = [`desconocido: ${error.message}`];
      await sleep(pauseMs);
      continue;
    }
    for (const pid of carriers) {
      killed.add(pid);
      try {
        process.kill(pid, 'SIGKILL');
      } catch { /* already gone */ }
    }
    await sleep(pauseMs);
  }
  return { killed: [...killed], left };
}
