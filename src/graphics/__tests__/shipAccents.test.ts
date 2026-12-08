import { describe, expect, it } from 'vitest';
import type { Loadout, PartSlot, PartTier } from '../../core/contracts';
import { RIVAL_FITS } from '../../content/pilots';
import { ACCENT_GLSL, accentLevel, accentMask } from '../shipAccents';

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
  /** Every point of a 64³ grid over the body box. */
  const grid = function* () {
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) yield [i / (N - 1), j / (N - 1), k / (N - 1)] as const;
  };

  it('is 0 at NO_DECAL_BODY (merged rival parts) at every level', () => {
    for (const level of [0, 1, 2, 3] as const) expect(accentMask(0, 0.5, 0.51, level)).toBe(0);
  });

  it('is 0 everywhere at level 0', () => {
    for (const [u, v, w] of grid()) if (accentMask(u, v, w, 0) !== 0) throw new Error(`lit at ${u} ${v} ${w}`);
  });

  it('each level\'s lit set contains the one before\'s, and adds to it', () => {
    const lit = [0, 0, 0, 0];
    for (const [u, v, w] of grid()) {
      let prev = 0;
      for (const level of [0, 1, 2, 3] as const) {
        const m = accentMask(u, v, w, level);
        if (m < prev) throw new Error(`level ${level} drops ${u} ${v} ${w}`);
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
    for (const [u, v, w] of grid()) for (const level of [1, 2, 3] as const) if (accentMask(u, v, w, level) !== accentMask(u, 1 - v, w, level)) throw new Error(`asymmetric at ${u} ${v} ${w}`);
  });

  it('level 1 is the chine pinline: mid-height, along the body, off the nose and the tail', () => {
    expect(accentMask(0.5, 0.05, 0.5, 1)).toBe(1);
    expect(accentMask(0.5, 0.05, 0.7, 1)).toBe(0);
    expect(accentMask(0.05, 0.05, 0.5, 1)).toBe(0);
    expect(accentMask(0.95, 0.05, 0.5, 1)).toBe(0);
  });

  it('level 2 adds the spine pinline on top; level 3 the nose chevrons and a tail band', () => {
    expect(accentMask(0.5, 0.5, 0.95, 1)).toBe(0);
    expect(accentMask(0.5, 0.5, 0.95, 2)).toBe(1);
    expect(accentMask(0.5, 0.6, 0.95, 2)).toBe(0);
    expect(accentMask(0.08, 0.3, 0.3, 2)).toBe(0);
    expect(accentMask(0.08, 0.3, 0.3, 3)).toBe(1); // the tail band, all round
    let chevron = 0;
    for (let u = 0.8; u <= 0.92; u += 0.002) chevron += accentMask(u, 0.5, 0.9, 3) - accentMask(u, 0.5, 0.9, 2);
    expect(chevron).toBeGreaterThan(0);
  });

  it('the GLSL mirrors the TS twin\'s constants', () => {
    for (const n of ['0.48', '0.52', '0.12', '0.88', '0.02', '0.85', '0.15', '0.9', '0.06', '0.1', '0.8', '0.92']) expect(ACCENT_GLSL).toContain(n);
    expect(ACCENT_GLSL).toMatch(/uniform int uAccent;/);
    expect(ACCENT_GLSL).toMatch(/uniform vec3 uAccentColor;/);
  });
});
