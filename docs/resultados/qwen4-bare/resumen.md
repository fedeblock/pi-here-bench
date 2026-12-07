# qwen4-bare

Corridas hechas/total: 30/30.

Resumen descriptivo, con 30 corridas por brazo de los bloques (tarea y repetición) que tienen todos los brazos. No compara los brazos ni elige entre ellos.

## Por brazo

|  | bare |
|---|---|
| Corridas hechas | 30 |
| Corridas en el resumen | 30 |
| Pasan | 67 % (20 de 30) |
| Cortadas por el límite de tiempo | 14 |
| Mediana hasta pasar (s) | 393.1 |
| Mediana de tokens de salida | 19543.5 (16 de 30) |
| Mediana de bytes (tareas que pasó cada brazo) | 254.5 |
| Puntaje medio | 0.121 |
| Diálogos | 0 |
| Respuestas automáticas | 0 |

- «pasa»: alguna copia guardada pasó dentro del límite de tiempo, con todos los tests; si además pasa el archivo final está en la columna `final_pass` del CSV.
- Mediana hasta pasar: las corridas que no pasan cuentan como el límite (1800 s). Si solo pasa el archivo final, cuenta la duración entera de la corrida.
- Puntaje: (mejor tamaño publicado / bytes)², y 0 para las que no pasan. Es aproximado respecto de la tabla pública: el envoltorio del juez original no está publicado.
- Mediana de bytes: solo las corridas que pasan, así que cada brazo la calcula sobre las tareas que él pasó; los brazos no se pueden comparar en ella salvo que hayan pasado las mismas.
- Mediana de tokens de salida: sin las corridas `sin_tiempo` ni `error_modelo` (entre paréntesis, cuántas cuentan), que registran 0 tokens para la respuesta que falló, y no se mezclan.

## Por corrida

| Tarea | Rep | Brazo | En el resumen | Fin | Entrega | Hasta pasar (s) | Bytes | Puntaje | Duración (s) | Calificación lenta (> 20 s) | Tokens de salida | Diálogos | Respuestas automáticas | Errores de extensión | Intento |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 02 | 1 | bare | sí | terminó | pasa | 94.6 | 120 | 0.34 | 99.3 | no | 4367 | 0 | 0 | 0 | 1 |
| 05 | 1 | bare | sí | sin_tiempo | pasa | 928.3 | 108 | 0.42 | 1800 | no | 45309 | 0 | 0 | 0 | 1 |
| 10 | 1 | bare | sí | sin_tiempo | sin_archivo | — | — | 0 | 1800 | no | 16526 | 0 | 0 | 0 | 1 |
| 20 | 1 | bare | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 35991 | 0 | 0 | 0 | 1 |
| 22 | 1 | bare | sí | terminó | pasa | 360.6 | 180 | 0.284 | 1658 | no | 73590 | 0 | 0 | 0 | 1 |
| 25 | 1 | bare | sí | sin_tiempo | sin_archivo | — | — | 0 | 1800 | no | 12672 | 0 | 0 | 0 | 1 |
| 27 | 1 | bare | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 71083 | 0 | 0 | 0 | 1 |
| 28 | 1 | bare | sí | terminó | pasa | 113.3 | 281 | 0.185 | 333.5 | no | 16249 | 0 | 0 | 0 | 1 |
| 29 | 1 | bare | sí | terminó | pasa | 234.7 | 252 | 0.177 | 1294.6 | no | 54036 | 0 | 0 | 0 | 1 |
| 31 | 1 | bare | sí | terminó | pasa | 77.2 | 181 | 0.158 | 98.8 | no | 4461 | 0 | 0 | 0 | 1 |
| 02 | 2 | bare | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 11192 | 0 | 0 | 0 | 1 |
| 05 | 2 | bare | sí | sin_tiempo | pasa | 363.7 | 296 | 0.056 | 1800 | no | 38789 | 0 | 0 | 0 | 1 |
| 10 | 2 | bare | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | sí | 12945 | 0 | 0 | 0 | 1 |
| 20 | 2 | bare | sí | sin_tiempo | pasa | 241.9 | 188 | 0.204 | 1800 | no | 52458 | 0 | 0 | 0 | 1 |
| 22 | 2 | bare | sí | terminó | pasa | 177.4 | 257 | 0.14 | 838.1 | no | 40969 | 0 | 0 | 0 | 1 |
| 25 | 2 | bare | sí | sin_tiempo | sin_archivo | — | — | 0 | 1800 | no | 13894 | 0 | 0 | 0 | 1 |
| 27 | 2 | bare | sí | terminó | pasa | 347.9 | 317 | 0.062 | 375.3 | no | 17210 | 0 | 0 | 0 | 1 |
| 28 | 2 | bare | sí | sin_tiempo | pasa | 322.2 | 347 | 0.122 | 1800 | no | 7254 | 0 | 0 | 0 | 1 |
| 29 | 2 | bare | sí | terminó | pasa | 45.4 | 302 | 0.123 | 215.2 | no | 10122 | 0 | 0 | 0 | 1 |
| 31 | 2 | bare | sí | terminó | pasa | 152.6 | 185 | 0.151 | 190.6 | no | 9349 | 0 | 0 | 0 | 1 |
| 02 | 3 | bare | sí | terminó | pasa | 1295.7 | 116 | 0.364 | 1315.7 | no | 59640 | 0 | 0 | 0 | 1 |
| 05 | 3 | bare | sí | terminó | pasa | 422.5 | 137 | 0.261 | 453.5 | no | 21877 | 0 | 0 | 0 | 1 |
| 10 | 3 | bare | sí | terminó | pasa | 547.6 | 131 | 0.269 | 646.8 | no | 23354 | 0 | 0 | 0 | 1 |
| 20 | 3 | bare | sí | terminó | pasa | 178.2 | 401 | 0.045 | 1309.1 | sí | 42621 | 0 | 0 | 0 | 1 |
| 22 | 3 | bare | sí | sin_tiempo | pasa | 138.1 | 278 | 0.119 | 1800 | no | 28678 | 0 | 0 | 0 | 1 |
| 25 | 3 | bare | sí | sin_tiempo | pasa | 515.6 | 597 | 0.015 | 1800 | no | 24947 | 0 | 0 | 0 | 1 |
| 27 | 3 | bare | sí | terminó | no_pasa | — | — | 0 | 541.8 | sí | 25213 | 0 | 0 | 0 | 1 |
| 28 | 3 | bare | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 3350 | 0 | 0 | 0 | 1 |
| 29 | 3 | bare | sí | terminó | pasa | 54.2 | 308 | 0.118 | 305 | no | 14211 | 0 | 0 | 0 | 1 |
| 31 | 3 | bare | sí | terminó | no_pasa | — | — | 0 | 126.4 | no | 5800 | 0 | 0 | 0 | 1 |

## Reproducibilidad

- Modelo: `ollama/qwen4-bench:35b-a3b-nvfp4`, digest `9e39e8371f2b6d626818eb47865cfc5a0a948d91e0f40e7ffee32535d285be37`
- Cuantización: `nvfp4`
- Parámetros del modelo: `min_p 0`, `num_ctx 65536`, `presence_penalty 0`, `repeat_penalty 1`, `temperature 1`, `top_k 20`, `top_p 0.95`
- Contexto efectivo: `65536` tokens
- Tokens de salida pedidos por respuesta: `16384` (valor por defecto de pi). Ollama parece no respetarlo (sin confirmar).
- Razonamiento: `medium`
- Límite de tiempo por corrida: `1800` s; repeticiones: `3`
- pi: `1.7.0`
- Ollama: `0.40.21`
- Banco: código `a9c8c9216da1f79875de87c7aefa7602cf32a36a1ae98252dade8d1315b4aa73`, commit del primer arranque `d2ff9738ee0b3ff10bbac2f247670693df2c335c`
- Suite: `codegolf-js`, huella `8c9a80b413d26e91698610af1cc78a517260a64c464fb8c18f141a5f9a9e86dc`, tareas `02`, `05`, `10`, `20`, `22`, `25`, `27`, `28`, `29`, `31`
- Prompt: versión `1`
- Calificador: arnés `6047b25be3e797434bc030c61b2eceebc2b92ecbfd2f44a78f151f1a13aa3041`, `java version "1.8.0_471"`; Rhino 1.7R4 `eb4cbd05a48ee4448825da229e94115e68adc6c5638d29022914e1178c60a6c4`, Rhino 1.7.7 `73b8d6bbbd1a6a3a87ea0eea301996deac83f8d40b404518a10afd4d320b5b31`. Límite local de 150 s por ejecución, no los 20 s del juez.
- Equipo: `Apple M1 Ultra`, 64 GiB, macOS `26.6.2 (25G83)`

### Brazo `bare`

- Preset `bare`, razonamiento `medium`, respuesta automática `false`
- Extensiones declaradas: ninguna
- Skills declaradas: ninguna
- Skills cargadas: ninguna
- Herramientas cargadas: `read`, `bash`, `edit`, `write`
