import test from 'node:test';
import assert from 'node:assert/strict';
import { median, sum, wilson } from '../src/compare/stats.mjs';

const near = (actual, expected, tolerance = 1e-3) => assert.ok(Math.abs(actual - expected) < tolerance, `${actual} no está cerca de ${expected}`);

test('wilson: sin muestras no hay intervalo', () => {
  assert.equal(wilson(0, 0), null);
});

test('wilson: cero éxitos de 48', () => {
  const { low, high } = wilson(0, 48);
  assert.equal(low, 0);
  near(high, 0.0741);
});

test('wilson: 14 de 48', () => {
  const { low, high } = wilson(14, 48);
  near(low, 0.1824);
  near(high, 0.4318);
});

test('wilson: todos de 48 llega a 1', () => {
  assert.equal(wilson(48, 48).high, 1);
});

test('wilson: 13 y 14 de 48 se solapan', () => {
  const a = wilson(13, 48);
  const b = wilson(14, 48);
  assert.ok(a.high >= b.low && b.high >= a.low);
});

test('median: vacía, impar y par', () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
});

test('sum: vacía es 0', () => {
  assert.equal(sum([]), 0);
  assert.equal(sum([1, 2, 3]), 6);
});
