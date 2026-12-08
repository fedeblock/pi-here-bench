import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { driveRun, NUDGE } from '../src/driver.mjs';
import { BenchBreakdown, Interrupted } from '../src/errors.mjs';
import { processesIn, RUN_TOKEN_VAR } from '../src/sweep.mjs';

const FAKE_PI = fileURLToPath(new URL('./fake-pi.mjs', import.meta.url));
const ARM = { model: 'ollama/fake-model', thinking: 'medium', autoReply: false };
const PROMPT = 'Save your solution to ./solution.js.';

const cleanups = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

// A RunEnv laid out like prepareRun's, with the fake pi instead of the sandbox.
function setup(script = {}) {
  const holder = realpathSync(mkdtempSync(join(tmpdir(), 'driver-test-')));
  cleanups.push(() => rmSync(holder, { recursive: true, force: true }));
  const dir = join(holder, 'run');
  const [workDir, sessionDir] = ['work', 'sessions'].map((name) => join(dir, name));
  for (const path of [dir, workDir, sessionDir]) mkdirSync(path);
  const log = join(holder, 'commands.jsonl');
  const token = randomBytes(16).toString('hex');
  const runEnv = {
    dir,
    token,
    workDir,
    sessionDir,
    prompt: PROMPT,
    argv: [process.execPath, FAKE_PI],
    env: { PATH: process.env.PATH, FAKE_PI_SCRIPT: JSON.stringify(script), FAKE_PI_LOG: log, [RUN_TOKEN_VAR]: token },
  };
  const records = () => (existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : []);
  return { holder, runEnv, records };
}

const drive = (runEnv, options = {}) => driveRun({
  runEnv, arm: ARM, timeLimitMs: 5000, graceMs: 300, idle: async () => true, ...options,
});

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function dead(pid) {
  for (let i = 0; i < 40 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  return !alive(pid);
}

const readLog = (runEnv) => {
  const log = runEnv.env.FAKE_PI_LOG;
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)) : [];
};

// Runs `action` once `ready()` holds, checking every 10 ms.
function when(ready, action) {
  const timer = setInterval(() => {
    if (!ready()) return;
    clearInterval(timer);
    action();
  }, 10);
  cleanups.push(() => clearInterval(timer));
}

const childOf = (records) => records().find((record) => record.type === 'fake_child')?.pid;
const sent = (records, type) => records().filter((record) => record.type === type);

async function rejects(promise, check) {
  let error;
  try {
    await promise;
  } catch (caught) {
    error = caught;
  }
  assert.ok(error, 'debía fallar');
  check(error);
  return error;
}

test('a run that settles alone: every distinct write gives a copy, and the last is the final file', async () => {
  const { holder, runEnv } = setup({
    steps: [
      { write: { path: 'solution.js', content: 'g=a=>a' } },
      { write: { path: 'notes.txt', content: 'x' } }, // solution.js did not change
      { write: { path: 'solution.js', content: 'g=b=>b' } },
    ],
  });
  const result = await drive(runEnv);
  assert.equal(result.timedOut, false);
  assert.equal(result.nudges, 0);
  assert.equal(result.snapshots.length, 2);
  assert.deepEqual(result.snapshots.map(({ path }) => readFileSync(path, 'utf8')), ['g=a=>a', 'g=b=>b']);
  assert.ok(result.snapshots[0].atMs <= result.snapshots[1].atMs);
  assert.ok(result.snapshots.every(({ atMs }) => Number.isInteger(atMs) && atMs >= 0));
  assert.equal(readFileSync(result.finalPath, 'utf8'), 'g=b=>b');
  for (const path of [result.finalPath, ...result.snapshots.map((s) => s.path)]) {
    assert.ok(!path.startsWith(`${runEnv.dir}/`), `${path} queda fuera de la carpeta de la ejecución`);
    assert.ok(path.startsWith(`${holder}/`));
    assert.ok(lstatSync(path).isFile());
  }
  assert.ok(Number.isFinite(result.wallMs) && result.wallMs >= 0 && result.wallMs < 5000);
  assert.deepEqual(result.dialogs, []);
  assert.deepEqual(result.extensionErrors, []);
  assert.equal(result.stats.tokens.total, 0);
  assert.deepEqual(processesIn(runEnv.dir), []);
});

test('the session file named by get_state is copied out of the run folder', async () => {
  const { holder, runEnv } = setup();
  const file = join(runEnv.sessionDir, 'abc.jsonl');
  runEnv.env.FAKE_PI_SCRIPT = JSON.stringify({
    state: { sessionFile: file }, steps: [{ write: { path: file, content: '{"type":"session"}\n' } }],
  });
  const result = await drive(runEnv);
  assert.ok(result.sessionFile.startsWith(`${holder}/`) && !result.sessionFile.startsWith(`${runEnv.dir}/`));
  assert.equal(readFileSync(result.sessionFile, 'utf8'), '{"type":"session"}\n');
});

test('a session file that is a link is not followed', async () => {
  const { holder, runEnv } = setup();
  const secret = join(holder, 'secret.txt');
  writeFileSync(secret, 'secreto');
  const file = join(runEnv.sessionDir, 'abc.jsonl');
  symlinkSync(secret, file);
  runEnv.env.FAKE_PI_SCRIPT = JSON.stringify({ state: { sessionFile: file } });
  const result = await drive(runEnv);
  assert.equal(result.sessionFile, null);
});

test('hang: the time limit sends clear_queue before abort and ends the run', async () => {
  const { runEnv, records } = setup({ steps: [{ write: { path: 'solution.js', content: 'g=1' } }, { hang: true }] });
  const result = await drive(runEnv, { timeLimitMs: 400 });
  assert.equal(result.timedOut, true);
  assert.ok(result.wallMs >= 400 && result.wallMs < 1500, `wallMs ${result.wallMs}`);
  const types = records().map((record) => record.type);
  assert.ok(types.includes('clear_queue') && types.includes('abort'));
  assert.ok(types.indexOf('clear_queue') < types.indexOf('abort'));
  assert.equal(readFileSync(result.finalPath, 'utf8'), 'g=1');
  assert.deepEqual(processesIn(runEnv.dir), []);
});

test('ignoreAbort: pi is killed anyway after the grace', async () => {
  const { runEnv } = setup({ steps: [{ ignoreAbort: true }, { hang: true }] });
  const started = performance.now();
  const result = await drive(runEnv, { timeLimitMs: 300, graceMs: 300 });
  assert.equal(result.timedOut, true);
  assert.equal(result.stats, null);
  assert.ok(performance.now() - started >= 600);
  assert.deepEqual(processesIn(runEnv.dir), []);
});

test('spawnChild: the detached background process does not survive the run', async () => {
  const { runEnv, records } = setup({ steps: [{ spawnChild: true }] });
  const result = await drive(runEnv);
  assert.equal(result.timedOut, false);
  const pid = childOf(records);
  assert.ok(pid);
  assert.ok(await dead(pid), `sigue vivo ${pid}`);
});

test('spawnChild then hang: the detached process dies with a timed out run', async () => {
  const { runEnv, records } = setup({ steps: [{ spawnChild: true }, { hang: true }] });
  await drive(runEnv, { timeLimitMs: 300 });
  assert.ok(await dead(childOf(records)));
});

test('dialogs: confirm is answered cancelled and recorded with its title; notify is neither', async () => {
  const { runEnv, records } = setup({
    steps: [
      { dialog: { method: 'setTitle', title: 'no cuenta' } },
      { dialog: { method: 'confirm', title: '¿Ejecutar rm -r?' } },
    ],
  });
  const result = await drive(runEnv);
  assert.deepEqual(result.dialogs, [{ method: 'confirm', title: '¿Ejecutar rm -r?' }]);
  const answers = sent(records, 'extension_ui_response');
  assert.equal(answers.length, 1);
  assert.equal(answers[0].cancelled, true);
  assert.match(answers[0].id, /^dialog-/);
  assert.equal(result.timedOut, false);
});

test('autoReply without a file: exactly 3 literal messages', async () => {
  const { runEnv, records } = setup();
  const result = await drive(runEnv, { arm: { ...ARM, autoReply: true } });
  assert.equal(result.nudges, 3);
  assert.deepEqual(sent(records, 'prompt').map((record) => record.message), [PROMPT, NUDGE, NUDGE, NUDGE]);
  assert.equal(NUDGE, 'Continúa con tus propios supuestos hasta guardar la solución.');
  assert.equal(result.finalPath, null);
});

test('autoReply stops once the file is there', async () => {
  const { runEnv, records } = setup({ steps: [{ settle: true }, { write: { path: 'solution.js', content: 'g=0' } }] });
  const result = await drive(runEnv, { arm: { ...ARM, autoReply: true } });
  assert.equal(result.nudges, 1);
  assert.equal(sent(records, 'prompt').length, 2);
  assert.equal(readFileSync(result.finalPath, 'utf8'), 'g=0');
});

test('autoReply with the file written: no message', async () => {
  const { runEnv, records } = setup({ steps: [{ write: { path: 'solution.js', content: 'g=0' } }] });
  const result = await drive(runEnv, { arm: { ...ARM, autoReply: true } });
  assert.equal(result.nudges, 0);
  assert.equal(sent(records, 'prompt').length, 1);
});

test('autoReply with no time left: no message', async () => {
  const { runEnv, records } = setup({ steps: [{ hang: true }] });
  const result = await drive(runEnv, { arm: { ...ARM, autoReply: true }, timeLimitMs: 300 });
  assert.equal(result.timedOut, true);
  assert.equal(result.nudges, 0);
  assert.equal(sent(records, 'prompt').length, 1);
});

test('autoReply off: no message', async () => {
  const { runEnv, records } = setup();
  const result = await drive(runEnv);
  assert.equal(result.nudges, 0);
  assert.equal(sent(records, 'prompt').length, 1);
});

test('a handled prompt is a breakdown', async () => {
  const { runEnv } = setup({ steps: [{ handled: true }] });
  await rejects(drive(runEnv), (error) => {
    assert.ok(error instanceof BenchBreakdown);
    assert.equal(error.fatal, false);
  });
  assert.deepEqual(processesIn(runEnv.dir), []);
});

test('another model in get_state is a fatal breakdown, before any prompt', async () => {
  const { runEnv, records } = setup({ state: { model: { provider: 'ollama', id: 'other-model' } } });
  await rejects(drive(runEnv), (error) => {
    assert.ok(error instanceof BenchBreakdown);
    assert.equal(error.fatal, true);
    assert.match(error.message, /other-model/);
  });
  assert.equal(sent(records, 'prompt').length, 0);
});

test('another thinking level is a fatal breakdown', async () => {
  const { runEnv } = setup({ state: { thinkingLevel: 'low' } });
  await rejects(drive(runEnv), (error) => assert.equal(error.fatal, true));
});

test('pi leaving during the run without agent_settled is a breakdown, and its children die', async () => {
  const { runEnv, records } = setup({ steps: [{ spawnChild: true }, { exit: 3 }] });
  await rejects(drive(runEnv), (error) => {
    assert.ok(error instanceof BenchBreakdown);
    assert.equal(error.fatal, false);
  });
  assert.ok(await dead(childOf(records)));
});

test('pi leaving at start without error output is a breakdown, not fatal', async () => {
  const { runEnv } = setup({ startup: [{ exit: 1 }] });
  await rejects(drive(runEnv), (error) => {
    assert.ok(error instanceof BenchBreakdown);
    assert.equal(error.fatal, false);
  });
});

test('an extension that fails to load (error output and exit) is fatal', async () => {
  const { runEnv } = setup({ startup: [{ stderr: 'Error: Failed to load extension "/x/ext.ts": boom\n' }, { exit: 1 }] });
  await rejects(drive(runEnv), (error) => {
    assert.equal(error.fatal, true);
    assert.match(error.message, /Failed to load extension/);
  });
});

test('an Error: line at start while pi keeps running is fatal', async () => {
  const { runEnv, records } = setup({ startup: [{ stderr: 'Warning: harmless\n\u001b[31mError: Failed to load extension "/x/ext.ts"\u001b[39m\n' }] });
  await rejects(drive(runEnv), (error) => assert.equal(error.fatal, true));
  assert.equal(sent(records, 'prompt').length, 0);
});

test('extension_error at start is fatal; during the run it is recorded', async () => {
  const early = setup({ startup: [{ extensionError: { error: 'boom' } }] });
  await rejects(drive(early.runEnv), (error) => {
    assert.equal(error.fatal, true);
    assert.match(error.message, /boom/);
  });
  const late = setup({ steps: [{ extensionError: { error: 'later' } }] });
  const result = await drive(late.runEnv);
  assert.equal(result.extensionErrors.length, 1);
  assert.match(result.extensionErrors[0], /later/);
});

test('solution.js as a folder: no final file', async () => {
  const { runEnv } = setup({ steps: [{ write: { path: 'solution.js/x', content: 'g=1' } }] });
  const result = await drive(runEnv);
  assert.equal(result.finalPath, null);
  assert.deepEqual(result.snapshots, []);
});

test('solution.js as a link to a file outside: not followed', async () => {
  const { holder, runEnv } = setup({ steps: [{ write: { path: 'other.txt', content: '1' } }] });
  const outside = join(holder, 'outside.js');
  writeFileSync(outside, 'g=secret');
  symlinkSync(outside, join(runEnv.workDir, 'solution.js'));
  const result = await drive(runEnv);
  assert.equal(result.finalPath, null);
  assert.deepEqual(result.snapshots, []);
});

test('solution.js as a FIFO: read without blocking, no final file', async () => {
  const { runEnv } = setup({ steps: [{ write: { path: 'other.txt', content: '1' } }] });
  execFileSync('/usr/bin/mkfifo', [join(runEnv.workDir, 'solution.js')]);
  const result = await drive(runEnv);
  assert.equal(result.finalPath, null);
});

test('the work folder replaced by a link: not followed', async () => {
  const { holder, runEnv } = setup();
  const elsewhere = join(holder, 'elsewhere');
  mkdirSync(elsewhere);
  writeFileSync(join(elsewhere, 'solution.js'), 'g=secret');
  rmSync(runEnv.workDir, { recursive: true });
  symlinkSync(elsewhere, runEnv.workDir);
  const result = await drive(runEnv);
  assert.equal(result.finalPath, null);
});

test('an aborted signal: Interrupted, and pi and its children are dead', async () => {
  const { runEnv, records } = setup({ steps: [{ spawnChild: true }, { hang: true }] });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 700);
  await rejects(drive(runEnv, { signal: controller.signal }), (error) => assert.ok(error instanceof Interrupted));
  assert.ok(await dead(childOf(records)));
  assert.deepEqual(processesIn(runEnv.dir), []);
});

test('a signal aborted beforehand: Interrupted without starting pi', async () => {
  const { runEnv, records } = setup();
  const controller = new AbortController();
  controller.abort();
  await rejects(drive(runEnv, { signal: controller.signal }), (error) => assert.ok(error instanceof Interrupted));
  assert.deepEqual(records(), []);
});

test('Ollama not idle after the run is a breakdown', async () => {
  const { runEnv } = setup();
  let asked;
  await rejects(drive(runEnv, { idle: async (ms) => { asked = ms; return false; } }), (error) => {
    assert.ok(error instanceof BenchBreakdown);
    assert.match(error.message, /ocioso/);
  });
  assert.ok(Number.isFinite(asked) && asked > 0);
});

test('one RunEnv serves one start', async () => {
  const { runEnv } = setup();
  await drive(runEnv);
  await rejects(drive(runEnv), (error) => assert.ok(error instanceof BenchBreakdown));
});

test('a warning at start is not fatal', async () => {
  const { runEnv } = setup({ startup: [{ stderr: 'Warning: Extension package "/x": deprecated field\n' }] });
  const result = await drive(runEnv);
  assert.equal(result.timedOut, false);
});

test('a child of the run that left the run folder still dies: it carries the token', async () => {
  const { runEnv, records } = setup({ steps: [{ spawnChild: { cwd: '/' } }] });
  await drive(runEnv);
  const pid = childOf(records);
  assert.ok(pid);
  assert.ok(await dead(pid), `sigue vivo ${pid}`);
});

test('a process in the run folder without the token is not killed: breakdown naming it', async () => {
  const { runEnv } = setup();
  const stranger = spawn('/bin/sleep', ['30'], { cwd: runEnv.workDir, env: { PATH: '/usr/bin:/bin' }, detached: true, stdio: 'ignore' });
  stranger.unref();
  cleanups.push(() => {
    try {
      process.kill(stranger.pid, 'SIGKILL');
    } catch { /* gone */ }
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  await rejects(drive(runEnv), (error) => {
    assert.ok(error instanceof BenchBreakdown);
    assert.ok(error.message.includes(String(stranger.pid)), error.message);
    assert.match(error.message, /sleep/);
  });
  assert.ok(alive(stranger.pid));
});

test('a write after the deadline is not the final file, and no copy is dated past the limit', async () => {
  const { runEnv } = setup({ steps: [{ write: { path: 'solution.js', content: 'g=1' } }, { ignoreAbort: true }, { hang: true }] });
  const { records } = { records: () => readLog(runEnv) };
  // Once abort was sent, that is, after the deadline.
  when(() => sent(records, 'abort').length > 0, () => writeFileSync(join(runEnv.workDir, 'solution.js'), 'g=late'));
  const result = await drive(runEnv, { timeLimitMs: 300, graceMs: 400 });
  assert.equal(result.timedOut, true);
  assert.equal(readFileSync(result.finalPath, 'utf8'), 'g=1');
  assert.deepEqual(result.snapshots.map(({ path }) => readFileSync(path, 'utf8')), ['g=1']);
  for (const { atMs } of result.snapshots) assert.ok(atMs <= 300 && atMs <= result.wallMs, `atMs ${atMs}`);
});

test('a write just before the deadline, with no tool event, is copied at the deadline', async () => {
  const { runEnv } = setup({ steps: [{ hang: true }] });
  const { records } = { records: () => readLog(runEnv) };
  when(() => sent(records, 'prompt').length > 0, () => writeFileSync(join(runEnv.workDir, 'solution.js'), 'g=2'));
  const result = await drive(runEnv, { timeLimitMs: 300 });
  assert.equal(readFileSync(result.finalPath, 'utf8'), 'g=2');
  assert.equal(result.snapshots.length, 1);
  assert.ok(result.snapshots[0].atMs <= 300);
});

test('a RunEnv without its token is refused before starting', async () => {
  const { runEnv, records } = setup();
  await rejects(drive({ ...runEnv, token: undefined }), (error) => assert.ok(error instanceof TypeError));
  assert.deepEqual(records(), []);
});
