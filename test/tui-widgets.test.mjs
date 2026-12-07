import test from 'node:test';
import assert from 'node:assert/strict';
import { list, parseKey, renderList } from '../src/tui/widgets.mjs';

test('parseKey entiende las teclas del modo raw', () => {
  assert.equal(parseKey(Buffer.from('\x1b[A')), 'up');
  assert.equal(parseKey(Buffer.from('\x1b[B')), 'down');
  assert.equal(parseKey(Buffer.from('\x1b[C')), 'right');
  assert.equal(parseKey(Buffer.from('\x1b[D')), 'left');
  assert.equal(parseKey(Buffer.from('\r')), 'enter');
  assert.equal(parseKey(Buffer.from(' ')), 'space');
  assert.equal(parseKey(Buffer.from('\x03')), 'ctrl-c');
  assert.equal(parseKey(Buffer.from('\x1b')), 'esc');
  assert.equal(parseKey(Buffer.from('\x7f')), 'backspace');
  assert.deepEqual(parseKey(Buffer.from('y')), { char: 'y' });
  assert.equal(parseKey(Buffer.from('\x1b[Z')), null);
});

const items = (n) => Array.from({ length: n }, (_, i) => ({ label: `item ${i}`, value: i }));

test('list con multi: espacio marca y desmarca, el cursor no sale de rango', () => {
  let state = { items: items(3), multi: true, cursor: 0, selected: [] };
  state = list(state, 'space');
  assert.deepEqual(state.selected, [0]);
  state = list(list(state, 'down'), 'space');
  assert.deepEqual(state.selected, [0, 1]);
  state = list(state, 'space');
  assert.deepEqual(state.selected, [0]);
  state = list(list(list(list(state, 'down'), 'down'), 'down'), 'down');
  assert.equal(state.cursor, 2);
  state = list(list(list(list(state, 'up'), 'up'), 'up'), 'up');
  assert.equal(state.cursor, 0);
});

test('list sin multi: espacio no marca nada', () => {
  assert.deepEqual(list({ items: items(2), multi: false, cursor: 0, selected: [] }, 'space').selected, []);
});

test('list no cambia el estado que recibe', () => {
  const state = { items: items(2), multi: true, cursor: 0, selected: [] };
  list(state, 'space');
  assert.deepEqual(state.selected, []);
});

test('un elemento deshabilitado no se puede marcar', () => {
  const state = { items: [{ label: 'a', disabled: true }, { label: 'b' }], multi: true, cursor: 0, selected: [] };
  assert.deepEqual(list(state, 'space').selected, []);
});

test('renderList con 100 elementos y altura 10 muestra una ventana con el cursor', () => {
  const state = { items: items(100), multi: true, cursor: 57, selected: [57] };
  const lines = renderList(state, { width: 40, height: 10 });
  assert.equal(lines.length, 10);
  assert.ok(lines.some((line) => line.includes('item 57')));
  assert.ok(!lines.some((line) => line.includes('item 0 ')));
  assert.ok(lines.every((line) => line.replace(/\x1b\[[0-9;]*m/g, '').length <= 40));
  assert.ok(lines.some((line) => line.includes('[x]')));
});
