# Sets de tareas propios

**Fecha:** 2026-12-08. **Estado:** borrador para aprobar.

## Intención

Quien usa el banco tiene que poder definir sus propias tareas y **fijar él mismo el criterio** de qué es una respuesta correcta. El banco ofrece la plataforma y sugerencias, no criterios cerrados. Así se podrán medir modelos locales en RAG, traducción, documentos sensibles o información médica, con datos que no salen del equipo, con las mismas métricas, grupos comparables e informe que ya tienen code golf y Polyglot.

**Por qué ahora:** hoy solo hay dos suites de programación; lo que más interesa a quien necesita modelos locales (privacidad) es justo lo que no se puede medir.

## Objetivos

1. Un set es una carpeta que el usuario escribe a mano: tareas, ficheros de entrada y criterio de corrección.
2. Se lanza como cualquier suite: `suites: [{ "id": "mi-set" }]` en un experimento, o desde el menú de terminal.
3. Dos formas de expresar el criterio: **A) declarativa** (sin código) y **B) un script** de Node.
4. **Sugerencias:** `new-set` crea un set de ejemplo que funciona desde plantillas; `validate-set` comprueba el set y avisa de criterios demasiado laxos.
5. `compare` y `report` funcionan igual, y por defecto **no sacan nada del contenido del set** (prompts, respuestas esperadas) fuera de la máquina.

## No objetivos y anti-objetivos

- **Fuera de esta etapa:** modelo juez para texto libre (C), scripts en Python, tareas de varios turnos, importar datasets públicos, un editor gráfico de sets.
- **Anti-objetivo 1:** que el contenido del usuario llegue al HTML, al CSV publicado o al repositorio sin que él lo decida.
- **Anti-objetivo 2:** que un set ajeno ejecute código fuera del sandbox.
- **Anti-objetivo 3:** dar una falsa sensación de rigor. Un criterio laxo (por ejemplo «contiene la palabra sí») debe avisarse, no aceptarse en silencio.

## Enfoques considerados

| Enfoque | Qué es | Pros y contras |
|---|---|---|
| **A. Declarativo** | El criterio es datos: la respuesta esperada y una regla elegida de una lista. | Fácil de escribir y de auditar; el criterio se lee en el informe. Se queda corto con criterios que no caben en una regla. |
| **B. Script** | Un `check.mjs` que lee la respuesta y devuelve pasa o no pasa. | Cubre cualquier criterio. Es código que hay que escribir bien y ejecutar con cuidado. |
| **C. Modelo juez** | Otro modelo puntúa con una rúbrica. | Sirve para texto libre, pero la nota pasa a depender del juez. |

**Elegido (por el usuario):** A como base y B como salida de emergencia. C queda aplazado.

## Diseño

### Estructura de un set

```
sets/<id>/
  set.json                 título, descripción, archivo de respuesta, public
  tasks/<tarea>/
    prompt.md              lo que se le pide al modelo (público)
    files/                 entradas que recibe: documentos, datos (opcional)
    check.json             criterio declarativo (oculto al modelo)
    check.mjs              o criterio por script (oculto)
    reference.txt          respuesta correcta del autor, para validate-set (oculta)
```

`sets/` va en `.gitignore`: los datos del usuario no se commitean por accidente. `<id>` es `[a-z0-9-]`, hasta 40 caracteres, y no puede coincidir con una suite incluida.

### El contrato con el modelo

El modelo trabaja en una carpeta con `files/` copiado y debe **escribir su respuesta en el archivo de respuesta** (`answer.txt` por defecto; `set.json` puede fijar otro, por ejemplo `answer.json`). Solo ese archivo se califica. El prompt genérico lo dice y añade el de la tarea; tiene las variantes `solve` y `solve-tmp` como las otras suites. *Decisión mía:* archivo y no el último mensaje del chat, porque ya se guardan copias del archivo en cada escritura y la corrección por copias (pasa si alguna copia pasó) sigue funcionando igual.

### Criterio declarativo (A)

`check.json` es una lista de reglas; la tarea pasa si pasan **todas**, y se registra cuántas pasaron (`testsPassed` de `testsTotal`).

| Regla | Qué comprueba | Opciones |
|---|---|---|
| `text` | La respuesta es igual al texto esperado | `normalize`: `trim`, `lowercase`, `collapse-spaces` |
| `choice` | La respuesta es una de las opciones y es la correcta | `options`, `expected` |
| `number` | Un número con tolerancia | `expected`, `abs` o `rel` |
| `json` | Campos concretos de un JSON | por campo: `text`, `number`, `contains` |
| `contains` | Debe contener todo lo de `all` y nada de `none` | `ignoreCase` |
| `regex` | Coincide con una expresión | `flags` |

Una respuesta que no se puede leer (JSON roto, número ausente) no pasa; no es un fallo del banco.

### Criterio por script (B)

`check.mjs` exporta `check({ answer, taskDir })` y devuelve `{ pass, passed, total, message? }`. Se ejecuta con el mismo tipo de sandbox que el calificador de Polyglot: sin red, sin escribir fuera de una carpeta temporal, con límite de tiempo, y el resultado solo se cree si viene por el canal del banco (no por la salida estándar de la respuesta). Lee la respuesta como datos; no se evalúa. *Decisión mía:* solo Node en esta etapa, porque reutiliza el sandbox ya revisado; Python es un trabajo aparte con su propio perfil.

### Sugerencias

- **`new-set <id> --template <t>`** crea `sets/<id>/` con dos tareas de ejemplo que funcionan y comentarios: plantillas `extraccion` (JSON), `opcion-multiple`, `pregunta-sobre-documentos` (RAG) y `traduccion`.
- **`validate-set <id>`** comprueba, sin usar el modelo:
  1. La estructura y que cada regla es válida.
  2. Que `reference.txt` **pasa** el criterio de cada tarea.
  3. Que una respuesta vacía y una absurda **no pasan**. Si pasan, avisa: criterio demasiado laxo.
  4. Avisos: menos de 10 tareas (los intervalos serán anchos), `contains` con textos de 1 o 2 caracteres, todas las tareas con la misma respuesta esperada, tareas sin `reference.txt`, nombres de tarea que parecen datos personales.
  Los errores terminan con código distinto de 0; los avisos no.

### Hash, grupos y manifiesto

El hash del set se calcula sobre todos sus archivos (excepto `.DS_Store`) y se recalcula en cada ejecución, igual que en las otras suites. Un set cambiado a mitad de una serie se rechaza. El manifiesto guarda el id, el hash, la versión del prompt genérico y las tareas. Con ello `compare` forma grupos comparables sin cambios.

### Privacidad: el campo `public`

`set.json` tiene `public` (por defecto `false`). Con `false`:
- `compare` **no escribe** en el HTML los prompts, las respuestas esperadas ni las reglas del set: la tarea sale «sin referencia (set privado)».
- `report --publish` se niega a publicar ese set.
- Siguen en el informe los nombres de tarea y los números; la documentación avisa de que los nombres de tarea los elige el autor y no deben delatar datos.
Con `true`, el autor decide que el contenido puede verse y el informe lo incluye como hace con las suites incluidas.

*Decisión mía a confirmar:* el valor por defecto es privado.

### Qué toca el código

- Un registro que, además de las suites incluidas, resuelve `sets/<id>/` y construye la suite genérica (carga de tareas, prompt, preparación de la carpeta, calificador, hash).
- `preflight` y el ejecutor: dejan de asumir que la carpeta de una suite es `data/suites/<id>`.
- `compare/reference.mjs`: respeta `public`.
- `report --publish`: se niega con sets privados.
- El menú de terminal: lista también los sets.
- Dos órdenes nuevas: `new-set` y `validate-set`.

## Pruebas

Cada regla con casos que pasan, fallan y están rotos; el cargador y el hash; `validate-set` con un set limpio y otro con cada defecto; las plantillas validan limpias; un experimento completo con un set contra el Ollama falso del ensayo; `compare` con un set privado no filtra su contenido (búsqueda del texto en el HTML); un `check.mjs` hostil (escribe fuera, abre red, no termina) queda contenido y no puede falsificar el resultado.

## Documentación

Guía «Diseña tu propio set» con una plantilla paso a paso, la lista de reglas, cómo elegir tareas y cuántas hacen falta, qué evita un buen criterio y una advertencia explícita: **un buen resultado en un set propio no prueba aptitud clínica o legal**. Se añade al índice del README.

## Lo que queda al constructor

Los mensajes exactos, el formato de la salida de `validate-set`, los nombres de los campos internos y el texto de las plantillas.
