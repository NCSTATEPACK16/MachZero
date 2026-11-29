/**
 * The mix (IMPLEMENTATION §M6d step 5): every level M6 sets, in one table, so later tuning is one file. v1's own
 * recipes (`sfx/v1Sounds.ts`, the engine's formulas in `RaceSounds`) keep v1's numbers; what is here scales the M6
 * parts around them.
 */
import type { EngineClass } from './EngineVoice';

/** The engine per class, × v1's level (Balanced is v1 exactly). */
export const ENGINE_TRIM: Readonly<Record<EngineClass, number>> = { light: 1, balanced: 1, heavy: 1 };

/** A rival engine: × its engine level × v1's nearness (§M6d: nearness × 0.6). */
export const RIVAL_LEVEL = 0.6;
