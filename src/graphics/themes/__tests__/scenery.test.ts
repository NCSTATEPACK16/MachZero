/**
 * The scenery pass on the five 2.0 worlds (SPEC §14, IMPLEMENTATION §S): the near-track placement helpers, today's
 * layouts pinned (they must not move), and each world's budget and props per km near the road.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../../../core/rng';
import { DENSITY_STEPS, NEAR_SCATTER_TRIES, lineTrack, nearScatter, nearestTrack, strideOrder, trackPlan, type TakenSpot } from '../WorldTheme';
import * as THREE from 'three';
import { skylinePlan } from '../neonBay';
import { tightBends } from '../sunsetMesa';
import { CONFIG } from '../../../core/config';
import { createFogUniforms } from '../../shaders/fog';
import { createTheme } from '..';
import { OLD_WORLDS, layoutHash, propDrawCalls, propRoles, propsPerKm, worldLayout, worldTrack, type OldWorld } from './sceneryFixtures';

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

  it('Neon Bay\'s procedural skyline is unchanged (its generator became a pure function for §S)', () => {
    const p = skylinePlan(worldTrack('neon-bay'));
    const hash = p.matrices.map((m) => m.elements.map((e) => Math.round(e * 1000))).flat().reduce((a, b) => (a * 31 + b) | 0, 7);
    expect([p.matrices.length, hash, p.tints.length, p.seeds.reduce((a, b) => a + b, 0).toFixed(9)]).toEqual([950, -817207040, 2850, '478.118182757']);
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

// ---------------------------------------------------------------------------
// Each world's dressing (§S steps 3–7): one world per commit
// ---------------------------------------------------------------------------

/** The worlds dressed so far. */
const DRESSED: OldWorld[] = ['neon-bay', 'sunset-mesa', 'cryo-station', 'jade-ruins', 'orbital-ring'];

/** §S "Budgets" (per world, every preset). */
const BUDGET: Record<OldWorld, { calls: number; tris: number; glbGrowth: number }> = {
  'neon-bay': { calls: 4, tris: 25_000, glbGrowth: 25 * 1024 },
  'sunset-mesa': { calls: 3, tris: 25_000, glbGrowth: 25 * 1024 },
  'cryo-station': { calls: 3, tris: 25_000, glbGrowth: 25 * 1024 },
  'jade-ruins': { calls: 2, tris: 15_000, glbGrowth: 20 * 1024 },
  'orbital-ring': { calls: 4, tris: 25_000, glbGrowth: 25 * 1024 },
};
/** props.glb on `main` before §S (bytes). */
const GLB_BEFORE: Record<OldWorld, number> = { 'neon-bay': 36616, 'sunset-mesa': 79892, 'cryo-station': 47560, 'jade-ruins': 46796, 'orbital-ring': 45336 };
/** Props within 150 m of the road per km: at least this many on High and on Low (§14.2). */
const PER_KM = { high: 20, low: 7 };
/**
 * How far each new instance reaches from its origin in plan at scale 1 (m), for the 26 m rule: the lamp's arm,
 * a sign's panel, a palm's fronds, a cargo pod's length (it turns at random), and so on.
 */
const REACH: Record<string, number> = {
  lamp_0: 4.6, sign_0: 4.4, palm_0: 4, palm_1: 4, palm_2: 4,
  boulder_0: 5, chevron_0: 5.2, cactus_0: 2, cactus_1: 2, pylon_0: 2.4,
  icerock_0: 8, crate_0: 6.5, spire_1: 9,
  lantern_0: 1.4, statue_0: 3,
  beacon_0: 1.8, cargo_0: 10, module_0: 20, dish_0: 9,
};

type Report = Record<string, number>;
let report: Report | null = null;
async function triangles(world: OldWorld, prop: string): Promise<number> {
  if (!report) {
    const mod = (await import(/* @vite-ignore */ `${'../../../../scripts/check-assets.mjs'}`)) as { checkAssets(): Promise<{ report: Report }> };
    report = (await mod.checkAssets()).report;
  }
  const n = report[`${world}/${prop}`];
  if (n === undefined) throw new Error(`no triangle count for ${world}/${prop}`);
  return n;
}

describe.each(DRESSED)('%s dressing (§S)', (world) => {
  const layout = worldLayout(world);
  const head = layout.slice(0, BEFORE[world].count);
  const tail = layout.slice(BEFORE[world].count);
  const oldProps = new Set(head.map((p) => p.prop));
  const newTypes = [...new Set(tail.map((p) => p.prop))].filter((p) => !oldProps.has(p));

  it('adds dressing after today\'s props', () => {
    expect(tail.length).toBeGreaterThan(0);
  });

  it(`adds at most its draw calls (one per role of each new prop type), at most its triangles on High, and props.glb grows within budget`, async () => {
    const calls = newTypes.reduce((a, p) => a + propDrawCalls(world, p), 0);
    expect(calls).toBeLessThanOrEqual(BUDGET[world].calls);
    let tris = 0;
    for (const p of tail) tris += await triangles(world, p.prop);
    expect(tris).toBeLessThanOrEqual(BUDGET[world].tris);
    const { statSync } = await import('node:fs');
    expect(statSync(`public/game/worlds/${world}/props.glb`).size - GLB_BEFORE[world]).toBeLessThanOrEqual(BUDGET[world].glbGrowth);
  });

  it(`has at least ${PER_KM.high} props per km within 150 m of the road on High and ${PER_KM.low} on Low`, () => {
    expect(propsPerKm(world, layout, 1)).toBeGreaterThanOrEqual(PER_KM.high);
    expect(propsPerKm(world, layout, DENSITY_STEPS[0])).toBeGreaterThanOrEqual(PER_KM.low);
  });

  it(`puts nothing new within ${NEAR_LIMIT} m of any part of the road, at each instance's scale`, () => {
    const fine = trackPlan(worldTrack(world), 1);
    for (const p of tail) {
      const e = p.matrix.elements;
      const reach = (REACH[p.prop] ?? Number.NaN) * Math.hypot(e[0], e[1], e[2]);
      expect(nearestTrack(fine, e[12], e[14]).dist - reach, `${p.prop} at ${e[12].toFixed(0)}, ${e[14].toFixed(0)}`).toBeGreaterThanOrEqual(NEAR_LIMIT);
    }
  });

  it('is deterministic per track', () => {
    expect(layoutHash(worldLayout(world))).toBe(layoutHash(layout));
  });
});

describe('Neon Bay (§S step 3)', () => {
  const layout = worldLayout('neon-bay').slice(BEFORE['neon-bay'].count);
  const of = (prop: string) => layout.filter((p) => p.prop === prop);

  it('streetlights line the road in pairs, rising 10 m above the deck, arms toward the road; Low keeps an even rhythm', () => {
    const lamps = of('lamp_0');
    expect(lamps.length).toBeGreaterThanOrEqual(46); // "about 50" (§S)
    expect(lamps.length % 2).toBe(0);
    const track = worldTrack('neon-bay');
    const plan = trackPlan(track, 1);
    for (const l of lamps) {
      const e = l.matrix.elements;
      // 10 m above the road beside it: its centre, or its raised edge on a banked corner (at most half the road's width up).
      const top = e[13] + 37 * Math.hypot(e[4], e[5], e[6]);
      const { y } = nearestTrack(plan, e[12], e[14]);
      expect(top - y).toBeGreaterThanOrEqual(10 - 0.5);
      expect(top - y).toBeLessThanOrEqual(10 + track.halfWidth);
      // The arm (+X) points toward the road: a step along it gets closer.
      const ax = e[0] / Math.hypot(e[0], e[1], e[2]);
      const az = e[2] / Math.hypot(e[0], e[1], e[2]);
      expect(nearestTrack(plan, e[12] + ax * 3, e[14] + az * 3).dist).toBeLessThan(nearestTrack(plan, e[12], e[14]).dist);
    }
    // Low draws the first 35%: their stations round the lap leave no gap over twice the mean (the stride keeps 1.5×
    // between stations; skipped stretches such as the corkscrew and the start straight add the rest).
    const low = lamps.slice(0, Math.round(lamps.length * DENSITY_STEPS[0]));
    const at = [...new Set(low.map((l) => Math.round(track.project(new THREE.Vector3(l.matrix.elements[12], track.sampleAt(0).position.y, l.matrix.elements[14])).u * track.length / 10)))].sort((a, b) => a - b);
    const gaps = at.map((d, i) => ((at[(i + 1) % at.length] - d + track.length / 10) % (track.length / 10)));
    const mean = track.length / 10 / at.length;
    expect(Math.max(...gaps) / mean).toBeLessThanOrEqual(2);
  });

  it('24 signs and 24 more palms, closer in than today\'s', () => {
    expect(of('sign_0').length).toBe(24);
    expect(of('palm_0').length + of('palm_1').length + of('palm_2').length).toBe(24);
  });
});

describe('Sunset Mesa (§S step 4)', () => {
  const track = worldTrack('sunset-mesa');
  const layout = worldLayout('sunset-mesa').slice(BEFORE['sunset-mesa'].count);
  const of = (prop: string) => layout.filter((p) => p.prop === prop);

  it('chevron boards stand on the outside of the tight bends, facing the ships, arrows into the turn, the board just above the deck', () => {
    const bends = tightBends(track);
    expect(bends.length).toBeGreaterThanOrEqual(4);
    const boards = of('chevron_0');
    expect(boards.length).toBeGreaterThanOrEqual(bends.length * 3 - 6);
    expect(boards.length).toBeLessThanOrEqual(40);
    const q = new THREE.Quaternion();
    const pos = new THREE.Vector3();
    const scl = new THREE.Vector3();
    for (const b of boards) {
      b.matrix.decompose(pos, q, scl);
      const proj = track.project(pos.clone().setY(track.sampleAt(0).position.y));
      const s = track.sampleAt(proj.u);
      // The road curves the bend's way where the board stands (not into a chicane's next bend).
      const bend = { turn: Math.sign(s.curvature) };
      expect(Math.abs(s.curvature)).toBeGreaterThan(0);
      // Outside: on the side away from the turn.
      const lateral = new THREE.Vector3().subVectors(pos, s.position).setY(0).dot(new THREE.Vector3(s.right.x, 0, s.right.z).normalize());
      expect(Math.sign(lateral)).toBe(-bend.turn);
      // A face toward the ships; the arrows (slabs through the board, so the same from either face) point into the turn.
      const front = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
      const arrows = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
      expect(Math.abs(front.dot(s.forward))).toBeGreaterThan(0.7);
      expect(arrows.dot(s.right) * bend.turn).toBeGreaterThan(0.5);
      // The board (the top 1.6 m of 37) stands just above the deck.
      const boardBase = pos.y + 35.4 * scl.y;
      expect(boardBase - s.position.y).toBeGreaterThan(0);
      expect(boardBase - s.position.y).toBeLessThan(12 + track.halfWidth);
    }
  });

  it('60 boulders in clusters and 16 more cacti', () => {
    expect(of('boulder_0').length).toBe(60);
    expect(of('cactus_0').length + of('cactus_1').length).toBe(16);
  });
});

describe('Cryo Station (§S step 5)', () => {
  const layout = worldLayout('cryo-station').slice(BEFORE['cryo-station'].count);
  const of = (prop: string) => layout.filter((p) => p.prop === prop);

  it('60 ice shard clusters and 6 more ice spires', () => {
    expect(of('icerock_0').length).toBe(60);
    expect(of('spire_1').length).toBe(6);
  });

  it('30 containers in yards: each on the ground or squarely on another, side by side in rows', () => {
    const crates = of('crate_0');
    expect(crates.length).toBe(30);
    const ground = crates.filter((c) => Math.abs(c.matrix.elements[13] - CONFIG.GROUND_Y) < 0.01);
    const stacked = crates.filter((c) => c.matrix.elements[13] > CONFIG.GROUND_Y + 1);
    expect(ground.length + stacked.length).toBe(30);
    expect(stacked.length).toBeGreaterThan(0);
    for (const c of stacked) {
      expect(c.matrix.elements[13] - CONFIG.GROUND_Y).toBeCloseTo(5.35, 5);
      expect(ground.some((g) => Math.hypot(g.matrix.elements[12] - c.matrix.elements[12], g.matrix.elements[14] - c.matrix.elements[14]) < 0.01)).toBe(true);
    }
    // Rows: most containers have a neighbour 6.5 m away.
    const inRow = ground.filter((c) => ground.some((g) => g !== c && Math.abs(Math.hypot(g.matrix.elements[12] - c.matrix.elements[12], g.matrix.elements[14] - c.matrix.elements[14]) - 6.5) < 0.01));
    expect(inRow.length / ground.length).toBeGreaterThan(0.6);
  });
});

describe('Jade Ruins (§S step 6)', () => {
  const track = worldTrack('jade-ruins');
  const theme = createTheme('jade-ruins', createFogUniforms(0, 0.001));
  const layout = theme.sceneryLayout!(track).slice(BEFORE['jade-ruins'].count);
  const outcrops = (theme as unknown as { outcrops: { x: number; z: number; top: number; r: number }[] }).outcrops;
  const of = (prop: string) => layout.filter((p) => p.prop === prop);

  it('stone lanterns beside the road, each on a karst pillar, the lamp at about deck height, glowing jade', () => {
    const lanterns = of('lantern_0');
    expect(lanterns.length).toBeGreaterThanOrEqual(36);
    const plan = trackPlan(track, 1);
    const jade = new Set([0x2bffa8, 0x7dff3a]);
    for (const l of lanterns) {
      const e = l.matrix.elements;
      const scale = Math.hypot(e[4], e[5], e[6]);
      const lamp = e[13] + 10.5 * scale;
      const { y } = nearestTrack(plan, e[12], e[14]);
      expect(lamp - y).toBeGreaterThanOrEqual(-0.5);
      expect(lamp - y).toBeLessThanOrEqual(track.halfWidth);
      expect(outcrops.some((o) => Math.hypot(o.x - e[12], o.z - e[14]) < 0.01 && Math.abs(o.top - e[13]) < 0.01)).toBe(true);
      expect(jade.has(l.neon!.getHex())).toBe(true);
    }
  });

  it('4 more statues close in, on their own pillars; the pillars keep the 26 m rule too', () => {
    expect(of('statue_0').length).toBe(4);
    const fine = trackPlan(track, 1);
    const fresh = outcrops.slice(outcrops.length - of('lantern_0').length - 4);
    for (const o of fresh) expect(nearestTrack(fine, o.x, o.z).dist - o.r).toBeGreaterThanOrEqual(NEAR_LIMIT);
  });
});

describe('Orbital Ring (§S step 7)', () => {
  const track = worldTrack('orbital-ring');
  const all = worldLayout('orbital-ring');
  const layout = all.slice(BEFORE['orbital-ring'].count);
  const of = (prop: string) => layout.filter((p) => p.prop === prop);

  it('nav beacons float beside the road (in pairs; one side only beside the loop), 4 m above the deck and square to its up, clear of the ribs', () => {
    const beacons = of('beacon_0');
    expect(beacons.length).toBeGreaterThanOrEqual(50);
    const ribs = all.filter((p) => p.prop === 'rib_0').map((p) => new THREE.Vector3().setFromMatrixPosition(p.matrix));
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const scl = new THREE.Vector3();
    let inLoop = 0;
    for (const b of beacons) {
      b.matrix.decompose(pos, q, scl);
      const centre = pos.clone().addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(q), 3 * scl.y);
      const proj = track.project(centre);
      const s = track.sampleAt(proj.u);
      // 4 m above the deck along its up, and the beacon's axis along that up.
      const off = centre.clone().sub(s.position);
      expect(off.dot(s.up)).toBeCloseTo(4, 0);
      expect(new THREE.Vector3(0, 1, 0).applyQuaternion(q).dot(s.up)).toBeGreaterThan(0.98);
      if (track.loops.some((l) => proj.u >= l.uStart && proj.u <= l.uEnd)) inLoop++;
      expect(ribs.every((r) => r.distanceTo(s.position) > 10)).toBe(true);
    }
    expect(inLoop).toBeGreaterThan(0);
  });

  it('30 cargo pods drift in clusters 10–40 m above or below the road; 6 more modules and 6 more dishes', () => {
    const pods = of('cargo_0');
    expect(pods.length).toBe(30);
    const plan = trackPlan(track, 1);
    for (const p of pods) {
      const e = p.matrix.elements;
      const dy = Math.abs(e[13] - nearestTrack(plan, e[12], e[14]).y);
      expect(dy).toBeGreaterThanOrEqual(10 - 3); // measured from the nearest centre-line point, not the sample the pod came from
      expect(dy).toBeLessThanOrEqual(40 + 3);
    }
    expect(of('module_0').length).toBe(6);
    expect(of('dish_0').length).toBe(6);
  });
});
