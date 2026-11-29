/**
 * The song registry (IMPLEMENTATION §M6.4): every written song and stinger by id. Imported only by the render Worker
 * and the main-thread render fallback (a lazy chunk), never by the page itself.
 */
import { abyssLine } from './abyss-line';
import { cinderForge } from './cinder-forge';
import { cryoStation } from './cryo-station';
import type { MusicId, SongDef } from './format';
import { jadeRuins } from './jade-ruins';
import { menu } from './menu';
import { neonBay } from './neon-bay';
import { orbitalRing } from './orbital-ring';
import { results } from './results';
import { STINGERS } from './stingers';
import { sunsetMesa } from './sunset-mesa';
import { tempestSpire } from './tempest-spire';

export const SONGS: Partial<Record<MusicId, SongDef>> = {
  menu,
  'neon-bay': neonBay,
  'sunset-mesa': sunsetMesa,
  'cryo-station': cryoStation,
  'jade-ruins': jadeRuins,
  'orbital-ring': orbitalRing,
  'tempest-spire': tempestSpire,
  'cinder-forge': cinderForge,
  'abyss-line': abyssLine,
  results,
  ...STINGERS,
};
