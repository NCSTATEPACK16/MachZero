/**
 * A world's look (IMPLEMENTATION §M3.3): sky, fog, lighting and scenery around the track. GraphicsSystem
 * keeps one active theme; a race on another world swaps it. Scenery combines procedural geometry with the
 * world's Blender props (public/game/worlds/<world>/props.glb), always outside the track corridor.
 */
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { TrackData } from '../../core/contracts';
import type { FogUniforms } from '../shaders/fog';
import type { EnvFxSpec } from '../envfx/EnvFxSpec';
import type { Rng } from '../../core/rng';

export interface ThemeLighting {
  /** Hemisphere light sky / ground colours and intensity. */
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  /** Shadow-casting key light (moon or sun) colour and intensity; direction toward the light. */
  keyColor: number;
  keyIntensity: number;
  keyDirection: THREE.Vector3;
  /** Coloured fill from the sky's sun/horizon glow. */
  fillColor: number;
  fillIntensity: number;
  fogColor: number;
  /** Base FogExp2 density (scaled by the quality preset). */
  fogDensity: number;
  /** Renderer clear colour behind the sky dome. */
  clearColor: number;
  environmentIntensity: number;
}

export interface WorldTheme {
  readonly id: string;
  readonly group: THREE.Group;
  readonly lighting: ThemeLighting;
  /** Direction of the sky's sun/glow (the fill light comes from here). */
  readonly sunDirection: THREE.Vector3;
  /** Heat-shimmer strength for the post chain (0 = none). Applied on Med/High only, never with reduced motion. */
  readonly shimmer: number;
  /** Weather, atmosphere and light effects, as data (IMPLEMENTATION §X2). Absent = none. */
  readonly envfx?: EnvFxSpec;
  /** Material for a prop role of this world's props.glb (drifting set pieces use the theme's own materials). */
  roleMaterial?(role: string): THREE.Material;
  /** The Blender-prop layout for a track, in instancing order (for tests and tools; building scenery does not need it). */
  sceneryLayout?(track: TrackData): PropInstance[];
  /** Build the track-dependent scenery (props may be null if they failed to load: procedural fallback). */
  buildScenery(track: TrackData, props: GLTF | null): void;
  /** Quality: fraction of scenery instances drawn. */
  setDensity(fraction: number): void;
  /** Comfort: stop decorative motion (e.g. Jade Ruins' fireflies). Optional. */
  setReducedMotion?(on: boolean): void;
  update(camera: THREE.Camera, time: number): void;
  dispose(): void;
}

export type ThemeFactory = (fog: FogUniforms) => WorldTheme;

// ---------------------------------------------------------------------------
// Scenery helpers
// ---------------------------------------------------------------------------

/** Plan-view centerline points (every `step` samples, split paths included) for corridor tests. */
export function trackPlan(track: TrackData, step = 4): Float64Array {
  const pts = [...track.samples.filter((_, i) => i % step === 0), ...track.branches.flatMap((b) => b.samples.filter((_, i) => i % step === 0))];
  const out = new Float64Array(pts.length * 3);
  pts.forEach((s, k) => {
    out[k * 3] = s.position.x;
    out[k * 3 + 1] = s.position.y;
    out[k * 3 + 2] = s.position.z;
  });
  return out;
}

/** Distance in plan from (x, z) to the nearest centerline point, and that point's height. */
export function nearestTrack(plan: Float64Array, x: number, z: number): { dist: number; y: number } {
  let best = Infinity;
  let y = 0;
  for (let i = 0; i < plan.length; i += 3) {
    const dx = plan[i] - x;
    const dz = plan[i + 2] - z;
    const d = dx * dx + dz * dz;
    if (d < best) {
      best = d;
      y = plan[i + 1];
    }
  }
  return { dist: Math.sqrt(best), y };
}

/** Distance in 3D from (x, y, z) to the nearest centerline point (for props that float, where plan distance says too little). */
export function nearestTrack3d(plan: Float64Array, x: number, y: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < plan.length; i += 3) {
    const dx = plan[i] - x;
    const dy = plan[i + 1] - y;
    const dz = plan[i + 2] - z;
    best = Math.min(best, dx * dx + dy * dy + dz * dz);
  }
  return Math.sqrt(best);
}

/** Bounds of the track in plan (for scatter areas). */
export function planBounds(plan: Float64Array): { minX: number; maxX: number; minZ: number; maxZ: number; cx: number; cz: number } {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < plan.length; i += 3) {
    minX = Math.min(minX, plan[i]);
    maxX = Math.max(maxX, plan[i]);
    minZ = Math.min(minZ, plan[i + 2]);
    maxZ = Math.max(maxZ, plan[i + 2]);
  }
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 };
}

export interface PropInstance {
  /** Top-level prop node name in props.glb (e.g. 'mesa_0'). */
  prop: string;
  matrix: THREE.Matrix4;
  /** Per-instance tint for the neon role (optional). */
  neon?: THREE.Color;
}

/** Materials for the prop roles of one theme. */
export type RoleMaterials = (role: string) => THREE.Material;

/**
 * Instance Blender props. Each prop's meshes become InstancedMeshes (one per mesh and role material);
 * instance i of a prop = placement × the mesh's transform inside props.glb (which carries meshopt's
 * dequantisation, so it must never be reset). Placements should come in random spatial order so that a
 * density fraction drops a uniform subset.
 */
export class PropInstancer {
  readonly group = new THREE.Group();
  private readonly meshes: { mesh: THREE.InstancedMesh; total: number }[] = [];

  constructor(gltf: GLTF, placements: readonly PropInstance[], materials: RoleMaterials) {
    this.group.name = 'props';
    const root = gltf.scene;
    root.updateMatrixWorld(true);
    const byProp = new Map<string, PropInstance[]>();
    for (const p of placements) {
      const list = byProp.get(p.prop) ?? [];
      list.push(p);
      byProp.set(p.prop, list);
    }
    const m = new THREE.Matrix4();
    for (const [name, list] of byProp) {
      const node = root.getObjectByName(name);
      if (!node) continue;
      node.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const role = (Array.isArray(src.material) ? src.material[0] : src.material).name.replace(/\.\d+$/, '');
        const mesh = new THREE.InstancedMesh(src.geometry, materials(role), list.length);
        mesh.name = `${name}:${role}`;
        list.forEach((p, i) => {
          m.multiplyMatrices(p.matrix, src.matrixWorld);
          mesh.setMatrixAt(i, m);
          if (role === 'neon' && p.neon) mesh.setColorAt(i, p.neon);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        mesh.computeBoundingSphere();
        mesh.frustumCulled = false;
        this.group.add(mesh);
        this.meshes.push({ mesh, total: list.length });
      });
    }
  }

  /** Prop-space position of a named empty (e.g. a billboard's `screen`). */
  static emptyPosition(gltf: GLTF, name: string): THREE.Vector3 | null {
    const o = gltf.scene.getObjectByName(name);
    if (!o) return null;
    gltf.scene.updateMatrixWorld(true);
    return new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  }

  setDensity(fraction: number): void {
    for (const { mesh, total } of this.meshes) mesh.count = Math.round(total * fraction);
  }

  /** Geometry belongs to the shared GLTF; only the instance buffers are ours. */
  dispose(): void {
    for (const { mesh } of this.meshes) mesh.dispose();
    this.group.clear();
  }
}

/** Instance matrix: position, yaw (rad), uniform or per-axis scale. */
export function placement(x: number, y: number, z: number, yaw: number, sx: number, sy = sx, sz = sx): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
    new THREE.Vector3(sx, sy, sz),
  );
}

// ---------------------------------------------------------------------------
// Near-track dressing (IMPLEMENTATION §S): placement along the road instead of over the whole map
// ---------------------------------------------------------------------------

/** A spot already occupied in plan (x, z, radius), so new props keep clear of it. */
export interface TakenSpot {
  x: number;
  z: number;
  r: number;
}

/** Occupied spots of a layout: each instance's plan position, with a radius of its prop's footprint × its scale. */
export function takenFrom(instances: readonly PropInstance[], footprint: Readonly<Record<string, number>>): TakenSpot[] {
  return instances.map((p) => {
    const e = p.matrix.elements;
    return { x: e[12], z: e[14], r: (footprint[p.prop] ?? 4) * Math.hypot(e[0], e[1], e[2]) };
  });
}

/** A post beside the road from `lineTrack`. */
export interface LinePost {
  /** Distance along the lap (m). */
  d: number;
  /** -1 = left of the road, +1 = right. */
  side: -1 | 1;
  /** Lateral offset used (m, positive). */
  lateral: number;
  /** World position at the road's height (the deck point + right × side × lateral). */
  position: THREE.Vector3;
  /** The road's height beside the post: its centre, or its edge on the post's side where that is higher (banked corners). */
  deckY: number;
  /** The road's frame at d. */
  forward: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
}

export interface LineTrackOptions {
  /** Metres between posts (between pairs with `sides: 'both'`). */
  spacing: number;
  /** Lateral offset range from the centre line (m). */
  lateral: readonly [number, number];
  /** A pair at every station, or one post per station on alternating sides. */
  sides: 'both' | 'alternate';
  /** First station (m from the start line; default 300, which keeps the start straight clear) and the margin kept before the line (default 150). */
  start?: number;
  endMargin?: number;
  /** Floating posts may stand by loops and jump gaps; posts on the ground may not (default false). */
  includeLoops?: boolean;
  includeJumps?: boolean;
  /** With the plan, a post is dropped when another leg of the road comes closer than lateral[0] (crossings, hairpins). */
  plan?: Float64Array;
  /** Floating posts: measure that clearance in 3D, from `lift` m above the deck along its up (default: in plan), and drop only the blocked post of a pair. */
  floating?: { lift: number };
  /** Skip stations where the road's up.y is below this (default 0.8: rolled sections such as a corkscrew). Ignored by stations in loops when includeLoops. */
  minUp?: number;
}

const inSpan = (u: number, a: number, b: number): boolean => (a <= b ? u >= a && u <= b : u >= a || u <= b);

/**
 * Posts lining the road: one station every `spacing` m, skipping pipes and spines always, and jump gaps, loops,
 * rolled sections and the start straight unless asked. Pairs are in station order; `strideOrder` reorders them.
 */
export function lineTrack(track: TrackData, rng: Rng, opts: LineTrackOptions): LinePost[][] {
  const L = track.length;
  const start = opts.start ?? 300;
  const end = L - (opts.endMargin ?? 150);
  const minUp = opts.minUp ?? 0.8;
  const out: LinePost[][] = [];
  let k = 0;
  for (let d = start; d < end; d += opts.spacing, k++) {
    const u = d / L;
    if ([...track.pipes, ...track.spines].some((p) => inSpan(u, p.uStart, p.uEnd))) continue;
    const inLoop = track.loops.some((l) => inSpan(u, l.uStart, l.uEnd));
    if (inLoop && !opts.includeLoops) continue;
    const s = track.sampleAt(u);
    if (!inLoop && s.up.y < minUp) continue;
    if (!opts.includeJumps && track.jumps.some((j) => d >= j.dTakeoff - 20 && d <= j.dLanding + 20)) continue;
    const sides: (-1 | 1)[] = opts.sides === 'both' ? [-1, 1] : [k % 2 ? 1 : -1];
    const posts = sides.map((side): LinePost => {
      const lateral = rng.range(opts.lateral[0], opts.lateral[1]);
      return {
        d,
        side,
        lateral,
        position: s.position.clone().addScaledVector(s.right, side * lateral),
        deckY: s.position.y + Math.max(0, s.right.y * side * track.halfWidth),
        forward: s.forward.clone(),
        right: s.right.clone(),
        up: s.up.clone(),
      };
    });
    const plan = opts.plan;
    const lift = opts.floating?.lift;
    const near = (p: LinePost): number =>
      lift === undefined ? nearestTrack(plan!, p.position.x, p.position.z).dist : nearestTrack3d(plan!, p.position.x + p.up.x * lift, p.position.y + p.up.y * lift, p.position.z + p.up.z * lift);
    // A ground post blocked by another leg drops its pair (lamps stand in pairs); a floating one only itself
    // (beside a loop, one side is the loop's other half).
    const clear = plan ? posts.filter((p) => near(p) >= opts.lateral[0] - 1) : posts;
    if (clear.length === 0 || (lift === undefined && clear.length < posts.length)) continue;
    out.push(clear);
  }
  return out;
}

export interface NearScatterOptions {
  /** Props to place (members of clusters count one each). */
  count: number;
  /** Clearance range from every part of the road (m), before the footprint. */
  clear: readonly [number, number];
  /** Plan radius at scale 1 (m). */
  footprint: number;
  scale: readonly [number, number];
  /** Spots to keep clear of; every placed prop is added. */
  taken: TakenSpot[];
  /** Extra clearance between props (m; default 6). */
  gap?: number;
  /** Members per cluster (default [1, 1]) and how far they spread from its centre (m; default 18). */
  cluster?: readonly [number, number];
  spread?: number;
}

/** A spot from `nearScatter`: plan position, the nearest road height, the scale and the distance to the road. */
export interface NearSpot {
  x: number;
  z: number;
  /** Where along the lap (0..1) the spot was sampled from (a cluster's members share their centre's). */
  u: number;
  /** Height of the nearest centre-line point. */
  y: number;
  scale: number;
  dist: number;
}

/** Tries allowed per prop placed (a unit test holds the helper to it). */
export const NEAR_SCATTER_TRIES = 40;

/**
 * Props near the road: a distance along the lap, a side and a lateral offset, kept only when the whole plan (every
 * leg, split paths included) agrees the spot is within [clear[0] + footprint × scale, clear[1]] of the road and clear
 * of everything in `taken`. Clusters grow round an accepted centre under the same checks.
 */
export function nearScatter(track: TrackData, plan: Float64Array, rng: Rng, opts: NearScatterOptions): NearSpot[] {
  const out: NearSpot[] = [];
  const gap = opts.gap ?? 6;
  const [cMin, cMax] = opts.cluster ?? [1, 1];
  const spread = opts.spread ?? 18;
  const tryAt = (x: number, z: number, scale: number, u: number): boolean => {
    const r = opts.footprint * scale;
    const { dist, y } = nearestTrack(plan, x, z);
    if (dist < opts.clear[0] + r || dist > opts.clear[1]) return false;
    if (opts.taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r + gap)) return false;
    opts.taken.push({ x, z, r });
    out.push({ x, z, u, y, scale, dist });
    return true;
  };
  const maxTries = opts.count * NEAR_SCATTER_TRIES;
  for (let tries = 0; tries < maxTries && out.length < opts.count; tries++) {
    const u = rng.next();
    const s = track.sampleAt(u);
    const side = rng.next() < 0.5 ? -1 : 1;
    const lat = side * rng.range(opts.clear[0], opts.clear[1]);
    const x = s.position.x + s.right.x * lat;
    const z = s.position.z + s.right.z * lat;
    if (!tryAt(x, z, rng.range(opts.scale[0], opts.scale[1]), u)) continue;
    const members = rng.int(cMin, cMax) - 1;
    for (let m = 0, t = 0; m < members && t < members * 6 && out.length < opts.count; t++) {
      const a = rng.range(0, Math.PI * 2);
      const rr = rng.range(spread * 0.3, spread);
      if (tryAt(x + Math.cos(a) * rr, z + Math.sin(a) * rr, rng.range(opts.scale[0], opts.scale[1]), u)) m++;
    }
  }
  return out;
}

/** The density fractions of the quality presets (Low, Med); High draws everything. */
export const DENSITY_STEPS = [0.35, 0.7] as const;

/**
 * An order for n posts round a lap such that the first round(n × f) of them, for each preset's density fraction f,
 * are spread evenly. The first share (Low's) is spaced by arithmetic; each later share splits the largest gaps
 * left (cyclic) at their middles; the rest follow in index order.
 */
export function strideOrder(n: number, steps: readonly number[] = DENSITY_STEPS): number[] {
  const order: number[] = [];
  const used = new Uint8Array(n);
  const take = (i: number) => {
    used[i] = 1;
    order.push(i);
  };
  steps.forEach((f, k) => {
    const target = Math.min(n, Math.round(n * f));
    if (target <= order.length) return;
    if (k === 0) {
      for (let j = 0; j < target; j++) take(Math.round((j * n) / target) % n);
      return;
    }
    while (order.length < target) {
      const chosen = order.slice().sort((a, b) => a - b);
      let best = 0;
      let len = -1;
      chosen.forEach((c, j) => {
        const g = (chosen[(j + 1) % chosen.length] - c + n) % n || n;
        if (g > len) {
          len = g;
          best = c;
        }
      });
      if (len < 2) break;
      take((best + Math.floor(len / 2)) % n);
    }
  });
  for (let i = 0; i < n; i++) if (!used[i]) take(i);
  return order;
}
