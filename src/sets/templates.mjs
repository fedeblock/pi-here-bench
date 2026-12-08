// Starting points for `new-set`: each makes a set of two tasks that already work,
// with a reference answer that passes its own criterion, to be edited by the author.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { checkSetId } from './load.mjs';
import { SetError } from './rules.mjs';

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const HELP = 'Edita este set: cambia las tareas y sus criterios por los tuyos, y comprueba el resultado con `validate-set`. '
  + 'Con "public": false el contenido del set nunca sale en los informes. Los nombres de las tareas los eliges tú: no uses datos personales.';

const TEMPLATES_DEF = {
  extraccion: {
    title: 'Extracción de datos de documentos',
    tasks: {
      'factura-1': {
        prompt: 'Lee `factura.txt` y escribe en `answer.txt` un objeto JSON con los campos `numero` (texto), `fecha` (texto AAAA-MM-DD) y `total` (número).',
        files: { 'factura.txt': 'Factura nº F-2031\nFecha: 2026-03-14\nConcepto: mantenimiento\nTotal a pagar: 1250,50 EUR\n' },
        check: { rules: [{ type: 'json', fields: { numero: { type: 'text', expected: 'F-2031' }, fecha: { type: 'text', expected: '2026-03-14' }, total: { type: 'number', expected: 1250.5 } } }] },
        reference: '{"numero":"F-2031","fecha":"2026-03-14","total":1250.5}\n',
      },
      'factura-2': {
        prompt: 'Lee `factura.txt` y escribe en `answer.txt` un objeto JSON con los campos `numero` (texto), `fecha` (texto AAAA-MM-DD) y `total` (número).',
        files: { 'factura.txt': 'Factura nº F-2044\nFecha: 2026-04-02\nConcepto: licencias\nTotal a pagar: 90 EUR\n' },
        check: { rules: [{ type: 'json', fields: { numero: { type: 'text', expected: 'F-2044' }, fecha: { type: 'text', expected: '2026-04-02' }, total: { type: 'number', expected: 90 } } }] },
        reference: '{"numero":"F-2044","fecha":"2026-04-02","total":90}\n',
      },
    },
  },
  'opcion-multiple': {
    title: 'Preguntas de opción múltiple',
    tasks: {
      'pregunta-1': {
        prompt: 'Responde con una sola letra en `answer.txt`.\n\n¿Cuál es la capital de Francia?\nA) Lyon\nB) París\nC) Marsella\nD) Niza',
        check: { rules: [{ type: 'choice', options: ['A', 'B', 'C', 'D'], expected: 'B' }] },
        reference: 'B\n',
      },
      'pregunta-2': {
        prompt: 'Responde con una sola letra en `answer.txt`.\n\n¿Cuánto es 7 por 8?\nA) 54\nB) 48\nC) 56\nD) 64',
        check: { rules: [{ type: 'choice', options: ['A', 'B', 'C', 'D'], expected: 'C' }] },
        reference: 'C\n',
      },
    },
  },
  'pregunta-sobre-documentos': {
    title: 'Preguntas sobre documentos',
    tasks: {
      'documento-1': {
        prompt: 'Lee `politica.txt` y responde en `answer.txt`: ¿cuántos días de vacaciones tiene una persona empleada al año?',
        files: { 'politica.txt': 'Política de personal.\nCada persona empleada tiene 23 días laborables de vacaciones al año.\nEl teletrabajo es posible dos días por semana.\n' },
        check: { rules: [{ type: 'number', expected: 23 }] },
        reference: '23\n',
      },
      'documento-2': {
        prompt: 'Lee `politica.txt` y responde en `answer.txt`: ¿cuántos días por semana se puede teletrabajar? Responde con una frase que incluya el número.',
        files: { 'politica.txt': 'Política de personal.\nCada persona empleada tiene 23 días laborables de vacaciones al año.\nEl teletrabajo es posible dos días por semana.\n' },
        check: { rules: [{ type: 'contains', all: ['dos', 'semana'], ignoreCase: true }] },
        reference: 'Se puede teletrabajar dos días por semana.\n',
      },
    },
  },
  traduccion: {
    title: 'Traducción',
    tasks: {
      'traduccion-1': {
        prompt: 'Traduce al inglés y escribe la traducción en `answer.txt`:\n\nEl contrato termina el treinta de junio.',
        check: { rules: [{ type: 'contains', all: ['contract', 'june'], ignoreCase: true }, { type: 'contains', none: ['contrato'], ignoreCase: true }] },
        reference: 'The contract ends on the thirtieth of June.\n',
      },
      'traduccion-2': {
        prompt: 'Traduce al inglés y escribe la traducción en `answer.txt`:\n\nLa reunión se ha aplazado hasta nuevo aviso.',
        check: { rules: [{ type: 'contains', all: ['meeting'], ignoreCase: true }, { type: 'regex', pattern: 'postponed|delayed|rescheduled', flags: 'i' }] },
        reference: 'The meeting has been postponed until further notice.\n',
      },
    },
  },
};

export const TEMPLATES = Object.keys(TEMPLATES_DEF);

function put(path, text, created, root) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  created.push(path.slice(root.length + 1));
}

/** Creates `<setsDir>/<id>/` from a template; returns the files it made (relative to the set). */
export function writeTemplate(setsDir, id, template) {
  checkSetId(id);
  if (!Object.hasOwn(TEMPLATES_DEF, template)) throw new SetError(`La plantilla "${template}" no existe: las que hay son ${TEMPLATES.join(', ')}`);
  const dir = join(setsDir, id);
  if (existsSync(dir)) throw new SetError(`El set "${id}" ya existe en ${setsDir}: no se sobrescribe`);
  const { title, tasks } = TEMPLATES_DEF[template];
  const created = [];
  put(join(dir, 'set.json'), json({ _ayuda: HELP, title, description: '', answerFile: 'answer.txt', public: false }), created, dir);
  for (const [taskId, task] of Object.entries(tasks)) {
    const base = join(dir, 'tasks', taskId);
    put(join(base, 'prompt.md'), `${task.prompt}\n`, created, dir);
    put(join(base, 'check.json'), json(task.check), created, dir);
    put(join(base, 'reference.txt'), task.reference, created, dir);
    for (const [name, text] of Object.entries(task.files ?? {})) put(join(base, 'files', name), text, created, dir);
  }
  return created;
}
