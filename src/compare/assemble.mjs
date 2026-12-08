// The whole report from the groups already lined up: each group's metrics, the view
// across groups by model, the tasks' reference and what each series used.
// It describes: it never ranks, and it never turns counts of different suites into a rate.
import { configTable } from './config.mjs';
import { computeMetrics } from './metrics.mjs';
import { loadReference } from './reference.mjs';

export const MAX_ENTITIES = 8;
const taskId = (block) => String(block).replace(/\/r\d+$/, '');

function modelView(groups) {
  if (groups.length < 2) return null;
  const rows = [];
  for (const group of groups) {
    for (const one of group.perSeries) {
      rows.push({ model: one.model, arm: one.arm, series: one.id, group: group.label, solved: one.solved, n: one.n, rate: one.rate });
    }
  }
  rows.sort((a, b) => a.model.localeCompare(b.model) || a.arm?.localeCompare(b.arm ?? '') || 0);

  const totals = [];
  const seen = new Set();
  for (const { model, arm } of rows) {
    const key = `${model}\0${arm}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const own = rows.filter((row) => row.model === model && row.arm === arm);
    const inGroups = new Set(own.map((row) => row.group));
    if (own.length >= 2 && inGroups.size === own.length) {
      totals.push({ model, arm, solved: own.reduce((sum, row) => sum + row.solved, 0), n: own.reduce((sum, row) => sum + row.n, 0) });
    }
  }

  const digests = new Map();
  for (const group of groups) {
    for (const one of group.series) {
      const digest = one.config?.model?.digest;
      if (typeof digest !== 'string') continue;
      if (!digests.has(one.model)) digests.set(one.model, new Set());
      digests.get(one.model).add(digest.slice(0, 12));
    }
  }
  const warnings = [...digests].filter(([, set]) => set.size > 1)
    .map(([model, set]) => `El modelo ${model} tiene digests distintos en el informe (${[...set].join(', ')}): puede no ser el mismo modelo`);
  return { rows, totals, warnings };
}

/** `aligned` is what `alignGroups` returns. */
export function computeReport({ groups, warnings }, { suitesDir, setsDir }) {
  // The entity is model + arm; a second series of the same entity in a group gets its own, so it can be told apart.
  const entities = [];
  const entityOf = new Map();
  for (const group of groups) {
    const inGroup = new Set();
    for (const one of group.series) {
      const base = `${one.model}/${one.arm}`;
      const entity = inGroup.has(base) ? `${base}#${one.id}` : base;
      inGroup.add(base);
      entityOf.set(one, entity);
      if (!entities.includes(entity)) entities.push(entity);
    }
  }
  if (entities.length > MAX_ENTITIES) {
    throw new Error(`Hay ${entities.length} combinaciones de modelo y rama y el informe admite como máximo ${MAX_ENTITIES}: elige menos series`);
  }
  const reports = groups.map((group) => ({
    ...(() => {
      const metrics = computeMetrics(group);
      return { ...metrics, perSeries: metrics.perSeries.map((one, i) => ({ ...one, entity: entityOf.get(group.series[i]) })) };
    })(),
    key: group.key,
    label: group.label,
    suite: group.suite,
    reference: loadReference({ suite: group.suite, suiteHash: group.suiteHash, tasks: [...new Set(group.tasks.map(taskId))], suitesDir, setsDir }),
  }));
  return {
    groups: reports,
    byModel: modelView(reports.map((report, i) => ({ ...report, series: groups[i].series }))),
    config: { groups: groups.map((group) => ({ label: group.label, table: configTable(group.series) })) },
    warnings: [...warnings],
    entities,
  };
}
