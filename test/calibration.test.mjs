// Slow (several minutes): runs only with CALIBRATE=1. See docs/calibracion-rhino.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTask } from '../src/codegolf/import.mjs';
import { grade } from '../src/codegolf/grade.mjs';
import { fetchJars } from '../src/rhino.mjs';

const suiteDir = fileURLToPath(new URL('../data/suites/codegolf-js', import.meta.url));
const jarDir = fileURLToPath(new URL('../data/rhino', import.meta.url));
const SOLUTION = /^(\d{2})__[A-Za-z0-9][A-Za-z0-9._-]*\.js$/;

test('every published JavaScript solution passes', { skip: process.env.CALIBRATE !== '1' && 'solo con CALIBRATE=1' }, async () => {
  await fetchJars(jarDir);
  const names = readdirSync(join(suiteDir, 'published')).filter((name) => SOLUTION.test(name)).sort();
  const tasks = new Map();
  const failures = [];
  const times = [];
  const started = Date.now();
  for (const name of names) {
    const id = SOLUTION.exec(name)[1];
    if (!tasks.has(id)) tasks.set(id, loadTask(suiteDir, id));
    const t0 = Date.now();
    const r = await grade(join(suiteDir, 'published', name), tasks.get(id), { jarDir });
    times.push([name, Date.now() - t0, r.slow]);
    if (!r.pass) failures.push(`${name}: ${r.reason} (${r.testsPassed}/${r.testsTotal})`);
  }
  const ms = times.map(([, t]) => t).sort((a, b) => a - b);
  const pct = (p) => (ms[Math.min(ms.length - 1, Math.floor(p * ms.length))] / 1000).toFixed(2);
  const slowest = [...times].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([n, t, s]) => `${n} ${(t / 1000).toFixed(1)}s${s ? ' lenta' : ''}`);
  console.log(`calibración: ${names.length - failures.length}/${names.length} pasan en ${((Date.now() - started) / 1000).toFixed(0)} s; `
    + `mediana ${pct(0.5)} s, p95 ${pct(0.95)} s, p99 ${pct(0.99)} s; lentas: ${times.filter(([, , s]) => s).length}`);
  console.log(`más lentas: ${slowest.join(', ')}`);
  for (const failure of failures) console.log(`falla: ${failure}`);
  assert.equal(names.length, 704);
  assert.deepEqual(failures, []);
});
