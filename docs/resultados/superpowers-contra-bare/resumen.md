# superpowers-contra-bare

Corridas hechas/total: 60/60.

Resumen descriptivo, con 30 corridas por brazo de los bloques (tarea y repetición) que tienen todos los brazos. No compara los brazos ni elige entre ellos.

## Por brazo

|  | bare | superpowers |
|---|---|---|
| Corridas hechas | 30 | 30 |
| Corridas en el resumen | 30 | 30 |
| Pasan | 63 % (19 de 30) | 67 % (20 de 30) |
| Cortadas por el límite de tiempo | 7 | 12 |
| Mediana hasta pasar (s) | 489.2 | 750.3 |
| Mediana de tokens de salida | 6085 (23 de 30) | 9672.5 (18 de 30) |
| Mediana de bytes (tareas que pasó cada brazo) | 257 | 207 |
| Puntaje medio | 0.101 | 0.1 |
| Diálogos | 0 | 0 |
| Respuestas automáticas | 0 | 0 |

- «pasa»: alguna copia guardada pasó dentro del límite de tiempo, con todos los tests; si además pasa el archivo final está en la columna `final_pass` del CSV.
- Mediana hasta pasar: las corridas que no pasan cuentan como el límite (1800 s). Si solo pasa el archivo final, cuenta la duración entera de la corrida.
- Puntaje: (mejor tamaño publicado / bytes)², y 0 para las que no pasan. Es aproximado respecto de la tabla pública: el envoltorio del juez original no está publicado.
- Mediana de bytes: solo las corridas que pasan, así que cada brazo la calcula sobre las tareas que él pasó; los brazos no se pueden comparar en ella salvo que hayan pasado las mismas.
- Mediana de tokens de salida: sin las corridas `sin_tiempo` ni `error_modelo` (entre paréntesis, cuántas cuentan), que registran 0 tokens para la respuesta que falló, y no se mezclan.

## Por corrida

| Tarea | Rep | Brazo | En el resumen | Fin | Entrega | Hasta pasar (s) | Bytes | Puntaje | Duración (s) | Calificación lenta (> 20 s) | Tokens de salida | Diálogos | Respuestas automáticas | Errores de extensión | Intento |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 02 | 1 | bare | sí | terminó | pasa | 171.4 | 127 | 0.304 | 207.5 | no | 3729 | 0 | 0 | 0 | 1 |
| 02 | 1 | superpowers | sí | terminó | pasa | 187.5 | 141 | 0.246 | 398.8 | no | 6985 | 0 | 0 | 0 | 1 |
| 05 | 1 | superpowers | sí | terminó | pasa | 312.7 | 165 | 0.18 | 602.4 | no | 10591 | 0 | 0 | 0 | 1 |
| 05 | 1 | bare | sí | terminó | no_pasa | — | — | 0 | 57.6 | no | 1021 | 0 | 0 | 0 | 1 |
| 10 | 1 | bare | sí | terminó | pasa | 103.1 | 142 | 0.229 | 155.3 | no | 2878 | 0 | 0 | 0 | 1 |
| 10 | 1 | superpowers | sí | terminó | pasa | 156.2 | 143 | 0.226 | 315.2 | no | 5168 | 0 | 0 | 0 | 1 |
| 20 | 1 | superpowers | sí | terminó | pasa | 1423.8 | 362 | 0.055 | 1689.9 | no | 27177 | 0 | 0 | 0 | 1 |
| 20 | 1 | bare | sí | terminó | no_pasa | — | — | 0 | 1271.8 | no | 20962 | 0 | 0 | 0 | 1 |
| 22 | 1 | bare | sí | terminó | no_pasa | — | — | 0 | 1354.2 | no | 24231 | 0 | 0 | 0 | 1 |
| 22 | 1 | superpowers | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 28310 | 0 | 0 | 0 | 1 |
| 25 | 1 | superpowers | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 9106 | 0 | 0 | 0 | 1 |
| 25 | 1 | bare | sí | terminó | pasa | 629.5 | 238 | 0.097 | 1438.1 | no | 23455 | 0 | 0 | 0 | 1 |
| 27 | 1 | bare | sí | terminó | no_pasa | — | — | 0 | 212.3 | sí | 3569 | 0 | 0 | 0 | 1 |
| 27 | 1 | superpowers | sí | terminó | pasa | 853.6 | 334 | 0.056 | 931.3 | no | 16194 | 0 | 0 | 0 | 1 |
| 28 | 1 | superpowers | sí | sin_tiempo | pasa | 290.4 | 395 | 0.094 | 1800 | no | 5568 | 0 | 0 | 0 | 1 |
| 28 | 1 | bare | sí | sin_tiempo | pasa | 235.8 | 334 | 0.131 | 1800 | no | 4517 | 0 | 0 | 0 | 1 |
| 29 | 1 | bare | sí | terminó | no_pasa | — | — | 0 | 377.2 | no | 6437 | 0 | 0 | 0 | 1 |
| 29 | 1 | superpowers | sí | terminó | no_pasa | — | — | 0 | 179.7 | no | 3106 | 0 | 0 | 0 | 1 |
| 31 | 1 | superpowers | sí | terminó | pasa | 361.1 | 206 | 0.122 | 541.6 | no | 9145 | 0 | 0 | 0 | 1 |
| 31 | 1 | bare | sí | terminó | pasa | 182.7 | 290 | 0.062 | 202.8 | no | 3706 | 0 | 0 | 0 | 1 |
| 02 | 2 | superpowers | sí | terminó | pasa | 288.1 | 146 | 0.23 | 319.2 | no | 5565 | 0 | 0 | 0 | 1 |
| 02 | 2 | bare | sí | terminó | pasa | 202.2 | 178 | 0.155 | 227.7 | no | 4045 | 0 | 0 | 0 | 1 |
| 05 | 2 | bare | sí | sin_tiempo | pasa | 640.4 | 120 | 0.34 | 1800 | no | 12986 | 0 | 0 | 0 | 1 |
| 05 | 2 | superpowers | sí | terminó | pasa | 638.3 | 129 | 0.294 | 883 | no | 14781 | 0 | 0 | 0 | 1 |
| 10 | 2 | superpowers | sí | terminó | pasa | 212.3 | 131 | 0.269 | 298.6 | no | 5153 | 0 | 0 | 0 | 1 |
| 10 | 2 | bare | sí | terminó | pasa | 326.9 | 175 | 0.151 | 832.5 | no | 14883 | 0 | 0 | 0 | 1 |
| 20 | 2 | bare | sí | terminó | pasa | 249.5 | 495 | 0.029 | 306.5 | no | 5220 | 0 | 0 | 0 | 1 |
| 20 | 2 | superpowers | sí | terminó | pasa | 156.1 | 518 | 0.027 | 278.8 | no | 4947 | 0 | 0 | 0 | 1 |
| 22 | 2 | superpowers | sí | sin_tiempo | sin_archivo | — | — | 0 | 1800 | no | 0 | 0 | 0 | 0 | 1 |
| 22 | 2 | bare | sí | terminó | no_pasa | — | — | 0 | 687.1 | no | 12327 | 0 | 0 | 0 | 1 |
| 25 | 2 | bare | sí | sin_tiempo | pasa | 607 | 615 | 0.014 | 1800 | no | 12931 | 0 | 0 | 0 | 1 |
| 25 | 2 | superpowers | sí | sin_tiempo | sin_archivo | — | — | 0 | 1800 | no | 28976 | 0 | 0 | 0 | 1 |
| 27 | 2 | superpowers | sí | sin_tiempo | pasa | 1687.5 | 208 | 0.144 | 1800 | no | 28393 | 0 | 0 | 0 | 1 |
| 27 | 2 | bare | sí | terminó | no_pasa | — | — | 0 | 643.9 | no | 11318 | 0 | 0 | 0 | 1 |
| 28 | 2 | bare | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | sí | 3667 | 0 | 0 | 0 | 1 |
| 28 | 2 | superpowers | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | sí | 6504 | 0 | 0 | 0 | 1 |
| 29 | 2 | superpowers | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 28650 | 0 | 0 | 0 | 1 |
| 29 | 2 | bare | sí | terminó | pasa | 33.7 | 324 | 0.107 | 254.1 | no | 4472 | 0 | 0 | 0 | 1 |
| 31 | 2 | bare | sí | terminó | pasa | 202.5 | 257 | 0.078 | 293.6 | no | 5181 | 0 | 0 | 0 | 1 |
| 31 | 2 | superpowers | sí | terminó | pasa | 669.9 | 228 | 0.1 | 767.6 | no | 10200 | 0 | 0 | 0 | 1 |
| 02 | 3 | bare | sí | terminó | pasa | 86.7 | 143 | 0.24 | 119.7 | no | 2060 | 0 | 0 | 0 | 1 |
| 02 | 3 | superpowers | sí | terminó | pasa | 261.7 | 175 | 0.16 | 375.5 | no | 6443 | 0 | 0 | 0 | 1 |
| 05 | 3 | superpowers | sí | sin_tiempo | sin_archivo | — | — | 0 | 1800 | no | 0 | 0 | 0 | 0 | 1 |
| 05 | 3 | bare | sí | terminó | pasa | 246.9 | 128 | 0.299 | 332.3 | no | 6085 | 0 | 0 | 0 | 1 |
| 10 | 3 | bare | sí | terminó | pasa | 467.2 | 104 | 0.428 | 558.7 | no | 10240 | 0 | 0 | 0 | 1 |
| 10 | 3 | superpowers | sí | terminó | pasa | 757 | 112 | 0.369 | 769.3 | no | 13893 | 0 | 0 | 0 | 1 |
| 20 | 3 | superpowers | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | sí | 3444 | 0 | 0 | 0 | 1 |
| 20 | 3 | bare | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 22614 | 0 | 0 | 0 | 1 |
| 22 | 3 | bare | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 28142 | 0 | 0 | 0 | 1 |
| 22 | 3 | superpowers | sí | sin_tiempo | no_pasa | — | — | 0 | 1800 | no | 28168 | 0 | 0 | 0 | 1 |
| 25 | 3 | superpowers | sí | sin_tiempo | pasa | 743.5 | 785 | 0.009 | 1800 | no | 15381 | 0 | 0 | 0 | 1 |
| 25 | 3 | bare | sí | sin_tiempo | sin_archivo | — | — | 0 | 1800 | no | 31095 | 0 | 0 | 0 | 1 |
| 27 | 3 | bare | sí | terminó | pasa | 475.8 | 291 | 0.074 | 527.7 | no | 9660 | 0 | 0 | 0 | 1 |
| 27 | 3 | superpowers | sí | terminó | pasa | 1652.5 | 417 | 0.036 | 1763.4 | no | 28862 | 0 | 0 | 0 | 1 |
| 28 | 3 | superpowers | sí | terminó | pasa | 597.9 | 339 | 0.127 | 867.8 | no | 14835 | 0 | 0 | 0 | 1 |
| 28 | 3 | bare | sí | terminó | pasa | 122.8 | 324 | 0.139 | 247.4 | no | 4557 | 0 | 0 | 0 | 1 |
| 29 | 3 | bare | sí | terminó | pasa | 71 | 351 | 0.091 | 931.2 | no | 15552 | 0 | 0 | 0 | 1 |
| 29 | 3 | superpowers | sí | terminó | pasa | 428.2 | 328 | 0.104 | 752.4 | no | 12952 | 0 | 0 | 0 | 1 |
| 31 | 3 | superpowers | sí | terminó | pasa | 324.9 | 188 | 0.147 | 506.3 | no | 8957 | 0 | 0 | 0 | 1 |
| 31 | 3 | bare | sí | terminó | pasa | 502.6 | 274 | 0.069 | 602.2 | no | 10529 | 0 | 0 | 0 | 1 |

## Reproducibilidad

- Modelo: `ollama/qwen3.8-pi-adapted:q8_0`, digest `947288dddd3bdd547a16c77c47164fb3b3801adbb607ccbf35204685f4e2e197`
- Cuantización: `Q8_0`
- Parámetros del modelo: `num_ctx 65536`, `temperature 0.8`, `top_p 1`
- Contexto efectivo: `65536` tokens
- Tokens de salida pedidos por respuesta: `16384` (valor por defecto de pi). Ollama parece no respetarlo (sin confirmar).
- Razonamiento: `medium`
- Límite de tiempo por corrida: `1800` s; repeticiones: `3`
- pi: `1.7.0`
- Ollama: `0.40.19`
- Banco: código `c312dfb963ea3578c70d2479b43f08fb4721145a55660da7853f99e4122125bd`, commit del primer arranque `83844686e9dfe4e03485d111d2d140a74a81d851`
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

### Brazo `superpowers`

- Preset `superpowers`, razonamiento `medium`, respuesta automática `false`
- Extensiones declaradas: `@tsubus/pi-superpowers@7.0.2` (huella `95b10cb4ece7754410831c32bac9b469c5fbdf9eb71ff6ab62d7467434309f7c`)
- Skills declaradas: `using-superpowers` (huella `eae0596ecf8f72c67658ebb4e64085ee0513efe674d815f1ebc53a6d70b10382`), `brainstorming` (huella `7cf1b3deb35d971a4aa46edb8bbdbe673e48947953fb300de7689906fcf08ac2`), `writing-plans` (huella `d54176f36f9a3d9e7a6d24a4f139a935f49b3f3e9a8bb02be173df74995ac1c9`), `executing-plans` (huella `904eb5697f92b4e1e27d4daa13dbf83003468f5323de954101b3a9e71b254503`), `test-driven-development` (huella `22bbb45c34851a5f57765691d94c548219415a0362a4683dfaa8f02a97c8120f`), `systematic-debugging` (huella `7d8fb09ddbee1eda9c5a94afc9a8ea3db4b6522045df3fc9af4fd50b5662ed1a`), `verification-before-completion` (huella `172c739db92c5f1811444bbc56db340f4adf4c6aecb9a23e4ce587ce62f499af`)
- Skills cargadas: `using-superpowers`, `brainstorming`, `writing-plans`, `executing-plans`, `test-driven-development`, `systematic-debugging`, `verification-before-completion`
- Herramientas cargadas: `read`, `bash`, `edit`, `write`
