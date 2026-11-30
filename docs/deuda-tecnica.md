# Deuda técnica

## DT-1: probar qué hace cada nivel de razonamiento (esfuerzo)

- **Apuntado:** 2026-11-27. **Estado:** pendiente.
- **Lo ya sabido (del código de `pi`):** los modelos declaran `false`, `low`, `medium` y `xhigh`, pero sin `thinkingLevelMap` en `models.json` `pi` ofrece solo `off`, `minimal`, `low`, `medium` y `high`. Pedir `xhigh` o `max` se rebaja a `high`.
- **Qué falta saber:** qué recibe Ollama con `off`, `low`, `medium` y `xhigh`; si con `thinkingLevelMap: {"xhigh": "xhigh"}` `pi` envía `xhigh` y el punto de entrada compatible con OpenAI de Ollama lo acepta; y si `xhigh` se comporta distinto de `medium`.
- **Decisión del usuario:** si `xhigh` existe, debe incluirse en el benchmark.
- **Por qué importa:** si dos niveles son en realidad el mismo, un experimento con el esfuerzo como variable compararía algo consigo mismo.
- **Cómo probarlo:** mismo prompt corto en cada nivel, varias veces; comparar lo que `pi` envía, el texto de razonamiento y los tokens de salida. En la sesión 22 `usage.reasoning` aparece en 0 pese a haber razonado, así que ese campo no sirve solo.
- **Visto el 2026-11-30:** los modelos no declaran los mismos niveles (`ollama show`): el Qwen en MLX declara `false`, `low`, `medium` y `xhigh`; Gemma 4 solo `false` y `true`, así que con ella `low` y `medium` podrían ser lo mismo; Ministral 3 no razona.
- **Necesita:** la GPU libre.
- **Bloquea:** experimentos con `variable: thinking` y cualquier uso de `xhigh`. No afecta a comparar presets con esfuerzo fijo `medium`. Verificar también el modelo `qwen3.8:27b-q4_k_m`.

## DT-2: el sandbox niega `/tmp`

- **Apuntado:** 2026-11-30. **Estado:** pendiente.
- **Qué pasa:** el modelo escribe en `/tmp` o abrevia `/private/tmp/…` como `/tmp/…` y recibe «Operation not permitted». En `superpowers-contra-bare` hubo algún permiso denegado en 20 de 30 corridas de cada brazo (no todos por `/tmp`).
- **Por qué importa:** gasta turnos y tokens que en el uso normal no se gastarían.
- **Cuidado:** cambiar el sandbox cambia la huella; hacerlo entre experimentos.
- **Prioridad:** antes del próximo experimento.

## DT-3: el tope de salida no se respeta

- **Apuntado:** 2026-11-30. **Estado:** pendiente.
- **Qué pasa:** `pi` pide 16384 tokens como máximo y hubo respuestas de hasta 28976.
- **Qué falta:** corregir el texto «sin confirmar» del informe (`src/report.mjs`) y del README, y decidir si el intermediario debe imponer el tope.

## DT-4: no hay límite de tiempo por comando

- **Apuntado:** 2026-11-30. **Estado:** por decidir.
- **Qué pasa:** una prueba escrita por el modelo puede consumir casi todo el tiempo de la corrida (4 corridas por brazo con más de 10 minutos en herramientas).
- **Duda:** es conducta real de `pi`; limitarla cambiaría lo que se mide.
