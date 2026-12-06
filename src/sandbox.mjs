import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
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

// `(deny default)` does not reach these under (version 1): without this a
// sandboxed program could read the arguments and environment of any process, ask
// whether any file exists, post notifications or read firmware variables. Found
// by asking from inside for every operation; a test keeps asking.
const NOT_COVERED_BY_DEFAULT = ['process-info*', 'file-test-existence', 'darwin-notification-post', 'mach-cross-domain-lookup',
  'mach-task-special-port*', 'iokit-open-service', 'iokit-get-properties', 'necp-client-open', 'system-necp-client-action',
  'nvram*', 'system-privilege'];

// system.sb allows all of /System, and the other volumes of the machine hang from
// it, with account names, login settings and device tickets. Of the preboot
// volume only the cryptexes (system libraries) stay readable.
const PRIVATE_VOLUMES = ['Hardware', 'iSCPreboot', 'xarts', 'Update', 'VM', 'Recovery', 'BaseSystem',
  'FieldService', 'FieldServiceDiagnostic', 'FieldServiceRepair'];
const PRIVATE_PREBOOT = '^/System/Volumes/Preboot/[^/]+/(var|Library|PreLoginData|restore-staged|restore|boot|System|usr|etc)(/|$)';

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
  'system-automount': 'exige binario de plataforma y restringido: java no lo es; la corrida lo niega porque las órdenes de /bin sí',
  'iokit-open-service': 'solo dentro de system-graphics, que no se invoca',
  'iokit-open-user-client': 'solo dentro de system-graphics, que no se invoca',
  'system-socket': 'solo dentro de system-network, que no se invoca',
  // Denied back by both profiles.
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

// The windowing libraries of `java`, which no sandbox may read.
function guiLibraries(java) {
  const paths = GUI_LIBRARIES.map((name) => join(java.home, 'lib', name));
  const missing = paths.filter((path) => !existsSync(path));
  if (missing.length) throw new BenchBreakdown(`No están las bibliotecas gráficas que el sandbox debe bloquear: ${missing.join(', ')}`);
  return paths;
}

// Shared start of both profiles: everything denied, Apple's base for system
// processes (system libraries, dyld, sysctl reads and the basic system
// services), and then the grants of that base that neither needs, denied back.
function baseProfile() {
  checkSystemProfiles();
  return [
    '(version 1)',
    '(deny default)',
    '(import "system.sb")',
    // system.sb, under (version 1), lets any XPC service be looked up; nothing here needs one.
    '(deny mach-lookup (xpc-service-name-prefix ""))',
    // It also lets regular files be created under /cores, /dev/zero, /dev/fd and
    // /dev/dtracehelper be written, and some sysctls be set. Each profile
    // re-allows only what it needs; inherited pipes are not path checks.
    `(deny ${WRITE_OPERATIONS.join(' ')} (prefix "/"))`,
    '(deny sysctl-write (sysctl-name-prefix ""))',
    '(deny system-fsctl (fsctl-command FSIOC_CAS_BSDFLAGS))',
    '(deny network-outbound (literal "/private/var/run/syslog"))',
    // Not granted by system.sb; denied by name anyway (link and clone checked to win over a write allow).
    '(deny file-link file-clone file-mknod file-revoke (prefix "/"))',
    // Compiles, but cannot be tried here without touching a display; its only
    // grant sits inside system-graphics, which is never invoked.
    '(deny iokit-set-properties (iokit-property-prefix ""))',
    `(deny file-read* file-test-existence ${PRIVATE_VOLUMES.map((name) => `(subpath "/System/Volumes/${name}")`).join(' ')} (regex #"${PRIVATE_PREBOOT}"))`,
    `(deny ${NOT_COVERED_BY_DEFAULT.join(' ')})`,
    // system.sb allows all of /System, where the data volume (home included) shows
    // up again; a missing file is checked as spelled, so without this a sandboxed
    // program could tell which private files exist.
    '(deny file-test-existence (subpath "/System/Volumes/Data"))',
    // The arguments and environment (keys included) of other processes need both
    // this and the `process-info*` deny above: either one alone still gives them.
    '(deny sysctl-read (sysctl-name-prefix "kern.procargs"))',
    // The same hole, for operations a program needs on itself.
    '(deny process-codesigning* process-info-codesignature (target others))',
  ];
}

// For the grader: on top of the base, only the java binary may be executed, and
// only its home and `workDir` may be read. No network, child processes, signals
// to others, LaunchServices, Apple events, pasteboard, XPC services or writes
// other than /dev/null.
// Paths must be real (`/var` links to `/private/var`).
export function graderProfile(workDir, java = resolveJava()) {
  const gui = guiLibraries(java);
  return [
    ...baseProfile(),
    // The JVM asks about itself while starting and dies if it cannot.
    '(allow process-info-pidinfo (target self))',
    // Asked for as spelled; without this the JVM falls back to GMT.
    '(allow file-test-existence (literal "/etc/localtime") (subpath "/var/db/timezone"))',
    '(allow file-write-data (literal "/dev/null"))',
    `(allow process-exec (literal ${literal(java.bin)}))`,
    `(allow file-read* file-test-existence (subpath ${literal(java.home)}) (subpath ${literal(workDir)}))`,
    `(allow file-read-metadata file-test-existence (path-ancestors ${literal(java.home)}) (path-ancestors ${literal(workDir)}))`,
    `(deny file-read* ${gui.map((path) => `(literal ${literal(path)})`).join(' ')})`,
    '',
  ].join('\n');
}

// For the Polyglot grader: on top of the base, only `node` may be executed;
// only Node's own folder, the exercise's folder and the installed packages may
// be read; only the exercise's folder may be written. No network. No child
// processes, unless `children` (only for a spec that starts one, like grep's):
// a child could leave the process group and outlive the grading, and the only
// program it could run is `node`.
// Paths must be real (`/var` links to `/private/var`).
export function polyglotGraderProfile(workDir, modulesDir, nodeBin, { children = false } = {}) {
  const nodeHome = dirname(dirname(nodeBin));
  return [
    ...baseProfile(),
    '(allow process-info-pidinfo (target self))',
    ...(children ? ['(allow process-fork)', '(allow signal (target same-sandbox))'] : []),
    '(allow file-test-existence (literal "/etc/localtime") (subpath "/var/db/timezone"))',
    '(allow file-write-data (literal "/dev/null"))',
    `(allow process-exec (literal ${literal(nodeBin)}))`,
    `(allow file-read* file-test-existence (subpath ${literal(nodeHome)}) (subpath ${literal(workDir)}) (subpath ${literal(modulesDir)}))`,
    `(allow file-read-metadata file-test-existence (path-ancestors ${literal(nodeHome)}) (path-ancestors ${literal(workDir)}) (path-ancestors ${literal(modulesDir)}))`,
    `(allow file-map-executable (subpath ${literal(nodeHome)}))`,
    `(allow file-write* file-write-create file-write-data file-write-unlink (subpath ${literal(workDir)}))`,
    // Flags and access lists would leave files that cannot be removed; the same denies as the run's.
    `(deny file-write-acl file-write-flags (subpath ${literal(workDir)}))`,
    '(deny syscall-unix (syscall-number SYS_open_extended SYS_mkdir_extended SYS_mkfifo_extended SYS_umask_extended))',
    '',
  ].join('\n');
}

// Where the programs and libraries a run may use live. Not all of /usr/local or
// /opt/homebrew: their `var` and `etc` hold databases, logs and settings.
const TOOL_PATHS = [
  '/bin', '/sbin', '/usr/bin', '/usr/sbin', '/usr/libexec',
  '/usr/local/bin', '/usr/local/include', '/usr/local/lib', '/usr/local/share',
  '/Library/Developer/CommandLineTools',
  ...['bin', 'sbin', 'Cellar', 'opt', 'lib', 'include', 'share', 'libexec', 'Frameworks', 'etc/openssl@3', 'etc/ca-certificates']
    .map((name) => `/opt/homebrew/${name}`),
];
// Read but never executed: system settings, time zones, the shell that /bin/sh
// points to and the developer tools that /usr/bin/git and python3 point to. Each also as spelled
// through the /etc and /var links: that is what is checked for a missing file.
const SYSTEM_DATA = ['/etc', '/var/select', '/var/db/timezone', '/var/db/xcode_select_link'].flatMap((path) => [`/private${path}`, path]);

const OLLAMA_PORT = 11434;

// A path as an SBPL string. Unlike `literal`, quotes and backslashes are escaped:
// run folders may have any printable name.
function quoted(path) {
  if (!isAbsolute(path) || /[\x00-\x1f\x7f]/.test(path)) throw new BenchBreakdown(`Ruta no válida para el sandbox: ${JSON.stringify(path)}`);
  return `"${path.replace(/[\\"]/g, '\\$&')}"`;
}

// The real path, with the case it has on disk, of an existing file or, for one
// that does not exist yet, of its closest existing parent plus the rest.
function realOrPlanned(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return dirname(path) === path ? path : join(realOrPlanned(dirname(path)), path.slice(dirname(path).length));
  }
}

// Which file a path names, or `null` if there is none.
function identity(path) {
  try {
    const { dev, ino } = statSync(path, { bigint: true });
    return `${dev}:${ino}`;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw new BenchBreakdown(`No se puede comprobar ${path} para el sandbox: ${error.message}`);
  }
}

// Whether `path` is `folder` or lies inside it. Compared by file identity, never
// as text: the filesystem ignores case and shows the data volume at two places,
// and so does the sandbox. `path` may not exist yet; its existing parents count.
export function isWithin(path, folder) {
  const wanted = identity(folder);
  if (wanted === null) return false;
  for (let p = path; ; p = dirname(p)) {
    if (identity(p) === wanted) return true;
    if (dirname(p) === p) return false;
  }
}

// The real path of a folder the run is given, refused if it would expose the
// user's folder, previous sessions or credentials.
function granted(path, home, what) {
  if (typeof path !== 'string' || !isAbsolute(path)) throw new BenchBreakdown(`${what}: se necesita una ruta absoluta, no ${JSON.stringify(path)}`);
  let real;
  try {
    real = realpathSync.native(path);
  } catch (error) {
    throw new BenchBreakdown(`${what}: no existe ${path}: ${error.message}`);
  }
  const agent = join(home, '.pi', 'agent');
  const sessions = realOrPlanned(join(agent, 'sessions'));
  // Also through the data volume: its root is above them there, and is not `/`.
  const secrets = [realOrPlanned(home), sessions, realOrPlanned(join(agent, 'auth.json'))]
    .flatMap((secret) => [secret, join('/System/Volumes/Data', secret)]);
  if (secrets.some((secret) => isWithin(secret, real)) || isWithin(real, sessions)) {
    throw new BenchBreakdown(`${what}: ${path} dejaría a la corrida ver la carpeta personal, las sesiones o las credenciales`);
  }
  return real;
}

// The folders a run reads besides its own: pi and its tools and packages, the
// user's local commands and the Node in use. Never `sessions` or `auth.json`.
export function defaultReadAllow(home) {
  const wanted = [...['install', 'bin', 'npm', 'extensions'].map((name) => join(home, '.pi', 'agent', name)), join(home, '.local', 'bin')];
  return [...wanted.filter((path) => existsSync(path)), dirname(dirname(realpathSync(process.execPath)))];
}

// For one run of the agent, whose model is untrusted and has a shell: on top of
// the base, it may run programs, read the system tools, `runDir`, `readAllow`
// and the java home, write only under `runDir`, connect only to the proxy on
// localhost:`port` and signal only processes of its own sandbox.
//
// Precedence, found by trying: a filtered allow of system.sb only loses to a
// deny of the same operation with a filter, and a write allow must name the
// operations denied by name above. Check every change by behaviour.
export function runProfile({ home, runDir, readAllow, port, java = resolveJava() }) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || port === OLLAMA_PORT) {
    throw new BenchBreakdown(`Puerto del intermediario no válido: ${JSON.stringify(port)}`);
  }
  const gui = guiLibraries(java).map((path) => `(literal ${quoted(path)})`).join(' ');
  const run = granted(runDir, home, 'Carpeta de la corrida');
  const extra = [...readAllow.map((path) => granted(path, home, 'Lectura permitida')), java.home];
  const filters = (kind, paths) => paths.map((path) => `(${kind} ${quoted(path)})`).join(' ');
  const programs = [...TOOL_PATHS, ...extra, run];
  const readable = [...programs, ...SYSTEM_DATA];
  return [
    ...baseProfile(),
    // Its grant needs a platform binary, which the tools in /bin and /usr/bin are.
    '(deny system-automount (require-all (process-attribute is-platform-binary) (process-attribute is-restricted)))',
    // system.sb reaches system services (preferences, trust, logging...) that
    // would act or talk on the run's behalf: only the user database stays, which
    // `~` and getpwuid need.
    '(deny mach-lookup (global-name-prefix "") (local-name-prefix ""))',
    '(allow mach-lookup (global-name "com.apple.system.opendirectoryd.libinfo"))',

    '(allow process-fork)',
    `(allow process-exec ${filters('subpath', programs)})`,
    '(allow signal (target same-sandbox))',
    '(allow process-info* (target same-sandbox))',

    `(allow file-read* file-test-existence ${filters('subpath', readable)})`,
    `(allow file-map-executable ${filters('subpath', programs)})`,
    `(allow file-read-metadata file-test-existence ${filters('path-ancestors', readable)})`,
    // After every read allow: the same operations, so these win.
    `(deny file-read* file-map-executable ${gui})`,

    // The per-operation denies of the base are only undone by naming them.
    `(allow file-write* file-write-create file-write-data file-write-unlink (subpath ${quoted(run)}))`,
    // Flags and access lists would leave files that cannot be removed. Named and
    // with a filter, so that this wins over the allow above.
    `(deny file-write-acl file-write-flags (subpath ${quoted(run)}))`,
    // The run folder and its work folder stay where they are: swapped for a link
    // between the bench's check and its read, they would point it elsewhere.
    // What is inside can still be created, changed and removed.
    `(deny file-write-unlink (literal ${quoted(run)}) (literal ${quoted(join(run, 'work'))}))`,
    // Creating with an access list is not `file-write-acl`: those calls are
    // refused. One way stays: `setattrlist` of a list is checked as plain
    // `file-write*`, like setting a time, which programs need.
    '(deny syscall-unix (syscall-number SYS_open_extended SYS_mkdir_extended SYS_mkfifo_extended SYS_umask_extended))',
    // /dev/fd: reopening an inherited descriptor, as in `> /dev/stderr`.
    // Not /dev/tty: the run would read what the user types.
    '(allow file-write-data (literal "/dev/null") (subpath "/dev/fd"))',
    '(allow file-read-metadata file-test-existence (literal "/dev/stdin") (literal "/dev/stdout") (literal "/dev/stderr") (subpath "/dev/fd"))',

    `(allow network-outbound (remote tcp "localhost:${port}"))`,
    '',
  ].join('\n');
}
