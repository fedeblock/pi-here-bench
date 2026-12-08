import assert from 'node:assert/strict';
import test from 'node:test';
import { parseRules, runRules, SetError } from '../src/sets/rules.mjs';

const run = (rule, answer) => runRules(parseRules({ rules: [rule] }), answer);

test('rules: text exacto y normalizado', () => {
  assert.equal(run({ type: 'text', expected: 'Madrid' }, 'Madrid').pass, true);
  assert.equal(run({ type: 'text', expected: 'Madrid' }, 'Madrid\n').pass, true, 'un salto de línea final no cuenta');
  assert.equal(run({ type: 'text', expected: 'Madrid' }, 'madrid').pass, false);
  assert.equal(run({ type: 'text', expected: 'Madrid' }, '  Madrid ').pass, false, 'sin trim es exacto');
  assert.equal(run({ type: 'text', expected: 'Madrid', normalize: ['trim', 'lowercase'] }, '  MADRID \n').pass, true);
  assert.equal(run({ type: 'text', expected: 'a b', normalize: ['collapse-spaces'] }, 'a   \t b').pass, true);
});

test('rules: choice acepta "b)" y rechaza fuera de opciones', () => {
  const rule = { type: 'choice', options: ['A', 'B', 'C', 'D'], expected: 'B' };
  for (const answer of ['B', 'b)', ' b. Porque sí', '(B) la segunda', 'B\n']) assert.equal(run(rule, answer).pass, true, answer);
  for (const answer of ['A', 'E', 'La respuesta es B', '']) assert.equal(run(rule, answer).pass, false, answer);
});

test('rules: number con coma y tolerancia abs y rel', () => {
  assert.equal(run({ type: 'number', expected: 3.5 }, '3,5').pass, true);
  assert.equal(run({ type: 'number', expected: 3.5 }, '3.5\n').pass, true);
  assert.equal(run({ type: 'number', expected: 3.5 }, '3.51').pass, false, 'sin tolerancia es igualdad exacta');
  assert.equal(run({ type: 'number', expected: 3.5, abs: 0.05 }, '3.51').pass, true);
  assert.equal(run({ type: 'number', expected: 3.5, abs: 0.05 }, '3.6').pass, false);
  assert.equal(run({ type: 'number', expected: 200, rel: 0.01 }, 'Son 201 unidades').pass, true, 'toma el primer número');
  assert.equal(run({ type: 'number', expected: 200, rel: 0.01 }, '203').pass, false);
  assert.equal(run({ type: 'number', expected: -2 }, '-2').pass, true);
  assert.equal(run({ type: 'number', expected: 1 }, 'ninguno').pass, false, 'sin número no pasa y no lanza');
});

test('rules: json por campo y campos extra ignorados', () => {
  const rule = {
    type: 'json',
    fields: {
      nombre: { type: 'text', expected: 'Ana', normalize: ['lowercase'] },
      'dirección.ciudad': { type: 'text', expected: 'Madrid' },
      edad: { type: 'number', expected: 42 },
      nota: { type: 'contains', all: ['alergia'], ignoreCase: true },
    },
  };
  const good = JSON.stringify({ nombre: 'ANA', 'dirección': { ciudad: 'Madrid' }, edad: 42, nota: 'Tiene Alergia a la penicilina', extra: 1 });
  assert.equal(run(rule, good).pass, true);
  assert.equal(run(rule, '```json\n' + good + '\n```').pass, true, 'acepta un bloque de código');
  assert.equal(run(rule, JSON.stringify({ nombre: 'Ana', edad: 42 })).pass, false, 'falta un campo');
  assert.equal(run(rule, JSON.stringify({ nombre: 'Ana', 'dirección': { ciudad: 'Madrid' }, edad: 41, nota: 'alergia' })).pass, false);
});

test('rules: json roto no lanza y falla', () => {
  const rule = { type: 'json', fields: { a: { type: 'text', expected: 'x' } } };
  for (const answer of ['{no es json', 'texto', '[1,2]', 'null']) {
    const result = run(rule, answer);
    assert.equal(result.pass, false, answer);
    assert.equal(result.failed[0].type, 'json');
  }
});

test('rules: contains all/none con ignoreCase', () => {
  const rule = { type: 'contains', all: ['Madrid', 'capital'], none: ['Barcelona'] };
  assert.equal(run(rule, 'Madrid es la capital').pass, true);
  assert.equal(run(rule, 'madrid es la capital').pass, false);
  assert.equal(run({ ...rule, ignoreCase: true }, 'madrid es la CAPITAL').pass, true);
  assert.equal(run(rule, 'Madrid, capital, no Barcelona').pass, false);
  assert.equal(run({ type: 'contains', none: ['secreto'] }, 'todo bien').pass, true);
});

test('rules: regex con flags', () => {
  assert.equal(run({ type: 'regex', pattern: '^\\d{4}-\\d{2}$' }, '2026-12').pass, true);
  assert.equal(run({ type: 'regex', pattern: '^\\d{4}-\\d{2}$' }, '2026-12-08').pass, false);
  assert.equal(run({ type: 'regex', pattern: '^hola$', flags: 'i' }, 'HOLA').pass, true);
});

test('rules: respuesta vacía falla toda regla de contenido', () => {
  const rules = parseRules({ rules: [
    { type: 'text', expected: '' }, { type: 'contains', none: ['x'] }, { type: 'regex', pattern: '.*' }, { type: 'number', expected: 0 },
  ] });
  for (const answer of ['', '   \n']) {
    const result = runRules(rules, answer);
    assert.equal(result.pass, false);
    assert.equal(result.passed, 0);
    assert.equal(result.total, 4);
    assert.ok(result.failed.every((one) => /vacía/.test(one.why)));
  }
});

test('parseRules: tipo desconocido, regex inválida y expected ausente lanzan SetError con el índice', () => {
  const bad = (rules, pattern) => assert.throws(() => parseRules({ rules }), (error) => error instanceof SetError && pattern.test(error.message), JSON.stringify(rules));
  bad([{ type: 'text', expected: 'a' }, { type: 'magia' }], /regla 2.*magia/);
  bad([{ type: 'regex', pattern: '(' }], /regla 1.*regex/);
  bad([{ type: 'regex', pattern: 'a', flags: 'zz' }], /regla 1/);
  bad([{ type: 'text' }], /regla 1.*expected/);
  bad([{ type: 'text', expeted: 'typo', expected: 'a' }], /regla 1.*expeted/);
  bad([{ type: 'choice', options: ['A'], expected: 'B' }], /regla 1.*options/);
  bad([{ type: 'number', expected: 'tres' }], /regla 1/);
  bad([{ type: 'number', expected: 1, abs: -1 }], /regla 1/);
  bad([{ type: 'contains' }], /regla 1/);
  bad([{ type: 'json', fields: {} }], /regla 1/);
  bad([{ type: 'json', fields: { a: { type: 'regex', pattern: 'x' } } }], /regla 1.*a/);
  bad([], /rules/);
  assert.throws(() => parseRules(null), SetError);
  assert.throws(() => parseRules({}), SetError);
  assert.throws(() => parseRules([]), SetError);
});

test('runRules cuenta passed y total y lista failed', () => {
  const rules = parseRules({ rules: [
    { type: 'text', expected: 'Madrid' }, { type: 'contains', all: ['capital'] }, { type: 'regex', pattern: '^M' },
  ] });
  const result = runRules(rules, 'Madrid');
  assert.deepEqual({ pass: result.pass, passed: result.passed, total: result.total }, { pass: false, passed: 2, total: 3 });
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].index, 1);
  assert.equal(result.failed[0].type, 'contains');
  assert.equal(typeof result.failed[0].why, 'string');
  const all = runRules(rules, 'Madrid');
  assert.equal(all.passed + all.failed.length, all.total);
  assert.equal(runRules(parseRules({ rules: [{ type: 'text', expected: 'x' }] }), 'x').pass, true);
});

test('rules: number entiende separadores de miles en español e inglés', () => {
  for (const [answer, expected] of [['1.500', 1500], ['1,500', 1500], ['1.250,50', 1250.5], ['1,250.50', 1250.5], ['1 234 567', 1234567], ['3,5', 3.5], ['3.5', 3.5], ['1.500.000', 1500000]]) {
    assert.equal(run({ type: 'number', expected }, answer).pass, true, `${answer} = ${expected}`);
  }
  assert.equal(run({ type: 'number', expected: 1500 }, '1.5').pass, false);
  assert.equal(run({ type: 'number', expected: 1.5 }, '1.500').pass, true, 'la lectura decimal también cuenta');
});

test('parseRules: choice rechaza opciones que no son una sola palabra', () => {
  for (const options of [['sí', 'no sé'], ['C++', 'Java'], ['A.1', 'B']]) {
    assert.throws(() => parseRules({ rules: [{ type: 'choice', options, expected: options[0] }] }), (error) => error instanceof SetError && /regla 1.*una sola palabra/.test(error.message));
  }
});

test('parseRules: regex con cuantificadores anidados se rechaza (retroceso catastrófico)', () => {
  for (const pattern of ['^(\\w+\\s?)+$', '(a+)+b', '(.*)*x', '^(a|b*)*$']) {
    assert.throws(() => parseRules({ rules: [{ type: 'regex', pattern }] }), (error) => error instanceof SetError && /regla 1.*anidad/.test(error.message), pattern);
  }
  assert.doesNotThrow(() => parseRules({ rules: [{ type: 'regex', pattern: '^\\d{4}-\\d{2}$' }, { type: 'regex', pattern: '^(foo|bar)+$' }, { type: 'regex', pattern: '\\(a+\\)+' }] }));
});
