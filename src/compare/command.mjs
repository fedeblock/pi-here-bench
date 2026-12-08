// `compare`: reads the results of several experiments and writes one HTML report.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { safeSegment } from '../matrix.mjs';
import { computeReport } from './assemble.mjs';
import { alignGroups, loadSeries } from './load.mjs';
import { ANALYSES, renderReport } from './html.mjs';

export { ANALYSES };

const DEFAULT_SUITES = fileURLToPath(new URL('../../data/suites', import.meta.url));
const DEFAULT_SETS = fileURLToPath(new URL('../../sets', import.meta.url));
const MAX_FILE_NAME = 120;

// `a+b+c`, or the first 80 characters and a short hash of the whole when that is too long.
function defaultFileName(names) {
  const joined = names.join('+');
  if (joined.length <= MAX_FILE_NAME) return `${joined}.html`;
  return `${joined.slice(0, 80)}-${createHash('sha256').update(joined).digest('hex').slice(0, 8)}.html`;
}

// Opens the report in the browser; macOS `open`.
function defaultOpen(path) {
  const child = spawn('/usr/bin/open', [path], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

/** Exit code. Names are folders of `results`; throws on a name that is not one. */
export async function compareCommand(names, { results, out, analyses = ANALYSES, open = false, openFn = defaultOpen, log = console.log, suitesDir = DEFAULT_SUITES, setsDir = DEFAULT_SETS } = {}) {
  let html;
  try {
    for (const name of names) safeSegment(name, 'El experimento');
    const aligned = alignGroups(loadSeries(names.map((name) => join(results, name))));
    html = renderReport(computeReport(aligned, { suitesDir, setsDir }), { analyses });
  } catch (error) {
    log(`No se puede comparar: ${error.message}`);
    return 1;
  }
  const path = out ?? join(results, '_comparaciones', defaultFileName(names));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, html);
  log(`Informe: ${path}`);
  if (open) openFn(path);
  return 0;
}
