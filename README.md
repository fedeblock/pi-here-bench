# pi-here-bench

**Mide qué puede hacer de verdad tu modelo local, con tus condiciones y sin que tus datos salgan de tu equipo.**

[Guía de uso](docs/guia-de-uso.md) | [Diseña tu set](docs/disena-tu-set.md) | [Instalación](docs/instalacion.md) | [Operación](docs/operacion.md) | [Método y límites](docs/metodo-y-limites.md) | [Estado](docs/estado-fases-0-2.md)

[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE) [![Estado: experimental](https://img.shields.io/badge/estado-experimental-orange)](docs/estado-fases-0-2.md) [![Plataforma: macOS](https://img.shields.io/badge/plataforma-macOS-lightgrey)](docs/instalacion.md#requisitos) [![Node 20.12 o posterior](https://img.shields.io/badge/node-%E2%89%A520.12-brightgreen)](docs/instalacion.md#requisitos)

Corre las mismas tareas con el agente [`pi`](https://pi.dev) y un modelo de [Ollama](https://ollama.com), cambiando una sola cosa entre ramas, las variantes que se comparan (el preset de [`pi-here`](https://github.com/fedeblock/pi-here) o la respuesta automática), y mide cuántas pasan, cuánto tardan y cuántos tokens gastan. El resultado es un informe HTML de un solo archivo, sin conexión, sin rutas y sin texto de tus sesiones.

Esto es lo que sale. Cuatro modelos locales en el mismo equipo, con las ejecuciones que pasan (tarea × repetición):

| Modelo local                 | code golf (de 30) | Polyglot (de 48) |
|------------------------------|-------------------|------------------|
| `inkling-bench:26b-a5b`      | 25                | 5                |
| `qwen38-adaptado-bench:q8_0` | 25                | 14               |
| `qwen38-bench:27b-mlx`       | 23                | 13               |
| `qwen4-bench:35b-a3b-nvfp4`  | 21                | 6                |

No es una clasificación: con 10 y 48 tareas muchos intervalos se solapan, y las dos suites no tienen la misma dificultad. [Informe en línea](https://fedeblock.github.io/cuatro-modelos-locales/informe-comparativo.html) y [condiciones](docs/resultados/modelos-locales/README.md).

## Pruébalo

> [!IMPORTANT]
> Lee antes el [aviso de seguridad](#aviso-de-seguridad): el banco ejecuta código escrito por un modelo en tu equipo.

Necesitas macOS, Node 20.12 o posterior, [`pi`](https://pi.dev), [Ollama](https://ollama.com) con un modelo descargado y declarado en `~/.pi/agent/models.json` ([cómo](docs/instalacion.md#3-el-modelo-en-pi)) y, solo para code golf, Java.

1. Instala, una vez:

   ```
   git clone https://github.com/fedeblock/pi-here.git
   git clone https://github.com/fedeblock/pi-here-bench.git
   cd pi-here-bench && npm install
   node bin/pi-here-bench.mjs import polyglot
   ```

2. Smoke test, una tarea y unos minutos. Copia el experimento de ejemplo y pon tu modelo en `fixed.model`:

   ```
   cp experiments/humo-polyglot-qwen4.json experiments/mi-humo.json
   # edita "name" y "fixed.model": "ollama/<tu-modelo>"
   node bin/pi-here-bench.mjs run experiments/mi-humo.json
   node bin/pi-here-bench.mjs report mi-humo
   ```

3. Una serie de verdad, con menú: elige modelos y suites sin escribir JSON y abre el informe.

   ```
   node bin/pi-here-bench.mjs tui
   ```

Una serie completa de Polyglot son 48 tareas por repetición; su duración depende del modelo y no se puede anticipar. Mientras corre, no uses la GPU para otra cosa. Sigue con la [guía de uso](docs/guia-de-uso.md).

## Preguntas frecuentes

**¿Por qué medir en local?** Porque el mismo modelo, cuantizado y con otro contexto, rinde distinto, y los rankings públicos miden modelos en la nube con otros ajustes. Aquí se mide tu conjunto real (modelo con su hash, cuantización, contexto, `pi`, extensiones y skills) y queda escrito en el informe.

**¿Qué clase de conclusión da?** Una como esta: `superpowers` con un Qwen 3.8 27B local, en 60 ejecuciones, pasaron 19 y 20 de 30, tardó un 38 % más y ninguna ejecución llegó a leer una skill. [La nota](https://fedeblock.github.io/prueba-superpowers/informe.html) y [los datos y salvedades](docs/resultados/superpowers-contra-bare/README.md).

**¿Puedo fiarme de los números?** Son recuentos e intervalos del 95 %, nunca una nota única, y cada gráfica dice qué no se puede concluir con tan pocas tareas. Solo se ha probado en un equipo. [Cómo leerlos](docs/metodo-y-limites.md).

**¿Qué mide hoy?** Programación: problemas de code golf y los ejercicios de Aider Polyglot, ambos en JavaScript, con corrección automática por tests. [Las suites](docs/guia-de-uso.md#2-importar-las-suites).

**¿Sirve para RAG, traducción, documentos sensibles o información médica?** Sí. Podrás testear RAG, traducción, documentos sensibles o información médica con los tests correspondientes: tú defines las tareas y los criterios de corrección (declarativos o con un script), con plantillas y un validador que sugiere mejoras. Así el banco no se limita al código: sirve para analizar modelos locales en todos los casos donde los datos no pueden salir de tu equipo. Vienen las suites de programación y puedes crear tus propios sets: [Diseña tu propio set](docs/disena-tu-set.md). Un buen resultado en un test no prueba por sí solo que un modelo sea apto para uso clínico o legal.

**¿Funciona fuera de macOS?** No: usa `sandbox-exec`, `caffeinate` e `ioreg`.

**¿Cómo resuelvo un error?** [Problemas habituales](docs/guia-de-uso.md#7-problemas-habituales).

## Aviso de seguridad

> [!WARNING]
> **Aviso: ejecuta código escrito por un modelo en tu equipo.** El modelo escribe y lanza comandos dentro de `sandbox-exec`, sin internet y con el aislamiento pensado para que solo escriba en la carpeta de la ejecución. No es una máquina virtual ni un contenedor:
>
> - puede leer los paquetes de `pi` instalados, `/etc`, los nombres de otros procesos y datos de la máquina;
> - no hay límite de memoria, CPU ni disco;
> - un proceso que se desvincule podría seguir vivo sin que el banco lo detecte;
> - `sandbox-exec` está marcado como obsoleto en macOS.
>
> El aislamiento no ha tenido una auditoría de seguridad independiente. No lo uses en un equipo con datos o servicios que no puedas arriesgar. La lista completa de límites está en [Residuos conocidos](docs/estado-fases-0-2.md#residuos-conocidos-y-aplazados). Úsalo bajo tu responsabilidad; no tiene garantía ([MIT](LICENSE)).

## Estado

**Estado: experimental.** Probado en un solo equipo: Apple M1 Ultra con 64 GB, macOS 26.6.2, Node 24.18.0, `pi` 1.7.0, Ollama 0.40.19 y Java 1.8. Los mensajes del programa están en español.

Novedad (2026-12-27): además de Ollama, se pueden medir modelos de Anthropic y OpenAI con las mismas tareas. El código de las tareas sale entonces de tu máquina ([cómo y qué implica](docs/guia-de-uso.md#3c-modelos-comerciales-anthropic-y-openai)).

Novedad (2026-12-08): sets de tareas propios, con reglas o scripts de corrección, plantillas, validación y privacidad por defecto ([Diseña tu propio set](docs/disena-tu-set.md)).

Qué está probado y qué se aplazó: [estado de las fases 0–2](docs/estado-fases-0-2.md) y [deuda técnica](docs/deuda-tecnica.md).

Dudas, fallos e ideas: [issues](https://github.com/fedeblock/pi-here-bench/issues). Las pruebas se corren con `npm test`; no usan el modelo real.

## Licencia

[MIT](LICENSE). Las tareas y los jar de Rhino se descargan de sus orígenes y no se redistribuyen aquí.
