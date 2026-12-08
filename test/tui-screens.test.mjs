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
  let s = press(initial(ctx()), ['down', 'enter']).state; // → pick-results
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
  const s = press(initial(ctx()), ['down', 'enter', 'space', 'down', 'space', 'enter']).state;
  assert.equal(s.screen, 'analyses');
});

test('comparar ordena por modelo y luego suite, y marca las parciales', () => {
  const s = press(initial(ctx()), ['down', 'enter']).state;
  const shown = text(s);
  assert.match(shown, /parcial/);
  assert.ok(shown.indexOf('inkling-bench:26b') < shown.indexOf('qwen4-bench:q8_0'));
  assert.ok(shown.indexOf('codegolf-js · cg-a') < shown.indexOf('polyglot-js · polyglot-a'));
});

test('sin Ollama: lanzar no es alcanzable pero comparar sí', () => {
  const c = ctx({ ollamaOk: false });
  const { state, effect } = press(initial(c), ['enter'], c);
  assert.equal(state.screen, 'menu');
  assert.equal(effect, undefined);
  assert.match(text(state), /Ollama/);
  assert.equal(press(initial(c), ['down', 'enter'], c).state.screen, 'pick-results');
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
