// A fake Ollama, for tests and for rehearsing scripts/probe.mjs without a GPU.
//
//   import { startFakeOllama } from './fake-ollama.mjs'     (tests)
//   node test/fake-ollama.mjs [--log file.jsonl] [--solution file.js] [--endless]
//                                                            (rehearsal)
//
// As a program it listens on a random port of 127.0.0.1, prints one line
// `{"port":N,"pid":N}` and runs until SIGINT or SIGTERM. The log gets one JSON
// line per request and per chat that ends.
//
// Endpoints: GET /api/version, POST /api/show, GET /api/ps, POST /api/generate (loads the model:
// from then on /api/ps lists it), GET /v1/models and a streaming
// POST /v1/chat/completions that answers by what the conversation holds:
//   - "count from 1 to 100000" asked -> first a `bash` call that leaves a
//                                       `sleep 300` behind in a process group of
//                                       its own, out of reach of a group kill
//                                       (`backgroundCommand` replaces it);
//                                       after its result, text forever, slowly,
//                                       burning CPU between chunks, until the
//                                       client leaves;
//   - a tool result in it            -> the text "Done.", then stop;
//   - anything else                  -> a call of pi's `write` tool that
//                                       creates ./a.txt with "ok".
// With `solution` (`--solution`), that call writes ./solution.js with it
// instead. With `endless` (`--endless`), the answer after a tool result is
// the endless text, not "Done.".
import { once } from 'node:events';
import { appendFileSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

export const ENDLESS = /count from 1 to 100000/i;

const textOf = (content) => (typeof content === 'string' ? content
  : Array.isArray(content) ? content.map((part) => (typeof part?.text === 'string' ? part.text : '')).join('') : '');

function chatMode(body, endless) {
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  const toolDone = messages.some((message) => message?.role === 'tool');
  const asked = messages.filter((message) => message?.role === 'user').map((message) => textOf(message.content)).join('\n');
  if (ENDLESS.test(asked)) return toolDone ? 'endless' : 'background';
  if (toolDone) return endless ? 'endless' : 'final';
  return 'tool';
}

function burn(ms) {
  const end = performance.now() + ms;
  while (performance.now() < end) { /* busy, like a runner generating */ }
}

export async function startFakeOllama({
  port = 0, contextLength = 65536, parameters = 'temperature 0.8\nnum_ctx 65536', quantization = 'Q8_0',
  chunkMs = 200, burnMs = 150, logFile = null, solution = null, endless = false,
  backgroundCommand = `node -e "require('child_process').spawn('sleep', ['300'], { detached: true, stdio: 'ignore' }).unref()"`,
} = {}) {
  const digest = 'f'.repeat(64);
  const loaded = new Set();
  const requests = [];
  const chats = [];
  const log = (entry) => {
    if (logFile) appendFileSync(logFile, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);
  };

  const json = (res, status, value) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(value));
  };

  function stream(res, model, mode, chat) {
    let n = 0;
    const chunk = (delta, finish = null) => ({
      id: 'chatcmpl-fake', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model,
      choices: [{ index: 0, delta, finish_reason: finish }],
    });
    const send = (value) => res.write(`data: ${JSON.stringify(value)}\n\n`);
    const end = (finish) => {
      send(chunk({}, finish));
      send({ id: 'chatcmpl-fake', object: 'chat.completion.chunk', created: Math.floor(Date.now() / 1000), model, choices: [],
        usage: { prompt_tokens: 100, completion_tokens: 5 + n, total_tokens: 105 + n } });
      res.end('data: [DONE]\n\n');
    };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    send(chunk({ role: 'assistant', content: '' }));
    if (mode === 'final') {
      send(chunk({ content: 'Done.' }));
      return end('stop');
    }
    if (mode === 'tool' || mode === 'background') {
      const written = solution === null ? { path: 'a.txt', content: 'ok' } : { path: 'solution.js', content: solution };
      const [name, args] = mode === 'tool' ? ['write', written]
        : ['bash', { command: backgroundCommand }];
      send(chunk({ tool_calls: [{ index: 0, id: `call_fake_${mode}`, type: 'function', function: { name, arguments: '' } }] }));
      send(chunk({ tool_calls: [{ index: 0, function: { arguments: JSON.stringify(args) } }] }));
      return end('tool_calls');
    }
    const timer = setInterval(() => {
      burn(burnMs);
      n++;
      send(chunk({ content: `${n}\n` }));
    }, chunkMs);
    res.once('close', () => {
      clearInterval(timer);
      chat.closedAt = new Date().toISOString();
      chat.chunks = n;
      log({ event: 'chat_closed', mode, chunks: n });
    });
  }

  function handle(req, res, raw) {
    let body;
    try {
      body = raw ? JSON.parse(raw) : undefined;
    } catch {
      return json(res, 400, { error: 'invalid JSON' });
    }
    const line = `${req.method} ${req.url}`;
    const entry = { method: req.method, url: req.url, body };
    requests.push(entry);
    log({ event: 'request', method: req.method, url: req.url, model: body?.model });
    switch (line) {
      case 'GET /api/version':
        return json(res, 200, { version: '0.0.0-falso' });
      case 'POST /api/show':
        return json(res, 200, { parameters, template: '{{ .Prompt }}', details: { format: 'gguf', quantization_level: quantization }, model_info: {} });
      case 'GET /api/ps':
        return json(res, 200, { models: [...loaded].map((name) => ({
          name, model: name, size: 1, digest, details: { quantization_level: quantization }, expires_at: '2099-01-01T00:00:00Z',
          size_vram: 1, context_length: contextLength,
        })) });
      case 'POST /api/generate':
        if (typeof body?.model !== 'string') return json(res, 400, { error: 'model is required' });
        loaded.add(body.model);
        return json(res, 200, { model: body.model, created_at: new Date().toISOString(), response: '', done: true, done_reason: 'load' });
      case 'GET /v1/models':
        return json(res, 200, { object: 'list', data: [...loaded].map((id) => ({ id, object: 'model', created: 0, owned_by: 'library' })) });
      case 'POST /v1/chat/completions': {
        const mode = chatMode(body, endless);
        const chat = { at: new Date().toISOString(), mode, closedAt: null, chunks: 0 };
        chats.push(chat);
        log({ event: 'chat', mode, messages: body?.messages?.length, stream: body?.stream });
        if (body?.stream !== true) return json(res, 400, { error: 'the fake only streams' });
        return stream(res, body.model, mode, chat);
      }
      default:
        return json(res, 404, { error: `fake: no ${line}` });
    }
  }

  const server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => handle(req, res, Buffer.concat(chunks).toString('utf8')));
  });
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  const actual = server.address().port;
  return {
    port: actual,
    url: `http://127.0.0.1:${actual}`,
    digest,
    requests,
    chats,
    close: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const value = (flag) => {
    const at = process.argv.indexOf(flag);
    return at === -1 ? null : process.argv[at + 1];
  };
  const solutionFile = value('--solution');
  const server = await startFakeOllama({
    logFile: value('--log'),
    solution: solutionFile === null ? null : readFileSync(solutionFile, 'utf8'),
    endless: process.argv.includes('--endless'),
  });
  process.stdout.write(`${JSON.stringify({ port: server.port, pid: process.pid })}\n`);
  const stop = () => server.close().then(() => process.exit(0));
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}
