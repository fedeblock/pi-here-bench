# Estado de las fases 0–2

**Español** · [English](estado-fases-0-2.en.md)

Fecha: 2026-11-30. Rama: `main`. Diseño: [spec](superpowers/specs/2026-11-27-pi-here-bench-design.md). Plan: [plan](superpowers/plans/2026-11-27-pi-here-bench-fases-0-2.md). Uso: [README](../README.md).

## En una frase

Las 14 tareas del plan están construidas y **el primer experimento completo está corrido** (60 ejecuciones): [resultados](resultados/superpowers-contra-bare/README.md).

## Qué hay

`pi-here-bench` ejecuta problemas de code golf (suite `codegolf-js`) con `pi` y un modelo local de Ollama, una ejecución a la vez, dentro de `sandbox-exec`, sin internet y con límite de tiempo. Califica con Rhino, permite pausar y reanudar, y genera un informe descriptivo y una carpeta publicable. No declara ganadores ni diferencias (eso es de la fase 3).

Órdenes: `import codegolf`, `run <experimento>`, `pause <nombre>`, `report <nombre> [--publish <carpeta>]`. Desde 2026-12-08 también `new-set`, `validate-set`, `compare` y `tui`, con sets de tareas propios ([guía](disena-tu-set.md)).

Experimentos definidos:

| Archivo | Ejecuciones | Para qué |
|---|---|---|
| `experiments/humo.json` | 2 (problema 02, `bare` y `superpowers`, 10 min) | Prueba corta antes de gastar horas |
| `experiments/superpowers-contra-bare.json` | 60 (10 problemas × 3 repeticiones × 2 ramas, 30 min) | Primer experimento completo |

## Qué está verificado

| Comprobación | Resultado | Con qué |
|---|---|---|
| Pruebas automáticas | 428 pasan, 0 fallan, 1 omitida (la calibración) | `npm test` en un clon limpio desde GitHub, con `pi-here` al lado (2026-11-30) |
| Calibración del grader | 704 de 704 soluciones publicadas | Ver [calibracion-rhino.md](calibracion-rhino.md) |
| Fase 0 con el modelo real (A: `pi` en el sandbox; C: abortar detiene la GPU) | 14 de 14 | `qwen3.8-pi-adapted:q8_0`, `pi` 1.6.1, Ollama 0.40.19, commit `a78a4a1`. Ver [fase0.md](fase0.md) |
| Prueba corta real (`humo`), 2026-11-28 | 2 de 2 ejecuciones en 3 min 22 s; ambas `terminó`, `no_pasa` por errores de la solución | `pi` 1.7.0, Ollama 0.40.19, commit `58cd57f` |
| Experimento completo `superpowers-contra-bare`, 28–29 de noviembre | 60 de 60, sin averías ni repeticiones; incluye una pausa y una reanudación, y cortes por límite de tiempo | `pi` 1.7.0, Ollama 0.40.19, etiqueta `superpowers-contra-bare-v1` |
| Publicación (`--publish`) con esa prueba | Genera los tres archivos, sin rutas, usuario, equipo ni código | Datos reales |
| Ensayos de punta a punta con modelo falso | Pausa, reanudación, límite de tiempo, doble `Ctrl-C`, rechazo de un segundo `run` y de otro modelo cargado | `pi` 1.7.0 real |

## Qué no está verificado ni hecho

- **Comprobación B** (equivalencia con `ollama launch pi`): no construida.
- **DT-1** (qué hace cada nivel de razonamiento): pendiente, ver [deuda-tecnica.md](deuda-tecnica.md).
- No se ha visto un mensaje real de caída del motor de Ollama; su reconocimiento sale de los textos que contiene el programa.

## Próximos pasos

1. **Antes del próximo experimento:** resolver [DT-2](deuda-tecnica.md) (el sandbox niega `/tmp`).
2. **Pruebas a mano con otros modelos** (Gemma 4, Ministral 3 y el Qwen en MLX), y después la prueba corta (`humo`) con los que sirvan. Aún no se ha corrido el banco con ninguno de ellos.
3. **Decidir** en qué tarea importa el idioma y cómo se califica un texto.
4. **Fase 3:** intervalos pareados, informe HTML, minutos y tokens por problema resuelto.
5. **Fase 4:** Aider Polyglot (el [diseño](superpowers/specs/2026-11-27-pi-here-bench-design.md) lo describe; falta su plan).
6. **Comprobación B:** equivalencia con `ollama launch pi`.

Propuesto y sin aprobar: una suite propia de varias etapas y una muestra de SWE-bench tras estudiar su viabilidad.

## Decisiones tomadas durante la construcción

Se tomaron sin consultar, para no detener el trabajo. Cada una dice qué cuesta si estaba mal.

| # | Decisión | Coste si está mal |
|---|---|---|
| R1 | Conservar las líneas de `.gitignore` ya existentes | Ninguno |
| R2 | `bin/pi-here-bench.mjs` nace en la tarea 2 | Ninguno |
| R3 | El archivo de la prueba «no se puede leer» vive dentro del proyecto | Ninguno |
| R4 | Dar lectura a la carpeta de cada extensión y skill (sustituida por R28) | Lectura más amplia |
| R5 | El `pi` falso admite `get_state`, `extension_error` y registro de órdenes | Ninguno |
| R6 | `testsPassed` sale de la mejor copia que pasa, si no de la final | La columna difiere de lo esperado |
| R7 | Construir contra falsos y usar la GPU al final (sustituida por R35) | Rehacer el conductor |
| R8 | Sin worktree: rama de trabajo en el repositorio nuevo | Ninguno |
| R9 | Rechazar claves desconocidas e identificadores repetidos en un experimento | Más estricto que el plan |
| R10 | Entradas y salida como `nombre (tipo): descripción` en el prompt | Cambiarlo exige subir la versión del prompt |
| R11 | Los diagramas del prompt van en bloques de código | El prompt difiere algo del prompt pegado |
| R12 | El identificador de la suite no incluye las soluciones publicadas | Ninguno para la puntuación |
| R13 | El grader no puede crear procesos; reintento interpretado más amplio | No observado |
| R14 | Límite de 150 s por ejecución al calificar | Una solución correcta muy lenta quedaría como «tiempo» con la máquina cargada |
| R15, R17, R18, R20, R24 | Sandbox del grader: denegar por defecto, revisar lo que conceden los perfiles base y fallar si cambian | Tras una actualización de macOS puede dejar de calificar (a propósito) |
| R16, R22 | Sandbox de la ejecución: denegar por defecto, sin señales ni lectura de `/Users` fuera de lo permitido | Alguna herramienta legítima del modelo fallaría |
| R19 | Una ronda del grader se comprobó con muestra de 32 y no con la calibración entera | Cubierto después por la calibración completa |
| R21 | El proxy responde 413 a cuerpos de más de 16 MiB y solo registra lo reenviado | Conservador |
| R23, R36 | Se permitió arrancar `pi` real sin modelo real | Ninguno |
| R25 | Sin `--tools` cuando el preset no fija herramientas | Una rama puede tener más herramientas que las cuatro básicas |
| R26 | Claves desconocidas en un preset usado son error | Un preset válido podría rechazarse |
| R27 | Solo se copian los ajustes de `pi` de una lista corta | Algún ajuste del usuario no se refleja |
| R28 | Extensiones y skills solo desde las carpetas de `pi` | Un preset que apunte fuera se rechaza |
| R29, R30, R31 | La ejecución no puede bloquear archivos; limpieza hecha en Node; rutas absolutas a los programas | Una herramienta que ponga permisos extendidos fallaría |
| R32 | Se acepta que una llamada de bajo nivel aún puede dejar una carpeta que no se borra | Una carpeta suelta |
| R33 | Solo bloquea lo que permite escapar, falsea o pierde resultados, o daña la máquina | Quedan residuos, listados abajo |
| R34 | Revisión más exigente solo para el conductor | Un defecto llegaría a la revisión final |
| R35 | Adelantar las comprobaciones con GPU | Esperar a la GPU |
| R37, R41 | La comprobación B queda sin construir | Lo publicado puede diferir del uso habitual con `ollama launch pi` |
| R38 | Construir el conductor sin esperar la fase 0 real | No hizo falta rehacer nada |
| R39 | La ejecución no puede borrar ni renombrar sus propias carpetas raíz | Un modelo que lo intente recibe un error |
| R40 | No exigir las herramientas básicas cuando no se pasa `--tools` | No se notaría si faltara una |
| R42, R46 | Algunas correcciones se revisaron junto con otra revisión o leyendo el cambio | Un defecto se habría mirado una sola vez |
| R43 | El hash identifica al banco por `src/`, `bin/` y el lockfile, no por el commit | Un cambio en `scripts/` o `experiments/` no recogido en el manifiesto pasaría |
| R44 | El informe genera además una carpeta publicable sin datos privados | Algo más de lo que pedía el plan |
| R45 | El orden de las ramas alterna por tarea y repetición | Se aparta de la redacción del plan |
| R47 | La última corrección (un mensaje de caída que faltaba) tiene prueba pero no otra revisión | Un defecto en esa línea no se habría visto |

## Residuos conocidos y aplazados

Los que afectan a cómo se leen los resultados están además en «Límites conocidos» del [README](../README.md).

- **Suite:** datos remotos mal formados dan errores sin traducir; marcado HTML no previsto se importa sin aviso; quedan carpetas `.partial-*` si se mata la importación.
- **Grader:** una solución puede falsificar las marcas (hay comprobación manual antes de publicar); sin límite de memoria; la lista de bibliotecas gráficas denegadas es específica de Java 8.
- **Sandbox:** cada rama puede leer todos los paquetes de `pi`; son visibles `/etc`, los nombres de otros procesos e identidad de la máquina; el puerto permitido cubre cualquier dirección local; ciertos manifiestos del sistema bajo `Preboot` son legibles.
- **Proxy:** `/v1/models` muestra otros nombres de modelo; el resto del cuerpo de la petición se reenvía tal cual.
- **Conductor:** un proceso que borre su entorno y salga de la carpeta no se encuentra; `sessions/` podría cambiarse por un enlace; un trabajo en segundo plano podría escribir la solución justo después de terminar.
- **Métricas:** turnos y tiempo de modelo incluyen reintentos; `skills_read` es aproximado; lo cargado se juzga al final de la ejecución.
- **Comprobaciones previas:** una carpeta enlazada dentro de una skill se identifica solo por el enlace; no se incluyen dependencias instaladas fuera del paquete; el manifiesto lista cuatro herramientas para `superpowers` aunque no se limita; los ajustes se releen en cada ejecución sin volver a compararlos.
- **Ejecución:** sin tope total al tiempo de calificación; no se conserva nada de los intentos fallidos; una caída del banco puede dejar procesos; un Ollama colgado queda como `sin_tiempo`; un modelo cargado y descargado dentro de una ejecución no se ve; si Ollama no responde justo al terminar, esa ejecución se repite; escrituras no del todo a prueba de disco lleno o corte de luz.
- **Caídas del motor:** algún texto reconocido (`Compute error.`) quizá no llegue nunca en esa forma; un modelo escrito sin etiqueta en el experimento se confundiría con «otro modelo».
- **Informe:** la mediana de bytes compara conjuntos de problemas distintos (va rotulada); los nombres de herramientas de la sesión llegan al resumen sin filtrar; el CSV local de un ensayo no lleva marca.
