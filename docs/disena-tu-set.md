# Diseña tu propio set

**Español** · [English](disena-tu-set.en.md)

Un *set* es un conjunto de tareas tuyas con tu criterio de corrección. Sirve para medir un modelo local en lo que te importa de verdad: extraer datos de documentos, responder preguntas sobre un texto, traducir, clasificar, o lo que sea que puedas comprobar con una regla. Tú decides qué se pregunta y qué cuenta como correcto; el banco solo lo ejecuta, lo corrige y lo compara.

> [!WARNING]
> Un buen resultado en un set propio no prueba que un modelo sea apto para un uso clínico, legal o de otro ámbito regulado. Mide cuántas de **tus** preguntas acierta, con **tus** criterios. Quién decide si eso basta para un uso real eres tú, con la validación que ese ámbito exija.

## Empieza en un minuto

```
pi-here-bench new-set mis-facturas --template extraccion
pi-here-bench validate-set mis-facturas
```

La primera orden crea `sets/mis-facturas/` con dos tareas que ya funcionan. La segunda las comprueba. Después edita las tareas, cambia las preguntas por las tuyas y vuelve a validar.

Plantillas: `extraccion` (sacar campos de un documento a JSON), `opcion-multiple`, `pregunta-sobre-documentos` y `traduccion`.

`sets/` no se sube a git (está en `.gitignore`): tus datos se quedan en tu equipo.

## Cómo es un set

```
sets/mis-facturas/
  set.json                 título, descripción y si es público
  tasks/
    factura-1/
      prompt.md            lo que se le pide al modelo
      files/               documentos de entrada (opcional)
      check.json           el criterio (reglas)  — o check.mjs
      reference.txt        una respuesta correcta, para validar el criterio
```

El modelo escribe su respuesta en `answer.txt` (puedes cambiar el nombre con `answerFile` en `set.json`) y solo ese archivo se corrige. Lo que haya en `files/` está en su carpeta de trabajo; el criterio y `reference.txt` no.

Los nombres de carpeta (`mis-facturas`, `factura-1`) son minúsculas, números y guiones. Los eliges tú y salen en los informes: no pongas datos personales.

### `set.json`

```json
{ "title": "Facturas de proveedores", "description": "", "answerFile": "answer.txt", "public": false }
```

Todo es opcional. `public` vale `false` si no lo pones (ver [Privacidad](#privacidad)).

## El criterio: reglas en `check.json`

Una tarea pasa si pasan **todas** sus reglas. Cada regla cuenta como un test (`testsPassed` y `testsTotal` en el informe). Una respuesta vacía no pasa ninguna.

```json
{ "rules": [
  { "type": "text", "expected": "Madrid" },
  { "type": "choice", "options": ["A", "B", "C", "D"], "expected": "B" },
  { "type": "number", "expected": 1250.5, "abs": 0.01 },
  { "type": "contains", "all": ["contrato", "junio"], "none": ["julio"], "ignoreCase": true },
  { "type": "regex", "pattern": "^\\d{4}-\\d{2}-\\d{2}$" },
  { "type": "json", "fields": { "numero": { "type": "text", "expected": "F-2031" }, "total": { "type": "number", "expected": 1250.5 } } }
] }
```

| Regla | Pasa si… |
|---|---|
| `text` | la respuesta es igual a `expected` (un salto de línea final no cuenta). `normalize`: `trim`, `lowercase`, `collapse-spaces`. |
| `choice` | la primera palabra de la respuesta (`B`, `b)`, `(B) la segunda`) es `expected` y está entre `options`. |
| `number` | el primer número de la respuesta (`3.5` o `3,5`) es `expected`; con `abs` o `rel` se admite esa tolerancia. |
| `contains` | aparecen todos los textos de `all` y ninguno de `none`. `ignoreCase` ignora mayúsculas. |
| `regex` | la expresión regular (`pattern`, con `flags` opcionales) coincide. |
| `json` | la respuesta es un objeto JSON (puede ir en un bloque de código) y cada campo, por ruta con puntos (`direccion.ciudad`), cumple su regla `text`, `number` o `contains`. Los campos de más se ignoran. |

Un `check.json` con un error se rechaza antes de empezar y dice en qué tarea y en qué regla está.

## El criterio con un script: `check.mjs`

Para lo que las reglas no expresan, escribe un `check.mjs` en lugar de `check.json` (uno de los dos, no ambos):

```js
export function check({ answer, taskDir }) {
  const lines = answer.trim().split('\n');
  const ok = lines.length === 3;
  return { pass: ok, passed: ok ? 1 : 0, total: 1, message: `${lines.length} líneas` };
}
```

Se ejecuta en el mismo sandbox que el calificador de Polyglot: sin red, escribe solo en una carpeta temporal, sin procesos hijos, con límite de tiempo. Recibe la respuesta como texto y una copia de la carpeta de la tarea. Devuelve `pass`, `passed`, `total` (≥ 1) y, si quieres, un `message` corto. Solo se cree un resultado completo y bien formado: `pass` verdadero exige `passed` igual a `total`; un script que falla, no termina o no devuelve nada cuenta como tarea fallida.

## Comprueba el set antes de usarlo

`validate-set` ejecuta tu criterio sobre `reference.txt`, sobre una respuesta vacía y sobre una absurda:

- **Error** si la referencia no pasa su propio criterio, si el criterio acepta la respuesta vacía o una absurda (demasiado laxo), o si un archivo del set no se puede leer.
- **Aviso** si hay menos de 10 tareas, si una regla `contains` usa textos de uno o dos caracteres, si todas las tareas esperan lo mismo, si una tarea no tiene `reference.txt`, si un nombre parece contener datos personales o si `public` está en `true`.

Con errores devuelve 1; con solo avisos, 0.

### Cuántas tareas

Con menos de 10, una tarea pesa más de un 10 % y el resultado se mueve por azar. Para comparar modelos, busca varias decenas y repite cada una (`reps`). Cuanto más parecidas a lo que harás de verdad, mejor.

### Qué hace bueno un criterio

- Comprueba lo que importa y nada más: si pides un número, no exijas la frase exacta.
- Que un modelo que responde siempre lo mismo no acierte todo.
- Que el criterio no acepte una respuesta que debería rechazar. Prueba con respuestas casi correctas.

## Lanzarlo

Un set se usa como cualquier suite. En un experimento:

```json
{
  "name": "facturas-qwen4",
  "suites": [{ "id": "mis-facturas", "tasks": "default" }],
  "reps": 3,
  "timeLimitSec": 600,
  "fixed": { "model": "ollama/qwen4-bench:35b-a3b-nvfp4", "thinking": "medium", "autoReply": false, "prompt": "solve", "commandTimeoutSec": 600 },
  "variable": "preset",
  "values": ["bare"],
  "reference": "bare"
}
```

`prompt` admite `solve` y `solve-tmp`. El TUI también lista los sets, marcados con `[set]`. El hash del set se guarda en el manifiesto: si editas una tarea, no se puede reanudar una serie anterior ni mezclar sus resultados; usa otro nombre.

## Privacidad

Un set es **privado** salvo que pongas `"public": true` en su `set.json`. Con un set privado, el informe de `compare` no incluye los prompts, las respuestas esperadas ni las reglas (solo cifras y los nombres de las tareas), y `report --publish` se niega a publicar. Con `"public": true`, el informe muestra el prompt y un resumen de las reglas de cada tarea (nunca `reference.txt`) y se puede publicar.

Todo lo demás pasa en tu equipo: el modelo es local y el banco no envía nada fuera.

## Qué no hace (todavía)

Un modelo que juzgue respuestas libres, criterios en Python, conversaciones de varios turnos, importar conjuntos públicos de datos y un editor gráfico. Está apuntado en la [deuda técnica](deuda-tecnica.md#dt-5-lo-que-los-sets-propios-no-cubren-todavía).
