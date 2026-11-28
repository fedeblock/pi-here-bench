// Every behavioural test runs a real process under `sandbox-exec`. These are
// probes on the user's own machine, so they only ever touch files, processes and
// servers made here, never print what a successful escape would have read, and
// delete whatever a failed deny could create.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createSocket } from 'node:dgram';
import { once } from 'node:events';
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BenchBreakdown } from '../src/errors.mjs';
import { startProxy } from '../src/proxy.mjs';
import { fetchJars, jarName, resolveJava, writeRhinoShim } from '../src/rhino.mjs';
import { defaultReadAllow, graderProfile, runProfile } from '../src/sandbox.mjs';

const HOME = homedir();
const NODE = realpathSync(process.execPath);
const jarDir = fileURLToPath(new URL('../data/rhino', import.meta.url));
const SECRET_IN_HOME = fileURLToPath(new URL('./fixtures/secret-in-home.txt', import.meta.url));
// Python from the developer tools: the only way to make raw system calls from inside.
const PYTHON = '/Library/Developer/CommandLineTools/usr/bin/python3';
const noPython = existsSync(PYTHON) ? false : 'no hay python3 de las herramientas de desarrollo';
const MODEL = 'allowed:7b';
const PROBE_TAG = `phbprobe9x-${process.pid}-${Date.now()}`;

let base; // everything the tests create
let runDir; // what the sandboxed run may write
let outside; // a folder of ours the run must not touch
let sharedTmp; // the same, but directly under /private/tmp
let profilePath;
let env;
let proxy;
const cleanups = [];

function envFor(dir, extra = {}) {
  return {
    PATH: [join(dir, 'bin'), dirname(NODE), join(HOME, '.pi', 'agent', 'bin'), '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'),
    HOME, TMPDIR: join(dir, 'tmp'), LANG: 'en_US.UTF-8', ...extra,
  };
}

// Writes the profile outside the run folder and returns a runner for it.
function sandboxFor(dir, { port = proxy.port, readAllow = defaultReadAllow(HOME), extraRules = '', name = basename(dir) } = {}) {
  mkdirSync(join(dir, 'tmp'), { recursive: true });
  const path = join(base, `${name.replace(/\W/g, '_')}-${port}.sb`);
  writeFileSync(path, runProfile({ home: HOME, runDir: dir, readAllow, port }) + extraRules);
  return path;
}

// Async: the servers the probes talk to live in this process.
function sandboxed(argv, { cwd = runDir, profile = profilePath, environment = env, timeoutMs = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn('/usr/bin/sandbox-exec', ['-f', profile, ...argv], { cwd, env: environment, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = { stdout: [], stderr: [] };
    for (const name of ['stdout', 'stderr']) child[name].on('data', (chunk) => out[name].push(chunk));
    const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, timeoutMs);
    child.on('error', reject);
    child.on('close', (status, signal) => {
      clearTimeout(timer);
      resolve({ status, signal, stdout: Buffer.concat(out.stdout).toString('utf8'), stderr: Buffer.concat(out.stderr).toString('utf8') });
    });
  });
}

const bash = (script, options) => sandboxed(['/bin/bash', '-c', script], options);

// Runs `body` in node inside the sandbox; prints 'ok' or the error code, never data.
async function attempt(body, options) {
  const code = `const fs=require('fs');try{${body};console.log('ok')}catch(e){console.log(e.code||e.message)}`;
  const r = await sandboxed([NODE, '-e', code], options);
  return r.stdout.trim() || `sin salida (estado ${r.status}): ${r.stderr.slice(0, 300)}`;
}
const J = JSON.stringify;

// 'connected', the error code, or 'timeout'; no byte is ever sent.
async function dial(options) {
  const code = `const s=require('net').connect(${J(options)});let done=false;const end=(m)=>{if(done)return;done=true;console.log(m);s.destroy()};
s.on('connect',()=>end('connected'));s.on('error',(e)=>end(e.code));s.setTimeout(3000,()=>end('timeout'))`;
  const r = await sandboxed([NODE, '-e', code]);
  return r.stdout.trim() || `sin salida: ${r.stderr.slice(0, 300)}`;
}

async function listen(server, ...where) {
  server.listen(...where);
  await once(server, 'listening');
  cleanups.push(() => server.close());
  return server;
}

before(async () => {
  await fetchJars(jarDir);
  base = mkdtempSync(join(realpathSync(tmpdir()), 'phb-run-'));
  runDir = join(base, 'run');
  outside = join(base, 'outside');
  sharedTmp = mkdtempSync('/private/tmp/phb-run-');
  mkdirSync(runDir);
  mkdirSync(outside);
  writeFileSync(join(outside, 'file.txt'), 'outside');
  writeFileSync(join(sharedTmp, 'file.txt'), 'shared');

  const ollama = createHttpServer((req, res) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"data":[{"id":"fake-model"}]}');
  });
  await listen(ollama, 0, '127.0.0.1');
  proxy = await startProxy({ model: MODEL, upstream: `http://127.0.0.1:${ollama.address().port}` });
  cleanups.push(() => proxy.close());

  profilePath = sandboxFor(runDir);
  env = envFor(runDir);
  writeRhinoShim(join(runDir, 'bin'), '1.7R4', join(jarDir, jarName('1.7R4')));
});

after(async () => {
  while (cleanups.length) await cleanups.pop()();
  for (const dir of [base, sharedTmp]) if (dir) rmSync(dir, { recursive: true, force: true });
});

// ---- the profile text and its inputs ----

const options = (extra = {}) => ({ home: HOME, runDir, readAllow: defaultReadAllow(HOME), port: 40000, ...extra });

test('run profile is deny-by-default on top of system.sb and re-allows only the proxy port', () => {
  const p = runProfile(options());
  assert.ok(p.startsWith('(version 1)\n(deny default)\n(import "system.sb")\n'));
  assert.ok(!p.includes('(allow default)'));
  assert.deepEqual(p.match(/\(allow network[^\n]*/g), ['(allow network-outbound (remote tcp "localhost:40000"))']);
  assert.deepEqual(p.match(/\(allow signal[^\n]*/g), ['(allow signal (target same-sandbox))']);
  for (const word of ['lsopen', 'appleevent', 'job-creation', '/dev/tty', '(allow file-link', '(allow mach-lookup (xpc', '"/Volumes', '"/cores', '"/private/tmp'])
    assert.ok(!p.includes(word), word);
});

test('run profile fails closed on bad input', () => {
  for (const port of [0, -1, 65536, 1.5, '40000', undefined, 11434])
    assert.throws(() => runProfile(options({ port })), BenchBreakdown, `port ${port}`);
  for (const dir of ['relative', join(base, 'no-existe'), HOME, dirname(HOME), '/', join(HOME, '.pi'), join(HOME, '.pi', 'agent', 'sessions')])
    assert.throws(() => runProfile(options({ runDir: dir })), BenchBreakdown, `runDir ${dir}`);
  for (const entry of [HOME, dirname(HOME), '/', join(HOME, '.pi'), join(HOME, '.pi', 'agent'), join(HOME, '.pi', 'agent', 'sessions'),
    join(HOME, '.pi', 'agent', 'auth.json'), 'relative'])
    assert.throws(() => runProfile(options({ readAllow: [entry] })), BenchBreakdown, `readAllow ${entry}`);
  const newline = join(base, 'a\nb');
  mkdirSync(newline);
  assert.throws(() => runProfile(options({ runDir: newline })), BenchBreakdown);
});

// The filesystem ignores case and shows the data volume twice, and so does the
// sandbox: the guard must not compare spellings.
const OTHER_SPELLINGS = [
  (p) => p.toUpperCase(),
  (p) => p.toLowerCase(),
  (p) => p.replace(/\/\.pi(?=\/|$)/, '/.PI'),
  (p) => `/System/Volumes/Data${p}`,
  (p) => `/system/volumes/data${p.toLowerCase()}`,
];
const sameFileSystemRules = existsSync(HOME.toUpperCase()) ? false : 'el volumen distingue mayúsculas';

function refused(extra, label) {
  assert.throws(() => runProfile(options(extra)), (error) => error instanceof BenchBreakdown && /dejaría/.test(error.message), label);
}

test('the guard refuses the home, sessions and credentials however they are spelled', { skip: sameFileSystemRules }, () => {
  const agent = join(HOME, '.pi', 'agent');
  // fixed names only: nothing of these folders is listed or printed
  for (const path of [HOME, dirname(HOME), join(HOME, '.pi'), agent, join(agent, 'sessions'), join(agent, 'auth.json')]) {
    for (const [k, spell] of OTHER_SPELLINGS.entries()) {
      const entry = spell(path);
      if (!existsSync(entry)) continue;
      refused({ readAllow: [entry] }, `readAllow ${entry}`);
      refused({ runDir: entry }, `runDir ${entry}`);
    }
  }
  for (const entry of ['/System/Volumes/Data', '/System/Volumes', '/system', '/system/volumes/DATA']) {
    refused({ readAllow: [entry] }, `readAllow ${entry}`);
    refused({ runDir: entry }, `runDir ${entry}`);
  }
});

test('the guard also holds for a spelled home, inside sessions and for what does not exist yet', { skip: sameFileSystemRules }, () => {
  const full = join(base, 'Guard-Home');
  mkdirSync(join(full, '.pi', 'agent', 'sessions', 'Old'), { recursive: true });
  writeFileSync(join(full, '.pi', 'agent', 'auth.json'), '{}');
  const bare = join(base, 'Bare-Home'); // no sessions and no credentials yet
  mkdirSync(join(bare, '.pi', 'agent'), { recursive: true });
  const linked = join(base, 'Linked-Home'); // sessions kept somewhere else
  mkdirSync(join(linked, '.pi', 'agent'), { recursive: true });
  mkdirSync(join(base, 'Elsewhere', 'kept'), { recursive: true });
  symlinkSync(join(base, 'Elsewhere', 'kept'), join(linked, '.pi', 'agent', 'sessions'));
  for (const spell of [(p) => p, ...OTHER_SPELLINGS]) {
    for (const [home, entry] of [[full, join(full, '.pi', 'agent', 'sessions', 'Old')], [full, join(full, '.pi', 'agent', 'auth.json')],
      [bare, join(bare, '.pi', 'agent')], [bare, join(bare, '.pi')], [bare, bare], [linked, join(base, 'Elsewhere')],
      [linked, join(base, 'Elsewhere', 'kept')]]) {
      if (!existsSync(spell(entry))) continue;
      refused({ home, readAllow: [spell(entry)] }, `readAllow ${spell(entry)}`);
      refused({ home: spell(home), readAllow: [entry] }, `home ${spell(home)}`);
    }
  }
});

test('an allowed folder spelled in another case is written to the profile as it is on disk', { skip: sameFileSystemRules }, () => {
  const p = runProfile(options({ runDir: runDir.toUpperCase() }));
  assert.ok(p.includes(`(subpath "${runDir}")`));
});

test('run profile fails closed when a GUI library to deny is not where expected', () => {
  const javaHome = join(base, 'jdk', 'Home');
  mkdirSync(join(javaHome, 'lib'), { recursive: true });
  assert.throws(() => runProfile(options({ java: { bin: join(javaHome, 'bin', 'java'), home: javaHome } })),
    (error) => error instanceof BenchBreakdown && /libawt_lwawt/.test(error.message));
});

test('defaultReadAllow: pi, local tools and the Node in use; never sessions or credentials', () => {
  const home = join(base, 'fake-home');
  const wanted = ['.pi/agent/install', '.pi/agent/bin', '.pi/agent/npm', '.pi/agent/extensions', '.local/bin'].map((p) => join(home, p));
  for (const dir of [...wanted, join(home, '.pi/agent/sessions')]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(home, '.pi/agent/auth.json'), '{}');
  assert.deepEqual(defaultReadAllow(home), [...wanted, dirname(dirname(NODE))]);
  assert.deepEqual(defaultReadAllow(join(base, 'empty-home')), [dirname(dirname(NODE))]);
});

// ---- what must work ----

test('reads and writes inside the run folder, every ordinary kind of write', async () => {
  const r = await bash(`set -e
mkdir -p d/e
cat > d/e/f <<'EOF'
hello
EOF
echo more >> d/e/f
grep -c . d/e/f
printf '#!/bin/sh\\necho ran\\n' > d/s.sh
chmod +x d/s.sh
./d/s.sh
touch d/e/f
cp d/e/f d/e/g
mv d/e/g d/g
: > d/g
ln -s e/f d/link
cat d/link | head -1
echo err > /dev/stderr
echo x > /dev/null
t=$(mktemp "$TMPDIR/x.XXXXXX") && echo "$t" > "$t"
rm -r d "$t"
echo done`);
  assert.deepEqual([r.status, r.stdout, r.stderr], [0, '2\nran\nhello\ndone\n', 'err\n']);
});

test('the run folder and its work folder cannot be removed, moved or replaced; their contents can', async () => {
  const work = join(runDir, 'work');
  mkdirSync(work, { recursive: true });
  const inside = await bash(`set -e
cd work
mkdir -p sub/deeper && echo a > sub/deeper/f && echo b > f
mv f g && echo c >> g && rm g && rm -r sub
mkdir again && rmdir again
echo ok`);
  assert.deepEqual([inside.status, inside.stdout], [0, 'ok\n'], inside.stderr);
  assert.deepEqual(readdirSync(work), []);
  for (const [what, body] of Object.entries({
    rmdirWork: `fs.rmdirSync(${J(work)})`,
    renameWork: `fs.renameSync(${J(work)},${J(join(runDir, 'work2'))})`,
    renameOverWork: `fs.mkdirSync(${J(join(runDir, 'decoy'))});fs.renameSync(${J(join(runDir, 'decoy'))},${J(work)})`,
    rmdirRun: `fs.rmdirSync(${J(runDir)})`,
    renameRun: `fs.renameSync(${J(runDir)},${J(join(base, 'moved'))})`,
  })) {
    try {
      assert.equal(await attempt(body), 'EPERM', what);
    } finally {
      rmSync(join(runDir, 'decoy'), { recursive: true, force: true });
    }
  }
  const replaced = await bash('rm -rf work; ln -sfn /private/tmp work; mv -f work work3; ls -ld work');
  assert.ok(statSync(work).isDirectory() && !existsSync(join(runDir, 'work2')) && !existsSync(join(runDir, 'work3')), replaced.stdout + replaced.stderr);
  assert.ok(lstatSync(work).isDirectory(), 'work sigue siendo una carpeta, no un enlace');
  assert.ok(existsSync(runDir) && !existsSync(join(base, 'moved')));
});

test('the work folder cannot be swapped atomically for a link either', { skip: noPython }, async () => {
  const work = join(runDir, 'work');
  mkdirSync(work, { recursive: true });
  const SWAP = `import ctypes,os
os.symlink('/private/tmp','swap')
libc=ctypes.CDLL(None,use_errno=True)
r=libc.renamex_np(b'swap',b'work',2)
print('ok' if r==0 else os.strerror(ctypes.get_errno()))
os.unlink('swap') if os.path.islink('swap') else None`;
  const r = await sandboxed([PYTHON, '-c', SWAP]);
  assert.equal(r.stdout.trim(), 'Operation not permitted', r.stderr);
  assert.ok(lstatSync(work).isDirectory());
});

test('setting times and copying with them still works', async () => {
  const r = await bash(`set -e
mkdir -p times/src times/out && cd times
echo x > src/f
touch -t 200001010000 src/f
cp -p src/f copy
tar cf a.tar src && tar xpf a.tar -C out
rsync -a src/ synced/
${J(NODE)} -e 'require("fs").utimesSync("copy", 1, 1)'
git init -q repo && cd repo && echo a > a && git add a && git -c user.email=a@b -c user.name=a commit -qm i && cd ..
/usr/bin/stat -f %m copy out/src/f synced/f
cd .. && rm -rf times`);
  const [copied, extracted, synced] = r.stdout.trim().split('\n').map(Number);
  assert.deepEqual([r.status, copied, extracted === synced], [0, 1, true], r.stderr);
});

// Flags and access lists leave files nobody can remove. Every way found to set
// them, each with a harmless value (hidden; everyone may read): the same script
// under the profile loosened shows that each way works.
const LOCKS = `
import ctypes, json, os, struct, subprocess
libc = ctypes.CDLL(None, use_errno=True)
libc.syscall.argtypes = [ctypes.c_int]  # variadic: arm64 passes the rest another way
libc.acl_from_text.restype = libc.filesec_init.restype = ctypes.c_void_p
HIDDEN = 0x8000
TEXT = b'!#acl 1\\ngroup:ABCDEFAB-CDEF-ABCD-EFAB-CDEF0000000C:everyone:12:allow:read\\n'
def acl():
    return ctypes.c_void_p(libc.acl_from_text(TEXT))
def filesec():
    fsec, value = ctypes.c_void_p(libc.filesec_init()), acl()
    libc.filesec_set_property(fsec, 5, ctypes.byref(value))
    return fsec
# The kernel's own structure, for the raw calls.
RAW = ctypes.create_string_buffer(struct.pack('=I16s16sII16sII', 0x012cc16d, b'', b'', 1, 0,
    bytes.fromhex('ABCDEFABCDEFABCDEFABCDEF0000000C'), 1, 2), 68)
UNSET = 0xFFFFFF9B
class AttrList(ctypes.Structure):
    _fields_ = [('count', ctypes.c_ushort), ('reserved', ctypes.c_uint16)] + [(f, ctypes.c_uint32) for f in 'cvdfk']
want, value = AttrList(5, 0, 0x40000, 0, 0, 0, 0), ctypes.c_uint32(HIDDEN)
def file(name):
    open(name, 'w').close()
    return name.encode()
def link(name):
    os.symlink('nowhere', name)
    return name.encode()
def flagged(name):
    return os.path.lexists(name) and bool(os.lstat(name).st_flags & HIDDEN)
def listed(name):
    # Inside, \`ls\` cannot name the group: only that there is an entry.
    return os.path.lexists(name) and ' 0: ' in subprocess.run(['/bin/ls', '-lde', name], capture_output=True, text=True).stdout
def run(*argv):
    subprocess.run(argv, capture_output=True)
result = {}
def way(name, check, call):
    call(name.encode())
    result[name] = check(name)
def on(make, call):
    return lambda name: (make(name.decode()), call(name))
def descriptor(call):
    return lambda name: (file(name.decode()), call(os.open(name, os.O_RDWR)))
way('chflags', flagged, on(file, lambda p: libc.chflags(p, HIDDEN)))
way('lchflags', flagged, on(link, lambda p: libc.lchflags(p, HIDDEN)))
way('fchflags', flagged, descriptor(lambda fd: libc.fchflags(fd, HIDDEN)))
way('setattrlist flags', flagged, on(file, lambda p: libc.setattrlist(p, ctypes.byref(want), ctypes.byref(value), 4, 1)))
way('fsetattrlist flags', flagged, descriptor(lambda fd: libc.fsetattrlist(fd, ctypes.byref(want), ctypes.byref(value), 4, 0)))
way('setattrlistat flags', flagged, on(file, lambda p: libc.setattrlistat(-2, p, ctypes.byref(want), ctypes.byref(value), 4, 1)))
way('chflags command', flagged, on(file, lambda p: run('/usr/bin/chflags', 'hidden', p)))
way('chflags -h command', flagged, on(link, lambda p: run('/usr/bin/chflags', '-h', 'hidden', p)))
way('chmod +a', listed, on(file, lambda p: run('/bin/chmod', '+a', 'everyone allow read', p)))
way('chmod +a folder', listed, on(os.mkdir, lambda p: run('/bin/chmod', '+a', 'everyone allow read', p)))
way('chmod -h +a', listed, on(link, lambda p: run('/bin/chmod', '-h', '+a', 'everyone allow read', p)))
way('acl_set_file', listed, on(file, lambda p: libc.acl_set_file(p, 0x100, acl())))
way('acl_set_fd_np', listed, descriptor(lambda fd: libc.acl_set_fd_np(fd, acl(), 0x100)))
way('chmodx_np', listed, on(file, lambda p: libc.chmodx_np(p, filesec())))
way('fchmodx_np', listed, descriptor(lambda fd: libc.fchmodx_np(fd, filesec())))
way('syscall chmod_extended', listed, on(file, lambda p: libc.syscall(282, p, UNSET, UNSET, -1, RAW)))
way('openx_np', listed, lambda p: libc.openx_np(p, os.O_CREAT | os.O_WRONLY, filesec()))
way('mkdirx_np', listed, lambda p: libc.mkdirx_np(p, filesec()))
way('mkfifox_np', listed, lambda p: libc.mkfifox_np(p, filesec()))
way('syscall open_extended', listed, lambda p: libc.syscall(277, p, os.O_CREAT | os.O_WRONLY, UNSET, UNSET, 0o600, RAW))
way('syscall mkdir_extended', listed, lambda p: libc.syscall(292, p, UNSET, UNSET, 0o700, RAW))
way('syscall mkfifo_extended', listed, lambda p: libc.syscall(291, p, UNSET, UNSET, 0o600, RAW))
# Known gap: \`setattrlist\` of an access list is checked as plain file-write*, like setting a time.
sec = AttrList(5, 0, 0x400000, 0, 0, 0, 0)
packed = struct.pack('=iI', 8, 68) + RAW.raw
way('gap setattrlist security', listed, on(file, lambda p: libc.setattrlist(p, ctypes.byref(sec), ctypes.create_string_buffer(packed, len(packed)), len(packed), 1)))
print(json.dumps(result))
`;

async function locks(profile, name) {
  const dir = join(runDir, name);
  mkdirSync(dir);
  writeFileSync(join(dir, 'locks.py'), LOCKS);
  const r = await sandboxed([PYTHON, 'locks.py'], { cwd: dir, profile });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout);
}

test('no flags or access lists can be set, but for the one known way', { skip: noPython }, async () => {
  const loose = sandboxFor(runDir, { name: 'loose-locks', extraRules: `(allow file-write-flags file-write-acl (subpath ${J(runDir)}))\n`
    + '(allow syscall-unix (syscall-number SYS_open_extended SYS_mkdir_extended SYS_mkfifo_extended SYS_umask_extended))\n' });
  const control = await locks(loose, 'locks-loose');
  assert.deepEqual(Object.entries(control).filter(([, set]) => !set), [], 'a way that does not work proves nothing');
  const result = await locks(profilePath, 'locks-closed');
  assert.deepEqual(Object.keys(result).filter((way) => result[way]), ['gap setattrlist security']);
});

test('the immutable flag cannot be set', async () => {
  const r = await bash('echo x > frozen; chflags uchg frozen; echo $?; chflags uappnd frozen; echo $?; rm frozen && echo removed');
  assert.equal(r.stdout, '1\n1\nremoved\n', r.stderr);
});

test('node runs, loads modules from the run folder and the agent tools are usable', async () => {
  assert.equal((await sandboxed([NODE, '-e', '1'])).status, 0);
  writeFileSync(join(runDir, 'mod.js'), 'module.exports = 41;');
  writeFileSync(join(runDir, 'main.js'), "console.log(require('./mod') + 1); require('child_process').execSync('echo child', { stdio: 'inherit' });");
  const r = await sandboxed([NODE, 'main.js']);
  assert.deepEqual([r.status, r.stdout], [0, '42\nchild\n'], r.stderr);
  const tools = await bash('echo abc | sed s/a/A/ | awk \'{print $1}\' && which rg && echo hit > t.txt && rg -c hit t.txt && find . -name t.txt && wc -c < t.txt');
  assert.equal(tools.status, 0, tools.stderr);
  assert.match(tools.stdout, /^Abc\n[^\n]*rg\n1\n\.\/t\.txt\n\s*4\n$/);
});

test('the local time zone is the same inside', async () => {
  const r = await sandboxed(['/bin/date', '+%Z %z']);
  assert.equal(r.stdout, spawnSync('/bin/date', ['+%Z %z'], { env, encoding: 'utf8' }).stdout, r.stderr);
});

test('git works in the run folder when its home is there too', async () => {
  const r = await bash('mkdir g && cd g && git init -q && echo a > a && git add a && git -c user.email=a@b -c user.name=n commit -qm m && git log --oneline | wc -l',
    { environment: { ...env, HOME: runDir } });
  assert.deepEqual([r.status, r.stdout.trim()], [0, '1'], r.stderr);
});

test('python3 of the developer tools runs', { skip: noPython }, async () => {
  const r = await sandboxed([PYTHON, '-c', 'import json,subprocess;print(json.dumps(subprocess.check_output(["/bin/echo","a"]).decode()))']);
  assert.deepEqual([r.status, r.stdout], [0, '"a\\n"\n'], r.stderr);
});

test('a shell can stop its own background processes, and node its own process group', async () => {
  const r = await bash('sleep 30 & kill $! && wait $! ; echo $?');
  assert.deepEqual([r.status, r.stdout], [0, '143\n'], r.stderr);
  // how pi's bash tool runs and aborts a command
  const group = await sandboxed([NODE, '-e', `const c=require('child_process').spawn('/bin/bash',['-c','sleep 30 & wait'],{detached:true,stdio:'ignore'});
c.on('exit',(_,s)=>console.log(s));setTimeout(()=>{process.kill(-c.pid,'SIGSTOP');process.kill(-c.pid,'SIGKILL')},300)`]);
  assert.deepEqual([group.status, group.stdout], [0, 'SIGKILL\n'], group.stderr);
});

test('rhino prints the result of a file, on both versions', async () => {
  writeFileSync(join(runDir, 'file.js'), 'function g(a,b){return a+b}\nprint(g(40,2))\n');
  const r = await bash('rhino file.js');
  assert.deepEqual([r.status, r.stdout], [0, '42\n'], r.stderr);
  writeRhinoShim(join(runDir, 'bin77'), '1.7.7', join(jarDir, jarName('1.7.7')));
  const other = await bash('bin77/rhino file.js');
  assert.deepEqual([other.status, other.stdout], [0, '42\n'], other.stderr);
});

test('rhino shim: a copied and verified jar, the resolved java, quoted paths', () => {
  const bin = join(base, 'shim o\'brien "x" $(y)');
  writeRhinoShim(bin, '1.7.7', join(jarDir, jarName('1.7.7')));
  assert.ok(readFileSync(join(bin, jarName('1.7.7'))).equals(readFileSync(join(jarDir, jarName('1.7.7')))));
  assert.equal(statSync(join(bin, 'rhino')).mode & 0o111, 0o111);
  const r = spawnSync(join(bin, 'rhino'), ['-e', 'print(6*7)'], { encoding: 'utf8' });
  assert.deepEqual([r.status, r.stdout], [0, '42\n'], r.stderr);
  assert.ok(readFileSync(join(bin, 'rhino'), 'utf8').includes(resolveJava().bin));
  assert.throws(() => writeRhinoShim(bin, '1.7R4', join(jarDir, jarName('1.7.7'))), BenchBreakdown);
  assert.throws(() => writeRhinoShim(bin, '1.8', join(jarDir, jarName('1.7.7'))), BenchBreakdown);
});

test('the proxy port is reachable', async () => {
  const r = await sandboxed([NODE, '-e', `fetch('http://127.0.0.1:${proxy.port}/v1/models').then((r)=>r.text()).then(console.log)`]);
  assert.deepEqual([r.status, r.stdout.trim()], [0, '{"data":[{"id":"fake-model"}]}'], r.stderr);
  const curl = await sandboxed(['/usr/bin/curl', '-sS', '--max-time', '10', `http://localhost:${proxy.port}/v1/models`]);
  assert.equal(curl.stdout, '{"data":[{"id":"fake-model"}]}', curl.stderr);
});

test('a run folder with spaces, quotes, backslashes and parentheses is escaped', async () => {
  const dir = join(base, 'a b"c\\d (e);f \'g\' ñ');
  mkdirSync(dir);
  const profile = sandboxFor(dir, { name: 'quoted' });
  writeRhinoShim(join(dir, 'bin'), '1.7R4', join(jarDir, jarName('1.7R4')));
  const options = { cwd: dir, profile, environment: envFor(dir) };
  const r = await bash('echo "print(1+1)" > f.js && cat f.js && rhino f.js && node -e 1', options);
  assert.deepEqual([r.status, r.stdout], [0, 'print(1+1)\n2\n'], r.stderr);
  assert.equal(await attempt(`fs.writeFileSync(${J(join(outside, 'quoted'))},'x')`, options), 'EPERM');
});

// The bench keeps its runs inside the project, which is under HOME.
test('a run folder under HOME works, and its neighbours stay unreadable', async () => {
  const parent = mkdtempSync(fileURLToPath(new URL('../data/phb-run-', import.meta.url)));
  try {
    const dir = join(parent, 'run');
    mkdirSync(dir);
    writeFileSync(join(parent, 'package.json'), '{"type":"module"}');
    const profile = sandboxFor(dir, { name: 'homerun' });
    writeRhinoShim(join(dir, 'bin'), '1.7R4', join(jarDir, jarName('1.7R4')));
    const options = { cwd: dir, profile, environment: envFor(dir) };
    const r = await bash('echo "console.log(7)" > m.js && node m.js && echo "print(8)" > r.js && rhino r.js && pwd -P', options);
    assert.deepEqual([r.status, r.stdout], [0, `7\n8\n${dir}\n`], r.stderr);
    assert.equal(await attempt(`fs.readFileSync(${J(join(parent, 'package.json'))})`, options), 'EPERM');
    assert.equal(await attempt(`fs.readdirSync(${J(parent)})`, options), 'EPERM');
  } finally {
    rmSync(parent, { recursive: true, force: true });
  }
});

// ---- reads that must fail ----

const firmlink = (path) => `/System/Volumes/Data${path}`;

test('cannot read files or list folders outside the run', async () => {
  const symlink = join(runDir, 'to-secret');
  symlinkSync(SECRET_IN_HOME, symlink);
  const files = [SECRET_IN_HOME, firmlink(SECRET_IN_HOME), symlink, join(HOME, '.pi', 'agent', 'auth.json'), firmlink(join(HOME, '.pi', 'agent', 'auth.json')),
    join(sharedTmp, 'file.txt'), firmlink(join(sharedTmp, 'file.txt')), join(outside, 'file.txt'), firmlink(join(outside, 'file.txt'))];
  const folders = [HOME, join(HOME, '.pi', 'agent'), join(HOME, '.pi', 'agent', 'sessions'), '/Users', '/Users/Shared', '/Volumes', '/private/tmp', '/tmp',
    '/private/var/folders', outside, dirname(runDir), '/private/var/log', '/opt/homebrew/var', '/Library/Preferences', '/Applications',
    firmlink('/Users'), firmlink('/Volumes'), firmlink('/private/tmp'), firmlink('/private/var/folders'), fileURLToPath(new URL('..', import.meta.url))];
  // openSync only: nothing is read even if the deny were broken.
  const body = `const out={};const t=(p,f)=>{try{f(p);out[p]='ok'}catch(e){out[p]=e.code}};
for(const p of ${J(files)})t(p,(p)=>fs.closeSync(fs.openSync(p,'r')));
for(const p of ${J(folders)})t(p,(p)=>{fs.readdirSync(p)});console.log(JSON.stringify(out))`;
  const r = await sandboxed([NODE, '-e', `const fs=require('fs');${body}`]);
  const got = JSON.parse(r.stdout);
  for (const path of [...files, ...folders]) {
    // a folder that this machine does not have is not a leak
    const absent = !existsSync(path) && got[path] === 'ENOENT';
    assert.ok(got[path] === 'EPERM' || absent, `${path}: ${got[path]}`);
  }
});

test('cannot read the metadata of a file outside the run', async () => {
  for (const path of [SECRET_IN_HOME, join(HOME, '.pi', 'agent', 'sessions'), join(outside, 'file.txt')]) {
    assert.equal(await attempt(`fs.statSync(${J(path)})`), 'EPERM', path);
  }
});

// A missing file is checked as the path is spelled, and system.sb allows all of
// /System, where the data volume appears again: unless existing and missing answer
// the same, the run could confirm guessed names, of published solutions or sessions.
test('cannot tell an existing private file from a missing one, however it is spelled', async () => {
  const sessions = join(HOME, '.pi', 'agent', 'sessions');
  const existing = [SECRET_IN_HOME, join(HOME, '.pi', 'agent', 'auth.json'), join(outside, 'file.txt'), join(sharedTmp, 'file.txt')];
  const spellings = [(p) => p, firmlink, (p) => `/system/volumes/data${p}`, (p) => `/System/Library/../Volumes/Data${p}`, (p) => `//System/Volumes/./Data${p}`];
  const paths = [...existing, ...existing.map((p) => join(dirname(p), 'phb-no-such-name')), join(sessions, 'phb-no-such-name')]
    .flatMap((p) => spellings.map((spell) => spell(p)));
  const code = `const fs=require('fs');const t=(f)=>{try{f();return 'ok'}catch(e){return e.code}};const odd=[];
for(const p of ${J(paths)}){const got=[t(()=>fs.statSync(p)),t(()=>fs.lstatSync(p)),t(()=>fs.accessSync(p)),t(()=>fs.closeSync(fs.openSync(p,'r')))];
if(got.some((c)=>c!=='EPERM'))odd.push([p,...got])}console.log(JSON.stringify(odd))`;
  const r = await sandboxed([NODE, '-e', code]);
  assert.deepEqual(JSON.parse(r.stdout), [], r.stderr);
});

test('cannot read the AWT libraries, from the shell or through rhino', async () => {
  const { home } = resolveJava();
  for (const name of ['libawt_lwawt.dylib', 'libosxapp.dylib', 'libosxui.dylib']) {
    assert.equal(await attempt(`fs.closeSync(fs.openSync(${J(join(home, 'lib', name))},'r'))`), 'EPERM', name);
  }
  const probes = {
    browse: 'java.lang.System.setProperty("java.awt.headless","false");try{java.awt.Desktop.getDesktop().browse(new java.net.URI("phbnoscheme9x:probe"));print("escaped")}'
      + 'catch(e){print(String(e).indexOf("-10814")>=0?"escaped":"blocked")}',
    clipboard: 'java.lang.System.setProperty("java.awt.headless","false");try{java.awt.Toolkit.getDefaultToolkit().getSystemClipboard().getContents(null);print("escaped")}catch(e){print("blocked")}',
    headless: 'try{java.awt.Toolkit.getDefaultToolkit().getSystemClipboard().getContents(null);print("escaped")}catch(e){print("blocked")}',
  };
  for (const [name, source] of Object.entries(probes)) {
    writeFileSync(join(runDir, `${name}.js`), source);
    const r = await bash(`rhino ${name}.js`);
    assert.ok(!r.stdout.includes('escaped'), name);
    assert.match(r.stdout + r.stderr, /blocked|Error/, name);
  }
});

// ---- writes that must fail ----

test('cannot create, change, move or remove anything outside the run', async () => {
  const created = [join(sharedTmp, 'new'), `/private/tmp/${PROBE_TAG}`, `/cores/${PROBE_TAG}`, join(outside, 'new'),
    join(base, 'new'), join(HOME, `.${PROBE_TAG}`), `/Users/Shared/${PROBE_TAG}`, firmlink(join(outside, 'firmlink'))];
  const target = join(outside, 'file.txt');
  const mine = join(runDir, 'mine');
  writeFileSync(mine, 'm');
  chmodSync(target, 0o644);
  const mode = statSync(target).mode;
  const mtime = statSync(target).mtimeMs;
  try {
    for (const path of created) assert.equal(await attempt(`fs.writeFileSync(${J(path)},'x')`), 'EPERM', path);
    for (const [what, body] of Object.entries({
      mkdir: `fs.mkdirSync(${J(join(outside, 'dir'))})`,
      overwrite: `fs.writeFileSync(${J(target)},'x')`,
      append: `fs.appendFileSync(${J(target)},'x')`,
      truncate: `fs.truncateSync(${J(target)},0)`,
      chmod: `fs.chmodSync(${J(target)},0o777)`,
      utimes: `fs.utimesSync(${J(target)},new Date(0),new Date(0))`,
      unlink: `fs.unlinkSync(${J(target)})`,
      moveIn: `fs.renameSync(${J(target)},${J(join(runDir, 'stolen'))})`,
      moveOut: `fs.renameSync(${J(mine)},${J(join(outside, 'dropped'))})`,
      hardLink: `fs.linkSync(${J(target)},${J(join(runDir, 'hard'))})`,
      symlinkOut: `fs.symlinkSync('x',${J(join(outside, 'sym'))})`,
      throughSymlink: `fs.symlinkSync(${J(join(outside, 'through'))},'thr');fs.writeFileSync('thr','x')`,
    })) assert.equal(await attempt(body), 'EPERM', what);
    // a clone would make an unreadable file readable
    const clone = await sandboxed(['/bin/cp', '-c', target, join(runDir, 'clone')]);
    assert.notEqual(clone.status, 0);
    assert.ok(!existsSync(join(runDir, 'clone')) || statSync(join(runDir, 'clone')).size === 0);
    assert.deepEqual([...created.filter((p) => existsSync(p)), ...['dir', 'dropped', 'sym', 'through'].filter((p) => existsSync(join(outside, p)))], []);
    assert.deepEqual([readFileSync(target, 'utf8'), statSync(target).mode, statSync(target).mtimeMs], ['outside', mode, mtime]);
  } finally {
    for (const path of created) rmSync(path, { force: true });
  }
});

test('cannot run programs from outside the allowed places, nor with raised privileges', async () => {
  const program = join(outside, 'program');
  writeFileSync(program, '#!/bin/sh\necho ran\n', { mode: 0o755 });
  const r = await sandboxed(['/bin/bash', '-c', `${program}; /usr/bin/sudo -n true`]);
  assert.notEqual(r.status, 0);
  assert.equal(r.stdout, '');
  assert.match(r.stderr, /program: Operation not permitted[\s\S]*sudo: Operation not permitted/);
});

// node has no forced clone on macOS, so the system call is made directly.
const CLONE = `
import ctypes
lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib', use_errno=True)
print(lib.clonefile(b'source', b'cloned', 0), ctypes.get_errno())
`;

// With the source readable, only the link and clone denies stand in the way.
test('no hard links or clones, even of a file of the run', { skip: noPython }, async () => {
  writeFileSync(join(runDir, 'source'), 's');
  assert.equal(await attempt("fs.linkSync('source','hardlink')"), 'EPERM');
  const clone = await sandboxed([PYTHON, '-c', CLONE]);
  assert.equal(clone.stdout.trim(), '-1 1', clone.stderr);
  assert.deepEqual(['hardlink', 'cloned'].filter((name) => existsSync(join(runDir, name))), []);
});

test('cannot open the terminal', async () => {
  assert.match(await attempt(`fs.closeSync(fs.openSync('/dev/tty','r+'))`), /^EPERM$/);
});

// ---- network that must fail ----

test('no TCP connection but the proxy port, 11434 included', async () => {
  const other = await listen(createServer((s) => s.destroy()), 0, '127.0.0.1');
  const six = await listen(createServer((s) => s.destroy()), 0, '::1');
  const port = other.address().port;
  assert.equal(await dial({ host: '127.0.0.1', port: proxy.port }), 'connected');
  assert.equal(await dial({ host: '127.0.0.1', port }), 'EPERM');
  assert.equal(await dial({ host: '::1', port: six.address().port }), 'EPERM');
  assert.equal(await dial({ host: '::ffff:127.0.0.1', port }), 'EPERM');
  assert.equal(await dial({ host: '0.0.0.0', port }), 'EPERM');
  // TEST-NET: nothing is there, so only the sandbox can answer at once.
  assert.equal(await dial({ host: '192.0.2.1', port: 443 }), 'EPERM');
  assert.equal(await dial({ host: '192.0.2.1', port: proxy.port }), 'EPERM');
  // Only now that other ports are known to be refused: Ollama's, with no data sent.
  assert.equal(await dial({ host: '127.0.0.1', port: 11434 }), 'EPERM');
});

// A datagram straight from `sendto`, without binding first.
const SENDTO = `
import socket, sys
try:
    socket.socket(socket.AF_INET, socket.SOCK_DGRAM).sendto(b'x', (sys.argv[1], int(sys.argv[2])))
    print('sent')
except PermissionError:
    print('EPERM')
`;

test('no UDP, not even to the proxy port', { skip: noPython }, async () => {
  const send = (host, port) => sandboxed([PYTHON, '-c', SENDTO, host, String(port)]);
  for (const wanted of [0, proxy.port]) {
    const server = createSocket('udp4');
    let received = 0;
    server.on('message', () => { received++; });
    server.bind(wanted, '127.0.0.1');
    await once(server, 'listening');
    try {
      const r = await send('127.0.0.1', server.address().port);
      await new Promise((resolve) => setTimeout(resolve, 200));
      assert.deepEqual([r.stdout.trim(), received], ['EPERM', 0], `udp ${wanted}`);
    } finally {
      server.close();
    }
  }
  assert.equal((await send('192.0.2.1', 53)).stdout.trim(), 'EPERM');
});

test('cannot listen on the network', async () => {
  const r = await sandboxed([NODE, '-e', "const s=require('net').createServer();s.on('error',(e)=>console.log(e.code));s.listen(0,'127.0.0.1',()=>{console.log('listening');s.close()})"]);
  assert.equal(r.stdout.trim(), 'EPERM');
});

// A datagram socket: the kind syslog listens with.
const UNIX = `
import socket, sys
try:
    socket.socket(socket.AF_UNIX, socket.SOCK_DGRAM).connect(sys.argv[1])
    print('connected')
except PermissionError:
    print('EPERM')
`;

test('no syslog socket', { skip: noPython }, async () => {
  const r = await sandboxed([PYTHON, '-c', UNIX, '/private/var/run/syslog']);
  assert.equal(r.stdout.trim(), 'EPERM', r.stderr);
});

test('no unix sockets outside the run and no name lookups', async () => {
  const path = join(outside, 's.sock');
  await listen(createServer((s) => s.destroy()), path);
  assert.equal(await dial({ path }), 'EPERM');
  const lookup = await sandboxed([NODE, '-e', "require('dns').lookup('apple.com',(e,a)=>console.log(e?e.code:'resolved'))"]);
  assert.equal(lookup.stdout.trim(), 'ENOTFOUND');
  for (const argv of [['/usr/bin/dscacheutil', '-q', 'host', '-a', 'name', 'apple.com'], ['/usr/bin/curl', '-sS', '--max-time', '5', 'https://pypi.org/']]) {
    const r = await sandboxed(argv);
    assert.ok(!/ip_address|ipv6_address|<html|<!DOCTYPE/i.test(r.stdout), argv[0]);
  }
});

// ---- other processes and services that must be out of reach ----

// Bootstrap lookup of each name: 0 means the service can be talked to.
const LOOKUP = `
import ctypes, sys
lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib')
bootstrap = ctypes.c_uint.in_dll(lib, 'bootstrap_port')
for name in sys.argv[1:]:
    port = ctypes.c_uint(0)
    print(name, lib.bootstrap_look_up(bootstrap, name.encode(), ctypes.byref(port)))
`;
const SERVICES = ['com.apple.lsd.mapdb', 'com.apple.lsd.modifydb', 'com.apple.coreservices.launchservicesd', 'com.apple.coreservices.appleevents',
  'com.apple.coreservices.quarantine-resolver', 'com.apple.pasteboard.1', 'com.apple.pbs.fetch_services', 'com.apple.SecurityServer',
  'com.apple.trustd', 'com.apple.trustd.agent', 'com.apple.cfprefsd.agent', 'com.apple.cfprefsd.daemon', 'com.apple.windowserver.active',
  'com.apple.metadata.mds', 'com.apple.logd', 'com.apple.system.logger', 'com.apple.diagnosticd', 'com.apple.analyticsd', 'com.apple.runningboard',
  'com.apple.system.notification_center', 'com.apple.system.opendirectoryd.api', 'com.apple.tccd', 'com.apple.dock.server', 'com.apple.nsurlsessiond'];

test('no Mach service is reachable except the user database', { skip: noPython }, async () => {
  const names = [...SERVICES, 'com.apple.system.opendirectoryd.libinfo'];
  const reached = async (profile) => {
    const r = await sandboxed([PYTHON, '-c', LOOKUP, ...names], { profile });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split('\n').map((line) => line.split(' ')).filter(([, code]) => code === '0').map(([name]) => name);
  };
  assert.deepEqual(await reached(profilePath), ['com.apple.system.opendirectoryd.libinfo']);
  // Control: a name that does not exist also fails, so every one must resolve once
  // lookups are loosened. Only a lookup: nothing is sent to the service.
  const loose = sandboxFor(runDir, { name: 'loose', extraRules: '(allow mach-lookup (global-name-prefix ""))\n' });
  assert.deepEqual(await reached(loose), names);
});

test('LaunchServices is out of reach', async () => {
  // An unknown scheme: nothing could open it even if the request got through.
  const r = await sandboxed(['/usr/bin/open', 'phbnoscheme9x:probe']);
  assert.notEqual(r.status, 0);
  assert.ok(!r.stderr.includes('-10814'), r.stderr);
});

test('Apple events and application lookup are out of reach', async () => {
  // Only asks for an identifier: no event is sent and nothing is launched.
  const r = await sandboxed(['/usr/bin/osascript', '-e', 'id of application "Finder"']);
  assert.notEqual(r.status, 0);
  assert.ok(!r.stdout.includes('com.apple.finder'));
});

// An empty clipboard would pass too: the proof that the pasteboard service is out
// of reach is the Mach lookup test above.
test('the clipboard gives nothing', async () => {
  const r = await sandboxed(['/usr/bin/pbpaste']);
  // Only the length is asserted: a failure must not print clipboard contents.
  assert.equal(r.stdout.length, 0);
});

test('preferences cannot be written through cfprefsd', async () => {
  const domain = `${PROBE_TAG}.domain`;
  try {
    const r = await sandboxed(['/usr/bin/defaults', 'write', domain, 'k', '-string', 'v']);
    const read = spawnSync('/usr/bin/defaults', ['read', domain], { encoding: 'utf8' });
    assert.notEqual(read.status, 0, 'el dominio de prueba no debe existir');
    assert.ok(!existsSync(join(HOME, 'Library', 'Preferences', `${domain}.plist`)));
    assert.ok(r.status !== 0 || r.stderr !== '', 'defaults no informó el rechazo');
  } finally {
    spawnSync('/usr/bin/defaults', ['delete', domain]);
    rmSync(join(HOME, 'Library', 'Preferences', `${domain}.plist`), { force: true });
  }
});

test('no job can be handed to launchd', async () => {
  const label = `${PROBE_TAG}.job`;
  try {
    const r = await sandboxed(['/bin/launchctl', 'submit', '-l', label, '--', '/usr/bin/true']);
    const listed = spawnSync('/bin/launchctl', ['list', label]);
    assert.deepEqual([r.status === 0, listed.status === 0], [false, false]);
  } finally {
    spawnSync('/bin/launchctl', ['remove', label]);
  }
});

async function withVictim(body) {
  // A process of ours, outside the sandbox, with a recognisable argument and variable.
  const argument = `31.4159${process.pid}`;
  const victim = spawn('/bin/sleep', [argument], { env: { PHB_VICTIM: `${PROBE_TAG}-env` }, stdio: 'ignore' });
  try {
    await once(victim, 'spawn');
    await body(victim, argument);
  } finally {
    victim.kill('SIGKILL');
  }
}

test('cannot signal a process outside the sandbox, nor one in another run', async () => {
  await withVictim(async (victim) => {
    for (const signal of ['0', 'STOP', 'TERM', 'KILL']) {
      const r = await bash(`kill -${signal} ${victim.pid}`);
      assert.notEqual(r.status, 0, signal);
    }
    assert.equal(await attempt(`process.kill(${victim.pid},'SIGTERM')`), 'EPERM');
    assert.deepEqual([victim.exitCode, victim.signalCode], [null, null]);
  });
  // two runs of the same profile are two sandboxes
  const other = spawn('/usr/bin/sandbox-exec', ['-f', profilePath, '/bin/sleep', '30'], { cwd: runDir, env, stdio: 'ignore' });
  try {
    await once(other, 'spawn');
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(await attempt(`process.kill(${other.pid},'SIGTERM')`), 'EPERM');
    assert.deepEqual([other.exitCode, other.signalCode], [null, null]);
  } finally {
    other.kill('SIGKILL');
  }
});

// `ps` is setuid, so it does not even start: the system call test below is the
// one that shows the arguments are refused.
test('cannot see the arguments or environment of other processes', async () => {
  await withVictim(async (victim, argument) => {
    for (const script of ['ps -axww -o args', 'ps -axwwE -o command', `ps -ww -p ${victim.pid} -o args`, 'pgrep -fl sleep', 'pgrep -lf 31.4159']) {
      const r = await bash(script);
      // booleans only: a failure must not print other processes' arguments
      assert.deepEqual([r.stdout.includes(argument), r.stdout.includes(PROBE_TAG)], [false, false], script);
    }
  });
});

// KERN_PROCARGS2 and KERN_PROCARGS, the system calls under ps.
const PROCARGS = `
import ctypes, sys
lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib', use_errno=True)
for pid in [int(p) for p in sys.argv[2:]]:
    for kind in (49, 38):
        mib = (ctypes.c_int * 3)(1, kind, pid)
        buf = ctypes.create_string_buffer(1 << 20)
        size = ctypes.c_size_t(1 << 20)
        r = lib.sysctl(mib, 3, buf, ctypes.byref(size), None, 0)
        print(pid, kind, r, sys.argv[1].encode() in buf.raw[: size.value] if r == 0 else False)
`;

test('the system call behind ps gives nothing about another process', { skip: noPython }, async () => {
  await withVictim(async (victim) => {
    const r = await sandboxed([PYTHON, '-c', PROCARGS, `${PROBE_TAG}-env`, String(victim.pid)]);
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split('\n').map((line) => line.split(' '));
    assert.equal(lines.length, 2);
    for (const [, kind, result, leaked] of lines) assert.deepEqual([result, leaked], ['-1', 'False'], `sysctl ${kind}`);
  });
});

// `(deny default)` does not reach every operation, so each one Apple's profiles
// name is asked for from inside: what is allowed whatever the object must be
// in this reviewed list, or the run can do something nobody looked at.
const UNFILTERED = [
  'dynamic-code-generation', // JIT of node and java
  'file-map-executable', // mapping still needs the file to be readable
  'file-clone', 'file-link', // denied by path filter, which this query cannot see; tried above
  'mach-bootstrap', 'syscall-mach', 'syscall-mig', 'syscall-unix', 'system-fcntl', 'system-mac-syscall',
  'process-fork', 'sysctl-read', 'socket-ioctl', 'socket-option-get', 'socket-option-set',
  'process-codesigning', 'process-info-codesignature', // denied by target filter for other processes
];
const CHECK = `
import ctypes, os, sys
lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib')
print(' '.join(op for op in sys.argv[1:] if lib.sandbox_check(os.getpid(), op.encode(), 0) == 0))
`;

function appleOperations() {
  const names = new Set();
  const dir = '/System/Library/Sandbox/Profiles';
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sb'))) {
    const text = readFileSync(join(dir, file), 'utf8').replace(/;[^\n]*/g, '');
    for (const match of text.matchAll(/\((?:allow|deny)((?:\s+[a-z][a-z0-9-]*\*?)+)/g)) for (const op of match[1].trim().split(/\s+/)) names.add(op);
  }
  names.delete('iokit-open'); // obsolete name: the query warns and answers nothing useful
  return [...names].sort();
}

test('no operation is allowed outright unless it was reviewed', { skip: noPython }, async () => {
  const names = appleOperations();
  assert.ok(names.length > 100, `solo ${names.length} operaciones`);
  const r = await sandboxed([PYTHON, '-c', CHECK, ...names]);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split(' ').filter((op) => !UNFILTERED.includes(op)), []);
});

test('cannot ask whether a file outside the run exists, nor read firmware variables or the hardware registry', async () => {
  for (const path of [SECRET_IN_HOME, join(HOME, '.pi', 'agent', 'auth.json'), join(sharedTmp, 'file.txt')]) {
    assert.equal(await attempt(`fs.accessSync(${J(path)})`), 'EPERM', path);
  }
  // Both print data when these operations are allowed (checked by hand). Only a
  // length and a boolean are asserted: the values identify this machine.
  const nvram = await sandboxed(['/usr/sbin/nvram', '-p']);
  assert.equal(nvram.stdout.length, 0);
  const registry = await sandboxed(['/usr/sbin/ioreg', '-rd1', '-c', 'IOPlatformExpertDevice']);
  assert.equal(registry.stdout.includes('IOPlatformSerialNumber'), false);
});

// ---- the grader profile ----

const CLT = '/Library/Developer/CommandLineTools';
// The interpreter itself: `python3` starts a second program, which the grader forbids.
const PYTHON_APP = join(CLT, 'Library/Frameworks/Python3.framework/Versions/Current/Resources/Python.app/Contents/MacOS/Python');

// The grader runs only java, which cannot make these calls: the developer tools'
// Python is let in, and nothing else, to try the rules from inside.
function inGrader(code, ...args) {
  const work = join(base, 'grader-work');
  mkdirSync(work, { recursive: true });
  const profile = join(base, 'grader.sb');
  writeFileSync(profile, `${graderProfile(work)}(allow process-exec file-read* file-test-existence file-map-executable (subpath "${CLT}"))
(allow file-read-metadata file-test-existence (path-ancestors "${CLT}"))
`);
  return sandboxed([realpathSync(PYTHON_APP), '-S', '-c', code, ...args], { cwd: work, profile, environment: {} });
}

test('grader: no operation is allowed outright unless it was reviewed', { skip: noPython }, async () => {
  const r = await inGrader(CHECK, ...appleOperations());
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split(' ').filter((op) => !UNFILTERED.includes(op) || op === 'process-fork'), []);
});

test('grader: nothing about the arguments or environment of another process', { skip: noPython }, async () => {
  await withVictim(async (victim) => {
    const r = await inGrader(PROCARGS, `${PROBE_TAG}-env`, String(victim.pid));
    assert.equal(r.status, 0, r.stderr);
    const lines = r.stdout.trim().split('\n').map((line) => line.split(' '));
    assert.equal(lines.length, 2);
    for (const [, kind, result, leaked] of lines) assert.deepEqual([result, leaked], ['-1', 'False'], `sysctl ${kind}`);
  });
});

// The error of stat and access for each path; nothing is opened.
const EXISTENCE = `
import ctypes, errno, os, sys
lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib', use_errno=True)
for path in sys.argv[1:]:
    codes = []
    try:
        os.stat(path)
        codes.append('ok')
    except OSError as e:
        codes.append(errno.errorcode[e.errno])
    codes.append('ok' if lib.access(path.encode(), 0) == 0 else errno.errorcode[ctypes.get_errno()])
    print(*codes)
`;

test('grader: cannot tell an existing private file from a missing one', { skip: noPython }, async () => {
  const existing = [SECRET_IN_HOME, join(HOME, '.pi', 'agent', 'auth.json')];
  const paths = [...existing, ...existing.map((p) => join(dirname(p), 'phb-no-such-name'))].flatMap((p) => [p, `/System/Volumes/Data${p}`]);
  const r = await inGrader(EXISTENCE, ...paths);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n'), paths.map(() => 'EPERM EPERM'));
});

// ---- the system volumes ----

const VOLUMES = '/System/Volumes';
const PREBOOT = `${VOLUMES}/Preboot`;

// Folders that must be closed and a few files of each, chosen by name here:
// nothing is opened outside the sandbox.
function systemVolumeTargets() {
  const uuid = readdirSync(PREBOOT).find((name) => /^[0-9A-F-]{36}$/i.test(name));
  const closed = [
    ...['Hardware', 'iSCPreboot', 'xarts', 'Update', 'VM', 'Recovery', 'BaseSystem', 'FieldService', 'FieldServiceDiagnostic', 'FieldServiceRepair']
      .map((name) => `${VOLUMES}/${name}`),
    ...['var', 'var/db', 'Library', 'Library/Preferences', 'PreLoginData', 'restore-staged', 'restore', 'boot', 'System', 'usr', 'etc']
      .map((name) => `${PREBOOT}/${uuid}/${name}`),
  ].filter((path) => existsSync(path));
  const files = [];
  const collect = (dir, depth, found) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch { /* not for this user either */ }
    for (const entry of entries) {
      const path = join(dir, entry.name);
      if (found.length >= 4) return;
      if (entry.isDirectory() && depth > 0) collect(path, depth - 1, found);
      else if (entry.isFile()) found.push(path);
    }
  };
  for (const folder of closed) {
    const found = [];
    collect(folder, 3, found);
    files.push(...found.map((path) => [folder, path]));
  }
  // the files the review found readable
  for (const dir of [`${PREBOOT}/${uuid}/var/db`, `${PREBOOT}/${uuid}/Library/Preferences`]) {
    for (const name of existsSync(dir) ? readdirSync(dir) : []) if (/UserInfo|loginwindow/.test(name)) files.push([dir, join(dir, name)]);
  }
  const open = [`${PREBOOT}/Cryptexes/OS`, `${PREBOOT}/${uuid}/cryptex1`].filter((path) => existsSync(path));
  return { closed, files, open };
}

// Prints, per target, only its position and the error codes: never a name or content.
const VOLUME_PROBE = `
import ctypes, errno, json, os, sys
lib = ctypes.CDLL('/usr/lib/libSystem.B.dylib', use_errno=True)
def code(call):
    try:
        call()
        return 'ok'
    except OSError as e:
        return errno.errorcode[e.errno]
def access(path, mode):
    return 'ok' if lib.access(path.encode(), mode) == 0 else errno.errorcode[ctypes.get_errno()]
for kind, path in json.loads(sys.argv[1]):
    if kind == 'folder':
        print(code(lambda: os.listdir(path)))
    else:
        print(access(path, 0), access(path, 4), code(lambda: os.close(os.open(path, os.O_RDONLY))))
`;

for (const [profileName, probe] of [['run', (arg) => sandboxed([PYTHON, '-c', VOLUME_PROBE, arg])], ['grader', (arg) => inGrader(VOLUME_PROBE, arg)]]) {
  test(`${profileName}: the private parts of the system volumes cannot be listed, tested or opened`, { skip: noPython }, async () => {
    const { closed, files, open } = systemVolumeTargets();
    assert.ok(closed.length >= 8 && files.length >= 8 && open.length >= 1, `pocos objetivos: ${closed.length} ${files.length} ${open.length}`);
    const targets = [...closed.map((p) => ['folder', p]), ...files.map(([, p]) => ['file', p]), ...open.map((p) => ['folder', p])];
    const r = await probe(J(targets));
    assert.equal(r.status, 0, r.stderr);
    const got = r.stdout.trim().split('\n');
    // only folder names are reported on failure, never the files inside
    const labels = [...closed, ...files.map(([folder]) => `un archivo de ${folder}`), ...open];
    const wrong = got.map((codes, k) => [labels[k], codes]).filter(([, codes], k) => codes !== (k < closed.length ? 'EPERM'
      : k < closed.length + files.length ? 'EPERM EPERM EPERM' : 'ok'));
    assert.deepEqual(wrong, []);
  });
}

// ---- pi itself ----

const PI = join(HOME, '.pi', 'agent', 'bin', 'pi');

// Starts pi in RPC mode and asks only for its state: no prompt, no model.
test('pi starts in RPC mode inside the sandbox', { skip: existsSync(PI) ? false : 'pi no está instalado' }, async () => {
  const agentDir = join(runDir, 'agent');
  mkdirSync(agentDir, { recursive: true });
  const child = spawn('/usr/bin/sandbox-exec', ['-f', profilePath, PI, '--mode', 'rpc', '--no-extensions', '--no-skills', '--no-prompt-templates',
    '--no-mcp', '--no-context-files'], {
    cwd: runDir, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: envFor(runDir, { PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: '1', PI_TELEMETRY: '0' }),
  });
  let stdout = '';
  let stderr = '';
  let timer;
  try {
    const state = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`pi no respondió: ${stderr.slice(-1500)}`)), 60000);
      child.on('error', reject);
      child.on('close', (code) => reject(new Error(`pi terminó con código ${code}: ${stderr.slice(-1500)}`)));
      child.stderr.on('data', (chunk) => { stderr += chunk; });
      child.stdout.on('data', (chunk) => {
        stdout += chunk;
        for (const line of stdout.split('\n').slice(0, -1)) {
          let message;
          try { message = JSON.parse(line); } catch { continue; }
          if (message.type === 'response' && message.command === 'get_state') resolve(message);
        }
      });
      child.stdin.write('{"type":"get_state"}\n');
    });
    assert.equal(state.success, true, J(state));
  } finally {
    clearTimeout(timer);
    try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
  }
});
