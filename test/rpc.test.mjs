import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BenchBreakdown } from '../src/errors.mjs';
import { startRpc } from '../src/rpc.mjs';

const FAKE_PI = fileURLToPath(new URL('./fake-pi.mjs', import.meta.url));
const cleanups = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()();
});

function tempDir() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'rpc-test-')));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function start(argv, options = {}) {
  const rpc = startRpc(argv, { cwd: options.cwd ?? tempDir(), env: options.env ?? { PATH: process.env.PATH } });
  cleanups.push(async () => {
    rpc.killGroup();
    await rpc.exited;
  });
  return rpc;
}

// A child written for one framing case. `read(fn)` hands it each input record.
function inline(body) {
  const prelude = `
    let input = '';
    const out = (value) => process.stdout.write(JSON.stringify(value) + '\\n');
    const read = (fn) => process.stdin.on('data', (chunk) => {
      const lines = (input + chunk).split('\\n');
      input = lines.pop();
      for (const line of lines) fn(JSON.parse(line));
    });
  `;
  return start([process.execPath, '-e', prelude + body]);
}

function fake(script = {}) {
  const cwd = tempDir();
  const log = join(cwd, 'commands.jsonl');
  const env = { PATH: process.env.PATH, FAKE_PI_SCRIPT: JSON.stringify(script), FAKE_PI_LOG: log };
  const rpc = start([process.execPath, FAKE_PI], { cwd, env });
  const events = [];
  const waiting = [];
  rpc.onEvent((event) => {
    events.push(event);
    for (const entry of [...waiting]) {
      if (entry.type !== event.type) continue;
      waiting.splice(waiting.indexOf(entry), 1);
      entry.resolve(event);
    }
  });
  const next = (type) => within(new Promise((resolve) => waiting.push({ type, resolve })), 3000, `no llegó ${type}`);
  const ask = (command) => rpc.request(command, { timeoutMs: 3000 });
  const logged = () => readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  return { rpc, cwd, events, next, ask, logged };
}

function within(promise, ms = 3000, what = 'plazo vencido') {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(what)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('a record split in two chunks, inside a character, arrives whole', async () => {
  const rpc = inline(`
    read((command) => {
      const bytes = Buffer.from(JSON.stringify({ id: command.id, type: 'response', data: 'año' }) + '\\n');
      const cut = bytes.indexOf(Buffer.from('ñ')) + 1;
      process.stdout.write(bytes.subarray(0, cut));
      setTimeout(() => process.stdout.write(bytes.subarray(cut)), 100);
    });
  `);
  const response = await rpc.request({ type: 'get_state' }, { timeoutMs: 3000 });
  assert.equal(response.data, 'año');
  assert.deepEqual(rpc.noise, []);
});

test('U+2028 and U+2029 inside a string do not split the record', async () => {
  const rpc = inline(`
    read((command) => {
      const line = JSON.stringify({ id: command.id, type: 'response', data: 'a\\u2028b\\u2029c' });
      if (!line.includes('\\u2028')) process.exit(9);
      process.stdout.write(line + '\\r\\n');
    });
  `);
  const response = await rpc.request({ type: 'get_state' }, { timeoutMs: 3000 });
  assert.equal(response.data, 'a b c');
  assert.deepEqual(rpc.noise, []);
});

test('responses out of order reach their own request; other records are events', async () => {
  const rpc = inline(`
    const seen = [];
    read((command) => {
      seen.push(command);
      if (seen.length < 2) return;
      // A dialog may carry any id, even one that is pending.
      out({ type: 'extension_ui_request', id: seen[0].id, method: 'confirm', title: 't' });
      out({ type: 'response', command: 'parse', success: false, error: 'x' });
      for (const one of seen.reverse()) out({ id: one.id, type: 'response', command: one.type, success: false });
    });
  `);
  const events = [];
  rpc.onEvent((event) => events.push(event.type));
  const [first, second] = await Promise.all([
    rpc.request({ type: 'prompt', message: 'hi' }, { timeoutMs: 3000 }),
    rpc.request({ type: 'abort' }, { timeoutMs: 3000 }),
  ]);
  assert.equal(first.command, 'prompt');
  assert.equal(second.command, 'abort');
  assert.equal(first.success, false, 'a failed command still resolves');
  assert.deepEqual(events, ['extension_ui_request', 'response']);
});

test('request rejects when the process exits, and so do later requests', async () => {
  const rpc = inline(`read(() => { process.stderr.write('boom'); process.exit(3); });`);
  await assert.rejects(rpc.request({ type: 'get_state' }), (error) => {
    assert.ok(error instanceof BenchBreakdown);
    assert.match(error.message, /get_state/);
    assert.match(error.message, /código 3/);
    assert.match(error.message, /boom/);
    return true;
  });
  assert.deepEqual(await rpc.exited, { code: 3, signal: null });
  await assert.rejects(rpc.request({ type: 'abort' }), BenchBreakdown);
  rpc.send({ type: 'abort' });
});

test('a missing program rejects the request and settles exited', async () => {
  const rpc = start(['/nonexistent/pi']);
  await assert.rejects(rpc.request({ type: 'get_state' }, { timeoutMs: 3000 }), /ENOENT/);
  assert.deepEqual(await within(rpc.exited), { code: null, signal: null });
});

test('request rejects after its time limit', async () => {
  const rpc = inline(`read(() => {});`);
  await assert.rejects(rpc.request({ type: 'abort' }, { timeoutMs: 50 }), (error) => {
    assert.ok(error instanceof BenchBreakdown);
    assert.match(error.message, /abort.*50 ms/);
    return true;
  });
});

test('output that is not JSON is skipped and kept for diagnosis', async () => {
  const rpc = inline(`
    process.stderr.write('warning: something\\n');
    read((command) => {
      process.stdout.write('hello\\n\\n42\\n{broken\\n');
      out({ id: command.id, type: 'response', success: true });
    });
  `);
  const events = [];
  rpc.onEvent((event) => events.push(event));
  const response = await rpc.request({ type: 'get_state' }, { timeoutMs: 3000 });
  assert.equal(response.success, true);
  assert.deepEqual(rpc.noise, ['hello', '42', '{broken']);
  assert.deepEqual(events, []);
  rpc.killGroup();
  await rpc.exited;
  assert.match(rpc.stderr, /warning: something/);
});

test('the process gets exactly the given env and cwd', async () => {
  const cwd = tempDir();
  const body = `process.stdout.write(JSON.stringify({ type: 'env', cwd: process.cwd(), only: process.env.ONLY, home: process.env.HOME ?? null }) + '\\n')`;
  const rpc = start([process.execPath, '-e', body], { cwd, env: { ONLY: 'yes' } });
  const events = [];
  rpc.onEvent((event) => events.push(event));
  await within(rpc.exited);
  assert.deepEqual(events, [{ type: 'env', cwd, only: 'yes', home: null }]);
});

test('the process leads its own group and killGroup kills the whole group', async () => {
  const rpc = inline(`
    const child = require('node:child_process').spawn('sleep', ['60'], { stdio: 'inherit' });
    read((command) => out({ id: command.id, type: 'response', data: child.pid }));
  `);
  const { data: pid } = await rpc.request({ type: 'get_state' }, { timeoutMs: 3000 });
  assert.doesNotThrow(() => process.kill(-rpc.pid, 0));
  rpc.killGroup();
  assert.deepEqual(await within(rpc.exited), { code: null, signal: 'SIGKILL' });
  for (let i = 0; i < 100 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(alive(pid), false);
  rpc.killGroup();
});

test('exited settles even if a survivor keeps the output open', async () => {
  const rpc = inline(`
    const child = require('node:child_process').spawn('sleep', ['60'], { stdio: 'inherit', detached: true });
    child.unref();
    read((command) => {
      process.stdout.write(JSON.stringify({ id: command.id, type: 'response', data: child.pid }) + '\\n', () => process.exit(0));
    });
  `);
  const { data: pid } = await rpc.request({ type: 'get_state' }, { timeoutMs: 3000 });
  cleanups.push(() => { if (alive(pid)) process.kill(pid, 'SIGKILL'); });
  assert.deepEqual(await within(rpc.exited), { code: 0, signal: null });
});

test('fake pi: state, queue, stats and the command log', async () => {
  const { ask, logged } = fake();
  const state = await ask({ type: 'get_state' });
  assert.deepEqual(state.data.model, { provider: 'ollama', id: 'fake-model' });
  assert.equal(state.data.thinkingLevel, 'medium');
  assert.deepEqual((await ask({ type: 'clear_queue' })).data, { steering: [], followUp: [] });
  assert.equal((await ask({ type: 'get_session_stats' })).data.tokens.total, 0);
  assert.equal((await ask({ type: 'abort' })).success, true);
  assert.equal((await ask({ type: 'nope' })).success, false);
  assert.deepEqual(logged().map((entry) => entry.type), ['get_state', 'clear_queue', 'get_session_stats', 'abort', 'nope']);
});

test('fake pi: the get_state reply is configurable', async () => {
  const { ask } = fake({ state: { model: { provider: 'songe', id: 'other' }, thinkingLevel: 'high' } });
  const { data } = await ask({ type: 'get_state' });
  assert.deepEqual(data.model, { provider: 'songe', id: 'other' });
  assert.equal(data.thinkingLevel, 'high');
});

test('fake pi: each prompt runs the steps up to the next settle', async () => {
  const { ask, next, cwd, events, logged } = fake({ steps: [
    { write: { path: 'solution.js', content: 'one' } },
    { write: { path: 'sub/two.js', content: 'two' } },
    { settle: true },
    { write: { path: 'solution.js', content: 'three' } },
  ] });
  let settled = next('agent_settled');
  const response = await ask({ type: 'prompt', message: 'go' });
  assert.equal(response.data.disposition, 'started');
  assert.equal((await settled).aborted, false);
  assert.equal(readFileSync(join(cwd, 'solution.js'), 'utf8'), 'one');
  assert.equal(readFileSync(join(cwd, 'sub/two.js'), 'utf8'), 'two');
  assert.deepEqual(events.map((event) => event.type), ['tool_execution_end', 'tool_execution_end', 'agent_settled']);

  settled = next('agent_settled');
  await ask({ type: 'prompt', message: 'again' });
  await settled;
  assert.equal(readFileSync(join(cwd, 'solution.js'), 'utf8'), 'three');

  // With the script used up, a prompt just settles.
  settled = next('agent_settled');
  await ask({ type: 'prompt', message: 'once more' });
  await settled;
  assert.deepEqual(logged().map((entry) => entry.message), ['go', 'again', 'once more']);
});

test('fake pi: a handled prompt starts no run', async () => {
  const { ask, events } = fake({ steps: [{ handled: true }] });
  const response = await ask({ type: 'prompt', message: '/x' });
  assert.equal(response.data.disposition, 'handled');
  await ask({ type: 'get_state' });
  assert.deepEqual(events, []);
});

test('fake pi: a dialog blocks until answered, a notice does not', async () => {
  const { rpc, ask, next, events, logged } = fake({ steps: [
    { dialog: { method: 'notify', title: 'fyi' } },
    { dialog: { method: 'confirm', title: 'Allow rm?' } },
  ] });
  const asked = next('extension_ui_request');
  const settled = next('agent_settled');
  await ask({ type: 'prompt', message: 'go' });
  await asked;
  await ask({ type: 'get_state' });
  const dialog = events.find((event) => event.method === 'confirm');
  assert.equal(dialog.title, 'Allow rm?');
  assert.equal(events.some((event) => event.type === 'agent_settled'), false);
  rpc.send({ type: 'extension_ui_response', id: dialog.id, cancelled: true });
  await settled;
  assert.deepEqual(logged().at(-1), { type: 'extension_ui_response', id: dialog.id, cancelled: true });
});

test('fake pi: extension errors at startup and during a run, and stderr', async () => {
  const { rpc, ask, next, events } = fake({
    startup: [{ extensionError: { error: 'early' } }, { stderr: 'noisy\n' }],
    steps: [{ extensionError: { extensionPath: '/x.ts', event: 'tool_call', error: 'late' } }],
  });
  await ask({ type: 'get_state' });
  const settled = next('agent_settled');
  await ask({ type: 'prompt', message: 'go' });
  await settled;
  const errors = events.filter((event) => event.type === 'extension_error');
  assert.deepEqual(errors.map((event) => event.error), ['early', 'late']);
  assert.deepEqual(errors[1], { type: 'extension_error', extensionPath: '/x.ts', event: 'tool_call', error: 'late' });
  assert.match(rpc.stderr, /noisy/);
});

test('fake pi: abort ends a hung run, settling before it answers', async () => {
  const { ask, events } = fake({ steps: [{ hang: true }] });
  await ask({ type: 'prompt', message: 'go' });
  await ask({ type: 'clear_queue' });
  assert.deepEqual(events, []);
  await ask({ type: 'abort' });
  assert.deepEqual(events, [{ type: 'agent_settled', aborted: true }]);
});

test('fake pi: with ignoreAbort neither abort nor SIGTERM end it', async () => {
  const { rpc, ask, events } = fake({ steps: [{ ignoreAbort: true }, { hang: true }] });
  await ask({ type: 'prompt', message: 'go' });
  await assert.rejects(rpc.request({ type: 'abort' }, { timeoutMs: 100 }), /no respondió/);
  process.kill(rpc.pid, 'SIGTERM');
  assert.equal((await ask({ type: 'get_state' })).success, true);
  assert.deepEqual(events, []);
  rpc.killGroup();
  assert.deepEqual(await within(rpc.exited), { code: null, signal: 'SIGKILL' });
});

test('fake pi: spawnChild leaves a process in its own group, like pi bash', async () => {
  const { rpc, ask, next, logged } = fake({ steps: [{ spawnChild: true }, { hang: true }] });
  const done = next('tool_execution_end');
  await ask({ type: 'prompt', message: 'go' });
  await done;
  const { pid } = logged().find((entry) => entry.type === 'fake_child');
  cleanups.push(() => { if (alive(pid)) process.kill(pid, 'SIGKILL'); });
  rpc.killGroup();
  await within(rpc.exited);
  assert.equal(alive(pid), true);
  assert.doesNotThrow(() => process.kill(-pid, 0));
});

test('fake pi: exit ends the process without settling', async () => {
  const { rpc, ask, events, cwd } = fake({ steps: [{ exit: 7 }, { write: { path: 'late', content: 'x' } }] });
  await ask({ type: 'prompt', message: 'go' });
  assert.deepEqual(await within(rpc.exited), { code: 7, signal: null });
  assert.deepEqual(events, []);
  assert.equal(existsSync(join(cwd, 'late')), false);
});
