/**
 * Cinder Forge's look (IMPLEMENTATION §X5 step 8, from assets/reference/worlds/cinder-forge/chosen.jpg): a chrome
 * foundry in a volcano crater. Smelter towers and crucible gantries pouring molten metal stand in a lava floor among
 * basalt cliffs and lava-veined rock spires, under a smoky sky, with the crater's walls all round. The effect set:
 * rising embers, heat shimmer, a lava-lit height fog, sparks behind ships, drifting crucible gantries and light
 * shafts through the smoke. These hold the theme to the concept's parts, the draw-call budget, the road's clearances
 * (the Plunge's above all) and determinism.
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
import { CINDER_FOOTPRINT, CINDER_HEIGHT, CinderForgeTheme, LAVA_Y, PLUNGE_CLEAR } from '../cinderForge';
import { layoutHash, propDrawCalls, propRoles, propsGlb } from './sceneryFixtures';

const WORLD = 'cinder-forge';
const fog = () => createFogUniforms(0, 0.001);
const track = trackFromSource({ kind: 'authored', def: TRACK_DEFS[WORLD] });
const plan = trackPlan(track, 1);
const theme = () => createTheme(WORLD, fog()) as CinderForgeTheme;
const layout = (): PropInstance[] => theme().sceneryLayout(track);
const PROPS = ['smelter_0', 'gantry_0', 'crag_0', 'cliff_0'] as const;
/** Each prop's roles, as the concept sheet asks: chrome steel, glowing metal and lava, basalt. */
const ROLES: Record<(typeof PROPS)[number], string[]> = {
  smelter_0: ['dark', 'chrome', 'neon'],
  gantry_0: ['chrome', 'neon'],
  crag_0: ['dark', 'neon'],
  cliff_0: ['dark', 'neon'],
};

/** The Plunge's centre line in plan (x, y, z triples), from its feature span. */
const plunge = track.features.find((f): f is Extract<(typeof track.features)[number], { type: 'plunge' }> => f.type === 'plunge')!;
const plungePlan = (() => {
  const pts: number[] = [];
  for (let d = plunge.dStart; d <= plunge.dEnd; d += 2) {
    const p = track.sampleAt(d / track.length).position;
    pts.push(p.x, p.y, p.z);
  }
  return Float64Array.from(pts);
})();

/**
 * Bounds at scale 1 of a prop in props.glb, over its whole subtree (each prop is an empty with one mesh per role, each
 * mesh node carrying meshopt's dequantisation as its translation and scale): plan half-width and height.
 */
function bounds(prop: string): { half: number; height: number } {
  const g = propsGlb(WORLD) as unknown as {
    nodes: { name?: string; mesh?: number; children?: number[]; translation?: number[]; scale?: number[] }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min?: number[]; max?: number[]; componentType: number; normalized?: boolean }[];
  };
  let half = 0;
  let height = 0;
  const visit = (i: number) => {
    const node = g.nodes[i];
    const s = node.scale ?? [1, 1, 1];
    const t = node.translation ?? [0, 0, 0];
    if (node.mesh !== undefined)
      for (const prim of g.meshes[node.mesh].primitives) {
        const a = g.accessors[prim.attributes.POSITION];
        const k = a.normalized ? 1 / ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[a.componentType] : 1;
        for (const x of [a.min![0], a.max![0]]) for (const z of [a.min![2], a.max![2]]) half = Math.max(half, Math.hypot(x * k * s[0] + t[0], z * k * s[2] + t[2]));
        height = Math.max(height, a.max![1] * k * s[1] + t[1]);
      }
    node.children?.forEach(visit);
  };
  visit(g.nodes.findIndex((n) => n.name === prop));
  return { half, height };
}

const planOf = (p: PropInstance) => ({
  x: p.matrix.elements[12],
  y: p.matrix.elements[13],
  z: p.matrix.elements[14],
  s: Math.hypot(p.matrix.elements[0], p.matrix.elements[1], p.matrix.elements[2]),
  sy: p.matrix.elements[5],
});

describe('Cinder Forge: the real theme replaces the placeholder', () => {
  it('is registered under its world, and the world now loads its props.glb', () => {
    const t = theme();
    expect(t).toBeInstanceOf(CinderForgeTheme);
    expect(t.group.name).not.toMatch(/placeholder/);
    expect(worldById(WORLD)?.props).not.toBe(false);
  });

  it('builds its scenery without props.glb too (sky, lava floor and crater walls carry the look)', () => {
    const t = theme();
    t.buildScenery(track, null);
    expect(t.group.getObjectByName('sky')).toBeTruthy();
    expect(t.group.getObjectByName('lava-floor')).toBeTruthy();
    expect(t.group.getObjectByName('crater-walls')).toBeTruthy();
    t.dispose();
  });
});

describe('Cinder Forge: the forge (effect set)', () => {
  const t = theme();
  const s = t.envfx!;

  it('rising embers, heat shimmer, sparks behind the ships and a warm grade', () => {
    expect(s.weather?.kind).toBe('embers');
    expect(s.weather!.fall).toBeLessThan(0); // they rise off the lava
    expect(s.weather!.count).toBeGreaterThanOrEqual(1200);
    expect(t.shimmer).toBeGreaterThan(0);
    expect(s.surface?.kind).toBe('sparks');
    expect(s.grade!.gain[0]).toBeGreaterThan(s.grade!.gain[2]); // warm
  });

  it('a lava-lit height fog: warm, lying between the lava and the lowest road (the Plunge floor)', () => {
    const fogSpec = s.heightFog!;
    const c = new THREE.Color(fogSpec.color);
    expect(c.r).toBeGreaterThan(c.b * 2);
    let low = Infinity;
    for (let i = 1; i < plan.length; i += 3) low = Math.min(low, plan[i]);
    expect(fogSpec.base).toBeGreaterThan(LAVA_Y);
    expect(fogSpec.base).toBeLessThan(low);
    expect(fogSpec.bankSpeed).toBeGreaterThan(0);
  });

  it('crucible gantries drift round the crater floor, their feet in the lava', () => {
    const g = s.setPieces?.find((p) => p.prop === 'gantry_0');
    expect(g?.count).toBeGreaterThanOrEqual(2);
    expect(g!.path).toBe('orbit');
    expect(g!.bob).toBe(0);
    let mean = 0;
    for (let i = 1; i < plan.length; i += 3) mean += plan[i];
    mean /= plan.length / 3;
    const foot = mean + g!.height;
    expect(foot).toBeLessThanOrEqual(LAVA_Y);
    expect(foot).toBeGreaterThan(LAVA_Y - 15);
  });

  it('light shafts through the smoke, warm', () => {
    expect(s.shafts).toBeTruthy();
    const c = new THREE.Color(s.shafts!.color);
    expect(c.r).toBeGreaterThan(c.b);
  });

  it.each(['high', 'med', 'low'] as const)('%s: stays inside the effects budget, counting each set piece from props.glb', (level) => {
    const p = resolveEnvFx(s, level, false);
    const fixed = (p.weather ? 1 : 0) + (p.heightFog ? 1 : 0) + (p.shafts ? 1 : 0);
    const pieces = p.setPieces.reduce((n, sp) => n + propDrawCalls(WORLD, sp.prop), 0);
    expect(fixed + pieces).toBeLessThanOrEqual(ENVFX_MAX_DRAW_CALLS);
    expect(p.weather).not.toBeNull();
  });

  it('Low keeps the embers and the fog, drops the shafts and drifts one gantry; reduced motion stills the lava', () => {
    const low = resolveEnvFx(s, 'low', false);
    expect(low.weather).not.toBeNull();
    expect(low.heightFog?.moving).toBe(false);
    expect(low.shafts).toBeNull();
    expect(low.setPieces.find((p) => p.prop === 'gantry_0')?.count).toBe(1);
    const r = theme();
    r.buildScenery(track, null);
    const uniform = (name: string) => ((r.group.getObjectByName(name) as THREE.Mesh).material as THREE.ShaderMaterial).uniforms.uMotion.value as number;
    expect(uniform('lava-floor')).toBe(1);
    r.setReducedMotion(true);
    expect(uniform('lava-floor')).toBe(0);
    expect(uniform('crater-walls')).toBe(0);
    r.setReducedMotion(false);
    expect(uniform('crater-walls')).toBe(1);
    r.dispose();
  });
});

describe('Cinder Forge: props.glb', () => {
  it('has the concept sheet: the smelter tower, the crucible gantry, the lava rock spire, and the basalt cliffs of the rim', () => {
    for (const p of PROPS) expect(propDrawCalls(WORLD, p), p).toBeGreaterThan(0);
  });

  it('uses the dark, chrome and neon roles the concept asks for, at most 3 per prop', () => {
    for (const p of PROPS) {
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
      const b = bounds(p);
      expect(CINDER_FOOTPRINT[p], p).toBeGreaterThanOrEqual(b.half);
      expect(CINDER_HEIGHT[p], p).toBeGreaterThanOrEqual(b.height - 0.5);
      expect(CINDER_HEIGHT[p], p).toBeLessThan(b.height + 3);
    }
  });
});

describe('Cinder Forge: the layout', () => {
  const inst = layout();
  const of = (prop: string) => inst.filter((p) => p.prop === prop);

  it('is deterministic', () => {
    expect(layoutHash(layout())).toBe(layoutHash(inst));
  });

  it('places the forge, the spires and the rim cliffs', () => {
    expect(of('smelter_0').length).toBeGreaterThanOrEqual(10);
    expect(of('gantry_0').length).toBeGreaterThanOrEqual(6);
    expect(of('crag_0').length).toBeGreaterThanOrEqual(40);
    expect(of('cliff_0').length).toBeGreaterThanOrEqual(12);
  });

  it('keeps every prop clear of the road: nothing within 26 m in plan past its footprint', () => {
    for (const p of inst) {
      const { x, z, s } = planOf(p);
      const edge = nearestTrack(plan, x, z).dist - CINDER_FOOTPRINT[p.prop] * s;
      expect(edge, `${p.prop} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThanOrEqual(26);
    }
  });

  it('keeps the Plunge clear: nothing over or into it, within 40 m in plan past its footprint', () => {
    expect(PLUNGE_CLEAR).toBeGreaterThanOrEqual(40);
    for (const p of inst) {
      const { x, z, s } = planOf(p);
      const edge = nearestTrack(plungePlan, x, z).dist - CINDER_FOOTPRINT[p.prop] * s;
      expect(edge, `${p.prop} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThanOrEqual(PLUNGE_CLEAR);
    }
  });

  it('every prop stands in the lava: its foot is hidden under the lava floor', () => {
    for (const p of inst) expect(planOf(p).y, p.prop).toBeLessThan(LAVA_Y);
  });

  it('the rim cliffs flank the high road, their tops just under the deck', () => {
    for (const p of of('cliff_0')) {
      const { x, y, z, sy } = planOf(p);
      const road = nearestTrack(plan, x, z).y;
      const top = y + CINDER_HEIGHT.cliff_0 * sy;
      expect(road).toBeGreaterThan(140);
      expect(top).toBeLessThan(road - 4);
      expect(top).toBeGreaterThan(road - 40);
    }
  });

  it('gantries pour beside the Plunge floor, and smelters tower over it', () => {
    const floor = (p: PropInstance) => {
      const { x, z } = planOf(p);
      return nearestTrack(plungePlan, x, z).dist < 260;
    };
    expect(of('gantry_0').filter(floor).length).toBeGreaterThanOrEqual(2);
    expect(of('smelter_0').filter(floor).length).toBeGreaterThanOrEqual(3);
  });
});

describe('Cinder Forge: the crater and the drifting gantries keep their distance', () => {
  it('the crater walls stand well beyond the road all round (at least 300 m in plan)', () => {
    const t = theme();
    t.buildScenery(track, null);
    const walls = t.group.getObjectByName('crater-walls') as THREE.Mesh;
    const pos = walls.geometry.getAttribute('position');
    expect(pos.count).toBeGreaterThan(0);
    walls.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let closest = Infinity;
    for (let i = 0; i < pos.count; i += 3) {
      v.fromBufferAttribute(pos, i).applyMatrix4(walls.matrixWorld);
      closest = Math.min(closest, nearestTrack(plan, v.x, v.z).dist);
    }
    expect(closest).toBeGreaterThanOrEqual(300);
    t.dispose();
  });

  it('the drifting gantries stay out of the corridor (80 m) and clear of the Plunge all the way round their orbit', () => {
    const g = theme().envfx!.setPieces!.find((p) => p.prop === 'gantry_0')!;
    const b = planBounds(trackPlan(track));
    const half = CINDER_FOOTPRINT.gantry_0 * (g.scale ?? 1);
    let closest = Infinity;
    let closestPlunge = Infinity;
    for (let k = 0; k < 720; k++) {
      const a = (k / 720) * Math.PI * 2;
      const x = b.cx + Math.cos(a) * g.radius;
      const z = b.cz + Math.sin(a) * g.radius;
      closest = Math.min(closest, nearestTrack(plan, x, z).dist - half);
      closestPlunge = Math.min(closestPlunge, nearestTrack(plungePlan, x, z).dist - half);
    }
    expect(closest).toBeGreaterThanOrEqual(80);
    expect(closestPlunge).toBeGreaterThanOrEqual(PLUNGE_CLEAR);
  });
});

describe('Cinder Forge: draw calls', () => {
  it('the world scenery (sky, lava floor, crater walls and one call per prop role) is at most 14', () => {
    const props = PROPS.reduce((n, p) => n + propDrawCalls(WORLD, p), 0);
    expect(3 + props).toBeLessThanOrEqual(14);
  });

  it('the lava floor and crater walls are built with the scenery, one mesh each (nothing compiles mid-race)', () => {
    const t = theme();
    t.buildScenery(track, null);
    for (const name of ['lava-floor', 'crater-walls']) {
      const m = t.group.getObjectByName(name) as THREE.Mesh;
      expect(m, name).toBeInstanceOf(THREE.Mesh);
      expect(m.material, name).toBeInstanceOf(THREE.ShaderMaterial);
    }
    // The drifting gantries use the scenery's own prop materials, so the warm-up has compiled them.
    expect(t.roleMaterial('chrome')).toBe(t.roleMaterial('chrome'));
    expect(t.roleMaterial('neon')).toBe(t.roleMaterial('neon'));
    t.dispose();
  });
});
