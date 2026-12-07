import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareCommand } from '../src/compare/command.mjs';

const BIN = fileURLToPath(new URL('../bin/pi-here-bench.mjs', import.meta.url));

function results(t, series) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'compare-cmd-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  for (const { name, suite = 'polyglot-js', tasks = ['x', 'y'], partialDir = false, variant, rehearsal } of series) {
    const dir = join(base, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({
      manifest: {
        experiment: { name, suites: [{ id: suite, tasks }], reps: 1, timeLimitSec: 900, fixed: { model: 'ollama/m:q8', thinking: 'medium' }, values: ['bare'] },
        suites: [{ id: suite, hash: 'h' }], prompt: { version: 1, ...(variant ? { variant } : {}) }, ...(rehearsal ? { rehearsal: { upstream: 'falso' } } : {}),
      },
      fingerprint: 'f',
    }));
    for (const task of tasks) {
      const run = join(dir, 'runs', suite, task, 'r1', 'bare');
      mkdirSync(run, { recursive: true });
      writeFileSync(join(run, 'record.json'), JSON.stringify({
        key: `${suite}/${task}/r1/bare`, suite, task, rep: 1, arm: 'bare', end: 'terminó', deliverable: 'pasa', finalPass: true,
        firstPassMs: 1000, wallMs: 2000, testsPassed: 1, testsTotal: 1, metrics: { modelMs: 1000, tokensIn: 1, tokensOut: 5, tokensCache: 0 },
        finishedAt: '2026-12-07T10:00:00.000Z',
      }));
    }
    if (partialDir) mkdirSync(join(dir, 'runs', suite, 'z', 'r1', 'bare.partial'), { recursive: true });
  }
  return base;
}
const quiet = () => {};

test('dos series válidas: escribe el HTML y solo abre con open', async (t) => {
  const base = results(t, [{ name: 'a' }, { name: 'b' }]);
  const opened = [];
  const out = join(base, 'salida.html');
  assert.equal(await compareCommand(['a', 'b'], { results: base, out, open: false, openFn: (p) => opened.push(p), log: quiet }), 0);
  assert.ok(existsSync(out));
  assert.deepEqual(opened, []);
  assert.match(readFileSync(out, 'utf8'), /<section id="capacidad"/);
  assert.equal(await compareCommand(['a', 'b'], { results: base, out, open: true, openFn: (p) => opened.push(p), log: quiet }), 0);
  assert.deepEqual(opened, [out]);
});

test('por omisión escribe en results/_comparaciones', async (t) => {
  const base = results(t, [{ name: 'a' }, { name: 'b' }]);
  assert.equal(await compareCommand(['a', 'b'], { results: base, log: quiet }), 0);
  assert.ok(existsSync(join(base, '_comparaciones', 'a+b.html')));
});

const NO_SUITES = { suitesDir: '/no/existe' };

test('suites distintas: un informe con los dos grupos y la vista por modelo', async (t) => {
  const base = results(t, [{ name: 'a' }, { name: 'b', suite: 'codegolf-js' }]);
  const out = join(base, 'x.html');
  assert.equal(await compareCommand(['a', 'b'], { results: base, out, log: quiet, ...NO_SUITES }), 0);
  const html = readFileSync(out, 'utf8');
  assert.match(html, /polyglot-js · enunciado por defecto/);
  assert.match(html, /codegolf-js · enunciado por defecto/);
  assert.match(html, /<section id="por-modelo"/);
});

test('dos enunciados de la misma suite ya no se rechazan: son dos grupos', async (t) => {
  const base = results(t, [{ name: 'a' }, { name: 'b', variant: 'solve' }]);
  const out = join(base, 'x.html');
  assert.equal(await compareCommand(['a', 'b'], { results: base, out, log: quiet, ...NO_SUITES }), 0);
  assert.equal((readFileSync(out, 'utf8').match(/class="group"/g) ?? []).length, 2);
});

test('un solo grupo: sin vista por modelo y con la configuración', async (t) => {
  const base = results(t, [{ name: 'a' }, { name: 'b' }]);
  const out = join(base, 'x.html');
  assert.equal(await compareCommand(['a', 'b'], { results: base, out, log: quiet, ...NO_SUITES }), 0);
  const html = readFileSync(out, 'utf8');
  assert.doesNotMatch(html, /id="por-modelo"/);
  assert.match(html, /<section id="configuracion"/);
});

test('sin la suite importada el informe sale, con la nota de sin referencia', async (t) => {
  const base = results(t, [{ name: 'a' }]);
  const out = join(base, 'x.html');
  assert.equal(await compareCommand(['a'], { results: base, out, log: quiet, ...NO_SUITES }), 0);
  assert.match(readFileSync(out, 'utf8'), /no está importada/);
});

test('el nombre por defecto largo se acorta y es estable', async (t) => {
  const names = Array.from({ length: 5 }, (_, i) => `un-nombre-bastante-largo-de-serie-${i}`);
  const base = results(t, names.map((name) => ({ name })));
  const lines = [];
  assert.equal(await compareCommand(names, { results: base, log: (l) => lines.push(l), ...NO_SUITES }), 0);
  const first = lines.join('\n');
  const file = first.replace('Informe: ', '').trim().split('/').pop();
  assert.ok(file.length <= 100, file);
  assert.match(file, /-[0-9a-f]{8}\.html$/);
  const again = [];
  await compareCommand(names, { results: base, log: (l) => again.push(l), ...NO_SUITES });
  assert.equal(again.join('\n'), first);
});

test('un ensayo o un grupo sin tareas comunes devuelven 1 y no escriben', async (t) => {
  const base = results(t, [{ name: 'a' }, { name: 'r', rehearsal: true }, { name: 'c', tasks: ['otra'] }]);
  const out = join(base, 'x.html');
  const lines = [];
  assert.equal(await compareCommand(['a', 'r'], { results: base, out, log: (l) => lines.push(l), ...NO_SUITES }), 1);
  assert.match(lines.join('\n'), /ensayo/);
  assert.equal(await compareCommand(['a', 'c'], { results: base, out, log: (l) => lines.push(l), ...NO_SUITES }), 1);
  assert.match(lines.join('\n'), /en común/);
  assert.ok(!existsSync(out));
});

test('con una serie en marcha no borra su carpeta .partial', async (t) => {
  const base = results(t, [{ name: 'a', partialDir: true }, { name: 'b' }]);
  assert.equal(await compareCommand(['a', 'b'], { results: base, out: join(base, 'o.html'), log: quiet }), 0);
  assert.ok(existsSync(join(base, 'a', 'runs', 'polyglot-js', 'z', 'r1', 'bare.partial')));
});

test('--analyses limita las secciones', async (t) => {
  const base = results(t, [{ name: 'a' }, { name: 'b' }]);
  const out = join(base, 'o.html');
  assert.equal(await compareCommand(['a', 'b'], { results: base, out, analyses: ['capacidad', 'tiempo'], log: quiet }), 0);
  const html = readFileSync(out, 'utf8');
  assert.equal((html.match(/<section id="/g) ?? []).length, 2);
});

test('un nombre con ruta se rechaza con un mensaje, sin lanzar', async (t) => {
  const base = results(t, [{ name: 'a' }]);
  const lines = [];
  assert.equal(await compareCommand(['../a'], { results: base, log: (l) => lines.push(l) }), 1);
  assert.match(lines.join('\n'), /no sirve como nombre/);
});

test('bin: compare sin argumentos da el uso y código 2', () => {
  const run = spawnSync(process.execPath, [BIN, 'compare'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /compare/);
});

test('bin: --analyses acepta configuracion', () => {
  const run = spawnSync(process.execPath, [BIN, 'compare', 'no-existe', '--analyses', 'configuracion', '--results', '/no/existe'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.doesNotMatch(run.stderr, /desconocido/);
});

test('bin: --analyses inválido da código 2 con la lista válida', () => {
  const run = spawnSync(process.execPath, [BIN, 'compare', 'a', '--analyses', 'otro'], { encoding: 'utf8' });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /capacidad/);
});
