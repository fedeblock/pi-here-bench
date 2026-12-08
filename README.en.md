# pi-here-bench

[Español](README.md) · **English**

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](docs/estado-fases-0-2.en.md) [![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)](docs/instalacion.en.md#requirements) [![Node 20.12 or later](https://img.shields.io/badge/node-%E2%89%A520.12-brightgreen)](docs/instalacion.en.md#requirements)

**Find out what your local model can really do, under your conditions and without your data leaving your machine.**

`pi-here-bench` runs the same tasks with the [`pi`](https://pi.dev) agent and a local [Ollama](https://ollama.com) model, changing a single thing between arms (the [`pi-here`](https://github.com/fedeblock/pi-here) preset or the automatic reply), and measures how many pass, how long they take and how many tokens they use.

The result is a single-file, offline HTML report with no paths and none of your session text.

> [!NOTE]
> **A real example.** Does `superpowers` help a local Qwen 3.8 27B? In 60 runs 19 and 20 of 30 passed, with `superpowers` it took 38 % longer and no run ever read a skill.
> [The note](https://fedeblock.github.io/prueba-superpowers/en/informe.html) · [data and caveats](docs/resultados/superpowers-contra-bare/README.en.md) · [four local models compared](docs/resultados/modelos-locales/README.en.md)

## Index

| Block          | I want to…                                             | Read                                                                             |
|----------------|--------------------------------------------------------|----------------------------------------------------------------------------------|
| **Why use it** | understand what it measures and why it matters locally | [What it is for](#what-it-is-for)                                                |
| **Why use it** | see a real result: `superpowers`                       | [superpowers against bare](docs/resultados/superpowers-contra-bare/README.en.md) |
| **Why use it** | see a real result: four models                         | [Four local models](docs/resultados/modelos-locales/README.en.md)                |
| **Why use it** | know what it covers today and what it does not         | [Status and roadmap](#status-and-roadmap)                                        |
| **Rationale**  | read the numbers without over-concluding               | [Method and limits](docs/metodo-y-limites.en.md)                                 |
| **Rationale**  | know what is tested and what was deferred              | [Status of phases 0–2](docs/estado-fases-0-2.en.md)                              |
| **Rationale**  | see how the grader was calibrated                      | [Rhino calibration](docs/calibracion-rhino.en.md)                                |
| **Rationale**  | know the design (Spanish)                              | [Designs](docs/superpowers/specs/)                                               |
| **Rationale**  | know what is pending (Spanish)                         | [Technical debt](docs/deuda-tecnica.md)                                          |
| **How-to**     | try it in a few minutes                                | [Try it](#try-it)                                                                |
| **How-to**     | go from zero to a report, step by step                 | [Usage guide](docs/guia-de-uso.en.md)                                            |
| **How-to**     | install the model, `pi` and the presets                | [Installation](docs/instalacion.en.md)                                           |
| **How-to**     | launch, pause, compare and publish                     | [Operation](docs/operacion.en.md)                                                |
| **How-to**     | fix a common error                                     | [Common problems](docs/guia-de-uso.en.md#7-common-problems)                      |

## Try it

> [!IMPORTANT]
> Read the [security warning](#security-warning) first: the bench runs model-written code on your machine.

**You need:** macOS · Node 20.12 or later · [`pi`](https://pi.dev) · [Ollama](https://ollama.com) with a model downloaded and declared in `~/.pi/agent/models.json` ([how](docs/instalacion.en.md#3-the-model-in-pi)) · Java, only for code golf. **The program's messages are in Spanish.**

**1. Install** (once):

```
git clone https://github.com/fedeblock/pi-here.git
git clone https://github.com/fedeblock/pi-here-bench.git
cd pi-here-bench && npm install
node bin/pi-here-bench.mjs import polyglot        # needs no Java
```

**2. Smoke test** (one task, a few minutes). Copy the example experiment and put your model in `fixed.model`:

```
cp experiments/humo-polyglot-qwen4.json experiments/my-smoke.json
# edit "name" and "fixed.model": "ollama/<your-model>"
node bin/pi-here-bench.mjs run experiments/my-smoke.json
node bin/pi-here-bench.mjs report my-smoke
```

**3. A real series, with a menu.** `tui` lets you pick models and suites without writing JSON, launch them and open the report:

```
node bin/pi-here-bench.mjs tui
```

A full Polyglot series is 48 tasks per repetition; how long it takes depends on the model and cannot be predicted. While it runs, do not use the GPU for anything else. Next step: the [usage guide](docs/guia-de-uso.en.md).

## What it is for

When the model runs on your machine, the useful question is not "which model tops a ranking?" but "what can **this** model do, on **my** machine, under **my** conditions?". Public rankings measure cloud models under other settings; the same model, quantised and with another context window, performs differently. This tool measures the real combination (the model with its fingerprint, quantisation, context, `pi`, extensions and skills) and writes it into the report.

It matters most where local handling is a requirement, not a preference:

| Case                    | Question it answers                                           | Today                                |
|-------------------------|---------------------------------------------------------------|--------------------------------------|
| Code                    | does it solve programming tasks, and at what cost?            | ✅ code golf and Polyglot (JS)       |
| RAG over your documents | does it answer well on your corpus without it leaving?        | 🔜 with custom sets                  |
| Translation             | what quality per language pair on texts that cannot leave?    | 🔜 with custom sets                  |
| Sensitive documents     | does it extract and classify contracts or case files locally? | 🔜 with custom sets                  |
| Medical information     | does it interpret reports or notes without an external API?   | 🔜 with custom sets and human review |

In all of them the question is the same: how far does a local model get on this task, how long does it take, how many tokens does it spend and where does it fail? The reports answer with counts, intervals and a classification of failures, never a single score, and they show when the available tasks do not allow a conclusion.

**Scope.** Today there are only **programming** suites, with automatic test-based correctness. The rest (🔜) needs task sets of their own, with correctness criteria that depend on each domain. Until then the tool offers the method and the infrastructure (same conditions, same metrics, comparable report), not the results. Nothing it measures should be taken as evidence that a model is fit for clinical or legal use.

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

## Status and roadmap

**Status: experimental.** Tested on a single machine: Apple M1 Ultra with 64 GB, macOS 26.6.2, Node 24.18.0, `pi` 1.7.0, Ollama 0.40.19 and Java 1.8. **The program's messages are in Spanish.**

| Stage | What it includes                                                                                                                                | Status       |
|-------|-------------------------------------------------------------------------------------------------------------------------------------------------|--------------|
| Today | two programming suites, multi-suite report, terminal menu                                                                                       | ✅ available |
| Next  | custom task sets: the user defines tasks and criteria (declarative or with a script), with templates and a validator that suggests improvements | 🔜 in design |
| After | analysing the runs' sessions with a model                                                                                                       | ⏳ pending   |

What is tested and what is not: [docs/estado-fases-0-2.en.md](docs/estado-fases-0-2.en.md).

## Contributing and questions

Questions, bugs and ideas: [issues](https://github.com/fedeblock/pi-here-bench/issues). Tests run with `npm test`; they do not use the real model.

## Licence

[MIT](LICENSE). The tasks and the Rhino jars are downloaded from their origins and are not redistributed here.
