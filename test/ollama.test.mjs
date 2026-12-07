// Every call here goes to a fake server on an ephemeral port: these tests must
// never reach the real Ollama.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { BenchBreakdown } from '../src/errors.mjs';
import { listModels, loadedModels, ollamaVersion, otherModels, otherModelsMessage, showModel, warm } from '../src/ollama.mjs';
import { startFakeOllama } from './fake-ollama.mjs';

const MODEL = 'qwen-test:q8_0';
const cleanups = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()();
});

async function fake(options) {
  const server = await startFakeOllama(options);
  cleanups.push(() => server.close());
  return server;
}

// A server that answers every request with `status` and `body`.
async function fixed(status, body) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(`${req.method} ${req.url}`);
    req.resume();
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(body);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(() => new Promise((resolve) => server.close(resolve)));
  return { baseUrl: `http://127.0.0.1:${server.address().port}`, seen };
}

test('showModel reads the parameters and the quantization of /api/show', async () => {
  const server = await fake({ parameters: 'temperature 0.8\nnum_ctx 65536', quantization: 'Q8_0' });
  const info = await showModel(MODEL, { baseUrl: server.url });
  assert.deepEqual(info, { parameters: 'temperature 0.8\nnum_ctx 65536', quantization: 'Q8_0' });
  assert.deepEqual(server.requests.at(-1), { method: 'POST', url: '/api/show', body: { model: MODEL } });
});

test('showModel keeps the digest when Ollama gives one', async () => {
  const { baseUrl } = await fixed(200, JSON.stringify({ parameters: '', details: { quantization_level: 'Q4_K_M' }, digest: 'abc' }));
  assert.deepEqual(await showModel(MODEL, { baseUrl }), { digest: 'abc', parameters: '', quantization: 'Q4_K_M' });
});

test('ollamaVersion reads the version of the running server', async () => {
  const server = await fixed(200, JSON.stringify({ version: '0.40.19' }));
  assert.equal(await ollamaVersion({ baseUrl: server.baseUrl }), '0.40.19');
  assert.deepEqual(server.seen, ['GET /api/version']);
  const { baseUrl } = await fixed(200, '{}');
  await assert.rejects(ollamaVersion({ baseUrl }), BenchBreakdown);
});

test('loadedModels lists name, digest and effective context of /api/ps', async () => {
  const server = await fake({ contextLength: 65536 });
  assert.deepEqual(await loadedModels({ baseUrl: server.url }), []);
  await warm(MODEL, { baseUrl: server.url });
  assert.deepEqual(await loadedModels({ baseUrl: server.url }), [{ name: MODEL, digest: server.digest, context_length: 65536 }]);
});

test('warm loads the model without a prompt and returns its context and digest', async () => {
  const server = await fake({ contextLength: 32768 });
  assert.deepEqual(await warm(MODEL, { baseUrl: server.url }), { contextLength: 32768, digest: server.digest, others: [] });
  const generate = server.requests.find((entry) => entry.url === '/api/generate');
  assert.deepEqual(generate, { method: 'POST', url: '/api/generate', body: { model: MODEL } });
});

test('any other loaded model is named, with how to stop it', async () => {
  const server = await fake();
  await warm('otro:latest', { baseUrl: server.url });
  assert.deepEqual(await otherModels(MODEL, { baseUrl: server.url }), ['otro:latest']);
  assert.deepEqual((await warm(MODEL, { baseUrl: server.url })).others, ['otro:latest']);
  assert.match(otherModelsMessage(['otro:latest', 'b:q4']), /`ollama stop otro:latest`.*`ollama stop b:q4`/);
});

test('warm fails when the model does not show up as loaded', async () => {
  const { baseUrl } = await fixed(200, JSON.stringify({ models: [], done: true }));
  await assert.rejects(warm(MODEL, { baseUrl }), BenchBreakdown);
});

test('an error status is a bench breakdown that names the endpoint', async () => {
  const { baseUrl } = await fixed(404, JSON.stringify({ error: 'model not found' }));
  await assert.rejects(showModel(MODEL, { baseUrl }), (error) => error instanceof BenchBreakdown
    && /\/api\/show/.test(error.message) && /404/.test(error.message));
  await assert.rejects(loadedModels({ baseUrl }), BenchBreakdown);
});

test('a body that is not the expected JSON is a bench breakdown', async () => {
  const { baseUrl } = await fixed(200, 'not json');
  await assert.rejects(showModel(MODEL, { baseUrl }), BenchBreakdown);
  const { baseUrl: other } = await fixed(200, JSON.stringify({ models: 'nope' }));
  await assert.rejects(loadedModels({ baseUrl: other }), BenchBreakdown);
});

test('an unreachable server is a bench breakdown', async () => {
  const { baseUrl } = await fixed(200, '{}');
  await cleanups.pop()(); // closed: nothing listens there now
  await assert.rejects(loadedModels({ baseUrl }), BenchBreakdown);
});

test('the base URL may end with a slash', async () => {
  const server = await fake();
  assert.deepEqual(await loadedModels({ baseUrl: `${server.url}/` }), []);
});

test('listModels lists the models of /api/tags, sorted, and marks the bench variants', async () => {
  const { baseUrl, seen } = await fixed(200, JSON.stringify({ models: [
    { name: 'qwen4-bench:q8_0' }, { name: 'llama3:8b' }, { name: 'inkling-bench:26b-a5b' }, { nombre: 'sin-name' },
  ] }));
  assert.deepEqual(await listModels({ baseUrl }), [
    { name: 'inkling-bench:26b-a5b', bench: true },
    { name: 'llama3:8b', bench: false },
    { name: 'qwen4-bench:q8_0', bench: true },
  ]);
  assert.deepEqual(seen, ['GET /api/tags']);
});

test('listModels rejects an answer without a `models` list', async () => {
  const { baseUrl } = await fixed(200, JSON.stringify({ otra: 1 }));
  await assert.rejects(() => listModels({ baseUrl }), BenchBreakdown);
});
