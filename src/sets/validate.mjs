// `validate-set`: checks a custom set before it is run. Errors mean the set cannot be
// trusted (a reference that fails, a criterion that accepts nonsense); warnings are
// things a careful author would want to know.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashSet, listSetTasks, loadSetMeta, loadSetTask } from './load.mjs';
import { SetError } from './rules.mjs';
import { makeSetSuite } from './suite.mjs';

const ABSURD = 'zzz-no-responde-zzz';
const MIN_TASKS = 10;
const SHORT_TEXT = 2;
const PERSONAL_ID = /\d{6,}/;

function containsTexts(rule) {
  if (rule.type === 'contains') return [...(rule.all ?? []), ...(rule.none ?? [])];
  if (rule.type === 'json') return Object.values(rule.fields).flatMap(containsTexts);
  return [];
}

function readReference(dir, id) {
  try {
    return readFileSync(join(dir, 'tasks', id, 'reference.txt'), 'utf8');
  } catch {
    return null;
  }
}

async function gradeText(suite, dir, task, answer, scratch) {
  const path = join(scratch, 'answer.txt');
  writeFileSync(path, answer);
  return suite.gradeFn(path, task, { suiteDir: dir });
}

export async function validateSet(dir) {
  const errors = [];
  const warnings = [];
  let meta;
  let ids;
  try {
    meta = loadSetMeta(dir);
    ids = listSetTasks(dir);
  } catch (error) {
    if (!(error instanceof SetError)) throw error;
    return { errors: [error.message], warnings, tasks: 0 };
  }
  try {
    hashSet(dir);
  } catch (error) {
    if (!(error instanceof SetError)) throw error;
    return { errors: [error.message], warnings, tasks: ids.length };
  }
  if (ids.length === 0) return { errors: ['El set no tiene tareas: crea al menos una carpeta en tasks/'], warnings, tasks: 0 };
  if (ids.length < MIN_TASKS) warnings.push(`El set tiene ${ids.length} tareas; con menos de ${MIN_TASKS} una sola tarea pesa demasiado en el resultado`);
  if (meta.public) warnings.push('`public` está en true: el informe incluirá el contenido del set (prompts y criterios) y se podrá publicar');
  if (PERSONAL_ID.test(meta.id)) warnings.push(`El nombre del set "${meta.id}" parece contener datos personales (un número largo)`);

  const suite = makeSetSuite(dir);
  const scratch = mkdtempSync(join(tmpdir(), 'phb-validate-'));
  const signatures = [];
  try {
    for (const id of ids) {
      let task;
      try {
        task = loadSetTask(dir, id);
      } catch (error) {
        if (!(error instanceof SetError)) throw error;
        errors.push(error.message);
        continue;
      }
      if (PERSONAL_ID.test(id)) warnings.push(`Tarea "${id}": el nombre parece contener datos personales (un número largo); los nombres salen en informes y en el disco`);
      const short = [...new Set((task.rules ?? []).flatMap(containsTexts).filter((one) => one.trim().length <= SHORT_TEXT))];
      if (short.length) warnings.push(`Tarea "${id}": la regla contains usa textos muy cortos (${short.map((one) => JSON.stringify(one)).join(', ')}): aceptará respuestas que los contengan por casualidad`);

      const reference = readReference(dir, id);
      signatures.push(reference !== null ? reference.trim() : JSON.stringify(task.rules));
      if (reference === null) {
        warnings.push(`Tarea "${id}": no tiene reference.txt, así que no se puede comprobar que el criterio acepte una respuesta correcta`);
      } else {
        const graded = await gradeText(suite, dir, task, reference, scratch);
        if (!graded.pass) {
          errors.push(`Tarea "${id}": la respuesta de referencia no pasa su propio criterio (${graded.testsPassed} de ${graded.testsTotal}${graded.reason ? `, ${graded.reason}` : ''})`);
        }
      }
      if ((await gradeText(suite, dir, task, '', scratch)).pass) errors.push(`Tarea "${id}": el criterio acepta una respuesta vacía`);
      if ((await gradeText(suite, dir, task, ABSURD, scratch)).pass) errors.push(`Tarea "${id}": el criterio acepta una respuesta absurda (${JSON.stringify(ABSURD)}): es demasiado laxo`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  if (signatures.length > 1 && signatures.every((one) => one === signatures[0])) {
    warnings.push('Todas las tareas esperan la misma respuesta: un modelo que responda siempre lo mismo las acertaría todas');
  }
  return { errors, warnings, tasks: ids.length };
}

export function formatValidation({ errors, warnings, tasks }) {
  if (!errors.length && !warnings.length) return `Set con ${tasks} tareas: sin errores ni avisos.`;
  const part = (title, list) => (list.length ? `${title} (${list.length}):\n${list.map((line) => `  - ${line}`).join('\n')}` : null);
  return [`Set con ${tasks} tareas.`, part('Errores', errors), part('Avisos', warnings)].filter(Boolean).join('\n\n');
}
