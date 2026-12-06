import { cpSync, realpathSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';

const modulesOf = (suiteDir) => realpathSync(join(suiteDir, 'deps', 'node_modules'));

/** What the model starts with: the stub, the package setup, fixtures, and the shared packages (a link: read-only to it). */
export function prepareWork(workDir, task, suiteDir) {
  cpSync(join(suiteDir, 'tasks', task.id, 'files'), workDir, { recursive: true });
  symlinkSync(modulesOf(suiteDir), join(workDir, 'node_modules'));
}

/** The one folder outside the run it may read. The hidden specs and the references are not in it. */
export const readAllow = (suiteDir) => [modulesOf(suiteDir)];
