// Ollama's own API, for what the bench asks of it outside the runs: the model's
// parameters, the server's version, what is loaded and with what context, and loading a model ahead.
// Whether Ollama is still generating is asked of the proxy (`waitIdle`), which
// sees every request of a run.
import { BenchBreakdown } from './errors.mjs';

export const DEFAULT_BASE_URL = 'http://127.0.0.1:11434';
// Loading a large model from disk can take minutes.
const WARM_TIMEOUT_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 30 * 1000;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

async function call(path, { baseUrl = DEFAULT_BASE_URL, body, timeoutMs = TIMEOUT_MS } = {}) {
  const url = new URL(path, baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`);
  const init = body === undefined ? { method: 'GET' }
    : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
  let response;
  let text;
  try {
    response = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
    text = await response.text();
  } catch (error) {
    throw new BenchBreakdown(`Ollama no responde en ${url.href}: ${error.cause?.code ?? error.message}`);
  }
  if (!response.ok) throw new BenchBreakdown(`Ollama respondió ${response.status} a /${path}: ${text.slice(0, 300)}`);
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    // reported below
  }
  if (!isObject(value)) throw new BenchBreakdown(`Ollama no devolvió un objeto JSON en /${path}`);
  return value;
}

/** `/api/show`: `{digest?, parameters, quantization}` of the model `name` (without `ollama/`). */
export async function showModel(name, { baseUrl } = {}) {
  const info = await call('api/show', { baseUrl, body: { model: name } });
  return {
    ...(typeof info.digest === 'string' ? { digest: info.digest } : {}),
    parameters: typeof info.parameters === 'string' ? info.parameters : '',
    quantization: info.details?.quantization_level ?? null,
  };
}

/** `/api/version`: the version of the server that is running, which may not be the installed app's. */
export async function ollamaVersion({ baseUrl } = {}) {
  const { version } = await call('api/version', { baseUrl });
  if (typeof version !== 'string' || !version) throw new BenchBreakdown('Ollama no informa su versión en /api/version');
  return version;
}

/** `/api/ps`: the models loaded now, `[{name, digest, context_length}]`. */
export async function loadedModels({ baseUrl } = {}) {
  const { models } = await call('api/ps', { baseUrl });
  if (!Array.isArray(models)) throw new BenchBreakdown('Ollama no devolvió la lista `models` en /api/ps');
  return models.filter(isObject).map(({ name, digest, context_length }) => ({ name, digest, context_length }));
}

/** Unloads `name` from memory (`keep_alive: 0`), what `ollama stop` does. */
export async function unload(name, { baseUrl } = {}) {
  await call('api/generate', { baseUrl, body: { model: name, keep_alive: 0 } });
}

/** `/api/tags`: the installed models, `[{name, bench}]` sorted by name. `bench` marks the `-bench` variants (fixed context). */
export async function listModels({ baseUrl } = {}) {
  const { models } = await call('api/tags', { baseUrl });
  if (!Array.isArray(models)) throw new BenchBreakdown('Ollama no devolvió la lista `models` en /api/tags');
  return models
    .filter((model) => isObject(model) && typeof model.name === 'string' && model.name)
    .map(({ name }) => ({ name, bench: name.split(':')[0].endsWith('-bench') }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

const namesBut = (models, name) => models.map((model) => model.name).filter((other) => other !== name);

/** The names of the loaded models other than `name`. */
export const otherModels = async (name, { baseUrl } = {}) => namesBut(await loadedModels({ baseUrl }), name);

// Another model takes memory and GPU, and its runner's settings would be read as ours.
export const otherModelsMessage = (names) => `Ollama tiene cargado otro modelo además del del experimento, y falsearía `
  + `las medidas: detenlo con ${names.map((name) => `\`ollama stop ${name}\``).join(' y ')}`;

/**
 * Loads `name` with an empty `/api/generate` and reads from `/api/ps` its
 * effective context and the `others` loaded with it.
 */
export async function warm(name, { baseUrl } = {}) {
  await call('api/generate', { baseUrl, body: { model: name }, timeoutMs: WARM_TIMEOUT_MS });
  const models = await loadedModels({ baseUrl });
  const entry = models.find((model) => model.name === name);
  if (!entry) throw new BenchBreakdown(`Ollama no muestra \`${name}\` cargado tras precargarlo`);
  if (!Number.isInteger(entry.context_length) || entry.context_length <= 0) {
    throw new BenchBreakdown(`Ollama no informa el contexto efectivo de \`${name}\``);
  }
  return { contextLength: entry.context_length, digest: entry.digest, others: namesBut(models, name) };
}
