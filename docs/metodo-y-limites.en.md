# Method and limits

[Español](metodo-y-limites.md) · **English** · [README](../README.en.md)

[← Back to the README](../README.en.md)

## How to read the numbers

The names in quotes are the Spanish labels the report prints.

- Time to pass ("Hasta pasar"): seconds until the first solution that passes; runs that do not pass count as the limit. If only the final file passes, the whole duration of the run counts.
- Score ("Puntaje"): (best published size / bytes)²; 0 if it does not pass.
- Pass ("Pasa"): some saved copy of the solution passed every test within the limit. Whether the final file also passes is in `final_pass`.
- Output tokens: the median leaves out `sin_tiempo` (out of time) and `error_modelo` runs, which record 0 tokens for the answer that failed. In the CSV, their tokens are undercounted.
- Turns and model time include the retries `pi` made within the run; `skills_read` comes from reading the commands and can miss in both directions.

## Known limitations

- A commercial model is not comparable in time with a local one: it includes the network and runs on other hardware. Nor is it pinned by a digest.
- The benchmark calls `pi` directly; equivalence with `ollama launch pi` has not been checked.
- `sandbox-exec` is marked as deprecated in macOS.
- The model can query itself again through the proxy.
- `pi` requests at most 16384 output tokens per answer; for local models that cap is up to Ollama, which has not always honoured it. In the early series, 22 of 4119 saved answers exceeded it, up to 68650 tokens, with four different models. In the full task and fix series of December 2026 none exceeded it, and those that reached it were cut at exactly 16384, sometimes without having delivered anything. Check it for each series: whether it applies changes both the pass counts and the run time. The bench only enforces it on the paid APIs.
- Every arm, `bare` included, can read every installed `pi` package and extension (the sandbox needs them). Before trusting "bare", look at `skills_read` in the CSV.
- A hung Ollama (that does not answer but does not drop the connection) is recorded as `sin_tiempo`, not as a breakdown.
- A detached process that wipes its environment and leaves the run folder would not be found.
- A background job that writes the solution just after the model finishes could be scored.
- The local grader limits each execution to 150 s, not the judge's 20 s. Its calibration is in [docs/calibracion-rhino.en.md](calibracion-rhino.en.md).
- That nothing else is using the GPU is checked only at startup, not between runs. Another model loaded in Ollama is looked for before and after each run, but one loaded and unloaded during a run would go unseen.
- If the benchmark crashes or is killed with `kill -9`, processes may stay alive: find and close them before continuing.
- Arm order shifts with the task's position plus the repetition: with two arms, neighbouring tasks alternate the order, and each task alternates it from one repetition to the next.
