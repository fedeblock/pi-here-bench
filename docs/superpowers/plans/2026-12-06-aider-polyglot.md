# Suite Aider Polyglot (JavaScript) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Una segunda suite, `polyglot-js` (48 ejercicios de Aider Polyglot en JavaScript), que corre con la misma mecánica de experimentos que `codegolf-js`, y las cuatro series con ella.

**Architecture:** Un registro de suites (`src/suites.mjs`) reúne lo que hoy está fijo a codegolf: tareas por defecto, carga de una tarea, enunciado, calificador, nombre del archivo que entrega el modelo y qué necesita el entorno. `experiment`, `runenv`, `runner`, `driver` y `preflight` preguntan al registro. La suite nueva (`src/polyglot/`) trae su importador (tarball del commit fijado), su enunciado y su calificador (Jest sin red en un sandbox propio).

**Tech Stack:** Node ≥20.12 (`node --test`), Jest 29 y Babel instalados una vez en `data/suites/polyglot-js/deps/node_modules`, `sandbox-exec`, `tar`.

**Spec:** `docs/superpowers/specs/2026-12-06-aider-polyglot-design.md`

## Global Constraints

- Rama `polyglot` (ya creada desde `main`). Textos del programa, documentos y commits en español.
- Commit de origen fijo: `7e0611e77b54e2dea774cdc0aa00cf9f7ed6144f`, descargado de `https://codeload.github.com/Aider-AI/polyglot-benchmark/tar.gz/<commit>` con `User-Agent: generic-client`. Solo `javascript/exercises/practice/*`. Nada de ello se versiona ni se publica.
- 48 ejercicios (los 49 menos `ledger`: su esqueleto ya pasa los 11 tests): `affine-cipher alphametics beer-song binary book-store bottle-song bowling complex-numbers connect food-chain forth go-counting grade-school grep house killer-sudoku-helper list-ops meetup ocr-numbers palindrome-products parallel-letter-frequency phone-number pig-latin poker promises queen-attack rational-numbers react rectangles resistor-color-trio rest-api robot-name say scale-generator simple-linked-list space-age state-of-tic-tac-toe sum-of-multiples tournament transpose triangle twelve-days two-bucket variable-length-quantity word-search wordy zebra-puzzle zipper`.
- El comportamiento y los resultados de `codegolf-js` no cambian: los 436 tests actuales siguen pasando en cada tarea.
- Sin internet salvo en `import polyglot` (descarga y `npm install`). Calificación sin red.
- El modelo nunca recibe el `*.spec.js`, `.meta/` ni `tests.toml`. Los `xtest`/`xit`/`xdescribe`/`.skip` del spec se activan al calificar.
- No se actualiza `pi`, Ollama, Node ni macOS, y no se cambia el código del banco mientras corra una serie.

## Comprobado antes de implementar (2026-12-06)

Con el tarball real, `npm install --ignore-scripts` (13 s, 579 paquetes, 118 MB): los 49 `package.json` tienen las mismas dependencias; los 49 tienen un único archivo de solución y un único spec; los 49 tienen `babel.config.js` y los 49 specs usan alguna forma de omitir tests. Con `node node_modules/jest/bin/jest.js --silent`, sin sandbox y con `node_modules` enlazado: la solución de referencia (`.meta/proof.ci.js`) pasa los 49, todos sus tests, en ≤3 s cada uno; el esqueleto falla 47 (pasa `ledger`, y `promises` no llega a correr). El reescrito que activa los tests funciona con `perl -pi -e 's/\bxtest\(/test(/g; s/\bxit\(/it(/g; s/\bxdescribe\(/describe(/g; s/\b(test|it|describe)\.skip\(/$1(/g'`.

## Review Focus

- El calificador de codegolf y sus huellas no deben cambiar: los experimentos de codegolf deben dar el mismo manifiesto salvo la huella del banco (Tarea 1).
- Un modelo que escribe su propio `<ejercicio>.spec.js` o deja `node_modules` roto no debe alterar la calificación: se califica en carpeta limpia con solo su archivo de solución (Tarea 4).
- Un Jest colgado, o una salida enorme, no debe colgar el banco: límite de tiempo y de salida, y se mata el grupo de procesos (Tarea 4).
- Un ejercicio cuyo spec no llega a correr cuenta como no pasa, no como avería del banco (Tarea 4).
- Un enlace o archivo raro dentro de `node_modules` de la corrida no debe sacar la limpieza del entorno de la carpeta (Tarea 5).

---

### Task 1: Registro de suites (sin cambiar codegolf)

**Files:**
- Create: `src/suites.mjs`
- Modify: `src/experiment.mjs`, `src/runenv.mjs`, `src/runner.mjs`, `src/driver.mjs`, `src/preflight.mjs`, `bin/pi-here-bench.mjs`, `src/codegolf/grade.mjs` (solo `gradeSnapshots`)
- Test: `test/suites.test.mjs` (nuevo) y los existentes

**Interfaces:**
- Produces, en `src/suites.mjs`: `SUITES` (objeto por id) y `getSuite(id)` (lanza `BenchBreakdown` con «Suite desconocida `x`: solo están …» si no existe). Cada entrada tiene:
  - `defaultTasks: string[]`
  - `loadTask(suiteDir, id) → task` (la tarea lleva `id`, `name`, y lo que el enunciado y el calificador necesitan)
  - `buildPrompt(task, variant) → string`
  - `gradeFn(solutionPath, task, opts) → {pass, testsPassed, testsTotal, bytes, slow, reason?}` (la firma actual de `grade`)
  - `solutionFile: string` (`solution.js` en codegolf)
  - `usesRhino: boolean`
  - `prepareWork(workDir, task, suiteDir)`: deja en la carpeta de trabajo lo que el modelo recibe (en codegolf, nada)
  - `readAllow(suiteDir) → string[]`: carpetas extra que la corrida puede leer (en codegolf, `[]`)
  - `prompts: string[]` (variantes admitidas; codegolf `['golf','solve']`)

- [ ] **Step 1: Tests que fallan** en `test/suites.test.mjs`: `getSuite('codegolf-js')` devuelve `defaultTasks` igual a `DEFAULT_TASKS`, `solutionFile` `solution.js`, `usesRhino` true; `getSuite('x')` lanza con el mensaje de arriba. En `test/experiment.test.mjs`: una suite `polyglot-js` con `tasks: "default"` se resuelve a su lista (el test usa una entrada falsa del registro inyectada, porque la real llega en la Tarea 2); `fixed.prompt` que la suite no admite se rechaza con `ExperimentError`.
- [ ] **Step 2:** `npm test`; los nuevos fallan, el resto pasa.
- [ ] **Step 3:** Implementar `src/suites.mjs` con la entrada `codegolf-js` apoyada en los módulos actuales (`loadTask`, `buildPrompt`, `grade`). Hacer que `parseSuite` use `getSuite(id).defaultTasks` y que `parseFixed` compruebe `prompt` contra `suite.prompts` de las suites del experimento; `DEFAULT_TASKS` sigue exportado desde `experiment.mjs` para no romper tests.
- [ ] **Step 4:** Sustituir los usos fijos: `preflight.loadSuites` (`SUITE_IDS`, `loadTask`, mensaje de importación por suite), `runenv.prepareRun` (`buildPrompt` y `writeRhinoShim` solo si `usesRhino`; llamar a `prepareWork`; sumar `readAllow(suiteDir)` a la lectura permitida), `runner.makeConductor` (pasa `gradeFn` de la suite a `gradeSnapshots`), `driver` (`readSolution(workDir, file)` con `runEnv.solutionFile`; `snapshotStore` igual), `preflight` (jarras y `checkJava` solo si alguna suite usa Rhino; el manifiesto `grader.rhino` solo entonces). `gradeSnapshots`: `score` 0 y `testsTotal` desde `task.tests?.length ?? testsTotal del mejor` cuando la tarea no trae `bestSize`.
- [ ] **Step 5:** `npm test`. Esperado: 0 fallos. Comprobar además que `report resuelve-qwen4` imprime lo mismo que antes (`diff` contra la salida guardada).
- [ ] **Step 6:** Commit (`refactor: registro de suites, sin cambiar codegolf`).

### Task 2: Importador de Polyglot

**Files:**
- Create: `src/polyglot/import.mjs`, `src/polyglot/tasks.mjs`
- Modify: `bin/pi-here-bench.mjs` (`import polyglot`), `src/suites.mjs`
- Test: `test/polyglot-import.test.mjs`

**Interfaces:**
- Consumes: `hashSuite`-style hashing (misma idea: sha256 de rutas y contenidos, sin `suite.json` ni `deps/`).
- Produces: `src/polyglot/tasks.mjs` exporta `COMMIT` y `TASKS` (los 48 de Global Constraints). `importPolyglot({ dest, fetchFn?, tarball?, install? }) → { hash, tasks }` escribe `dest/tasks/<slug>/{task.json,spec.js,files/…}` y `dest/deps/{package.json,node_modules}`, `dest/suite.json` `{id:'polyglot-js', hash, commit, importedAt, jest}`. `loadTask(suiteDir, slug) → { id, name, instructions, solutionFile, specFile, files }`. Rechaza `slug` fuera de `TASKS`.

- [ ] **Step 1: Tests que fallan.** Con un tarball diminuto construido en el test (carpeta `javascript/exercises/practice/{bob,ledger}` con `.docs`, `.meta/config.json` y `proof.ci.js`, esqueleto, spec, `package.json`, `babel.config.js`; empaquetado con `tar`), `importPolyglot` con `install` falso: deja `bob` y no `ledger`; `task.json` trae `instructions` (introducción + instrucciones + anexo, en ese orden, separados por línea en blanco), `solutionFile`, `specFile`; `files/` trae el esqueleto, `package.json` y `babel.config.js`, y **no** el spec ni `.meta` ni `proof.ci.js`; el spec y la solución de referencia quedan en `tasks/bob/hidden/`; la huella cambia si cambia un archivo; falla si los `package.json` difieren en dependencias, si un ejercicio de `TASKS` falta, o si `files.solution` o `files.test` no tienen exactamente un archivo. Destino que ya existe y no es una suite: no se toca.
- [ ] **Step 2:** `npm test`; fallan los nuevos.
- [ ] **Step 3:** Implementar. Descargar el tarball (`fetchFn`), extraer con `tar -xzf … --strip-components=1 --include '*/javascript/*'` a una carpeta de paso (bsdtar no admite la ruta como argumento si lleva el directorio raíz), escribir la suite en un directorio aparte y moverlo al final (como `writeSuite` de codegolf), `npm install --no-audit --no-fund --ignore-scripts` en `deps/` con el `package.json` común (función `install` inyectable para los tests).
- [ ] **Step 4:** Registrar la suite en `src/suites.mjs` con `defaultTasks: TASKS` (y el resto de campos como stubs hasta las Tareas 3 a 5) y la orden `import polyglot` con `dest` `data/suites/polyglot-js`. `npm test`. Esperado: 0 fallos.
- [ ] **Step 5:** Commit (`feat: importador de Aider Polyglot`).

### Task 3: Enunciado

**Files:**
- Create: `src/polyglot/prompt.mjs`
- Test: `test/polyglot-prompt.test.mjs`

**Interfaces:**
- Produces: `PROMPT_VERSION` y `buildPrompt(task, variant = 'solve')`; la suite solo admite la variante `solve` (`prompts: ['solve']`).

- [ ] **Step 1: Test que falla.** El enunciado contiene el nombre del ejercicio, `task.instructions`, `./<solutionFile>` y la línea sobre Jest oculto («A hidden Jest test suite grades your solution; a solution that fails any test scores zero.»); no contiene `spec`, `proof`, `bytes`, ni «as few»; no menciona Rhino; dice cómo probar por su cuenta (`node node_modules/jest/bin/jest.js`, que el módulo usa `export` y que Jest lo traduce con Babel).
- [ ] **Step 2–3:** Fallar, implementar con el texto fijado por el test, pasar.
- [ ] **Step 4:** Conectar `buildPrompt` en `src/suites.mjs`. `npm test`. Commit (`feat: enunciado de Polyglot`).

### Task 4: Calificador con Jest sin red

**Files:**
- Create: `src/polyglot/grade.mjs`, `scripts/calibrate-polyglot.mjs`
- Modify: `src/sandbox.mjs` (`polyglotGraderProfile(workDir, depsDir, node)`), `src/suites.mjs`
- Test: `test/polyglot-grade.test.mjs`, `test/sandbox.test.mjs`

**Interfaces:**
- Produces: `grade(solutionPath, task, { suiteDir, timeLimitMs = 60000, signal, nodePath = process.execPath }) → { pass, testsPassed, testsTotal, bytes, slow, reason? }`, con `reason` en `{ 'tiempo', 'salida', 'sin_correr' }`. `unskip(specSource) → string` (el reescrito de Comprobado). `polyglotGraderProfile` permite ejecutar solo `node`, leer solo `workDir`, la carpeta de Node y `deps/node_modules`, escribir solo bajo `workDir`, sin red ni procesos hijos.
- Califica en carpeta nueva: archivo del modelo + spec reescrito + `package.json` y `babel.config.js` de la tarea + `node_modules` enlazado a `suiteDir/deps/node_modules`; `node node_modules/jest/bin/jest.js --runInBand --ci --silent --json --cacheDirectory=<workDir>/.jest-cache`, con `PATH` mínimo y `HOME` dentro de la carpeta. Pasa si `numFailedTests === 0 && numTotalTests > 0 && numRuntimeErrorTestSuites === 0`. Se mata el grupo de procesos al agotar el tiempo o pasar de 16 MiB de salida.

- [ ] **Step 1: Tests que fallan.** (a) `unskip` convierte `xtest(`, `xit(`, `xdescribe(`, `test.skip(`, `it.skip(`, `describe.skip(` y no toca `xtestX(` ni texto dentro de cadenas como `'xtest('`... (el test fija el caso límite que elijas y su porqué). (b) Con una `suiteDir` de prueba y un `nodePath`/`jest` falsos (script que imprime el JSON de Jest), `grade` devuelve `pass` y los contadores; con 1 fallo, `pass` false; con `numTotalTests` 0 o suite que no corre, `reason: 'sin_correr'`; con un script que no termina, `reason: 'tiempo'` y no deja procesos. (c) Pruebas del perfil, por comportamiento y con un Node real: bajo `polyglotGraderProfile`, `node -e` no puede leer un archivo fuera de las carpetas permitidas, no puede abrir una conexión TCP, y sí puede ejecutar un Jest mínimo. (d) Un spec con un test que lee un archivo de la carpeta del banco falla.
- [ ] **Step 2:** `npm test`; fallan los nuevos.
- [ ] **Step 3:** Implementar `src/polyglot/grade.mjs` y `polyglotGraderProfile` (a partir de `graderProfile`; ajustar por prueba hasta que Jest arranque: comprobarlo, no suponerlo). Conectar `gradeFn` en `src/suites.mjs`.
- [ ] **Step 4:** `scripts/calibrate-polyglot.mjs <suiteDir>`: para cada ejercicio, califica `hidden/proof.ci.js` (debe pasar) y el esqueleto de `files/` (debe fallar); imprime una tabla y sale con código 1 si algún ejercicio de `TASKS` incumple. Con la suite real importada: `node bin/pi-here-bench.mjs import polyglot && node scripts/calibrate-polyglot.mjs data/suites/polyglot-js`. Esperado: 48 de 48; cualquiera que no cumpla se saca de `TASKS` con su motivo anotado en el spec.
- [ ] **Step 5:** `npm test`. Commit (`feat: calificador de Polyglot con Jest en sandbox`).

### Task 5: Entorno de la corrida

**Files:**
- Modify: `src/suites.mjs` (`prepareWork`, `readAllow`, `solutionFile`), `src/runenv.mjs` si hiciera falta
- Test: `test/runenv.test.mjs`, `test/driver.test.mjs`

**Interfaces:**
- `prepareWork(workDir, task, suiteDir)` copia `files/` (esqueleto, `package.json`, `babel.config.js`) y crea `node_modules` como enlace a `suiteDir/deps/node_modules`; `readAllow(suiteDir)` devuelve `[suiteDir/deps/node_modules]` real; `solutionFile` es `task.solutionFile`.

- [ ] **Step 1: Tests que fallan.** `prepareRun` con una tarea de Polyglot: la carpeta de trabajo trae el esqueleto, `package.json`, `babel.config.js` y el enlace; no hay `shim` de rhino ni `spec`; `argv`/perfil leen `deps/node_modules`; `destroy()` borra la carpeta sin tocar el destino del enlace (que debe seguir completo). El driver toma las copias de `<solutionFile>` y no de `solution.js`.
- [ ] **Step 2–4:** Fallar, implementar, `npm test`.
- [ ] **Step 5: Prueba real**, sin modelo: con la suite importada, `prepareRun` de `bob`, y dentro del sandbox de la corrida (`sandbox-exec -f profile …`) ejecutar `node node_modules/jest/bin/jest.js` con un spec escrito a mano; debe correr. Si no, ajustar `readAllow` o el perfil (por comportamiento) y dejar el test que lo fija. Comprobar también que ahí no se puede leer `data/suites/polyglot-js/tasks/*/hidden`.
- [ ] **Step 6:** Commit (`feat: entorno de la corrida para Polyglot`).

### Task 6: Experimentos, humo y calibración

**Files:**
- Create: `experiments/polyglot-{qwen4,qwen38-adaptado,qwen38-mlx,inkling}.json`, `experiments/humo-polyglot-qwen4.json`
- Test: los de `experiment` (parseo de los cinco)

**Interfaces:** cada experimento: `suites: [{ "id": "polyglot-js", "tasks": "default" }]`, `reps: 1`, `timeLimitSec: 900`, `fixed`: `model` (el de su serie "resuelve"), `thinking: "medium"`, `autoReply: false`, `commandTimeoutSec: 600`; `variable: "preset"`, `values: ["bare"]`, `reference: "bare"`. El de humo: una tarea (`bob` no está en la lista: `affine-cipher`), `timeLimitSec` 600, modelo qwen4.

- [ ] **Step 1:** Crear los cinco; `parseExperiment` de cada uno en un test; `report` de cada uno dice `0/48` y `0/1`.
- [ ] **Step 2:** `npm test`. Commit (`feat: experimentos de Polyglot`).
- [ ] **Step 3 (GPU libre, `pi` cerrado, Songe en pausa):** `node bin/pi-here-bench.mjs run experiments/humo-polyglot-qwen4.json`. Comprobar en `report humo-polyglot-qwen4` y `results/…/runs/…/grading.json`: `tool_calls` > 0, hay copias, el calificador dio resultado (pasa o no pasa, no avería), `tests_total` > 0, y el manifiesto lista la suite con su huella y no tiene sección de Rhino. Si falla algo del banco: parar e informar.
- [ ] **Step 4:** Revisión manual de la corrida de humo: el modelo no pudo leer `hidden/` (buscar en `session.jsonl` accesos a esa ruta o a `spec`), y su archivo calificado es el de `snapshots/`.

### Task 7: Series (las cuatro, una tras otra)

- [ ] **Step 1:** Orden: qwen4, 3.8 adaptado, 3.8 MLX, inkling. En segundo plano, con la misma cadena que las series "resuelve" (cada una captura su salida, se detiene si no termina `completo`, descarga el modelo y espera 30 s entre una y otra).
- [ ] **Step 2:** Al terminar cada una, no tocar `src/`, `bin/` ni de rama. Al terminar las cuatro: `report` de cada una, revisión manual (`grep -rlE 'System\.exit|process\.exit' …/snapshots` no aplica aquí; buscar en las copias lecturas de `hidden`/`spec`, y los mensajes de `error_modelo`), y comparar aciertos, tiempo hasta terminar y tokens por segundo, sin interpretar bytes ni puntaje.
- [ ] **Step 3:** Informar y esperar la orden para publicar o hacer commit de resultados.

## Después

Revisión de la rama completa con un revisor en contexto limpio (modelo más capaz, con el *Review Focus* y los `Ruling:` del ledger) antes de mergear a `main`; el merge lo decide el usuario.
