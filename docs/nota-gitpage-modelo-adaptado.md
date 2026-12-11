# Nota para fedeblock.github.io: qué cambia cuando se adapta un modelo a su arnés

Borrador. **Sin publicar**: faltan tu visto bueno al texto y a los datos.
Fuentes de los autores: la [entrada del blog de Hugging Face](https://huggingface.co/blog/harness-adapters-at-scale) (20 de noviembre de 2026) y la [ficha del modelo](https://huggingface.co/harness-hub/Qwen3.8-27B-pi-adapted-GGUF). No hay un paper de los autores: lo publicado es el blog y la ficha.
Datos propios: `results/resuelve-{pi-adapted,base-q8,mlx262,gguf-q4km}-{golf,22}`, medidos entre el 10 y el 11 de diciembre de 2026. Reemplaza a la versión anterior, cuya tabla (23, 25 y 10 de 30 y 12) comparaba modelos en condiciones distintas y se retira.

## Texto propuesto (es)

**Título:** Qué cambia al adaptar un modelo a su arnés, medido en las mismas condiciones

**Entradilla:** Probar modelos en un entorno local, sin llamadas externas, solo sirve si el modelo resuelve de verdad lo que se le pide. Hugging Face publicó una versión de Qwen3.8-27B adaptada al arnés `pi`. La comparé con el original en las mismas condiciones, y separé dos cosas que antes iban mezcladas: la adaptación y el motor.

**En breve:** Qwen3.8-27B adaptado a `pi` frente al original, en tres formatos (Q8, Q4_K_M y MLX), con el mismo equipo y los mismos 32 problemas. **Acierto:** ==sin diferencias distinguibles== (de 27 a 31 de 32). **Tiempo:** el adaptado y MLX tardan ==menos de la mitad== que el original en Q8 (mediana de 1,4 y 0,9 frente a 2,9 min). De un vistazo en el [póster](poster.html).

**Lo que dicen los autores del LoRA**
- Es un adaptador LoRA entrenado con aprendizaje por refuerzo *dentro* de `pi`, sobre Qwen3.8-27B.
- En Terminal-Bench 2.1, el acierto en un intento pasa de 39,5 % a 55,8 %. En SWE-bench Pro (51 casos difíciles), de 39,2 % a 64,7 %.
- Trabaja menos por tarea: de unos 2,9 mil a 1,5 mil tokens por tarea en Terminal-Bench, y entre un 53 % y un 72 % menos de llamadas a herramientas.
- Lo miden con pesos BF16 en vLLM, un intento, razonamiento desactivado y tareas largas de agente sobre repositorios. La ficha avisa de que la versión GGUF no se ha reevaluado.

**Lo que mido yo:** 32 problemas de code golf en JavaScript, pidiendo que sean correctos, no cortos; una máquina (Apple M1 Ultra), razonamiento medio, contexto de 262 144 y la primera repetición de cada tarea.

| | resueltos de 32 | mediana por tarea |
|---|---|---|
| Original, GGUF Q8 | 31 | 2,9 min |
| Adaptado a pi, GGUF Q8 | 30 | 1,4 min |
| Original, GGUF Q4_K_M (4 bits) | 29 | 3,3 min |
| Original, MLX nvfp4 (4 bits) | 27 | 0,9 min |

**Lo que se ve y lo que no**
- **Adaptación (mismo modelo, motor y cuantización):** 30 frente a 31. En 1 tarea acierta solo el adaptado y en 2 solo el original (p = 1,00). No distinguible.
- **Cuantización (Q8 a Q4_K_M):** 31 frente a 29; 3 tareas solo con Q8, 1 solo con Q4_K_M (p = 0,63). No distinguible.
- **Motor y formato (Q4_K_M frente a MLX):** 29 frente a 27; 4 y 2 (p = 0,69). No distinguible. Ojo: Q4_K_M y nvfp4 son cuantizaciones distintas, así que esta comparación no aísla el motor del todo.
- **Total (Q8 frente a MLX):** 31 frente a 27; 4 tareas solo con Q8 y ninguna solo con MLX (p = 0,125). Es la diferencia más grande y tampoco llega a distinguirse.
- Con 32 tareas solo se detectan diferencias de unas 6 a 8 tareas. «No distinguible» no significa «igual».
- **La diferencia clara está en el tiempo** (ver la conclusión). En la tarea 22 (la más difícil) el original tarda entre 59 y 90 minutos (dos de tres intentos rozan el límite de 90) y el adaptado entre 15 y 29. El adaptado la resuelve en 1 de 3 intentos; el original, en 3 de 3. Es una tarea: un indicio, no una conclusión. Encaja con que los autores digan que trabaja menos por tarea, pero no mide lo mismo que ellos.
- El muestreo no es idéntico: el adaptado y el original en Q8 no llevan `top_k`; los dos de 4 bits llevan `top_k 20` y `min_p 0`. Cada brazo usa el muestreo con el que se publica su variante.

**Conclusión**
- ==**Lo que sí se distingue es el tiempo.**== El adaptado y MLX terminan las 32 tareas en unas 2 horas; el original en Q8 necesita 6,9. En una tarea típica, el adaptado es ==2,6 veces más rápido== (más rápido en 27 de 32 tareas, p < 0,001) y MLX ==2,5 veces== (30 de 32, p < 0,001). Entre ellos no se distinguen. La Q4_K_M no acelera nada (15 de 32, p = 0,86): la rapidez no viene de los bits.
- **Por acierto no hay un ganador.** Con 32 problemas y una repetición, la adaptación (30 frente a 31), la cuantización a 4 bits (29) y el motor MLX (27) quedan dentro del ruido. La mayor diferencia, Q8 frente a MLX, no llega a ser significativa.
- Hoy, elegir entre ellos es cuestión de tiempo y de memoria (de 18 a 28,6 GB), no de acierto. Para afirmar algo más hace falta una muestra mayor y otras condiciones. Lo siguiente es medirlos contra otros modelos en las mismas condiciones.

**Cómo repetirlo:** el banco es de código abierto: github.com/fedeblock/pi-here-bench. Si trabajas con datos que no pueden salir de tu máquina, prueba tus propios modelos y tus propias tareas con él.
