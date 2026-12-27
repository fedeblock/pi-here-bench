# Guía de uso

**Español** · [English](guia-de-uso.en.md)

Para qué sirve la herramienta (capacidad de modelos locales en código y, a futuro, RAG, traducción, documentos sensibles o información médica) y qué mide hoy: [README, «Preguntas frecuentes»](../README.md#preguntas-frecuentes).

Esta guía lleva de cero a un informe comparativo. La instalación del modelo y de `pi` está en el [README](instalacion.md); aquí se parte de que ya está hecha.

Todas las órdenes se ejecutan desde la carpeta `pi-here-bench`. Abreviamos `node bin/pi-here-bench.mjs` como `pi-here-bench`.

## 1. Comprobar que todo está listo

```
node --version        # 20.12 o posterior
ollama list           # debe verse el modelo del experimento
pi --version
npm test              # opcional: las pruebas no usan el modelo real
```

Antes de correr, el banco comprueba que no haya otra cosa usando la GPU, ni sesiones de `pi` abiertas, ni otro banco corriendo. Si falla, lo dice y no arranca.

## 2. Importar las suites

Una suite es un conjunto de tareas con sus tests. Hay dos:

| Suite | Qué es | Importar |
|---|---|---|
| `codegolf-js` | Problemas de código mínimo en JavaScript (go-codegolf-benchmark). Cada tarea se prueba contra casos de entrada y salida. | `pi-here-bench import codegolf` |
| `polyglot-js` | Ejercicios de Exercism de Aider Polyglot, en JavaScript. Cada tarea trae un archivo de tests de Jest. | `pi-here-bench import polyglot` |

Se importan una sola vez y quedan en `data/suites/`. El informe lee de ahí el prompt y los tests de cada tarea, así que **no borres esa carpeta** si quieres la referencia en tus informes.

## 3. Lanzar series

Hay dos caminos: el TUI (menú) o el archivo de experimento a mano.

### 3a. Con el TUI

```
pi-here-bench tui
```

Necesita una terminal interactiva. Teclas: flechas para moverse, **espacio** marca o desmarca, **Enter** sigue, **Esc** vuelve, **Ctrl-C** sale (pide confirmación si hay una serie en marcha).

Flujo de «Lanzar series»:

1. **Modelos**: los de tu Ollama. Marca uno o varios. Un modelo que no fija su propio `num_ctx` se puede elegir, pero avisa: el contexto lo decide el servidor y puede no ser comparable.
2. **Suites**: marca una o varias (también tus sets, con `[set]`).
3. **Ajustes** (← → cambian el valor):
   - Repeticiones por tarea: 1, 2, 3 o 5.
   - Límite por ejecución: 300, 600, 900, 1800, 3600 o 5400 s.
   - Razonamiento: `off`, `low` o `medium`.
   - Límite de cada comando: 300, 600 o 1200 s.
   - Prompt: el de la suite, o uno de los que ofrecen todas las suites marcadas (p. ej. `solve-tmp`).
4. **Confirmar**: muestra cuántos experimentos y cuántas ejecuciones como mínimo. La duración no se puede anticipar.

El TUI escribe **un experimento por modelo y suite** en `experiments/generados/` y los lanza uno tras otro con `run`. Si ya hay uno con ese nombre y otros ajustes, no lo pisa: la serie nueva se llama `…-2`, `…-3`. Pulsa **p** para pausar la cadena: termina la ejecución en curso y se detiene. Al acabar, **Enter** vuelve al menú.

No se puede lanzar mientras otro banco corre. Si Ollama no responde, la opción aparece desactivada.

Entre un experimento y el siguiente, el TUI descarga de Ollama los modelos cargados (si no hay otro banco corriendo), para que `run` no se niegue por «otro modelo cargado».

Otras entradas del menú:

- **Lanzar o reanudar un experimento existente**: lista los archivos de `experiments/`, `experiments/generados/` y los tuyos guardados en una carpeta de `results/` (fuera de git), con lo hecho de cada uno (`3/31 hechas, 28 pendientes` o `completa`). Los que empiezan por `humo` o `piloto` van al final. Marca uno o varios y se lanzan en orden. Sirve también para reanudar o repetir lo que falló al arrancar: `run` conserva las ejecuciones guardadas y hace solo las pendientes. Un archivo con errores sale marcado y no se puede elegir. Así se lanzan los experimentos escritos a mano (listas de tareas, variables o `reps` distintas por serie).
- **Estado de las series**: una tabla por conjunto de tareas, con una fila por modelo y una columna por pasada (el `-p1`, `-p2`… con que termina el nombre de la serie). Cada celda dice las tareas resueltas (`resueltas/hechas` si no ha terminado) y cuántas acabaron con la salida cortada (`c`), sin tiempo (`t`) o con error del modelo (`e`). Arriba, qué está en marcha, aunque lo hayas lanzado fuera del TUI. Se actualiza sola cada 10 s y solo lee. Los humos y pilotos no salen.
- **Descargar de Ollama**: aparece si hay modelos cargados. Los descarga (`keep_alive` 0), como `ollama stop`. Se niega si hay un banco corriendo, porque descargaría el modelo que se está midiendo.

**Lo que el TUI no hace.** «Lanzar series» escribe un experimento por modelo y suite con una sola variable, `preset`, y todas las tareas por defecto. Para otras tareas o variables, escribe el archivo a mano (3b) y lánzalo con «Lanzar o reanudar un experimento existente». «Comparar series» sirve para cualquier serie de `results/`; las ordena por suite y pasada, para marcar juntos los modelos de una misma pasada.

### 3b. A mano

Un experimento es un JSON. Los de `experiments/` sirven de modelo. Este es uno mínimo de `codegolf-js`:

```json
{
  "name": "resuelve-qwen4",
  "suites": [{ "id": "codegolf-js", "tasks": "default" }],
  "reps": 3,
  "timeLimitSec": 1800,
  "fixed": {
    "model": "ollama/qwen4-bench:35b-a3b-nvfp4",
    "thinking": "medium",
    "autoReply": false,
    "prompt": "solve",
    "commandTimeoutSec": 600
  },
  "variable": "preset",
  "values": ["bare"],
  "reference": "bare"
}
```

- `name`: nombre de la serie; los resultados quedan en `results/<name>/`.
- `suites`: una o varias suites, o [sets propios](disena-tu-set.md).
- `variable` y `values`: lo que se compara dentro del experimento (por ejemplo `preset` con `bare` y `superpowers`). Con un solo valor, es una serie simple.
- `fixed`: lo que no cambia: modelo, razonamiento, prompt, límite de comandos.
- `fixed.prompt`: la variante del prompt. En `codegolf-js`: `golf` (lo más corto posible), `solve` (solo que sea correcto) y `solve-tmp`. En `polyglot-js`: `solve` y `solve-tmp`. `solve-tmp` es `solve` más una línea que manda los archivos temporales a `$TMPDIR` y no a `/tmp`, que el sandbox niega; ahorra turnos. Las series con variantes distintas se comparan en grupos separados.

**Series largas.** Con un modelo lento (por ejemplo un 27 B en Q8 con 262144 tokens de contexto) sube `timeLimitSec` (hasta 5400 en nuestras series) y baja `reps` a 1 en las tareas que tardan; el informe marca como «sin tiempo» las ejecuciones que agotan el límite. Si dos series difieren en límite o repeticiones, `compare` lo avisa.

Para otro modelo, copia un experimento y cambia `name` y `fixed.model`. Si el modelo no razona, pon `fixed.thinking` en `"off"`. El modelo debe estar declarado en `models.json`.

```
pi-here-bench run experiments/resuelve-qwen4.json
```

Guarda cada ejecución al terminar. Para pausar: `Ctrl-C` una vez (termina la ejecución en curso) o, desde otra terminal, `pi-here-bench pause resuelve-qwen4`. Para reanudar, repite la misma orden `run`. Los detalles de pausa y reanudación están en el [README](operacion.md#pausar).

### 3c. Modelos comerciales (Anthropic y OpenAI)

Además de `ollama/…`, `fixed.model` admite `anthropic/<modelo>` y `openai/<modelo>`. Sirve para poner un modelo por API al lado de los locales, con las mismas tareas y el mismo arnés.

> **Privacidad y coste.** Con un modelo comercial, el enunciado y los archivos de cada tarea, también los de tus sets privados, **salen de tu máquina** hacia el proveedor, y cada ejecución se cobra en tu cuenta. El banco no pide confirmación ni tiene tope de gasto.

**Claves.** En el entorno (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) o en `experiments/.env`, una por línea (`NOMBRE=valor`). Ese archivo está en `.gitignore`. La clave no entra en la ejecución: `pi` habla con un proxy local, y solo el proxy la conoce.

```json
{
  "name": "resuelve-haiku",
  "suites": [{ "id": "codegolf-js", "tasks": "default" }],
  "reps": 1,
  "timeLimitSec": 1800,
  "fixed": {
    "model": "anthropic/claude-haiku-5-5",
    "thinking": "medium",
    "autoReply": false,
    "prompt": "solve",
    "commandTimeoutSec": 600
  },
  "variable": "preset",
  "values": ["bare"],
  "reference": "bare"
}
```

Se lanza con `run`, como cualquier otro. Antes de gastar en una serie, prueba con una sola tarea (`"tasks": ["01"]`).

Qué cambia respecto a un modelo local:

- El modelo tiene que estar en el catálogo de `pi`, y no hace falta declararlo en `models.json`. Probado con `claude-haiku-5-5` y `gpt-6-luna` en `pi` 1.7.0.
- Contexto de 262 144 y hasta 16 384 tokens de salida por respuesta para todos.
- No se comprueban Ollama, la GPU, Songe ni las sesiones de `pi` abiertas. Antes de arrancar se pregunta al proveedor si el modelo existe, lo que no cuesta nada.
- No hay digest: el manifiesto anota el proveedor y el nombre. El proveedor puede cambiar o retirar el modelo sin que lo veas.
- El proxy solo deja pasar peticiones de conversación, sin herramientas del servidor (búsqueda web, ejecución de código) ni enlaces que el proveedor tenga que descargar. A OpenAI se le pide no guardar las respuestas (`store: false`).
- El proxy solo atiende a la ejecución (cada una tiene su testigo), impone los 16 384 tokens de salida y corta a las 200 peticiones por ejecución. Aun así, pon un límite de gasto en tu cuenta del proveedor.
- Un fallo de la API (clave, cuota, modelo retirado, sobrecarga) no se anota como fallo del modelo. Repite `run` para seguir.
- No hay ensayo, y «Lanzar series» del TUI solo ofrece modelos de Ollama.
- El coste estimado por `pi`, a precio de catálogo, queda en el `session.jsonl` de cada ejecución; el informe no lo suma.

## 4. Ver el avance

```
pi-here-bench report resuelve-qwen4
```

Muestra `hechas/total` por rama y escribe `results/<nombre>/corridas.csv`. Solo lee, así que se puede usar mientras corre. El CSV es privado: puede llevar rutas y títulos de diálogos.

## 5. Comparar

```
pi-here-bench compare resuelve-qwen4 polyglot-qwen4 resuelve-inkling polyglot-inkling --open
```

Opciones:

| Opción | Qué hace |
|---|---|
| `--out <archivo.html>` | Dónde escribir el informe. Por defecto: `results/_comparaciones/<nombres unidos con +>.html`. Si el nombre pasa de 120 caracteres, se acorta y lleva 8 caracteres de hash. **Un informe con el mismo nombre se sobrescribe sin avisar.** |
| `--analyses a,b` | Solo esos análisis. Por defecto, todos. |
| `--open` | Abre el informe en el navegador al terminar. |
| `--results <carpeta>` | Otra carpeta de resultados. |

`compare` solo lee: se puede usar con una serie corriendo. Se puede pedir una serie de una sola suite, de varias, o mezclar series de modelos y suites distintos.

### Análisis disponibles

| Análisis | Qué muestra |
|---|---|
| `capacidad` | Tareas resueltas por serie, con intervalo del 95 %. |
| `tiempo` | Tiempo hasta la primera solución que pasa (solo sobre las resueltas), duración total y tok/s. |
| `tokens` | Tokens por ejecución y por solución. |
| `eficiencia` | Capacidad frente a tokens por solución. |
| `fallos` | Clasificación mecánica de por qué falló cada ejecución. |
| `por-tarea` | Matriz modelo × tarea y, por tarea, su prompt y sus tests. |
| `configuracion` | Modelo con hash, `pi`, Ollama, preset, extensiones y skills con versión y hash, y qué difiere entre series. |

## 6. Leer el informe

**Grupos comparables.** Las series se reparten en grupos: misma suite, mismo hash de la suite, mismo prompt. Cada grupo se analiza por separado. Dentro de un grupo solo cuentan las tareas hechas por todas sus series; el informe dice cuáles descarta.

**Vista «Por modelo».** Si hay más de un grupo, esta sección cruza los grupos de cada modelo. El total es un **recuento de ejecuciones** («27 de 78 ejecuciones»), nunca un porcentaje: las suites no tienen la misma dificultad ni las mismas repeticiones (golf: 3 repeticiones de 10 tareas; Polyglot: 1 de 48). Solo hay total para un modelo y rama presente en al menos dos grupos con una sola serie en cada uno. Si el mismo nombre de modelo tiene digests distintos, avisa.

**Referencia de cada tarea.** En `por-tarea`, cada tarea se despliega con su prompt y sus tests. En Polyglot salen los títulos de los tests de Jest; en golf, el número de casos y tres ejemplos. Los textos largos se cortan en 4000 caracteres. La fuente (Exercism/Aider o go-codegolf-benchmark, con su commit) va en la cabecera.

**Configuración.** Una tabla con una columna por serie y una marca ≠ donde los valores difieren. Sirve para ver qué skills o extensiones tenía cada serie (por ejemplo, `superpowers` frente a `bare`). Nunca lleva rutas.

**Qué no dice el informe.** No ordena ni elige. Cada gráfica indica qué no se puede concluir con ese número de tareas. Un hash igual significa mismo archivo, no mismo comportamiento, y que dos series difieran en un campo no dice cuál causó la diferencia.

**Privacidad.** El HTML lleva nombres de modelo, de serie y de tarea y números; no lleva rutas, títulos de diálogos ni texto de las sesiones. Aun así, antes de publicarlo, ábrelo y revísalo.

## 7. Problemas habituales

| Mensaje o síntoma | Causa y salida |
|---|---|
| `Las series no tienen ninguna tarea en común` | Ningún grupo tiene tareas hechas por todas sus series. Espera a que terminen o compara menos series. |
| `<grupo>: sin ejecuciones todavía, se deja fuera` | Una suite de la carpeta aún no tiene ejecuciones. El resto se compara. |
| Una tarea sale «sin referencia» | Falta `data/suites/<suite>/` o su hash no coincide con el de la ejecución. Reimporta la suite; si cambió, las ejecuciones viejas ya no coinciden y se ven sin referencia. |
| `es un ensayo contra un Ollama falso` | La serie es un ensayo del banco; sus resultados no valen y `compare` se niega. |
| Aviso «difieren en `<campo>`» | Las series difieren en límite de tiempo, razonamiento, límite de comandos o repeticiones. Compáralas sabiendo eso. |
| Aviso de digests distintos para un mismo modelo | El modelo cambió de archivo entre series. No son comparables sin reservas. |
| `run` se niega: otro banco corre | Solo corre uno a la vez. Espera o pausa el otro con `pause`. |
| `run` se niega: algo decide los resultados y cambió | Devuelve el campo a como estaba o cambia `name` para empezar otra serie. |
| `Ollama tiene cargado otro modelo además del del experimento` | Otro modelo ocupa memoria y falsearía las medidas (también si es pequeño, p. ej. uno de voz). Descárgalo con `ollama stop <modelo>` (el mensaje dice cuál) y repite. Un modelo que caduca solo por inactividad no da este error. |
| `No se pudo consultar songe status` (timeout) | `songe` no respondió en 30 s. Es transitorio: repite el `run`. Si persiste, ejecuta `songe status` a mano. |
| `La GPU está ocupada` | Algo usa la GPU. Detenlo (`songe pause`, otras peticiones a Ollama, vídeo o juegos) y repite. |
| El TUI no abre | Necesita una terminal interactiva. |
| La opción «Lanzar series» está desactivada | Ollama no responde. Arráncalo y reabre el TUI. |

## 8. Receta completa: dos modelos, dos suites

```
pi-here-bench import codegolf
pi-here-bench import polyglot
pi-here-bench tui                       # Lanzar series: dos modelos, dos suites
pi-here-bench report resuelve-qwen4     # seguir el avance (también en otra terminal)
pi-here-bench compare resuelve-qwen4 polyglot-qwen4 resuelve-inkling polyglot-inkling --open
```

Los nombres de las series son los de la carpeta en `results/` (o los de los archivos que el TUI dejó en `experiments/generados/`).

## Tus propias tareas

Para medir tus casos (documentos, extracción, traducción…) crea un set: `pi-here-bench new-set <id> --template <plantilla>` y `pi-here-bench validate-set <id>`. Todo está en [Diseña tu propio set](disena-tu-set.md).
