/**
 * The mix (IMPLEMENTATION §M6d step 5): every level M6 sets, in one table, so later tuning is one file. v1's own
 * recipes (`sfx/v1Sounds.ts`, the engine's formulas in `RaceSounds`) keep v1's numbers; what is here scales the M6
 * parts around them.
 */
import type { WorldId } from '../content/worlds';
import type { EngineClass } from './EngineVoice';

/** The engine per class, × v1's level (Balanced is v1 exactly). */
export const ENGINE_TRIM: Readonly<Record<EngineClass, number>> = { light: 1, balanced: 1, heavy: 1 };

/** A rival engine: × its engine level × v1's nearness (§M6d: nearness × 0.6). */
export const RIVAL_LEVEL = 0.6;

/** Each world's ambience loop (normalised to −18 LUFS in the render), × the ambience bus. */
export const AMBIENCE_TRIM: Readonly<Record<WorldId, number>> = {
  'neon-bay': 1,
  'sunset-mesa': 1,
  'cryo-station': 1,
  'jade-ruins': 1,
  'orbital-ring': 1,
  'tempest-spire': 1,
  'cinder-forge': 1,
  'abyss-line': 1,
};

/** The crowd's loop at the start line, × the ambience bus. */
export const CROWD_LEVEL = 1;

/** The echo in Cryo Station's pipe and on Abyss Line's Spine (§M6.1, §M6d): the send, its delay and its loop. */
export const ECHO = { send: 0.35, delay: 0.09, feedback: 0.35, lowpass: 2500, rise: 0.2, fall: 0.4 } as const;
