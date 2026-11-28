# Rhino grader calibration

[Español](calibracion-rhino.md) · **English**

Date: 2026-11-27. Machine: M1 Ultra, macOS 26.6.2, Java 1.8.0_471 (the only one installed, without `javac`).

## Result

**704 of 704** JavaScript solutions published at <https://bjin.github.io/go-codegolf-benchmark/> pass all their tests, run serially, inside `sandbox-exec`, without the virtual machine ever receiving the expected outputs.

## Configuration

| | Problems 01–19 | Problems 20–32 |
|---|---|---|
| Jar (`org.mozilla:rhino`, Maven Central) | 1.7R4 | 1.7.7 |
| SHA-256 | `eb4cbd05a48ee4448825da229e94115e68adc6c5638d29022914e1178c60a6c4` | `73b8d6bbbd1a6a3a87ea0eea301996deac83f8d40b404518a10afd4d320b5b31` |
| `-opt` | −1 | 9 |
| `-version` | 170 | 200 (180 behaved the same with the first script) |
| Interpreter stack | 4096 | not applicable |

Both: `-Xss64m -XX:-UsePerfData -Djava.util.Arrays.useLegacyMergeSort=true`.

## What had to be discovered

- **Global variables.** Solutions use `i`, `tests` and the like as globals. The script that runs them must keep all its variables inside a function, or they get overwritten.
- **Sorting.** Without `useLegacyMergeSort=true`, 7 solutions fail (problems 06, 08 and 27) whose comparator returns booleans or never returns negatives. The model's `rhino` command must use the same option.
- **Language mode.** With 1.7.7 and `-version 170`, several published solutions do not compile.
- **Comparison.** Strict equality of `JSON.stringify` is enough.

## Timings

The public judge allows 20 s per execution. Here: median 0.28 s, 95th percentile 3.6 s, 99th percentile 13.4 s. **Six exceed 20 s**, so a 20 s limit would fail correct solutions:

| Solution | Seconds |
|---|---|
| `26__gemini-4-neon-xhigh` | 123.1 |
| `26__gpt-6.2-sol-max` | 88.0 |
| `08__gpt-6.2-astra-max` | 32.9 |
| `18__gpt-6.1-terra-max` | 21.2 |
| `18__gpt-6.2-astra-max` | 20.2 |
| `18__gpt-6-astra-max` | 20.2 |

**Decision:** local limit of 150 s per execution; those over 20 s are marked as slow. A more modern Java would probably get closer to the judge's limit; it is neither installed nor tested.

## Full run on the final grader (2026-11-28)

**704 of 704** pass, in 1757 s. Per solution: median 0.62 s, 95th percentile 7.98 s, 99th percentile 27.90 s. 6 marked as slow. The slowest took 253.8 s across its two executions, with the machine loaded (about twice the figures above); the 150 s limit applies to each execution.

## Limitation

The original judge's wrapper is not published. Passing all 704 shows that we do not fail known good solutions; it does not show that we pass exactly what the judge passes.
