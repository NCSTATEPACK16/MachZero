/**
 * Tempest Spire's look (IMPLEMENTATION §X4 step 8, from assets/reference/worlds/tempest-spire/chosen.jpg): art-deco
 * towers rising out of a storm-cloud floor, lightning-rod masts beside the lightning fields, searchlight platforms
 * sweeping beams through the rain, and the storm's effect set. These hold the theme to the concept's parts, the
 * draw-call budget, the road's clearances and determinism.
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
import { nearestTrack, trackPlan, type PropInstance } from '../WorldTheme';
import { CLOUD_Y, TempestSpireTheme, TEMPEST_FOOTPRINT } from '../tempestSpire';
import { layoutHash, propDrawCalls, propRoles, propsGlb } from './sceneryFixtures';

const WORLD = 'tempest-spire';
const fog = () => createFogUniforms(0, 0.001);
const track = trackFromSource({ kind: 'authored', def: TRACK_DEFS[WORLD] });
const plan = trackPlan(track, 1);
const theme = () => createTheme(WORLD, fog()) as TempestSpireTheme;
const layout = (): PropInstance[] => theme().sceneryLayout(track);
const PROPS = ['deco_0', 'deco_1', 'rod_0', 'searchlight_0'] as const;

/** Plan half-width of a prop in props.glb at scale 1 (m), from its accessor bounds (quantised or not). */
function halfWidth(prop: string): number {
  const g = propsGlb(WORLD) as unknown as {
    nodes: { name?: string; mesh?: number; scale?: number[] }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { min?: number[]; max?: number[]; componentType: number; normalized?: boolean }[];
  };
  const node = g.nodes.find((n) => n.name === prop)!;
  const s = node.scale ?? [1, 1, 1];
  let half = 0;
  for (const prim of g.meshes[node.mesh!].primitives) {
    const a = g.accessors[prim.attributes.POSITION];
    const k = a.normalized ? 1 / ({ 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 } as Record<number, number>)[a.componentType] : 1;
    for (const x of [a.min![0], a.max![0]]) for (const z of [a.min![2], a.max![2]]) half = Math.max(half, Math.hypot(x * k * s[0], z * k * s[2]));
  }
  return half;
}

const planOf = (p: PropInstance) => ({ x: p.matrix.elements[12], y: p.matrix.elements[13], z: p.matrix.elements[14], s: Math.hypot(p.matrix.elements[0], p.matrix.elements[1], p.matrix.elements[2]) });

describe('Tempest Spire: the real theme replaces the placeholder', () => {
  it('is registered under its world, and the world now loads its props.glb', () => {
    const t = theme();
    expect(t).toBeInstanceOf(TempestSpireTheme);
    expect(t.group.name).not.toMatch(/placeholder/);
    expect(worldById(WORLD)?.props).not.toBe(false);
  });

  it('builds its scenery without props.glb too (sky, cloud floor and beams carry the look)', () => {
    const t = theme();
    t.buildScenery(track, null);
    expect(t.group.getObjectByName('sky')).toBeTruthy();
    expect(t.group.getObjectByName('cloud-floor')).toBeTruthy();
    t.dispose();
  });
});

describe('Tempest Spire: the storm (effect set)', () => {
  const s = theme().envfx!;

  it('heavy, slanting rain; frequent lightning; a wet deck with spray; mist banks over the cloud floor', () => {
    expect(s.weather?.kind).toBe('rain');
    expect(s.weather!.fall).toBeGreaterThanOrEqual(35);
    expect(Math.hypot(...s.weather!.wind)).toBeGreaterThan(3); // the rain slants even between gusts
    expect(s.weather!.count).toBeGreaterThan(2600); // heavier than Neon Bay's
    expect(s.lightning!.rate).toBeGreaterThanOrEqual(4);
    expect(s.wetDeck!.gloss).toBeGreaterThan(0.5);
    expect(s.surface?.kind).toBe('spray');
    // The mist sits on the cloud floor, well below the road (56–75 m).
    expect(s.heightFog!.base).toBeGreaterThan(CLOUD_Y);
    expect(s.heightFog!.base).toBeLessThan(40);
  });

  it('stays inside the effects budget on every preset; Low keeps the rain and drops the wet deck', () => {
    for (const level of ['high', 'med', 'low'] as const) {
      const p = resolveEnvFx(s, level, false);
      const calls = (p.weather ? 1 : 0) + (p.heightFog ? 1 : 0) + (p.shafts ? 1 : 0) + p.setPieces.length * 2;
      expect(calls).toBeLessThanOrEqual(ENVFX_MAX_DRAW_CALLS);
      expect(p.weather).not.toBeNull();
    }
    expect(resolveEnvFx(s, 'low', false).wetDeck).toBeNull();
    expect(resolveEnvFx(s, 'high', true).lightning).toBeNull(); // reduced motion: no ambient flashes
  });
});

describe('Tempest Spire: props.glb', () => {
  it('has the concept sheet: two art-deco towers, the lightning-rod mast and the searchlight platform', () => {
    for (const p of PROPS) expect(propDrawCalls(WORLD, p), p).toBeGreaterThan(0);
  });

  it('uses only the dark, chrome and neon roles, at most 3 per prop', () => {
    for (const p of PROPS) {
      const roles = propRoles(WORLD, p);
      expect(roles.length, p).toBeLessThanOrEqual(3);
      for (const r of roles) expect(['dark', 'chrome', 'neon']).toContain(r);
    }
  });

  it('is small: props.glb ≤ 150 KB', () => {
    expect(statSync(`public/game/worlds/${WORLD}/props.glb`).size).toBeLessThanOrEqual(150 * 1024);
  });

  it('the footprints the layout uses cover each prop in plan', () => {
    for (const p of PROPS) expect(TEMPEST_FOOTPRINT[p], p).toBeGreaterThanOrEqual(halfWidth(p));
  });
});

describe('Tempest Spire: the layout', () => {
  const inst = layout();
  const of = (prop: string) => inst.filter((p) => p.prop === prop);

  it('is deterministic', () => {
    expect(layoutHash(layout())).toBe(layoutHash(inst));
  });

  it('places towers near and far, rods and searchlights beside the road', () => {
    expect(of('deco_0').length + of('deco_1').length).toBeGreaterThanOrEqual(80);
    expect(of('rod_0').length).toBeGreaterThanOrEqual(12);
    expect(of('searchlight_0').length).toBeGreaterThanOrEqual(8);
  });

  it('keeps every prop clear of the road: nothing within 26 m in plan, towers 60 m', () => {
    for (const p of inst) {
      const { x, z, s } = planOf(p);
      const edge = nearestTrack(plan, x, z).dist - TEMPEST_FOOTPRINT[p.prop] * s;
      expect(edge, `${p.prop} at ${x.toFixed(0)}, ${z.toFixed(0)}`).toBeGreaterThanOrEqual(p.prop.startsWith('deco') ? 60 : 26);
    }
  });

  it('towers rise out of the cloud floor: their bases are hidden below it', () => {
    for (const p of [...of('deco_0'), ...of('deco_1')]) expect(planOf(p).y).toBeLessThan(CLOUD_Y);
  });

  it('stands lightning-rod masts beside each lightning field, their tips above the road', () => {
    const fields = track.features.filter((f): f is Extract<(typeof track.features)[number], { type: 'lightning' }> => f.type === 'lightning');
    expect(fields.length).toBe(2);
    for (const f of fields) {
      const near = of('rod_0').filter((r) => {
        const { x, z } = planOf(r);
        for (let d = f.dStart; d <= f.dEnd; d += 10) {
          const s = track.sampleAt(d / track.length).position;
          if (Math.hypot(s.x - x, s.z - z) < 60) return true;
        }
        return false;
      });
      expect(near.length, `field at ${f.dStart.toFixed(0)} m`).toBeGreaterThanOrEqual(2);
    }
    for (const r of of('rod_0')) {
      const { x, y, z } = planOf(r);
      const tip = y + r.matrix.elements[5] * 130; // the mast is 130 m tall at scale 1
      expect(tip).toBeGreaterThan(nearestTrack(plan, x, z).y + 15);
    }
  });

  it('puts each searchlight platform near deck height', () => {
    for (const p of of('searchlight_0')) {
      const { x, y, z } = planOf(p);
      const top = y + p.matrix.elements[5] * 90; // the platform deck is 90 m up at scale 1
      expect(Math.abs(top - nearestTrack(plan, x, z).y)).toBeLessThan(25);
    }
  });
});

describe('Tempest Spire: draw calls', () => {
  it('the world scenery (sky, cloud floor, beams and one call per prop role) is at most 14', () => {
    const t = theme();
    const props = PROPS.reduce((n, p) => n + propDrawCalls(WORLD, p), 0);
    expect(3 + props).toBeLessThanOrEqual(14);
    t.dispose();
  });

  it('the searchlight beams are one instanced mesh, built with the scenery (nothing compiles mid-race)', () => {
    const t = theme();
    t.buildScenery(track, null);
    const beams = t.group.getObjectByName('beams') as THREE.InstancedMesh;
    expect(beams).toBeInstanceOf(THREE.InstancedMesh);
    expect(beams.count).toBeGreaterThanOrEqual(8);
    t.dispose();
  });
});
