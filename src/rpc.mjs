// Client for `pi --mode rpc`: one JSON record per line on stdin and stdout.
import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import { BenchBreakdown } from './errors.mjs';

const STDERR_KEPT = 64 * 1024;
const NOISE_KEPT = 200;
const DRAIN_MS = 500;
const SHOWN_IN_ERRORS = 2000;

// Records end at LF only. `readline` also splits on U+2028 and U+2029, which
// are valid inside JSON strings.
export function readJsonLines(stream, onLine) {
  const decoder = new StringDecoder('utf8');
  let buffer = '';
  const emit = (line) => onLine(line.endsWith('\r') ? line.slice(0, -1) : line);
  stream.on('data', (chunk) => {
    const parts = decoder.write(chunk).split('\n');
    parts[0] = buffer + parts[0];
    buffer = parts.pop();
    parts.forEach(emit);
  });
  stream.on('end', () => {
    buffer += decoder.end();
    if (buffer) emit(buffer);
    buffer = '';
  });
}

function parseRecord(line) {
  try {
    const value = JSON.parse(line);
    return value !== null && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

// `env` is used as given, never merged with this process's environment.
// The child leads its own process group, so a Ctrl-C in the terminal does not reach it.
export function startRpc(argv, { cwd, env } = {}) {
  const child = spawn(argv[0], argv.slice(1), { cwd, env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
  const pending = new Map();
  const listeners = [];
  const noise = [];
  let stderr = '';
  let ended = null;
  let lastId = 0;

  const goneError = (type) => {
    const how = `código ${ended.code}, señal ${ended.signal}`;
    let message = `pi terminó (${how}) sin responder a «${type}»`;
    if (stderr) message += `\nSalida de error: ${stderr.slice(-SHOWN_IN_ERRORS)}`;
    if (noise.length) message += `\nSalida no JSON: ${noise.join('\n').slice(-SHOWN_IN_ERRORS)}`;
    return new BenchBreakdown(message);
  };

  const exited = new Promise((resolve) => {
    let drain;
    const finish = (code, signal) => {
      if (ended) return;
      ended = { code, signal };
      clearTimeout(drain);
      for (const { type, reject, timer } of pending.values()) {
        clearTimeout(timer);
        reject(goneError(type));
      }
      pending.clear();
      resolve(ended);
    };
    // The program could not be started.
    child.on('error', (error) => {
      stderr += `${error.message}\n`;
      finish(null, null);
    });
    // `close` comes after all output was read. A surviving grandchild can hold the
    // pipes open forever, so after `exit` the wait for it is bounded.
    child.on('exit', (code, signal) => {
      drain = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
        finish(code, signal);
      }, DRAIN_MS);
    });
    child.on('close', finish);
  });

  readJsonLines(child.stdout, (line) => {
    if (!line.trim()) return;
    const record = parseRecord(line);
    if (!record) {
      noise.push(line);
      if (noise.length > NOISE_KEPT) noise.shift();
      return;
    }
    const waiting = record.type === 'response' ? pending.get(record.id) : undefined;
    if (!waiting) {
      for (const listener of listeners) listener(record);
      return;
    }
    pending.delete(record.id);
    clearTimeout(waiting.timer);
    waiting.resolve(record);
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (text) => { stderr = (stderr + text).slice(-STDERR_KEPT); });
  // Writing to a process that already left fails with EPIPE; `exited` reports it.
  child.stdin.on('error', () => {});

  const send = (object) => {
    if (child.stdin.writable) child.stdin.write(`${JSON.stringify(object)}\n`);
  };

  return {
    pid: child.pid,
    exited,
    get stderr() { return stderr; },
    get noise() { return [...noise]; },
    send,
    onEvent(fn) { listeners.push(fn); },
    // Resolves with the response record, also when it says `success: false`.
    request(command, { timeoutMs } = {}) {
      if (ended) return Promise.reject(goneError(command.type));
      const id = command.id ?? `bench-${++lastId}`;
      return new Promise((resolve, reject) => {
        const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
          pending.delete(id);
          reject(new BenchBreakdown(`pi no respondió a «${command.type}» en ${timeoutMs} ms`));
        }, timeoutMs);
        pending.set(id, { type: command.type, resolve, reject, timer });
        send({ ...command, id });
      });
    },
    // SIGKILL to the group. Processes that moved to a group of their own survive.
    killGroup() {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, 'SIGKILL');
      } catch (error) {
        // EPERM: macOS answers it for a group with only zombies left.
        if (error.code !== 'ESRCH' && error.code !== 'EPERM') throw error;
      }
    },
  };
}
