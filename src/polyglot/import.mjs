import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { BenchBreakdown } from '../errors.mjs';
import { COMMIT, TASKS } from './tasks.mjs';

const SUITE_ID = 'polyglot-js';
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HEADERS = { 'User-Agent': 'generic-client' };
// Never given: documents (they go in the prompt), the reference and its metadata, lint and licence files.
const NOT_GIVEN = new Set(['.docs', '.meta', '.eslintrc', '.npmrc', 'LICENSE']);

function check(condition, message) {
  if (!condition) throw new BenchBreakdown(message);
}

const readText = (path) => readFileSync(path, 'utf8');
const optional = (path) => (existsSync(path) ? readText(path) : null);
const put = (path, content) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
};

/** The hash of an imported suite as the importer made it: not `suite.json`, not what npm installed. */
export function hashPolyglot(dir) {
  const hash = createHash('sha256');
  const files = [];
  const visit = (folder, prefix) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (path === 'suite.json' || path === 'deps/node_modules' || path === 'deps/package-lock.json' || entry.name === '.DS_Store') continue;
      if (entry.isDirectory()) visit(join(folder, entry.name), path);
      else files.push([path, readFileSync(join(folder, entry.name))]);
    }
  };
  visit(dir, '');
  for (const [path, content] of files.sort(([a], [b]) => (a < b ? -1 : 1))) {
    hash.update(`${path}\0${content.length}\0`).update(content);
  }
  return hash.digest('hex');
}

async function download(url, fetchFn) {
  let response;
  try {
    response = await fetchFn(url, { headers: HEADERS });
  } catch (error) {
    throw new BenchBreakdown(`No se pudo descargar ${url}: ${error.message}`);
  }
  check(response.ok, `No se pudo descargar ${url}: HTTP ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

// Relative paths of what the model starts with: the files of the exercise except `NOT_GIVEN` and the spec.
function exerciseFiles(root, [solutionFile, specFile]) {
  const found = [];
  const visit = (folder, prefix) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (!prefix && (NOT_GIVEN.has(entry.name) || entry.name === specFile || entry.name === '.DS_Store')) continue;
      if (entry.isDirectory()) visit(join(folder, entry.name), path);
      else found.push(path);
    }
  };
  visit(root, '');
  check(found.includes(solutionFile) && found.includes('package.json') && found.includes('babel.config.js'),
    `${root}: faltan el esqueleto o la configuración del paquete`);
  return found;
}

// One exercise: what the model gets, and what stays hidden.
function importExercise(practice, slug, into) {
  const from = join(practice, slug);
  check(existsSync(from), `Falta el ejercicio ${slug} en el repositorio`);
  const { files } = JSON.parse(readText(join(from, '.meta', 'config.json')));
  const one = (list, what) => {
    check(Array.isArray(list) && list.length === 1 && typeof list[0] === 'string', `${slug}: debe tener exactamente un archivo de ${what}`);
    return list[0];
  };
  const solutionFile = one(files?.solution, 'solución');
  const specFile = one(files?.test, 'test');
  const example = one(files?.example, 'ejemplo');
  const instructions = ['introduction.md', 'instructions.md', 'instructions.append.md']
    .map((name) => optional(join(from, '.docs', name)))
    .filter((text) => text !== null)
    .map((text) => text.trim())
    .join('\n\n');
  check(instructions.length > 0, `${slug}: no tiene instrucciones`);

  const out = join(into, 'tasks', slug);
  put(join(out, 'task.json'), `${JSON.stringify({ id: slug, name: slug, instructions, solutionFile, specFile }, null, 2)}\n`);
  // The stub, the package setup and any fixture the exercise brings (grep's `data/`).
  mkdirSync(join(out, 'files'), { recursive: true });
  for (const path of exerciseFiles(from, [solutionFile, specFile])) {
    mkdirSync(dirname(join(out, 'files', path)), { recursive: true });
    copyFileSync(join(from, path), join(out, 'files', path));
  }
  mkdirSync(join(out, 'hidden'), { recursive: true });
  copyFileSync(join(from, specFile), join(out, 'hidden', specFile));
  copyFileSync(join(from, example), join(out, 'hidden', 'proof.ci.js'));
  const { devDependencies = {}, dependencies = {} } = JSON.parse(readText(join(from, 'package.json')));
  return { devDependencies, dependencies };
}

const sameDeps = (a, b) => JSON.stringify([a.devDependencies, a.dependencies]) === JSON.stringify([b.devDependencies, b.dependencies]);

function npmInstall(dir) {
  const result = spawnSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: dir, encoding: 'utf8' });
  check(result.status === 0, `npm install falló: ${(result.stderr ?? '').trim().split('\n').slice(-3).join(' | ')}`);
}

function swap(staging, dest) {
  const previous = `${staging}.old`;
  const replacing = existsSync(dest);
  if (replacing) renameSync(dest, previous);
  try {
    renameSync(staging, dest);
  } catch (error) {
    if (replacing) renameSync(previous, dest);
    throw error;
  }
  rmSync(previous, { recursive: true, force: true });
}

export async function importPolyglot({ dest, fetchFn = fetch, install = npmInstall, tasks = TASKS, commit = COMMIT }) {
  const target = resolve(dest);
  // Importing replaces the whole folder, so never take one that holds something else.
  check(!existsSync(target) || existsSync(join(target, 'suite.json')) || readdirSync(target).length === 0,
    `${target} ya existe y no es una suite importada: no se toca`);
  tasks.forEach((slug) => check(SLUG.test(slug), `Ejercicio no válido: ${JSON.stringify(slug)}`));

  const work = mkdtempSync(join(tmpdir(), 'phb-polyglot-'));
  mkdirSync(dirname(target), { recursive: true });
  const staging = mkdtempSync(`${target}.partial-`);
  try {
    const url = `https://codeload.github.com/Aider-AI/polyglot-benchmark/tar.gz/${commit}`;
    writeFileSync(join(work, 'p.tgz'), await download(url, fetchFn));
    execFileSync('tar', ['-xzf', join(work, 'p.tgz'), '-C', work, '--strip-components=1', '--include', '*/javascript/*']);
    const practice = join(work, 'javascript', 'exercises', 'practice');
    check(existsSync(practice), `El repositorio no trae javascript/exercises/practice (commit ${commit})`);

    const found = tasks.map((slug) => [slug, importExercise(practice, slug, staging)]);
    const [, deps] = found[0];
    for (const [slug, other] of found) check(sameDeps(deps, other), `${slug}: sus dependencias difieren de las de ${found[0][0]}`);
    put(join(staging, 'deps', 'package.json'), `${JSON.stringify({ name: 'polyglot-deps', private: true, ...deps }, null, 2)}\n`);

    // The hash is taken before npm installs: it covers what the bench keeps, not what npm brings.
    const hash = hashPolyglot(staging);
    install(join(staging, 'deps'));
    const jestPackage = optional(join(staging, 'deps', 'node_modules', 'jest', 'package.json'));
    const suite = { id: SUITE_ID, hash, commit, importedAt: new Date().toISOString(), jest: jestPackage ? JSON.parse(jestPackage).version : null };
    put(join(staging, 'suite.json'), `${JSON.stringify(suite, null, 2)}\n`);
    swap(staging, target);
    return { hash, tasks: tasks.length };
  } finally {
    rmSync(staging, { recursive: true, force: true });
    rmSync(work, { recursive: true, force: true });
  }
}

export function loadPolyglotTask(suiteDir, id, allowed = TASKS) {
  check(typeof id === 'string' && SLUG.test(id) && allowed.includes(id), `Identificador de tarea no válido: ${JSON.stringify(id)}`);
  const file = join(suiteDir, 'tasks', id, 'task.json');
  check(existsSync(file), `No existe la tarea ${id} en ${suiteDir}`);
  return JSON.parse(readText(file));
}
