import { ExperimentError } from './errors.mjs';

export { ExperimentError };

export const DEFAULT_TASKS = ['02', '05', '10', '20', '22', '25', '27', '28', '29', '31'];

const VARIABLES = ['preset', 'thinking', 'autoReply'];
const THINKING_LEVELS = ['off', 'low', 'medium'];

function check(condition, message) {
  if (!condition) throw new ExperimentError(message);
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.length > 0;
const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;

function parseSuite(suite) {
  check(isObject(suite) && isText(suite.id), 'cada elemento de `suites` necesita un `id`');
  if (suite.tasks === 'default') return { id: suite.id, tasks: [...DEFAULT_TASKS] };
  check(Array.isArray(suite.tasks) && suite.tasks.length > 0 && suite.tasks.every(isText),
    `suite ${suite.id}: \`tasks\` debe ser "default" o una lista de identificadores`);
  return { id: suite.id, tasks: [...suite.tasks] };
}

function parseFixed(fixed, variable) {
  check(isObject(fixed), '`fixed` debe ser un objeto');
  check(!Object.hasOwn(fixed, variable),
    `\`${variable}\` es la variable y también está en \`fixed\`: no puede estar en los dos`);

  const { model, thinking, preset, autoReply = false } = fixed;
  check(isText(model) && /^ollama\/./.test(model), '`fixed.model` debe ser un modelo "ollama/..."');

  check(thinking !== 'xhigh', 'el razonamiento `xhigh` está bloqueado hasta resolver la deuda técnica DT-1');
  check(THINKING_LEVELS.includes(thinking), `\`fixed.thinking\` debe ser uno de: ${THINKING_LEVELS.join(', ')}`);
  const parsed = { model, thinking };

  if (variable !== 'autoReply') {
    check(typeof autoReply === 'boolean', '`fixed.autoReply` debe ser true o false');
    parsed.autoReply = autoReply;
  }
  if (variable !== 'preset') {
    check(isText(preset), 'falta `fixed.preset`: es obligatorio cuando la variable no es `preset`');
    parsed.preset = preset;
  }
  return parsed;
}

function parseValues(values, variable) {
  check(Array.isArray(values) && values.length >= 2, '`values` debe tener al menos 2 valores');
  if (variable === 'preset') check(values.every(isText), 'los valores de `preset` deben ser nombres de presets');
  else check(values.every((value) => typeof value === 'boolean'), 'los valores de `autoReply` deben ser true o false');
  check(new Set(values).size === values.length, '`values` tiene valores repetidos');
  return [...values];
}

export function parseExperiment(raw) {
  check(isObject(raw), 'el experimento debe ser un objeto');
  const { name, suites, reps, timeLimitSec, variable, reference, presets = {} } = raw;

  check(typeof name === 'string' && /^[a-z0-9-]+$/.test(name),
    '`name` solo admite minúsculas, números y guiones');
  check(Array.isArray(suites) && suites.length > 0, '`suites` debe ser una lista con al menos una suite');
  check(isPositiveInteger(reps), '`reps` debe ser un entero positivo');
  check(isPositiveInteger(timeLimitSec), '`timeLimitSec` debe ser un entero positivo');
  check(VARIABLES.includes(variable), `\`variable\` debe ser exactamente una de: ${VARIABLES.join(', ')}`);
  // Checked before `fixed`: an experiment varying thinking has no `fixed.thinking`.
  check(variable !== 'thinking', 'variar `thinking` está bloqueado hasta resolver la deuda técnica DT-1');

  const fixed = parseFixed(raw.fixed, variable);
  const values = parseValues(raw.values, variable);
  check(values.includes(reference), '`reference` debe ser uno de los `values`');
  check(isObject(presets), '`presets` debe ser un objeto');

  return {
    name,
    suites: suites.map(parseSuite),
    reps,
    timeLimitSec,
    fixed,
    variable,
    values,
    reference,
    presets: structuredClone(presets),
  };
}
