# Operation: run, compare, publish

[Español](operacion.md) · **English** · [README](../README.en.md)

[← Back to the README](../README.en.md)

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

Step-by-step guide (suites, TUI, options, reading the report, troubleshooting): [docs/guia-de-uso.en.md](guia-de-uso.en.md).

## Publish

```
node bin/pi-here-bench.mjs report <name> --publish <new folder>
```

If the series uses your own set, `--publish` only works when its `set.json` says `"public": true`; with a private or deleted set it refuses (see [Design your own set](disena-tu-set.en.md#privacy)).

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
