# "Resuelve" en tres modelos: plan

**Spec:** `docs/superpowers/specs/2026-12-05-resuelve-tres-modelos-design.md`. Ejecución nativa, rama `resuelve`. Aprobado y pedido sin revisión intermedia del plan ("aprobado, córrelo").

1. `parseExperiment`: `fixed.prompt` (`golf`|`solve`) y `fixed.commandTimeoutSec` (entero positivo), opcionales. `buildPrompt(task, variant = 'golf')`. `resolveArms` copia ambos al brazo; manifiesto `prompt.variant` solo si se pide. Tests primero.
2. `prepareRun`: usa `arm.prompt`; con `arm.commandTimeoutSec` escribe en `agentDir` una extensión (`src/command-limit.mjs`: `commandLimitSource(sec)`) y la pasa con `-e`. Manejador `tool_call` de `bash`: `input.timeout = min(pedido, límite)`. Tests primero.
3. Variante `qwen38-bench:27b-mlx` (`num_ctx` 65536), entrada en `models.json`, experimentos `resuelve-*` y humos.
4. Humos reales (incluido un corte por límite corto), revisión final, y lanzar las tres series.

**Review Focus:** el límite no llega a aplicarse en `pi` real; la extensión no se puede leer dentro del sandbox; experimentos antiguos cambian de enunciado; el modelo pide `timeout` 0 o no numérico; el contexto de la variante MLX no es 65536.
