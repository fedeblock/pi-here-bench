# pi-here-bench

**Español** · [English](README.en.md)

[![Licencia: MIT](https://img.shields.io/badge/licencia-MIT-blue)](LICENSE) [![Estado: experimental](https://img.shields.io/badge/estado-experimental-orange)](docs/estado-fases-0-2.md) [![Plataforma: macOS](https://img.shields.io/badge/plataforma-macOS-lightgrey)](docs/instalacion.md#requisitos) [![Node 20.12 o posterior](https://img.shields.io/badge/node-%E2%89%A520.12-brightgreen)](docs/instalacion.md#requisitos)

**Averigua qué puede hacer de verdad tu modelo local, con tus condiciones y sin que tus datos salgan de tu equipo.**

`pi-here-bench` corre las mismas tareas con el agente [`pi`](https://pi.dev) y un modelo local de [Ollama](https://ollama.com), cambiando una sola cosa entre brazos (el preset de [`pi-here`](https://github.com/fedeblock/pi-here) o la respuesta automática), y mide cuántas pasan, cuánto tardan y cuántos tokens gastan.

El resultado es un informe HTML de un solo archivo, sin conexión, sin rutas y sin texto de tus sesiones.

> [!NOTE]
> **Un ejemplo real.** ¿Ayuda `superpowers` a un Qwen 3.8 27B local? En 60 corridas pasaron 19 y 20 de 30, con `superpowers` tardó un 38 % más y ninguna corrida llegó a leer una skill.
> [La nota](https://fedeblock.github.io/prueba-superpowers/informe.html) · [los datos y las salvedades](docs/resultados/superpowers-contra-bare/README.md) · [cuatro modelos locales comparados](docs/resultados/modelos-locales/README.md)

## Índice

| Bloque       | Quiero…                                      | Lee                                                                          |
|--------------|----------------------------------------------|------------------------------------------------------------------------------|
| **Para qué** | entender qué mide y por qué importa en local | [Para qué sirve](#para-qué-sirve)                                            |
| **Para qué** | ver un resultado real: `superpowers`         | [superpowers contra bare](docs/resultados/superpowers-contra-bare/README.md) |
| **Para qué** | ver un resultado real: cuatro modelos        | [Cuatro modelos locales](docs/resultados/modelos-locales/README.md)          |
| **Para qué** | saber qué cubre hoy y qué no                 | [Estado y hoja de ruta](#estado-y-hoja-de-ruta)                              |
| **Por qué**  | leer los números sin concluir de más         | [Método y límites](docs/metodo-y-limites.md)                                 |
| **Por qué**  | saber qué está probado y qué se aplazó       | [Estado de las fases 0–2](docs/estado-fases-0-2.md)                          |
| **Por qué**  | ver cómo se calibró el calificador           | [Calibración de Rhino](docs/calibracion-rhino.md)                            |
| **Por qué**  | conocer el diseño                            | [Diseños](docs/superpowers/specs/)                                           |
| **Por qué**  | conocer lo pendiente                         | [Deuda técnica](docs/deuda-tecnica.md)                                       |
| **Cómo**     | probarlo en unos minutos                     | [Pruébalo](#pruébalo)                                                        |
| **Cómo**     | ir de cero a un informe, paso a paso         | [Guía de uso](docs/guia-de-uso.md)                                           |
| **Cómo**     | instalar el modelo, `pi` y los presets       | [Instalación](docs/instalacion.md)                                           |
| **Cómo**     | lanzar, pausar, comparar y publicar          | [Operación](docs/operacion.md)                                               |
| **Cómo**     | resolver un error habitual                   | [Problemas habituales](docs/guia-de-uso.md#7-problemas-habituales)           |

## Pruébalo

> [!IMPORTANT]
> Lee antes el [aviso de seguridad](#aviso-de-seguridad): el banco ejecuta código escrito por un modelo en tu equipo.

**Necesitas:** macOS · Node 20.12 o posterior · [`pi`](https://pi.dev) · [Ollama](https://ollama.com) con un modelo descargado y declarado en `~/.pi/agent/models.json` ([cómo](docs/instalacion.md#3-el-modelo-en-pi)) · Java, solo para code golf.

**1. Instala** (una vez):

```
git clone https://github.com/fedeblock/pi-here.git
git clone https://github.com/fedeblock/pi-here-bench.git
cd pi-here-bench && npm install
node bin/pi-here-bench.mjs import polyglot        # no necesita Java
```

**2. Prueba de humo** (una tarea, unos minutos). Copia el experimento de ejemplo y pon tu modelo en `fixed.model`:

```
cp experiments/humo-polyglot-qwen4.json experiments/mi-humo.json
# edita "name" y "fixed.model": "ollama/<tu-modelo>"
node bin/pi-here-bench.mjs run experiments/mi-humo.json
node bin/pi-here-bench.mjs report mi-humo
```

**3. Una serie de verdad, con menú.** `tui` te deja elegir modelos y suites sin escribir JSON, lanzarlos y abrir el informe:

```
node bin/pi-here-bench.mjs tui
```

Una serie completa de Polyglot son 48 tareas por repetición; su duración depende del modelo y no se puede anticipar. Mientras corre, no uses la GPU para otra cosa. Siguiente paso: la [guía de uso](docs/guia-de-uso.md).

## Para qué sirve

Cuando el modelo corre en tu equipo, la pregunta útil no es «¿qué modelo gana un ranking?» sino «¿qué puede hacer **este** modelo, en **mi** equipo, con **mis** condiciones?». Los rankings públicos miden modelos en la nube con otros ajustes; el mismo modelo, cuantizado y con otro contexto, rinde distinto. Esta herramienta mide el conjunto real (modelo con su huella, cuantización, contexto, `pi`, extensiones y skills) y lo deja escrito en el informe.

Importa sobre todo donde la gestión local es una condición y no una preferencia:

| Caso                     | Pregunta que responde                                              | Hoy                                   |
|--------------------------|--------------------------------------------------------------------|---------------------------------------|
| Código                   | ¿resuelve tareas de programación, y a qué coste?                   | ✅ code golf y Polyglot (JS)          |
| RAG sobre tus documentos | ¿responde bien con tu corpus sin que salga?                        | 🔜 con sets propios                   |
| Traducción               | ¿qué calidad da por par de idiomas con textos que no pueden salir? | 🔜 con sets propios                   |
| Documentos sensibles     | ¿extrae y clasifica contratos o expedientes en local?              | 🔜 con sets propios                   |
| Información médica       | ¿interpreta informes o notas sin una API externa?                  | 🔜 con sets propios y revisión humana |

En todos la pregunta es la misma: ¿hasta dónde llega un modelo local en esta tarea, cuánto tarda, cuántos tokens gasta y en qué falla? Los informes responden con recuentos, intervalos y la clasificación de los fallos, nunca con una nota única, y dejan ver cuándo con las tareas que hay no se puede concluir.

**Alcance.** Hoy solo hay suites de **programación**, con corrección automática por tests. Lo demás (🔜) necesita sets de tareas propios, con criterios de corrección que dependen de cada dominio. Hasta entonces la herramienta ofrece el método y la infraestructura (mismas condiciones, mismas métricas, informe comparable), no los resultados. Nada de lo que mida debe tomarse como evidencia de que un modelo sea apto para uso clínico o legal.

## Aviso de seguridad

> [!WARNING]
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

| Etapa     | Qué incluye                                                                                                                                    | Estado        |
|-----------|------------------------------------------------------------------------------------------------------------------------------------------------|---------------|
| Hoy       | dos suites de programación, informe multi-suite, menú de terminal                                                                              | ✅ disponible |
| Siguiente | sets de tareas propios: el usuario define tareas y criterios (declarativos o con un script), con plantillas y un validador que sugiere mejoras | 🔜 en diseño  |
| Después   | analizar con un modelo las sesiones de las corridas                                                                                            | ⏳ pendiente  |

Qué está probado y qué no: [docs/estado-fases-0-2.md](docs/estado-fases-0-2.md).

## Contribuir y preguntar

Dudas, fallos e ideas: [issues](https://github.com/fedeblock/pi-here-bench/issues). Las pruebas se corren con `npm test`; no usan el modelo real.

## Licencia

[MIT](LICENSE). Las tareas y los jar de Rhino se descargan de sus orígenes y no se redistribuyen aquí.
