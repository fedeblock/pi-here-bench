import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { runChain } from '../src/tui/launch.mjs';
import { runTui } from '../src/tui/terminal.mjs';

// A fake `spawn`: each call is recorded; the test decides when and how each child ends.
function fakeSpawn() {
  const calls = [];
  const spawnFn = (command, args) => {
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.killed = [];
    child.kill = (signal) => child.killed.push(signal);
    child.finish = (code) => child.emit('close', code, null);
    calls.push({ command, args, child });
    return child;
  };
  return { calls, spawnFn };
}
const tick = () => new Promise((resolve) => setImmediate(resolve));

test('lanza los archivos en orden, uno tras otro', async () => {
  const { calls, spawnFn } = fakeSpawn();
  const lines = [];
  const chain = runChain(['/x/a.json', '/x/b.json'], { spawnFn, node: 'node', bin: '/bin.mjs', onLine: (line) => lines.push(line) });
  await tick();
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, ['/bin.mjs', 'run', '/x/a.json']);
  calls[0].child.stdout.emit('data', Buffer.from('[1/2] x: empieza\n[1/2] x: term'));
  calls[0].child.stdout.emit('data', Buffer.from('inó\n'));
  assert.deepEqual(lines, ['[1/2] x: empieza', '[1/2] x: terminó']);
  assert.equal(calls.length, 1, 'el segundo no arranca hasta que sale el primero');
  calls[0].child.finish(0);
  await tick();
  assert.equal(calls.length, 2);
  calls[1].child.finish(0);
  const result = await chain.done;
  assert.deepEqual(result.results, [{ file: '/x/a.json', code: 0 }, { file: '/x/b.json', code: 0 }]);
  assert.equal(result.paused, false);
});

test('si uno falla, la cadena se detiene', async () => {
  const { calls, spawnFn } = fakeSpawn();
  const chain = runChain(['/x/a.json', '/x/b.json'], { spawnFn, node: 'node', bin: '/bin.mjs' });
  await tick();
  calls[0].child.finish(1);
  const result = await chain.done;
  assert.equal(calls.length, 1);
  assert.deepEqual(result.results, [{ file: '/x/a.json', code: 1 }]);
});

test('pause lanza `pause <nombre>` y la cadena no sigue', async () => {
  const { calls, spawnFn } = fakeSpawn();
  const chain = runChain(['/x/dir/polyglot-js-m.json', '/x/dir/b.json'], { spawnFn, node: 'node', bin: '/bin.mjs' });
  await tick();
  chain.pause();
  assert.deepEqual(calls[1].args, ['/bin.mjs', 'pause', 'polyglot-js-m']);
  calls[0].child.finish(0);
  const result = await chain.done;
  assert.equal(result.paused, true);
  assert.equal(calls.length, 2, 'no lanza el siguiente experimento');
});

test('stop manda SIGINT al hijo en curso y no sigue', async () => {
  const { calls, spawnFn } = fakeSpawn();
  const chain = runChain(['/x/a.json', '/x/b.json'], { spawnFn, node: 'node', bin: '/bin.mjs' });
  await tick();
  chain.stop();
  assert.deepEqual(calls[0].child.killed, ['SIGINT']);
  calls[0].child.finish(130);
  await chain.done;
  assert.equal(calls.length, 1);
});

// ---- the terminal ----

function fakeTerminal({ isTTY = true } = {}) {
  const stdin = new EventEmitter();
  stdin.isTTY = isTTY;
  stdin.raw = [];
  stdin.setRawMode = (on) => stdin.raw.push(on);
  stdin.resume = () => {};
  stdin.pause = () => {};
  const stdout = new EventEmitter();
  stdout.columns = 80;
  stdout.rows = 24;
  stdout.written = '';
  stdout.write = (text) => { stdout.written += text; return true; };
  const key = async (text) => { stdin.emit('data', Buffer.from(text)); await tick(); };
  return { stdin, stdout, key };
}
const CTX = { ollamaOk: true, models: [{ name: 'm-bench:q8', bench: true }], suites: [{ id: 'polyglot-js', taskCount: 3 }], series: [] };

test('entra y sale de modo raw, y sale con ctrl-c en el menú', async () => {
  const { stdin, stdout, key } = fakeTerminal();
  const done = runTui({ ctx: CTX, stdin, stdout, handlers: {} });
  await tick();
  assert.deepEqual(stdin.raw, [true]);
  await key('\x03');
  await done;
  assert.deepEqual(stdin.raw, [true, false]);
  assert.match(stdout.written, /Lanzar series/);
  assert.match(stdout.written, /\x1b\[\?1049l/, 'sale de la pantalla alternativa');
});

test('una excepción dentro del reduce restaura el terminal', async () => {
  const { stdin, stdout, key } = fakeTerminal();
  const done = runTui({ ctx: { ollamaOk: true, suites: [], series: [] }, stdin, stdout, handlers: {} }); // sin `models`: enter revienta
  const outcome = assert.rejects(done, TypeError);
  await tick();
  await key('\r');
  await outcome;
  assert.deepEqual(stdin.raw, [true, false]);
});

test('sin terminal interactiva no toca el modo raw y falla en español', async () => {
  const { stdin, stdout } = fakeTerminal({ isTTY: false });
  await assert.rejects(runTui({ ctx: CTX, stdin, stdout, handlers: {} }), /terminal interactiva/);
  assert.deepEqual(stdin.raw, []);
});

test('ctrl-c con una cadena en marcha pide confirmación y no para nada sin ella', async () => {
  const { stdin, stdout, key } = fakeTerminal();
  const calls = [];
  const handlers = {
    launch: (effect) => calls.push(['launch', effect.experiments.length]),
    exit: (effect) => calls.push(['exit', Boolean(effect.stop)]),
  };
  const done = runTui({ ctx: CTX, stdin, stdout, handlers });
  await tick();
  for (const text of ['\r', ' ', '\r', ' ', '\r', '\r', '\r']) await key(text); // lanzar → modelo → suite → ajustes → confirmar
  assert.deepEqual(calls, [['launch', 1]]);
  await key('\x03');
  assert.match(stdout.written, /Seguro/i);
  assert.equal(calls.length, 1, 'sin confirmar no se llama a exit');
  await key('n');
  await key('\x03');
  await key('s');
  await done;
  assert.deepEqual(calls.at(-1), ['exit', true]);
});

test('los eventos de los manejadores actualizan la pantalla', async () => {
  const { stdin, stdout, key } = fakeTerminal();
  let emit;
  const handlers = { launch: (effect, { event }) => { emit = event; } };
  const done = runTui({ ctx: CTX, stdin, stdout, handlers });
  await tick();
  for (const text of ['\r', ' ', '\r', ' ', '\r', '\r', '\r']) await key(text);
  emit({ type: 'line', text: '[5/9] algo: empieza' });
  assert.match(stdout.written, /5\/9/);
  await key('\x03');
  await key('s');
  await done;
});

test('bin: tui sin terminal interactiva falla con un mensaje y código 1', async () => {
  const { spawnSync } = await import('node:child_process');
  const run = spawnSync(process.execPath, [new URL('../bin/pi-here-bench.mjs', import.meta.url).pathname, 'tui'], { encoding: 'utf8', input: '' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /terminal interactiva/);
});

test('gatherSeries ofrece las carpetas con manifiesto y se salta lo demás', async (t) => {
  const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { gatherSeries } = await import('../src/tui/app.mjs');
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'tui-app-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, 'a'));
  writeFileSync(join(base, 'a', 'manifest.json'), JSON.stringify({ manifest: {
    experiment: { name: 'a', suites: [{ id: 'polyglot-js', tasks: ['x', 'y'] }], reps: 1, timeLimitSec: 9, fixed: { model: 'ollama/m:q8' }, values: ['bare'] },
    suites: [{ id: 'polyglot-js', hash: 'h' }], prompt: { version: 1 },
  }, fingerprint: 'f' }));
  mkdirSync(join(base, '_comparaciones'));
  mkdirSync(join(base, 'rota'));
  writeFileSync(join(base, 'rota', 'manifest.json'), 'no es json');
  assert.deepEqual(gatherSeries(base), [{ name: 'a', suite: 'polyglot-js', model: 'm:q8', status: 'parcial' }]);
  assert.deepEqual(gatherSeries(join(base, 'no-existe')), []);
});

test('gatherSeries muestra todas las suites de una carpeta con varias', async (t) => {
  const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { gatherSeries } = await import('../src/tui/app.mjs');
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'tui-multi-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, 'mix'));
  writeFileSync(join(base, 'mix', 'manifest.json'), JSON.stringify({ manifest: {
    experiment: { name: 'mix', suites: [{ id: 'polyglot-js', tasks: ['x'] }, { id: 'codegolf-js', tasks: ['01'] }], reps: 1, timeLimitSec: 9, fixed: { model: 'ollama/m:q8' }, values: ['bare'] },
    suites: [{ id: 'polyglot-js', hash: 'h' }, { id: 'codegolf-js', hash: 'g' }], prompt: { version: 1 },
  }, fingerprint: 'f' }));
  const [one] = gatherSeries(base);
  assert.equal(one.suite, 'codegolf-js + polyglot-js');
});

test('después de salir no se pinta más, aunque lleguen eventos', async () => {
  const { stdin, stdout, key } = fakeTerminal();
  let emit;
  const done = runTui({ ctx: CTX, stdin, stdout, handlers: { launch: (effect, { event }) => { emit = event; } } });
  await tick();
  for (const text of ['\r', ' ', '\r', ' ', '\r', '\r', '\r']) await key(text);
  await key('\x03');
  await key('s');
  await done;
  const before = stdout.written;
  emit({ type: 'line', text: 'tarde' });
  emit({ type: 'chain-done', results: [], paused: false });
  assert.equal(stdout.written, before);
});

test('el terminal no se restaura hasta que el manejador de salida termina', async () => {
  const { stdin, stdout, key } = fakeTerminal();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const handlers = { launch: () => {}, exit: () => gate };
  const done = runTui({ ctx: CTX, stdin, stdout, handlers });
  await tick();
  for (const text of ['\r', ' ', '\r', ' ', '\r', '\r', '\r']) await key(text);
  await key('\x03');
  await key('s');
  assert.deepEqual(stdin.raw, [true], 'sigue en modo raw mientras espera');
  assert.match(stdout.written, /Deteniendo/);
  release();
  await done;
  assert.deepEqual(stdin.raw, [true, false]);
});

test('gatherSeries no ofrece carpetas con nombre que comparar no aceptaría', async (t) => {
  const { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { gatherSeries } = await import('../src/tui/app.mjs');
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'tui-app-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  mkdirSync(join(base, 'mis series'));
  writeFileSync(join(base, 'mis series', 'manifest.json'), JSON.stringify({ manifest: {
    experiment: { name: 'a', suites: [{ id: 'polyglot-js', tasks: ['x'] }], reps: 1, timeLimitSec: 9, fixed: { model: 'ollama/m:q8' }, values: ['bare'] },
    suites: [{ id: 'polyglot-js', hash: 'h' }], prompt: { version: 1 },
  }, fingerprint: 'f' }));
  assert.deepEqual(gatherSeries(base), []);
});

test('si no se puede escribir el experimento, avisa en vez de lanzar', async (t) => {
  const { mkdtempSync, realpathSync, rmSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { makeHandlers } = await import('../src/tui/app.mjs');
  const { buildExperiments, DEFAULTS } = await import('../src/tui/experiments.mjs');
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'tui-root-')));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const experiments = buildExperiments({ models: ['m:q8'], suites: [{ id: 'polyglot-js', tasks: 'default' }], settings: DEFAULTS });
  mkdirSync(join(root, 'experiments'), { recursive: true });
  writeFileSync(join(root, 'experiments', 'generados'), 'no es una carpeta');
  const events = [];
  let started = 0;
  const handlers = makeHandlers({ root, bin: '/bin.mjs', results: root, runChainFn: () => { started += 1; return { done: new Promise(() => {}) }; } });
  await handlers.launch({ experiments }, { event: (e) => events.push(e) });
  assert.equal(started, 0);
  assert.equal(events[0].type, 'failed');
  assert.match(events[0].message, /No se pudo preparar el lanzamiento/);
});

// ---- experimentos existentes y descarga ----
test('launch con files lanza esos archivos sin escribir nada y descarga antes de cada uno', async () => {
  const { makeHandlers } = await import('../src/tui/app.mjs');
  const events = [];
  const calls = [];
  let given;
  const handlers = makeHandlers({
    root: '/no/escribir', bin: '/bin.mjs', results: '/r', lockPath: '/lock',
    runningFn: () => null,
    loadedFn: async () => [{ name: 'a:1' }, { name: 'b:2' }],
    unloadFn: async (name) => calls.push(name),
    runChainFn: (files, options) => { given = { files, options }; return { done: new Promise(() => {}) }; },
  });
  await handlers.launch({ files: ['/x/uno.json'] }, { event: (e) => events.push(e) });
  assert.deepEqual(given.files, ['/x/uno.json']);
  assert.deepEqual(events, []);
  await given.options.beforeRun('/x/uno.json');
  assert.deepEqual(calls, ['a:1', 'b:2']);
});

test('con un banco corriendo no se descarga nada', async () => {
  const { makeHandlers } = await import('../src/tui/app.mjs');
  const events = [];
  const calls = [];
  const handlers = makeHandlers({
    root: '/', bin: '/b', results: '/r', lockPath: '/lock',
    runningFn: () => ({ pid: 1, experiment: 'otro' }),
    loadedFn: async () => [{ name: 'a:1' }],
    unloadFn: async (name) => calls.push(name),
  });
  await handlers.unload({ names: ['a:1'] }, { event: (e) => events.push(e) });
  assert.deepEqual(calls, []);
  assert.match(events[0].message, /banco corriendo/);
  assert.deepEqual(events[0].remaining, ['a:1']);
});

test('unload descarga lo cargado y lo cuenta; un fallo deja los modelos en la lista', async () => {
  const { makeHandlers } = await import('../src/tui/app.mjs');
  const ok = [];
  const calls = [];
  const base = { root: '/', bin: '/b', results: '/r', lockPath: '/lock', runningFn: () => null, loadedFn: async () => [{ name: 'a:1' }] };
  await makeHandlers({ ...base, unloadFn: async (name) => calls.push(name) }).unload({ names: ['a:1'] }, { event: (e) => ok.push(e) });
  assert.deepEqual(calls, ['a:1']);
  assert.deepEqual(ok[0], { type: 'unloaded', remaining: [], message: 'Descargado: a:1' });
  const bad = [];
  await makeHandlers({ ...base, unloadFn: async () => { throw new Error('boom'); } }).unload({ names: ['a:1'] }, { event: (e) => bad.push(e) });
  assert.deepEqual(bad[0].remaining, ['a:1']);
  assert.match(bad[0].message, /boom/);
});

test('runChain espera beforeRun antes de cada archivo y un fallo suyo no lo detiene', async () => {
  const { runChain } = await import('../src/tui/launch.mjs');
  const { EventEmitter } = await import('node:events');
  const order = [];
  const lines = [];
  const spawnFn = (_node, args) => {
    order.push(`run ${args[2]}`);
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    setImmediate(() => child.emit('close', 0, null));
    return child;
  };
  const chain = runChain(['/x/a.json', '/x/b.json'], {
    spawnFn, bin: '/b', onLine: (l) => lines.push(l),
    beforeRun: async (file) => { order.push(`antes ${file}`); if (file.endsWith('a.json')) throw new Error('ollama no responde'); },
  });
  const outcome = await chain.done;
  assert.deepEqual(order, ['antes /x/a.json', 'run /x/a.json', 'antes /x/b.json', 'run /x/b.json']);
  assert.match(lines[0], /ollama no responde/);
  assert.equal(outcome.results.length, 2);
});

// ---- revisión ----
test('pause usa el nombre del experimento que trae el JSON, no el del archivo', async (t) => {
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'tui-name-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'corto.json');
  writeFileSync(file, JSON.stringify({ name: 'nombre-real-65k' }));
  const { calls, spawnFn } = fakeSpawn();
  const chain = runChain([file], { spawnFn, node: 'node', bin: '/bin.mjs' });
  await tick();
  chain.pause();
  assert.deepEqual(calls[1].args, ['/bin.mjs', 'pause', 'nombre-real-65k']);
  calls[0].child.finish(0);
  await chain.done;
});

test('si `pause` falla, la cadena lo cuenta en vez de callar', async () => {
  const { calls, spawnFn } = fakeSpawn();
  const lines = [];
  const chain = runChain(['/x/a.json'], { spawnFn, node: 'node', bin: '/bin.mjs', onLine: (line) => lines.push(line) });
  await tick();
  chain.pause();
  calls[1].child.finish(1);
  await tick();
  assert.ok(lines.some((line) => /No se pudo pausar a/.test(line)), lines.join('|'));
  calls[0].child.finish(0);
  await chain.done;
});

test('antes de cada archivo solo se descarga lo que no es su modelo, y un fallo no salta a los demás', async (t) => {
  const { mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { makeHandlers } = await import('../src/tui/app.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'tui-keep-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'mio.json');
  writeFileSync(file, JSON.stringify({
    name: 'mio', suites: [{ id: 'codegolf-js', tasks: ['01'] }], reps: 1, timeLimitSec: 900,
    fixed: { model: 'ollama/mio:q8_0', thinking: 'medium', prompt: 'solve' }, variable: 'preset', values: ['bare'], reference: 'bare',
  }));
  const calls = [];
  let given;
  const handlers = makeHandlers({
    root: '/', bin: '/b', results: '/r', lockPath: '/lock', runningFn: () => null,
    loadedFn: async () => [{ name: 'ajeno:1' }, { name: 'mio:q8_0' }, { name: 'otro:2' }],
    unloadFn: async (name) => { calls.push(name); if (name === 'ajeno:1') throw new Error('boom'); },
    runChainFn: (files, options) => { given = options; return { done: new Promise(() => {}) }; },
  });
  await handlers.launch({ files: [file] }, { event: () => {} });
  await assert.rejects(given.beforeRun(file), /ajeno:1/);
  assert.deepEqual(calls, ['ajeno:1', 'otro:2'], 'no toca el modelo de la serie y sigue tras el fallo');
});

test('al acabar la cadena, el TUI recibe los datos frescos antes del aviso de fin', async () => {
  const { makeHandlers } = await import('../src/tui/app.mjs');
  const events = [];
  const handlers = makeHandlers({
    root: '/no/existe', bin: '/b', results: '/r', lockPath: '/lock', runningFn: () => null,
    loadedFn: async () => [{ name: 'a:1' }],
    runChainFn: () => ({ done: Promise.resolve({ results: [], paused: false }) }),
  });
  await handlers.launch({ files: ['/x/uno.json'] }, { event: (e) => events.push(e) });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(events.map((e) => e.type), ['fresh', 'chain-done']);
  assert.deepEqual(events[0].loaded, ['a:1']);
  assert.deepEqual(events[0].experiments, []);
});

test('el estado se refresca solo mientras está a la vista', async () => {
  const { stdin, stdout, key } = fakeTerminal();
  let asked = 0;
  const ctx = { ...CTX, experiments: [{ file: '/x/a.json', name: 'a', model: 'm', suites: ['s'], total: 1, done: 0, passed: 0, pending: 1 }] };
  const done = runTui({ ctx, stdin, stdout, handlers: { refresh: () => { asked += 1; } }, refreshMs: 5 });
  await tick();
  const wait = () => new Promise((resolve) => setTimeout(resolve, 60));
  await wait();
  assert.equal(asked, 0, 'en el menú no pregunta');
  await key('\x1b[B');
  await key('\x1b[B');
  await key('\r');
  await wait();
  assert.ok(asked >= 3, `preguntó ${asked} veces`);
  await key('\x1b');
  const atMenu = asked;
  await wait();
  assert.equal(asked, atMenu);
  await key('\x03');
  await done;
});
