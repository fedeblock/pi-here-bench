// Reads the results of several experiments and lines them up for comparing.
// Reads only (`readResults`): it is safe while an experiment runs.
import { readResults } from '../report.mjs';

const blockOf = (record) => `${record.task}/r${record.rep}`;
const modelName = (model) => String(model ?? '').replace(/^ollama\//, '');

// What a series used, as the manifest recorded it. Never paths or `piArgs`.
function configOf(manifest, arm) {
  const info = (manifest.arms ?? []).find((one) => String(one.id) === arm) ?? {};
  const model = manifest.model ?? {};
  return {
    bench: { commit: manifest.bench?.commit, dirty: manifest.bench?.dirty },
    pi: manifest.pi?.version,
    ollama: manifest.ollama?.version,
    node: manifest.node?.version,
    model: { digest: model.digest, quantization: model.quantization, contextLength: model.contextLength, parameters: Array.isArray(model.parameters) ? [...model.parameters] : undefined },
    armInfo: {
      preset: info.preset,
      thinking: info.thinking,
      autoReply: info.autoReply,
      tools: Array.isArray(info.tools) ? [...info.tools] : undefined,
      extensions: (info.extensions ?? []).map(({ package: pkg, version, hash }) => ({ package: pkg, version, hash })),
      skills: (info.skills ?? []).map(({ name, hash }) => ({ name, hash })),
      known: manifest.arms !== undefined,
    },
  };
}

/** One `Series` per arm and suite of each results folder in `dirs`. */
export function loadSeries(dirs) {
  const series = [];
  for (const dir of dirs) {
    const found = readResults(dir);
    if (!found) throw new Error(`No hay resultados en ${dir}`);
    const { manifest, records } = found;
    const { experiment } = manifest;
    const arms = experiment.values.map(String);
    for (const suite of manifest.suites) {
      const planned = experiment.suites.find((one) => one.id === suite.id);
      const expected = (planned ? planned.tasks.length : 0) * experiment.reps;
      for (const arm of arms) {
        const own = records.filter((record) => record.arm === arm && record.suite === suite.id);
        const id = [experiment.name, ...(arms.length > 1 ? [arm] : []), ...(manifest.suites.length > 1 ? [suite.id] : [])].join('/');
        series.push({
          id,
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
          config: configOf(manifest, arm),
          rehearsal: Boolean(manifest.rehearsal),
          partial: own.length < expected,
          expected,
        });
      }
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

const groupKey = (one) => `${one.suite}|${one.suiteHash}|${one.promptVersion}|${one.promptVariant ?? ''}`;

/** The series that can be compared with each other: same suite, hash, prompt version and variant. */
export function groupSeries(series) {
  const byKey = new Map();
  for (const one of series) {
    const key = groupKey(one);
    if (!byKey.has(key)) byKey.set(key, { key, suite: one.suite, suiteHash: one.suiteHash, promptVersion: one.promptVersion, promptVariant: one.promptVariant, series: [] });
    byKey.get(key).series.push(one);
  }
  const groups = [...byKey.values()].sort((a, b) => a.suite.localeCompare(b.suite) || String(a.promptVariant).localeCompare(String(b.promptVariant)) || a.key.localeCompare(b.key));
  const plain = (group) => `${group.suite} · enunciado ${group.promptVariant ?? 'por defecto'}`;
  for (const group of groups) {
    const clash = groups.filter((other) => plain(other) === plain(group)).length > 1;
    group.label = clash ? `${plain(group)} · huella ${String(group.suiteHash).slice(0, 8)} v${group.promptVersion}` : plain(group);
  }
  return groups;
}

/** Each group lined up on its own. Throws (in Spanish) on a rehearsal, no series, or a group with no task in common. */
export function alignGroups(series) {
  if (series.length < 1) throw new Error('No hay series que comparar');
  const groups = groupSeries(series);
  const aligned = [];
  const warnings = [];
  for (const group of groups) {
    if (groups.length > 1 && group.series.every((one) => one.records.length === 0)) {
      warnings.push(`${group.label}: sin corridas todavía, se deja fuera`);
      continue;
    }
    let result;
    try {
      result = alignSeries(group.series);
    } catch (error) {
      throw new Error(groups.length > 1 ? `${group.label}: ${error.message}` : error.message);
    }
    aligned.push({ ...result, key: group.key, suite: group.suite, suiteHash: group.suiteHash, label: group.label });
    for (const text of result.warnings) warnings.push(groups.length > 1 ? `${group.label}: ${text}` : text);
  }
  return { groups: aligned, warnings };
}
