// The only module of the TUI that touches the terminal: raw mode, the alternate
// screen, keys in, text out. It always puts the terminal back, whatever happens.
import { apply, initial, reduce, render } from './screens.mjs';
import { parseKey } from './widgets.mjs';

const ENTER_SCREEN = '\x1b[?1049h\x1b[?25l';
const LEAVE_SCREEN = '\x1b[?25h\x1b[?1049l';
const CLEAR = '\x1b[H\x1b[2J';

/**
 * Runs the TUI until an `exit` effect. `handlers` do the effects: `launch(effect, {event})`,
 * `compare(effect, {event})`, `pause(effect)`, `refresh(effect, {event})`, `exit(effect)`;
 * `event(e)` feeds `apply`. While the status board is in sight it asks to refresh every `refreshMs`.
 * Rejects (after restoring the terminal) if anything inside throws.
 */
export async function runTui({ ctx, stdin, stdout, handlers = {}, refreshMs = 10_000 }) {
  if (!stdin.isTTY) throw new Error('El TUI necesita una terminal interactiva (no se puede usar con una tubería ni un archivo)');
  let state = initial(ctx);
  let restored = false;
  const draw = () => {
    if (restored) return; // events from a child that outlives the screen must not paint the shell
    stdout.write(CLEAR + render(state, { width: stdout.columns ?? 80, height: stdout.rows ?? 24 }));
  };
  const restore = () => {
    if (restored) return;
    restored = true;
    try {
      stdin.setRawMode(false);
      stdin.pause();
    } finally {
      stdout.write(LEAVE_SCREEN);
    }
  };

  return new Promise((resolve, reject) => {
    let timer;
    const finish = (error) => {
      clearInterval(timer);
      stdin.off('data', onData);
      stdout.off('resize', draw);
      process.off('exit', restore);
      restore();
      if (error) reject(error);
      else resolve();
    };
    const event = (payload) => {
      if (restored) return;
      try {
        state = apply(state, payload);
        draw();
      } catch (error) {
        finish(error);
      }
    };
    const act = async (effect) => {
      const handler = handlers[effect.type];
      if (effect.type === 'exit') {
        await handler?.(effect);
        finish();
      } else if (handler) await handler(effect, { event });
    };
    const onData = async (chunk) => {
      const key = parseKey(chunk);
      if (key === null) return;
      try {
        const result = reduce(state, key, ctx);
        state = result.state;
        draw();
        if (result.effect) await act(result.effect);
      } catch (error) {
        finish(error);
      }
    };

    stdin.setRawMode(true);
    stdin.resume();
    stdout.write(ENTER_SCREEN);
    stdin.on('data', onData);
    stdout.on('resize', draw);
    process.once('exit', restore);
    timer = setInterval(async () => {
      if (state.screen !== 'status') return;
      try {
        await act({ type: 'refresh' });
      } catch (error) {
        finish(error);
      }
    }, refreshMs);
    draw();
  });
}
