# Método y límites

**Español** · [English](metodo-y-limites.en.md) · [README](../README.md)

[← Volver al README](../README.md)

## Cómo leer los números

- Hasta pasar: segundos hasta la primera solución que pasa; las que no pasan cuentan como el límite. Si solo pasa el archivo final, cuenta la duración entera de la ejecución.
- Puntaje: (mejor tamaño publicado / bytes)²; 0 si no pasa.
- Pasa: alguna copia guardada de la solución pasó todos los tests dentro del límite. Si el archivo final también pasa está en `final_pass`.
- Tokens de salida: la mediana deja fuera las ejecuciones `sin_tiempo` y `error_modelo`, que registran 0 tokens para la respuesta que falló. En el CSV, sus tokens están infravalorados.
- Turnos y tiempo de modelo incluyen los reintentos que hizo `pi` dentro de la ejecución; `skills_read` sale de leer las órdenes y puede fallar en ambos sentidos.

## Límites conocidos

- Un modelo comercial no es comparable en tiempo con uno local: incluye la red y corre en otro hardware. Tampoco queda fijado por un digest.
- El banco llama a `pi` directamente; no se ha comprobado que equivalga a `ollama launch pi`.
- `sandbox-exec` está marcado como obsoleto en macOS.
- El modelo puede volver a consultarse a sí mismo a través del proxy.
- `pi` pide como máximo 16384 tokens de salida por respuesta; con modelos locales ese tope depende de Ollama, y no siempre lo ha respetado. En las primeras series, 22 de 4119 respuestas guardadas lo superaron, hasta 68650 tokens, con cuatro modelos distintos. En las series completas de tareas y arreglos de diciembre de 2026 ninguna lo superó, y las que llegaron se cortaron en 16384 exactos, a veces sin haber entregado nada. Conviene comprobarlo en cada serie: según se aplique o no, cambian los aciertos y la duración. El banco solo lo impone en las API de pago.
- Todas las ramas, `bare` incluido, pueden leer todos los paquetes y extensiones de `pi` instalados (los necesita el sandbox). Antes de fiarte de «bare», mira `skills_read` en el CSV.
- Un Ollama colgado (que no responde pero no corta) queda como `sin_tiempo`, no como avería.
- Un proceso desvinculado que borre su entorno y salga de la carpeta de la ejecución no se encontraría.
- Un trabajo en segundo plano que escriba la solución justo después de que el modelo termine podría puntuarse.
- El grader local limita cada ejecución a 150 s, no a los 20 s del juez. Su calibración está en [docs/calibracion-rhino.md](calibracion-rhino.md).
- Que otros no usen la GPU solo se comprueba al arrancar, no entre ejecuciones. Otro modelo cargado en Ollama sí se busca antes y después de cada ejecución, pero no se vería uno cargado y descargado durante ella.
- Si el banco se cae o se mata con `kill -9`, pueden quedar procesos vivos: búscalos y ciérralos antes de seguir.
- El orden de las ramas se desplaza según la posición de la tarea más la repetición: con dos ramas, tareas vecinas alternan el orden, y cada tarea lo alterna de una repetición a la siguiente.
