# Método y límites

**Español** · [English](metodo-y-limites.en.md) · [Índice](../README.md#índice)

[← Volver al README](../README.md)

## Cómo leer los números

- Hasta pasar: segundos hasta la primera solución que pasa; las que no pasan cuentan como el límite. Si solo pasa el archivo final, cuenta la duración entera de la corrida.
- Puntaje: (mejor tamaño publicado / bytes)²; 0 si no pasa.
- Pasa: alguna copia guardada de la solución pasó todos los tests dentro del límite. Si el archivo final también pasa está en `final_pass`.
- Tokens de salida: la mediana deja fuera las corridas `sin_tiempo` y `error_modelo`, que registran 0 tokens para la respuesta que falló. En el CSV, sus tokens están infravalorados.
- Turnos y tiempo de modelo incluyen los reintentos que hizo `pi` dentro de la corrida; `skills_read` sale de leer las órdenes y puede fallar en ambos sentidos.

## Límites conocidos

- El banco llama a `pi` directamente; no se ha comprobado que equivalga a `ollama launch pi`.
- `sandbox-exec` está marcado como obsoleto en macOS.
- El modelo puede volver a consultarse a sí mismo a través del intermediario.
- `pi` pide como máximo 16384 tokens de salida por respuesta; Ollama no lo respeta (confirmado): 22 de 4119 respuestas guardadas lo superaron, hasta 68650 tokens, con cuatro modelos distintos. No sesga entre brazos, pero alarga las corridas; el banco no lo impone (cortaría respuestas y cambiaría lo que se mide).
- Todos los brazos, `bare` incluido, pueden leer todos los paquetes y extensiones de `pi` instalados (los necesita el sandbox). Antes de fiarte de «bare», mira `skills_read` en el CSV.
- Un Ollama colgado (que no responde pero no corta) queda como `sin_tiempo`, no como avería.
- Un proceso desvinculado que borre su entorno y salga de la carpeta de la corrida no se encontraría.
- Un trabajo en segundo plano que escriba la solución justo después de que el modelo termine podría puntuarse.
- El calificador local limita cada ejecución a 150 s, no a los 20 s del juez. Su calibración está en [docs/calibracion-rhino.md](calibracion-rhino.md).
- Que otros no usen la GPU solo se comprueba al arrancar, no entre corridas. Otro modelo cargado en Ollama sí se busca antes y después de cada corrida, pero no se vería uno cargado y descargado durante ella.
- Si el banco se cae o se mata con `kill -9`, pueden quedar procesos vivos: búscalos y ciérralos antes de seguir.
- El orden de los brazos se desplaza según la posición de la tarea más la repetición: con dos brazos, tareas vecinas alternan el orden, y cada tarea lo alterna de una repetición a la siguiente.
