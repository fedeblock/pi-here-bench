import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BenchBreakdown } from '../src/errors.mjs';
import { checkLoaded, endState, metrics, readSession } from '../src/session.mjs';

const fixture = (name) => fileURLToPath(new URL(`./fixtures/session-${name}.jsonl`, import.meta.url));
const read = (name) => readSession(fixture(name));
const WINDOW = 65536;
const settled = { timedOut: false };

const EXPECTED = {
  modelMs: 3500,
  toolMs: 48,
  tokensIn: 180,
  tokensOut: 65,
  tokensCache: 329,
  turns: 3,
  toolCalls: 4,
  toolErrors: 1,
  skillsRead: ['alpha', 'beta'],
  loadedSkills: ['alpha', 'beta'],
  loadedTools: ['read', 'bash', 'edit', 'write', 'extra_tool'],
};

const system = (fields = {}) => ({ type: 'message', message: { role: 'system', content: '', ...fields } });
const assistant = (fields = {}) => ({ type: 'message', message: { role: 'assistant', content: [], stopReason: 'stop', ...fields } });
const toolResult = (toolCallId, fields = {}) => ({ type: 'message', message: { role: 'toolResult', toolCallId, content: [], isError: false, ...fields } });
const header = { type: 'session', cwd: '/opt/run/work' };
const failed = (errorMessage) => [system(), assistant({ stopReason: 'error', errorMessage })];

function withFile(content, check) {
  const folder = mkdtempSync(join(tmpdir(), 'session-test-'));
  try {
    const file = join(folder, 'session.jsonl');
    if (content !== null) writeFileSync(file, content);
    return check(file, folder);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const breakdown = (fatal) => (error) => {
  assert.ok(error instanceof BenchBreakdown, String(error));
  assert.equal(error.fatal, fatal);
  return true;
};

// ---- readSession ----

test('metrics of a whole session', () => {
  assert.deepEqual(metrics(read('terminado')), EXPECTED);
});

test('a truncated last line is ignored and the metrics come out the same', () => {
  assert.deepEqual(metrics(read('truncada')), EXPECTED);
});

test('lines that are not JSON objects with a type are skipped wherever they are', () => {
  const lines = ['no json', '[1]', 'null', '7', '"x"', '{}', JSON.stringify(system()), '', '{"type":5}', JSON.stringify(assistant()), '{"typ'];
  withFile(lines.join('\n'), (file) => {
    assert.deepEqual(readSession(file), [system(), assistant()]);
  });
});

test('long lines and characters split between reads survive', () => {
  const long = 'ñ€'.repeat(100000);
  withFile(`${JSON.stringify(system())}\n${JSON.stringify(assistant({ content: [{ type: 'text', text: long }] }))}\n`, (file) => {
    assert.equal(readSession(file)[1].message.content[0].text, long);
  });
});

test('a session that is missing, absent, not a file or without a system message is a breakdown', () => {
  assert.throws(() => readSession(null), breakdown(false));
  withFile(null, (file, folder) => {
    assert.throws(() => readSession(file), breakdown(false));
    assert.throws(() => readSession(folder), breakdown(false));
    const fifo = join(folder, 'fifo');
    execFileSync('/usr/bin/mkfifo', [fifo]);
    assert.throws(() => readSession(fifo), breakdown(false));
  });
  withFile('', (file) => assert.throws(() => readSession(file), breakdown(false)));
  withFile('{"type":"session"}\n', (file) => assert.throws(() => readSession(file), breakdown(false)));
});

// ---- metrics ----

test('unexpected shapes count as nothing', () => {
  const entries = [
    system({ sections: 'x', toolsAdded: 'read', toolsRemoved: {} }),
    system({ sections: { skills: 7 }, toolsAdded: [null, {}, { name: 3 }] }),
    { type: 'message' },
    { type: 'message', message: null },
    { type: 'usage', usage: 'many' },
    assistant({ content: 'text', usage: { input: '5', output: -1, cacheRead: Infinity }, durationMs: 'long' }),
    assistant({ content: [null, 3, { type: 'toolCall' }, { type: 'toolCall', id: 'a', name: 'bash', arguments: { command: 7 } }, { type: 'toolCall', id: 'b', name: 'read', arguments: null }] }),
    toolResult('a', { durationMs: -5 }),
    toolResult('b', { isError: 'yes' }),
  ];
  assert.deepEqual(metrics(entries), {
    modelMs: 0, toolMs: 0, tokensIn: 0, tokensOut: 0, tokensCache: 0, turns: 2, toolCalls: 3, toolErrors: 0,
    skillsRead: [], loadedSkills: [], loadedTools: [],
  });
});

test('a later system message replaces or removes the skills, and a tool can be redeclared', () => {
  const section = (name) => `<skills>\n<available_skills>\n<skill><name>${name}</name><location>/opt/${name}/SKILL.md</location></skill>\n</available_skills>\n</skills>`;
  const first = system({ sections: { skills: section('one') }, toolsAdded: [{ name: 'read' }] });
  const replaced = system({ sections: { skills: section('two &amp; three') }, toolsRemoved: [{ name: 'read' }], toolsAdded: [{ name: 'read' }] });
  const untouched = system({ sections: { cwd: 'x' } });
  assert.deepEqual(metrics([first, replaced, untouched]).loadedSkills, ['two & three']);
  assert.deepEqual(metrics([first, replaced, untouched]).loadedTools, ['read']);
  assert.deepEqual(metrics([first, system({ sections: { skills: null } })]).loadedSkills, []);
});

const readsBy = (name, args, result = {}) => metrics([
  header,
  system({ sections: { skills: '<skill><name>alpha</name><location>/opt/skills/alpha-dir/SKILL.md</location></skill><skill><name>solo</name><location>/opt/skills/solo.md</location></skill>' } }),
  assistant({ content: [{ type: 'toolCall', id: 'x', name, arguments: args }] }),
  ...(result === null ? [] : [toolResult('x', result)]),
]).skillsRead;

test('skillsRead: what the model read with read or bash, by the name of the skill', () => {
  for (const [command, expected] of [
    ['cat /opt/skills/alpha-dir/SKILL.md', ['alpha']],
    ['cd /opt/skills/alpha-dir && cat SKILL.md', ['alpha']],
    ["sed -n '1,40p' \"/opt/skills/other/SKILL.md\"", ['other']],
    ['ls /opt; head -n 5 /opt/skills/one/SKILL.md /opt/skills/two/SKILL.md', ['one', 'two']],
    ['cat /opt/skills/solo.md', ['solo']],
    ['LC_ALL=C /bin/cat /opt/skills/other/SKILL.md 2>/dev/null', ['other']],
    ['ls /opt/skills/other/SKILL.md', []],
    ['find / -name SKILL.md', []],
    ['grep -r name /opt/skills/other/SKILL.md', []],
    ['echo "cat /opt/skills/other/SKILL.md"', []],
    ['cat > /opt/skills/other/SKILL.md <<EOF\nx\nEOF', []],
    ['cat notes >> SKILL.md', []],
    ['sed -i s/a/b/ /opt/skills/other/SKILL.md', []],
    ['cat /opt/skills/*/SKILL.md', []],
    ['cat /opt/skills/other/README.md', []],
  ]) {
    assert.deepEqual(readsBy('bash', { command }), expected, command);
  }
  assert.deepEqual(readsBy('read', { path: '@/opt/skills/alpha-dir/SKILL.md' }), ['alpha']);
  assert.deepEqual(readsBy('read', { path: '../skills/other/SKILL.md' }), ['other']);
  assert.deepEqual(readsBy('read', { path: '/opt/skills/solo.md' }), ['solo']);
});

test('skillsRead: not a failed or unanswered call, not a write or an edit, and each skill once', () => {
  const path = '/opt/skills/alpha-dir/SKILL.md';
  assert.deepEqual(readsBy('read', { path }, { isError: true }), []);
  assert.deepEqual(readsBy('read', { path }, null), []);
  assert.deepEqual(readsBy('write', { path, content: 'x' }), []);
  assert.deepEqual(readsBy('edit', { path, edits: [] }), []);
  const twice = ['1', '2'].flatMap((id) => [assistant({ content: [{ type: 'toolCall', id, name: 'read', arguments: { path } }] }), toolResult(id)]);
  assert.deepEqual(metrics([system(), ...twice]).skillsRead, ['alpha-dir']);
});

test('the using-superpowers text injected by the extension is not a read and does not trip checkLoaded', () => {
  const injected = '<EXTREMELY_IMPORTANT>\nsuperpowers:using-superpowers bootstrap for pi\n<skill><name>using-superpowers</name></skill>\nSKILL.md';
  const result = metrics([
    system({ toolsAdded: [{ name: 'read' }] }),
    { type: 'message', message: { role: 'user', content: [{ type: 'text', text: injected }] } },
    { type: 'custom_message', customType: 'x', content: injected },
    assistant({ content: [{ type: 'text', text: injected }] }),
  ]);
  assert.deepEqual(result.skillsRead, []);
  assert.deepEqual(result.loadedSkills, []);
  checkLoaded({ skillNames: [], tools: ['read'] }, result);
});

// ---- endState ----

test('each end state', () => {
  assert.equal(endState(read('terminado'), settled, WINDOW), 'terminó');
  assert.equal(endState(read('terminado'), { timedOut: true }, WINDOW), 'sin_tiempo');
  assert.equal(endState(read('contexto'), settled, WINDOW), 'contexto_agotado');
  assert.equal(endState(read('salida-cortada'), settled, WINDOW), 'salida_cortada');
  assert.equal(endState(read('error-modelo'), settled, WINDOW), 'error_modelo');
  assert.throws(() => endState(read('error-conexion'), settled, WINDOW), breakdown(false));
});

test('the context is exhausted from 64 tokens short of the window', () => {
  const cut = (totalTokens) => endState([assistant({ stopReason: 'length', usage: { totalTokens } })], settled, 1000);
  assert.equal(cut(936), 'contexto_agotado');
  assert.equal(cut(935), 'salida_cortada');
  assert.equal(endState([assistant({ stopReason: 'length' })], settled, 1000), 'salida_cortada');
  assert.throws(() => endState([assistant()], settled, undefined), TypeError);
});

test('only the last assistant message decides, and an expired time comes first', () => {
  assert.equal(endState([...failed('fetch failed'), assistant(), toolResult('a')], settled, WINDOW), 'terminó');
  assert.equal(endState(failed('fetch failed'), { timedOut: true }, WINDOW), 'sin_tiempo');
  assert.equal(endState([system()], { timedOut: true }, WINDOW), 'sin_tiempo');
  assert.equal(endState([assistant({ stopReason: 'aborted' })], settled, WINDOW), 'terminó');
  assert.equal(endState([assistant({ stopReason: 'toolUse' })], settled, WINDOW), 'terminó');
});

test('a run that settled without any answer is a breakdown', () => {
  assert.throws(() => endState([system()], settled, WINDOW), breakdown(false));
});

test('connection errors, the proxy failing to reach Ollama included, are breakdowns', () => {
  for (const message of [
    'fetch failed',
    'Connection error.: getaddrinfo ENOTFOUND localhost',
    'Connection error.',
    'Connection error.: connect ECONNREFUSED 127.0.0.1:11434',
    '502: {"message":"El banco no pudo conectar con Ollama"}',
  ]) {
    assert.throws(() => endState(failed(message), settled, WINDOW), breakdown(false), message);
  }
});

// Ollama's own texts when the process that runs the model dies or runs out of memory.
const CRASHES = [
  'an error was encountered while running the model: unexpected EOF',
  'model runner has unexpectedly stopped, this may be due to resource limitations or an internal error, check ollama server logs for details',
  'llama-server process has terminated: signal: killed',
  'llama-server process no longer running: -1 ',
  'error reading llama-server chat response: unexpected EOF',
  'error reading llama-server response: read tcp 127.0.0.1:5->127.0.0.1:6: read: connection reset by peer',
  'Compute error.',
];
// As pi writes them: an HTTP 5xx, and an error inside a stream already begun.
const asPi = (text) => [
  `500: ${JSON.stringify({ message: text, type: 'api_error', param: null, code: null })}`,
  `503: ${JSON.stringify({ message: text })}`,
  text,
  JSON.stringify(text),
];

test('a crash of the model runner is a breakdown, not a result of the model', () => {
  for (const message of CRASHES.flatMap(asPi)) {
    assert.throws(() => endState(failed(message), settled, WINDOW), breakdown(false), message);
  }
});

test('a 429 of the proxy, caused by the model, and other errors are results of the model', () => {
  for (const message of ['429: {"message":"Demasiadas peticiones de chat a la vez"}', 'terminated', undefined, 7]) {
    assert.equal(endState(failed(message), settled, WINDOW), 'error_modelo', String(message));
  }
});

test('transport words quoted from what the model wrote are a result of the model', () => {
  for (const quoted of [
    'connect ECONNREFUSED 127.0.0.1:11434',
    'fetch failed',
    'getaddrinfo ENOTFOUND localhost',
    'Connection error.',
    '502: {"message":"El banco no pudo conectar con Ollama"}',
    ...CRASHES,
    ...CRASHES.flatMap(asPi),
  ]) {
    const message = `500: ${JSON.stringify({ message: `error parsing tool call: raw='${quoted}', err=invalid character` })}`;
    assert.equal(endState(failed(message), settled, WINDOW), 'error_modelo', message);
  }
});

// ---- checkLoaded ----

const arm = (fields = {}) => ({
  skillNames: ['alpha', 'beta'], tools: ['read', 'bash'], piArgs: ['--tools', 'read,bash'], extensions: [], ...fields,
});

test('checkLoaded accepts the declared skills and tools, and extra tools of extensions', () => {
  checkLoaded(arm({ skillNames: ['beta', 'alpha'] }), metrics(read('terminado')));
});

test('checkLoaded stops the experiment on a skill too few or too many, or a declared tool absent', () => {
  const loaded = metrics(read('terminado'));
  for (const wrong of [
    arm({ skillNames: ['alpha', 'beta', 'gamma'] }),
    arm({ skillNames: ['alpha'] }),
    arm({ skillNames: [] }),
    arm({ tools: ['read', 'grep'] }),
    arm({ tools: ['read', 'old_tool'] }),
  ]) {
    assert.throws(() => checkLoaded(wrong, loaded), breakdown(true), JSON.stringify(wrong));
  }
});

test('checkLoaded asks for no tools when the arm declares none', () => {
  const loaded = { loadedSkills: [], loadedTools: ['other'] };
  checkLoaded({ skillNames: [], tools: null }, loaded);
  // resolveArms fills the default four and passes no `--tools`.
  checkLoaded({ skillNames: [], tools: ['read', 'bash', 'edit', 'write'], piArgs: ['--no-extensions'] }, loaded);
  assert.throws(() => checkLoaded({ skillNames: [], tools: ['read'], piArgs: ['--tools', 'read'] }, loaded), breakdown(true));
});
