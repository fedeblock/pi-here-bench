import { isAbsolute, join } from 'node:path';
import { BenchBreakdown } from './errors.mjs';
import { resolveJava } from './rhino.mjs';

// Paths go inside SBPL string literals: refuse anything that could escape them.
function literal(path) {
  if (!isAbsolute(path) || /["\\\n\r]/.test(path)) throw new BenchBreakdown(`Ruta no válida para el sandbox: ${JSON.stringify(path)}`);
  return `"${path}"`;
}

// AWT's windowing libraries: without them Desktop, the clipboard and any other
// GUI call fail at once, even if the solution turns headless mode off.
const GUI_LIBRARIES = ['libawt_lwawt.dylib', 'libosxapp.dylib', 'libosxui.dylib'];

// For the grader: everything is denied except what the JVM needs to run.
// `system.sb` (Apple's base for system processes) gives the system libraries,
// dyld, sysctl reads and the basic system services; on top of it only the java
// binary may be executed, and only its home and `workDir` may be read. No
// network, writes, child processes, signals to others, LaunchServices,
// Apple events or pasteboard. Paths must be real (`/var` links to `/private/var`).
export function graderProfile(workDir, java = resolveJava()) {
  return [
    '(version 1)',
    '(deny default)',
    '(import "system.sb")',
    `(allow process-exec (literal ${literal(java.bin)}))`,
    `(allow file-read* (subpath ${literal(java.home)}) (subpath ${literal(workDir)}))`,
    `(allow file-read-metadata (path-ancestors ${literal(java.home)}) (path-ancestors ${literal(workDir)}))`,
    `(deny file-read* ${GUI_LIBRARIES.map((name) => `(literal ${literal(join(java.home, 'lib', name))})`).join(' ')})`,
    '',
  ].join('\n');
}
