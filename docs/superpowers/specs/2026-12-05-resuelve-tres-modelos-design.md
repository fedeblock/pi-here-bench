# "Resuelve", sin pedir optimización: tres modelos

Fecha: 2026-12-05. Tamaño: cambio pequeño. Estado: pendiente de aprobación.

## Para qué

Medir cuán efectivo es cada modelo encontrando una solución. La optimización (tamaño u otra) queda para después. Es el paso previo a la suite Aider Polyglot, que tendrá su propio diseño.

## Objetivos y no objetivos

- Objetivo: problemas resueltos y tiempo hasta la primera solución que pasa, en tres modelos, `bare`.
- No: `superpowers`, niveles de razonamiento, ocultar o entregar tests de otra forma (se sigue calificando por fuera, sin que el modelo los vea).
- Fracaso: atribuir al enunciado una diferencia con las series anteriores. Cambian dos cosas a la vez: el enunciado y el límite por comando.

## Enfoques

Modelos: A (qwen4 + 3.8 adaptado, 60 corridas), **B, elegido** (además `qwen3.8:27b-mlx`, 90 corridas: dice si MLX en 4 bits da velocidad y cuánto cuesta en aciertos), C (qwen4 + 3.8 MLX, 60, sin la referencia que se usa a diario).

Límite por comando: `pi` no tiene un valor por defecto configurable. Elegida (criterio mío) una extensión propia del banco que, antes de cada llamada a `bash`, fija `timeout` en el límite o en el que pidió el modelo si es menor. Descartados: matar procesos desde el banco (el modelo no sabría por qué) y pedirlo en el enunciado (no obliga).

## Diseño

- **Experimento:** dos campos opcionales en `fixed`: `prompt` (`"golf"` por defecto, o `"solve"`) y `commandTimeoutSec` (sin límite por defecto). Sin ellos, nada cambia en el comportamiento.
- **Enunciado `solve`** (el actual sin la exigencia de tamaño; el resto igual):
  - primera línea: `Solve this programming task in JavaScript.`
  - en lugar de la frase sobre los bytes: `Correctness is what matters: a solution that fails any test scores zero. Code length does not matter.`
- **Límite:** 600 s. La extensión se carga solo cuando el experimento lo pide y queda anotada, con su huella, en el manifiesto.
- **Modelos y experimentos:** `resuelve-qwen4` (`qwen4-bench:35b-a3b-nvfp4`), `resuelve-qwen38-adaptado` (`qwen38-adaptado-bench:q8_0`: variante a 65536 del adaptado, porque el instalado pasó a tener `num_ctx` 262144) y `resuelve-qwen38-mlx` (variante nueva `qwen38-bench:27b-mlx` con `num_ctx` 65536, con su entrada en `models.json`). Los tres: mismos 10 problemas, 3 repeticiones, `medium`, 1800 s, `bare`.
- **Orden:** qwen4, adaptado, MLX. Cada uno se puede correr en una noche distinta.
- **Antes de las series:** humo de cada experimento; en uno, comprobar con un comando que no termina que se corta al límite (con un límite corto).
- **Informe:** el actual. Bytes y puntaje se siguen anotando, pero no se interpretan.

## Restricciones

- No actualizar `pi`, Ollama, Node, Java ni macOS entre la primera serie y la última, y no cambiar el código del banco.
- Parámetros de muestreo de fábrica de cada modelo; el adaptado usa `temperature` 0.8.
- El límite no alcanza a procesos que el modelo deje en segundo plano.
- Qué hace `medium` en cada modelo sigue sin verificar (DT-1).

## A criterio de quien lo implemente

Nombre y ubicación de la extensión, y nombres de los tests.
