/**
 * World 7, Cinder Forge (IMPLEMENTATION §X5 step 8, from assets/reference/worlds/cinder-forge/chosen.jpg): a chrome
 * foundry in a volcano crater. The road runs along the crater's rim at 150 m and dives into it on the Plunge. Below
 * it lies a floor of lava under a basalt crust (no ground), with glowing cracks, slow rivers and a river under the
 * jump; the crater's walls stand all round, lit red from below, with lava falling down them. Basalt bluffs flank the
 * rim road, lava-veined rock spires rise out of the lava, and chrome smelter towers and crucible gantries pouring
 * molten metal stand round the Plunge's floor. The sky is smoke, lit orange from beneath, with plumes rising from the
 * horizon. Effects: rising embers, heat shimmer, a lava-lit height fog, sparks behind ships, crucible gantries
 * drifting round the crater floor and light shafts through the smoke.
 */
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { TrackData } from '../../core/contracts';
import { Rng } from '../../core/rng';
import { FOG_GLSL, type FogUniforms } from '../shaders/fog';
import type { EnvFxSpec } from '../envfx/EnvFxSpec';
import { PropInstancer, nearScatter, nearestTrack, placement, planBounds, strideOrder, trackPlan, type PropInstance, type TakenSpot, type ThemeLighting, type WorldTheme } from './WorldTheme';

const SKY_RADIUS = 6000;
/** Height of the lava floor (m): the road runs 38–154 m above it; prop and pylon feet are hidden in it. */
export const LAVA_Y = 8;
/** Plan radius of each prop at scale 1 (m), covering it whole. */
export const CINDER_FOOTPRINT: Readonly<Record<string, number>> = { smelter_0: 29, gantry_0: 29, crag_0: 38, cliff_0: 66 };
/** Height of each prop at scale 1 (m), from blender/props/build_props.py. */
export const CINDER_HEIGHT: Readonly<Record<string, number>> = { smelter_0: 106, gantry_0: 64, crag_0: 70, cliff_0: 158.5 };
/** Nothing stands within this of the Plunge in plan, past its footprint (m): the camera pitches with the dive. */
export const PLUNGE_CLEAR = 40;
/** Every other prop keeps this clear of the road, past its footprint (m). */
const ROAD_CLEAR = 26;
/** Extra clearance kept over the tests' lines, for the coarser plan the layout samples (m). */
const MARGIN = 3;
/** Crater walls: the inner wall starts this far beyond the road's farthest point from the track's centre (m). */
const WALL_GAP = 420;
const WALL_SEGMENTS = 180;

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
`;

// Smoke overhead, near-black, lit orange from beneath toward the horizon (the lava's light), a band of ember glow at
// the horizon, and three plumes rising from beyond the crater.
const SKY_FRAG = /* glsl */ `
  varying vec3 vDir;
  uniform float uTime;
  uniform vec3 uHorizon;
  ${NOISE_GLSL}
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, vec3(0.022, 0.015, 0.013), smoothstep(0.0, 0.5, h));
    col += vec3(0.28, 0.075, 0.018) * exp(-max(h, 0.0) / 0.07);
    float az = atan(d.z, d.x);
    float el = asin(clamp(h, -1.0, 1.0));
    // Plumes: columns widening as they rise, drifting and churning.
    for (int k = 0; k < 3; k++) {
      float a0 = -2.4 + float(k) * 2.1 + 0.3 * float(k * k);
      float da = mod(az - a0 + 3.14159, 6.28318) - 3.14159;
      float w = 0.03 + el * 0.35;
      float churn = fbm2(vec2(da * 12.0, el * 9.0 - uTime * 0.05 + float(k) * 4.0));
      float plume = exp(-abs(da + el * el * 0.4) / w) * smoothstep(-0.01, 0.03, el) * (1.0 - smoothstep(0.25, 0.6, el)) * smoothstep(0.3, 0.7, churn);
      col = mix(col, mix(vec3(0.16, 0.06, 0.03), vec3(0.06, 0.045, 0.04), smoothstep(0.0, 0.25, el)), plume * 0.85);
    }
    // The smoke ceiling: masses on a plane overhead, their undersides lit by the lava toward the horizon.
    if (h > -0.04) {
      vec2 p = d.xz / (h + 0.18);
      vec2 q = p * 1.3 + vec2(uTime * 0.01, uTime * 0.004);
      float c = fbm2(q) * 0.7 + fbm2(q * 2.7 + 5.0) * 0.3;
      float billow = smoothstep(0.35, 0.8, c);
      vec3 lit = mix(vec3(0.3, 0.09, 0.025), vec3(0.08, 0.05, 0.04), smoothstep(0.05, 0.45, h));
      vec3 smoke = mix(vec3(0.03, 0.022, 0.02), lit, billow);
      col = mix(col, smoke, 0.85 * smoothstep(-0.04, 0.1, h));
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

// The lava floor: a basalt crust in plates, glowing cracks between them, slow rivers wandering through it, and the
// designed rivers (under the jump, beside the Plunge's floor). The lava runs above 1 so the bloom picks it up; it
// breathes and flows (still with reduced motion).
const LAVA_FRAG = /* glsl */ `
  varying vec3 vWorld;
  varying float vDepth;
  uniform float uTime;
  uniform float uMotion;
  uniform vec4 uRivers[2];
  uniform vec2 uRiverWidth;
  ${NOISE_GLSL}
  ${FOG_GLSL}
  float river(vec2 p, vec4 seg, float width) {
    vec2 a = seg.xy;
    vec2 ab = seg.zw - a;
    float len = max(length(ab), 1.0);
    vec2 dir = ab / len;
    float t = clamp(dot(p - a, dir), 0.0, len);
    vec2 side = vec2(-dir.y, dir.x);
    float wander = (noise2(vec2(t * 0.008, seg.x * 0.01)) - 0.5) * 70.0;
    float off = abs(dot(p - a, side) - wander);
    float ends = smoothstep(0.0, 60.0, t) * smoothstep(len, len - 60.0, t);
    return (1.0 - smoothstep(width * 0.6, width, off)) * ends;
  }
  void main() {
    vec2 p = vWorld.xz;
    float t = uTime * uMotion;
    vec2 warp = vec2(fbm2(p * 0.004 + 3.0), fbm2(p * 0.004 - 7.0)) * 160.0;
    // Crust plates and the cracks between them.
    float plate = fbm2((p + warp) * 0.012);
    float crack = 1.0 - smoothstep(0.0, 0.016, abs(plate - 0.5));
    // Rivers: thin bright ridges of a large-scale noise, flowing along themselves.
    float rn = fbm2((p + warp * 1.5) * 0.0011 + vec2(t * 0.0015, 0.0));
    float rivers = smoothstep(0.955, 0.99, 1.0 - abs(rn * 2.0 - 1.0));
    rivers = max(rivers, river(p, uRivers[0], uRiverWidth.x));
    rivers = max(rivers, river(p, uRivers[1], uRiverWidth.y));
    float flow = fbm2(p * 0.03 + warp * 0.02 + vec2(t * 0.25, t * 0.1));
    float lava = max(rivers, crack * 0.6);
    vec3 crust = mix(vec3(0.03, 0.021, 0.018), vec3(0.075, 0.045, 0.035), fbm2(p * 0.05));
    // The crust glows dull red where it is thin (near the cracks and the rivers).
    crust += vec3(0.16, 0.035, 0.008) * smoothstep(0.06, 0.0, abs(plate - 0.5)) * 0.45;
    float breathe = 0.85 + 0.15 * sin(uTime * 1.3 * uMotion + plate * 9.0);
    vec3 molten = mix(vec3(0.95, 0.2, 0.025), vec3(1.8, 0.75, 0.18), smoothstep(0.35, 0.85, flow) * rivers);
    vec3 col = mix(crust, molten * breathe, lava);
    col = mix(col, uFogColor, mzFogFactor(vDepth, 0.9));
    gl_FragColor = vec4(col, 1.0);
  }
`;

// The crater walls: basalt, near-black above, lit red-orange from the lava at their feet; glowing cracks in their
// lower slopes, and lava falls pouring down some of them (flowing, still with reduced motion).
const WALL_VERT = /* glsl */ `
  attribute float aU;
  varying vec3 vWorld;
  varying float vDepth;
  varying float vU;
  void main() {
    vU = aU;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorld = wp.xyz;
    vec4 mv = viewMatrix * wp;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const WALL_FRAG = /* glsl */ `
  varying vec3 vWorld;
  varying float vDepth;
  varying float vU;
  uniform float uTime;
  uniform float uMotion;
  uniform float uLavaY;
  ${NOISE_GLSL}
  ${FOG_GLSL}
  void main() {
    float y = vWorld.y - uLavaY;
    vec3 col = mix(vec3(0.04, 0.03, 0.028), vec3(0.085, 0.065, 0.055), noise2(vec2(vU * 700.0, y * 0.04)));
    col += vec3(0.6, 0.15, 0.03) * exp(-max(y, 0.0) / 45.0);
    float n = fbm2(vec2(vU * 600.0, y * 0.03));
    float crack = (1.0 - smoothstep(0.0, 0.03, abs(n - 0.5))) * (1.0 - smoothstep(40.0, 220.0, y));
    col = mix(col, vec3(1.4, 0.34, 0.05), crack * 0.9);
    // Lava falls: in about one cell in four round the crater, from a source on the slope down to the lava.
    float cells = 40.0;
    float cell = floor(vU * cells);
    float h = hash12(vec2(cell, 3.7));
    float centre = (cell + 0.3 + 0.4 * hash12(vec2(cell, 9.1))) / cells;
    float dx = abs(vU - centre) * cells;
    float top = 110.0 + 150.0 * hash12(vec2(cell, 1.3));
    float fall = step(0.72, h) * (1.0 - smoothstep(0.035, 0.07, dx)) * (1.0 - smoothstep(top - 20.0, top, y));
    float flow = noise2(vec2(vU * 3000.0, y * 0.05 + uTime * uMotion * 1.2));
    col = mix(col, mix(vec3(1.4, 0.3, 0.04), vec3(2.2, 0.95, 0.22), flow), fall);
    col = mix(col, uFogColor, mzFogFactor(vDepth, 0.85));
    gl_FragColor = vec4(col, 1.0);
  }
`;

const LAVA_TINTS = [0xffffff, 0xffe6c8, 0xffd6a8];

/**
 * The forge's own environment for the prop materials: smoke overhead, lava below, the sides glowing toward their
 * feet. The shared environment map (a neon studio with a magenta horizon) would light the steel and basalt pink.
 * Six 16 px faces (px, nx, py, ny, pz, nz); three prefilters it like any cube map.
 */
function forgeEnvironment(): THREE.CubeTexture {
  const N = 16;
  const smoke = [34, 26, 24];
  const glow = [150, 58, 22];
  const lava = [235, 105, 30];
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
  // Side faces: row 0 is the top of the face in a cube map, so the glow grows down the rows.
  const side = () => face((v) => mix(smoke, glow, v * v));
  const env = new THREE.CubeTexture([side(), side(), face(() => smoke), face(() => lava), side(), side()]);
  env.colorSpace = THREE.SRGBColorSpace;
  env.needsUpdate = true;
  return env;
}

export class CinderForgeTheme implements WorldTheme {
  readonly id = 'cinder-forge';
  readonly group = new THREE.Group();
  /** The brightest patch: the smoke's lava-lit underside, low over the crater (the light shafts lean toward it). */
  readonly sunDirection = new THREE.Vector3(0.45, 0.42, -0.79).normalize();
  /** Heat haze over the lava (Med and High; never with reduced motion). */
  readonly shimmer = 1;
  /**
   * The forge (IMPLEMENTATION §X5): embers rising off the lava and drifting with the hot air, a warm grade, a red
   * height fog lying on the lava below the Plunge's floor, sparks behind the ships, crucible gantries drifting
   * round the crater floor on their rails, and light shafts through the smoke.
   */
  readonly envfx: EnvFxSpec = {
    grade: { lift: [0.004, 0.0015, 0], gamma: [1, 1, 1.02], gain: [1.04, 0.98, 0.92], saturation: 1.0 },
    weather: { kind: 'embers', count: 1400, fall: -3.5, wind: [2.5, 1], size: 0.12, color: 0xff8a30, streak: 0.006, opacity: 0.8, sway: 1.4 },
    heightFog: { base: LAVA_Y + 22, falloff: 12, color: 0xb8401a, density: 0.35, bankScale: 450, bankSpeed: 4 },
    surface: { kind: 'sparks', color: 0xffb347 },
    // On the lava (the track's mean height is 127 m; the foot is at 6 m), between the road and the crater walls.
    setPieces: [{ prop: 'gantry_0', count: 3, path: 'orbit', radius: 1000, height: -121, speed: 3, bob: 0, neon: 0xffffff }],
    shafts: { count: 9, color: 0xff8a4a, angle: 0.3, width: 34, height: 320, opacity: 0.07 },
  };
  readonly lighting: ThemeLighting = {
    hemiSky: 0x6a4a40,
    hemiGround: 0xff6a2a,
    hemiIntensity: 1.0,
    keyColor: 0xffa060,
    keyIntensity: 1.4,
    keyDirection: new THREE.Vector3(0.4, 0.75, -0.5).normalize(),
    fillColor: 0x2b5cff,
    fillIntensity: 0.22,
    fogColor: 0x3a1810,
    fogDensity: 0.00042,
    clearColor: 0x120806,
    environmentIntensity: 0.35,
  };

  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly lava: THREE.Mesh;
  private readonly lavaMat: THREE.ShaderMaterial;
  private readonly wallMat: THREE.ShaderMaterial;
  private walls: THREE.Mesh | null = null;
  private readonly disposables: { dispose(): void }[] = [];
  private props: PropInstancer | null = null;
  private readonly propMaterials = new Map<string, THREE.Material>();
  private readonly propEnv = forgeEnvironment();
  private density = 1;

  constructor(fog: FogUniforms) {
    this.group.name = 'theme:cinder-forge';
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: { uTime: { value: 0 }, uHorizon: { value: new THREE.Color(this.lighting.fogColor) } },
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

    this.lavaMat = new THREE.ShaderMaterial({
      vertexShader: WORLD_VERT,
      fragmentShader: LAVA_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uMotion: { value: 1 },
        uRivers: { value: [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)] },
        uRiverWidth: { value: new THREE.Vector2(0, 0) },
        uFogColor: fog.uFogColor,
        uFogDensity: fog.uFogDensity,
      },
    });
    const lavaGeo = new THREE.PlaneGeometry(26000, 26000, 1, 1);
    lavaGeo.rotateX(-Math.PI / 2);
    this.lava = new THREE.Mesh(lavaGeo, this.lavaMat);
    this.lava.position.y = LAVA_Y;
    this.lava.frustumCulled = false;
    this.lava.name = 'lava-floor';
    this.group.add(this.lava);

    this.wallMat = new THREE.ShaderMaterial({
      vertexShader: WALL_VERT,
      fragmentShader: WALL_FRAG,
      uniforms: { uTime: { value: 0 }, uMotion: { value: 1 }, uLavaY: { value: LAVA_Y }, uFogColor: fog.uFogColor, uFogDensity: fog.uFogDensity },
      side: THREE.DoubleSide,
    });
    this.disposables.push(skyGeo, this.skyMat, lavaGeo, this.lavaMat, this.wallMat);
  }

  sceneryLayout(track: TrackData): PropInstance[] {
    return this.layout(track);
  }

  buildScenery(track: TrackData, props: GLTF | null): void {
    this.clearScenery();
    this.buildWalls(track);
    this.placeRivers(track);
    if (props) {
      this.props = new PropInstancer(props, this.layout(track), (role) => this.propMaterial(role));
      this.group.add(this.props.group);
    }
    this.setDensity(this.density);
  }

  /**
   * The crater: an inner wall all round the track (from under the lava up a steep slope to a ragged rim and a lip
   * falling away behind it) and a ring of higher peaks beyond, in one mesh. Deterministic per track.
   */
  private buildWalls(track: TrackData): void {
    const plan = trackPlan(track);
    const b = planBounds(plan);
    let far = 0;
    for (let i = 0; i < plan.length; i += 3) far = Math.max(far, Math.hypot(plan[i] - b.cx, plan[i + 2] - b.cz));
    const rng = new Rng((track.seed ^ 0x4c1f0e7d) >>> 0);
    const n = WALL_SEGMENTS;
    // Smooth periodic wander (sums of whole-period sines), plus a jagged step per segment.
    const waves = (k: number) => Array.from({ length: k }, (_, j) => ({ f: j + 1, p: rng.range(0, Math.PI * 2), a: rng.range(0.5, 1) / (j + 1) }));
    const wr = waves(5);
    const wh = waves(6);
    const wo = waves(6);
    const wave = (w: { f: number; p: number; a: number }[], a: number) => w.reduce((s, x) => s + Math.sin(a * x.f + x.p) * x.a, 0) / 1.6;
    const jag = Array.from({ length: n }, () => rng.range(-1, 1));
    const jagOut = Array.from({ length: n }, () => rng.range(-1, 1));
    const r0 = far + WALL_GAP;
    // Rows of each layer: [radius offset, height above the lava].
    const rows = (i: number, a: number): [number, number][][] => {
      const r = r0 + 90 + 90 * wave(wr, a);
      const top = 230 + 90 * wave(wh, a) + 28 * jag[i % n];
      const ro = r0 + 1500 + 200 * wave(wo, a);
      const peak = 420 + 200 * wave(wo, a + 1.3) + 70 * jagOut[i % n];
      return [
        [
          [r, -40],
          [r + 45, top * 0.5],
          [r + 110, top],
          [r + 330, top + 25],
        ],
        [
          [ro, 0],
          [ro + 260, peak],
          [ro + 800, peak * 0.55],
        ],
      ];
    };
    const pos: number[] = [];
    const us: number[] = [];
    const index: number[] = [];
    const layers = rows(0, 0).map((l) => l.length);
    const base: number[] = [];
    let v = 0;
    layers.forEach((count) => {
      base.push(v);
      v += (n + 1) * count;
    });
    layers.forEach((count, L) => {
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const c = Math.cos(a);
        const s = Math.sin(a);
        for (const [r, y] of rows(i, a)[L]) {
          pos.push(b.cx + c * r, LAVA_Y + y, b.cz + s * r);
          us.push(i / n);
        }
      }
      for (let i = 0; i < n; i++)
        for (let k = 0; k < count - 1; k++) {
          const p = base[L] + i * count + k;
          const q = p + count;
          index.push(p, q, p + 1, p + 1, q, q + 1);
        }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('aU', new THREE.Float32BufferAttribute(us, 1));
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, this.wallMat);
    mesh.frustumCulled = false;
    mesh.name = 'crater-walls';
    this.walls = mesh;
    this.group.add(mesh);
  }

  /** The designed lava rivers: one across the road under the jump, one beside the Plunge's floor. */
  private placeRivers(track: TrackData): void {
    const rivers = this.lavaMat.uniforms.uRivers.value as THREE.Vector4[];
    const width = this.lavaMat.uniforms.uRiverWidth.value as THREE.Vector2;
    const L = track.length;
    const plan = trackPlan(track);
    const b = planBounds(plan);
    const j = track.jumps[0];
    if (j) {
      const s = track.sampleAt(((j.dTakeoff + j.dLanding) / 2 / L) % 1);
      rivers[0].set(s.position.x - s.right.x * 650, s.position.z - s.right.z * 650, s.position.x + s.right.x * 650, s.position.z + s.right.z * 650);
      width.x = 26;
    }
    const plunge = track.features.find((f) => f.type === 'plunge');
    if (plunge) {
      // The floor: where the Plunge runs within 15 m of its lowest point.
      let low = Infinity;
      for (let d = plunge.dStart; d <= plunge.dEnd; d += 5) low = Math.min(low, track.sampleAt(d / L).position.y);
      let from = -1;
      let to = -1;
      for (let d = plunge.dStart; d <= plunge.dEnd; d += 5)
        if (track.sampleAt(d / L).position.y < low + 15) {
          if (from < 0) from = d;
          to = d;
        }
      const a = track.sampleAt(from / L);
      const e = track.sampleAt(Math.min(to, from + 260) / L);
      // Beside the floor's first straight, on the side away from the track's centre.
      const out = Math.sign(a.right.x * (a.position.x - b.cx) + a.right.z * (a.position.z - b.cz)) || 1;
      const o = 95 * out;
      rivers[1].set(a.position.x + a.right.x * o, a.position.z + a.right.z * o, e.position.x + e.right.x * o, e.position.z + e.right.z * o);
      width.y = 34;
    }
  }

  /** Deterministic scenery layout for a track. */
  private layout(track: TrackData): PropInstance[] {
    const rng = new Rng((track.seed ^ 0x2c9f41b3) >>> 0);
    const plan = trackPlan(track);
    const L = track.length;
    const taken: TakenSpot[] = [];
    const plunge = track.features.find((f) => f.type === 'plunge');
    // The Plunge, kept clear: spots along it that every prop must stay PLUNGE_CLEAR (+ MARGIN) away from, past its
    // footprint (nearScatter adds its own gap, so these spots are smaller by that).
    const plungePts: { x: number; z: number }[] = [];
    if (plunge)
      for (let d = plunge.dStart; d <= plunge.dEnd; d += 4) {
        const p = track.sampleAt(d / L).position;
        plungePts.push({ x: p.x, z: p.z });
        taken.push({ x: p.x, z: p.z, r: PLUNGE_CLEAR + MARGIN - 6 });
      }
    const plungeDist = (x: number, z: number) => plungePts.reduce((m, p) => Math.min(m, Math.hypot(p.x - x, p.z - z)), Infinity);

    // A spot beside the road near distance d, clear of every leg, of the Plunge and of the props already placed.
    const beside = (d: number, side: number, lateral: readonly [number, number], radius: number, minEdge: number, jitter: number, minRoadY = -Infinity) => {
      for (let t = 0; t < 10; t++) {
        const dd = d + (t ? rng.range(-jitter, jitter) : 0);
        const s = track.sampleAt((((dd % L) + L) % L) / L);
        if (s.up.y < 0.8) continue;
        const lat = side * rng.range(lateral[0], lateral[1]);
        const x = s.position.x + s.right.x * lat;
        const z = s.position.z + s.right.z * lat;
        const near = nearestTrack(plan, x, z);
        if (near.dist - radius < minEdge + MARGIN || near.y < minRoadY) continue;
        if (plungeDist(x, z) - radius < PLUNGE_CLEAR + MARGIN) continue;
        if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + radius + 6)) continue;
        taken.push({ x, z, r: radius });
        return { x, z, roadY: near.y };
      }
      return null;
    };

    // Basalt bluffs flanking the rim road, their tops 8–24 m under the deck: one every 150 m or so where the road is
    // on the rim, alternating sides.
    const cliffs: PropInstance[] = [];
    for (let d = 320, k = 0; d < L - 120; d += 150, k++) {
      const s = track.sampleAt(d / L);
      if (s.position.y < 145 || track.jumps.some((j) => d > j.dTakeoff - 60 && d < j.dLanding + 60)) continue;
      const sc = rng.range(0.6, 0.9);
      const r = CINDER_FOOTPRINT.cliff_0 * sc;
      const spot = beside(d, k % 2 ? 1 : -1, [r + ROAD_CLEAR + 6, r + ROAD_CLEAR + 40], r, ROAD_CLEAR, 50, 141);
      if (!spot) continue;
      const foot = LAVA_Y - rng.range(10, 16);
      const top = spot.roadY - rng.range(8, 24);
      cliffs.push({ prop: 'cliff_0', matrix: placement(spot.x, foot, spot.z, rng.range(0, Math.PI * 2), sc, (top - foot) / CINDER_HEIGHT.cliff_0, sc), neon: new THREE.Color(0xffffff) });
    }

    // The forge round the Plunge's floor: smelter towers and crucible gantries pouring into the lava beside it.
    const smelters: PropInstance[] = [];
    const gantries: PropInstance[] = [];
    const smelter = (x: number, z: number, sc: number) => smelters.push({ prop: 'smelter_0', matrix: placement(x, LAVA_Y - rng.range(5, 9) * sc, z, rng.range(0, Math.PI * 2), sc), neon: new THREE.Color(0xffffff) });
    const gantry = (x: number, z: number, sc: number) => gantries.push({ prop: 'gantry_0', matrix: placement(x, LAVA_Y - 3 * sc, z, rng.range(0, Math.PI * 2), sc), neon: new THREE.Color(0xffffff) });
    if (plunge) {
      const span = plunge.dEnd - plunge.dStart;
      for (let k = 0; k < 7; k++) {
        const sc = rng.range(0.95, 1.25);
        const r = CINDER_FOOTPRINT.smelter_0 * sc;
        const spot = beside(plunge.dStart + span * (0.18 + 0.1 * k), k % 2 ? 1 : -1, [r + PLUNGE_CLEAR + 8, r + PLUNGE_CLEAR + 120], r, ROAD_CLEAR, 30);
        if (spot) smelter(spot.x, spot.z, sc);
      }
      for (let k = 0; k < 5; k++) {
        const sc = rng.range(0.9, 1.15);
        const r = CINDER_FOOTPRINT.gantry_0 * sc;
        const spot = beside(plunge.dStart + span * (0.22 + 0.13 * k), k % 2 ? -1 : 1, [r + PLUNGE_CLEAR + 6, r + PLUNGE_CLEAR + 70], r, ROAD_CLEAR, 30);
        if (spot) gantry(spot.x, spot.z, sc);
      }
    }
    // Gantries on the banks of the river under the jump.
    for (const j of track.jumps)
      for (const side of [-1, 1]) {
        const r = CINDER_FOOTPRINT.gantry_0;
        const spot = beside((j.dTakeoff + j.dLanding) / 2 + side * 90, side, [r + ROAD_CLEAR + 10, r + ROAD_CLEAR + 60], r, ROAD_CLEAR, 20);
        if (spot) gantry(spot.x, spot.z, 1);
      }
    // More of the foundry out on the lava.
    for (const s of nearScatter(track, plan, rng, { count: 7, clear: [60 + MARGIN, 700], footprint: CINDER_FOOTPRINT.smelter_0, scale: [0.9, 1.4], taken, gap: 20 })) smelter(s.x, s.z, s.scale);
    for (const s of nearScatter(track, plan, rng, { count: 3, clear: [ROAD_CLEAR + MARGIN, 500], footprint: CINDER_FOOTPRINT.gantry_0, scale: [0.9, 1.2], taken, gap: 20 })) gantry(s.x, s.z, s.scale);

    // Lava rock spires: clusters near the road, then a scatter across the crater floor.
    const crags: PropInstance[] = [];
    const crag = (x: number, z: number, sc: number) => {
      const tint = new THREE.Color(LAVA_TINTS[Math.floor(rng.next() * LAVA_TINTS.length)]);
      crags.push({ prop: 'crag_0', matrix: placement(x, LAVA_Y - rng.range(3, 8) * sc, z, rng.range(0, Math.PI * 2), sc, sc * rng.range(0.85, 1.25), sc), neon: tint });
    };
    for (const s of nearScatter(track, plan, rng, { count: 46, clear: [ROAD_CLEAR + MARGIN, 420], footprint: CINDER_FOOTPRINT.crag_0, scale: [0.6, 1.5], taken, gap: 8, cluster: [1, 3], spread: 70 })) crag(s.x, s.z, s.scale);
    for (const s of nearScatter(track, plan, rng, { count: 26, clear: [420, 1000], footprint: CINDER_FOOTPRINT.crag_0, scale: [1.2, 2.4], taken, gap: 30 })) crag(s.x, s.z, s.scale);

    const shuffled = (list: PropInstance[]) => {
      for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
      }
      return list;
    };
    return [...shuffled(crags), ...strideOrder(cliffs.length).map((i) => cliffs[i]), ...shuffled(smelters), ...shuffled(gantries)];
  }

  /** Prop materials (the drifting gantries use them too). */
  roleMaterial(role: string): THREE.Material {
    return this.propMaterial(role);
  }

  private propMaterial(role: string): THREE.Material {
    let m = this.propMaterials.get(role);
    if (m) return m;
    switch (role) {
      case 'neon':
        // Molten metal, lava and the smelters' cobalt bands: the baked colour, bright enough to bloom.
        m = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.7, 1.7, 1.7) });
        break;
      case 'chrome':
        // Steel under the forge's own environment (smoke above, lava below), not the shared neon one.
        m = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.35, envMap: this.propEnv, envMapIntensity: 1.2 });
        break;
      default:
        m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.05, envMap: this.propEnv, envMapIntensity: 0.8 });
    }
    this.propMaterials.set(role, m);
    return m;
  }

  private clearScenery(): void {
    this.props?.dispose();
    this.props = null;
    if (this.walls) {
      this.walls.geometry.dispose();
      this.group.remove(this.walls);
      this.walls = null;
    }
  }

  setDensity(fraction: number): void {
    this.density = Math.min(1, Math.max(0, fraction));
    this.props?.setDensity(this.density);
  }

  /** Comfort: the lava stops breathing and flowing, and the lava falls hold still. */
  setReducedMotion(on: boolean): void {
    const v = on ? 0 : 1;
    this.lavaMat.uniforms.uMotion.value = v;
    this.wallMat.uniforms.uMotion.value = v;
  }

  update(camera: THREE.Camera, time: number): void {
    const p = camera.position;
    this.sky.position.copy(p);
    this.lava.position.x = p.x;
    this.lava.position.z = p.z;
    this.skyMat.uniforms.uTime.value = time;
    this.lavaMat.uniforms.uTime.value = time;
    this.wallMat.uniforms.uTime.value = time;
  }

  dispose(): void {
    this.clearScenery();
    for (const m of this.propMaterials.values()) m.dispose();
    this.propEnv.dispose();
    for (const d of this.disposables) d.dispose();
    this.group.clear();
  }
}
