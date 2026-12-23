// The screens of the TUI as pure functions:
//   initial(ctx)            -> state
//   reduce(state, key, ctx) -> {state, effect?}   (a key the user pressed)
//   apply(state, event)     -> state              (something that happened outside)
//   render(state, {width, height}) -> string
// An effect is data (`launch`, `compare`, `pause`, `exit`): the caller does it.
import { ANALYSES } from '../compare/html.mjs';
import { buildExperiments, DEFAULTS } from './experiments.mjs';
import { basename } from 'node:path';
import { board, isTrial, passOf } from './board.mjs';
import { bold, dim, fit, list, renderList, wrap } from './widgets.mjs';

const MIN_WIDTH = 40;
const MIN_HEIGHT = 8;

const SETTING_OPTIONS = {
  reps: [1, 2, 3, 5],
  timeLimitSec: [300, 600, 900, 1800, 3600, 5400],
  thinking: ['off', 'low', 'medium'],
  commandTimeoutSec: [300, 600, 1200],
  prompt: [null], // the rest depend on the suites chosen
};
const SETTING_LABELS = {
  reps: 'Repeticiones por tarea', timeLimitSec: 'Límite por ejecución (s)', thinking: 'Razonamiento', commandTimeoutSec: 'Límite de cada comando (s)', prompt: 'Prompt',
};

const menuItems = (ctx, loaded = ctx.loaded ?? []) => [
  { id: 'launch', label: ctx.ollamaOk ? 'Lanzar series' : 'Lanzar series (Ollama no responde)', disabled: !ctx.ollamaOk },
  { id: 'existing', label: 'Lanzar o reanudar un experimento existente', disabled: !ctx.ollamaOk || !(ctx.experiments ?? []).length },
  { id: 'status', label: 'Estado de las series', disabled: !(ctx.experiments ?? []).length },
  { id: 'compare', label: 'Comparar series' },
  ...(loaded.length ? [{ id: 'unload', label: `Descargar de Ollama: ${loaded.join(', ')}` }] : []),
  { id: 'exit', label: 'Salir' },
];
const multi = (items) => ({ items, multi: true, cursor: 0, selected: [] });
const single = (items) => ({ items, multi: false, cursor: 0, selected: [] });
const picked = (state) => state.list.selected.map((index) => state.list.items[index]);

// A set made by the user says so; one that cannot be read says why it will not run.
const suiteLabel = (suite) => (suite.error ? `${suite.id}  [set con un error]` : `${suite.id}  (${suite.taskCount} tareas)${suite.kind === 'set' ? '  [set]' : ''}`);

export function initial(ctx) {
  return { screen: 'menu', list: single(menuItems(ctx)), stack: [], message: '', picks: {}, settings: { ...DEFAULTS }, loaded: ctx.loaded ?? [] };
}

// Goes to another screen, remembering where we were so `esc` can come back.
const go = (state, screen, patch = {}) => ({ ...state, ...patch, screen, message: '', stack: [...state.stack, { screen: state.screen, list: state.list, picks: state.picks }] });
const back = (state) => {
  const previous = state.stack.at(-1);
  if (!previous) return state;
  return { ...state, ...previous, stack: state.stack.slice(0, -1), message: '' };
};

// Ollama says it when it can; otherwise the name is the only clue there is.
const ownContext = (model) => model.ownContext ?? model.bench;

const settingText = (name, value) => (name === 'prompt' ? value ?? 'el de la suite' : String(value));

// What a setting can take: for the prompt, the variants every chosen suite offers.
function optionsOf(name, state, ctx) {
  if (name !== 'prompt') return SETTING_OPTIONS[name];
  const offered = state.picks.suites.map((suite) => ctx.suites.find((one) => one.id === suite.id)?.prompts ?? []);
  return [null, ...(offered[0] ?? []).filter((prompt) => offered.every((list) => list.includes(prompt)))];
}

function modelsScreen(state, ctx) {
  return go(state, 'models', {
    list: multi(ctx.models.map((model) => ({ label: ownContext(model) ? model.name : `${model.name}  ⚠ sin num_ctx propio`, value: model }))),
  });
}

function experimentsOf(state) {
  return buildExperiments({ models: state.picks.models, suites: state.picks.suites, settings: state.settings });
}

const runsIn = (state, ctx) => state.picks.suites
  .reduce((total, suite) => total + (ctx.suites.find((one) => one.id === suite.id)?.taskCount ?? 0), 0) * state.picks.models.length * state.settings.reps;

export function reduce(state, key, startCtx) {
  const ctx = { ...startCtx, ...state.fresh }; // what the last chain left, over what the TUI started with
  // Stopping: the run in progress has to end, and leaving now would hide that it is still going.
  if (state.screen === 'stopping') return { state };
  if (state.screen === 'confirm-exit') {
    // Ctrl-C again is not a yes: only `s` leaves.
    if (typeof key === 'object' && ['s', 'y'].includes(key.char?.toLowerCase())) {
      return { state: { ...state, screen: 'stopping' }, effect: { type: 'exit', stop: true } };
    }
    return { state: { ...back(state), chain: 'running' } };
  }
  if (key === 'ctrl-c') {
    if (state.screen === 'progress' && state.chain === 'running') return { state: { ...state, screen: 'confirm-exit', stack: [...state.stack, { screen: 'progress', list: state.list, picks: state.picks }] } };
    return { state, effect: { type: 'exit' } };
  }
  if (key === 'esc' && !['progress', 'working', 'done'].includes(state.screen)) { // `done` leaves for the menu
    return { state: back(state) };
  }
  switch (state.screen) {
    case 'menu': return menu(state, key, ctx);
    case 'models': return choose(state, key, 'models', 'Elige al menos un modelo', (s) => go(s, 'suites', {
      picks: { ...s.picks, models: picked(s).map((item) => item.value.name), unfixed: picked(s).filter((item) => !ownContext(item.value)).map((item) => item.value.name) },
      list: multi(ctx.suites.map((suite) => ({ label: suiteLabel(suite), value: suite }))),
    }));
    case 'suites': return choose(state, key, 'suites', 'Elige al menos una suite', (s) => go(s, 'settings', {
      picks: { ...s.picks, suites: picked(s).map((item) => ({ id: item.value.id, tasks: 'default' })) },
      // A prompt chosen for other suites may not be one of these.
      settings: { ...s.settings, prompt: undefined },
      list: single(Object.keys(SETTING_OPTIONS).map((name) => ({ label: name, value: name }))),
    }));
    case 'settings': return settings(state, key, ctx);
    case 'confirm':
      if (key === 'enter') {
        let experiments;
        try {
          experiments = experimentsOf(state);
        } catch (error) {
          return { state: { ...state, message: error.message } };
        }
        return { state: go(state, 'progress', { chain: 'running', pauseAsked: false, lines: [], names: experiments.map((item) => item.name) }), effect: { type: 'launch', experiments } };
      }
      return { state };
    case 'progress':
      if (typeof key === 'object' && key.char === 'p' && state.chain === 'running' && !state.pauseAsked) {
        return { state: { ...state, pauseAsked: true }, effect: { type: 'pause' } };
      }
      return { state };
    case 'pick-experiment': return pickExperiment(state, key);
    case 'confirm-files':
      if (key === 'enter') {
        return { state: go(state, 'progress', { chain: 'running', pauseAsked: false, lines: [], names: state.picks.chosen.map((one) => one.name) }), effect: { type: 'launch', files: state.picks.chosen.map((one) => one.file) } };
      }
      return { state };
    case 'status': {
      const rows = board(state.statusRows ?? [], { width: MIN_WIDTH, running: state.running }).length;
      if (key === 'up') return { state: { ...state, scroll: Math.max(0, (state.scroll ?? 0) - 1) } };
      if (key === 'down') return { state: { ...state, scroll: Math.min(Math.max(0, rows - 1), (state.scroll ?? 0) + 1) } };
      return { state };
    }
    case 'pick-results': return pickResults(state, key, ctx);
    case 'analyses': return analyses(state, key);
    case 'done':
      if (key === 'up') return { state: { ...state, scroll: Math.max(0, (state.scroll ?? 0) - 1) } };
      // The wrapped lines depend on the width; at the narrowest there are most.
      if (key === 'down') return { state: { ...state, scroll: Math.min(wrap(state.message ?? '', MIN_WIDTH).length + (state.results?.length ?? 0) + 7, (state.scroll ?? 0) + 1) } };
      if (key === 'enter' || key === 'esc') return { state: { ...initial(ctx), fresh: state.fresh } };
      return { state };
    default: return { state };
  }
}

function menu(state, key, ctx) {
  const next = list(state.list, key);
  if (key !== 'enter') return { state: { ...state, list: next } };
  const item = next.items[next.cursor];
  if (item.disabled) {
    const reasons = [];
    if (!ctx.ollamaOk && (item.id === 'launch' || item.id === 'existing')) reasons.push('Ollama no responde: no se pueden lanzar series');
    if (!(ctx.experiments ?? []).length && (item.id === 'existing' || item.id === 'status')) reasons.push('No hay experimentos en `experiments/`');
    const why = reasons.join(' · ') || 'No disponible';
    return { state: { ...state, list: next, message: why } };
  }
  switch (item.id) {
    case 'launch': return { state: modelsScreen(state, ctx) };
    case 'existing': return { state: pickExperimentScreen(state, ctx) };
    case 'status': return { state: go(state, 'status', { statusRows: ctx.experiments, running: ctx.running, scroll: 0 }), effect: { type: 'refresh' } };
    case 'compare': return { state: pickResultsScreen(state, ctx) };
    case 'unload':
      if (ctx.running) return { state: { ...state, list: next, message: `Hay un banco corriendo (\`${ctx.running}\`): descargar su modelo falsearía las medidas` } };
      return { state: { ...state, list: next, message: 'Descargando…' }, effect: { type: 'unload', names: state.loaded } };
    default: return { state, effect: { type: 'exit' } };
  }
}

// What differs between the chosen experiments and would make their series hard to compare.
const COMPARED = { timeLimitSec: 'límite de tiempo', reps: 'repeticiones', thinking: 'razonamiento', commandTimeoutSec: 'límite de comando', prompt: 'prompt', model: 'modelo' };
export function differences(chosen) {
  if (chosen.length < 2) return [];
  return Object.entries(COMPARED)
    .map(([key, label]) => [label, [...new Set(chosen.map((one) => String(one[key] ?? '—')))]])
    .filter(([, values]) => values.length > 1)
    .map(([label, values]) => `⚠ difiere el ${label}: ${values.join(' / ')}${label === 'modelo' ? '' : ' (al compararlas, `compare` lo avisará)'}`);
}

const doneLabel = (one) => (one.pending === 0 ? 'completa' : `${one.done}/${one.total} hechas, ${one.pending} pendientes`);

function pickExperimentScreen(state, ctx) {
  const trial = (one) => Number(isTrial(one.name ?? basename(one.file)));
  const items = [...ctx.experiments].sort((a, b) => trial(a) - trial(b)).map((one) => (one.error
    ? { label: `${basename(one.file)}  [error: ${one.error}]`, disabled: true }
    : { label: `${one.name} · ${one.model} · ${doneLabel(one)}`, value: one }));
  return go(state, 'pick-experiment', { list: multi(items) });
}

function pickExperiment(state, key) {
  const next = { ...state, list: list(state.list, key) };
  if (key !== 'enter') return { state: next };
  const chosen = picked(next).map((item) => item.value);
  if (!chosen.length) return { state: { ...next, message: 'Elige al menos un experimento' } };
  return { state: go(next, 'confirm-files', { picks: { ...next.picks, chosen } }) };
}

function choose(state, key, _name, emptyMessage, advance) {
  const next = { ...state, list: list(state.list, key) };
  if (key !== 'enter') return { state: next };
  if (!next.list.selected.length) return { state: { ...next, message: emptyMessage } };
  return { state: advance(next) };
}

function settings(state, key, ctx) {
  const next = { ...state, list: list(state.list, key) };
  const name = next.list.items[next.list.cursor].value;
  if (key === 'left' || key === 'right') {
    const options = optionsOf(name, next, ctx);
    const at = options.indexOf(next.settings[name] ?? null);
    const to = options[Math.max(0, Math.min(options.length - 1, at + (key === 'right' ? 1 : -1)))];
    return { state: { ...next, settings: { ...next.settings, [name]: to } } };
  }
  if (key === 'enter') return { state: go(next, 'confirm', { runs: runsIn(next, ctx) }) };
  return { state: next };
}

function pickResultsScreen(state, ctx) {
  // One pass of every model sits together, which is what gets compared.
  const series = [...ctx.series].sort((a, b) => isTrial(a.name) - isTrial(b.name) || a.suite.localeCompare(b.suite)
    || passOf(a.name).localeCompare(passOf(b.name)) || a.model.localeCompare(b.model) || a.name.localeCompare(b.name));
  return go(state, 'pick-results', {
    list: multi(series.map((one) => ({ label: `${one.suite} · ${one.name} · ${one.model} ${one.status === 'parcial' ? '· parcial' : ''}`.trimEnd(), value: one }))),
  });
}

function pickResults(state, key) {
  const next = { ...state, list: list(state.list, key) };
  if (key !== 'enter') return { state: next };
  const chosen = picked(next).map((item) => item.value);
  if (!chosen.length) return { state: { ...next, message: 'Elige al menos una serie' } };
  return { state: go(next, 'analyses', {
    picks: { ...next.picks, names: chosen.map((one) => one.name) },
    list: { items: ANALYSES.map((name) => ({ label: name, value: name })), multi: true, cursor: 0, selected: ANALYSES.map((_, i) => i) },
  }) };
}

function analyses(state, key) {
  const next = { ...state, list: list(state.list, key) };
  if (key !== 'enter') return { state: next };
  const chosen = picked(next).map((item) => item.value);
  if (!chosen.length) return { state: { ...next, message: 'Elige al menos un análisis' } };
  return { state: { ...next, screen: 'working', message: '' }, effect: { type: 'compare', names: next.picks.names, analyses: chosen } };
}

/** Something that happened outside the screens: a line of the running experiment, the end of a chain, a report made. */
export function apply(state, event) {
  if (event.type === 'line') return { ...state, lines: [...(state.lines ?? []), event.text].slice(-200) };
  if (event.type === 'chain-done') return { ...state, scroll: 0, screen: 'done', chain: 'idle', results: event.results, paused: event.paused, message: '' };
  if (event.type === 'failed') return { ...state, scroll: 0, screen: 'done', chain: 'idle', message: event.message };
  if (event.type === 'compared') return { ...state, scroll: 0, screen: 'done', message: event.message };
  if (event.type === 'unloaded') {
    const loaded = event.remaining ?? [];
    // Only the menu lists the unload entry; a list of another screen is not ours to rewrite.
    const rebuild = (menuList) => {
      const items = menuList.items.filter((item) => item.id !== 'unload');
      return { ...menuList, items: loaded.length ? [...items.slice(0, -1), { id: 'unload', label: `Descargar de Ollama: ${loaded.join(', ')}` }, items.at(-1)] : items, cursor: 0 };
    };
    const stack = state.stack.map((entry) => (entry.screen === 'menu' ? { ...entry, list: rebuild(entry.list) } : entry));
    return { ...state, loaded, stack, message: event.message ?? '', ...(state.screen === 'menu' ? { list: rebuild(state.list) } : {}) };
  }
  // The board asks again while it is in sight; it also serves whatever comes after.
  if (event.type === 'status') {
    const { experiments, running } = event;
    return { ...state, statusRows: experiments, running, fresh: { ...state.fresh, experiments, running } };
  }
  if (event.type === 'fresh') {
    const { experiments, loaded, running } = event;
    return { ...state, fresh: { experiments, loaded, running }, loaded };
  }
  return state;
}

const TITLES = {
  menu: 'pi-here-bench', models: 'Modelos (espacio marca, Enter sigue, Esc vuelve)', suites: 'Suites', settings: 'Ajustes (← → cambian)',
  confirm: 'Confirmar', 'pick-experiment': 'Experimentos (espacio marca, Enter sigue)', 'confirm-files': 'Confirmar', status: 'Estado de las series', progress: 'En marcha', 'pick-results': 'Series a comparar', analyses: 'Análisis del informe', working: 'Generando', done: 'Listo', stopping: 'Saliendo', 'confirm-exit': 'Salir',
};

const progressOf = (lines) => {
  const found = [...lines].reverse().map((line) => /\[(\d+)\/(\d+)\] (.+)$/.exec(line)).find(Boolean);
  return found ? `${found[1]}/${found[2]} · ${found[3]}` : 'arrancando…';
};

// The rows that fit in `room`, from `scroll` on, saying how many are left out.
function scrolled(rows, room, scroll = 0) {
  if (rows.length <= room) return rows;
  const fits = Math.max(1, room - 1);
  const start = Math.min(scroll, rows.length - fits);
  return [...rows.slice(start, start + fits), dim(`… y ${rows.length - fits} más (↑ ↓ desplazan)`)];
}

function body(state, { width, height }) {
  const room = height - 5;
  switch (state.screen) {
    case 'settings':
      return state.list.items.map((item, index) => `${index === state.list.cursor ? '> ' : '  '}${SETTING_LABELS[item.value]}: ${bold(settingText(item.value, state.settings[item.value]))}`);
    case 'confirm': {
      const { unfixed } = state.picks;
      const lines = [
        `${state.names?.length ?? state.picks.models.length * state.picks.suites.length} experimentos, ${state.runs} ejecuciones como mínimo.`,
        `Modelos: ${state.picks.models.join(', ')}`,
        `Suites: ${state.picks.suites.map((suite) => suite.id).join(', ')}`,
        ...Object.keys(SETTING_OPTIONS).map((name) => `${SETTING_LABELS[name]}: ${settingText(name, state.settings[name])}`),
        'La duración depende de los modelos: no se puede anticipar.',
        'Enter lanza · Esc vuelve',
      ];
      if (unfixed.length) lines.push(...wrap(`⚠ ${unfixed.join(', ')}: sin num_ctx propio, el contexto lo decide el servidor y puede no ser comparable.`, width));
      return lines;
    }
    case 'confirm-files': {
      const chosen = state.picks.chosen;
      const pending = chosen.reduce((sum, one) => sum + one.pending, 0);
      const same = (a, b) => String(a).replace(/:latest$/, '') === String(b).replace(/:latest$/, '');
      const others = (state.loaded ?? []).filter((name) => !chosen.some((one) => same(one.model, name)));
      return [
        `${chosen.length} experimentos, ${pending} ejecuciones pendientes (las hechas se conservan: \`run\` reanuda).`,
        ...chosen.map((one) => `  ${one.name}: ${doneLabel(one)} · ${one.reps} rep · límite ${one.timeLimitSec} s`),
        'Se lanzan en este orden, uno tras otro.',
        ...differences(chosen),
        ...(others.length ? [`⚠ Ollama tiene cargado ${others.join(', ')}: se descargará antes de lanzar.`] : []),
        'Enter lanza · Esc vuelve',
      ];
    }
    case 'status': {
      const [head, ...rest] = board(state.statusRows, { width, running: state.running });
      return [head, ...scrolled(rest, room - 1, state.scroll)]; // what is running stays in sight
    }
    case 'progress':
      return [`Ahora: ${progressOf(state.lines ?? [])}`, '', ...(state.lines ?? []).slice(-Math.max(1, room - 3)), '',
        state.pauseAsked ? 'Pausa pedida: termina la ejecución en curso y no lanza más.' : dim('p pausa · Ctrl-C sale (pide confirmación)')];
    case 'confirm-exit':
      return ['Hay una serie en marcha. ¿Seguro que quieres salir? (s/n)',
        ...wrap('Salir espera a que termine la ejecución en curso (puede tardar minutos) y deja la serie lista para reanudar con `run`.', width)];
    case 'stopping':
      return ['Deteniendo… esperando a que termine la ejecución en curso.', dim('El terminal se libera al acabar.'),
        ...wrap('Para no esperar, cierra la terminal: la ejecución en curso no se guarda.', width).map(dim)];
    case 'working': return ['Generando el informe…'];
    case 'done': {
      const results = state.results ?? [];
      const failed = results.some((one) => one.code !== 0);
      const head = state.message || (failed ? 'La cadena se detuvo: una serie terminó con error.' : state.paused ? 'Cadena pausada.' : 'Terminado.');
      const why = failed ? ['', 'Últimas líneas:', ...(state.lines ?? []).slice(-5)] : [];
      const all = [head, ...results.map((one) => `${basename(one.file, '.json')}: ${one.code === 0 ? 'bien' : `código ${one.code}`}`), ...why];
      return [...scrolled(all.flatMap((line) => wrap(line, width)), height - 4, state.scroll), '', 'Enter vuelve al menú'];
    }
    default:
      return renderList(state.list, { width, height: Math.max(1, room) });
  }
}

export function render(state, { width, height }) {
  if (width < MIN_WIDTH || height < MIN_HEIGHT) return `Terminal demasiado pequeña (mínimo ${MIN_WIDTH}×${MIN_HEIGHT})`;
  const lines = [bold(TITLES[state.screen] ?? ''), '', ...body(state, { width, height }), ...(state.message && state.screen !== 'done' ? ['', state.message] : [])]; // `done` already shows it
  return lines.slice(0, height).map((line) => fit(line, width)).join('\n');
}
