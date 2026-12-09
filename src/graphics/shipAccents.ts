/**
 * Accent lines on the chassis (IMPLEMENTATION §G decision 16): glowing pinlines that grow with the parts fitted,
 * drawn by `livery_primary`'s decal hook (the same program at every level; the level is a uniform).
 *
 * Masks are in the body coordinates baked into COLOR_0 (see ShipAssembly's DECAL_GLSL): u along 0 tail..1 nose,
 * v across 0..1 (0.5 on the centre line), w up 0..1, plus `up`, how much the surface faces up or down (|n.z| of its
 * normal in body coordinates: 0 on a wall, 1 on a deck). w spans the whole body box, fins and canopy included, so
 * the decks sit near w 0.4–0.65 and the walls below them (measured on all six chassis in the G3 look check, which
 * replaced the spec's w > 0.85 spine and w 0.48–0.52 chine: those hit fin tips and lit whole decks).
 * Each level adds to the one before:
 * - 1: a chine pinline down both sides (walls, w 0.35–0.39, u 0.12–0.88);
 * - 2: a spine pinline along the top (decks, |v − 0.5| < 0.02, w > 0.35, u 0.15–0.9);
 * - 3: two nose chevrons (decks, w > 0.35, u 0.8–0.92) and a tail band (walls, u 0.06–0.1, round the sides; across a
 *   flat rear deck it read as a pale patch).
 * Every mask needs u ≥ 0.06, so it is 0 at NO_DECAL_BODY (u = 0): merged rival parts never glow.
 *
 * `accentMask` is the tested truth; ACCENT_GLSL mirrors it line for line. Change both together.
 */
import type { Loadout } from '../core/contracts';
import { PART_SLOTS } from '../content/parts';

export type AccentLevel = 0 | 1 | 2 | 3;

/** The accent colour (the livery glow) is added to the emissive at this intensity. */
export const ACCENT_INTENSITY = 1.6;

/** The level for a loadout, from the sum of its slots' tiers: 0–1 → 0, 2–5 → 1, 6–10 → 2, ≥ 11 → 3. */
export function accentLevel(loadout: Pick<Loadout, 'parts'>): AccentLevel {
  let sum = 0;
  for (const slot of PART_SLOTS) sum += loadout.parts[slot] ?? 0;
  return sum >= 11 ? 3 : sum >= 6 ? 2 : sum >= 2 ? 1 : 0;
}

/** A surface with up ≥ TOP_UP is a deck (spine, chevrons); below it, a wall (chine). About 30° of real slope. */
export const TOP_UP = 0.5;
/** Decks above this height are the top of the ship; the belly is below. */
const DECK_W = 0.35;

/** Nose chevrons: centred on the line at these u, their arms sweeping back by CHEVRON_SWEEP × |v − 0.5|. */
const CHEVRONS = [0.84, 0.89] as const;
const CHEVRON_SWEEP = 0.5;
const CHEVRON_HALF = 0.02;

const inRange = (x: number, lo: number, hi: number) => x >= lo && x <= hi;

/**
 * 1 where `level`'s accent lines cover the body point (u, v, w) on a surface facing `up` (0 a wall, 1 a deck), else 0.
 * See ACCENT_GLSL (its mirror).
 */
export function accentMask(u: number, v: number, w: number, level: AccentLevel, up: number): 0 | 1 {
  if (level < 1) return 0;
  const av = Math.abs(v - 0.5);
  const deck = up >= TOP_UP && w > DECK_W;
  // Level 1: the chine pinline, on the walls.
  if (up < TOP_UP && inRange(w, 0.35, 0.39) && inRange(u, 0.12, 0.88)) return 1;
  if (level < 2) return 0;
  // Level 2: the spine pinline, on the decks.
  if (deck && av < 0.02 && inRange(u, 0.15, 0.9)) return 1;
  if (level < 3) return 0;
  // Level 3: the tail band round the walls, and two nose chevrons on the decks.
  if (up < TOP_UP && inRange(u, 0.06, 0.1)) return 1;
  if (deck && inRange(u, 0.8, 0.92)) {
    for (const c of CHEVRONS) if (Math.abs(u - (c - CHEVRON_SWEEP * av)) < CHEVRON_HALF) return 1;
  }
  return 0;
}

/**
 * The fragment-shader mirror of `accentMask` (after DECAL_GLSL, which declares vBody). The constants are written
 * out so a test can check them against the TS twin.
 */
export const ACCENT_GLSL = /* glsl */ `
uniform int uAccent;
uniform vec3 uAccentColor;
float mzRange(float x, float lo, float hi) { return step(lo, x) * step(x, hi); }
float mzAccent(vec3 b) {
  if (uAccent < 1) return 0.0;
  float u = b.x, w = b.z, av = abs(b.y - 0.5);
  // up: the face's normal in body coordinates, from the screen derivatives (uAccent is uniform, so this is uniform
  // control flow). A face whose body coordinates do not change across the pixel reads as a deck.
  vec3 n = cross(dFdx(b), dFdy(b));
  float nl = length(n);
  float up = nl > 0.0 ? abs(n.z) / nl : 1.0;
  float top = step(${TOP_UP.toFixed(2)}, up);
  float deck = top * (1.0 - step(w, ${DECK_W}));
  // Level 1: the chine pinline, on the walls.
  float m = (1.0 - top) * mzRange(w, 0.35, 0.39) * mzRange(u, 0.12, 0.88);
  if (uAccent < 2) return m;
  // Level 2: the spine pinline, on the decks.
  m = max(m, deck * step(av, 0.02) * mzRange(u, 0.15, 0.9));
  if (uAccent < 3) return m;
  // Level 3: the tail band round the walls, and two nose chevrons on the decks.
  m = max(m, (1.0 - top) * mzRange(u, 0.06, 0.1));
  float nose = deck * mzRange(u, 0.8, 0.92);
  m = max(m, nose * step(abs(u - (${CHEVRONS[0]} - ${CHEVRON_SWEEP} * av)), ${CHEVRON_HALF}));
  m = max(m, nose * step(abs(u - (${CHEVRONS[1]} - ${CHEVRON_SWEEP} * av)), ${CHEVRON_HALF}));
  return m;
}
`;
