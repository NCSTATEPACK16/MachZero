/** Shared fixtures for the scenery tests (IMPLEMENTATION §S): each 2.0 world's track, theme and prop layout. */
import { readFileSync } from 'node:fs';
import { TRACK_DEFS } from '../../../content/tracks';
import type { TrackData } from '../../../core/contracts';
import { trackFromSource } from '../../../track';
import { createFogUniforms } from '../../shaders/fog';
import { createTheme } from '..';
import { nearestTrack, trackPlan, type PropInstance } from '../WorldTheme';

export const OLD_WORLDS = ['neon-bay', 'sunset-mesa', 'cryo-station', 'jade-ruins', 'orbital-ring'] as const;
export type OldWorld = (typeof OLD_WORLDS)[number];

const tracks = new Map<string, TrackData>();
export function worldTrack(world: OldWorld): TrackData {
  let t = tracks.get(world);
  if (!t) {
    t = trackFromSource({ kind: 'authored', def: TRACK_DEFS[world] });
    tracks.set(world, t);
  }
  return t;
}

export function worldLayout(world: OldWorld): PropInstance[] {
  const theme = createTheme(world, createFogUniforms(0, 0.001));
  return theme.sceneryLayout!(worldTrack(world));
}

/** FNV-1a over each instance's prop name and matrix (to 1 mm / 0.001), in instancing order. */
export function layoutHash(instances: readonly PropInstance[]): string {
  let h = 0x811c9dc5;
  const mix = (n: number) => {
    h ^= n & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  };
  for (const p of instances) {
    for (let i = 0; i < p.prop.length; i++) mix(p.prop.charCodeAt(i));
    for (const e of p.matrix.elements) {
      const v = Math.round(e * 1000) | 0;
      mix(v);
      mix(v >> 8);
      mix(v >> 16);
      mix(v >> 24);
    }
  }
  return h.toString(16).padStart(8, '0');
}

/** The instances a density fraction draws: per prop, the first round(total × fraction), as PropInstancer does. */
export function drawn(instances: readonly PropInstance[], fraction: number): PropInstance[] {
  const total = new Map<string, number>();
  for (const p of instances) total.set(p.prop, (total.get(p.prop) ?? 0) + 1);
  const seen = new Map<string, number>();
  return instances.filter((p) => {
    const k = seen.get(p.prop) ?? 0;
    seen.set(p.prop, k + 1);
    return k < Math.round(total.get(p.prop)! * fraction);
  });
}

/** Props drawn within `within` m of the road (in plan), per km of lap, at a density fraction. */
export function propsPerKm(world: OldWorld, instances: readonly PropInstance[], fraction: number, within = 150): number {
  const track = worldTrack(world);
  const plan = trackPlan(track, 1);
  const near = drawn(instances, fraction).filter((p) => nearestTrack(plan, p.matrix.elements[12], p.matrix.elements[14]).dist < within);
  return near.length / (track.length / 1000);
}

interface GlbNode {
  name?: string;
  mesh?: number;
  children?: number[];
}
interface Glb {
  nodes: GlbNode[];
  meshes: { primitives: { material?: number }[] }[];
  materials?: { name?: string }[];
}
const glbs = new Map<string, Glb>();
/** The JSON chunk of a world's props.glb. */
export function propsGlb(world: string): Glb {
  let g = glbs.get(world);
  if (!g) {
    const buf = readFileSync(`public/game/worlds/${world}/props.glb`);
    g = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString('utf8')) as Glb;
    glbs.set(world, g);
  }
  return g;
}

/** Draw calls one prop type costs (one per primitive, i.e. per role, in its subtree). */
export function propDrawCalls(world: string, prop: string): number {
  const g = propsGlb(world);
  const root = g.nodes.findIndex((n) => n.name === prop);
  if (root < 0) throw new Error(`${world}/props.glb has no "${prop}"`);
  let n = 0;
  const visit = (i: number) => {
    const node = g.nodes[i];
    if (node.mesh !== undefined) n += g.meshes[node.mesh].primitives.length;
    node.children?.forEach(visit);
  };
  visit(root);
  return n;
}

/** The material roles of a prop (one per primitive), in the order props.glb lists them. */
export function propRoles(world: string, prop: string): string[] {
  const g = propsGlb(world);
  const root = g.nodes.findIndex((n) => n.name === prop);
  if (root < 0) throw new Error(`${world}/props.glb has no "${prop}"`);
  const roles: string[] = [];
  const visit = (i: number) => {
    const node = g.nodes[i];
    if (node.mesh !== undefined) for (const p of g.meshes[node.mesh].primitives) roles.push((g.materials?.[p.material ?? -1]?.name ?? '?').replace(/\.\d+$/, ''));
    node.children?.forEach(visit);
  };
  visit(root);
  return roles;
}

/**
 * Bounds at scale 1 of a prop in a world's props.glb, over its whole subtree (each prop is an empty with one mesh per
 * role, each mesh node carrying meshopt's dequantisation as its translation and scale): plan half-width and height.
 */
export function propBounds(world: string, prop: string): { half: number; height: number } {
  const g = propsGlb(world) as unknown as {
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
  const root = g.nodes.findIndex((n) => n.name === prop);
  if (root < 0) throw new Error(`${world}/props.glb has no "${prop}"`);
  visit(root);
  return { half, height };
}
