// What may leave the machine. A set is private unless its set.json says `"public": true`;
// nothing of a private set (prompts, rules, answers) goes into a report or a publication.
import { join } from 'node:path';
import { BUILT_IN_SUITES, loadSetMeta } from './load.mjs';

/** The reasons the suites of an experiment cannot be published; empty when they can. */
export function unpublishableSets(suiteIds, setsDir) {
  const reasons = [];
  for (const id of suiteIds) {
    if (BUILT_IN_SUITES.includes(id)) continue;
    let meta = null;
    try {
      meta = loadSetMeta(join(setsDir, id));
    } catch {
      // reported below
    }
    if (meta === null) reasons.push(`el set "${id}" ya no existe o no se puede leer: no se sabe si es público`);
    else if (!meta.public) reasons.push(`el set "${id}" es privado: pon "public": true en su set.json si quieres publicar su contenido`);
  }
  return reasons;
}
