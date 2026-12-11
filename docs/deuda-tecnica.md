# Deuda técnica

## DT-1: probar qué hace cada nivel de razonamiento (esfuerzo)

- **Apuntado:** 2026-11-27. **Estado:** resuelto el 2026-12-11 (probado con tres modelos; las pruebas están más abajo).
- **Cómo se probó:** (A) `pi` contra un registrador local que reenvía a Ollama, con cada nivel y con y sin `thinkingLevelMap`; (B) llamadas directas a Ollama con cada valor de `reasoning_effort` (API compatible con OpenAI) y de `think` (API nativa), 3 repeticiones por valor, con una pregunta corta que obliga a razonar. Modelos: original Q8 y Q4_K_M (llama.cpp) y MLX nvfp4. Con 3 repeticiones solo se ven diferencias grandes.
- **Qué manda `pi`:** `reasoning_effort` igual al nivel (`minimal`, `low`, `medium`, `high`). Con `off` no manda nada. `xhigh` se rebaja a `high`, salvo que `models.json` tenga `thinkingLevelMap: {"xhigh": "xhigh"}`.
- **`off` no apaga el razonamiento con Ollama.** Si `pi` no manda nada, Ollama razona por defecto (unos 1000 tokens en la prueba). Para apagarlo hace falta `thinkingLevelMap: {"off": "none"}`: con él `pi` manda `none` y el razonamiento baja a 0 caracteres (en los tres modelos; `think: false` en la API nativa hace lo mismo).
- **`low`, `medium` y el valor por defecto no se distinguen.** Las medianas de tokens de salida se solapan por completo y no crecen con el nivel (por ejemplo, original Q8: ausente 661, `low` 1032, `medium` 1176; MLX: `low` 1135, `medium` 979, `high` 1592). Solo `none` se separa de los demás. Con 3 repeticiones no se descarta una diferencia pequeña.
- **En GGUF (llama.cpp) `high` y `xhigh` fallan.** La plantilla del modelo solo acepta `xhigh`, `medium` y `low` (más `none`), y Ollama traduce el `xhigh` de la API compatible con OpenAI a `max`, que la plantilla rechaza: la petición devuelve error. En MLX los cinco valores se aceptan, sin diferencia visible.
- **Consecuencias para el banco:** (1) los experimentos con `thinking` fijo en `medium` (todos los de «resuelve») comparan lo mismo que el valor por defecto, y es coherente entre modelos; (2) `variable: thinking` entre `low` y `medium` mediría casi nada; (3) `thinking: off` en un experimento no desactiva el razonamiento si `models.json` no tiene el mapa `off → none`; (4) `high` o `xhigh` solo son utilizables en MLX.
- **Cuando se quiera dejar el banco a prueba de esto:** hacer que el banco añada `off: none` al mapa de la ejecución (junto al `xhigh` que ya añade) y que rechace `high`/`xhigh` con un modelo cuya plantilla no los acepta. No se ha hecho: cambia `src`, que el manifiesto hashea.

## DT-2: el sandbox niega `/tmp`

- **Apuntado:** 2026-11-30. **Estado:** resuelto el 2026-12-08, sin cambiar el sandbox.
- **Qué pasa:** el modelo escribe en `/tmp` o abrevia `/private/tmp/…` como `/tmp/…` y recibe «Operation not permitted». Hubo denegaciones en 29 de 60 sesiones de `superpowers-contra-bare` y en 12 de 30 de `resuelve-qwen4`; casi todas, escrituras literales a `/tmp/<archivo>`.
- **Por qué no se abre `/tmp`:** es una carpeta compartida entre ejecuciones; un archivo de una ejecución podría contaminar la siguiente.
- **Qué se hizo:** variante de prompt `solve-tmp` (en `codegolf-js` y `polyglot-js`): `solve` más una línea que manda los temporales a `$TMPDIR`. No toca las series existentes y `compare` las separa en grupos distintos. El sandbox no cambió, así que su hash tampoco.
- **Medido el 2026-12-11** (MLX, tareas 01 a 16 de `codegolf-js`, una repetición, misma configuración salvo el enunciado): con `solve`, 10 de 16 sesiones tuvieron denegaciones (18 en total); con `solve-tmp`, 0 de 16. Pasaron 15 y 16 de 16, y el tiempo total fue de 25 y 18 min (una repetición: el tiempo es indicativo). En las cuatro series de Qwen3.8 con `solve` hubo denegaciones en 9 de 31 sesiones (adaptado) y entre 18 y 20 de 31 (los otros tres).
- **Cómo afecta a lo medido:** en las tareas donde ni el adaptado ni el original tuvieron denegaciones, el adaptado sigue siendo unas 2,2 veces más rápido (8 de 10 tareas) y MLX unas 2,6 veces (6 de 6): las denegaciones no explican la diferencia de tiempo.
- **Qué falta:** repetir una serie completa con `solve-tmp`; las series publicadas usan `solve`.

## DT-3: el tope de salida no se respeta

- **Apuntado:** 2026-11-30. **Estado:** resuelto el 2026-12-08 (documentado; el banco no lo impone).
- **Qué pasa:** `pi` envía `max_completion_tokens: 16384`. De 4119 respuestas guardadas, 22 lo superaron, hasta 68650 tokens, con cuatro modelos y siete series distintos. Queda confirmado que Ollama no lo respeta.
- **Qué se hizo:** corregidos el texto del informe publicado y los README (ya no dice «sin confirmar»).
- **Decisión:** el proxy no impone el tope. Cortaría respuestas a mitad del razonamiento y cambiaría lo que se mide. Si se quisiera, habría que añadir `max_tokens` (Ollama lo honra, sin comprobar aquí) y tratarlo como un ajuste fijo del experimento.

## DT-4: no hay límite de tiempo por comando

- **Apuntado:** 2026-11-30. **Estado:** resuelto (commit `132058e`).
- **Qué se hizo:** `fixed.commandTimeoutSec` carga una extensión de `pi` que limita cada comando `bash`. Es opcional, queda en el manifiesto y `compare` avisa si difiere entre series. Las series sin ese campo conservan la conducta original de `pi`.

## DT-5: lo que los sets propios no cubren todavía

- **Apuntado:** 2026-12-08. **Estado:** pendiente.
- **Qué falta:** un modelo que juzgue respuestas libres (con su propio sesgo y coste, por eso se dejó fuera), criterios en Python, tareas de varios turnos, importar conjuntos públicos de datos y un editor gráfico.
- **Por qué importa:** con reglas y scripts de Node se comprueba bien lo que tiene una respuesta cerrada (extracción, opción múltiple, números, formato). Una traducción o un resumen solo se comprueban de forma aproximada, con palabras clave.
- **Qué hay:** [Diseña tu propio set](disena-tu-set.md).
