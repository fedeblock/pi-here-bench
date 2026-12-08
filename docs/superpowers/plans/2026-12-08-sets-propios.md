# Sets de tareas propios: plan de implementación

> **Para quien ejecute:** usa superpowers:subagent-driven-development (recomendado) o superpowers:executing-plans. Los pasos usan casillas (`- [ ]`).

**Objetivo:** que el usuario defina sus propias tareas y su criterio de corrección en `sets/<id>/` y las lance, compare y valide como cualquier suite incluida.

**Arquitectura:** un set se registra como una suite más: `src/sets/` construye el objeto suite genérico (carga de tareas, prompt, carpeta de trabajo, calificador) y `src/suites.mjs` lo resuelve por id desde `sets/`. El criterio es declarativo (`check.json`, reglas) o un `check.mjs` que corre en el sandbox del calificador de Polyglot. `new-set` y `validate-set` son órdenes nuevas del CLI; `compare` y `report --publish` respetan el campo `public`.

**Tecnología:** Node ≥ 20.12, sin dependencias nuevas, `node:test`.

**Diseño:** `docs/superpowers/specs/2026-12-08-sets-propios-design.md`.

## Restricciones globales

- Pruebas: `npm test` (`node --test test/*.test.mjs`). Sin red ni modelo real en las pruebas.
- Mensajes del programa en español con los términos del proyecto (banco, ejecución, rama, prompt, hash, grader); identificadores en inglés.
- Id de set: `^[a-z0-9][a-z0-9-]{0,39}$`, y no puede ser `codegolf-js` ni `polyglot-js`. Id de tarea: el mismo patrón (sin `/`, `.` ni `..`).
- Archivo de respuesta por defecto: `answer.txt`. Se lee como UTF-8, hasta 1 MiB; más que eso no pasa.
- Hash del set: sha256 sobre las rutas relativas ordenadas y el contenido de todos sus archivos, sin `.DS_Store`.
- `public` por defecto `false`. Con `false`, nada del contenido del set (prompt, respuesta esperada, reglas) llega al HTML de `compare`, y `report --publish` se niega.
- `sets/` va en `.gitignore`.
- Una sola ejecución del banco a la vez; las pruebas no usan la GPU.

## Review Focus

Lo que el diseño implica y las pruebas de cada tarea deben fijar:

1. Un `check.json` roto en una sola tarea se rechaza antes de empezar, nombrando la tarea; no cae a mitad de un experimento (Tareas 2 y 6).
2. Respuesta ausente, vacía, binaria o enorme: no pasa y no rompe el banco (Tareas 1 y 3).
3. Ids de tarea con `..`, `/` o mayúsculas se rechazan antes de tocar el sistema de archivos (Tarea 2).
4. Un `check.mjs` que no termina, escribe fuera de su carpeta o imprime un resultado falso queda contenido y su resultado falso no se cree (Tarea 4).
5. Un set privado no filtra su contenido al HTML (búsqueda del texto en el informe) ni se publica, y un set editado entre ejecuciones se rechaza por su hash (Tareas 3, 7 y 8).

---

### Tarea 1: reglas declarativas

**Archivos:** crear `src/sets/rules.mjs`, `test/sets-rules.test.mjs`.

**Interfaces:**
- Produce: `class SetError extends Error` · `parseRules(json: unknown): Rule[]` (lanza `SetError` con la regla y el motivo) · `runRules(rules: Rule[], answer: string): { pass: boolean, passed: number, total: number, failed: { index: number, type: string, why: string }[] }`.
- Formato: `{ "rules": [ ... ] }`. Cada regla cuenta 1 en `total`. Reglas y campos exactos:
  - `{"type":"text","expected":s,"normalize":["trim","lowercase","collapse-spaces"]?}`
  - `{"type":"choice","options":[s,...],"expected":s}`: toma la primera palabra de la respuesta, sin mayúsculas ni espacios; debe estar en `options` y ser `expected`.
  - `{"type":"number","expected":n,"abs":n?,"rel":n?}`: acepta `3.5` y `3,5`; sin tolerancia es igualdad exacta.
  - `{"type":"json","fields":{"a.b":{"type":"text|number|contains", ...}}}`: la respuesta es JSON; rutas con puntos; los campos de más se ignoran.
  - `{"type":"contains","all":[s]?,"none":[s]?,"ignoreCase":bool?}`
  - `{"type":"regex","pattern":s,"flags":s?}`
- Una respuesta ilegible (JSON roto, sin número) hace fallar esa regla; no lanza.

- [ ] **Paso 1: pruebas que fallan.** `rules: text exacto y normalizado`, `rules: choice acepta "b)" y rechaza fuera de opciones`, `rules: number con coma y tolerancia abs y rel`, `rules: json por campo y campos extra ignorados`, `rules: json roto no lanza y falla`, `rules: contains all/none con ignoreCase`, `rules: regex con flags`, `rules: respuesta vacía falla toda regla de contenido`, `parseRules: tipo desconocido, regex inválida y expected ausente lanzan SetError con el índice`, `runRules cuenta passed y total y lista failed`.
- [ ] **Paso 2:** `node --test test/sets-rules.test.mjs`. Esperado: FALLA (módulo ausente).
- [ ] **Paso 3:** implementar `src/sets/rules.mjs` con las firmas de arriba.
- [ ] **Paso 4:** misma orden. Esperado: PASA. Suite completa verde.
- [ ] **Paso 5:** commit `feat: reglas declarativas de los sets`.

### Tarea 2: carga, hash y prompt del set

**Archivos:** crear `src/sets/load.mjs`, `test/sets-load.test.mjs`.

**Interfaces:**
- Consume: `parseRules`, `SetError` (Tarea 1).
- Produce:
  - `checkSetId(id: string): string` (lanza `SetError` si no cumple el patrón o es una suite incluida).
  - `hashSet(dir: string): string`.
  - `loadSetMeta(dir): { id, title, description, answerFile, public }` (de `set.json`; `answerFile` por defecto `answer.txt`, un nombre simple sin `/`; `public` solo `true` si es el booleano `true`).
  - `listSetTasks(dir): string[]` (carpetas de `tasks/` válidas, ordenadas; o `set.json.tasks` si existe).
  - `loadSetTask(dir, taskId): SetTask` con `SetTask = { id, name, promptText, answerFile, rules: Rule[] | null, script: boolean, hasReference: boolean }`. Exige `prompt.md` y exactamente uno de `check.json` o `check.mjs`.
  - `PROMPT_VERSION = 1` · `buildSetPrompt(task, variant = 'solve'): string` con variantes `solve` y `solve-tmp` (la misma línea de `$TMPDIR` de las otras suites); otra variante lanza.

- [ ] **Paso 1: pruebas que fallan.** `checkSetId acepta "mi-set" y rechaza "Mi", "../x", "codegolf-js" y 41 caracteres`; `hashSet cambia al editar un archivo, no cambia con .DS_Store y no depende del orden`; `loadSetMeta: valores por defecto y public solo con true booleano`; `loadSetMeta: answerFile con "/" lanza`; `listSetTasks ordena y rechaza ids con "..", mayúsculas o "/"`; `loadSetTask: lee prompt, reglas y hasReference`; `loadSetTask: sin check.json ni check.mjs, o con los dos, lanza nombrando la tarea`; `loadSetTask: check.json roto lanza con el id de la tarea`; `buildSetPrompt: incluye el prompt de la tarea y el archivo de respuesta, nunca la respuesta esperada ni las reglas`; `buildSetPrompt: solve-tmp añade la línea de $TMPDIR`; `buildSetPrompt: variante desconocida lanza`.
- [ ] **Paso 2:** `node --test test/sets-load.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar `src/sets/load.mjs`. El texto genérico del prompt dice qué se pide, dónde leer las entradas (`files/` copiado a la carpeta de trabajo) y que la respuesta va en `./<answerFile>` y solo ese archivo se califica.
- [ ] **Paso 4:** misma orden. Esperado: PASA. Suite completa verde.
- [ ] **Paso 5:** commit `feat: carga, hash y prompt de los sets`.

### Tarea 3: la suite genérica y su registro

**Archivos:** crear `src/sets/suite.mjs`, `test/sets-suite.test.mjs`; modificar `src/suites.mjs`, `src/preflight.mjs` (líneas 88-111 y 440), `src/experiment.mjs` (línea 68), `bin/pi-here-bench.mjs` (línea 158 y arranque), `src/tui/app.mjs` (línea 79), `.gitignore`.

**Interfaces:**
- Consume: Tareas 1 y 2.
- Produce en `src/sets/suite.mjs`: `makeSetSuite(dir): Suite` con el contrato de `src/suites.mjs` (`defaultTasks`, `hashSuite`, `loadTask`, `buildPrompt`, `promptVersion`, `gradeFn`, `solutionFile`, `usesRhino: false`, `prepareWork`, `readAllow: () => []`, `prompts: ['solve','solve-tmp']`) más `kind: 'set'` y `public: boolean`.
  - `prepareWork(workDir, task, suiteDir)` copia `tasks/<id>/files/` a la carpeta de trabajo si existe; nunca copia `check.*`, `reference.*` ni `prompt.md`.
  - `gradeFn(answerPath, task, opts)` devuelve `{ pass, testsPassed, testsTotal, bytes, slow: false, reason? }`. Con reglas llama a `runRules`; con `check.mjs` delega en la Tarea 4. Archivo ausente, vacío, de más de 1 MiB o con bytes nulos: `pass: false`, `reason`.
- Produce en `src/suites.mjs`: `configureSets(setsDir: string): void` · `findSuite(id): Suite | undefined` · `getSuite(id)` (sin cambios de firma; ahora resuelve sets) · `suiteDirOf(root: string, id: string): string` (`data/suites/<id>` o `sets/<id>`) · `listSuites(): { id, taskCount, kind }[]`.

- [ ] **Paso 1: pruebas que fallan.** `una suite de set expone el contrato completo`; `defaultTasks sale de las carpetas`; `prepareWork copia files/ y no copia check, reference ni prompt`; `gradeFn: respuesta correcta pasa con testsPassed = testsTotal`; `gradeFn: respuesta ausente, vacía, binaria y de 2 MiB no pasan y no lanzan`; `getSuite resuelve un set tras configureSets y lanza para un id desconocido nombrando sets/`; `un set no puede llamarse como una suite incluida`; `suiteDirOf distingue data/suites de sets`; `listSuites incluye los sets con su kind`; `el preflight rechaza un set editado desde el hash guardado` (reutiliza el caso de la suite cambiada); `un experimento con prompt "solve-tmp" es válido para un set`.
- [ ] **Paso 2:** `node --test test/sets-suite.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar `src/sets/suite.mjs` y los cambios de `suites.mjs`. En `preflight.loadSuites` y `bin` usar `suiteDirOf`; el mensaje de «suite no importada» para un set dice «El set `<id>` no existe en sets/». Un set no tiene `suite.json`: `loadSuites` calcula su hash con `hashSuite(dir)` en cada ejecución y el manifiesto (como en las demás suites) detecta el cambio al reanudar. `experiment.mjs` usa `findSuite(id)?.prompts`. `bin` llama a `configureSets(join(ROOT, 'sets'))` al arrancar. Añadir `sets/` a `.gitignore`.
- [ ] **Paso 4:** misma orden y `npm test`. Esperado: PASA, sin regresiones.
- [ ] **Paso 5:** commit `feat: los sets se registran como suites`.

### Tarea 4: criterio por script (B)

**Archivos:** crear `src/sets/check-script.mjs`, `src/sets/check-harness.mjs`, `test/sets-check-script.test.mjs`; modificar `src/sets/suite.mjs`.

**Interfaces:**
- Consume: `polyglotGraderProfile(workDir, modulesDir, nodeBin, opts)` de `src/sandbox.mjs`, `sweep` de `src/sweep.mjs`.
- Produce: `runCheckScript({ taskDir, answerPath, node = process.execPath, timeLimitMs = 30000, signal }): Promise<{ pass, passed, total, message?, reason? }>`.
- El arnés (`check-harness.mjs`, del banco) importa `check.mjs` de la copia temporal, lo llama con `{ answer, taskDir }` y escribe el resultado en una línea `__PHB_<nonce>__{json}` en la salida estándar; el `nonce` viene por una variable de entorno y no se le da a `check.mjs`. Solo se cree esa línea y solo si el proceso sale con 0; un resultado sin ella, mal formado o con `passed > total` es `pass: false`, `reason: 'sin_resultado'`.
- Se ejecuta en una carpeta temporal con copia de la carpeta de la tarea y de la respuesta, bajo el perfil del calificador de Polyglot (sin red, escritura solo en la carpeta temporal, sin procesos hijos), con límite de tiempo y barrido de procesos.

- [ ] **Paso 1: pruebas que fallan.** `un check.mjs correcto devuelve pass y los contadores`; `un check.mjs que lanza o devuelve algo mal formado no pasa (sin_resultado)`; `un check.mjs que no termina se mata en el límite (reason tiempo) y no deja procesos`; `un check.mjs que intenta escribir fuera de su carpeta no lo consigue`; `un check.mjs que imprime una línea falsa con otro nonce no la hace creíble`; `la respuesta es un dato: no se evalúa aunque contenga código`; `un check.mjs solo ve la copia de la tarea, no el resto de sets`.
- [ ] **Paso 2:** `node --test test/sets-check-script.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar y conectar `gradeFn` de las tareas con `script: true`.
- [ ] **Paso 4:** misma orden y `npm test`. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: criterio por script en el sandbox del calificador`.

### Tarea 5: `new-set` y plantillas

**Archivos:** crear `src/sets/templates.mjs`, `test/sets-templates.test.mjs`; modificar `bin/pi-here-bench.mjs` (uso y despacho).

**Interfaces:**
- Consume: `checkSetId`, `loadSetMeta`, `loadSetTask`.
- Produce: `TEMPLATES: string[]` (`extraccion`, `opcion-multiple`, `pregunta-sobre-documentos`, `traduccion`) · `writeTemplate(destDir, id, template): string[]` (archivos creados) · CLI `pi-here-bench new-set <id> --template <t> [--sets <carpeta>]` (código 0; error y 1 si el set ya existe, la plantilla no existe o el id no vale).
- Cada plantilla crea dos tareas que funcionan, con `reference.txt`, comentarios en `set.json` (como campo `_ayuda`) y `public: false`. `pregunta-sobre-documentos` trae una tarea con un documento en `files/`; `extraccion` usa la regla `json`; `opcion-multiple`, la regla `choice`.

- [ ] **Paso 1: pruebas que fallan.** `cada plantilla produce un set que carga sin errores`; `new-set no sobrescribe un set existente`; `new-set con plantilla o id inválidos devuelve 1 con mensaje claro`; `las plantillas nacen privadas (public false)`; `new-set --sets escribe en la carpeta indicada`.
- [ ] **Paso 2:** `node --test test/sets-templates.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar `templates.mjs` y el comando.
- [ ] **Paso 4:** misma orden y `npm test`. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: new-set con cuatro plantillas`.

### Tarea 6: `validate-set`

**Archivos:** crear `src/sets/validate.mjs`, `test/sets-validate.test.mjs`; modificar `bin/pi-here-bench.mjs`.

**Interfaces:**
- Consume: `loadSetMeta`, `listSetTasks`, `loadSetTask`, `runRules`, `runCheckScript`, `buildSetPrompt`.
- Produce: `validateSet(dir, { node }?): Promise<{ errors: string[], warnings: string[], tasks: number }>` y `formatValidation(result): string` · CLI `pi-here-bench validate-set <id> [--sets <carpeta>]`: imprime el resultado; código 1 si hay errores, 0 si solo avisos.
- Errores: estructura o regla inválida (con el id de la tarea); `reference.txt` que **no pasa**; respuesta vacía que **pasa**; una respuesta absurda (texto fijo `zzz-no-responde-zzz`) que **pasa**.
- Avisos: menos de 10 tareas; `contains` con textos de 1 o 2 caracteres; todas las tareas con igual respuesta esperada; tareas sin `reference.txt` (no se puede comprobar el criterio); ids que parecen datos personales (contienen un dígito de 6 o más cifras o `@`); `public: true` presente (recordar que el informe incluirá el contenido).

- [ ] **Paso 1: pruebas que fallan.** `un set limpio no da errores`; `reference que no pasa es un error nombrando la tarea`; `un criterio que acepta la respuesta vacía es un error de criterio laxo`; `contains con "a" da aviso`; `menos de 10 tareas da aviso, 10 o más no`; `tarea sin reference da aviso y no error`; `check.json roto da error con el id de la tarea y no detiene la validación de las demás`; `con check.mjs también comprueba reference, vacía y absurda`; `el CLI devuelve 1 con errores y 0 con solo avisos`; `las plantillas de new-set validan sin errores`.
- [ ] **Paso 2:** `node --test test/sets-validate.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** misma orden y `npm test`. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: validate-set avisa de criterios laxos`.

### Tarea 7: privacidad del informe y de la publicación

**Archivos:** modificar `src/compare/reference.mjs`, `src/compare/assemble.mjs`, `src/compare/command.mjs`, `bin/pi-here-bench.mjs` (`report --publish`), `src/tui/screens.mjs` y `src/tui/app.mjs` (listado); pruebas en `test/compare-reference.test.mjs`, `test/compare-command.test.mjs`, `test/report.test.mjs`.

**Interfaces:**
- Consume: `findSuite`, `suiteDirOf`, `loadSetMeta` (`public`).
- `loadReference` recibe además `setsDir`; para un id de set privado devuelve `{ source: 'set privado', note: 'sin referencia (set privado)', byTask: {} }`; para uno `public: true` incluye el prompt de la tarea y un resumen legible de sus reglas (nunca `reference.txt`).
- `report --publish` se niega con un mensaje que nombra el set si alguna suite del manifiesto es un set con `public` distinto de `true` o que ya no existe.
- El listado del menú de terminal muestra los sets con la etiqueta `set`.

- [ ] **Paso 1: pruebas que fallan.** `reference de un set privado no incluye prompt, reglas ni respuestas`; `un set público incluye el prompt y las reglas pero no reference.txt`; `compare con un set privado: el HTML no contiene un texto centinela del prompt, de las reglas ni de reference.txt`; `report --publish se niega con un set privado y con un set borrado`; `el menú de terminal lista los sets`.
- [ ] **Paso 2:** ejecutar esos archivos de prueba. Esperado: FALLA.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** misma orden y `npm test`. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: los sets privados no salen en informes ni publicaciones`.

### Tarea 8: una ejecución completa con un set

**Archivos:** crear `test/sets-experiment.test.mjs`.

**Interfaces:** consume el arnés de `test/runner.test.mjs` (`test/fake-pi.mjs`, `test/fake-ollama.mjs`) y las Tareas 1-7.

- [ ] **Paso 1: prueba que falla.** `un experimento con un set de dos tareas corre de extremo a extremo con el pi falso: una tarea pasa y otra no, el record guarda testsPassed/testsTotal y el manifiesto lleva el id y el hash del set`; `editar el set entre dos ejecuciones detiene la reanudación nombrando el hash`; `compare de esa serie agrupa por hash y no filtra el prompt (centinela)`; `una respuesta que el pi falso escribe en el archivo de respuesta se guarda como copia y se califica`.
- [ ] **Paso 2:** `node --test test/sets-experiment.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** corregir lo que salga (no debería hacer falta código nuevo; si hace falta, se registra como ajuste de la tarea correspondiente).
- [ ] **Paso 4:** `npm test` completa. Esperado: PASA, sin regresiones en las suites incluidas.
- [ ] **Paso 5:** commit `test: ejecución de extremo a extremo con un set propio`.

### Tarea 9: documentación

**Archivos:** crear `docs/disena-tu-set.md`, `docs/disena-tu-set.en.md`; modificar `README.md`, `README.en.md` (enlace y respuesta de las preguntas frecuentes: pasa de «lo siguiente» a «ya puedes»), `docs/guia-de-uso.md`, `docs/guia-de-uso.en.md` (órdenes nuevas), `docs/deuda-tecnica.md` (Python y modelo juez como pendientes).

- [ ] **Paso 1:** escribir la guía «Diseña tu propio set»: estructura de carpeta, las reglas con un ejemplo de cada una, `check.mjs`, plantillas, qué hace `validate-set`, cuántas tareas hacen falta, qué evita un buen criterio, el campo `public`, y la advertencia de que un buen resultado en un set propio no prueba aptitud clínica o legal. Los nombres de tarea los elige el autor y no deben delatar datos.
- [ ] **Paso 2:** actualizar README y guías; el README deja de decir «los sets propios son lo siguiente».
- [ ] **Paso 3:** `python3` o equivalente: comprobar que todos los enlaces relativos y anclas de los `.md` existen; `npm test` verde.
- [ ] **Paso 4:** commit `docs: guía para diseñar tu propio set`.
