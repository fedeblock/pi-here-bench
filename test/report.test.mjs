import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, hostname, tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { completeBlocks, publishReport, readResults, summarize, summaryMarkdown, toCsv } from '../src/report.mjs';
import { openStore } from '../src/store.mjs';

const BIN = fileURLToPath(new URL('../bin/pi-here-bench.mjs', import.meta.url));

const EXPERIMENT = {
  name: 'x', suites: [{ id: 'codegolf-js', tasks: ['02', '05'] }], reps: 2, timeLimitSec: 600,
  fixed: { model: 'ollama/m:q8', thinking: 'medium', autoReply: false },
  variable: 'preset', values: ['bare', 'sp'], reference: 'bare',
};

const MANIFEST = {
  experiment: EXPERIMENT,
  bench: { commit: 'c0ffee', dirty: false, source: 'src-hash' },
  pi: { version: '1.7.0' },
  ollama: { version: '0.40.19' },
  model: {
    name: 'ollama/m:q8', digest: 'dig123', quantization: 'Q8_0', parameters: ['temperature 0.6'],
    contextLength: 65536, maxOutputTokens: { value: 16384, source: 'valor por defecto de pi' },
  },
  suites: [{ id: 'codegolf-js', hash: 'suite-hash' }],
  prompt: { version: 1 },
  grader: { harness: 'harness-hash', java: 'java version "1.8.0"', rhino: { '1.7.7': { sha256: 'jar-hash' } } },
  arms: [
    { id: 'bare', preset: 'bare', thinking: 'medium', autoReply: false, tools: ['read', 'bash'], piArgs: [], extensions: [], skills: [] },
    {
      id: 'sp', preset: 'sp', thinking: 'medium', autoReply: false, tools: ['read', 'bash'], piArgs: [],
      extensions: [{ path: '~/.pi/agent/extensions/e.ts', package: 'ext-pack', version: '2.0.0', hash: 'ext-hash' }],
      skills: [{ name: 'tdd', path: '~/.pi/agent/skills/tdd', hash: 'skill-hash' }],
    },
  ],
  machine: { chip: 'Apple M1 Ultra', memoryBytes: 68719476736, macOS: '26.6 (25G1)' },
};

let clock = 0;
function rec(task, rep, arm, extra = {}) {
  const { metrics, ...rest } = extra;
  return {
    key: `codegolf-js/${task}/r${rep}/${arm}`, suite: 'codegolf-js', task, rep, arm,
    end: 'terminó', deliverable: 'pasa', firstPassMs: 10000, bestBytes: 100, finalPass: true, score: 1,
    testsPassed: 5, testsTotal: 5, slowGrading: false, gradingMs: 1000, wallMs: 20000,
    metrics: {
      modelMs: 5000, toolMs: 100, tokensIn: 10, tokensOut: 100, tokensCache: 0, turns: 2, toolCalls: 1, toolErrors: 0,
      skillsRead: [], loadedSkills: arm === 'sp' ? ['tdd'] : [], loadedTools: ['read', 'bash'], ...metrics,
    },
    dialogs: [], nudges: 0, extensionErrors: [], attempt: 1,
    finishedAt: new Date(Date.UTC(2026, 10, 28, 10, 0, clock++)).toISOString(),
    ...rest,
  };
}

// Two whole blocks (4 records), figures worked out by hand below.
const fourRecords = () => [
  rec('02', 1, 'bare', { firstPassMs: 100000, bestBytes: 120, score: 0.8, metrics: { tokensOut: 1000 } }),
  rec('02', 1, 'sp', { end: 'sin_tiempo', firstPassMs: 50000, bestBytes: 100, score: 1, metrics: { tokensOut: 0, skillsRead: ['tdd'] } }),
  rec('05', 1, 'sp', { firstPassMs: 150000, bestBytes: 200, score: 0.5, nudges: 1, dialogs: [{ method: 'confirm', title: 'a' }, { method: 'input', title: 'b' }], metrics: { tokensOut: 700 } }),
  rec('05', 1, 'bare', { deliverable: 'no_pasa', firstPassMs: null, bestBytes: null, finalPass: false, score: 0, metrics: { tokensOut: 3000 } }),
];
const incomplete = () => rec('02', 2, 'sp', { firstPassMs: 1000, bestBytes: 7, metrics: { tokensOut: 99999 } });

// A results folder as the store writes it.
function results(t, records, { manifest = MANIFEST, extraFiles = {} } = {}) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'report-test-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const folder = join(base, 'results');
  const store = openStore(folder, 'x', manifest, 'print');
  const files = join(base, 'files');
  mkdirSync(join(files, 'snapshots'), { recursive: true });
  for (const [name, text] of Object.entries(extraFiles)) writeFileSync(join(files, name), text);
  for (const record of records) store.save(record, files);
  return { base, folder, dir: join(folder, 'x') };
}

const cli = (...args) => spawnSync(process.execPath, [BIN, ...args], { encoding: 'utf8' });

test('only blocks with every arm are complete', () => {
  const all = [...fourRecords(), incomplete()];
  assert.deepEqual(completeBlocks(all, ['bare', 'sp']), all.slice(0, 4));
  assert.deepEqual(completeBlocks([], ['bare', 'sp']), []);
});

test('the figures of four records, by hand, without the incomplete block', () => {
  const summary = summarize([...fourRecords(), incomplete()], EXPERIMENT);
  assert.deepEqual(summary, {
    done: 5,
    total: 8,
    byArm: {
      bare: {
        n: 2, passRate: 0.5, timedOut: 0, medianFirstPassSec: 350, medianTokensOut: 2000,
        medianBestBytes: 120, meanScore: 0.4, dialogs: 0, nudges: 0,
      },
      sp: {
        n: 2, passRate: 1, timedOut: 1, medianFirstPassSec: 100, medianTokensOut: 700,
        medianBestBytes: 150, meanScore: 0.75, dialogs: 2, nudges: 1,
      },
    },
  });
});

test('a run that passes only with its final file counts its whole time', () => {
  const records = [rec('02', 1, 'bare', { firstPassMs: null, wallMs: 40000 }), rec('02', 1, 'sp')];
  assert.equal(summarize(records, EXPERIMENT).byArm.bare.medianFirstPassSec, 40);
});

test('an experiment without results gives 0/N and no figures', () => {
  const summary = summarize([], EXPERIMENT);
  assert.equal(summary.done, 0);
  assert.equal(summary.total, 8);
  assert.deepEqual(summary.byArm.bare, {
    n: 0, passRate: null, timedOut: 0, medianFirstPassSec: null, medianTokensOut: null,
    medianBestBytes: null, meanScore: null, dialogs: 0, nudges: 0,
  });
  const text = summaryMarkdown(MANIFEST, []);
  assert.match(text, /0\/8/);
  assert.doesNotMatch(text, /NaN|undefined|null/);
});

test('the report says it is partial, over what it counts and what it does not claim', () => {
  const text = summaryMarkdown(MANIFEST, [...fourRecords(), incomplete()]);
  assert.match(text.split('\n')[0], /PARCIAL.*5\/8/);
  assert.match(text, /descriptivo/);
  assert.match(text, /2 corridas por brazo/);
  assert.match(text, /1 corrida en bloques incompletos/);
  assert.match(text, /sin_tiempo/);
  assert.match(text, /1 de 2/); // sp: token median over one run
  assert.doesNotMatch(text, /ganador|ENSAYO/i);
});

test('a complete experiment is not called partial', () => {
  const one = { ...EXPERIMENT, reps: 1 };
  assert.doesNotMatch(summaryMarkdown({ ...MANIFEST, experiment: one }, fourRecords()), /PARCIAL/);
});

// Splits RFC 4180 text into rows of fields.
function parseCsv(text) {
  const rows = [[]];
  let field = '';
  let quoted = false;
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (quoted) {
      if (c === '"' && text[k + 1] === '"') field += text[++k];
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(field); field = ''; } else if (c === '\r' && text[k + 1] === '\n') {
      rows.at(-1).push(field); field = ''; rows.push([]); k++;
    } else field += c;
  }
  assert.deepEqual(rows.pop(), []);
  return rows;
}

test('the CSV has one row per run, incomplete blocks included, and keeps a hard dialog title', () => {
  const title = 'Uno, "dos"\r\ny tres\ncuatro';
  const all = [...fourRecords(), incomplete()];
  all[0].dialogs = [{ method: 'confirm', title }];
  const [header, ...rows] = parseCsv(toCsv(all));
  assert.equal(rows.length, 5);
  assert.ok(rows.every((row) => row.length === header.length));
  const column = (row, name) => row[header.indexOf(name)];
  assert.equal(column(rows[0], 'dialog_titles'), title);
  assert.equal(column(rows[0], 'dialogs'), '1');
  assert.equal(column(rows[3], 'best_bytes'), '');
  assert.equal(column(rows[4], 'rep'), '2');
  assert.equal(column(rows[1], 'skills_read'), 'tdd');
});

test('the CSV to publish has counts, never titles or error text', () => {
  const record = rec('02', 1, 'bare', { dialogs: [{ method: 'confirm', title: 'TITULO' }], extensionErrors: ['ERROR-TEXTO'] });
  const text = toCsv([record], { publish: true });
  const [header, row] = parseCsv(text);
  assert.ok(!header.includes('dialog_titles'));
  assert.equal(row[header.indexOf('extension_errors')], '1');
  assert.doesNotMatch(text, /TITULO|ERROR-TEXTO/);
});

test('reading results never touches them: a run being saved stays', (t) => {
  const b = results(t, fourRecords());
  const partial = join(b.dir, 'runs', 'codegolf-js', '02', 'r2', 'sp.partial');
  mkdirSync(partial, { recursive: true });
  const read = readResults(b.dir);
  assert.equal(read.records.length, 4);
  assert.equal(read.fingerprint, 'print');
  assert.ok(existsSync(partial));
});

test('report prints the progress, writes the local CSV and leaves a run being saved', (t) => {
  const b = results(t, [...fourRecords(), incomplete()]);
  const partial = join(b.dir, 'runs', 'codegolf-js', '05', 'r2', 'sp.partial');
  mkdirSync(partial, { recursive: true });
  const run = cli('report', 'x', '--results', b.folder);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /PARCIAL.*5\/8/);
  assert.equal(parseCsv(readFileSync(join(b.dir, 'corridas.csv'), 'utf8')).length, 6);
  assert.ok(existsSync(partial));
});

test('report of an experiment that never ran says 0/N', (t) => {
  const base = mkdtempSync(join(tmpdir(), 'report-test-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const run = cli('report', 'humo', '--results', base);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /0\/2/);
  assert.deepEqual(readdirSync(base), []);
  const unknown = cli('report', 'no-existe', '--results', base);
  assert.equal(unknown.status, 1);
  assert.match(unknown.stderr, /No hay resultados/);
});

test('publishing writes the summary, the CSV and the manifest, and nothing private', (t) => {
  const home = homedir();
  const user = userInfo().username;
  const host = hostname();
  const secret = `${home}/secreto de ${user} en ${host}`;
  const records = [...fourRecords(), incomplete()];
  records[0].dialogs = [{ method: 'confirm', title: `TITULO-DIALOGO ${secret}` }];
  records[0].extensionErrors = [`ERROR-EXTENSION ${secret}`];
  // The run can write its session: names in it are not to be trusted.
  records[1].metrics.skillsRead = ['tdd', `${secret} SKILL-FALSA`];
  records[1].metrics.loadedTools = ['read', `${secret} HERRAMIENTA-FALSA`];
  records[1].extra = secret;
  const b = results(t, records, {
    extraFiles: {
      'session.jsonl': `CONTENIDO-SESION ${secret}\n`,
      'snapshots/1.js': 'function g(){/*CODIGO-SOLUCION*/}',
      'grading.json': 'CALIFICACION-PRIVADA',
    },
  });
  writeFileSync(join(b.dir, 'bench.log'), `BITACORA ${secret}\n`);
  const out = join(b.base, 'publicado');
  const run = cli('report', 'x', '--results', b.folder, '--publish', out);
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(readdirSync(out).sort(), ['corridas.csv', 'manifest.json', 'resumen.md']);
  for (const name of readdirSync(out)) {
    const text = readFileSync(join(out, name), 'utf8');
    for (const forbidden of [home, user, host, 'TITULO-DIALOGO', 'ERROR-EXTENSION', 'CONTENIDO-SESION', 'CODIGO-SOLUCION',
      'CALIFICACION-PRIVADA', 'BITACORA', 'SKILL-FALSA', 'HERRAMIENTA-FALSA']) {
      assert.ok(!text.toLowerCase().includes(forbidden.toLowerCase()), `${name} contiene ${forbidden}`);
    }
  }
  assert.deepEqual(JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8')), { fingerprint: 'print', manifest: MANIFEST });
  const md = readFileSync(join(out, 'resumen.md'), 'utf8');
  assert.match(md.split('\n')[0], /PARCIAL.*5\/8/);
  for (const expected of ['dig123', 'Q8_0', 'temperature 0.6', '65536', '16384', 'medium', '600', '1.7.0', '0.40.19', 'src-hash',
    'c0ffee', 'suite-hash', 'harness-hash', 'jar-hash', '1.8.0', 'Apple M1 Ultra', '64 GiB', 'ext-pack', 'skill-hash',
    'Skills cargadas: `tdd`', 'Herramientas cargadas: `read`, `bash`', 'descriptivo']) {
    assert.ok(md.includes(expected), `falta ${expected}`);
  }
  assert.equal(md.split('\n').filter((line) => /^\| (02|05) \|/.test(line)).length, 5);
  assert.doesNotMatch(md, /ganador|NaN|undefined/i);
});

test('publishing is refused when the manifest holds a home path, the user or the host', (t) => {
  const identity = { user: 'zacarias', host: 'torre-azul.local' };
  for (const leak of ['/Users/otro/x', '/srv/casa-de-prueba/x', 'ZACARIAS', 'de torre-azul']) {
    const base = mkdtempSync(join(tmpdir(), 'report-test-'));
    t.after(() => rmSync(base, { recursive: true, force: true }));
    const out = join(base, 'out');
    const manifest = { ...MANIFEST, pi: { version: leak } };
    assert.throws(() => publishReport(out, { manifest, fingerprint: 'p', records: [] }, { home: '/srv/casa-de-prueba', identity }),
      /No se publica/);
    assert.ok(!existsSync(out));
  }
});

test('rehearsal results are marked in the report and refused for publishing', (t) => {
  const manifest = { ...MANIFEST, rehearsal: { upstream: 'Ollama falso en 127.0.0.1', skipped: ['GPU'] } };
  const b = results(t, fourRecords(), { manifest });
  const plain = cli('report', 'x', '--results', b.folder);
  assert.equal(plain.status, 0, plain.stderr);
  assert.match(plain.stdout.split('\n')[0], /ENSAYO/);
  const out = join(b.base, 'publicado');
  const run = cli('report', 'x', '--results', b.folder, '--publish', out);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /ensayo/i);
  assert.ok(!existsSync(out));
});

test('publishing never writes into a folder with something in it', (t) => {
  const b = results(t, fourRecords());
  const run = cli('report', 'x', '--results', b.folder, '--publish', b.dir);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /no está vacía/);
  assert.ok(!existsSync(join(b.dir, 'resumen.md')));
});

test('--publish belongs to report only', () => {
  const run = cli('pause', 'x', '--publish', 'y');
  assert.equal(run.status, 2);
});

test('the README holds no home path nor user name', () => {
  const text = readFileSync(fileURLToPath(new URL('../README.md', import.meta.url)), 'utf8');
  assert.doesNotMatch(text, /\/Users\/|\/home\//);
  assert.ok(!text.toLowerCase().includes(userInfo().username.toLowerCase()));
});

// ---- fix round ----

test('CSV cells that a spreadsheet would run as a formula start with a quote; numbers never do', () => {
  const records = [rec('02', 1, 'bare', { end: '=cmd|x', deliverable: '+1', finishedAt: '@now', metrics: { skillsRead: [] } }),
    rec('05', 1, 'bare', { score: -1, bestBytes: -5, end: '-x', deliverable: '\tt', attempt: 1 })];
  records[1].task = '\rr';
  const csv = toCsv(records);
  assert.match(csv, /,'=cmd\|x,'\+1,/);
  assert.match(csv, /,'@now/);
  assert.match(csv, /,'-x,'\tt,/);
  assert.match(csv, /"'\rr"/);
  assert.match(csv, /,-5,-1,/);
});

test('token medians leave out error_modelo as well as sin_tiempo', () => {
  const records = [
    rec('02', 1, 'bare', { metrics: { tokensOut: 100 } }), rec('02', 1, 'sp', { metrics: { tokensOut: 100 } }),
    rec('05', 1, 'bare', { end: 'error_modelo', metrics: { tokensOut: 0 } }), rec('05', 1, 'sp', { end: 'sin_tiempo', metrics: { tokensOut: 0 } }),
  ];
  const { byArm } = summarize(records, { ...EXPERIMENT, reps: 1 });
  assert.equal(byArm.bare.medianTokensOut, 100);
  assert.equal(byArm.sp.medianTokensOut, 100);
  assert.match(summaryMarkdown({ ...MANIFEST, experiment: { ...EXPERIMENT, reps: 1 } }, records), /error_modelo/);
});

test('the published summary defines pasa, calls the score approximate and marks slow grading', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'report-fix-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const records = fourRecords();
  records[0].slowGrading = true;
  publishReport(join(base, 'out'), { manifest: MANIFEST, fingerprint: 'f', records },
    { home: '/nonexistent-home', identity: { user: 'nadie-aqui', host: 'ningun-equipo.local' } });
  const text = readFileSync(join(base, 'out', 'resumen.md'), 'utf8');
  assert.match(text, /«pasa»: alguna copia guardada pasó dentro del límite/);
  assert.match(text, /final_pass/);
  assert.match(text, /aproximado/);
  assert.match(text, /\| Mediana de bytes \(tareas que pasó cada brazo\) \|/);
  assert.match(text, /no se pueden comparar en ella salvo que hayan pasado las mismas/);
  assert.match(text, /Calificación lenta \(> 20 s\)/);
  const header = text.split('\n').find((line) => line.includes('Calificación lenta'));
  const cells = header.split('|').map((cellText) => cellText.trim());
  const column = cells.indexOf('Calificación lenta (> 20 s)');
  const rows = text.split('\n').filter((line) => /^\| 0[25] \|/.test(line)).map((line) => line.split('|').map((c) => c.trim())[column]);
  assert.deepEqual(rows.sort(), ['no', 'no', 'no', 'sí']);
});

test('a single arm: every run is a complete block and the summary has one column', () => {
  const experiment = { ...EXPERIMENT, values: ['bare'], reference: 'bare' };
  const records = [rec('02', 1, 'bare'), rec('02', 2, 'bare')];
  assert.equal(summarize(records, experiment).byArm.bare.n, 2);
  assert.match(summaryMarkdown({ ...MANIFEST, experiment }, records), /\| {1,2}\| bare \|\n/);
});

test('the published summary says the output cap is confirmed not to be honoured, not "sin confirmar" (DT-3)', (t) => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'report-cap-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const manifest = { ...MANIFEST, model: { ...MANIFEST.model, maxOutputTokens: { value: 16384, source: 'pi' } } };
  publishReport(join(base, 'out'), { manifest, fingerprint: 'f', records: fourRecords() },
    { home: '/nonexistent-home', identity: { user: 'nadie-aqui', host: 'ningun-equipo.local' } });
  const text = readFileSync(join(base, 'out', 'resumen.md'), 'utf8');
  assert.match(text, /Tokens de salida pedidos por respuesta: `16384`/);
  assert.doesNotMatch(text, /sin confirmar/);
  assert.match(text, /Ollama no lo respeta/);
});
