// Everything runs against a fake HOME in a temporary folder: the real `~/.pi` is
// never written. The hostile-run tests only damage folders made here.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveArms } from '../src/arm.mjs';
import { buildPrompt } from '../src/codegolf/prompt.mjs';
import { BenchBreakdown } from '../src/errors.mjs';
import { parseExperiment } from '../src/experiment.mjs';
import { startProxy } from '../src/proxy.mjs';
import { fetchJars } from '../src/rhino.mjs';
import { prepareRun } from '../src/runenv.mjs';
import { defaultReadAllow, runProfile } from '../src/sandbox.mjs';

const PROJECT = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const jarDir = join(PROJECT, 'data', 'rhino');
const NODE_DIR = dirname(realpathSync(process.execPath));
const MODEL = 'qwen3.8-pi-adapted:q8_0';
const PORT = 41234;

const TASK = {
  id: '02',
  name: 'Sample',
  statement: 'Return the number you get.',
  inputs: [{ name: 'n', type: 'number', description: 'a number' }],
  output: { type: 'number', description: 'the same number' },
  rhino: '1.7R4',
  bestSize: 987654321,
  tests: [{ input: ['SENTINEL-TEST-INPUT'], output: 'SENTINEL-TEST-OUTPUT' }],
};
const SENTINELS = ['SENTINEL-', '987654321'];

const MODELS = {
  providers: {
    ollama: {
      api: 'openai-completions',
      apiKey: 'SECRET-provider-key',
      baseUrl: 'http://127.0.0.1:11434/v1',
      authHeader: true,
      headers: { Authorization: 'SECRET-provider-header' },
      compat: { supportsDeveloperRole: false },
      modelOverrides: { [MODEL]: { contextWindow: 999999, headers: { 'x-key': 'SECRET-override-header' } } },
      models: [
        {
          _launch: true, id: MODEL, contextWindow: 262144, input: ['text'], reasoning: true,
          samplingParams: { temperature: 0.8 },
          baseUrl: 'http://127.0.0.1:11434/v1', api: 'anthropic-messages', apiKey: 'SECRET-model-key',
          headers: { 'x-key': 'SECRET-model-header' },
        },
        { id: 'other:7b', contextWindow: 262144 },
      ],
    },
    songe: { api: 'openai-completions', apiKey: 'SECRET-songe-key', baseUrl: 'http://127.0.0.1:7613/v1', models: [{ id: 'songe/x' }] },
  },
};

const COPIED_SETTINGS = {
  compaction: { enabled: true, reserveTokens: 1234 },
  retry: { enabled: false },
  httpIdleTimeoutMs: 0,
};
// Everything else stays behind: some of it loads resources, runs commands or changes tools.
const SETTINGS = {
  ...COPIED_SETTINGS,
  enableInstallTelemetry: true,
  defaultModel: MODEL,
  defaultThinkingLevel: 'low',
  defaultTools: ['read'],
  packages: ['npm:@juicesharp/rpiv-advisor'],
  extensions: ['/nowhere/e.ts'],
  skills: ['/nowhere/skill'],
  prompts: ['/nowhere/prompts'],
  shellPath: '/nowhere/sh',
  shellCommandPrefix: 'export TOKEN=SECRET-prefix',
  npmCommand: ['SECRET-npm'],
  sessionDir: '/nowhere/sessions',
  httpProxy: 'http://SECRET-proxy',
  defaultProjectTrust: 'always',
  someFutureKey: 'SECRET-future',
};

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const mode = (path) => lstatSync(path).mode & 0o777;

before(async () => {
  await fetchJars(jarDir);
});

// A temporary world: fake HOME with decoys pi must never receive, one installed
// extension, one skill of the user's, and a root for the runs.
function world(t, { models = MODELS, settings = SETTINGS } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'phb-env-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const write = (path, text) => {
    mkdirSync(dirname(join(base, path)), { recursive: true });
    writeFileSync(join(base, path), text);
    return join(base, path);
  };
  const agent = 'home/.pi/agent';
  if (models !== null) write(`${agent}/models.json`, typeof models === 'string' ? models : `${JSON.stringify(models, null, 3)}\n`);
  if (settings !== null) write(`${agent}/settings.json`, typeof settings === 'string' ? settings : `${JSON.stringify(settings, null, 3)}\n`);
  for (const name of ['auth.json', 'trust.json', 'models-store.json', 'SYSTEM.md', 'APPEND_SYSTEM.md', 'AGENTS.md', 'sessions/old.jsonl']) {
    write(`${agent}/${name}`, `SECRET-${name}`);
  }
  write(`${agent}/bin/rg`, '#!/bin/sh\n');
  const skillText = (name) => `---\nname: ${name}\ndescription: Use when testing\n---\n`;
  const extension = write(`${agent}/npm/node_modules/pkg/extensions/e.ts`, 'export default function () {}\n');
  const skill = dirname(write(`${agent}/skills/demo/SKILL.md`, skillText('demo')));
  const home = join(base, 'home');
  const root = join(base, 'root');
  const arm = (extra = {}) => ({
    id: 'p', model: `ollama/${MODEL}`, thinking: 'medium', autoReply: false,
    extensions: [extension], skills: [skill], piArgs: ['--model', `ollama/${MODEL}`, '--thinking', 'medium'], ...extra,
  });
  const options = (extra = {}) => ({ arm: arm(), task: TASK, contextWindow: 65536, proxyPort: PORT, home, jarDir, root, ...extra });
  const prepare = (extra) => {
    const run = prepareRun(options(extra));
    t.after(() => run.destroy());
    return run;
  };
  return { base, home, root, extension, skill, skillText, agent: join(home, '.pi', 'agent'), write, arm, options, prepare };
}

// Every entry below `dir`, never following links.
function entries(dir, found = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = lstatSync(path);
    found.push({ path, stat });
    if (stat.isDirectory()) entries(path, found);
  }
  return found;
}

const snapshot = (dir) => entries(dir).map(({ path, stat }) =>
  [path, stat.mode, stat.mtimeMs, stat.isFile() ? readFileSync(path).toString('base64') : stat.isSymbolicLink() ? readlinkSync(path) : '']);

const leftInRoot = (box) => (existsSync(box.root) ? readdirSync(box.root) : []);

// ---- layout ----

test('the run folder is fresh, private, unpredictable and under the root', (t) => {
  const box = world(t);
  const first = box.prepare();
  const second = box.prepare();
  assert.notEqual(first.dir, second.dir);
  for (const run of [first, second]) {
    assert.ok(run.dir.startsWith(`${box.root}${sep}`), run.dir);
    assert.equal(realpathSync.native(run.dir), run.dir);
    assert.equal(mode(run.dir), 0o700);
    assert.equal(mode(dirname(run.dir)), 0o700);
    assert.equal(run.workDir, join(run.dir, 'work'));
    assert.equal(run.agentDir, join(run.dir, 'agent'));
    assert.equal(run.sessionDir, join(run.dir, 'sessions'));
    assert.equal(run.tmpDir, join(run.dir, 'tmp'));
    assert.deepEqual(readdirSync(run.dir).sort(), ['agent', 'bin', 'home', 'sessions', 'tmp', 'work']);
    assert.deepEqual(readdirSync(run.workDir), []);
    assert.deepEqual(readdirSync(run.sessionDir), []);
    assert.deepEqual(readdirSync(run.tmpDir), []);
  }
  assert.equal(mode(box.root), 0o700);
});

test('the profile file is outside the folder the run can write', (t) => {
  const run = world(t).prepare();
  assert.equal(dirname(run.profilePath), dirname(run.dir));
  assert.ok(!run.profilePath.startsWith(`${run.dir}${sep}`));
});

test('the default root is /private/tmp/pi-here-bench', (t) => {
  const box = world(t);
  const run = box.prepare({ root: undefined });
  assert.ok(run.dir.startsWith('/private/tmp/pi-here-bench/'), run.dir);
});

test('a root that is a link, writable by others or not a folder is refused', (t) => {
  const box = world(t);
  mkdirSync(join(box.base, 'real'));
  symlinkSync(join(box.base, 'real'), join(box.base, 'link'));
  symlinkSync(join(box.base, 'nowhere'), join(box.base, 'dangling'));
  mkdirSync(join(box.base, 'shared'));
  chmodSync(join(box.base, 'shared'), 0o777);
  writeFileSync(join(box.base, 'file'), '');
  for (const name of ['link', 'dangling', 'shared', 'file']) {
    assert.throws(() => prepareRun(box.options({ root: join(box.base, name) })), BenchBreakdown, name);
  }
  assert.throws(() => prepareRun(box.options({ root: 'relative' })), BenchBreakdown);
  assert.deepEqual(readdirSync(join(box.base, 'real')), []);
  assert.deepEqual(readdirSync(join(box.base, 'shared')), []);
});

// ---- the agent folder ----

test('the agent folder holds only the models, the settings and a link to the tools', (t) => {
  const box = world(t);
  const run = box.prepare();
  assert.deepEqual(readdirSync(run.agentDir).sort(), ['bin', 'models.json', 'settings.json']);
  assert.equal(readlinkSync(join(run.agentDir, 'bin')), join(box.home, '.pi', 'agent', 'bin'));
  assert.ok(!existsSync(join(run.workDir, '.pi')));
});

test('models.json keeps only the ollama provider and the model of the arm, through the proxy', (t) => {
  const run = world(t).prepare();
  assert.deepEqual(readJson(join(run.agentDir, 'models.json')), {
    providers: {
      ollama: {
        api: 'openai-completions',
        compat: { supportsDeveloperRole: false },
        baseUrl: `http://127.0.0.1:${PORT}/v1`,
        apiKey: 'ollama',
        models: [{ id: MODEL, contextWindow: 65536, input: ['text'], reasoning: true, samplingParams: { temperature: 0.8 } }],
      },
    },
  });
});

test('thinking xhigh is enabled only in the copy of an arm that asks for it', (t) => {
  const box = world(t);
  const model = (run) => readJson(join(run.agentDir, 'models.json')).providers.ollama.models[0];
  assert.deepEqual(model(box.prepare({ arm: box.arm({ thinking: 'xhigh' }) })).thinkingLevelMap, { xhigh: 'xhigh' });
  assert.equal(model(box.prepare()).thinkingLevelMap, undefined);
});

test('settings.json copies only the listed keys, with install telemetry off', (t) => {
  const run = world(t).prepare();
  assert.deepEqual(readJson(join(run.agentDir, 'settings.json')), { ...COPIED_SETTINGS, enableInstallTelemetry: false });
});

test('without a settings.json the run gets only the telemetry switch', (t) => {
  const run = world(t, { settings: null }).prepare();
  assert.deepEqual(readJson(join(run.agentDir, 'settings.json')), { enableInstallTelemetry: false });
});

test('the original files stay as they were, and none of their secrets is copied', (t) => {
  const box = world(t);
  const original = snapshot(box.home);
  const run = box.prepare();
  const holder = dirname(run.dir);
  for (const { path, stat } of entries(holder)) {
    if (stat.isFile()) assert.ok(!readFileSync(path).includes('SECRET-'), path);
  }
  run.destroy();
  assert.deepEqual(snapshot(box.home), original);
});

test('only the prompt of the task reaches the run: no tests, best size or solutions', (t) => {
  const run = world(t).prepare();
  assert.equal(run.prompt, buildPrompt(TASK));
  const holder = dirname(run.dir);
  const seen = [run.prompt, JSON.stringify(run.argv), JSON.stringify(run.env)];
  for (const { path, stat } of entries(holder)) {
    seen.push(path);
    if (stat.isFile()) seen.push(readFileSync(path, 'latin1'));
  }
  for (const sentinel of SENTINELS) assert.ok(seen.every((text) => !text.includes(sentinel)), sentinel);
});

test('what cannot be prepared stops the bench for good and leaves nothing behind', (t) => {
  const cases = [
    ['no models.json', { models: null }, {}],
    ['broken models.json', { models: '{' }, {}],
    ['broken settings.json', { settings: '[' }, {}],
    ['no ollama provider', { models: { providers: {} } }, {}],
    ['unknown model', {}, { model: 'ollama/missing:1b' }],
    ['another provider', {}, { model: 'songe/x' }],
  ];
  for (const [name, files, armExtra] of cases) {
    const box = world(t, files);
    assert.throws(() => prepareRun(box.options({ arm: box.arm(armExtra) })),
      (error) => error instanceof BenchBreakdown && error.fatal, name);
    assert.deepEqual(leftInRoot(box), [], name);
  }
  const box = world(t);
  for (const contextWindow of [0, undefined, 1.5]) {
    assert.throws(() => prepareRun(box.options({ contextWindow })), BenchBreakdown);
  }
  assert.throws(() => prepareRun(box.options({ proxyPort: 11434 })), BenchBreakdown);
  assert.throws(() => prepareRun(box.options({ jarDir: box.base })), BenchBreakdown);
  assert.deepEqual(leftInRoot(box), []);
});

// ---- command and environment ----

test('argv runs pi under the profile, in RPC mode, ignoring project files', (t) => {
  const box = world(t);
  const run = box.prepare();
  assert.deepEqual(run.argv, ['sandbox-exec', '-f', run.profilePath, 'pi', ...box.arm().piArgs,
    '--mode', 'rpc', '--session-dir', run.sessionDir, '--no-approve']);
});

test('the environment is built from nothing: no keys, no other PI_ variables', (t) => {
  const box = world(t);
  const planted = {
    OPENAI_API_KEY: 'SECRET-a', MY_TOKEN: 'SECRET-b', A_SECRET: 'SECRET-c', PI_FOO: 'SECRET-d', PI_PACKAGE_DIR: '/nowhere',
    NODE_OPTIONS: '--no-warnings', FOO: 'bar', HTTPS_PROXY: 'http://nowhere',
  };
  const previous = Object.fromEntries(Object.keys(planted).map((name) => [name, process.env[name]]));
  t.after(() => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
  Object.assign(process.env, planted);
  const run = box.prepare();
  assert.deepEqual(run.env, {
    PATH: [join(run.dir, 'bin'), join(box.home, '.pi', 'agent', 'bin'), NODE_DIR, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
    HOME: join(run.dir, 'home'),
    TMPDIR: run.tmpDir,
    LANG: 'en_US.UTF-8',
    PI_CODING_AGENT_DIR: run.agentDir,
    PI_OFFLINE: '1',
    PI_TELEMETRY: '0',
  });
});

// ---- what the run may read ----

const profileFor = (box, run, extra) =>
  runProfile({ home: box.home, runDir: run.dir, readAllow: [...defaultReadAllow(box.home), ...extra], port: PORT });

test('the profile adds to the defaults only the declared skills of ~/.pi/agent/skills', (t) => {
  const box = world(t);
  const local = box.write('home/.pi/agent/extensions/local.ts', '');
  const installed = dirname(box.write('home/.pi/agent/npm/node_modules/pkg/skills/a/SKILL.md', box.skillText('a')));
  const run = box.prepare({ arm: box.arm({ extensions: [box.extension, local], skills: [installed, box.skill] }) });
  assert.equal(readFileSync(run.profilePath, 'utf8'), profileFor(box, run, [box.skill]));
});

test('a single file under ~/.pi/agent/skills opens that file only, never its folder', (t) => {
  const box = world(t);
  const loose = box.write('home/.pi/agent/skills/loose.md', box.skillText('loose'));
  const extension = box.write('home/.pi/agent/skills/demo/helper.ts', '');
  const run = box.prepare({ arm: box.arm({ extensions: [extension], skills: [loose] }) });
  assert.equal(readFileSync(run.profilePath, 'utf8'), profileFor(box, run, [extension, loose]));
});

const refusedOutside = (box, extra) => {
  assert.throws(() => prepareRun(box.options({ arm: box.arm({ extensions: [], skills: [], ...extra }) })),
    (error) => error instanceof BenchBreakdown && error.fatal && /paquete de pi/.test(error.message), JSON.stringify(extra));
};

test('an extension or skill outside the pi folders is refused, and nothing is created', (t) => {
  const box = world(t);
  const outside = box.write('elsewhere/pkg/e.ts', '');
  const outsideSkill = dirname(box.write('elsewhere/pkg/skill/SKILL.md', box.skillText('skill')));
  const lookalike = box.write('home/.pi/agent/npm-other/e.ts', '');
  mkdirSync(join(box.agent, 'extensions'), { recursive: true });
  symlinkSync(outside, join(box.agent, 'extensions', 'link.ts'));
  symlinkSync(dirname(outside), join(box.agent, 'npm', 'node_modules', 'linked'));
  symlinkSync(outsideSkill, join(box.agent, 'skills', 'linked'));
  const extensions = [
    outside,
    join(PROJECT, 'src', 'errors.mjs'),
    lookalike,
    join(box.agent, 'extensions', 'link.ts'),
    join(box.agent, 'npm', 'node_modules', 'linked', 'e.ts'),
    `${box.agent}/npm/../auth.json`,
    join(box.agent, 'models.json'),
    join(box.agent, 'extensions', 'missing.ts'),
  ];
  for (const path of extensions.slice(0, -1)) refusedOutside(box, { extensions: [path] });
  assert.throws(() => prepareRun(box.options({ arm: box.arm({ extensions: [extensions.at(-1)], skills: [] }) })),
    (error) => error instanceof BenchBreakdown && error.fatal);
  const skills = [outsideSkill, PROJECT, join(PROJECT, 'data'), box.home, box.agent, join(box.agent, 'skills', 'linked'),
    // A whole folder of resources is not one resource.
    join(box.agent, 'skills'), join(box.agent, 'npm'), join(box.agent, 'extensions')];
  for (const path of skills) refusedOutside(box, { skills: [path] });
  // One bad entry among good ones is enough.
  refusedOutside(box, { extensions: [box.extension, outside], skills: [box.skill] });
  assert.deepEqual(leftInRoot(box), []);
});

const caseSensitive = existsSync(join(PROJECT, 'SRC')) ? false : 'el disco distingue mayúsculas';

test('another spelling changes nothing: outside stays refused, inside opens nothing more', { skip: caseSensitive }, (t) => {
  const box = world(t);
  const outside = box.write('elsewhere/pkg/e.ts', '');
  refusedOutside(box, { extensions: [join(box.base, 'ELSEWHERE', 'Pkg', 'E.ts')] });
  refusedOutside(box, { extensions: [join(box.agent, 'NPM', '..', '..', '..', '..', 'elsewhere', 'pkg', 'e.ts')] });
  refusedOutside(box, { skills: [join(box.agent, 'SKILLS')] });
  assert.ok(existsSync(outside));
  const run = box.prepare({ arm: box.arm({
    extensions: [join(box.agent, 'NPM', 'node_modules', 'PKG', 'extensions', 'e.ts')],
    skills: [join(box.agent, 'Skills', 'DEMO')],
  }) });
  assert.equal(readFileSync(run.profilePath, 'utf8'), profileFor(box, run, [box.skill]));
});

test('a resource folder that leads out of the agent folder is refused', (t) => {
  for (const name of ['npm', 'extensions', 'skills']) {
    for (const target of ['outside', 'agent']) {
      const box = world(t);
      const elsewhere = target === 'agent' ? box.agent : dirname(box.write('elsewhere/e.ts', ''));
      const folder = join(box.agent, name);
      rmSync(folder, { recursive: true, force: true });
      symlinkSync(elsewhere, folder);
      // Even for an arm that loads nothing: the defaults open two of them whole.
      assert.throws(() => prepareRun(box.options({ arm: box.arm({ extensions: [], skills: [] }) })),
        (error) => error instanceof BenchBreakdown && error.fatal && error.message.includes(folder), `${name} -> ${target}`);
      assert.deepEqual(leftInRoot(box), []);
    }
  }
});

test('a resource folder that links to another place inside the agent folder is fine', (t) => {
  const box = world(t);
  mkdirSync(join(box.agent, 'mine'));
  symlinkSync(join(box.agent, 'mine'), join(box.agent, 'extensions'));
  box.prepare();
});

// ---- inside the sandbox ----

function inside(run, script) {
  return spawnSync(run.argv[0], ['-f', run.profilePath, '/bin/bash', '-c', script],
    { cwd: run.workDir, env: run.env, encoding: 'utf8', timeout: 120000 });
}

const quoted = (text) => `'${text.replaceAll("'", "'\\''")}'`;

test('inside: the run works in its folder, runs rhino and cannot see other runs or the originals', (t) => {
  const box = world(t);
  const other = box.prepare();
  writeFileSync(join(other.workDir, 'solution.js'), 'other');
  const undeclared = box.write('home/.pi/agent/skills/other/SKILL.md', box.skillText('other'));
  const run = box.prepare();
  const forbidden = [join(other.workDir, 'solution.js'), join(box.home, '.pi', 'agent', 'models.json'),
    join(box.home, '.pi', 'agent', 'auth.json'), run.profilePath, undeclared];
  const result = inside(run, [
    'echo "function g(n){return n}print(g(7))" > solution.js && rhino solution.js',
    'cat "$PI_CODING_AGENT_DIR/models.json" > /dev/null && echo own-models',
    `cat ${quoted(box.extension)} ${quoted(join(box.skill, 'SKILL.md'))} > /dev/null && echo arm-files`,
    ...forbidden.map((path) => `cat ${quoted(path)} > /dev/null 2>&1 && echo LEAK ${quoted(path)}`),
    `echo x >> ${quoted(run.profilePath)} && echo LEAK write`,
    'true',
  ].join('\n'));
  assert.equal(result.stdout, '7\nown-models\narm-files\n', result.stderr);
});

// ---- destroy ----

// A folder outside the run, which cleaning must never touch.
function bystander(box) {
  const file = box.write('outside/folder/file.txt', 'untouched');
  const folder = dirname(file);
  chmodSync(file, 0o400);
  for (const path of [file, folder]) {
    assert.equal(spawnSync('/bin/chmod', ['+a', 'everyone allow read', path]).status, 0);
    assert.equal(spawnSync('/usr/bin/chflags', ['hidden', path]).status, 0);
  }
  const state = () => [snapshot(join(box.base, 'outside')),
    spawnSync('/bin/ls', ['-leOd', folder, file], { encoding: 'utf8' }).stdout];
  const before = state();
  assert.match(before[1], /hidden[\s\S]*everyone allow[\s\S]*hidden[\s\S]*everyone allow/);
  return { folder, file, untouched: () => assert.deepEqual(state(), before) };
}

// Sets the flags of a path itself, without `stat` and without following a link
// (setattrlist): what `chflags` cannot do on an entry that hides its attributes.
const rawFlags = (path, flags) => `/usr/bin/perl -e 'my $p = shift; my $want = pack("SSLLLLL", 5, 0, 0x40000, 0, 0, 0, 0); `
  + `my $value = pack("L", ${flags}); exit(syscall(221, $p, $want, $value, 4, 1) ? 1 : 0)' ${path}`;
const HIDE = 'everyone deny readattr,readsecurity';
// Each leaves an entry that cannot be examined, and proves that it holds: `rm`
// passes over it without a word.
const survives = (name) => `{ /bin/rm -rf ${name} 2>/dev/null; [[ " $(echo *) " == *" ${name} "* ]]; }`;
const hidden = (create, name, chmod = 'chmod') => `${create} && ${chmod} +a "${HIDE}" ${name} && ${rawFlags(name, 2)}`
  + ` && ${survives(name)}`;

test('destroy removes everything, and can be called twice', (t) => {
  const box = world(t);
  const run = box.prepare();
  writeFileSync(join(run.workDir, 'solution.js'), 'x');
  run.destroy();
  assert.deepEqual(leftInRoot(box), []);
  run.destroy();
});

test('destroy gets through what a hostile run can do, without following links out', (t) => {
  const box = world(t);
  const run = box.prepare();
  const outside = bystander(box);
  // Links the run could not make to a folder it cannot see still count: made from here.
  symlinkSync(outside.folder, join(run.workDir, 'to-folder'));
  symlinkSync(outside.file, join(run.workDir, 'to-file'));
  const steps = [
    'mkdir -p locked/inner && echo x > locked/inner/f && chmod 000 locked/inner && chmod 000 locked',
    'mkdir blind && echo x > blind/f && chmod 0300 blind',
    'mkdir readonly && echo x > readonly/f && chmod 0500 readonly',
    'echo x > immutable && chflags uchg immutable',
    'mkdir frozen && echo x > frozen/f && chflags uchg frozen/f frozen',
    'mkdir appendonly && chflags uappnd appendonly',
    'echo x > guarded && chmod +a "everyone deny delete,writeattr,writesecurity" guarded',
    'mkdir kept && echo x > kept/f && chmod +a "everyone deny delete_child,list,search" kept',
    `ln -s ${quoted(outside.folder)} dangling-out && chmod -h +a "everyone deny delete" dangling-out`,
    `ln -s ${quoted(outside.file)} stuck-out && chflags -h uchg stuck-out`,
    'mkfifo pipe && chmod +a "everyone deny delete" pipe && chflags uchg pipe',
    // Attributes hidden and the entry immutable: a file, folders, links, a pipe.
    hidden('echo x > unseen', 'unseen'),
    hidden('mkdir unseen-dir && echo x > unseen-dir/f && chflags uchg unseen-dir/f', 'unseen-dir'),
    hidden(`ln -s ${quoted(outside.file)} unseen-link`, 'unseen-link', 'chmod -h'),
    hidden(`ln -s ${quoted(outside.folder)} unseen-folder-link`, 'unseen-folder-link', 'chmod -h'),
    hidden('mkfifo unseen-pipe', 'unseen-pipe'),
    `ln -s /nowhere unseen-plain && chmod -h +a "${HIDE},delete" unseen-plain && ${survives('unseen-plain')}`,
    'ln -s /nowhere stuck-link && chflags -h uchg stuck-link',
    // One lock inside another: each can only be undone after the one around it.
    'mkdir -p n1/n2/n3/n4 && echo x > n1/n2/n3/n4/f && chflags uchg n1/n2/n3/n4/f n1/n2/n3/n4 && chmod 000 n1/n2/n3'
      + ' && chmod +a "everyone deny list,search,readattr,readsecurity" n1/n2 && chmod 000 n1',
    'mkdir long && cd long && for i in $(seq 1 120); do mkdir dddddddddd && cd dddddddddd || exit 1; done'
      + ' && echo x > f && chflags uchg f && chmod 000 .',
    'mkdir deep && cd deep && for i in $(seq 1 150); do mkdir dddddddddd && cd dddddddddd || exit 1; done',
  ];
  for (const step of steps) {
    const result = inside(run, step);
    assert.equal(result.status, 0, `${step}: ${result.stderr}`);
  }
  chmodSync(run.dir, 0o000);
  run.destroy();
  assert.deepEqual(leftInRoot(box), []);
  outside.untouched();
});

test('destroy works when the run removed its folders', (t) => {
  const box = world(t);
  const run = box.prepare();
  const result = inside(run, `cd / && /bin/rm -rf ${quoted(run.dir)}; test ! -e ${quoted(run.workDir)}`);
  assert.equal(result.status, 0, result.stderr);
  run.destroy();
  assert.deepEqual(leftInRoot(box), []);
});

test('destroy does not follow a run folder that was turned into a link', (t) => {
  const box = world(t);
  const run = box.prepare();
  const outside = bystander(box);
  const result = inside(run, `cd / && /bin/rm -rf ${quoted(run.dir)}; ln -s ${quoted(outside.folder)} ${quoted(run.dir)}`);
  assert.equal(result.status, 0, result.stderr);
  assert.ok(lstatSync(run.dir).isSymbolicLink());
  run.destroy();
  assert.deepEqual(leftInRoot(box), []);
  outside.untouched();
});

// ---- pi itself ----

const REAL_AGENT = join(homedir(), '.pi', 'agent');
const noPi = existsSync(join(REAL_AGENT, 'bin', 'pi')) ? false : 'pi no está instalado';

// Starts pi and asks only for its state: no prompt, so no model is ever called.
async function stateOf(run) {
  const [command, ...args] = run.argv;
  const child = spawn(command, args, { cwd: run.workDir, env: run.env, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '';
  let stderr = '';
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`pi no respondió: ${stderr.slice(-1500)}`)), 60000);
      child.on('error', reject);
      child.on('close', (code) => reject(new Error(`pi terminó con código ${code}: ${stderr.slice(-1500)}`)));
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
        for (const line of stdout.split('\n').slice(0, -1)) {
          let message;
          try { message = JSON.parse(line); } catch { continue; }
          if (message.type === 'response' && message.command === 'get_state') resolve({ message, stderr });
        }
      });
      child.stdin.write('{"type":"get_state"}\n');
    });
  } finally {
    clearTimeout(timer);
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
  }
}

test('pi starts from a prepared run with the model and thinking of each arm', { skip: noPi }, async (t) => {
  const box = world(t);
  // The installed pi, reached through links in the fake HOME; the sandbox keeps it read-only.
  const links = ['install', 'bin'].map((name) => join(box.home, '.pi', 'agent', name));
  rmSync(links[1], { recursive: true });
  for (const [index, name] of ['install', 'bin'].entries()) symlinkSync(join(REAL_AGENT, name), links[index]);
  t.after(() => links.forEach((link) => { if (existsSync(link)) unlinkSync(link); }));
  // The extension leaves a mark, to show pi loaded it from inside the sandbox.
  const marker = (name) => 'import { writeFileSync } from "node:fs";\n'
    + `export default function () { writeFileSync(\`\${process.env.TMPDIR}/${name}\`, "yes"); }\n`;
  writeFileSync(box.extension, marker('installed'));
  const local = box.write('home/.pi/agent/extensions/local.ts', marker('local'));

  const upstreamCalls = [];
  const upstream = createServer((req, res) => {
    upstreamCalls.push(`${req.method} ${req.url}`);
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"data":[]}');
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => upstream.close());
  const proxy = await startProxy({ model: MODEL, upstream: `http://127.0.0.1:${upstream.address().port}` });
  t.after(() => proxy.close());

  const experiment = parseExperiment({
    name: 'x', suites: [{ id: 'codegolf-js', tasks: 'default' }], reps: 1, timeLimitSec: 60,
    fixed: { model: `ollama/${MODEL}`, thinking: 'medium', autoReply: false },
    variable: 'preset', values: ['bare', 'p'], reference: 'bare',
    presets: { p: { extensions: { mode: 'only', load: [box.extension, local] }, skills: { mode: 'only', load: [box.skill] } } },
  });
  const arms = await resolveArms(experiment, { env: {}, home: box.home, cwd: box.base });

  for (const arm of arms) {
    for (const flag of ['--no-extensions', '--no-skills', '--no-context-files']) assert.ok(arm.piArgs.includes(flag), flag);
    const run = box.prepare({ arm, proxyPort: proxy.port });
    const { message, stderr } = await stateOf(run);
    assert.equal(message.success, true, JSON.stringify(message));
    assert.equal(message.data.model.provider, 'ollama', stderr);
    assert.equal(message.data.model.id, MODEL);
    assert.equal(message.data.model.contextWindow, 65536);
    assert.equal(message.data.model.baseUrl, `http://127.0.0.1:${proxy.port}/v1`);
    assert.equal(message.data.thinkingLevel, 'medium');
    for (const mark of ['installed', 'local']) assert.equal(existsSync(join(run.tmpDir, mark)), arm.id === 'p', stderr);
  }
  assert.ok(upstreamCalls.every((call) => call === 'GET /v1/models'), upstreamCalls.join());
});
