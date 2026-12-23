import test from 'node:test';
import assert from 'node:assert/strict';
import { withOwnContext } from '../src/tui/app.mjs';

test('marca qué modelos fijan su num_ctx; si Ollama no contesta por uno, lo deja sin marcar', async () => {
  const showFn = async (name) => {
    if (name === 'roto') throw new Error('sin respuesta');
    return { parameters: name === 'con' ? 'temperature 1\nnum_ctx                        262144' : 'temperature 1' };
  };
  const models = [{ name: 'con', bench: false }, { name: 'sin', bench: false }, { name: 'roto', bench: true }];
  assert.deepEqual(await withOwnContext(models, { showFn }), [
    { name: 'con', bench: false, ownContext: true },
    { name: 'sin', bench: false, ownContext: false },
    { name: 'roto', bench: true },
  ]);
});
