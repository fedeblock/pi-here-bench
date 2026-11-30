import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fetchJars, jarName, RHINO, verifiedJar } from '../src/rhino.mjs';

const realDir = fileURLToPath(new URL('../data/rhino', import.meta.url));

// Test files run in parallel processes that share data/rhino: in a fresh clone
// they all download at once, so no two may use the same temporary file. Here
// someone else is already using the shared name.
test('a download does not depend on a temporary name shared with other processes', async () => {
  await fetchJars(realDir);
  const bodies = new Map(Object.keys(RHINO).map((version) => [jarName(version), verifiedJar(realDir, version)]));
  const fetchFn = async (url) => new Response(bodies.get(url.split('/').pop()));
  const dir = mkdtempSync(join(tmpdir(), 'phb-jars-'));
  const taken = [...bodies.keys()].map((name) => `${name}.partial`);
  try {
    for (const name of taken) mkdirSync(join(dir, name));
    await fetchJars(dir, { fetchFn });
    for (const version of Object.keys(RHINO)) verifiedJar(dir, version);
    assert.deepEqual(readdirSync(dir).sort(), [...bodies.keys(), ...taken].sort());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
