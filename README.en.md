# pi-here-bench

[Español](README.md) · **English**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](docs/estado-fases-0-2.en.md) [![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)](docs/instalacion.en.md#requirements) [![Node 20.12 or later](https://img.shields.io/badge/node-%E2%89%A520.12-brightgreen)](docs/instalacion.en.md#requirements)

**Find out what your local model can really do, under your conditions and without your data leaving your machine.**

`pi-here-bench` runs the same tasks with the [`pi`](https://pi.dev) agent and a local [Ollama](https://ollama.com) model, changing a single thing between arms (the [`pi-here`](https://github.com/fedeblock/pi-here) preset or the automatic reply), and measures how many pass, how long they take and how many tokens they use. The result is a single-file, offline HTML report with no paths and none of your session text.

**A real example.** Does `superpowers` help a local Qwen 3.8 27B? In 60 runs 19 and 20 of 30 passed, with `superpowers` it took 38 % longer and no run ever read a skill. [The note](https://fedeblock.github.io/prueba-superpowers/en/informe.html) · [data and caveats](docs/resultados/superpowers-contra-bare/README.en.md).

## Index

**Why use it: what problem does it solve and for whom?**

| I want to know… | Where |
|---|---|
| What it measures and why measuring local models matters | [What it is for](#what-it-is-for) |
| A real result | [Real example, above](#pi-here-bench) · [superpowers against bare](docs/resultados/superpowers-contra-bare/README.en.md) · [qwen4 on bare](docs/resultados/qwen4-bare/README.en.md) · [four local models on code golf and Polyglot](docs/resultados/modelos-locales/README.en.md) |
| What it covers today and what it does not | [Status and roadmap](#status-and-roadmap) |

**Rationale: can I trust the numbers?**

| I want to know… | Where |
|---|---|
| How to read the numbers without over-concluding | [Method and limits](docs/metodo-y-limites.en.md) |
| What is tested and what was deferred | [Status of phases 0–2](docs/estado-fases-0-2.en.md) |
| How the code-golf grader was calibrated | [Rhino calibration](docs/calibracion-rhino.en.md) |
| Why it was designed this way (in Spanish) | [Designs](docs/superpowers/specs/) · [Phase 0](docs/fase0.md) |
| What is pending (in Spanish) | [Technical debt](docs/deuda-tecnica.md) |

**How-to: how do I use it?**

| I want to… | Where |
|---|---|
| Try it in a few minutes | [Try it](#try-it) |
| Go from zero to a report, step by step | [Usage guide](docs/guia-de-uso.en.md) |
| Install the model, `pi` and the presets | [Installation](docs/instalacion.en.md) |
| Launch, pause, resume, compare and publish | [Operation](docs/operacion.en.md) |
| Fix a common error | [Usage guide, common problems](docs/guia-de-uso.en.md#7-common-problems) |

## Try it

> Read the [security warning](#security-warning) first: the bench runs model-written code on your machine.

You need macOS, Node 20.12 or later, [`pi`](https://pi.dev), [Ollama](https://ollama.com) with a model downloaded and that model declared in `~/.pi/agent/models.json` ([how](docs/instalacion.en.md#3-the-model-in-pi)). Java is only needed for the code-golf suite. **The program's messages are in Spanish.**

```
git clone https://github.com/fedeblock/pi-here.git
git clone https://github.com/fedeblock/pi-here-bench.git
cd pi-here-bench && npm install
node bin/pi-here-bench.mjs import polyglot        # once; needs no Java
```

**1. A smoke test (one task, a few minutes).** Copy the example experiment and put your model in `fixed.model`:

```
cp experiments/humo-polyglot-qwen4.json experiments/my-smoke.json
# edit "name" and "fixed.model": "ollama/<your-model>"
node bin/pi-here-bench.mjs run experiments/my-smoke.json
node bin/pi-here-bench.mjs report my-smoke
```

**2. A real series, with a menu.** `tui` lets you pick models and suites (no JSON to write), launch them and open the report:

```
node bin/pi-here-bench.mjs tui
```

A full Polyglot series is 48 tasks per repetition and how long it takes depends on the model: it cannot be predicted. While it runs, do not use the GPU for anything else. Next step: the [usage guide](docs/guia-de-uso.en.md).

## What it is for

When the model runs on your machine, the useful question is not "which model tops a ranking?" but "what can **this** model do, on **my** machine, under **my** conditions?". Public rankings measure cloud models under other settings; the same model name, quantised and with another context window, performs differently. This tool measures the real combination: the model with its fingerprint, quantisation, context, `pi`, extensions and skills, and writes it into the report.

That matters most where local handling is a requirement, not a preference:

- **Code**: what it measures today (see below).
- **RAG over your own documents**: whether the model answers well on your corpus without it leaving the machine.
- **Translation**: quality per language pair on texts that cannot be sent to an external service.
- **Sensitive document handling**: contracts, case files or correspondence that cannot leave the organisation.
- **Medical information**: interpreting reports or clinical notes where patient privacy rules out an external API.

In all of them the question is the same: how far does a local model get on this task, how long does it take, how many tokens does it spend and where does it fail? The reports answer with counts, intervals and a classification of failures, never a single score, and they show when the available tasks do not allow a conclusion.

**What it does today and what it does not.** Today there are only **programming** suites (code golf and Aider Polyglot, in JavaScript), with correctness checked automatically by tests. RAG, translation, sensitive documents and medical information are **not there yet**: they need task sets of their own, with correctness criteria that depend on each domain (and, in medicine, human review). Support for custom sets is planned (see [Status and roadmap](#status-and-roadmap)); until then, what the tool offers for those uses is the method and the infrastructure (same conditions, same metrics, comparable report), not the results. Nothing it measures should be taken as evidence that a model is fit for clinical or legal use.

## Security warning

> **Warning: it runs model-written code on your machine.** The model writes and launches commands inside `sandbox-exec`, without internet and with the isolation designed so that it only writes in the run's folder. It is not a virtual machine or a container:
>
> - it can read the installed `pi` packages, `/etc`, the names of other processes and machine details;
> - there is no limit on memory, CPU or disk;
> - a process that detaches itself might stay alive without the benchmark noticing;
> - `sandbox-exec` is marked as deprecated on macOS.
>
> The isolation has had no independent security audit. Do not use it on a machine with data or services you cannot afford to put at risk. The full list of limits is in [Known and deferred residuals](docs/estado-fases-0-2.en.md#known-and-deferred-residuals). Use it at your own risk; there is no warranty ([MIT](LICENSE)).

## Status and roadmap

**Status: experimental.** Tested on a single machine: Apple M1 Ultra with 64 GB, macOS 26.6.2, Node 24.18.0, `pi` 1.7.0, Ollama 0.40.19 and Java 1.8. **The program's messages are in Spanish.**

- **Today:** two programming suites (code golf and Aider Polyglot, in JavaScript), a multi-suite comparison report, a terminal menu.
- **Next:** custom task sets, where the user defines the tasks and fixes the correctness criteria (declarative or with a script), with templates and a validator that suggests improvements. That will allow measuring RAG, document extraction or medical questions with data that does not leave the machine.
- **After:** analysing the runs' sessions with a model.

What is tested and what is not: [docs/estado-fases-0-2.en.md](docs/estado-fases-0-2.en.md).

## Contributing and questions

Questions, bugs and ideas: [issues](https://github.com/fedeblock/pi-here-bench/issues). Tests run with `npm test`; they do not use the real model.

## Licence

[MIT](LICENSE). The tasks and the Rhino jars are downloaded from their origins and are not redistributed here.
