# Resultados: qwen4 en `bare`

**Español** · [English](README.en.md)

Corrido el 4 y 5 de diciembre de 2026. Experimento: [`experiments/qwen4-bare.json`](../../../experiments/qwen4-bare.json). 10 problemas de code golf en JavaScript × 3 repeticiones, razonamiento `medium`, límite de 30 minutos. `pi` 1.7.0, Ollama 0.40.21, Apple M1 Ultra de 64 GB.

La columna de 3.8 son las ejecuciones `bare` de [superpowers-contra-bare](../superpowers-contra-bare/README.md).

| 30 ejecuciones | qwen4 (`qwen4:35b-a3b-nvfp4`, MLX) | 3.8 (`qwen3.8-pi-adapted:q8_0`, GGUF) |
|---|---|---|
| Pasan todos los tests | 20 | 19 |
| Cortadas por el límite | 14 | 7 |
| Tiempo total | 9 h 43 min | 6 h 47 min |
| Modelo generando | 4,73 h | 5,15 h |
| Ejecutando comandos | 4,84 h | 1,64 h |
| Tokens de salida por segundo | 48,4 (16 ejecuciones) | 17,5 (23 ejecuciones) |
| Ejecuciones con más de 10 min en comandos | 13 | 4 |

- Aciertos emparejados: 9 solo qwen4, 8 solo 3.8. No se ve diferencia.
- En las 11 parejas en que ambos pasan, qwen4 llega antes en 7 (mediana 153 s frente a 202 s).
- Tokens por segundo: suma de tokens entre suma de tiempo del modelo, solo ejecuciones `terminó`; incluye la lectura del prompt.

## Salvedades

- La comparación es orientativa: cambian modelo, formato, cuantización, parámetros de muestreo (los de fábrica de qwen4) y Ollama (0.40.19 a 0.40.21).
- `pi` envía `reasoning_effort: medium`, pero no se pudo comprobar que qwen4 se comporte distinto según el nivel.
- No hay límite de tiempo por comando: las pruebas que escribe el modelo consumieron la mitad del tiempo.
- Cálculos hechos a mano, después de ver los datos.
- Revisión: sin `System.exit` ni marcas del grader en las soluciones; sin ejecuciones `error_modelo`.

Datos: [`resumen.md`](resumen.md), [`corridas.csv`](corridas.csv), [`manifest.json`](manifest.json).
