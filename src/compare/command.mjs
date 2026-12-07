// `compare`: reads the results of several experiments and writes one HTML report.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { safeSegment } from '../matrix.mjs';
import { alignSeries, loadSeries } from './load.mjs';
import { computeMetrics } from './metrics.mjs';
import { ANALYSES, renderReport } from './html.mjs';

export { ANALYSES };

// Opens the report in the browser; macOS `open`.
function defaultOpen(path) {
  const child = spawn('/usr/bin/open', [path], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

/** Exit code. Names are folders of `results`; throws on a name that is not one. */
export async function compareCommand(names, { results, out, analyses = ANALYSES, open = false, openFn = defaultOpen, log = console.log } = {}) {
  let html;
  try {
    for (const name of names) safeSegment(name, 'El experimento');
    const aligned = alignSeries(loadSeries(names.map((name) => join(results, name))));
    html = renderReport(computeMetrics(aligned), { analyses });
  } catch (error) {
    log(`No se puede comparar: ${error.message}`);
    return 1;
  }
  const path = out ?? join(results, '_comparaciones', `${names.join('+')}.html`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, html);
  log(`Informe: ${path}`);
  if (open) openFn(path);
  return 0;
}
