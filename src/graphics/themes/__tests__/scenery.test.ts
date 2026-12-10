/**
 * The scenery pass on the five 2.0 worlds (SPEC §14, IMPLEMENTATION §S): the near-track placement helpers, today's
 * layouts pinned (they must not move), and each world's budget and props per km near the road.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../../../core/rng';
import { DENSITY_STEPS, NEAR_SCATTER_TRIES, lineTrack, nearScatter, nearestTrack, strideOrder, trackPlan, type TakenSpot } from '../WorldTheme';
import { OLD_WORLDS, layoutHash, propRoles, worldLayout, worldTrack, type OldWorld } from './sceneryFixtures';

/** Nothing new comes closer to the centre line than this (m; the road is 28 m wide). */
const NEAR_LIMIT = 26;

/** Each world's layout before §S: its first `count` instances must stay exactly these, in this order. */
const BEFORE: Record<OldWorld, { count: number; hash: string }> = {
  'neon-bay': { count: 67, hash: 'baa154a8' },
  'sunset-mesa': { count: 118, hash: 'cdc6ea45' },
  'cryo-station': { count: 83, hash: '4c36871e' },
  'jade-ruins': { count: 116, hash: '8f5545cf' },
  'orbital-ring': { count: 56, hash: '3abe48d6' },
};

describe('today\'s props do not move (§S decision 3)', () => {
  it.each(OLD_WORLDS)('%s keeps its layout before §S as the head of its list', (world) => {
    const layout = worldLayout(world);
    const { count, hash } = BEFORE[world];
    expect(layout.length).toBeGreaterThanOrEqual(count);
    expect(layoutHash(layout.slice(0, count))).toBe(hash);
  });

  it('the layouts are deterministic per track', () => {
    for (const world of OLD_WORLDS) expect(layoutHash(worldLayout(world))).toBe(layoutHash(worldLayout(world)));
  });
});

/** The nine new props (§S "What each world gets"): their world and their roles, which are their draw calls. */
const NEW_PROPS: Record<string, { world: OldWorld; roles: string[] }> = {
  lamp_0: { world: 'neon-bay', roles: ['chrome', 'neon'] },
  sign_0: { world: 'neon-bay', roles: ['dark', 'neon'] },
  boulder_0: { world: 'sunset-mesa', roles: ['sandstone'] },
  chevron_0: { world: 'sunset-mesa', roles: ['chrome', 'neon'] },
  icerock_0: { world: 'cryo-station', roles: ['ice'] },
  crate_0: { world: 'cryo-station', roles: ['dark', 'neon'] },
  lantern_0: { world: 'jade-ruins', roles: ['neon', 'sandstone'] },
  beacon_0: { world: 'orbital-ring', roles: ['chrome', 'neon'] },
  cargo_0: { world: 'orbital-ring', roles: ['dark', 'neon'] },
};

describe('the nine new props (§S step 2)', () => {
  it.each(Object.entries(NEW_PROPS))('%s is in its world\'s props.glb with exactly its roles (at most 2)', (prop, { world, roles }) => {
    const got = propRoles(world, prop).sort();
    expect(got).toEqual(roles);
    expect(got.length).toBeLessThanOrEqual(2);
  });
});

describe('lineTrack', () => {
  const spec = { spacing: 160, lateral: [30, 36] as const, sides: 'both' as const };

  it('is deterministic per seed and keeps its posts at the lateral range from the road', () => {
    const track = worldTrack('sunset-mesa');
    const a = lineTrack(track, new Rng(7), spec);
    const b = lineTrack(track, new Rng(7), spec);
    expect(a.length).toBeGreaterThan(10);
    expect(a.flat().map((p) => p.position.toArray())).toEqual(b.flat().map((p) => p.position.toArray()));
    for (const pair of a) {
      expect(pair.map((p) => p.side)).toEqual([-1, 1]);
      for (const p of pair) {
        expect(p.lateral).toBeGreaterThanOrEqual(30);
        expect(p.lateral).toBeLessThan(36);
      }
    }
  });

  it('keeps the start straight clear and steps by the spacing', () => {
    const track = worldTrack('neon-bay');
    const posts = lineTrack(track, new Rng(1), spec);
    expect(posts[0][0].d).toBeGreaterThanOrEqual(300);
    expect(posts.at(-1)![0].d).toBeLessThan(track.length - 150);
    for (const pair of posts) expect((pair[0].d - 300) % 160).toBeCloseTo(0, 6);
  });

  it('alternates sides, one post per station, with `alternate`', () => {
    const posts = lineTrack(worldTrack('jade-ruins'), new Rng(2), { spacing: 100, lateral: [28, 34], sides: 'alternate' });
    expect(posts.every((p) => p.length === 1)).toBe(true);
    const sides = posts.map((p) => p[0].side);
    expect(new Set(sides)).toEqual(new Set([-1, 1]));
  });

  it('skips rolled sections (Neon Bay\'s corkscrew) unless the posts float', () => {
    const track = worldTrack('neon-bay');
    expect(track.corkscrew).not.toBeNull();
    const posts = lineTrack(track, new Rng(1), { ...spec, spacing: 20 });
    expect(posts.every((p) => p[0].up.y >= 0.8)).toBe(true);
    const all = lineTrack(track, new Rng(1), { ...spec, spacing: 20, minUp: -1 });
    expect(all.length).toBeGreaterThan(posts.length);
  });

  it('skips the pipe always, and loops and jump gaps unless asked', () => {
    const cryo = worldTrack('cryo-station');
    expect(cryo.pipes.length).toBeGreaterThan(0);
    const inPipe = (u: number) => cryo.pipes.some((p) => u >= p.uStart && u <= p.uEnd);
    expect(lineTrack(cryo, new Rng(3), { ...spec, spacing: 20, minUp: -1 }).some((p) => inPipe(p[0].d / cryo.length))).toBe(false);

    const orbit = worldTrack('orbital-ring');
    expect(orbit.loops.length).toBeGreaterThan(0);
    expect(orbit.jumps.length).toBeGreaterThan(0);
    const inLoop = (d: number) => orbit.loops.some((l) => d / orbit.length >= l.uStart && d / orbit.length <= l.uEnd);
    const inGap = (d: number) => orbit.jumps.some((j) => d >= j.dTakeoff && d <= j.dLanding);
    const ground = lineTrack(orbit, new Rng(4), { ...spec, spacing: 10 });
    expect(ground.some((p) => inLoop(p[0].d) || inGap(p[0].d))).toBe(false);
    const floating = lineTrack(orbit, new Rng(4), { ...spec, spacing: 10, includeLoops: true, includeJumps: true });
    expect(floating.some((p) => inLoop(p[0].d))).toBe(true);
    expect(floating.some((p) => inGap(p[0].d))).toBe(true);
  });

  it('with the plan, never puts a post nearer another leg of the road than its lateral range', () => {
    for (const world of OLD_WORLDS) {
      const track = worldTrack(world);
      const fine = trackPlan(track, 1);
      const posts = lineTrack(track, new Rng(5), { ...spec, spacing: 40, lateral: [NEAR_LIMIT + 2, NEAR_LIMIT + 6], plan: trackPlan(track), minUp: -1, includeLoops: true });
      for (const p of posts.flat()) expect(nearestTrack(fine, p.position.x, p.position.z).dist).toBeGreaterThan(NEAR_LIMIT);
    }
  });
});

describe('nearScatter', () => {
  const opts = (taken: TakenSpot[]) => ({ count: 60, clear: [30, 150] as const, footprint: 3, scale: [1, 2] as const, taken });

  it('is deterministic per seed and keeps every spot inside its band of every leg of the road, at its scale', () => {
    for (const world of OLD_WORLDS) {
      const track = worldTrack(world);
      const plan = trackPlan(track);
      const fine = trackPlan(track, 1);
      const a = nearScatter(track, plan, new Rng(11), opts([]));
      const b = nearScatter(track, plan, new Rng(11), opts([]));
      expect(a).toEqual(b);
      expect(a.length).toBe(60);
      for (const s of a) {
        const d = nearestTrack(fine, s.x, s.z).dist;
        expect(d - 3 * s.scale).toBeGreaterThan(NEAR_LIMIT);
        expect(d).toBeLessThan(150 + 1);
      }
    }
  });

  it('keeps clear of taken spots and of its own props', () => {
    const track = worldTrack('neon-bay');
    const plan = trackPlan(track);
    const blocker = nearScatter(track, plan, new Rng(1), opts([]));
    const taken: TakenSpot[] = blocker.map((s) => ({ x: s.x, z: s.z, r: 3 * s.scale }));
    const before = taken.length;
    const spots = nearScatter(track, plan, new Rng(2), opts(taken));
    expect(taken.length).toBe(before + spots.length);
    for (let i = 0; i < taken.length; i++)
      for (let j = i + 1; j < taken.length; j++) expect(Math.hypot(taken[i].x - taken[j].x, taken[i].z - taken[j].z)).toBeGreaterThan(taken[i].r + taken[j].r);
  });

  it('grows clusters round their centres', () => {
    const track = worldTrack('sunset-mesa');
    const spots = nearScatter(track, trackPlan(track), new Rng(3), { ...opts([]), cluster: [3, 5], spread: 20 });
    // Most spots have a neighbour within the spread (plus the gap and footprints).
    const close = spots.filter((s) => spots.some((t) => t !== s && Math.hypot(s.x - t.x, s.z - t.z) < 20 + 6 + 12));
    expect(close.length / spots.length).toBeGreaterThan(0.7);
  });

  it(`gives up after ${NEAR_SCATTER_TRIES} tries per prop (no endless loop when the band is full)`, () => {
    const track = worldTrack('orbital-ring');
    const plan = trackPlan(track);
    let calls = 0;
    const rng = new Rng(9);
    const counted = { next: () => (calls++, rng.next()), range: (a: number, b: number) => a + (b - a) * counted.next(), int: (a: number, b: number) => Math.floor(counted.range(a, b + 1)) } as unknown as Rng;
    // A band only 1 m wide and an impossible count: it must stop (each try draws at most 4 numbers, plus 1 per cluster).
    nearScatter(track, plan, counted, { count: 500, clear: [40, 41], footprint: 30, scale: [1, 1], taken: [] });
    expect(calls).toBeLessThanOrEqual(500 * NEAR_SCATTER_TRIES * 4 + 500 * 30);
  });
});

describe('strideOrder', () => {
  /** Largest cyclic gap among the first m of an order of n, over the mean gap n / m. */
  const worstGap = (n: number, m: number): number => {
    const o = strideOrder(n).slice(0, m).sort((a, b) => a - b);
    let worst = 0;
    for (let i = 0; i < m; i++) worst = Math.max(worst, (o[(i + 1) % m] - o[i] + n) % n || n);
    return worst / (n / m);
  };

  it('is a permutation', () => {
    for (const n of [1, 2, 5, 26, 51, 70]) expect(strideOrder(n).slice().sort((a, b) => a - b)).toEqual([...Array(n).keys()]);
  });

  it('keeps the gaps on Low and Med within 1.5× the mean, for any number of posts a world uses', () => {
    for (let n = 6; n <= 160; n++) for (const f of DENSITY_STEPS) expect(worstGap(n, Math.round(n * f)), `n ${n}, fraction ${f}`).toBeLessThanOrEqual(1.5);
  });

  it('puts Low\'s share first, then Med\'s', () => {
    const o = strideOrder(52);
    const low = new Set(o.slice(0, Math.round(52 * 0.35)));
    expect(o.slice(0, Math.round(52 * 0.7)).filter((i) => low.has(i)).length).toBe(low.size);
  });
});

it('the shared helpers allocate nothing per frame (they are build-time only: no theme calls them from update)', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['neonBay', 'sunsetMesa', 'cryoStation', 'jadeRuins', 'orbitalRing']) {
    const src = readFileSync(`src/graphics/themes/${f}.ts`, 'utf8');
    const update = src.slice(src.indexOf('  update('), src.indexOf('\n  }\n', src.indexOf('  update(')));
    expect(update).not.toMatch(/lineTrack|nearScatter|strideOrder/);
  }
});
