# Calibración del calificador Rhino

**Español** · [English](calibracion-rhino.en.md)

Fecha: 2026-11-27. Máquina: M1 Ultra, macOS 26.6.2, Java 1.8.0_471 (el único instalado, sin `javac`).

## Resultado

**704 de 704** soluciones JavaScript publicadas en <https://bjin.github.io/go-codegolf-benchmark/> pasan todos sus tests, ejecutadas en serie, dentro de `sandbox-exec`, sin que la máquina virtual reciba las salidas esperadas.

## Configuración

| | Problemas 01–19 | Problemas 20–32 |
|---|---|---|
| Jar (`org.mozilla:rhino`, Maven Central) | 1.7R4 | 1.7.7 |
| SHA-256 | `eb4cbd05a48ee4448825da229e94115e68adc6c5638d29022914e1178c60a6c4` | `73b8d6bbbd1a6a3a87ea0eea301996deac83f8d40b404518a10afd4d320b5b31` |
| `-opt` | −1 | 9 |
| `-version` | 170 | 200 (180 dio igual con el primer script) |
| Pila de intérprete | 4096 | no aplica |

En ambos: `-Xss64m -XX:-UsePerfData -Djava.util.Arrays.useLegacyMergeSort=true`.

## Lo que hizo falta descubrir

- **Variables globales.** Las soluciones usan `i`, `tests` y similares como globales. El script que las ejecuta debe tener todas sus variables dentro de una función; si no, se pisan.
- **Ordenación.** Sin `useLegacyMergeSort=true` fallan 7 soluciones (problemas 06, 08 y 27) cuyo comparador devuelve booleanos o nunca negativos. La orden `rhino` del modelo debe usar la misma opción.
- **Modo de lenguaje.** Con 1.7.7 y `-version 170`, varias soluciones publicadas no compilan.
- **Comparación.** Igualdad estricta de `JSON.stringify` basta.

## Tiempos

El juez público da 20 s por ejecución. Aquí: mediana 0,28 s, percentil 95 de 3,6 s, percentil 99 de 13,4 s. **Seis superan 20 s**, así que un límite de 20 s reprobaría soluciones correctas:

| Solución | Segundos |
|---|---|
| `26__gemini-4-neon-xhigh` | 123,1 |
| `26__gpt-6.2-sol-max` | 88,0 |
| `08__gpt-6.2-astra-max` | 32,9 |
| `18__gpt-6.1-terra-max` | 21,2 |
| `18__gpt-6.2-astra-max` | 20,2 |
| `18__gpt-6-astra-max` | 20,2 |

**Decisión:** límite local de 150 s por ejecución; las que superan 20 s se marcan como lentas. Un Java más moderno probablemente permitiría acercarse al límite del juez; no está instalado ni probado.

## Ejecución completa sobre el calificador final (2026-11-28)

**704 de 704** pasan, en 1757 s. Por solución: mediana 0,62 s, percentil 95 de 7,98 s, percentil 99 de 27,90 s. 6 marcadas como lentas. La más lenta sumó 253,8 s entre sus dos ejecuciones, con el equipo cargado (cerca del doble de las cifras de arriba); el límite de 150 s se aplica a cada ejecución.

## Limitación

El envoltorio del juez original no está publicado. Pasar las 704 muestra que no reprobamos soluciones buenas conocidas; no demuestra que aprobemos exactamente lo mismo que el juez.
