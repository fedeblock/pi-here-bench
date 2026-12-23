import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { board } from '../src/tui/board.mjs';
import { experimentDirs, listExperimentFiles } from '../src/tui/catalog.mjs';

const series = (name, model, extra = {}) => ({
  file: `/x/${name}.json`, name, model, suites: ['mio'], taskKey: 'mio:a,b', taskCount: 45,
  total: 45, done: 45, passed: 30, pending: 0, cut: 0, noTime: 0, errors: 0, updatedAt: 1, ...extra,
});
const rows = (list, options) => board(list, { width: 80, ...options }).join('\n');
const line = (text, start) => text.split('\n').find((one) => one.trimStart().startsWith(start)) ?? '';

test('una fila por modelo y una columna por pasada', () => {
  const t = rows([series('t-a-p1', 'alfa', { passed: 28 }), series('t-a-p2', 'alfa', { done: 19, passed: 14, pending: 26 }), series('t-b-p1', 'beta', { passed: 36 }), series('t-b-p2', 'beta', { done: 0, passed: 0, pending: 45 })]);
  assert.match(t, /mio · 45 tareas\s+p1\s+p2/);
  assert.match(line(t, 'alfa'), /alfa\s+28\s+14\/19/);
  assert.match(line(t, 'beta'), /beta\s+36\s+—/);
});

test('la celda dice cortadas, sin tiempo y errores', () => {
  const t = rows([series('t-a-p1', 'alfa', { passed: 33, cut: 5, noTime: 1, errors: 2 })]);
  assert.match(line(t, 'alfa'), /33 5c 1t 2e/);
  assert.match(t, /c cortadas/);
});

test('las pruebas de humo y los conjuntos sin ninguna ejecución no salen', () => {
  const t = rows([series('humo-t-a', 'alfa', { taskKey: 'mio:a', taskCount: 1 }), series('o-p1', 'gama', { taskKey: 'otro:z', done: 0, passed: 0, pending: 45 }), series('t-a-p1', 'alfa')]);
  assert.doesNotMatch(t, /gama/);
  assert.doesNotMatch(t, /1 tareas/);
});

test('dos series del mismo modelo en la misma columna salen en filas distintas, con su nombre', () => {
  const t = rows([series('corta', 'alfa', { passed: 10 }), series('larga', 'alfa', { passed: 20 })]);
  assert.match(line(t, 'alfa '), /10/);
  assert.match(t, /alfa \(larga\)\s+20/);
});

test('dice qué está en marcha y pone delante su grupo', () => {
  const list = [series('v-p1', 'vieja', { taskKey: 'v:1', suites: ['vieja-suite'], updatedAt: 99 }), series('t-a-p3', 'alfa', { done: 19, passed: 14, pending: 26 })];
  const t = rows(list, { running: 't-a-p3' });
  assert.match(t.split('\n')[0], /En marcha: t-a-p3 · 19\/45/);
  assert.ok(t.indexOf('mio ·') < t.indexOf('vieja-suite ·'));
  assert.match(rows(list).split('\n')[0], /Nada en marcha/);
});

test('las series propias guardadas en results/<carpeta> se listan y sus otros json se ignoran', () => {
  const root = mkdtempSync(join(tmpdir(), 'tui-board-'));
  const results = join(root, 'results');
  for (const dir of [join(root, 'experiments'), join(results, 'privado'), join(results, 'serie-x')]) mkdirSync(dir, { recursive: true });
  const experiment = { name: 'serie-x', suites: [{ id: 'codegolf-js', tasks: ['01', '02', '03'] }], reps: 1, timeLimitSec: 900, fixed: { model: 'ollama/m:q8', thinking: 'medium' }, variable: 'preset', values: ['bare'], reference: 'bare' };
  writeFileSync(join(results, 'privado', 'serie-x.json'), JSON.stringify(experiment));
  writeFileSync(join(results, 'privado', 'otra-cosa.json'), '{"a":1}');
  writeFileSync(join(results, 'serie-x', 'manifest.json'), '{}');
  writeFileSync(join(results, 'serie-x', 'bench.log'), '');
  for (const [task, end, finalPass] of [['01', 'salida_cortada', false], ['02', 'sin_tiempo', false], ['03', 'error_modelo', false]]) {
    const dir = join(results, 'serie-x', 'runs', 'codegolf-js', task, 'r1', 'bare');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'record.json'), JSON.stringify({ end, finalPass }));
  }
  const { dirs, quiet } = experimentDirs(root, results);
  const list = listExperimentFiles(dirs, { results, quiet });
  assert.deepEqual(list.map((one) => one.name ?? one.error), ['serie-x']);
  const [one] = list;
  assert.deepEqual([one.done, one.cut, one.noTime, one.errors, one.taskCount], [3, 1, 1, 1, 3]);
  assert.ok(one.updatedAt > 0);
});

test('los pilotos tampoco salen, una sola tarea se dice en singular y las tablas quedan alineadas', () => {
  const t = rows([
    series('piloto-x', 'gama'),
    series('t-a-p1', 'alfa'),
    series('u-p1', 'un-modelo-de-nombre-largo:30b', { taskKey: 'otro:z', suites: ['otro'], taskCount: 1 }),
  ]);
  assert.doesNotMatch(t, /gama/);
  assert.match(t, /otro · 1 tarea\s/);
  const headers = t.split('\n').filter((one) => / · \d+ tarea/.test(one));
  assert.equal(new Set(headers.map((one) => one.indexOf('p1'))).size, 1);
});

test('con varias repeticiones el título lo dice, para que las resueltas no parezcan más que las tareas', () => {
  const t = rows([series('t-a', 'alfa', { taskCount: 40, reps: 3, total: 120, done: 120, passed: 94 }), series('t-b', 'beta', { taskCount: 40, reps: 1, total: 40, done: 40, passed: 30 })]);
  assert.match(t, /mio · 40 tareas × 3/);
  assert.match(t, /mio · 40 tareas\s+resueltas/);
});
