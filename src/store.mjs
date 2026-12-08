// The results of one experiment on disk. A run counts once its folder has its
// final name; a folder half written never does.
//
//   <resultsDir>/<name>/
//     manifest.json                {fingerprint, manifest}
//     PAUSE                        asks a running experiment to stop after its run
//     bench.log                    what the runner said, with times
//     runs/<suite>/<task>/r<rep>/<arm>/
//       record.json                the RunRecord
//       session.jsonl              pi's whole session
//       snapshots/<atMs>[-k].js    every copy of solution.js
//       grading.json               the grade of each copy graded
//
// A run is written in `<arm>.partial/` and renamed: a cut before the rename
// leaves it pending, and the leftover is removed at the next open.
import {
  closeSync, constants, copyFileSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync,
  renameSync, rmSync, writeSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { BenchBreakdown, ManifestMismatch } from './errors.mjs';
import { safeSegment } from './matrix.mjs';
import { identifying } from './preflight.mjs';

const PARTIAL = '.partial';
const KEY_DEPTH = 4; // suite, task, repetition, arm
const SHOWN_FIELDS = 20;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function syncPath(path) {
  const fd = openSync(path, constants.O_RDONLY);
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function writeDurable(path, text) {
  const fd = openSync(path, 'wx', 0o600);
  try {
    writeSync(fd, text);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

// Written aside and renamed over: never half a file.
function replaceDurable(path, text) {
  const aside = `${path}.tmp`;
  rmSync(aside, { force: true });
  writeDurable(aside, text);
  renameSync(aside, path);
  syncPath(dirname(path));
}

// The folders of a key, each one checked.
function keyParts(key) {
  const parts = typeof key === 'string' ? key.split('/') : [];
  if (parts.length !== KEY_DEPTH || !/^r[1-9]\d*$/.test(parts[2])) {
    throw new BenchBreakdown(`Clave de ejecución no válida: ${JSON.stringify(key)}`, { fatal: true });
  }
  try {
    return parts.map((part) => safeSegment(part, 'La parte de la clave'));
  } catch (error) {
    throw new BenchBreakdown(error.message, { fatal: true });
  }
}

// Copies the regular files and folders of `from` into `to` (new), each synced.
function copyTree(from, to) {
  mkdirSync(to);
  for (const name of readdirSync(from)) {
    const source = join(from, name);
    const target = join(to, name);
    const stat = lstatSync(source);
    if (stat.isDirectory()) copyTree(source, target);
    else if (stat.isFile()) {
      copyFileSync(source, target, constants.COPYFILE_EXCL);
      syncPath(target);
    } else throw new BenchBreakdown(`${source} no es un archivo normal ni una carpeta: no se guarda`);
  }
  syncPath(to);
}

// Leaf paths and values, to name what differs.
function flatten(value, path = '', into = new Map()) {
  if (Array.isArray(value)) value.forEach((item, k) => flatten(item, `${path}[${k}]`, into));
  else if (isObject(value) && Object.keys(value).length) {
    for (const key of Object.keys(value)) flatten(value[key], path ? `${path}.${key}` : key, into);
  } else into.set(path, JSON.stringify(value));
  return into;
}

function differences(before, now) {
  const [a, b] = [flatten(identifying(before)), flatten(identifying(now))];
  return [...new Set([...a.keys(), ...b.keys()])].filter((path) => a.get(path) !== b.get(path)).sort();
}

function readJson(path) {
  let value;
  try {
    value = JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new BenchBreakdown(`No se puede leer ${path} (${error.code ?? error.message}): revísalo a mano, el banco no lo toca`, { fatal: true });
  }
  if (!isObject(value)) throw new BenchBreakdown(`${path} no contiene un objeto: revísalo a mano`, { fatal: true });
  return value;
}

function openManifest(dir, name, manifest, print) {
  const path = join(dir, 'manifest.json');
  if (!existsSync(path)) {
    // Nothing would say what the saved runs were made with.
    if (scan(join(dir, 'runs')).done.length) {
      throw new BenchBreakdown(`Falta ${path} y ya hay ejecuciones guardadas en runs/: no se adoptan con un manifiesto nuevo. `
        + 'Restáuralo, o dale otro nombre al experimento', { fatal: true });
    }
    replaceDurable(path, `${JSON.stringify({ fingerprint: print, manifest }, null, 2)}\n`);
    return;
  }
  const saved = readJson(path);
  if (saved.fingerprint === print) return;
  const fields = differences(saved.manifest, manifest);
  const shown = fields.length ? fields.slice(0, SHOWN_FIELDS).join(', ') + (fields.length > SHOWN_FIELDS ? ', …' : '') : 'el hash';
  throw new ManifestMismatch(`Los resultados de \`${name}\` son de otro manifiesto y no se mezclan (distinto: ${shown}). `
    + 'Para una versión nueva del experimento, dale otro nombre (por ejemplo `' + `${name}-2` + '`)', fields.length ? fields : ['fingerprint']);
}

// Final run folders (`done`) and leftovers of runs cut short (`partial`).
function scan(runsDir) {
  const done = [];
  const partial = [];
  const visit = (folder, depth, parts) => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (!lstatSync(path).isDirectory()) continue;
      if (name.endsWith(PARTIAL)) partial.push(path);
      else if (depth === KEY_DEPTH) done.push({ key: [...parts, name].join('/'), path });
      else visit(path, depth + 1, [...parts, name]);
    }
  };
  if (existsSync(runsDir)) visit(runsDir, 1, []);
  return { done, partial };
}

/**
 * Opens (or starts) the results of experiment `name` under `resultsDir`.
 * Throws ManifestMismatch if they were made under another manifest.
 * `beforeRename` exists for the tests.
 */
export function openStore(resultsDir, name, manifest, fingerprint, { beforeRename = () => {} } = {}) {
  try {
    safeSegment(name, 'El experimento');
  } catch (error) {
    throw new BenchBreakdown(error.message, { fatal: true });
  }
  const dir = join(resultsDir, name);
  const runsDir = join(dir, 'runs');
  mkdirSync(runsDir, { recursive: true });
  openManifest(dir, name, manifest, fingerprint);

  const found = scan(runsDir);
  for (const path of found.partial) rmSync(path, { recursive: true, force: true });
  const records = new Map();
  for (const { key, path } of found.done) {
    const value = readJson(join(path, 'record.json'));
    if (value.key !== key) throw new BenchBreakdown(`${join(path, 'record.json')} dice ser ${JSON.stringify(value.key)}: revísalo a mano`, { fatal: true });
    records.set(key, value);
  }
  const done = new Set(records.keys());

  return {
    dir,
    done,
    /** Saves `record` with the files of `filesDir`, all at once. */
    save(record, filesDir) {
      const parts = keyParts(record?.key);
      const parent = join(runsDir, ...parts.slice(0, -1));
      const final = join(parent, parts.at(-1));
      const partial = `${final}${PARTIAL}`;
      if (existsSync(final)) throw new BenchBreakdown(`La ejecución ${record.key} ya está guardada: no se sobrescribe`, { fatal: true });
      mkdirSync(parent, { recursive: true });
      rmSync(partial, { recursive: true, force: true });
      try {
        copyTree(filesDir, partial);
        writeDurable(join(partial, 'record.json'), `${JSON.stringify(record, null, 2)}\n`);
        syncPath(partial);
        syncPath(parent);
      } catch (error) {
        rmSync(partial, { recursive: true, force: true });
        throw error instanceof BenchBreakdown ? error : new BenchBreakdown(`No se pudo guardar ${record.key}: ${error.message}`, { fatal: true });
      }
      beforeRename();
      // A rename onto an empty folder would succeed: checked again just before.
      if (existsSync(final)) throw new BenchBreakdown(`La ejecución ${record.key} ya está guardada: no se sobrescribe`, { fatal: true });
      renameSync(partial, final);
      syncPath(parent);
      records.set(record.key, structuredClone(record));
      done.add(record.key);
    },
    /** Every saved RunRecord, in the order they finished. */
    records: () => [...records.values()].map((value) => structuredClone(value))
      .sort((a, b) => String(a.finishedAt).localeCompare(String(b.finishedAt))),
  };
}
