# Rendimiento de qwen4 en `bare`

Fecha: 2026-12-04. Tamaño: cambio pequeño. Estado: pendiente de aprobación.

## Para qué

Ver el rendimiento (sobre todo velocidad, y también aciertos) de `qwen4:35b-a3b-nvfp4` (MLX) en trabajo real de agente con `pi` sin añadidos.

## Objetivos y no objetivos

- Objetivo: 30 corridas `bare` (10 problemas × 3 repeticiones), por etapas, con las tablas del banco y los tokens por segundo.
- No: probar `superpowers`, comparar niveles de razonamiento ni correr de nuevo qwen3.8.
- Fracaso: presentar la comparación con 3.8 como limpia. Cambian modelo, formato, cuantización y Ollama (0.40.19 a 0.40.21); es orientativa.

## Enfoques

- **A (elegido):** qwen4 `bare` en los mismos problemas, junto a los datos `bare` de 3.8. Una noche aproximadamente.
- B: solo velocidad con peticiones directas a Ollama. Minutos, sin aciertos.
- C: qwen4 y `qwen3.8:27b-mlx` en las mismas condiciones. Comparación válida, el doble de tiempo o más.

## Diseño

1. **Modelo:** variante `qwen4-bench:35b-a3b-nvfp4` (`FROM qwen4:35b-a3b-nvfp4`, `PARAMETER num_ctx 65536`). El resto de parámetros, los de fábrica (`temperature` 1, `top_p` 0.95, `top_k` 20), que difieren de los usados con 3.8.
2. **`pi`:** añadir la variante a `~/.pi/agent/models.json` (`reasoning: true`, `input: ["text"]`, `contextWindow: 65536`), sin tocar las demás entradas.
3. **Banco:** permitir un solo valor cuando la variable es `preset` (`src/experiment.mjs`), con su test, y comprobar que el informe funciona con un solo brazo.
4. **Experimento:** `experiments/qwen4-bare.json`: razonamiento `medium`, `autoReply` false, 1800 s, 3 repeticiones, `values: ["bare"]`. Y `experiments/humo-qwen4.json`: problema 02, 1 repetición, 600 s.
5. **Humo antes de la serie:** confirma que el contexto efectivo es 65536 y que el banco encuentra el proceso del motor MLX. El banco solo se ha corrido con GGUF; si no lo encuentra, se detiene y habrá que adaptar `src/preflight.mjs`.
6. **Velocidad:** del CSV, tokens de salida entre tiempo del modelo (incluye leer el prompt). Se compara con la misma cuenta sobre el `bare` de 3.8.

## Restricciones

- El sandbox no cambia (`/tmp` sigue negado, DT-2), para correr como 3.8.
- Durante la serie no se actualiza nada ni se cambia código, modelo o experimento.
- Qué hace `medium` en cada modelo sigue sin verificar (DT-1).

## A criterio de quien lo implemente

Nombres de los tests y forma del resumen final.
