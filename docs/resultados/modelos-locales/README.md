# Resultados: cuatro modelos locales en code golf y Polyglot

**Español** · [English](README.en.md)

Informe comparativo de cuatro modelos locales con `pi`, en dos suites de programación, con el mismo equipo y las mismas condiciones salvo el modelo. El informe es un solo archivo HTML sin conexión. **[Léelo en línea](https://fedeblock.github.io/cuatro-modelos-locales/informe-comparativo.html)**, o descarga [`informe.html`](informe.html) y ábrelo en el navegador (GitHub solo muestra su código).

## Qué contiene

| Modelo                       | Cuantización | code golf («solve», 30 ejecuciones) | Polyglot JS (48 ejecuciones) | Total    |
|------------------------------|--------------|----------------------------------|---------------------------|----------|
| `inkling-bench:26b-a5b`      | nvfp4        | 25                               | 5                         | 30 de 78 |
| `qwen38-adaptado-bench:q8_0` | Q8_0         | 25                               | 14                        | 39 de 78 |
| `qwen38-bench:27b-mlx`       | nvfp4        | 23                               | 13                        | 36 de 78 |
| `qwen4-bench:35b-a3b-nvfp4`  | nvfp4        | 21                               | 6                         | 27 de 78 |

Son **recuentos de ejecuciones que pasan** (tarea × repetición), no porcentajes ni una clasificación. Code golf tiene 10 tareas × 3 repeticiones y Polyglot 48 tareas × 1, así que sumarlos no da una nota: las suites no tienen la misma dificultad. El informe da, además, el intervalo del 95 % de cada serie, el tiempo, los tokens, la eficiencia, la clasificación de los fallos y la configuración completa de cada serie.

## Condiciones

- **Mismo para todas:** `pi` 1.7.0, Ollama 0.40.21, Node 24.18.0, preset `bare`, razonamiento `medium`, sin respuesta automática, límite de 600 s por comando. Por suite: code golf con prompt `solve` (se pide que sea correcto, no corto), 3 repeticiones y 1800 s por ejecución; Polyglot con su prompt por defecto, 1 repetición y 900 s por ejecución. La versión del banco difiere entre las dos suites (el informe la lista).
- **Distinto entre modelos:** el propio modelo, su cuantización y su muestreo (temperatura, `top_k`, `top_p`…). Por eso la diferencia entre series no se puede atribuir al modelo «en sí».
- **Equipo:** un solo equipo, Apple M1 Ultra con 64 GB. No se ha repetido en otro.
- **Qué no hay:** sin errores del banco ni de Ollama en estas series (`error_modelo` = 0); sí hay ejecuciones cortadas por el límite de tiempo (`sin_tiempo`), que el informe cuenta aparte.

## Qué no dice

No ordena los modelos ni elige uno. Con 10 y 48 tareas, los intervalos son anchos y muchas diferencias caben dentro del azar. Cada gráfica del informe lo indica. Los resultados valen para estas tareas, este equipo y estos ajustes.

## Qué se dejó fuera, y por qué

El análisis `por-tarea` (matriz modelo × tarea con el prompt y los tests de cada tarea) **no** está en esta versión: las suites de origen no declaran una licencia que permita redistribuir sus prompts, y el README del proyecto dice que las tareas no se redistribuyen. Se puede generar en local, con las suites importadas, con `node bin/pi-here-bench.mjs compare <series…>`.

## Cómo se generó

```
node bin/pi-here-bench.mjs compare resuelve-qwen4 polyglot-qwen4 resuelve-inkling polyglot-inkling \
  resuelve-qwen38-adaptado polyglot-qwen38-adaptado resuelve-qwen38-mlx polyglot-qwen38-mlx \
  --analyses capacidad,tiempo,tokens,eficiencia,fallos,configuracion --out informe.html
```

Antes de publicar se comprobó que el HTML no lleva rutas, usuario, nombre del equipo ni texto de las sesiones, y que ninguna solución de code golf contiene `System.exit` ni `__PHB_` (las marcas del grader). En las cuatro series de Polyglot se buscaron marcas de un informe de Jest falsificado (`numPassedTests`, `jest-results`, `process.stdout`) y no hay ninguna; sí aparecen `process.exit` en algunas del ejercicio `grep`, que es legítimo porque es un programa de línea de comandos. Queda un riesgo conocido: el grader de Polyglot no está endurecido contra un informe de Jest falsificado por la salida estándar.
