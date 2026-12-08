# Installation and setup

[Español](instalacion.md) · **English** · [Index](../README.en.md#index)

[← Back to the README](../README.en.md)

## Requirements

- macOS (it uses `sandbox-exec`, `caffeinate` and `ioreg`).
- Node 20.12 or later, `pi`, Ollama and Java (tested with 1.8).
- Memory for the model: the one in the experiment took about 32 GB.

## Setting up

Four steps, once. Both included experiments (`humo`, a short smoke test, and `superpowers-contra-bare`) need all four.

### 1. The benchmark and `pi-here`

The two folders sit side by side:

```
git clone https://github.com/fedeblock/pi-here.git
git clone https://github.com/fedeblock/pi-here-bench.git
cd pi-here-bench && npm install
```

All commands run from `pi-here-bench`.

### 2. The model

It is not in the Ollama registry under this name: you create it from the file `Qwen3.8-27B-pi-Q8_0.gguf` (28.6 GB) in [harness-hub/Qwen3.8-27B-pi-adapted-GGUF](https://huggingface.co/harness-hub/Qwen3.8-27B-pi-adapted-GGUF). SHA-256 of the file used:

`bcb2b967901e772e76842bee0c67bc92f27c819c0ce7f14642e17d64aadd4d21`

With the file downloaded, save this as `Modelfile` in the same folder:

```
FROM ./Qwen3.8-27B-pi-Q8_0.gguf
TEMPLATE {{ .Prompt }}
RENDERER qwen3.8
PARSER qwen3.5
PARAMETER num_ctx 65536
PARAMETER temperature 0.8
PARAMETER top_p 1
```

and create it:

```
ollama create qwen3.8-pi-adapted:q8_0 -f Modelfile
```

Checked on 30 November 2026 with Ollama 0.40.19: with this `Modelfile` and a file with that hash, `ollama list` shows ID `947288dddd3b`, the same model the results were run with.

### 3. The model in `pi`

In `~/.pi/agent/models.json`. If you already have that file, add only the model entry; do not replace the file.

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

`contextWindow` must match the model's `num_ctx`.

### 4. The `superpowers` preset

Install the version used:

```
pi install npm:@tsubus/pi-superpowers@7.0.2
```

and define the preset in `~/.config/pi-here/config.json` (if you already have presets, add this one to `presets`):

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

The `bare` preset is built into the benchmark.

### With another model

Declare the model in `models.json` and copy an experiment, changing `name` and `fixed.model`. If the model does not reason, set `fixed.thinking` to `"off"`. Only one full experiment has been run, with the model above.

## Import the tasks

```
node bin/pi-here-bench.mjs import codegolf
```

The Aider Polyglot suite (JavaScript) comes in with `node bin/pi-here-bench.mjs import polyglot`: it downloads a pinned commit and runs `npm install` once; no internet is needed after that.

Once. It downloads the tasks from the internet and keeps them in `data/`. The first run also downloads the two Rhino jars.
