// What differs from one suite to the next. The rest of the bench asks here and
// never assumes a suite.
//
//   defaultTasks      what `tasks: "default"` means
//   importName        what `import <name>` brings the suite in with
//   hashSuite(dir)    the hash of an imported suite as the importer made it
//   loadTask(dir, id) the task, from the imported suite
//   buildPrompt       the text the model receives
//   promptVersion     bumped whenever the text a model receives changes
//   gradeFn           grades one copy of the model's file (needs `opts.suiteDir`)
//   solutionFile(task) the file the model leaves its answer in
//   usesRhino         whether runs and grading need Rhino and Java
//   prepareWork       puts in the work folder what the model starts with
//   readAllow         extra folders a run may read
//   prompts           the prompt variants `fixed.prompt` may name
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BenchBreakdown } from './errors.mjs';
import { grade } from './codegolf/grade.mjs';
import { hashSuite, loadTask } from './codegolf/import.mjs';
import { buildPrompt, PROMPT_VERSION } from './codegolf/prompt.mjs';
import { DEFAULT_TASKS } from './codegolf/tasks.mjs';
import { hashPolyglot, loadPolyglotTask } from './polyglot/import.mjs';
import { grade as gradePolyglot } from './polyglot/grade.mjs';
import { prepareWork as preparePolyglotWork, readAllow as polyglotReadAllow } from './polyglot/work.mjs';
import { buildPrompt as buildPolyglotPrompt, PROMPT_VERSION as POLYGLOT_PROMPT_VERSION } from './polyglot/prompt.mjs';
import { TASKS as POLYGLOT_TASKS } from './polyglot/tasks.mjs';
import { NAME as SET_ID } from './sets/load.mjs';
import { makeSetSuite } from './sets/suite.mjs';

export const SUITES = {
  'codegolf-js': {
    defaultTasks: DEFAULT_TASKS,
    importName: 'codegolf',
    hashSuite,
    loadTask,
    buildPrompt,
    promptVersion: PROMPT_VERSION,
    gradeFn: grade,
    solutionFile: () => 'solution.js',
    usesRhino: true,
    prepareWork: () => {},
    readAllow: () => [],
    prompts: ['golf', 'solve', 'solve-tmp'],
  },
};

SUITES['polyglot-js'] = {
  defaultTasks: POLYGLOT_TASKS,
  importName: 'polyglot',
  hashSuite: hashPolyglot,
  loadTask: (dir, id) => loadPolyglotTask(dir, id),
  buildPrompt: buildPolyglotPrompt,
  promptVersion: POLYGLOT_PROMPT_VERSION,
  gradeFn: gradePolyglot,
  solutionFile: (task) => task.solutionFile,
  usesRhino: false,
  prepareWork: preparePolyglotWork,
  readAllow: polyglotReadAllow,
  prompts: ['solve', 'solve-tmp'],
};

// Custom sets live in `sets/<id>/`; the folder is told once, at start-up. A set can
// never take the id of a built-in suite.
let setsDir = null;

export function configureSets(dir) {
  setsDir = dir;
}

export function findSuite(id) {
  if (Object.hasOwn(SUITES, id)) return SUITES[id];
  if (setsDir === null || typeof id !== 'string' || !SET_ID.test(id)) return undefined;
  const dir = join(setsDir, id);
  if (!existsSync(join(dir, 'set.json'))) return undefined;
  return makeSetSuite(dir);
}

export function getSuite(id) {
  const suite = findSuite(id);
  if (!suite) {
    throw new BenchBreakdown(`Suite desconocida \`${id}\`: solo están ${Object.keys(SUITES).join(', ')} y los sets de sets/ (cada uno con su set.json)`);
  }
  return suite;
}

/** Where a suite's files are: `data/suites/<id>` for the imported ones, `sets/<id>` for a set. */
export function suiteDirOf(root, id) {
  return Object.hasOwn(SUITES, id) ? join(root, 'data', 'suites', id) : join(root, 'sets', id);
}

/** Every suite and set the bench knows, for menus. A broken set is listed with `error`. */
export function listSuites() {
  const list = Object.entries(SUITES).map(([id, suite]) => ({ id, kind: 'suite', taskCount: suite.defaultTasks.length }));
  if (setsDir === null || !existsSync(setsDir)) return list;
  for (const entry of readdirSync(setsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || Object.hasOwn(SUITES, entry.name)) continue;
    const suite = findSuite(entry.name);
    if (!suite) continue;
    try {
      list.push({ id: entry.name, kind: 'set', taskCount: suite.defaultTasks.length, public: suite.public });
    } catch (error) {
      list.push({ id: entry.name, kind: 'set', taskCount: 0, error: error.message });
    }
  }
  return list;
}
