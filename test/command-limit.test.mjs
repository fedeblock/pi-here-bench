import test from 'node:test';
import assert from 'node:assert/strict';
import { commandLimitSource } from '../src/command-limit.mjs';

async function handler(seconds) {
  const { default: extension } = await import(`data:text/javascript,${encodeURIComponent(commandLimitSource(seconds))}`);
  let on;
  extension({ on: (name, fn) => { assert.equal(name, 'tool_call'); on = fn; } });
  return (toolName, input) => { on({ toolName, input }); return input; };
}

test('bash gets the limit unless it asked for less', async () => {
  const call = await handler(600);
  assert.equal(call('bash', {}).timeout, 600);
  assert.equal(call('bash', { timeout: 5000 }).timeout, 600);
  assert.equal(call('bash', { timeout: 30 }).timeout, 30);
  for (const timeout of [0, -1, 'x', null]) assert.equal(call('bash', { timeout }).timeout, 600);
});
test('other tools are left alone', async () => {
  assert.deepEqual((await handler(600))('read', { path: 'a' }), { path: 'a' });
});
