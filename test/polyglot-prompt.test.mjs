import assert from 'node:assert/strict';
import test from 'node:test';
import { buildPrompt, PROMPT_VERSION } from '../src/polyglot/prompt.mjs';

const task = { id: 'bob', name: 'bob', instructions: '# Bob\n\nSay something back.', solutionFile: 'bob.js', specFile: 'bob.spec.js' };

test('the prompt names the exercise, its file and its instructions, and says the tests are hidden', () => {
  const prompt = buildPrompt(task);
  assert.equal(PROMPT_VERSION, 1);
  assert.match(prompt, /bob/);
  assert.ok(prompt.includes(task.instructions));
  assert.ok(prompt.includes('./bob.js'));
  assert.match(prompt, /A hidden Jest test suite grades your solution; a solution that fails any test scores zero\./);
  assert.match(prompt, /node node_modules\/jest\/bin\/jest\.js/);
  assert.match(prompt, /export/);
  assert.match(prompt, /Only \.\/bob\.js is graded: put all your code in that one file/);
});

test('it never mentions the spec, the reference, size, or Rhino', () => {
  const prompt = buildPrompt(task);
  for (const word of [/bob\.spec/, /proof/, /\.meta/, /bytes/i, /as few/i, /rhino/i]) assert.doesNotMatch(prompt, word);
});

test('only the solve and solve-tmp variants exist', () => {
  assert.equal(buildPrompt(task, 'solve'), buildPrompt(task));
  assert.throws(() => buildPrompt(task, 'golf'), /variante/);
});

test('solve-tmp is solve plus a line that sends scratch files to $TMPDIR, never /tmp (DT-2)', () => {
  const plain = buildPrompt(task, 'solve');
  const tmp = buildPrompt(task, 'solve-tmp');
  assert.notEqual(tmp, plain);
  assert.match(tmp, /\$TMPDIR/);
  assert.match(tmp, /not \/tmp|never \/tmp/i);
  assert.doesNotMatch(plain, /TMPDIR/);
  assert.equal(tmp.replace(/^.*TMPDIR.*\n/m, ''), plain);
});
