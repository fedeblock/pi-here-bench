// Reads the results of several experiments and lines them up for comparing.
// Reads only (`readResults`): it is safe while an experiment runs.
import { readResults } from '../report.mjs';

const blockOf = (record) => `${record.task}/r${record.rep}`;
const modelName = (model) => String(model ?? '').replace(/^ollama\//, '');

/** One `Series` per arm of each results folder in `dirs`. */
export function loadSeries(dirs) {
  const series = [];
  for (const dir of dirs) {
    const found = readResults(dir);
    if (!found) throw new Error(`No hay resultados en ${dir}`);
    const { manifest, records } = found;
    const { experiment } = manifest;
    const arms = experiment.values.map(String);
    const suite = manifest.suites[0];
    const tasksPerArm = experiment.suites.reduce((total, one) => total + one.tasks.length, 0) * experiment.reps;
    for (const arm of arms) {
      const own = records.filter((record) => record.arm === arm);
      series.push({
        id: arms.length === 1 ? experiment.name : `${experiment.name}/${arm}`,
        name: experiment.name,
        suite: suite.id,
        suiteHash: suite.hash,
        promptVersion: manifest.prompt?.version,
        promptVariant: manifest.prompt?.variant ?? null,
        model: modelName(experiment.fixed.model),
        arm,
        records: own,
        settings: {
          timeLimitSec: experiment.timeLimitSec,
          thinking: experiment.fixed.thinking,
          commandTimeoutSec: experiment.fixed.commandTimeoutSec,
          reps: experiment.reps,
        },
        rehearsal: Boolean(manifest.rehearsal),
        partial: own.length < tasksPerArm,
        expected: tasksPerArm,
      });
    }
  }
  return series;
}

const SETTINGS = ['timeLimitSec', 'thinking', 'commandTimeoutSec', 'reps'];

/**
 * Keeps only the tasks every series did, and says what was left out.
 * Throws (in Spanish) when the series cannot be compared at all.
 */
export function alignSeries(series) {
  if (series.length < 1) throw new Error('No hay series que comparar');
  const [first] = series;
  const rehearsal = series.find((one) => one.rehearsal);
  if (rehearsal) throw new Error(`\`${rehearsal.id}\` es un ensayo contra un Ollama falso: sus resultados no valen`);
  const other = series.find((one) => one.suite !== first.suite);
  if (other) throw new Error(`Las series son de suites distintas (${first.suite} y ${other.suite}): no se pueden comparar`);
  const reworded = series.find((one) => one.promptVariant !== first.promptVariant);
  if (reworded) {
    throw new Error(`\`${reworded.id}\` y \`${first.id}\` no recibieron el mismo enunciado (variante ${reworded.promptVariant ?? 'por defecto'} y ${first.promptVariant ?? 'por defecto'}): no se pueden comparar`);
  }
  const changed = series.find((one) => one.suiteHash !== first.suiteHash || one.promptVersion !== first.promptVersion);
  if (changed) {
    throw new Error(`\`${changed.id}\` y \`${first.id}\` no tienen la misma huella de suite ni la misma versión del enunciado: no se pueden comparar`);
  }

  const sets = series.map((one) => new Set(one.records.map(blockOf)));
  const everything = [...new Set(sets.flatMap((set) => [...set]))].sort();
  const tasks = everything.filter((block) => sets.every((set) => set.has(block)));
  const dropped = everything.filter((block) => !tasks.includes(block));
  if (!tasks.length) throw new Error('Las series no tienen ninguna tarea en común');

  const warnings = [];
  for (const setting of SETTINGS) {
    if (series.some((one) => one.settings[setting] !== first.settings[setting])) {
      warnings.push(`Las series difieren en \`${setting}\`: ${series.map((one) => `${one.id} = ${one.settings[setting]}`).join(', ')}`);
    }
  }
  for (const one of series.filter((s) => s.partial)) warnings.push(`\`${one.id}\` está parcial: ${one.records.length} de ${one.expected} corridas`);

  const keep = new Set(tasks);
  return {
    series: series.map((one) => ({ ...one, records: one.records.filter((record) => keep.has(blockOf(record))) })),
    tasks,
    dropped,
    warnings,
  };
}
