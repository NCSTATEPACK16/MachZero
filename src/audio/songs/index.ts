/**
 * The song registry (IMPLEMENTATION §M6.4): every written song and stinger by id. Imported only by the render Worker
 * and the main-thread render fallback (a lazy chunk), never by the page itself.
 */
import type { MusicId, SongDef } from './format';
import { menu } from './menu';
import { neonBay } from './neon-bay';
import { orbitalRing } from './orbital-ring';
import { results } from './results';
import { sunsetMesa } from './sunset-mesa';

export const SONGS: Partial<Record<MusicId, SongDef>> = {
  menu,
  'neon-bay': neonBay,
  'sunset-mesa': sunsetMesa,
  'orbital-ring': orbitalRing,
  results,
};
