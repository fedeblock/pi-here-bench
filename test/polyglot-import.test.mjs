import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { BenchBreakdown } from '../src/errors.mjs';
import { hashPolyglot, importPolyglot, loadPolyglotTask } from '../src/polyglot/import.mjs';
import { TASKS } from '../src/polyglot/tasks.mjs';

const DEPS = { '@babel/core': '^7', jest: '^29' };

function exercise(root, slug, { deps = DEPS, solution = [`${slug}.js`], test: specs = [`${slug}.spec.js`], intro = true, append = false, extra = false } = {}) {
  const put = (path, content) => {
    mkdirSync(dirname(join(root, slug, path)), { recursive: true });
    writeFileSync(join(root, slug, path), content);
  };
  put('.meta/config.json', JSON.stringify({ files: { solution, test: specs, example: ['.meta/proof.ci.js'] } }));
  put('.meta/proof.ci.js', 'export const answer = () => 42;\n');
  put('.meta/tests.toml', '[canonical-tests]\n');
  put('.docs/instructions.md', `# Instructions\n\nDo ${slug}.\n`);
  if (intro) put('.docs/introduction.md', `# Introduction\n\nAbout ${slug}.\n`);
  if (append) put('.docs/instructions.append.md', '# Append\n\nExtra.\n');
  put(`${slug}.js`, 'export const answer = () => {\n  throw new Error("Remove this statement");\n};\n');
  put(`${slug}.spec.js`, "import { answer } from './x';\nxtest('a', () => expect(answer()).toBe(42));\n");
  put('package.json', JSON.stringify({ name: slug, devDependencies: deps, dependencies: {} }));
  put('babel.config.js', 'module.exports = {};\n');
  put('.eslintrc', '{}\n');
  if (extra) put('data/lines.txt', 'one\n');
}

// A tarball shaped like GitHub's: one folder on top, `javascript/exercises/practice` inside.
function tarball(base, slugs, options = {}) {
  const top = join(base, 'src', 'polyglot-benchmark-abc');
  const practice = join(top, 'javascript', 'exercises', 'practice');
  mkdirSync(practice, { recursive: true });
  for (const slug of slugs) exercise(practice, slug, options[slug]);
  const file = join(base, 'p.tgz');
  execFileSync('tar', ['-czf', file, '-C', join(base, 'src'), 'polyglot-benchmark-abc']);
  return readFileSync(file);
}

const fetchOf = (body) => async () => ({ ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) });
const noInstall = () => {};

function setup(t, slugs = ['bob', 'ledger'], options) {
  const base = mkdtempSync(join(tmpdir(), 'phb-poly-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  return { base, dest: join(base, 'suite'), body: tarball(base, slugs, options) };
}

test('imports only the chosen exercises and keeps the hidden files apart from what the model gets', async (t) => {
  const { dest, body } = setup(t);
  const { tasks } = await importPolyglot({ dest, fetchFn: fetchOf(body), install: noInstall, tasks: ['bob'] });
  assert.equal(tasks, 1);
  assert.equal(existsSync(join(dest, 'tasks', 'ledger')), false);
  const task = loadPolyglotTask(dest, 'bob', ['bob']);
  assert.equal(task.id, 'bob');
  assert.equal(task.solutionFile, 'bob.js');
  assert.equal(task.specFile, 'bob.spec.js');
  assert.ok(task.instructions.indexOf('About bob') < task.instructions.indexOf('Do bob'), 'introduction first');
  const given = join(dest, 'tasks', 'bob', 'files');
  for (const name of ['bob.js', 'package.json', 'babel.config.js']) assert.ok(existsSync(join(given, name)), name);
  for (const name of ['bob.spec.js', 'proof.ci.js', '.meta', '.eslintrc']) assert.equal(existsSync(join(given, name)), false, name);
  assert.ok(existsSync(join(dest, 'tasks', 'bob', 'hidden', 'bob.spec.js')));
  assert.ok(existsSync(join(dest, 'tasks', 'bob', 'hidden', 'proof.ci.js')));
});

test('fixture files an exercise brings (grep has a data folder) go with what the model gets', async (t) => {
  const { dest, body } = setup(t, ['bob'], { bob: { extra: true } });
  await importPolyglot({ dest, fetchFn: fetchOf(body), install: noInstall, tasks: ['bob'] });
  assert.equal(readFileSync(join(dest, 'tasks', 'bob', 'files', 'data', 'lines.txt'), 'utf8'), 'one\n');
  assert.equal(existsSync(join(dest, 'tasks', 'bob', 'hidden', 'data')), false);
});

test('the append file goes last, and the hash follows the content', async (t) => {
  const first = setup(t, ['bob'], { bob: { append: true } });
  await importPolyglot({ dest: first.dest, fetchFn: fetchOf(first.body), install: noInstall, tasks: ['bob'] });
  const { instructions } = loadPolyglotTask(first.dest, 'bob', ['bob']);
  assert.ok(instructions.indexOf('Do bob') < instructions.indexOf('Extra.'));
  const before = hashPolyglot(first.dest);
  assert.equal(JSON.parse(readFileSync(join(first.dest, 'suite.json'), 'utf8')).hash, before);
  mkdirSync(join(first.dest, 'deps', 'node_modules'), { recursive: true });
  writeFileSync(join(first.dest, 'deps', 'node_modules', 'x.js'), 'what npm installs is not hashed');
  assert.equal(hashPolyglot(first.dest), before);
  writeFileSync(join(first.dest, 'tasks', 'bob', 'hidden', 'bob.spec.js'), 'changed');
  assert.notEqual(hashPolyglot(first.dest), before);
});

test('it refuses what would make the suite unsound', async (t) => {
  const cases = [
    ['an exercise that is missing', ['bob'], undefined, ['bob', 'zed']],
    ['two solution files', ['bob'], { bob: { solution: ['a.js', 'b.js'] } }, ['bob']],
    ['two test files', ['bob'], { bob: { test: ['a.spec.js', 'b.spec.js'] } }, ['bob']],
    ['different dependencies', ['bob', 'eve'], { eve: { deps: { jest: '^30' } } }, ['bob', 'eve']],
  ];
  for (const [name, slugs, options, wanted] of cases) {
    const { dest, body } = setup(t, slugs, options);
    await assert.rejects(importPolyglot({ dest, fetchFn: fetchOf(body), install: noInstall, tasks: wanted }), BenchBreakdown, name);
    assert.equal(existsSync(dest), false, `${name}: nothing is left behind`);
  }
});

test('a folder that is not an imported suite is never replaced, and a download failure is a breakdown', async (t) => {
  const { dest, body } = setup(t);
  mkdirSync(dest);
  writeFileSync(join(dest, 'mine.txt'), 'x');
  await assert.rejects(importPolyglot({ dest, fetchFn: fetchOf(body), install: noInstall, tasks: ['bob'] }), /no se toca/);
  assert.equal(readFileSync(join(dest, 'mine.txt'), 'utf8'), 'x');
  const other = join(dirname(dest), 'other');
  await assert.rejects(importPolyglot({ dest: other, fetchFn: async () => ({ ok: false, status: 404 }), install: noInstall, tasks: ['bob'] }), BenchBreakdown);
});

test('loading a task outside the list, or with a path in its name, is refused', async (t) => {
  const { dest, body } = setup(t);
  await importPolyglot({ dest, fetchFn: fetchOf(body), install: noInstall, tasks: ['bob'] });
  assert.throws(() => loadPolyglotTask(dest, 'ledger', ['bob']), BenchBreakdown);
  assert.throws(() => loadPolyglotTask(dest, '../bob', ['../bob']), BenchBreakdown);
  assert.ok(TASKS.length === 48 && !TASKS.includes('ledger'));
});
