// Runs experiments one after another as `pi-here-bench run <file>` child processes:
// what chain.sh did by hand. It never touches the meter: `run` does the preflight,
// the lock and the saving, and `pause` is the bench's own command.
import { spawn } from 'node:child_process';
import { basename } from 'node:path';

// Lines of a stream, whole: a chunk may end in the middle of one.
function lineSplitter(onLine) {
  let rest = '';
  return (chunk) => {
    rest += chunk.toString('utf8');
    const parts = rest.split('\n');
    rest = parts.pop();
    for (const part of parts) if (part.trim()) onLine(part);
  };
}

/**
 * `{pause(), stop(), done}`. `done` resolves to `{results: [{file, code}], paused, stopped}`.
 * A file that ends with a code other than 0 stops the chain; `pause()` asks the running
 * experiment to stop after its current run and the chain does not go on.
 */
export function runChain(files, { spawnFn = spawn, node = process.execPath, bin, onLine = () => {}, results, beforeRun = async () => {} } = {}) {
  let current = null;
  let paused = false;
  let stopped = false;
  const extra = results === undefined ? [] : ['--results', results];

  const done = (async () => {
    const out = [];
    for (const file of files) {
      if (paused || stopped) break;
      const name = basename(file, '.json');
      try {
        await beforeRun(file);
      } catch (error) {
        onLine(`Aviso antes de ${name}: ${error.message}`);
      }
      if (paused || stopped) break;
      const code = await new Promise((resolve) => {
        const child = spawnFn(node, [bin, 'run', file, ...extra], { stdio: ['ignore', 'pipe', 'pipe'] });
        current = { child, name };
        child.stdout?.on('data', lineSplitter(onLine));
        child.stderr?.on('data', lineSplitter(onLine));
        child.on('error', (error) => {
          onLine(`Error al lanzar ${name}: ${error.message}`);
          resolve(1);
        });
        child.on('close', (exit, signal) => resolve(exit ?? (signal ? 130 : 1)));
      });
      current = null;
      out.push({ file, code });
      if (code !== 0) break;
    }
    return { results: out, paused, stopped };
  })();

  return {
    done,
    pause() {
      if (!current || paused) return;
      paused = true;
      const asker = spawnFn(node, [bin, 'pause', current.name, ...extra], { stdio: 'ignore' });
      asker.on?.('error', () => {});
    },
    stop() {
      stopped = true;
      current?.child.kill('SIGINT');
    },
  };
}
