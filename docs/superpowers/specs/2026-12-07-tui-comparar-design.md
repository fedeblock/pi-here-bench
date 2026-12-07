# TUI para lanzar series y comparar modelos — diseño

Estado: pendiente de aprobación.

## Intención

Hoy `pi-here-bench` es solo línea de comandos: elegir modelos y pruebas exige escribir un JSON en `experiments/`, y no hay forma de ver varias series juntas (las cuatro de Polyglot se compararon a mano con un script). Queremos:

1. Un **TUI** (`pi-here-bench tui`) para lanzar series eligiendo modelos y suites, y para generar comparaciones.
2. Un **informe HTML** que se abre en el navegador, con gráficas, que compara las series elegidas.

La pregunta que debe poder responder el informe, en este orden: **¿qué capacidad tiene cada modelo para resolver problemas?**, luego **¿cuánto tiempo le cuesta?**, luego **¿cuánto cuesta en tokens?**. Las variables concretas las decidió el diseñador (sección «Métricas»).

## Objetivos

- Lanzar series desde el TUI sin escribir JSON, con las mismas garantías de hoy (preflight, GPU libre, Songe, un solo banco a la vez).
- Comparar series ya hechas o en curso (la lectura no escribe nada).
- Elegir qué análisis incluye el informe.
- HTML de un solo archivo, sin conexión, sin librerías externas, con gráficas SVG.
- Cero dependencias nuevas: Node a secas (`>=20.12`), como hoy.

## No objetivos / antiobjetivos

- **No** se toca el medidor: `run`, `runner`, `driver`, el calificador y el formato de `results/` quedan igual.
- **No** se analizan sesiones con un modelo en esta fase (segunda fase, aparte; ver «Fuera de alcance»).
- **No** se declara un «ganador» ni un ranking: el informe muestra datos con su incertidumbre y deja la conclusión a quien lo lee. Es el mismo principio de los informes actuales («descriptivo»), llevado a la comparación.
- **No** se publica nada: el HTML es local y privado. Antiobjetivo: que el HTML filtre rutas, usuario, nombre del equipo, títulos de diálogos o texto de sesiones.
- **No** se suben resultados ni se hace push.

## Restricciones

- Node `>=20.12`, ESM, sin dependencias nuevas. Tests con `node --test`, como hoy.
- Las series siguen siendo experimentos del formato actual (`parseExperiment`): una suite o más, una variable (`preset`), valores.
- El TUI requiere terminal interactiva; sin TTY, se niega con un mensaje claro.
- Comparar es de solo lectura (`readResults`, que no borra `*.partial`); por tanto puede abrirse con una serie en marcha.
- Lanzar series respeta el candado existente (`lock.mjs`): si ya hay un banco corriendo, el TUI no lanza otro.

## Enfoques considerados

| | Qué | Coste |
|---|---|---|
| **A (elegido)** | TUI sin dependencias (modo raw de stdin + ANSI); HTML autocontenido con SVG generado por nosotros | Más trabajo de interfaz, proyecto sigue sin dependencias, HTML sin CDN ni fugas |
| B | TUI con Ink; HTML con Chart.js incrustado | Más rápido y vistoso; primera dependencia externa; hay que revisar qué se incrusta |
| C | Solo `compare` HTML y TUI después | Descartado por el usuario: pidió «run and compare en TUI» |

El usuario eligió A (2026-12-07). El análisis con modelo queda para una segunda fase (propuesta aceptada).

## Diseño

### Piezas

1. `src/compare/` — lectura y cálculo, **sin E/S de terminal**:
   - `load.mjs`: `loadSeries(dirs)` usa `readResults` y devuelve `[{name, manifest, records, model, suite…}]`.
   - `metrics.mjs`: funciones puras que, dadas las series, producen el modelo de datos del informe (sección «Métricas»).
   - `html.mjs`: `renderReport(data, {analyses})` → string HTML. Gráficas SVG hechas a mano.
2. `src/tui/` — pantallas y lanzador:
   - `screens.mjs`: estado y funciones puras `(estado, tecla) → estado` y `render(estado) → string`, por pantalla.
   - `terminal.mjs`: lo único que toca `stdin`/`stdout` (modo raw, restaurar al salir, Ctrl-C, redimensionado).
   - `launch.mjs`: genera experimentos y lanza `bin/pi-here-bench.mjs run` como procesos hijos, uno tras otro (lo que hoy hace `chain.sh`); sigue su salida para mostrar progreso.
3. `src/ollama.mjs`: añadir `listModels()` (`/api/tags`) para ofrecer modelos.
4. `bin/pi-here-bench.mjs`: nuevos comandos `tui` y `compare <carpeta>... [--out <archivo.html>] [--analyses a,b,c] [--open]`. `compare` existe también como comando para que el TUI y los scripts compartan la misma ruta de código.

### Flujo «Lanzar series» (TUI)

1. Lista de modelos de Ollama (multi-selección). Los `*-bench` se marcan como recomendados (llevan `num_ctx` fijo); un modelo no `-bench` se puede elegir pero muestra aviso (el contexto lo decide el servidor y puede no ser comparable).
2. Suite(s): `codegolf-js`, `polyglot-js` (de `SUITES`), tareas por defecto; opcionalmente subconjunto.
3. Ajustes con valores por defecto de las series actuales: `reps 1`, `timeLimitSec 900`, `thinking medium`, `commandTimeoutSec 600`, preset `bare`, `autoReply false`.
4. Resumen: nº de corridas, nombres de experimento generados, estimación mínima de tiempo (no se promete duración). Confirmación explícita.
5. Ejecución en cadena: un experimento por (modelo × suite), en orden. Pantalla de progreso (`[n/total]`, corrida actual, tiempo). Tecla para **pausar** (usa el `pause` existente) y para salir sin matar la serie. Si una serie para con error, la cadena se detiene y lo dice (igual que `chain.sh`).

Los JSON generados se escriben en `experiments/generados/<nombre>.json` y se pueden relanzar a mano con `run`. Nombre: `<suite>-<modelo-slug>` (minúsculas, números y guiones, como exige `parseExperiment`).

### Flujo «Comparar» (TUI)

1. Lista las carpetas de `results/` con su suite, modelo y estado (completo/parcial); se agrupan por suite.
2. Multi-selección de series (mínimo 1, normalmente 2 o más).
3. Casillas de análisis (ver abajo).
4. Genera el HTML en `results/_comparaciones/<nombre>.html`, y lo abre en el navegador (`open` en macOS).

### Reglas de comparabilidad

- Solo se comparan series de la **misma suite** (con el mismo hash de suite y la misma versión de enunciado, si el manifiesto los guarda). Si no coinciden: el informe se niega y dice por qué.
- Se avisa (sin negarse) si difieren `timeLimitSec`, `thinking`, `commandTimeoutSec` o `reps`.
- Solo cuentan las **tareas hechas por todas** las series comparadas; el informe dice cuántas quedan y cuáles se descartan.
- Series de ensayo (rehearsal) se rechazan, como en `--publish`.

### Métricas

Todas calculadas por modelo y por tarea sobre las tareas comunes.

**1. Capacidad (primero)**
- Resueltas: nº y % de corridas con `deliverable === 'pasa'` (alguna copia guardada pasó dentro del límite, definición vigente del informe).
- Resueltas con archivo final: `finalPass`, mostrada al lado, porque difiere (p. ej. inkling 5 contra 4).
- Intervalo de Wilson al 95 % sobre la tasa, dibujado como barra de error. Sin tests de significación ni «mejor que».
- Matriz modelo × tarea (pasa / parcial con `testsPassed/testsTotal` / no pasa / cortada): se ve qué ejercicios nadie resuelve y cuáles distinguen modelos.

**2. Tiempo**
- Mediana del tiempo hasta la primera solución que pasa, **solo sobre las corridas resueltas**, con su `n` (sin contar fallos como 900 s, que oculta información).
- Mediana de duración de las corridas que terminan solas, y tiempo total de la serie.
- Velocidad: tok/s mediana = `tokensOut / modelMs` en corridas `terminó`.
- Tiempo perdido tras resolver: corridas resueltas que siguieron hasta el límite o cuyo archivo final falla (`wallMs − firstPassMs`).

**3. Tokens**
- Tokens de salida por corrida (mediana, sin corridas `sin_tiempo`/`error_modelo`, regla existente del informe) y tokens de entrada y de caché.
- Coste por solución: Σ tokens de salida de **todas** las corridas / nº de resueltas (el coste de acertar una, contando lo gastado en fallar). Igual para tiempo: Σ `wallMs` / resueltas.

**4. Eficiencia**
- Gráfico de puntos: resueltas (eje y, con intervalo) contra coste por solución en tokens (eje x), un punto por modelo. Alternativa en tiempo.

**5. Fallos** (clasificación mecánica, sin interpretar)
- Cortada por tiempo sin pasar · pasó pero el archivo final falla · tests parciales · cero tests · error del modelo. Barras apiladas por modelo.

El informe lleva, bajo cada gráfica, una línea que dice qué se mide y qué **no** se puede concluir con ese `n` (por ejemplo «14 contra 13 de 48 con un intento por ejercicio: las barras se solapan»). Esa línea sale de datos (si los intervalos se solapan), no de un modelo.

### Análisis seleccionables

`capacidad`, `tiempo`, `tokens`, `eficiencia`, `fallos`, `por-tarea` (la matriz). Por defecto, todos. Se eligen en el TUI y con `--analyses`.

### El HTML

- Un solo archivo, CSS y SVG en línea, sin scripts externos ni CDN; un poco de JS opcional solo para mostrar detalle al pasar el ratón (puede omitirse con `<title>` de SVG).
- Colores distinguibles por daltonismo, claro/oscuro con `prefers-color-scheme`, tablas accesibles junto a cada gráfica.
- **Contenido permitido**: nombres de modelo y de serie, ids de suite y de tarea, números. **Prohibido**: rutas, usuario, nombre del equipo, títulos de diálogo, texto de sesiones, mensajes de extensiones. Misma disciplina que `--publish`: se construye desde una lista de campos y un test comprueba que el HTML no contiene rutas del usuario.
- Los nombres vienen de las sesiones (las puede escribir una corrida): se validan con la misma expresión de `report.mjs` (`NAME`) y se escapa todo el HTML.

### Estados y errores

- Sin Ollama accesible: el TUI lo dice y deja comparar (no lanzar).
- Serie vacía o sin tareas comunes: el informe se niega con mensaje.
- Terminal pequeña: se muestra aviso y las listas se desplazan.
- Ctrl-C: restaura el terminal; si hay una serie en marcha pregunta antes de salir y no la mata sin confirmar.

### Pruebas

- Cálculo (`metrics.mjs`) con registros sintéticos, incluyendo el caso real: corrida cortada por tiempo que sí resolvió; `finalPass` falso con `deliverable: 'pasa'`; `NaN` y divisiones por cero (cero resueltas).
- Wilson contra valores conocidos.
- HTML: genera, no contiene rutas del usuario, escapa nombres hostiles, un SVG por análisis elegido.
- Pantallas: funciones puras con teclas simuladas; `launch` con un `spawn` falso y `listModels` falso. El `terminal.mjs` se prueba con streams falsos.
- Un ensayo sobre los resultados reales de Polyglot (los cuatro) como prueba de humo manual, sin lanzar ningún modelo.

## Fuera de alcance (segunda fase)

Análisis de sesiones con un modelo. Requiere decidir qué modelo (local o remoto), no se puede ejecutar a la vez que una serie (misma GPU) y su salida son hipótesis, no medidas. El modelo de datos y el HTML dejan una sección reservada para ello, pero no se implementa.

## Lo que queda al constructor

- Qué campos del `manifest.json` identifican el hash de suite y la versión de enunciado para la regla de comparabilidad: verificarlo en `src/store.mjs`/`runenv.mjs`.
- Detalles visuales del TUI (colores, teclas) y de las gráficas.
- Cómo se detecta una serie en marcha para mostrarla como «parcial».

## Decisiones tomadas por el diseñador (a revisar)

1. Los JSON generados van a `experiments/generados/` y los informes a `results/_comparaciones/`.
2. Un experimento por (modelo × suite), siempre con preset `bare` y variable `preset`.
3. Intervalo de Wilson al 95 % y ningún test de significación ni ranking.
4. Tiempo hasta pasar se calcula solo sobre las resueltas (distinto del informe actual, que cuenta los fallos como el límite).
5. Se niega a comparar suites o enunciados distintos.
6. Modelos no `-bench` se permiten con aviso.
