# Nota para fedeblock.github.io: cuatro modelos locales, dos pruebas

Borrador y encargo de diseño. **Sin publicar**: faltan tu visto bueno al texto y a los datos.
Los números salen de `results/` con `pi-here-bench compare` (2026-12-07).

## 1. Qué es la nota

Una nota del estilo de `prueba-superpowers/informe.html`: una pregunta, qué se midió, qué salió y hasta dónde llega.
Pregunta: **¿qué tan bien resuelve problemas de programación un modelo local, cuánto tarda y cuánto gasta?**
Es descriptiva. No elige ganador y lo dice.

## 2. Texto propuesto (es)

**Título:** Cuatro modelos locales ante dos pruebas de programación

**Entradilla:** Mismo agente (`pi`), misma máquina (un Mac M1 Ultra con 64 GB), cuatro modelos en local con Ollama, dos pruebas. Lo que interesa primero es si resuelven; después, cuánto tardan y cuántos tokens gastan.

**Qué se probó**
- Los modelos: qwen4 (35B-A3B, MLX), qwen 3.8 adaptado (q8), qwen 3.8 MLX (27B) e inkling (26B-A5B).
- Prueba 1, «resuelve»: 10 problemas de code golf en JavaScript, 3 repeticiones cada uno (30 ejecuciones por modelo). Se pide que el programa sea correcto, no que sea corto.
- Prueba 2, Aider Polyglot en JavaScript: 48 ejercicios de Exercism, un intento cada uno, con los tests ocultos. No es comparable con la tabla pública de Aider (otro agente, un solo intento, tests ocultos).
- Cada ejecución: 30 minutos como máximo en «resuelve» y 15 en Polyglot, sin ayuda humana, en un sandbox sin red.

**Qué salió** (resueltas, con el intervalo del 95 %)

| | resuelve (30) | Polyglot (48) |
|---|---|---|
| qwen4 | 21 (52–83 %) | 6 (6–25 %) |
| qwen 3.8 adaptado | 25 (66–93 %) | 14 (18–43 %) |
| qwen 3.8 MLX | 23 (59–88 %) | 13 (17–41 %) |
| inkling | 25 (66–93 %) | 5 (5–22 %) |

Tiempo y coste (medianas de las ejecuciones que terminan; tokens por solución = todo lo gastado entre lo resuelto):

| | tiempo hasta la 1.ª solución | velocidad | tokens por solución (Polyglot) |
|---|---|---|---|
| qwen4 | 77 s | 50 tok/s | 84.644 |
| qwen 3.8 adaptado | 140 s | 18 tok/s | 17.727 |
| qwen 3.8 MLX | 38 s | 32 tok/s | 20.301 |
| inkling | 195 s | 38 tok/s | 107.523 |

**Lo que se ve**
- En Polyglot hay dos grupos: los dos 3.8 resuelven más del doble que qwen4 e inkling.
- Entre los dos 3.8 no se puede ordenar (14 contra 13 de 48), pero **MLX tarda la mitad** y va casi al doble de velocidad por token: el mismo modelo, otro motor.
- inkling escribe mucho y acierta poco en Polyglot: gasta unas cinco veces más tokens por solución que los 3.8.
- En «resuelve» los cuatro quedan más juntos y los intervalos se solapan casi todos.

**Hasta dónde llega**
- Un intento por ejercicio en Polyglot y 30 ejecuciones en «resuelve»: las diferencias pequeñas no significan nada. Los intervalos lo muestran.
- Los ejercicios de Polyglot son de Exercism y es posible que los modelos los hayan visto al entrenarse.
- Un solo agente y un solo equipo.

**Cómo repetirlo:** el banco es de código abierto: github.com/fedeblock/pi-here-bench (`pi-here-bench tui` para lanzar y comparar, `compare` para el informe HTML).

## 3. Encargo a diseño

**Entregable:** `nota-modelos-locales/informe.html` + `en/informe.html` (versión en inglés, como en `prueba-superpowers/`), más `resultados.csv` y `resultados.json` con los datos publicables.
**Referencia visual:** `prueba-superpowers/informe.html` y `informe-agentes-locales/informe.html` (Bodoni Moda en títulos, texto sobrio, secciones `h2`). Reutilizar su CSS en línea y su cabecera/pie.
**Y enlazar desde:** `index.html`, bloque «En curso», junto a la entrada de pi-here-bench.

**Gráficas pedidas (SVG en línea, sin librerías, claro y oscuro)**
1. Resueltas por modelo y por prueba, con barra de error del 95 %: dos paneles, mismo eje 0–100 %.
2. Tiempo hasta la primera solución (mediana) y velocidad en tok/s: barras simples con `n` visible.
3. Eficiencia: resueltas contra tokens por solución (un punto por modelo, etiquetado a mano, no solo por color), solo Polyglot.
4. Opcional: la matriz modelo × ejercicio de Polyglot (48 filas) como anexo en `detalle-tecnico.html`.

El informe HTML que genera `pi-here-bench compare` (secciones `capacidad`, `tiempo`, `tokens`, `eficiencia`, `por-tarea`) ya trae estas gráficas en SVG: sirve de punto de partida, no de resultado final.

**Reglas de contenido**
- Mantener el tono descriptivo: sin «ganador», sin ranking; cada gráfica con una línea de lo que no se puede concluir.
- Colores nunca como único identificador (etiquetas directas).
- Que el texto sobre las limitaciones (apartado «Hasta dónde llega») quede visible, no en letra pequeña.

## 4. Datos que se pueden publicar y cómo

Se publica **solo** lo que genera `report --publish` (lista de campos; sin títulos de diálogo, sesiones, soluciones ni rutas):

```
for n in resuelve-qwen4 resuelve-qwen38-adaptado resuelve-qwen38-mlx resuelve-inkling \
         polyglot-qwen4 polyglot-qwen38-adaptado polyglot-qwen38-mlx polyglot-inkling; do
  node bin/pi-here-bench.mjs report $n --publish /ruta/nueva/$n
done
```

No publicar `results/` ni los `corridas.csv` locales. Leer los tres archivos de cada carpeta antes de subirlos (el manifiesto lleva el texto de los presets).

## 5. Pendiente antes de publicar

- [ ] Tu visto bueno al texto y a las cifras.
- [ ] Decidir si se publica el nombre de inkling tal cual (modelo `inkling-bench:26b-a5b`).
- [ ] Decidir si se publican las ocho carpetas de `--publish` o solo las cifras de la nota.
- [ ] Confirmar que quieres la nota en el bloque «En curso» y no en una página aparte.
