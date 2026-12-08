# pi-here-bench

**Español** · [English](README.en.md) · [Índice de la documentación](docs/README.md)

[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE) [![Estado: experimental](https://img.shields.io/badge/estado-experimental-orange)](docs/estado-fases-0-2.md) [![Plataforma: macOS](https://img.shields.io/badge/plataforma-macOS-lightgrey)](#requisitos) [![Node 20.12 o posterior](https://img.shields.io/badge/node-%E2%89%A520.12-brightgreen)](#requisitos)

¿Esto que le añado a mi agente de código me ayuda de verdad? `pi-here-bench` corre las mismas tareas con [`pi`](https://pi.dev) y un modelo local de [Ollama](https://ollama.com), cambiando una sola cosa entre brazos (el preset de [`pi-here`](https://github.com/fedeblock/pi-here) o la respuesta automática), y mide cuántas pasan, cuánto tardan y qué tamaño tiene la solución.

Hoy trae dos suites de programación: problemas de [code golf en JavaScript](https://bjin.github.io/go-codegolf-benchmark/) y [Aider Polyglot](https://github.com/Aider-AI/polyglot-benchmark) (JavaScript). Los informes son descriptivos: no comparan los brazos ni eligen entre ellos.

## Para qué sirve

Cuando el modelo corre en tu equipo, la pregunta útil no es «¿qué modelo gana un ranking?» sino «¿qué puede hacer **este** modelo, en **mi** equipo, con **mis** condiciones?». Los rankings públicos miden modelos en la nube con otras configuraciones; el mismo nombre de modelo, cuantizado y con otro contexto, rinde distinto. Esta herramienta mide el conjunto real: modelo con su huella, cuantización, contexto, `pi`, extensiones y skills, y lo deja escrito en el informe.

Eso importa sobre todo donde la gestión local es una condición y no una preferencia:

- **Código**: lo que mide hoy (ver abajo).
- **RAG sobre documentos propios**: si el modelo responde bien con tu corpus sin que este salga de la máquina.
- **Traducción**: calidad por par de idiomas con textos que no pueden subirse a un servicio externo.
- **Gestión documental sensible**: contratos, expedientes o correspondencia que no pueden salir de la organización.
- **Información médica**: interpretar informes o notas clínicas donde la privacidad del paciente impide usar una API externa.

En todos ellos la pregunta es la misma: ¿hasta dónde llega un modelo local en esta tarea, cuánto tarda, cuántos tokens gasta y en qué falla? Los informes responden con recuentos, intervalos y la clasificación de los fallos, nunca con una nota única, y dejan ver cuándo con las tareas que hay no se puede concluir.

**Qué hace hoy y qué no.** Hoy solo hay suites de **programación** (code golf y Aider Polyglot, en JavaScript), con corrección comprobada automáticamente por tests. RAG, traducción, documentos sensibles e información médica **todavía no están**: necesitan sets de tareas propios, con criterios de corrección que dependen de cada dominio (y, en medicina, de revisión humana). El soporte para sets propios está previsto (ver [Aún no existe](#comparar-series-y-el-tui)); hasta entonces, lo que esta herramienta da para esos usos es el método y la infraestructura —mismas condiciones, mismas métricas, informe comparable—, no los resultados. Nada de lo que mida debe tomarse como evidencia de que un modelo sea apto para uso clínico o legal.

> **Aviso: ejecuta código escrito por un modelo en tu equipo.** El modelo escribe y lanza comandos dentro de `sandbox-exec`, sin internet y con el aislamiento pensado para que solo escriba en la carpeta de la corrida. No es una máquina virtual ni un contenedor:
>
> - puede leer los paquetes de `pi` instalados, `/etc`, los nombres de otros procesos y datos de la máquina;
> - no hay límite de memoria, CPU ni disco;
> - un proceso que se desvincule podría seguir vivo sin que el banco lo detecte;
> - `sandbox-exec` está marcado como obsoleto en macOS.
>
> El aislamiento no ha tenido una auditoría de seguridad independiente. No lo uses en un equipo con datos o servicios que no puedas arriesgar. La lista completa de límites está en [Residuos conocidos](docs/estado-fases-0-2.md#residuos-conocidos-y-aplazados). Úsalo bajo tu responsabilidad; no tiene garantía ([MIT](LICENSE)).

**Estado: experimental.** Probado en un solo equipo: Apple M1 Ultra con 64 GB, macOS 26.6.2, Node 24.18.0, `pi` 1.7.0, Ollama 0.40.19 y Java 1.8. Los mensajes del programa están en español.

## Primer resultado

`superpowers` contra `pi` sin añadidos, con un Qwen 3.8 27B local, en 60 corridas: pasaron 19 y 20 de 30, y con `superpowers` tardó un 38 % más. Ninguna corrida llegó a leer una skill.

- La nota: [en español](https://fedeblock.github.io/prueba-superpowers/informe.html) · [en inglés](https://fedeblock.github.io/prueba-superpowers/en/informe.html).
- Datos, condiciones y salvedades: [docs/resultados/superpowers-contra-bare](docs/resultados/superpowers-contra-bare/README.md).

Qué está probado y qué no: [docs/estado-fases-0-2.md](docs/estado-fases-0-2.md).

## Requisitos

- macOS (usa `sandbox-exec`, `caffeinate` e `ioreg`).
- Node 20.12 o posterior, `pi`, Ollama y Java (probado con 1.8).
- Memoria para el modelo: el del experimento ocupó unos 32 GB.

## Preparar

Cuatro pasos, una sola vez. Los dos experimentos incluidos (`humo` y `superpowers-contra-bare`) necesitan los cuatro.

### 1. El banco y `pi-here`

Las dos carpetas van una al lado de la otra:

```
git clone https://github.com/fedeblock/pi-here.git
git clone https://github.com/fedeblock/pi-here-bench.git
cd pi-here-bench && npm install
```

Todas las órdenes se ejecutan desde `pi-here-bench`.

### 2. El modelo

No está en el registro de Ollama con este nombre: se crea a partir del archivo `Qwen3.8-27B-pi-Q8_0.gguf` (28,6 GB) de [harness-hub/Qwen3.8-27B-pi-adapted-GGUF](https://huggingface.co/harness-hub/Qwen3.8-27B-pi-adapted-GGUF). SHA-256 del archivo usado:

`bcb2b967901e772e76842bee0c67bc92f27c819c0ce7f14642e17d64aadd4d21`

Con el archivo descargado, guarda esto como `Modelfile` en la misma carpeta:

```
FROM ./Qwen3.8-27B-pi-Q8_0.gguf
TEMPLATE {{ .Prompt }}
RENDERER qwen3.8
PARSER qwen3.5
PARAMETER num_ctx 65536
PARAMETER temperature 0.8
PARAMETER top_p 1
```

y créalo:

```
ollama create qwen3.8-pi-adapted:q8_0 -f Modelfile
```

Comprobado el 30 de noviembre de 2026 con Ollama 0.40.19: con este `Modelfile` y un archivo con esa huella, `ollama list` muestra el ID `947288dddd3b`, el mismo modelo con el que se corrieron los resultados.

### 3. El modelo en `pi`

En `~/.pi/agent/models.json`. Si ya tienes ese archivo, añade solo la entrada del modelo; no lo sustituyas.

```json
{
  "providers": {
    "ollama": {
      "baseUrl": "http://127.0.0.1:11434/v1",
      "api": "openai-completions",
      "apiKey": "ollama",
      "models": [
        { "id": "qwen3.8-pi-adapted:q8_0", "reasoning": true, "input": ["text"], "contextWindow": 65536 }
      ]
    }
  }
}
```

`contextWindow` debe coincidir con el `num_ctx` del modelo.

### 4. El preset `superpowers`

Instala la versión usada:

```
pi install npm:@tsubus/pi-superpowers@7.0.2
```

y define el preset en `~/.config/pi-here/config.json` (si ya tienes presets, añade este a `presets`):

```json
{
  "presets": {
    "superpowers": {
      "thinking": "medium",
      "extensions": {
        "mode": "only",
        "load": ["~/.pi/agent/npm/node_modules/@tsubus/pi-superpowers/vendor/superpowers/.pi/extensions/superpowers.ts"]
      },
      "skills": {
        "mode": "only",
        "load": [
          "~/.pi/agent/npm/node_modules/@tsubus/pi-superpowers/vendor/superpowers/skills/using-superpowers",
          "~/.pi/agent/npm/node_modules/@tsubus/pi-superpowers/vendor/superpowers/skills/brainstorming",
          "~/.pi/agent/npm/node_modules/@tsubus/pi-superpowers/vendor/superpowers/skills/writing-plans",
          "~/.pi/agent/npm/node_modules/@tsubus/pi-superpowers/vendor/superpowers/skills/executing-plans",
          "~/.pi/agent/npm/node_modules/@tsubus/pi-superpowers/vendor/superpowers/skills/test-driven-development",
          "~/.pi/agent/npm/node_modules/@tsubus/pi-superpowers/vendor/superpowers/skills/systematic-debugging",
          "~/.pi/agent/npm/node_modules/@tsubus/pi-superpowers/vendor/superpowers/skills/verification-before-completion"
        ]
      }
    }
  }
}
```

El preset `bare` viene incluido en el banco.

### Con otro modelo

Declara el modelo en `models.json` y copia un experimento cambiando `name` y `fixed.model`. Si el modelo no razona, pon `fixed.thinking` en `"off"`. Solo se ha corrido un experimento completo, con el modelo de arriba.

## Importar las tareas

```
node bin/pi-here-bench.mjs import codegolf
```

La suite de Aider Polyglot (JavaScript) se importa con `node bin/pi-here-bench.mjs import polyglot`: descarga un commit fijo y ejecuta `npm install` una vez; después no hace falta internet.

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

## Comparar series y el TUI

```
node bin/pi-here-bench.mjs compare <nombre> <nombre>... [--out <archivo.html>] [--analyses capacidad,tiempo] [--open]
node bin/pi-here-bench.mjs tui
```

`compare` lee los resultados de varias series, de una o de varias suites, y escribe un informe HTML (un solo archivo, sin conexión, con gráficas SVG) en `results/_comparaciones/`. Solo lee, así que se puede usar mientras corre una serie. Análisis disponibles, todos por defecto: `capacidad` (tareas resueltas con su intervalo del 95 %), `tiempo` (hasta la primera solución que pasa, solo sobre las resueltas; duración; tok/s), `tokens` (por corrida y por solución), `eficiencia` (capacidad contra tokens por solución), `fallos` (clasificación mecánica) `por-tarea` (matriz modelo × tarea y, por tarea, su enunciado y sus tests) y `configuracion` (modelo con huella, `pi`, Ollama, preset, extensiones y skills con versión y huella, y qué difiere entre series; nunca rutas).

Las series se reparten en **grupos comparables** (misma suite, huella y enunciado); cada grupo se analiza por separado y, si hay más de uno, una vista «Por modelo» cruza los grupos con un total que es un **recuento** («27 de 78 corridas»), nunca un porcentaje, porque las suites no tienen la misma dificultad. En cada grupo solo cuentan las tareas hechas por todas sus series; el informe dice cuáles descarta. Se niega con ensayos y con un grupo sin tareas en común. La referencia de cada tarea sale de la suite importada en `data/suites/`; si falta o su huella no coincide con la corrida, la tarea sale «sin referencia». Avisa si difieren el límite de tiempo, el razonamiento, el límite de comandos o las repeticiones. No ordena ni elige: cada gráfica dice qué no se puede concluir con ese número de tareas. El HTML es local y privado: lleva nombres de modelo, de serie y de tarea, y números, nunca rutas, títulos de diálogo ni texto de las sesiones.

`tui` es un menú de terminal sin dependencias para lo mismo: **Lanzar series** (elige modelos de Ollama y suites; escribe un experimento por modelo y suite en `experiments/generados/` y los lanza uno tras otro con `run`; `p` pausa) y **Comparar series** (elige series y análisis y abre el informe en el navegador). Un modelo que no sea `-bench` se puede elegir, con aviso. Necesita una terminal interactiva. No se puede lanzar mientras otro banco corre, y no hay que usar la GPU mientras tanto.

Guía paso a paso (suites, TUI, opciones, cómo leer el informe, problemas habituales): [docs/guia-de-uso.md](docs/guia-de-uso.md).

Aún no existe: analizar las sesiones con un modelo, ni sets de experimentos propios.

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
- `pi` pide como máximo 16384 tokens de salida por respuesta; Ollama no lo respeta (confirmado): 22 de 4119 respuestas guardadas lo superaron, hasta 68650 tokens, con cuatro modelos distintos. No sesga entre brazos, pero alarga las corridas; el banco no lo impone (cortaría respuestas y cambiaría lo que se mide).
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
