import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BenchBreakdown, ManifestMismatch } from '../src/errors.mjs';
import { fingerprint } from '../src/preflight.mjs';
import { openStore } from '../src/store.mjs';

const STORE = fileURLToPath(new URL('../src/store.mjs', import.meta.url));
const MANIFEST = { experiment: { name: 'x' }, pi: { version: '1.7.0' }, bench: { commit: 'a', dirty: false, source: 's' }, arms: [{ id: 'bare', hash: 'h' }] };
const KEY = 'codegolf-js/02/r1/bare';
const record = (key = KEY, extra = {}) => ({ key, end: 'terminó', deliverable: 'pasa', finishedAt: '2026-11-28T10:00:00.000Z', ...extra });

function box(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'store-test-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const files = join(base, 'files');
  mkdirSync(join(files, 'snapshots'), { recursive: true });
  writeFileSync(join(files, 'session.jsonl'), '{"type":"session"}\n');
  writeFileSync(join(files, 'snapshots', '120.js'), 'function g(){}');
  const results = join(base, 'results');
  const open = (manifest = MANIFEST, options) => openStore(results, 'x', manifest, fingerprint(manifest), options);
  return { base, files, results, open, dir: join(results, 'x') };
}

test('a new store writes its manifest and has nothing done', (t) => {
  const b = box(t);
  const store = b.open();
  assert.equal(store.done.size, 0);
  assert.deepEqual(store.records(), []);
  const saved = JSON.parse(readFileSync(join(b.dir, 'manifest.json'), 'utf8'));
  assert.deepEqual(saved, { fingerprint: fingerprint(MANIFEST), manifest: MANIFEST });
});

test('a saved run is there with its files, and a resume skips it', (t) => {
  const b = box(t);
  b.open().save(record(), b.files);
  const folder = join(b.dir, 'runs', 'codegolf-js', '02', 'r1', 'bare');
  assert.deepEqual(readdirSync(folder).sort(), ['record.json', 'session.jsonl', 'snapshots']);
  assert.equal(readFileSync(join(folder, 'snapshots', '120.js'), 'utf8'), 'function g(){}');
  const again = b.open();
  assert.deepEqual([...again.done], [KEY]);
  assert.deepEqual(again.records(), [record()]);
});

test('a run is never saved twice', (t) => {
  const b = box(t);
  const store = b.open();
  store.save(record(), b.files);
  assert.throws(() => store.save(record(), b.files), BenchBreakdown);
  assert.throws(() => b.open().save(record(), b.files), BenchBreakdown);
});

test('saved runs without their manifest are not adopted by a new one', (t) => {
  const b = box(t);
  b.open().save(record(), b.files);
  const manifest = join(b.dir, 'manifest.json');
  rmSync(manifest);
  mkdirSync(join(b.dir, 'runs', 'codegolf-js', '02', 'r2', 'bare.partial'), { recursive: true });
  assert.throws(() => b.open(), (error) => error instanceof BenchBreakdown && error.fatal && /manifest\.json/.test(error.message));
  assert.ok(!existsSync(manifest));
  assert.deepEqual(readdirSync(join(b.dir, 'runs', 'codegolf-js', '02')).sort(), ['r1', 'r2'], 'no se borra nada');
});

test('a resume with another manifest is refused, naming the fields', (t) => {
  const b = box(t);
  b.open().save(record(), b.files);
  const other = structuredClone(MANIFEST);
  other.pi.version = '1.7.1';
  other.arms[0].hash = 'i';
  assert.throws(() => b.open(other), (error) => {
    assert.ok(error instanceof ManifestMismatch);
    assert.deepEqual(error.fields, ['arms[0].hash', 'pi.version']);
    assert.match(error.message, /pi\.version/);
    assert.match(error.message, /otro nombre/);
    return true;
  });
  const extra = { ...structuredClone(MANIFEST), rehearsal: { skipped: ['GPU'] } };
  assert.throws(() => b.open(extra), (error) => error instanceof ManifestMismatch && error.fields.includes('rehearsal.skipped[0]'));
});

test('another commit of the same code resumes', (t) => {
  const b = box(t);
  b.open().save(record(), b.files);
  const other = structuredClone(MANIFEST);
  other.bench.commit = 'b';
  other.bench.dirty = true;
  assert.deepEqual([...b.open(other).done], [KEY]);
});

test('cut between writing and renaming, the run stays pending and its leftovers go', (t) => {
  const b = box(t);
  b.open();
  // A process killed right before the rename.
  const script = `
    import { openStore } from ${JSON.stringify(STORE)};
    import { fingerprint } from ${JSON.stringify(fileURLToPath(new URL('../src/preflight.mjs', import.meta.url)))};
    const manifest = ${JSON.stringify(MANIFEST)};
    const store = openStore(${JSON.stringify(b.results)}, 'x', manifest, fingerprint(manifest),
      { beforeRename: () => process.kill(process.pid, 'SIGKILL') });
    store.save(${JSON.stringify(record())}, ${JSON.stringify(b.files)});
  `;
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(child.signal, 'SIGKILL', child.stderr);
  const partial = join(b.dir, 'runs', 'codegolf-js', '02', 'r1', 'bare.partial');
  assert.ok(existsSync(join(partial, 'record.json')), 'el registro se escribió antes de cortar');

  const store = b.open();
  assert.equal(store.done.size, 0);
  assert.ok(!existsSync(partial));
  store.save(record(), b.files);
  assert.deepEqual([...b.open().done], [KEY]);
});

test('a damaged record is never taken as pending or deleted', (t) => {
  const b = box(t);
  b.open().save(record(), b.files);
  const file = join(b.dir, 'runs', 'codegolf-js', '02', 'r1', 'bare', 'record.json');
  writeFileSync(file, '{"key":');
  assert.throws(() => b.open(), /record\.json/);
  assert.ok(existsSync(file));
});

test('only regular files and folders are copied', (t) => {
  const b = box(t);
  symlinkSync('/etc/hosts', join(b.files, 'link'));
  assert.throws(() => b.open().save(record(), b.files), BenchBreakdown);
  assert.equal(b.open().done.size, 0);
});

test('a key that is not a safe path is refused', (t) => {
  const b = box(t);
  const store = b.open();
  for (const key of ['../x/02/r1/bare', 'codegolf-js/02/r1', 'codegolf-js/02/r1/bare.partial', 'a/b/c/d/e']) {
    assert.throws(() => store.save(record(key), b.files), key);
  }
  assert.throws(() => openStore(b.results, '../x', MANIFEST, fingerprint(MANIFEST)));
});

test('records come back in the order they finished', (t) => {
  const b = box(t);
  const store = b.open();
  store.save(record('s/02/r1/b', { finishedAt: '2026-11-28T12:00:00.000Z' }), b.files);
  store.save(record('s/02/r1/a', { finishedAt: '2026-11-28T11:00:00.000Z' }), b.files);
  assert.deepEqual(store.records().map((r) => r.key), ['s/02/r1/a', 's/02/r1/b']);
  assert.deepEqual([...store.done].sort(), ['s/02/r1/a', 's/02/r1/b']);
});
