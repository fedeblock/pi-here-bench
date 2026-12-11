// The experiment files that already exist (`experiments/*.json` and the ones the TUI
// wrote) with how far each series is: what the TUI offers to launch or resume.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseExperiment } from '../experiment.mjs';

// Counts the saved runs (`record.json`) of the experiment's own plan: `{done, passed}`.
// Records of a task, repetition or arm the file no longer has are not its runs.
function countRuns(seriesDir, experiment) {
  let done = 0;
  let passed = 0;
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
        const { done, passed } = countRuns(join(results, experiment.name), experiment);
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
