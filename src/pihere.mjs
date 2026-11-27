// The only module that imports pi-here: presets have a single source of truth.
import { buildCommand } from 'pi-here/src/command.mjs';
import { mergePresets } from 'pi-here/src/config.mjs';
import { resolvePath } from 'pi-here/src/paths.mjs';
import { normalizeProfile, presetToProfile } from 'pi-here/src/profile.mjs';
import { loadConfig } from 'pi-here/src/store.mjs';
import { ArmError } from './errors.mjs';

export { resolvePath };

function asArmError(context, fn) {
  try {
    return fn();
  } catch (err) {
    throw new ArmError(`${context}: ${err.message}`);
  }
}

export async function loadPresets(env, home) {
  try {
    const { config } = await loadConfig(env, home);
    return { config, presets: mergePresets(config) };
  } catch (err) {
    throw new ArmError(`no se pudo leer la configuración de pi-here: ${err.message}`);
  }
}

/** A preset of the pi-here config (or built in). The caller checks that it exists. */
export const namedProfile = (name, presets) => asArmError(`preset \`${name}\``, () => presetToProfile(name, presets));

/** A preset written outside the pi-here config, in the same format. */
export const inlineProfile = (name, raw) => asArmError(`preset \`${name}\``, () => normalizeProfile(raw));

/** The arguments pi-here would give `pi`, launched directly. */
export const piArgsFor = (profile, config, options) =>
  buildCommand(profile, { ...config, launcher: 'pi' }, options).args;
