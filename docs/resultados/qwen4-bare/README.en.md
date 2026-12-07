# Results: qwen4 on `bare`

[Español](README.md) · **English**

Run on 4 and 5 December 2026. Experiment: [`experiments/qwen4-bare.json`](../../../experiments/qwen4-bare.json). 10 JavaScript code golf problems × 3 repetitions, `medium` reasoning, 30-minute limit. `pi` 1.7.0, Ollama 0.40.21, Apple M1 Ultra 64 GB.

The 3.8 column is the `bare` runs of [superpowers-contra-bare](../superpowers-contra-bare/README.en.md).

| 30 runs | qwen4 (`qwen4:35b-a3b-nvfp4`, MLX) | 3.8 (`qwen3.8-pi-adapted:q8_0`, GGUF) |
|---|---|---|
| Pass all tests | 20 | 19 |
| Cut by the time limit | 14 | 7 |
| Total time | 9 h 43 min | 6 h 47 min |
| Model generating | 4.73 h | 5.15 h |
| Running commands | 4.84 h | 1.64 h |
| Output tokens per second | 48.4 (16 runs) | 17.5 (23 runs) |
| Runs with over 10 min in commands | 13 | 4 |

- Paired passes: 9 qwen4 only, 8 3.8 only. No visible difference.
- In the 11 pairs where both pass, qwen4 gets there first in 7 (median 153 s vs 202 s).
- Tokens per second: total tokens over total model time, finished runs only; includes prompt processing.

## Caveats

- The comparison is only indicative: model, format, quantisation, sampling parameters (qwen4 defaults) and Ollama (0.40.19 to 0.40.21) all differ.
- `pi` sends `reasoning_effort: medium`, but it could not be verified that qwen4 behaves differently per level.
- There is no per-command time limit: the tests the model wrote took half of the time.
- Figures computed by hand, after seeing the data.
- Review: no `System.exit` or grader markers in the solutions; no `error_modelo` runs.

Data (in Spanish): [`resumen.md`](resumen.md), [`corridas.csv`](corridas.csv), [`manifest.json`](manifest.json).
