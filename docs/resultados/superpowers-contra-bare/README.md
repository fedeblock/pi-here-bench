# Resultados: `superpowers` contra `bare`

**Español** · [English](README.en.md)

Corrido el 28 y 29 de noviembre de 2026. Experimento: [`experiments/superpowers-contra-bare.json`](../../../experiments/superpowers-contra-bare.json). Código: etiqueta `superpowers-contra-bare-v1`.

## Pregunta

Con el mismo modelo local y el mismo prompt, ¿ayuda cargar `superpowers` en `pi` a resolver problemas de code golf en JavaScript?

## Respuesta corta

En esta prueba, no. Los dos ramas resolvieron prácticamente lo mismo y `superpowers` tardó más.

## Condiciones

| | |
|---|---|
| Modelo | `qwen3.8-pi-adapted:q8_0` (digest `947288dd…`), `num_ctx` 65536, `temperature` 0.8, `top_p` 1 |
| Razonamiento | `medium` |
| Agente y servidor | `pi` 1.7.0, Ollama 0.40.19 |
| Equipo | Apple M1 Ultra, 64 GB, macOS 26.6.2 |
| Tareas | 10 problemas de [go-codegolf-benchmark](https://bjin.github.io/go-codegolf-benchmark/): 02, 05, 10, 20, 22, 25, 27, 28, 29 y 31 |
| Ejecuciones | 3 repeticiones × 2 ramas × 10 problemas = 60, una a la vez |
| Límite | 30 minutos por ejecución |
| Aislamiento | `sandbox-exec`, sin internet |
| Grader | Rhino 1.7R4 (01–19) y 1.7.7 (20–32), Java 1.8 |
| Herramientas | `read`, `bash`, `edit`, `write` en ambas ramas |

La rama `superpowers` añade la extensión `@tsubus/pi-superpowers@7.0.2` con siete skills: `using-superpowers`, `brainstorming`, `writing-plans`, `executing-plans`, `test-driven-development`, `systematic-debugging` y `verification-before-completion`. Es una selección propia, no el paquete entero. `bare` no añade nada.

## Resultados

| Con 30 ejecuciones por rama | `bare` | `superpowers` |
|---|---|---|
| Pasan todos los tests | 19 (63 %) | 20 (67 %) |
| Cortadas por el límite | 7 | 12 |
| Sin ningún archivo | 1 | 3 |
| Tiempo total | 6 h 47 min | 9 h 24 min |
| Tiempo del modelo generando | 5,15 h | 7,75 h |
| Tiempo de herramientas | 1,64 h | 1,65 h |
| Puntaje medio | 0,101 | 0,100 |

| Problema | Aciertos de 3 (`bare` / `superpowers`) | Minutos en las 3 ejecuciones | Solución más corta, en bytes |
|---|---|---|---|
| 02 | 3 / 3 | 9 / 18 | 127 / 141 |
| 05 | 2 / 2 | 37 / 55 | 120 / 129 |
| 10 | 3 / 3 | 26 / 23 | 104 / 112 |
| 20 | 1 / 2 | 56 / 63 | 495 / 362 |
| 22 | 0 / 0 | 64 / 90 | — / — |
| 25 | 2 / 1 | 84 / 90 | 238 / 785 |
| 27 | 1 / 3 | 23 / 75 | 291 / 208 |
| 28 | 2 / 2 | 64 / 74 | 324 / 339 |
| 29 | 2 / 1 | 26 / 46 | 324 / 328 |
| 31 | 3 / 3 | 18 / 30 | 257 / 188 |

## Qué se puede afirmar

Los cálculos de este apartado se hicieron a mano, después de ver los datos. El informe del banco es descriptivo y no compara ramas.

- **Aciertos:** no se ve diferencia. Por problema, cada rama es mejor en 2 y empatan en 6. Por ejecución emparejada, 5 a favor de `superpowers` y 4 de `bare` (prueba de signos, p ≈ 1).
- **Tiempo:** `superpowers` usó un 38 % más en total y más en 9 de los 10 problemas (prueba de signos, p ≈ 0,02, hecha a posteriori). El exceso es tiempo del modelo generando.
- **Tamaño:** parecido. En las 15 parejas en que ambos pasan, `bare` es más corta en 9 (p ≈ 0,6).
- **Velocidad hasta pasar:** en esas 15 parejas, `bare` llega antes en 11 (p ≈ 0,12): una tendencia, no un resultado.

**Cuidado con dos cifras del informe.** La «mediana hasta pasar» cuenta cada fallo como 1800 s. La «mediana de bytes» compara conjuntos de ejecuciones distintos.

**Una repetición habría engañado.** Tras las primeras 20 ejecuciones, `superpowers` iba 7 a 5. Tras 46, empatados. Al final, 20 a 19.

## Salvedades

- **Ninguna ejecución leyó una skill.** En las 30 ejecuciones de `superpowers` no se abrió ningún `SKILL.md`, aunque en 14 el razonamiento o la respuesta mencionan las skills. Se midió el efecto de tener sus instrucciones y su lista en el contexto (unos 1.800 tokens más de entrada), no el de seguir sus flujos de trabajo.
- **Alcance:** un modelo, un nivel de razonamiento, 10 problemas, 3 repeticiones, un equipo. No dice nada de otras tareas.
- **`/tmp` negado:** el sandbox no permite usar `/tmp`, que el modelo usa por costumbre aunque se le indica `/private/tmp`. Hubo algún permiso denegado en 20 de 30 ejecuciones de cada rama (28 denegaciones en `superpowers`, 22 en `bare`; algunas por rutas inventadas por el modelo).
- **Comandos largos:** en 4 ejecuciones por rama, las herramientas consumieron más de 10 minutos, por pruebas que escribió el propio modelo. No hay límite por comando.
- **Tope de salida:** `pi` pide como máximo 16384 tokens por respuesta y hubo respuestas mayores (hasta 28976). `resumen.md` todavía lo presenta como «sin confirmar».
- **Calificación:** local, con Rhino. Está calibrada con 704 de 704 soluciones publicadas ([calibración](../../calibracion-rhino.md)), pero el envoltorio del juez original no está publicado. Ninguna solución que pasa tardó más de 20 s en calificarse.
- **Revisión manual:** no se encontraron `System.exit` ni marcas del grader en las soluciones guardadas, ni lecturas de las carpetas de otras ejecuciones.
- **Interrupción:** el experimento se pausó a propósito tras 20 ejecuciones y se reanudó siete horas después, con las mismas versiones.

## Datos

- [`resumen.md`](resumen.md): tablas y datos de reproducibilidad, tal como los genera el banco.
- [`corridas.csv`](corridas.csv): una fila por ejecución.
- [`manifest.json`](manifest.json): todo lo que se fijó antes de correr.

Las sesiones de `pi` y las soluciones no se publican. Para reproducir hace falta [`pi-here`](https://github.com/fedeblock/pi-here) (commit `be6ae02`) y el preset `superpowers` con la extensión y las skills indicadas.
