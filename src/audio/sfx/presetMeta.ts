/**
 * The M6 presets' playback data (IMPLEMENTATION §M6a): their ids (their levels are in the mix table, `mixLevels.ts`). Kept apart from the recipes
 * (`presets.ts`), which only the render Worker and the main-thread fallback (a lazy chunk) need, so the page itself does
 * not carry the synthesis code. `presets.test` checks both files name the same presets.
 */
import { PRESET_LEVELS } from '../mixLevels';

export { PRESET_LEVELS };

export type PresetId = keyof typeof PRESET_LEVELS;
export const PRESET_IDS = Object.keys(PRESET_LEVELS) as PresetId[];

/**
 * BF: the beta feedback's sounds (the walls, `wall.*`, and the health warning, `energy.*`), held to their own share
 * (`BufferCache.BF_SHARE`), not the 3 MB.
 */
export const isBfPreset = (id: string): boolean => id.startsWith('wall.') || id.startsWith('energy.');

/** Presets rendered at their own sample rate rather than the batch's (the bank plays each at its rate). */
export const PRESET_RATES: Readonly<Partial<Record<PresetId, number>>> = {
  'energy.sting': 22050,
  'energy.klaxon': 22050,
  'energy.klaxon.critical': 22050,
};
