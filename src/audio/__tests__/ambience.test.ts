/**
 * M6d step 3: every world's ambience and the crowd (IMPLEMENTATION §M6d): each loop renders non-silent, 8–12 s, mono,
 * at its loudness, seamless and deterministic, within the memory budget; the speed fade. Each render prints its time,
 * loudness and band energies (the measure: nobody can listen in a cloud session).
 */
import { describe, expect, it } from 'vitest';
import { lufs } from '../dsp/loudness';
import { bandEnergy, peakOf, powerSpectrum, rms } from '../dsp/__tests__/spectrum';
import { AMBIENCE_BYTES, ambienceBytes, speedFadeDb } from '../AmbiencePlayer';
import { AMBIENCE, AMBIENCE_LUFS, AMBIENCE_RATE, renderAmbience } from '../sfx/ambience';
import { AMBIENCE_IDS } from '../sfx/ambienceMeta';
import { CONFIG } from '../../core/config';

const SR = AMBIENCE_RATE;
const bands = (x: Float32Array): string => {
  const edges = [0, 120, 500, 2000, 6000, SR / 2];
  let total = 0;
  const e = edges.slice(1).map(() => 0);
  for (let off = 0; off + 8192 <= x.length; off += 8192) {
    const p = powerSpectrum(x, 8192, off);
    edges.slice(1).forEach((hi, i) => (e[i] += bandEnergy(p, SR, edges[i], hi)));
  }
  for (const v of e) total += v;
  return e.map((v) => `${Math.round((v / total) * 100)}`).join(' · ');
};

describe('the recipes', () => {
  it('cover every world and the crowd', () => {
    expect(Object.keys(AMBIENCE).sort()).toEqual([...AMBIENCE_IDS].sort());
  });
});

for (const id of AMBIENCE_IDS) {
  describe(`ambience ${id}`, () => {
    const t0 = performance.now();
    const loop = renderAmbience(id);
    const ms = performance.now() - t0;
    const seconds = loop.length / SR;
    const level = lufs([loop], SR);
    console.info(`[ambience] ${id}: ${seconds.toFixed(1)} s in ${ms.toFixed(0)} ms; ${level.toFixed(1)} LUFS, peak ${(20 * Math.log10(peakOf(loop))).toFixed(1)} dBFS; energy <120 · 120–500 · 0.5–2k · 2–6k · >6k: ${bands(loop)} %`);

    it('is 8–12 s of mono, non-silent and finite', () => {
      expect(seconds).toBeGreaterThanOrEqual(8);
      expect(seconds).toBeLessThanOrEqual(12);
      expect(loop.length).toBe(Math.round(AMBIENCE[id].seconds * SR));
      expect(loop.every(Number.isFinite)).toBe(true);
      expect(rms(loop)).toBeGreaterThan(0.01);
      // No stretch of a second is silent (a bed runs under the whole loop).
      for (let i = 0; i + SR <= loop.length; i += SR) expect(rms(loop, i, i + SR), `second ${i / SR}`).toBeGreaterThan(0.003);
    });

    it(`measures ${AMBIENCE_LUFS} LUFS (lower only if the peak limits it), peak ≤ 0.9`, () => {
      expect(peakOf(loop)).toBeLessThanOrEqual(0.9 + 1e-6);
      expect(level).toBeLessThanOrEqual(AMBIENCE_LUFS + 0.1);
      if (peakOf(loop) < 0.899) expect(level).toBeCloseTo(AMBIENCE_LUFS, 1);
      else expect(level).toBeGreaterThan(AMBIENCE_LUFS - 6);
    });

    it('loops seamlessly: no click at the loop point, and its level there matches the unfolded render', () => {
      const n = loop.length;
      // The step from the last sample to the first is no bigger than the loop's own steps.
      const steps: number[] = [];
      for (let i = 1; i < n; i++) steps.push(Math.abs(loop[i] - loop[i - 1]));
      steps.sort((a, b) => a - b);
      const p999 = steps[Math.floor(steps.length * 0.999)];
      expect(Math.abs(loop[0] - loop[n - 1])).toBeLessThanOrEqual(p999);
      // The level across the loop point (0.25 s each side) against the unfolded render's at the same place.
      const raw = renderAmbience(id, SR, true);
      const w = Math.round(0.25 * SR);
      const across = new Float32Array(2 * w);
      across.set(loop.subarray(n - w), 0);
      across.set(loop.subarray(0, w), w);
      const db = 20 * Math.log10(rms(across) / rms(raw, n - w, n + w));
      expect(Math.abs(db), `${db.toFixed(2)} dB`).toBeLessThanOrEqual(1);
    });

    it('renders the same samples twice', () => {
      const again = renderAmbience(id);
      expect(again).toEqual(loop);
    });
  });
}

describe('the budget', () => {
  it('one world and the crowd fit AMBIENCE_BYTES (mono, at the ambience rate)', () => {
    const crowd = ambienceBytes(AMBIENCE.crowd.seconds);
    for (const id of AMBIENCE_IDS) expect(ambienceBytes(AMBIENCE[id].seconds) + crowd).toBeLessThanOrEqual(AMBIENCE_BYTES);
  });
});

describe('the speed fade', () => {
  it('is 0 dB at rest and up to 100 km/h, −12 dB at top speed, linear in dB between', () => {
    expect(speedFadeDb(0)).toBe(0);
    expect(speedFadeDb(27.8)).toBe(0);
    expect(speedFadeDb(CONFIG.TOP_SPEED)).toBeCloseTo(-12, 9);
    expect(speedFadeDb((27.8 + CONFIG.TOP_SPEED) / 2)).toBeCloseTo(-6, 9);
    expect(speedFadeDb(CONFIG.BOOST_TOP_SPEED)).toBeCloseTo(-12, 9);
  });
});
