# Usage guide

[Español](guia-de-uso.md) · **English**

What the tool is for (measuring what local models can do on code and, in the future, RAG, translation, sensitive documents or medical information) and what it measures today: [README, "FAQ"](../README.en.md#faq).

This guide takes you from zero to a comparison report. Installing the model and `pi` is in the [README](instalacion.en.md); here we assume it is done.

Every command is run from the `pi-here-bench` folder. We abbreviate `node bin/pi-here-bench.mjs` as `pi-here-bench`. **The program's messages are in Spanish.**

## 1. Check that everything is ready

```
node --version        # 20.12 or later
ollama list           # the experiment's model must be listed
pi --version
npm test              # optional: the tests do not use the real model
```

Before running, the bench checks that nothing else is using the GPU, that no `pi` sessions are open and that no other bench is running. If a check fails it says so and does not start.

## 2. Import the suites

A suite is a set of tasks with their tests. There are two:

| Suite | What it is | Import |
|---|---|---|
| `codegolf-js` | Minimal-code problems in JavaScript (go-codegolf-benchmark). Each task is checked against input/output cases. | `pi-here-bench import codegolf` |
| `polyglot-js` | Exercism exercises from Aider Polyglot, in JavaScript. Each task ships a Jest test file. | `pi-here-bench import polyglot` |

Import once; they stay in `data/suites/`. The report reads each task's statement and tests from there, so **do not delete that folder** if you want the reference in your reports.

## 3. Launch series

Two ways: the TUI (menu) or the experiment file by hand.

### 3a. With the TUI

```
pi-here-bench tui
```

It needs an interactive terminal. Keys: arrows to move, **space** marks or unmarks, **Enter** continues, **Esc** goes back, **Ctrl-C** quits (it asks for confirmation if a series is running).

The "Lanzar series" (launch series) flow:

1. **Models**: those in your Ollama. Mark one or several. A model that does not fix its own `num_ctx` can be chosen, with a warning: the server decides the context and it may not be comparable.
2. **Suites**: mark one or several (your own sets too, shown with `[set]`).
3. **Settings** (← → change the value):
   - Repetitions per task: 1, 2, 3 or 5.
   - Limit per run: 300, 600, 900, 1800, 3600 or 5400 s.
   - Thinking: `off`, `low` or `medium`.
   - Limit of each command: 300, 600 or 1200 s.
   - Prompt: the suite's own, or one that every marked suite offers (e.g. `solve-tmp`).
4. **Confirm**: shows how many experiments and at least how many runs. The duration cannot be predicted.

The TUI writes **one experiment per model and suite** to `experiments/generados/` and runs them one after another with `run`. If one with that name and other settings exists, it is not overwritten: the new series is named `…-2`, `…-3`. Press **p** to pause the chain: it finishes the current run and stops. When done, **Enter** returns to the menu.

It cannot launch while another bench is running. If Ollama does not respond, the option appears disabled.

Between one experiment and the next, the TUI unloads the models loaded in Ollama (if no other bench is running), so `run` does not refuse with "another model is loaded".

Other menu entries:

- **Launch or resume an existing experiment**: lists the files in `experiments/`, `experiments/generados/` and your own kept in a folder of `results/` (out of git), with how far each one is (`3/31 hechas, 28 pendientes` or `completa`). Those starting with `humo` or `piloto` go last. Mark one or several and they run in order. It also resumes or repeats what failed to start: `run` keeps the saved runs and does only the pending ones. A file with errors is shown marked and cannot be chosen. This is how hand-written experiments are launched (task lists, variables or different `reps` per series).
- **Series status**: one table per set of tasks, with a row per model and a column per pass (the `-p1`, `-p2`… a series name ends with). Each cell gives the tasks solved (`solved/done` while unfinished) and how many ended with the output cut (`c`), out of time (`t`) or with a model error (`e`). On top, what is running, even if you launched it outside the TUI. It refreshes every 10 s and only reads. Smoke tests and pilots are left out.
- **Unload from Ollama**: shown when models are loaded. It unloads them (`keep_alive` 0), like `ollama stop`. It refuses while a bench is running, because it would unload the model being measured.

**What the TUI does not do.** "Launch series" writes one experiment per model and suite with a single variable, `preset`, and every default task. For other tasks or variables, write the file by hand (3b) and launch it with "Launch or resume an existing experiment". "Compare series" works for any series in `results/`; it sorts them by suite and pass, so the models of one pass can be marked together.

### 3b. By hand

An experiment is a JSON file. Those in `experiments/` work as models. This is a minimal `codegolf-js` one:

```json
{
  "name": "resuelve-qwen4",
  "suites": [{ "id": "codegolf-js", "tasks": "default" }],
  "reps": 3,
  "timeLimitSec": 1800,
  "fixed": {
    "model": "ollama/qwen4-bench:35b-a3b-nvfp4",
    "thinking": "medium",
    "autoReply": false,
    "prompt": "solve",
    "commandTimeoutSec": 600
  },
  "variable": "preset",
  "values": ["bare"],
  "reference": "bare"
}
```

- `name`: the series name; results go to `results/<name>/`.
- `suites`: one or several suites, or [your own sets](disena-tu-set.en.md).
- `variable` and `values`: what is compared inside the experiment (for example `preset` with `bare` and `superpowers`). With a single value it is a plain series.
- `fixed`: what does not change: model, thinking, statement, command limit.
- `fixed.prompt`: the statement variant. In `codegolf-js`: `golf` (as short as possible), `solve` (only be correct) and `solve-tmp`. In `polyglot-js`: `solve` and `solve-tmp`. `solve-tmp` is `solve` plus a line that sends scratch files to `$TMPDIR` rather than `/tmp`, which the sandbox denies; it saves turns. Series with different variants are compared in separate groups.

**Long series.** With a slow model (for example a 27B in Q8 with a 262144-token context) raise `timeLimitSec` (up to 5400 in our series) and lower `reps` to 1 for the slow tasks; the report marks runs that hit the limit as "sin tiempo" (out of time). If two series differ in limit or repetitions, `compare` warns you.

For another model, copy an experiment and change `name` and `fixed.model`. If the model does not reason, set `fixed.thinking` to `"off"`. The model must be declared in `models.json`.

```
pi-here-bench run experiments/resuelve-qwen4.json
```

Each run is saved when it ends. To pause: `Ctrl-C` once (it finishes the current run) or, from another terminal, `pi-here-bench pause resuelve-qwen4`. To resume, run the same `run` command again. Pause and resume details are in the [README](operacion.en.md#pause).

### 3c. Commercial models (Anthropic and OpenAI)

Besides `ollama/…`, `fixed.model` accepts `anthropic/<model>` and `openai/<model>`. It puts an API model next to your local ones, with the same tasks and the same harness.

> **Privacy and cost.** With a commercial model, the statement and files of every task, your private sets included, **leave your machine** for the provider, and every run is billed to your account. The bench asks for no confirmation and has no spending cap.

**Keys.** In the environment (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`) or in `experiments/.env`, one per line (`NAME=value`). That file is in `.gitignore`. The key never enters the run: `pi` talks to a local proxy, and only the proxy knows it.

```json
{
  "name": "solve-haiku",
  "suites": [{ "id": "codegolf-js", "tasks": "default" }],
  "reps": 1,
  "timeLimitSec": 1800,
  "fixed": {
    "model": "anthropic/claude-haiku-5-5",
    "thinking": "medium",
    "autoReply": false,
    "prompt": "solve",
    "commandTimeoutSec": 600
  },
  "variable": "preset",
  "values": ["bare"],
  "reference": "bare"
}
```

Launch it with `run`, like any other. Before paying for a series, try a single task (`"tasks": ["01"]`).

What differs from a local model:

- The model has to be in `pi`'s catalogue, and it needs no entry in `models.json`. Tested with `claude-haiku-5-5` and `gpt-6-luna` on `pi` 1.7.0.
- A context of 262,144 and up to 16,384 output tokens per answer for all of them.
- Ollama, the GPU, Songe and open `pi` sessions are not checked. Before starting, the provider is asked whether the model exists, which costs nothing.
- There is no digest: the manifest records the provider and the name. The provider can change or retire the model without you seeing it.
- The proxy only lets conversation requests through, with no server-side tools (web search, code execution) and no links the provider would have to fetch. OpenAI is asked not to store the responses (`store: false`).
- The proxy only serves its own run (each has its token), imposes the 16,384 output tokens and cuts off at 200 requests per run. Even so, set a spending limit in your provider account.
- An API failure (key, quota, retired model, overload) is not recorded as a model failure. Run `run` again to go on.
- There is no rehearsal, and the TUI's series launcher only offers Ollama models.
- The cost `pi` estimates, at catalogue prices, stays in each run's `session.jsonl`; the report does not add it up.

## 4. Follow progress

```
pi-here-bench report resuelve-qwen4
```

Shows `done/total` per arm and writes `results/<name>/corridas.csv`. It only reads, so it is safe while a series runs. The CSV is private: it may hold paths and dialog titles.

## 5. Compare

```
pi-here-bench compare resuelve-qwen4 polyglot-qwen4 resuelve-inkling polyglot-inkling --open
```

Options:

| Option | What it does |
|---|---|
| `--out <file.html>` | Where to write the report. Default: `results/_comparaciones/<names joined with +>.html`. If the name exceeds 120 characters it is shortened and carries 8 characters of hash. **A report with the same name is overwritten without warning.** |
| `--analyses a,b` | Only those analyses. Default: all. |
| `--open` | Open the report in the browser when done. |
| `--results <folder>` | Another results folder. |

`compare` only reads: it is safe while a series runs. You can ask for a series of one suite, of several, or mix series from different models and suites.

### Available analyses

| Analysis | What it shows |
|---|---|
| `capacidad` | Tasks solved per series, with a 95 % interval. |
| `tiempo` | Time to the first passing solution (only over solved ones), total duration and tok/s. |
| `tokens` | Tokens per run and per solution. |
| `eficiencia` | Capability against tokens per solution. |
| `fallos` | Mechanical classification of why each run failed. |
| `por-tarea` | Model × task matrix and, per task, its statement and tests. |
| `configuracion` | Model with fingerprint, `pi`, Ollama, preset, extensions and skills with version and fingerprint, and what differs between series. |

## 6. Reading the report

**Comparable groups.** Series are split into groups: same suite, same suite hash, same statement. Each group is analysed on its own. Within a group only the tasks every series did count; the report says which it drops.

**"Por modelo" view.** With more than one group, this section crosses each model's groups. The total is a **count of runs** ("27 of 78 runs"), never a percentage: suites differ in difficulty and in repetitions (golf: 3 repetitions of 10 tasks; Polyglot: 1 of 48). There is a total only for a model and arm present in at least two groups with a single series in each. If the same model name has different fingerprints, it warns.

**Per-task reference.** In `por-tarea`, each task unfolds with its statement and tests. For Polyglot, the Jest test titles; for golf, the number of cases and three examples. Long texts are cut at 4000 characters. The source (Exercism/Aider or go-codegolf-benchmark, with its commit) is in the header.

**Configuration.** A table with one column per series and a ≠ mark where values differ. Use it to see which skills or extensions each series had (for example `superpowers` against `bare`). It never carries paths.

**What the report does not say.** It does not rank or choose. Each chart states what cannot be concluded with that many tasks. An equal fingerprint means the same file, not the same behaviour, and two series differing in a field does not say which one caused a difference in results.

**Privacy.** The HTML carries model, series and task names and numbers; it carries no paths, dialog titles or session text. Even so, open and check it before publishing.

## 7. Common problems

| Message or symptom | Cause and way out |
|---|---|
| `Las series no tienen ninguna tarea en común` (the series have no task in common) | No group has tasks done by all its series. Wait for them to finish or compare fewer series. |
| `<group>: sin runs todavía, se deja fuera` (no runs yet, left out) | A suite in the folder has no runs yet. The rest is compared. |
| A task shows "sin referencia" | `data/suites/<suite>/` is missing or its hash does not match the run's. Re-import the suite; if it changed, old runs no longer match and show no reference. |
| `es un ensayo contra un Ollama falso` (it is a rehearsal against a fake Ollama) | The series is a bench rehearsal; its results are worthless and `compare` refuses it. |
| Warning "difieren en `<field>`" (differ in) | The series differ in time limit, thinking, command limit or repetitions. Compare them knowing that. |
| Different-fingerprint warning for one model | The model file changed between series. They are not comparable without reservations. |
| `run` refuses: another bench is running | Only one runs at a time. Wait or pause the other with `pause`. |
| `run` refuses: something that decides results changed | Put the field back as it was or change `name` to start another series. |
| `Ollama tiene cargado otro modelo además del del experimento` (Ollama has another model loaded) | Another model holds memory and would skew the measurements (even a small one, e.g. a speech model). Unload it with `ollama stop <model>` (the message names it) and retry. A model that expires on its own from inactivity does not trigger this. |
| `No se pudo consultar songe status` (timeout) | `songe` did not answer within 30 s. Transient: repeat `run`. If it persists, run `songe status` by hand. |
| `La GPU está ocupada` (GPU is busy) | Something is using the GPU. Stop it (`songe pause`, other Ollama requests, video or games) and retry. |
| The TUI does not open | It needs an interactive terminal. |
| "Lanzar series" is disabled | Ollama does not respond. Start it and reopen the TUI. |

## 8. Full recipe: two models, two suites

```
pi-here-bench import codegolf
pi-here-bench import polyglot
pi-here-bench tui                       # Lanzar series: two models, two suites
pi-here-bench report resuelve-qwen4     # follow progress (also from another terminal)
pi-here-bench compare resuelve-qwen4 polyglot-qwen4 resuelve-inkling polyglot-inkling --open
```

Series names are the folder names in `results/` (or those of the files the TUI left in `experiments/generados/`).

## Your own tasks

To measure your own cases (documents, extraction, translation…) create a set: `pi-here-bench new-set <id> --template <template>` and `pi-here-bench validate-set <id>`. Everything is in [Design your own set](disena-tu-set.en.md).

## Not there yet

Analysing the runs' sessions with a model.
