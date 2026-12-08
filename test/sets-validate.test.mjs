import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { validateSetCommand } from '../src/sets/commands.mjs';
import { TEMPLATES, writeTemplate } from '../src/sets/templates.mjs';
import { formatValidation, validateSet } from '../src/sets/validate.mjs';

const BIN = fileURLToPath(new URL('../bin/pi-here-bench.mjs', import.meta.url));
const have = process.platform === 'darwin' && existsSync('/usr/bin/sandbox-exec');
const text = (word) => JSON.stringify({ rules: [{ type: 'text', expected: word }] });

// A set with `count` distinct, correct tasks; `tweak(put)` adds or replaces files.
function makeSet(t, { count = 10, meta = {}, tweak } = {}) {
  const sets = mkdtempSync(join(tmpdir(), 'phb-val-'));
  t.after(() => rmSync(sets, { recursive: true, force: true }));
  const dir = join(sets, 'mi-set');
  const put = (rel, content) => {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), content);
  };
  put('set.json', JSON.stringify(meta));
  for (let i = 1; i <= count; i += 1) {
    put(`tasks/t-${i}/prompt.md`, `Pregunta ${i}`);
    put(`tasks/t-${i}/check.json`, text(`respuesta-${i}`));
    put(`tasks/t-${i}/reference.txt`, `respuesta-${i}`);
  }
  tweak?.(put);
  return { sets, dir, put };
}
const mentions = (list, pattern) => list.some((line) => pattern.test(line));

test('un set limpio no da errores ni avisos', async (t) => {
  const { dir } = makeSet(t);
  assert.deepEqual(await validateSet(dir), { errors: [], warnings: [], tasks: 10 });
});

test('reference que no pasa es un error nombrando la tarea', async (t) => {
  const { dir } = makeSet(t, { tweak: (put) => put('tasks/t-3/reference.txt', 'otra cosa') });
  const result = await validateSet(dir);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0], /t-3.*referencia.*no pasa/);
});

test('un criterio laxo que acepta una respuesta absurda es un error', async (t) => {
  const { dir } = makeSet(t, { tweak: (put) => {
    put('tasks/t-2/check.json', JSON.stringify({ rules: [{ type: 'regex', pattern: '.*' }] }));
    put('tasks/t-4/check.json', JSON.stringify({ rules: [{ type: 'contains', none: ['prohibido'] }] }));
  } });
  const result = await validateSet(dir);
  assert.equal(result.errors.length, 2);
  assert.ok(mentions(result.errors, /t-2.*absurda/));
  assert.ok(mentions(result.errors, /t-4.*absurda/));
});

test('contains con "a" da aviso', async (t) => {
  const { dir } = makeSet(t, { tweak: (put) => {
    put('tasks/t-1/check.json', JSON.stringify({ rules: [{ type: 'contains', all: ['a'] }] }));
    put('tasks/t-1/reference.txt', 'banana');
    put('tasks/t-2/check.json', JSON.stringify({ rules: [{ type: 'json', fields: { x: { type: 'contains', all: ['ok', 'sí'] } } }] }));
    put('tasks/t-2/reference.txt', '{"x":"ok sí"}');
  } });
  const result = await validateSet(dir);
  assert.deepEqual(result.errors, []);
  assert.equal(result.warnings.length, 2);
  assert.ok(mentions(result.warnings, /t-1.*"a"/));
  assert.ok(mentions(result.warnings, /t-2.*"ok"/));
});

test('menos de 10 tareas da aviso, 10 o más no', async (t) => {
  const few = await validateSet(makeSet(t, { count: 9 }).dir);
  assert.ok(mentions(few.warnings, /9 tareas.*10/));
  assert.equal(few.tasks, 9);
  assert.equal((await validateSet(makeSet(t, { count: 10 }).dir)).warnings.length, 0);
});

test('tarea sin reference da aviso y no error', async (t) => {
  const { dir } = makeSet(t, { tweak: (put) => put('tasks/t-5/reference.txt', '') });
  rmSync(join(dir, 'tasks', 't-5', 'reference.txt'));
  const result = await validateSet(dir);
  assert.deepEqual(result.errors, []);
  assert.ok(mentions(result.warnings, /t-5.*reference\.txt/));
});

test('todas las tareas con la misma respuesta esperada da aviso', async (t) => {
  const { dir } = makeSet(t, { tweak: (put) => {
    for (let i = 1; i <= 10; i += 1) {
      put(`tasks/t-${i}/check.json`, text('B'));
      put(`tasks/t-${i}/reference.txt`, 'B');
    }
  } });
  const result = await validateSet(dir);
  assert.deepEqual(result.errors, []);
  assert.ok(mentions(result.warnings, /misma respuesta/));
});

test('ids que parecen datos personales dan aviso', async (t) => {
  const { dir } = makeSet(t, { tweak: (put) => {
    put('tasks/paciente-123456/prompt.md', 'p');
    put('tasks/paciente-123456/check.json', text('x'));
    put('tasks/paciente-123456/reference.txt', 'x');
  } });
  assert.ok(mentions((await validateSet(dir)).warnings, /paciente-123456.*datos personales/));
});

test('public true avisa de que el informe incluirá el contenido', async (t) => {
  const { dir } = makeSet(t, { meta: { public: true } });
  assert.ok(mentions((await validateSet(dir)).warnings, /public.*contenido/));
});

test('check.json roto da error con el id de la tarea y no detiene la validación de las demás', async (t) => {
  const { dir } = makeSet(t, { tweak: (put) => {
    put('tasks/t-1/check.json', '{roto');
    put('tasks/t-2/reference.txt', 'mal');
  } });
  const result = await validateSet(dir);
  assert.equal(result.errors.length, 2);
  assert.ok(mentions(result.errors, /t-1.*check\.json/));
  assert.ok(mentions(result.errors, /t-2.*referencia/));
});

test('un set sin tareas o con set.json roto es un error, no una excepción', async (t) => {
  const empty = await validateSet(makeSet(t, { count: 0 }).dir);
  assert.ok(mentions(empty.errors, /no tiene tareas/));
  const { dir, put } = makeSet(t);
  put('set.json', '{roto');
  assert.ok(mentions((await validateSet(dir)).errors, /set\.json/));
});

test('con check.mjs también comprueba reference, vacía y absurda', { skip: !have }, async (t) => {
  const script = (verdict) => `export function check({ answer }) { return ${verdict}; }`;
  const { dir } = makeSet(t, { count: 10, tweak: (put) => {
    put('tasks/s-ok/prompt.md', 'p');
    put('tasks/s-ok/check.mjs', script('{ pass: answer.trim() === "42", passed: answer.trim() === "42" ? 1 : 0, total: 1 }'));
    put('tasks/s-ok/reference.txt', '42');
    put('tasks/s-mal/prompt.md', 'p');
    put('tasks/s-mal/check.mjs', script('{ pass: answer.trim() === "42", passed: answer.trim() === "42" ? 1 : 0, total: 1 }'));
    put('tasks/s-mal/reference.txt', '41');
    put('tasks/s-laxo/prompt.md', 'p');
    put('tasks/s-laxo/check.mjs', script('{ pass: true, passed: 1, total: 1 }'));
    put('tasks/s-laxo/reference.txt', 'lo que sea');
  } });
  const result = await validateSet(dir);
  assert.equal(result.errors.length, 2, result.errors.join('\n'));
  assert.ok(mentions(result.errors, /s-mal.*referencia/));
  assert.ok(mentions(result.errors, /s-laxo.*absurda/));
});

test('formatValidation resume errores y avisos', () => {
  assert.match(formatValidation({ errors: [], warnings: [], tasks: 10 }), /sin errores ni avisos/i);
  const out = formatValidation({ errors: ['uno'], warnings: ['dos', 'tres'], tasks: 3 });
  assert.match(out, /Errores \(1\)[\s\S]*uno/);
  assert.match(out, /Avisos \(2\)[\s\S]*dos[\s\S]*tres/);
});

test('las plantillas de new-set validan sin errores', async (t) => {
  for (const template of TEMPLATES) {
    const sets = mkdtempSync(join(tmpdir(), 'phb-val-tpl-'));
    t.after(() => rmSync(sets, { recursive: true, force: true }));
    writeTemplate(sets, 'prueba', template);
    const result = await validateSet(join(sets, 'prueba'));
    assert.deepEqual(result.errors, [], template);
    assert.ok(mentions(result.warnings, /2 tareas/), template);
  }
});

test('el CLI devuelve 1 con errores y 0 con solo avisos', async (t) => {
  const warned = makeSet(t, { count: 3 });
  const out = [];
  const run = (sets, id) => validateSetCommand({ id, setsDir: sets, log: (line) => out.push(line), error: (line) => out.push(line) });
  assert.equal(await run(warned.sets, 'mi-set'), 0);
  assert.match(out.join('\n'), /Avisos/);
  const broken = makeSet(t, { tweak: (put) => put('tasks/t-1/reference.txt', 'mal') });
  assert.equal(await run(broken.sets, 'mi-set'), 1);
  assert.equal(await run(broken.sets, 'no-existe'), 1);
  assert.match(out.at(-1), /no-existe/);
  assert.equal(await run(broken.sets, '../x'), 1);
  const bin = spawnSync(process.execPath, [BIN, 'validate-set', 'mi-set', '--sets', warned.sets], { encoding: 'utf8' });
  assert.equal(bin.status, 0, bin.stderr);
  assert.match(bin.stdout, /Avisos/);
  assert.equal(spawnSync(process.execPath, [BIN, 'validate-set', 'mi-set', '--sets', broken.sets], { encoding: 'utf8' }).status, 1);
});

test('un enlace simbólico dentro del set es un error de validate-set (la ejecución lo rechazaría)', async (t) => {
  const { dir, put } = makeSet(t);
  put('tasks/t-1/files/datos.txt', 'x');
  symlinkSync('/etc/hosts', join(dir, 'tasks', 't-1', 'files', 'enlace.txt'));
  const result = await validateSet(dir);
  assert.ok(mentions(result.errors, /enlaces simbólicos.*enlace\.txt/), result.errors.join('\n'));
});
