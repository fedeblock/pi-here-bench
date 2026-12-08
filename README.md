# pi-here-bench

**Español** · [English](README.en.md)

[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE) [![Estado: experimental](https://img.shields.io/badge/estado-experimental-orange)](docs/estado-fases-0-2.md) [![Plataforma: macOS](https://img.shields.io/badge/plataforma-macOS-lightgrey)](docs/instalacion.md#requisitos) [![Node 20.12 o posterior](https://img.shields.io/badge/node-%E2%89%A520.12-brightgreen)](docs/instalacion.md#requisitos)

**Averigua qué puede hacer de verdad tu modelo local, con tus condiciones y sin que tus datos salgan de tu equipo.**

`pi-here-bench` corre las mismas tareas con el agente [`pi`](https://pi.dev) y un modelo local de [Ollama](https://ollama.com), cambiando una sola cosa entre brazos (el preset de [`pi-here`](https://github.com/fedeblock/pi-here) o la respuesta automática), y mide cuántas pasan, cuánto tardan y cuántos tokens gastan. El resultado es un informe HTML de un solo archivo, sin conexión y sin rutas ni texto de tus sesiones.

**Un ejemplo real.** ¿Ayuda `superpowers` a un Qwen 3.8 27B local? En 60 corridas pasaron 19 y 20 de 30, con `superpowers` tardó un 38 % más y ninguna corrida llegó a leer una skill. [La nota](https://fedeblock.github.io/prueba-superpowers/informe.html) · [los datos y las salvedades](docs/resultados/superpowers-contra-bare/README.md).

## Índice

**Para qué: ¿qué problema resuelve y para quién?**

| Quiero saber… | Dónde |
|---|---|
| Qué mide y por qué importa medir modelos locales | [Para qué sirve](#para-qué-sirve) |
| Un resultado real | [Ejemplo real, arriba](#pi-here-bench) · [superpowers contra bare](docs/resultados/superpowers-contra-bare/README.md) · [qwen4 en bare](docs/resultados/qwen4-bare/README.md) · [cuatro modelos locales en code golf y Polyglot](docs/resultados/modelos-locales/README.md) |
| Qué cubre hoy y qué no | [Estado y hoja de ruta](#estado-y-hoja-de-ruta) |

**Por qué: ¿puedo fiarme de los números?**

| Quiero saber… | Dónde |
|---|---|
| Cómo leer los números sin concluir de más | [Método y límites](docs/metodo-y-limites.md) |
| Qué está probado y qué se aplazó | [Estado de las fases 0–2](docs/estado-fases-0-2.md) |
| Cómo se calibró el calificador de code golf | [Calibración de Rhino](docs/calibracion-rhino.md) |
| Por qué se diseñó así | [Diseños](docs/superpowers/specs/) · [Fase 0](docs/fase0.md) |
| Qué queda pendiente | [Deuda técnica](docs/deuda-tecnica.md) |

**Cómo: ¿cómo lo uso?**

| Quiero… | Dónde |
|---|---|
| Probarlo en unos minutos | [Pruébalo](#pruébalo) |
| Ir de cero a un informe, paso a paso | [Guía de uso](docs/guia-de-uso.md) |
| Instalar el modelo, `pi` y los presets | [Instalación](docs/instalacion.md) |
| Lanzar, pausar, reanudar, comparar y publicar | [Operación](docs/operacion.md) |
| Resolver un error habitual | [Guía de uso, problemas habituales](docs/guia-de-uso.md#7-problemas-habituales) |

## Pruébalo

> Lee antes el [aviso de seguridad](#aviso-de-seguridad): el banco ejecuta código escrito por un modelo en tu equipo.

Necesitas macOS, Node 20.12 o posterior, [`pi`](https://pi.dev), [Ollama](https://ollama.com) con algún modelo descargado y ese modelo declarado en `~/.pi/agent/models.json` ([cómo](docs/instalacion.md#3-el-modelo-en-pi)). Java solo hace falta para la suite de code golf.

```
git clone https://github.com/fedeblock/pi-here.git
git clone https://github.com/fedeblock/pi-here-bench.git
cd pi-here-bench && npm install
node bin/pi-here-bench.mjs import polyglot        # una vez; no necesita Java
```

**1. Una prueba de humo (una tarea, unos minutos).** Copia el experimento de ejemplo y pon tu modelo en `fixed.model`:

```
cp experiments/humo-polyglot-qwen4.json experiments/mi-humo.json
# edita "name" y "fixed.model": "ollama/<tu-modelo>"
node bin/pi-here-bench.mjs run experiments/mi-humo.json
node bin/pi-here-bench.mjs report mi-humo
```

**2. Una serie de verdad, con menú.** `tui` te deja elegir modelos y suites (sin escribir JSON), lanzarlos y abrir el informe:

```
node bin/pi-here-bench.mjs tui
```

Una serie completa de Polyglot son 48 tareas por repetición y su duración depende del modelo: no se puede anticipar. Mientras corre, no uses la GPU para otra cosa. Siguiente paso: la [guía de uso](docs/guia-de-uso.md).

## Para qué sirve

Cuando el modelo corre en tu equipo, la pregunta útil no es «¿qué modelo gana un ranking?» sino «¿qué puede hacer **este** modelo, en **mi** equipo, con **mis** condiciones?». Los rankings públicos miden modelos en la nube con otras configuraciones; el mismo nombre de modelo, cuantizado y con otro contexto, rinde distinto. Esta herramienta mide el conjunto real: modelo con su huella, cuantización, contexto, `pi`, extensiones y skills, y lo deja escrito en el informe.

Eso importa sobre todo donde la gestión local es una condición y no una preferencia:

- **Código**: lo que mide hoy (ver abajo).
- **RAG sobre documentos propios**: si el modelo responde bien con tu corpus sin que este salga de la máquina.
- **Traducción**: calidad por par de idiomas con textos que no pueden subirse a un servicio externo.
- **Gestión documental sensible**: contratos, expedientes o correspondencia que no pueden salir de la organización.
- **Información médica**: interpretar informes o notas clínicas donde la privacidad del paciente impide usar una API externa.

En todos ellos la pregunta es la misma: ¿hasta dónde llega un modelo local en esta tarea, cuánto tarda, cuántos tokens gasta y en qué falla? Los informes responden con recuentos, intervalos y la clasificación de los fallos, nunca con una nota única, y dejan ver cuándo con las tareas que hay no se puede concluir.

**Qué hace hoy y qué no.** Hoy solo hay suites de **programación** (code golf y Aider Polyglot, en JavaScript), con corrección comprobada automáticamente por tests. RAG, traducción, documentos sensibles e información médica **todavía no están**: necesitan sets de tareas propios, con criterios de corrección que dependen de cada dominio (y, en medicina, de revisión humana). El soporte para sets propios está previsto (ver [Estado y hoja de ruta](#estado-y-hoja-de-ruta)); hasta entonces, lo que esta herramienta da para esos usos es el método y la infraestructura —mismas condiciones, mismas métricas, informe comparable—, no los resultados. Nada de lo que mida debe tomarse como evidencia de que un modelo sea apto para uso clínico o legal.

## Aviso de seguridad

> **Aviso: ejecuta código escrito por un modelo en tu equipo.** El modelo escribe y lanza comandos dentro de `sandbox-exec`, sin internet y con el aislamiento pensado para que solo escriba en la carpeta de la corrida. No es una máquina virtual ni un contenedor:
>
> - puede leer los paquetes de `pi` instalados, `/etc`, los nombres de otros procesos y datos de la máquina;
> - no hay límite de memoria, CPU ni disco;
> - un proceso que se desvincule podría seguir vivo sin que el banco lo detecte;
> - `sandbox-exec` está marcado como obsoleto en macOS.
>
> El aislamiento no ha tenido una auditoría de seguridad independiente. No lo uses en un equipo con datos o servicios que no puedas arriesgar. La lista completa de límites está en [Residuos conocidos](docs/estado-fases-0-2.md#residuos-conocidos-y-aplazados). Úsalo bajo tu responsabilidad; no tiene garantía ([MIT](LICENSE)).

## Estado y hoja de ruta

**Estado: experimental.** Probado en un solo equipo: Apple M1 Ultra con 64 GB, macOS 26.6.2, Node 24.18.0, `pi` 1.7.0, Ollama 0.40.19 y Java 1.8. Los mensajes del programa están en español.

- **Hoy:** dos suites de programación (code golf y Aider Polyglot, en JavaScript), informe comparativo multi-suite, menú de terminal.
- **Siguiente:** sets de tareas propios, donde el usuario define las tareas y fija los criterios de corrección (declarativos o con un script), con plantillas y un validador que sugiere mejoras. Así se podrán medir RAG, extracción de documentos o preguntas médicas con datos que no salen del equipo.
- **Después:** analizar las sesiones de las corridas con un modelo.

Qué está probado y qué no: [docs/estado-fases-0-2.md](docs/estado-fases-0-2.md).

## Contribuir y preguntar

Dudas, fallos e ideas: [issues](https://github.com/fedeblock/pi-here-bench/issues). Las pruebas se corren con `npm test`; no usan el modelo real.

## Licencia

[MIT](LICENSE). Las tareas y los jar de Rhino se descargan de sus orígenes y no se redistribuyen aquí.
