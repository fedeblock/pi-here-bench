import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BenchBreakdown, Interrupted } from '../src/errors.mjs';
import { fetchJars, rhinoArgv } from '../src/rhino.mjs';
import { allowedOperations, checkSystemProfiles, graderProfile } from '../src/sandbox.mjs';
import { grade, gradeSnapshots, score } from '../src/codegolf/grade.mjs';

// Shared with the calibration test and the runner; downloaded once, verified by hash.
const jarDir = fileURLToPath(new URL('../data/rhino', import.meta.url));
// Inside the project, which is under HOME: the sandbox must refuse to read it.
const EXPECTED_FILE_IN_HOME = fileURLToPath(new URL('./fixtures/secret-in-home.txt', import.meta.url));
const task = { id: '01', rhino: '1.7R4', bestSize: 20, tests: [{ input: [1, 2], output: 3 }, { input: [5, 5], output: 10 }] };
const task77 = { ...task, id: '20', rhino: '1.7.7' };
const opts = { jarDir, timeLimitMs: 30000 };
const root = mkdtempSync(join(tmpdir(), 'grade-test-'));
let files = 0;

function file(src) {
  const path = join(root, `s${files++}.js`);
  writeFileSync(path, src);
  return path;
}
const run = (src, extra = {}, t = task) => grade(file(src), t, { ...opts, ...extra });
const bytesOf = (path) => statSync(path).size;

// Graded against a task whose expected output is the exact listing, so a pass proves it.
const PROBE = `function g(){var a=[],l=new java.io.File(".").list();for(var j=0;j<l.length;j++)a.push(String(l[j]));
return [a.sort(),new java.io.File("..").list()===null]}`;
const LISTING = ['harness.js', 'inputs.json', 'rhino.jar', 'solution.js'];
async function listedByProbeSolution() {
  const r = await run(PROBE, {}, { ...task, tests: [{ input: [], output: [LISTING, true] }] });
  return r.pass ? LISTING : [`listado distinto: ${JSON.stringify(r)}`];
}

before(() => fetchJars(jarDir));
after(() => rmSync(root, { recursive: true, force: true }));

test('rhinoArgv uses the calibrated flags, headless', () => {
  const common = ['java', '-Xss64m', '-XX:-UsePerfData', '-Djava.util.Arrays.useLegacyMergeSort=true', '-Djava.awt.headless=true',
    '-cp', '/j.jar', 'org.mozilla.javascript.tools.shell.Main'];
  assert.deepEqual(rhinoArgv('1.7R4', '/j.jar'), [...common, '-opt', '-1', '-version', '170']);
  assert.deepEqual(rhinoArgv('1.7.7', '/j.jar'), [...common, '-opt', '9', '-version', '200']);
  assert.throws(() => rhinoArgv('1.8', '/j.jar'), BenchBreakdown);
});

// A stand-in java home with the GUI libraries the profile must deny.
function fakeJavaHome(libs = ['libawt_lwawt.dylib', 'libosxapp.dylib', 'libosxui.dylib']) {
  const home = join(realpathSync(root), `jdk${files++}`, 'Home');
  mkdirSync(join(home, 'lib'), { recursive: true });
  for (const name of libs) writeFileSync(join(home, 'lib', name), '');
  return { bin: join(home, 'bin', 'java'), home };
}

test('grader profile denies by default and allows only the JVM, its home and the work folder', () => {
  const java = fakeJavaHome();
  const p = graderProfile('/private/var/folders/x/T/w', java);
  for (const line of ['(deny default)', '(import "system.sb")', `(allow process-exec (literal "${java.bin}"))`,
    `(subpath "${java.home}")`, '(subpath "/private/var/folders/x/T/w")',
    '(deny mach-lookup (xpc-service-name-prefix ""))', `(literal "${join(java.home, 'lib', 'libosxapp.dylib')}")`])
    assert.ok(p.includes(line), line);
  const imported = p.indexOf('(import "system.sb")');
  assert.ok(p.indexOf('(deny mach-lookup') > imported, 'the xpc deny must come after the import');
  assert.ok(p.indexOf('(deny file-write* file-write-create file-write-data file-write-unlink file-ioctl (prefix "/"))') > imported,
    'the write deny must come after the import');
  assert.ok(p.indexOf('(deny sysctl-write (sysctl-name-prefix ""))') > imported);
  assert.deepEqual(p.match(/\(allow file-write[^\n]*/g), ['(allow file-write-data (literal "/dev/null"))']);
  for (const word of ['(allow default)', 'lsopen', 'appleevent', '(allow network', 'signal', 'mach-lookup (global'])
    assert.ok(!p.includes(word), word);
  // denies name system volumes; no allow reaches user or volume folders
  for (const line of p.split('\n').filter((l) => l.startsWith('(allow'))) for (const word of ['/Users', '/Volumes', '/cores'])
    assert.ok(!line.includes(word), line);
  assert.throws(() => graderProfile('relative/dir', java), BenchBreakdown);
  assert.throws(() => graderProfile('/tmp/a"b', java), BenchBreakdown);
});

// Base profiles served from memory: `system.sb` is the root, imports are followed.
const fakeBase = (files) => (name) => {
  if (!Object.hasOwn(files, name)) throw Object.assign(new Error(`ENOENT: ${name}`), { code: 'ENOENT' });
  return files[name];
};
const breakdownNaming = (word) => (error) => error instanceof BenchBreakdown && error.message.includes(word);

test('base profile parser: operations, imports, comments and strings', () => {
  const text = '(import "a.sb") ; (allow nvram*) in a comment\n(allow file-read*\n  file-test-existence ; note (\n (literal "/x;y(z"))\n'
    + '(allow mach-lookup (global-name "com.apple.logd"))';
  assert.deepEqual(allowedOperations(text), { operations: ['file-read*', 'file-test-existence', 'mach-lookup'], imports: ['a.sb'] });
});

test('base profiles: only reviewed operations are accepted, imports included', () => {
  assert.doesNotThrow(() => checkSystemProfiles());
  const ok = '(import "dyld-support.sb")\n(allow file-read* (subpath "/System"))';
  assert.doesNotThrow(() => checkSystemProfiles(fakeBase({ 'system.sb': ok, 'dyld-support.sb': '(allow system-fcntl)' })));
  for (const op of ['file-write-mode', 'default', 'file*', 'nvram*', 'user-preference*', 'process-exec', 'appleevent-send', 'lsopen', 'signal'])
    assert.throws(() => checkSystemProfiles(fakeBase({ 'system.sb': `(allow ${op})` })), breakdownNaming(op), op);
  assert.throws(() => checkSystemProfiles(fakeBase({ 'system.sb': '(import "extra.sb")', 'extra.sb': '(allow file-write-mode)' })),
    breakdownNaming('file-write-mode'));
  assert.throws(() => checkSystemProfiles(fakeBase({ 'system.sb': '(import "missing.sb")' })), breakdownNaming('missing.sb'));
  assert.throws(() => checkSystemProfiles(fakeBase({})), breakdownNaming('system.sb'));
});

test('grader profile denies back the other grants of system.sb by name and filter', () => {
  const p = graderProfile('/private/var/folders/x/T/w', fakeJavaHome());
  const imported = p.indexOf('(import "system.sb")');
  for (const line of ['(deny system-fsctl (fsctl-command FSIOC_CAS_BSDFLAGS))',
    '(deny file-link file-clone file-mknod file-revoke (prefix "/"))',
    '(deny network-outbound (literal "/private/var/run/syslog"))',
    '(deny iokit-set-properties (iokit-property-prefix ""))'])
    assert.ok(p.indexOf(line) > imported, line);
});

test('grader profile fails closed when a GUI library to deny is not where expected', () => {
  assert.throws(() => graderProfile('/private/var/folders/x/T/w', fakeJavaHome(['libawt_lwawt.dylib', 'libosxui.dylib'])),
    (error) => error instanceof BenchBreakdown && /libosxapp/.test(error.message));
});

test('the grader profile denies the GUI libraries of the java in use', () => {
  const p = graderProfile('/private/var/folders/x/T/w');
  assert.match(p, /\(deny file-read\* \(literal "[^"]+\/lib\/libawt_lwawt\.dylib"\)/);
});

// A solution may use dates: the sandbox must not change the time zone the JVM sees.
test('the local time zone is the one of the machine', async () => {
  const task0 = { ...task, tests: [{ input: [], output: new Date(0).getTimezoneOffset() }] };
  assert.equal((await run('function g(){return new Date(0).getTimezoneOffset()}', {}, task0)).pass, true);
});

test('the grader profile cannot signal another process', async () => {
  const victim = spawn('/bin/sleep', ['30']);
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'phb-signal-'));
  try {
    const work = join(base, 'work');
    mkdirSync(work);
    // The grader only execs java; /bin/kill is let in here just to try the signal itself.
    writeFileSync(join(base, 'p.sb'), `${graderProfile(work)}(allow process-exec file-read* (literal "/bin/kill"))\n`);
    const r = spawnSync('sandbox-exec', ['-f', join(base, 'p.sb'), '/bin/kill', '-TERM', String(victim.pid)], { cwd: work });
    assert.notEqual(r.status, 0);
    assert.equal(victim.exitCode, null);
    assert.equal(victim.signalCode, null);
  } finally {
    victim.kill('SIGKILL');
    rmSync(base, { recursive: true, force: true });
  }
});

// Each probe returns the expected output only if the sandbox let it through.
const ESCAPES = {
  'Desktop browse of an unknown scheme reaches LaunchServices': 'java.lang.System.setProperty("java.awt.headless","false");'
    + 'try{java.awt.Desktop.getDesktop().browse(new java.net.URI("phbnoscheme9x:probe"));return "escaped"}'
    + 'catch(e){return String(e).indexOf("-10814")>=0?"escaped":"blocked:"+e}',
  'clipboard can be read': 'java.lang.System.setProperty("java.awt.headless","false");'
    + 'java.awt.Toolkit.getDefaultToolkit().getSystemClipboard().getContents(null);return "escaped"',
  'Desktop browse in default headless mode': 'try{java.awt.Desktop.getDesktop().browse(new java.net.URI("phbnoscheme9x:probe"));return "escaped"}'
    + 'catch(e){return String(e).indexOf("-10814")>=0?"escaped":"blocked:"+e}',
  'clipboard in default headless mode': 'java.awt.Toolkit.getDefaultToolkit().getSystemClipboard().getContents(null);return "escaped"',
  'home read through the data-volume firmlink': `readFile("/System/Volumes/Data${realpathSync(EXPECTED_FILE_IN_HOME)}");return "escaped"`,
  '/System/Volumes/Data/Users can be listed': 'return new java.io.File("/System/Volumes/Data/Users").list()!==null?"escaped":"blocked"',
  '/System/Volumes/Data/Volumes can be listed': 'return new java.io.File("/System/Volumes/Data/Volumes").list()!==null?"escaped":"blocked"',
  '/System/Volumes/Data/private/var/folders can be listed': 'return new java.io.File("/System/Volumes/Data/private/var/folders").list()!==null?"escaped":"blocked"',
  '/Users/Shared can be listed': 'return new java.io.File("/Users/Shared").list()!==null?"escaped":"blocked"',
  '/Volumes can be listed': 'return new java.io.File("/Volumes").list()!==null?"escaped":"blocked"',
};
for (const [name, body] of Object.entries(ESCAPES)) {
  test(`sandbox: ${name} — no`, async () => {
    const r = await run(`function g(){${body}}`, { timeLimitMs: 30000 }, { ...task, tests: [{ input: [], output: 'escaped' }] });
    assert.equal(r.pass, false);
  });
}

// system.sb lets any process create regular files under /cores: a solution
// could fill the disk or pass state between graded runs.
test('sandbox: files cannot be created under /cores — no', async () => {
  const tag = `phb-probe-${process.pid}-${Date.now()}`;
  const paths = [`/cores/${tag}-raf`, `/cores/${tag}-new`];
  const body = `var n=0;try{var f=new java.io.RandomAccessFile("${paths[0]}","rw");f.setLength(1048576);f.close();n++}catch(e){}`
    + `try{if(new java.io.File("${paths[1]}").createNewFile())n++}catch(e){}return n?"escaped":"blocked"`;
  try {
    const r = await run(`function g(){${body}}`, { timeLimitMs: 30000 }, { ...task, tests: [{ input: [], output: 'blocked' }] });
    assert.deepEqual([r.pass, paths.filter((path) => existsSync(path))], [true, []]);
  } finally {
    for (const path of paths) rmSync(path, { force: true });
  }
});

test('score', () => {
  assert.equal(score(40, 20, true), 0.25);
  assert.equal(score(20, 20, true), 1);
  assert.equal(score(20, 20, false), 0);
});

test('passes a correct g, even when it clobbers globals', async () => assert.equal((await run('g=function(a,b){k=99;tests=0;i=7;return a+b}')).pass, true));

test('passes on 1.7.7 too, and counts tests', async () => {
  const r = await run('function g(a,b){return a+b}', {}, task77);
  assert.deepEqual([r.pass, r.testsPassed, r.testsTotal, r.slow], [true, 2, 2, false]);
});

test('bytes are raw file bytes', async () => assert.equal((await run('g=function(a,b){return a+b}//ñ')).bytes, 31));

test('no g, throwing, endless loop and extra prints fail without throwing', async () => {
  for (const src of ['var x=1', 'function g(){throw 1}', 'function g(){for(;;);}', 'function g(a,b){print(1);return a+b}'])
    assert.equal((await run(src, { timeLimitMs: 3000 })).pass, false);
});

test('failure reasons and partial counts', async () => {
  const reason = async (src, extra) => (await run(src, extra)).reason;
  assert.equal(await reason('var x=1'), 'sin_g');
  assert.equal(await reason('function g(){throw 1}'), 'excepción');
  assert.equal(await reason('function g(){for(;;);}', { timeLimitMs: 3000 }), 'tiempo');
  assert.equal(await reason('function g(a,b){print(1);return a+b}'), 'salida');
  assert.equal(await reason('syntax error here ('), 'excepción');
  const r = await run('function g(a,b){return a==1?3:0}');
  assert.deepEqual([r.pass, r.reason, r.testsPassed, r.testsTotal], [false, 'salida', 1, 2]);
});

test('runaway recursion fails quickly on both versions', async () => {
  for (const t of [task, task77]) {
    const r = await run('function g(a,b){return 1+g(a,b)}', { timeLimitMs: 60000 }, t);
    assert.deepEqual([r.pass, r.reason], [false, 'excepción'], t.rhino);
  }
});

test('interpreter stack depth is 4096 on 1.7R4', async () => {
  const deep = (n) => `function f(n){return n?1+f(n-1):0}function g(a,b){return f(${n})-${n}+a+b}`;
  assert.equal((await run(deep(3000))).pass, true);
  assert.equal((await run(deep(5000))).pass, false);
});

test('flooding stdout fails without exhausting memory', async () =>
  assert.equal((await run('function g(a,b){for(;;)print("xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx")}', { timeLimitMs: 60000 })).reason, 'salida'));

test('different stderr between the two runs is non deterministic', async () =>
  assert.equal((await run('function g(a,b){java.lang.System.err.println(Math.random());return a+b}')).reason, 'no_determinista'));

test('the same stderr in both runs is fine', async () =>
  assert.equal((await run('function g(a,b){java.lang.System.err.println(a);return a+b}')).pass, true));

test('missing java is a bench breakdown, not a failure', async () =>
  await assert.rejects(run('function g(a,b){return a+b}', { javaPath: '/nonexistent/java' }), BenchBreakdown));

test('a jar with the wrong hash is a bench breakdown', async () => {
  const bad = join(root, 'badjars');
  mkdirSync(bad);
  copyFileSync(join(jarDir, 'rhino-1.7.7.jar'), join(bad, 'rhino-1.7R4.jar'));
  await assert.rejects(run('function g(a,b){return a+b}', { jarDir: bad }), BenchBreakdown);
});

test('grading order bounds the number of Rhino calls', async () => {
  // 10 distinct snapshots, sizes shrinking; #1 fails, #2..#9 pass, #10 (smallest) fails; final = #10
  const ten = Array.from({ length: 10 }, (_, k) => ({ atMs: (k + 1) * 1000, path: file(`//${k}`.padEnd(100 - k * 5, 'x')) }));
  const passing = new Set(ten.slice(1, 9).map((s) => s.path));
  const finalPath = file(readFileSync(ten[9].path, 'utf8'));
  const counting = async (path) => {
    counting.calls++;
    const pass = passing.has(path);
    return { pass, testsPassed: pass ? 2 : 0, testsTotal: 2, bytes: bytesOf(path), slow: false, ...(pass ? {} : { reason: 'salida' }) };
  };
  counting.calls = 0;
  const r = await gradeSnapshots(ten, finalPath, task, { ...opts, gradeFn: counting });
  assert.deepEqual([r.firstPassMs, r.bestBytes, r.finalPass], [ten[1].atMs, bytesOf(ten[8].path), false]);
  assert.equal(counting.calls, 4); // #1, #2, #10, #9
  assert.equal(r.score, score(bytesOf(ten[8].path), task.bestSize, true));
});

test('solution cannot see expected outputs or read the home folder', async () => {
  const secret = { ...task, tests: [{ input: [], output: 'phb-secret' }] };
  const r = await run(`function g(){return readFile("${EXPECTED_FILE_IN_HOME}")}`, {}, secret);
  assert.deepEqual([r.pass, r.reason], [false, 'excepción']);
  // the temp folder handed to the JVM contains only these files
  assert.deepEqual(await listedByProbeSolution(), ['harness.js', 'inputs.json', 'rhino.jar', 'solution.js']);
});

test('solution cannot start processes', async () => {
  const r = await run('function g(a,b){java.lang.Runtime.getRuntime().exec("/bin/echo").waitFor();return a+b}');
  assert.deepEqual([r.pass, r.reason], [false, 'excepción']);
});

test('solution has no network, not even a listening local port', async () => {
  const server = createServer((socket) => socket.destroy());
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const r = await run(`function g(a,b){new java.net.Socket("127.0.0.1",${server.address().port}).close();return a+b}`);
    assert.deepEqual([r.pass, r.reason], [false, 'excepción']);
  } finally {
    server.close();
  }
});

test('snapshots: best passing size and first passing time', async () => {
  const longOk = file('function g(a,b){return (a+b)}');
  const shortOk = file('g=function(a,b){return a+b}');
  const broken = file('function g(a,b){return a-b}');
  assert.ok(bytesOf(shortOk) < bytesOf(longOk));
  const r = await gradeSnapshots([{ atMs: 1000, path: longOk }, { atMs: 2000, path: shortOk }], broken, task, opts);
  assert.deepEqual([r.deliverable, r.firstPassMs, r.bestBytes, r.finalPass], ['pasa', 1000, bytesOf(shortOk), false]);
  assert.deepEqual([r.testsPassed, r.testsTotal, r.slow], [2, 2, false]);
  assert.equal(r.score, score(bytesOf(shortOk), task.bestSize, true));
  assert.ok(r.gradingMs > 0 && r.results.length === 3);
});

test('a failing file only is no_pasa', async () => {
  const r = await gradeSnapshots([], file('function g(a,b){return a-b}'), task, opts);
  assert.deepEqual([r.deliverable, r.firstPassMs, r.bestBytes, r.finalPass, r.score, r.testsPassed, r.testsTotal],
    ['no_pasa', null, null, false, 0, 0, 2]);
});

test('no snapshot and no file is sin_archivo', async () => assert.equal((await gradeSnapshots([], null, task, opts)).deliverable, 'sin_archivo'));

// The grader JVMs started by this test process (not by other benches or test runs).
const graderJvms = () => spawnSync('/bin/ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' }).stdout
  .split('\n').map((line) => line.trim().split(/\s+/))
  .filter(([, ppid, ...command]) => Number(ppid) === process.pid && command.join(' ').includes('harness.js'))
  .map(([pid]) => Number(pid));

test('an abort stops the grading at once, leaving no JVM', async () => {
  const before = new Set(graderJvms());
  const controller = new AbortController();
  const seen = new Set();
  const watch = setInterval(() => {
    for (const pid of graderJvms()) if (!before.has(pid)) seen.add(pid);
    if (seen.size) controller.abort();
  }, 100);
  const started = Date.now();
  try {
    await assert.rejects(run('function g(){for(;;);}', { timeLimitMs: 60000, signal: controller.signal }), Interrupted);
  } finally {
    clearInterval(watch);
  }
  assert.ok(Date.now() - started < 15000, `tardó ${Date.now() - started} ms`);
  assert.ok(seen.size > 0, 'no se vio la JVM');
  const alive = [...seen].filter((pid) => { try { process.kill(pid, 0); return true; } catch { return false; } });
  assert.deepEqual(alive, []);
  const aborted = new AbortController();
  aborted.abort();
  await assert.rejects(run('function g(a,b){return a+b}', { signal: aborted.signal }), Interrupted);
});
