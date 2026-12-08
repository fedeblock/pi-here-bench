// Reading a custom set from `sets/<id>/`: its metadata, its tasks, its hash and the
// prompt a model receives. Everything here checks names before touching the file
// system, so a task id can never point outside the set.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { parseRules, SetError } from './rules.mjs';

// Bump whenever the text a model receives changes: results would not compare.
export const PROMPT_VERSION = 1;
const SCRATCH_NOTE = 'Scratch files go in $TMPDIR, not /tmp: the sandbox denies writes to /tmp.';
export const BUILT_IN_SUITES = ['codegolf-js', 'polyglot-js'];
export const NAME = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DEFAULT_ANSWER = 'answer.txt';

export function checkSetId(id) {
  if (typeof id !== 'string' || !NAME.test(id)) {
    throw new SetError(`El id del set ${JSON.stringify(id)} no vale: use minúsculas, números y guiones (hasta 40 caracteres, sin empezar por guion)`);
  }
  if (BUILT_IN_SUITES.includes(id)) throw new SetError(`El id "${id}" lo usa una suite incluida`);
  return id;
}

function checkTaskId(id) {
  if (typeof id !== 'string' || !NAME.test(id)) {
    throw new SetError(`El id de tarea ${JSON.stringify(id)} no vale: use minúsculas, números y guiones (hasta 40 caracteres, sin empezar por guion)`);
  }
  return id;
}

/** Editor, system and git leftovers (.swp, ._x, .git, backups~): not part of the set, never hashed or copied. */
export const isIgnored = (name) => name.startsWith('.') || name.endsWith('~');

function filesUnder(dir, prefix = '') {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    // Before any skip: a hidden link is still a link.
    if (entry.isSymbolicLink()) throw new SetError(`El set no puede contener enlaces simbólicos (${rel})`);
    if (isIgnored(entry.name)) continue;
    if (entry.isDirectory()) found.push(...filesUnder(join(dir, entry.name), rel));
    else if (entry.isFile()) found.push(rel);
  }
  return found;
}

/** sha256 over every file's relative path and bytes, in sorted order. */
export function hashSet(dir) {
  const hash = createHash('sha256');
  for (const rel of filesUnder(dir).sort()) {
    const bytes = readFileSync(join(dir, rel));
    hash.update(`${rel}\0${bytes.length}\0`);
    hash.update(bytes);
  }
  return hash.digest('hex');
}

function readSetJson(dir) {
  const path = join(dir, 'set.json');
  if (!existsSync(path)) throw new SetError(`Falta set.json en ${basename(dir)}`);
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('debe ser un objeto');
    return parsed;
  } catch (error) {
    throw new SetError(`set.json no se puede leer: ${error.message}`);
  }
}

export function loadSetMeta(dir) {
  const raw = readSetJson(dir);
  const answerFile = raw.answerFile ?? DEFAULT_ANSWER;
  if (typeof answerFile !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(answerFile)) {
    throw new SetError('set.json: `answerFile` debe ser un nombre de archivo simple, sin carpetas');
  }
  const id = basename(dir);
  return {
    id,
    title: typeof raw.title === 'string' && raw.title ? raw.title : id,
    description: typeof raw.description === 'string' ? raw.description : '',
    answerFile,
    public: raw.public === true,
  };
}

export function listSetTasks(dir) {
  const raw = readSetJson(dir);
  if (raw.tasks !== undefined) {
    if (!Array.isArray(raw.tasks)) throw new SetError('set.json: `tasks` debe ser una lista de ids');
    for (const id of raw.tasks) {
      checkTaskId(id);
      if (!existsSync(join(dir, 'tasks', id))) throw new SetError(`set.json: la tarea "${id}" no existe en tasks/`);
    }
    return [...raw.tasks];
  }
  const root = join(dir, 'tasks');
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => checkTaskId(entry.name))
    .sort();
}

export function loadSetTask(dir, taskId) {
  const id = checkTaskId(taskId);
  const { answerFile } = loadSetMeta(dir);
  const taskDir = join(dir, 'tasks', id);
  const has = (name) => existsSync(join(taskDir, name));
  if (!has('prompt.md')) throw new SetError(`Tarea "${id}": falta prompt.md`);
  if (has('check.json') === has('check.mjs')) {
    throw new SetError(`Tarea "${id}": debe tener exactamente uno de check.json o check.mjs`);
  }
  let rules = null;
  if (has('check.json')) {
    try {
      rules = parseRules(JSON.parse(readFileSync(join(taskDir, 'check.json'), 'utf8')));
    } catch (error) {
      throw new SetError(`Tarea "${id}": check.json no vale: ${error.message}`);
    }
  }
  return {
    id,
    name: id,
    promptText: readFileSync(join(taskDir, 'prompt.md'), 'utf8').trim(),
    answerFile,
    rules,
    script: has('check.mjs'),
    hasReference: has('reference.txt'),
  };
}

// Only what the model may know: the task, where its inputs are and where to answer.
// Never the expected answer, the rules or the reference.
export function buildSetPrompt({ promptText, answerFile }, variant = 'solve') {
  if (variant !== 'solve' && variant !== 'solve-tmp') throw new SetError(`Un set solo tiene las variantes "solve" y "solve-tmp", no "${variant}"`);
  return `Complete the task below.

If the task comes with input files, they are in the work folder.
Write your answer in ./${answerFile}. Only ./${answerFile} is graded: changes to any other file are ignored.
There is no internet access.
${variant === 'solve-tmp' ? `${SCRATCH_NOTE}\n` : ''}
## Task

${promptText}`;
}
