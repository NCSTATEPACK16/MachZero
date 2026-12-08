import { describe, expect, it } from 'vitest';
import type { Loadout, PartSlot, PartTier } from '../../core/contracts';
import { RIVAL_FITS } from '../../content/pilots';
import { ACCENT_GLSL, TOP_UP, accentLevel, accentMask } from '../shipAccents';

const parts = (engine: PartTier, booster: PartTier, stabilizer: PartTier, hull: PartTier, aero: PartTier): Pick<Loadout, 'parts'> => ({
  parts: { engine, booster, stabilizer, hull, aero },
});

describe('accentLevel (IMPLEMENTATION §G decision 16)', () => {
  it('maps the sum of the five slots\' tiers: 0–1 → 0, 2–5 → 1, 6–10 → 2, ≥ 11 → 3, at every threshold', () => {
    const at = (sum: number) => {
      // Spread `sum` over the slots, at most 3 each.
      const t = [0, 0, 0, 0, 0] as PartTier[];
      for (let i = 0, left = sum; i < 5; i++) {
        t[i] = Math.min(3, left) as PartTier;
        left -= t[i];
      }
      return accentLevel(parts(t[0], t[1], t[2], t[3], t[4]));
    };
    const want = [0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3];
    for (let s = 0; s <= 15; s++) expect(at(s), `sum ${s}`).toBe(want[s]);
  });

  it('Stock is 0; four Mk III is 2; four Prototype is 3; four Mk III and an Aero Mk III (sum 10) is still 2, a Prototype Aero makes 3', () => {
    expect(accentLevel(parts(0, 0, 0, 0, 0))).toBe(0);
    expect(accentLevel(parts(2, 2, 2, 2, 0))).toBe(2);
    expect(accentLevel(parts(3, 3, 3, 3, 0))).toBe(3);
    expect(accentLevel(parts(2, 2, 2, 2, 2))).toBe(2);
    expect(accentLevel(parts(2, 2, 2, 2, 3))).toBe(3);
  });

  it('with `expansion` off (four slots, max 12) every level is reachable', () => {
    const seen = new Set<number>();
    for (let s = 0; s <= 12; s++) {
      const t = [0, 0, 0, 0].map((_, i) => Math.max(0, Math.min(3, s - i * 3))) as PartTier[];
      seen.add(accentLevel(parts(t[0], t[1], t[2], t[3], 0)));
    }
    expect([...seen].sort()).toEqual([0, 1, 2, 3]);
  });

  it('the rival fits: Rookie 0, Legend at least 2', () => {
    expect(accentLevel({ parts: RIVAL_FITS.rookie as Record<PartSlot, PartTier> })).toBe(0);
    expect(accentLevel({ parts: RIVAL_FITS.legend as Record<PartSlot, PartTier> })).toBeGreaterThanOrEqual(2);
  });
});

describe('accentMask', () => {
  const N = 64;
  /** Every point of a 64³ grid over the body box, on a wall (up 0), a slope either side of TOP_UP, and a deck (up 1). */
  const grid = function* () {
    for (const up of [0, TOP_UP - 0.01, TOP_UP, 1])
      for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) yield [i / (N - 1), j / (N - 1), k / (N - 1), up] as const;
  };

  it('is 0 at NO_DECAL_BODY (merged rival parts) at every level, wall or deck', () => {
    for (const level of [0, 1, 2, 3] as const) for (const up of [0, 1]) expect(accentMask(0, 0.5, 0.51, level, up)).toBe(0);
  });

  it('is 0 everywhere at level 0', () => {
    for (const [u, v, w, up] of grid()) if (accentMask(u, v, w, 0, up) !== 0) throw new Error(`lit at ${u} ${v} ${w} ${up}`);
  });

  it('each level\'s lit set contains the one before\'s, and adds to it', () => {
    const lit = [0, 0, 0, 0];
    for (const [u, v, w, up] of grid()) {
      let prev = 0;
      for (const level of [0, 1, 2, 3] as const) {
        const m = accentMask(u, v, w, level, up);
        if (m < prev) throw new Error(`level ${level} drops ${u} ${v} ${w} ${up}`);
        prev = m;
        lit[level] += m;
      }
    }
    expect(lit[0]).toBe(0);
    expect(lit[1]).toBeGreaterThan(lit[0]);
    expect(lit[2]).toBeGreaterThan(lit[1]);
    expect(lit[3]).toBeGreaterThan(lit[2]);
  });

  it('is symmetric across the centre line (v ↔ 1 − v)', () => {
    for (const [u, v, w, up] of grid()) for (const level of [1, 2, 3] as const) if (accentMask(u, v, w, level, up) !== accentMask(u, 1 - v, w, level, up)) throw new Error(`asymmetric at ${u} ${v} ${w} ${up}`);
  });

  it('level 1 is the chine pinline: on the walls, below the deck, along the body, off the nose and the tail', () => {
    expect(accentMask(0.5, 0.05, 0.37, 1, 0)).toBe(1);
    expect(accentMask(0.5, 0.05, 0.37, 1, TOP_UP - 0.01)).toBe(1);
    expect(accentMask(0.5, 0.05, 0.5, 1, 0)).toBe(0);
    expect(accentMask(0.5, 0.05, 0.2, 1, 0)).toBe(0);
    expect(accentMask(0.05, 0.05, 0.37, 1, 0)).toBe(0);
    expect(accentMask(0.95, 0.05, 0.37, 1, 0)).toBe(0);
  });

  it('the chine skips the decks: a deck at the chine\'s height stays dark (the G3 look check)', () => {
    expect(accentMask(0.5, 0.05, 0.37, 1, TOP_UP)).toBe(0);
    expect(accentMask(0.5, 0.2, 0.37, 3, 1)).toBe(0);
  });

  it('level 2 adds the spine pinline on the decks; level 3 the nose chevrons and a tail band', () => {
    expect(accentMask(0.5, 0.5, 0.5, 1, 1)).toBe(0);
    expect(accentMask(0.5, 0.5, 0.5, 2, 1)).toBe(1);
    expect(accentMask(0.5, 0.5, 0.5, 2, 0)).toBe(0); // not on a wall
    expect(accentMask(0.5, 0.5, 0.3, 2, 1)).toBe(0); // not on the belly
    expect(accentMask(0.5, 0.6, 0.5, 2, 1)).toBe(0);
    expect(accentMask(0.08, 0.3, 0.3, 2, 0)).toBe(0);
    expect(accentMask(0.08, 0.3, 0.3, 3, 0)).toBe(1); // the tail band, round the walls
    expect(accentMask(0.08, 0.3, 0.5, 3, 1)).toBe(0); // not across a deck (it read as a pale patch: G3 look check)
    let chevron = 0;
    let onWall = 0;
    for (let u = 0.8; u <= 0.92; u += 0.002) {
      chevron += accentMask(u, 0.5, 0.5, 3, 1) - accentMask(u, 0.5, 0.5, 2, 1);
      onWall += accentMask(u, 0.5, 0.5, 3, 0);
    }
    expect(chevron).toBeGreaterThan(0);
    // Each chevron arm is at least 0.04 of the body's length wide on the centre line (thinner ones vanished on Med).
    let arm = 0;
    for (let u = 0.8; u <= 0.87; u += 0.001) arm += accentMask(u, 0.5, 0.5, 3, 1);
    expect(arm).toBeGreaterThanOrEqual(38);
    expect(onWall).toBe(0);
  });

  it('the GLSL mirrors the TS twin\'s constants and takes `up` from the body coordinates\' screen derivatives', () => {
    for (const n of ['0.35', '0.39', '0.12', '0.88', '0.02', '0.15', '0.9', '0.06', '0.1', '0.8', '0.92', TOP_UP.toFixed(2)]) expect(ACCENT_GLSL).toContain(n);
    expect(ACCENT_GLSL).toMatch(/cross\(dFdx\(b\), dFdy\(b\)\)/);
    expect(ACCENT_GLSL).toMatch(/uniform int uAccent;/);
    expect(ACCENT_GLSL).toMatch(/uniform vec3 uAccentColor;/);
  });
});
