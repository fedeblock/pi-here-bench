// The TUI wired to the real thing: Ollama's models, the results folders, the
// chain of `run` children and the `compare` command.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { compareCommand } from '../compare/command.mjs';
import { loadSeries } from '../compare/load.mjs';
import { listModels } from '../ollama.mjs';
import { SUITES } from '../suites.mjs';
import { writeExperiments } from './experiments.mjs';
import { runChain } from './launch.mjs';
import { runTui } from './terminal.mjs';

/** The results folders that hold an experiment: `[{name, suite, model, status}]`. Never throws for one folder. */
export function gatherSeries(resultsDir) {
  if (!existsSync(resultsDir)) return [];
  const found = [];
  for (const entry of readdirSync(resultsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !existsSync(join(resultsDir, entry.name, 'manifest.json'))) continue;
    try {
      const series = loadSeries([join(resultsDir, entry.name)]);
      const [first] = series;
      if (first.rehearsal) continue;
      found.push({ name: entry.name, suite: first.suite, model: first.model, status: series.some((one) => one.partial) ? 'parcial' : 'completo' });
    } catch {
      // A folder that cannot be read is not offered.
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

export async function tuiCommand({ root, bin, results, baseUrl, stdin = process.stdin, stdout = process.stdout }) {
  let models = [];
  let ollamaOk = true;
  try {
    models = await listModels({ baseUrl });
  } catch {
    ollamaOk = false;
  }
  const ctx = {
    ollamaOk,
    models,
    suites: Object.entries(SUITES).map(([id, suite]) => ({ id, taskCount: suite.defaultTasks.length })),
    series: gatherSeries(results),
  };
  let chain = null;
  await runTui({
    ctx, stdin, stdout,
    handlers: {
      launch(effect, { event }) {
        const files = writeExperiments(effect.experiments, join(root, 'experiments', 'generados'));
        chain = runChain(files, { bin, onLine: (text) => event({ type: 'line', text }) });
        chain.done.then(
          (outcome) => event({ type: 'chain-done', results: outcome.results, paused: outcome.paused }),
          (error) => event({ type: 'line', text: `Error: ${error.message}` }),
        );
      },
      pause() {
        chain?.pause();
      },
      async compare(effect, { event }) {
        const lines = [];
        const code = await compareCommand(effect.names, { results, analyses: effect.analyses, open: true, log: (line) => lines.push(line) });
        event({ type: 'compared', message: code === 0 ? lines.join('\n') : lines.join('\n') || 'No se pudo generar el informe' });
      },
      exit(effect) {
        if (effect.stop) chain?.stop();
      },
    },
  });
  return 0;
}
