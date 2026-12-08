// The declarative criterion of a custom set (`check.json`): a list of rules, each one a
// plain yes/no on the model's answer. `parseRules` checks the file once, before any
// ejecución; `runRules` never throws on a bad answer, it only fails the rule.

export class SetError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SetError';
  }
}

const NORMALIZERS = {
  trim: (text) => text.trim(),
  lowercase: (text) => text.toLowerCase(),
  'collapse-spaces': (text) => text.replace(/\s+/g, ' '),
};

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string';
const isTexts = (value) => Array.isArray(value) && value.length > 0 && value.every(isText);
const isNonNegative = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function onlyKeys(rule, allowed, where) {
  for (const key of Object.keys(rule)) if (!allowed.includes(key)) throw new SetError(`${where}: el campo \`${key}\` no existe en una regla ${rule.type}`);
}

function checkText(rule, where) {
  onlyKeys(rule, ['type', 'expected', 'normalize'], where);
  if (!isText(rule.expected)) throw new SetError(`${where}: falta \`expected\` (un texto)`);
  if (rule.normalize !== undefined && !(Array.isArray(rule.normalize) && rule.normalize.every((name) => Object.hasOwn(NORMALIZERS, name)))) {
    throw new SetError(`${where}: \`normalize\` solo admite ${Object.keys(NORMALIZERS).join(', ')}`);
  }
}

function checkChoice(rule, where) {
  onlyKeys(rule, ['type', 'options', 'expected'], where);
  if (!isTexts(rule.options)) throw new SetError(`${where}: \`options\` debe ser una lista de textos`);
  if (!rule.options.every((option) => /^[\p{L}\p{N}]+$/u.test(option))) {
    throw new SetError(`${where}: cada opción de \`options\` debe ser una sola palabra (letras y números): se compara con la primera palabra de la respuesta`);
  }
  if (!isText(rule.expected) || !rule.options.some((option) => option.toLowerCase() === rule.expected.toLowerCase())) {
    throw new SetError(`${where}: \`expected\` debe ser una de las \`options\``);
  }
}

function checkNumber(rule, where) {
  onlyKeys(rule, ['type', 'expected', 'abs', 'rel'], where);
  if (typeof rule.expected !== 'number' || !Number.isFinite(rule.expected)) throw new SetError(`${where}: \`expected\` debe ser un número`);
  for (const key of ['abs', 'rel']) if (rule[key] !== undefined && !isNonNegative(rule[key])) throw new SetError(`${where}: \`${key}\` debe ser un número no negativo`);
}

function checkContains(rule, where) {
  onlyKeys(rule, ['type', 'all', 'none', 'ignoreCase'], where);
  if (rule.all === undefined && rule.none === undefined) throw new SetError(`${where}: necesita \`all\` o \`none\``);
  for (const key of ['all', 'none']) if (rule[key] !== undefined && !isTexts(rule[key])) throw new SetError(`${where}: \`${key}\` debe ser una lista de textos`);
  if (rule.ignoreCase !== undefined && typeof rule.ignoreCase !== 'boolean') throw new SetError(`${where}: \`ignoreCase\` debe ser verdadero o falso`);
}

// A group that repeats inside and is repeated again: the classic catastrophic backtracking.
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/;

function checkRegex(rule, where) {
  onlyKeys(rule, ['type', 'pattern', 'flags'], where);
  if (!isText(rule.pattern)) throw new SetError(`${where}: falta \`pattern\` (un texto)`);
  if (NESTED_QUANTIFIER.test(rule.pattern)) {
    throw new SetError(`${where}: la regex tiene cuantificadores anidados, como (a+)+: puede tardar sin fin con ciertas respuestas. Reescríbela sin repetir un grupo que ya repite`);
  }
  try {
    new RegExp(rule.pattern, rule.flags ?? '');
  } catch (error) {
    throw new SetError(`${where}: regex no válida (${error.message})`);
  }
}

const FIELD_CHECKS = { text: checkText, number: checkNumber, contains: checkContains };

function checkJson(rule, where) {
  onlyKeys(rule, ['type', 'fields'], where);
  if (!isObject(rule.fields) || Object.keys(rule.fields).length === 0) throw new SetError(`${where}: \`fields\` debe tener al menos un campo`);
  for (const [path, field] of Object.entries(rule.fields)) {
    if (!isObject(field) || !Object.hasOwn(FIELD_CHECKS, field.type)) throw new SetError(`${where}: el campo \`${path}\` debe ser de tipo ${Object.keys(FIELD_CHECKS).join(', ')}`);
    FIELD_CHECKS[field.type](field, `${where}, campo \`${path}\``);
  }
}

const CHECKS = { text: checkText, choice: checkChoice, number: checkNumber, contains: checkContains, regex: checkRegex, json: checkJson };

/** The rules of a parsed `check.json`; throws `SetError` naming the rule that is wrong. */
export function parseRules(json) {
  if (!isObject(json) || !Array.isArray(json.rules) || json.rules.length === 0) {
    throw new SetError('check.json debe ser un objeto con una lista `rules` de al menos una regla');
  }
  json.rules.forEach((rule, index) => {
    const where = `regla ${index + 1}`;
    if (!isObject(rule) || !Object.hasOwn(CHECKS, rule.type)) {
      throw new SetError(`${where}: el tipo debe ser uno de ${Object.keys(CHECKS).join(', ')} (se vio ${JSON.stringify(rule?.type)})`);
    }
    CHECKS[rule.type](rule, where);
  });
  return json.rules;
}

const fail = (why) => ({ ok: false, why });
const ok = { ok: true };

const normalize = (text, names = []) => names.reduce((value, name) => NORMALIZERS[name](value), text);
const withoutFinalNewline = (text) => text.replace(/\r?\n$/, '');

// Every way the first number of `text` can be read: "1.500" is 1500 or 1.5, "1.250,50" is 1250.5.
function numbersIn(text) {
  const match = /-?\d{1,3}(?:[ .,]\d{3})+(?:[.,]\d+)?|-?\d+(?:[.,]\d+)?/.exec(text);
  if (!match) return [];
  const token = match[0].replace(/\s/g, '');
  const marks = [...token.matchAll(/[.,]/g)];
  const readings = [];
  if (new Set(marks.map((one) => one[0])).size === 2) {
    const decimal = marks.at(-1).index;
    readings.push(`${token.slice(0, decimal).replace(/[.,]/g, '')}.${token.slice(decimal + 1)}`);
  } else if (marks.length > 1) {
    readings.push(token.replace(/[.,]/g, ''));
  } else {
    readings.push(token.replace(',', '.'));
    if (/^-?\d{1,3}[.,]\d{3}$/.test(token)) readings.push(token.replace(/[.,]/, ''));
  }
  return readings.map(Number).filter(Number.isFinite);
}

function judgeText(rule, answer) {
  const got = normalize(withoutFinalNewline(answer), rule.normalize);
  return got === normalize(rule.expected, rule.normalize) ? ok : fail('el texto no coincide con el esperado');
}

function judgeChoice(rule, answer) {
  const word = /^[^\p{L}\p{N}]*([\p{L}\p{N}]+)/u.exec(answer.trim())?.[1]?.toLowerCase();
  if (!word) return fail('no hay ninguna opción en la respuesta');
  if (!rule.options.some((option) => option.toLowerCase() === word)) return fail('la primera palabra no es una de las opciones');
  return word === rule.expected.toLowerCase() ? ok : fail('la opción elegida no es la correcta');
}

function judgeNumber(rule, answer) {
  const readings = numbersIn(answer);
  if (!readings.length) return fail('no hay ningún número en la respuesta');
  const tolerant = rule.abs !== undefined || rule.rel !== undefined;
  const near = (got) => {
    const gap = Math.abs(got - rule.expected);
    if (!tolerant) return gap === 0;
    return (rule.abs !== undefined && gap <= rule.abs) || (rule.rel !== undefined && gap <= rule.rel * Math.abs(rule.expected));
  };
  return readings.some(near) ? ok : fail('el número queda fuera de lo esperado');
}

function judgeContains(rule, answer) {
  const fold = (text) => (rule.ignoreCase ? text.toLowerCase() : text);
  const text = fold(answer);
  const missing = (rule.all ?? []).find((part) => !text.includes(fold(part)));
  if (missing !== undefined) return fail(`falta un texto obligatorio (${JSON.stringify(missing)})`);
  const present = (rule.none ?? []).find((part) => text.includes(fold(part)));
  return present === undefined ? ok : fail(`aparece un texto prohibido (${JSON.stringify(present)})`);
}

function judgeRegex(rule, answer) {
  return new RegExp(rule.pattern, rule.flags ?? '').test(answer) ? ok : fail('la respuesta no coincide con la expresión');
}

const JUDGES = { text: judgeText, choice: judgeChoice, number: judgeNumber, contains: judgeContains, regex: judgeRegex };

function parseAnswerJson(answer) {
  const fenced = /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(answer);
  try {
    const value = JSON.parse(fenced ? fenced[1] : answer);
    return isObject(value) ? value : null;
  } catch {
    return null;
  }
}

function judgeJson(rule, answer) {
  const data = parseAnswerJson(answer);
  if (data === null) return fail('la respuesta no es un objeto JSON legible');
  for (const [path, field] of Object.entries(rule.fields)) {
    let value = data;
    for (const key of path.split('.')) value = isObject(value) && Object.hasOwn(value, key) ? value[key] : undefined;
    if (value === undefined || value === null) return fail(`falta el campo \`${path}\``);
    const verdict = JUDGES[field.type](field, typeof value === 'string' ? value : JSON.stringify(value));
    if (!verdict.ok) return fail(`el campo \`${path}\`: ${verdict.why}`);
  }
  return ok;
}

/** `{ pass, passed, total, failed }`: every rule counts one; an empty answer fails them all. */
export function runRules(rules, answer) {
  const text = typeof answer === 'string' ? answer : '';
  const empty = text.trim() === '';
  const failed = [];
  rules.forEach((rule, index) => {
    const verdict = empty ? fail('respuesta vacía') : (rule.type === 'json' ? judgeJson : JUDGES[rule.type])(rule, text);
    if (!verdict.ok) failed.push({ index, type: rule.type, why: verdict.why });
  });
  return { pass: failed.length === 0, passed: rules.length - failed.length, total: rules.length, failed };
}

const quoted = (texts) => texts.map((one) => JSON.stringify(one)).join(', ');

/** One readable line per rule, for a report of a public set. */
export function describeRule(rule) {
  switch (rule.type) {
    case 'text': return `texto igual a ${JSON.stringify(rule.expected)}`;
    case 'choice': return `opción ${rule.expected} entre ${rule.options.join(', ')}`;
    case 'number': {
      const tolerance = [rule.abs !== undefined && `±${rule.abs}`, rule.rel !== undefined && `±${rule.rel * 100}%`].filter(Boolean).join(' o ');
      return `número ${rule.expected}${tolerance ? ` (${tolerance})` : ''}`;
    }
    case 'contains': return [rule.all && `contiene ${quoted(rule.all)}`, rule.none && `no contiene ${quoted(rule.none)}`].filter(Boolean).join('; ');
    case 'regex': return `coincide con /${rule.pattern}/${rule.flags ?? ''}`;
    case 'json': return `JSON con ${Object.entries(rule.fields).map(([path, field]) => `${path}: ${describeRule(field)}`).join('; ')}`;
    default: return rule.type;
  }
}
