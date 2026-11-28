import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { BenchBreakdown } from '../errors.mjs';

const SUITE_ID = 'codegolf-js';
const DEFAULT_BASE_URL = 'https://bjin.github.io/go-codegolf-benchmark/';
const HEADERS = { 'User-Agent': 'generic-client' };
const TASK_ID = /^\d{2}$/;
// Competitor names become file names, so no separators and no leading dot.
const COMPETITOR = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ENTITIES = { lt: '<', gt: '>', quot: '"', amp: '&', apos: "'", nbsp: ' ' };

function check(condition, message) {
  if (!condition) throw new BenchBreakdown(message);
}

// One pass only: `&amp;lt;` must become `&lt;`, not `<`.
function decodeEntities(text) {
  return text.replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (whole, body) => {
    if (body[0] !== '#') return ENTITIES[body] ?? whole;
    return String.fromCodePoint(Number(body[1] === 'x' ? `0${body.slice(1)}` : body.slice(1)));
  });
}

// Fenced so that diagram lines starting with `#` are not read as headings.
function fencedBlock(token) {
  const content = decodeEntities(token.replace(/<[^>]*>/g, '').replace(/\n$/, ''));
  const longest = Math.max(2, ...(content.match(/`+/g) ?? []).map((run) => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}\n${content}\n${fence}`;
}

// Backticks only where they can hold the content; otherwise plain text.
function inlineCode(token) {
  const body = token.slice(token.indexOf('>') + 1, token.lastIndexOf('<'));
  const text = decodeEntities(body.replace(/<[^>]*>/g, '').replace(/\s*\n\s*/g, ' '));
  const fits = text && !/[<\n]/.test(body) && !/[`\n]/.test(text);
  return fits ? `\`${text}\`` : text;
}

// <pre> blocks are copied as they are. The rest loses its tags but keeps
// paragraphs, lists and runs of spaces (`[       0]` is part of a statement).
function htmlToText(html) {
  const lists = [];
  let text = '';
  let breaks = 0;
  let marker = '';

  const separate = (count) => { breaks = Math.max(breaks, count); };
  const emit = (chunk) => {
    if (text && breaks) text = text.trimEnd() + '\n'.repeat(breaks);
    text += marker + chunk;
    breaks = 0;
    marker = '';
  };

  // <pre> goes first: the <code> inside it belongs to the block.
  for (const token of html.split(/(<pre\b[^>]*>[\s\S]*?<\/pre>|<code\b[^>]*>[\s\S]*?<\/code>|<\/?[a-zA-Z][^>]*>)/)) {
    if (/^<pre\b/.test(token)) {
      separate(2);
      emit(fencedBlock(token));
      separate(2);
      continue;
    }
    if (/^<code\b[\s\S]*<\/code>$/.test(token)) {
      const code = inlineCode(token);
      if (code) emit(code);
      continue;
    }
    const tag = /^<(\/?)([a-zA-Z][\w-]*)/.exec(token);
    if (!tag) {
      let chunk = token.replace(/\s*\n\s*/g, ' ');
      if (!text || breaks || marker) chunk = chunk.trimStart();
      if (chunk) emit(decodeEntities(chunk));
      continue;
    }
    const [, closing, name] = tag;
    if (name === 'p' || name === 'blockquote') separate(2);
    else if (name === 'br') separate(1);
    else if (name === 'ul' || name === 'ol') {
      if (closing) lists.pop();
      separate(lists.length ? 1 : 2);
      if (!closing) lists.push({ ordered: name === 'ol', count: 0 });
    } else if (name === 'li' && !closing) {
      separate(1);
      const list = lists.at(-1);
      const bullet = list?.ordered ? `${++list.count}.` : '-';
      marker = `${'  '.repeat(Math.max(lists.length - 1, 0))}${bullet} `;
    }
  }
  return text.trimEnd();
}

async function download(url, fetchFn) {
  let response;
  let body;
  try {
    response = await fetchFn(url, { headers: HEADERS });
    if (response.ok) body = await response.text();
  } catch (error) {
    throw new BenchBreakdown(`No se pudo descargar ${url}: ${error.message}`);
  }
  check(response.ok, `No se pudo descargar ${url}: HTTP ${response.status}`);
  return body;
}

function parseJson(body, where) {
  try {
    return JSON.parse(body);
  } catch {
    throw new BenchBreakdown(`JSON no válido en ${where}`);
  }
}

const parseTests = (body, where) => body.split('\n').filter((line) => line.trim()).map((line) => parseJson(line, where));

function buildTask(problem) {
  const { id, name, statement_html: statement, inputs, output, cells } = problem;
  const bestSize = cells?.js?.best;
  check(typeof name === 'string' && typeof statement === 'string' && Array.isArray(inputs) && output
    && Number.isInteger(bestSize) && bestSize > 0, `Problema ${id}: datos incompletos en data.json`);
  const field = ({ type, description_html: description }) => ({ type, description: htmlToText(description) });
  return {
    id,
    name,
    statement: htmlToText(statement),
    inputs: inputs.map((input) => ({ name: input.name, ...field(input) })),
    output: field(output),
    rhino: Number(id) <= 19 ? '1.7R4' : '1.7.7',
    bestSize,
  };
}

// Returns the files of one problem as [relative path, content] pairs.
// Published solutions are untrusted third-party code: stored, never executed.
async function fetchProblem(problem, base, fetchFn) {
  const { id } = problem;
  check(typeof id === 'string' && TASK_ID.test(id), `Identificador de problema no válido: ${JSON.stringify(id)}`);
  const task = buildTask(problem);

  const testsUrl = new URL(`tests/${id}.jsonl`, base).href;
  const tests = await download(testsUrl, fetchFn);
  const cases = parseTests(tests, testsUrl);
  check(cases.length > 0 && cases.every((item) => Array.isArray(item?.input) && Object.hasOwn(item, 'output')),
    `Tests vacíos o incompletos en ${testsUrl}`);

  check(typeof problem.solutions_url === 'string', `Problema ${id}: falta \`solutions_url\``);
  const solutionsUrl = new URL(problem.solutions_url, base);
  check(solutionsUrl.origin === base.origin, `Problema ${id}: \`solutions_url\` no válido: ${solutionsUrl.href}`);
  const published = parseJson(await download(solutionsUrl.href, fetchFn), solutionsUrl.href)?.js;
  check(published && Object.keys(published).length > 0, `No hay soluciones js en ${solutionsUrl.href}`);

  const solutions = Object.entries(published).map(([competitor, code]) => {
    check(COMPETITOR.test(competitor), `Nombre de competidor no válido: ${JSON.stringify(competitor)}`);
    check(typeof code === 'string', `Solución no válida de ${competitor} en ${solutionsUrl.href}`);
    return [`published/${id}__${competitor}.js`, code];
  });

  return [
    [`tasks/${id}/task.json`, `${JSON.stringify(task, null, 2)}\n`],
    [`tasks/${id}/tests.jsonl`, tests],
    ...solutions,
  ];
}

function hashFiles(files) {
  const hash = createHash('sha256');
  for (const [path, content] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
    hash.update(`${path}\0${Buffer.byteLength(content)}\0`).update(content);
  }
  return hash.digest('hex');
}

/** The hash of an imported suite as the importer made it: every file but `suite.json` and `published/`. */
export function hashSuite(dir) {
  const files = [];
  const visit = (folder, prefix) => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (!prefix && (entry.name === 'suite.json' || entry.name === 'published')) continue;
      if (entry.name === '.DS_Store') continue; // Finder's, never the importer's
      if (entry.isDirectory()) visit(join(folder, entry.name), path);
      else files.push([path, readFileSync(join(folder, entry.name))]);
    }
  };
  visit(dir, '');
  return hashFiles(files);
}

// The new suite is written aside and swapped in only when complete.
function writeSuite(dest, files) {
  mkdirSync(dirname(dest), { recursive: true });
  const staging = mkdtempSync(`${dest}.partial-`);
  const previous = `${staging}.old`;
  try {
    chmodSync(staging, 0o755);
    for (const [path, content] of files) {
      mkdirSync(dirname(join(staging, path)), { recursive: true });
      writeFileSync(join(staging, path), content, { flag: 'wx' });
    }
    const replacing = existsSync(dest);
    if (replacing) renameSync(dest, previous);
    try {
      renameSync(staging, dest);
    } catch (error) {
      if (replacing) renameSync(previous, dest);
      throw error;
    }
    rmSync(previous, { recursive: true, force: true });
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

export async function importCodegolf({ dest, baseUrl = DEFAULT_BASE_URL, fetchFn = fetch }) {
  const target = resolve(dest);
  // Importing replaces the whole folder, so never take one that holds something else.
  check(!existsSync(target) || existsSync(join(target, 'suite.json')) || readdirSync(target).length === 0,
    `${target} ya existe y no es una suite importada: no se toca`);

  const base = new URL(baseUrl);
  const dataUrl = new URL('data.json', base).href;
  const { problems } = parseJson(await download(dataUrl, fetchFn), dataUrl) ?? {};
  check(Array.isArray(problems) && problems.length > 0, `No hay problemas en ${dataUrl}`);

  const files = [];
  for (const problem of problems) files.push(...await fetchProblem(problem, base, fetchFn));

  // Published solutions change no prompt, test or score, so they stay out of the hash.
  const hash = hashFiles(files.filter(([path]) => !path.startsWith('published/')));
  const suite = { id: SUITE_ID, hash, importedAt: new Date().toISOString() };
  writeSuite(target, [...files, ['suite.json', `${JSON.stringify(suite, null, 2)}\n`]]);
  return { hash, tasks: problems.length };
}

export function loadTask(suiteDir, id) {
  check(TASK_ID.test(id), `Identificador de tarea no válido: ${JSON.stringify(id)}`);
  const folder = join(suiteDir, 'tasks', id);
  check(existsSync(join(folder, 'task.json')), `No existe la tarea ${id} en ${suiteDir}`);
  const task = JSON.parse(readFileSync(join(folder, 'task.json'), 'utf8'));
  const testsPath = join(folder, 'tests.jsonl');
  return { ...task, tests: parseTests(readFileSync(testsPath, 'utf8'), testsPath) };
}
