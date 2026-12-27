#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { importCodegolf } from '../src/codegolf/import.mjs';
import { importPolyglot } from '../src/polyglot/import.mjs';
import { parseExperiment } from '../src/experiment.mjs';
import { plan, safeSegment } from '../src/matrix.mjs';
import { acquireLock } from '../src/lock.mjs';
import { DEFAULT_BASE_URL, ollamaVersion, otherModels, warm } from '../src/ollama.mjs';
import { piVersion, preflight } from '../src/preflight.mjs';
import { startProxy } from '../src/proxy.mjs';
import { apiKey, plain, remoteModel } from '../src/providers.mjs';
import { ANALYSES, compareCommand } from '../src/compare/command.mjs';
import { publishReport, readResults, summaryMarkdown, toCsv } from '../src/report.mjs';
import { DEFAULT_ROOT } from '../src/runenv.mjs';
import { makeConductor, runExperiment } from '../src/runner.mjs';
import { openStore } from '../src/store.mjs';
import { unpublishableSets } from '../src/sets/privacy.mjs';
import { newSetCommand, validateSetCommand } from '../src/sets/commands.mjs';
import { configureSets, suiteDirOf } from '../src/suites.mjs';
import { tuiCommand } from '../src/tui/app.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
configureSets(join(ROOT, 'sets'));
const USAGE = `Uso: pi-here-bench import codegolf|polyglot
     pi-here-bench run <experimento.json> [--results <carpeta>]
     pi-here-bench pause <nombre> [--results <carpeta>]
     pi-here-bench report <nombre> [--results <carpeta>] [--publish <carpeta nueva>]
     pi-here-bench new-set <id> --template extraccion|opcion-multiple|pregunta-sobre-documentos|traduccion [--sets <carpeta>]
     pi-here-bench validate-set <id> [--sets <carpeta>]
     pi-here-bench tui
     pi-here-bench compare <nombre>... [--results <carpeta>] [--out <archivo.html>] [--analyses a,b] [--open]

Ensayo con un Ollama falso (nunca el real; omite las comprobaciones de GPU,
Songe y otras sesiones de pi, y lo deja escrito en el manifiesto):
  pi-here-bench run <experimento.json> --rehearsal-upstream http://127.0.0.1:<puerto> [--results <carpeta>]`;

const defaultResults = (rehearsal) => join(ROOT, 'results', ...(rehearsal ? ['rehearsals'] : []));

const IMPORTERS = { codegolf: ['codegolf-js', importCodegolf], polyglot: ['polyglot-js', importPolyglot] };

async function importCommand(which) {
  const [id, importer] = IMPORTERS[which];
  const dest = join(ROOT, 'data', 'suites', id);
  try {
    const { hash, tasks } = await importer({ dest });
    console.log(`Importadas ${tasks} tareas en ${dest}\nHuella: ${hash}`);
    return 0;
  } catch (error) {
    console.error(`Error al importar: ${error.message}`);
    return 1;
  }
}

function pauseCommand(name, results) {
  safeSegment(name, 'El experimento');
  const dir = join(results ?? defaultResults(false), name);
  if (!existsSync(join(dir, 'manifest.json'))) {
    console.error(`No hay resultados de \`${name}\` en ${dir}`);
    return 1;
  }
  writeFileSync(join(dir, 'PAUSE'), `${new Date().toISOString()}\n`);
  console.log(`Pedida la pausa de \`${name}\`: termina la ejecución en curso y sale. Para seguir, vuelve a ejecutar \`run\`.`);
  return 0;
}

// Reads only, so it is safe while the experiment runs. Never runs the preflight.
function reportCommand(name, { results, publish }) {
  safeSegment(name, 'El experimento');
  const dir = join(results ?? defaultResults(false), name);
  let found = readResults(dir);
  if (!found) {
    // Nothing run yet: the experiment file still says how many runs there are.
    const file = join(ROOT, 'experiments', `${name}.json`);
    if (publish !== undefined || !existsSync(file)) {
      console.error(`No hay resultados de \`${name}\` en ${dir}`);
      return 1;
    }
    console.log(`Todavía no hay resultados en ${dir}\n`);
    console.log(summaryMarkdown({ experiment: parseExperiment(JSON.parse(readFileSync(file, 'utf8'))) }, []));
    return 0;
  }
  console.log(summaryMarkdown(found.manifest, found.records));
  if (publish === undefined) {
    const csv = join(dir, 'corridas.csv');
    writeFileSync(csv, toCsv(found.records));
    console.log(`CSV local, con los títulos de los diálogos (no lo publiques): ${csv}`);
  } else {
    const refused = unpublishableSets((found.manifest.experiment?.suites ?? []).map((suite) => suite.id), join(ROOT, 'sets'));
    if (refused.length) {
      console.error(`No se publica: ${refused.join('; ')}`);
      return 1;
    }
    publishReport(publish, found);
    console.log(`Carpeta para publicar: ${publish}`);
  }
  return 0;
}

// Keeps the Mac awake (not the display) while this process lives. In its own
// group: the Ctrl-C of the terminal must not end it before the last run does.
function keepAwake() {
  const child = spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { detached: true, stdio: 'ignore' });
  child.on('error', (error) => console.error(`Aviso: no se pudo arrancar caffeinate: ${error.message}`));
  child.unref();
  return () => {
    try {
      child.kill();
    } catch { /* already gone */ }
  };
}

async function runCommand(file, { results, rehearsalUpstream }) {
  const rehearsal = rehearsalUpstream !== undefined;
  const baseUrl = rehearsal ? rehearsalUpstream : DEFAULT_BASE_URL;
  const experiment = parseExperiment(JSON.parse(readFileSync(resolve(file), 'utf8')));
  // Names checked before anything is loaded.
  plan(experiment, experiment.values.map((value) => ({ id: String(value) })));
  if (rehearsal) console.log(`ENSAYO contra ${rehearsalUpstream}: sin comprobar GPU, Songe ni otras sesiones de pi. Sus resultados no valen.`);

  // One bench on the machine, before anything is loaded or removed.
  const release = acquireLock(join(DEFAULT_ROOT, 'bench.lock'), { experiment: experiment.name });
  try {
    return await runLocked(experiment, { results, rehearsal, baseUrl });
  } finally {
    release();
  }
}

async function runLocked(experiment, { results, rehearsal, baseUrl }) {
  const resultsDir = results ?? defaultResults(rehearsal);
  // An old PAUSE goes now; one asked while the preflight loads the model is kept.
  rmSync(join(resultsDir, experiment.name, 'PAUSE'), { force: true });
  // Ctrl-C during the preflight ends the process at once: nothing runs yet.
  const { arms, tasks, contextWindow, manifest, fingerprint } = await preflight(experiment, { root: ROOT, baseUrl, rehearsal });
  for (const arm of arms) for (const warning of arm.warnings) console.log(`Aviso (${arm.id}): ${warning}`);
  const store = openStore(resultsDir, experiment.name, manifest, fingerprint);
  const log = (text) => {
    // Parts of a message can come from a run or an API: no escape sequences.
    const line = String(text).split('\n').map(plain).join('\n');
    console.log(line);
    try {
      appendFileSync(join(store.dir, 'bench.log'), `${new Date().toISOString()} ${line}\n`);
    } catch (error) {
      console.error(`No se pudo escribir bench.log: ${error.message}`);
    }
  };
  log(`${rehearsal ? 'ENSAYO' : 'Experimento'} \`${experiment.name}\` en ${store.dir}: ${store.done.size} ejecuciones ya hechas`);

  const remote = remoteModel(experiment.fixed.model);
  const name = remote ? remote.id : experiment.fixed.model.replace(/^ollama\//, '');
  const key = remote ? apiKey(remote.provider, { root: ROOT }) : null;
  // Nothing of Ollama is asked for a remote model.
  const served = remote ? {
    warm: async () => ({ digest: manifest.model.digest, contextLength: contextWindow }),
    otherModels: async () => [],
    versions: async () => ({ pi: piVersion() }),
    ready: async () => true,
    proxy: { model: name, provider: remote.provider, apiKey: key },
  } : {
    warm: () => warm(name, { baseUrl }),
    otherModels: () => otherModels(name, { baseUrl }),
    versions: async () => ({ pi: piVersion(), ollama: await ollamaVersion({ baseUrl }) }),
    ready: () => ollamaVersion({ baseUrl }).then(() => true, () => false),
    proxy: { model: name, upstream: baseUrl },
  };
  const awake = keepAwake();
  try {
    const outcome = await runExperiment(experiment, {
      arms,
      store,
      warm: served.warm,
      otherModels: served.otherModels,
      expected: { digest: manifest.model.digest, contextWindow, pi: manifest.pi.version, ollama: manifest.ollama?.version },
      versions: served.versions,
      ready: served.ready,
      pauseFile: join(store.dir, 'PAUSE'),
      log,
      conduct: makeConductor({
        tasks, contextWindow, timeLimitMs: experiment.timeLimitSec * 1000, home: homedir(),
        // A new one (a new port) for each attempt.
        openProxy: () => startProxy(served.proxy),
        jarDir: join(ROOT, 'data', 'rhino'), log,
        suiteDirs: Object.fromEntries(experiment.suites.map(({ id }) => [id, suiteDirOf(ROOT, id)])),
      }),
    });
    log(`Estado: ${outcome.status}${outcome.interrupted ? ' (ejecución interrumpida)' : ''}, ${outcome.done}/${outcome.total} hechas`);
    if (outcome.status === 'detenido') return 1;
    return outcome.interrupted ? 130 : 0;
  } finally {
    awake();
  }
}

async function main(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv, allowPositionals: true,
      options: {
        results: { type: 'string' }, 'rehearsal-upstream': { type: 'string' }, publish: { type: 'string' },
        out: { type: 'string' }, analyses: { type: 'string' }, open: { type: 'boolean' },
        template: { type: 'string' }, sets: { type: 'string' },
      },
    });
  } catch (error) {
    console.error(`${error.message}\n\n${USAGE}`);
    return 2;
  }
  const { positionals: [command, argument, ...rest], values } = parsed;
  if ((values.out !== undefined || values.analyses !== undefined || values.open) && command !== 'compare') {
    console.error(USAGE);
    return 2;
  }
  const isSetCommand = command === 'new-set' || command === 'validate-set';
  if ((values.template !== undefined || values.sets !== undefined) && !isSetCommand) {
    console.error(USAGE);
    return 2;
  }
  if (isSetCommand) {
    if (!argument || rest.length || values.results !== undefined || values['rehearsal-upstream'] !== undefined || values.publish !== undefined) {
      console.error(USAGE);
      return 2;
    }
    const setsDir = values.sets === undefined ? join(ROOT, 'sets') : resolve(values.sets);
    if (command === 'validate-set') {
      if (values.template !== undefined) {
        console.error(USAGE);
        return 2;
      }
      return await validateSetCommand({ id: argument, setsDir });
    }
    return newSetCommand({ id: argument, template: values.template, setsDir });
  }
  const results = values.results === undefined ? undefined : resolve(values.results);
  const rehearsalUpstream = values['rehearsal-upstream'];
  const publish = values.publish === undefined ? undefined : resolve(values.publish);
  if (publish !== undefined && command !== 'report') {
    console.error(USAGE);
    return 2;
  }
  if (command === 'tui') {
    if (argument || results !== undefined || rehearsalUpstream !== undefined || publish !== undefined) {
      console.error(USAGE);
      return 2;
    }
    try {
      return await tuiCommand({ root: ROOT, bin: fileURLToPath(import.meta.url), results: defaultResults(false), lockPath: join(DEFAULT_ROOT, 'bench.lock'), baseUrl: DEFAULT_BASE_URL });
    } catch (error) {
      console.error(`Error: ${error.message}`);
      return 1;
    }
  }
  if (command === 'compare') {
    const analyses = values.analyses === undefined ? ANALYSES : values.analyses.split(',');
    const unknown = analyses.find((one) => !ANALYSES.includes(one));
    if (!argument || rehearsalUpstream !== undefined || publish !== undefined || unknown !== undefined) {
      if (unknown !== undefined) console.error(`Análisis desconocido \`${unknown}\`: los válidos son ${ANALYSES.join(', ')}\n`);
      console.error(USAGE);
      return 2;
    }
    try {
      return await compareCommand([argument, ...rest], {
        results: results ?? defaultResults(false), out: values.out === undefined ? undefined : resolve(values.out), analyses, open: Boolean(values.open),
      });
    } catch (error) {
      console.error(`Error: ${error.message}`);
      return 1;
    }
  }
  try {
    if (command === 'import' && Object.hasOwn(IMPORTERS, argument) && !rest.length && results === undefined && rehearsalUpstream === undefined) {
      return await importCommand(argument);
    }
    if (command === 'run' && argument && !rest.length) return await runCommand(argument, { results, rehearsalUpstream });
    if (command === 'pause' && argument && !rest.length && rehearsalUpstream === undefined) return pauseCommand(argument, results);
    if (command === 'report' && argument && !rest.length && rehearsalUpstream === undefined) {
      return reportCommand(argument, { results, publish });
    }
  } catch (error) {
    console.error(`Error: ${error.message}`);
    return 1;
  }
  console.error(USAGE);
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
