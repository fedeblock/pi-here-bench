# pi-here-bench

[Español](README.md) · **English** · [Documentation index](docs/README.en.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) [![Status: experimental](https://img.shields.io/badge/status-experimental-orange)](docs/estado-fases-0-2.en.md) [![Platform: macOS](https://img.shields.io/badge/platform-macOS-lightgrey)](#requirements) [![Node 20.12 or later](https://img.shields.io/badge/node-%E2%89%A520.12-brightgreen)](#requirements)

Does the thing I add to my coding agent really help? `pi-here-bench` runs the same tasks with [`pi`](https://pi.dev) and a local [Ollama](https://ollama.com) model, changing a single thing between arms (the [`pi-here`](https://github.com/fedeblock/pi-here) preset or the automatic reply), and measures how many pass, how long they take and how big the solution is.

Today it has two programming suites: [JavaScript code golf](https://bjin.github.io/go-codegolf-benchmark/) problems and [Aider Polyglot](https://github.com/Aider-AI/polyglot-benchmark) (JavaScript). Reports are descriptive: they do not compare the arms or choose between them.

## What it is for

When the model runs on your machine, the useful question is not "which model tops a ranking?" but "what can **this** model do, on **my** machine, under **my** conditions?". Public rankings measure cloud models under other settings; the same model name, quantised and with another context window, performs differently. This tool measures the real combination: the model with its fingerprint, quantisation, context, `pi`, extensions and skills, and writes it into the report.

That matters most where local handling is a requirement, not a preference:

- **Code**: what it measures today (see below).
- **RAG over your own documents**: whether the model answers well on your corpus without it leaving the machine.
- **Translation**: quality per language pair on texts that cannot be sent to an external service.
- **Sensitive document handling**: contracts, case files or correspondence that cannot leave the organisation.
- **Medical information**: interpreting reports or clinical notes where patient privacy rules out an external API.

In all of them the question is the same: how far does a local model get on this task, how long does it take, how many tokens does it spend and where does it fail? The reports answer with counts, intervals and a classification of failures, never a single score, and they show when the available tasks do not allow a conclusion.

**What it does today and what it does not.** Today there are only **programming** suites (code golf and Aider Polyglot, in JavaScript), with correctness checked automatically by tests. RAG, translation, sensitive documents and medical information are **not there yet**: they need task sets of their own, with correctness criteria that depend on each domain (and, in medicine, human review). Support for custom sets is planned (see [Not yet](#comparing-series-and-the-tui)); until then, what the tool offers for those uses is the method and the infrastructure (same conditions, same metrics, comparable report), not the results. Nothing it measures should be taken as evidence that a model is fit for clinical or legal use.

> **Warning: it runs model-written code on your machine.** The model writes and launches commands inside `sandbox-exec`, without internet and with the isolation designed so that it only writes in the run's folder. It is not a virtual machine or a container:
>
> - it can read the installed `pi` packages, `/etc`, the names of other processes and machine details;
> - there is no limit on memory, CPU or disk;
> - a process that detaches itself might stay alive without the benchmark noticing;
> - `sandbox-exec` is marked as deprecated on macOS.
>
> The isolation has had no independent security audit. Do not use it on a machine with data or services you cannot afford to put at risk. The full list of limits is in [Known and deferred residuals](docs/estado-fases-0-2.en.md#known-and-deferred-residuals). Use it at your own risk; there is no warranty ([MIT](LICENSE)).

**Status: experimental.** Tested on a single machine: Apple M1 Ultra with 64 GB, macOS 26.6.2, Node 24.18.0, `pi` 1.7.0, Ollama 0.40.19 and Java 1.8. **The program's messages are in Spanish.**

## First result

`superpowers` against `pi` with nothing added, on a local Qwen 3.8 27B, 60 runs: 19 and 20 of 30 passed, and with `superpowers` it took 38 % longer. No run ever read a skill.

- The note: [in English](https://fedeblock.github.io/prueba-superpowers/en/informe.html) · [in Spanish](https://fedeblock.github.io/prueba-superpowers/informe.html).
- Data, conditions and caveats: [docs/resultados/superpowers-contra-bare](docs/resultados/superpowers-contra-bare/README.en.md).

What is tested and what is not: [docs/estado-fases-0-2.en.md](docs/estado-fases-0-2.en.md).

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

## Before running

1. Stop everything that uses the GPU: other Ollama requests, other applications with models, video, games.
2. If you have Songe, `songe pause` (and `songe resume` when done).
3. Close every `pi` session.
4. Keep the machine plugged in. The benchmark stops it from idle sleeping; if it sleeps anyway, that run is repeated.

On startup the benchmark checks points 1 to 3 and refuses to run if any fails.

## Run

```
node bin/pi-here-bench.mjs run experiments/humo.json                    # smoke test: 2 runs
node bin/pi-here-bench.mjs run experiments/superpowers-contra-bare.json # 60 runs
```

The long experiment can take up to about 30 hours (60 runs of up to 30 minutes), plus grading. It can be done in stretches. Results go to `results/<name>/`.

`results/<name>/` is private: it holds the `pi` sessions, the solutions, the log and paths on your machine. To share, use only `--publish`.

## Pause

- `Ctrl-C` once: lets the current run finish (including grading), saves it and exits. If pressed just as the run is ending, that run may be lost (it is repeated on resume).
- `Ctrl-C` again: aborts the current run, which is not saved.
- From another terminal: `node bin/pi-here-bench.mjs pause <name>`. It also works while the benchmark is starting and loading the model.
- Closing the terminal (or `kill`) aborts the current run, which is not saved.

Only one benchmark runs at a time on the machine, whatever the experiment: a second `run` refuses and says which one is running.

## Resume

Run the same `run` command again. Saved runs are not repeated. If something that decides the results changed, it refuses and says which field differs: either restore it, or change `name` in the experiment to start another one.

After a bench breakdown, before retrying, the benchmark waits for Ollama to answer (up to about 10 minutes). It stops only after 3 breakdowns in a row on one run, if Ollama does not come back, if the `pi` or Ollama version changes between runs, or on a failure that retrying cannot fix. The reason is printed and written to `results/<name>/bench.log`; you can resume afterwards.

## Watch progress

```
node bin/pi-here-bench.mjs report <name>
```

Shows `done/total` and a table per arm, and writes `results/<name>/corridas.csv`. It only reads results, so it can be used while a run is going. The local CSV carries dialog titles and may contain paths: do not publish it.

The summary uses only the blocks (one task in one repetition) that already have every arm; the CSV has every run.

## Comparing series and the TUI

```
node bin/pi-here-bench.mjs compare <name> <name>... [--out <file.html>] [--analyses capacidad,tiempo] [--open]
node bin/pi-here-bench.mjs tui
```

`compare` reads the results of several series, of one or several suites, and writes an HTML report (one file, works offline, SVG charts) to `results/_comparaciones/`. It only reads, so it is safe while a series runs. Analyses, all on by default: `capacidad` (tasks solved with a 95 % interval), `tiempo` (to the first passing solution, over the solved runs only; duration; tok/s), `tokens` (per run and per solution), `eficiencia` (capability against tokens per solution), `fallos` (a mechanical classification) `por-tarea` (model × task matrix and, per task, its statement and tests) and `configuracion` (model with digest, `pi`, Ollama, preset, extensions and skills with version and hash, and what differs between series; never paths).

Series are split into **comparable groups** (same suite, hash and prompt); each group is analysed on its own and, with more than one, a "Por modelo" view crosses the groups with a total that is a **count** ("27 of 78 runs"), never a percentage, because suites differ in difficulty. Within a group only the tasks every series did count; the report says which it drops. It refuses rehearsals and a group with no task in common; the per-task reference comes from the imported suite in `data/suites/` (a task shows "sin referencia" when it is missing or its hash does not match the run). It warns when the time limit, thinking, command limit or repetitions differ. It does not rank or choose: each chart says what cannot be concluded with that many tasks. The HTML is local and private: model, series and task names and numbers, never paths, dialog titles or session text.

`tui` is a dependency-free terminal menu for the same: **Lanzar series** (pick Ollama models and suites; it writes one experiment per model and suite to `experiments/generados/` and runs them one after another with `run`; `p` pauses) and **Comparar series** (pick series and analyses; the report opens in the browser). A model that is not `-bench` can be chosen, with a warning. It needs an interactive terminal. It cannot launch while another bench runs, and the GPU must stay free meanwhile.

Not there yet: analysing sessions with a model, and your own experiment sets.

Step-by-step guide (suites, TUI, options, reading the report, troubleshooting): [docs/guia-de-uso.en.md](docs/guia-de-uso.en.md).

## Publish

```
node bin/pi-here-bench.mjs report <name> --publish <new folder>
```

First check two things by hand that the benchmark cannot decide (`corridas.csv` is the one from `report <name>`, without `--publish`):

1. The last error message of every `error_modelo` (model error) run (column `end` of `corridas.csv`). If it reveals a failure of the benchmark or of Ollama rather than of the model, delete that run's folder and execute `run` again.

   ```
   grep -o '"errorMessage":".\{0,200\}' results/<name>/runs/<suite>/<task>/r<rep>/<arm>/session.jsonl | tail -n 1
   ```

2. That no passing solution contains `System.exit` or `__PHB_`: it could forge the grader's markers. This command lists the copies that contain them. Check that run's `grading.json` to see whether any of them passed: that pass does not count. `--publish` includes it anyway, so say which run it is alongside what you publish, or do not publish yet.

   ```
   grep -rlE 'System\.exit|__PHB_' results/<name>/runs/*/*/*/*/snapshots
   ```

The folder must not exist or must be empty. It writes:

- `resumen.md`: done/total, table per arm, table per run and the data needed to reproduce.
- `corridas.csv`: one row per run, with counts instead of the text of dialogs and errors.
- `manifest.json`: everything that was fixed for the experiment.

It refuses rehearsal results, and refuses if any file would contain a personal path, your user name or the machine's name. An incomplete experiment is published marked as partial. Even so, read the three files before sharing them: they include text you wrote (for example a preset's `--append-system-prompt`, in `manifest.json`).

## What must not change during an experiment

From the first run to the last:

- Do not update `pi`, Ollama or the presets' plugins (extensions and skills).
- `pi` and the Ollama app can update themselves, and any update stops the experiment. Do not run `pi update` or `ollama launch pi` (which can also update `pi`) and do not accept updates. In the Ollama app settings, turn off "Auto-download updates".
- Do not switch Node versions (for example with `nvm`): it is part of the experiment's fingerprint.
- `ollama launch pi` can rewrite `~/.pi/agent/models.json` between work sessions: do not run it until you are done.
- Only the experiment's model may be loaded in Ollama. If another one is, the benchmark refuses to start or stops; `ollama ps` lists them and `ollama stop <name>` unloads one.
- Do not change the model, its parameters, the context, the `pi` settings, the experiment file or the benchmark's code (`src/`, `bin/`, dependencies).
- Do not update macOS or Java.

## Rehearsal without the real model

```
node bin/pi-here-bench.mjs run <experiment.json> --rehearsal-upstream http://127.0.0.1:<port>
```

Runs against a fake Ollama (`test/fake-ollama.mjs`). Results go to `results/rehearsals/`, are marked as a rehearsal and are not publishable. To view or pause them, add `--results results/rehearsals`.

## How to read the numbers

The names in quotes are the Spanish labels the report prints.

- Time to pass ("Hasta pasar"): seconds until the first solution that passes; runs that do not pass count as the limit. If only the final file passes, the whole duration of the run counts.
- Score ("Puntaje"): (best published size / bytes)²; 0 if it does not pass.
- Pass ("Pasa"): some saved copy of the solution passed every test within the limit. Whether the final file also passes is in `final_pass`.
- Output tokens: the median leaves out `sin_tiempo` (out of time) and `error_modelo` runs, which record 0 tokens for the answer that failed. In the CSV, their tokens are undercounted.
- Turns and model time include the retries `pi` made within the run; `skills_read` comes from reading the commands and can miss in both directions.

## Known limitations

- The benchmark calls `pi` directly; equivalence with `ollama launch pi` has not been checked.
- `sandbox-exec` is marked as deprecated in macOS.
- The model can query itself again through the proxy.
- `pi` requests at most 16384 output tokens per answer; Ollama does not honour it (confirmed): 22 of 4119 saved answers exceeded it, up to 68650 tokens, with four different models. It does not bias the arms, but it lengthens runs; the bench does not enforce it (it would cut answers and change what is measured).
- Every arm, `bare` included, can read every installed `pi` package and extension (the sandbox needs them). Before trusting "bare", look at `skills_read` in the CSV.
- A hung Ollama (that does not answer but does not drop the connection) is recorded as `sin_tiempo`, not as a breakdown.
- A detached process that wipes its environment and leaves the run folder would not be found.
- A background job that writes the solution just after the model finishes could be scored.
- The local grader limits each execution to 150 s, not the judge's 20 s. Its calibration is in [docs/calibracion-rhino.en.md](docs/calibracion-rhino.en.md).
- That nothing else is using the GPU is checked only at startup, not between runs. Another model loaded in Ollama is looked for before and after each run, but one loaded and unloaded during a run would go unseen.
- If the benchmark crashes or is killed with `kill -9`, processes may stay alive: find and close them before continuing.
- Arm order shifts with the task's position plus the repetition: with two arms, neighbouring tasks alternate the order, and each task alternates it from one repetition to the next.

## Licence

[MIT](LICENSE). The tasks and the Rhino jars are downloaded from their origins and are not redistributed here.
