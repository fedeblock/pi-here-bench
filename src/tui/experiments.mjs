// The experiments the TUI writes for what the user chose: one per model and suite,
// always the `bare` preset (the variable is `preset`, with a single value).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseExperiment } from '../experiment.mjs';

export const DEFAULTS = {
  reps: 1, timeLimitSec: 900, thinking: 'medium', commandTimeoutSec: 600, preset: 'bare', autoReply: false,
};

/** Lowercase letters, digits and single hyphens: what an experiment name allows. */
export function slug(text) {
  const result = String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!result) throw new Error(`\`${text}\` no da un nombre válido`);
  return result;
}

/** `[{name, experiment}]`: one experiment for each model and suite. Throws if two get the same name. */
export function buildExperiments({ models, suites, settings = DEFAULTS }) {
  const list = [];
  for (const suite of suites) {
    for (const model of models) {
      const name = `${slug(suite.id)}-${slug(model)}`;
      const experiment = {
        name,
        suites: [{ id: suite.id, tasks: suite.tasks }],
        reps: settings.reps,
        timeLimitSec: settings.timeLimitSec,
        fixed: {
          model: `ollama/${model}`,
          thinking: settings.thinking,
          autoReply: settings.autoReply,
          commandTimeoutSec: settings.commandTimeoutSec,
          ...(settings.prompt ? { prompt: settings.prompt } : {}),
        },
        variable: 'preset',
        values: [settings.preset],
        reference: settings.preset,
      };
      parseExperiment(JSON.parse(JSON.stringify(experiment)));
      list.push({ name, experiment });
    }
  }
  const repeated = list.find((item, index) => list.findIndex((other) => other.name === item.name) !== index);
  if (repeated) throw new Error(`Dos experimentos chocan con el mismo nombre \`${repeated.name}\`: elige modelos con nombres distintos`);
  return list;
}

/**
 * Writes each experiment to `<dir>/<name>.json` and returns the paths. A file already there
 * is reused if it is the same (`run` resumes it) and never overwritten if it differs: the
 * series takes the next free name, `<name>-2`, `<name>-3`…
 */
export function writeExperiments(list, dir) {
  mkdirSync(dir, { recursive: true });
  return list.map(({ name, experiment }) => {
    for (let n = 1; ; n++) {
      const own = n === 1 ? name : `${name}-${n}`;
      const path = join(dir, `${own}.json`);
      const text = `${JSON.stringify({ ...experiment, name: own }, null, 2)}\n`;
      if (!existsSync(path)) writeFileSync(path, text);
      else if (readFileSync(path, 'utf8') !== text) continue;
      return path;
    }
  });
}
