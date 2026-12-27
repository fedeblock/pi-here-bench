// The commercial APIs the bench can measure besides Ollama: where they are, how
// their key is read and which requests of a run may reach them. The model in a
// run is untrusted: without a limit here it could ask the provider to search the
// web or fetch an address for it, and leave the sandbox that way.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BenchBreakdown } from './errors.mjs';

// The same limits for every remote model, as the local ones had.
export const REMOTE_CONTEXT = 262144;
export const REMOTE_MAX_TOKENS = 16384;
// Chats one run may send to a paid API: well above any real run, so a model that
// loops or asks on its own cannot spend without end.
export const MAX_REMOTE_REQUESTS = 200;

/** Text from a run or an API with no control characters, so it cannot drive the terminal. */
export const plain = (text) => String(text ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');

// Whatever the request asked for, never more than the limit.
const capped = (value) => (Number.isInteger(value) && value > 0 ? Math.min(value, REMOTE_MAX_TOKENS) : REMOTE_MAX_TOKENS);

const BETAS = ['mid-conversation-output-config-2026-07-01', 'thinking-binding-controls-2026-08-01', 'inline-tools-2026-09-15'];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const only = (object, keys) => isObject(object) && Object.keys(object).every((key) => keys.includes(key));
const every = (list, test) => Array.isArray(list) && list.every((item) => isObject(item) && test(item));
const textOr = (content, test) => typeof content === 'string' || every(content, test);

// ---- what may be forwarded ----

const claudePart = (part) => part.type === 'text' || (part.type === 'image' && part.source?.type === 'base64');
const claudeBlock = (block) => claudePart(block) || ['thinking', 'redacted_thinking', 'tool_use'].includes(block.type)
  || (block.type === 'tool_result' && (block.content === undefined || textOr(block.content, claudePart)));

function anthropicBody(body) {
  return only(body, ['model', 'messages', 'max_tokens', 'stream', 'system', 'tools', 'tool_choice', 'thinking', 'output_config'])
    && (body.system === undefined || textOr(body.system, (part) => part.type === 'text'))
    && (body.tools === undefined || every(body.tools, (tool) => [undefined, 'custom'].includes(tool.type) && isObject(tool.input_schema)))
    && every(body.messages, (message) => only(message, ['role', 'content', 'output_config'])
      // A system message can add tools: only text there.
      && textOr(message.content, message.role === 'system' ? (part) => part.type === 'text' : claudeBlock));
}

const openaiTools = (tools) => every(tools, (tool) => ['function', 'custom'].includes(tool.type));
const openaiPart = (part) => ['input_text', 'output_text', 'refusal'].includes(part.type)
  || (part.type === 'input_image' && typeof part.image_url === 'string' && part.image_url.startsWith('data:') && !part.file_id);

function openaiItem(item) {
  switch (item.type) {
    case undefined:
    case 'message': return textOr(item.content, openaiPart);
    case 'additional_tools': return openaiTools(item.tools);
    case 'configuration_update': return only(item, ['type', 'reasoning']);
    case 'reasoning':
    case 'function_call':
    case 'custom_tool_call': return true;
    case 'function_call_output':
    case 'custom_tool_call_output': return textOr(item.output, openaiPart);
    default: return false;
  }
}

function openaiBody(body) {
  return only(body, ['model', 'input', 'instructions', 'stream', 'store', 'prompt_cache_key', 'max_output_tokens', 'tools', 'tool_choice',
    'parallel_tool_calls', 'reasoning', 'include', 'text'])
    && (body.tools === undefined || openaiTools(body.tools))
    && (body.include === undefined || (Array.isArray(body.include) && body.include.every((one) => one === 'reasoning.encrypted_content')))
    && every(body.input, openaiItem);
}

export const PROVIDERS = {
  anthropic: {
    upstream: 'https://api.anthropic.com',
    envKey: 'ANTHROPIC_API_KEY',
    basePath: '',
    chat: ['/v1/messages', '/v1/messages?beta=true'],
    headers(key, incoming = {}) {
      const betas = String(incoming['anthropic-beta'] ?? '').split(',').map((one) => one.trim()).filter((one) => BETAS.includes(one));
      return { 'x-api-key': key, 'anthropic-version': '2023-06-01', ...(betas.length ? { 'anthropic-beta': betas.join(',') } : {}) };
    },
    forward: (body) => (anthropicBody(body) ? { ...body, max_tokens: capped(body.max_tokens) } : null),
  },
  openai: {
    upstream: 'https://api.openai.com',
    envKey: 'OPENAI_API_KEY',
    basePath: '/v1',
    chat: ['/v1/responses'],
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    // Nothing of a run is kept on their side.
    forward: (body) => (openaiBody(body) ? { ...body, store: false, max_output_tokens: capped(body.max_output_tokens) } : null),
  },
};

/** `{provider, id}` of a remote model, or `null` if it is not one. */
export function remoteModel(model) {
  const [, provider, id] = /^([a-z]+)\/(.+)$/.exec(model ?? '') ?? [];
  return Object.hasOwn(PROVIDERS, provider ?? '') ? { provider, id } : null;
}

/** The key of a provider: from the environment, else from `experiments/.env`. */
export function apiKey(provider, { env = process.env, root }) {
  const name = PROVIDERS[provider].envKey;
  if (env[name]) return env[name];
  const file = join(root, 'experiments', '.env');
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw new BenchBreakdown(`No se puede leer ${file}: ${error.code}`, { fatal: true });
  }
  const line = new RegExp(`^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=[ \\t]*(.*?)[ \\t\\r]*$`, 'm').exec(text);
  const value = line?.[1].replace(/^(["'])(.*)\1$/, '$2');
  if (!value) throw new BenchBreakdown(`Falta ${name}: ponla en ${file} o en el entorno`, { fatal: true });
  return value;
}

/** The models.json of a run: pi's own catalogue, through the proxy, with no real key: `token` only opens that proxy. */
export function remoteModels({ provider, id }, contextWindow, port, token) {
  return {
    providers: {
      [provider]: {
        baseUrl: `http://127.0.0.1:${port}${PROVIDERS[provider].basePath}`,
        apiKey: token,
        modelOverrides: { [id]: { contextWindow, maxTokens: REMOTE_MAX_TOKENS } },
      },
    },
  };
}

/** Asks the provider for the model: free, and it fails early on a bad key or name. */
export async function verifyModel({ provider, id }, key, { upstream = PROVIDERS[provider].upstream } = {}) {
  let response;
  try {
    response = await fetch(new URL(`/v1/models/${encodeURIComponent(id)}`, upstream), {
      headers: PROVIDERS[provider].headers(key), signal: AbortSignal.timeout(30000),
    });
  } catch (error) {
    throw new BenchBreakdown(`${provider} no responde: ${error.cause?.code ?? error.name}`, { fatal: true });
  }
  await response.body?.cancel();
  if (!response.ok) throw new BenchBreakdown(`${provider} respondió ${response.status} al pedir el modelo \`${id}\`: revisa la clave y el nombre`, { fatal: true });
}

// What a provider says when the trouble is its own, sent inside a good response.
const API_TROUBLE = /overloaded|rate.?limit|api_error|server.?error|server had an error|insufficient_quota|service.?unavailable|timed? ?out|terminated/i;

/** A model error caused by the API (quota, key, refused request) must not count against the model. */
export function checkRemote(end, proxy, message = '') {
  if (end !== 'error_modelo') return;
  const failure = proxy?.failure?.();
  if (failure) throw new BenchBreakdown(`La API respondió ${failure.status}: ${plain(failure.message)}`, { fatal: [401, 403, 404].includes(failure.status) });
  // The bench's own refusal: retried, but never fatal, since anything in a run can cause one.
  const refusal = proxy?.refusal?.();
  if (refusal) throw new BenchBreakdown(`El banco rechazó una petición: ${plain(refusal)}`);
  if (proxy?.remote && API_TROUBLE.test(message)) throw new BenchBreakdown(`Fallo de la API: ${plain(message).slice(0, 300)}`);
}

/** The field and type names of a refused request, to see why; never its content. */
export function describeBody(raw) {
  try {
    const body = JSON.parse(raw.toString('utf8'));
    const types = new Set();
    JSON.stringify(body, (key, value) => {
      if (key === 'type' && typeof value === 'string' && /^[\w-]{1,60}$/.test(value)) types.add(value);
      return value;
    });
    return `campos ${Object.keys(body).filter((key) => /^[\w-]{1,60}$/.test(key)).join(', ')}; tipos ${[...types].join(', ')}`;
  } catch {
    return 'cuerpo ilegible';
  }
}
