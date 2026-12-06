// What differs from one suite to the next. The rest of the bench asks here and
// never assumes a suite.
//
//   defaultTasks      what `tasks: "default"` means
//   importName        what `import <name>` brings the suite in with
//   hashSuite(dir)    the hash of an imported suite as the importer made it
//   loadTask(dir, id) the task, from the imported suite
//   buildPrompt       the text the model receives
//   gradeFn           grades one copy of the model's file (needs `opts.suiteDir`)
//   solutionFile      the file the model leaves its answer in
//   usesRhino         whether runs and grading need Rhino and Java
//   prepareWork       puts in the work folder what the model starts with
//   readAllow         extra folders a run may read
//   prompts           the prompt variants `fixed.prompt` may name
import { BenchBreakdown } from './errors.mjs';
import { grade } from './codegolf/grade.mjs';
import { hashSuite, loadTask } from './codegolf/import.mjs';
import { buildPrompt } from './codegolf/prompt.mjs';
import { DEFAULT_TASKS } from './codegolf/tasks.mjs';

export const SUITES = {
  'codegolf-js': {
    defaultTasks: DEFAULT_TASKS,
    importName: 'codegolf',
    hashSuite,
    loadTask,
    buildPrompt,
    gradeFn: grade,
    solutionFile: 'solution.js',
    usesRhino: true,
    prepareWork: () => {},
    readAllow: () => [],
    prompts: ['golf', 'solve'],
  },
};

export function getSuite(id) {
  if (!Object.hasOwn(SUITES, id)) {
    throw new BenchBreakdown(`Suite desconocida \`${id}\`: solo están ${Object.keys(SUITES).join(', ')}`);
  }
  return SUITES[id];
}
