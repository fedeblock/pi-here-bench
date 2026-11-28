import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BenchBreakdown } from '../src/errors.mjs';
import { acquireLock } from '../src/lock.mjs';

function box(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'lock-test-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return join(base, 'bench.lock');
}

test('one bench at a time, whatever the experiment', (t) => {
  const path = box(t);
  const release = acquireLock(path, { experiment: 'a', isBench: () => true });
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).pid, process.pid);
  assert.throws(() => acquireLock(path, { experiment: 'b', isBench: () => true }),
    (error) => error instanceof BenchBreakdown && error.fatal && new RegExp(`pid ${process.pid}`).test(error.message) && /`a`/.test(error.message));
  release();
  assert.ok(!existsSync(path));
  acquireLock(path, { experiment: 'b', isBench: () => true })();
});

test('the lock of a bench that died is taken over', (t) => {
  const path = box(t);
  const dead = spawnSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }).stdout;
  writeFileSync(path, JSON.stringify({ pid: Number(dead), experiment: 'old' }));
  const release = acquireLock(path, { experiment: 'new' });
  assert.equal(JSON.parse(readFileSync(path, 'utf8')).experiment, 'new');
  release();
});

test('a pid now used by another program is a stale lock; a live bench is not', async (t) => {
  const path = box(t);
  const other = spawn('/bin/sleep', ['30']);
  t.after(() => other.kill());
  writeFileSync(path, JSON.stringify({ pid: other.pid, experiment: 'old' }));
  acquireLock(path, { experiment: 'new' })();
  writeFileSync(path, JSON.stringify({ pid: other.pid, experiment: 'old' }));
  assert.throws(() => acquireLock(path, { experiment: 'new', isBench: (pid) => pid === other.pid }), /old/);
});

test('releasing never removes a lock that another bench took', (t) => {
  const path = box(t);
  const release = acquireLock(path, { experiment: 'a', isBench: () => true });
  writeFileSync(path, JSON.stringify({ pid: 1, experiment: 'other' }));
  release();
  assert.ok(existsSync(path));
});
