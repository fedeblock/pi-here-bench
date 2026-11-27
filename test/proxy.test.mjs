// Every proxy here points at a fake Ollama on an ephemeral port: these tests
// must never reach the real one.
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { startProxy } from '../src/proxy.mjs';

const MODEL = 'allowed:7b';
const CHAT = '/v1/chat/completions';
const cleanups = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()();
});

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function within(promise, ms = 2000, what = 'plazo vencido') {
  let timer;
  const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(what)), ms); });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const reply = (req, res) => {
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end('{"ok":true}');
};

// Records every connection and request; `handler` decides the answer.
async function fakeOllama(handler = reply) {
  const seen = { connections: 0, requests: [] };
  const server = createServer((req, res) => {
    const entry = { method: req.method, url: req.url, headers: req.headers, body: '', closed: deferred(), res };
    res.on('close', () => entry.closed.resolve(res.writableFinished));
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      entry.body = Buffer.concat(chunks).toString('utf8');
      seen.requests.push(entry);
      server.emit('seen');
      handler(req, res, entry);
    });
  });
  server.on('connection', () => { seen.connections++; });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(() => {
    server.closeAllConnections();
    server.close();
  });
  seen.url = `http://127.0.0.1:${server.address().port}`;
  // Stops listening: open requests go on, new connections are refused.
  seen.refuseConnections = () => server.close();
  seen.waitFor = async (count) => {
    while (seen.requests.length < count) await within(once(server, 'seen'), 2000, `el Ollama falso no recibió ${count} peticiones`);
    return seen.requests[count - 1];
  };
  return seen;
}

async function start(handler, options = {}) {
  const ollama = await fakeOllama(handler);
  const proxy = await startProxy({ model: MODEL, ...options, upstream: ollama.url });
  cleanups.push(() => proxy.close());
  return { ollama, proxy };
}

// `path` goes on the request line exactly as given: no normalisation.
function open(proxy, { method = 'POST', path = CHAT, headers = {}, body } = {}) {
  const req = request({ host: '127.0.0.1', port: proxy.port, method, path, headers, agent: false });
  const response = new Promise((resolve, reject) => {
    req.on('response', resolve);
    req.on('error', reject);
  });
  response.catch(() => {});
  req.end(body);
  return { req, response };
}

async function send(proxy, options) {
  const res = await within(open(proxy, options).response);
  const chunks = [];
  for await (const chunk of res) chunks.push(chunk);
  return { status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') };
}

const chat = (extra = {}) => JSON.stringify({ model: MODEL, messages: [{ role: 'user', content: 'hola' }], ...extra });

// Writes raw bytes and returns whatever comes back until the proxy closes.
async function raw(proxy, text) {
  const socket = connect(proxy.port, '127.0.0.1');
  const chunks = [];
  socket.on('data', (chunk) => chunks.push(chunk));
  socket.on('error', () => {});
  socket.write(text);
  try {
    await within(once(socket, 'close'));
  } finally {
    socket.destroy();
  }
  return Buffer.concat(chunks).toString('utf8');
}

const untouched = (ollama) => {
  assert.equal(ollama.connections, 0, 'el Ollama falso recibió una conexión');
  assert.equal(ollama.requests.length, 0);
};

function logDir() {
  const dir = mkdtempSync(join(tmpdir(), 'proxy-test-'));
  cleanups.push(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const lines = (file) => readFileSync(file, 'utf8').trimEnd().split('\n').map((line) => JSON.parse(line));

test('relays an allowed chat and streams chunks without waiting for the end', async () => {
  const release = deferred();
  const { ollama, proxy } = await start(async (req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.write('data: uno\n\n');
    await release.promise;
    res.end('data: dos\n\n');
  });
  const res = await within(open(proxy, { body: chat({ stream: true }) }).response);
  assert.equal(res.statusCode, 200);
  assert.equal(res.headers['content-type'], 'text/event-stream');
  res.setEncoding('utf8');
  const [first] = await within(once(res, 'data'), 2000, 'el primer trozo no llegó antes del final');
  assert.equal(first, 'data: uno\n\n');
  assert.equal(proxy.inFlight(), 1);
  let rest = '';
  res.on('data', (chunk) => { rest += chunk; });
  release.resolve();
  await within(once(res, 'end'));
  assert.equal(rest, 'data: dos\n\n');
  assert.equal(await proxy.waitIdle(1000), true);
  assert.equal(proxy.inFlight(), 0);
  const [seen] = ollama.requests;
  assert.equal(seen.method, 'POST');
  assert.equal(seen.url, CHAT);
  assert.deepEqual(JSON.parse(seen.body), JSON.parse(chat({ stream: true })));
});

test('relays GET /v1/models', async () => {
  const { ollama, proxy } = await start();
  const res = await send(proxy, { method: 'GET', path: '/v1/models' });
  assert.equal(res.status, 200);
  assert.equal(res.body, '{"ok":true}');
  assert.deepEqual(ollama.requests.map((r) => [r.method, r.url, r.body]), [['GET', '/v1/models', '']]);
});

test('does not forward a body on GET /v1/models', async () => {
  const { ollama, proxy } = await start();
  const body = '{"model":"other"}';
  const res = await send(proxy, { method: 'GET', path: '/v1/models', headers: { 'content-length': body.length }, body });
  assert.equal(res.status, 200);
  assert.equal(ollama.requests[0].body, '');
});

test('relays the status and body of an Ollama error', async () => {
  const { proxy } = await start((req, res) => {
    res.writeHead(404, { 'content-type': 'application/json' });
    res.end('{"error":"model not found"}');
  });
  const res = await send(proxy, { body: chat() });
  assert.equal(res.status, 404);
  assert.equal(res.body, '{"error":"model not found"}');
});

const FORBIDDEN_ROUTES = [
  ['GET', '/api/tags'],
  ['DELETE', '/api/delete'],
  ['POST', '/api/pull'],
  ['POST', '/api/chat'],
  ['POST', '/api/generate'],
  ['POST', '/v1/embeddings'],
  ['POST', '/v1/completions'],
  ['POST', '/v1/responses'],
  ['POST', '/v1/chat/completions/../../api/pull'],
  ['POST', '/v1/chat/completions/'],
  ['POST', '/v1/chat/completions?x=1'],
  ['POST', '/v1/chat/completions?'],
  ['POST', '/v1/chat/completions#x'],
  ['POST', '//v1/chat/completions'],
  ['POST', '/v1//chat/completions'],
  ['POST', '/v1/./chat/completions'],
  ['POST', '/v1/chat%2Fcompletions'],
  ['POST', '/v1/chat/%63ompletions'],
  ['POST', '/V1/chat/completions'],
  ['POST', 'http://127.0.0.1:1/v1/chat/completions'],
  ['GET', 'http://127.0.0.1:1/v1/models'],
  ['GET', '/v1/models/'],
  ['GET', '/v1/models?x=1'],
  ['GET', '/v1/models/other:7b'],
  ['GET', '/v1/chat/completions'],
  ['PUT', '/v1/chat/completions'],
  ['POST', '/v1/models'],
  ['DELETE', '/v1/models'],
  ['HEAD', '/v1/models'],
  ['OPTIONS', '/v1/models'],
  ['GET', '/'],
];

test('answers 403 to any other method or path without touching Ollama', async () => {
  const { ollama, proxy } = await start();
  for (const [method, path] of FORBIDDEN_ROUTES) {
    const body = chat();
    const res = await send(proxy, { method, path, headers: { 'content-length': Buffer.byteLength(body) }, body });
    assert.equal(res.status, 403, `${method} ${path}`);
  }
  untouched(ollama);
  assert.equal(proxy.inFlight(), 0);
});

test('ignores method override headers', async () => {
  const { ollama, proxy } = await start();
  const res = await send(proxy, { method: 'POST', path: '/api/delete', headers: { 'x-http-method-override': 'GET', 'x-original-url': '/v1/models' } });
  assert.equal(res.status, 403);
  untouched(ollama);
});

test('answers 403 to CONNECT and Upgrade without touching Ollama', async () => {
  const { ollama, proxy } = await start();
  const body = chat();
  const attempts = [
    'CONNECT 127.0.0.1:1 HTTP/1.1\r\nHost: 127.0.0.1:1\r\n\r\n',
    'CONNECT /v1/models HTTP/1.1\r\nHost: x\r\n\r\n',
    'GET /api/tags HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n',
    'GET /v1/models HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: h2c\r\n\r\n',
    `POST ${CHAT} HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: h2c\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`,
  ];
  for (const attempt of attempts) {
    assert.match(await raw(proxy, attempt), /^HTTP\/1\.1 403 /, attempt.split('\r\n')[0]);
  }
  untouched(ollama);
  assert.equal((await send(proxy, { method: 'GET', path: '/v1/models' })).status, 200);
});

const FORBIDDEN_BODIES = {
  'another model': JSON.stringify({ model: 'other:7b', messages: [] }),
  'model with a suffix': JSON.stringify({ model: `${MODEL}-x` }),
  'provider prefix': JSON.stringify({ model: `ollama/${MODEL}` }),
  'not JSON': 'model=allowed:7b',
  'trailing data': `{"model":"${MODEL}"}{"model":"other"}`,
  'empty body': '',
  'null': 'null',
  'a string': JSON.stringify(MODEL),
  'an array': JSON.stringify([{ model: MODEL }]),
  'no model': '{"messages":[]}',
  'model in an array': JSON.stringify({ model: [MODEL] }),
  'model nested': JSON.stringify({ options: { model: MODEL } }),
  'model under __proto__': `{"__proto__":{"model":"${MODEL}"}}`,
  'duplicate key, other last': `{"model":"${MODEL}","model":"other:7b"}`,
  // Go, which Ollama is written in, matches JSON keys ignoring case and keeps the last.
  'Model after model': `{"model":"${MODEL}","Model":"other:7b"}`,
  'MODEL before model': `{"MODEL":"other:7b","model":"${MODEL}"}`,
  'escaped capital M': `{"model":"${MODEL}","\\u004dodel":"other:7b"}`,
  'only Model': `{"Model":"${MODEL}"}`,
};

test('answers 403 to a chat whose body is not for the allowed model', async () => {
  const log = join(logDir(), 'chat.jsonl');
  const { ollama, proxy } = await start(reply, { logFile: log });
  for (const [name, body] of Object.entries(FORBIDDEN_BODIES)) {
    assert.equal((await send(proxy, { body })).status, 403, name);
  }
  untouched(ollama);
  assert.throws(() => readFileSync(log), /ENOENT/);
});

test('forwards the re-serialised parse result, not the raw bytes', async () => {
  const { ollama, proxy } = await start();
  const body = `{ "model": "other:7b",  "messages": [], "model": "${MODEL}" }`;
  assert.equal((await send(proxy, { body })).status, 200);
  assert.equal(ollama.requests[0].body, `{"model":"${MODEL}","messages":[]}`);
});

test('does not forward client headers', async () => {
  const { ollama, proxy } = await start();
  const body = chat({ note: 'año' });
  const res = await send(proxy, {
    headers: {
      host: 'evil.invalid:1',
      authorization: 'Bearer x',
      cookie: 'a=b',
      'content-type': 'text/plain; charset=utf-16',
      'content-encoding': 'gzip',
      'accept-encoding': 'gzip',
      'x-forwarded-host': 'evil.invalid',
      'x-model': 'other:7b',
    },
    body,
  });
  assert.equal(res.status, 200);
  const { headers } = ollama.requests[0];
  assert.deepEqual(Object.keys(headers).sort(), ['connection', 'content-length', 'content-type', 'host']);
  assert.equal(headers.host, new URL(ollama.url).host);
  assert.equal(headers['content-type'], 'application/json');
  assert.equal(headers['content-length'], String(Buffer.byteLength(body)));
});

test('answers 413 to an oversized body and forwards nothing', async () => {
  const { ollama, proxy } = await start();
  const huge = chat({ pad: 'a'.repeat(17 * 1024 * 1024) });
  const declared = await send(proxy, { headers: { 'content-length': Buffer.byteLength(huge) }, body: huge });
  assert.equal(declared.status, 413);
  const chunked = await send(proxy, { headers: { 'transfer-encoding': 'chunked' }, body: huge });
  assert.equal(chunked.status, 413);
  untouched(ollama);
  assert.equal(await proxy.waitIdle(2000), true);
});

test('accepts a large body under the limit', async () => {
  const { ollama, proxy } = await start();
  const body = chat({ pad: 'a'.repeat(8 * 1024 * 1024) });
  assert.equal((await send(proxy, { body })).status, 200);
  assert.equal(ollama.requests[0].body.length, body.length);
});

test('survives a body too deeply nested to re-serialise', async () => {
  const { ollama, proxy } = await start();
  const depth = 1_000_000;
  const body = `{"model":"${MODEL}","x":${'['.repeat(depth)}${']'.repeat(depth)}}`;
  assert.equal((await send(proxy, { body })).status, 403);
  untouched(ollama);
  assert.equal((await send(proxy, { body: chat() })).status, 200);
});

test('cancels the Ollama request when the client hangs up while streaming', async () => {
  const { ollama, proxy } = await start((req, res) => {
    res.writeHead(200);
    res.write('data: uno\n\n');
  });
  const { req, response } = open(proxy, { body: chat() });
  const res = await within(response);
  await within(once(res, 'data'));
  assert.equal(proxy.inFlight(), 1);
  req.destroy();
  const finished = await within(ollama.requests[0].closed.promise, 2000, 'Ollama no vio el cierre');
  assert.equal(finished, false);
  assert.equal(await proxy.waitIdle(1000), true);
  assert.equal(proxy.inFlight(), 0);
});

test('cancels the Ollama request when the client hangs up before any answer', async () => {
  const { ollama, proxy } = await start(() => {});
  const { req } = open(proxy, { body: chat() });
  const seen = await ollama.waitFor(1);
  assert.equal(proxy.inFlight(), 1);
  req.destroy();
  await within(seen.closed.promise, 2000, 'Ollama no vio el cierre');
  assert.equal(await proxy.waitIdle(1000), true);
});

test('cancels every pipelined request when their connection closes', async () => {
  const { ollama, proxy } = await start(() => {});
  const body = chat();
  const one = `POST ${CHAT} HTTP/1.1\r\nHost: x\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;
  const socket = connect(proxy.port, '127.0.0.1');
  socket.on('error', () => {});
  socket.write(one.repeat(3));
  await ollama.waitFor(3);
  assert.equal(proxy.inFlight(), 3);
  socket.destroy();
  await within(Promise.all(ollama.requests.map((r) => r.closed.promise)), 2000, 'queda una generación sin cancelar');
  assert.equal(await proxy.waitIdle(1000), true);
  assert.equal(proxy.inFlight(), 0);
});

test('forwards nothing when the client hangs up while sending the body', async () => {
  const { ollama, proxy } = await start();
  const socket = connect(proxy.port, '127.0.0.1');
  socket.on('error', () => {});
  const body = chat();
  // A complete JSON document, but shorter than announced.
  socket.write(`POST ${CHAT} HTTP/1.1\r\nHost: x\r\nContent-Length: ${Buffer.byteLength(body) + 10}\r\n\r\n${body}`);
  for (let k = 0; proxy.inFlight() === 0 && k < 200; k++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.equal(proxy.inFlight(), 1);
  assert.equal(await proxy.waitIdle(50), false);
  socket.destroy();
  assert.equal(await proxy.waitIdle(1000), true);
  untouched(ollama);
});

test('waitIdle gives false while a request hangs and true once it ends', async () => {
  const { ollama, proxy } = await start(() => {});
  assert.equal(await proxy.waitIdle(50), true);
  const { response } = open(proxy, { body: chat() });
  const seen = await ollama.waitFor(1);
  assert.equal(await proxy.waitIdle(50), false);
  const idle = proxy.waitIdle(2000);
  seen.res.end('fin');
  assert.equal(await idle, true);
  (await response).resume();
});

test('answers 502 when Ollama is down and stays up', async () => {
  const gone = createServer();
  gone.listen(0, '127.0.0.1');
  await once(gone, 'listening');
  const upstream = `http://127.0.0.1:${gone.address().port}`;
  await new Promise((resolve) => gone.close(resolve));
  const proxy = await startProxy({ model: MODEL, upstream });
  cleanups.push(() => proxy.close());
  assert.equal((await send(proxy, { body: chat() })).status, 502);
  assert.equal((await send(proxy, { method: 'GET', path: '/v1/models' })).status, 502);
  assert.equal((await send(proxy, { path: '/api/pull' })).status, 403);
  assert.equal(proxy.inFlight(), 0);
});

test('cuts the answer when Ollama dies mid-stream and stays up', async () => {
  const { proxy } = await start((req, res) => {
    if (req.method === 'GET') return reply(req, res);
    res.writeHead(200);
    res.write('data: uno\n\n', () => setImmediate(() => res.socket.destroy()));
  });
  const res = await within(open(proxy, { body: chat() }).response);
  res.resume();
  res.on('error', () => {});
  await within(new Promise((resolve) => res.on('close', resolve)));
  assert.equal(res.complete, false, 'la respuesta cortada no debe parecer completa');
  assert.equal(await proxy.waitIdle(1000), true);
  assert.equal((await send(proxy, { method: 'GET', path: '/v1/models' })).status, 200);
});

async function until(condition, what) {
  for (let k = 0; !condition() && k < 400; k++) await new Promise((resolve) => setTimeout(resolve, 5));
  assert.ok(condition(), what);
}

// The fake holds every chat until the test ends it.
const hang = (req, res) => {
  if (req.method === 'GET') reply(req, res);
};

async function fillSlots(proxy, ollama) {
  const from = ollama.requests.length;
  const busy = [];
  for (let k = 0; k < 4; k++) {
    busy.push(open(proxy, { body: chat({ k }) }));
    await ollama.waitFor(from + k + 1);
  }
  return busy;
}

const chatRequest = (body) => `POST ${CHAT} HTTP/1.1\r\nHost: x\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`;

test('answers 429 to a fifth concurrent chat without reading it or touching Ollama', async () => {
  const log = join(logDir(), 'chat.jsonl');
  const { ollama, proxy } = await start(hang, { logFile: log });
  await fillSlots(proxy, ollama);
  assert.equal((await send(proxy, { body: chat() })).status, 429);
  // Only the headers are sent: the answer cannot depend on the body.
  const req = request({ host: '127.0.0.1', port: proxy.port, method: 'POST', path: CHAT, headers: { 'content-length': 1000 }, agent: false });
  req.on('error', () => {});
  req.flushHeaders();
  const [res] = await within(once(req, 'response'), 2000, 'esperó al cuerpo antes de contestar');
  assert.equal(res.statusCode, 429);
  assert.equal(proxy.inFlight(), 4);
  req.destroy();
  assert.equal(ollama.connections, 4);
  assert.equal(ollama.requests.length, 4);
  assert.equal(lines(log).length, 4);
});

test('accepts a new chat once a busy one finishes or aborts', async () => {
  const { ollama, proxy } = await start(hang);
  const busy = await fillSlots(proxy, ollama);

  ollama.requests[0].res.end('fin');
  (await within(busy[0].response)).resume();
  await until(() => proxy.inFlight() === 3, 'el chat terminado sigue ocupando sitio');
  open(proxy, { body: chat() });
  await ollama.waitFor(5);
  assert.equal((await send(proxy, { body: chat() })).status, 429);

  busy[1].req.destroy();
  await until(() => proxy.inFlight() === 3, 'el chat abortado sigue ocupando sitio');
  open(proxy, { body: chat() });
  await ollama.waitFor(6);
  assert.equal((await send(proxy, { body: chat() })).status, 429);
});

test('does not block GET /v1/models while the chats are busy', async () => {
  const { ollama, proxy } = await start(hang);
  await fillSlots(proxy, ollama);
  assert.equal((await send(proxy, { method: 'GET', path: '/v1/models' })).status, 200);
});

test('frees the slot of a chat that is refused, too large, abandoned or failed', async () => {
  let failing = true;
  const { ollama, proxy } = await start((req, res) => {
    if (!failing) return;
    if (JSON.parse(ollama.requests.at(-1).body).cut) {
      res.writeHead(200);
      res.write('a', () => setImmediate(() => res.socket.destroy()));
    } else req.socket.destroy();
  });
  const huge = chat({ pad: 'a'.repeat(17 * 1024 * 1024) });
  for (let k = 0; k < 5; k++) {
    assert.equal((await send(proxy, { body: '{"model":"other:7b"}' })).status, 403);
    assert.equal((await send(proxy, { headers: { 'content-length': Buffer.byteLength(huge) }, body: huge })).status, 413);
    assert.equal((await send(proxy, { body: chat() })).status, 502);
    const cut = await within(open(proxy, { body: chat({ cut: true }) }).response);
    assert.equal(cut.statusCode, 200);
    cut.on('error', () => {});
    cut.resume();
    await within(new Promise((resolve) => cut.on('close', resolve)));
    const socket = connect(proxy.port, '127.0.0.1');
    socket.on('error', () => {});
    socket.write(`POST ${CHAT} HTTP/1.1\r\nHost: x\r\nContent-Length: 100\r\n\r\n{`);
    await until(() => proxy.inFlight() === 1, 'la subida a medias no llegó');
    socket.destroy();
    await until(() => proxy.inFlight() === 0, 'la subida abandonada sigue ocupando sitio');
  }
  failing = false;
  await fillSlots(proxy, ollama);
  assert.equal((await send(proxy, { body: chat() })).status, 429);
});

// A response queued behind a busy one is not closed until that one ends.
test('frees the slot of a pipelined chat that is refused or fails while queued', async () => {
  const { ollama, proxy } = await start((req, res) => {
    const { fail } = JSON.parse(ollama.requests.at(-1).body);
    if (fail === 'before') req.socket.destroy();
    if (fail === 'during') {
      res.writeHead(200);
      res.write('a', () => setImmediate(() => res.socket.destroy()));
    }
  });
  const queued = {
    refused: '{"model":"other:7b"}',
    'failed before answering': chat({ fail: 'before' }),
    'cut mid-answer': chat({ fail: 'during' }),
  };
  for (const [name, body] of Object.entries(queued)) {
    const from = ollama.requests.length;
    const socket = connect(proxy.port, '127.0.0.1');
    socket.on('error', () => {});
    socket.write(chatRequest(chat()));
    await ollama.waitFor(from + 1);
    socket.write(chatRequest(body));
    if (name !== 'refused') await ollama.waitFor(from + 2);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(proxy.inFlight(), 1, name);
    socket.destroy();
    await until(() => proxy.inFlight() === 0, name);
  }
});

// Memory still reachable, in buffers or in strings.
async function held() {
  setFlagsFromString('--expose-gc');
  const gc = runInNewContext('gc');
  for (let k = 0; k < 3; k++) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    gc();
  }
  const { heapUsed, external } = process.memoryUsage();
  return heapUsed + external;
}

// Pipelines ten 4 MiB chats behind a busy one and checks that, once their slots
// are free, their bodies are gone. Otherwise they would pile up past the limit.
async function assertNoQueuedBodies(extra, beforeQueueing = () => {}) {
  const { ollama, proxy } = await start(hang);
  const queued = Buffer.from(chatRequest(chat({ pad: 'a'.repeat(4 * 1024 * 1024), ...extra })));
  const socket = connect(proxy.port, '127.0.0.1');
  socket.on('error', () => {});
  socket.write(chatRequest(chat()));
  await ollama.waitFor(1);
  beforeQueueing(ollama);
  const before = await held();
  for (let k = 0; k < 10; k++) await within(new Promise((resolve) => socket.write(queued, resolve)));
  const grown = (await held()) - before;
  assert.equal(proxy.inFlight(), 1);
  assert.equal(ollama.requests.length, 1);
  socket.destroy();
  assert.ok(grown < 12 * 1024 * 1024, `retiene ${Math.round(grown / 2 ** 20)} MiB`);
}

test('keeps no body of a refused chat that is still queued', async () => {
  await assertNoQueuedBodies({ model: 'other:7b' });
});

test('keeps no body of a queued chat that Ollama refused to take', async () => {
  await assertNoQueuedBodies({}, (ollama) => ollama.refuseConnections());
});

test('logs one JSON line per forwarded chat, with what was forwarded', async () => {
  const dir = logDir();
  const first = join(dir, 'first.jsonl');
  const second = join(dir, 'second.jsonl');
  const { proxy } = await start(reply, { logFile: first });
  await send(proxy, { body: chat({ n: 1 }) });
  await send(proxy, { method: 'GET', path: '/v1/models' });
  await send(proxy, { body: chat({ n: 2 }) });
  proxy.setLog(second);
  await send(proxy, { body: chat({ n: 3 }) });
  proxy.setLog(null);
  await send(proxy, { body: chat({ n: 4 }) });
  assert.deepEqual(lines(first).map((l) => l.body.n), [1, 2]);
  assert.deepEqual(lines(second).map((l) => l.body), [JSON.parse(chat({ n: 3 }))]);
  for (const line of lines(first)) {
    assert.deepEqual(Object.keys(line), ['at', 'body']);
    assert.equal(new Date(line.at).toISOString(), line.at);
  }
});

test('keeps relaying when the log cannot be written', async (t) => {
  const warn = t.mock.method(console, 'error', () => {});
  const { proxy } = await start(reply, { logFile: join(logDir(), 'no', 'such', 'dir.jsonl') });
  assert.equal((await send(proxy, { body: chat() })).status, 200);
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /No se pudo escribir el registro/);
});

test('close cuts what is in flight and stops listening', async () => {
  const { ollama, proxy } = await start(() => {});
  const { response } = open(proxy, { body: chat() });
  const seen = await ollama.waitFor(1);
  const idle = proxy.waitIdle(2000);
  await within(proxy.close());
  await within(seen.closed.promise, 2000, 'Ollama no vio el cierre');
  assert.equal(await idle, true);
  assert.equal(proxy.inFlight(), 0);
  await assert.rejects(response);
  await assert.rejects(send(proxy, { method: 'GET', path: '/v1/models' }), /ECONNREFUSED/);
  await within(proxy.close());
});

test('listens on the IPv4 loopback only', async () => {
  const { proxy } = await start();
  const socket = connect(proxy.port, '::1');
  await assert.rejects(within(once(socket, 'connect')), /ECONNREFUSED/);
  socket.destroy();
});

test('refuses to start without a model', async () => {
  const ollama = await fakeOllama();
  for (const model of [undefined, '', null, 7]) {
    await assert.rejects(async () => {
      const proxy = await startProxy({ model, upstream: ollama.url });
      cleanups.push(() => proxy.close());
    }, /modelo/, String(model));
  }
});
