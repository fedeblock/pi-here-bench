import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { ArmError, resolveArms } from '../src/arm.mjs';
import { parseExperiment } from '../src/experiment.mjs';

const MODEL = 'ollama/qwen3.8-pi-adapted:q8_0';
const FOUR = ['read', 'bash', 'edit', 'write'];
const only = (...load) => ({ mode: 'only', load });
const preset = (extra = {}) => ({ extensions: only(), skills: only(), ...extra });

const skillText = (name, description = 'Use when testing') =>
  `---\n${name === null ? '' : `name: ${name}\n`}description: ${description}\n---\n\n# Body\n`;

// A fake HOME per test: nothing here reads the real one.
function sandbox(t, { presets, files = {}, links = {} } = {}) {
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'phb-arm-')));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), text);
    return join(home, path);
  };
  if (presets) write('.config/pi-here/config.json', JSON.stringify({ presets }));
  for (const [path, text] of Object.entries(files)) write(path, text);
  for (const [path, target] of Object.entries(links)) {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    symlinkSync(join(home, target), join(home, path));
  }
  return { home, write, at: (path) => join(home, path), opts: { env: {}, home, cwd: home } };
}

const experiment = (overrides = {}) => parseExperiment({
  name: 'x', suites: [{ id: 'codegolf-js', tasks: 'default' }], reps: 1, timeLimitSec: 60,
  fixed: { model: MODEL, thinking: 'medium', autoReply: false },
  variable: 'preset', values: ['bare', 'p'], reference: 'bare', ...overrides,
});

// The arm of preset `p`, next to `bare`.
async function armOf(box, extra) {
  return (await resolveArms(experiment(extra), box.opts))[1];
}

const rejects = (promise, ...patterns) => assert.rejects(promise, (err) => {
  assert.ok(err instanceof ArmError, `${err.name}: ${err.message}`);
  for (const pattern of patterns) assert.match(err.message, pattern);
  return true;
});

const rejectsPreset = async (t, definition, setup, ...patterns) => {
  const box = sandbox(t, { presets: { p: definition }, ...setup });
  await rejects(armOf(box), ...patterns);
};

// ---- bare and the shape of an arm ----

test('bare runs with the four tools, nothing loaded and the experiment model and thinking', async (t) => {
  const box = sandbox(t);
  const [arm] = await resolveArms(experiment({ values: ['bare', 'bare2'], presets: { bare2: preset() } }), box.opts);
  assert.deepEqual(arm, {
    id: 'bare', value: 'bare', presetName: 'bare', model: MODEL, thinking: 'medium', autoReply: false,
    extensions: [], skills: [], skillNames: [], tools: FOUR,
    piArgs: ['--model', MODEL, '--thinking', 'medium', '--tools', 'read,bash,edit,write',
      '--no-extensions', '--no-skills', '--no-context-files', '--no-prompt-templates', '--no-mcp'],
    warnings: [],
  });
});

test('arms follow the order of the values; autoReply comes from fixed', async (t) => {
  const box = sandbox(t, { presets: { p: preset() } });
  const arms = await resolveArms(experiment({
    values: ['p', 'bare'], fixed: { model: MODEL, thinking: 'low', autoReply: true },
  }), box.opts);
  assert.deepEqual(arms.map((arm) => [arm.id, arm.presetName, arm.thinking, arm.autoReply]),
    [['p', 'p', 'low', true], ['bare', 'bare', 'low', true]]);
});

test('when autoReply varies, every arm uses fixed.preset', async (t) => {
  const box = sandbox(t, { presets: { p: preset() } });
  const arms = await resolveArms(experiment({
    variable: 'autoReply', values: [false, true], reference: false,
    fixed: { model: MODEL, thinking: 'medium', preset: 'p' },
  }), box.opts);
  assert.deepEqual(arms.map((arm) => [arm.id, arm.value, arm.presetName, arm.autoReply]),
    [['false', false, 'p', false], ['true', true, 'p', true]]);
});

test('when thinking varies, every arm uses fixed.preset and its own level', async (t) => {
  const box = sandbox(t, { presets: { p: preset({ thinking: 'high' }) } });
  // Built by hand: parseExperiment still blocks this variable (DT-1).
  const arms = await resolveArms({
    variable: 'thinking', values: ['low', 'medium'], presets: {},
    fixed: { model: MODEL, autoReply: false, preset: 'p' },
  }, box.opts);
  assert.deepEqual(arms.map((arm) => [arm.id, arm.presetName, arm.thinking]),
    [['low', 'p', 'low'], ['medium', 'p', 'medium']]);
  assert.ok(arms[0].piArgs.join(' ').includes('--thinking low'));
});

// ---- model and thinking come from the experiment ----

test('a preset with its own model and thinking gets the experiment ones and a warning for each', async (t) => {
  const box = sandbox(t, { presets: { p: preset({ model: 'ollama/other', thinking: 'low' }) } });
  const arm = await armOf(box);
  assert.equal(arm.model, MODEL);
  assert.equal(arm.thinking, 'medium');
  assert.deepEqual(arm.piArgs.slice(0, 4), ['--model', MODEL, '--thinking', 'medium']);
  assert.equal(arm.piArgs.filter((a) => a === '--model' || a === '--thinking').length, 2);
  assert.equal(arm.warnings.length, 2);
  assert.match(arm.warnings.join('\n'), /modelo `ollama\/other`/);
  assert.match(arm.warnings.join('\n'), /razonamiento `low`/);
});

test('a preset that agrees with the experiment has no warnings', async (t) => {
  const box = sandbox(t, { presets: { p: preset({ model: MODEL, thinking: 'medium' }) } });
  assert.deepEqual((await armOf(box)).warnings, []);
});

// ---- where presets come from ----

test('reads the pi-here config under XDG_CONFIG_HOME', async (t) => {
  const box = sandbox(t, { files: { 'xdg/pi-here/config.json': JSON.stringify({ presets: { p: preset({ tools: ['read'] }) } }) } });
  const arms = await resolveArms(experiment(), { env: { XDG_CONFIG_HOME: box.at('xdg') }, home: box.home });
  assert.deepEqual(arms[1].tools, ['read']);
});

test('rejects an unknown preset, naming it and the available ones', async (t) => {
  const box = sandbox(t, { presets: { other: preset() } });
  await rejects(armOf(box), /`p`/, /bare/, /other/);
});

test('names inherited from Object are not presets', async (t) => {
  const box = sandbox(t);
  await rejects(resolveArms(experiment({ values: ['bare', 'constructor'] }), box.opts), /no existe.*`constructor`|`constructor`.*no existe/);
});

test('an invalid pi-here config is an ArmError', async (t) => {
  const box = sandbox(t, { files: { '.config/pi-here/config.json': '{ nope' } });
  await rejects(armOf(box), /config\.json/);
});

test('an invalid preset value in the config is an ArmError', async (t) => {
  await rejectsPreset(t, preset({ thinking: 'max' }), {}, /thinking/);
});

// ---- inline presets ----

test('accepts a preset defined in the experiment', async (t) => {
  const box = sandbox(t);
  const arm = await armOf(box, { presets: { p: preset({ tools: ['read'], description: 'x' }) } });
  assert.deepEqual(arm.tools, ['read']);
  assert.deepEqual(arm.warnings, []);
});

test('an inline preset wins over the pi-here one and says so', async (t) => {
  const box = sandbox(t, { presets: { p: preset({ tools: ['write'] }) } });
  const arm = await armOf(box, { presets: { p: preset({ tools: ['read'] }) } });
  assert.deepEqual(arm.tools, ['read']);
  assert.match(arm.warnings.join('\n'), /sustituye/);
});

test('inline presets get the same validation', async (t) => {
  const box = sandbox(t);
  await rejects(armOf(box, { presets: { p: { skills: only() } } }), /extensions/);
  await rejects(armOf(box, { presets: { p: preset({ extensions: only('~/nope.ts') }) } }), /no existe/);
  await rejects(armOf(box, { presets: { p: preset({ thinking: 'enorme' }) } }), /thinking/);
  await rejects(armOf(box, { presets: { p: 'bare' } }), /`p`/);
});

test('rejects unknown keys in an inline preset', async (t) => {
  const box = sandbox(t);
  await rejects(armOf(box, { presets: { p: preset({ tool: ['read'] }) } }), /`tool`/);
  await rejects(armOf(box, { presets: { p: preset({ extensions: { mode: 'only', loads: ['a.ts'] } }) } }), /`loads`/);
  await rejects(armOf(box, { presets: { p: preset({ skills: { mode: 'only', Load: [] } }) } }), /`Load`/);
});

test('rejects unknown keys in a pi-here preset that an arm uses', async (t) => {
  const cases = [
    [preset({ extensions: { mode: 'only', loads: ['a.ts'] } }), /`loads`/],
    [preset({ skills: { mode: 'only', Load: ['s'] } }), /`Load`/],
    [preset({ tool: ['read'] }), /`tool`/],
    [preset({ extraArg: ['--x'] }), /`extraArg`/],
  ];
  for (const [definition, pattern] of cases) {
    await rejectsPreset(t, definition, {}, /`p`/, pattern);
    const box = sandbox(t, { presets: { p: definition } });
    await rejects(resolveArms(experiment({
      variable: 'autoReply', values: [false, true], reference: false,
      fixed: { model: MODEL, thinking: 'medium', preset: 'p' },
    }), box.opts), pattern);
  }
});

test('ignores unknown keys in pi-here presets that no arm uses', async (t) => {
  const box = sandbox(t, { presets: { p: preset({ description: 'x' }), other: preset({ tool: ['read'] }) } });
  assert.deepEqual((await armOf(box)).warnings, []);
});

test('rejects an inline preset that nothing uses, so a typo cannot fall back to another one', async (t) => {
  const box = sandbox(t, { presets: { p: preset() } });
  await rejects(armOf(box, { presets: { P: preset({ tools: ['read'] }) } }), /`P`/, /no se usa/);
  await rejects(resolveArms(experiment({
    variable: 'autoReply', values: [false, true], reference: false,
    fixed: { model: MODEL, thinking: 'medium', preset: 'bare' }, presets: { p: preset() },
  }), box.opts), /`p`/, /no se usa/);
});

test('an inline preset used through fixed.preset is accepted', async (t) => {
  const box = sandbox(t);
  const arms = await resolveArms(experiment({
    variable: 'autoReply', values: [false, true], reference: false,
    fixed: { model: MODEL, thinking: 'medium', preset: 'p' }, presets: { p: preset({ tools: ['read'] }) },
  }), box.opts);
  assert.deepEqual(arms[0].tools, ['read']);
});

test('`bare` cannot be redefined by the experiment', async (t) => {
  const box = sandbox(t);
  await rejects(resolveArms(experiment({ values: ['bare', 'q'], presets: { bare: preset(), q: preset() } }), box.opts), /`bare`/);
});

test('a `bare` in the pi-here config is ignored with a warning', async (t) => {
  const box = sandbox(t, { presets: { bare: preset({ tools: ['read'] }), p: preset() } });
  const [bare] = await resolveArms(experiment(), box.opts);
  assert.deepEqual(bare.tools, FOUR);
  assert.match(bare.warnings.join('\n'), /`bare`/);
});

// ---- only explicit lists ----

test('rejects extensions or skills in mode all, written or implied', async (t) => {
  for (const definition of [{ skills: only() }, { extensions: only() },
    preset({ extensions: { mode: 'all' } }), preset({ skills: { mode: 'all', load: [] } })]) {
    await rejectsPreset(t, definition, {}, /"all"|`all`/);
  }
  const box = sandbox(t);
  for (const name of ['build', 'review', 'quick']) {
    await rejects(resolveArms(experiment({ values: ['bare', name] }), box.opts), /all/);
  }
});

// ---- resources ----

const RESOURCES = {
  'ext/guard.ts': 'export default () => {};\n',
  'skills/folder-a/SKILL.md': skillText('alpha'),
  'skills/folder-b/SKILL.md': skillText(null),
  'skills/loose.md': skillText('"gamma"', '>\n  Folded description\n  over two lines'),
};

test('loads extensions and skills by absolute real path, with names from the frontmatter', async (t) => {
  const box = sandbox(t, {
    files: RESOURCES,
    links: { 'linked/guard.ts': 'ext/guard.ts' },
    presets: { p: preset({
      extensions: only('~/linked/guard.ts', '~/ext/guard.ts'),
      skills: only('~/skills/folder-a', '~/skills/folder-b', '~/skills/loose.md', '~/skills/folder-a/'),
    }) },
  });
  const arm = await armOf(box);
  assert.deepEqual(arm.extensions, [box.at('ext/guard.ts')]);
  assert.deepEqual(arm.skills, [box.at('skills/folder-a'), box.at('skills/folder-b'), box.at('skills/loose.md')]);
  assert.deepEqual(arm.skillNames, ['alpha', 'folder-b', 'gamma']);
  assert.deepEqual(arm.piArgs, ['--model', MODEL, '--thinking', 'medium',
    '--no-extensions', '--extension', box.at('ext/guard.ts'),
    '--no-skills', '--skill', box.at('skills/folder-a'), '--skill', box.at('skills/folder-b'),
    '--skill', box.at('skills/loose.md'), '--no-context-files', '--no-prompt-templates', '--no-mcp']);
});

test('reads frontmatter with a BOM, CRLF, comments and other keys', async (t) => {
  const text = '\uFEFF---\r\n# a comment\r\nname: delta # trailing\r\nmetadata:\r\n  name: not-this-one\r\ndescription: "Use: quoted"\r\ndisable-model-invocation: false\r\n---\r\nBody\r\n';
  const box = sandbox(t, { files: { 's/SKILL.md': text }, presets: { p: preset({ skills: only('~/s') }) } });
  assert.deepEqual((await armOf(box)).skillNames, ['delta']);
});

test('a relative path is resolved against cwd, with a warning', async (t) => {
  const box = sandbox(t, { files: RESOURCES, presets: { p: preset({ extensions: only('ext/guard.ts') }) } });
  const arm = await armOf(box);
  assert.deepEqual(arm.extensions, [box.at('ext/guard.ts')]);
  assert.match(arm.warnings.join('\n'), /relativa/);
});

test('rejects a missing extension or skill path', async (t) => {
  await rejectsPreset(t, preset({ extensions: only('~/nope.ts') }), {}, /no existe/, /nope\.ts/);
  await rejectsPreset(t, preset({ skills: only('~/nope') }), {}, /no existe/, /nope/);
  await rejectsPreset(t, preset({ extensions: only('npm:some-package') }), {}, /no existe/);
});

test('rejects a directory as extension: pi would also load its skills and prompts', async (t) => {
  const files = { 'pkg/package.json': '{"pi":{"extensions":["./index.ts"],"skills":["./skills"]}}', 'pkg/index.ts': '' };
  await rejectsPreset(t, preset({ extensions: only('~/pkg') }), { files }, /archivo/);
  await rejectsPreset(t, preset({ extensions: only('~/pkg.ts') }), { files: { 'pkg.ts/index.ts': '' } }, /archivo/);
});

test('rejects an extension file that is not code', async (t) => {
  await rejectsPreset(t, preset({ extensions: only('~/notes.txt') }), { files: { 'notes.txt': 'x' } }, /\.ts/);
});

test('rejects a path that pi would rewrite before loading it', async (t) => {
  for (const name of ['a\u00A0b.ts', 'a.ts ']) {
    await rejectsPreset(t, preset({ extensions: only(`~/${name}`) }), { files: { [name]: '' } }, /espacio|\.ts/);
  }
});

test('rejects skills that pi would not load as declared', async (t) => {
  const cases = [
    [{ 's/one/SKILL.md': skillText('one') }, /SKILL\.md/], // a folder of skills is not an explicit list
    [{ 's/skill.md': skillText('one') }, /SKILL\.md/], // pi matches the name exactly
    [{ 's/SKILL.md': '# no frontmatter\n' }, /description/],
    [{ 's/SKILL.md': '---\nname: one\n---\n' }, /description/],
    [{ 's/SKILL.md': skillText('one', '""') }, /description/],
    [{ 's/SKILL.md': skillText('one', 'Use when: broken YAML') }, /YAML/],
    [{ 's/SKILL.md': '---\nname: one\nname: two\ndescription: x\n---\n' }, /repetida/],
    [{ 's/SKILL.md': skillText('>\n  one') }, /`name`/],
    [{ 's/SKILL.md': skillText('&a one') }, /`name`/],
    [{ 's/SKILL.md': skillText('Not Valid') }, /`name`/],
    [{ 's/SKILL.md': skillText('true') }, /`name`/],
    [{ 's/SKILL.md': '---\nname: one\ndescription: x\ndisable-model-invocation: true\n---\n' }, /disable-model-invocation/],
  ];
  for (const [files, pattern] of cases) {
    await rejectsPreset(t, preset({ skills: only('~/s') }), { files }, pattern);
  }
  await rejectsPreset(t, preset({ skills: only('~/s.txt') }), { files: { 's.txt': skillText('one') } }, /\.md/);
});

test('rejects keys that pi\'s YAML parser would read differently', async (t) => {
  const skill = (extra) => ({ 's/SKILL.md': `---\nname: one\ndescription: x\n${extra}\n---\n` });
  const keys = ['"disable-model-invocation": true', "'disable-model-invocation': true", '? disable-model-invocation',
    '!!str disable-model-invocation: true', '<<: *defaults'];
  for (const line of keys) {
    await rejectsPreset(t, preset({ skills: only('~/s') }), { files: skill(line) }, /clave/);
  }
  for (const line of ['"name": other', "'name': other"]) {
    await rejectsPreset(t, preset({ skills: only('~/s') }),
      { files: { 's/SKILL.md': `---\n${line}\ndescription: x\n---\n` } }, /clave/);
  }
});

test('rejects any disable-model-invocation other than a plain false', async (t) => {
  const skill = (value) => ({ 's/SKILL.md': `---\nname: one\ndescription: x\ndisable-model-invocation:${value}\n---\n` });
  for (const value of ['\n  true', '\n\n  true', ' false\n  true', '\n- true', ' !!bool true', ' &a true', ' *a', ' >\n  true', ' True']) {
    await rejectsPreset(t, preset({ skills: only('~/s') }), { files: skill(value) }, /disable-model-invocation/);
  }
  for (const value of [' false', ' False # comment', '']) {
    const box = sandbox(t, { files: skill(value), presets: { p: preset({ skills: only('~/s') }) } });
    assert.deepEqual((await armOf(box)).skillNames, ['one']);
  }
});

test('rejects two skills with the same name, showing both paths', async (t) => {
  const files = { 'a/one/SKILL.md': skillText('same'), 'b/two/SKILL.md': skillText('same') };
  await rejectsPreset(t, preset({ skills: only('~/a/one', '~/b/two') }), { files }, /`same`/, /a\/one/, /b\/two/);
});

// ---- advisor and plan mode, however they are spelled ----

const ADVISOR = '.pi/agent/npm/node_modules/@juicesharp/rpiv-advisor';
const PLAN = '.pi/agent/npm/node_modules/@narumitw/pi-plan-mode';
const FORBIDDEN_FILES = {
  [`${ADVISOR}/package.json`]: '{"name":"@juicesharp/rpiv-advisor"}',
  [`${ADVISOR}/index.ts`]: '',
  [`${ADVISOR}/skills/ask/SKILL.md`]: skillText('ask'),
  [`${PLAN}/package.json`]: '{"name":"@narumitw/pi-plan-mode"}',
  [`${PLAN}/dist/index.ts`]: '',
  'copy/renamed/package.json': '\uFEFF{"name":"@juicesharp/rpiv-advisor"}',
  'copy/renamed/deep/index.ts': '',
  'mono/rpiv-advisor/index.ts': '',
  'vendored/index.ts': '', // a copy with no package.json, reached only by its link name
  'work/.keep': '',
};
const FORBIDDEN_LINKS = {
  'x/harmless.ts': `${ADVISOR}/index.ts`,
  'x/folder': `${PLAN}/dist`,
  'x/harmless-skill': `${ADVISOR}/skills/ask`,
  'y/SKILL.md': `${ADVISOR}/skills/ask/SKILL.md`,
  'z/rpiv-advisor': 'vendored',
};

test('rejects rpiv-advisor and pi-plan-mode however the extension path is spelled', async (t) => {
  const setup = { files: FORBIDDEN_FILES, links: FORBIDDEN_LINKS };
  const spellings = (box) => [
    `~/${ADVISOR}/index.ts`,
    box.at(`${PLAN}/dist/index.ts`),
    `../${ADVISOR}/index.ts`,
    `~/work/../${ADVISOR}/./index.ts`,
    '~/x/harmless.ts',
    '~/x/folder/index.ts',
    '~/copy/renamed/deep/index.ts',
    '~/mono/rpiv-advisor/index.ts',
    '~/z/rpiv-advisor/index.ts',
    `~/${ADVISOR.toUpperCase().replace('.PI/', '.pi/')}/INDEX.TS`,
  ];
  const probe = sandbox(t, setup);
  for (const path of spellings(probe)) {
    const box = sandbox(t, setup);
    const written = path.startsWith(probe.home) ? path.replace(probe.home, box.home) : path;
    box.write('.config/pi-here/config.json', JSON.stringify({ presets: { p: preset({ extensions: only(written) }) } }));
    const cwd = box.at('work');
    await rejects(resolveArms(experiment(), { env: {}, home: box.home, cwd }), /rpiv-advisor|pi-plan-mode/);
  }
});

test('rejects skills that come from rpiv-advisor or pi-plan-mode', async (t) => {
  for (const path of [`~/${ADVISOR}/skills/ask`, '~/x/harmless-skill', '~/y']) {
    await rejectsPreset(t, preset({ skills: only(path) }), { files: FORBIDDEN_FILES, links: FORBIDDEN_LINKS },
      /rpiv-advisor/);
  }
});

test('rejects them in an inline preset too', async (t) => {
  const box = sandbox(t, { files: FORBIDDEN_FILES, links: FORBIDDEN_LINKS });
  await rejects(armOf(box, { presets: { p: preset({ extensions: only('~/x/harmless.ts') }) } }), /rpiv-advisor/);
});

// ---- extra arguments ----

test('rejects extra arguments that would get around the checks', async (t) => {
  const cases = [
    ['--extension', '/x.ts'], ['-e', '/x.ts'], ['--extension=/x.ts'], ['--skill', '/s'], ['--prompt-template', '/p'],
    ['--model', 'ollama/other'], ['--model=ollama/other'], ['--provider', 'x'], ['--models', 'a'], ['--api-key', 'k'],
    ['--thinking', 'high'], ['--tools', 'grep'], ['-t', 'grep'], ['--no-tools'], ['--exclude-tools', 'read'],
    ['--no-builtin-tools'], ['--mode', 'json'], ['--print'], ['--continue'], ['--session', 'x'], ['--approve'],
    ['-a'], ['do something else'], ['@/etc/hosts'], ['--', 'x'], ['--flag', 'value', 'extra'], ['--flag=1', 'extra'],
    ['--flag', '@/etc/hosts'], ['--append-system-prompt'], ['--system-prompt'],
  ];
  for (const extraArgs of cases) {
    await rejectsPreset(t, preset({ extraArgs }), {}, /extraArgs/);
  }
});

test('rejects a system prompt that names a file the run could not read', async (t) => {
  await rejectsPreset(t, preset({ extraArgs: ['--append-system-prompt', '~/prompt.md'] }),
    { files: { 'prompt.md': 'x' } }, /extraArgs/, /archivo/);
  await rejectsPreset(t, preset({ extraArgs: ['--system-prompt', 'prompt.md'] }),
    { files: { 'prompt.md': 'x' } }, /extraArgs/, /archivo/);
});

test('rejects an existing file as system prompt even when its name has spaces', async (t) => {
  await rejectsPreset(t, preset({ extraArgs: ['--system-prompt', 'my prompt.md'] }),
    { files: { 'my prompt.md': 'x' } }, /extraArgs/, /nombra un archivo/);
});

// pi reads the value as a file if it exists in the run folder, which the bench cannot know here.
test('rejects a system prompt that could be a path in the run folder', async (t) => {
  const values = ['AGENTS.md', 'solution.js', 'notes', 'AGENTS.md\n', ' AGENTS.md ', './my notes.md',
    '../my notes.md', '/tmp/my notes.md', '~/my notes.md', 'my notes.md'];
  for (const flag of ['--system-prompt', '--append-system-prompt']) {
    for (const value of values) {
      await rejectsPreset(t, preset({ extraArgs: [flag, value] }), {}, /extraArgs/, /ruta/);
    }
  }
});

test('accepts a system prompt written as a sentence', async (t) => {
  for (const value of ['Be brief.', 'First line\nsecond line']) {
    const arm = await armOf(sandbox(t, { presets: { p: preset({ extraArgs: ['--system-prompt', value] }) } }));
    assert.ok(arm.piArgs.includes(value));
  }
});

test('keeps harmless extra arguments before the fixed flags', async (t) => {
  const extraArgs = ['--append-system-prompt', 'Be brief.', '--flag', 'value', '--other=1', '--last'];
  const box = sandbox(t, { presets: { p: preset({ extraArgs, contextFiles: false }) } });
  const { piArgs } = await armOf(box);
  assert.deepEqual(piArgs.slice(-(extraArgs.length + 2)), [...extraArgs, '--no-prompt-templates', '--no-mcp']);
  assert.equal(piArgs.filter((a) => a === '--no-context-files').length, 1);
});

// ---- tools ----

test('tools: null passes no --tools, so extension tools stay available', async (t) => {
  for (const definition of [preset(), preset({ tools: null })]) {
    const arm = await armOf(sandbox(t, { presets: { p: definition } }));
    assert.deepEqual(arm.tools, FOUR); // the minimum the run must have
    assert.ok(!arm.piArgs.includes('--tools'));
    assert.ok(!arm.piArgs.includes('--no-tools'));
    assert.deepEqual(arm.warnings, []);
  }
});

test('tools: null with extensions warns that their tools are admitted', async (t) => {
  const box = sandbox(t, { files: RESOURCES, presets: { p: preset({ extensions: only('~/ext/guard.ts') }) } });
  const arm = await armOf(box);
  assert.ok(!arm.piArgs.includes('--tools'));
  assert.equal(arm.warnings.length, 1);
  assert.match(arm.warnings[0], /no se pasa `--tools`.*disponibles.*extensiones/);
});

test('a preset that declares the four tools gets --tools', async (t) => {
  const arm = await armOf(sandbox(t, { files: RESOURCES, presets: {
    p: preset({ tools: FOUR, extensions: only('~/ext/guard.ts') }),
  } }));
  assert.ok(arm.piArgs.join(' ').includes('--tools read,bash,edit,write '));
  assert.deepEqual(arm.warnings, []);
});

test('keeps an explicit tool list, and an empty one disables all tools', async (t) => {
  const some = await armOf(sandbox(t, { presets: { p: preset({ tools: ['read', 'grep', 'read'] }) } }));
  assert.deepEqual(some.tools, ['read', 'grep']);
  assert.ok(some.piArgs.join(' ').includes('--tools read,grep '));
  const none = await armOf(sandbox(t, { presets: { p: preset({ tools: [] }) } }));
  assert.deepEqual(none.tools, []);
  assert.ok(none.piArgs.includes('--no-tools'));
  assert.ok(!none.piArgs.includes('--tools'));
});

test('rejects tool patterns and modifiers', async (t) => {
  for (const tools of [['*'], ['+grep'], ['-bash'], ['read,bash'], ['mcp__*']]) {
    await rejectsPreset(t, preset({ tools }), {}, /herramienta/);
  }
});

test('rejects skills without read or bash: pi would leave them out of the prompt', async (t) => {
  const files = { 's/SKILL.md': skillText('one') };
  for (const tools of [['edit', 'write'], [], ['Read'], ['grep']]) {
    await rejectsPreset(t, preset({ skills: only('~/s'), tools }), { files }, /`read`/, /`bash`/);
  }
  for (const tools of [['read'], ['bash', 'write'], null]) {
    const box = sandbox(t, { files, presets: { p: preset({ skills: only('~/s'), tools }) } });
    assert.deepEqual((await armOf(box)).skillNames, ['one']);
  }
});

// ---- boundary ----

test('src/pihere.mjs is the only module that imports pi-here', () => {
  const src = new URL('../src/', import.meta.url);
  const importers = readdirSync(src, { recursive: true })
    .filter((file) => file.endsWith('.mjs'))
    .filter((file) => /(from|import)\s*\(?\s*['"][^'"]*pi-here[/'"]/.test(readFileSync(new URL(file, src), 'utf8')));
  assert.deepEqual(importers.map((file) => relative('.', file)), ['pihere.mjs']);
});
