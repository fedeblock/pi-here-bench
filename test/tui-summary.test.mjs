import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { signTest, summarize } from '../src/tui/summary.mjs';

test('signTest: exacto, simétrico y 1 sin discordantes', () => {
  assert.equal(signTest(0, 0), 1);
  assert.equal(signTest(5, 5), 1);
  assert.ok(Math.abs(signTest(8, 0) - 0.0078125) < 1e-9); // 2 · (1/2)^8
  assert.equal(signTest(3, 1), signTest(1, 3));
  assert.ok(Math.abs(signTest(10, 2) - 0.03857421875) < 1e-9);
});

function series(root, name, passes, { limit = 900, prompt = 'solve' } = {}) {
  const dir = join(root, name);
  const tasks = passes.map((_, index) => String(index + 1).padStart(2, '0'));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ fingerprint: 'f', manifest: {
    experiment: { name, suites: [{ id: 'codegolf-js', tasks }], reps: 1, timeLimitSec: limit, fixed: { model: 'ollama/m:1', thinking: 'medium', prompt }, variable: 'preset', values: ['bare'], reference: 'bare' },
    suites: [{ id: 'codegolf-js', hash: 'h' }], prompt: { version: 1, variant: prompt },
  } }));
  passes.forEach((pass, index) => {
    const run = join(dir, 'runs', 'codegolf-js', tasks[index], 'r1', 'bare');
    mkdirSync(run, { recursive: true });
    writeFileSync(join(run, 'record.json'), JSON.stringify({ key: `codegolf-js/${tasks[index]}/r1/bare`, suite: 'codegolf-js', task: tasks[index], rep: 1, arm: 'bare', end: 'terminó', finalPass: pass, metrics: {} }));
  });
}

test('resume pasadas con su intervalo y compara con la primera serie, avisando de lo que difiere', () => {
  const root = mkdtempSync(join(tmpdir(), 'tui-summary-'));
  series(root, 'a', [true, true, true, true, false, false]);
  series(root, 'b', [true, false, false, false, false, true], { limit: 5400 });
  const lines = summarize(['a', 'b'], root);
  assert.match(lines[0], /^a: 4\/6 en la primera repetición \(67 %, IC 95 % \d+ %–\d+ %\)/);
  assert.match(lines[1], /^b: 2\/6/);
  assert.match(lines[2], /b frente a a: 6 tareas comunes; solo pasa a en 3, solo b en 1; p = 0\.625 \(no distinguible\)/);
  assert.ok(lines.includes('⚠ difiere el límite de tiempo: 900 frente a 5400'));
});

test('una sola serie no compara y no inventa avisos', () => {
  const root = mkdtempSync(join(tmpdir(), 'tui-summary-'));
  series(root, 'a', [true, false]);
  const lines = summarize(['a'], root);
  assert.equal(lines.filter((line) => line.startsWith('⚠')).length, 0);
  assert.equal(lines.length, 2); // la serie y la nota de la primera repetición
});

test('dice que solo cuenta la primera repetición', () => {
  const root = mkdtempSync(join(tmpdir(), 'tui-summary-'));
  series(root, 'a', [true, false]);
  assert.match(summarize(['a'], root).at(-1), /solo cuenta la primera repetición/i);
});
