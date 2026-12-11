# Concepto del informe final: adaptación y motor, medidos por separado

Borrador de diseño. **Sin publicar y sin commit.** Escrito antes de tener los resultados; a 11 de diciembre ya están los cuatro brazos (30, 31, 27 y 29 de 32 en A, B, C y D) y este documento fijó qué se va a medir, cómo se leerá y qué se podrá decir antes de ver los números, para no ajustar la conclusión a lo que salga.

## Qué pregunta responde

El informe responde dos preguntas, y las mantiene separadas porque antes se mezclaban:

1. **¿Qué aporta la adaptación a `pi`?** Mismo modelo base, mismo motor, misma cuantización, mismo contexto; solo cambia el adaptador LoRA.
2. **¿Qué aporta el motor y el formato (MLX frente a GGUF)?** Mismo modelo base; cambian motor y cuantización.

Hasta ahora el informe de cuatro modelos comparaba el adaptado (Q8, GGUF) con el base (nvfp4, MLX): las dos preguntas a la vez, sin poder atribuir nada.

## Los cuatro brazos

Todos con `pi`, preset `bare`, razonamiento `medium`, contexto 262144, enunciado «resuelve», sin respuesta automática.

| Brazo | Modelo | Motor / formato | Bits |
|---|---|---|---|
| A | Qwen3.8-27B adaptado a pi | llama.cpp, GGUF Q8_0 | 8 |
| B | Qwen3.8-27B base | llama.cpp, GGUF Q8_0 | 8 |
| C | Qwen3.8-27B base | MLX, nvfp4 | ~4 |
| D | Qwen3.8-27B base | llama.cpp, GGUF Q4_K_M | ~4 |

Qué compara cada par:

| Par | Aísla | Limitación |
|---|---|---|
| A frente a B | el efecto de la adaptación | ninguna de fondo, si el muestreo es el mismo (ver pendientes) |
| B frente a D | la cuantización 8 → 4 bits, dentro de llama.cpp | Q4_K_M no es nvfp4 |
| D frente a C | el motor y el formato, a bits parecidos | cambian a la vez el motor y el tipo de cuantización; Ollama no importa el GGUF nvfp4 y no hay una Q4_K_M en MLX |
| B frente a C | el efecto total de pasar de GGUF Q8 a MLX nvfp4 | mezcla motor y cuantización: es el contraste que ya se publicó, ahora sin el modelo de por medio |

El informe dirá que D frente a C **no aísla el motor del todo**. Es lo más cerca que permite Ollama.

## Qué se mide

- **Conjunto:** las 32 tareas de `codegolf-js`, no las 10 por defecto. Con 10 tareas los intervalos eran demasiado anchos para distinguir nada.
- **Repeticiones:** 1 por tarea en las 31 tareas distintas de la 22. La 22 lleva 3 en A y B y 1 en C y D (recorte acordado para ahorrar unas 3 h). La comparación principal usa **solo la primera repetición de cada tarea**, así los cuatro brazos tienen el mismo número de ejecuciones (32); las repeticiones extra de la 22 van aparte.
- **Métrica principal:** tareas resueltas de 32 (aprobado completo contra los tests ocultos).
- **Métricas secundarias:** tiempo hasta terminar, tokens, porcentaje de ejecuciones cortadas por el límite de tiempo (`sin_tiempo`), y fallos por tipo. El tiempo importa más que antes: el original tarda 59–83 min en la 22 donde el adaptado tardaba 11–29, y eso se parece mucho a lo que los autores dicen medir (menos trabajo por tarea).
- **Polyglot** queda como contraste ya medido (13 el base, 14 el adaptado, 48 ejercicios, brazos antiguos). No se repite para los nuevos brazos; se cita como dato previo con la salvedad de que no son las mismas condiciones.

## Cómo se leerá

- **Comparación pareada.** Las mismas 32 tareas en cada brazo, así que se cuentan las tareas donde un brazo acierta y el otro falla, y se contrastan con una prueba exacta de signos (McNemar). Es más potente que comparar dos intervalos que se solapan, y es la herramienta adecuada para esto.
- **Intervalos del 95 %** de Wilson por brazo, como en el resto del banco.
- **Qué cuenta como diferencia:** si el contraste pareado no da p < 0,05, el informe dice «no distinguible», no «se parece». Con 32 tareas solo se detectan diferencias de unas 6–8 tareas; eso se escribe tal cual.
- **Tarea 22 aparte.** Es la que separó los modelos en los experimentos manuales. Se muestra como detalle, con sus repeticiones, sin entrar en el total.
- **La 22, medida:** el original Q8 la resuelve 3 de 3 (una por agotamiento del tiempo, con respuesta correcta) en 59–90 min; el adaptado, 1 de 3 en 15–29 min; Q4_K_M, 1 de 1 (también con el tiempo agotado); MLX, 0 de 1 en 5 min. Es una tarea: un indicio.

## Estructura del informe

1. **Resumen en tres frases:** qué se comparó, qué se encontró, qué no se puede afirmar.
2. **Tabla de brazos** (la de arriba) con las condiciones y lo que difiere.
3. **Adaptación (A frente a B):** gráfica de tareas resueltas con intervalos, la matriz pareada (acierta/falla), tiempo y tokens por tarea.
4. **MLX frente a GGUF (B, C, D):** la misma gráfica, y una barra que descompone la diferencia en cuantización (B→D) y motor/formato (D→C), con la salvedad escrita junto a la barra.
5. **Qué dicen los autores y cómo se compara con esto:** Terminal-Bench 2.1 de 39,5 % a 55,8 %, SWE-bench Pro difícil de 39,2 % a 64,7 %, 2,9 mil a 1,5 mil tokens por tarea. Se dice qué miden ellos (tareas de agente largas, BF16, razonamiento desactivado, un intento) y qué mido yo (funciones sueltas, razonamiento medio), y que no se contradicen ni se confirman.
6. **Limitaciones:** una máquina, razonamiento medio, una repetición, Q4_K_M ≠ nvfp4, muestreo (ver pendientes).
7. **Cómo repetirlo,** con el comando `compare`, y la invitación a usar el banco con datos que no salen de la máquina.

Formato: el informe HTML de `compare` (sin conexión, como el de los cuatro modelos) en `docs/resultados/`, más la nota breve de la gitpage con las mismas gráficas en color. Los colores por modelo salen del informe `compare`; la paleta de cuatro brazos se valida con `dataviz` antes de publicar.

## Escenarios y qué diría el informe

| Resultado | Qué se dice |
|---|---|
| A ≈ B (no distinguible) | «La adaptación no se nota en funciones sueltas con este tamaño de muestra; los autores miden otra cosa.» Sin sugerir que no funciona. |
| A > B de forma clara | Hay mejora medible incluso aquí. Se da el tamaño con su intervalo. |
| B > A | Se publica igual y se explica: la adaptación puede costar algo en tareas fuera de su ámbito, con la salvedad del muestreo y de una sola repetición. |
| C ≈ D ≈ B | La cuantización y el motor no cambian el acierto a esta escala; la elección va por velocidad y memoria. |
| D < B | La cuantización a 4 bits cuesta acierto en llama.cpp; se cuantifica. |
| C frente a D diferentes | El motor o el formato importan; se avisa de que no se sabe cuál de los dos. |

## Pendientes antes de publicar

1. **Igualar y documentar el muestreo.** El original lleva `temperature 0.8, top_p 1`; la Q4_K_M añade `top_k 20, min_p 0`; el MLX hereda `temperature 1, top_k 20, top_p 0.95` de su etiqueta, salvo que el Modelfile lo haya cambiado. Hay que leer el muestreo real de los cuatro con `ollama show --modelfile` y, si difiere entre A, B, C y D, decirlo en la tabla de brazos y en las limitaciones. Si es posible, no reejecutar: solo documentar.
2. **Las 32 tareas del adaptado (A)** tienen 1 repetición salvo la 22 con 3 y 6 ya hechas; comprobar que la primera repetición de cada tarea existe en los cuatro brazos.
3. **Sustituir el brazo antiguo** `qwen38-adaptado-bench` de las series previas: sus pesos son los mismos que A, pero con 65k de contexto. El informe nuevo no lo incluye; el anterior de cuatro modelos queda como estaba.
4. **Aprobación tuya** del texto y de los datos antes de publicar nada (nota y HTML).
5. **La nota de la gitpage actual** (`docs/nota-gitpage-modelo-adaptado.md`) se reescribe con estos resultados; su tabla de 23/25/10 sobre 30 y 12 se retira porque no compara en las mismas condiciones.
6. **Revisión de privacidad del HTML** como la del informe anterior: sin rutas, nombre de usuario, nombre de la máquina ni texto de sesión, y sin redistribuir enunciados de tareas (el análisis `por-tarea` no se publica).

## Lo que haría yo y lo que decides tú

Mi propuesta: un solo informe con las dos preguntas, porque comparten el brazo B y la comparación pareada, y una nota corta que lo resume. Alternativa: dos notas, una por pregunta, más fáciles de leer pero que repiten la tabla de brazos. Decides tú; no cambia lo que se mide.
