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

- **Apuntado:** 2026-11-30. **Estado:** resuelto el 2026-12-08, sin cambiar el sandbox.
- **Qué pasa:** el modelo escribe en `/tmp` o abrevia `/private/tmp/…` como `/tmp/…` y recibe «Operation not permitted». Hubo denegaciones en 29 de 60 sesiones de `superpowers-contra-bare` y en 12 de 30 de `resuelve-qwen4`; casi todas, escrituras literales a `/tmp/<archivo>`.
- **Por qué no se abre `/tmp`:** es una carpeta compartida entre corridas; un archivo de una corrida podría contaminar la siguiente.
- **Qué se hizo:** variante de enunciado `solve-tmp` (en `codegolf-js` y `polyglot-js`): `solve` más una línea que manda los temporales a `$TMPDIR`. No toca las series existentes y `compare` las separa en grupos distintos. El sandbox no cambió, así que su huella tampoco.
- **Qué falta:** ninguna serie ha usado aún `solve-tmp`; no se ha medido cuántas denegaciones evita.

## DT-3: el tope de salida no se respeta

- **Apuntado:** 2026-11-30. **Estado:** resuelto el 2026-12-08 (documentado; el banco no lo impone).
- **Qué pasa:** `pi` envía `max_completion_tokens: 16384`. De 4119 respuestas guardadas, 22 lo superaron, hasta 68650 tokens, con cuatro modelos y siete series distintos. Queda confirmado que Ollama no lo respeta.
- **Qué se hizo:** corregidos el texto del informe publicado y los README (ya no dice «sin confirmar»).
- **Decisión:** el intermediario no impone el tope. Cortaría respuestas a mitad del razonamiento y cambiaría lo que se mide. Si se quisiera, habría que añadir `max_tokens` (Ollama lo honra, sin comprobar aquí) y tratarlo como un ajuste fijo del experimento.

## DT-4: no hay límite de tiempo por comando

- **Apuntado:** 2026-11-30. **Estado:** resuelto (commit `132058e`).
- **Qué se hizo:** `fixed.commandTimeoutSec` carga una extensión de `pi` que limita cada comando `bash`. Es opcional, queda en el manifiesto y `compare` avisa si difiere entre series. Las series sin ese campo conservan la conducta original de `pi`.
