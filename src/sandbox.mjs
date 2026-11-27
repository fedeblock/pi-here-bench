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
const PROFILES_DIR = '/System/Library/Sandbox/Profiles';

// Every operation that `system.sb` and its imports may allow, reviewed by hand.
// Anything else (a new operation, or a wildcard such as default, file*,
// nvram* or user-preference*) stops the bench until it is reviewed.
const REVIEWED = {
  // Reads, with no effect outside the process.
  'file-read*': 'lectura', 'file-read-data': 'lectura', 'file-read-metadata': 'lectura', 'file-test-existence': 'lectura',
  'file-map-executable': 'mapear bibliotecas del sistema', 'sysctl-read': 'lectura',
  'ipc-posix-shm-read*': 'lectura de memoria compartida de notificaciones y cfprefs',
  'ipc-posix-shm-read-data': 'lectura de memoria compartida',
  'user-preference-read': 'solo dominios gráficos y de red, dentro de definiciones que no se invocan',
  // Kept knowingly.
  'mach-lookup': 'nombres globales fijos (logd, cfprefsd, opendirectoryd, trustd...); ninguno de LaunchServices, '
    + 'portapapeles ni eventos; los servicios XPC se niegan de vuelta',
  'mach-register': 'nombres locales del propio proceso; mueren con él',
  'mach-bootstrap': 'dentro de (unless *import-path*); no da acceso a ningún servicio por sí mismo',
  'syscall*': 'dentro de (unless *import-path*); archivos, red, servicios y procesos se comprueban aparte',
  'syscall-unix': 'llamadas concretas que necesitan dyld y libc', 'syscall-mig': 'dos rutinas de memoria virtual',
  'system-mac-syscall': 'consultas a las políticas Sandbox y vnguard', 'system-fcntl': 'fcntl concretos de dyld',
  'system-automount': 'exige binario de plataforma y restringido; java no lo es',
  'iokit-open-service': 'solo dentro de system-graphics, que no se invoca',
  'iokit-open-user-client': 'solo dentro de system-graphics, que no se invoca',
  'system-socket': 'solo dentro de system-network, que no se invoca',
  // Denied back by graderProfile.
  'file-write-data': 'negada', 'file-write-create': 'negada', 'file-write-unlink': 'negada', 'file-ioctl': 'negada',
  'sysctl-write': 'negada', 'system-fsctl': 'negada', 'network-outbound': 'negada (syslog, la única concedida)',
  'iokit-set-properties': 'negada, sin poder probarlo; además solo está en system-graphics, que no se invoca',
};

// Allowed operations and imports of an SBPL text. Comments and strings are
// skipped, so a `;` or a parenthesis inside a string or a comment is harmless.
export function allowedOperations(text) {
  const tokens = [];
  for (let k = 0; k < text.length;) {
    const c = text[k];
    if (c === ';') {
      while (k < text.length && text[k] !== '\n') k++;
    } else if (c === '"' || (c === '#' && text[k + 1] === '"')) {
      let end = text.indexOf('"', k) + 1;
      let value = '';
      for (; end < text.length && text[end] !== '"'; end++) value += text[end] === '\\' ? text[++end] : text[end];
      tokens.push({ string: value });
      k = end + 1;
    } else if (c === '(' || c === ')') {
      tokens.push(c);
      k++;
    } else if (/\s/.test(c)) {
      k++;
    } else {
      let end = k;
      while (end < text.length && !/[\s()";]/.test(text[end])) end++;
      tokens.push(text.slice(k, end));
      k = end;
    }
  }
  const operations = new Set();
  const imports = [];
  for (let k = 0; k < tokens.length - 1; k++) {
    if (tokens[k] !== '(') continue;
    if (tokens[k + 1] === 'allow') {
      for (let j = k + 2; typeof tokens[j] === 'string' && tokens[j] !== '(' && tokens[j] !== ')'; j++) operations.add(tokens[j]);
    } else if (tokens[k + 1] === 'import') {
      if (typeof tokens[k + 2] !== 'object') throw new BenchBreakdown('import sin nombre en un perfil base');
      imports.push(tokens[k + 2].string);
    }
  }
  return { operations: [...operations], imports };
}

const readBase = (name) => readFileSync(isAbsolute(name) ? name : join(PROFILES_DIR, name), 'utf8');

// Fails closed unless every operation that system.sb and its imports allow
// has been reviewed above.
export function checkSystemProfiles(read = readBase) {
  const pending = ['system.sb'];
  const seen = new Set();
  const unknown = new Set();
  while (pending.length) {
    const name = pending.pop();
    if (seen.has(name)) continue;
    seen.add(name);
    let text;
    try {
      text = read(name);
    } catch (error) {
      throw new BenchBreakdown(`No se puede leer el perfil base ${name}: ${error.message}`);
    }
    const { operations, imports } = allowedOperations(text);
    for (const op of operations) if (!Object.hasOwn(REVIEWED, op)) unknown.add(op);
    pending.push(...imports);
  }
  if (unknown.size) throw new BenchBreakdown(`system.sb concede operaciones sin revisar: ${[...unknown].join(', ')}`);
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
    '(deny system-fsctl (fsctl-command FSIOC_CAS_BSDFLAGS))',
    '(deny network-outbound (literal "/private/var/run/syslog"))',
    // Not granted by system.sb; denied by name anyway (link and clone checked to win over a write allow).
    '(deny file-link file-clone file-mknod file-revoke (prefix "/"))',
    // Compiles, but cannot be tried here without touching a display; its only
    // grant sits inside system-graphics, which is never invoked.
    '(deny iokit-set-properties (iokit-property-prefix ""))',
    '(allow file-write-data (literal "/dev/null"))',
    `(allow process-exec (literal ${literal(java.bin)}))`,
    `(allow file-read* (subpath ${literal(java.home)}) (subpath ${literal(workDir)}))`,
    `(allow file-read-metadata (path-ancestors ${literal(java.home)}) (path-ancestors ${literal(workDir)}))`,
    `(deny file-read* ${guiLibraries.map((path) => `(literal ${literal(path)})`).join(' ')})`,
    '',
  ].join('\n');
}
