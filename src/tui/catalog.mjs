// The experiment files that already exist (`experiments/*.json` and the ones the TUI
// wrote) with how far each series is: what the TUI offers to launch or resume.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseExperiment } from '../experiment.mjs';

// Counts the saved runs (`record.json`) of a series folder: `{done, passed}`.
function countRuns(seriesDir) {
  let done = 0;
  let passed = 0;
  const runs = join(seriesDir, 'runs');
  if (!existsSync(runs)) return { done, passed };
  const dirs = (path) => readdirSync(path, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => join(path, entry.name));
  for (const suite of dirs(runs)) {
    for (const task of dirs(suite)) {
      for (const rep of dirs(task)) {
        for (const value of dirs(rep)) {
          try {
            const record = JSON.parse(readFileSync(join(value, 'record.json'), 'utf8'));
            done++;
            if (record.finalPass === true) passed++;
          } catch {
            // an unfinished run has no record
          }
        }
      }
    }
  }
  return { done, passed };
}

/**
 * `[{file, name, model, suites, reps, timeLimitSec, total, done, passed, pending}]`, or
 * `{file, error}` for a file that does not parse.
 */
export function listExperimentFiles(dirs, { results }) {
  const found = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
      const file = join(dir, entry.name);
      try {
        const experiment = parseExperiment(JSON.parse(readFileSync(file, 'utf8')));
        const tasks = experiment.suites.reduce((sum, suite) => sum + suite.tasks.length, 0);
        const total = tasks * experiment.reps * experiment.values.length;
        const { done, passed } = countRuns(join(results, experiment.name));
        found.push({
          file, name: experiment.name, model: experiment.fixed.model.replace(/^ollama\//, ''), suites: experiment.suites.map((suite) => suite.id),
          reps: experiment.reps, timeLimitSec: experiment.timeLimitSec, thinking: experiment.fixed.thinking,
          commandTimeoutSec: experiment.fixed.commandTimeoutSec, prompt: experiment.fixed.prompt, total, done, passed, pending: Math.max(0, total - done),
        });
      } catch (error) {
        found.push({ file, error: error.message });
      }
    }
  }
  return found.sort((a, b) => (a.name ?? a.file).localeCompare(b.name ?? b.file));
}
