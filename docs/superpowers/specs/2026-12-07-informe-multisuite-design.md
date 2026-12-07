# Informe de comparación multi-suite — diseño

Estado: aprobado por el usuario en conversación (2026-12-07, «si»). Amplía [`2026-12-07-tui-comparar-design.md`](2026-12-07-tui-comparar-design.md).

## Intención

El informe de `compare` ya compara series de una misma suite. El usuario pidió tres cosas más (texto literal: «el informe debiera tener una referencia a los test de cada caso para poder ver de qué se trataba. El informe también debiera tener las fuentes de diferentes corridas o sumarlas, tal vez agrupando por modelos. Por ejemplo, para tener golf y polyglot. Lo mismo que las skills, superpowers, etc. que se hayan utilizado deberían detallarse en el mismo»):

1. **Referencia a los tests de cada caso**: poder ver de qué iba cada tarea.
2. **Varias fuentes en un informe**, agrupadas por modelo: un modelo con golf (`resuelve`) y con Polyglot a la vez.
3. **Configuración detallada**: preset, skills, extensiones (superpowers…), versiones y ajustes de cada serie.

La prioridad del informe no cambia: capacidad de resolver, luego tiempo, luego tokens.

## Objetivos

- Un informe puede mezclar carpetas de resultados de suites distintas y de enunciados distintos de una misma suite.
- Vista por modelo que cruza las suites sin inventar un porcentaje global.
- En «Por tarea», cada tarea se despliega y muestra su enunciado y sus tests.
- Sección «Configuración» con lo que cada serie usó, comparable de un vistazo (qué difiere entre series).
- Cero cambios en el medidor, en `results/` y en las dependencias.

## No objetivos / antiobjetivos

- **No** se suman porcentajes de suites distintas en una sola tasa: no son comparables (distinta dificultad, distinto calificador). La suma que se muestra es un **recuento** («N de M tareas») y lo dice.
- **No** hay ranking ni «ganador» (principio del informe actual).
- **No** se tocan `run`, `runner`, `driver`, calificadores ni el formato de `results/`.
- **No** se analizan sesiones ni se muestra texto de sesiones.
- **Antiobjetivo**: que el HTML filtre rutas del usuario. Los manifiestos guardan rutas (`~/.pi/agent/npm/...`, `piArgs`): el informe muestra **nombres, versiones y huellas**, nunca rutas ni `piArgs`.
- No se publica nada ni se hace push.

## Restricciones

- Node `>=20.12`, ESM, `node --test`. HTML de un solo archivo, CSS y SVG en línea, sin scripts ni recursos externos.
- Todo texto que llega a la página pasa por una validación o se escapa. Los nombres que pueden escribir las corridas siguen la regla `NAME` (`<oculto>` si no cumplen); los nuevos campos (paquete, versión, huella) tienen su propia expresión estricta.
- Comparar sigue siendo de solo lectura y vale con una serie en marcha.

## Enfoques considerados

| | Qué | Coste |
|---|---|---|
| **A (elegido)** | El informe se organiza en **grupos comparables** (mismo suite, hash, versión y variante de enunciado). Cada grupo conserva las reglas y análisis de hoy. Encima, una vista por modelo cruza los grupos. | Cambio contenido en `compare`; reutiliza todo el cálculo actual por grupo |
| B | Quitar la regla de comparabilidad y mezclar todo en una sola tabla | Descartado: compararía manzanas con peras (distinto calificador, enunciado, dificultad) |
| C | Un informe por suite y un índice que los enlaza | Descartado: el usuario quiere verlo en el mismo informe |

## Diseño

### Grupos y series

- Una **serie** sigue siendo `(carpeta, brazo)`, ahora también **por suite**: un experimento con dos suites produce una serie por brazo y suite (hoy solo lee `manifest.suites[0]`). Los registros se separan por `record.suite`.
- Un **grupo** reúne las series con la misma suite, el mismo hash de suite, la misma versión de enunciado y la misma variante de enunciado. `alignSeries` pasa a trabajar **por grupo**: tareas comunes dentro del grupo, avisos de ajustes distintos dentro del grupo. Un grupo sin tareas comunes, un ensayo (rehearsal) o una serie vacía siguen rechazándose con mensaje en español.
- Los grupos se ordenan por suite y variante; el título de cada uno es `<suite> · enunciado <variante|por defecto>` y dice cuántas series y tareas tiene.
- Dos series de grupos distintos nunca se comparan entre sí; solo se cruzan en la vista por modelo.

### Vista por modelo (encima de los grupos)

Solo aparece si el informe tiene **más de un grupo**. Tabla con una fila por serie, agrupadas por modelo:

| Modelo | Serie | Grupo | Resueltas | Intervalo 95 % |
|---|---|---|---|---|
| qwen4 | resuelve-qwen4 | codegolf-js · resuelve | 21 de 30 | … |
| qwen4 | polyglot-qwen4 | polyglot-js | 6 de 48 | … |
| | **Total qwen4** | | **27 de 78 tareas** | *(sin intervalo)* |

- Subtotal «Total del modelo» solo cuando un mismo modelo y brazo aparece en ≥ 2 grupos y cada grupo aporta **una** serie para ese modelo y brazo; es un recuento, con la nota «suma de recuentos: las suites no tienen la misma dificultad».
- Color: sigue a la **entidad** (modelo + brazo), no a la posición; el mismo modelo tiene el mismo color en todos los grupos. Como mucho 8 entidades distintas en el informe (la paleta validada); más se rechaza con mensaje.
- Si el mismo nombre de modelo aparece con huellas (`digest`) distintas, se avisa («el modelo X tiene dos huellas»).

### Referencia a los tests de cada caso (dentro de «Por tarea»)

Cada grupo muestra su matriz de hoy y, debajo, **un `<details>` por tarea** con:

- Nombre y enunciado (`statement` en golf, `instructions` en Polyglot), recortado a 4000 caracteres con «…» si se pasa.
- Tests:
  - **Polyglot**: número de tests y sus títulos, sacados del spec oculto (`test(`, `it(`, `xtest(`, `test.skip(`… con literal de cadena) con un lector sencillo; lo que no se pueda leer se cuenta como «N tests (títulos no legibles)».
  - **Golf**: número de casos de `tests.jsonl` y los tres primeros como `entrada → salida` (recortados a 80 caracteres cada uno).
- Cuántos tests pasó cada serie en esa tarea (`17/19`), que la matriz ya conoce.
- Fuente de la suite (texto fijo por suite): Polyglot = «Aider-AI/polyglot-benchmark (Exercism), commit `<COMMIT>`»; golf = «go-codegolf-benchmark (bjin)».

De dónde sale: de la suite importada (`data/suites/<suite>/tasks/<id>`), no de las sesiones. Esos textos son públicos (Exercism y el benchmark de golf), pero se escapan igual. Si falta la carpeta o su `suite.json` tiene un hash distinto al de la serie, la tarea sale sin referencia con la nota «sin referencia: la suite importada no coincide con la corrida» (nunca se muestra una referencia que podría no ser la de la corrida).

### Configuración (nuevo análisis `configuracion`)

Una sección por informe con una columna por serie (agrupadas por grupo), las filas:

- **Modelo**: nombre, huella corta (12 hex del `digest`), cuantización, contexto, parámetros de muestreo del modelo (`temperature`, `top_p`, `top_k`, …, como texto validado).
- **Herramientas**: `pi` (versión), Ollama (versión), Node, commit del banco y si el árbol estaba sucio.
- **Preset / brazo**, `thinking`, `autoReply`, `tools`, variante y versión del enunciado, `timeLimitSec`, `commandTimeoutSec`, `reps`.
- **Extensiones**: paquete y versión (`@tsubus/pi-superpowers 7.0.2`), huella corta.
- **Skills**: nombre y huella corta de cada una (`using-superpowers`, `brainstorming`, …).
- Una línea «Diferencias» por grupo con las filas que difieren entre series, para ver de un vistazo qué cambió (por ejemplo, `bare` contra `superpowers`).
- Datos que faltan en manifiestos antiguos se muestran como «sin datos», no rompen.

Nunca se muestran: rutas (`path`), `piArgs`, `piEntry`/`piProvider` completos, ajustes de servidor con rutas. Los campos se validan: paquete `^(@[a-z0-9._-]+/)?[a-z0-9._-]{1,64}$`, versión `^[0-9A-Za-z.+-]{1,32}$`, huella hexadecimal, nombres de skill con `NAME`; si no cumplen, `<oculto>`.

### Análisis seleccionables

`ANALYSES` gana `configuracion` (siete). Por defecto todos. `--analyses` y el TUI lo ofrecen. «Por tarea» ahora incluye la referencia.

### TUI

- La pantalla de comparar deja de rechazar series de suites distintas y agrupa la lista por modelo, mostrando la suite y el estado de cada carpeta.
- Nada más cambia en el TUI.

### CLI

`compare <carpeta>...` igual que hoy; el nombre del archivo por defecto sigue siendo `results/_comparaciones/<nombres>.html` (límite de longitud: ver Pruebas). `compareCommand` recibe `suitesDir` (por defecto `data/suites` de la raíz del proyecto).

## Estados y errores

- Una carpeta mezcla varios grupos: normal, se separan.
- Un solo grupo: el informe es el de hoy con referencia y configuración; sin vista por modelo.
- Suite sin carpeta importada o con hash distinto: se compara igual, sin referencia (aviso por tarea y uno general).
- Más de 8 entidades: se rechaza con mensaje.
- Todo error de comparar sigue siendo «No se puede comparar: …» con código 1.

## Pruebas

- `loadSeries` con un experimento de dos suites (registros sintéticos): una serie por brazo y suite, `partial` por suite.
- `alignSeries` por grupo: dos grupos, tareas comunes por grupo, grupo sin tareas comunes rechaza, ensayo rechaza, variantes distintas ya no rechazan sino que separan.
- Vista por modelo: suma de recuentos correcta, sin subtotal cuando un grupo aporta dos series del mismo modelo y brazo, ausente con un solo grupo; huellas distintas avisan.
- Referencia: Polyglot (títulos de `test(`, `it(`, `xtest(`, comillas simples, dobles y de plantilla), golf (recuento y tres ejemplos), recorte de textos largos, suite ausente y hash distinto → sin referencia.
- Configuración: extensiones y skills con versión y huella; manifiesto antiguo sin esos campos; el HTML **no contiene** `/Users/`, `~/`, `piArgs` ni rutas (prueba con rutas reales del manifiesto); nombres hostiles (`<script>`, comillas) se ocultan o escapan.
- HTML: un `<details>` por tarea; la sección de configuración y la vista por modelo se pueden desactivar con `--analyses`.
- Humo manual con los resultados reales: `resuelve-qwen4` + `polyglot-qwen4` + `resuelve-inkling` + `polyglot-inkling` en un solo informe, abrirlo en el navegador y revisarlo. Nombre de archivo por defecto: si pasa de 120 caracteres se acorta con un hash (hoy cuatro nombres largos lo pasarían).

## Fuera de alcance

- Conjuntos de experimentos propios (subproyecto aparte, ya acordado).
- Análisis de sesiones con un modelo.
- Publicar el informe o la nota del gitpage.
