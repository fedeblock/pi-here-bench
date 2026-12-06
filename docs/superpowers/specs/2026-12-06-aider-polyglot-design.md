# Suite Aider Polyglot (JavaScript)

Fecha: 2026-12-06. Tamaño: proyecto. Estado: pendiente de aprobación. Amplía §9.2 del diseño del 27 de noviembre; donde difiera, manda este documento.

## Para qué

Las series de codegolf resuelven mucho (21 a 25 de 30 en los cuatro modelos) y casi todo el resultado depende de pocos problemas (22, 25, 27, 29). Hace falta una segunda suite más amplia que separe mejor a los modelos en lo que importa a diario: cuán efectivo es resolviendo un ejercicio de programación completo a partir de su enunciado.

## Objetivos y no objetivos

- Objetivo: por modelo, ejercicios resueltos y tiempo hasta terminar, sobre los 49 ejercicios de JavaScript de Aider Polyglot, con la misma mecánica de experimentos, reanudación e informe que ya existe.
- No: otros lenguajes, segundo intento tras ver el fallo, `superpowers`, comparar con la tabla pública de Aider.
- Fracaso: presentar la cifra como comparable con la de Aider. No lo es: aquí hay un solo intento, el modelo no ve los tests y el entorno es el del banco.

## Enfoques

- **A (elegido):** los 49 ejercicios, 1 repetición, 1 intento, tests ocultos, calificados fuera de la corrida. Más ejercicios informan más que más repeticiones (§10).
- B: 10 ejercicios × 3 repeticiones, como codegolf. Menos resolución entre modelos, que es justo lo que falta.
- C: método de Aider (tests visibles y segundo intento con el error). Cifra más cercana a la pública, pero el modelo ve los tests y mide otra cosa; queda como suite futura.

## Diseño

**Origen y fijación.** `node bin/pi-here-bench.mjs import polyglot` descarga `Aider-AI/polyglot-benchmark` en el commit `7e0611e77b54e2dea774cdc0aa00cf9f7ed6144f` (22-12-2024), solo `javascript/exercises/practice/*` (49 ejercicios), a la carpeta de suites del banco, sin versionarla ni redistribuirla. Calcula una huella de la suite. Instala **una vez** las dependencias de npm (única operación con internet) en una carpeta compartida; si los `package.json` de los ejercicios no tuvieran las mismas dependencias, el importador se detiene y lo dice.

**Suite `polyglot-js`.** Tareas por defecto: los 49 ejercicios. Un experimento puede elegir un subconjunto.

**Lo que ve el modelo** (copia en su carpeta de trabajo): `.docs/instructions.md` (y `instructions.append.md` si existe), el archivo a completar con su esqueleto (`files.solution` de `.meta/config.json`), `package.json` y `babel.config.js`, y `node_modules` de solo lectura para poder escribir y correr sus propios tests con Jest. **No ve** el `*.spec.js`, `.meta` (trae `proof.ci.js`, una solución de referencia) ni `tests.toml`.

**Enunciado.** Propio de la suite: pide completar el ejercicio en JavaScript, nombra el archivo, dice que un conjunto de tests ocultos con Jest lo califica y que el resultado vale cero si falla alguno, y no menciona el tamaño. Una sola variante, con su propio número de versión. `fixed.prompt: "golf"` se rechaza en esta suite.

**Calificación**, por fuera, sobre cada copia guardada (misma mecánica que codegolf):
1. Carpeta limpia con el archivo del modelo, el `*.spec.js` original y las dependencias compartidas, sin red.
2. Los `xtest`/`xit` y `test.skip` del spec se activan (`test`/`it`): si no, un esqueleto vacío pasaría los tests omitidos. Decisión mía; es la que menos premia no hacer nada.
3. `jest` con límite de tiempo por ejercicio. Pasa si todos los tests pasan; se anota `tests_passed`/`tests_total`.

**Calibración antes de usarla**, como la de Rhino: para los 49, con `.meta/proof.ci.js` como solución, el calificador debe aprobar; con el esqueleto sin tocar, debe reprobar. Cualquier ejercicio que no cumpla se excluye y se anota. También una prueba de que el modelo no puede leer el spec ni `.meta` (sandbox).

**Experimentos.** `suites: [{ "id": "polyglot-js", "tasks": "default" }]`, `reps: 1`, límite por corrida elegible (propongo 900 s), `commandTimeoutSec` 600 como en "resuelve", `thinking: medium`, `bare`. Con 49 corridas por modelo.

**Informe.** El actual. Bytes y puntaje no aplican en esta suite y se omiten. Métrica de tiempo: hasta terminar (§10), no hasta pasar.

**Código.** El banco hoy asume una sola suite (`SUITE_IDS` en `src/preflight.mjs`, calificador y enunciado en `src/codegolf/`). Se separa por suite: importador, enunciado y calificador de cada una, y `runenv`/`runner`/`preflight` eligen según la suite del experimento. El comportamiento de codegolf no cambia: sus resultados e huellas siguen valiendo.

## Restricciones

- Como hasta ahora: no actualizar `pi`, Ollama, Node ni macOS entre series, y no cambiar el código del banco mientras corra una.
- Mismos modelos y parámetros de las series "resuelve" (variantes `*-bench` a 65536) para que el rendimiento sea comparable entre suites.
- Qué hace `medium` en cada modelo sigue sin verificar (DT-1).
- El límite por comando no alcanza a procesos en segundo plano.

## Por comprobar durante la implementación

- Que los 49 `package.json` coinciden en dependencias y que `jest` corre sin red con la carpeta compartida.
- Que `proof.ci.js` pasa en los 49 con el calificador (la calibración de arriba).
- Cuántos segundos tarda `jest` por ejercicio, para fijar su límite.

## A criterio de quien lo implemente

Organización de archivos, nombres de funciones y tests, texto exacto del enunciado dentro de lo dicho, y cómo se activa la omisión de tests (reescritura del spec o bandera de Jest).
