# pi-here-bench

**Measure what your local model can really do, under your conditions and without your data leaving your machine.**

[Usage guide](docs/guia-de-uso.en.md) | [Design your set](docs/disena-tu-set.en.md) | [Installation](docs/instalacion.en.md) | [Operation](docs/operacion.en.md) | [Method and limits](docs/metodo-y-limites.en.md) | [Status](docs/estado-fases-0-2.en.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](docs/estado-fases-0-2.en.md) [![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)](docs/instalacion.en.md#requirements) [![Node 20.12 or later](https://img.shields.io/badge/node-%E2%89%A520.12-brightgreen)](docs/instalacion.en.md#requirements)

It runs the same tasks with the [`pi`](https://pi.dev) agent and an [Ollama](https://ollama.com) model, changing a single thing between arms (the [`pi-here`](https://github.com/fedeblock/pi-here) preset or the automatic reply), and measures how many pass, how long they take and how many tokens they use. The result is a single-file, offline HTML report with no paths and none of your session text.

This is what comes out. Four local models on the same machine, with the runs that pass (task × repetition):

| Local model                  | code golf (of 30) | Polyglot (of 48) |
|------------------------------|-------------------|------------------|
| `inkling-bench:26b-a5b`      | 25                | 5                |
| `qwen38-adaptado-bench:q8_0` | 25                | 14               |
| `qwen38-bench:27b-mlx`       | 23                | 13               |
| `qwen4-bench:35b-a3b-nvfp4`  | 21                | 6                |

It is not a ranking: with 10 and 48 tasks many intervals overlap, and the two suites differ in difficulty. [Report online](https://fedeblock.github.io/cuatro-modelos-locales/informe-comparativo.html) and [conditions](docs/resultados/modelos-locales/README.en.md).

## Try it

> [!IMPORTANT]
> Read the [security warning](#security-warning) first: the bench runs model-written code on your machine.

You need macOS, Node 20.12 or later, [`pi`](https://pi.dev), [Ollama](https://ollama.com) with a model downloaded and declared in `~/.pi/agent/models.json` ([how](docs/instalacion.en.md#3-the-model-in-pi)) and, for code golf only, Java. **The program's messages are in Spanish.**

1. Install, once:

   ```
   git clone https://github.com/fedeblock/pi-here.git
   git clone https://github.com/fedeblock/pi-here-bench.git
   cd pi-here-bench && npm install
   node bin/pi-here-bench.mjs import polyglot
   ```

2. Smoke test, one task and a few minutes. Copy the example experiment and put your model in `fixed.model`:

   ```
   cp experiments/humo-polyglot-qwen4.json experiments/my-smoke.json
   # edit "name" and "fixed.model": "ollama/<your-model>"
   node bin/pi-here-bench.mjs run experiments/my-smoke.json
   node bin/pi-here-bench.mjs report my-smoke
   ```

3. A real series, with a menu: pick models and suites without writing JSON and open the report.

   ```
   node bin/pi-here-bench.mjs tui
   ```

A full Polyglot series is 48 tasks per repetition; how long it takes depends on the model and cannot be predicted. While it runs, do not use the GPU for anything else. Continue with the [usage guide](docs/guia-de-uso.en.md).

## FAQ

**Why measure locally?** Because the same model, quantised and with another context window, performs differently, and public rankings measure cloud models under other settings. Here your real combination is measured (the model with its fingerprint, quantisation, context, `pi`, extensions and skills) and written into the report.

**What kind of conclusion does it give?** One like this: `superpowers` with a local Qwen 3.8 27B, in 60 runs, 19 and 20 of 30 passed, it took 38 % longer and no run ever read a skill. [The note](https://fedeblock.github.io/prueba-superpowers/en/informe.html) and [data and caveats](docs/resultados/superpowers-contra-bare/README.en.md).

**Can I trust the numbers?** They are counts and 95 % intervals, never a single score, and each chart says what cannot be concluded with so few tasks. It has only been tested on one machine. [How to read them](docs/metodo-y-limites.en.md).

**What does it measure today?** Programming: code-golf problems and the Aider Polyglot exercises, both in JavaScript, with automatic test-based correctness. [The suites](docs/guia-de-uso.en.md#2-import-the-suites).

**Does it work for RAG, translation, sensitive documents or medical information?** Yes. You will be able to test RAG, translation, sensitive documents or medical information with the corresponding tests: you define the tasks and the correctness criteria (declarative or with a script), with templates and a validator that suggests improvements. So the bench is not limited to code: it lets you analyse local models in every case where the data cannot leave your machine. The programming suites are included and you can create your own sets: [Design your own set](docs/disena-tu-set.en.md). A good result on a test does not by itself prove that a model is fit for clinical or legal use.

**Does it work outside macOS?** No: it uses `sandbox-exec`, `caffeinate` and `ioreg`.

**How do I fix an error?** [Common problems](docs/guia-de-uso.en.md#7-common-problems).

## Security warning

> [!WARNING]
> **Warning: it runs model-written code on your machine.** The model writes and launches commands inside `sandbox-exec`, without internet and with the isolation designed so that it only writes in the run's folder. It is not a virtual machine or a container:
>
> - it can read the installed `pi` packages, `/etc`, the names of other processes and machine details;
> - there is no limit on memory, CPU or disk;
> - a process that detaches itself might stay alive without the benchmark noticing;
> - `sandbox-exec` is marked as deprecated on macOS.
>
> The isolation has had no independent security audit. Do not use it on a machine with data or services you cannot afford to put at risk. The full list of limits is in [Known and deferred residuals](docs/estado-fases-0-2.en.md#known-and-deferred-residuals). Use it at your own risk; there is no warranty ([MIT](LICENSE)).

## Status

**Status: experimental.** Tested on a single machine: Apple M1 Ultra with 64 GB, macOS 26.6.2, Node 24.18.0, `pi` 1.7.0, Ollama 0.40.19 and Java 1.8. **The program's messages are in Spanish.**

New (2026-12-27): besides Ollama, Anthropic and OpenAI models can be measured with the same tasks. The task code then leaves your machine ([how, and what it implies](docs/guia-de-uso.en.md#3c-commercial-models-anthropic-and-openai)).

New (2026-12-08): your own task sets, with correction rules or scripts, templates, validation and privacy by default ([Design your own set](docs/disena-tu-set.en.md)).

What is tested and what was deferred: [status of phases 0–2](docs/estado-fases-0-2.en.md) and [technical debt](docs/deuda-tecnica.md).

Questions, bugs and ideas: [issues](https://github.com/fedeblock/pi-here-bench/issues). Tests run with `npm test`; they do not use the real model.

## Licence

[MIT](LICENSE). The tasks and the Rhino jars are downloaded from their sources and not redistributed here.
