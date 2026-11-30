# pi-here-bench

[Español](README.md) · **English**

A benchmark that runs the same code golf tasks (JavaScript) with `pi` and a local Ollama model, changing a single thing between arms (the `pi-here` preset or the automatic reply). Reports are descriptive: they neither compare the arms nor pick one.

The command line output, the generated reports and the status names are in Spanish. This page quotes them as they appear.

## Requirements

- macOS (uses `sandbox-exec`, `caffeinate` and `ioreg`).
- Node 20.12 or later, `pi`, Ollama and Java (tested with 1.8).
- The [`pi-here`](https://github.com/fedeblock/pi-here) folder next to this one (`../pi-here`) and `npm install`.
- The experiment's model pulled in Ollama and declared in `pi`'s `models.json`.
- The presets the experiment names, defined in `pi-here` (`bare` is built in).

Installation, with the two folders side by side:

```
git clone https://github.com/fedeblock/pi-here.git
git clone https://github.com/fedeblock/pi-here-bench.git
cd pi-here-bench && npm install
```

All commands run from the project folder (`cd pi-here-bench`).

Results: [`superpowers` against `bare`](docs/resultados/superpowers-contra-bare/README.en.md) (60 runs, November 2026).

What is tested and what is not: [docs/estado-fases-0-2.en.md](docs/estado-fases-0-2.en.md).

## Import the tasks

```
node bin/pi-here-bench.mjs import codegolf
```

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
- `pi` requests at most 16384 output tokens per answer; Ollama does not honour it: answers of up to 28976 tokens have been seen.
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
