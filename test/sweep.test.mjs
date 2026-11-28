import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processesIn, sweep } from '../src/sweep.mjs';

const cleanups = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()();
});

function tempDir() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'sweep-test-')));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function sleeper(cwd) {
  const child = spawn('/bin/sleep', ['60'], { cwd, detached: true, stdio: 'ignore' });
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

test('finds and kills a detached process working under the folder, and leaves others alone', async () => {
  const dir = tempDir();
  const other = tempDir();
  mkdirSync(join(dir, 'work'));
  const inside = sleeper(join(dir, 'work'));
  const outside = sleeper(other);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(processesIn(dir), [inside]);
  const { killed, left } = await sweep(dir);
  assert.deepEqual(killed, [inside]);
  assert.deepEqual(left, []);
  assert.ok(await gone(inside));
  assert.ok(alive(outside));
});

test('a folder whose name only starts like the run folder is not inside it', async () => {
  const dir = tempDir();
  mkdirSync(`${dir}x`);
  cleanups.push(() => rmSync(`${dir}x`, { recursive: true, force: true }));
  const pid = sleeper(`${dir}x`);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(processesIn(dir), []);
  assert.ok(alive(pid));
});
