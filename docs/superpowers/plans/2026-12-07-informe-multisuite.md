# Informe de comparación multi-suite — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `compare` junta carpetas de suites y enunciados distintos en un informe, agrupado por modelo, con la referencia de tests de cada tarea y la configuración detallada de cada serie.

**Architecture:** `loadSeries` produce una serie por brazo **y suite**; `alignGroups` las reparte en grupos comparables y alinea cada grupo con la lógica actual. Un ensamblador (`assemble.mjs`) añade la vista por modelo, la referencia de tareas (`reference.mjs`) y la configuración (`config.mjs`). `renderReport` pinta un bloque por grupo (los análisis de hoy) y las vistas nuevas. Todo lee; nada escribe en `results/`.

**Tech Stack:** Node ≥ 20.12, ESM, `node --test`, sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-07-informe-multisuite-design.md`

## Global Constraints

- Sin dependencias nuevas; HTML de un solo archivo con CSS y SVG en línea, sin scripts ni recursos externos.
- El HTML nunca contiene rutas, `piArgs`, `/Users/`, `~/` ni texto de sesiones. Todo campo que viene de un manifiesto pasa por una validación estricta o sale `<oculto>`; todo se escapa.
- `NAME = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/`. Paquete `^(@[a-z0-9._-]+/)?[a-z0-9._-]{1,64}$`; versión `^[0-9A-Za-z.+-]{1,32}$`; huella `^[0-9a-f]{8,128}$` (se muestran 12).
- No se suman porcentajes de suites distintas: solo recuentos «N de M».
- No hay ranking. Los textos de mensajes y del informe, en español.
- Máximo 8 entidades (modelo + brazo) distintas en un informe.
- Comparar es de solo lectura; no se toca `run`, `runner`, calificadores ni el formato de `results/`.
- Suite de pruebas actual: 556 (555 pasan, 1 omitida); no debe haber regresiones: `node --test test/`.

## Review Focus

- Un experimento con **dos suites** en una carpeta: ¿una serie por brazo y suite, sin mezclar registros? (Task 1)
- Manifiestos **antiguos** sin `arms[].extensions`/`skills`, sin `model.digest`, sin `pi`: no rompen y salen «sin datos». (Task 3)
- **Rutas del manifiesto** (`~/.pi/agent/npm/...`, `piArgs`) en extensiones y skills: el HTML no las contiene. (Task 3, 6)
- Suite **no importada** o con **hash distinto** al de la corrida: la tarea sale sin referencia, nunca con una referencia que podría no ser la de la corrida. (Task 2)
- Títulos de tests con **comillas, plantillas o HTML** y enunciados larguísimos: se escapan y se recortan. (Task 2, 6)

---

### Task 1: Series por brazo y suite, y grupos comparables

**Files:**
- Modify: `src/compare/load.mjs`
- Test: `test/compare-load.test.mjs`

**Interfaces:**
- Consumes: `readResults(dir)` de `src/report.mjs` (sin cambios).
- Produces:
  - `loadSeries(dirs)`: una `Series` por (carpeta, brazo, suite de `manifest.suites`). Campos existentes sin cambios más: `config` (ver abajo). `id`: `name`, más `/<arm>` si la carpeta tiene más de un brazo, más `/<suite>` si tiene más de una suite. `records` filtrados por `record.arm` y `record.suite`. `partial`/`expected` se calculan con las tareas de **esa** suite.
  - `Series.config = {bench:{commit, dirty}, pi, ollama, node, model:{digest, quantization, contextLength, parameters}, armInfo:{preset, thinking, autoReply, tools, extensions:[{package, version, hash}], skills:[{name, hash}]}}`. Valores crudos (sin validar); lo que falte, `undefined`/`[]`. Nunca copia `path` ni `piArgs`.
  - `groupSeries(series) -> Group[]`, `Group = {key, suite, suiteHash, promptVersion, promptVariant, label, series}`. Clave: suite + hash + versión + variante. `label`: `<suite> · enunciado <variante|por defecto>`; si dos grupos tienen la misma etiqueta, se añade ` · huella <8 hex del hash> v<versión>`. Orden: por suite, luego variante.
  - `alignGroups(series) -> {groups: Aligned[], warnings: string[]}`; cada `Aligned` es el resultado de `alignSeries` de ese grupo más `{key, suite, suiteHash, label}`. Lanza (español) si hay un ensayo, si no hay series, o si un grupo no tiene tareas comunes. Los `warnings` del conjunto son los de cada grupo, prefijados con la etiqueta del grupo si hay más de uno.
  - `alignSeries(series)` se mantiene tal cual (sigue validando un grupo).

- [ ] **Step 1: Write the failing tests** en `test/compare-load.test.mjs`, ampliando `manifestOf`/`folder` para aceptar `suites: [{id, hash, tasks}]` y `arms` con `extensions`/`skills`:
  - `loadSeries separa una carpeta con dos suites en una serie por suite`: dos suites, tareas distintas; dos series con ids `<name>/polyglot-js` y `<name>/codegolf-js`; cada una con solo sus registros; `partial` falso en ambas, y verdadero en la que le falta una tarea.
  - `una carpeta de una suite y un brazo conserva el id de siempre`.
  - `config trae versiones y huellas y nada de rutas`: manifiesto con `extensions:[{path:'~/.pi/x', package:'@tsubus/pi-superpowers', version:'7.0.2', hash:'abc'}]`, `skills:[{name:'brainstorming', path:'~/.pi/y', hash:'def'}]`, `piArgs:['--extension','~/.pi/x']`; `JSON.stringify(series.config)` no contiene `~/` ni `piArgs`; sí contiene `7.0.2`.
  - `config con un manifiesto antiguo no lanza`: sin `arms`, sin `pi`, sin `model.digest` → campos `undefined`, `extensions` y `skills` son `[]`.
  - `groupSeries separa por suite, hash, versión y variante` y `la etiqueta añade la huella cuando dos grupos se llaman igual`.
  - `alignGroups alinea cada grupo por separado`: dos grupos con tareas comunes distintas; devuelve dos `Aligned` con `tasks` propios; un grupo sin tareas comunes lanza `/ninguna tarea en común/`; un ensayo lanza `/ensayo/`.
  - Los tests actuales que esperan rechazo por suites, variantes o huellas distintas **en `alignSeries`** se mantienen; los de `loadSeries`/`compareCommand` que dependían de eso se tocan en las tareas siguientes.

- [ ] **Step 2: Run** `node --test test/compare-load.test.mjs` — Expected: FAIL (las funciones nuevas no existen / los ids no cambian).

- [ ] **Step 3: Implement** en `src/compare/load.mjs` lo descrito en Interfaces. Para `config`, leer de `manifest.bench`, `manifest.pi?.version`, `manifest.ollama?.version`, `manifest.node?.version`, `manifest.model` y el brazo `manifest.arms?.find((a) => String(a.id) === arm)`; copiar solo los campos listados.

- [ ] **Step 4: Run** `node --test test/compare-load.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/compare/load.mjs test/compare-load.test.mjs
git commit -m "feat: series por suite y grupos comparables"
```

---

### Task 2: Referencia de tests por tarea

**Files:**
- Create: `src/compare/reference.mjs`
- Test: `test/compare-reference.test.mjs`

**Interfaces:**
- Consumes: carpetas `data/suites/<suite>/` (`suite.json`, `tasks/<id>/task.json`, `tasks/<id>/tests.jsonl`, `tasks/<id>/hidden/<specFile>`).
- Produces: `loadReference({suite, suiteHash, tasks, suitesDir}) -> {source: string|null, note: string|null, byTask: Record<string, TaskRef>}` donde `tasks` son ids de tarea **sin** `/rN` y `TaskRef = {name, text, tests: {count: number|null, titles: string[]|null, examples: {input: string, output: string}[]|null}}`.
  - `source`: Polyglot → `Aider-AI/polyglot-benchmark (Exercism), commit <suite.json.commit>`; golf → `go-codegolf-benchmark (bjin)`; otro → `null`.
  - Si `suite.json` no existe, no parsea o su `hash` ≠ `suiteHash`: `byTask` vacío y `note` = `sin referencia: la suite importada no coincide con la corrida` (o `…no está importada`).
  - `text`: `statement` (golf) o `instructions` (Polyglot), recortado a 4000 caracteres con `…`. Ejemplos de golf: los tres primeros, `input` (array) unido por espacio y recortado a 80 caracteres, `output` con `JSON.stringify` recortado igual.
  - `titles` de Polyglot: de `hidden/<specFile>`, literales de cadena (comilla simple, doble o plantilla sin `${`) tras `test(`, `it(`, `xtest(`, `xit(`, `test.skip(`, `it.skip(`; `count` = nº hallado; si el spec no existe o no se halla ninguno, `count: null`, `titles: null`.
  - Nunca lanza por una tarea: una tarea ilegible queda fuera de `byTask`.

- [ ] **Step 1: Write the failing tests** con una suite sintética en un directorio temporal:
  - `golf: enunciado, recuento de casos y tres ejemplos`: 5 casos en `tests.jsonl` → `count 5`, 3 ejemplos con `input` unido y `output` en JSON.
  - `polyglot: títulos de test, it, xtest y comillas de los tres tipos`: spec con `test('a b', …)`, `it("c", …)`, ``xtest(`d`, …)`` → `titles ['a b','c','d']`, `count 3`; un título con `${x}` no cuenta como literal y no rompe.
  - `polyglot sin spec legible: count null`.
  - `un enunciado de 10000 caracteres se recorta a 4000 más …`.
  - `hash distinto → byTask vacío y nota 'no coincide'`; `suite sin carpeta → nota 'no está importada'`; `suite.json corrupto → nota, sin lanzar`.
  - `source de polyglot incluye el commit de suite.json`.
  - `una tarea con task.json roto no impide las demás`.

- [ ] **Step 2: Run** `node --test test/compare-reference.test.mjs` — Expected: FAIL (módulo inexistente).

- [ ] **Step 3: Implement** `loadReference` en `src/compare/reference.mjs`. Sin ejecutar ni importar nada de la suite: solo `readFileSync` y expresiones regulares. Sanear ids con `/^[a-z0-9]+(-[a-z0-9]+)*$|^\d{2}$/` antes de formar rutas (nada de `..`).

- [ ] **Step 4: Run** `node --test test/compare-reference.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/compare/reference.mjs test/compare-reference.test.mjs
git commit -m "feat: referencia de tests por tarea"
```

---

### Task 3: Configuración de cada serie

**Files:**
- Create: `src/compare/config.mjs`
- Test: `test/compare-config.test.mjs`

**Interfaces:**
- Consumes: `Series.config`, `Series.settings`, `Series.promptVersion`, `Series.promptVariant`, `Series.arm`, `Series.model` (Task 1).
- Produces: `configTable(series: Series[]) -> {columns: {id: string}[], rows: {label: string, values: string[], differs: boolean}[]}` — una columna por serie (en el orden dado), una fila por campo en este orden: Modelo, Huella del modelo, Cuantización, Contexto, Muestreo, pi, Ollama, Node, Banco, Brazo, Preset, Razonamiento, Respuesta automática, Herramientas, Enunciado, Límite de tiempo, Tiempo de comando, Repeticiones, Extensiones, Skills. Todos los valores son **cadenas ya validadas** (`<oculto>` si el valor no cumple su expresión, `sin datos` si falta). `differs` es verdadero si no todos los valores son iguales. Extensiones: `paquete versión (huella12)` separadas por `; `; skills: `nombre (huella12)` separadas por `; `, `ninguna` si la lista está vacía y existe `arms`, `sin datos` si el brazo no está en el manifiesto.

- [ ] **Step 1: Write the failing tests:**
  - `una serie con superpowers detalla paquete, versión y huella` → fila Extensiones `@tsubus/pi-superpowers 7.0.2 (95b10cb4ece7)`, fila Skills con las siete skills.
  - `bare: extensiones y skills dicen ninguna`.
  - `manifiesto antiguo → sin datos en lo que falta, sin lanzar`.
  - `valores hostiles → <oculto>`: paquete `<script>`, versión `1;rm`, hash `zz`, skill `a/b`, cuantización con espacios; ninguno aparece en claro.
  - `differs marca solo las filas que cambian` (dos series: bare y superpowers del mismo modelo → Extensiones, Skills, Brazo, Preset difieren; Modelo no).
  - `el resultado serializado no contiene rutas` (`JSON.stringify` sin `~/`, `/Users/`, `piArgs`) usando una `config` construida con rutas en campos que no deben copiarse.

- [ ] **Step 2: Run** `node --test test/compare-config.test.mjs` — Expected: FAIL.

- [ ] **Step 3: Implement** `configTable` en `src/compare/config.mjs` con una pequeña función `safe(value, regex)` → `value` si cumple, `<oculto>` si no, `sin datos` si `undefined`/`null`. Los números (contexto, límites) con `Number.isFinite`.

- [ ] **Step 4: Run** `node --test test/compare-config.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/compare/config.mjs test/compare-config.test.mjs
git commit -m "feat: configuración detallada por serie"
```

---

### Task 4: Ensamblar el informe (grupos, vista por modelo, referencia, configuración)

**Files:**
- Create: `src/compare/assemble.mjs`
- Modify: `src/compare/metrics.mjs` (`perSeries` gana `arm`)
- Test: `test/compare-assemble.test.mjs`, `test/compare-metrics.test.mjs`

**Interfaces:**
- Consumes: `alignGroups` (Task 1), `computeMetrics`, `loadReference` (Task 2), `configTable` (Task 3).
- Produces: `computeReport({groups, warnings}, {suitesDir}) -> Report`:
  - `Report = {groups: GroupReport[], byModel: ByModel|null, config: {groups: {label, table}[]}, warnings: string[], entities: string[]}`
  - `GroupReport = {...computeMetrics(aligned), key, label, suite, reference: {source, note, byTask}}` (la referencia es de `loadReference` para las tareas del grupo sin el `/rN`).
  - `ByModel = {rows: {model, series, group, solved, n, rate}[], totals: {model, arm, solved, n}[], warnings: string[]}`; filas ordenadas por modelo, luego grupo; `totals` solo para (modelo, brazo) que aparecen en ≥ 2 grupos con **una** serie por grupo; `null` cuando hay un solo grupo. `warnings` incluye «el modelo X tiene dos huellas (a y b)» si el mismo nombre de modelo tiene `digest` distintos.
  - `entities`: claves `modelo/brazo` en orden de primera aparición; si hay más de 8 lanza `Error` en español.
  - `perSeries[i].arm` y `.suite` en `computeMetrics`.

- [ ] **Step 1: Write the failing tests:**
  - (metrics) `perSeries lleva arm y suite`.
  - (assemble) con dos grupos (golf, polyglot) y un modelo en ambos: `byModel.rows` tiene una fila por serie y `totals` = suma de recuentos (`21+6` de `30+48`); sin porcentaje en `totals`.
  - `un grupo → byModel es null`.
  - `dos series del mismo modelo y brazo en un grupo → sin total para ese modelo`.
  - `mismo modelo con dos digest → aviso`.
  - `más de 8 entidades → lanza`.
  - `la referencia se pide por tarea sin /rN y con la suite correcta` (suite sintética en tmp).
  - `config trae una tabla por grupo`.
  - `warnings generales incluyen los de cada grupo`.

- [ ] **Step 2: Run** `node --test test/compare-assemble.test.mjs test/compare-metrics.test.mjs` — Expected: FAIL.

- [ ] **Step 3: Implement** `computeReport` y el ajuste de `computeMetrics`. `entities` se calcula sobre `series.model` y `series.arm` de todos los grupos.

- [ ] **Step 4: Run** los mismos tests — Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/compare/assemble.mjs src/compare/metrics.mjs test/compare-assemble.test.mjs test/compare-metrics.test.mjs
git commit -m "feat: ensamblado del informe por grupos y modelos"
```

---

### Task 5: HTML por grupos y vista por modelo

**Files:**
- Modify: `src/compare/html.mjs`
- Test: `test/compare-html.test.mjs`

**Interfaces:**
- Consumes: `Report` (Task 4). `renderReport(input, {analyses, title})` acepta además un objeto de métricas de **un** grupo (forma antigua) y lo trata como `{groups: [{...input, label: null}], byModel: null, config: null, entities: <derivadas>}`.
- Produces: `ANALYSES` pasa a `['capacidad','tiempo','tokens','eficiencia','fallos','por-tarea','configuracion']`. Un bloque `<section class="group">` por grupo con `<h2>` = etiqueta (sin título extra si es el único grupo de la forma antigua); los `id` de las secciones se prefijan `g<i>-` solo cuando hay más de un grupo. Color por entidad (`modelo/brazo` → `--s<n>` según su posición en `entities`), en barras, puntos y leyenda. La vista por modelo (`<section id="por-modelo">`) aparece arriba si `byModel` no es `null`: tabla `Modelo · Serie · Grupo · Resueltas (N de M) · Intervalo`, filas «Total del modelo» con la nota «suma de recuentos: las suites no tienen la misma dificultad», y los avisos de `byModel.warnings`. `renderReport` lanza si `entities.length > 8`.

- [ ] **Step 1: Write the failing tests** (los de forma antigua deben seguir pasando tal cual):
  - `con dos grupos hay un bloque por grupo, con su etiqueta, y los id son únicos` (parseando `id="…"` y comprobando que no hay duplicados).
  - `la vista por modelo aparece solo con más de un grupo` y `muestra el total como N de M y sin porcentaje`.
  - `el mismo modelo tiene el mismo color en los dos grupos` (mismo `var(--sN)` en las barras de ambos).
  - `desactivar un análisis lo quita de todos los grupos`.
  - `una etiqueta de grupo hostil se oculta/escapa`.
  - `los avisos de huellas se muestran escapados`.

- [ ] **Step 2: Run** `node --test test/compare-html.test.mjs` — Expected: FAIL (los nuevos); los antiguos siguen verdes.

- [ ] **Step 3: Implement** en `src/compare/html.mjs`: `colorOf` pasa a recibir la entidad; los constructores `BUILDERS` reciben `(metrics, ctx)` con `ctx = {colorOf, prefix}`; `renderReport` normaliza la entrada, itera grupos y antepone la vista por modelo. `entity = \`${series.model}/${series.arm}\`` usando `perSeries[i].model` y `.arm`. La función de color de entidades usa `report.entities.indexOf`.

- [ ] **Step 4: Run** `node --test test/compare-html.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/compare/html.mjs test/compare-html.test.mjs
git commit -m "feat: informe por grupos con vista por modelo"
```

---

### Task 6: Referencia de tests en «Por tarea» y análisis «Configuración»

**Files:**
- Modify: `src/compare/html.mjs`
- Test: `test/compare-html.test.mjs`

**Interfaces:**
- Consumes: `GroupReport.reference` (Task 2/4), `Report.config` (Task 3/4).
- Produces: en «Por tarea», bajo la matriz, un `<details>` por tarea con: `<summary>` = id de tarea y nombre; enunciado (en `<pre>` escapado); línea «N tests» y, si hay, `<ul>` con los títulos (máximo 60; «… y N más» si hay más) o los tres ejemplos `entrada → salida`; una línea por serie con `passed/total` de cada celda; la fuente del grupo (`reference.source`) al final de la sección; la nota de `reference.note` si existe (por tarea no encontrada: «sin referencia»). Análisis `configuracion`: una tabla por grupo con una columna por serie (id validado) y una fila por campo de `configTable`; las filas que difieren llevan la marca `≠` y la clase `differs`; bajo la tabla, «Diferencias: <labels>» o «Sin diferencias» . Nunca se pinta `path` ni `piArgs`.

- [ ] **Step 1: Write the failing tests:**
  - `por tarea trae un details por tarea con enunciado, tests y fuente` (con una `reference` sintética).
  - `los títulos de tests con HTML se escapan` y `más de 60 títulos se cortan con '… y N más'`.
  - `una tarea sin referencia dice sin referencia y no rompe`; `la nota de hash distinto se muestra`.
  - `golf muestra ejemplos entrada → salida`.
  - `configuracion: una columna por serie, fila Extensiones con paquete, versión y huella; marca ≠ en las filas que difieren`.
  - `configuracion no contiene rutas ni piArgs` con datos sintéticos que los traen.
  - `el enunciado de una tarea no puede cerrar el <pre>` (`</pre><script>`).
  - Sin `configuracion` en `analyses`, la sección no aparece.

- [ ] **Step 2: Run** `node --test test/compare-html.test.mjs` — Expected: FAIL (los nuevos).

- [ ] **Step 3: Implement** el constructor `configuracion` y la ampliación de `por-tarea` en `src/compare/html.mjs`. El id de tarea sigue por `taskName`; el texto del enunciado y los títulos se escapan con `esc`; los recortes ya vienen hechos de `reference.mjs`, pero se vuelve a limitar a 4000 en el render.

- [ ] **Step 4: Run** `node --test test/compare-html.test.mjs` — Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add src/compare/html.mjs test/compare-html.test.mjs
git commit -m "feat: referencia de tests y configuración en el informe"
```

---

### Task 7: Comando, CLI y TUI

**Files:**
- Modify: `src/compare/command.mjs`, `bin/pi-here-bench.mjs`, `src/tui/screens.mjs`
- Test: `test/compare-command.test.mjs`, `test/tui-screens.test.mjs`

**Interfaces:**
- Consumes: `loadSeries`, `alignGroups` (Task 1), `computeReport` (Task 4), `renderReport` (Task 5, 6).
- Produces: `compareCommand(names, {results, out, analyses, open, openFn, log, suitesDir})`: `suitesDir` por defecto `data/suites` de la raíz del proyecto (`new URL('../../data/suites', import.meta.url)`). Nombre de archivo por defecto `results/_comparaciones/<nombres unidos con +>.html`; si el nombre supera 120 caracteres, se usa `<primeros 80>-<8 hex de sha256 de los nombres>.html`. `ANALYSES` incluye `configuracion` (ya lo exporta `html.mjs`). La ayuda de `bin/pi-here-bench.mjs` lista `configuracion` entre los análisis. En el TUI, la pantalla de comparar acepta series de suites distintas (se quita el rechazo) y ordena la lista por modelo y luego suite.

- [ ] **Step 1: Write the failing tests:**
  - (command) `compara dos carpetas de suites distintas y escribe un informe con los dos grupos` (dos carpetas sintéticas; el HTML contiene las dos etiquetas y `id="por-modelo"`).
  - `dos enunciados distintos de la misma suite ya no se rechazan: dos grupos`.
  - `un solo grupo: sin vista por modelo`.
  - `sin suite importada: el informe sale, con la nota sin referencia` (`suitesDir` en un tmp vacío).
  - `nombre por defecto largo se acorta y es estable`.
  - `ensayo y sin tareas comunes siguen devolviendo 1 con No se puede comparar`.
  - (screens) `elegir series de suites distintas ya no se rechaza y sigue a análisis`; `la lista de series sale ordenada por modelo y suite`.
  - (bin) `--analyses acepta configuracion`.

- [ ] **Step 2: Run** `node --test test/compare-command.test.mjs test/tui-screens.test.mjs` — Expected: FAIL.

- [ ] **Step 3: Implement** los cambios; `compareCommand` hace `renderReport(computeReport(alignGroups(loadSeries(dirs)), {suitesDir}), {analyses})`. Quitar el mensaje «Elige series de una sola suite» de `screens.mjs` y su prueba antigua.

- [ ] **Step 4: Run** `node --test test/` — Expected: toda la suite en verde (las pruebas antiguas que esperaban el rechazo multi-suite, actualizadas en este paso).

- [ ] **Step 5: Commit**
```bash
git add src/compare/command.mjs bin/pi-here-bench.mjs src/tui/screens.mjs test/compare-command.test.mjs test/tui-screens.test.mjs
git commit -m "feat: compare mezcla suites; el TUI deja elegirlas"
```

---

### Task 8: Humo con datos reales y documentación

**Files:**
- Modify: `README.md`, `README.en.md`
- Modify: `/Users/federico/.claude/projects/-Users-federico-Desarrollo-pi-here-bench/memory/plan-tras-serie-qwen4.md`

**Interfaces:**
- Consumes: todo lo anterior y los resultados reales de `results/`.
- Produces: README (es/en): la sección «Comparar series y el TUI» describe grupos, vista por modelo, referencia de tests y `configuracion`, y que las suites no se suman en porcentaje.

- [ ] **Step 1: Humo real:** `node bin/pi-here-bench.mjs compare resuelve-qwen4 polyglot-qwen4 resuelve-inkling polyglot-inkling` y `compare superpowers-contra-bare` — Expected: informes en `results/_comparaciones/`, código 0.

- [ ] **Step 2: Comprobar privacidad:** `grep -c "/Users/\|~/\|piArgs\|federico" <informes>` — Expected: `0` en cada uno.

- [ ] **Step 3: Mirar el informe en el navegador** (servir con `python3 -m http.server` en un puerto libre y captura de pantalla dentro de las raíces permitidas; borrar `.playwright-mcp` después). Revisar: vista por modelo, un grupo por suite, un `<details>` por tarea con tests, sección Configuración con superpowers detallado. Corregir lo que salga mal (con test).

- [ ] **Step 4: Documentar** en los dos README y actualizar la nota de memoria con el estado.

- [ ] **Step 5: Commit**
```bash
git add README.md README.en.md
git commit -m "docs: informe multi-suite"
```
