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
import { BenchBreakdown } from './errors.mjs';
import { grade } from './codegolf/grade.mjs';
import { hashSuite, loadTask } from './codegolf/import.mjs';
import { buildPrompt, PROMPT_VERSION } from './codegolf/prompt.mjs';
import { DEFAULT_TASKS } from './codegolf/tasks.mjs';
import { hashPolyglot, loadPolyglotTask } from './polyglot/import.mjs';
import { grade as gradePolyglot } from './polyglot/grade.mjs';
import { buildPrompt as buildPolyglotPrompt, PROMPT_VERSION as POLYGLOT_PROMPT_VERSION } from './polyglot/prompt.mjs';
import { TASKS as POLYGLOT_TASKS } from './polyglot/tasks.mjs';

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
    prompts: ['golf', 'solve'],
  },
};

// Each field below is filled in by its own piece of the suite; until it exists, using it fails loudly.
const notYet = (what) => () => { throw new BenchBreakdown(`polyglot-js: falta ${what}`); };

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
  prepareWork: () => {},
  readAllow: () => [],
  prompts: ['solve'],
};

export function getSuite(id) {
  if (!Object.hasOwn(SUITES, id)) {
    throw new BenchBreakdown(`Suite desconocida \`${id}\`: solo están ${Object.keys(SUITES).join(', ')}`);
  }
  return SUITES[id];
}
