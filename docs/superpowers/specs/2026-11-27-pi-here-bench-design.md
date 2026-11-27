# pi-here-bench: diseño

Fecha: 2026-11-27. Estado: **aprobado** por el usuario el 2026-11-27. El proyecto vive en `~/Desarrollo/pi-here-bench`.

Las decisiones marcadas **(propuesta)** no fueron pedidas expresamente y se pueden cambiar.

## 1. Para qué

`pi-here` permite cambiar con facilidad las extensiones, skills y nivel de razonamiento con que arranca `pi`. De ahí surge la pregunta: **«¿esto realmente me está ayudando?»**.

`pi-here-bench` la responde con comparaciones repetibles sobre modelos hospedados localmente:

- un modelo con varias configuraciones, o
- varios modelos con una configuración (cada modelo como evaluación aparte, ver §6),
- sobre una o varias suites de tests estandarizadas.

## 2. Objetivos, no objetivos y fracasos

**Objetivos**

- Ejecutar, sin atención humana, una matriz de corridas con prompt idéntico y límite de tiempo uniforme.
- Comparar **una sola variable** por experimento, con el resto del entorno fijo.
- Contar «no terminó» como resultado.
- Registrar lo suficiente para saber si dos resultados son comparables semanas después.
- Admitir suites nuevas sin tocar el ejecutor.

**No objetivos (por ahora)**

- Medir el modelo sin agente (llamada directa a Ollama).
- Juez LLM que analice sesiones (ver §11).
- Publicar o igualar tablas de clasificación externas.
- Ejecutar corridas en paralelo.
- Una extensión de `pi`.
- Evaluar planificación: las suites miden ejecución.
- `advisor` (introduce un sesgo) y plan mode en el benchmark inicial.

**Sería un fracaso, aunque funcione técnicamente, si**

- declara una opción ganadora cuando la diferencia es ruido;
- el modelo puede ver tests, soluciones de referencia o corridas anteriores;
- dos corridas que parecen iguales difieren en algo no registrado;
- cuenta como fallo del modelo una avería del propio banco.

## 3. Restricciones y hechos conocidos

| Hecho | Comprobado |
|---|---|
| Mac M1 Ultra, 64 GB, macOS 26.6.2. Una sola GPU | sí |
| `pi` 1.6.1; Ollama 0.40.18 | sí |
| Modelos: `qwen3.8-pi-adapted:q8_0`, `qwen3.8:27b-q4_k_m` | sí |
| Ambos declaran razonamiento `false`, `low`, `medium`, `xhigh` | sí |
| Parámetros distintos: el adaptado fija temperatura 0.8, `top_p` 1 y `num_ctx 65536`; el q4 usa temperatura 1, `top_p` 0.95, `top_k` 20 y no fija `num_ctx` | sí |
| Sin `thinkingLevelMap` en `models.json`, `pi` no ofrece `xhigh` ni `max`: pedir `xhigh` se rebaja a `high` | en el código de `pi` |
| Plan mode solo se activa con la orden `/plan`; no tiene opción de arranque | en el código del paquete |
| `advisor.json` está vacío: hoy no hay modelo revisor elegido, así que el preset `advisor` no añade la herramienta | archivo y README del paquete |
| `~/.pi/agent/models.json` declara `contextWindow` 262144, distinto de `num_ctx`. Una sesión se cortó exactamente en 65536 tokens | sí |
| `/api/ps` de Ollama informa el contexto efectivo del modelo cargado (`context_length`: 65536 para el adaptado) | sí |
| `pi --mode rpc` ofrece `prompt`, `follow_up`, `abort`, `get_state`, `get_session_stats` y diálogos `extension_ui_request` | según la documentación |
| La variable `PI_CODING_AGENT_DIR` cambia la carpeta de configuración de `pi` | según la documentación |
| `sandbox-exec` puede negar la lectura de una carpeta y toda la red salvo `localhost:11434` | sí, con `cat`, `curl` y `node`; **no** con `pi` dentro |
| El juez de codegolf usa Rhino; con Java 8 pasan las 704 soluciones JavaScript publicadas (`docs/calibracion-rhino.md`) | sí |
| El `pi-here` del usuario lanza con `ollama launch pi`; el banco llamaría a `pi` directamente | equivalencia **sin comprobar** |

## 4. Enfoques considerados

| Enfoque | A favor | En contra |
|---|---|---|
| `promptfoo` + conductor propio | Matriz, visor y exportación hechos | El conductor, el calificador y el aislamiento hay que escribirlos igual; valores por defecto que alteran el resultado; otra dependencia |
| Inspect | Buen manejo de límites y repeticiones | Python; sin integración con `pi`; las llamadas al modelo pasarían por su intermediario |
| `coder-eval` 0.12.18 | Trae adaptador para `pi` | Su adaptador no pasa `--extension`, `--no-extensions` ni `--no-skills` |
| **Propio** (elegido) | Control de lo que decide la validez; mismo lenguaje que `pi-here` | Matriz, informe y estadística se escriben a mano |

Se eligió el propio: lo que ahorraban las alternativas es la parte fácil.

## 5. Forma general

Paquete aparte, `pi-here-bench`, en Node (ESM, `node:test`, mínimas dependencias, como `pi-here`). Reutiliza de `pi-here` la lectura de presets y `buildCommand` (con `launcher: "pi"`), para que los presets tengan una única fuente. **(propuesta)** `pi-here` declararía esas funciones como interfaz pública y `pi-here bench …` delegaría en este paquete. Hoy `bench` se interpreta como nombre de preset, así que ese nombre quedaría reservado.

```
experimento.json
      │
      ▼
 comprobaciones previas ──► matriz (valores × suites × tareas × repeticiones)
                                   │  una corrida a la vez
                                   ▼
                    conductor ──► [ sandbox: pi --mode rpc ] ──► Ollama
                                   │
                                   ▼
                    [ sandbox: calificador de la suite ]
                                   │
                                   ▼
                    results.jsonl ──► informe
```

## 6. El experimento

```json
{
  "name": "superpowers-contra-bare",
  "suites": [{ "id": "codegolf-js", "tasks": "default" }],
  "reps": 3,
  "timeLimitSec": 1800,
  "fixed": { "model": "ollama/qwen3.8-pi-adapted:q8_0", "thinking": "medium", "autoReply": false },
  "variable": "preset",
  "values": ["bare", "superpowers"],
  "reference": "bare"
}
```

- `variable` es exactamente una de: `preset`, `thinking`, `autoReply`. Las demás van en `fixed`, incluido `model`. La herramienta rechaza un experimento que varíe dos.
- **El modelo no es una variable dentro de un experimento.** `q8` y `q4` son modelos distintos (no solo cambia la cuantización) y cada uno tiene sus propios experimentos. Comparar modelos es un informe sobre dos experimentos cuyos manifiestos solo difieren en el modelo, y muestra los parámetros de muestreo y el contexto efectivo de cada uno. La diferencia nunca se atribuye a la cuantización.
- Un preset aporta solo extensiones, skills, herramientas y argumentos extra. El modelo y el razonamiento salen **siempre** del experimento, aunque el preset diga otra cosa; se avisa cuando ocurre. Sin esto se mezclan efectos.
- Si la variable no es `preset`, `fixed` incluye `preset`.
- Los valores son nombres de presets de `pi-here`, o definiciones en el propio experimento con el mismo formato.
- `bare` viene incluido: sin extensiones ni skills; herramientas `read`, `bash`, `edit`, `write`.
- **Solo listas explícitas.** No existe el preset «todo»: extensiones o skills en modo `all` se rechazan con explicación, porque paquetes de distintos autores pueden cumplir la misma función y pisarse. Esto excluye los presets `build` y `review` incluidos en `pi-here`.
- Toda corrida usa además `--no-prompt-templates --no-mcp --no-context-files`. Si las skills o herramientas cargadas no coinciden con las declaradas, o dos paquetes traen una skill con el mismo nombre, el experimento se detiene.
- Se rechazan los presets que cargan `rpiv-advisor` o `pi-plan-mode`.
- Combinaciones sugeridas para aislar efectos: `bare` → solo skills → skills + extensión de superpowers.
- Varias suites se informan por separado. No hay puntaje combinado.
- No hay opción para abrir internet (confirmado por el usuario): con red, el modelo podría descargar las soluciones publicadas.
- Niveles de esfuerzo admitidos: los que declara el modelo, `off`, `low`, `medium` y `xhigh`. Para habilitar `xhigh`, el banco añade `thinkingLevelMap: {"xhigh": "xhigh"}` en su **copia** de `models.json`. Si Ollama lo acepta está sin comprobar.
- `variable: thinking`, y `xhigh` en cualquier experimento, quedan **bloqueados** hasta resolver la deuda técnica DT-1. Si `pi` fuera a rebajar o subir el nivel pedido, el experimento se rechaza.
- Solo se admite el proveedor `ollama` en el puerto 11434. Otros, como `songe`, quedan fuera por ahora.

## 7. Una corrida

**Comprobaciones previas** (una vez por experimento): el modelo existe; se precarga y se lee su contexto efectivo (`/api/ps`), que se escribe como `contextWindow` en la **copia** de `models.json` del banco, sin tocar los archivos del usuario; los presets resuelven; `sandbox-exec` y los calificadores responden; no hay otra sesión de `pi` activa.

**Preparación**

- Carpeta de trabajo nueva con solo lo que la suite entrega al modelo.
- Carpeta de configuración de `pi` nueva (`PI_CODING_AGENT_DIR`) con copia de lo necesario: modelos y ajustes (incluida la compactación automática) **sin la lista `packages`**; las extensiones y skills se cargan por ruta explícita. Sin sesiones anteriores. Sin credenciales.
- Variables `PI_OFFLINE=1` y `PI_TELEMETRY=0`: sin red, `pi` no debe intentar actualizar paquetes al arrancar.
- `TMPDIR` propio. En las sesiones actuales el modelo escribió en `/tmp`, que es compartido.
- Modelo precargado, para no medir la carga.

**Aislamiento** (`sandbox-exec`): no puede leer la carpeta personal, `/private/tmp` ni `/private/var/folders` salvo `pi`, Node, los paquetes del preset y sus carpetas de la corrida; solo escribe en estas; la red se limita a un **intermediario** del banco que solo deja pasar el chat con el modelo del experimento y la lista de modelos. Sin él, el modelo podría consultar otro modelo local (el sesgo por el que se descartó `advisor`), borrar modelos o descargar otros.

**Ejecución**

1. Arrancar `pi --mode rpc` con las opciones del preset.
2. Confirmar con `get_state` que modelo y razonamiento son los pedidos.
3. Enviar el prompt. **Empieza el reloj.**
4. Esperar `agent_settled`.
5. Diálogos de extensiones: se responden como cancelados y se registran con su título. Cancelar no es neutro: en `permission-gate.ts` del usuario equivale a bloquear la orden (`rm -r`, `sudo`, `chmod`/`chown 777`), igual que su modo sin interfaz. `protected-paths.ts` no pregunta: bloquea escrituras en `.env`, `.git/` y `node_modules/`. Un valor que cargue estas extensiones se evalúa con esos bloqueos, y el informe los cuenta.
6. Con `autoReply: true`, si termina sin entregable y queda tiempo, se envía «Continúa con tus propios supuestos hasta guardar la solución.», como máximo 3 veces. **Apagado por defecto.**
7. Al vencer el límite: `clear_queue` y después `abort` (si no, `abort` continúa los mensajes en cola), 10 s de gracia y se mata todo el grupo de procesos, incluidos los que lanzó el modelo.
8. Antes de la siguiente corrida, confirmar que Ollama dejó de generar.

El protocolo es JSONL separado solo por LF; la documentación de `pi` advierte que `readline` de Node no sirve.

**Orden:** primero la repetición, dentro de ella la tarea y dentro de ella los valores, alternados. Así una deriva de la máquina no parece un efecto y los resultados parciales quedan equilibrados.

## 8. Resultado de cada corrida

Dos campos independientes:

- **Final:** `terminó`, `sin_tiempo`, `contexto_agotado`, `salida_cortada`, `error_modelo`.
- **Entregable:** `pasa`, `no_pasa`, `sin_archivo`.

Se califica lo que haya en disco, también si venció el tiempo.

**Copias intermedias en codegolf.** Pedir el menor número de bytes no tiene punto de parada: el modelo puede seguir recortando hasta que lo corten, y un recorte tardío puede romper una solución que pasaba. Por eso, al terminar cada herramienta (`tool_execution_end`), si `solution.js` cambió se guarda una copia con su instante, y después se califican todas. Se informan:

- **tiempo hasta la primera solución que pasa**,
- **menor tamaño entre las que pasan**, que decide `pasa` y el puntaje,
- si el archivo final también pasa.

El benchmark público hace algo parecido: conserva la solución aceptada más corta. A diferencia de él, aquí el modelo no recibe los tests ni el mejor tamaño conocido.

**Qué cuenta y qué no (propuesta):**

| Cuenta como resultado | Avería del banco: se excluye y se repite |
|---|---|
| Salida o contexto cortados | Ollama no responde |
| Respuesta mal formada del modelo, aunque Ollama la devuelva como error | `sandbox-exec` o `pi` no arrancan |
| El sandbox le niega algo al modelo o a una extensión | Falla el calificador |
| Una extensión falla durante la corrida (queda marcada) | |

Si una extensión no carga al arrancar, el experimento se detiene. Una avería se reintenta como máximo 2 veces.

**Métricas:** segundos de reloj; tiempo de modelo y de herramientas; tokens de entrada, salida y caché; turnos; llamadas a herramientas; errores de herramientas; skills leídas (lecturas de `SKILL.md`); diálogos; respuestas automáticas; tests aprobados sobre el total; y las propias de la suite. Los tokens por segundo derivados de `pi` incluyen el procesamiento del prompt y se rotulan como aproximados.

**Manifiesto:** versiones de `pi`, Ollama, banco, suite, prompt y calificador; identificador y cuantización del modelo; parámetros del Modelfile; razonamiento; preset resuelto con huella del contenido de cada extensión y skill; **skills y herramientas realmente cargadas** según la sesión; máquina. La sesión de `pi` se guarda entera.

**Reanudación:** ver §8.1.

### 8.1 Resultados parciales, pausa y reanudación

La duración total no importa; poder ver avances, detener y continuar, sí.

- **Pausa:** un `Ctrl-C`, o un archivo `PAUSE` en la carpeta del experimento, termina la corrida en curso y sale limpiamente.
- **Corte inmediato:** un segundo `Ctrl-C` aborta la corrida. Queda `interrumpida`: no es un resultado y se repite.
- **A prueba de caídas:** cada corrida trabaja en su carpeta y su resultado se registra de una sola vez al completarse. Una corrida a medias nunca cuenta.
- **Reanudar:** repite las comprobaciones previas y omite lo hecho. Si cambió `pi`, Ollama, una skill o cualquier otra huella del manifiesto, no se mezclan: se ofrece abrir una versión nueva del experimento.
- **Resultados parciales:** `report` funciona en cualquier momento, muestra hechas/total y compara solo bloques completos (tarea y repetición con todos los valores). **(propuesta)** No declara diferencias hasta completar lo planeado: parar cuando el resultado gusta produce falsos aciertos.
- **Reposo del Mac:** el banco corre bajo `caffeinate -i`. Si detecta que el equipo durmió durante una corrida (salto del reloj de pared frente al monótono), la trata como avería y la repite.

## 9. Suites

Una suite es una carpeta con: lista de tareas, plantilla de prompt, archivos que se entregan al modelo, archivos reservados al calificador y un comando calificador que recibe las dos rutas y devuelve JSON (`pass`, `testsPassed`, `testsTotal`, métricas propias). El calificador ejecuta código escrito por el modelo, así que **corre también dentro de un sandbox**, sin red ni escritura fuera de su carpeta. Esto importa en Rhino, que permite llamar a Java.

### 9.1 codegolf-js (primero)

Origen: <https://bjin.github.io/go-codegolf-benchmark/> (`data.json`, `tests/NN.jsonl`, 32 problemas). Un importador descarga y fija una copia con su huella. El modelo recibe solo el enunciado.

Plantilla de prompt, igual para todos los valores:

```
Solve this programming task in JavaScript, in as few bytes as you can.

Save your solution to ./solution.js. The file must define a function named g.
A wrapper calls g once for every test case with the arguments listed below.
Return the result; do not print it.

The judge runs the file with Mozilla Rhino {rhino_version}, not Node.js.
All test cases run in the same process, so global state persists between calls.
Every byte of the file counts. Correctness comes first: a solution that fails
any test scores zero, however short it is.

## {name}

{statement}

Arguments: {inputs}
Returns: {output}
```

Calificador, según las reglas publicadas:

- Problemas 01–19: Rhino 1.7R4, modo interpretado (nivel −1), pila 4096. Problemas 20–32: Rhino 1.7.7, nivel 9, pila 65535, con reintento interpretado ante desbordamiento o excepción desconocida.
- Entrada fija: `g`. La máquina virtual recibe **solo las entradas** e imprime un resultado por línea; la comparación con lo esperado se hace fuera, para que la solución no pueda leer las respuestas.
- Dos ejecuciones con los casos en orden aleatorio y mismas salidas. Límite local de 150 s cada una (el juez da 20 s, pero este Java es más lento); las que pasan de 20 s se marcan como lentas.
- Bytes del archivo y puntaje `(mejor conocido / bytes)²`; 0 si no pasa.
- Jars de `org.mozilla:rhino` desde Maven Central, con versión y suma de verificación fijas.
- El envoltorio del juez original no está publicado: **los puntajes son aproximados** respecto de la tabla pública. Las soluciones publicadas en la página sirven para probar el calificador: deben pasar.

**Tareas por defecto:** 02, 05, 10, 20, 22, 25, 27, 28, 29, 31. Mezcla una fácil, las que más tiempo costaron y varias aún sin probar.

**El modelo puede probar con el mismo motor.** El sandbox pondrá en el `PATH` una orden `rhino` con la versión que corresponde a cada tarea, y el prompt la menciona (`You can run: rhino file.js`). Sin ella se mediría en parte si el modelo conoce de memoria los límites de JavaScript 1.7. Llega en la fase 2 junto con el calificador. `java` arranca dentro de un sandbox de prueba; Rhino está sin probar.

### 9.2 Aider Polyglot, JavaScript (después)

Origen: <https://github.com/Aider-AI/polyglot-benchmark>, 49 ejercicios de JavaScript. Se descarga fijando un commit y no se redistribuye (GitHub no declara licencia para el repositorio; cada ejercicio trae su `LICENSE`).

- El modelo recibe las instrucciones, el archivo a completar y la configuración del paquete.
- **No** recibe el `*.spec.js` ni la carpeta `.meta`, que incluye una solución de referencia.
- Dependencias de npm instaladas de antemano; durante la corrida no hay internet.
- **(propuesta)** Un solo intento con tests ocultos. No es comparable con la tabla de Aider.
- Por comprobar: si los tests marcados como omitidos (`xtest`) deben activarse al calificar.

## 10. Informe

Un `results.jsonl` (una línea por corrida), CSV y, en la fase 3, una página HTML. Por suite y por valor: tasa de aprobados, cortes por tiempo, mediana de segundos, tokens y, en codegolf, bytes y puntaje.

Comparación de cada valor contra la referencia:

- Se empareja **por tarea**: primero se resume cada tarea y luego se promedian las diferencias.
- Intervalo del 95 % por remuestreo (bootstrap) de **tareas**, no de corridas, porque las repeticiones de una tarea no son independientes.
- Con unas 10 tareas ese intervalo es poco fiable: se añade una prueba de permutación de signos por tarea. **(propuesta)**
- El informe declara una diferencia solo si el intervalo excluye «sin cambio» **y** la prueba la apoya; si no, dice **«sin diferencia detectable»**.
- Tiempo: en codegolf, hasta la primera solución que pasa; en otras suites, hasta terminar. Razón de medianas por tarea; quien no lo logra cuenta como el límite.
- Con más de dos valores, avisar que aumentan las diferencias por azar.

**Tamaño por defecto:** 10 tareas × 3 repeticiones. Más tareas informan más que más repeticiones. Aun así solo se verán diferencias grandes. Dos valores son 60 corridas. En codegolf cabe esperar que muchas agoten el límite, así que hay que contar con **hasta 30 horas con 30 minutos** por corrida, o hasta 15 horas con 15. El límite se elige en cada experimento y es igual para todos sus valores.

## 11. Análisis de sesiones

Las medidas automáticas de §8 salen de la sesión, sin usar ningún modelo. Un juez LLM queda para más adelante. Cuando exista: uno fijo que no esté a prueba, igual para todos los valores, ejecutado después de las corridas, y sin entrar en el puntaje.

## 12. Fases

| Fase | Contenido | Sirve para |
|---|---|---|
| 0 | Comprobar con la GPU libre: `pi` dentro del sandbox; `pi` directo contra `ollama launch pi`; `abort` detiene a Ollama | Saber que la base es válida |
| 1 | Importador codegolf, experimento, conductor, límite, sandbox, pausa, reanudación y avance, calificador Rhino, CSV | Primera respuesta |
| 2 | Orden `rhino` en el sandbox, bytes y puntaje | Resultados válidos |
| 3 | Comparación con intervalos, HTML, `pi-here bench` | Comparación completa |
| 4 | Suite Aider Polyglot | Segunda suite |

Si `pi` directo difiere de `ollama launch pi`, el banco reproduce lo que haga `ollama launch`, porque la pregunta es sobre el uso diario. **(propuesta)** El usuario puede además corregir `contextWindow` en su `models.json` para su trabajo habitual.

No habrá calificador provisional en Node: el de Rhino ya está calibrado. El aislamiento entra en la fase 1 **(propuesta)** porque sin él los datos no valen. Estimación hasta la fase 4: unas 1.200 líneas más sus pruebas.

Nota para la fase 3: la lista de niveles de `pi-here` no incluye `max`.

## 13. Queda a criterio de quien construye

Organización de archivos; cliente RPC propio o el `RpcClient` de `pi`; detalle del perfil de sandbox; conversión de HTML a texto (conservando los bloques `<pre>`); formato de las tablas y del HTML; órdenes de la línea de comandos.

## 14. Pruebas

Pruebas unitarias de matriz, huellas, clasificación y estadística. Un `pi` falso que emita el protocolo para probar límite, diálogos y cortes sin GPU (como los `pi` y `ollama` falsos de `pi-here`). Pruebas negativas del sandbox: leer un test, leer sesiones anteriores, leer en `/private/tmp` fuera de la corrida y salir a internet deben fallar. El calificador debe aprobar soluciones publicadas y reprobar una incorrecta.

## 15. Decidido: plan mode y advisor

Quedan fuera del benchmark inicial. `advisor` introduce un sesgo (consulta a otro modelo) y las suites miden ejecución, no planificación.
