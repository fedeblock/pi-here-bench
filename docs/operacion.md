# Operación: correr, comparar, publicar

**Español** · [English](operacion.en.md) · [README](../README.md)

[← Volver al README](../README.md)

## Antes de correr

1. Detén todo lo que use la GPU: otras peticiones a Ollama, otras aplicaciones con modelos, vídeo, juegos.
2. Si tienes Songe, `songe pause` (y `songe resume` al terminar).
3. Cierra todas las sesiones de `pi`.
4. Deja el equipo enchufado. El banco evita que se duerma por inactividad; si aun así duerme, esa ejecución se repite.

Al arrancar, el banco comprueba los puntos 1 a 3 y se niega a correr si alguno falla.

## Correr

```
node bin/pi-here-bench.mjs run experiments/humo.json                    # prueba corta: 2 ejecuciones
node bin/pi-here-bench.mjs run experiments/superpowers-contra-bare.json # 60 ejecuciones
```

El experimento largo puede tardar hasta unas 30 horas (60 ejecuciones de hasta 30 minutos), más la calificación. Se puede hacer por tramos. Los resultados quedan en `results/<nombre>/`.

`results/<nombre>/` es privada: guarda las sesiones de `pi`, las soluciones, la bitácora y rutas de tu equipo. Para compartir, usa solo `--publish`.

## Pausar

- `Ctrl-C` una vez: deja terminar la ejecución en curso (con su calificación), la guarda y sale. Si se pulsa justo cuando la ejecución está acabando, puede perderse esa ejecución (se repite al reanudar).
- `Ctrl-C` otra vez: aborta la ejecución en curso, que no se guarda.
- Desde otra terminal: `node bin/pi-here-bench.mjs pause <nombre>`. Vale también mientras el banco arranca y carga el modelo.
- Cerrar la terminal (o `kill`) aborta la ejecución en curso, que no se guarda.

Solo corre un banco a la vez en el equipo, sea del experimento que sea: un segundo `run` se niega y dice cuál corre.

## Reanudar

Ejecuta otra vez la misma orden `run`. Las ejecuciones guardadas no se repiten. Si cambió algo que decide los resultados, se niega y dice qué campo es distinto: o lo devuelves a como estaba, o cambias `name` en el experimento para empezar otro.

Tras una avería, antes de reintentar, el banco espera a que Ollama responda (hasta unos 10 minutos). Se detiene solo tras 3 averías seguidas en una ejecución, si Ollama no vuelve, si cambia la versión de `pi` o de Ollama entre ejecuciones, o ante un fallo que no se arregla reintentando. El motivo queda en la salida y en `results/<nombre>/bench.log`; después se puede reanudar.

## Ver el avance

```
node bin/pi-here-bench.mjs report <nombre>
```

Muestra `hechas/total` y una tabla por rama, y escribe `results/<nombre>/corridas.csv`. Solo lee los resultados, así que se puede usar mientras corre. El CSV local lleva los títulos de los diálogos y puede contener rutas: no lo publiques.

El resumen usa solo los bloques (una tarea en una repetición) que ya tienen todas las ramas; el CSV tiene todas las ejecuciones.

## Comparar series y el TUI

```
node bin/pi-here-bench.mjs compare <nombre> <nombre>... [--out <archivo.html>] [--analyses capacidad,tiempo] [--open]
node bin/pi-here-bench.mjs tui
```

`compare` lee los resultados de varias series, de una o de varias suites, y escribe un informe HTML (un solo archivo, sin conexión, con gráficas SVG) en `results/_comparaciones/`. Solo lee, así que se puede usar mientras corre una serie. Análisis disponibles, todos por defecto: `capacidad` (tareas resueltas con su intervalo del 95 %), `tiempo` (hasta la primera solución que pasa, solo sobre las resueltas; duración; tok/s), `tokens` (por ejecución y por solución), `eficiencia` (capacidad contra tokens por solución), `fallos` (clasificación mecánica) `por-tarea` (matriz modelo × tarea y, por tarea, su prompt y sus tests) y `configuracion` (modelo con hash, `pi`, Ollama, preset, extensiones y skills con versión y hash, y qué difiere entre series; nunca rutas).

Las series se reparten en **grupos comparables** (misma suite, hash y prompt); cada grupo se analiza por separado y, si hay más de uno, una vista «Por modelo» cruza los grupos con un total que es un **recuento** («27 de 78 ejecuciones»), nunca un porcentaje, porque las suites no tienen la misma dificultad. En cada grupo solo cuentan las tareas hechas por todas sus series; el informe dice cuáles descarta. Se niega con ensayos y con un grupo sin tareas en común. La referencia de cada tarea sale de la suite importada en `data/suites/`; si falta o su hash no coincide con la ejecución, la tarea sale «sin referencia». Avisa si difieren el límite de tiempo, el razonamiento, el límite de comandos o las repeticiones. No ordena ni elige: cada gráfica dice qué no se puede concluir con ese número de tareas. El HTML es local y privado: lleva nombres de modelo, de serie y de tarea, y números, nunca rutas, títulos de diálogo ni texto de las sesiones.

`tui` es un menú de terminal sin dependencias para lo mismo: **Lanzar series** (elige modelos de Ollama y suites; escribe un experimento por modelo y suite en `experiments/generados/` y los lanza uno tras otro con `run`; `p` pausa) y **Comparar series** (elige series y análisis y abre el informe en el navegador). Un modelo que no sea `-bench` se puede elegir, con aviso. Necesita una terminal interactiva. No se puede lanzar mientras otro banco corre, y no hay que usar la GPU mientras tanto.

Guía paso a paso (suites, TUI, opciones, cómo leer el informe, problemas habituales): [docs/guia-de-uso.md](guia-de-uso.md).

Aún no existe: analizar las sesiones con un modelo, ni sets de experimentos propios.

## Publicar

```
node bin/pi-here-bench.mjs report <nombre> --publish <carpeta nueva>
```

Si la serie usa un set propio, `--publish` solo funciona cuando su `set.json` dice `"public": true`; con un set privado o borrado se niega (ver [Diseña tu propio set](disena-tu-set.md#privacidad)).

Antes, revisa a mano dos cosas que el banco no puede decidir (`corridas.csv` es el de `report <nombre>`, sin `--publish`):

1. El último mensaje de error de cada ejecución `error_modelo` (columna `end` de `corridas.csv`). Si delata una avería del banco o de Ollama y no un fallo del modelo, borra la carpeta de esa ejecución y ejecuta `run` otra vez.

   ```
   grep -o '"errorMessage":".\{0,200\}' results/<nombre>/runs/<suite>/<tarea>/r<rep>/<rama>/session.jsonl | tail -n 1
   ```

2. Que ninguna solución que pasa contenga `System.exit` o `__PHB_`: podría falsificar las marcas del grader. Esta orden lista las copias que los contienen. Mira en el `grading.json` de esa ejecución si alguna de ellas pasó: ese acierto no vale. `--publish` lo incluye igual, así que di qué ejecución es junto a lo que publiques, o no publiques todavía.

   ```
   grep -rlE 'System\.exit|__PHB_' results/<nombre>/runs/*/*/*/*/snapshots
   ```

La carpeta no debe existir o debe estar vacía. Escribe:

- `resumen.md`: hechas/total, tabla por rama, tabla por ejecución y datos para reproducir.
- `corridas.csv`: una fila por ejecución, con recuentos en lugar del texto de diálogos y errores.
- `manifest.json`: todo lo que se fijó para el experimento.

Se niega con resultados de un ensayo, y si algún archivo fuera a contener una ruta personal, tu usuario o el nombre del equipo. Un experimento incompleto se publica marcado como parcial. Aun así, lee los tres archivos antes de compartirlos: incluyen texto que tú escribiste (por ejemplo `--append-system-prompt` de un preset, en `manifest.json`).

## Qué no debe cambiar durante un experimento

Desde la primera ejecución hasta la última:

- No actualices `pi`, Ollama ni los plugins (extensiones y skills) de los presets.
- `pi` y la aplicación de Ollama pueden actualizarse, y cualquier actualización detiene el experimento. No ejecutes `pi update` ni `ollama launch pi` (también puede actualizar `pi`) y no aceptes actualizaciones. En los ajustes de la aplicación de Ollama, desactiva «Auto-download updates».
- No cambies de versión de Node (por ejemplo con `nvm`): forma parte del hash del experimento.
- `ollama launch pi` puede reescribir `~/.pi/agent/models.json` entre una sesión de trabajo y otra: no lo ejecutes hasta terminar.
- En Ollama solo puede estar cargado el modelo del experimento. Si hay otro, el banco se niega a arrancar o se detiene; `ollama ps` los lista y `ollama stop <nombre>` lo descarga.
- No cambies el modelo, sus parámetros, el contexto, los ajustes de `pi`, el archivo del experimento ni el código del banco (`src/`, `bin/`, dependencias).
- No actualices macOS ni Java.

## Ensayo sin el modelo real

```
node bin/pi-here-bench.mjs run <experimento.json> --rehearsal-upstream http://127.0.0.1:<puerto>
```

Corre contra un Ollama falso (`test/fake-ollama.mjs`). Los resultados van a `results/rehearsals/`, quedan marcados como ensayo y no se publican. Para verlos o pausarlos, añade `--results results/rehearsals`.
