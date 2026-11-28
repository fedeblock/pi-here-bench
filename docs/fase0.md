# Fase 0: comprobaciones de extremo a extremo

`scripts/probe.mjs` recorre por primera vez el camino completo: `pi --mode rpc` dentro del sandbox de la corrida, el intermediario y Ollama. Hace dos comprobaciones:

- **A, `pi` en el sandbox.** Hace una corrida por brazo del experimento `superpowers-contra-bare`, primero `bare` y después `superpowers`, con el prompt `Write the text ok to ./a.txt and stop.`.
- **C, `abort` corta la generación.**

La comprobación B, la equivalencia con `ollama launch pi`, queda para después de que A pase con el modelo real.

```
node scripts/probe.mjs [--upstream <url>] [--only A|C] [--model <nombre>]
```

- `--upstream` es el Ollama al que el intermediario reenvía. Por defecto es el real, `http://127.0.0.1:11434`.
- `--model` admite el nombre con o sin `ollama/`. Por defecto usa el del experimento, `qwen3.8-pi-adapted:q8_0`.
- Cada comprobación imprime `PASS`, `FAIL` o `INCONCLUSIVE` con la evidencia.
- El código de salida es 0 si no hubo ningún `FAIL`, 1 si hubo alguno y 130 si la sonda se interrumpió.

Todo queda en `results/probe/<fecha>/`, que está en `.gitignore`:

| Archivo | Contenido |
|---|---|
| `probe.log` | Lo que se imprimió |
| `summary.json` | Los veredictos |
| `<corrida>/argv.json` | La orden lanzada |
| `<corrida>/events.jsonl` | Los eventos y las respuestas RPC |
| `<corrida>/stderr.txt` | La salida de error de `pi` |
| `<corrida>/proxy.jsonl` | El registro del intermediario. Está fuera de la carpeta de la corrida, así que la corrida no puede escribirlo |
| `<corrida>/sessions/` | Copia de la sesión de `pi`, solo archivos regulares |

## Qué hace

Antes de arrancar `pi`, la sonda:

1. lee `/api/show`;
2. precarga el modelo (`warm`: `/api/generate` sin prompt);
3. toma de `/api/ps` el contexto efectivo, que pasa a la copia de `models.json` de la corrida.

Cada arranque de `pi` tiene su propia `RunEnv`. Los diálogos `select`, `confirm`, `input` y `editor` se responden como cancelados.

Al terminar cada arranque, la sonda limpia en este orden:

1. Mata el grupo de procesos de `pi`.
2. Busca con `lsof -d cwd` los procesos cuya carpeta de trabajo está dentro de la carpeta de la corrida, solo esos, y los mata. Así caen los hijos de `bash`, que salen del grupo de `pi`.
3. Copia la sesión.
4. Borra la carpeta, y solo si ya no queda ningún proceso dentro.

Un `Ctrl-C` o un `SIGTERM` hace la misma limpieza, cierra el intermediario y sale con 130.

**A** pasa por brazo si se cumplen todas estas condiciones:

- `get_state` da el proveedor `ollama` y el modelo pedido;
- el razonamiento es el del brazo;
- llega `agent_settled` en 10 min o menos;
- `./a.txt` es un archivo regular con el texto `ok`;
- las skills de `<available_skills>` son exactamente las declaradas por el brazo, tanto en la sesión (repasando sus mensajes de sistema en orden) como en la primera petición que pasó por el intermediario.

**C** hace la corrida `bare` con un prompt de respuesta larga, sin herramientas.

1. A los 17 s toma una muestra de 2 s de la actividad del modelo:
   - CPU por el tiempo de CPU consumido, no por el `%CPU` de `ps`, que es un promedio con retardo;
   - la utilización de la GPU (`ioreg`, `IOAccelerator`, sin `sudo`).
2. A los 20 s envía `clear_queue` y `abort` (con 10 s de espera) y mata el grupo.
3. Pregunta al intermediario si queda ocioso (`waitIdle(10000)`).
4. Repite la muestra cada segundo durante 10 s, y toma al menos una aunque `abort` haya tardado.

Antes de cargar nada, la sonda comprueba que el modelo esté en `~/.pi/agent/models.json`. El proceso del modelo es el que escucha en el puerto de `--upstream` más sus descendientes, según `lsof` y `ps`. A Ollama no se le pregunta nada.

La GPU es de toda la máquina, así que solo cuenta cuando quien escucha es Ollama. El veredicto:

| Caso | Veredicto |
|---|---|
| El intermediario no queda ocioso | `FAIL` |
| Lo que estaba activo antes (≥ 20 %) no baja de 20 % en 10 s o menos | `FAIL` |
| La muestra de antes no muestra actividad, no hay proceso que medir, o a los 20 s no había petición en curso | `INCONCLUSIVE` |
| En otro caso | `PASS` |

## Ensayo con un Ollama falso (2026-11-28)

`test/fake-ollama.mjs` sirve `/api/show`, `/api/ps`, `/api/generate`, `/v1/models` y `/v1/chat/completions` en streaming. Elige la respuesta según la conversación:

- Si el prompt pide contar hasta 100000, primero llama a `bash` para dejar un `sleep 300` en otro grupo de procesos. Después responde sin fin, despacio y gastando CPU, hasta que el cliente cierra.
- En cualquier otro caso llama a la herramienta `write` de `pi` para crear `./a.txt` con `ok`. Con el resultado de la herramienta responde `Done.`.

Las órdenes, con el `pi` real (1.6.1) dentro del sandbox, la carpeta de configuración temporal y `PI_OFFLINE=1`:

```
node test/fake-ollama.mjs --log <scratch>/fake.jsonl      # imprime {"port":N,...}
node scripts/probe.mjs --upstream http://127.0.0.1:N
```

Resultado: 14 PASS, 0 FAIL, 0 INCONCLUSIVE.

- **A/bare y A/superpowers:** pasaron todas las comprobaciones.
  - `get_state` da `ollama` / `qwen3.8-pi-adapted:q8_0` y razonamiento `medium`.
  - `agent_settled` llegó en unos 0,2 s.
  - `a.txt` contiene `"ok"`.
  - Skills con `bare`: ninguna. Con `superpowers`: las siete declaradas (using-superpowers, brainstorming, writing-plans, executing-plans, test-driven-development, systematic-debugging, verification-before-completion), tanto en la sesión como en la petición.
- **C:**
  - Antes de `abort`, la CPU del falso estaba al 74 % y había 1 petición en curso.
  - `clear_queue` y `abort` respondieron al instante.
  - El intermediario quedó ocioso en 0,0 s.
  - El falso registró el cierre de su conexión en el mismo momento (`chat_closed`).
  - La CPU bajó a 0–12 % en la primera muestra, a 1,2 s.
  - La GPU figura como no atribuible, porque quien escucha es `node`.
  - La limpieza mató el `sleep 300`, que estaba en su propio grupo de procesos.
- **`Ctrl-C`:** se probó como lo envía una terminal, con la señal a todo el grupo de procesos de la sonda (`kill -INT -- -<pgid>`). Se pulsó varias veces seguidas, a los 8 s y a los 18 s de C (en este segundo caso durante la muestra de CPU), con el `sleep 300` vivo. En los dos casos la sonda salió con 130, el barrido mató el `sleep 300` y no quedaron procesos ni carpetas en `/private/tmp/pi-here-bench`. Las órdenes auxiliares (`lsof`, `ps`, `ioreg`) ignoran la señal. Si una muere de todos modos, el barrido cuenta como desconocido y la carpeta no se borra.
- **Sandbox:** no hubo que ampliar nada. Las denegaciones del registro del sistema durante el ensayo fueron todas inocuas para la corrida:
  - preferencias de usuario;
  - `.CFUserTextEncoding`;
  - `/dev/dtracehelper`;
  - `.agents/skills` en las carpetas superiores;
  - `launchservicesd`;
  - y la creación de `~/.pi/agent/install/update.lock`. Es la limpieza de la instalación gestionada que `pi` intenta al arrancar (`cleanupManagedInstall`), cuyo error ignora. Debe seguir negada: la corrida no escribe bajo `~/.pi`.
- **Petición de `pi`:** este dato es de `pi`, no del modelo. Con `medium` envía `reasoning_effort: "medium"`, `max_completion_tokens: 16384`, `stream_options.include_usage` y `store: false`. No envía parámetros de muestreo.

## Qué queda por comprobar con el modelo real

Esta lista se escribió antes de la sonda real. Sus resultados están en «Resultados con el modelo real», al final. La comprobación B sigue pendiente.

Nada de lo anterior dice algo del modelo real. Falta ver:

- si el modelo real escribe `a.txt` y si termina en menos de 10 min con `medium`;
- si Ollama acepta la petición de `pi` tal como llega por el intermediario;
- si `/api/ps` informa `context_length` con el nombre exacto del modelo;
- en C:
  - qué procesos cuelgan de `ollama serve`;
  - si su CPU o la GPU muestran actividad mientras genera, porque en Apple Silicon la CPU del proceso puede quedarse baja;
  - si dejan de trabajar en 10 s o menos tras `abort`, o si Ollama sigue generando después de que se cierra la conexión.
- La GPU se mide en toda la máquina: otro programa que la use durante C puede dar un falso `FAIL`.
- Los pasos 2 a 6 de la tarea 8, con B incluida.

## Orden para la sesión del usuario

**La sonda carga el modelo** (`warm`). Solo se ejecuta con la GPU libre y después de que el usuario lo confirme. Ningún otro programa debe estar usando Ollama ni la GPU:

```
cd pi-here-bench   # la carpeta del proyecto
node scripts/probe.mjs
```

La comprobación A con el modelo real puede tardar varios minutos por brazo, y C unos 40 s. Si A falla por el sandbox, mira las denegaciones de ese momento con `log show --last 5m --style compact --predicate 'sender == "Sandbox"'`. Amplía `defaultReadAllow` con la ruta mínima de lectura y anótala aquí. Una escritura fuera de la corrida nunca se concede.

## Resultados con el modelo real (2026-11-28)

Sonda sobre una copia del commit `a78a4a1`, con `pi` 1.6.1 y Ollama 0.40.19 (la versión de Ollama es la que estaba instalada; los registros de la sonda no la guardan). Registros en `results/probe/real-2026-11-28T13-11-43Z/`, fuera del repositorio. Las comprobaciones fueron A y C. **La comprobación B, la equivalencia con `ollama launch pi`, no se hizo.**

**Resultado: 14 PASS, 0 FAIL, 0 INCONCLUSIVE**, sin interrupción.

**Modelo**, `ollama/qwen3.8-pi-adapted:q8_0`:

- cuantización `Q8_0`;
- parámetros de `/api/show`: `num_ctx 65536`, `temperature 0.8`, `top_p 1`;
- contexto efectivo en `/api/ps`: 65536, informado con el nombre exacto del modelo;
- digest `947288dddd3bdd547a16c77c47164fb3b3801adbb607ccbf35204685f4e2e197`.

**A, `pi` en el sandbox.** Pasaron las seis comprobaciones de cada brazo.

| | `bare` | `superpowers` |
|---|---|---|
| `get_state` | `ollama`, el modelo pedido, razonamiento `medium` | igual |
| `agent_settled` | 13,6 s | 21,4 s |
| `./a.txt` | contiene `ok` | contiene `ok` |
| Skills, en la sesión y en la primera petición | ninguna | las siete declaradas |
| Peticiones al modelo | 2 | 3 |

Las siete skills: using-superpowers, brainstorming, writing-plans, executing-plans, test-driven-development, systematic-debugging y verification-before-completion.

**C, `abort` corta la generación.**

- Los procesos del modelo fueron `ollama serve` y su hijo `llama-server`.
- Antes de `abort` (a los 20 s): CPU 9,8 %, GPU 99 %, 1 petición en curso. Con este modelo la actividad se ve en la GPU, no en la CPU.
- `clear_queue` y `abort` respondieron al instante.
- El intermediario quedó sin peticiones en 0,0 s.
- A 1,2 s: CPU 0 %, GPU 98 %. A 2,4 s: CPU 0 %, GPU 0 %. La GPU se mide en toda la máquina.

**Petición de `pi`**, igual en las seis que pasaron por el intermediario (A y C):

- `reasoning_effort: "medium"`;
- `max_completion_tokens: 16384`;
- `stream: true`, `stream_options.include_usage` y `store: false`;
- sin `temperature` ni `top_p`: se aplican los del Modelfile;
- herramientas `read`, `bash`, `edit` y `write`, también en el brazo `superpowers`.

Ollama aceptó las peticiones tal como llegaron por el intermediario. La salida de error de `pi` quedó vacía en las tres corridas.
