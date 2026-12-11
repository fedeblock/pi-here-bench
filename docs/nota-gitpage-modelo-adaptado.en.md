# Note for fedeblock.github.io: what changes when a model is adapted to its harness (English)

English version of `nota-gitpage-modelo-adaptado.md`. Same data, same claims; if one changes, change both.

## Proposed text (en)

**Title:** What changes when a model is adapted to its harness, measured under the same conditions

**Intro:** Testing models in a local environment, with no external calls, is only useful if the model really solves what you ask of it. Hugging Face published a version of Qwen3.8-27B adapted to the `pi` harness. I compared it with the original under the same conditions, and separated two things that used to be mixed: the adaptation and the engine.

**In brief:** Qwen3.8-27B adapted to `pi` against the original, in three formats (Q8, Q4_K_M and MLX), on the same machine and the same 32 problems. **Accuracy:** ==no distinguishable differences== (27 to 31 of 32). **Time:** the adapted model and MLX take ==less than half the time== of the Q8 original (median 1.4 and 0.9 against 2.9 min). At a glance on the [poster](poster.html).

**What the LoRA authors say**
- It is a LoRA adapter trained with reinforcement learning *inside* `pi`, on Qwen3.8-27B.
- On Terminal-Bench 2.1, one-attempt accuracy goes from 39.5 % to 55.8 %. On SWE-bench Pro (51 hard cases), from 39.2 % to 64.7 %.
- It does less work per task: from about 2.9 thousand to 1.5 thousand tokens per task on Terminal-Bench, and 53 % to 72 % fewer tool calls.
- They measure it with BF16 weights on vLLM, one attempt, reasoning off and long agent tasks over repositories. The model card warns that the GGUF version has not been re-evaluated.

**What I measure:** 32 code golf problems in JavaScript, asking for correct programs, not short ones; one machine (Apple M1 Ultra), medium reasoning, a 262,144 context and the first repetition of each task.

| | solved of 32 | median per task |
|---|---|---|
| Original, GGUF Q8 | 31 | 2.9 min |
| Adapted to pi, GGUF Q8 | 30 | 1.4 min |
| Original, GGUF Q4_K_M (4-bit) | 29 | 3.3 min |
| Original, MLX nvfp4 (4-bit) | 27 | 0.9 min |

**What shows and what does not**
- **Adaptation (same model, engine and quantization):** 30 against 31. On 1 task only the adapted model succeeds and on 2 only the original (p = 1.00). Not distinguishable.
- **Quantization (Q8 to Q4_K_M):** 31 against 29; 3 tasks only with Q8, 1 only with Q4_K_M (p = 0.63). Not distinguishable.
- **Engine and format (Q4_K_M against MLX):** 29 against 27; 4 and 2 (p = 0.69). Not distinguishable. Note: Q4_K_M and nvfp4 are different quantizations, so this comparison does not fully isolate the engine.
- **Overall (Q8 against MLX):** 31 against 27; 4 tasks only with Q8 and none only with MLX (p = 0.125). It is the largest gap and it is not distinguishable either.
- With 32 tasks only differences of about 6 to 8 tasks can be detected. “Not distinguishable” does not mean “equal”.
- **The clear difference is in time** (see the conclusion). On task 22 (the hardest) the original takes between 59 and 90 minutes (two of three attempts hit the 90-minute limit) and the adapted model between 15 and 29. The adapted model solves it in 1 of 3 attempts; the original, in 3 of 3. It is one task: a hint, not a conclusion. It fits with the authors saying it does less work per task, but it does not measure the same thing they do.
- The sampling is not identical: the adapted model and the Q8 original have no `top_k`; the two 4-bit ones use `top_k 20` and `min_p 0`. Each arm uses the sampling its variant is published with.

**Conclusion**
- ==**What does stand out is time.**== The adapted model and MLX finish the 32 tasks in about 2 hours; the Q8 original needs 6.9. On a typical task, the adapted model is ==2.6 times faster== (faster on 27 of 32 tasks, p < 0.001) and MLX ==2.5 times== (30 of 32, p < 0.001). Between them they cannot be told apart. Q4_K_M does not speed anything up (15 of 32, p = 0.86): the speed does not come from the bits.
- **On accuracy there is no winner.** With 32 problems and one repetition, the adaptation (30 against 31), 4-bit quantization (29) and the MLX engine (27) are all within the noise. The largest gap, Q8 against MLX, is not significant.
- Today, choosing between them is a matter of time and memory (from 18 to 28.6 GB), not accuracy. Saying more would take a larger sample and other conditions. Next is measuring them against other models under the same conditions.

**How to repeat it:** the bench is open source: github.com/fedeblock/pi-here-bench. If you work with data that cannot leave your machine, try your own models and your own tasks with it.
