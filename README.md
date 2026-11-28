# pi-here-bench

Banco de pruebas que corre las mismas tareas de code golf (JavaScript) con `pi` y un modelo local de Ollama, cambiando una sola cosa entre brazos (el preset de `pi-here` o la respuesta automática). Los informes son descriptivos: no comparan los brazos ni eligen entre ellos.

## Requisitos

- macOS (usa `sandbox-exec`, `caffeinate` e `ioreg`).
- Node 20.12 o posterior, `pi`, Ollama y Java (probado con 1.8).
- La carpeta `pi-here` junto a esta (`../pi-here`) y `npm install`.
- El modelo del experimento descargado en Ollama y declarado en el `models.json` de `pi`.
- Los presets que nombre el experimento definidos en `pi-here` (`bare` ya viene incluido).

Todas las órdenes se ejecutan desde la carpeta del proyecto (`cd pi-here-bench`).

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

- `Ctrl-C` una vez: termina la corrida en curso (con su calificación), la guarda y sale.
- `Ctrl-C` otra vez: aborta la corrida en curso, que no se guarda.
- Desde otra terminal: `node bin/pi-here-bench.mjs pause <nombre>`.

## Reanudar

Ejecuta otra vez la misma orden `run`. Las corridas guardadas no se repiten. Si cambió algo que decide los resultados, se niega y dice qué campo es distinto: o lo devuelves a como estaba, o cambias `name` en el experimento para empezar otro.

El banco se detiene solo tras 3 averías seguidas en una corrida, o ante un fallo que no se arregla reintentando. El motivo queda en la salida y en `results/<nombre>/bench.log`; después se puede reanudar.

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

La carpeta no debe existir o debe estar vacía. Escribe:

- `resumen.md`: hechas/total, tabla por brazo, tabla por corrida y datos para reproducir.
- `corridas.csv`: una fila por corrida, con recuentos en lugar del texto de diálogos y errores.
- `manifest.json`: todo lo que se fijó para el experimento.

Se niega con resultados de un ensayo, y si algún archivo fuera a contener una ruta personal, tu usuario o el nombre del equipo. Un experimento incompleto se publica marcado como parcial. Aun así, lee los tres archivos antes de compartirlos: incluyen texto que tú escribiste (por ejemplo `--append-system-prompt` de un preset, en `manifest.json`).

## Qué no debe cambiar durante un experimento

Desde la primera corrida hasta la última:

- No actualices `pi`, Ollama ni los plugins (extensiones y skills) de los presets.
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
- Tokens de salida: la mediana deja fuera las corridas cortadas por el límite de tiempo (`sin_tiempo`), que registran 0 tokens para la respuesta interrumpida. En el CSV, sus tokens están infravalorados.

## Límites conocidos

- El banco llama a `pi` directamente; no se ha comprobado que equivalga a `ollama launch pi`.
- `sandbox-exec` está marcado como obsoleto en macOS.
- El modelo puede volver a consultarse a sí mismo a través del intermediario.
- Ollama parece no respetar el máximo de tokens de salida pedido (sin confirmar).
- Un proceso desvinculado que borre su entorno y salga de la carpeta de la corrida no se encontraría.
- Un trabajo en segundo plano que escriba la solución justo después de que el modelo termine podría puntuarse.
- El calificador local limita cada ejecución a 150 s, no a los 20 s del juez. Su calibración está en [docs/calibracion-rhino.md](docs/calibracion-rhino.md).
- Que otros no usen la GPU solo se comprueba al arrancar, no entre corridas.
- Si el banco se cae o se mata con `kill -9`, pueden quedar procesos vivos: búscalos y ciérralos antes de seguir.
- El orden de los brazos rota por bloque en todo el plan: con dos brazos y un número par de tareas, cada tarea tiene el mismo orden en todas las repeticiones.
