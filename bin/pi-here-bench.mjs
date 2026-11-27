#!/usr/bin/env node
import { fileURLToPath } from 'node:url';
import { importCodegolf } from '../src/codegolf/import.mjs';

const USAGE = 'Uso: pi-here-bench import codegolf';

async function main(args) {
  if (args.join(' ') !== 'import codegolf') {
    console.error(USAGE);
    return 2;
  }
  const dest = fileURLToPath(new URL('../data/suites/codegolf-js', import.meta.url));
  try {
    const { hash, tasks } = await importCodegolf({ dest });
    console.log(`Importadas ${tasks} tareas en ${dest}\nHuella: ${hash}`);
    return 0;
  } catch (error) {
    console.error(`Error al importar: ${error.message}`);
    return 1;
  }
}

process.exitCode = await main(process.argv.slice(2));
