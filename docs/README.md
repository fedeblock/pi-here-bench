# Índice de la documentación

**Español** · [English](README.en.md)

Para ir rápido: qué problema resuelve, por qué se hace así y cómo se usa.

## 1. Para qué (propósito y casos de uso)

| Si quieres saber… | Lee |
|---|---|
| Qué es la herramienta y qué pregunta responde | [README, introducción](../README.md) |
| Por qué importa medir modelos **locales** (código, RAG, traducción, documentos sensibles, información médica) y qué cubre hoy | [README, «Para qué sirve»](../README.md#para-qué-sirve) |
| Un resultado real de ejemplo | [`superpowers` contra `bare`](resultados/superpowers-contra-bare/README.md) · [qwen4 en `bare`](resultados/qwen4-bare/README.md) |

## 2. Por qué (diseño, método y límites)

| Si quieres saber… | Lee |
|---|---|
| Por qué se mide así: diseño, hipótesis y decisiones | [Diseño original](superpowers/specs/2026-11-27-pi-here-bench-design.md) y los demás diseños en [`superpowers/specs/`](superpowers/specs/) |
| Qué está probado, qué no y qué se aplazó | [Estado de las fases 0–2](estado-fases-0-2.md) |
| Cómo se calibró el calificador de code golf | [Calibración de Rhino](calibracion-rhino.md) |
| Qué se comprobó de extremo a extremo antes de medir | [Fase 0](fase0.md) |
| Qué queda pendiente o se decidió no hacer | [Deuda técnica](deuda-tecnica.md) |
| Cómo leer los números sin sacar conclusiones de más | [README, «Cómo leer los números»](../README.md#cómo-leer-los-números) y [Límites conocidos](../README.md#límites-conocidos) |

## 3. Cómo (instalación y uso)

| Si quieres… | Lee |
|---|---|
| Instalar y preparar el modelo, `pi` y el preset | [README, «Preparar»](../README.md#preparar) |
| Ir de cero a un informe comparativo, paso a paso | [Guía de uso](guia-de-uso.md) |
| Lanzar, pausar y reanudar series | [Guía de uso, §3](guia-de-uso.md#3-lanzar-series) y [README](../README.md#correr) |
| Generar y leer el informe HTML | [Guía de uso, §5 y §6](guia-de-uso.md#5-comparar) |
| Resolver un error habitual | [Guía de uso, §7](guia-de-uso.md#7-problemas-habituales) |
| Publicar resultados sin datos privados | [README, «Publicar»](../README.md#publicar) |

## 4. Referencia

| Qué | Dónde |
|---|---|
| Órdenes de la línea de comandos | `node bin/pi-here-bench.mjs` sin argumentos, y la [Guía de uso](guia-de-uso.md) |
| Formato del experimento (`fixed`, `variable`, `values`) | [Guía de uso, §3b](guia-de-uso.md#3b-a-mano) |
| Planes de implementación | [`superpowers/plans/`](superpowers/plans/) |
