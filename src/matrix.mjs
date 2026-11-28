// Which runs an experiment has, and in what order.
//
// Repetition first, then task, then arm, so that a drift of the machine does
// not look like an effect and partial results stay balanced. The arms rotate
// one place in each block (task and repetition): A B, B A, … A run's key is
// also its folder under the results, so every part of it is a safe name.
import { ExperimentError } from './errors.mjs';

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** `value` if it can be one folder name in a result path, else ExperimentError. */
export function safeSegment(value, what) {
  if (typeof value !== 'string' || !SEGMENT.test(value) || value.endsWith('.partial')) {
    throw new ExperimentError(`${what} ${JSON.stringify(value)} no sirve como nombre de carpeta: `
      + 'solo letras, números, `.`, `_` y `-`, sin empezar por `.` ni acabar en `.partial`');
  }
  return value;
}

/** Every run of `experiment` with `arms` (from resolveArms), in the order they run. */
export function plan(experiment, arms) {
  const ids = arms.map((arm) => safeSegment(arm.id, 'El brazo'));
  // APFS ignores case: `Bare` and `bare` would be one folder.
  const folded = ids.map((id) => id.toLowerCase());
  if (new Set(folded).size !== folded.length) throw new ExperimentError(`Brazos con el mismo nombre de carpeta: ${ids.join(', ')}`);
  const runs = [];
  let block = 0;
  for (let rep = 1; rep <= experiment.reps; rep++) {
    for (const suite of experiment.suites) {
      safeSegment(suite.id, 'La suite');
      for (const task of suite.tasks) {
        safeSegment(task, 'La tarea');
        const shift = block % arms.length;
        for (const arm of [...arms.slice(shift), ...arms.slice(0, shift)]) {
          runs.push({ key: `${suite.id}/${task}/r${rep}/${arm.id}`, suite: suite.id, task, rep, arm });
        }
        block++;
      }
    }
  }
  return runs;
}
