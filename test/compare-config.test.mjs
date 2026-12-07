import test from 'node:test';
import assert from 'node:assert/strict';
import { configTable } from '../src/compare/config.mjs';

const SKILLS = ['using-superpowers', 'brainstorming', 'writing-plans', 'executing-plans', 'test-driven-development', 'systematic-debugging', 'verification-before-completion'];
const HASH = '95b10cb4ece7754410831c32bac9b469c5fb0000';

const series = (id, { arm = 'bare', extensions = [], skills = [], known = true, model = {}, ...config } = {}) => ({
  id, model: 'm:q8', arm, promptVersion: 1, promptVariant: null,
  settings: { timeLimitSec: 900, thinking: 'medium', commandTimeoutSec: 600, reps: 1 },
  config: {
    bench: { commit: 'c0ffee1234567', dirty: false }, pi: '1.7.0', ollama: '0.40.19', node: 'v24.18.0',
    model: { digest: 'a'.repeat(64), quantization: 'Q8_0', contextLength: 65536, parameters: ['temperature 0.8', 'top_p 1'], ...model },
    armInfo: { preset: arm, thinking: 'medium', autoReply: false, tools: ['read', 'bash'], extensions, skills, known },
    ...config,
  },
});
const row = (table, label) => table.rows.find((r) => r.label === label);

const superpowers = series('sp', {
  arm: 'superpowers',
  extensions: [{ package: '@tsubus/pi-superpowers', version: '7.0.2', hash: HASH }],
  skills: SKILLS.map((name) => ({ name, hash: 'f'.repeat(64) })),
});

test('una serie con superpowers detalla paquete, versión, huella y las siete skills', () => {
  const table = configTable([superpowers]);
  assert.equal(row(table, 'Extensiones').values[0], '@tsubus/pi-superpowers 7.0.2 (95b10cb4ece7)');
  const skills = row(table, 'Skills').values[0];
  for (const name of SKILLS) assert.ok(skills.includes(`${name} (ffffffffffff)`), name);
  assert.deepEqual(table.columns, [{ id: 'sp' }]);
});

test('bare: extensiones y skills dicen ninguna', () => {
  const table = configTable([series('b')]);
  assert.equal(row(table, 'Extensiones').values[0], 'ninguna');
  assert.equal(row(table, 'Skills').values[0], 'ninguna');
  assert.equal(row(table, 'Modelo').values[0], 'm:q8');
  assert.equal(row(table, 'Huella del modelo').values[0], 'aaaaaaaaaaaa');
  assert.equal(row(table, 'Muestreo').values[0], 'temperature 0.8, top_p 1');
  assert.equal(row(table, 'Banco').values[0], 'c0ffee12');
});

test('un manifiesto antiguo da sin datos en lo que falta y no lanza', () => {
  const old = series('old', { known: false, pi: undefined, ollama: undefined, bench: {}, model: { digest: undefined, quantization: undefined, contextLength: undefined, parameters: undefined } });
  old.config.armInfo = { extensions: [], skills: [], known: false };
  const table = configTable([old]);
  for (const label of ['Extensiones', 'Skills', 'Huella del modelo', 'pi', 'Ollama', 'Banco', 'Muestreo', 'Preset', 'Herramientas']) {
    assert.equal(row(table, label).values[0], 'sin datos', label);
  }
});

test('valores hostiles salen <oculto>', () => {
  const hostile = series('h', {
    extensions: [{ package: '<script>', version: '1;rm', hash: 'zz' }],
    skills: [{ name: 'a/b', hash: 'zz' }],
    model: { quantization: 'con espacios', digest: 'no-hex', parameters: ['temperature 1', '<b>x</b>'] },
  });
  const table = configTable([hostile]);
  const text = JSON.stringify(table);
  for (const bad of ['<script>', '1;rm', 'a/b', 'con espacios', '<b>']) assert.ok(!text.includes(bad), bad);
  assert.ok(text.includes('<oculto>'));
  assert.equal(row(table, 'Muestreo').values[0], 'temperature 1');
});

test('differs marca solo las filas que cambian', () => {
  const table = configTable([series('bare'), superpowers]);
  const differing = table.rows.filter((r) => r.differs).map((r) => r.label);
  for (const label of ['Extensiones', 'Skills', 'Brazo', 'Preset']) assert.ok(differing.includes(label), label);
  for (const label of ['Modelo', 'Huella del modelo', 'pi', 'Límite de tiempo']) assert.ok(!differing.includes(label), label);
});

test('nunca copia rutas ni piArgs aunque la configuración los traiga', () => {
  const leaky = series('l', { extensions: [{ package: 'p', version: '1', hash: 'abcdef12', path: '~/.pi/x' }] });
  leaky.config.armInfo.piArgs = ['--extension', '/Users/a/x'];
  leaky.config.ollama = '0.40';
  leaky.config.server = ['-c /Users/a'];
  const text = JSON.stringify(configTable([leaky]));
  assert.ok(!/~\/|\/Users\/|piArgs/.test(text));
});

test('Razonamiento sale del brazo cuando el experimento lo varía, y marca ≠', () => {
  const mk = (arm, thinking) => {
    const one = series(arm, { arm });
    one.settings.thinking = undefined;
    one.config.armInfo.thinking = thinking;
    return one;
  };
  const table = configTable([mk('off', 'off'), mk('medium', 'medium')]);
  const r = row(table, 'Razonamiento');
  assert.deepEqual(r.values, ['off', 'medium']);
  assert.equal(r.differs, true);
});
