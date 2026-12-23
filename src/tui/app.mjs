// The TUI wired to the real thing: Ollama's models, the results folders, the
// chain of `run` children and the `compare` command.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compareCommand } from '../compare/command.mjs';
import { safeSegment } from '../matrix.mjs';
import { loadSeries } from '../compare/load.mjs';
import { listModels, loadedModels, showModel, unload } from '../ollama.mjs';
import { runningBench } from '../lock.mjs';
import { parseExperiment } from '../experiment.mjs';
import { findSuite, listSuites } from '../suites.mjs';
import { experimentDirs, listExperimentFiles } from './catalog.mjs';
import { writeExperiments } from './experiments.mjs';
import { runChain } from './launch.mjs';
import { summarize } from './summary.mjs';
import { runTui } from './terminal.mjs';

/** The results folders that hold an experiment: `[{name, suite, model, status}]`. Never throws for one folder. */
export function gatherSeries(resultsDir) {
  if (!existsSync(resultsDir)) return [];
  const found = [];
  for (const entry of readdirSync(resultsDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !existsSync(join(resultsDir, entry.name, 'manifest.json'))) continue;
    try {
      safeSegment(entry.name, 'La carpeta'); // `compare` takes folder names it can accept
      const series = loadSeries([join(resultsDir, entry.name)]);
      const [first] = series;
      if (first.rehearsal) continue;
      found.push({ name: entry.name, suite: [...new Set(series.map((one) => one.suite))].sort().join(' + '), model: first.model, status: series.some((one) => one.partial) ? 'parcial' : 'completo' });
    } catch {
      // A folder that cannot be read is not offered.
    }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/** Says of each model whether it fixes its own `num_ctx`; one Ollama cannot tell about is left as it was. */
export async function withOwnContext(models, { showFn = showModel, baseUrl } = {}) {
  return Promise.all(models.map(async (model) => {
    try {
      const { parameters } = await showFn(model.name, { baseUrl });
      return { ...model, ownContext: /^num_ctx\s/m.test(parameters) };
    } catch {
      return model;
    }
  }));
}

const normalize = (name) => String(name).replace(/^ollama\//, '').replace(/:latest$/, '');
// The model an experiment file asks for, or null when it cannot be read.
function modelOfFile(file) {
  try {
    return normalize(parseExperiment(JSON.parse(readFileSync(file, 'utf8'))).fixed.model);
  } catch {
    return null;
  }
}

const experimentsIn = (root, results) => {
  const { dirs, quiet } = experimentDirs(root, results);
  return listExperimentFiles(dirs, { results, quiet });
};

/** What the TUI's effects do. `runChainFn` is injectable for tests. */
export function makeHandlers({ root, bin, results, lockPath, baseUrl, runChainFn = runChain, unloadFn = unload, loadedFn = loadedModels, runningFn = runningBench }) {
  let chain = null;
  // Never touches Ollama while a bench runs: it would unload the model being measured.
  const free = () => !(lockPath && runningFn(lockPath));
  // Unloads what is loaded except the model `keep` names (the series' own). One failure does not skip the rest.
  const unloadAll = async (file) => {
    if (!free()) return [];
    const keep = file ? modelOfFile(file) : null;
    const names = (await loadedFn({ baseUrl })).map((model) => model.name).filter((name) => !keep || normalize(name) !== keep);
    const failed = [];
    for (const name of names) {
      try {
        await unloadFn(name, { baseUrl });
      } catch (error) {
        failed.push(`${name} (${error.message})`);
      }
    }
    if (failed.length) throw new Error(`no se pudo descargar ${failed.join(', ')}`);
    return names;
  };
  // What the screens show and can change while a chain runs: read again when it ends.
  const fresh = async () => {
    let loaded = [];
    try {
      loaded = (await loadedFn({ baseUrl })).map((model) => model.name);
    } catch {
      // not knowing what is loaded only hides the shortcut
    }
    return { type: 'fresh', experiments: experimentsIn(root, results), loaded, running: (lockPath && runningFn(lockPath)?.experiment) || null };
  };
  return {
    launch(effect, { event }) {
      let files = effect.files;
      try {
        files ??= writeExperiments(effect.experiments, join(root, 'experiments', 'generados'));
      } catch (error) {
        event({ type: 'failed', message: `No se pudo preparar el lanzamiento: ${error.message}` });
        return;
      }
      chain = runChainFn(files, { bin, onLine: (text) => event({ type: 'line', text }), beforeRun: unloadAll });
      chain.done.then(
        async (outcome) => {
          try {
            event(await fresh());
          } catch {
            // the old numbers are better than no end
          }
          event({ type: 'chain-done', results: outcome.results, paused: outcome.paused });
        },
        (error) => event({ type: 'failed', message: `Error: ${error.message}` }),
      );
    },
    pause() {
      chain?.pause();
    },
    // Reads only: safe while a bench runs, started here or not.
    refresh(_effect, { event }) {
      event({ type: 'status', experiments: experimentsIn(root, results), running: (lockPath && runningFn(lockPath)?.experiment) || null });
    },
    async unload(effect, { event }) {
      if (!free()) {
        event({ type: 'unloaded', remaining: effect.names, message: 'Hay un banco corriendo: no se descarga su modelo' });
        return;
      }
      try {
        const names = await unloadAll();
        event({ type: 'unloaded', remaining: [], message: names.length ? `Descargado: ${names.join(', ')}` : 'No había nada cargado' });
      } catch (error) {
        event({ type: 'unloaded', remaining: effect.names, message: `No se pudo descargar: ${error.message}` });
      }
    },
    async compare(effect, { event }) {
      const lines = [];
      const code = await compareCommand(effect.names, { results, analyses: effect.analyses, open: true, log: (line) => lines.push(line) });
      if (code === 0) {
        try {
          lines.push('', ...summarize(effect.names, results));
        } catch (error) {
          lines.push('', `No se pudo resumir: ${error.message}`);
        }
      }
      event({ type: 'compared', message: lines.join('\n') || (code === 0 ? 'Listo' : 'No se pudo generar el informe') });
    },
    async exit(effect) {
      if (!effect.stop || !chain) return;
      chain.stop();
      // SIGINT makes `run` finish the run it is on and leave: wait, or it would outlive the screen.
      await chain.done.catch(() => {});
    },
  };
}

export async function tuiCommand({ root, bin, results, lockPath, baseUrl, stdin = process.stdin, stdout = process.stdout }) {
  let models = [];
  let ollamaOk = true;
  try {
    models = await withOwnContext(await listModels({ baseUrl }), { baseUrl });
  } catch {
    ollamaOk = false;
  }
  const ctx = {
    ollamaOk,
    models,
    // The prompts a suite offers, by the same rule an experiment file is checked with.
    suites: listSuites().map((suite) => ({ ...suite, prompts: suite.error ? [] : findSuite(suite.id)?.prompts ?? ['golf', 'solve'] })),
    series: gatherSeries(results),
    experiments: experimentsIn(root, results),
    loaded: [],
    running: (lockPath && runningBench(lockPath)?.experiment) || null,
  };
  if (ollamaOk) {
    try {
      ctx.loaded = (await loadedModels({ baseUrl })).map((model) => model.name);
    } catch {
      // not knowing what is loaded only hides the shortcut
    }
  }
  await runTui({ ctx, stdin, stdout, handlers: makeHandlers({ root, bin, results, lockPath, baseUrl }) });
  return 0;
}
