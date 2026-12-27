// Preflight against a fake HOME, a fake project root and fake probes. Nothing
// here reaches Ollama, starts pi or Songe, or writes under the real `~/.pi`.
import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BenchBreakdown } from '../src/errors.mjs';
import { parseExperiment } from '../src/experiment.mjs';
import { fingerprint, preflight } from '../src/preflight.mjs';
import { hashSuite } from '../src/codegolf/import.mjs';
import { fetchJars, jarName, RHINO } from '../src/rhino.mjs';

const PROJECT = fileURLToPath(new URL('..', import.meta.url));
const JARS = join(PROJECT, 'data', 'rhino');
const NAME = 'qwen3.8-pi-adapted:q8_0';
const MODEL = `ollama/${NAME}`;
const DIGEST = 'a'.repeat(64);
const USER = 'zutano';
const HOST = 'equipo-de-zutano.local';
// The process table as `ps -axo pid=,ppid=,command=` shows it: the server and its model runner.
const RUNNER_PS = (port) => '  500     1 /Applications/Ollama.app/Contents/Resources/ollama serve\n'
  + `  600   500 /Applications/Ollama.app/Contents/Resources/llama-server --model /Users/${'zutano'}/.ollama/models/blobs/sha256-abc `
  + `--ctx-size 65536 --batch-size 512 --n-gpu-layers 999 --threads 8 --flash-attn --keep 4 --port ${port} --host 127.0.0.1 --mmproj /x/y.gguf --parallel 1\n`
  + '  700     1 /usr/bin/other --port 1\n';
const SONGE_PAUSED = 'Service 0.1.0 is using a replaced install · fix: songe doctor\n'
  + 'now     Paused · Turn Learning on to continue\nnext    Turn learning on\n';

before(async () => {
  await fetchJars(JARS); // downloads only a missing jar, as the sandbox tests do
});

// `overrides` replaces the answer of one command, by the name of its program.
function fakeRun(overrides = {}, calls = []) {
  const answers = {
    pgrep: () => ({ status: 1 }),
    launchctl: () => ({ status: 113 }),
    songe: () => ({ status: 0, stdout: SONGE_PAUSED }),
    ioreg: () => ({ status: 0, stdout: '"PerformanceStatistics" = {"Device Utilization %"=3,"x"=1}' }),
    'sandbox-exec': () => ({ status: 0 }),
    sysctl: () => ({ status: 0, stdout: 'Apple M1 Test\n68719476736\n' }),
    sw_vers: () => ({ status: 0, stdout: 'ProductName:\t\tmacOS\nProductVersion:\t\t26.6\nBuildVersion:\t\t25G1\n' }),
    java: () => ({ status: 0, stderr: 'Picked up JAVA_TOOL_OPTIONS: -Dx=/somewhere\njava version "1.8.0_1"\n' }),
    git: (args) => ({ status: 0, stdout: args.includes('rev-parse') ? `${'c'.repeat(40)}\n` : '' }),
    lsof: () => ({ status: 0, stdout: 'p500\n' }),
    ps: () => ({ status: 0, stdout: RUNNER_PS(51234) }),
    ...overrides,
  };
  return (command, args) => {
    const name = basename(command);
    calls.push([name, ...args]);
    const answer = answers[name];
    if (!answer) throw new Error(`orden inesperada: ${command}`);
    return { status: 0, stdout: '', stderr: '', ...answer(args, calls) };
  };
}

function box(t, { presets, experiment = {} } = {}) {
  const base = realpathSync.native(mkdtempSync(join(tmpdir(), 'phb-pre-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const home = join(base, 'home');
  const root = join(base, 'project');
  const runsRoot = join(base, 'runs');
  const write = (path, text) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    return path;
  };
  const agent = join(home, '.pi', 'agent');

  write(join(agent, 'bin', 'pi'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(agent, 'bin', 'pi'), 0o755);
  write(join(agent, 'install', 'current-version'), '1.6.1\n');
  write(join(agent, 'models.json'), JSON.stringify({
    providers: { ollama: { api: 'openai-completions', apiKey: 'SECRET-key', baseUrl: 'http://127.0.0.1:11434/v1', models: [{ id: NAME, contextWindow: 262144, reasoning: true }] } },
  }));
  write(join(agent, 'settings.json'), JSON.stringify({ compaction: { enabled: true, reserveTokens: 16000 }, httpProxy: 'SECRET-proxy' }));

  const pack = join(agent, 'npm', 'node_modules', '@x', 'powers');
  write(join(pack, 'package.json'), '{"name":"@x/powers","version":"2.0.0"}');
  const extension = write(join(pack, 'ext', 'index.ts'), 'export default () => {};\n');
  const helper = write(join(pack, 'lib', 'helper.ts'), 'export const a = 1;\n');
  const loose = write(join(agent, 'extensions', 'loose.ts'), 'export default () => {};\n');
  const skill = write(join(agent, 'skills', 'tdd', 'SKILL.md'), '---\nname: tdd\ndescription: Use when testing\n---\n\n# Body\n');
  write(join(agent, 'skills', 'tdd', 'extra.md'), 'more\n');

  write(join(home, '.config', 'pi-here', 'config.json'), JSON.stringify({
    presets: presets ?? {
      p: {
        extensions: { mode: 'only', load: [extension, loose] },
        skills: { mode: 'only', load: [dirname(skill)] },
        extraArgs: ['--append-system-prompt', `Notas de ${USER} en ${home}/notas y ${HOST}.`, '--some-api-key', 'SECRET-flag', '--other-token=SECRET-eq'],
      },
    },
  }));

  const suite = join(root, 'data', 'suites', 'codegolf-js');
  for (const [id, rhino] of [['02', '1.7R4'], ['25', '1.7.7']]) {
    write(join(suite, 'tasks', id, 'task.json'), JSON.stringify({
      id, name: `T${id}`, statement: 's', inputs: [{ name: 'n', type: 'number', description: 'd' }],
      output: { type: 'number', description: 'd' }, rhino, bestSize: 10,
    }));
    write(join(suite, 'tasks', id, 'tests.jsonl'), '{"input":[1],"output":1}\n');
  }
  write(join(suite, 'published', '02__x.js'), 'function g(){}');
  const suiteHash = hashSuite(suite);
  write(join(suite, 'suite.json'), JSON.stringify({ id: 'codegolf-js', hash: suiteHash, importedAt: '2026-01-01T00:00:00.000Z' }));
  mkdirSync(join(root, 'data', 'rhino'), { recursive: true });
  for (const version of Object.keys(RHINO)) copyFileSync(join(JARS, jarName(version)), join(root, 'data', 'rhino', jarName(version)));

  const model = { others: [], version: '0.40.19', digest: DIGEST, parameters: 'top_p    1\nnum_ctx   65536\ntemperature   0.8', contextLength: 65536 };
  const calls = [];
  const ollama = {
    ollamaVersion: async () => { calls.push(['version']); return model.version; },
    showModel: async (name) => { calls.push(['show', name]); return { parameters: model.parameters, quantization: 'Q8_0' }; },
    warm: async (name) => { calls.push(['warm', name]); return { contextLength: model.contextLength, digest: model.digest }; },
    otherModels: async () => model.others,
  };
  const parsed = parseExperiment({
    name: 'x', suites: [{ id: 'codegolf-js', tasks: ['02', '25'] }], reps: 1, timeLimitSec: 60,
    fixed: { model: MODEL, thinking: 'medium' }, variable: 'preset', values: ['bare', 'p'], reference: 'bare',
    ...experiment,
  });
  const run = (overrides = {}, commands) => preflight(parsed, {
    root, env: {}, home, cwd: home, runsRoot, baseUrl: 'http://127.0.0.1:1',
    run: fakeRun(commands, calls), sleep: async () => {}, ollama, fetchJars: async () => {},
    identity: { user: USER, host: HOST }, ...overrides,
  });
  return { base, home, root, runsRoot, agent, write, run, model, calls, ollama, suite, suiteHash, paths: { extension, helper, loose, skill } };
}

const refuses = (promise, ...patterns) => assert.rejects(promise, (error) => {
  assert.ok(error instanceof BenchBreakdown, `${error.name}: ${error.message}`);
  assert.equal(error.fatal, true, error.message);
  for (const pattern of patterns) assert.match(error.message, pattern);
  return true;
});

const warmed = (b) => b.calls.some(([name]) => name === 'warm');

// ---- the fingerprint ----

test('the fingerprint ignores the order of keys, not of lists', () => {
  const one = fingerprint({ a: 1, b: { c: 2, d: [{ e: 1, f: 2 }] } });
  assert.match(one, /^[0-9a-f]{64}$/);
  assert.equal(fingerprint({ b: { d: [{ f: 2, e: 1 }], c: 2 }, a: 1 }), one);
  assert.notEqual(fingerprint({ a: 1, b: { c: 3, d: [{ e: 1, f: 2 }] } }), one);
  assert.notEqual(fingerprint({ l: [1, 2] }), fingerprint({ l: [2, 1] }));
});

test('returns the arms, the tasks, the effective context and a manifest', async (t) => {
  const b = box(t);
  const result = await b.run();
  assert.deepEqual(Object.keys(result).sort(), ['arms', 'contextWindow', 'fingerprint', 'manifest', 'tasks']);
  assert.deepEqual(result.arms.map((arm) => arm.id), ['bare', 'p']);
  assert.equal(result.tasks['codegolf-js']['25'].rhino, '1.7.7');
  assert.equal(result.tasks['codegolf-js']['02'].tests.length, 1);
  assert.equal(result.contextWindow, 65536);
  assert.equal(result.fingerprint, fingerprint(result.manifest));

  const { manifest } = result;
  assert.equal(manifest.pi.version, '1.6.1');
  assert.equal(manifest.ollama.version, '0.40.19');
  assert.equal(manifest.bench.commit, 'c'.repeat(40));
  assert.equal(manifest.bench.dirty, false);
  assert.match(manifest.bench.source, /^[0-9a-f]{64}$/);
  assert.deepEqual(manifest.suites, [{ id: 'codegolf-js', hash: b.suiteHash }]);
  assert.equal(manifest.prompt.version, 1);
  assert.match(manifest.grader.harness, /^[0-9a-f]{64}$/);
  assert.equal(manifest.grader.java, 'java version "1.8.0_1"');
  assert.ok(manifest.grader.rhino['1.7.7'].argv.includes('-opt'));
  assert.equal(manifest.grader.rhino['1.7R4'].sha256, RHINO['1.7R4'].sha256);
  assert.equal(manifest.model.name, MODEL);
  assert.equal(manifest.model.digest, DIGEST);
  assert.equal(manifest.model.quantization, 'Q8_0');
  assert.deepEqual(manifest.model.parameters, ['num_ctx 65536', 'temperature 0.8', 'top_p 1']);
  assert.equal(manifest.model.contextLength, 65536);
  assert.deepEqual(manifest.model.maxOutputTokens, { value: 16384, source: 'valor por defecto de pi' });
  assert.deepEqual(manifest.model.piEntry, { id: NAME, reasoning: true });
  assert.deepEqual(manifest.model.piProvider, { api: 'openai-completions' });
  assert.deepEqual(manifest.piSettings, { compaction: { enabled: true, reserveTokens: 16000 }, enableInstallTelemetry: false });
  assert.deepEqual(manifest.machine, { chip: 'Apple M1 Test', memoryBytes: 68719476736, macOS: '26.6 (25G1)' });
  assert.equal(manifest.experiment.reps, 1);
  assert.deepEqual(manifest.experiment.suites, [{ id: 'codegolf-js', tasks: ['02', '25'] }]);
  const [bare, p] = manifest.arms;
  assert.deepEqual([bare.id, bare.extensions, bare.skills], ['bare', [], []]);
  assert.ok(p.piArgs.includes('~/.pi/agent/extensions/loose.ts'), p.piArgs.join(' '));
  assert.deepEqual(p.extensions.map((entry) => [entry.path, entry.package, entry.version]), [
    ['~/.pi/agent/npm/node_modules/@x/powers/ext/index.ts', '@x/powers', '2.0.0'],
    ['~/.pi/agent/extensions/loose.ts', undefined, undefined],
  ]);
  assert.deepEqual(p.skills.map((entry) => [entry.name, entry.path]), [['tdd', '~/.pi/agent/skills/tdd']]);
  assert.match(p.skills[0].hash, /^[0-9a-f]{64}$/);

  assert.equal(readdirSync(b.runsRoot).length, 0, 'las ejecuciones de ensayo se borran');
});

test('an output limit in models.json is the one recorded', async (t) => {
  const b = box(t);
  const path = join(b.agent, 'models.json');
  const models = JSON.parse(readFileSync(path, 'utf8'));
  models.providers.ollama.models[0].maxTokens = 4096;
  writeFileSync(path, JSON.stringify(models));
  assert.deepEqual((await b.run()).manifest.model.maxOutputTokens, { value: 4096, source: 'models.json' });
});

test('two preflights of an unchanged machine give the same fingerprint, whatever order Ollama lists the parameters', async (t) => {
  const b = box(t);
  const first = await b.run();
  b.model.parameters = 'temperature   0.8\ntop_p    1\nnum_ctx   65536';
  b.write(join(b.agent, 'skills', 'tdd', '.DS_Store'), 'finder');
  b.write(join(b.root, 'data', 'suites', 'codegolf-js', 'suite.json'),
    JSON.stringify({ id: 'codegolf-js', hash: b.suiteHash, importedAt: '2027-01-01T00:00:00.000Z' }));
  b.write(join(b.suite, 'published', '02__y.js'), 'otra solución publicada');
  const second = await b.run({ runsRoot: join(b.base, 'other-runs') }, { ps: () => ({ stdout: RUNNER_PS(60001) }) });
  assert.deepEqual(second.manifest, first.manifest);
  assert.equal(second.fingerprint, first.fingerprint);
});

test('the fingerprint changes with one byte of a skill or extension, the versions or the model', async (t) => {
  const b = box(t);
  const seen = [(await b.run()).fingerprint];
  const changed = async (what, change) => {
    change();
    const { fingerprint: now } = await b.run();
    assert.ok(!seen.includes(now), `el hash no cambió con ${what}`);
    seen.push(now);
  };
  const append = (path) => writeFileSync(path, `${readFileSync(path, 'utf8')}.`);
  await changed('SKILL.md', () => append(b.paths.skill));
  await changed('otro archivo de la skill', () => append(join(dirname(b.paths.skill), 'extra.md')));
  await changed('un módulo del paquete de la extensión', () => append(b.paths.helper));
  await changed('una extensión suelta', () => append(b.paths.loose));
  await changed('pi', () => writeFileSync(join(b.agent, 'install', 'current-version'), '1.6.2\n'));
  await changed('Ollama', () => { b.model.version = '0.40.20'; });
  await changed('el digest del modelo', () => { b.model.digest = 'b'.repeat(64); });
  await changed('los parámetros del Modelfile', () => { b.model.parameters = 'temperature 0.7'; });
  await changed('el contexto efectivo', () => { b.model.contextLength = 32768; });
});

test('the manifest holds no home path, user name, host name or secret', async (t) => {
  const b = box(t);
  const text = JSON.stringify((await b.run()).manifest);
  for (const private_ of [b.base, b.home, USER, HOST, 'equipo-de', 'SECRET', '/private/', '/var/folders']) {
    assert.ok(!text.includes(private_), `el manifiesto contiene ${private_}: ${text}`);
  }
  assert.match(text, /Notas de <usuario> en ~\/notas y <equipo>\./);
  assert.match(text, /--some-api-key","<oculto>/);
  assert.match(text, /--other-token=<oculto>/);
  assert.match(text, /reserveTokens":16000/);
});

// ---- refusals, all before the model is loaded ----

test('a missing task fails before the model is loaded', async (t) => {
  const b = box(t, { experiment: { suites: [{ id: 'codegolf-js', tasks: ['02', '99'] }] } });
  await refuses(b.run(), /tarea 99/);
  assert.ok(!warmed(b));
});

test('a suite that is not imported or not known is refused', async (t) => {
  const b = box(t);
  rmSync(join(b.root, 'data', 'suites'), { recursive: true });
  await refuses(b.run(), /no está importada/);
  const other = box(t, { experiment: { suites: [{ id: '../x', tasks: ['02'] }] } });
  await refuses(other.run(), /Suite desconocida/);
});

test('without Ollama or without the model the message says so', async (t) => {
  const down = box(t);
  down.ollama.ollamaVersion = async () => { throw new BenchBreakdown('Ollama no responde en http://x: ECONNREFUSED'); };
  await refuses(down.run(), /Ollama no responde/);
  assert.ok(!warmed(down));

  const missing = box(t);
  missing.ollama.showModel = async () => { throw new BenchBreakdown('Ollama respondió 404 a /api/show: not found'); };
  await refuses(missing.run(), /qwen3\.8-pi-adapted:q8_0/, /no está disponible/, /404/);
  assert.ok(!warmed(missing));
});

test('a model that Ollama shows with another digest than the loaded one is refused', async (t) => {
  const b = box(t);
  b.ollama.showModel = async () => ({ digest: 'd'.repeat(64), parameters: '', quantization: 'Q8_0' });
  await refuses(b.run(), /digest/);
});

test('another model loaded in Ollama is refused and named, before the model is loaded or right after', async (t) => {
  const b = box(t);
  b.model.others = ['otro:latest'];
  await refuses(b.run(), /otro modelo/, /`ollama stop otro:latest`/);
  assert.ok(!warmed(b));

  // One that appears while ours loads: its runner flags would be merged into the manifest.
  const late = box(t);
  late.ollama.warm = async () => ({ contextLength: 65536, digest: DIGEST, others: ['tarde:q4'] });
  await refuses(late.run(), /`ollama stop tarde:q4`/);
});

test('another pi session is refused and named', async (t) => {
  const b = box(t);
  await refuses(b.run({}, { pgrep: (args) => { assert.deepEqual(args, ['-x', 'pi']); return { status: 0, stdout: '123\n456\n' }; } }),
    /otra sesión de `pi`/, /123, 456/);
  assert.ok(!warmed(b));
  await refuses(b.run({}, { pgrep: () => ({ status: 3, stderr: 'boom' }) }), /pgrep/);
});

test('a sandbox-exec that does not work is refused', async (t) => {
  const b = box(t);
  await refuses(b.run({}, { 'sandbox-exec': () => ({ status: 71, stderr: 'sandbox_apply: Operation not permitted' }) }), /sandbox-exec/);
  assert.ok(!warmed(b));
});

test('a missing Rhino jar is refused', async (t) => {
  const b = box(t);
  rmSync(join(b.root, 'data', 'rhino', jarName('1.7.7')));
  await refuses(b.run(), /Rhino 1\.7\.7/);
  assert.ok(!warmed(b));
});

test('a resource outside the pi folders is refused', async (t) => {
  const b = box(t);
  const outside = b.write(join(b.home, 'mine', 'ext.ts'), 'export default () => {};\n');
  b.write(join(b.home, '.config', 'pi-here', 'config.json'),
    JSON.stringify({ presets: { p: { extensions: { mode: 'only', load: [outside] }, skills: { mode: 'only', load: [] } } } }));
  await refuses(b.run(), /no está dentro de ~\/\.pi\/agent/);
  assert.ok(!warmed(b));
  assert.ok(!existsSync(b.runsRoot) || readdirSync(b.runsRoot).length === 0);
});

// ---- Songe ----

const songeInstalled = (b) => b.write(join(b.home, '.local', 'bin', 'songe'), '#!/bin/sh\n');
const songeSays = (now) => ({ songe: (args) => { assert.deepEqual(args, ['status']); return { stdout: `now     ${now}\nnext    x\n` }; } });

test('with Songe installed, learning must be paused', async (t) => {
  const b = box(t);
  songeInstalled(b);
  await b.run({}, songeSays('Paused · Turn Learning on to continue'));
  assert.ok(b.calls.some(([name]) => name === 'songe'));
  b.calls.length = 0;
  for (const now of ['Training qwen · step 1/2', 'Pausing · Saving progress', 'Waiting for memory · retries']) {
    await refuses(b.run({}, songeSays(now)), /songe pause/, new RegExp(now.split(' ')[0]));
  }
  await refuses(b.run({}, { songe: () => ({ stdout: 'next    x\n' }) }), /songe pause/);
  await refuses(b.run({}, { songe: () => ({ status: 1, stderr: 'broken' }) }), /songe status/);
  assert.ok(!warmed(b));
});

test('the Songe command is found in PATH too; a launchd job without a command is refused', async (t) => {
  const b = box(t);
  const bin = join(b.base, 'tools');
  b.write(join(bin, 'songe'), '#!/bin/sh\n');
  await refuses(b.run({ env: { PATH: bin } }, songeSays('Training x')), /songe pause/);

  const noCommand = box(t);
  await refuses(noCommand.run({}, { launchctl: (args) => { assert.deepEqual(args, ['list', 'ai.souslabs.songe']); return { status: 0 }; } }),
    /ai\.souslabs\.songe/);
});

test('without Songe nothing of it is run', async (t) => {
  const b = box(t);
  await b.run({}, { songe: () => assert.fail('no está instalado') });
});

// ---- the GPU ----

const gpu = (values) => {
  let call = 0;
  return { ioreg: (args) => {
    assert.deepEqual(args, ['-r', '-d', '1', '-c', 'IOAccelerator']);
    const value = values[call++ % values.length];
    return { stdout: `"Device Utilization %"=${value}\n"Device Utilization %"=0` };
  } };
};

test('a spike of the GPU passes; a busy GPU is refused before the model is loaded', async (t) => {
  const spike = box(t);
  await spike.run({}, gpu([2, 99, 3, 99, 4]));
  const names = spike.calls.map(([name]) => name);
  assert.equal(names.filter((name) => name === 'ioreg').length, 5);
  assert.ok(names.lastIndexOf('ioreg') < names.indexOf('warm'));

  const busy = box(t);
  await refuses(busy.run({}, gpu([97, 1, 96, 98, 2])), /GPU está ocupada/, /96 %/, /Songe/);
  assert.ok(!warmed(busy));

  const unknown = box(t);
  await refuses(unknown.run({}, { ioreg: () => ({ stdout: 'nothing' }) }), /GPU/);
});

test('the GPU samples are spread in time', async (t) => {
  const b = box(t);
  const waits = [];
  await b.run({ sleep: async (ms) => waits.push(ms) });
  assert.deepEqual(waits, [1000, 1000, 1000, 1000]);
});

// ---- the bench's identity ----

// A copy of the bench's code folders, to change one byte of it.
function codeCopy(b) {
  const code = join(b.base, 'code');
  for (const name of ['src', 'bin']) cpSync(join(PROJECT, name), join(code, name), { recursive: true });
  copyFileSync(join(PROJECT, 'package-lock.json'), join(code, 'package-lock.json'));
  return code;
}
const gitSays = (commit, dirty) => ({
  git: (args) => ({ status: 0, stdout: args.includes('rev-parse') ? `${commit}\n` : dirty ? ' M src/x.mjs\n' : '' }),
});

test('the bench is identified by the content of its code, not by its commit', async (t) => {
  const b = box(t);
  const codeRoot = codeCopy(b);
  const first = await b.run({ codeRoot }, gitSays('c'.repeat(40), false));
  const otherCommit = await b.run({ codeRoot }, gitSays('d'.repeat(40), true));
  assert.equal(otherCommit.manifest.bench.commit, 'd'.repeat(40));
  assert.equal(otherCommit.manifest.bench.dirty, true);
  assert.equal(otherCommit.fingerprint, first.fingerprint);

  for (const path of [join(codeRoot, 'src', 'driver.mjs'), join(codeRoot, 'bin', 'pi-here-bench.mjs'), join(codeRoot, 'package-lock.json')]) {
    const before = (await b.run({ codeRoot })).fingerprint;
    writeFileSync(path, `${readFileSync(path, 'utf8')} `);
    assert.notEqual((await b.run({ codeRoot })).fingerprint, before, `el hash no cambió con ${basename(path)}`);
  }
  const before = (await b.run({ codeRoot })).fingerprint;
  mkdirSync(join(codeRoot, 'docs'));
  writeFileSync(join(codeRoot, 'docs', 'notes.md'), 'x');
  writeFileSync(join(codeRoot, 'package.json'), '{}');
  assert.equal((await b.run({ codeRoot })).fingerprint, before);
});

// ---- rehearsal ----

test('a rehearsal skips the checks of other users of the machine and says so in the manifest', async (t) => {
  const b = box(t);
  songeInstalled(b);
  const busy = {
    pgrep: () => ({ status: 0, stdout: '123\n' }),
    ioreg: () => assert.fail('no se mide la GPU en un ensayo'),
    songe: () => assert.fail('no se consulta Songe en un ensayo'),
  };
  const real = await box(t).run();
  const rehearsal = await b.run({ rehearsal: true, baseUrl: 'http://127.0.0.1:5' }, busy);
  assert.deepEqual(rehearsal.manifest.rehearsal, {
    upstream: 'Ollama falso en 127.0.0.1', skipped: ['otras sesiones de pi', 'Songe', 'GPU'],
  });
  assert.equal(real.manifest.rehearsal, undefined);
  assert.notEqual(rehearsal.fingerprint, real.fingerprint);
  // The port is not recorded: a resume runs against a new one.
  assert.equal((await b.run({ rehearsal: true, baseUrl: 'http://127.0.0.1:6' }, busy)).fingerprint, rehearsal.fingerprint);
});

test('a rehearsal is refused against port 11434 or another machine', async (t) => {
  const b = box(t);
  for (const baseUrl of [undefined, 'http://127.0.0.1:11434', 'http://localhost:11434', 'http://192.168.1.2:5', 'http://example.com:5']) {
    await refuses(b.run({ rehearsal: true, baseUrl }), /ensayo/);
  }
  assert.ok(!warmed(b));
});

// ---- fix round ----

test('the suite hash is recomputed: a changed task or test is refused, a published solution is not counted', async (t) => {
  const b = box(t);
  writeFileSync(join(b.suite, 'published', '02__x.js'), 'cambiada');
  await b.run();
  for (const file of [join(b.suite, 'tasks', '02', 'tests.jsonl'), join(b.suite, 'tasks', '25', 'task.json')]) {
    const original = readFileSync(file, 'utf8');
    writeFileSync(file, `${original} `);
    await refuses(b.run(), /hash/, /codegolf-js/);
    writeFileSync(file, original);
  }
  b.write(join(b.suite, 'tasks', '02', '.DS_Store'), 'finder');
  await b.run();
  b.write(join(b.suite, 'tasks', '02', 'extra.txt'), 'x');
  await refuses(b.run(), /hash/);
});

test('the manifest records the model runner settings, without model, port, host or paths, and the Node version', async (t) => {
  const b = box(t);
  const { manifest } = await b.run();
  assert.deepEqual(manifest.ollama.server, ['--batch-size 512', '--ctx-size 65536', '--flash-attn', '--keep 4', '--n-gpu-layers 999', '--parallel 1', '--threads 8']);
  assert.deepEqual(manifest.node, { version: process.version });
  assert.ok(!JSON.stringify(manifest).includes('/.ollama/'));
});

test('without a model runner under the Ollama server the preflight refuses; a rehearsal records none', async (t) => {
  const b = box(t);
  const alone = { ps: () => ({ stdout: '  500     1 /Applications/Ollama.app/Contents/Resources/ollama serve\n' }) };
  await refuses(b.run({}, alone), /proceso del modelo/);
  const rehearsal = await b.run({ rehearsal: true, baseUrl: 'http://127.0.0.1:5' }, alone);
  assert.equal(rehearsal.manifest.ollama.server, null);
});

test('runner flags are kept by allowlist, with simple values only: unknown flags never reach the manifest', async (t) => {
  const b = box(t);
  const ps = () => ({ stdout: '  500     1 /Applications/Ollama.app/Contents/Resources/ollama serve\n'
    + '  600   500 /Applications/Ollama.app/Contents/Resources/llama-server --model /m --api-key abc123 --ctx-size 65536 '
    + '-ngl 999 --cache-type-k q8_0 --chat-template chatml --jinja --rope-scaling yarn --secret-thing x '
    + '--threads a=b --mlock --alias zutano-model --port 5\n' });
  const { manifest } = await b.run({}, { ps });
  assert.deepEqual(manifest.ollama.server, ['--cache-type-k q8_0', '--chat-template chatml', '--ctx-size 65536', '--jinja', '--mlock', '--rope-scaling yarn', '-ngl 999']);
  // The fake preset elsewhere has its own `--some-api-key`: only the server settings here.
  const text = JSON.stringify(manifest.ollama);
  assert.ok(!JSON.stringify(manifest).includes('abc123'));
  for (const secret of ['abc123', 'api-key', 'secret-thing', 'a=b', 'alias']) assert.ok(!text.includes(secret), secret);
});

test('a commercial model asks nothing of Ollama or the GPU, and its key is not recorded', async (t) => {
  const b = box(t, { experiment: { fixed: { model: 'anthropic/claude-haiku-5-5', thinking: 'medium' } } });
  const asked = [];
  const out = await b.run({ env: { ANTHROPIC_API_KEY: 'SECRET-anthropic' }, verify: async (model, key) => asked.push([model.id, key]) });
  assert.deepEqual(asked, [['claude-haiku-5-5', 'SECRET-anthropic']]);
  assert.deepEqual(b.calls.filter(([name]) => ['version', 'show', 'warm'].includes(name)), []);
  assert.equal(out.contextWindow, 262144);
  assert.equal(out.manifest.ollama, undefined);
  assert.deepEqual(out.manifest.api, { provider: 'anthropic' });
  assert.equal(out.manifest.model.digest, 'claude-haiku-5-5');
  assert.equal(out.manifest.model.maxOutputTokens.value, 16384);
  assert.ok(!JSON.stringify(out.manifest).includes('SECRET'));
});
