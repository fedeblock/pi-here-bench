// The data of the comparison report, from series already lined up (`alignSeries`).
// It describes: it never ranks the series or says one is better.
import { median, sum, wilson } from './stats.mjs';

const TIMED_OUT = 'sin_tiempo';
const MODEL_ERROR = 'error_modelo';
// Both record zero tokens for the answer that failed (same rule as report.mjs).
const NO_TOKENS = [TIMED_OUT, MODEL_ERROR];

const solved = (record) => record.deliverable === 'pasa';
const blockOf = (record) => `${record.task}/r${record.rep}`;
const stat = (values) => ({ median: median(values), n: values.length });
const orNull = (value) => (Number.isFinite(value) ? value : null);
const count = (value) => (Number.isFinite(value) ? value : 0);

function failureBuckets(records) {
  const buckets = { timeoutUnsolved: 0, finalFails: 0, partial: 0, zero: 0, modelError: 0 };
  for (const record of records) {
    if (solved(record)) {
      if (record.finalPass === false) buckets.finalFails += 1;
    } else if (record.end === MODEL_ERROR) buckets.modelError += 1;
    else if (record.end === TIMED_OUT) buckets.timeoutUnsolved += 1;
    else if (record.testsPassed > 0) buckets.partial += 1;
    else buckets.zero += 1;
  }
  return buckets;
}

function ofSeries(series) {
  const { records } = series;
  const n = records.length;
  const wins = records.filter(solved);
  const finished = records.filter((record) => record.end === 'terminó');
  const withTokens = records.filter((record) => !NO_TOKENS.includes(record.end));
  const interval = wilson(wins.length, n);
  const tokensOutTotal = sum(records.map((record) => record.metrics.tokensOut));
  const wallTotal = sum(records.map((record) => record.wallMs)) / 1000;
  return {
    id: series.id,
    model: series.model,
    arm: series.arm ?? null,
    suite: series.suite ?? null,
    n,
    solved: wins.length,
    solvedFinal: wins.filter((record) => record.finalPass === true).length,
    rate: n ? { value: wins.length / n, low: interval.low, high: interval.high } : null,
    timeouts: records.filter((record) => record.end === TIMED_OUT).length,
    firstPassSec: stat(wins.map((record) => (record.firstPassMs ?? record.wallMs) / 1000)),
    wallSec: stat(finished.map((record) => record.wallMs / 1000)),
    totalSec: wallTotal,
    tokPerSec: stat(finished
      .filter((record) => record.metrics.modelMs > 0)
      .map((record) => record.metrics.tokensOut / (record.metrics.modelMs / 1000))),
    // Only what ran on after solving: to the limit, or to a final file that fails.
    wastedSec: stat(wins.filter((record) => record.end === TIMED_OUT || record.finalPass === false).map((record) => Math.max(0, record.wallMs - (record.firstPassMs ?? record.wallMs)) / 1000)),
    tokensOut: stat(withTokens.map((record) => record.metrics.tokensOut)),
    tokensIn: stat(withTokens.map((record) => record.metrics.tokensIn)),
    tokensCache: stat(withTokens.map((record) => record.metrics.tokensCache)),
    tokensPerSolved: wins.length ? orNull(tokensOutTotal / wins.length) : null,
    secPerSolved: wins.length ? orNull(wallTotal / wins.length) : null,
    failures: failureBuckets(records),
  };
}

function cellOf(series, task) {
  const record = series.records.find((one) => blockOf(one) === task);
  if (!record) return { id: series.id, state: 'no_pasa', passed: 0, total: 0 };
  let state = 'no_pasa';
  if (solved(record)) state = 'pasa';
  else if (record.end === TIMED_OUT) state = 'cortada';
  else if (record.testsPassed > 0) state = 'parcial';
  return { id: series.id, state, passed: count(record.testsPassed), total: count(record.testsTotal) };
}

const percent = (value) => `${Math.round(value * 100)} %`;

// What the numbers do not allow concluding, said from the data (never by a model).
function capabilityNote(perSeries) {
  const rated = perSeries.filter((one) => one.rate);
  if (rated.length < 2) return 'Con una sola serie no hay nada con qué comparar.';
  const overlapping = [];
  for (let i = 0; i < rated.length; i += 1) {
    for (let j = i + 1; j < rated.length; j += 1) {
      const a = rated[i].rate;
      const b = rated[j].rate;
      if (a.high >= b.low && b.high >= a.low) overlapping.push(`${rated[i].id} y ${rated[j].id} (${percent(a.value)} y ${percent(b.value)})`);
    }
  }
  const n = rated[0].n;
  if (!overlapping.length) return `Con n = ${n}, ningún par de series se solapa en su intervalo del 95 %.`;
  return `Con n = ${n}, los intervalos del 95 % de ${overlapping.join('; ')} se solapan: no hay base para ordenarlos.`;
}

export function computeMetrics({ series, tasks, dropped, warnings }) {
  const perSeries = series.map(ofSeries);
  return {
    tasks,
    dropped,
    warnings,
    perSeries,
    matrix: tasks.map((task) => ({ task, cells: series.map((one) => cellOf(one, task)) })),
    notes: { capability: capabilityNote(perSeries) },
  };
}
