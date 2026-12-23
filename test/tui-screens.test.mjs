import test from 'node:test';
import assert from 'node:assert/strict';
import { apply, initial, reduce, render } from '../src/tui/screens.mjs';

const ctx = (extra = {}) => ({
  ollamaOk: true,
  models: [{ name: 'qwen4-bench:q8_0', bench: true }, { name: 'inkling-bench:26b', bench: true }, { name: 'llama3:8b', bench: false }],
  suites: [{ id: 'polyglot-js', taskCount: 48 }, { id: 'codegolf-js', taskCount: 10 }],
  series: [
    { name: 'polyglot-a', suite: 'polyglot-js', model: 'qwen4-bench:q8_0', status: 'completo' },
    { name: 'polyglot-b', suite: 'polyglot-js', model: 'inkling-bench:26b', status: 'parcial' },
    { name: 'cg-a', suite: 'codegolf-js', model: 'qwen4-bench:q8_0', status: 'completo' },
  ],
  ...extra,
});
const press = (state, keys, c = ctx()) => {
  let effect;
  for (const key of keys) ({ state, effect } = { effect: undefined, ...reduce(state, key, c) });
  return { state, effect };
};
const TO_COMPARE = ['down', 'down', 'down', 'enter']; // Lanzar, existente, estado, Comparar
const text = (state) => render(state, { width: 80, height: 24 }).replace(/\x1b\[[0-9;]*m/g, '');

test('el menú ofrece lanzar, comparar y salir', () => {
  const t = text(initial(ctx()));
  assert.match(t, /Lanzar series/);
  assert.match(t, /Comparar/);
  assert.match(t, /Salir/);
});

test('flujo lanzar: dos modelos, una suite, ajustes por defecto, confirmar', () => {
  let s = press(initial(ctx()), ['enter']).state; // → modelos
  s = press(s, ['space', 'down', 'space', 'enter']).state; // dos modelos
  s = press(s, ['space', 'enter']).state; // polyglot-js
  s = press(s, ['enter']).state; // ajustes
  assert.match(text(s), /2 experimentos/);
  const { effect, state } = press(s, ['enter']);
  assert.equal(effect.type, 'launch');
  assert.equal(effect.experiments.length, 2);
  assert.equal(effect.experiments[0].experiment.timeLimitSec, 900);
  assert.equal(state.screen, 'progress');
});

test('esc retrocede una pantalla', () => {
  let s = press(initial(ctx()), ['enter']).state;
  assert.equal(s.screen, 'models');
  s = press(s, ['esc']).state;
  assert.equal(s.screen, 'menu');
});

test('no deja seguir sin modelos', () => {
  const { state } = press(initial(ctx()), ['enter', 'enter']);
  assert.equal(state.screen, 'models');
  assert.match(text(state), /al menos un modelo/i);
});

test('la confirmación avisa de un modelo sin -bench', () => {
  let s = press(initial(ctx()), ['enter', 'down', 'down', 'space', 'enter']).state;
  s = press(s, ['space', 'enter', 'enter']).state;
  assert.match(text(s), /llama3:8b/);
  assert.match(text(s), /sin -bench|no es -bench|contexto/i);
});

test('flujo comparar: dos series y un análisis menos', () => {
  let s = press(initial(ctx()), TO_COMPARE).state; // → pick-results
  assert.equal(s.screen, 'pick-results');
  s = press(s, ['down', 'space', 'down', 'space', 'enter']).state; // polyglot-a y polyglot-b
  assert.equal(s.screen, 'analyses');
  s = press(s, ['space']).state; // quita el primer análisis
  const { effect } = press(s, ['enter']);
  assert.equal(effect.type, 'compare');
  assert.equal(effect.names.length, 2);
  assert.ok(!effect.analyses.includes('capacidad'));
  assert.ok(effect.analyses.length >= 1);
});

test('comparar deja elegir series de suites distintas', () => {
  const s = press(initial(ctx()), [...TO_COMPARE, 'space', 'down', 'space', 'enter']).state;
  assert.equal(s.screen, 'analyses');
});

test('comparar ordena por suite y luego modelo, y marca las parciales', () => {
  const s = press(initial(ctx()), TO_COMPARE).state;
  const shown = text(s);
  assert.match(shown, /parcial/);
  assert.ok(shown.indexOf('codegolf-js · cg-a') < shown.indexOf('polyglot-js · polyglot-b'));
  assert.ok(shown.indexOf('polyglot-b · inkling-bench:26b') < shown.indexOf('polyglot-a · qwen4-bench:q8_0'));
});

test('sin Ollama: lanzar no es alcanzable pero comparar sí', () => {
  const c = ctx({ ollamaOk: false });
  const { state, effect } = press(initial(c), ['enter'], c);
  assert.equal(state.screen, 'menu');
  assert.equal(effect, undefined);
  assert.match(text(state), /Ollama/);
  assert.equal(press(initial(c), TO_COMPARE, c).state.screen, 'pick-results');
});

test('ctrl-c en el progreso pide confirmación antes de salir', () => {
  const launched = press(press(press(press(initial(ctx()), ['enter', 'space', 'enter']).state, ['space', 'enter']).state, ['enter']).state, ['enter']).state;
  assert.equal(launched.screen, 'progress');
  const asked = press(launched, ['ctrl-c']);
  assert.equal(asked.effect, undefined);
  assert.match(text(asked.state), /seguro|confirm/i);
  assert.equal(press(asked.state, [{ char: 'n' }]).effect, undefined);
  assert.equal(press(asked.state, [{ char: 's' }]).effect.type, 'exit');
});

test('ctrl-c fuera del progreso sale', () => {
  assert.equal(press(initial(ctx()), ['ctrl-c']).effect.type, 'exit');
});

test('p en el progreso pide pausa; los eventos externos actualizan la pantalla', () => {
  const launched = press(press(press(press(initial(ctx()), ['enter', 'space', 'enter']).state, ['space', 'enter']).state, ['enter']).state, ['enter']).state;
  assert.equal(press(launched, [{ char: 'p' }]).effect.type, 'pause');
  const withLine = apply(launched, { type: 'line', text: '[3/48] polyglot-js/x/r1/bare: empieza' });
  assert.match(text(withLine), /3\/48/);
  const done = apply(withLine, { type: 'chain-done', results: [{ file: 'a', code: 0 }], paused: false });
  assert.equal(done.screen, 'done');
});

test('render no lanza con una terminal minúscula y avisa', () => {
  const t = render(initial(ctx()), { width: 20, height: 5 });
  assert.match(t, /pequeñ/i);
});

const launchedState = () => press(press(press(press(initial(ctx()), ['enter', 'space', 'enter']).state, ['space', 'enter']).state, ['enter']).state, ['enter']).state;

test('un segundo ctrl-c en la confirmación no sale: cancela y vuelve al progreso', () => {
  const asked = press(launchedState(), ['ctrl-c']).state;
  const second = press(asked, ['ctrl-c']);
  assert.equal(second.effect, undefined);
  assert.equal(second.state.screen, 'progress');
});

test('salir pide esperar a la ejecución en curso y lo dice', () => {
  const asked = press(launchedState(), ['ctrl-c']).state;
  assert.match(text(asked), /termine la ejecución/i);
  const { state, effect } = press(asked, [{ char: 's' }]);
  assert.equal(effect.type, 'exit');
  assert.equal(effect.stop, true);
  assert.match(text(state), /Deteniendo/);
});

test('una cadena que falla no se ve como un éxito y enseña el motivo', () => {
  let s = apply(launchedState(), { type: 'line', text: 'Error: ya hay un banco corriendo (experimento x)' });
  s = apply(s, { type: 'chain-done', results: [{ file: '/ruta/larga/que/no/importa/polyglot-js-m.json', code: 1 }], paused: false });
  const t = text(s);
  assert.doesNotMatch(t, /Terminado\./);
  assert.match(t, /polyglot-js-m: código 1/);
  assert.match(t, /ya hay un banco corriendo/);
});

test('modelos que chocan al confirmar dan un mensaje y no tiran el TUI', () => {
  const c = ctx({ models: [{ name: 'a-bench:1', bench: true }, { name: 'a-bench-1', bench: true }] });
  const { state } = press(initial(c), ['enter', 'space', 'down', 'space', 'enter', 'space', 'enter', 'enter', 'enter'], c);
  assert.equal(state.screen, 'confirm');
  assert.match(text(state), /mismo nombre/);
});

test('un fallo de preparación enseña el mensaje y vuelve a estar libre', () => {
  const s = apply(launchedState(), { type: 'failed', message: 'ya existe y es distinto' });
  assert.equal(s.screen, 'done');
  assert.match(text(s), /ya existe y es distinto/);
  assert.notEqual(s.chain, 'running');
});

test('la lista de suites marca los sets propios y avisa de los que tienen un error', () => {
  const sets = ctx({ suites: [
    { id: 'polyglot-js', kind: 'suite', taskCount: 48 },
    { id: 'mi-set', kind: 'set', taskCount: 12 },
    { id: 'roto', kind: 'set', taskCount: 0, error: 'falta set.json' },
  ] });
  const { state } = press(initial(sets), ['enter', 'space', 'enter'], sets);
  assert.equal(state.screen, 'suites');
  const t = text(state);
  assert.match(t, /polyglot-js {2}\(48 tareas\)/);
  assert.match(t, /mi-set {2}\(12 tareas\) {2}\[set\]/);
  assert.match(t, /roto {2}\[set con un error\]/);
});

// ---- experimentos existentes, estado y descarga ----
const exp = (name, done, total, extra = {}) => ({ file: `/x/${name}.json`, name, model: 'qwen-x:q8_0', suites: ['codegolf-js'], reps: 1, timeLimitSec: 5400, total, done, passed: done, pending: total - done, ...extra });
const withExp = (extra = {}) => ctx({ experiments: [exp('mlx-22', 0, 1), exp('mlx-golf', 3, 31), exp('hecho', 31, 31), { file: '/x/roto.json', error: 'name inválido' }], ...extra });

test('lanzar un experimento existente: muestra lo hecho, no deja elegir un archivo roto y lanza los archivos', () => {
  const c = withExp();
  let s = press(initial(c), ['down', 'enter'], c).state;
  assert.equal(s.screen, 'pick-experiment');
  const shown = text(s);
  assert.match(shown, /mlx-golf · qwen-x:q8_0 · 3\/31 hechas, 28 pendientes/);
  assert.match(shown, /hecho · qwen-x:q8_0 · completa/);
  assert.match(shown, /roto\.json.*error/);
  assert.equal(press(s, ['enter'], c).state.screen, 'pick-experiment'); // sin elegir
  s = press(s, ['space', 'down', 'space', 'enter'], c).state;
  assert.equal(s.screen, 'confirm-files');
  assert.match(text(s), /2 experimentos, 29 ejecuciones pendientes/);
  const { effect, state } = press(s, ['enter'], c);
  assert.deepEqual(effect, { type: 'launch', files: ['/x/mlx-22.json', '/x/mlx-golf.json'] });
  assert.equal(state.screen, 'progress');
});

test('confirmar avisa si Ollama tiene cargado otro modelo', () => {
  const c = withExp({ loaded: ['qwen3.8-base:q8_0'] });
  const s = press(initial(c), ['down', 'enter', 'space', 'enter'], c).state;
  assert.match(text(s), /cargado qwen3\.8-base:q8_0.*se descargará/);
  assert.doesNotMatch(text(s), /se negará/);
});

test('sin experimentos o sin Ollama, el menú no deja entrar y dice por qué', () => {
  assert.match(text(press(initial(ctx()), ['down', 'enter']).state), /No hay experimentos/);
  const c = withExp({ ollamaOk: false });
  const { state, effect } = press(initial(c), ['down', 'enter'], c);
  assert.equal(effect, undefined);
  assert.match(text(state), /Ollama no responde/);
});

test('estado de las series: hechas, pasadas y la que está en marcha', () => {
  const c = withExp({ running: 'mlx-golf' });
  const s = press(initial(c), ['down', 'down', 'enter'], c).state;
  const shown = text(s);
  assert.match(shown, /En marcha: mlx-golf · 3\/31/);
  assert.match(shown, /\(mlx-golf\)\s+3\/3$/m);
  assert.match(shown, /\(hecho\)\s+31$/m);
  assert.doesNotMatch(shown, /undefined/);
  assert.equal(press(s, ['esc'], c).state.screen, 'menu');
});

test('descargar modelos: aparece solo si hay alguno cargado, y se niega si hay un banco corriendo', () => {
  assert.doesNotMatch(text(initial(ctx())), /Descargar/);
  const c = ctx({ loaded: ['a:1', 'b:2'] });
  assert.match(text(initial(c)), /Descargar de Ollama: a:1, b:2/);
  const to = ['down', 'down', 'down', 'down', 'enter'];
  const { effect } = press(initial(c), to, c);
  assert.deepEqual(effect, { type: 'unload', names: ['a:1', 'b:2'] });
  const busy = ctx({ loaded: ['a:1'], running: 'mlx-golf' });
  const refused = press(initial(busy), to, busy);
  assert.equal(refused.effect, undefined);
  assert.match(text(refused.state), /Hay un banco corriendo.*mlx-golf/);
});

test('tras descargar, el menú ya no ofrece descargar', () => {
  const c = ctx({ loaded: ['a:1'] });
  const s = apply(initial(c), { type: 'unloaded', remaining: [], message: 'Descargado' });
  assert.doesNotMatch(text(s), /Descargar de Ollama/);
  assert.match(text(s), /Descargado/);
  assert.match(text(s), /Salir/);
});

test('los ajustes ofrecen límites de hasta 5400 s', () => {
  let s = press(initial(ctx()), ['enter', 'space', 'enter', 'space', 'enter']).state;
  s = press(s, ['down', 'right', 'right', 'right', 'right', 'right']).state;
  assert.equal(s.settings.timeLimitSec, 5400);
});

test('confirmar avisa de lo que difiere entre los experimentos elegidos', () => {
  const c = ctx({ experiments: [exp('a', 0, 5, { timeLimitSec: 900, thinking: 'medium' }), exp('b', 0, 5, { timeLimitSec: 5400, thinking: 'medium', model: 'otro:1' })] });
  const s = press(initial(c), ['down', 'enter', 'space', 'down', 'space', 'enter'], c).state;
  const shown = text(s);
  assert.match(shown, /difiere el límite de tiempo: 900 \/ 5400/);
  assert.match(shown, /difiere el modelo: qwen-x:q8_0 \/ otro:1/);
  assert.doesNotMatch(shown, /difiere el razonamiento/);
  const one = press(initial(c), ['down', 'enter', 'space', 'enter'], c).state;
  assert.doesNotMatch(text(one), /difiere/);
});

// ---- revisión: pantallas con datos frescos, scroll y eventos tardíos ----
test('tras terminar una cadena, el menú y el estado usan los datos nuevos, no los del arranque', () => {
  const c = withExp({ loaded: [] });
  let s = press(initial(c), ['down', 'enter', 'space', 'enter', 'enter'], c).state; // lanza el primer experimento
  assert.equal(s.screen, 'progress');
  const fresh = { experiments: c.experiments.map((one) => (one.error ? one : { ...one, done: one.total, pending: 0 })), loaded: ['qwen-x:q8_0'], running: null };
  s = apply(s, { type: 'fresh', ...fresh });
  s = apply(s, { type: 'chain-done', results: [], paused: false });
  s = press(s, ['enter'], c).state; // vuelve al menú
  assert.equal(s.screen, 'menu');
  assert.match(text(s), /Descargar de Ollama: qwen-x:q8_0/);
  s = press(s, ['down', 'down', 'enter'], c).state; // estado
  assert.match(text(s), /\(mlx-golf\)\s+3$/m); // completa: ya sin «/hechas»
});

test('el estado de las series avisa de las filas que no caben', () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ file: `/x/e${i}.json`, name: `e${i}`, model: 'm', suites: [], reps: 1, timeLimitSec: 900, total: 2, done: 1, passed: 1, pending: 1 }));
  const c = withExp({ experiments: many });
  const s = press(initial(c), ['down', 'down', 'enter'], c).state;
  assert.equal(s.screen, 'status');
  assert.match(text(s), /\n  m\s+1\/1/);
  assert.match(text(s), /… y \d+ más/);
  let last = s;
  for (let i = 0; i < 60; i++) last = press(last, ['down'], c).state;
  assert.match(text(last), /c cortadas/);
});

test('el evento unloaded no toca la lista de otra pantalla', () => {
  const c = withExp({ loaded: ['a:1'] });
  let s = press(initial(c), ['enter'], c).state; // pantalla de modelos
  assert.equal(s.screen, 'models');
  const before = JSON.stringify(s.list);
  s = apply(s, { type: 'unloaded', remaining: [], message: 'Descargado: a:1' });
  assert.equal(JSON.stringify(s.list), before);
  assert.deepEqual(s.loaded, []);
  assert.equal(s.stack.at(-1).list.items.some((item) => item.id === 'unload'), false, 'el menú guardado ya no ofrece descargar');
});

test('un elemento desactivado dice su propia causa', () => {
  const c = withExp({ ollamaOk: false, experiments: [] });
  assert.match(text(press(initial(c), ['down', 'enter'], c).state), /Ollama no responde.*No hay experimentos|No hay experimentos.*Ollama no responde/s);
});

const compared = (message) => apply(initial(ctx()), { type: 'compared', message });
const times = (haystack, needle) => haystack.split(needle).length - 1;

test('el resultado de comparar se ve entero y una sola vez', () => {
  const t = text(compared('Informe: results/compare/x.html\n\npolyglot-a: 28/45 en la primera repetición\npolyglot-b: 36/45 en la primera repetición'));
  for (const line of ['Informe: results/compare/x.html', 'polyglot-a: 28/45', 'polyglot-b: 36/45']) assert.equal(times(t, line), 1, line);
});

test('una línea larga del resumen se parte en vez de cortarse', () => {
  const t = text(compared('tareas-muse-p1 frente a tareas-mlx262-p1: 45 tareas comunes; solo pasa tareas-mlx262-p1 en 3, solo tareas-muse-p1 en 11; p = 0.057 (no distinguible)'));
  assert.match(t.replace(/\n/g, ' '), /p = 0\.057 \(no distinguible\)/);
});

test('un resumen que no cabe avisa de lo que falta y se desplaza', () => {
  let s = compared(Array.from({ length: 30 }, (_, i) => `linea-${i};`).join('\n'));
  assert.match(text(s), /linea-0;/);
  assert.match(text(s), /y \d+ más/);
  assert.doesNotMatch(text(s), /linea-29;/);
  assert.match(text(s), /Enter vuelve/);
  for (let i = 0; i < 40; i++) s = press(s, ['down']).state;
  assert.match(text(s), /linea-29;/);
});

test('un segundo ctrl-c mientras se detiene no cierra el TUI', () => {
  const stopping = press(launchedState(), ['ctrl-c', { char: 's' }]).state;
  assert.equal(stopping.screen, 'stopping');
  const { state, effect } = press(stopping, ['ctrl-c']);
  assert.equal(effect, undefined);
  assert.equal(state.screen, 'stopping');
});

test('pulsar p dice que la pausa está pedida y no la pide dos veces', () => {
  let s = launchedState();
  for (let i = 0; i < 40; i++) s = apply(s, { type: 'line', text: `linea ${i}` });
  const first = press(s, [{ char: 'p' }]);
  assert.equal(first.effect.type, 'pause');
  assert.match(text(first.state), /Pausa pedida/);
  assert.equal(press(first.state, [{ char: 'p' }]).effect, undefined);
});

test('solo avisa del contexto en los modelos que no fijan num_ctx', () => {
  const c = ctx({ models: [{ name: 'qwen4-262k:35b', bench: false, ownContext: true }, { name: 'llama3:8b', bench: false, ownContext: false }] });
  const s = press(initial(c), ['enter', 'space', 'down', 'space', 'enter', 'space', 'enter', 'enter'], c).state;
  const warnings = render(s, { width: 200, height: 40 }).split('\n').filter((line) => line.includes('⚠'));
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /llama3:8b/);
  assert.doesNotMatch(warnings[0], /qwen4-262k/);
});

// ---- uso real: estado vivo, prompt y salidas ----
const seriesRow = (extra = {}) => ({ file: '/x/s-p1.json', name: 's-p1', model: 'alfa', suites: ['mio'], taskKey: 'mio:a', taskCount: 45, total: 45, done: 10, passed: 7, pending: 35, cut: 0, noTime: 0, errors: 0, updatedAt: 1, ...extra });

test('entrar en el estado pide datos frescos y los que llegan sustituyen a los del arranque', () => {
  const c = ctx({ experiments: [seriesRow()] });
  const { state, effect } = press(initial(c), ['down', 'down', 'enter'], c);
  assert.equal(effect.type, 'refresh');
  assert.match(text(state), /7\/10/);
  const after = apply(state, { type: 'status', experiments: [seriesRow({ done: 45, passed: 33, pending: 0 })], running: 's-p1' });
  assert.match(text(after), /alfa\s+33/);
  assert.match(text(after), /En marcha: s-p1/);
});

test('esc en «Listo» vuelve al menú y no a la confirmación', () => {
  let s = apply(launchedState(), { type: 'chain-done', results: [], paused: false });
  s = press(s, ['esc']).state;
  assert.equal(s.screen, 'menu');
});

test('la pantalla de salir se ve entera', () => {
  const s = press(launchedState(), ['ctrl-c']).state;
  assert.match(text(s).replace(/\n/g, ' '), /lista para reanudar con `run`\./);
});

test('el prompt se elige entre los que ofrecen las suites marcadas', () => {
  const c = ctx({ suites: [{ id: 'codegolf-js', taskCount: 10, prompts: ['golf', 'solve', 'solve-tmp'] }, { id: 'polyglot-js', taskCount: 48, prompts: ['solve', 'solve-tmp'] }] });
  let s = press(initial(c), ['enter', 'space', 'enter', 'space', 'down', 'space', 'enter'], c).state; // dos suites → ajustes
  assert.match(text(s), /Prompt: el de la suite/);
  s = press(s, ['down', 'down', 'down', 'down', 'right', 'right'], c).state;
  assert.match(text(s), /Prompt: solve-tmp/);
  s = press(s, ['enter'], c).state;
  assert.match(text(s), /Prompt: solve-tmp/);
  const { effect } = press(s, ['enter'], c);
  assert.equal(effect.experiments[0].experiment.fixed.prompt, 'solve-tmp');
});

test('sin elegir prompt el experimento no fija ninguno', () => {
  let s = press(initial(ctx()), ['enter', 'space', 'enter', 'space', 'enter', 'enter']).state;
  const { effect } = press(s, ['enter']);
  assert.equal('prompt' in effect.experiments[0].experiment.fixed, false);
});

test('comparar ordena por suite y pasada, con los humos y pilotos al final', () => {
  const one = (name, model, suite = 'mio') => ({ name, model, suite, status: 'completo' });
  const c = ctx({ series: [one('humo-t', 'alfa'), one('t-alfa-p2', 'alfa'), one('t-beta-p1', 'beta'), one('t-alfa-p1', 'alfa'), one('t-beta-p2', 'beta'), one('o', 'alfa', 'aaa')] });
  const s = press(initial(c), TO_COMPARE, c).state;
  assert.deepEqual(s.list.items.map((item) => item.value.name), ['o', 't-alfa-p1', 't-beta-p1', 't-alfa-p2', 't-beta-p2', 'humo-t']);
  assert.match(text(s), /mio · t-alfa-p1 · alfa/);
});

test('al lanzar uno existente, los humos y pilotos van al final', () => {
  const c = ctx({ experiments: [exp('humo-a', 1, 1), exp('b', 0, 1), exp('piloto-c', 0, 1), exp('d', 0, 1)] });
  const s = press(initial(c), ['down', 'enter'], c).state;
  assert.deepEqual(s.list.items.map((item) => item.value.name), ['b', 'd', 'humo-a', 'piloto-c']);
});
