// Checks the Polyglot grader against the suite as imported: the reference
// solution of every exercise must pass and its untouched stub must not.
//   node scripts/calibrate-polyglot.mjs [data/suites/polyglot-js]
import { join, resolve } from 'node:path';
import { loadPolyglotTask } from '../src/polyglot/import.mjs';
import { grade } from '../src/polyglot/grade.mjs';
import { SUITES } from '../src/suites.mjs';

const suiteDir = resolve(process.argv[2] ?? 'data/suites/polyglot-js');
let bad = 0;
for (const id of SUITES['polyglot-js'].defaultTasks) {
  const task = loadPolyglotTask(suiteDir, id);
  const started = Date.now();
  const proof = await grade(join(suiteDir, 'tasks', id, 'hidden', 'proof.ci.js'), task, { suiteDir });
  const stub = await grade(join(suiteDir, 'tasks', id, 'files', task.solutionFile), task, { suiteDir });
  const ok = proof.pass && !stub.pass;
  if (!ok) bad++;
  console.log(`${ok ? 'ok  ' : 'MAL '} ${id.padEnd(26)} referencia ${proof.pass ? 'pasa' : `NO pasa (${proof.testsPassed}/${proof.testsTotal} ${proof.reason ?? ''})`}; `
    + `esqueleto ${stub.pass ? 'PASA' : 'no pasa'} (${proof.testsTotal} tests, ${((Date.now() - started) / 1000).toFixed(1)} s)`);
}
console.log(bad ? `${bad} ejercicios incumplen` : 'Calibración correcta');
process.exit(bad ? 1 : 0);
