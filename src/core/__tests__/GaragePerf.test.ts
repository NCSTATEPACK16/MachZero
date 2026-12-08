import { describe, expect, it } from 'vitest';
import { FrameStats } from '../FrameStats';
import { GARAGE_SETTLE_MS, GaragePerf } from '../GaragePerf';

const frame = (ms = 16.7) => ({ frameMs: ms, simMs: 0, updateMs: 1, renderMs: 2 });

describe('FrameStats.clear', () => {
  it('empties the window and the run', () => {
    const s = new FrameStats(10);
    for (let i = 0; i < 20; i++) s.push(frame(40));
    s.clear();
    expect(s.size).toBe(0);
    expect(s.summary()).toMatchObject({ frames: 0, p95: 0, worst: 0, hitches: 0 });
    s.push(frame(16));
    expect(s.summary()).toMatchObject({ frames: 1, p50: 16, p95: 16 });
  });
});

describe('GaragePerf (IMPLEMENTATION §G decision 17)', () => {
  it('records only garage frames, after the screen settles, and summarises the visit on the way out', () => {
    const g = new GaragePerf();
    // Race or menu frames are not counted.
    expect(g.frame(false, frame(40), 100, 1000)).toBeNull();
    expect(g.stats.size).toBe(0);
    // The first half second in the garage (the screen and the ship being built) is skipped.
    let t = 0;
    while (t < GARAGE_SETTLE_MS) {
      expect(g.frame(true, frame(30), 46, 14000)).toBeNull();
      t += 30;
    }
    expect(g.stats.size).toBe(0);
    for (let i = 0; i < 600; i++) expect(g.frame(true, frame(i % 20 === 0 ? 25 : 16.7), 46, 14000)).toBeNull();
    expect(g.live).toBe(true);
    const visit = g.frame(false, frame(), 200, 90000);
    expect(visit).not.toBeNull();
    expect(visit!.summary.frames).toBe(600);
    expect(visit!.summary.p95).toBeCloseTo(25);
    expect(visit!.summary.p50).toBeCloseTo(16.7);
    // The garage frame's calls and triangles, not the next screen's.
    expect(visit!.calls).toBe(46);
    expect(visit!.triangles).toBe(14000);
    expect(g.last).toBe(visit);
    expect(g.live).toBe(false);
  });

  it('starts each visit afresh, and a visit too short to settle leaves no summary', () => {
    const g = new GaragePerf();
    for (let i = 0; i < 100; i++) g.frame(true, frame(), 40, 1);
    const first = g.frame(false, frame(), 0, 0)!;
    expect(first.summary.frames).toBeGreaterThan(0);
    g.frame(true, frame(), 40, 1);
    expect(g.frame(false, frame(), 0, 0)).toBeNull();
    expect(g.last).toBe(first);
    for (let i = 0; i < 100; i++) g.frame(true, frame(20), 40, 1);
    const second = g.frame(false, frame(), 0, 0)!;
    expect(second.summary.frames).toBeLessThan(100);
    expect(second.summary.p50).toBeCloseTo(20);
  });

  it('the window holds a whole minute of frames', () => {
    expect(new GaragePerf().stats.capacity).toBeGreaterThanOrEqual(3600);
  });
});
