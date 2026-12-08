// The `new-set` and `validate-set` commands of the CLI, kept out of bin/ so they can be tested.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { checkSetId } from './load.mjs';
import { SetError } from './rules.mjs';
import { TEMPLATES, writeTemplate } from './templates.mjs';
import { formatValidation, validateSet } from './validate.mjs';

/** Returns the exit code: 0 done, 1 refused with a message. */
export function newSetCommand({ id, template, setsDir, log = console.log, error = console.error }) {
  if (!template) {
    error(`Falta --template: elige una de ${TEMPLATES.join(', ')}`);
    return 1;
  }
  try {
    const created = writeTemplate(setsDir, id, template);
    log(`Set "${id}" creado en ${join(setsDir, id)} (${created.length} archivos).\n`
      + `Siguiente: edita sus tareas y criterios, y comprueba el set con \`node bin/pi-here-bench.mjs validate-set ${id}\`.`);
    return 0;
  } catch (failure) {
    if (!(failure instanceof SetError)) throw failure;
    error(`Error: ${failure.message}`);
    return 1;
  }
}

/** Returns the exit code: 0 with no errors (warnings allowed), 1 with errors or a set that is not there. */
export async function validateSetCommand({ id, setsDir, log = console.log, error = console.error }) {
  try {
    checkSetId(id);
    const dir = join(setsDir, id);
    if (!existsSync(dir)) {
      error(`Error: el set "${id}" no existe en ${setsDir}`);
      return 1;
    }
    const result = await validateSet(dir);
    (result.errors.length ? error : log)(formatValidation(result));
    return result.errors.length ? 1 : 0;
  } catch (failure) {
    if (!(failure instanceof SetError)) throw failure;
    error(`Error: ${failure.message}`);
    return 1;
  }
}
