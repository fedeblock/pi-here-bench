// The status board: one table for each set of tasks, a row for each model and a column for
// each pass (the `-pN` a series name ends with). Pure: experiments in, lines out.
import { fit } from './widgets.mjs';

const CELL = 13;
const MIN_LABEL = 16;

export const passOf = (name) => /-(p\d+)$/.exec(name)?.[1] ?? '';
/** A smoke test or a pilot: kept at hand, but out of the way of the real series. */
export const isTrial = (name) => /^(humo|piloto)/.test(name);

// «33 5c 1t» when the series is complete, «14/19» while it is not.
function cell(one) {
  if (!one || one.done === 0) return '—';
  const count = one.pending === 0 ? `${one.passed}` : `${one.passed}/${one.done}`;
  const failures = [[one.cut, 'c'], [one.noTime, 't'], [one.errors, 'e']].filter(([n]) => n).map(([n, letter]) => ` ${n}${letter}`);
  return count + failures.join('');
}

// One row per model; a second series of a model in the same column gets a row of its own, named.
function rowsOf(series) {
  const rows = new Map();
  for (const one of series) {
    const column = passOf(one.name);
    const taken = rows.get(one.model)?.cells.has(column);
    const key = taken ? `${one.model} (${one.name.replace(/-p\d+$/, '')})` : one.model;
    if (!rows.has(key)) rows.set(key, { label: key, cells: new Map() });
    rows.get(key).cells.set(column, one);
  }
  return [...rows.values()].sort((a, b) => a.label.localeCompare(b.label));
}

const titleOf = ([{ suites, taskCount, reps }]) => [suites.join(' + '), ...(taskCount ? [`${taskCount} ${taskCount === 1 ? 'tarea' : 'tareas'}${reps > 1 ? ` × ${reps}` : ''}`] : [])].join(' · ');
const columnsOf = (rows) => [...new Set(rows.flatMap((row) => [...row.cells.keys()]))].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));

// `title` and `rows` under their column names; every table is given the same `labelWidth`.
function table({ title, rows }, labelWidth) {
  const columns = columnsOf(rows);
  const lay = (label, cells) => `${fit(label, labelWidth).padEnd(labelWidth)} ${cells.map((text) => text.padEnd(CELL)).join('')}`.trimEnd();
  return [lay(title, columns.map((column) => column || 'resueltas')), ...rows.map((row) => lay(`  ${row.label}`, columns.map((column) => cell(row.cells.get(column)))))];
}

/** `string[]`: what is running, then a table for each set of tasks that has some run; the running one first. */
export function board(experiments, { width, running = null }) {
  const groups = new Map();
  for (const one of experiments.filter((item) => !item.error && !isTrial(item.name))) {
    const key = `${one.taskKey ?? one.suites.join('+')}×${one.reps ?? 1}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(one);
  }
  const weight = (series) => (series.some((one) => one.name === running) ? Infinity : Math.max(...series.map((one) => one.updatedAt ?? 0)));
  const shown = [...groups.values()].filter((series) => series.some((one) => one.done > 0)).sort((a, b) => weight(b) - weight(a));
  const current = experiments.find((one) => one.name === running);
  const head = running ? `▶ En marcha: ${running}${current ? ` · ${current.done}/${current.total}` : ''}` : 'Nada en marcha.';
  if (!shown.length) return [head, '', 'Ninguna serie tiene ejecuciones todavía.'];
  const tables = shown.map((series) => ({ title: titleOf(series), rows: rowsOf(series) }));
  const longest = Math.max(...tables.flatMap(({ title, rows }) => [title.length, ...rows.map((row) => row.label.length + 2)]));
  const widest = Math.max(...tables.map(({ rows }) => columnsOf(rows).length));
  const labelWidth = Math.max(MIN_LABEL, Math.min(longest, width - widest * CELL - 1));
  return [head, ...tables.flatMap((one) => ['', ...table(one, labelWidth)]), '', 'resueltas (o resueltas/hechas) · c cortadas · t sin tiempo · e error del modelo'];
}
