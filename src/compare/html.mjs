// The comparison report: one HTML file, CSS and SVG inline, no scripts and no
// resources from outside. Built from fields, never from raw records: only model,
// series and task names (validated), and numbers reach the page.
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const HIDDEN = '<oculto>';
const NONE = 'sin datos';
const MAX_SERIES = 8;

export const ANALYSES = ['capacidad', 'tiempo', 'tokens', 'eficiencia', 'fallos', 'por-tarea', 'configuracion'];

const esc = (value) => String(value).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const name = (value) => (typeof value === 'string' && NAME.test(value) ? value : HIDDEN);
const idName = (value) => (typeof value === 'string' ? value.split('/').map(name).join('/') : HIDDEN);
const taskName = (value) => {
  const match = /^(.*)\/r(\d+)$/.exec(String(value));
  return match && NAME.test(match[1]) ? `${match[1]}/r${match[2]}` : HIDDEN;
};

const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const whole = (value) => (finite(value) ? value : 0);
const num = (value, digits = 0) => (finite(value) ? value.toLocaleString('es-ES', { maximumFractionDigits: digits }) : NONE);
const pct = (value) => (finite(value) ? `${num(value * 100, 1)} %` : NONE);
const secs = (value) => {
  if (!finite(value)) return NONE;
  if (value < 120) return `${num(value, 0)} s`;
  if (value < 7200) return `${num(value / 60, 1)} min`;
  return `${num(value / 3600, 1)} h`;
};

const CSS = `
:root{color-scheme:light dark;--surface:#fff;--ink:#191919;--ink2:#666;--grid:#e3e3e3;
--s1:#257de0;--s2:#f47230;--s3:#00b894;--s4:#f2a600;--s5:#ee7fac;--s6:#008a17;--s7:#6a4ce2;--s8:#ec4647;
--f1:#8a3b12;--f2:#c9622b;--f3:#e8a47a;--f4:#999}
@media (prefers-color-scheme:dark){:root{--surface:#191919;--ink:#efefef;--ink2:#9c9c9c;--grid:#383838;
--s1:#338ced;--s2:#e76624;--s3:#00a888;--s4:#d28e05;--s5:#e24d8b;--s6:#0aac23;--s7:#9887ef;--s8:#eb6263;
--f1:#e7a27c;--f2:#d07a45;--f3:#9a5a35;--f4:#777}}
body{margin:0;padding:24px;background:var(--surface);color:var(--ink);font:14px/1.5 system-ui,sans-serif;max-width:860px;margin-inline:auto}
h1{font-size:22px;margin:0 0 4px}h2{font-size:17px;margin:32px 0 4px}
.sub,.what,.note{color:var(--ink2);margin:2px 0 8px}.note{font-size:13px}
.legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin:12px 0}
.sw{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:6px;vertical-align:-1px}
svg{width:100%;height:auto;display:block}svg text{fill:var(--ink);font-size:12px}svg .m{fill:var(--ink2)}
svg .grid{stroke:var(--grid);stroke-width:1}svg .axis{stroke:var(--ink2);stroke-width:1}
table{border-collapse:collapse;width:100%;font-size:13px;margin:8px 0}th,td{padding:3px 8px;text-align:right;border-bottom:1px solid var(--grid)}
th:first-child,td:first-child{text-align:left}details{margin:4px 0}summary{cursor:pointer;color:var(--ink2)}
.warn{border-left:3px solid var(--s4);padding:2px 10px;margin:6px 0}
.cell{text-align:center;font-weight:600}.pasa{background:var(--s3);color:#fff}.parcial{background:var(--s4);color:#111}
.no_pasa{background:var(--grid)}.cortada{background:var(--s2);color:#111}
details.task{margin:6px 0;border-bottom:1px solid var(--grid)}details.task pre{white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.4 ui-monospace,monospace;background:var(--grid);padding:8px;border-radius:4px}
details.task ul{columns:2;margin:4px 0;padding-left:20px;font-size:13px}.cfg td{text-align:left;vertical-align:top;overflow-wrap:anywhere}.cfg th{text-align:left}.differs td:first-child{font-weight:600}
`;

// Color follows the entity (model + arm), never the position: the same model has the same color in every group.
const entityOf = (one) => one.entity ?? `${one.model}/${one.arm ?? one.id}`;
const LABEL = /^[A-Za-z0-9][A-Za-z0-9 ·._:-]{0,119}$/;
const label = (value) => (typeof value === 'string' && LABEL.test(value) ? value : HIDDEN);

function table(headers, rows) {
  const head = headers.map((h) => `<th>${esc(h)}</th>`).join('');
  const body = rows.map((row) => `<tr>${row.map((cell) => `<td>${esc(cell)}</td>`).join('')}</tr>`).join('');
  return `<details open><summary>Tabla</summary><table><tr>${head}</tr>${body}</table></details>`;
}

const section = (ctx, id, title, what, svg, tableHtml, note) => `<section id="${ctx.prefix}${id}"><h2>${esc(title)}</h2>
<p class="what">${esc(what)}</p>${svg}${tableHtml}<p class="note">No se puede concluir: ${esc(note)}</p></section>`;

/** Horizontal bars, one per series; `whisker` rows draw a low-high interval. */
function hbars(rows, { max, format }) {
  const left = 210;
  const width = 300; // the rest of the row is for the value text
  const height = rows.length * 30 + 24;
  const top = 8;
  const scale = finite(max) && max > 0 ? width / max : 0;
  const ticks = [0, 0.25, 0.5, 0.75, 1];
  const grid = ticks.map((tick) => `<line class="grid" x1="${left + tick * width}" x2="${left + tick * width}" y1="${top}" y2="${height - 16}"/>`
    + `<text class="m" x="${left + tick * width}" y="${height - 3}" text-anchor="middle">${esc(format(tick * max))}</text>`).join('');
  const bars = rows.map((row, i) => {
    const y = top + i * 30;
    const label = esc(row.label.length > 30 ? `${row.label.slice(0, 29)}…` : row.label);
    if (!finite(row.value)) return `<text x="0" y="${y + 17}">${label}</text><text class="m" x="${left + 6}" y="${y + 17}">${NONE}</text>`;
    const w = Math.max(2, row.value * scale);
    const whisker = finite(row.low) && finite(row.high)
      ? `<line class="axis" x1="${left + row.low * scale}" x2="${left + row.high * scale}" y1="${y + 12}" y2="${y + 12}"/>`
        + `<line class="axis" x1="${left + row.low * scale}" x2="${left + row.low * scale}" y1="${y + 7}" y2="${y + 17}"/>`
        + `<line class="axis" x1="${left + row.high * scale}" x2="${left + row.high * scale}" y1="${y + 7}" y2="${y + 17}"/>`
      : '';
    const end = Math.max(row.value, finite(row.high) ? row.high : 0) * scale;
    return `<g><title>${esc(row.label)}: ${esc(row.text)}</title><text x="0" y="${y + 17}">${label}</text>`
      + `<rect x="${left}" y="${y + 4}" width="${w}" height="16" rx="3" fill="${row.color}"/>${whisker}`
      + `<text x="${left + end + 8}" y="${y + 17}">${esc(row.text)}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 720 ${height}" role="img">${grid}${bars}</svg>`;
}

function scatter(points) {
  const [left, top, width, height] = [60, 10, 600, 280];
  const xmax = Math.max(...points.map((p) => p.x), 1) * 1.15;
  const top100 = Math.max(...points.map((p) => (finite(p.high) ? p.high : p.y)), 0.1);
  const ymax = Math.min(1, Math.ceil(top100 * 10) / 10 + 0.05);
  const x = (value) => left + (value / xmax) * width;
  const y = (value) => top + (1 - value / ymax) * height;
  const yticks = [0, 0.25, 0.5, 0.75, 1].map((t) => t * ymax).map((t) => `<line class="grid" x1="${left}" x2="${left + width}" y1="${y(t)}" y2="${y(t)}"/>`
    + `<text class="m" x="${left - 6}" y="${y(t) + 4}" text-anchor="end">${esc(pct(t))}</text>`).join('');
  const xticks = [0, 0.5, 1].map((t) => `<text class="m" x="${x(t * xmax)}" y="${top + height + 18}" text-anchor="middle">${esc(num(t * xmax))}</text>`).join('');
  // Labels that would land on each other are moved down, one line each.
  const placed = [];
  const labelY = (p) => {
    let at = y(p.y) + 4;
    while (placed.some((other) => Math.abs(other.x - x(p.x)) < 220 && Math.abs(other.y - at) < 14)) at += 14;
    placed.push({ x: x(p.x), y: at });
    return at;
  };
  const dots = [...points].sort((a, b) => a.x - b.x).map((p) => {
    const whisk = finite(p.low) && finite(p.high) ? `<line class="axis" x1="${x(p.x)}" x2="${x(p.x)}" y1="${y(p.low)}" y2="${y(p.high)}"/>` : '';
    return `<g><title>${esc(p.label)}: ${esc(pct(p.y))} resueltas, ${esc(num(p.x))} tokens por solución</title>${whisk}`
      + `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="6" fill="${p.color}" stroke="var(--surface)" stroke-width="2"/>`
      + `<text x="${x(p.x) + 10}" y="${labelY(p)}">${esc(p.label)}</text></g>`;
  }).join('');
  return `<svg viewBox="0 0 720 ${top + height + 40}" role="img">${yticks}${xticks}`
    + `<text class="m" x="${left + width / 2}" y="${top + height + 36}" text-anchor="middle">tokens de salida por solución</text>${dots}</svg>`;
}

const FAIL_BUCKETS = [
  ['timeoutUnsolved', 'Cortada por tiempo sin resolver', 'var(--f1)'],
  ['partial', 'Tests parciales', 'var(--f2)'],
  ['zero', 'Cero tests', 'var(--f3)'],
  ['modelError', 'Error del modelo', 'var(--f4)'],
];

function stacked(perSeries) {
  const left = 210;
  const width = 480;
  const maxN = Math.max(...perSeries.map((one) => one.n), 1);
  const rows = perSeries.map((one, i) => {
    const y = 8 + i * 30;
    let at = left;
    const segments = FAIL_BUCKETS.map(([key, label, fill]) => {
      const count = one.failures[key];
      const w = (count / maxN) * width;
      const segment = count ? `<rect x="${at}" y="${y + 4}" width="${Math.max(w - 2, 1)}" height="16" fill="${fill}"><title>${esc(label)}: ${count}</title></rect>` : '';
      at += w;
      return segment;
    }).join('');
    const label = idName(one.id);
    return `<text x="0" y="${y + 17}">${esc(label.length > 30 ? `${label.slice(0, 29)}…` : label)}</text>${segments}`;
  }).join('');
  return `<svg viewBox="0 0 720 ${perSeries.length * 30 + 16}" role="img">${rows}</svg>`;
}

const STATE_MARK = { pasa: '✓', parcial: '~', no_pasa: '✗', cortada: '⏱' };

function matrix(m) {
  const head = m.perSeries.map((one) => `<th>${esc(idName(one.id))}</th>`).join('');
  const rows = m.matrix.map((row) => `<tr><td>${esc(taskName(row.task))}</td>${row.cells.map((cell) => {
    const detail = cell.state === 'parcial' ? ` ${whole(cell.passed)}/${whole(cell.total)}` : '';
    return `<td class="cell ${cell.state}" title="${esc(cell.state)}${esc(detail)}">${STATE_MARK[cell.state]}${esc(detail)}</td>`;
  }).join('')}</tr>`).join('');
  return `<table><tr><th>Tarea</th>${head}</tr>${rows}</table>`;
}

const legend = (perSeries, ctx) => `<div class="legend">${perSeries.map((one) => `<span><span class="sw" style="background:${ctx.colorOf(one)}"></span>${esc(name(one.model))} <span class="m">(${esc(idName(one.id))})</span></span>`).join('')}</div>`;

const MAX_TITLES = 60;
const MAX_TEXT = 4000;
const clipText = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);

function testsHtml(tests) {
  if (!tests || tests.count === null || tests.count === undefined) return '<p class="note">tests: sin datos</p>';
  const head = `<p>${esc(tests.count)} tests</p>`;
  if (Array.isArray(tests.titles)) {
    const shown = tests.titles.slice(0, MAX_TITLES).map((title) => `<li>${esc(clipText(String(title), 160))}</li>`).join('');
    const more = tests.titles.length > MAX_TITLES ? `<li>… y ${tests.titles.length - MAX_TITLES} más</li>` : '';
    return `${head}<ul>${shown}${more}</ul>`;
  }
  if (Array.isArray(tests.examples)) {
    return `${head}<ul>${tests.examples.map((one) => `<li>${esc(clipText(String(one.input), 80))} → ${esc(clipText(String(one.output), 80))}</li>`).join('')}</ul>`;
  }
  return head;
}

function taskDetails(m) {
  const reference = m.reference;
  if (!reference) return '';
  const rows = m.matrix.map((row) => {
    const block = String(row.task);
    const ref = reference.byTask[block.replace(/\/r\d+$/, '')];
    const title = taskName(block);
    if (!ref) return `<details class="task"><summary>${esc(title)} · sin referencia</summary></details>`;
    const results = row.cells.map((cell) => `${esc(idName(cell.id))} ${whole(cell.total) ? `${whole(cell.passed)}/${whole(cell.total)}` : '—'}`).join(' · ');
    return `<details class="task"><summary>${esc(title)} · ${esc(clipText(String(ref.name), 80))}</summary>`
      + `<pre>${esc(clipText(String(ref.text), MAX_TEXT))}</pre>${testsHtml(ref.tests)}<p class="note">Tests pasados: ${results}</p></details>`;
  }).join('');
  const source = reference.source ? `<p class="note">Fuente: ${esc(reference.source)}</p>` : '';
  const note = reference.note ? `<p class="warn">${esc(reference.note)}</p>` : '';
  return `${rows}${source}${note}`;
}

const BUILDERS = {
  capacidad(m, ctx) {
    const rows = m.perSeries.map((one, i) => ({
      label: idName(one.id), color: ctx.colorOf(one), value: one.rate?.value, low: one.rate?.low, high: one.rate?.high,
      text: one.rate ? `${one.solved} de ${one.n} (${pct(one.rate.value)}), con archivo final: ${one.solvedFinal}` : NONE,
    }));
    return section(ctx, 'capacidad', 'Capacidad de resolver',
      'Ejecuciones que pasan todos los tests con alguna copia guardada, con el intervalo del 95 % (Wilson).',
      hbars(rows, { max: 1, format: pct }),
      table(['Serie', 'Modelo', 'Resueltas', 'Con archivo final', 'n', 'Intervalo 95 %'],
        m.perSeries.map((one) => [idName(one.id), name(one.model), one.solved, one.solvedFinal, one.n,
          one.rate ? `${pct(one.rate.low)} – ${pct(one.rate.high)}` : NONE])),
      m.notes.capability);
  },
  tiempo(m, ctx) {
    const values = m.perSeries.map((one) => one.firstPassSec.median).filter(finite);
    const rows = m.perSeries.map((one, i) => ({
      label: idName(one.id), color: ctx.colorOf(one), value: one.firstPassSec.median,
      text: finite(one.firstPassSec.median) ? `${secs(one.firstPassSec.median)} (n = ${one.firstPassSec.n})` : NONE,
    }));
    return section(ctx, 'tiempo', 'Tiempo',
      'Mediana de segundos hasta la primera copia que pasa, solo sobre las ejecuciones resueltas.',
      hbars(rows, { max: Math.max(...values, 1), format: secs }),
      table(['Serie', 'Hasta pasar (mediana)', 'Duración (mediana)', 'Total de la serie', 'tok/s (mediana)', 'Perdido tras resolver'],
        m.perSeries.map((one) => [idName(one.id), secs(one.firstPassSec.median), secs(one.wallSec.median), secs(one.totalSec),
          num(one.tokPerSec.median, 1), secs(one.wastedSec.median)])),
      'las medianas se calculan sobre las ejecuciones resueltas de cada serie, que no son las mismas tareas; una serie que resuelve poco tiene pocas ejecuciones en su mediana.');
  },
  tokens(m, ctx) {
    const values = m.perSeries.map((one) => one.tokensOut.median).filter(finite);
    const rows = m.perSeries.map((one, i) => ({
      label: idName(one.id), color: ctx.colorOf(one), value: one.tokensOut.median,
      text: finite(one.tokensOut.median) ? `${num(one.tokensOut.median)} (n = ${one.tokensOut.n})` : NONE,
    }));
    return section(ctx, 'tokens', 'Tokens',
      'Mediana de tokens de salida por ejecución, sin las cortadas por tiempo ni los errores del modelo, que registran 0.',
      hbars(rows, { max: Math.max(...values, 1), format: (v) => num(v) }),
      table(['Serie', 'Salida (mediana)', 'Entrada (mediana)', 'Caché (mediana)', 'Tokens de salida por solución'],
        m.perSeries.map((one) => [idName(one.id), num(one.tokensOut.median), num(one.tokensIn.median), num(one.tokensCache.median), num(one.tokensPerSolved)])),
      'los tokens por solución cuentan todo lo gastado, también en las ejecuciones que fallan; no dicen cuánto cuesta una solución concreta.');
  },
  eficiencia(m, ctx) {
    const points = m.perSeries.map((one, i) => ({
      label: idName(one.id), color: ctx.colorOf(one), x: one.tokensPerSolved, y: one.rate?.value, low: one.rate?.low, high: one.rate?.high,
    })).filter((p) => finite(p.x) && finite(p.y));
    const missing = m.perSeries.filter((one) => !finite(one.tokensPerSolved)).map((one) => idName(one.id));
    return section(ctx, 'eficiencia', 'Eficiencia',
      'Capacidad (eje vertical) contra el coste en tokens de salida por solución (eje horizontal). Más arriba y más a la izquierda es resolver más gastando menos.',
      points.length ? scatter(points) : `<p class="what">${NONE}</p>`,
      table(['Serie', 'Resueltas', 'Tokens por solución', 'Segundos por solución'],
        m.perSeries.map((one) => [idName(one.id), pct(one.rate?.value), num(one.tokensPerSolved), num(one.secPerSolved, 0)])),
      missing.length
        ? `${missing.join(', ')} no resolvió nada y no aparece en el gráfico; los puntos no llevan ranking.`
        : 'los puntos no llevan ranking: la distancia entre dos puntos solo cuenta si sus intervalos verticales no se solapan.');
  },
  fallos(m, ctx) {
    const legendHtml = `<div class="legend">${FAIL_BUCKETS.map(([, label, fill]) => `<span><span class="sw" style="background:${fill}"></span>${esc(label)}</span>`).join('')}</div>`;
    return section(ctx, 'fallos', 'Fallos',
      'Las ejecuciones que no resolvieron, clasificadas por lo que se ve en el registro.',
      legendHtml + stacked(m.perSeries),
      table(['Serie', ...FAIL_BUCKETS.map(([, label]) => label), 'Resueltas con archivo final fallido'],
        m.perSeries.map((one) => [idName(one.id), ...FAIL_BUCKETS.map(([key]) => one.failures[key]), one.failures.finalFails])),
      'la clasificación es mecánica (tests pasados, fin de la ejecución) y no explica por qué falló el modelo.');
  },
  'por-tarea'(m, ctx) {
    return section(ctx, 'por-tarea', 'Por tarea',
      '✓ pasa · ~ tests parciales · ✗ no pasa · ⏱ cortada por tiempo. Debajo, de qué iba cada tarea y qué tests tiene.',
      '', matrix(m) + taskDetails(m),
      'una tarea que nadie resuelve puede ser difícil o puede estar mal planteada; con un intento por tarea no se distingue.');
  },
};

const MODEL_NOTE = 'suma de recuentos de ejecuciones (tarea × repetición): las suites no tienen la misma dificultad ni las mismas repeticiones, así que no se convierte en un porcentaje.';

function byModelSection(byModel) {
  const rows = [];
  const total = (row) => byModel.totals.find((one) => one.model === row.model && one.arm === row.arm);
  byModel.rows.forEach((row, i) => {
    rows.push([name(row.model), idName(row.series), label(row.group), `${row.solved} de ${row.n} ejecuciones`,
      row.rate ? `${pct(row.rate.low)} – ${pct(row.rate.high)}` : NONE]);
    const next = byModel.rows[i + 1];
    const sum = total(row);
    if (sum && !(next && next.model === row.model && next.arm === row.arm)) {
      rows.push([`Total del modelo ${name(row.model)}`, '', '', `${sum.solved} de ${sum.n} ejecuciones`, 'recuento']);
    }
  });
  const warn = byModel.warnings.map((text) => `<p class="warn">${esc(text.replace(/`/g, ''))}</p>`).join('');
  return `<section id="por-modelo"><h2>Por modelo</h2>
<p class="what">Cada serie con sus tareas resueltas, agrupadas por modelo. Una fila de total reúne las suites de un mismo modelo.</p>${warn}
${table(['Modelo', 'Serie', 'Grupo', 'Resueltas', 'Intervalo 95 %'], rows)}<p class="note">No se puede concluir: ${esc(MODEL_NOTE)}</p></section>`;
}

function configSection(config) {
  const groups = config
    ? config.groups.map(({ label: title, table: t }) => {
      const head = `<tr><th>Campo</th>${t.columns.map((column) => `<th>${esc(idName(column.id))}</th>`).join('')}</tr>`;
      const rows = t.rows.map((row) => `<tr${row.differs ? ' class="differs"' : ''}><td>${row.differs ? '≠ ' : ''}${esc(row.label)}</td>`
        + `${row.values.map((value) => `<td>${esc(value)}</td>`).join('')}</tr>`).join('');
      const differing = t.rows.filter((row) => row.differs).map((row) => row.label);
      const verdict = t.columns.length < 2 ? 'una sola serie: no hay con qué comparar'
        : differing.length ? `Diferencias: ${differing.join(', ')}` : 'Sin diferencias';
      return `<h3>${esc(label(title))}</h3><table class="cfg">${head}${rows}</table><p class="note">${esc(verdict)}</p>`;
    }).join('')
    : `<table class="cfg"><tr><th>Campo</th><th>Valor</th></tr><tr><td>Configuración</td><td>${NONE}</td></tr></table>`;
  return `<section id="configuracion"><h2>Configuración</h2>
<p class="what">Con qué se hizo cada serie: modelo, herramientas, preset, extensiones y skills, con versión y hash. Nunca rutas.</p>${groups}
<p class="note">No se puede concluir: un hash igual dice que es el mismo archivo, no que se comporte igual; que dos series difieran en un campo no dice cuál causó la diferencia de resultados.</p></section>`;
}

function groupHtml(group, ctx, analyses, titled) {
  const warnings = group.warnings.map((text) => `<p class="warn">${esc(text.replace(/`/g, ''))}</p>`).join('');
  const dropped = group.dropped.length
    ? `<p class="warn">Tareas descartadas por no estar en todas las series (${group.dropped.length}): ${esc(group.dropped.map(taskName).join(', '))}</p>` : '';
  const body = `${legend(group.perSeries, ctx)}${warnings}${dropped}\n${analyses.filter((one) => one !== 'configuracion').map((one) => BUILDERS[one](group, ctx)).join('\n')}`;
  if (!titled) return body;
  return `<div class="group" id="${ctx.prefix ? ctx.prefix.slice(0, -1) : 'g0'}"><h2 class="group-title">${esc(label(group.label))}</h2>
<p class="sub">${group.perSeries.length} series, ${group.tasks.length} tareas comunes.</p>
${body}</div>`;
}

// A bare metrics object (one group, the old shape) is a report with one untitled group.
function normalize(input) {
  if (Array.isArray(input.groups)) return { ...input, titled: true };
  const entities = [...new Set(input.perSeries.map(entityOf))];
  return { groups: [input], byModel: null, entities, titled: false };
}

export function renderReport(input, { analyses = ANALYSES, title = 'Comparación de modelos' } = {}) {
  const unknown = analyses.find((one) => !ANALYSES.includes(one));
  if (unknown !== undefined) throw new Error(`Análisis desconocido \`${unknown}\`: los válidos son ${ANALYSES.join(', ')}`);
  const report = normalize(input);
  if (report.entities.length > MAX_SERIES) throw new Error(`Se pueden comparar como máximo ${MAX_SERIES} series (modelo y rama) a la vez`);
  const many = report.groups.length > 1;
  const colorOf = (one) => `var(--s${(report.entities.indexOf(entityOf(one)) % MAX_SERIES) + 1})`;
  const groups = report.groups.map((group, i) => groupHtml(group, { colorOf, prefix: many ? `g${i}-` : '' }, analyses, report.titled)).join('\n');
  const totalSeries = report.groups.reduce((sum, group) => sum + group.perSeries.length, 0);
  const sub = many
    ? `${totalSeries} series en ${report.groups.length} grupos. Descriptivo: no ordena ni elige.`
    : `${totalSeries} series, ${report.groups[0].tasks.length} tareas comunes. Descriptivo: no ordena ni elige.`;
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>${CSS}</style></head><body>
<h1>${esc(title)}</h1>
<p class="sub">${sub}</p>
${report.byModel ? byModelSection(report.byModel) : ''}
${groups}
${analyses.includes('configuracion') ? configSection(report.config) : ''}
</body></html>
`;
}
