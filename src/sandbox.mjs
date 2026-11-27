import { realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute } from 'node:path';
import { BenchBreakdown } from './errors.mjs';

// Paths go inside SBPL string literals: refuse anything that could escape them.
function literal(path) {
  if (!isAbsolute(path) || /["\\\n\r]/.test(path)) throw new BenchBreakdown(`Ruta no válida para el sandbox: ${JSON.stringify(path)}`);
  return `"${path}"`;
}

// For the grader: no network, no writes, no child processes, and among HOME
// and the temporary folders only `workDir` is readable. `workDir` must be a real path
// (`/var` is a link to `/private/var`, and the sandbox matches real paths).
export function graderProfile(workDir) {
  return [
    '(version 1)',
    '(allow default)',
    '(deny network*)',
    '(deny process-fork)',
    `(deny file-read-data (subpath ${literal(realpathSync(homedir()))}) (subpath "/private/tmp") (subpath "/private/var/folders"))`,
    `(allow file-read-data (subpath ${literal(workDir)}))`,
    '(deny file-write*)',
    '(allow file-write* (literal "/dev/null"))',
    '',
  ].join('\n');
}
