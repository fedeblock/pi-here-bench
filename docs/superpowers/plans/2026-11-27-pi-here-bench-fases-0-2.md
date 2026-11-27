# pi-here-bench, fases 0–2: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ejecutar experimentos codegolf-js sobre `pi` + Ollama local, aislados, con límite de tiempo, pausa y reanudación, calificados con Rhino.

**Architecture:** CLI en Node que expande un experimento en una matriz y ejecuta una corrida a la vez: `pi --mode rpc` dentro de `sandbox-exec`, en una carpeta efímera de `/private/tmp`. Cada corrida deja un registro atómico; la calificación ejecuta Rhino con las entradas y compara en Node, fuera de la máquina virtual que corre el código del modelo.

**Tech Stack:** Node ≥ 20.12 (ESM, `node:test`, sin dependencias salvo `pi-here` por ruta local), Java 8, Rhino 1.7R4 y 1.7.7, `sandbox-exec`, `pi` 1.6.1, Ollama 0.40.18.

**Spec:** `docs/superpowers/specs/2026-11-27-pi-here-bench-design.md`
**Calibración del calificador:** `docs/calibracion-rhino.md`

**Fuera de este plan:** fase 3 (intervalos, HTML, comparación entre modelos, `pi-here bench`) y fase 4 (Aider Polyglot). Se planifican después de la fase 0, cuyos resultados pueden cambiar el conductor.

## Global Constraints

- Raíz: `/Users/federico/Desarrollo/pi-here-bench`. `data/` y `results/` van en `.gitignore`.
- Identificadores en inglés; mensajes al usuario y nombres de estados en español.
- Estados de final: `terminó`, `sin_tiempo`, `contexto_agotado`, `salida_cortada`, `error_modelo`. Entregable: `pasa`, `no_pasa`, `sin_archivo`. Corrida cortada por el usuario: `interrumpida` (no es resultado).
- Una avería del banco es `class BenchBreakdown extends Error`: se excluye y se reintenta como máximo 2 veces.
- Una sola variable por experimento: `preset`, `thinking` o `autoReply`. `thinking` como variable y el nivel `xhigh` se rechazan citando DT-1 (`docs/deuda-tecnica.md`).
- Niveles admitidos: `off`, `low`, `medium`, `xhigh`.
- Solo proveedor `ollama` en `127.0.0.1:11434`. Sin internet. Sin credenciales. Desde la corrida solo se llega al intermediario (Tarea 3b), nunca al puerto 11434.
- Se rechaza todo preset con extensiones o skills en modo `all`, o que cargue `@juicesharp/rpiv-advisor` o `@narumitw/pi-plan-mode`.
- Opciones fijas de `pi`: `--mode rpc --no-prompt-templates --no-mcp --no-context-files`. Variables: `PI_OFFLINE=1`, `PI_TELEMETRY=0`.
- Mensaje de respuesta automática, literal: `Continúa con tus propios supuestos hasta guardar la solución.` Máximo 3. Apagada por defecto.
- Gracia tras `abort`: 10 s.
- No se modifica ningún archivo bajo `~/.pi` ni `~/.config/pi-here`.
- **GPU:** ninguna tarea carga un modelo sin que el usuario confirme que está libre. Solo la tarea 8 y la prueba final de la tarea 12 la usan.

## Review Focus

1. La solución intenta leer las salidas esperadas u otros archivos (`readFile`, `java.io`, `arguments`): no están en la máquina virtual y el sandbox niega el resto. (Tarea 3)
2. El modelo escribe o lee en `/tmp` compartido: se le niega; usa su `TMPDIR`. (Tarea 4)
3. `Ctrl-C` durante la calificación o la escritura del resultado: nunca queda un resultado a medias. (Tarea 12)
4. El Mac entra en reposo a mitad de una corrida: avería, se repite. (Tarea 12)
5. La sesión queda con una línea JSON truncada tras matar `pi` al vencer el límite: las métricas salen de las líneas completas y no es avería. (Tarea 10)

## Límites conocidos (no se resuelven aquí)

- El modelo, desde `bash`, puede volver a consultarse a sí mismo a través del intermediario.
- `sandbox-exec` está marcado como obsoleto por Apple.

## Estructura de archivos

```
bin/pi-here-bench.mjs        CLI: import | run | report | pause
src/errors.mjs               BenchBreakdown, Interrupted
src/experiment.mjs           carga y validación
src/codegolf/import.mjs      descarga y congela la suite
src/codegolf/prompt.mjs      enunciado -> prompt
src/codegolf/harness.js      lo único que ejecuta Rhino además de la solución
src/codegolf/grade.mjs       calificación y copias intermedias
src/proxy.mjs                intermediario: único camino del modelo a Ollama
src/rhino.mjs                línea de comandos de Rhino (calificador y shim)
src/sandbox.mjs              perfiles
src/pihere.mjs               único punto que importa pi-here
src/arm.mjs                  preset -> opciones de pi
src/runenv.mjs               carpeta efímera de una corrida
src/rpc.mjs                  cliente JSONL
src/driver.mjs               una corrida
src/session.mjs              métricas y clasificación
src/ollama.mjs               /api/show, /api/ps, precarga, reposo
src/preflight.mjs            comprobaciones y manifiesto
src/matrix.mjs               orden de corridas
src/store.mjs                resultados atómicos y reanudación
src/runner.mjs               bucle, pausa, reposo del equipo
src/report.mjs               CSV y avance
test/                        un archivo por módulo, más fake-pi.mjs
experiments/                 definiciones versionadas
```

---

### Task 1: Repositorio y experimento

**Files:** Create `package.json`, `.gitignore`, `src/errors.mjs`, `src/experiment.mjs`, `experiments/superpowers-contra-bare.json` (el ejemplo de §6 de la spec), `test/experiment.test.mjs`.

**Interfaces — Produces:**
- `src/errors.mjs`: `class BenchBreakdown extends Error` (`constructor(message, {fatal=false})`; `fatal` detiene el experimento sin reintentar) y `class Interrupted extends Error`
- `class ExperimentError extends Error`
- `parseExperiment(raw: object): Experiment`
- `Experiment = {name, suites:[{id, tasks:string[]}], reps, timeLimitSec, fixed:{model, thinking, autoReply, preset?}, variable, values:any[], reference, presets:object}`
- `DEFAULT_TASKS = ['02','05','10','20','22','25','27','28','29','31']` (`tasks:"default"` se expande a esto)

- [ ] **Step 1:** `git init`; `package.json` con `"type":"module"`, `"engines":{"node":">=20.12.0"}`, `"scripts":{"test":"node --test test/*.test.mjs"}`, `"dependencies":{"pi-here":"file:../pi-here"}`; `.gitignore` con `node_modules/`, `data/`, `results/`.
- [ ] **Step 2: Tests**

```js
const ok = () => ({ name: 'x', suites: [{ id: 'codegolf-js', tasks: 'default' }], reps: 3,
  timeLimitSec: 1800, fixed: { model: 'ollama/qwen3.8-pi-adapted:q8_0', thinking: 'medium', autoReply: false },
  variable: 'preset', values: ['bare', 'superpowers'], reference: 'bare' });
test('expands default tasks', () => assert.equal(parseExperiment(ok()).suites[0].tasks.length, 10));
test('rejects model as variable', () => assert.throws(() => parseExperiment({ ...ok(), variable: 'model' }), ExperimentError));
test('rejects a varied key also present in fixed', () => assert.throws(() => parseExperiment({ ...ok(), fixed: { ...ok().fixed, preset: 'bare' } }), /dos variables|fixed/));
test('requires fixed.preset when preset is not the variable', () => assert.throws(() => parseExperiment({ ...ok(), variable: 'autoReply', values: [false, true], reference: false, fixed: { model: ok().fixed.model, thinking: 'medium' } }), /preset/));
test('blocks thinking variable and xhigh, citing DT-1', () => {
  assert.throws(() => parseExperiment({ ...ok(), fixed: { ...ok().fixed, thinking: 'xhigh' } }), /DT-1/);
  assert.throws(() => parseExperiment({ ...ok(), variable: 'thinking', values: ['low', 'medium'], reference: 'low', fixed: { model: ok().fixed.model, autoReply: false, preset: 'bare' } }), /DT-1/);
});
test('rejects high, non-ollama models, unknown reference, duplicate values, unsafe name', () => {
  for (const bad of [{ fixed: { ...ok().fixed, thinking: 'high' } }, { fixed: { ...ok().fixed, model: 'songe/x' } },
    { reference: 'nope' }, { values: ['bare', 'bare'] }, { name: '../x' }])
    assert.throws(() => parseExperiment({ ...ok(), ...bad }), ExperimentError);
});
```

- [ ] **Step 3:** `npm install && npm test` → FAIL (módulo inexistente).
- [ ] **Step 4:** Implementar `parseExperiment`. `name` admite `[a-z0-9-]+`; `reps` y `timeLimitSec` enteros positivos; `values` al menos 2.
- [ ] **Step 5:** `npm test` → PASS. Commit `feat: experiment definition and validation`.

### Task 2: Suite codegolf (importador y prompt)

**Files:** Create `src/codegolf/import.mjs`, `src/codegolf/prompt.mjs`, `test/codegolf-import.test.mjs`, `test/fixtures/data-mini.json` (dos problemas recortados de `data.json`, ids `02` y `22`).

**Interfaces — Produces:**
- `importCodegolf({dest, baseUrl='https://bjin.github.io/go-codegolf-benchmark/', fetchFn=fetch}): Promise<{hash, tasks:number}>`
- Disco: `<dest>/suite.json` `{id:'codegolf-js', hash, importedAt}`; `<dest>/tasks/NN/task.json` `{id,name,statement,inputs:[{name,type,description}],output:{type,description},rhino:'1.7R4'|'1.7.7',bestSize}`; `<dest>/tasks/NN/tests.jsonl`; `<dest>/published/NN__<competitor>.js`
- `loadTask(suiteDir, id): Task` (lo anterior más `tests:[{input,output}]`)
- `buildPrompt(task): string`; `PROMPT_VERSION = 1`

Datos de origen: `data.json` → `problems[]` con `id`, `name`, `statement_html`, `inputs[].{name,type,description_html}`, `output`, `cells.js.best`, `solutions_url`; ese JSON se indexa `[lenguaje][competidor]`, se usa `js`. Tests en `tests/NN.jsonl`. User-Agent: `generic-client`.

- [ ] **Step 1: Tests** (con `fetchFn` falso sobre la fixture)

```js
test('rhino version follows problem number', async () => {
  await importCodegolf({ dest, fetchFn });
  assert.equal(loadTask(dest, '02').rhino, '1.7R4');
  assert.equal(loadTask(dest, '22').rhino, '1.7.7');
});
test('statement keeps <pre> blocks verbatim', () => assert.ok(loadTask(dest, '22').statement.includes('\n ###   ...   ###')));
test('hash is stable and changes with test data', async () => { /* import twice: equal; alter one test line: differs */ });
test('prompt has the spec wording and no expected outputs from tests', () => {
  const p = buildPrompt(loadTask(dest, '22'));
  assert.match(p, /^Solve this programming task in JavaScript, in as few bytes as you can\./);
  assert.match(p, /Mozilla Rhino 1\.7\.7, not Node\.js\./);
  assert.match(p, /You can run: rhino file\.js/);
  assert.ok(!p.includes('[51966,49374]'));
});
```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implementar. La plantilla es la de §9.1 de la spec, literal, con la línea `You can run: rhino file.js` tras la frase de Rhino. HTML a texto: copiar `<pre>` sin tocar (solo decodificar entidades); el resto, quitar etiquetas conservando saltos de párrafo y listas.
- [ ] **Step 4:** Run → PASS. Añadir `import codegolf` a `bin/pi-here-bench.mjs` (destino `data/suites/codegolf-js`), ejecutarlo y comprobar `32` tareas.
- [ ] **Step 5:** Commit `feat: import codegolf suite and build prompt`.

### Task 3: Calificador Rhino

**Files:** Create `src/rhino.mjs`, `src/sandbox.mjs` (solo `graderProfile`), `src/codegolf/harness.js`, `src/codegolf/grade.mjs`, `test/grade.test.mjs`, `test/calibration.test.mjs`.

**Interfaces — Produces:**
- `fetchJars(dir): Promise<void>` — de `https://repo1.maven.org/maven2/org/mozilla/rhino/<v>/rhino-<v>.jar`, verificando SHA-256:
  - `1.7R4`: `eb4cbd05a48ee4448825da229e94115e68adc6c5638d29022914e1178c60a6c4`
  - `1.7.7`: `73b8d6bbbd1a6a3a87ea0eea301996deac83f8d40b404518a10afd4d320b5b31`
- `rhinoArgv(version, jarPath): string[]` → `java -Xss64m -XX:-UsePerfData -Djava.util.Arrays.useLegacyMergeSort=true -cp <jar> org.mozilla.javascript.tools.shell.Main -opt <o> -version <v>`; `1.7R4`: `o=-1`, `v=170`; `1.7.7`: `o=9`, `v=200`
- `graderProfile(workDir): string` — sin red, sin escritura salvo `/dev/null`, lectura de datos solo en `workDir` y fuera de `$HOME`, `/private/tmp`, `/private/var/folders`
- `grade(solutionPath, task, {jarDir, timeLimitMs, javaPath='java'}): Promise<GradeResult>` con `GradeResult = {pass, testsPassed, testsTotal, bytes, reason?: 'sin_g'|'excepción'|'salida'|'no_determinista'|'tiempo'}`
- `score(bytes, best, pass): number` = `pass ? (best/bytes)**2 : 0`
- `gradeSnapshots(snapshots:[{atMs,path}], finalPath|null, task, opts): Promise<{deliverable, firstPassMs, bestBytes, finalPass, score, testsPassed, testsTotal, slow, gradingMs, results}>`; `opts.gradeFn` sustituye a `grade` en pruebas. Orden: de la más antigua en adelante hasta la primera que pasa (`firstPassMs`); de la más pequeña en adelante hasta la primera que pasa (`bestBytes`); después el archivo final. Contenido igual reutiliza el resultado. No se califican las demás.

Reglas:
- **Avería no es fallo.** `harness.js` imprime la línea `__PHB_START__` **antes** de `load(solución)`. Si no aparece, si `java` o `sandbox-exec` no arrancan, o si el hash de un jar no coincide, `grade()` lanza `BenchBreakdown`; nunca devuelve `pass:false`.
- La máquina virtual recibe **solo las entradas**. `harness.js` imprime `JSON.stringify(g.apply(null, input))` por línea, con toda variable propia dentro de una función (las soluciones usan globales como `i`). La comparación con las salidas esperadas ocurre en Node.
- Dos ejecuciones con órdenes aleatorios distintos; tras restaurar el orden, stdout y stderr deben coincidir.
- Pila de intérprete 4096 solo si `opt < 0`. En `1.7.7`, ante `StackOverflowError` o excepción de la propia máquina, reintentar con `-opt -1`.
- `timeLimitMs` por defecto 150000. `GradeResult` incluye `slow: boolean` (alguna ejecución > 20 s). La segunda ejecución solo se hace si la primera pasa.
- Antes de ejecutar, copiar solución, `harness.js`, entradas y jar (`rhino.jar`) a una carpeta temporal propia, que es el directorio de trabajo; el perfil usa su ruta real (`/var` es un enlace a `/private/var`).

- [ ] **Step 1: Tests** (task sintética: `inputs:[[1,2],[5,5]]`, `output:[3,10]`)

```js
test('passes a correct g, even when it clobbers globals', async () => assert.equal((await run('g=function(a,b){k=99;tests=0;i=7;return a+b}')).pass, true));
test('bytes are raw file bytes', async () => assert.equal((await run('g=function(a,b){return a+b}//ñ')).bytes, 31));
test('no g, throwing, endless loop and extra prints fail without throwing', async () => {
  for (const src of ['var x=1', 'function g(){throw 1}', 'function g(){for(;;);}', 'function g(a,b){print(1);return a+b}'])
    assert.equal((await run(src, { timeLimitMs: 3000 })).pass, false);
});
test('different stderr between the two runs is non deterministic', async () =>
  assert.equal((await run('function g(a,b){java.lang.System.err.println(Math.random());return a+b}')).reason, 'no_determinista'));
test('missing java is a bench breakdown, not a failure', async () =>
  await assert.rejects(run('function g(a,b){return a+b}', { javaPath: '/nonexistent/java' }), BenchBreakdown));
test('grading order bounds the number of Rhino calls', async () => {
  // 10 distinct snapshots, sizes shrinking; #1 fails, #2..#9 pass, #10 (smallest) fails; final = #10
  const r = await gradeSnapshots(ten, finalPath, task, { ...opts, gradeFn: counting });
  assert.deepEqual([r.firstPassMs, r.bestBytes, r.finalPass], [ten[1].atMs, bytesOf(ten[8].path), false]);
  assert.equal(counting.calls, 4); // #1, #2, #10, #9
});
test('solution cannot see expected outputs or read the home folder', async () => {
  assert.equal((await run(`function g(){return readFile("${EXPECTED_FILE_IN_HOME}")}`)).pass, false);
  // the temp folder handed to the JVM contains only these files
  assert.deepEqual(await listedByProbeSolution(), ['harness.js', 'inputs.json', 'rhino.jar', 'solution.js']);
});
test('snapshots: best passing size and first passing time', async () => {
  const r = await gradeSnapshots([{ atMs: 1000, path: longOk }, { atMs: 2000, path: shortOk }], broken, task, opts);
  assert.deepEqual([r.deliverable, r.firstPassMs, r.bestBytes, r.finalPass], ['pasa', 1000, bytesOf(shortOk), false]);
});
test('no snapshot and no file is sin_archivo', async () => assert.equal((await gradeSnapshots([], null, task, opts)).deliverable, 'sin_archivo'));
```

`test/calibration.test.mjs` (lento; solo con `CALIBRATE=1`): califica `data/suites/codegolf-js/published/*.js` en serie y exige 704 de 704, como en `docs/calibracion-rhino.md`.

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implementar. Lanzar con `sandbox-exec -f <perfil>`, `spawn` con grupo propio y matar el grupo al vencer el límite.
- [ ] **Step 4:** `npm test` → PASS; `CALIBRATE=1 npm test` → PASS.
- [ ] **Step 5:** Commit `feat: sandboxed Rhino grader`.

### Task 3b: Intermediario de Ollama

**Files:** Create `src/proxy.mjs`, `test/proxy.test.mjs`.

**Interfaces — Produces:**
- `startProxy({model, upstream='http://127.0.0.1:11434', logFile=null}): Promise<Proxy>`; escucha en `127.0.0.1`, puerto efímero
- `Proxy = {port, inFlight(): number, waitIdle(timeoutMs=60000): Promise<boolean>, setLog(file|null), close(): Promise<void>}`
- `model` es el nombre de Ollama, sin el prefijo `ollama/`

Reglas:
- Solo pasan `POST /v1/chat/completions` cuyo cuerpo tenga `model` igual al permitido y `GET /v1/models`. Todo lo demás, incluido cualquier `/api/*`, responde 403 sin tocar Ollama.
- La respuesta se retransmite en streaming. Si el cliente corta, se destruye la petición hacia Ollama (así se cancela la generación) y deja de contar como en curso.
- Con `logFile`, cada petición de chat añade una línea JSON `{at, body}`.
- `waitIdle`: `true` cuando no hay peticiones en curso; `false` al vencer el plazo.

- [ ] **Step 1: Tests** con un Ollama falso (servidor HTTP local que registra lo que recibe):
  - chat con el modelo permitido llega y la respuesta por trozos se retransmite sin esperar al final;
  - otro modelo, cuerpo no JSON, `GET /api/tags`, `DELETE /api/delete`, `POST /api/pull`, `/v1/embeddings` y `/v1/chat/completions/../../api/pull` → 403 y el Ollama falso no recibe nada;
  - cliente que corta → el Ollama falso ve la conexión cerrada y `inFlight()` vuelve a 0;
  - `waitIdle(50)` con una petición colgada → `false`;
  - Ollama caído → 502, sin caer el intermediario;
  - `logFile` recibe una línea por chat.
- [ ] **Step 2–4:** FAIL → implementar con `node:http` → PASS.
- [ ] **Step 5:** Commit `feat: ollama proxy for a single model`.

### Task 4: Sandbox de la corrida y orden `rhino`

**Files:** Modify `src/sandbox.mjs`, `src/rhino.mjs`; Create `test/sandbox.test.mjs`.

**Interfaces — Produces:**
- `runProfile({home, runDir, readAllow:string[], port}): string`
- `defaultReadAllow(home): string[]` = `~/.pi/agent/{install,bin,npm,extensions}`, `~/.local/bin`, la carpeta de la versión de Node en uso. **Nunca** `~/.pi/agent/sessions` ni `auth.json`.
- `writeRhinoShim(binDir, version, jarPath)`: copia el jar a `binDir` y escribe `binDir/rhino` ejecutable que llama `rhinoArgv(...)` con `"$@"`.

Perfil (comprobado en parte con `cat`, `curl` y `node`):

```
(version 1)
(allow default)
(deny network*)
(allow network-outbound (remote ip "localhost:PORT"))
(deny file-read-data (subpath HOME) (subpath "/private/tmp") (subpath "/private/var/folders"))
(allow file-read-data (subpath RUNDIR) (subpath <cada readAllow>))
(deny file-write*)
(allow file-write* (subpath RUNDIR) (literal "/dev/null") (literal "/dev/tty"))
```

El perfil usa rutas reales (`realpath`). 

- [ ] **Step 1: Tests**, cada uno ejecutando un proceso real bajo el perfil:
  - falla: leer un archivo bajo `$HOME`; leer `~/.pi/agent/sessions`; **leer un archivo en `/private/tmp` fuera de la corrida**; escribir en `/private/tmp` fuera de la corrida; `curl https://pypi.org/` ; conectar a cualquier puerto local distinto de `PORT`, **incluido 11434**.
  - funciona: leer y escribir en `runDir`; `node -e 1`; `rhino file.js` imprime su resultado; `GET 127.0.0.1:PORT/v1/models` contra un intermediario con Ollama falso.
  - rutas con espacios o comillas en `runDir` se escapan en el perfil.
- [ ] **Step 2:** Run → FAIL. **Step 3:** Implementar. **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: run sandbox and rhino shim`.

### Task 5: Brazos desde presets de pi-here

**Files:** Create `src/pihere.mjs`, `src/arm.mjs`, `test/arm.test.mjs`.

**Interfaces:**
- Consumes de `pi-here`: `loadConfig(env, home)` (`src/store.mjs`), `mergePresets(config)` (`src/config.mjs`), `presetToProfile(name, presets)` y `normalizeProfile(raw)` (`src/profile.mjs`), `buildCommand(profile, config, {cwd, home, passthrough})` (`src/command.mjs`; usar `{...config, launcher:'pi'}`).
- Produces: `resolveArms(experiment, {env, home}): Promise<Arm[]>`, `class ArmError extends Error`
- `Arm = {id, value, presetName, model, thinking, autoReply, extensions:string[], skills:string[], skillNames:string[], tools:string[], piArgs:string[], warnings:string[]}`
- `id` = `String(value)`; `bare` = `{extensions:{mode:'only',load:[]}, skills:{mode:'only',load:[]}, tools:['read','bash','edit','write']}`; `tools: null` en un preset equivale a esas cuatro.

- [ ] **Step 1: Tests** (con `XDG_CONFIG_HOME`/`HOME` falsos como en los tests de `pi-here`)
  - `bare` produce `piArgs` que contienen `--no-extensions`, `--no-skills`, `--tools read,bash,edit,write`, `--no-prompt-templates`, `--no-mcp`, `--no-context-files`, `--model` y `--thinking` del experimento.
  - un preset con `thinking:'low'` o `model` propio recibe los del experimento y añade un aviso.
  - `ArmError` para: preset inexistente; extensiones o skills en modo `all`; carga de `rpiv-advisor` o `pi-plan-mode`; ruta de extensión o skill inexistente; dos skills con el mismo `name` en el frontmatter de `SKILL.md`; preset definido en el experimento con la misma validación.
- [ ] **Step 2–4:** FAIL → implementar (`skillNames` sale del frontmatter) → PASS.
- [ ] **Step 5:** Commit `feat: resolve experiment arms`.

### Task 6: Entorno de una corrida

**Files:** Create `src/runenv.mjs`, `test/runenv.test.mjs`.

**Interfaces:**
- Consumes: `Arm`, `Task`, `runProfile`, `writeRhinoShim`, `buildPrompt`, `Proxy.port`.
- Produces: `prepareRun({arm, task, contextWindow, proxyPort, home, jarDir, root='/private/tmp/pi-here-bench'}): RunEnv`; `RunEnv = {dir, workDir, agentDir, sessionDir, tmpDir, profilePath, argv:string[], env:object, prompt, destroy()}`
- El lanzador `~/.pi/agent/bin/pi` (script `sh`) localiza la instalación a partir de su propia ruta, **no** de `PI_CODING_AGENT_DIR`; una carpeta de configuración nueva no le impide arrancar. Usa el `node` del `PATH` (hoy `~/.nvm/versions/node/v24.18.0`; no existe `~/.local/share/pi-node`). `agentDir/bin` enlaza a `~/.pi/agent/bin` para que `rg` y `fd` no se intenten descargar.
- `argv` = `['sandbox-exec','-f',profilePath,'pi', ...arm.piArgs,'--mode','rpc','--session-dir',sessionDir]`

Reglas: `workDir` empieza vacía. `agentDir/models.json` = solo el proveedor `ollama` del original, con `baseUrl` `http://127.0.0.1:<proxyPort>/v1`, solo el modelo del brazo, `contextWindow` igual al efectivo y `thinkingLevelMap:{"xhigh":"xhigh"}` en el modelo si `arm.thinking==='xhigh'`. `agentDir/settings.json` = original sin `packages`. Sin `auth.json`. `env`: `PI_CODING_AGENT_DIR`, `PI_OFFLINE=1`, `PI_TELEMETRY=0`, `TMPDIR`, `PATH` con `dir/bin` primero, `HOME`; no se heredan otras `PI_*` ni variables con `KEY|TOKEN|SECRET` en el nombre.

- [ ] **Step 1: Tests:** un `models.json` falso con proveedores `ollama` y `songe` y `contextWindow:262144` produce solo `ollama` con `65536`; no se copia `packages` ni `auth.json`; `OPENAI_API_KEY` no pasa; los archivos originales quedan idénticos (comparar bytes); `destroy()` borra todo.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat: isolated run environment`.

### Task 7: Cliente RPC y `pi` falso

**Files:** Create `src/rpc.mjs`, `test/fake-pi.mjs`, `test/rpc.test.mjs`.

**Interfaces — Produces:**
- `startRpc(argv, {cwd, env}): Rpc` (proceso `detached`, así un `Ctrl-C` en la terminal no le llega)
- `rpc.request(command:object, {timeoutMs}): Promise<response>` (empareja por `id`)
- `rpc.onEvent(fn)`; `rpc.send(object)` (sin respuesta); `rpc.exited: Promise<{code, signal}>`; `rpc.killGroup()`
- `fake-pi.mjs`: guion por variable `FAKE_PI_SCRIPT` (JSON) con pasos `settle`, `write {path,content}`, `dialog {method,title}`, `hang`, `ignoreAbort`, `spawnChild`, `handled`, `exit`.

Protocolo: JSONL separado **solo por LF** (no usar `readline`). Comandos: `prompt {message}` → respuesta con `data.disposition` (`started|queued|handled`); `get_state` → `data.model.{provider,id}`, `data.thinkingLevel`; `clear_queue`; `abort`; `get_session_stats`. Eventos: `agent_settled {aborted}`, `tool_execution_end`, `extension_ui_request {id, method, title}`; respuesta a diálogos: `{type:'extension_ui_response', id, cancelled:true}`. Métodos que exigen respuesta: `select`, `confirm`, `input`, `editor`.

- [ ] **Step 1: Tests:** una línea partida en dos trozos y una con `U+2028` llegan como un solo registro; respuestas fuera de orden se emparejan; `request` rechaza si el proceso sale; salida no JSON se ignora y se acumula para diagnóstico.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat: rpc client and fake pi`.

### Task 8: Fase 0, comprobaciones con GPU

**Files:** Create `src/ollama.mjs`, `scripts/probe.mjs`, `docs/fase0.md`, `test/ollama.test.mjs`.

**Interfaces — Produces:**
- `showModel(name)` → `/api/show` `{digest?, parameters, quantization}`; `loadedModels()` → `/api/ps` `[{name, digest, context_length}]`; `warm(name): Promise<{contextLength, digest}>` (`/api/generate` sin prompt); El reposo se pregunta al intermediario (`Proxy.waitIdle`); la comprobación C verifica que eso basta.

- [ ] **Step 1:** Tests de `showModel`/`loadedModels` con un servidor HTTP falso. FAIL → implementar → PASS.
- [ ] **Step 2: Pedir confirmación al usuario de que la GPU está libre.** Sin ella, detenerse aquí.
- [ ] **Step 3: Comprobación A, `pi` en el sandbox.** Una corrida de `bare` con el prompt `Write the text ok to ./a.txt and stop.` Pasa si: `get_state` da `ollama` y el modelo pedido, `a.txt` contiene `ok`, llega `agent_settled`. Repetir con el preset `superpowers`: las skills del mensaje de sistema de la sesión son exactamente las declaradas. Si falla por el sandbox, ampliar `defaultReadAllow` con la ruta mínima y anotarla.
- [ ] **Step 4: Comprobación B, equivalencia con `ollama launch pi`.** Con `Proxy.setLog` capturar la primera petición de `pi` directo y de `ollama launch pi -- …` (ambos con una copia de `models.json` apuntando al intermediario) con las mismas opciones y comparar modelo, `reasoning_effort`, parámetros de muestreo, límite de salida y mensaje de sistema. **Si difieren en algo más que fechas o rutas, detenerse e informar.**
- [ ] **Step 5: Comprobación C, `abort`.** Pedir una respuesta larga, a los 20 s enviar `clear_queue`, `abort` y matar el grupo. Pasa si el intermediario queda sin peticiones y, además, la CPU de `llama-server` baja de 20 % en ≤ 10 s. **Si no, detenerse e informar.**
- [ ] **Step 6:** Anotar en `docs/fase0.md` órdenes, salidas y conclusión de A, B y C, y lo visto de `reasoning_effort` para `medium` (aporta a DT-1; no la cierra).
- [ ] **Step 7:** Commit `feat: ollama client and phase 0 probe`.

### Task 9: Conductor de una corrida

**Files:** Create `src/driver.mjs`, `test/driver.test.mjs`.

**Interfaces:**
- Consumes: `startRpc`, `RunEnv`, `Arm`, `Proxy.waitIdle`.
- Produces: `driveRun({runEnv, arm, timeLimitMs, signal, graceMs=10000, idle}): Promise<Drive>`, donde `idle` es `Proxy.waitIdle`
- `Drive = {timedOut, wallMs, snapshots:[{atMs,path}], finalPath:string|null, dialogs:[{method,title}], nudges, sessionFile, stats, extensionErrors:string[]}`
- Errores (de `src/errors.mjs`, Tarea 1). `BenchBreakdown` con `fatal:true`: modelo o razonamiento distintos de los pedidos, o una extensión que no carga al arrancar (evento `extension_error` o salida de error antes del prompt).
- `BenchBreakdown` (no arranca, modelo o razonamiento distintos, `prompt` rechazado o `handled`, proceso muerto sin `agent_settled`, Ollama no queda ocioso); `Interrupted` si `signal` se aborta.

Reglas: el reloj empieza al enviar el prompt y se mide con `performance.now()`. Tras cada `tool_execution_end`, si `workDir/solution.js` es un archivo regular y cambió su contenido, copiarlo a `snapshots/<atMs>.js`; copiar también al final. Un enlace simbólico no se sigue. Al vencer: `clear_queue`, `abort`, esperar `graceMs`, matar el grupo y cualquier proceso cuyo directorio de trabajo esté bajo `runEnv.dir` (`lsof -d cwd`).

- [ ] **Step 1: Tests** con `fake-pi.mjs` (límites de milisegundos):
  - termina solo → `timedOut:false`, `finalPath` correcto, dos escrituras dan dos copias;
  - `hang` → `timedOut:true`, se enviaron `clear_queue` antes de `abort`; con `ignoreAbort` el proceso muere igual;
  - `spawnChild` (`sleep 60` en segundo plano) → no queda vivo;
  - `dialog confirm` → respondido `cancelled:true` y registrado con su título;
  - `autoReply` sin archivo → exactamente 3 mensajes literales; con archivo o sin tiempo → 0; apagado → 0;
  - `handled`, modelo distinto en `get_state` y `exit` temprano → `BenchBreakdown`;
  - `solution.js` como carpeta o enlace a un archivo fuera → `finalPath:null`;
  - `signal` abortado → `Interrupted` y proceso muerto.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat: run driver with time limit`.

### Task 10: Métricas y clasificación

**Files:** Create `src/session.mjs`, `test/session.test.mjs`, `test/fixtures/session-*.jsonl` (sintéticas, con la forma de las reales).

**Interfaces:**
- Consumes: `Drive`.
- Produces: `readSession(file): Entry[]`; `metrics(entries): {modelMs, toolMs, tokensIn, tokensOut, tokensCache, turns, toolCalls, toolErrors, skillsRead:string[], loadedSkills:string[], loadedTools:string[]}`; `endState(entries, drive, contextWindow): 'terminó'|'sin_tiempo'|'contexto_agotado'|'salida_cortada'|'error_modelo'`; `checkLoaded(arm, metrics): void` (lanza `BenchBreakdown` con `fatal:true`)

Reglas: `sin_tiempo` si `drive.timedOut`. Último mensaje del asistente con `stopReason:'length'`: `contexto_agotado` si `usage.totalTokens >= contextWindow - 64`, si no `salida_cortada`. `stopReason:'error'`: `BenchBreakdown` si el mensaje es de conexión (`ECONNREFUSED|fetch failed|ENOTFOUND`), si no `error_modelo`. Skills y herramientas cargadas: reproducir en orden los mensajes de sistema (`sections.skills` con `<name>…</name>`, `toolsAdded`/`toolsRemoved`). `skillsRead`: lecturas de `SKILL.md` hechas por el modelo (la inyección de `using-superpowers` por la extensión no cuenta ni dispara `checkLoaded`).

- [ ] **Step 1: Tests:** un caso por estado; **última línea truncada → se ignora y las métricas se calculan igual**; sesión inexistente → `BenchBreakdown`; `checkLoaded` falla con una skill de más o de menos o una herramienta declarada ausente, y admite herramientas extra de extensiones.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat: session metrics and end state`.

### Task 11: Comprobaciones previas y manifiesto

**Files:** Create `src/preflight.mjs`, `test/preflight.test.mjs`.

**Interfaces:**
- Consumes: `resolveArms`, `loadTask`, `warm`, `showModel`, `fetchJars`. El runner (Tarea 12) arranca el intermediario con `startProxy` tras las comprobaciones y lo cierra al salir.
- Produces: `preflight(experiment, {root, env, home}): Promise<{arms, tasks, contextWindow, manifest, fingerprint}>`; `fingerprint(manifest): string` (SHA-256 de JSON con claves ordenadas)

Comprueba: modelo presente; Java y jars; `sandbox-exec`; ninguna otra sesión (`pgrep -x pi`); suite importada y tareas existentes. El manifiesto incluye lo de §8 de la spec: versiones de `pi`, Ollama, banco (commit), suite (hash), prompt, calificador y opciones de Rhino; digest, cuantización y parámetros del modelo; contexto efectivo; experimento; por brazo, opciones y hash del contenido de cada extensión y skill; máquina (chip, memoria, macOS).

- [ ] **Step 1: Tests** (dependencias inyectadas): la huella no cambia al reordenar claves; cambia al modificar un byte de un `SKILL.md`, la versión de `pi` o el digest del modelo; sin Ollama o con otra sesión de `pi` el mensaje de error dice cuál es el problema; una tarea inexistente falla antes de precargar el modelo.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** Commit `feat: preflight and manifest`.

### Task 12: Matriz, resultados, pausa y reanudación

**Files:** Create `src/matrix.mjs`, `src/store.mjs`, `src/runner.mjs`, `test/matrix.test.mjs`, `test/store.test.mjs`, `test/runner.test.mjs`; Modify `bin/pi-here-bench.mjs` (`run <experimento.json>`, `pause <nombre>`).

**Interfaces:**
- Consumes: todo lo anterior.
- Produces: `plan(experiment, arms): Run[]`, `Run = {key:'<suite>/<task>/r<rep>/<armId>', suite, task, rep, arm}`
- `openStore(resultsDir, name, manifest, fingerprint)` → `{done:Set<key>, save(record, filesDir), records()}`; lanza `ManifestMismatch` con la lista de campos distintos
- `RunRecord = {key, suite, task, rep, arm, end, deliverable, firstPassMs, bestBytes, finalPass, score, testsPassed, testsTotal, slowGrading, gradingMs, wallMs, metrics, dialogs, nudges, extensionErrors, attempt, finishedAt}`
- `runExperiment(experiment, deps): Promise<{status:'completo'|'pausado'|'detenido', done, total}>`

Reglas:
- Antes de cada corrida, `warm(model)`: calificar puede tardar más que el `keep_alive` de Ollama y la carga no debe contar en el reloj.
- La sesión de `pi` completa y las copias de la solución se guardan junto al registro.
- Orden: repetición → tarea → brazo; el orden de los brazos rota en cada bloque (A B, B A, …).
- `save`: escribir en `runs/<key>.partial/` y renombrar a `runs/<key>/`. Un `.partial` al abrir se borra.
- Pausa: primer `SIGINT` o archivo `PAUSE` → terminar la corrida (incluida su calificación) y salir. Segundo `SIGINT` → abortar, `interrumpida`, no se guarda. `PAUSE` se borra al reanudar.
- Reposo: latido cada 1 s; un salto de más de 30 s entre latidos marca la corrida como avería.
- Avería: reintentar hasta 2 veces; a la tercera, detener el experimento con el motivo. `checkLoaded` y extensión que no carga detienen sin reintentar.
- El proceso corre bajo `caffeinate -i` (`caffeinate -i -w <pid>`).

- [ ] **Step 1: Tests**
  - `plan` con 2 brazos, 2 tareas, 2 repeticiones: 8 corridas en el orden esperado, claves únicas;
  - reanudar omite lo hecho; manifiesto distinto → `ManifestMismatch` nombrando el campo;
  - **cortar entre escribir y renombrar** deja la corrida como pendiente; `SIGINT` durante la calificación termina y guarda; segundo `SIGINT` no guarda;
  - `PAUSE` → `status:'pausado'` tras la corrida en curso;
  - **latido con salto de 60 s → se reintenta y no cuenta**;
  - tres averías seguidas → `detenido`.
- [ ] **Step 2–4:** FAIL → implementar (reloj, latido y conductor inyectados) → PASS.
- [ ] **Step 5: Prueba real**, tras confirmar GPU libre: experimento `humo` con tareas `["02"]`, `reps:1`, `timeLimitSec:600`, `bare` y `superpowers`. Pasa si hay 2 registros con `end` y `deliverable`, y las sesiones no muestran lecturas fuera de la carpeta de la corrida.
- [ ] **Step 6:** Commit `feat: runner with pause and resume`.

### Task 13: Informe parcial y CSV

**Files:** Create `src/report.mjs`, `test/report.test.mjs`, `README.md`; Modify `bin/pi-here-bench.mjs` (`report <nombre>`).

**Interfaces:**
- Consumes: `openStore(...).records()`, `plan`.
- Produces: `completeBlocks(records, arms): records[]` (bloques tarea+repetición con todos los brazos); `summarize(records, experiment): {done, total, byArm:{[id]:{n, passRate, timedOut, medianFirstPassSec, medianTokensOut, medianBestBytes, meanScore, dialogs, nudges}}}`; `toCsv(records): string`

Reglas: mediana de tiempo hasta pasar con las que no pasan contadas como el límite; el puntaje de las que no pasan es 0. La salida dice `hechas/total`. **No declara ganador ni diferencias** (llega en la fase 3). CSV con una fila por corrida y comillas conforme a RFC 4180.

- [ ] **Step 1: Tests** con registros sintéticos: un bloque incompleto queda fuera del resumen y dentro del CSV; las cifras de un caso de 4 registros calculadas a mano; un título de diálogo con comas, comillas y saltos de línea sobrevive en el CSV; experimento sin resultados imprime `0/N` sin fallar.
- [ ] **Step 2–4:** FAIL → implementar → PASS.
- [ ] **Step 5:** `README.md`: importar, correr, pausar, reanudar, ver avance, y los límites conocidos de este plan. Commit `feat: partial report and csv`.
