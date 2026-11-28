import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processesIn, RUN_TOKEN_VAR, sweep, tokenCarriers } from '../src/sweep.mjs';

const cleanups = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

function tempDir() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sweep-test-')));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const newToken = () => randomBytes(16).toString('hex');

// A `sleep 60` of this test, in `cwd`, with the token or without it.
function sleeper(cwd, token) {
  const env = { PATH: '/usr/bin:/bin' };
  if (token) env[RUN_TOKEN_VAR] = token;
  const child = spawn('/bin/sleep', ['60'], { cwd, env, detached: true, stdio: 'ignore' });
  child.unref();
  cleanups.push(() => {
    try {
      process.kill(child.pid, 'SIGKILL');
    } catch { /* gone */ }
  });
  return child.pid;
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

async function gone(pid) {
  for (let i = 0; i < 40 && alive(pid); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  return !alive(pid);
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 150));
const sorted = (list) => [...list].sort((a, b) => a - b);

test('a carrier of the token dies wherever it works; others stay alive', async () => {
  const dir = tempDir();
  const other = tempDir();
  mkdirSync(join(dir, 'work'));
  const token = newToken();
  const inside = sleeper(join(dir, 'work'), token);
  const escaped = sleeper(other, token);
  const unrelated = sleeper(other, newToken());
  await settle();
  assert.deepEqual(sorted(tokenCarriers(token)), sorted([inside, escaped]));
  const { killed, left } = await sweep(dir, token);
  assert.deepEqual(sorted(killed), sorted([inside, escaped]));
  assert.deepEqual(left, []);
  assert.ok(await gone(inside));
  assert.ok(await gone(escaped));
  assert.ok(alive(unrelated));
});

test('a process working in the folder without the token is not killed: it is left, with its command', async () => {
  const dir = tempDir();
  const stranger = sleeper(dir);
  await settle();
  assert.deepEqual(processesIn(dir), [stranger]);
  const { killed, left } = await sweep(dir, newToken());
  assert.deepEqual(killed, []);
  assert.equal(left.length, 1);
  assert.match(left[0], new RegExp(`^${stranger} \\(.*sleep.*\\)$`));
  assert.ok(alive(stranger));
});

test('a folder whose name only starts like the run folder is not inside it', async () => {
  const dir = tempDir();
  mkdirSync(`${dir}x`);
  cleanups.push(() => rmSync(`${dir}x`, { recursive: true, force: true }));
  const pid = sleeper(`${dir}x`);
  await settle();
  assert.deepEqual(processesIn(dir), []);
  assert.ok(alive(pid));
});

test('a token that is not 32 hexadecimal characters is refused', async () => {
  await assert.rejects(sweep(tempDir(), 'abc'), TypeError);
  await assert.rejects(sweep(tempDir(), undefined), TypeError);
});
