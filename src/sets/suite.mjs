// A custom set seen as a suite: the same contract `src/suites.mjs` documents, built
// from the files of `sets/<id>/`. Nothing here is shared between sets.
import { cpSync, existsSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { buildSetPrompt, hashSet, isIgnored, listSetTasks, loadSetMeta, loadSetTask, PROMPT_VERSION } from './load.mjs';
import { runCheckScript } from './check-script.mjs';
import { runRules } from './rules.mjs';

const MAX_ANSWER_BYTES = 1024 * 1024;

const refused = (task, bytes, reason) => ({
  pass: false, testsPassed: 0, testsTotal: task.rules?.length ?? 1, bytes, slow: false, reason,
});

// Reads the answer as text, or says why it is not one. Never throws on a bad file.
function readAnswer(path) {
  let size;
  try {
    size = statSync(path).size;
  } catch {
    return { reason: 'sin_respuesta' };
  }
  if (size > MAX_ANSWER_BYTES) return { size, reason: 'respuesta_demasiado_grande' };
  const bytes = readFileSync(path);
  if (bytes.includes(0)) return { size, reason: 'respuesta_binaria' };
  return { size, text: bytes.toString('utf8') };
}

export function makeSetSuite(dir) {
  const meta = loadSetMeta(dir);
  return {
    kind: 'set',
    public: meta.public,
    get defaultTasks() {
      return listSetTasks(dir);
    },
    importName: null,
    hashSuite: (suiteDir = dir) => hashSet(suiteDir),
    loadTask: (suiteDir = dir, id) => loadSetTask(suiteDir, id),
    buildPrompt: buildSetPrompt,
    promptVersion: PROMPT_VERSION,
    solutionFile: (task) => task.answerFile,
    usesRhino: false,
    prompts: ['solve', 'solve-tmp'],
    // The inputs a task ships with; never the criterion, the reference or the statement file.
    prepareWork(workDir, task, suiteDir = dir) {
      const files = join(suiteDir, 'tasks', task.id, 'files');
      if (existsSync(files)) cpSync(files, workDir, { recursive: true, filter: (from) => from === files || !isIgnored(basename(from)) });
    },
    readAllow: () => [],
    async gradeFn(answerPath, task, opts = {}) {
      const read = readAnswer(answerPath);
      if (read.text === undefined) return refused(task, read.size ?? 0, read.reason);
      if (read.text.trim() === '') return refused(task, read.size, 'respuesta_vacia');
      if (task.rules) {
        const verdict = runRules(task.rules, read.text);
        return { pass: verdict.pass, testsPassed: verdict.passed, testsTotal: verdict.total, bytes: read.size, slow: false, failed: verdict.failed };
      }
      const verdict = await runCheckScript({ taskDir: join(opts.suiteDir ?? dir, 'tasks', task.id), answerPath, signal: opts.signal });
      return {
        pass: verdict.pass, testsPassed: verdict.passed, testsTotal: verdict.total, bytes: read.size, slow: false,
        ...(verdict.reason ? { reason: verdict.reason } : {}), ...(verdict.message ? { message: verdict.message } : {}),
      };
    },
  };
}
