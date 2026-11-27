import { existsSync, readFileSync } from 'node:fs';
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
// A deny of a path that does not exist would do nothing, so a missing one
// (another Java layout) stops the bench instead.
const GUI_LIBRARIES = ['libawt_lwawt.dylib', 'libosxapp.dylib', 'libosxui.dylib'];

// Write-type operations that Apple's base profiles grant. A filtered allow
// there wins over an unfiltered deny here, even if the deny comes later, so
// each one is denied by name with a filter that matches everything.
const WRITE_OPERATIONS = ['file-write*', 'file-write-create', 'file-write-data', 'file-write-unlink', 'file-ioctl'];
const SYSTEM_PROFILES = ['system.sb', 'dyld-support.sb'].map((name) => `/System/Library/Sandbox/Profiles/${name}`);
const WRITE_LIKE = /write|ioctl|set-properties/;

// Operations named in the `allow` forms of an SBPL text.
export function allowedOperations(text) {
  const operations = new Set();
  for (const match of text.replace(/;[^\n]*/g, '').matchAll(/\(allow\s+([^()]*)/g)) {
    for (const name of match[1].split(/\s+/)) if (name) operations.add(name);
  }
  return operations;
}

// Fails closed if this macOS's base profiles grant a write-type operation
// that the grader profile does not deny.
export function checkSystemProfiles(texts = SYSTEM_PROFILES.map((path) => readFileSync(path, 'utf8'))) {
  const covered = new Set([...WRITE_OPERATIONS, 'sysctl-write', 'iokit-set-properties']);
  const unknown = [...new Set(texts.flatMap((text) => [...allowedOperations(text)]))]
    .filter((name) => WRITE_LIKE.test(name) && !covered.has(name));
  if (unknown.length) throw new BenchBreakdown(`system.sb concede escrituras que el sandbox no bloquea: ${unknown.join(', ')}`);
}

// For the grader: everything is denied except what the JVM needs to run.
// `system.sb` (Apple's base for system processes) gives the system libraries,
// dyld, sysctl reads and the basic system services; on top of it only the java
// binary may be executed, and only its home and `workDir` may be read. No
// network, child processes, signals to others, LaunchServices, Apple events,
// pasteboard, XPC services or writes other than /dev/null.
// Paths must be real (`/var` links to `/private/var`).
export function graderProfile(workDir, java = resolveJava()) {
  const guiLibraries = GUI_LIBRARIES.map((name) => join(java.home, 'lib', name));
  const missing = guiLibraries.filter((path) => !existsSync(path));
  if (missing.length) throw new BenchBreakdown(`No están las bibliotecas gráficas que el sandbox debe bloquear: ${missing.join(', ')}`);
  checkSystemProfiles();
  return [
    '(version 1)',
    '(deny default)',
    '(import "system.sb")',
    // system.sb, under (version 1), lets any XPC service be looked up; the JVM needs none.
    '(deny mach-lookup (xpc-service-name-prefix ""))',
    // It also lets regular files be created under /cores, /dev/zero, /dev/fd and
    // /dev/dtracehelper be written, and some sysctls be set. Only /dev/null
    // stays; the JVM writes its output to inherited pipes, which are not path checks.
    `(deny ${WRITE_OPERATIONS.join(' ')} (prefix "/"))`,
    '(deny sysctl-write (sysctl-name-prefix ""))',
    '(deny iokit-set-properties)',
    '(allow file-write-data (literal "/dev/null"))',
    `(allow process-exec (literal ${literal(java.bin)}))`,
    `(allow file-read* (subpath ${literal(java.home)}) (subpath ${literal(workDir)}))`,
    `(allow file-read-metadata (path-ancestors ${literal(java.home)}) (path-ancestors ${literal(workDir)}))`,
    `(deny file-read* ${guiLibraries.map((path) => `(literal ${literal(path)})`).join(' ')})`,
    '',
  ].join('\n');
}
