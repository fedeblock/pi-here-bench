// What a run did and how it ended, read from its pi session (pi 1.6.1 format).
//
// The session is written next to code the model ran: it is untrusted data.
// Lines that are not entries are skipped, and values without the expected
// shape count as nothing.
import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { BenchBreakdown } from './errors.mjs';

const WINDOW_MARGIN = 64;
// Only whole transport errors: other messages can quote what the model wrote
// (Ollama's `error parsing tool call: raw='…'`). ECONNREFUSED and ENOTFOUND
// come after `Connection error.:`. The last form is the 502 of the bench proxy
// when it cannot reach Ollama, as pi writes it: pi itself did connect.
const CONNECTION_ERROR = /^(?:fetch failed|Connection error\.(?::|$))|^502: \{"message":"El banco no pudo conectar con Ollama"\}$/;
// Ollama's own words when the process that runs the model dies or runs out of
// memory, anchored for the same reason: bare inside a stream already begun
// (quoted if Ollama sends a string), after the status in an HTTP 5xx.
const RUNNER_CRASH = /^(?:5\d\d: \{"message":"|"?)(?:model runner has unexpectedly stopped|an error was encountered while running the model:|llama-server process (?:has terminated|no longer running)|error reading llama-server (?:chat )?response: (?:unexpected EOF|read tcp )|Compute error\.)/;
// Commands that show a file's content.
const READERS = ['cat', 'head', 'tail', 'sed', 'less', 'more', 'awk', 'nl', 'bat'];
// Quoted text, redirections, command separators and words. Not a shell.
const SHELL_TOKEN = /'[^']*'|"[^"\\]*(?:\\[\s\S][^"\\]*)*"|>>?|<|[;&|()\n]|[^\s'";&|()<>]+/g;
const SEPARATOR = /^[;&|()\n]$/;

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (value) => (Array.isArray(value) ? value : []);
const count = (value) => (Number.isFinite(value) && value >= 0 ? value : 0);
const messageOf = (entry) => (entry?.type === 'message' && isObject(entry.message) ? entry.message : null);

// ---- reading ----

// Each line, split at LF only. In pieces: a session can be larger than a string.
function eachLine(fd, onLine) {
  const buffer = Buffer.allocUnsafe(64 * 1024);
  let pending = [];
  for (let size = readSync(fd, buffer); size > 0; size = readSync(fd, buffer)) {
    const chunk = buffer.subarray(0, size);
    let start = 0;
    for (let end = chunk.indexOf(10); end !== -1; end = chunk.indexOf(10, start)) {
      onLine(Buffer.concat([...pending, chunk.subarray(start, end)]));
      pending = [];
      start = end + 1;
    }
    if (start < size) pending.push(Buffer.from(chunk.subarray(start)));
  }
  if (pending.length) onLine(Buffer.concat(pending));
}

/** The entries of a session file, in order. */
export function readSession(file) {
  const entries = [];
  let fd;
  try {
    // Never waits: a FIFO opens at once and is then refused.
    fd = openSync(file, constants.O_RDONLY | constants.O_NONBLOCK);
    if (!fstatSync(fd).isFile()) throw new Error('no es un archivo normal');
    eachLine(fd, (line) => {
      try {
        const entry = JSON.parse(line.toString('utf8'));
        if (isObject(entry) && typeof entry.type === 'string') entries.push(entry);
      } catch { /* a truncated or foreign line */ }
    });
  } catch (error) {
    throw new BenchBreakdown(`No se pudo leer la sesión ${file}: ${error.message}`);
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
  // pi writes it before the first request: without it nothing says what was loaded.
  if (!entries.some((entry) => messageOf(entry)?.role === 'system')) {
    throw new BenchBreakdown(`La sesión ${file} no tiene ningún mensaje de sistema`);
  }
  return entries;
}

// ---- skills and tools ----

const unescapeXml = (text) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// The skills listed in the `skills` section of the system prompt.
function listedSkills(section) {
  return section.split('<skill>').flatMap((block) => {
    const name = /<name>([^<]*)<\/name>/.exec(block)?.[1];
    const location = /<location>([^<]*)<\/location>/.exec(block)?.[1];
    return name === undefined ? [] : [{ name: unescapeXml(name), location: location && unescapeXml(location) }];
  });
}

// As pi replays them: sections are patched by name, tools removed and then added.
function applySystemMessage(state, message) {
  if (isObject(message.sections) && Object.hasOwn(message.sections, 'skills')) {
    const section = message.sections.skills;
    if (section === null) state.skills = [];
    else if (typeof section === 'string') state.skills = listedSkills(section);
  }
  for (const tool of list(message.toolsRemoved)) state.tools.delete(tool?.name);
  for (const tool of list(message.toolsAdded)) {
    if (typeof tool?.name === 'string') state.tools.add(tool.name);
  }
}

// The skill a path belongs to: a listed one, or else the folder of a SKILL.md.
function skillAt(path, cwd, skills) {
  const full = resolve(cwd, path);
  const listed = skills.find((skill) => skill.location === full);
  if (listed) return listed.name;
  if (basename(full) !== 'SKILL.md') return null;
  const folder = basename(dirname(full));
  return folder && !/[*?$[{]/.test(folder) ? folder : null;
}

// The words of each simple command, without the targets of redirections.
function simpleCommands(text) {
  const commands = [[]];
  let redirected = false;
  for (const token of text.match(SHELL_TOKEN) ?? []) {
    if (SEPARATOR.test(token)) commands.push([]);
    else if (token[0] === '>') redirected = true;
    else if (redirected) redirected = false;
    else commands.at(-1).push(/^["']/.test(token) ? token.slice(1, -1) : token);
  }
  return commands;
}

function skillsShownBy(command, cwd, skills) {
  const found = [];
  let folder = cwd;
  for (const words of simpleCommands(command)) {
    const first = words.findIndex((word) => !/^\w+=/.test(word));
    if (first === -1) continue;
    const program = basename(words[first]);
    const args = words.slice(first + 1);
    if (program === 'cd' && args[0]) folder = resolve(folder, args[0]);
    if (!READERS.includes(program) || (program === 'sed' && args.some((arg) => arg.startsWith('-i')))) continue;
    for (const arg of args) found.push(skillAt(arg, folder, skills));
  }
  return found.filter((name) => name !== null);
}

// The skills a tool call would show to the model.
function skillsReadBy(call, cwd, skills) {
  const args = isObject(call.arguments) ? call.arguments : {};
  if (call.name === 'read' && typeof args.path === 'string') {
    const name = skillAt(args.path.replace(/^@/, ''), cwd, skills);
    return name === null ? [] : [name];
  }
  if (call.name === 'bash' && typeof args.command === 'string') return skillsShownBy(args.command, cwd, skills);
  return [];
}

// ---- metrics ----

/** Totals of a session. Tokens add up as in pi's own session statistics. */
export function metrics(entries) {
  const totals = {
    modelMs: 0, toolMs: 0, tokensIn: 0, tokensOut: 0, tokensCache: 0, turns: 0, toolCalls: 0, toolErrors: 0,
  };
  const loaded = { skills: [], tools: new Set() };
  const skillsRead = new Set();
  const pending = new Map(); // tool call id -> skills it reads, if it succeeds
  let cwd = '/';

  const addUsage = (usage) => {
    if (!isObject(usage)) return;
    totals.tokensIn += count(usage.input); // pi leaves the cached part out of it
    totals.tokensOut += count(usage.output);
    totals.tokensCache += count(usage.cacheRead) + count(usage.cacheWrite);
  };

  for (const entry of entries) {
    if (entry.type === 'session' && typeof entry.cwd === 'string') cwd = entry.cwd;
    // Costs outside the answers: cache warming, compaction, branch summaries.
    if (['usage', 'compaction', 'branch_summary'].includes(entry.type)) addUsage(entry.usage);
    const message = messageOf(entry);
    if (message?.role === 'system') {
      applySystemMessage(loaded, message);
    } else if (message?.role === 'assistant') {
      totals.turns++;
      totals.modelMs += count(message.durationMs);
      addUsage(message.usage);
      for (const call of list(message.content)) {
        if (call?.type !== 'toolCall') continue;
        totals.toolCalls++;
        pending.set(call.id, skillsReadBy(call, cwd, loaded.skills));
      }
    } else if (message?.role === 'toolResult') {
      totals.toolMs += count(message.durationMs);
      addUsage(message.usage);
      if (message.isError === true) totals.toolErrors++;
      else for (const name of pending.get(message.toolCallId) ?? []) skillsRead.add(name);
      pending.delete(message.toolCallId);
    }
  }

  return {
    ...totals,
    skillsRead: [...skillsRead],
    loadedSkills: [...new Set(loaded.skills.map((skill) => skill.name))],
    loadedTools: [...loaded.tools],
  };
}

// ---- end of the run ----

/** How the run ended. A failure of the bench is thrown, never returned. */
export function endState(entries, drive, contextWindow) {
  if (!Number.isFinite(contextWindow) || contextWindow <= 0) throw new TypeError(`contextWindow no válido: ${contextWindow}`);
  if (drive.timedOut) return 'sin_tiempo';
  const last = entries.map(messageOf).findLast((message) => message?.role === 'assistant');
  if (!last) throw new BenchBreakdown('La ejecución terminó sin ninguna respuesta del modelo en la sesión');
  if (last.stopReason === 'length') {
    return count(last.usage?.totalTokens) >= contextWindow - WINDOW_MARGIN ? 'contexto_agotado' : 'salida_cortada';
  }
  if (last.stopReason === 'error') {
    const text = typeof last.errorMessage === 'string' ? last.errorMessage : '';
    if (CONNECTION_ERROR.test(text)) throw new BenchBreakdown(`pi no pudo hablar con Ollama: ${text.slice(0, 500)}`);
    if (RUNNER_CRASH.test(text)) throw new BenchBreakdown(`El proceso del modelo falló en Ollama: ${text.slice(0, 500)}`);
    return 'error_modelo';
  }
  return 'terminó';
}

// ---- what the arm declared ----

/** Stops the experiment if pi did not load what the arm declares. */
export function checkLoaded(arm, { loadedSkills, loadedTools }) {
  const absent = (wanted, present) => wanted.filter((name) => !present.includes(name));
  // Without `--tools` pi keeps its defaults and whatever the extensions do with
  // them: `resolveArms` still lists the default four, but none was asked for.
  const declared = Array.isArray(arm.tools) && (!arm.piArgs || arm.piArgs.includes('--tools'));
  const problems = [
    ['skills declaradas que no se cargaron', absent(arm.skillNames, loadedSkills)],
    ['skills cargadas que no se declararon', absent(loadedSkills, arm.skillNames)],
    ['herramientas declaradas que no se cargaron', declared ? absent(arm.tools, loadedTools) : []],
  ].filter(([, names]) => names.length > 0);
  if (problems.length === 0) return;
  const detail = problems.map(([what, names]) => `${what}: ${names.join(', ')}`).join('; ');
  throw new BenchBreakdown(`pi no cargó lo que declara la rama \`${arm.id}\` (${detail})`, { fatal: true });
}
