# Results: four local models on code golf and Polyglot

[Español](README.md) · **English**

A comparison report of four local models with `pi`, on two programming suites, on the same machine and under the same conditions except the model. The report is a single offline HTML file. **[Read it online](https://fedeblock.github.io/cuatro-modelos-locales/informe-comparativo.html)**, or download [`informe.html`](informe.html) and open it in a browser (GitHub only shows its source).

## What it contains

| Model                        | Quantisation | code golf ("solve", 30 runs) | Polyglot JS (48 runs) | Total    |
|------------------------------|--------------|------------------------------|-----------------------|----------|
| `inkling-bench:26b-a5b`      | nvfp4        | 25                           | 5                     | 30 of 78 |
| `qwen38-adaptado-bench:q8_0` | Q8_0         | 25                           | 14                    | 39 of 78 |
| `qwen38-bench:27b-mlx`       | nvfp4        | 23                           | 13                    | 36 of 78 |
| `qwen4-bench:35b-a3b-nvfp4`  | nvfp4        | 21                           | 6                     | 27 of 78 |

These are **counts of passing runs** (task × repetition), not percentages or a ranking. Code golf has 10 tasks × 3 repetitions and Polyglot 48 tasks × 1, so adding them does not give a score: the suites differ in difficulty. The report also gives each series' 95 % interval, time, tokens, efficiency, the classification of failures and the full configuration of each series.

## Conditions

- **The same for all:** `pi` 1.7.0, Ollama 0.40.21, Node 24.18.0, preset `bare`, thinking `medium`, no automatic reply, 600 s per command. Per suite: code golf with statement `solve` (it asks for correct, not short), 3 repetitions and 1800 s per run; Polyglot with its default statement, 1 repetition and 900 s per run. The bench version differs between the two suites (the report lists it).
- **Different between models:** the model itself, its quantisation and its sampling (temperature, `top_k`, `top_p`…). So the difference between series cannot be attributed to the model "itself".
- **Machine:** a single machine, Apple M1 Ultra with 64 GB. Not repeated on another.
- **What there is not:** no bench or Ollama failures in these series (`error_modelo` = 0); there are runs cut by the time limit (`sin_tiempo`), which the report counts separately.

## What it does not say

It does not rank the models or pick one. With 10 and 48 tasks the intervals are wide and many differences fit within chance. Each chart in the report says so. The results hold for these tasks, this machine and these settings.

## What was left out, and why

The `por-tarea` analysis (model × task matrix with each task's statement and tests) is **not** in this version: the source suites do not declare a licence that allows redistributing their statements, and the project README says the tasks are not redistributed. It can be generated locally, with the suites imported, with `node bin/pi-here-bench.mjs compare <series…>`.

## How it was generated

```
node bin/pi-here-bench.mjs compare resuelve-qwen4 polyglot-qwen4 resuelve-inkling polyglot-inkling \
  resuelve-qwen38-adaptado polyglot-qwen38-adaptado resuelve-qwen38-mlx polyglot-qwen38-mlx \
  --analyses capacidad,tiempo,tokens,eficiencia,fallos,configuracion --out informe.html
```

Before publishing it was checked that the HTML carries no paths, user name, machine name or session text, and that no code-golf solution contains `System.exit` or `__PHB_` (the grader's markers). In the four Polyglot series we looked for forged-Jest-report markers (`numPassedTests`, `jest-results`, `process.stdout`) and found none; `process.exit` does appear in some of the `grep` exercise, which is legitimate because it is a command-line program. One known risk remains: the Polyglot grader is not hardened against a Jest report forged through standard output.
