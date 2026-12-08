import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getSuite } from '../src/suites.mjs';
import { defaultReadAllow, runProfile } from '../src/sandbox.mjs';
import { prepareWork, readAllow } from '../src/polyglot/work.mjs';

const REAL = fileURLToPath(new URL('../data/suites/polyglot-js', import.meta.url));
const have = existsSync(join(REAL, 'suite.json'));

test('polyglot-js is wired in the registry with its own pieces', () => {
  const suite = getSuite('polyglot-js');
  assert.equal(suite.usesRhino, false);
  assert.deepEqual(suite.prompts, ['solve', 'solve-tmp']);
  assert.equal(suite.solutionFile({ solutionFile: 'bob.js' }), 'bob.js');
  assert.equal(suite.defaultTasks.length, 48);
});

test('the model starts with the stub, the package setup and a link to the packages; never the spec or the reference', { skip: !have }, (t) => {
  const work = realpathSync(mkdtempSync(join(tmpdir(), 'phb-pwork-')));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  prepareWork(work, { id: 'grep' }, REAL);
  for (const name of ['grep.js', 'package.json', 'babel.config.js', 'data/iliad.txt']) assert.ok(existsSync(join(work, name)), name);
  for (const name of ['grep.spec.js', 'proof.ci.js', '.meta', 'hidden']) assert.equal(existsSync(join(work, name)), false, name);
  assert.ok(lstatSync(join(work, 'node_modules')).isSymbolicLink());
  assert.deepEqual(readAllow(REAL), [realpathSync(join(REAL, 'deps', 'node_modules'))]);
});

test('inside the run profile: Jest runs, the packages cannot be changed, the hidden files cannot be read', { skip: !have }, (t) => {
  const run = realpathSync(mkdtempSync(join(tmpdir(), 'phb-prun-')));
  t.after(() => rmSync(run, { recursive: true, force: true }));
  const work = join(run, 'work');
  mkdirSync(work);
  const home = homedir();
  prepareWork(work, { id: 'two-bucket' }, REAL);
  writeFileSync(join(work, 'mine.spec.js'), "test('a', () => { expect(1 + 1).toBe(2); });\n");
  const node = realpathSync(process.execPath);
  const profile = join(dirname(run), `${run.split('/').pop()}.sb`);
  t.after(() => rmSync(profile, { force: true }));
  writeFileSync(profile, runProfile({ home, runDir: run, readAllow: [...defaultReadAllow(home), ...readAllow(REAL)], port: 41999 }));
  const env = { PATH: `${dirname(node)}:/usr/bin:/bin`, HOME: join(run, 'home'), TMPDIR: work, LANG: 'en_US.UTF-8' };
  const sh = (code) => spawnSync('/usr/bin/sandbox-exec', ['-f', profile, node, '-e', code], { cwd: work, env, encoding: 'utf8' });
  const jest = spawnSync('/usr/bin/sandbox-exec', ['-f', profile, node, 'node_modules/jest/bin/jest.js', '--runInBand', '--ci', 'mine.spec.js'],
    { cwd: work, env, encoding: 'utf8' });
  assert.equal(jest.status, 0, jest.stderr);
  assert.notEqual(sh("require('fs').writeFileSync('node_modules/jest/INJECTED', 'x')").status, 0, 'packages are read-only to the run');
  assert.equal(existsSync(join(REAL, 'deps', 'node_modules', 'jest', 'INJECTED')), false);
  assert.notEqual(sh(`require('fs').readFileSync(${JSON.stringify(join(REAL, 'tasks', 'two-bucket', 'hidden', 'proof.ci.js'))})`).status, 0, 'the reference stays hidden');
  assert.notEqual(sh(`require('fs').readdirSync(${JSON.stringify(join(REAL, 'tasks'))})`).status, 0, 'so do the other exercises');
});
