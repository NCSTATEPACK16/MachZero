/** M6d step 5: the loudness meter's arithmetic (BS.1770 blocks and gates over the tap's power readings). */
import { describe, expect, it } from 'vitest';
import { LoudnessGauge } from '../LoudnessTap';

const lufs = (p: number) => -0.691 + 10 * Math.log10(p);

describe('LoudnessGauge', () => {
  it('a steady level reads its loudness, short-term and integrated, whatever the frame lengths', () => {
    const g = new LoudnessGauge();
    const p = 0.01;
    for (let t = 0; t < 10; t += 1 / 57) g.feed(p, 1 / 57);
    expect(g.short).toBeCloseTo(lufs(p), 6);
    expect(g.integrated).toBeCloseTo(lufs(p), 6);
  });

  it('gates out silence (−70 LUFS) and quiet passages (10 LU under the loud ones)', () => {
    const g = new LoudnessGauge();
    for (let i = 0; i < 300; i++) g.feed(0.01, 1 / 60); // 5 s loud
    for (let i = 0; i < 300; i++) g.feed(1e-9, 1 / 60); // 5 s silent
    for (let i = 0; i < 300; i++) g.feed(0.01 / 1000, 1 / 60); // 5 s at −30 LU
    // 47 loud blocks, then the three that straddle the edge (¾, ½, ¼ loud) pass the gates; the rest are gated out.
    expect(g.integrated).toBeCloseTo(lufs((0.01 * (47 + 0.75 + 0.5 + 0.25)) / 50), 6);
    // Short-term is the last 3 s only.
    expect(g.short).toBeCloseTo(lufs(0.01 / 1000), 6);
  });

  it('reads −∞ before any reading and after a reset', () => {
    const g = new LoudnessGauge();
    expect(g.integrated).toBe(-Infinity);
    g.feed(0.01, 1);
    g.reset();
    expect(g.short).toBe(-Infinity);
    expect(g.integrated).toBe(-Infinity);
  });
});
