// What each task is about, for the report: its statement and its tests, read from
// the imported suite (`data/suites/<suite>/`), never from a session. It only reads
// text: nothing of the suite is run or imported.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { hashSet, loadSetMeta, loadSetTask } from '../sets/load.mjs';
import { describeRule } from '../sets/rules.mjs';

const MAX_TEXT = 4000;
const MAX_EXAMPLE = 80;
const EXAMPLES = 3;
const TASK_ID = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*|\d{2})$/;
const TITLE = /\b(?:x?test|x?it)(?:\.skip)?\(\s*(?:'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`([^`$\\]*)`)/g;

const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);
const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

function polyglotSource(meta) {
  return `Aider-AI/polyglot-benchmark (Exercism)${typeof meta.commit === 'string' ? `, commit ${meta.commit}` : ''}`;
}

function titlesOf(specPath) {
  if (!existsSync(specPath)) return null;
  const titles = [];
  for (const match of readFileSync(specPath, 'utf8').matchAll(TITLE)) titles.push((match[1] ?? match[2] ?? match[3]).replace(/\\(['"`\\])/g, '$1'));
  return titles.length ? titles : null;
}

function golfTests(path) {
  if (!existsSync(path)) return { count: null, titles: null, examples: null };
  const cases = readFileSync(path, 'utf8').split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line));
  return {
    count: cases.length,
    titles: null,
    examples: cases.slice(0, EXAMPLES).map((one) => ({
      input: clip(Array.isArray(one.input) ? one.input.join(' ') : String(one.input), MAX_EXAMPLE),
      output: clip(JSON.stringify(one.output), MAX_EXAMPLE),
    })),
  };
}

function oneTask(suite, folder) {
  const task = readJson(join(folder, 'task.json'));
  if (suite === 'codegolf-js') {
    return { name: String(task.name), text: clip(String(task.statement ?? ''), MAX_TEXT), tests: golfTests(join(folder, 'tests.jsonl')) };
  }
  const titles = typeof task.specFile === 'string' && /^[\w.-]+$/.test(task.specFile) ? titlesOf(join(folder, 'hidden', task.specFile)) : null;
  return {
    name: String(task.name),
    text: clip(String(task.instructions ?? ''), MAX_TEXT),
    tests: { count: titles ? titles.length : null, titles, examples: null },
  };
}

const BUILT_IN = ['codegolf-js', 'polyglot-js'];
const SET_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

// A custom set explains itself only when its author made it public: then its prompts and
// the readable form of its rules go in. reference.txt is never read, and a private set
// contributes nothing at all.
function setReference({ suite, suiteHash, tasks, setsDir }, empty) {
  if (!setsDir || !SET_ID.test(suite)) return empty('sin referencia: el set no se encuentra');
  const dir = join(setsDir, suite);
  let meta;
  try {
    meta = loadSetMeta(dir);
  } catch {
    return empty('sin referencia: el set ya no existe o no se pudo leer');
  }
  if (!meta.public) return empty('sin referencia (set privado)');
  let now;
  try {
    now = hashSet(dir);
  } catch {
    return empty('sin referencia: no se pudo leer el set');
  }
  if (now !== suiteHash) return empty('sin referencia: el set no coincide con la ejecución (cambió desde entonces)');
  const byTask = {};
  for (const id of tasks) {
    if (!TASK_ID.test(id)) continue;
    try {
      const task = loadSetTask(dir, id);
      byTask[id] = {
        name: id,
        text: clip(task.promptText, MAX_TEXT),
        tests: task.rules ? { count: task.rules.length, titles: task.rules.map(describeRule), examples: null } : { count: null, titles: null, examples: null },
      };
    } catch {
      // an unreadable task is left out; the others stay
    }
  }
  return { source: `set propio «${meta.title}»`, note: null, byTask };
}

/**
 * `tasks` are task ids without the repetition (`zipper`, `02`). Never throws:
 * what cannot be read is left out, and `note` says why when nothing matches the run.
 */
export function loadReference({ suite, suiteHash, tasks, suitesDir, setsDir }) {
  const empty = (note) => ({ source: null, note, byTask: {} });
  if (!BUILT_IN.includes(String(suite))) return setReference({ suite: String(suite), suiteHash, tasks, setsDir }, empty);
  const dir = join(suitesDir, String(suite));
  let meta;
  try {
    if (!existsSync(join(dir, 'suite.json'))) return empty('sin referencia: la suite no está importada');
    meta = readJson(join(dir, 'suite.json'));
  } catch {
    return empty('sin referencia: no se pudo leer la suite importada');
  }
  if (meta.hash !== suiteHash) return empty('sin referencia: la suite importada no coincide con la ejecución');
  const byTask = {};
  for (const id of tasks) {
    if (!TASK_ID.test(id)) continue;
    try {
      byTask[id] = oneTask(suite, join(dir, 'tasks', id));
    } catch {
      // an unreadable task is left out; the others stay
    }
  }
  let source = null;
  if (suite === 'polyglot-js') source = polyglotSource(meta);
  else if (suite === 'codegolf-js') source = 'go-codegolf-benchmark (bjin)';
  return { source, note: null, byTask };
}
