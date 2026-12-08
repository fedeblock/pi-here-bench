// Runs inside the grader sandbox, copied next to the task: loads the author's
// check.mjs, calls it with the answer and prints the verdict on one line that
// carries a nonce the script never saw. Arguments: <task dir> <answer file>.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const nonce = process.env.PHB_NONCE;
delete process.env.PHB_NONCE;
const [taskDir, answerPath] = process.argv.slice(2);
try {
  const { check } = await import(pathToFileURL(join(taskDir, 'check.mjs')).href);
  const verdict = await check({ answer: readFileSync(answerPath, 'utf8'), taskDir });
  process.stdout.write(`\n__PHB_${nonce}__${JSON.stringify(verdict)}\n`, () => process.exit(0));
} catch {
  process.exit(1);
}
