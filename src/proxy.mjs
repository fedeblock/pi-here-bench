// The only way from a run to Ollama. The model inside the sandbox is untrusted
// and can send any HTTP request here, so only two exact request lines pass and
// everything that reaches Ollama is built here: fixed path, own headers and, for
// a chat, the re-serialised parse of a body that names the allowed model.
import { once } from 'node:events';
import { appendFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { pipeline } from 'node:stream';
import { BenchBreakdown } from './errors.mjs';

// Far above a full context of text; a longer body is not buffered.
const MAX_BODY_BYTES = 16 * 1024 * 1024;
// A body near that limit takes over 100 MiB while it is handled, and the proxy
// lives in the bench runner: unbounded chats at once would crash it.
const MAX_CHATS = 4;

// Compared with the raw request line: no decoding or normalisation, so query
// strings, other spellings of a path and absolute-form targets do not match.
const CHAT = 'POST /v1/chat/completions';
const MODELS = 'GET /v1/models';

const FORBIDDEN = 'Petición no permitida por el banco';

function answer(res, status, message) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ error: { message } }));
}

// CONNECT and Upgrade hand over the bare socket: refuse and drop it.
function refuseSocket(req, socket) {
  socket.on('error', () => {});
  socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n', () => socket.destroy());
}

// The whole body; `null` if it is over the limit (the rest is read and thrown
// away); `undefined` if the client left before ending it.
function readBody(req) {
  return new Promise((resolve) => {
    let chunks = [];
    let size = 0;
    const onData = (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) chunks = null;
      else chunks?.push(chunk);
    };
    const onEnd = () => done(chunks && Buffer.concat(chunks));
    const onGone = () => done(undefined);
    // A queued response keeps `req` alive: listeners left on it would keep the
    // body too, even after its slot is free.
    const done = (body) => {
      req.off('data', onData).off('end', onEnd).off('error', onGone).off('close', onGone);
      resolve(body);
    };
    req.on('data', onData).on('end', onEnd).on('error', onGone).on('close', onGone);
  });
}

// The text to forward, or `null` if the body is not a chat for `model`.
function chatText(raw, model) {
  try {
    const body = JSON.parse(raw.toString('utf8'));
    if (body === null || typeof body !== 'object' || Array.isArray(body)) return null;
    if (!Object.hasOwn(body, 'model') || body.model !== model) return null;
    // Ollama is written in Go, whose JSON decoder matches keys ignoring case
    // and keeps the last one: a `Model` key would replace the checked `model`.
    if (Object.keys(body).some((key) => key !== 'model' && key.toLowerCase() === 'model')) return null;
    return JSON.stringify(body);
  } catch {
    return null; // not JSON, or nested too deeply to serialise
  }
}

// `model` is the Ollama name, without the `ollama/` prefix. `logFile` must be
// somewhere the run cannot write.
export async function startProxy({ model, upstream = 'http://127.0.0.1:11434', logFile = null }) {
  if (typeof model !== 'string' || !model) throw new BenchBreakdown('El intermediario necesita el nombre del modelo permitido');
  let log = logFile;
  const sockets = new Set();
  const calls = new Set(); // requests in flight
  let chats = 0; // how many of them are chats
  const waiters = new Set();

  // A request counts as in flight until `finish`, which also drops its
  // connection to Ollama: that is what cancels the generation.
  function track(socket, res, isChat) {
    const call = {
      socket,
      res,
      upstreamReq: null,
      done: false,
      finish() {
        if (call.done) return;
        call.done = true;
        if (isChat) chats--;
        call.upstreamReq?.destroy();
        // A queued response keeps `call` alive, and a request that never got
        // connected still holds the body it was to send.
        call.upstreamReq = null;
        calls.delete(call);
        if (calls.size) return;
        for (const wake of waiters) wake();
        waiters.clear();
      },
    };
    calls.add(call);
    if (isChat) chats++;
    res.once('close', call.finish);
    return call;
  }

  // For a request that ends in an error. A response queued behind another one
  // (pipelining) is not closed until that one ends, so its slot is freed here.
  function fail(call, status, message) {
    answer(call.res, status, message);
    call.finish();
  }

  function forward(call, method, path, text) {
    const { res } = call;
    const headers = text === undefined ? {} : { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) };
    // A connection of its own, so destroying it cancels this request only.
    const upstreamReq = request(new URL(path, upstream), { method, headers, agent: false });
    call.upstreamReq = upstreamReq;
    upstreamReq.on('response', (reply) => {
      const relayed = {};
      for (const name of ['content-type', 'content-length']) {
        if (reply.headers[name] !== undefined) relayed[name] = reply.headers[name];
      }
      res.writeHead(reply.statusCode, relayed);
      res.flushHeaders();
      reply.once('close', () => {
        if (!reply.complete) call.finish();
      });
      // On failure both ends are destroyed, so a cut answer never looks complete.
      pipeline(reply, res, () => {});
    });
    upstreamReq.on('error', () => {
      if (call.done) return;
      if (!res.headersSent) return fail(call, 502, 'El banco no pudo conectar con Ollama');
      res.destroy();
      call.finish();
    });
    upstreamReq.end(text);
  }

  function record(text) {
    if (!log) return;
    try {
      appendFileSync(log, `{"at":"${new Date().toISOString()}","body":${text}}\n`);
    } catch (error) {
      console.error(`No se pudo escribir el registro ${log}: ${error.message}`);
    }
  }

  async function handle(req, res) {
    const line = `${req.method} ${req.url}`;
    if (line !== CHAT && line !== MODELS) {
      req.resume();
      return answer(res, 403, FORBIDDEN);
    }
    const isChat = line === CHAT;
    if (isChat && chats >= MAX_CHATS) {
      req.resume(); // discarded as it arrives, never buffered
      return answer(res, 429, 'Demasiadas peticiones de chat a la vez');
    }
    const call = track(req.socket, res, isChat);
    if (!isChat) {
      req.resume();
      return forward(call, 'GET', '/v1/models');
    }
    const raw = await readBody(req);
    if (raw === undefined || call.done) return;
    if (raw === null) return fail(call, 413, 'La petición es demasiado grande');
    const text = chatText(raw, model);
    if (text === null) return fail(call, 403, FORBIDDEN);
    record(text);
    forward(call, 'POST', '/v1/chat/completions', text);
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((error) => {
      console.error(`Fallo del intermediario: ${error.message}`);
      res.destroy();
    });
  });
  server.on('connect', refuseSocket);
  server.on('upgrade', refuseSocket);
  server.on('connection', (socket) => {
    sockets.add(socket);
    // Up to Node 22.12 at least, a response queued behind another one
    // (pipelining) gets no `close` event, so the connection's end finishes all.
    socket.once('close', () => {
      sockets.delete(socket);
      for (const call of calls) if (call.socket === socket) call.finish();
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  let closing = null;
  return {
    port: server.address().port,
    inFlight: () => calls.size,
    waitIdle(timeoutMs = 60000) {
      if (!calls.size) return Promise.resolve(true);
      return new Promise((resolve) => {
        const wake = () => {
          clearTimeout(timer);
          resolve(true);
        };
        const timer = setTimeout(() => {
          waiters.delete(wake);
          resolve(false);
        }, timeoutMs);
        waiters.add(wake);
      });
    },
    setLog(file) {
      log = file;
    },
    close() {
      closing ??= new Promise((resolve) => {
        server.close(() => resolve());
        for (const call of calls) call.finish();
        for (const socket of sockets) socket.destroy();
      });
      return closing;
    },
  };
}
