// A short text summary of the series the TUI just compared: what passed (first repetition
// of each task, with its Wilson interval) and, against the first series, which tasks
// went one way and which the other (exact two-sided sign test). Descriptive: no winner.
import { join } from 'node:path';
import { loadSeries } from '../compare/load.mjs';
import { wilson } from '../compare/stats.mjs';

/** Exact two-sided p of `b` and `c` discordant pairs under a fair coin (McNemar exact). */
export function signTest(b, c) {
  const n = b + c;
  if (n === 0) return 1;
  const k = Math.min(b, c);
  let tail = 0;
  let term = 0.5 ** n; // C(n,0) / 2^n
  for (let i = 0; i <= k; i++) {
    tail += term;
    term = (term * (n - i)) / (i + 1);
  }
  return Math.min(1, 2 * tail);
}

const percent = (value) => `${Math.round(value * 100)} %`;
const firstRepetition = (series) => new Map(series.records.filter((record) => record.rep === 1).map((record) => [record.task, record.finalPass === true]));
const SETTING_LABELS = { timeLimitSec: 'límite de tiempo', thinking: 'razonamiento', commandTimeoutSec: 'límite de comando', reps: 'repeticiones' };

/** `string[]` of lines. Never throws for a series with no records. */
export function summarize(names, results) {
  const lines = [];
  const series = loadSeries(names.map((name) => join(results, name)));
  const rows = series.map((one) => ({ one, passes: firstRepetition(one) }));
  for (const { one, passes } of rows) {
    const n = passes.size;
    const ok = [...passes.values()].filter(Boolean).length;
    const interval = wilson(ok, n);
    lines.push(`${one.id}: ${ok}/${n} en la primera repetición${interval ? ` (${percent(ok / n)}, IC 95 % ${percent(interval.low)}–${percent(interval.high)})` : ''}${one.partial ? ' · parcial' : ''}`);
  }
  const [base, ...others] = rows;
  for (const other of others) {
    const common = [...base.passes.keys()].filter((task) => other.passes.has(task));
    const b = common.filter((task) => base.passes.get(task) && !other.passes.get(task)).length;
    const c = common.filter((task) => !base.passes.get(task) && other.passes.get(task)).length;
    lines.push(`${other.one.id} frente a ${base.one.id}: ${common.length} tareas comunes; solo pasa ${base.one.id} en ${b}, solo ${other.one.id} en ${c}; p = ${signTest(b, c).toFixed(3)}${signTest(b, c) >= 0.05 ? ' (no distinguible)' : ''}`);
    for (const key of Object.keys(SETTING_LABELS)) {
      if (base.one.settings[key] !== other.one.settings[key]) {
        lines.push(`⚠ difiere el ${SETTING_LABELS[key]}: ${base.one.settings[key] ?? '—'} frente a ${other.one.settings[key] ?? '—'}`);
      }
    }
    if ((base.one.promptVariant ?? null) !== (other.one.promptVariant ?? null)) lines.push(`⚠ difiere la variante del prompt: ${base.one.promptVariant ?? '—'} frente a ${other.one.promptVariant ?? '—'}`);
  }
  lines.push('Solo cuenta la primera repetición de cada tarea; el resto de repeticiones no entra aquí.');
  return lines;
}
