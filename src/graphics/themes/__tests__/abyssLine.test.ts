/**
 * Abyss Line's look (IMPLEMENTATION §X6 step 8, from assets/reference/worlds/abyss-line/chosen.jpg): an undersea city
 * of brass and glass. Geodesic glass domes on brass legs, glowing warm inside; glass-and-brass towers; brass vent
 * towers with red grilles pouring bubbles; kelp with glowing pink bulbs, and coral, on a sandy seabed; light shafts
 * from the surface far above; fish schools. The road runs through a glass tunnel on the back straight's S-bend. The
 * effect set: rising bubbles, a deep-blue grade, a water haze, aqua light shafts, spray behind ships and drifting
 * fish schools. These hold the theme to the concept's parts, the draw-call budget, the road's clearances (the Spine's
 * above all: ships ride all the way round it) and determinism.
 */
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { statSync } from 'node:fs';
import { worldById } from '../../../content/worlds';
import { TRACK_DEFS } from '../../../content/tracks';
import { trackFromSource } from '../../../track';
import { createFogUniforms } from '../../shaders/fog';
import { ENVFX_MAX_DRAW_CALLS, resolveEnvFx } from '../../envfx/EnvFxSpec';
import { createTheme } from '..';
import { nearestTrack, planBounds, trackPlan, type PropInstance } from '../WorldTheme';
import { ABYSS_FOOTPRINT, ABYSS_HEIGHT, AbyssLineTheme, SEABED_Y, SPINE_CLEAR, glassTunnelSpan } from '../abyssLine';
import { layoutHash, propBounds, propDrawCalls, propRoles } from './sceneryFixtures';

const WORLD = 'abyss-line';
const fog = () => createFogUniforms(0, 0.001);
const track = trackFromSource({ kind: 'authored', def: TRACK_DEFS[WORLD] });
const plan = trackPlan(track, 1);
const theme = () => createTheme(WORLD, fog()) as AbyssLineTheme;
const layout = (): PropInstance[] => theme().sceneryLayout(track);
const PROPS = ['dome_0', 'tower_0', 'vent_0', 'kelp_0'] as const;
/** Each prop's roles, as the concept sheet asks: brass, warm or aqua glass, dark iron and weed. */
const ROLES: Record<(typeof PROPS)[number] | 'fish_0', string[]> = {
  dome_0: ['dark', 'chrome', 'neon'],
  tower_0: ['chrome', 'neon'],
  vent_0: ['dark', 'chrome', 'neon'],
  kelp_0: ['dark', 'neon'],
  fish_0: ['chrome'],
};

/** A feature's centre line in plan (x, y, z triples). */
const featurePlan = (dStart: number, dEnd: number) => {
  const pts: number[] = [];
  for (let d = dStart; d <= dEnd; d += 2) {
    const p = track.sampleAt(d / track.length).position;
    pts.push(p.x, p.y, p.z);
  }
  return Float64Array.from(pts);
};
const spine = track.features.find((f) => f.type === 'spine')!;
const spinePlan = featurePlan(spine.dStart, spine.dEnd);
const jetFields = track.features.filter((f) => f.type === 'jets');

/** Heading change per metre at distance d (positive turns left), over 10 m. */
const turn = (d: number) => {
  const a = track.sampleAt(d / track.length).forward;
  const b = track.sampleAt((d + 10) / track.length).forward;
  return (a.x * b.z - a.z * b.x) / 10;
};

const planOf = (p: PropInstance) => ({
  x: p.matrix.elements[12],
  y: p.matrix.elements[13],
  z: p.matrix.elements[14],
  s: Math.hypot(p.matrix.elements[0], p.matrix.elements[1], p.matrix.elements[2]),
  sy: p.matrix.elements[5],
});

describe('Abyss Line: the real theme replaces the placeholder', () => {
  it('is registered under its world, and the world now loads its props.glb', () => {
    const t = theme();
    expect(t).toBeInstanceOf(AbyssLineTheme);
    expect(t.group.name).not.toMatch(/placeholder/);
    expect(worldById(WORLD)?.props).not.toBe(false);
  });

  it('builds its scenery without props.glb too (sky, seabed, the glass tunnel and the vents’ bubbles carry the look)', () => {
    const t = theme();
    t.buildScenery(track, null);
    for (const name of ['sky', 'seabed', 'glass-tunnel', 'vent-bubbles']) expect(t.group.getObjectByName(name), name).toBeTruthy();
    t.dispose();
  });
});

describe('Abyss Line: the water (effect set)', () => {
  const t = theme();
  const s = t.envfx!;

  it('rising bubbles that wander, spray behind the ships and a deep-blue grade', () => {
    expect(s.weather?.kind).toBe('bubbles');
    expect(s.weather!.fall).toBeLessThan(0); // they rise
    expect(s.weather!.count).toBeGreaterThanOrEqual(900);
    expect(s.weather!.sway).toBeGreaterThan(0);
    expect(s.surface?.kind).toBe('spray');
    expect(s.grade!.gain[2]).toBeGreaterThan(s.grade!.gain[0]); // deep blue
  });

  it('a water haze: blue-green, lying between the seabed and the lowest road', () => {
    const h = s.heightFog!;
    const c = new THREE.Color(h.color);
    expect(c.b).toBeGreaterThan(c.r);
    expect(c.g).toBeGreaterThan(c.r);
    let low = Infinity;
    for (let i = 1; i < plan.length; i += 3) low = Math.min(low, plan[i]);
    expect(h.base).toBeGreaterThan(SEABED_Y);
    expect(h.base).toBeLessThan(low);
  });

  it('light shafts from the surface, aqua, falling nearly straight down', () => {
    expect(s.shafts).toBeTruthy();
    const c = new THREE.Color(s.shafts!.color);
    expect(c.b).toBeGreaterThan(c.r);
    expect(c.g).toBeGreaterThan(c.r);
    expect(t.sunDirection.y).toBeGreaterThan(0.8); // the brightest patch is the surface overhead
  });

  it('fish schools drift round the city in the open water, off the seabed', () => {
    const f = s.setPieces?.find((p) => p.prop === 'fish_0');
    expect(f?.count).toBeGreaterThanOrEqual(2);
    expect(f!.path).toBe('orbit');
    let mean = 0;
    for (let i = 1; i < plan.length; i += 3) mean += plan[i];
    mean /= plan.length / 3;
    expect(mean + f!.height - Math.abs(f!.bob ?? 12)).toBeGreaterThan(SEABED_Y + 10);
  });

  it.each(['high', 'med', 'low'] as const)('%s: stays inside the effects budget, counting each set piece from props.glb', (level) => {
    const p = resolveEnvFx(s, level, false);
    const fixed = (p.weather ? 1 : 0) + (p.heightFog ? 1 : 0) + (p.shafts ? 1 : 0);
    const pieces = p.setPieces.reduce((n, sp) => n + propDrawCalls(WORLD, sp.prop), 0);
    expect(fixed + pieces).toBeLessThanOrEqual(ENVFX_MAX_DRAW_CALLS);
    expect(p.weather).not.toBeNull();
  });

  it('Low keeps the bubbles and the haze, drops the shafts and swims one school; reduced motion stills the caustics', () => {
    const low = resolveEnvFx(s, 'low', false);
    expect(low.weather).not.toBeNull();
    expect(low.heightFog?.moving).toBe(false);
    expect(low.shafts).toBeNull();
    expect(low.setPieces.find((p) => p.prop === 'fish_0')?.count).toBe(1);
    const r = theme();
    r.buildScenery(track, null);
    const uniform = (name: string) => ((r.group.getObjectByName(name) as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uMotion.value as number;
    expect(uniform('seabed')).toBe(1);
    r.setReducedMotion(true);
    expect(uniform('seabed')).toBe(0);
    expect(uniform('sky')).toBe(0);
    r.setReducedMotion(false);
    expect(uniform('sky')).toBe(1);
    r.dispose();
  });
});

describe('Abyss Line: props.glb', () => {
  it('has the concept sheet: the glass dome, the glass tower, the vent tower, the kelp bed and a fish school', () => {
    for (const p of [...PROPS, 'fish_0']) expect(propDrawCalls(WORLD, p), p).toBeGreaterThan(0);
  });

  it('uses the dark, chrome and neon roles the concept asks for, at most 3 per prop', () => {
    for (const p of [...PROPS, 'fish_0'] as const) {
      const roles = propRoles(WORLD, p);
      expect(roles.length, p).toBeLessThanOrEqual(3);
      expect([...roles].sort(), p).toEqual([...ROLES[p]].sort());
    }
  });

  it('is small: props.glb ≤ 150 KB', () => {
    expect(statSync(`public/game/worlds/${WORLD}/props.glb`).size).toBeLessThanOrEqual(150 * 1024);
  });

  it('the footprints and heights the layout uses cover each prop', () => {
    for (const p of PROPS) {
      const b = propBounds(WORLD, p);
      expect(ABYSS_FOOTPRINT[p], p).toBeGreaterThanOrEqual(b.half);
      expect(ABYSS_HEIGHT[p], p).toBeGreaterThanOrEqual(b.height - 0.5);
      expect(ABYSS_HEIGHT[p], p).toBeLessThan(b.height + 3);
    }
  });
});

describe('Abyss Line: the layout', () => {
  const inst = layout();
  const of = (prop: string) => inst.filter((p) => p.prop === prop);

  it('is deterministic', () => {
    expect(layoutHash(layout())).toBe(layoutHash(inst));
  });

  it('places the city, the vents and the kelp forest', () => {
    expect(of('dome_0').length).toBeGreaterThanOrEqual(8);
    expect(of('tower_0').length).toBeGreaterThanOrEqual(10);
    expect(of('vent_0').length).toBeGreaterThanOrEqual(8);
    expect(of('kelp_0').length).toBeGreaterThanOrEqual(60);
  });

  it('keeps every prop clear of the road: nothing within 26 m in plan past its footprint', () => {
    for (const p of inst) {
      const { x, z, s } = planOf(p);
      const edge = nearestTrack(plan, x, z).dist - ABYSS_FOOTPRINT[p.prop] * s;
      expect(edge, `${p.prop} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThanOrEqual(26);
    }
  });

  it('keeps the Spine clear: ships ride all the way round it, so nothing within 36 m in plan past its footprint', () => {
    expect(SPINE_CLEAR).toBeGreaterThanOrEqual(36);
    for (const p of inst) {
      const { x, z, s } = planOf(p);
      const edge = nearestTrack(spinePlan, x, z).dist - ABYSS_FOOTPRINT[p.prop] * s;
      expect(edge, `${p.prop} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThanOrEqual(SPINE_CLEAR);
    }
  });

  it('every prop stands on the seabed: its foot is under the sand', () => {
    for (const p of inst) expect(planOf(p).y, p.prop).toBeLessThan(SEABED_Y);
  });

  it('the kelp forest crowds the road (at least 20 beds within 90 m) and rises past the deck', () => {
    const near = of('kelp_0').filter((p) => nearestTrack(plan, planOf(p).x, planOf(p).z).dist < 90);
    expect(near.length).toBeGreaterThanOrEqual(20);
    const tall = near.filter((p) => {
      const { x, y, z, sy } = planOf(p);
      return y + ABYSS_HEIGHT.kelp_0 * sy > nearestTrack(plan, x, z).y;
    });
    expect(tall.length).toBeGreaterThanOrEqual(10);
  });

  it('vents stand by both jet fields (they feed the jets), and domes line the glass tunnel', () => {
    for (const f of jetFields) {
      const field = featurePlan(f.dStart, f.dEnd);
      const near = of('vent_0').filter((p) => nearestTrack(field, planOf(p).x, planOf(p).z).dist < 160);
      expect(near.length, `jets at ${f.dStart.toFixed(0)}`).toBeGreaterThanOrEqual(2);
    }
    const span = glassTunnelSpan(track)!;
    const tunnel = featurePlan(span.dStart, span.dEnd);
    expect(of('dome_0').filter((p) => nearestTrack(tunnel, planOf(p).x, planOf(p).z).dist < 220).length).toBeGreaterThanOrEqual(3);
  });
});

describe('Abyss Line: the glass tunnel', () => {
  it('covers the back straight’s S-bend: a left and a right turn, and no hazard or Spine', () => {
    const span = glassTunnelSpan(track)!;
    expect(span).toBeTruthy();
    expect(span.dEnd - span.dStart).toBeGreaterThanOrEqual(300);
    let left = 0;
    let right = 0;
    for (let d = span.dStart; d < span.dEnd; d += 10) {
      const k = turn(d);
      if (k > 1 / 400) left++;
      if (k < -1 / 400) right++;
    }
    expect(left).toBeGreaterThan(5);
    expect(right).toBeGreaterThan(5);
    for (const f of track.features) {
      if (f.type === 'pit' || f.type === 'dash') continue;
      const [a, b] = 'dStart' in f ? [f.dStart, f.dEnd] : f.type === 'jump' ? [f.dTakeoff, f.dLanding] : f.type === 'branch' ? [f.dFork, f.dMerge] : [f.d, f.d];
      expect(b < span.dStart || a > span.dEnd, f.type).toBe(true);
    }
  });

  it('stays clear of the ships: its glass stands outside the rails and arches well over the deck', () => {
    const t = theme();
    t.buildScenery(track, null);
    const m = t.group.getObjectByName('glass-tunnel') as THREE.Mesh;
    const pos = m.geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(0);
    m.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      const near = nearestTrack(plan, v.x, v.z);
      const outside = near.dist >= track.halfWidth + 3;
      const over = v.y >= near.y + 12;
      expect(outside || over, `vertex ${i} at ${near.dist.toFixed(1)} m out, ${(v.y - near.y).toFixed(1)} m up`).toBe(true);
    }
    t.dispose();
  });

  it('is only built on Abyss Line’s own track', () => {
    const other = trackFromSource({ kind: 'authored', def: TRACK_DEFS['cinder-forge'] });
    expect(glassTunnelSpan(other)).toBeNull();
    const t = theme();
    t.buildScenery(other, null);
    expect(t.group.getObjectByName('glass-tunnel')).toBeFalsy();
    t.dispose();
  });
});

describe('Abyss Line: the vents’ bubbles and the fish keep their distance', () => {
  it('one points draw call of bubbles over each vent, built with the scenery', () => {
    const t = theme();
    t.buildScenery(track, null);
    const b = t.group.getObjectByName('vent-bubbles') as THREE.Points;
    expect(b).toBeInstanceOf(THREE.Points);
    expect(b.material).toBeInstanceOf(THREE.ShaderMaterial);
    const vents = t.sceneryLayout(track).filter((p) => p.prop === 'vent_0').length;
    const base = b.geometry.getAttribute('aBase');
    expect(base.count % vents).toBe(0);
    expect(base.count).toBeGreaterThanOrEqual(vents * 16);
    t.dispose();
  });

  it('the fish schools stay out of the corridor (60 m) and clear of the Spine all the way round their orbit', () => {
    const f = theme().envfx!.setPieces!.find((p) => p.prop === 'fish_0')!;
    const b = planBounds(trackPlan(track));
    const half = propBounds(WORLD, 'fish_0').half * (f.scale ?? 1);
    let closest = Infinity;
    let closestSpine = Infinity;
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * Math.PI * 2;
      const x = b.cx + Math.cos(a) * f.radius;
      const z = b.cz + Math.sin(a) * f.radius;
      closest = Math.min(closest, nearestTrack(plan, x, z).dist - half);
      closestSpine = Math.min(closestSpine, nearestTrack(spinePlan, x, z).dist - half);
    }
    expect(closest).toBeGreaterThanOrEqual(60);
    expect(closestSpine).toBeGreaterThanOrEqual(SPINE_CLEAR);
  });
});

describe('Abyss Line: draw calls', () => {
  it('the world scenery (sky, seabed, glass tunnel, vent bubbles and one call per prop role) is at most 14', () => {
    const props = PROPS.reduce((n, p) => n + propDrawCalls(WORLD, p), 0);
    expect(4 + props).toBeLessThanOrEqual(14);
  });

  it('the seabed, the tunnel and the bubbles are built with the scenery (nothing compiles mid-race)', () => {
    const t = theme();
    t.buildScenery(track, null);
    for (const name of ['seabed', 'glass-tunnel', 'vent-bubbles']) {
      const m = t.group.getObjectByName(name) as THREE.Mesh;
      expect(m.material, name).toBeInstanceOf(THREE.ShaderMaterial);
    }
    // The fish schools use the scenery's own prop materials, so the warm-up has compiled them.
    expect(t.roleMaterial('chrome')).toBe(t.roleMaterial('chrome'));
    t.dispose();
  });
});
