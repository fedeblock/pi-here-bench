import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { BenchBreakdown } from './errors.mjs';

// Calibrated in docs/calibracion-rhino.md.
export const RHINO = {
  '1.7R4': { sha256: 'eb4cbd05a48ee4448825da229e94115e68adc6c5638d29022914e1178c60a6c4', opt: -1, version: 170 },
  '1.7.7': { sha256: '73b8d6bbbd1a6a3a87ea0eea301996deac83f8d40b404518a10afd4d320b5b31', opt: 9, version: 200 },
};

const HEADERS = { 'User-Agent': 'generic-client' };

function spec(version) {
  if (!Object.hasOwn(RHINO, version)) throw new BenchBreakdown(`Versión de Rhino desconocida: ${JSON.stringify(version)}`);
  return RHINO[version];
}

export const jarName = (version) => `rhino-${version}.jar`;
const sha256 = (buffer) => createHash('sha256').update(buffer).digest('hex');

// Reads the jar of `version` from `dir` and checks it against the pinned hash.
export const verifiedJar = (dir, version) => checkedJar(join(dir, jarName(version)), version);

function checkedJar(path, version) {
  let content;
  try {
    content = readFileSync(path);
  } catch (error) {
    throw new BenchBreakdown(`Falta el jar de Rhino ${version} en ${path}: ${error.message}`);
  }
  if (sha256(content) !== spec(version).sha256) throw new BenchBreakdown(`El jar ${path} no coincide con su SHA-256`);
  return content;
}

// Downloads the missing or altered jars; nothing is written unless the hash matches.
export async function fetchJars(dir, { fetchFn = fetch } = {}) {
  mkdirSync(dir, { recursive: true });
  for (const [version, { sha256: expected }] of Object.entries(RHINO)) {
    const path = join(dir, jarName(version));
    if (existsSync(path) && sha256(readFileSync(path)) === expected) continue;
    const url = `https://repo1.maven.org/maven2/org/mozilla/rhino/${version}/rhino-${version}.jar`;
    let body;
    try {
      const response = await fetchFn(url, { headers: HEADERS });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      body = Buffer.from(await response.arrayBuffer());
    } catch (error) {
      throw new BenchBreakdown(`No se pudo descargar ${url}: ${error.message}`);
    }
    if (sha256(body) !== expected) throw new BenchBreakdown(`${url} no coincide con su SHA-256`);
    // Several processes may download at once: each writes its own temporary file.
    const partial = `${path}.${process.pid}.${randomUUID()}.partial`;
    try {
      writeFileSync(partial, body);
      renameSync(partial, path);
    } finally {
      rmSync(partial, { force: true });
    }
  }
}

export function rhinoArgv(version, jarPath, { opt = spec(version).opt } = {}) {
  return ['java', '-Xss64m', '-XX:-UsePerfData', '-Djava.util.Arrays.useLegacyMergeSort=true', '-Djava.awt.headless=true', '-cp', jarPath,
    'org.mozilla.javascript.tools.shell.Main', '-opt', String(opt), '-version', String(spec(version).version)];
}

const STUB = '/usr/bin/java';
const resolved = new Map();

// The real java binary and its home, so a sandbox can allow exactly those.
// `/usr/bin/java` is only a stub that execs the JDK chosen by java_home.
export function resolveJava(javaPath = 'java') {
  if (resolved.has(javaPath)) return resolved.get(javaPath);
  let bin;
  if (javaPath === 'java' || javaPath === STUB) {
    const r = spawnSync('/usr/libexec/java_home', [], { encoding: 'utf8' });
    const home = r.status === 0 ? r.stdout.trim() : '';
    if (!home) throw new BenchBreakdown(`No se encuentra Java: /usr/libexec/java_home falló (${(r.stderr || r.error?.message || '').trim()})`);
    bin = join(home, 'bin', 'java');
  } else {
    bin = javaPath;
  }
  let real;
  try {
    real = realpathSync(bin);
  } catch (error) {
    throw new BenchBreakdown(`No se encuentra Java en ${bin}: ${error.message}`);
  }
  const java = { bin: real, home: dirname(dirname(real)) };
  resolved.set(javaPath, java);
  return java;
}

const shellQuoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

// Puts a `rhino` command in `binDir`: a verified copy of the jar and a script
// that runs it as the grader does, with the real java and not the stub.
export function writeRhinoShim(binDir, version, jarPath, { javaPath = 'java' } = {}) {
  spec(version);
  const content = checkedJar(jarPath, version);
  const dir = resolve(binDir);
  const jar = join(dir, jarName(version));
  const argv = [resolveJava(javaPath).bin, ...rhinoArgv(version, jar).slice(1)];
  mkdirSync(dir, { recursive: true });
  writeFileSync(jar, content);
  const shim = join(dir, 'rhino');
  writeFileSync(shim, `#!/bin/sh\nexec ${argv.map(shellQuoted).join(' ')} "$@"\n`);
  chmodSync(shim, 0o755);
  return shim;
}
