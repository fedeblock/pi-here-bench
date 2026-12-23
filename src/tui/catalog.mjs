// The experiment files that already exist (`experiments/*.json` and the ones the TUI
// wrote, plus the user's own kept inside `results/`) with how far each series is: what
// the TUI offers to launch or resume, and what its status board shows.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseExperiment } from '../experiment.mjs';

// How a run can end without a deliverable to judge, by the name the board counts it under.
const ENDS = { salida_cortada: 'cut', sin_tiempo: 'noTime', error_modelo: 'errors' };

// Counts the saved runs (`record.json`) of the experiment's own plan: `{done, passed, cut, noTime, errors}`.
// Records of a task, repetition or arm the file no longer has are not its runs.
function countRuns(seriesDir, experiment) {
  const count = { done: 0, passed: 0, cut: 0, noTime: 0, errors: 0 };
  for (const suite of experiment.suites) {
    for (const task of suite.tasks) {
      for (let rep = 1; rep <= experiment.reps; rep++) {
        const repDir = join(seriesDir, 'runs', suite.id, task, `r${rep}`);
        if (!existsSync(repDir)) continue;
        // The arm folders are the preset names; for the other variables their names are the bench's.
        let arms = readdirSync(repDir, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name);
        arms = experiment.variable === 'preset' ? arms.filter((arm) => experiment.values.includes(arm)) : arms.slice(0, experiment.values.length);
        for (const arm of arms) {
          try {
            const record = JSON.parse(readFileSync(join(repDir, arm, 'record.json'), 'utf8'));
            count.done++;
            if (record.finalPass === true) count.passed++;
            else if (ENDS[record.end]) count[ENDS[record.end]]++;
          } catch {
            // an unfinished run has no record
          }
        }
      }
    }
  }
  return count;
}

const modified = (path) => {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
};

/**
 * Where experiment files live: `experiments/`, the TUI's own, and any folder of `results/`
 * that is not a series (private ones are kept there, out of git). The latter hold other
 * JSON too, so their files that are not experiments are passed over in silence (`quiet`).
 */
export function experimentDirs(root, results) {
  const own = existsSync(results)
    ? readdirSync(results, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !existsSync(join(results, entry.name, 'manifest.json')))
      .map((entry) => join(results, entry.name))
    : [];
  return { dirs: [join(root, 'experiments'), join(root, 'experiments', 'generados'), ...own], quiet: own };
}

/**
 * `[{file, name, model, suites, reps, timeLimitSec, total, done, passed, pending, ...}]`, or
 * `{file, error}` for a file that does not parse (none for a `quiet` folder).
 */
export function listExperimentFiles(dirs, { results, quiet = [] }) {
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
        const seriesDir = join(results, experiment.name);
        const counted = countRuns(seriesDir, experiment);
        found.push({
          file, name: experiment.name, model: experiment.fixed.model.replace(/^ollama\//, ''), suites: experiment.suites.map((suite) => suite.id),
          reps: experiment.reps, timeLimitSec: experiment.timeLimitSec, thinking: experiment.fixed.thinking,
          commandTimeoutSec: experiment.fixed.commandTimeoutSec, prompt: experiment.fixed.prompt, total, ...counted, pending: Math.max(0, total - counted.done),
          // Series over the same tasks share a table on the board.
          taskKey: experiment.suites.map((suite) => `${suite.id}:${suite.tasks.join(',')}`).join('+'), taskCount: tasks, updatedAt: modified(join(seriesDir, 'bench.log')),
        });
      } catch (error) {
        if (!quiet.includes(dir)) found.push({ file, error: error.message });
      }
    }
  }
  return found.sort((a, b) => (a.name ?? a.file).localeCompare(b.name ?? b.file));
}
