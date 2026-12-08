import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { newSetCommand } from '../src/sets/commands.mjs';
import { listSetTasks, loadSetMeta, loadSetTask } from '../src/sets/load.mjs';
import { runRules, SetError } from '../src/sets/rules.mjs';
import { TEMPLATES, writeTemplate } from '../src/sets/templates.mjs';

const BIN = fileURLToPath(new URL('../bin/pi-here-bench.mjs', import.meta.url));
const tmp = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'phb-tpl-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('las plantillas son las cuatro del diseño', () => {
  assert.deepEqual([...TEMPLATES].sort(), ['extraccion', 'opcion-multiple', 'pregunta-sobre-documentos', 'traduccion']);
});

test('cada plantilla produce un set que carga sin errores y cuya referencia pasa', (t) => {
  for (const template of TEMPLATES) {
    const sets = tmp(t);
    const created = writeTemplate(sets, 'prueba', template);
    assert.ok(created.length >= 5, template);
    const dir = join(sets, 'prueba');
    const meta = loadSetMeta(dir);
    assert.equal(meta.public, false, template);
    const tasks = listSetTasks(dir);
    assert.equal(tasks.length, 2, template);
    for (const id of tasks) {
      const task = loadSetTask(dir, id);
      assert.equal(task.hasReference, true, `${template}/${id}`);
      const verdict = runRules(task.rules, readFileSync(join(dir, 'tasks', id, 'reference.txt'), 'utf8'));
      assert.equal(verdict.pass, true, `${template}/${id}: ${JSON.stringify(verdict.failed)}`);
      assert.equal(runRules(task.rules, '').pass, false, `${template}/${id} vacía`);
    }
  }
});

test('pregunta-sobre-documentos trae un documento en files/', (t) => {
  const sets = tmp(t);
  writeTemplate(sets, 'docs', 'pregunta-sobre-documentos');
  const first = listSetTasks(join(sets, 'docs'))[0];
  assert.ok(existsSync(join(sets, 'docs', 'tasks', first, 'files')));
});

test('new-set no sobrescribe un set existente', (t) => {
  const sets = tmp(t);
  writeTemplate(sets, 'mio', 'extraccion');
  assert.throws(() => writeTemplate(sets, 'mio', 'traduccion'), (error) => error instanceof SetError && /ya existe/.test(error.message));
  assert.equal(loadSetMeta(join(sets, 'mio')).id, 'mio');
});

test('new-set con plantilla o id inválidos devuelve 1 con mensaje claro', (t) => {
  const sets = tmp(t);
  const logs = [];
  const run = (id, template) => newSetCommand({ id, template, setsDir: sets, log: (line) => logs.push(line), error: (line) => logs.push(line) });
  assert.equal(run('mio', 'magia'), 1);
  assert.match(logs.at(-1), /magia.*extraccion/);
  assert.equal(run('../x', 'extraccion'), 1);
  assert.equal(run('Mayus', 'extraccion'), 1);
  assert.equal(run('codegolf-js', 'extraccion'), 1);
  assert.equal(run('mio', undefined), 1);
  assert.match(logs.at(-1), /--template/);
  assert.equal(existsSync(join(sets, 'mio')), false);
  assert.equal(run('mio', 'extraccion'), 0);
  assert.equal(run('mio', 'extraccion'), 1);
});

test('new-set --sets escribe en la carpeta indicada y avisa de los siguientes pasos', (t) => {
  const sets = tmp(t);
  const result = spawnSync(process.execPath, [BIN, 'new-set', 'mio', '--template', 'opcion-multiple', '--sets', sets], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(existsSync(join(sets, 'mio', 'set.json')));
  assert.match(result.stdout, /validate-set mio/);
  const bad = spawnSync(process.execPath, [BIN, 'new-set', 'mio', '--template', 'opcion-multiple', '--sets', sets], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  const noTemplate = spawnSync(process.execPath, [BIN, 'new-set', 'otro', '--sets', sets], { encoding: 'utf8' });
  assert.equal(noTemplate.status, 1);
  const stray = spawnSync(process.execPath, [BIN, 'run', 'x.json', '--template', 'extraccion'], { encoding: 'utf8' });
  assert.equal(stray.status, 2);
});
