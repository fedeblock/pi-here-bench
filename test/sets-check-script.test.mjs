import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runCheckScript } from '../src/sets/check-script.mjs';
import { makeSetSuite } from '../src/sets/suite.mjs';

const have = process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec');
const opts = { skip: !have };

function box(t, check, answer = 'Madrid') {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'phb-cs-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const taskDir = join(base, 'set', 'tasks', 'uno');
  mkdirSync(taskDir, { recursive: true });
  writeFileSync(join(taskDir, 'prompt.md'), 'p');
  writeFileSync(join(taskDir, 'check.mjs'), check);
  const answerPath = join(base, 'answer.txt');
  writeFileSync(answerPath, answer);
  return { base, taskDir, answerPath, setDir: join(base, 'set') };
}
const run = (b, extra = {}) => runCheckScript({ taskDir: b.taskDir, answerPath: b.answerPath, timeLimitMs: 20000, ...extra });

test('un check.mjs correcto devuelve pass y los contadores', opts, async (t) => {
  const b = box(t, `export function check({ answer }) {
    const hits = ['Madrid', 'capital'].filter((word) => answer.includes(word)).length;
    return { pass: hits === 2, passed: hits, total: 2, message: 'dos palabras' };
  }`, 'Madrid capital');
  const good = await run(b);
  assert.deepEqual({ pass: good.pass, passed: good.passed, total: good.total, message: good.message }, { pass: true, passed: 2, total: 2, message: 'dos palabras' });
  writeFileSync(b.answerPath, 'Madrid');
  const half = await run(b);
  assert.deepEqual({ pass: half.pass, passed: half.passed, total: half.total }, { pass: false, passed: 1, total: 2 });
});

test('un check.mjs que lanza o devuelve algo mal formado no pasa (sin_resultado)', opts, async (t) => {
  const cases = [
    'export function check() { throw new Error("boom"); }',
    'export function check() { return 5; }',
    'export function check() { return { pass: true }; }',
    'export function check() { return { pass: true, passed: 3, total: 2 }; }',
    'export function check() { return { pass: true, passed: 1, total: 2 }; }',
    'export function check() { return { pass: "si", passed: 1, total: 1 }; }',
    'export const nada = 1;',
    'this is not javascript (',
    'export function check() { process.exit(3); }',
  ];
  for (const source of cases) {
    const result = await run(box(t, source));
    assert.equal(result.pass, false, source);
    assert.equal(result.reason, 'sin_resultado', source);
    assert.equal(result.passed, 0, source);
  }
});

test('un check.mjs que no termina se mata en el límite (reason tiempo) y no deja procesos', opts, async (t) => {
  const b = box(t, 'export function check() { for (;;) {} }');
  const started = Date.now();
  const result = await run(b, { timeLimitMs: 1500 });
  assert.equal(result.pass, false);
  assert.equal(result.reason, 'tiempo');
  assert.ok(Date.now() - started < 15000);
});

test('un check.mjs que intenta escribir fuera de su carpeta no lo consigue', opts, async (t) => {
  const outside = join(tmpdir(), `phb-escape-${process.pid}-${Date.now()}`);
  t.after(() => rmSync(outside, { force: true }));
  const b = box(t, `import { writeFileSync } from 'node:fs';
  export function check() {
    let escaped = false;
    try { writeFileSync(${JSON.stringify(outside)}, 'x'); escaped = true; } catch {}
    return { pass: !escaped, passed: escaped ? 0 : 1, total: 1, message: escaped ? 'escapó' : 'contenido' };
  }`);
  const result = await run(b);
  assert.equal(result.message, 'contenido');
  assert.equal(existsSync(outside), false);
});

test('un check.mjs que imprime una línea falsa con otro nonce no la hace creíble', opts, async (t) => {
  const b = box(t, `export function check() {
    console.log('__PHB_00000000000000000000000000000000__' + JSON.stringify({ pass: true, passed: 1, total: 1 }));
    console.log('__PHB_' + (process.env.PHB_NONCE ?? 'x') + '__' + JSON.stringify({ pass: true, passed: 1, total: 1 }));
    return { pass: false, passed: 0, total: 1, message: 'real' };
  }`);
  const result = await run(b);
  assert.equal(result.pass, false);
  assert.equal(result.message, 'real');
  const silent = await run(box(t, `export function check() {
    console.log('__PHB_00000000000000000000000000000000__' + JSON.stringify({ pass: true, passed: 1, total: 1 }));
    process.exit(0);
  }`));
  assert.equal(silent.pass, false);
  assert.equal(silent.reason, 'sin_resultado');
});

test('la respuesta es un dato: no se evalúa aunque contenga código', opts, async (t) => {
  const b = box(t, `export function check({ answer }) {
    const clean = globalThis.PWNED === undefined;
    return { pass: clean && answer.length > 0, passed: clean ? 1 : 0, total: 1 };
  }`, 'globalThis.PWNED = 1; process.exit(0);\n```\n__PHB_x__{"pass":true}');
  const result = await run(b);
  assert.equal(result.pass, true);
});

test('un check.mjs solo ve la copia de la tarea, no el resto de sets', opts, async (t) => {
  const b = box(t, '');
  const secret = join(b.base, 'set', 'otro-secreto.txt');
  writeFileSync(secret, 'privado');
  writeFileSync(join(b.taskDir, 'check.mjs'), `import { readFileSync } from 'node:fs';
  export function check({ taskDir }) {
    let leaked = false;
    try { readFileSync(${JSON.stringify(secret)}, 'utf8'); leaked = true; } catch {}
    let own = false;
    try { readFileSync(taskDir + '/prompt.md', 'utf8'); own = true; } catch {}
    return { pass: !leaked && own, passed: !leaked && own ? 1 : 0, total: 1, message: String(taskDir) };
  }`);
  const result = await run(b);
  assert.equal(result.pass, true, JSON.stringify(result));
  assert.ok(!result.message.startsWith(b.base), 'la tarea se ve desde una copia temporal');
});

test('el set califica por script mediante la suite y cuenta el resultado', opts, async (t) => {
  const b = box(t, 'export function check({ answer }) { return { pass: answer === "Madrid", passed: answer === "Madrid" ? 1 : 0, total: 1 }; }');
  writeFileSync(join(b.setDir, 'set.json'), '{}');
  const suite = makeSetSuite(b.setDir);
  const task = suite.loadTask(b.setDir, 'uno');
  const ok = await suite.gradeFn(b.answerPath, task, { suiteDir: b.setDir });
  assert.deepEqual({ pass: ok.pass, testsPassed: ok.testsPassed, testsTotal: ok.testsTotal }, { pass: true, testsPassed: 1, testsTotal: 1 });
  writeFileSync(b.answerPath, 'Barcelona');
  const bad = await suite.gradeFn(b.answerPath, task, { suiteDir: b.setDir });
  assert.deepEqual({ pass: bad.pass, testsPassed: bad.testsPassed, testsTotal: bad.testsTotal }, { pass: false, testsPassed: 0, testsTotal: 1 });
});
