# TUI y comparación en HTML — plan de implementación

> **Para agentes:** SUB-SKILL OBLIGATORIA: superpowers:executing-plans (o subagent-driven-development). Los pasos usan casillas `- [ ]`.

**Meta:** `pi-here-bench tui` (lanzar series y comparar) y `pi-here-bench compare` (informe HTML con gráficas SVG), sin tocar el medidor.

**Arquitectura:** cálculo puro en `src/compare/` (cargar series → métricas → HTML), pantallas puras en `src/tui/` (estado y render como funciones; un único módulo toca `stdin`/`stdout`), y un lanzador que ejecuta el `run` existente como proceso hijo, serie tras serie.

**Tecnología:** Node `>=20.12`, ESM, `node --test`. Cero dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-07-tui-comparar-design.md`

## Restricciones globales

- Cero dependencias nuevas; ESM; tests en `test/*.test.mjs` con `node --test` (`npm test`).
- No se tocan `run`, `runner`, `driver`, calificadores ni el formato de `results/`. Solo se añade código y comandos.
- Comparar solo lee (`readResults`, nunca `openStore`, que borra `*.partial`).
- El HTML no contiene rutas, usuario, nombre del equipo, títulos de diálogo, texto de sesiones ni mensajes de extensiones. Se construye desde una lista de campos; todo texto va escapado; los nombres se validan con `NAME` de `report.mjs` (`/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}$/`; el resto se muestra `<oculto>`).
- Sin ranking ni «ganador»; los intervalos de Wilson al 95 %.
- Un solo banco a la vez: el TUI no lanza si `acquireLock` falla (lo hace `run`; el TUI debe contar el código de salida).
- Textos de cara al usuario en español.
- Mensajes de commit terminan con `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Comparar series con tareas distintas (una más corta, una parcial): solo cuentan las tareas hechas por todas, y el informe dice cuáles se descartan.
2. Serie con cero resueltas, o con `n = 0` tras filtrar: sin `NaN`, sin divisiones por cero, sin gráficas rotas; mensajes en lugar de números.
3. Nombres de modelo/tarea hostiles (`<script>`, comillas, rutas con el usuario): escapados u ocultos; el HTML no contiene `homedir()` ni `userInfo().username`.
4. Corrida cortada por tiempo que sí resolvió, y `finalPass` falso con `deliverable: 'pasa'`: contadas como resueltas, con el final aparte, y tiempo hasta pasar tomado de `firstPassMs`.
5. Salida del TUI (Ctrl-C, error, cierre) con un hijo `run` en marcha: el terminal queda restaurado y el hijo no se mata sin confirmación.

## Estructura de archivos

- Crear `src/compare/stats.mjs` — `wilson`, `median`, `sum`.
- Crear `src/compare/load.mjs` — leer series y comprobar comparabilidad.
- Crear `src/compare/metrics.mjs` — modelo de datos del informe.
- Crear `src/compare/html.mjs` — HTML + SVG.
- Crear `src/compare/command.mjs` — `compareCommand` (lo usan `bin` y el TUI).
- Crear `src/tui/experiments.mjs` — generar experimentos.
- Crear `src/tui/widgets.mjs` — lista con selección múltiple, casillas, formulario (puros).
- Crear `src/tui/screens.mjs` — flujos «Lanzar» y «Comparar» (puros).
- Crear `src/tui/terminal.mjs` — E/S real del terminal.
- Crear `src/tui/launch.mjs` — cadena de series con procesos hijos.
- Modificar `src/ollama.mjs` — `listModels`.
- Modificar `bin/pi-here-bench.mjs` — comandos `compare` y `tui`, uso.
- Modificar `README.md` y `README.en.md`.
- Tests: `test/compare-stats.test.mjs`, `compare-load`, `compare-metrics`, `compare-html`, `compare-command`, `tui-experiments`, `tui-widgets`, `tui-screens`, `tui-launch`, y ampliar `ollama.test.mjs`.

---

### Tarea 1: Estadística

**Archivos:** Crear `src/compare/stats.mjs`; Test `test/compare-stats.test.mjs`.

**Interfaces:**
- Produce: `wilson(successes, n, z = 1.96) → {low, high} | null` (null si `n === 0`), `median(values) → number | null` (mediana, promedio de los dos centrales), `sum(values) → number`.

- [ ] **Paso 1: tests.** `wilson(0,0)` es `null`. `wilson(0,48)` tiene `low === 0` y `high ≈ 0.0741` (tolerancia 1e-3). `wilson(14,48)` ≈ `{0.1824, 0.4223}` (tol 1e-3). `wilson(48,48).high === 1`. `wilson(13,48)` y `wilson(14,48)` se solapan. `median([])` es `null`, `median([3,1,2]) === 2`, `median([1,2,3,4]) === 2.5`. `sum([]) === 0`.
- [ ] **Paso 2:** `node --test test/compare-stats.test.mjs`. Esperado: FALLA (módulo no existe).
- [ ] **Paso 3:** implementar `src/compare/stats.mjs` con la fórmula de Wilson (centro `(p + z²/2n)/(1 + z²/n)`, margen `z·√(p(1−p)/n + z²/4n²)/(1 + z²/n)`), acotando a `[0,1]`.
- [ ] **Paso 4:** mismo comando. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: estadística de la comparación (Wilson y mediana)`.

---

### Tarea 2: Cargar series y comprobar comparabilidad

**Archivos:** Crear `src/compare/load.mjs`; Test `test/compare-load.test.mjs`.

**Interfaces:**
- Consume: `readResults(dir) → {manifest, fingerprint, records} | null` (de `src/report.mjs`), `completeBlocks`.
- Produce:
  - `loadSeries(dirs: string[]) → Series[]`, donde `Series = {id, name, suite, suiteHash, promptVersion, model, arm, records, settings: {timeLimitSec, thinking, commandTimeoutSec, reps}, rehearsal: boolean, partial: boolean, expected: number}`. Una carpeta con varios brazos (`values`) produce una `Series` por brazo. `id` es único: `name` si hay un solo brazo, `name/arm` si hay varios. `name` sale de `manifest.experiment.name`, `model` de `manifest.experiment.fixed.model` sin el prefijo `ollama/`. `partial` es verdadero si hay menos registros que `expected` (corridas planificadas: tareas × reps).
  - `alignSeries(series: Series[]) → {series: Series[], tasks: string[], dropped: string[], warnings: string[]}` o lanza `Error` en español si: hay menos de una serie; las suites difieren; difieren `suiteHash` o `promptVersion`; alguna es de ensayo; no queda ninguna tarea común. `tasks` son las claves `task/rep` hechas por todas las series, y `series[i].records` solo conserva esas. `dropped` son las que alguna serie no tiene. `warnings` avisa si difieren `timeLimitSec`, `thinking`, `commandTimeoutSec` o `reps`, y si alguna serie es parcial.
  - La detección de ensayo usa lo que ya escribe el medidor en el manifiesto para ensayos (el constructor lo verifica en `src/runenv.mjs`/`src/preflight.mjs`; si no hay marca en el manifiesto, se rechaza cualquier carpeta bajo `results/rehearsals/`).

- [ ] **Paso 1: tests** con carpetas temporales (`mkdtempSync`) y manifiestos/registros sintéticos, como en `test/report.test.mjs`:
  - dos series con las mismas tareas → `alignSeries` devuelve ambas y `tasks` completo;
  - una serie con una tarea de menos → `tasks` excluye esa tarea y `dropped` la lista;
  - suites distintas → lanza `/suite/`; `suiteHash` distinto → lanza `/versi|huella/i`;
  - ensayo → lanza `/ensayo/`;
  - ninguna tarea común → lanza `/en común/`;
  - `timeLimitSec` distinto → `warnings` lo menciona, no lanza;
  - una carpeta con dos brazos → dos `Series` con `id` `name/bare` y `name/sp`;
  - carpeta sin `manifest.json` → lanza con la ruta de la carpeta **solo en el mensaje del error de consola** (el error no llega al HTML).
- [ ] **Paso 2:** `node --test test/compare-load.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar `src/compare/load.mjs`.
- [ ] **Paso 4:** mismo comando. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: cargar y alinear series para comparar`.

---

### Tarea 3: Métricas

**Archivos:** Crear `src/compare/metrics.mjs`; Test `test/compare-metrics.test.mjs`.

**Interfaces:**
- Consume: `Series[]` alineadas (Tarea 2), `wilson`, `median`, `sum` (Tarea 1).
- Produce: `computeMetrics(aligned: {series, tasks, dropped, warnings}) → Metrics`:
  ```
  Metrics = {
    tasks, dropped, warnings,
    perSeries: [{ id, model, n,
      solved,                 // deliverable === 'pasa'
      solvedFinal,            // finalPass === true
      rate: {value, low, high} | null,
      timeouts,
      firstPassSec: {median, n},         // solo resueltas, usa firstPassMs ?? wallMs
      wallSec: {median, n},              // corridas con end === 'terminó'
      totalSec,                          // Σ wallMs / 1000
      tokPerSec: {median, n},            // tokensOut / (modelMs/1000), end === 'terminó' y modelMs > 0
      wastedSec: {median, n},            // resueltas: (wallMs - firstPassMs)/1000
      tokensOut: {median, n},            // sin 'sin_tiempo' ni 'error_modelo'
      tokensIn: {median, n}, tokensCache: {median, n},
      tokensPerSolved: number | null,    // Σ tokensOut de todas / solved; null si solved === 0
      secPerSolved: number | null,
      failures: {timeoutUnsolved, finalFails, partial, zero, modelError},
    }],
    matrix: [{ task, cells: [{ id, state: 'pasa'|'parcial'|'no_pasa'|'cortada', passed, total }] }],
    notes: { capability: string, ... },  // una frase de qué no se puede concluir (por datos)
  }
  ```
  Clasificación de fallos (cada corrida no resuelta va a una sola cubeta, por este orden): `modelError` si `end === 'error_modelo'`; `timeoutUnsolved` si `end === 'sin_tiempo'`; `zero` si `testsPassed === 0`; `partial` si `testsPassed > 0`. Además `finalFails` cuenta las resueltas con `finalPass === false` (no es una cubeta de fallo: es aparte).
  Estado de celda: `pasa` si resuelta; `cortada` si `sin_tiempo` sin resolver; `parcial` si `testsPassed > 0`; si no, `no_pasa`.
  `notes.capability`: si los intervalos de Wilson de dos series se solapan, dice «los intervalos de X e Y se solapan con n = N: no hay base para ordenarlos»; si ninguno se solapa lo dice también, sin declarar ganador.

- [ ] **Paso 1: tests** con registros sintéticos (`{task, rep, end, deliverable, finalPass, firstPassMs, wallMs, testsPassed, testsTotal, metrics: {modelMs, tokensIn, tokensOut, tokensCache}}`):
  - corrida `sin_tiempo` con `deliverable: 'pasa'` y `firstPassMs: 157146`: cuenta en `solved`, y `firstPassSec.median` es 157.146;
  - `finalPass: false` con `deliverable: 'pasa'`: `solved` la cuenta y `solvedFinal` no;
  - una serie sin resueltas: `rate` con `value 0`, `firstPassSec.median === null`, `tokensPerSolved === null`, sin `NaN` en ninguna parte (recorrer el objeto y comprobar `Number.isNaN`);
  - `modelMs === 0`: no entra en `tokPerSec` (sin `Infinity`);
  - `tokensPerSolved` = Σ de todas las corridas / resueltas (ejemplo calculado a mano);
  - clasificación de fallos: un caso por cubeta y suma de cubetas + resueltas = n;
  - `matrix` tiene una fila por tarea y una celda por serie en el orden de `series`;
  - `notes.capability` con 14/48 y 13/48 menciona «se solapan».
- [ ] **Paso 2:** `node --test test/compare-metrics.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar `src/compare/metrics.mjs` reutilizando `median` de `stats.mjs` y las constantes de corridas sin tokens (`sin_tiempo`, `error_modelo`) con el mismo valor que `report.mjs`.
- [ ] **Paso 4:** mismo comando. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: métricas de la comparación`.

---

### Tarea 4: Informe HTML

**Archivos:** Crear `src/compare/html.mjs`; Test `test/compare-html.test.mjs`.

**Interfaces:**
- Consume: `Metrics` (Tarea 3).
- Produce: `ANALYSES = ['capacidad','tiempo','tokens','eficiencia','fallos','por-tarea']` y `renderReport(metrics, { analyses = ANALYSES, title }) → string` (documento HTML completo, un solo archivo). Lanza `Error` si `analyses` contiene un nombre fuera de `ANALYSES`.
  - Cada análisis es una `<section id="<nombre>">` con su título, un SVG (barras con barras de error para capacidad; barras de mediana con `n` para tiempo y tokens; puntos para eficiencia; barras apiladas para fallos; cuadrícula coloreada para la matriz), una tabla accesible con los mismos números y una línea «qué se mide / qué no se puede concluir».
  - Paleta apta para daltonismo (una por serie, estable por orden), `prefers-color-scheme` para claro/oscuro, sin `<script src>`, sin `http(s)://` en recursos, sin `@import`.
  - Todo texto dinámico pasa por `esc()` (`& < > " '`); los nombres de serie, modelo y tarea que no cumplan `NAME` se pintan `<oculto>`.
  - Cabecera con las tareas comunes (`n`), las descartadas, y los `warnings`.

- [ ] **Paso 1: tests:**
  - con métricas de ejemplo, el HTML tiene una `<section id=...>` por análisis pedido y ninguna más; `analyses: ['capacidad']` produce solo esa;
  - un nombre de modelo `<script>alert(1)</script>` no aparece sin escapar (se pinta `<oculto>`); un nombre válido con `:` y `.` (`qwen3.8:q8_0`) sí aparece;
  - el HTML no contiene `homedir()`, `userInfo().username` ni `hostname()` aunque se pasen en un campo de entrada (inyecta uno en una tarea y comprueba que sale `<oculto>`);
  - no contiene `<script src`, `http://`, `https://`, `@import`;
  - métricas con una serie sin resueltas: renderiza, sin la cadena `NaN`, `undefined` ni `Infinity`, con «sin datos» donde faltan medianas;
  - `renderReport(metrics, {analyses: ['otro']})` lanza.
- [ ] **Paso 2:** `node --test test/compare-html.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar `src/compare/html.mjs`. Funciones internas pequeñas por gráfica que devuelven strings SVG; sin plantillas externas.
- [ ] **Paso 4:** mismo comando. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: informe HTML con gráficas SVG`.

---

### Tarea 5: Comando `compare`

**Archivos:** Crear `src/compare/command.mjs`; Modificar `bin/pi-here-bench.mjs`; Test `test/compare-command.test.mjs`.

**Interfaces:**
- Consume: `loadSeries`, `alignSeries`, `computeMetrics`, `renderReport`, `ANALYSES`.
- Produce: `compareCommand(names: string[], { results, out, analyses, open, openFn = defaultOpen, log = console.log }) → number` (código de salida). Resuelve `names` como carpetas de `results/` (`safeSegment` de `src/matrix.mjs`), escribe el HTML en `out` (por omisión `results/_comparaciones/<nombres-unidos>.html`, creando la carpeta; `_comparaciones` no es una serie, `readResults` solo mira `runs/`), imprime la ruta, y si `open` llama a `openFn(ruta)` (por omisión `open` de macOS con `spawn`). Errores de comparabilidad: imprime el mensaje en español y devuelve 1 sin escribir nada.
- En `bin`: `compare <nombre>... [--out <archivo>] [--analyses a,b] [--open]`. Se añade a `USAGE`. `parseArgs` acepta `out`, `analyses`, `open`. `analyses` inválido: error con la lista válida, código 2.

- [ ] **Paso 1: tests** (con carpetas temporales y `openFn` falso):
  - dos series válidas → devuelve 0, escribe el archivo, `openFn` solo se llama con `open: true`;
  - suites distintas → devuelve 1, no crea el archivo;
  - una serie en marcha (hay `.partial`): sigue funcionando y no borra la carpeta `.partial` (comprobar que existe después);
  - `--analyses capacidad,tiempo` → el HTML tiene exactamente esas dos secciones;
  - `spawnSync` de `bin` con `compare` sin argumentos → código 2 y uso.
- [ ] **Paso 2:** `node --test test/compare-command.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar y cablear en `bin`.
- [ ] **Paso 4:** mismo comando y luego `npm test`. Esperado: todo PASA.
- [ ] **Paso 5: humo manual** con los resultados reales: `node bin/pi-here-bench.mjs compare polyglot-qwen4 polyglot-qwen38-adaptado polyglot-qwen38-mlx polyglot-inkling --out <scratchpad>/humo.html`. Comprobar a mano: tareas comunes 48; resueltas 6/14/13/5; inkling `solvedFinal` 4; sin `NaN`; `grep -c` de rutas del usuario en el HTML es 0; abrirlo en el navegador y mirar las gráficas.
- [ ] **Paso 6:** commit `feat: comando compare`.

---

### Tarea 6: Experimentos generados y lista de modelos

**Archivos:** Modificar `src/ollama.mjs`; Crear `src/tui/experiments.mjs`; Test `test/tui-experiments.test.mjs` y ampliar `test/ollama.test.mjs`.

**Interfaces:**
- Produce en `src/ollama.mjs`: `listModels({baseUrl}) → [{name, bench: boolean}]` desde `/api/tags` (`bench` es `name` con `-bench` en el nombre del modelo, antes del `:`; ordenado por nombre).
- Produce en `src/tui/experiments.mjs`:
  - `DEFAULTS = {reps: 1, timeLimitSec: 900, thinking: 'medium', commandTimeoutSec: 600, preset: 'bare', autoReply: false}`.
  - `slug(text) → string` (minúsculas, no alfanuméricos → `-`, sin guiones al borde, no vacío).
  - `buildExperiments({models, suites, settings}) → [{name, experiment}]`: uno por (modelo × suite). `name = <suite-id>-<slug(modelo)>`; nombres duplicados tras `slug` lanzan error. Cada `experiment` pasa `parseExperiment`; `suites: [{id, tasks: 'default' | [...]}]`, `fixed: {model: 'ollama/<m>', thinking, autoReply, commandTimeoutSec}`, `variable: 'preset'`, `values: [preset]`, `reference: preset`.
  - `writeExperiments(list, dir) → string[]` (rutas; crea `dir`, no sobrescribe un archivo existente con contenido distinto: lanza; con contenido idéntico lo deja).

- [ ] **Paso 1: tests:** `listModels` contra `fake-ollama` (añadir `/api/tags` si falta) devuelve nombres y marca `bench`; `slug('qwen38-adaptado-bench:q8_0') === 'qwen38-adaptado-bench-q8-0'`; `buildExperiments` con 2 modelos × 2 suites da 4 elementos con nombres distintos y cada uno pasa `parseExperiment`; modelos que colisionan tras `slug` lanzan; `writeExperiments` no pisa un archivo distinto.
- [ ] **Paso 2:** `node --test test/tui-experiments.test.mjs test/ollama.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar.
- [ ] **Paso 4:** mismo comando. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: modelos de Ollama y experimentos generados para el TUI`.

---

### Tarea 7: Widgets y pantallas puras del TUI

**Archivos:** Crear `src/tui/widgets.mjs`, `src/tui/screens.mjs`; Test `test/tui-widgets.test.mjs`, `test/tui-screens.test.mjs`.

**Interfaces:**
- `widgets.mjs`: `parseKey(buffer) → 'up'|'down'|'left'|'right'|'enter'|'space'|'esc'|'ctrl-c'|'backspace'|{char}|null` a partir de los bytes que llegan en modo raw. `list({items, multi, cursor, selected}, key) → state` y `renderList(state, {width, height}) → string[]` (desplazamiento cuando no cabe; marcas `[x]`).
- `screens.mjs`: máquina de estados `{screen, ...}` con `initial(ctx) → state`, `reduce(state, key, ctx) → {state, effect?}` y `render(state, {width, height}) → string`. Los efectos son datos, no acciones: `{type: 'launch', experiments}`, `{type: 'compare', names, analyses}`, `{type: 'pause'}`, `{type: 'exit'}`.
  - Pantallas: `menu` (Lanzar series / Comparar / Salir), `models`, `suites`, `settings`, `confirm` (resumen: nº de experimentos, nº de corridas, aviso de modelos no `-bench`, sin promesa de duración), `progress`, `pick-results` (agrupa por suite, marca parciales), `analyses` (casillas, todas marcadas), `done`.
  - `ctx` trae los datos (modelos, suites, series disponibles, `ollamaOk`). Con `ollamaOk: false`, «Lanzar» no se puede elegir y la pantalla dice por qué; «Comparar» sí.
  - Mínimo de 1 modelo y 1 suite para continuar; mínimo de 1 serie para comparar.

- [ ] **Paso 1: tests:**
  - `parseKey(Buffer.from('\x1b[A')) === 'up'`, `'\r'` → `enter`, `' '` → `space`, `'\x03'` → `ctrl-c`, `'\x1b'` solo → `esc`;
  - `list` con `multi`: espacio marca y desmarca, el cursor no sale de rango; `renderList` con 100 elementos y `height 10` muestra solo una ventana que contiene el cursor;
  - flujo «Lanzar»: menú → modelos (elegir dos) → suites (una) → ajustes (por defecto) → `confirm` → `enter` devuelve el efecto `launch` con 2 experimentos; `esc` retrocede una pantalla;
  - no deja continuar sin modelos;
  - `confirm` muestra aviso cuando hay un modelo sin `-bench`;
  - flujo «Comparar»: elegir dos series y quitar un análisis → efecto `compare` con esos nombres y esos análisis;
  - `ollamaOk: false`: el efecto `launch` no es alcanzable;
  - `render` no lanza con `width: 20, height: 5` (terminal minúscula) y devuelve un aviso.
- [ ] **Paso 2:** `node --test test/tui-widgets.test.mjs test/tui-screens.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar. Cadenas ANSI mínimas (negrita, inverso, color); sin librerías.
- [ ] **Paso 4:** mismo comando. Esperado: PASA.
- [ ] **Paso 5:** commit `feat: pantallas puras del TUI`.

---

### Tarea 8: Lanzador, terminal y comando `tui`

**Archivos:** Crear `src/tui/launch.mjs`, `src/tui/terminal.mjs`; Modificar `bin/pi-here-bench.mjs`; Test `test/tui-launch.test.mjs`.

**Interfaces:**
- `launch.mjs`: `runChain(experimentFiles: string[], { spawnFn = spawn, node = process.execPath, bin, onLine, onExit }) → {pause(), stop(), done: Promise<{results: [{file, code}]}>}`. Lanza `node <bin> run <archivo>` para cada archivo, **uno tras otro**; si uno devuelve un código ≠ 0, se detiene la cadena y lo informa (igual que `chain.sh`). `onLine` recibe cada línea de stdout/stderr del hijo; el progreso (`[n/total]`) se extrae con `/^\[(\d+)\/(\d+)\] (.+)$/` en la capa de pantallas. `pause()` ejecuta `pause <nombre>` del experimento en curso (el medidor termina la corrida y sale con 0, y la cadena **no** pasa al siguiente: queda en estado `pausada`). `stop()` manda SIGINT al hijo.
- `terminal.mjs`: `runTui({ctx, stdin, stdout, handlers})`: modo raw, pantalla alternativa, restaura **siempre** (también con excepciones y `SIGINT`), redibuja con `stdout.on('resize')`, llama a `reduce`/`render` y ejecuta los efectos con `handlers`. Si `!stdin.isTTY`, no arranca y devuelve un error en español.
- `bin`: `tui` sin argumentos ni opciones; reúne `ctx` (modelos de `listModels`, con `ollamaOk` según si responde; series de `results/` con su suite desde el manifiesto; suites desde `SUITES`), escribe los experimentos con `writeExperiments(…, experiments/generados)`, y conecta efectos: `launch` → `runChain`, `compare` → `compareCommand` con `open: true`, `pause`, `exit`.

- [ ] **Paso 1: tests** (`spawnFn` falso que emite líneas y códigos de salida):
  - dos archivos, ambos salen 0 → los lanza en orden, no en paralelo (el segundo no arranca hasta que sale el primero);
  - el primero sale con 1 → el segundo nunca se lanza y `done` informa el código;
  - `pause()` lanza `pause <nombre>` y la cadena termina como `pausada` sin lanzar el siguiente;
  - `stop()` envía SIGINT al hijo en curso;
  - `runTui` con streams falsos: entra y sale de modo raw; una excepción dentro del `reduce` restaura el terminal; `stdin.isTTY === false` devuelve error sin tocar el modo raw;
  - `ctrl-c` con una cadena en marcha pide confirmación y, sin ella, no llama a `stop()`.
- [ ] **Paso 2:** `node --test test/tui-launch.test.mjs`. Esperado: FALLA.
- [ ] **Paso 3:** implementar y cablear `tui` en `bin`; añadirlo a `USAGE`.
- [ ] **Paso 4:** mismo comando y `npm test`. Esperado: todo PASA.
- [ ] **Paso 5: humo manual** en una terminal real, sin lanzar un modelo de verdad: abrir `tui`, recorrer «Comparar» con los resultados de Polyglot y abrir el HTML; recorrer «Lanzar» hasta la pantalla de confirmación y salir con `esc` (no confirmar). Comprobar que el terminal queda restaurado tras Ctrl-C.
- [ ] **Paso 6:** commit `feat: TUI para lanzar series y comparar`.

---

### Tarea 9: Documentación y cierre

**Archivos:** Modificar `README.md`, `README.en.md`.

- [ ] **Paso 1:** documentar `tui` y `compare` (opciones, qué métricas hay y qué significan, que el HTML es local y privado, reglas de comparabilidad, que no hay ranking), y avisar de que el análisis de sesiones con un modelo y los sets propios son trabajo posterior.
- [ ] **Paso 2:** `npm test`. Esperado: todo PASA (más de los 465 de partida).
- [ ] **Paso 3:** commit `docs: tui y compare`.
