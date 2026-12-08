# Instalación y preparación

**Español** · [English](instalacion.en.md) · [Índice](../README.md#índice)

[← Volver al README](../README.md)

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
