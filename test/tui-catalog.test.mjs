import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listExperimentFiles } from '../src/tui/catalog.mjs';

const experiment = (name, tasks = 'default', reps = 2) => ({
  name, suites: [{ id: 'codegolf-js', tasks }], reps, timeLimitSec: 5400,
  fixed: { model: 'ollama/qwen-x:q8_0', thinking: 'medium', autoReply: false, prompt: 'solve' },
  variable: 'preset', values: ['bare'], reference: 'bare',
});

function folder() {
  const root = mkdtempSync(join(tmpdir(), 'tui-catalog-'));
  mkdirSync(join(root, 'experiments'));
  mkdirSync(join(root, 'results'));
  return root;
}
const save = (root, name, value) => writeFileSync(join(root, 'experiments', `${name}.json`), typeof value === 'string' ? value : JSON.stringify(value));
const record = (root, series, task, rep, pass) => {
  const dir = join(root, 'results', series, 'runs', 'codegolf-js', task, `r${rep}`, 'bare');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'record.json'), JSON.stringify({ finalPass: pass }));
};

test('cuenta tareas, hechas y pasadas de cada experimento', () => {
  const root = folder();
  save(root, 'a', experiment('a', ['01', '02', '03']));
  record(root, 'a', '01', 1, true);
  record(root, 'a', '02', 1, false);
  const [one] = listExperimentFiles([join(root, 'experiments')], { results: join(root, 'results') });
  assert.equal(one.name, 'a');
  assert.equal(one.model, 'qwen-x:q8_0');
  assert.equal(one.total, 6);
  assert.equal(one.done, 2);
  assert.equal(one.passed, 1);
  assert.equal(one.pending, 4);
});

test('tareas "default" se expanden a las de la suite', () => {
  const root = folder();
  save(root, 'b', experiment('b', 'default', 3));
  const [one] = listExperimentFiles([join(root, 'experiments')], { results: join(root, 'results') });
  assert.ok(one.total > 0 && one.total % 3 === 0);
  assert.equal(one.done, 0);
});

test('un archivo que no es un experimento sale con su error y no rompe', () => {
  const root = folder();
  save(root, 'roto', '{ no es json');
  save(root, 'malo', { name: 'Malo' });
  save(root, 'c', experiment('c', ['01']));
  const list = listExperimentFiles([join(root, 'experiments')], { results: join(root, 'results') });
  assert.equal(list.filter((one) => one.error).length, 2);
  assert.equal(list.find((one) => one.name === 'c').total, 2);
});

test('una carpeta que no existe se ignora', () => {
  assert.deepEqual(listExperimentFiles(['/no/existe'], { results: '/no/existe' }), []);
});

test('runningBench lee el cerrojo sin escribir y solo cuenta un banco vivo', async () => {
  const { runningBench } = await import('../src/lock.mjs');
  const root = folder();
  const path = join(root, 'bench.lock');
  assert.equal(runningBench(path), null);
  writeFileSync(path, JSON.stringify({ pid: 4242, experiment: 'x', startedAt: 'ayer' }));
  assert.deepEqual(runningBench(path, { isBench: (pid) => pid === 4242 }), { pid: 4242, experiment: 'x', startedAt: 'ayer' });
  assert.equal(runningBench(path, { isBench: () => false }), null);
  writeFileSync(path, 'basura');
  assert.equal(runningBench(path, { isBench: () => true }), null);
});

test('unload pide a Ollama keep_alive 0 para ese modelo', async () => {
  const { createServer } = await import('node:http');
  const { unload } = await import('../src/ollama.mjs');
  let seen;
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => { body += chunk; });
    request.on('end', () => { seen = { url: request.url, body: JSON.parse(body) }; response.end('{"done":true}'); });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    await unload('m:1', { baseUrl: `http://127.0.0.1:${server.address().port}` });
  } finally {
    server.close();
  }
  assert.deepEqual(seen, { url: '/api/generate', body: { model: 'm:1', keep_alive: 0 } });
});

test('solo cuenta los registros del plan actual: lo de otro brazo, otra repetición u otra tarea no hace "completa" una serie', () => {
  const root = folder();
  save(root, 'a', experiment('a', ['01', '02'], 1));
  record(root, 'a', '01', 1, true);
  record(root, 'a', '03', 1, true); // tarea que ya no está en el plan
  record(root, 'a', '02', 2, true); // repetición fuera del plan
  const dir = join(root, 'results', 'a', 'runs', 'codegolf-js', '02', 'r1', 'viejo'); // brazo que ya no está
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'record.json'), JSON.stringify({ finalPass: true }));
  const [one] = listExperimentFiles([join(root, 'experiments')], { results: join(root, 'results') });
  assert.equal(one.total, 2);
  assert.equal(one.done, 1);
  assert.equal(one.pending, 1);
});
