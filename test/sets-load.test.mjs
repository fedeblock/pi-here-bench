import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildSetPrompt, checkSetId, hashSet, listSetTasks, loadSetMeta, loadSetTask, PROMPT_VERSION } from '../src/sets/load.mjs';
import { SetError } from '../src/sets/rules.mjs';

function makeSet(t, { meta = {}, tasks = {} } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'phb-set-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'mi-set');
  mkdirSync(join(dir, 'tasks'), { recursive: true });
  if (meta !== null) writeFileSync(join(dir, 'set.json'), JSON.stringify(meta));
  for (const [id, files] of Object.entries(tasks)) {
    for (const [name, content] of Object.entries(files)) {
      const path = join(dir, 'tasks', id, name);
      mkdirSync(join(path, '..'), { recursive: true });
      writeFileSync(path, content);
    }
  }
  return dir;
}
const RULES = JSON.stringify({ rules: [{ type: 'text', expected: 'Madrid' }] });
const okTask = { 'prompt.md': 'Capital de España?', 'check.json': RULES, 'reference.txt': 'Madrid' };

test('checkSetId acepta "mi-set" y rechaza "Mi", "../x", "codegolf-js" y 41 caracteres', () => {
  assert.equal(checkSetId('mi-set'), 'mi-set');
  for (const bad of ['Mi', '../x', 'a/b', 'codegolf-js', 'polyglot-js', 'a'.repeat(41), '', '-x', 'a b', 5]) {
    assert.throws(() => checkSetId(bad), SetError, String(bad));
  }
  assert.equal(checkSetId('a'.repeat(40)).length, 40);
});

test('hashSet cambia al editar un archivo, no cambia con .DS_Store y no depende del orden', (t) => {
  const dir = makeSet(t, { tasks: { a: okTask, b: okTask } });
  const first = hashSet(dir);
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(hashSet(dir), first);
  writeFileSync(join(dir, '.DS_Store'), 'x');
  writeFileSync(join(dir, 'tasks', 'a', '.DS_Store'), 'x');
  assert.equal(hashSet(dir), first, '.DS_Store no cuenta');
  writeFileSync(join(dir, 'tasks', 'a', 'prompt.md'), 'Otra pregunta');
  const edited = hashSet(dir);
  assert.notEqual(edited, first);
  writeFileSync(join(dir, 'tasks', 'zz.txt'), 'nuevo');
  const grown = hashSet(dir);
  assert.notEqual(grown, edited, 'un archivo nuevo cambia el hash');
  const other = makeSet(t, { tasks: { b: okTask, a: { ...okTask, 'prompt.md': 'Otra pregunta' } } });
  writeFileSync(join(other, 'tasks', 'zz.txt'), 'nuevo');
  assert.equal(hashSet(other), grown, 'mismo contenido, mismo hash, sin importar el orden de creación');
});

test('loadSetMeta: valores por defecto y public solo con true booleano', (t) => {
  const bare = loadSetMeta(makeSet(t, { meta: {} }));
  assert.deepEqual(bare, { id: 'mi-set', title: 'mi-set', description: '', answerFile: 'answer.txt', public: false });
  assert.equal(loadSetMeta(makeSet(t, { meta: { public: 'true' } })).public, false);
  assert.equal(loadSetMeta(makeSet(t, { meta: { public: 1 } })).public, false);
  const full = loadSetMeta(makeSet(t, { meta: { title: 'Mi set', description: 'd', answerFile: 'respuesta.txt', public: true } }));
  assert.deepEqual(full, { id: 'mi-set', title: 'Mi set', description: 'd', answerFile: 'respuesta.txt', public: true });
  assert.throws(() => loadSetMeta(makeSet(t, { meta: null })), /set\.json/);
});

test('loadSetMeta: answerFile con "/" lanza', (t) => {
  for (const answerFile of ['a/b.txt', '../x', '..', '.', '', 3]) {
    assert.throws(() => loadSetMeta(makeSet(t, { meta: { answerFile } })), SetError, String(answerFile));
  }
});

test('listSetTasks ordena y rechaza ids con "..", mayúsculas o "/"', (t) => {
  assert.deepEqual(listSetTasks(makeSet(t, { tasks: { b: okTask, a: okTask, 'c-2': okTask } })), ['a', 'b', 'c-2']);
  assert.throws(() => listSetTasks(makeSet(t, { tasks: { Mayus: okTask } })), /Mayus/);
  assert.deepEqual(listSetTasks(makeSet(t, { meta: { tasks: ['b'] }, tasks: { a: okTask, b: okTask } })), ['b'], 'set.json.tasks manda');
  for (const bad of ['..', 'a/b', 'A', '../x']) {
    assert.throws(() => listSetTasks(makeSet(t, { meta: { tasks: [bad] }, tasks: { a: okTask } })), SetError, bad);
  }
  assert.throws(() => listSetTasks(makeSet(t, { meta: { tasks: ['nope'] } })), /nope/);
  assert.deepEqual(listSetTasks(makeSet(t, {})), []);
});

test('loadSetTask: lee prompt, reglas y hasReference', (t) => {
  const dir = makeSet(t, { meta: { answerFile: 'r.txt' }, tasks: { a: okTask, b: { 'prompt.md': 'p', 'check.mjs': 'export function check(){}' } } });
  const a = loadSetTask(dir, 'a');
  assert.equal(a.id, 'a');
  assert.equal(a.name, 'a');
  assert.equal(a.promptText, 'Capital de España?');
  assert.equal(a.answerFile, 'r.txt');
  assert.equal(a.rules.length, 1);
  assert.equal(a.script, false);
  assert.equal(a.hasReference, true);
  const b = loadSetTask(dir, 'b');
  assert.equal(b.rules, null);
  assert.equal(b.script, true);
  assert.equal(b.hasReference, false);
  assert.throws(() => loadSetTask(dir, '../x'), SetError);
});

test('loadSetTask: sin check.json ni check.mjs, o con los dos, lanza nombrando la tarea', (t) => {
  const dir = makeSet(t, { tasks: { vacia: { 'prompt.md': 'p' }, doble: { ...okTask, 'check.mjs': 'x' }, sinprompt: { 'check.json': RULES } } });
  assert.throws(() => loadSetTask(dir, 'vacia'), /vacia.*check/);
  assert.throws(() => loadSetTask(dir, 'doble'), /doble.*check/);
  assert.throws(() => loadSetTask(dir, 'sinprompt'), /sinprompt.*prompt\.md/);
});

test('loadSetTask: check.json roto lanza con el id de la tarea', (t) => {
  const dir = makeSet(t, { tasks: {
    json: { 'prompt.md': 'p', 'check.json': '{no es json' },
    regla: { 'prompt.md': 'p', 'check.json': JSON.stringify({ rules: [{ type: 'magia' }] }) },
  } });
  assert.throws(() => loadSetTask(dir, 'json'), (error) => error instanceof SetError && /json/.test(error.message) && /check\.json/.test(error.message));
  assert.throws(() => loadSetTask(dir, 'regla'), (error) => error instanceof SetError && /regla/.test(error.message) && /regla 1/.test(error.message));
});

test('buildSetPrompt: incluye el prompt de la tarea y el archivo de respuesta, nunca la respuesta esperada ni las reglas', (t) => {
  const dir = makeSet(t, { tasks: { a: { 'prompt.md': 'Capital de España?', 'check.json': JSON.stringify({ rules: [{ type: 'text', expected: 'SECRETO-ESPERADO' }] }), 'reference.txt': 'SECRETO-REFERENCIA' } } });
  const prompt = buildSetPrompt(loadSetTask(dir, 'a'));
  assert.ok(prompt.includes('Capital de España?'));
  assert.ok(prompt.includes('./answer.txt'));
  assert.ok(!prompt.includes('SECRETO'));
  assert.ok(!prompt.includes('$TMPDIR'));
  assert.equal(PROMPT_VERSION, 1);
});

test('buildSetPrompt: solve-tmp añade la línea de $TMPDIR', (t) => {
  const task = loadSetTask(makeSet(t, { tasks: { a: okTask } }), 'a');
  const plain = buildSetPrompt(task, 'solve');
  const tmp = buildSetPrompt(task, 'solve-tmp');
  assert.ok(tmp.includes('Scratch files go in $TMPDIR, not /tmp: the sandbox denies writes to /tmp.'));
  assert.equal(tmp.replace('Scratch files go in $TMPDIR, not /tmp: the sandbox denies writes to /tmp.\n', ''), plain);
});

test('buildSetPrompt: variante desconocida lanza', (t) => {
  const task = loadSetTask(makeSet(t, { tasks: { a: okTask } }), 'a');
  assert.throws(() => buildSetPrompt(task, 'golf'), /solve/);
});

test('hashSet ignora archivos de editor y de git (.swp, .#, ._, .git, copias ~) y rechaza hasta un enlace oculto', (t) => {
  const dir = makeSet(t, { tasks: { a: okTask } });
  const first = hashSet(dir);
  mkdirSync(join(dir, '.git'));
  writeFileSync(join(dir, '.git', 'HEAD'), 'ref');
  writeFileSync(join(dir, 'tasks', 'a', '.prompt.md.swp'), 'x');
  writeFileSync(join(dir, 'tasks', 'a', '._prompt.md'), 'x');
  writeFileSync(join(dir, 'tasks', 'a', 'prompt.md~'), 'x');
  assert.equal(hashSet(dir), first);
  symlinkSync('/etc/hosts', join(dir, 'tasks', 'a', 'enlace.txt'));
  assert.throws(() => hashSet(dir), /enlaces simbólicos/);
  rmSync(join(dir, 'tasks', 'a', 'enlace.txt'));
  // A hidden link is still a link: it is refused, not skipped.
  symlinkSync('/etc/hosts', join(dir, 'tasks', 'a', '.oculto'));
  assert.throws(() => hashSet(dir), /enlaces simbólicos.*\.oculto/);
});
