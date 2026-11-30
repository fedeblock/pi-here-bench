# pi-here-bench

**Español** · [English](README.en.md)

Banco de pruebas que corre las mismas tareas de code golf (JavaScript) con `pi` y un modelo local de Ollama, cambiando una sola cosa entre brazos (el preset de `pi-here` o la respuesta automática). Los informes son descriptivos: no comparan los brazos ni eligen entre ellos.

## Requisitos

- macOS (usa `sandbox-exec`, `caffeinate` e `ioreg`).
- Node 20.12 o posterior, `pi`, Ollama y Java (probado con 1.8).
- La carpeta [`pi-here`](https://github.com/fedeblock/pi-here) junto a esta (`../pi-here`) y `npm install`.
- El modelo del experimento descargado en Ollama y declarado en el `models.json` de `pi`.
- Los presets que nombre el experimento definidos en `pi-here` (`bare` ya viene incluido).

Instalación, con las dos carpetas una al lado de la otra:

```
git clone https://github.com/fedeblock/pi-here.git
git clone https://github.com/fedeblock/pi-here-bench.git
cd pi-here-bench && npm install
```

Todas las órdenes se ejecutan desde la carpeta del proyecto (`cd pi-here-bench`).

Resultados: [`superpowers` contra `bare`](docs/resultados/superpowers-contra-bare/README.md) (60 corridas, noviembre de 2026).

Qué está probado y qué no: [docs/estado-fases-0-2.md](docs/estado-fases-0-2.md).

## Importar las tareas

```
node bin/pi-here-bench.mjs import codegolf
```

Una sola vez. Descarga de internet las tareas y las deja en `data/`. La primera corrida descarga además los dos jar de Rhino.

## Antes de correr

1. Detén todo lo que use la GPU: otras peticiones a Ollama, otras aplicaciones con modelos, vídeo, juegos.
2. Si tienes Songe, `songe pause` (y `songe resume` al terminar).
3. Cierra todas las sesiones de `pi`.
4. Deja el equipo enchufado. El banco evita que se duerma por inactividad; si aun así duerme, esa corrida se repite.

Al arrancar, el banco comprueba los puntos 1 a 3 y se niega a correr si alguno falla.

## Correr

```
node bin/pi-here-bench.mjs run experiments/humo.json                    # prueba corta: 2 corridas
node bin/pi-here-bench.mjs run experiments/superpowers-contra-bare.json # 60 corridas
```

El experimento largo puede tardar hasta unas 30 horas (60 corridas de hasta 30 minutos), más la calificación. Se puede hacer por tramos. Los resultados quedan en `results/<nombre>/`.

`results/<nombre>/` es privada: guarda las sesiones de `pi`, las soluciones, la bitácora y rutas de tu equipo. Para compartir, usa solo `--publish`.

## Pausar

- `Ctrl-C` una vez: deja terminar la corrida en curso (con su calificación), la guarda y sale. Si se pulsa justo cuando la corrida está acabando, puede perderse esa corrida (se repite al reanudar).
- `Ctrl-C` otra vez: aborta la corrida en curso, que no se guarda.
- Desde otra terminal: `node bin/pi-here-bench.mjs pause <nombre>`. Vale también mientras el banco arranca y carga el modelo.
- Cerrar la terminal (o `kill`) aborta la corrida en curso, que no se guarda.

Solo corre un banco a la vez en el equipo, sea del experimento que sea: un segundo `run` se niega y dice cuál corre.

## Reanudar

Ejecuta otra vez la misma orden `run`. Las corridas guardadas no se repiten. Si cambió algo que decide los resultados, se niega y dice qué campo es distinto: o lo devuelves a como estaba, o cambias `name` en el experimento para empezar otro.

Tras una avería, antes de reintentar, el banco espera a que Ollama responda (hasta unos 10 minutos). Se detiene solo tras 3 averías seguidas en una corrida, si Ollama no vuelve, si cambia la versión de `pi` o de Ollama entre corridas, o ante un fallo que no se arregla reintentando. El motivo queda en la salida y en `results/<nombre>/bench.log`; después se puede reanudar.

## Ver el avance

```
node bin/pi-here-bench.mjs report <nombre>
```

Muestra `hechas/total` y una tabla por brazo, y escribe `results/<nombre>/corridas.csv`. Solo lee los resultados, así que se puede usar mientras corre. El CSV local lleva los títulos de los diálogos y puede contener rutas: no lo publiques.

El resumen usa solo los bloques (una tarea en una repetición) que ya tienen todos los brazos; el CSV tiene todas las corridas.

## Publicar

```
node bin/pi-here-bench.mjs report <nombre> --publish <carpeta nueva>
```

Antes, revisa a mano dos cosas que el banco no puede decidir (`corridas.csv` es el de `report <nombre>`, sin `--publish`):

1. El último mensaje de error de cada corrida `error_modelo` (columna `end` de `corridas.csv`). Si delata una avería del banco o de Ollama y no un fallo del modelo, borra la carpeta de esa corrida y ejecuta `run` otra vez.

   ```
   grep -o '"errorMessage":".\{0,200\}' results/<nombre>/runs/<suite>/<tarea>/r<rep>/<brazo>/session.jsonl | tail -n 1
   ```

2. Que ninguna solución que pasa contenga `System.exit` o `__PHB_`: podría falsificar las marcas del calificador. Esta orden lista las copias que los contienen. Mira en el `grading.json` de esa corrida si alguna de ellas pasó: ese acierto no vale. `--publish` lo incluye igual, así que di qué corrida es junto a lo que publiques, o no publiques todavía.

   ```
   grep -rlE 'System\.exit|__PHB_' results/<nombre>/runs/*/*/*/*/snapshots
   ```

La carpeta no debe existir o debe estar vacía. Escribe:

- `resumen.md`: hechas/total, tabla por brazo, tabla por corrida y datos para reproducir.
- `corridas.csv`: una fila por corrida, con recuentos en lugar del texto de diálogos y errores.
- `manifest.json`: todo lo que se fijó para el experimento.

Se niega con resultados de un ensayo, y si algún archivo fuera a contener una ruta personal, tu usuario o el nombre del equipo. Un experimento incompleto se publica marcado como parcial. Aun así, lee los tres archivos antes de compartirlos: incluyen texto que tú escribiste (por ejemplo `--append-system-prompt` de un preset, en `manifest.json`).

## Qué no debe cambiar durante un experimento

Desde la primera corrida hasta la última:

- No actualices `pi`, Ollama ni los plugins (extensiones y skills) de los presets.
- `pi` y la aplicación de Ollama pueden actualizarse, y cualquier actualización detiene el experimento. No ejecutes `pi update` ni `ollama launch pi` (también puede actualizar `pi`) y no aceptes actualizaciones. En los ajustes de la aplicación de Ollama, desactiva «Auto-download updates».
- No cambies de versión de Node (por ejemplo con `nvm`): forma parte de la huella del experimento.
- `ollama launch pi` puede reescribir `~/.pi/agent/models.json` entre una sesión de trabajo y otra: no lo ejecutes hasta terminar.
- En Ollama solo puede estar cargado el modelo del experimento. Si hay otro, el banco se niega a arrancar o se detiene; `ollama ps` los lista y `ollama stop <nombre>` lo descarga.
- No cambies el modelo, sus parámetros, el contexto, los ajustes de `pi`, el archivo del experimento ni el código del banco (`src/`, `bin/`, dependencias).
- No actualices macOS ni Java.

## Ensayo sin el modelo real

```
node bin/pi-here-bench.mjs run <experimento.json> --rehearsal-upstream http://127.0.0.1:<puerto>
```

Corre contra un Ollama falso (`test/fake-ollama.mjs`). Los resultados van a `results/rehearsals/`, quedan marcados como ensayo y no se publican. Para verlos o pausarlos, añade `--results results/rehearsals`.

## Cómo leer los números

- Hasta pasar: segundos hasta la primera solución que pasa; las que no pasan cuentan como el límite. Si solo pasa el archivo final, cuenta la duración entera de la corrida.
- Puntaje: (mejor tamaño publicado / bytes)²; 0 si no pasa.
- Pasa: alguna copia guardada de la solución pasó todos los tests dentro del límite. Si el archivo final también pasa está en `final_pass`.
- Tokens de salida: la mediana deja fuera las corridas `sin_tiempo` y `error_modelo`, que registran 0 tokens para la respuesta que falló. En el CSV, sus tokens están infravalorados.
- Turnos y tiempo de modelo incluyen los reintentos que hizo `pi` dentro de la corrida; `skills_read` sale de leer las órdenes y puede fallar en ambos sentidos.

## Límites conocidos

- El banco llama a `pi` directamente; no se ha comprobado que equivalga a `ollama launch pi`.
- `sandbox-exec` está marcado como obsoleto en macOS.
- El modelo puede volver a consultarse a sí mismo a través del intermediario.
- `pi` pide como máximo 16384 tokens de salida por respuesta; Ollama no lo respeta: se han visto respuestas de hasta 28976 tokens.
- Todos los brazos, `bare` incluido, pueden leer todos los paquetes y extensiones de `pi` instalados (los necesita el sandbox). Antes de fiarte de «bare», mira `skills_read` en el CSV.
- Un Ollama colgado (que no responde pero no corta) queda como `sin_tiempo`, no como avería.
- Un proceso desvinculado que borre su entorno y salga de la carpeta de la corrida no se encontraría.
- Un trabajo en segundo plano que escriba la solución justo después de que el modelo termine podría puntuarse.
- El calificador local limita cada ejecución a 150 s, no a los 20 s del juez. Su calibración está en [docs/calibracion-rhino.md](docs/calibracion-rhino.md).
- Que otros no usen la GPU solo se comprueba al arrancar, no entre corridas. Otro modelo cargado en Ollama sí se busca antes y después de cada corrida, pero no se vería uno cargado y descargado durante ella.
- Si el banco se cae o se mata con `kill -9`, pueden quedar procesos vivos: búscalos y ciérralos antes de seguir.
- El orden de los brazos se desplaza según la posición de la tarea más la repetición: con dos brazos, tareas vecinas alternan el orden, y cada tarea lo alterna de una repetición a la siguiente.

## Licencia

[MIT](LICENSE). Las tareas y los jar de Rhino se descargan de sus orígenes y no se redistribuyen aquí.
