import { ExperimentError } from './errors.mjs';
import { DEFAULT_TASKS } from './codegolf/tasks.mjs';
import { findSuite } from './suites.mjs';

export { ExperimentError };

export { DEFAULT_TASKS };

const VARIABLES = ['preset', 'thinking', 'autoReply'];
const THINKING_LEVELS = ['off', 'low', 'medium'];
const EXPERIMENT_KEYS = ['name', 'suites', 'reps', 'timeLimitSec', 'fixed', 'variable', 'values', 'reference', 'presets'];
const FIXED_KEYS = ['model', 'thinking', 'autoReply', 'preset', 'prompt', 'commandTimeoutSec'];
const SUITE_KEYS = ['id', 'tasks'];

function check(condition, message) {
  if (!condition) throw new ExperimentError(message);
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.length > 0;
const isPositiveInteger = (value) => Number.isInteger(value) && value > 0;
const firstDuplicate = (list) => list.find((item, index) => list.indexOf(item) !== index);

// A typo must never silently change an experiment.
function checkKeys(object, allowed, where) {
  const unknown = Object.keys(object).find((key) => !allowed.includes(key));
  check(unknown === undefined, `clave desconocida \`${unknown}\` en ${where}`);
}

function parseSuite(suite) {
  check(isObject(suite), 'cada elemento de `suites` debe ser un objeto');
  checkKeys(suite, SUITE_KEYS, 'una suite');
  check(isText(suite.id), 'cada elemento de `suites` necesita un `id`');
  if (suite.tasks === 'default') {
    const known = findSuite(suite.id);
    check(known !== undefined, `suite ${suite.id}: desconocida, no se sabe cuáles son sus tareas por defecto`);
    return { id: suite.id, tasks: [...known.defaultTasks] };
  }
  check(Array.isArray(suite.tasks) && suite.tasks.length > 0 && suite.tasks.every(isText),
    `suite ${suite.id}: \`tasks\` debe ser "default" o una lista de identificadores`);
  const repeated = firstDuplicate(suite.tasks);
  check(repeated === undefined, `suite ${suite.id}: la tarea \`${repeated}\` está repetida`);
  return { id: suite.id, tasks: [...suite.tasks] };
}

function parseSuites(suites) {
  check(Array.isArray(suites) && suites.length > 0, '`suites` debe ser una lista con al menos una suite');
  const parsed = suites.map(parseSuite);
  const repeated = firstDuplicate(parsed.map((suite) => suite.id));
  check(repeated === undefined, `la suite \`${repeated}\` está repetida`);
  return parsed;
}

function parseFixed(fixed, variable, suites) {
  check(isObject(fixed), '`fixed` debe ser un objeto');
  checkKeys(fixed, FIXED_KEYS, '`fixed`');
  check(!Object.hasOwn(fixed, variable),
    `\`${variable}\` es la variable y también está en \`fixed\`: no puede estar en los dos`);

  const { model, thinking, preset, autoReply = false } = fixed;
  check(isText(model) && /^(ollama|anthropic|openai)\/./.test(model), '`fixed.model` debe ser un modelo "ollama/...", "anthropic/..." u "openai/..."');

  check(thinking !== 'xhigh', 'el razonamiento `xhigh` está bloqueado hasta resolver la deuda técnica DT-1');
  check(THINKING_LEVELS.includes(thinking), `\`fixed.thinking\` debe ser uno de: ${THINKING_LEVELS.join(', ')}`);
  const parsed = { model, thinking };
  const { prompt, commandTimeoutSec } = fixed;
  if (prompt !== undefined) {
    for (const { id } of suites) {
      const offered = findSuite(id)?.prompts ?? ['golf', 'solve'];
      check(offered.includes(prompt), `\`fixed.prompt\` debe ser uno de: ${offered.join(', ')} (suite ${id})`);
    }
    parsed.prompt = prompt;
  }
  if (commandTimeoutSec !== undefined) {
    check(isPositiveInteger(commandTimeoutSec), '`fixed.commandTimeoutSec` debe ser un entero positivo de segundos');
    parsed.commandTimeoutSec = commandTimeoutSec;
  }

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
  // One preset alone is a plain measurement; `autoReply` only means something compared.
  const min = variable === 'preset' ? 1 : 2;
  check(Array.isArray(values) && values.length >= min, `\`values\` debe tener al menos ${min} valor${min > 1 ? 'es' : ''}`);
  if (variable === 'preset') check(values.every(isText), 'los valores de `preset` deben ser nombres de presets');
  else check(values.every((value) => typeof value === 'boolean'), 'los valores de `autoReply` deben ser true o false');
  check(new Set(values).size === values.length, '`values` tiene valores repetidos');
  return [...values];
}

export function parseExperiment(raw) {
  check(isObject(raw), 'el experimento debe ser un objeto');
  checkKeys(raw, EXPERIMENT_KEYS, 'el experimento');
  const { name, reps, timeLimitSec, variable, reference, presets = {} } = raw;

  check(typeof name === 'string' && /^[a-z0-9-]+$/.test(name),
    '`name` solo admite minúsculas, números y guiones');
  const suites = parseSuites(raw.suites);
  check(isPositiveInteger(reps), '`reps` debe ser un entero positivo');
  check(isPositiveInteger(timeLimitSec), '`timeLimitSec` debe ser un entero positivo');
  check(VARIABLES.includes(variable), `\`variable\` debe ser exactamente una de: ${VARIABLES.join(', ')}`);
  // Checked before `fixed`: an experiment varying thinking has no `fixed.thinking`.
  check(variable !== 'thinking', 'variar `thinking` está bloqueado hasta resolver la deuda técnica DT-1');

  const fixed = parseFixed(raw.fixed, variable, suites);
  const values = parseValues(raw.values, variable);
  check(values.includes(reference), '`reference` debe ser uno de los `values`');
  check(isObject(presets), '`presets` debe ser un objeto');

  return {
    name,
    suites,
    reps,
    timeLimitSec,
    fixed,
    variable,
    values,
    reference,
    presets: structuredClone(presets),
  };
}
