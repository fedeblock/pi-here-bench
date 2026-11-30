# Status of phases 0–2

[Español](estado-fases-0-2.md) · **English**

Date: 2026-11-30. Branch: `main`. Design: [spec](superpowers/specs/2026-11-27-pi-here-bench-design.md). Plan: [plan](superpowers/plans/2026-11-27-pi-here-bench-fases-0-2.md) (both in Spanish). Usage: [README](../README.en.md).

## In one sentence

The plan's 14 tasks are built and **the first full experiment has been run** (60 runs): [results](resultados/superpowers-contra-bare/README.en.md).

## What there is

`pi-here-bench` runs code golf problems (suite `codegolf-js`) with `pi` and a local Ollama model, one run at a time, inside `sandbox-exec`, without internet and with a time limit. It grades with Rhino, supports pause and resume, and produces a descriptive report and a publishable folder. It declares no winners or differences (that belongs to phase 3).

Commands: `import codegolf`, `run <experiment>`, `pause <name>`, `report <name> [--publish <folder>]`.

Defined experiments:

| File | Runs | Purpose |
|---|---|---|
| `experiments/humo.json` | 2 (problem 02, `bare` and `superpowers`, 10 min) | Smoke test before spending hours |
| `experiments/superpowers-contra-bare.json` | 60 (10 problems × 3 repetitions × 2 arms, 30 min) | First full experiment |

## What is verified

| Check | Result | With |
|---|---|---|
| Automated tests | 428 pass, 0 fail, 1 skipped (the calibration) | `npm test` in a fresh clone from GitHub, with `pi-here` alongside (2026-11-30) |
| Grader calibration | 704 of 704 published solutions | See [calibracion-rhino.en.md](calibracion-rhino.en.md) |
| Phase 0 with the real model (A: `pi` in the sandbox; C: abort stops the GPU) | 14 of 14 | `qwen3.8-pi-adapted:q8_0`, `pi` 1.6.1, Ollama 0.40.19, commit `a78a4a1`. See [fase0.md](fase0.md) (Spanish) |
| Real smoke test (`humo`), 2026-11-28 | 2 of 2 runs in 3 min 22 s; both `terminó` (finished), `no_pasa` (did not pass) because of errors in the solutions | `pi` 1.7.0, Ollama 0.40.19, commit `58cd57f` |
| Full experiment `superpowers-contra-bare`, 28–29 November | 60 of 60, no breakdowns or repeats; includes a pause and a resume, and cut-offs at the time limit | `pi` 1.7.0, Ollama 0.40.19, tag `superpowers-contra-bare-v1` |
| Publishing (`--publish`) that smoke test | Produces the three files, with no paths, user, machine name or code | Real data |
| End-to-end rehearsals with a fake model | Pause, resume, time limit, double `Ctrl-C`, refusal of a second `run` and of another loaded model | Real `pi` 1.7.0 |

## What is not verified or not done

- **Check B** (equivalence with `ollama launch pi`): not built.
- **DT-1** (what each reasoning level actually does): pending, see [deuda-tecnica.md](deuda-tecnica.md) (Spanish).
- No real crash message from the Ollama engine has been seen; recognising one relies on the texts contained in the program.

## Next steps

1. **Before the next experiment:** resolve [DT-2](deuda-tecnica.md) (the sandbox denies `/tmp`).
2. **Hand tests with other models** (Gemma 4, Ministral 3 and Qwen on MLX), then the smoke test (`humo`) with the ones that work. The benchmark has not been run with any of them yet.
3. **Decide** on which task language matters and how a piece of writing is graded.
4. **Phase 3:** paired intervals, HTML report, minutes and tokens per solved problem.
5. **Phase 4:** Aider Polyglot (the [design](superpowers/specs/2026-11-27-pi-here-bench-design.md) describes it, in Spanish; its plan is missing).
6. **Check B:** equivalence with `ollama launch pi`.

Proposed and not approved: an own multi-stage suite and a SWE-bench sample after a feasibility study.

## Decisions taken while building

Taken without asking, so work would not stall. Each states what it costs if wrong.

| # | Decision | Cost if wrong |
|---|---|---|
| R1 | Keep the existing `.gitignore` lines | None |
| R2 | `bin/pi-here-bench.mjs` is created in task 2 | None |
| R3 | The file for the "cannot read" test lives inside the project | None |
| R4 | Grant read access to each extension and skill folder (replaced by R28) | Wider read access |
| R5 | The fake `pi` supports `get_state`, `extension_error` and a command log | None |
| R6 | `testsPassed` comes from the best passing copy, otherwise the final one | The column differs from what is expected |
| R7 | Build against fakes and use the GPU at the end (replaced by R35) | Reworking the driver |
| R8 | No worktree: a work branch in the new repository | None |
| R9 | Reject unknown keys and duplicate identifiers in an experiment | Stricter than the plan |
| R10 | Inputs and output as `name (type): description` in the prompt | Changing it requires bumping the prompt version |
| R11 | Diagrams in the statement go in code blocks | The prompt differs slightly from a pasted statement |
| R12 | The suite's identifier does not include the published solutions | None for scoring |
| R13 | The grader cannot create processes; broader interpreted retry | None observed |
| R14 | 150 s limit per execution when grading | A very slow correct solution would be marked as timed out on a loaded machine |
| R15, R17, R18, R20, R24 | Grader sandbox: deny by default, review what the base profiles grant and fail if they change | After a macOS update it may stop grading (on purpose) |
| R16, R22 | Run sandbox: deny by default, no signals and no reading `/Users` beyond what is allowed | Some legitimate tool of the model would fail |
| R19 | One grader round was checked with a sample of 32 instead of the whole calibration | Covered later by the full calibration |
| R21 | The proxy answers 413 to bodies over 16 MiB and logs only what it forwards | Conservative |
| R23, R36 | Starting real `pi` without a real model was allowed | None |
| R25 | No `--tools` when the preset sets no tools | An arm may have more tools than the four basic ones |
| R26 | Unknown keys in a preset that is used are an error | A valid preset could be refused |
| R27 | Only a short list of `pi` settings is copied | Some user setting is not mirrored |
| R28 | Extensions and skills only from `pi`'s folders | A preset pointing elsewhere is refused |
| R29, R30, R31 | A run cannot lock files; cleanup done in Node; absolute paths to programs | A tool that sets extended permissions would fail |
| R32 | Accepted that a low-level call can still leave a folder that cannot be removed | A stray folder |
| R33 | Only what allows an escape, falsifies or loses results, or harms the machine blocks | Residuals remain, listed below |
| R34 | The stricter review only for the driver | A defect would reach the final review |
| R35 | Move the GPU checks earlier | Waiting for the GPU |
| R37, R41 | Check B stays unbuilt | What is published may differ from usual use with `ollama launch pi` |
| R38 | Build the driver without waiting for the real phase 0 | Nothing had to be redone |
| R39 | A run cannot delete or rename its own root folders | A model that tries gets an error |
| R40 | Do not require the basic tools when `--tools` is not passed | A missing one would go unnoticed |
| R42, R46 | Some fixes were reviewed together with another review or by reading the change | A defect would have been looked at only once |
| R43 | The fingerprint identifies the benchmark by `src/`, `bin/` and the lockfile, not by commit | A change in `scripts/` or `experiments/` not captured by the manifest would pass |
| R44 | The report also produces a publishable folder with no private data | Slightly more than the plan asked |
| R45 | Arm order alternates by task and repetition | Departs from the plan's wording |
| R47 | The last fix (a missing crash message) has a test but no further review | A defect in that line would not have been seen |

## Known and deferred residuals

Those that affect how results are read are also under "Known limitations" in the [README](../README.en.md).

- **Suite:** malformed remote data produces untranslated errors; unforeseen HTML markup is imported without warning; `.partial-*` folders remain if the import is killed.
- **Grader:** a solution can forge the markers (there is a manual check before publishing); no memory limit; the list of denied graphics libraries is specific to Java 8.
- **Sandbox:** every arm can read every `pi` package; `/etc`, other process names and machine identity are visible; the allowed port covers any local address; certain system manifests under `Preboot` are readable.
- **Proxy:** `/v1/models` reveals other model names; the rest of the request body is forwarded unchanged.
- **Driver:** a process that wipes its environment and leaves the folder is not found; `sessions/` could be swapped for a link; a background job could write the solution just after finishing.
- **Metrics:** turns and model time include retries; `skills_read` is approximate; what got loaded is judged at the end of the run.
- **Preflight:** a linked folder inside a skill is identified only by the link; dependencies installed outside the package are not included; the manifest lists four tools for `superpowers` although they are not restricted; settings are re-read on every run without being compared again.
- **Execution:** no overall cap on grading time; nothing is kept from failed attempts; a benchmark crash can leave processes; a hung Ollama is recorded as `sin_tiempo`; a model loaded and unloaded within one run goes unseen; if Ollama does not answer right at the end, that run is repeated; writes are not fully proof against a full disk or a power cut.
- **Engine crashes:** some recognised text (`Compute error.`) may never arrive in that form; a model written without a tag in the experiment would be mistaken for "another model".
- **Report:** the byte median compares different sets of problems (labelled as such); tool names from the session reach the summary unfiltered; the local CSV of a rehearsal carries no mark.
