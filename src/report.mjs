// The partial report and CSV of an experiment, and the folder to publish.
//
// Descriptive only: it never compares the arms. What is published is built from
// a list of fields: never dialog titles, extension error text, sessions,
// solutions or the bench's log.
//
// Results are read here and not with `openStore`, which removes `*.partial`
// folders: a report made while the experiment runs would delete a save under way.
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { join } from 'node:path';
import { plan } from './matrix.mjs';

const TIMED_OUT = 'sin_tiempo';
// Both record zero tokens for the answer that failed.
const NO_TOKENS = [TIMED_OUT, 'error_modelo'];
const HIDDEN = '<oculto>';
const NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const NONE = '—';

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    throw new Error(`No se puede leer ${path}: ${error.code ?? error.message}`);
  }
};

/** `{manifest, fingerprint, records}` of the results in `dir`, or null. Writes nothing. */
export function readResults(dir) {
  const path = join(dir, 'manifest.json');
  if (!existsSync(path)) return null;
  const { manifest, fingerprint } = readJson(path);
  const records = [];
  // runs/<suite>/<task>/r<rep>/<arm>/record.json
  const visit = (folder, parts) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.endsWith('.partial')) continue;
      const child = join(folder, entry.name);
      const key = [...parts, entry.name];
      if (key.length < 4) visit(child, key);
      else {
        const record = readJson(join(child, 'record.json'));
        if (record?.key !== key.join('/')) throw new Error(`${join(child, 'record.json')} no es de esa ejecución`);
        records.push(record);
      }
    }
  };
  const runs = join(dir, 'runs');
  if (existsSync(runs)) visit(runs, []);
  records.sort((a, b) => String(a.finishedAt).localeCompare(String(b.finishedAt)));
  return { manifest, fingerprint, records };
}

// ---- figures ----

const armIds = (experiment) => experiment.values.map(String);
const blockOf = (record) => `${record.suite}/${record.task}/r${record.rep}`;
const totalRuns = (experiment) => plan(experiment, armIds(experiment).map((id) => ({ id }))).length;

/** The records of the blocks (task and repetition) that have every arm. */
export function completeBlocks(records, arms) {
  const seen = new Map();
  for (const record of records) {
    if (!seen.has(blockOf(record))) seen.set(blockOf(record), new Set());
    seen.get(blockOf(record)).add(record.arm);
  }
  return records.filter((record) => arms.includes(record.arm) && arms.every((arm) => seen.get(blockOf(record)).has(arm)));
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const sum = (values) => values.reduce((total, value) => total + value, 0);
const passes = (record) => record.deliverable === 'pasa';
// A run cut by the time limit, or by a model error, has no tokens for the answer it was writing.
const withTokens = (records) => records.filter((record) => !NO_TOKENS.includes(record.end));

// A run that passes only with its final file has no first pass time: all of it.
const firstPassSec = (record, limit) => (passes(record) ? (record.firstPassMs ?? record.wallMs) / 1000 : limit);

export function summarize(records, experiment) {
  const arms = armIds(experiment);
  const counted = completeBlocks(records, arms);
  const byArm = Object.fromEntries(arms.map((arm) => {
    const own = counted.filter((record) => record.arm === arm);
    return [arm, {
      n: own.length,
      passRate: mean(own.map((record) => (passes(record) ? 1 : 0))),
      timedOut: own.filter((record) => record.end === TIMED_OUT).length,
      medianFirstPassSec: median(own.map((record) => firstPassSec(record, experiment.timeLimitSec))),
      medianTokensOut: median(withTokens(own).map((record) => record.metrics.tokensOut)),
      medianBestBytes: median(own.filter(passes).map((record) => record.bestBytes)),
      meanScore: mean(own.map((record) => (passes(record) ? record.score : 0))),
      dialogs: sum(own.map((record) => record.dialogs.length)),
      nudges: sum(own.map((record) => record.nudges)),
    }];
  }));
  return { done: records.filter((record) => arms.includes(record.arm)).length, total: totalRuns(experiment), byArm };
}

// ---- CSV ----

// Names come from the session, which the run can write: anything odd is hidden.
const safeNames = (names, known) => [...new Set((names ?? [])
  .map((name) => (typeof name === 'string' && NAME.test(name) && (!known || known.includes(name)) ? name : HIDDEN)))];

const seconds = (ms) => (ms === null || ms === undefined ? null : ms / 1000);

const COLUMNS = [
  ['suite', (r) => r.suite],
  ['task', (r) => r.task],
  ['rep', (r) => r.rep],
  ['arm', (r) => r.arm],
  ['end', (r) => r.end],
  ['deliverable', (r) => r.deliverable],
  ['final_pass', (r) => r.finalPass],
  ['first_pass_sec', (r) => seconds(r.firstPassMs)],
  ['best_bytes', (r) => r.bestBytes],
  ['score', (r) => r.score],
  ['tests_passed', (r) => r.testsPassed],
  ['tests_total', (r) => r.testsTotal],
  ['wall_sec', (r) => seconds(r.wallMs)],
  ['grading_sec', (r) => seconds(r.gradingMs)],
  ['slow_grading', (r) => r.slowGrading],
  ['model_sec', (r) => seconds(r.metrics?.modelMs)],
  ['tool_sec', (r) => seconds(r.metrics?.toolMs)],
  ['tokens_in', (r) => r.metrics?.tokensIn],
  ['tokens_out', (r) => r.metrics?.tokensOut],
  ['tokens_cache', (r) => r.metrics?.tokensCache],
  ['turns', (r) => r.metrics?.turns],
  ['tool_calls', (r) => r.metrics?.toolCalls],
  ['tool_errors', (r) => r.metrics?.toolErrors],
  ['skills_read', (r) => safeNames(r.metrics?.skillsRead, r.metrics?.loadedSkills ?? []).join(' ')],
  ['dialogs', (r) => r.dialogs?.length ?? 0],
  ['nudges', (r) => r.nudges],
  ['extension_errors', (r) => r.extensionErrors?.length ?? 0],
  ['attempt', (r) => r.attempt],
  ['finished_at', (r) => r.finishedAt],
];
// Free text that may hold paths: only in the local CSV.
const PRIVATE_COLUMNS = [['dialog_titles', (r) => (r.dialogs ?? []).map((dialog) => dialog.title ?? '').join('\n')]];

// A text that a spreadsheet would run as a formula gets a leading quote; numbers never do.
const field = (value) => {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** One row per run (RFC 4180). With `publish`, without the free text. */
export function toCsv(records, { publish = false } = {}) {
  const columns = publish ? COLUMNS : [...COLUMNS, ...PRIVATE_COLUMNS];
  const rows = [columns.map(([name]) => name), ...records.map((record) => columns.map(([, read]) => read(record)))];
  return rows.map((row) => `${row.map(field).join(',')}\r\n`).join('');
}

// ---- Markdown ----

const cell = (value) => String(value ?? NONE).replaceAll('<', '&lt;').replaceAll('|', '\\|').replace(/\s+/g, ' ');
const code = (value) => (value === null || value === undefined || value === '' ? NONE : `\`${String(value).replaceAll('`', "'")}\``);
const codes = (values) => (values.length ? values.map(code).join(', ') : 'ninguna');
const row = (cells) => `| ${cells.map(cell).join(' | ')} |`;
const table = (header, rows) => [row(header), `|${header.map(() => '---|').join('')}`, ...rows.map(row)];
const number = (value, digits = 1) => (value === null || value === undefined ? NONE : String(Number(value.toFixed(digits))));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function summaryLines(manifest, records) {
  const { experiment } = manifest;
  const arms = armIds(experiment);
  const { done, total, byArm } = summarize(records, experiment);
  const counted = completeBlocks(records, arms);
  const outside = done - counted.length;
  const perArm = byArm[arms[0]].n;
  const own = (arm) => counted.filter((record) => record.arm === arm);
  const figures = [
    ['Ejecuciones hechas', (arm) => records.filter((record) => record.arm === arm).length],
    ['Ejecuciones en el resumen', (arm) => byArm[arm].n],
    ['Pasan', (arm) => (byArm[arm].n ? `${number(byArm[arm].passRate * 100, 0)} % (${own(arm).filter(passes).length} de ${byArm[arm].n})` : NONE)],
    ['Cortadas por el límite de tiempo', (arm) => byArm[arm].timedOut],
    ['Mediana hasta pasar (s)', (arm) => number(byArm[arm].medianFirstPassSec)],
    ['Mediana de tokens de salida', (arm) => `${number(byArm[arm].medianTokensOut)} (${withTokens(own(arm)).length} de ${byArm[arm].n})`],
    ['Mediana de bytes (tareas que pasó cada rama)', (arm) => number(byArm[arm].medianBestBytes)],
    ['Puntaje medio', (arm) => number(byArm[arm].meanScore, 3)],
    ['Diálogos', (arm) => byArm[arm].dialogs],
    ['Respuestas automáticas', (arm) => byArm[arm].nudges],
  ];
  const lines = [];
  if (manifest.rehearsal) lines.push('**ENSAYO contra un Ollama falso: estos resultados no valen como medida.**', '');
  if (done < total) lines.push(`**INFORME PARCIAL: hechas ${done}/${total}. El experimento no está completo.**`, '');
  lines.push(
    `# ${experiment.name}`, '',
    `Ejecuciones hechas/total: ${done}/${total}.`, '',
    `Resumen descriptivo, con ${plural(perArm, 'ejecución', 'ejecuciones')} por rama de los bloques (tarea y repetición) que tienen todas las ramas. `
      + 'No compara las ramas ni elige entre ellas.',
  );
  if (outside) lines.push('', `${plural(outside, 'ejecución', 'ejecuciones')} en bloques incompletos: fuera del resumen, dentro del CSV.`);
  lines.push('', '## Por rama', '', ...table(['', ...arms], figures.map(([label, read]) => [label, ...arms.map(read)])), '',
    '- «pasa»: alguna copia guardada pasó dentro del límite de tiempo, con todos los tests; si además pasa el '
      + 'archivo final está en la columna `final_pass` del CSV.',
    `- Mediana hasta pasar: las ejecuciones que no pasan cuentan como el límite (${experiment.timeLimitSec} s). `
      + 'Si solo pasa el archivo final, cuenta la duración entera de la ejecución.',
    '- Puntaje: (mejor tamaño publicado / bytes)², y 0 para las que no pasan. Es aproximado respecto de la tabla pública: '
      + 'el envoltorio del juez original no está publicado.',
    '- Mediana de bytes: solo las ejecuciones que pasan, así que cada rama la calcula sobre las tareas que ella pasó; '
      + 'las ramas no se pueden comparar en ella salvo que hayan pasado las mismas.',
    `- Mediana de tokens de salida: sin las ejecuciones \`${TIMED_OUT}\` ni \`error_modelo\` (entre paréntesis, cuántas cuentan), `
      + 'que registran 0 tokens para la respuesta que falló, y no se mezclan.');
  return lines;
}

/** The summary: progress and one column per arm. */
export const summaryMarkdown = (manifest, records) => `${summaryLines(manifest, records).join('\n')}\n`;

function runLines(manifest, records) {
  const counted = new Set(completeBlocks(records, armIds(manifest.experiment)));
  return ['## Por ejecución', '', ...table(
    ['Tarea', 'Rep', 'Rama', 'En el resumen', 'Fin', 'Entrega', 'Hasta pasar (s)', 'Bytes', 'Puntaje', 'Duración (s)',
      'Calificación lenta (> 20 s)', 'Tokens de salida', 'Diálogos', 'Respuestas automáticas', 'Errores de extensión', 'Intento'],
    records.map((r) => [r.task, r.rep, r.arm, counted.has(r) ? 'sí' : 'no', r.end, r.deliverable,
      number(seconds(r.firstPassMs)), r.bestBytes, number(r.score, 3), number(seconds(r.wallMs)), r.slowGrading ? 'sí' : 'no', r.metrics?.tokensOut,
      r.dialogs?.length ?? 0, r.nudges, r.extensionErrors?.length ?? 0, r.attempt]),
  )];
}

// Every different set that the runs of an arm loaded.
function loaded(records, arm, key) {
  const sets = records.filter((record) => record.arm === arm).map((record) => codes(safeNames(record.metrics?.[key])));
  return sets.length ? [...new Set(sets)].join(' / ') : 'sin ejecuciones';
}

function reproducibilityLines(manifest, records) {
  const { experiment, model = {}, bench = {}, grader = {}, machine = {} } = manifest;
  const output = model.maxOutputTokens ?? {};
  const memory = machine.memoryBytes ? `${number(machine.memoryBytes / 2 ** 30)} GiB` : NONE;
  const lines = [
    '## Reproducibilidad', '',
    `- Modelo: ${code(model.name)}, digest ${code(model.digest)}`,
    `- Cuantización: ${code(model.quantization)}`,
    `- Parámetros del modelo: ${codes(model.parameters ?? [])}`,
    `- Contexto efectivo: ${code(model.contextLength)} tokens`,
    `- Tokens de salida pedidos por respuesta: ${code(output.value)} (${output.source ?? NONE}).${manifest.api ? '' : ' Ollama no lo respeta: hay respuestas más largas (ver «Límites conocidos» del README).'}`,
    `- Razonamiento: ${code(experiment.fixed?.thinking)}`,
    `- Límite de tiempo por ejecución: ${code(experiment.timeLimitSec)} s; repeticiones: ${code(experiment.reps)}`,
    `- pi: ${code(manifest.pi?.version)}`,
    manifest.api ? `- API: ${code(manifest.api.provider)}` : `- Ollama: ${code(manifest.ollama?.version)}`,
    `- Banco: código ${code(bench.source)}, commit del primer arranque ${code(bench.commit)}${bench.dirty ? ' con cambios sin confirmar' : ''}`,
    ...(manifest.suites ?? []).map((suite) => `- Suite: ${code(suite.id)}, hash ${code(suite.hash)}, tareas `
      + `${codes(experiment.suites.find((one) => one.id === suite.id)?.tasks ?? [])}`),
    `- Prompt: versión ${code(manifest.prompt?.version)}`,
    grader.harness
      ? `- Grader: arnés ${code(grader.harness)}, ${code(grader.java)}; ${Object.entries(grader.rhino ?? {})
        .map(([version, jar]) => `Rhino ${version} ${code(jar.sha256)}`).join(', ')}. Límite local de 150 s por ejecución, no los 20 s del juez.`
      : '- Grader: el de la suite (ver su hash)',
    `- Equipo: ${code(machine.chip)}, ${memory}, macOS ${code(machine.macOS)}`,
  ];
  for (const arm of manifest.arms ?? []) {
    const extensions = (arm.extensions ?? []).map((e) => `${code(e.package ? `${e.package}@${e.version ?? '?'}` : e.path)} (hash ${code(e.hash)})`);
    const skills = (arm.skills ?? []).map((s) => `${code(s.name)} (hash ${code(s.hash)})`);
    lines.push('', `### Rama ${code(arm.id)}`, '',
      `- Preset ${code(arm.preset)}, razonamiento ${code(arm.thinking)}, respuesta automática ${code(arm.autoReply)}`,
      `- Extensiones declaradas: ${extensions.join(', ') || 'ninguna'}`,
      `- Skills declaradas: ${skills.join(', ') || 'ninguna'}`,
      `- Skills cargadas: ${loaded(records, arm.id, 'loadedSkills')}`,
      `- Herramientas cargadas: ${loaded(records, arm.id, 'loadedTools')}`);
  }
  return lines;
}

// ---- publishing ----

const escaped = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// What identifies the user or the machine in `text`, or null.
function leak(text, { home, identity }) {
  const homes = [home, existsSync(home) ? realpathSync.native(home) : home];
  if (homes.some((path) => path.length > 1 && text.includes(path)) || /\/Users\/|(?<![\w~.-])\/home\//.test(text)) {
    return 'una ruta de carpeta personal';
  }
  // Names of 3 letters only as whole words; shorter ones would match anything.
  const has = (name) => name.length >= 3
    && new RegExp(name.length > 3 ? escaped(name) : `\\b${escaped(name)}\\b`, 'i').test(text);
  if (has(identity.user)) return 'el nombre de usuario';
  if (has(identity.host) || has(identity.host.split('.')[0])) return 'el nombre del equipo';
  return null;
}

/**
 * Writes `resumen.md`, `corridas.csv` and `manifest.json` into `out`, which
 * must not exist or be empty. Nothing is written if any of them would name the
 * user, the machine or a home folder.
 */
export function publishReport(out, { manifest, fingerprint, records }, {
  home = homedir(), identity = { user: userInfo().username, host: hostname() },
} = {}) {
  if (manifest.rehearsal) throw new Error('Son resultados de un ensayo contra un Ollama falso: no se publican');
  if (existsSync(out) && readdirSync(out).length) throw new Error(`La carpeta ${out} no está vacía: elige una nueva`);
  const files = {
    'resumen.md': `${[
      ...summaryLines(manifest, records), '', ...runLines(manifest, records), '', ...reproducibilityLines(manifest, records),
    ].join('\n')}\n`,
    'corridas.csv': toCsv(records, { publish: true }),
    'manifest.json': `${JSON.stringify({ fingerprint, manifest }, null, 2)}\n`,
  };
  for (const [name, text] of Object.entries(files)) {
    const found = leak(text, { home, identity });
    if (found) throw new Error(`No se publica: ${name} contendría ${found}`);
  }
  mkdirSync(out, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(out, name), text);
}
