// What each series used, as a table of already-validated strings. This is the only
// place that reads manifest fields for the report: every value is checked against a
// strict expression or comes out `<oculto>`, and paths and `piArgs` are never read.
const HIDDEN = '<oculto>';
const NONE = 'sin datos';

const NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/;
const PACKAGE = /^(@[a-z0-9._-]+\/)?[a-z0-9._-]{1,64}$/;
const VERSION = /^v?[0-9A-Za-z.+-]{1,32}$/;
const HASH = /^[0-9a-f]{8,128}$/;
const QUANT = /^[A-Za-z0-9_.-]{1,24}$/;
const SAMPLING = /^[a-z_]{1,24} -?[0-9.]{1,12}$/;

const missing = (value) => value === undefined || value === null;
const safe = (value, pattern) => {
  if (missing(value)) return NONE;
  return typeof value === 'string' && pattern.test(value) ? value : HIDDEN;
};
const whole = (value, unit = '') => (missing(value) ? NONE : Number.isFinite(value) ? `${value}${unit}` : HIDDEN);
const hash12 = (value) => (missing(value) ? HIDDEN : typeof value === 'string' && HASH.test(value) ? value.slice(0, 12) : HIDDEN);

function list(items, known, one) {
  if (!items.length) return known ? 'ninguna' : NONE;
  return items.map(one).join('; ');
}

const FIELDS = [
  ['Modelo', (s) => safe(s.model, NAME)],
  ['Huella del modelo', (s) => (missing(s.config.model.digest) ? NONE : hash12(s.config.model.digest))],
  ['Cuantización', (s) => safe(s.config.model.quantization, QUANT)],
  ['Contexto', (s) => whole(s.config.model.contextLength)],
  ['Muestreo', (s) => {
    const { parameters } = s.config.model;
    if (!Array.isArray(parameters)) return NONE;
    const valid = parameters.filter((one) => typeof one === 'string' && SAMPLING.test(one));
    return valid.length ? valid.join(', ') : NONE;
  }],
  ['pi', (s) => safe(s.config.pi, VERSION)],
  ['Ollama', (s) => safe(s.config.ollama, VERSION)],
  ['Node', (s) => safe(s.config.node, VERSION)],
  ['Banco', (s) => {
    const { commit, dirty } = s.config.bench ?? {};
    if (missing(commit)) return NONE;
    const short = typeof commit === 'string' && HASH.test(commit) ? commit.slice(0, 8) : HIDDEN;
    return dirty === true ? `${short} (sucio)` : short;
  }],
  ['Brazo', (s) => safe(s.arm, NAME)],
  ['Preset', (s) => safe(s.config.armInfo.preset, NAME)],
  ['Razonamiento', (s) => safe(s.config.armInfo.thinking ?? s.settings.thinking, NAME)],
  ['Respuesta automática', (s) => (typeof s.config.armInfo.autoReply === 'boolean' ? (s.config.armInfo.autoReply ? 'sí' : 'no') : NONE)],
  ['Herramientas', (s) => {
    const { tools } = s.config.armInfo;
    return Array.isArray(tools) ? tools.map((one) => safe(one, NAME)).join(', ') || 'ninguna' : NONE;
  }],
  ['Enunciado', (s) => (missing(s.promptVersion) ? NONE : `v${whole(s.promptVersion)} ${missing(s.promptVariant) ? 'por defecto' : safe(s.promptVariant, NAME)}`)],
  ['Límite de tiempo', (s) => whole(s.settings.timeLimitSec, ' s')],
  ['Tiempo de comando', (s) => whole(s.settings.commandTimeoutSec, ' s')],
  ['Repeticiones', (s) => whole(s.settings.reps)],
  ['Extensiones', (s) => list(s.config.armInfo.extensions ?? [], s.config.armInfo.known,
    (one) => `${safe(one.package, PACKAGE)} ${safe(one.version, VERSION)} (${hash12(one.hash)})`)],
  ['Skills', (s) => list(s.config.armInfo.skills ?? [], s.config.armInfo.known,
    (one) => `${safe(one.name, NAME)} (${hash12(one.hash)})`)],
];

/** One column per series, one row per field; `differs` when not all the values are the same. */
export function configTable(series) {
  return {
    columns: series.map((one) => ({ id: String(one.id) })),
    rows: FIELDS.map(([label, read]) => {
      const values = series.map(read);
      return { label, values, differs: new Set(values).size > 1 };
    }),
  };
}
