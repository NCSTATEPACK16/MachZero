/**
 * The ambience loops' ids (IMPLEMENTATION §M6d): one per world and the crowd. The recipes (`ambience.ts`) load only in
 * the render Worker and the main-thread fallback; the page carries this list.
 */
import type { WorldId } from '../../content/worlds';

export type AmbienceId = WorldId | 'crowd';

export const AMBIENCE_IDS: readonly AmbienceId[] = ['neon-bay', 'sunset-mesa', 'cryo-station', 'jade-ruins', 'orbital-ring', 'tempest-spire', 'cinder-forge', 'abyss-line', 'crowd'];

export const isAmbienceId = (id: string): id is AmbienceId => (AMBIENCE_IDS as readonly string[]).includes(id);

/** The ambience loops' sample rate: half the songs', which their content (hum, wind, rain, insects) does not need. */
export const AMBIENCE_RATE_HZ = 22050;
