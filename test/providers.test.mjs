// Commercial providers: every test talks to a fake API on this machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseExperiment } from '../src/experiment.mjs';
import { apiKey, checkRemote, MAX_REMOTE_REQUESTS, plain, remoteModel, remoteModels, verifyModel } from '../src/providers.mjs';
import { startProxy } from '../src/proxy.mjs';

const experiment = (model) => ({
  name: 'x', suites: [{ id: 'codegolf-js', tasks: ['01'] }], reps: 1, timeLimitSec: 60,
  fixed: { model, thinking: 'medium', autoReply: false }, variable: 'preset', values: ['bare'], reference: 'bare',
});

test('an experiment may name an Anthropic or OpenAI model, nothing else new', () => {
  for (const model of ['anthropic/claude-haiku-5-5', 'openai/gpt-5-nano']) assert.equal(parseExperiment(experiment(model)).fixed.model, model);
  assert.throws(() => parseExperiment(experiment('google/gemini')), /fixed\.model/);
});

test('a model name splits into provider and id; ollama is not remote', () => {
  assert.deepEqual(remoteModel('openai/gpt-5-nano'), { provider: 'openai', id: 'gpt-5-nano' });
  assert.equal(remoteModel('ollama/x:1b'), null);
});

test('the key comes from the environment, else from experiments/.env, and its absence is said', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'phb-key-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  assert.throws(() => apiKey('openai', { env: {}, root }), /OPENAI_API_KEY/);
  mkdirSync(join(root, 'experiments'));
  writeFileSync(join(root, 'experiments', '.env'), '# c\nexport OPENAI_API_KEY="from-file"\nANTHROPIC_API_KEY=a-file\n');
  assert.equal(apiKey('openai', { env: {}, root }), 'from-file');
  assert.equal(apiKey('anthropic', { env: {}, root }), 'a-file');
  assert.equal(apiKey('openai', { env: { OPENAI_API_KEY: 'from-env' }, root }), 'from-env');
});

test('models.json of a remote run has a placeholder key, the proxy and equal limits', () => {
  assert.deepEqual(remoteModels({ provider: 'openai', id: 'gpt-5-nano' }, 262144, 5000, 'tok'), {
    providers: { openai: { baseUrl: 'http://127.0.0.1:5000/v1', apiKey: 'tok', modelOverrides: { 'gpt-5-nano': { contextWindow: 262144, maxTokens: 16384 } } } },
  });
  assert.equal(remoteModels({ provider: 'anthropic', id: 'm' }, 1, 5000, 'tok').providers.anthropic.baseUrl, 'http://127.0.0.1:5000');
});

async function fakeApi(t, status = 200) {
  const seen = [];
  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push({ line: `${req.method} ${req.url}`, headers: req.headers, body: chunks.length ? JSON.parse(Buffer.concat(chunks)) : null });
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end('{}');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { seen, url: `http://127.0.0.1:${server.address().port}` };
}

async function setup(t, provider, status) {
  const api = await fakeApi(t, status);
  const proxy = await startProxy({ model: 'm', provider, apiKey: 'REAL-KEY', upstream: api.url });
  t.after(() => proxy.close());
  const post = (path, body, headers = {}) => fetch(`http://127.0.0.1:${proxy.port}${path}`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${proxy.token}`, ...headers }, body: JSON.stringify(body),
  }).then(async (r) => { await r.text(); return r.status; });
  return { api, proxy, post };
}

const user = (content) => ({ role: 'user', content });
const clientTool = { name: 'bash', description: 'd', input_schema: { type: 'object' } };
const claude = (extra = {}) => ({ model: 'm', max_tokens: 16384, stream: true, messages: [user([{ type: 'text', text: 'hola' }])], tools: [clientTool], ...extra });
const gpt = (extra = {}) => ({ model: 'm', stream: true, store: false, input: [user([{ type: 'input_text', text: 'hola' }])], tools: [{ type: 'function', name: 'bash' }], ...extra });

test('anthropic: the real key and only known beta headers go out; the run cannot send its own', async (t) => {
  const { api, proxy, post } = await setup(t, 'anthropic');
  assert.equal(await post('/v1/messages?beta=true', claude(), { 'x-api-key': proxy.token, 'anthropic-beta': 'inline-tools-2026-09-15,mcp-client-2025-11-20' }), 200);
  assert.equal(api.seen[0].line, 'POST /v1/messages?beta=true');
  assert.equal(api.seen[0].headers['x-api-key'], 'REAL-KEY');
  assert.equal(api.seen[0].headers['anthropic-version'], '2023-06-01');
  assert.equal(api.seen[0].headers['anthropic-beta'], 'inline-tools-2026-09-15');
});

test('anthropic: tool turns, thinking and the effort message pass', async (t) => {
  const { post } = await setup(t, 'anthropic');
  const messages = [
    user('hola'),
    { role: 'system', content: [], output_config: { effort: 'medium' } },
    { role: 'assistant', content: [{ type: 'thinking', thinking: 't', signature: 's' }, { type: 'tool_use', id: '1', name: 'write', input: { type: 'url', source: { type: 'url' } } }] },
    user([{ type: 'tool_result', tool_use_id: '1', content: [{ type: 'text', text: 'ok' }] }]),
  ];
  const placeholder = { name: '__p__', description: 'd', input_schema: { type: 'object' }, defer_loading: true };
  assert.equal(await post('/v1/messages', claude({ messages, tools: [clientTool, placeholder] })), 200);
});

test('anthropic: nothing that makes the provider act or fetch on its own', async (t) => {
  const { api, post } = await setup(t, 'anthropic');
  const bad = [
    claude({ tools: [{ type: 'web_search_20260318', name: 'web_search' }] }),
    claude({ mcp_servers: [{ type: 'url', url: 'https://x.test' }] }),
    claude({ container: 'c' }),
    claude({ messages: [user([{ type: 'image', source: { type: 'url', url: 'https://x.test/?q=secret' } }])] }),
    claude({ messages: [user([{ type: 'tool_result', tool_use_id: '1', content: [{ type: 'document', source: { type: 'url', url: 'u' } }] }])] }),
    claude({ messages: [{ role: 'system', content: [{ type: 'tool_addition', tool: { type: 'web_fetch_20260318' } }] }] }),
    claude({ model: 'claude-opus-5-6' }),
  ];
  for (const body of bad) assert.equal(await post('/v1/messages', body), 403);
  assert.equal(await post('/v1/files', claude()), 403);
  assert.equal(api.seen.length, 0);
});

test('openai: the run\'s authorization is replaced and store is off', async (t) => {
  const { api, post } = await setup(t, 'openai');
  const input = [
    { type: 'additional_tools', role: 'developer', tools: [{ type: 'function', name: 'bash' }] },
    { role: 'developer', content: 'sistema' },
    user([{ type: 'input_text', text: 'hola' }]),
    { type: 'configuration_update', reasoning: { effort: 'medium' } },
    { type: 'reasoning', encrypted_content: 'x', summary: [] },
    { type: 'function_call', call_id: '1', name: 'bash', arguments: '{}' },
    { type: 'function_call_output', call_id: '1', output: 'ok' },
  ];
  assert.equal(await post('/v1/responses', gpt({ input, store: true }), {}), 200);
  assert.equal(api.seen[0].headers.authorization, 'Bearer REAL-KEY');
  assert.equal(api.seen[0].body.store, false);
});

test('openai: no hosted tools, remote files or stored conversations', async (t) => {
  const { api, post } = await setup(t, 'openai');
  const bad = [
    gpt({ tools: [{ type: 'web_search' }] }),
    gpt({ input: [{ type: 'additional_tools', role: 'developer', tools: [{ type: 'code_interpreter' }] }] }),
    gpt({ input: [user([{ type: 'input_image', image_url: 'https://x.test/?q=secret' }])] }),
    gpt({ input: [user([{ type: 'input_file', file_url: 'https://x.test/a' }])] }),
    gpt({ input: [{ type: 'function_call_output', call_id: '1', output: [{ type: 'input_file', file_url: 'u' }] }] }),
    gpt({ input: [{ type: 'item_reference', id: 'r' }] }),
    gpt({ previous_response_id: 'r' }),
    gpt({ background: true }),
  ];
  for (const body of bad) assert.equal(await post('/v1/responses', body), 403);
  assert.equal(api.seen.length, 0);
});

test('a remote error or refusal is remembered; a good answer clears it', async (t) => {
  const bad = await setup(t, 'openai', 401);
  assert.equal(bad.proxy.failure(), null);
  await bad.post('/v1/responses', gpt());
  assert.equal(bad.proxy.failure().status, 401);
  const refused = await setup(t, 'openai');
  await refused.post('/v1/responses', gpt({ background: true }));
  assert.equal(refused.proxy.failure(), null); // the bench's own refusal is not the provider's answer
  assert.ok(refused.proxy.refusal());
  await refused.post('/v1/responses', gpt());
  assert.equal(refused.proxy.refusal(), null);
});

test('the key and the model are checked before anything runs, without saying the key', async (t) => {
  const good = await fakeApi(t);
  await verifyModel({ provider: 'anthropic', id: 'm' }, 'REAL-KEY', { upstream: good.url });
  assert.equal(good.seen[0].line, 'GET /v1/models/m');
  const bad = await fakeApi(t, 401);
  await assert.rejects(verifyModel({ provider: 'openai', id: 'm' }, 'REAL-KEY', { upstream: bad.url }),
    (error) => /401/.test(error.message) && !error.message.includes('REAL-KEY'));
});

test('a run that ended in a model error after an API failure is a bench fault, not a result', () => {
  const proxy = (status) => ({ failure: () => (status ? { status, message: 'x' } : null) });
  assert.throws(() => checkRemote('error_modelo', proxy(429)), (e) => e.name === 'BenchBreakdown' && !e.fatal);
  assert.throws(() => checkRemote('error_modelo', proxy(401)), (e) => e.fatal);
  checkRemote('error_modelo', proxy(null));
  checkRemote('terminó', proxy(429));
});

test('an empty key line never takes the next line, so no key goes to the other provider', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'phb-key-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'experiments'));
  writeFileSync(join(root, 'experiments', '.env'), 'ANTHROPIC_API_KEY=\nOPENAI_API_KEY=sk-openai\n');
  assert.throws(() => apiKey('anthropic', { env: {}, root }), /ANTHROPIC_API_KEY/);
});

test('an overload sent inside a good response is a bench fault too, only for a remote run', () => {
  const remote = { remote: true, failure: () => null };
  for (const text of ['{"type":"error","error":{"type":"overloaded_error"}}', 'Rate limit reached', 'server_error: The server had an error', 'insufficient_quota']) {
    assert.throws(() => checkRemote('error_modelo', remote, text), (e) => e.name === 'BenchBreakdown' && !e.fatal);
  }
  checkRemote('error_modelo', remote, 'The model produced an invalid tool call');
  checkRemote('error_modelo', { remote: false, failure: () => null }, 'overloaded');
  checkRemote('terminó', remote, 'overloaded');
});

test('a refusal by the bench names the types it saw, never their content', async (t) => {
  const { proxy, post } = await setup(t, 'openai');
  await post('/v1/responses', gpt({ input: [{ type: 'item_reference', id: 'secreto' }] }));
  assert.match(proxy.refusal(), /item_reference/);
  assert.ok(!proxy.refusal().includes('secreto'));
});

test('without the token of this proxy nothing is forwarded, so no other process can spend the key', async (t) => {
  for (const [provider, path, body] of [['openai', '/v1/responses', gpt()], ['anthropic', '/v1/messages', claude()]]) {
    const { api, proxy, post } = await setup(t, provider);
    assert.equal(await post(path, body, { authorization: 'Bearer bench' }), 401);
    assert.equal(await post(path, body, { authorization: '', 'x-api-key': 'x'.repeat(proxy.token.length) }), 401);
    assert.equal(api.seen.length, 0);
    assert.equal(proxy.failure(), null);
  }
  const a = await setup(t, 'openai');
  const b = await setup(t, 'openai');
  assert.ok(a.proxy.token.length >= 32 && a.proxy.token !== b.proxy.token);
});

test('the output limit is imposed here, whatever the request asks', async (t) => {
  const openai = await setup(t, 'openai');
  await openai.post('/v1/responses', gpt({ max_output_tokens: 1000000 }));
  await openai.post('/v1/responses', gpt());
  await openai.post('/v1/responses', gpt({ max_output_tokens: 100 }));
  assert.deepEqual(openai.api.seen.map((r) => r.body.max_output_tokens), [16384, 16384, 100]);
  const anthropic = await setup(t, 'anthropic');
  await anthropic.post('/v1/messages', claude({ max_tokens: 128000 }));
  await anthropic.post('/v1/messages', claude({ max_tokens: 'mucho' }));
  assert.deepEqual(anthropic.api.seen.map((r) => r.body.max_tokens), [16384, 16384]);
});

test('a run has a ceiling of requests to a paid API', async (t) => {
  const { api, proxy, post } = await setup(t, 'openai');
  for (let i = 0; i < MAX_REMOTE_REQUESTS; i++) assert.equal(await post('/v1/responses', gpt()), 200);
  assert.equal(await post('/v1/responses', gpt()), 429);
  assert.equal(api.seen.length, MAX_REMOTE_REQUESTS);
  assert.equal(proxy.failure(), null);
});

test('only the provider can stop a series for good; a refusal of the bench is retried', () => {
  const proxy = { remote: true, failure: () => null, refusal: () => 'el banco no permite POST /v1/files' };
  assert.throws(() => checkRemote('error_modelo', proxy), (e) => e.name === 'BenchBreakdown' && !e.fatal);
});

test('no control characters from a run or an API reach the terminal', () => {
  const nasty = 'overloaded \u001b]0;x\u0007\u009b2J\r\nfin';
  const proxy = { remote: true, failure: () => null };
  assert.throws(() => checkRemote('error_modelo', proxy, nasty), (e) => !/[\u0000-\u001f\u007f-\u009f]/.test(e.message));
  assert.equal(plain('a\u001b[31mb\nc'), 'a [31mb c');
});
