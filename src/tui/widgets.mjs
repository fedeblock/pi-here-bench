// The pieces of the TUI that hold no screen of their own: keys and lists.
// Pure: they return new states and strings; nothing here touches the terminal.

const KEYS = new Map([
  ['\x1b[A', 'up'], ['\x1b[B', 'down'], ['\x1b[C', 'right'], ['\x1b[D', 'left'],
  ['\r', 'enter'], ['\n', 'enter'], [' ', 'space'], ['\x1b', 'esc'], ['\x03', 'ctrl-c'], ['\x7f', 'backspace'], ['\b', 'backspace'],
]);

/** The key a chunk of raw input means: a name, `{char}` for a printable one, or null. */
export function parseKey(chunk) {
  const text = Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
  if (KEYS.has(text)) return KEYS.get(text);
  if (text.length === 1 && text >= ' ' && text !== '\x7f') return { char: text };
  return null;
}

/** `state = {items: [{label, disabled?}], multi, cursor, selected: [index]}`; returns a new state. */
export function list(state, key) {
  const last = state.items.length - 1;
  if (key === 'up') return { ...state, cursor: Math.max(0, state.cursor - 1) };
  if (key === 'down') return { ...state, cursor: Math.min(last, state.cursor + 1) };
  if (key === 'space' && state.multi && !state.items[state.cursor]?.disabled) {
    const on = state.selected.includes(state.cursor);
    const selected = on ? state.selected.filter((i) => i !== state.cursor) : [...state.selected, state.cursor].sort((a, b) => a - b);
    return { ...state, selected };
  }
  return state;
}

const stripAnsi = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
export const bold = (text) => `\x1b[1m${text}\x1b[0m`;
export const dim = (text) => `\x1b[2m${text}\x1b[0m`;
export const inverse = (text) => `\x1b[7m${text}\x1b[0m`;

/** Cuts `text` to `width` visible characters (ANSI sequences do not count). */
export function fit(text, width) {
  if (stripAnsi(text).length <= width) return text;
  return `${stripAnsi(text).slice(0, Math.max(0, width - 1))}…`;
}

/** `text` as lines of at most `width` characters, broken at a space when there is one. Drops ANSI styles. */
export function wrap(text, width) {
  return stripAnsi(text).split('\n').flatMap((line) => {
    const out = [];
    let rest = line;
    while (rest.length > width) {
      const space = rest.lastIndexOf(' ', width);
      out.push(rest.slice(0, space > 0 ? space : width));
      rest = rest.slice(space > 0 ? space + 1 : width);
    }
    return [...out, rest];
  });
}

/** The lines of a list that fit in `height`, scrolled so the cursor is in view. */
export function renderList(state, { width, height }) {
  const { items, cursor, selected, multi } = state;
  const start = Math.max(0, Math.min(cursor - Math.floor(height / 2), items.length - height));
  return items.slice(start, start + height).map((item, offset) => {
    const index = start + offset;
    const mark = multi ? (selected.includes(index) ? '[x] ' : '[ ] ') : '';
    const text = fit(`${index === cursor ? '> ' : '  '}${mark}${item.label}`, width);
    if (item.disabled) return dim(text);
    return index === cursor ? inverse(text) : text;
  });
}
