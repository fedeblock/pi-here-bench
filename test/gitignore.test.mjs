import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const ignored = (path) => spawnSync('git', ['check-ignore', '-q', path], { cwd: ROOT }).status === 0;

test('.gitignore ignora la carpeta sets/ de la raíz pero no el código de src/sets/', () => {
  assert.equal(ignored('sets/mi-set/set.json'), true);
  assert.equal(ignored('src/sets/suite.mjs'), false);
  assert.equal(ignored('src/sets/commands.mjs'), false);
});
