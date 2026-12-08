import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { importCodegolf, loadTask } from '../src/codegolf/import.mjs';
import { buildPrompt, PROMPT_VERSION } from '../src/codegolf/prompt.mjs';

const BASE = 'https://bjin.github.io/go-codegolf-benchmark/';
const data = JSON.parse(readFileSync(new URL('./fixtures/data-mini.json', import.meta.url), 'utf8'));
const TESTS = {
  '02': '{"input":["1","999"],"output":3}\n{"input":["1246","804"],"output":2}\n',
  22: '{"input":[51966,49374],"output":7}\n{"input":[1,129],"output":7}\n',
};
// Invented stand-ins: no third-party code is committed. No trailing newline on purpose.
const SOLUTION = 'g={g(a,b)"$&"}.g';

// Serves only the known URLs, so a test can never reach the network.
function fakeSite({ source = data, tests = TESTS, solutions = { 'model-a': SOLUTION }, broken, requests = [] } = {}) {
  const pages = new Map([[`${BASE}data.json`, JSON.stringify(source)]]);
  for (const problem of source.problems) {
    pages.set(`${BASE}tests/${problem.id}.jsonl`, tests[problem.id]);
    pages.set(new URL(problem.solutions_url, BASE).href, JSON.stringify({ js: solutions, py: { 'model-a': 'x' } }));
  }
  return async (url, options) => {
    const href = String(url);
    requests.push({ href, options });
    if (href === `${BASE}${broken}`) return { ok: false, status: 404, text: async () => '<html>not found</html>' };
    if (!pages.has(href)) throw new Error(`unexpected URL ${href}`);
    return { ok: true, status: 200, text: async () => pages.get(href) };
  };
}

const fetchFn = fakeSite();
const root = mkdtempSync(join(tmpdir(), 'codegolf-test-'));
const dest = join(root, 'shared');
const fresh = (name) => join(root, name, 'codegolf-js');
before(() => importCodegolf({ dest, fetchFn }));
after(() => rmSync(root, { recursive: true, force: true }));

test('rhino version follows problem number', () => {
  assert.equal(loadTask(dest, '02').rhino, '1.7R4');
  assert.equal(loadTask(dest, '22').rhino, '1.7.7');
});

test('writes the documented layout', async () => {
  const target = fresh('layout');
  const result = await importCodegolf({ dest: target, fetchFn });
  assert.equal(result.tasks, 2);
  const suite = JSON.parse(readFileSync(join(target, 'suite.json'), 'utf8'));
  assert.deepEqual(Object.keys(suite), ['id', 'hash', 'importedAt']);
  assert.equal(suite.id, 'codegolf-js');
  assert.equal(suite.hash, result.hash);
  assert.ok(!Number.isNaN(Date.parse(suite.importedAt)));
  assert.equal(readFileSync(join(target, 'tasks', '22', 'tests.jsonl'), 'utf8'), TESTS[22]);
  assert.deepEqual(readdirSync(join(target, 'published')).sort(), ['02__model-a.js', '22__model-a.js']);
  assert.equal(readFileSync(join(target, 'published', '22__model-a.js'), 'utf8'), SOLUTION);
});

test('loadTask returns the task fields plus parsed tests', () => {
  const task = loadTask(dest, '22');
  assert.deepEqual(Object.keys(task), ['id', 'name', 'statement', 'inputs', 'output', 'rhino', 'bestSize', 'tests']);
  assert.equal(task.name, 'Hexadecimal 7-Segment Display');
  assert.deepEqual(task.inputs, [
    { name: 'a', type: 'int', description: 'First number' },
    { name: 'b', type: 'int', description: 'Second number' },
  ]);
  assert.deepEqual(task.output, { type: 'int', description: 'Number of segments that are toggled' });
  assert.equal(task.bestSize, data.problems[1].cells.js.best);
  assert.deepEqual(task.tests, [{ input: [51966, 49374], output: 7 }, { input: [1, 129], output: 7 }]);
});

test('loadTask rejects unknown or unsafe ids', () => {
  assert.throws(() => loadTask(dest, '31'), /No existe la tarea/);
  assert.throws(() => loadTask(dest, '../22'), /no válido/);
});

test('statement keeps <pre> blocks verbatim', () => assert.ok(loadTask(dest, '22').statement.includes('\n ###   ...   ###')));

test('statement is plain text with paragraphs, nested lists and inline spacing', () => {
  const { statement } = loadTask(dest, '22');
  assert.ok(!/<\/?(p|code|pre|ol|ul|li|strong)\b/.test(statement));
  assert.ok(statement.includes('represent unlit ones.\n\nThe display has 8 hexadecimal digits'));
  assert.match(statement, /^1\. All numbers must fit in a 32-bit signed integer\.\n2\. Negative numbers/m);
  assert.match(statement, /^ {2}- `0` displays as `\[ {7}0\]`\.$/m);
  assert.ok(statement.includes('`[  C0FFEE]`'));
  assert.match(statement, /^- For the 6th digit/m);
});

test('<pre> blocks are fenced and inline code uses backticks', () => {
  const { statement } = loadTask(dest, '22');
  const source = data.problems[1].statement_html;
  // This block holds no entities, so it must appear byte for byte.
  const block = /<pre><code[^>]*>([\s\S]*?)<\/code><\/pre>/.exec(source)[1];
  assert.ok(statement.includes(`\n\n\`\`\`\n${block}\`\`\`\n\n`));
  assert.match(statement, /^`#` characters represent lit segments; `\.` characters represent unlit ones\.$/m);
  // Outside the fence nothing may read as a markdown heading.
  assert.doesNotMatch(statement.replace(/^```$[\s\S]*?^```$/gm, ''), /^\s*#/m);
});

test('code that backticks cannot hold stays as plain text, and fences outgrow their content', async () => {
  const source = structuredClone(data);
  source.problems[0].statement_html = '<pre><code>```\nx\n\n</code></pre>\n'
    + '<p><code>a`b</code> <code>&#96;</code> <code><strong>n</strong>!</code> <code></code><code>ok</code></p>';
  const target = fresh('backticks');
  await importCodegolf({ dest: target, fetchFn: fakeSite({ source }) });
  assert.equal(loadTask(target, '02').statement, '````\n```\nx\n\n````\n\na`b ` n! `ok`');
});

test('entities are decoded exactly once, in text and in <pre>', async () => {
  const source = structuredClone(data);
  source.problems[0].statement_html =
    '<pre><code class="language-text">  a &lt; b &amp;&amp; &quot;&amp;lt;&quot;\n</code></pre>\n'
    + '<p>See <a href="https://example.org/x">the &lt;link&gt;</a>\nnext line &amp;amp; done</p>';
  source.problems[0].inputs[0].description_html = '<code>1 &lt;= len(a)</code>';
  const target = fresh('entities');
  await importCodegolf({ dest: target, fetchFn: fakeSite({ source }) });
  const task = loadTask(target, '02');
  assert.equal(task.statement, '```\n  a < b && "&lt;"\n```\n\nSee the <link> next line &amp; done');
  assert.equal(task.inputs[0].description, '`1 <= len(a)`');
});

test('identifies itself with a generic User-Agent', async () => {
  const requests = [];
  await importCodegolf({ dest: fresh('agent'), fetchFn: fakeSite({ requests }) });
  assert.equal(requests.length, 5);
  for (const { options } of requests) assert.deepEqual(options.headers, { 'User-Agent': 'generic-client' });
});

test('hash is stable and changes with test data', async () => {
  const target = fresh('hash');
  const first = await importCodegolf({ dest: target, fetchFn });
  const again = await importCodegolf({ dest: target, fetchFn });
  assert.match(first.hash, /^[0-9a-f]{64}$/);
  assert.equal(again.hash, first.hash);
  const altered = { ...TESTS, 22: TESTS[22].replace('"output":7', '"output":8') };
  const changed = await importCodegolf({ dest: target, fetchFn: fakeSite({ tests: altered }) });
  assert.notEqual(changed.hash, first.hash);
  assert.equal(loadTask(target, '22').tests[0].output, 8);
  assert.deepEqual(readdirSync(join(root, 'hash')), ['codegolf-js']);
});

test('hash ignores published solutions but covers the best known size', async () => {
  const target = fresh('hash-scope');
  const { hash } = await importCodegolf({ dest: target, fetchFn });
  const solutions = { 'model-a': 'g=1', 'model-b': 'g=2' };
  const published = await importCodegolf({ dest: target, fetchFn: fakeSite({ solutions }) });
  assert.equal(published.hash, hash);
  assert.equal(readFileSync(join(target, 'published', '22__model-b.js'), 'utf8'), 'g=2');
  const source = structuredClone(data);
  source.problems[1].cells.js.best -= 1;
  const shorter = await importCodegolf({ dest: target, fetchFn: fakeSite({ source }) });
  assert.notEqual(shorter.hash, hash);
});

test('a failed download leaves nothing behind', async () => {
  const target = fresh('fail-empty');
  await assert.rejects(importCodegolf({ dest: target, fetchFn: fakeSite({ broken: 'tests/22.jsonl' }) }),
    /404.*tests\/22\.jsonl|tests\/22\.jsonl.*404/);
  assert.ok(!existsSync(target));
});

test('a failed download keeps the previous suite untouched', async () => {
  const target = fresh('fail-keep');
  const { hash } = await importCodegolf({ dest: target, fetchFn });
  const previous = readFileSync(join(target, 'suite.json'), 'utf8');
  await assert.rejects(importCodegolf({ dest: target, fetchFn: fakeSite({ broken: 'tests/22.jsonl' }) }));
  assert.equal(readFileSync(join(target, 'suite.json'), 'utf8'), previous);
  assert.ok(previous.includes(hash));
  assert.deepEqual(readdirSync(join(root, 'fail-keep')), ['codegolf-js']);
});

test('a network error is reported with its URL', async () => {
  const down = async () => { throw new TypeError('fetch failed'); };
  await assert.rejects(importCodegolf({ dest: fresh('down'), fetchFn: down }), /No se pudo descargar .*data\.json/);
});

test('rejects malformed test data', async () => {
  for (const bad of ['<html></html>', '', '{"input":[1]}\n']) {
    const target = fresh('malformed');
    await assert.rejects(importCodegolf({ dest: target, fetchFn: fakeSite({ tests: { ...TESTS, 22: bad } }) }),
      /tests\/22\.jsonl/);
    assert.ok(!existsSync(target));
  }
});

test('rejects names that would escape the suite folder', async () => {
  const evil = structuredClone(data);
  evil.problems[0].id = '../../x';
  for (const options of [{ solutions: { '../../evil': 'x' } }, { solutions: { '.hidden': 'x' } },
    { source: evil, tests: { ...TESTS, '../../x': TESTS['02'] } }]) {
    const target = fresh('evil');
    await assert.rejects(importCodegolf({ dest: target, fetchFn: fakeSite(options) }), /no válido/);
    assert.ok(!existsSync(target));
  }
});

test('refuses to replace a folder that is not an imported suite', async () => {
  const target = fresh('foreign');
  mkdirSync(target, { recursive: true });
  writeFileSync(join(target, 'notes.txt'), 'keep me');
  await assert.rejects(importCodegolf({ dest: target, fetchFn }), /no es una suite/);
  assert.equal(readFileSync(join(target, 'notes.txt'), 'utf8'), 'keep me');
});

test('prompt has the spec wording and no expected outputs from tests', () => {
  const p = buildPrompt(loadTask(dest, '22'));
  assert.match(p, /^Solve this programming task in JavaScript, in as few bytes as you can\./);
  assert.match(p, /Mozilla Rhino 1\.7\.7, not Node\.js\./);
  assert.match(p, /You can run: rhino file\.js/);
  assert.ok(!p.includes('[51966,49374]'));
});

test('prompt is the §9.1 template, literally', () => {
  const task = {
    name: 'Sum', statement: 'Add $& up.\n\n  keep', rhino: '1.7R4', bestSize: 4242,
    inputs: [{ name: 'a', type: 'int', description: 'First; number' }, { name: 'b', type: '[]int', description: 'Rest' }],
    output: { type: 'int', description: 'The total' },
    tests: [{ input: [31337, [1]], output: 31338 }],
  };
  assert.equal(PROMPT_VERSION, 1);
  assert.equal(buildPrompt(task), `Solve this programming task in JavaScript, in as few bytes as you can.

Save your solution to ./solution.js. The file must define a function named g.
A wrapper calls g once for every test case with the arguments listed below.
Return the result; do not print it.

The judge runs the file with Mozilla Rhino 1.7R4, not Node.js.
You can run: rhino file.js
All test cases run in the same process, so global state persists between calls.
Every byte of the file counts. Correctness comes first: a solution that fails
any test scores zero, however short it is.

## Sum

Add $& up.

  keep

Arguments: a (int): First; number
b ([]int): Rest
Returns: int: The total`);
});

test('cli rejects unknown commands without downloading', () => {
  const bin = fileURLToPath(new URL('../bin/pi-here-bench.mjs', import.meta.url));
  for (const args of [[], ['import'], ['import', 'other'], ['import', 'codegolf', 'extra']]) {
    const run = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
    assert.equal(run.status, 2);
    assert.match(run.stderr, /Uso: pi-here-bench import codegolf/);
  }
});

test('the solve prompt asks for correctness, not for size', () => {
  const task = { name: 'n', statement: 's', inputs: [], output: { type: 't', description: 'd' }, rhino: '1.7.7' };
  const solve = buildPrompt(task, 'solve');
  assert.ok(solve.startsWith('Solve this programming task in JavaScript.\n'));
  assert.ok(solve.includes('Correctness is what matters: a solution that fails\nany test scores zero. Code length does not matter.'));
  assert.doesNotMatch(solve, /bytes|byte of the file|short/i);
  assert.equal(buildPrompt(task, 'golf'), buildPrompt(task));
});

test('solve-tmp is the solve prompt plus a line that sends scratch files to $TMPDIR, never /tmp (DT-2)', () => {
  const task = { name: 'n', statement: 's', inputs: [], output: { type: 't', description: 'd' }, rhino: '1.7.7' };
  const plain = buildPrompt(task, 'solve');
  const tmp = buildPrompt(task, 'solve-tmp');
  assert.match(tmp, /\$TMPDIR/);
  assert.match(tmp, /not \/tmp|never \/tmp/i);
  assert.doesNotMatch(plain, /TMPDIR/);
  assert.equal(tmp.replace(/^.*TMPDIR.*\n/m, ''), plain);
  assert.doesNotMatch(tmp, /bytes|byte of the file|short/i);
});
