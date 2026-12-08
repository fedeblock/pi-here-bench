// An "arm" is one value of the experiment turned into exact `pi` options.
// Whatever a preset loads is checked here the way pi 1.6.1 would load it.
import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { ArmError } from './errors.mjs';
import { inlineProfile, loadPresets, namedProfile, piArgsFor, resolvePath } from './pihere.mjs';

export { ArmError };

const DEFAULT_TOOLS = ['read', 'bash', 'edit', 'write'];
const BARE = { extensions: { mode: 'only', load: [] }, skills: { mode: 'only', load: [] }, tools: DEFAULT_TOOLS };
const FIXED_FLAGS = ['--no-prompt-templates', '--no-mcp']; // `--no-context-files` comes from the profile

const FORBIDDEN = ['rpiv-advisor', 'pi-plan-mode'];
const PRESET_KEYS = ['version', 'preset', 'description', 'model', 'thinking', 'tools', 'extensions', 'skills', 'contextFiles', 'extraArgs'];
const RESOURCE_KEYS = ['mode', 'load'];

// pi trims paths and turns these into plain spaces: it would load another file than the one checked.
const ODD_SPACES = /[\u00A0\u2000-\u200A\u202F\u205F\u3000]/;
// pi reads these as patterns or modifiers, not as names.
const TOOL_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/;
// pi lists the skills in the system prompt only if one of these tools can read them.
const SKILL_READERS = ['read', 'bash'];
// Quoted, tagged, merged or flow keys: YAML reads another key than the one written.
const SPECIAL_YAML = /^["'?!&*<[{|>%@`]/;

// Every option pi parses itself. A preset may only add extension flags and system prompt text.
const PI_FLAGS = new Set(['help', 'version', 'mode', 'continue', 'resume', 'provider', 'model', 'api-key',
  'system-prompt', 'append-system-prompt', 'name', 'no-session', 'session', 'session-id', 'fork', 'session-dir',
  'models', 'no-tools', 'no-builtin-tools', 'tools', 'exclude-tools', 'thinking', 'print', 'export', 'extension',
  'no-extensions', 'no-mcp', 'skill', 'prompt-template', 'theme', 'use-theme', 'no-skills', 'no-prompt-templates',
  'no-themes', 'no-context-files', 'list-models', 'tui-mode', 'verbose', 'approve', 'no-approve', 'offline']
  .map((name) => `--${name}`));
const PROMPT_FLAGS = ['--system-prompt', '--append-system-prompt'];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const unique = (list) => [...new Set(list)];

function statOrNull(path) {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

// ---- forbidden packages ----

const forbiddenIn = (text) => FORBIDDEN.find((name) => text.toLowerCase().includes(name));

function packageName(dir) {
  try {
    const { name } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
    return typeof name === 'string' ? name : '';
  } catch {
    return '';
  }
}

// By the path itself, or by the name of any package that contains it (a renamed copy).
function forbiddenPackage(realPath) {
  let found = forbiddenIn(realPath);
  for (let dir = realPath; !found && dir !== dirname(dir); dir = dirname(dir)) found = forbiddenIn(packageName(dir));
  return found;
}

function refuseForbidden(found, fail, path) {
  if (found) fail(`\`${path}\` carga \`${found}\`, que el banco no admite`);
}

// ---- paths ----

// The real absolute path, so that what was checked is what pi gets.
function realResource(written, { home, cwd, fail }) {
  const absolute = resolvePath(written, { home, cwd });
  refuseForbidden(forbiddenIn(absolute), fail, written);
  let real;
  try {
    real = realpathSync.native(absolute);
  } catch (err) {
    fail(`la ruta \`${written}\` no existe o no se puede leer (${err.code})`);
  }
  refuseForbidden(forbiddenPackage(real), fail, written);
  return real;
}

function checkSpelling(path, fail) {
  if (path !== path.trim() || ODD_SPACES.test(path)) {
    fail(`la ruta \`${path}\` tiene un espacio que pi cambiaría antes de cargarla`);
  }
}

function resolveExtension(written, context) {
  const path = realResource(written, context);
  // A directory is expanded as a package: its skills and prompt templates load despite `--no-skills`.
  if (!statOrNull(path)?.isFile() || !/\.(ts|js|mjs|cjs)$/.test(path)) {
    context.fail(`la extensión \`${written}\` debe ser un archivo .ts, .js, .mjs o .cjs, no una carpeta ni otro tipo`);
  }
  checkSpelling(path, context.fail);
  return path;
}

// ---- skills ----

// Top level keys of the frontmatter, split as pi splits it. Not a YAML parser:
// anything it cannot read for sure is refused by the callers.
function frontmatter(text, fail) {
  const fields = new Map();
  const normalized = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const end = normalized.indexOf('\n---', 3);
  if (!normalized.startsWith('---') || end === -1) return fields;
  let current;
  for (const line of normalized.slice(4, end).split('\n')) {
    if (/^(\s|- )/.test(line) && current) {
      if (line.trim()) current.more.push(line.trim());
      continue;
    }
    if (!line.trim() || line.startsWith('#')) continue;
    if (SPECIAL_YAML.test(line)) fail(`el frontmatter tiene una clave entre comillas o con sintaxis especial: \`${line}\``);
    const match = /^([^\s:][^:]*):(?:[ \t]+(.*))?$/.exec(line);
    if (!match) fail(`el frontmatter tiene una línea que no se entiende: \`${line}\``);
    const key = match[1].trim();
    if (fields.has(key)) fail(`el frontmatter tiene la clave \`${key}\` repetida`);
    current = { value: (match[2] ?? '').trim(), more: [] };
    fields.set(key, current);
  }
  return fields;
}

const withoutComment = (value) => value.replace(/(^|\s+)#.*$/, '');
const isNotText = (value) => /^(|~|null|true|false)$/i.test(value) || !Number.isNaN(Number(value));

function skillName(field, fail) {
  if (!field || (withoutComment(field.value) === '' && field.more.length === 0)) return undefined;
  const match = /^(?:"([a-z0-9-]+)"|'([a-z0-9-]+)'|([a-z0-9-]+))(?:\s+#.*)?$/.exec(field.value);
  if (!match || field.more.length > 0 || (match[3] !== undefined && isNotText(match[3]))) {
    fail('`name` debe ir en una línea, con minúsculas, números y guiones');
  }
  return match[1] ?? match[2] ?? match[3];
}

// pi silently drops a skill without a text description.
function checkDescription(field, fail) {
  const missing = () => fail('falta `description` (o no es texto): pi no cargaría la skill');
  if (!field) missing();
  const { value, more } = field;
  if (/^["']/.test(value)) {
    if (/^(""|'')(\s+#.*)?$/.test(value)) missing();
  } else if (/^[|>]/.test(value) || withoutComment(value) === '') {
    if (more.length === 0) missing();
  } else {
    const plain = [withoutComment(value), ...more];
    if (/^[[{&*!%@`]/.test(value) || (more.length === 0 && isNotText(plain[0]))) missing();
    if (plain.some((line) => /:(\s|$)/.test(line))) fail('el frontmatter no es YAML válido: `: ` sin comillas');
  }
}

function resolveSkill(written, context) {
  const path = realResource(written, context);
  const fail = (message) => context.fail(`skill \`${written}\`: ${message}`);
  checkSpelling(path, context.fail);

  const read = (operation) => {
    try {
      return operation();
    } catch (err) {
      return fail(`no se puede leer (${err.code})`);
    }
  };
  const isFolder = statOrNull(path)?.isDirectory() === true;
  let file = path;
  if (isFolder) {
    // Without its own SKILL.md pi would search the folder and load whatever it finds.
    if (!read(() => readdirSync(path)).includes('SKILL.md')) fail('la carpeta no contiene `SKILL.md`');
    file = realResource(join(path, 'SKILL.md'), context);
  }
  if (!statOrNull(file)?.isFile() || (!isFolder && !path.endsWith('.md'))) {
    fail('debe ser una carpeta con `SKILL.md` o un archivo .md');
  }

  const fields = frontmatter(read(() => readFileSync(file, 'utf8')), fail);
  checkDescription(fields.get('description'), fail);
  const hidden = fields.get('disable-model-invocation');
  if (hidden && (hidden.more.length > 0 || !/^(false)?$/i.test(withoutComment(hidden.value)))) {
    fail('solo se admite `disable-model-invocation: false` en una línea: con `true` el modelo nunca vería la skill');
  }
  const folder = basename(isFolder ? path : dirname(path)); // pi's fallback name
  return { path, file, name: skillName(fields.get('name'), fail) ?? folder };
}

function resolveSkills(written, context) {
  const skills = [];
  for (const skill of written.map((path) => resolveSkill(path, context))) {
    if (skills.some((other) => other.file === skill.file)) continue; // pi loads it once
    const twin = skills.find((other) => other.name === skill.name);
    if (twin) context.fail(`dos skills se llaman \`${skill.name}\`: \`${twin.path}\` y \`${skill.path}\``);
    skills.push(skill);
  }
  return skills;
}

// ---- tools and extra arguments ----

function checkTools(tools, fail) {
  const bad = tools.find((tool) => !TOOL_NAME.test(tool));
  if (bad !== undefined) fail(`\`${bad}\` no es el nombre de una herramienta: no se admiten patrones ni \`+\`/\`-\``);
  return unique(tools);
}

// pi reads a system prompt as a file when `existsSync(value)` in the run folder, which is not this one.
const couldBePath = (text) => !/\s/.test(text.trim()) || /^(~|\.{0,2}\/)|\.\w+$/.test(text.trim());

// Follows pi's own parsing, so that no argument slips in as another one's value.
function checkExtraArgs(args, { home, cwd, fail }) {
  const refuse = (arg, why) => fail(`extraArgs: \`${arg}\` ${why}`);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (PROMPT_FLAGS.includes(arg)) {
      const text = args[++i];
      if (text === undefined) refuse(arg, 'necesita un texto');
      if (statOrNull(resolvePath(text, { home, cwd }))?.isFile()) {
        refuse(arg, 'nombra un archivo, que la ejecución no podría leer; escribe el texto');
      }
      if (couldBePath(text)) refuse(arg, `con \`${text}\`, que podría ser una ruta que pi leería; escribe una frase`);
      continue;
    }
    if (!arg.startsWith('--') || arg === '--') refuse(arg, 'no se admite: ni mensajes, ni archivos, ni opciones cortas');
    const [flag] = arg.split('=', 1);
    if (PI_FLAGS.has(flag)) refuse(arg, 'cambiaría lo que fija o comprueba el banco');
    const next = args[i + 1];
    if (flag === arg && next !== undefined && !/^[-@]/.test(next)) i++; // the value of an extension flag
  }
}

// ---- presets ----

// pi-here ignores unknown keys, so a typo would leave an arm without what it was meant to load.
function checkKeys(name, raw) {
  const check = (object, allowed, where) => {
    const unknown = isObject(object) ? Object.keys(object).find((key) => !allowed.includes(key)) : undefined;
    if (unknown !== undefined) throw new ArmError(`preset \`${name}\`: clave desconocida \`${unknown}\` en ${where}`);
  };
  check(raw, PRESET_KEYS, 'el preset');
  check(raw?.extensions, RESOURCE_KEYS, '`extensions`');
  check(raw?.skills, RESOURCE_KEYS, '`skills`');
}

// A typo must never silently fall back to another preset.
function checkInlineNames({ variable, values, fixed }, inline) {
  const used = variable === 'preset' ? values : [fixed.preset];
  for (const name of Object.keys(inline)) {
    if (name === 'bare') throw new ArmError('`bare` viene incluido en el banco y no se puede redefinir');
    if (!used.includes(name)) {
      throw new ArmError(`el preset \`${name}\` está definido en el experimento pero no se usa (¿una errata?)`);
    }
  }
}

function findProfile(name, { inline, presets }) {
  const warnings = [];
  if (name === 'bare') {
    if (Object.hasOwn(presets, name)) warnings.push('se ignora el preset `bare` de pi-here: se usa el del banco');
    return { profile: inlineProfile(name, BARE), warnings };
  }
  if (Object.hasOwn(inline, name)) {
    checkKeys(name, inline[name]);
    if (Object.hasOwn(presets, name)) {
      warnings.push(`el preset \`${name}\` del experimento sustituye al de pi-here del mismo nombre`);
    }
    return { profile: inlineProfile(name, inline[name]), warnings };
  }
  if (!Object.hasOwn(presets, name)) {
    const available = unique(['bare', ...Object.keys(inline), ...Object.keys(presets)]);
    throw new ArmError(`el preset \`${name}\` no existe. Disponibles: ${available.join(', ')}`);
  }
  checkKeys(name, presets[name]);
  return { profile: namedProfile(name, presets), warnings };
}

function resolveArm(value, settings, sources) {
  const { preset: presetName, model, thinking, autoReply, prompt, commandTimeoutSec } = settings;
  const { config, home, cwd } = sources;
  const { profile, warnings } = findProfile(presetName, sources);
  const fail = (message) => {
    throw new ArmError(`preset \`${presetName}\`: ${message}`);
  };
  const context = { home, cwd, fail };

  for (const kind of ['extensions', 'skills']) {
    if (profile[kind].mode !== 'only') {
      fail(`\`${kind}\` está en modo "all" (también si se omite). Solo se admiten listas explícitas `
        + '({"mode":"only","load":[...]}): paquetes de distintos autores pueden cumplir la misma función y pisarse');
    }
  }
  checkExtraArgs(profile.extraArgs, context);
  // The tools the run must have. Without a list of its own it may have more, from its extensions.
  const tools = checkTools(profile.tools ?? DEFAULT_TOOLS, fail);
  const extensions = unique(profile.extensions.load.map((path) => resolveExtension(path, context)));
  const skills = resolveSkills(profile.skills.load, context);
  if (skills.length > 0 && !tools.some((tool) => SKILL_READERS.includes(tool))) {
    fail('carga skills pero sus herramientas no incluyen `read` ni `bash`: pi no las mostraría al modelo');
  }

  if (profile.model !== null && profile.model !== model) {
    warnings.push(`el preset pide el modelo \`${profile.model}\`; se usa el del experimento, \`${model}\``);
  }
  if (profile.thinking !== null && profile.thinking !== thinking) {
    warnings.push(`el preset pide razonamiento \`${profile.thinking}\`; se usa el del experimento, \`${thinking}\``);
  }
  if (profile.tools === null && extensions.length > 0) {
    warnings.push('el preset no fija herramientas: no se pasa `--tools`, así que quedan disponibles '
      + `${DEFAULT_TOOLS.join(', ')} y las que añadan sus extensiones`);
  }
  for (const path of [...profile.extensions.load, ...profile.skills.load]) {
    if (!isAbsolute(path) && path !== '~' && !path.startsWith('~/')) {
      warnings.push(`la ruta relativa \`${path}\` se resolvió desde \`${cwd}\``);
    }
  }

  const skillPaths = skills.map((skill) => skill.path);
  const piArgs = piArgsFor({
    ...profile,
    model,
    thinking,
    // `--tools` is an allowlist that would also hide extension tools: only for a declared list.
    tools: profile.tools === null ? null : tools,
    extensions: { mode: 'only', load: extensions },
    skills: { mode: 'only', load: skillPaths },
    contextFiles: false,
  }, config, { cwd, home, passthrough: FIXED_FLAGS });

  return {
    id: String(value),
    value,
    presetName,
    model,
    thinking,
    autoReply,
    ...(prompt === undefined ? {} : { prompt }),
    ...(commandTimeoutSec === undefined ? {} : { commandTimeoutSec }),
    extensions,
    skills: skillPaths,
    skillNames: skills.map((skill) => skill.name),
    tools,
    piArgs,
    warnings,
  };
}

/** One arm per value of a validated experiment, in the same order. */
export async function resolveArms(experiment, { env = process.env, home = homedir(), cwd = process.cwd() } = {}) {
  const inline = experiment.presets ?? {};
  checkInlineNames(experiment, inline);
  const { config, presets } = await loadPresets(env, home);
  const sources = { inline, presets, config, home, cwd };
  return experiment.values.map((value) =>
    resolveArm(value, { ...experiment.fixed, [experiment.variable]: value }, sources));
}
