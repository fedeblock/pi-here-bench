# Documentation index

[Español](README.md) · **English**

To get there fast: what problem it solves, why it is done this way and how to use it.

## 1. Why use it (purpose and use cases)

| If you want to know… | Read |
|---|---|
| What the tool is and which question it answers | [README, introduction](../README.en.md) |
| Why measuring **local** models matters (code, RAG, translation, sensitive documents, medical information) and what it covers today | [README, "What it is for"](../README.en.md#what-it-is-for) |
| A real example result | [`superpowers` against `bare`](resultados/superpowers-contra-bare/README.en.md) · [qwen4 on `bare`](resultados/qwen4-bare/README.en.md) |

## 2. Rationale (design, method and limits)

| If you want to know… | Read |
|---|---|
| Why it measures this way: design, hypotheses, decisions (in Spanish) | [Original design](superpowers/specs/2026-11-27-pi-here-bench-design.md) and the other designs in [`superpowers/specs/`](superpowers/specs/) |
| What is tested, what is not and what was deferred | [Status of phases 0–2](estado-fases-0-2.en.md) |
| How the code-golf grader was calibrated | [Rhino calibration](calibracion-rhino.en.md) |
| What was checked end to end before measuring (in Spanish) | [Phase 0](fase0.md) |
| What is pending or was decided against (in Spanish) | [Technical debt](deuda-tecnica.md) |
| How to read the numbers without over-concluding | [README, "How to read the numbers"](../README.en.md#how-to-read-the-numbers) and [Known limitations](../README.en.md#known-limitations) |

## 3. How-to (installation and use)

| If you want to… | Read |
|---|---|
| Install and prepare the model, `pi` and the preset | [README, "Setting up"](../README.en.md#setting-up) |
| Go from zero to a comparison report, step by step | [Usage guide](guia-de-uso.en.md) |
| Launch, pause and resume series | [Usage guide, §3](guia-de-uso.en.md#3-launch-series) and [README](../README.en.md#pause) |
| Generate and read the HTML report | [Usage guide, §5 and §6](guia-de-uso.en.md#5-compare) |
| Fix a common error | [Usage guide, §7](guia-de-uso.en.md#7-common-problems) |
| Publish results without private data | [README, "Publish"](../README.en.md#publish) |

## 4. Reference

| What | Where |
|---|---|
| Command-line commands | `node bin/pi-here-bench.mjs` with no arguments, and the [Usage guide](guia-de-uso.en.md) |
| Experiment format (`fixed`, `variable`, `values`) | [Usage guide, §3b](guia-de-uso.en.md#3b-by-hand) |
| Implementation plans (in Spanish) | [`superpowers/plans/`](superpowers/plans/) |
