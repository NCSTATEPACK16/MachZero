/**
 * World 8, Abyss Line (IMPLEMENTATION §X6 step 8, from assets/reference/worlds/abyss-line/chosen.jpg): an undersea
 * city of brass and glass. The road runs 36–50 m over a sandy seabed rippled with caustics (pylon feet are hidden in
 * it), through a kelp forest with glowing pink bulbs, past geodesic glass domes on brass legs glowing warm inside,
 * glass-and-brass towers, and brass vent towers with red grilles pouring bubbles beside the Spine's jet fields. On the
 * back straight the road runs through a glass tunnel ribbed in brass. Overhead the surface ripples far above, bright
 * in the middle of the sky and fading to deep blue at the horizon. Effects: rising bubbles, a deep-blue grade, a
 * water haze, aqua light shafts from the surface, spray behind ships and fish schools circling the city's centre.
 */
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { TrackData } from '../../core/contracts';
import { Rng } from '../../core/rng';
import { FOG_GLSL, type FogUniforms } from '../shaders/fog';
import type { EnvFxSpec } from '../envfx/EnvFxSpec';
import { PropInstancer, nearScatter, nearestTrack, placement, planBounds, strideOrder, trackPlan, type PropInstance, type TakenSpot, type ThemeLighting, type WorldTheme } from './WorldTheme';

const SKY_RADIUS = 6000;
/** Height of the seabed (m): the road runs 36–50 m above it; prop and pylon feet are hidden in the sand. */
export const SEABED_Y = 4;
/** Plan radius of each prop at scale 1 (m), covering it whole. */
export const ABYSS_FOOTPRINT: Readonly<Record<string, number>> = { dome_0: 43, tower_0: 19.5, vent_0: 27, kelp_0: 18.5, fish_0: 21.5 };
/** Height of each prop at scale 1 (m), from blender/props/build_props.py. */
export const ABYSS_HEIGHT: Readonly<Record<string, number>> = { dome_0: 66, tower_0: 113, vent_0: 54, kelp_0: 67, fish_0: 16.5 };
/** Nothing stands within this of the Spine in plan, past its footprint (m): ships ride all the way round it. */
export const SPINE_CLEAR = 36;
/** Every other prop keeps this clear of the road, past its footprint (m). */
const ROAD_CLEAR = 26;
/** Extra clearance kept over the tests' lines, for the coarser plan the layout samples (m). */
const MARGIN = 3;
/** Height of a vent tower's mouth at scale 1 (m), where its bubbles start. */
const VENT_MOUTH = 51;
/** Bubbles per vent, and how high they rise before they fade (m). */
const VENT_BUBBLES = 24;
const BUBBLE_RISE = 90;
/** The fish schools' orbit round the track's centre (m): open water, 120 m and more from the road. */
const FISH_ORBIT = 80;
/** Glass tunnel: half-width (from the road's centre line, beyond the rails) and height of the arch (m). */
const TUNNEL_HALF = 20;
const TUNNEL_HEIGHT = 22;
/** Superellipse exponent of the arch (below 1 squares its shoulders, so the glass stays high over the rails). */
const TUNNEL_SHAPE = 0.4;
const TUNNEL_SEGMENTS = 18;
const TUNNEL_STEP = 4;
const TUNNEL_RIB_EVERY = 12;
const TUNNEL_RIB_WIDTH = 1.4;

/**
 * The glass tunnel's span on Abyss Line's own track: the back straight's S-bend (IMPLEMENTATION §X6: "the glass-
 * tunnel S-bend on the back straight"). Other tracks (none use this world today) get no tunnel.
 */
export function glassTunnelSpan(track: TrackData): { dStart: number; dEnd: number } | null {
  if (track.id !== 'abyss-line') return null;
  return { dStart: 3060, dEnd: 3500 };
}

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NOISE_GLSL = /* glsl */ `
  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  float noise2(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
  }
  float fbm2(vec2 p) {
    return noise2(p) * 0.5 + noise2(p * 2.03 + 1.7) * 0.3 + noise2(p * 4.1 - 3.1) * 0.2;
  }
  // Caustics: the bright seams where two drifting noise fields cross.
  float caustic(vec2 q, float t) {
    float a = noise2(q + vec2(t * 0.11, t * 0.07));
    float b = noise2(q * 1.37 - vec2(t * 0.08, -t * 0.09) + 3.1);
    return pow(clamp(1.0 - abs(a - b) * 3.2, 0.0, 1.0), 7.0);
  }
`;

// The water column: deep blue-black below, teal at the horizon, brightening overhead to the surface (Snell's window),
// its ripples bright, moving and seen through the haze.
const SKY_FRAG = /* glsl */ `
  varying vec3 vDir;
  uniform float uTime;
  uniform float uMotion;
  uniform vec3 uHorizon;
  ${NOISE_GLSL}
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, vec3(0.004, 0.02, 0.035), smoothstep(0.0, -0.4, h));
    col = mix(col, vec3(0.03, 0.2, 0.24), smoothstep(0.05, 0.55, h));
    float t = uTime * uMotion;
    if (h > 0.3) {
      vec2 p = d.xz / h * 3.0;
      float rip = caustic(p, t * 1.6) + 0.5 * caustic(p * 2.1 + 7.0, t * 2.0);
      float win = smoothstep(0.55, 0.8, h);
      col += vec3(0.25, 0.6, 0.62) * win * (0.35 + rip);
      col += vec3(0.5, 0.85, 0.85) * smoothstep(0.93, 1.0, h) * 0.6;
    }
    gl_FragColor = vec4(col, 1.0);
  }
`;

const WORLD_VERT = /* glsl */ `
  varying vec3 vWorld;
  varying float vDepth;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vec4 mv = viewMatrix * wp;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

// The seabed: pale sand in ripples drifting with the current, darker patches of silt and weed, and caustics playing
// across it (they hold still with reduced motion).
const SEABED_FRAG = /* glsl */ `
  varying vec3 vWorld;
  varying float vDepth;
  uniform float uTime;
  uniform float uMotion;
  ${NOISE_GLSL}
  ${FOG_GLSL}
  void main() {
    vec2 p = vWorld.xz;
    float t = uTime * uMotion;
    float warp = fbm2(p * 0.004) * 30.0;
    float ripple = 0.5 + 0.5 * sin(dot(p, vec2(0.36, 0.22)) + warp);
    float patchy = smoothstep(0.45, 0.75, fbm2(p * 0.006 + 11.0));
    vec3 sand = mix(vec3(0.16, 0.15, 0.11), vec3(0.26, 0.24, 0.17), ripple * 0.6 + fbm2(p * 0.05) * 0.4);
    sand = mix(sand, vec3(0.04, 0.07, 0.06), patchy * 0.7);
    float c = caustic(p * 0.05, t) + 0.6 * caustic(p * 0.09 + 5.0, t * 1.3);
    vec3 col = sand + vec3(0.18, 0.34, 0.36) * c * (1.0 - patchy * 0.6);
    col = mix(col, uFogColor, mzFogFactor(vDepth, 0.9));
    gl_FragColor = vec4(col, 1.0);
  }
`;

// The glass tunnel: aqua glass, nearly clear head-on and brighter at grazing angles, with caustics drifting over it;
// brass ribs lit from the surface above. Drawn after the opaque scene, without writing depth.
const TUNNEL_VERT = /* glsl */ `
  attribute float aRib;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vDepth;
  varying float vRib;
  void main() {
    vRib = aRib;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vec4 mv = viewMatrix * wp;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const TUNNEL_FRAG = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vDepth;
  varying float vRib;
  uniform float uTime;
  uniform float uMotion;
  ${NOISE_GLSL}
  ${FOG_GLSL}
  void main() {
    vec3 n = normalize(vNormal);
    vec3 v = normalize(cameraPosition - vWorld);
    float f = 1.0 - abs(dot(n, v));
    float c = caustic(vWorld.xz * 0.08 + vWorld.y * 0.05, uTime * uMotion * 1.4);
    vec3 glass = vec3(0.3, 0.8, 0.85) * (0.25 + c * 0.8);
    float a = 0.05 + 0.4 * f * f * f + c * 0.06;
    float light = 0.45 + 0.55 * max(n.y, 0.0);
    vec3 brass = vec3(0.62, 0.42, 0.15) * light + vec3(0.5, 0.45, 0.3) * pow(f, 4.0);
    vec3 col = mix(glass, brass, vRib);
    a = mix(a, 1.0, vRib);
    float fog = mzFogFactor(vDepth, 0.9);
    gl_FragColor = vec4(mix(col, uFogColor, fog), a * (1.0 - fog * (1.0 - vRib)));
  }
`;

// The vents' bubbles: each rises from its vent's mouth, wobbling and growing, and fades out near the top.
const BUBBLE_VERT = /* glsl */ `
  attribute vec3 aBase;
  attribute float aSeed;
  uniform float uTime;
  uniform float uScale;
  uniform float uRise;
  varying float vFade;
  void main() {
    float h = mod(uTime * (5.0 + 4.0 * aSeed) + aSeed * uRise, uRise);
    float k = h / uRise;
    vec3 p = aBase + vec3(sin(uTime * 1.7 + aSeed * 31.0) * (1.0 + 3.0 * k), h, cos(uTime * 1.3 + aSeed * 17.0) * (1.0 + 3.0 * k));
    vFade = smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.7, 1.0, k));
    vec4 mv = viewMatrix * vec4(p, 1.0);
    gl_PointSize = min(uScale * (0.6 + aSeed + k) / max(-mv.z, 1.0), 64.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const BUBBLE_FRAG = /* glsl */ `
  varying float vFade;
  void main() {
    float r = length(gl_PointCoord - 0.5);
    if (r > 0.5) discard;
    float rim = smoothstep(0.28, 0.45, r) * (1.0 - smoothstep(0.45, 0.5, r));
    float glint = 1.0 - smoothstep(0.0, 0.12, length(gl_PointCoord - vec2(0.35, 0.35)));
    gl_FragColor = vec4(vec3(0.7, 1.0, 1.0) * (rim * 0.9 + glint * 0.8 + 0.08) * vFade, 1.0);
  }
`;

const KELP_TINTS = [0xffffff, 0xffc8e6, 0xe0b8ff];
const TOWER_TINTS = [0xffffff, 0xd8fff8];

/**
 * The sea's own environment for the prop materials: the bright surface overhead, the water column round the sides
 * darkening with depth, sand below. The shared environment map (a neon studio with a magenta horizon) would light
 * the brass pink. Six 16 px faces (px, nx, py, ny, pz, nz); three prefilters it like any cube map.
 */
function seaEnvironment(): THREE.CubeTexture {
  const N = 16;
  const surface = [150, 225, 225];
  const water = [40, 120, 130];
  const deep = [8, 36, 48];
  const sand = [70, 72, 58];
  const face = (row: (v: number) => number[]) => {
    const data = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) {
        const c = row(y / (N - 1));
        data.set([c[0], c[1], c[2], 255], (y * N + x) * 4);
      }
    const t = new THREE.DataTexture(data, N, N);
    t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  // Side faces: row 0 is the top of the face in a cube map, so the water darkens down the rows.
  const side = () => face((v) => mix(water, deep, v));
  const env = new THREE.CubeTexture([side(), side(), face(() => surface), face(() => sand), side(), side()]);
  env.colorSpace = THREE.SRGBColorSpace;
  env.needsUpdate = true;
  return env;
}

export class AbyssLineTheme implements WorldTheme {
  readonly id = 'abyss-line';
  readonly group = new THREE.Group();
  /** The brightest patch: the surface, nearly overhead (the light shafts fall from it). */
  readonly sunDirection = new THREE.Vector3(0.12, 0.97, 0.2).normalize();
  readonly shimmer = 0;
  /**
   * The water (IMPLEMENTATION §X6): bubbles rising and wandering, a deep-blue grade, a blue-green haze lying over the
   * seabed below the road, aqua light shafts from the surface, spray behind the ships and fish schools circling the
   * city's centre in open water.
   */
  readonly envfx: EnvFxSpec = {
    grade: { lift: [0, 0.006, 0.012], gamma: [1.04, 1, 0.97], gain: [0.9, 1.0, 1.08], saturation: 0.95 },
    weather: { kind: 'bubbles', count: 1100, fall: -2.4, wind: [0.6, 0.3], size: 0.16, color: 0xbff6ff, streak: 0, opacity: 0.6, sway: 1.2 },
    heightFog: { base: SEABED_Y + 18, falloff: 10, color: 0x106270, density: 0.3, bankScale: 500, bankSpeed: 2 },
    surface: { kind: 'spray', color: 0xbff6ff },
    // Round the track's centre (its mean height is 44.5 m): 36 m up, between the seabed and the road.
    setPieces: [{ prop: 'fish_0', count: 3, path: 'orbit', radius: FISH_ORBIT, height: -8, speed: 5, scale: 1.6, bob: 5 }],
    shafts: { count: 10, color: 0x8ff0ff, angle: 0.12, width: 26, height: 260, opacity: 0.08 },
  };
  readonly lighting: ThemeLighting = {
    hemiSky: 0x5fc8d0,
    hemiGround: 0x3a3424,
    hemiIntensity: 1.0,
    keyColor: 0xbff4ff,
    keyIntensity: 1.5,
    keyDirection: this.sunDirection.clone(),
    fillColor: 0xffc24a,
    fillIntensity: 0.2,
    fogColor: 0x093644,
    fogDensity: 0.0009,
    clearColor: 0x02141a,
    environmentIntensity: 0.5,
  };

  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly seabed: THREE.Mesh;
  private readonly seabedMat: THREE.ShaderMaterial;
  private readonly tunnelMat: THREE.ShaderMaterial;
  private readonly bubbleMat: THREE.ShaderMaterial;
  private tunnel: THREE.Mesh | null = null;
  private bubbles: THREE.Points | null = null;
  private vents = 0;
  private readonly disposables: { dispose(): void }[] = [];
  private props: PropInstancer | null = null;
  private readonly propMaterials = new Map<string, THREE.Material>();
  private readonly propEnv = seaEnvironment();
  private density = 1;

  constructor(fog: FogUniforms) {
    this.group.name = 'theme:abyss-line';
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uHorizon: { value: new THREE.Color(this.lighting.fogColor) } },
      side: THREE.BackSide,
      depthTest: false,
      depthWrite: false,
    });
    const skyGeo = new THREE.SphereGeometry(1, 48, 32);
    this.sky = new THREE.Mesh(skyGeo, this.skyMat);
    this.sky.scale.setScalar(SKY_RADIUS);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -100;
    this.sky.name = 'sky';
    this.group.add(this.sky);

    this.seabedMat = new THREE.ShaderMaterial({
      vertexShader: WORLD_VERT,
      fragmentShader: SEABED_FRAG,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uFogColor: fog.uFogColor, uFogDensity: fog.uFogDensity },
    });
    const seabedGeo = new THREE.PlaneGeometry(26000, 26000, 1, 1);
    seabedGeo.rotateX(-Math.PI / 2);
    this.seabed = new THREE.Mesh(seabedGeo, this.seabedMat);
    this.seabed.position.y = SEABED_Y;
    this.seabed.frustumCulled = false;
    this.seabed.name = 'seabed';
    this.group.add(this.seabed);

    this.tunnelMat = new THREE.ShaderMaterial({
      vertexShader: TUNNEL_VERT,
      fragmentShader: TUNNEL_FRAG,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uFogColor: fog.uFogColor, uFogDensity: fog.uFogDensity },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.bubbleMat = new THREE.ShaderMaterial({
      vertexShader: BUBBLE_VERT,
      fragmentShader: BUBBLE_FRAG,
      uniforms: { uTime: { value: 0 }, uScale: { value: 700 }, uRise: { value: BUBBLE_RISE } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.disposables.push(skyGeo, this.skyMat, seabedGeo, this.seabedMat, this.tunnelMat, this.bubbleMat);
  }

  sceneryLayout(track: TrackData): PropInstance[] {
    return this.layout(track);
  }

  buildScenery(track: TrackData, props: GLTF | null): void {
    this.clearScenery();
    const layout = this.layout(track);
    this.buildTunnel(track);
    this.buildBubbles(layout, props !== null);
    if (props) {
      this.props = new PropInstancer(props, layout, (role) => this.propMaterial(role));
      this.group.add(this.props.group);
    }
    this.setDensity(this.density);
  }

  /** The glass tunnel over the back straight's S-bend: an arch of glass with brass ribs, in one mesh. */
  private buildTunnel(track: TrackData): void {
    const span = glassTunnelSpan(track);
    if (!span) return;
    const L = track.length;
    const pos: number[] = [];
    const nrm: number[] = [];
    const rib: number[] = [];
    const index: number[] = [];
    const n = TUNNEL_SEGMENTS;
    const ring = (d: number, grow: number, isRib: number) => {
      const s = track.sampleAt((((d % L) + L) % L) / L);
      const w = TUNNEL_HALF + grow;
      const h = TUNNEL_HEIGHT + grow;
      for (let i = 0; i <= n; i++) {
        const th = (i / n) * Math.PI;
        const c = Math.cos(th);
        const sn = Math.sin(th);
        const x = w * Math.sign(c) * Math.abs(c) ** TUNNEL_SHAPE;
        const y = h * Math.abs(sn) ** TUNNEL_SHAPE;
        pos.push(s.position.x + s.right.x * x + s.up.x * y, s.position.y + s.right.y * x + s.up.y * y, s.position.z + s.right.z * x + s.up.z * y);
        const nx = x / (w * w);
        const ny = y / (h * h);
        const k = Math.hypot(nx, ny) || 1;
        nrm.push((s.right.x * nx + s.up.x * ny) / k, (s.right.y * nx + s.up.y * ny) / k, (s.right.z * nx + s.up.z * ny) / k);
        rib.push(isRib);
      }
    };
    // Rows of n + 1 vertices; a band joins each pair of consecutive rows.
    const band = (first: number) => {
      for (let i = 0; i < n; i++) {
        const a = first + i;
        const b = a + n + 1;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    };
    let rows = 0;
    const steps = Math.ceil((span.dEnd - span.dStart) / TUNNEL_STEP);
    for (let k = 0; k <= steps; k++) {
      ring(span.dStart + (k * (span.dEnd - span.dStart)) / steps, 0, 0);
      if (k > 0) band((rows - 1) * (n + 1));
      rows++;
    }
    for (let d = span.dStart; d + TUNNEL_RIB_WIDTH <= span.dEnd; d += TUNNEL_RIB_EVERY) {
      ring(d, 0.5, 1);
      ring(d + TUNNEL_RIB_WIDTH, 0.5, 1);
      band(rows * (n + 1));
      rows += 2;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    geo.setAttribute('aRib', new THREE.Float32BufferAttribute(rib, 1));
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, this.tunnelMat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 5;
    mesh.name = 'glass-tunnel';
    this.tunnel = mesh;
    this.group.add(mesh);
  }

  /** Bubbles over each vent tower's mouth, in vent order (so a density fraction keeps the drawn vents' bubbles). */
  private buildBubbles(layout: readonly PropInstance[], withProps: boolean): void {
    const base: number[] = [];
    const seed: number[] = [];
    const rng = new Rng(0x6b0b1e5);
    let vents = 0;
    for (const p of layout) {
      if (p.prop !== 'vent_0') continue;
      const e = p.matrix.elements;
      for (let i = 0; i < VENT_BUBBLES; i++) {
        base.push(e[12], e[13] + VENT_MOUTH * e[5], e[14]);
        seed.push(rng.next());
      }
      vents++;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(base, 3));
    geo.setAttribute('aBase', new THREE.Float32BufferAttribute(base, 3));
    geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(seed, 1));
    const points = new THREE.Points(geo, this.bubbleMat);
    points.frustumCulled = false;
    points.name = 'vent-bubbles';
    // Without props.glb there are no vents to pour them.
    points.visible = withProps;
    this.bubbles = points;
    this.vents = vents;
    this.group.add(points);
  }

  /** Deterministic scenery layout for a track. */
  private layout(track: TrackData): PropInstance[] {
    const rng = new Rng((track.seed ^ 0x5ab1e5ea) >>> 0);
    const plan = trackPlan(track);
    const L = track.length;
    const b = planBounds(plan);
    const taken: TakenSpot[] = [];
    const white = () => new THREE.Color(0xffffff);
    // The Spine, kept clear: spots along it that every prop must stay SPINE_CLEAR (+ MARGIN) away from, past its
    // footprint (every scatter below adds a gap of at least 6 m, so these spots are smaller by that).
    const spine = track.features.find((f) => f.type === 'spine');
    const spinePts: { x: number; z: number }[] = [];
    if (spine)
      for (let d = spine.dStart; d <= spine.dEnd; d += 4) {
        const p = track.sampleAt(d / L).position;
        spinePts.push({ x: p.x, z: p.z });
        taken.push({ x: p.x, z: p.z, r: SPINE_CLEAR + MARGIN - 6 });
      }
    const spineDist = (x: number, z: number) => spinePts.reduce((m, p) => Math.min(m, Math.hypot(p.x - x, p.z - z)), Infinity);
    // The fish schools' water at the centre, kept open.
    taken.push({ x: b.cx, z: b.cz, r: FISH_ORBIT + ABYSS_FOOTPRINT.fish_0 * 1.6 });

    // A spot beside the road near distance d, clear of every leg, of the Spine and of the props already placed.
    const beside = (d: number, side: number, lateral: readonly [number, number], radius: number, jitter: number) => {
      for (let t = 0; t < 12; t++) {
        const dd = d + (t ? rng.range(-jitter, jitter) : 0);
        const s = track.sampleAt((((dd % L) + L) % L) / L);
        const lat = side * rng.range(lateral[0], lateral[1]);
        const x = s.position.x + s.right.x * lat;
        const z = s.position.z + s.right.z * lat;
        const near = nearestTrack(plan, x, z);
        if (near.dist - radius < ROAD_CLEAR + MARGIN) continue;
        if (spineDist(x, z) - radius < SPINE_CLEAR + MARGIN) continue;
        if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + radius + 6)) continue;
        taken.push({ x, z, r: radius });
        return { x, z };
      }
      return null;
    };

    // Vent towers by the Spine's jet fields (they feed the jets), then a few more out on the seabed.
    const vents: PropInstance[] = [];
    const vent = (x: number, z: number, sc: number) => vents.push({ prop: 'vent_0', matrix: placement(x, SEABED_Y - rng.range(2, 4) * sc, z, rng.range(0, Math.PI * 2), sc), neon: white() });
    for (const f of track.features) {
      if (f.type !== 'jets') continue;
      for (let k = 0; k < 3; k++) {
        const sc = rng.range(0.9, 1.15);
        const r = ABYSS_FOOTPRINT.vent_0 * sc;
        const spot = beside(f.dStart + ((f.dEnd - f.dStart) * (k + 0.5)) / 3, k % 2 ? 1 : -1, [r + SPINE_CLEAR + MARGIN + 4, r + SPINE_CLEAR + MARGIN + 50], r, 20);
        if (spot) vent(spot.x, spot.z, sc);
      }
    }
    for (const s of nearScatter(track, plan, rng, { count: 4, clear: [ROAD_CLEAR + MARGIN, 700], footprint: ABYSS_FOOTPRINT.vent_0, scale: [0.9, 1.3], taken, gap: 20 })) vent(s.x, s.z, s.scale);

    // The city: domes along the glass tunnel, more domes and towers round the track, towers on the skyline.
    const domes: PropInstance[] = [];
    const towers: PropInstance[] = [];
    const dome = (x: number, z: number, sc: number) => domes.push({ prop: 'dome_0', matrix: placement(x, SEABED_Y - 1.5 * sc, z, rng.range(0, Math.PI * 2), sc), neon: white() });
    const tower = (x: number, z: number, sc: number) => {
      const tint = new THREE.Color(TOWER_TINTS[Math.floor(rng.next() * TOWER_TINTS.length)]);
      towers.push({ prop: 'tower_0', matrix: placement(x, SEABED_Y - 4 * sc, z, rng.range(0, Math.PI * 2), sc, sc * rng.range(0.85, 1.2), sc), neon: tint });
    };
    const span = glassTunnelSpan(track);
    if (span)
      for (let k = 0; k < 5; k++) {
        const sc = rng.range(0.85, 1.15);
        const r = ABYSS_FOOTPRINT.dome_0 * sc;
        const spot = beside(span.dStart + ((span.dEnd - span.dStart) * (k + 0.5)) / 5, k % 2 ? 1 : -1, [r + ROAD_CLEAR + MARGIN + 8, r + ROAD_CLEAR + MARGIN + 70], r, 30);
        if (spot) dome(spot.x, spot.z, sc);
      }
    for (const s of nearScatter(track, plan, rng, { count: 7, clear: [ROAD_CLEAR + MARGIN + 10, 600], footprint: ABYSS_FOOTPRINT.dome_0, scale: [0.8, 1.3], taken, gap: 20 })) dome(s.x, s.z, s.scale);
    for (const s of nearScatter(track, plan, rng, { count: 9, clear: [60, 520], footprint: ABYSS_FOOTPRINT.tower_0, scale: [0.8, 1.25], taken, gap: 20 })) tower(s.x, s.z, s.scale);
    for (const s of nearScatter(track, plan, rng, { count: 14, clear: [600, 1500], footprint: ABYSS_FOOTPRINT.tower_0, scale: [1.0, 1.7], taken, gap: 40 })) tower(s.x, s.z, s.scale);

    // The kelp forest: clusters crowding the road, then beds across the seabed.
    const kelp: PropInstance[] = [];
    const bed = (x: number, z: number, sc: number) => {
      const tint = new THREE.Color(KELP_TINTS[Math.floor(rng.next() * KELP_TINTS.length)]);
      kelp.push({ prop: 'kelp_0', matrix: placement(x, SEABED_Y - 2 * sc, z, rng.range(0, Math.PI * 2), sc, sc * rng.range(0.9, 1.3), sc), neon: tint });
    };
    for (const s of nearScatter(track, plan, rng, { count: 64, clear: [ROAD_CLEAR + MARGIN, 160], footprint: ABYSS_FOOTPRINT.kelp_0, scale: [0.8, 1.25], taken, gap: 6, cluster: [2, 4], spread: 40 })) bed(s.x, s.z, s.scale);
    for (const s of nearScatter(track, plan, rng, { count: 30, clear: [160, 700], footprint: ABYSS_FOOTPRINT.kelp_0, scale: [0.9, 1.5], taken, gap: 10 })) bed(s.x, s.z, s.scale);

    const shuffled = (list: PropInstance[]) => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    return [...shuffled(kelp), ...shuffled(domes), ...shuffled(towers), ...strideOrder(vents.length).map((i) => vents[i])];
  }

  /** Prop materials (the fish schools use them too). */
  roleMaterial(role: string): THREE.Material {
    return this.propMaterial(role);
  }

  private propMaterial(role: string): THREE.Material {
    let m = this.propMaterials.get(role);
    if (m) return m;
    switch (role) {
      case 'neon':
        // The domes' warm glass, the towers' aqua glass, the vents' grilles and the kelp's bulbs: the baked colour,
        // bright enough to bloom.
        m = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.5, 1.5, 1.5) });
        break;
      case 'chrome':
        // Brass (and the fish's silver) under the sea's own environment (the surface above, the deep below).
        m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.35, envMap: this.propEnv, envMapIntensity: 1.1 });
        break;
      default:
        m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05, envMap: this.propEnv, envMapIntensity: 0.7 });
    }
    this.propMaterials.set(role, m);
    return m;
  }

  private clearScenery(): void {
    this.props?.dispose();
    this.props = null;
    for (const o of [this.tunnel, this.bubbles]) {
      if (!o) continue;
      o.geometry.dispose();
      this.group.remove(o);
    }
    this.tunnel = null;
    this.bubbles = null;
    this.vents = 0;
  }

  setDensity(fraction: number): void {
    this.density = Math.min(1, Math.max(0, fraction));
    this.props?.setDensity(this.density);
    // The drawn vents are the first round(total × fraction), as PropInstancer draws them.
    this.bubbles?.geometry.setDrawRange(0, Math.round(this.vents * this.density) * VENT_BUBBLES);
  }

  /** Comfort: the caustics on the seabed, the tunnel and the surface hold still. */
  setReducedMotion(on: boolean): void {
    const v = on ? 0 : 1;
    this.skyMat.uniforms.uMotion.value = v;
    this.seabedMat.uniforms.uMotion.value = v;
    this.tunnelMat.uniforms.uMotion.value = v;
  }

  update(camera: THREE.Camera, time: number): void {
    const p = camera.position;
    this.sky.position.copy(p);
    this.seabed.position.x = p.x;
    this.seabed.position.z = p.z;
    this.skyMat.uniforms.uTime.value = time;
    this.seabedMat.uniforms.uTime.value = time;
    this.tunnelMat.uniforms.uTime.value = time;
    this.bubbleMat.uniforms.uTime.value = time;
  }

  dispose(): void {
    this.clearScenery();
    for (const m of this.propMaterials.values()) m.dispose();
    this.propEnv.dispose();
    for (const d of this.disposables) d.dispose();
    this.group.clear();
  }
}
