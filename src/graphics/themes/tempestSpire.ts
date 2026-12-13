/**
 * World 6, Tempest Spire (IMPLEMENTATION §X4 step 8, from assets/reference/worlds/tempest-spire/chosen.jpg): sky
 * bridges above a permanent storm. The sky is a violet storm ceiling with forked lightning; below the road lies a
 * floor of storm cloud (no ground), lit from inside by lightning. Art-deco towers rise out of it near and far, their
 * window strips and crowns glowing gold; lightning-rod masts stand beside the lightning fields and along the road;
 * searchlight platforms at deck height sweep their beams through the rain (one instanced draw call, the theme's own,
 * built with the scenery so nothing compiles mid-race). Effects: heavy slanting rain, frequent lightning, a wet deck
 * with spray and mist banks over the cloud floor.
 */
import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { TrackData } from '../../core/contracts';
import { Rng } from '../../core/rng';
import { FOG_GLSL, type FogUniforms } from '../shaders/fog';
import type { EnvFxSpec } from '../envfx/EnvFxSpec';
import { PropInstancer, nearScatter, nearestTrack, placement, planBounds, strideOrder, trackPlan, type PropInstance, type TakenSpot, type ThemeLighting, type WorldTheme } from './WorldTheme';

const SKY_RADIUS = 6000;
/** Height of the storm-cloud floor (m): the road runs 56–75 m above it; tower, mast and pier feet are hidden in it. */
export const CLOUD_Y = 0;
/** Plan radius of each prop at scale 1 (m), covering it whole (the searchlight's cantilever included). */
export const TEMPEST_FOOTPRINT: Readonly<Record<string, number>> = { deco_0: 45, deco_1: 28, rod_0: 14, searchlight_0: 40 };
/** The searchlight's lamp lenses in prop space (glTF axes), from blender/props/build_props.py SEARCHLIGHT_LAMPS. */
const SEARCHLIGHT_LAMPS: readonly (readonly [number, number, number])[] = [
  [29, 98, 6.5],
  [29, 98, -6.5],
];
/** Extra clearance kept over the tests' lines, for the coarser plan the layout samples (m). */
const MARGIN = 3;
/** Towers on the skyline, 600 m to 3.2 km from the road. */
const FAR_TOWERS = 56;
/** Beam length and end radius (m). */
const BEAM_LENGTH = 620;
const BEAM_RADIUS = 34;

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const NOISE_GLSL = /* glsl */ `
  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float noise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x), mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x), mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
`;

const SKY_FRAG = /* glsl */ `
  varying vec3 vDir;
  uniform float uTime;
  uniform float uBolts;
  uniform vec3 uHorizon;
  ${NOISE_GLSL}

  // A forked bolt now and then, somewhere round the horizon: a jagged core from the cloud base down to the
  // horizon, one branch off its middle, and the cloud lit where it leaves it. Each 1.9 s slot may hold one.
  float bolt(vec3 d, float t) {
    float slot = floor(t / 1.9);
    float lt = t - slot * 1.9;
    if (hash13(vec3(slot, 1.7, 3.1)) < 0.3 || lt > 0.34) return 0.0;
    float flick = 0.55 + 0.45 * step(0.5, fract(lt * 13.0));
    float az0 = hash13(vec3(slot, 9.2, 0.4)) * 6.28318;
    float top = 0.26 + 0.2 * hash13(vec3(slot, 2.0, 7.0));
    float el = asin(clamp(d.y, -1.0, 1.0));
    float ce = cos(el);
    float az = atan(d.z, d.x);
    float off = (noise3(vec3(el * 18.0, slot, 0.0)) - 0.5) * 0.1 + (noise3(vec3(el * 70.0, slot, 5.0)) - 0.5) * 0.025;
    float da = mod(az - az0 - off + 3.14159, 6.28318) - 3.14159;
    float span = step(-0.02, el) * step(el, top);
    float core = exp(-abs(da * ce) / 0.0016) * span;
    float bEl = top * 0.55;
    float dir = hash13(vec3(slot, 4.4, 1.1)) < 0.5 ? -1.0 : 1.0;
    float bda = mod(az - az0 - off - dir * (bEl - el) * 0.7 + 3.14159, 6.28318) - 3.14159;
    float branch = exp(-abs(bda * ce) / 0.0011) * step(bEl - 0.12, el) * step(el, bEl) * 0.7;
    float glow = exp(-length(vec2(da * ce, el - top)) / 0.13) * 0.45;
    return (core + branch + glow) * flick;
  }

  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    // Violet storm ceiling: near-black overhead, the fog's colour at the horizon.
    vec3 col = mix(uHorizon, vec3(0.03, 0.026, 0.07), smoothstep(0.0, 0.55, h));
    // Cloud masses on a ceiling plane, drifting with the storm, darker underneath and lit at their billows.
    if (h > -0.04) {
      vec2 p = d.xz / (h + 0.2);
      vec3 q = vec3(p * 1.4 + vec2(uTime * 0.012, uTime * 0.005), uTime * 0.008);
      float c = noise3(q) * 0.55 + noise3(q * 2.1) * 0.3 + noise3(q * 4.3) * 0.15;
      float billow = smoothstep(0.38, 0.78, c);
      vec3 cloud = mix(vec3(0.03, 0.028, 0.07), vec3(0.17, 0.14, 0.28), billow);
      col = mix(col, cloud, 0.85 * smoothstep(-0.04, 0.12, h) * (1.0 - smoothstep(0.75, 1.0, h) * 0.4));
    }
    if (uBolts > 0.0) col += vec3(0.85, 0.8, 1.0) * bolt(d, uTime) * uBolts;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const FLOOR_VERT = /* glsl */ `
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

// The storm-cloud floor: billows at two scales drifting with the wind, lit from inside by lightning (cells of
// 900 m flicker on at random, violet or teal), faded into the fog with distance.
const FLOOR_FRAG = /* glsl */ `
  varying vec3 vWorld;
  varying float vDepth;
  uniform float uTime;
  uniform float uBolts;
  ${FOG_GLSL}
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
  void main() {
    vec2 p = vWorld.xz;
    vec2 q = p * 0.0035 + vec2(uTime * 0.02, uTime * 0.008);
    float c = noise2(q) * 0.5 + noise2(q * 2.3 + 1.7) * 0.3 + noise2(p * 0.021 - vec2(uTime * 0.06, 0.0)) * 0.2;
    float billow = smoothstep(0.3, 0.8, c);
    vec3 col = mix(vec3(0.06, 0.05, 0.12), vec3(0.3, 0.26, 0.45), billow);
    vec2 cell = floor(p / 900.0);
    float h = hash12(cell);
    float slot = floor(uTime * 1.3 + h * 17.0);
    float on = step(0.92, hash12(cell + slot * 13.7)) * uBolts;
    vec2 centre = (cell + 0.25 + 0.5 * vec2(h, hash12(cell + 5.3))) * 900.0;
    float flick = 0.6 + 0.4 * sin(uTime * 57.0 + h * 40.0);
    vec3 tint = mix(vec3(0.6, 0.5, 1.0), vec3(0.3, 0.95, 0.85), step(0.75, fract(h * 7.0)));
    col += tint * exp(-length(p - centre) / 240.0) * on * flick * (0.5 + billow);
    col = mix(col, uFogColor, mzFogFactor(vDepth, 0.85));
    gl_FragColor = vec4(col, 1.0);
  }
`;

// Searchlight beams: an open cone from each lamp, leaning out from the vertical and sweeping slowly (still with
// reduced motion), brightest at the lamp and seen side-on, faded into the fog.
const BEAM_VERT = /* glsl */ `
  attribute float aPhase;
  uniform float uTime;
  uniform float uMotion;
  varying float vT;
  varying float vFacing;
  varying float vDepth;
  vec3 aim(vec3 p, float tilt, float yaw) {
    p = vec3(p.x, p.y * cos(tilt) - p.z * sin(tilt), p.y * sin(tilt) + p.z * cos(tilt));
    return vec3(p.x * cos(yaw) + p.z * sin(yaw), p.y, -p.x * sin(yaw) + p.z * cos(yaw));
  }
  void main() {
    float t = uTime * uMotion;
    float yaw = aPhase * 6.28318 + sin(t * 0.33 + aPhase * 11.0) * 0.9;
    float tilt = 0.6 + 0.22 * sin(t * 0.27 + aPhase * 7.0);
    vT = position.y / ${BEAM_LENGTH.toFixed(1)};
    vec4 wp = modelMatrix * instanceMatrix * vec4(aim(position, tilt, yaw), 1.0);
    vec3 n = normalize(aim(normal, tilt, yaw));
    vFacing = abs(dot(n, normalize(cameraPosition - wp.xyz)));
    vec4 mv = viewMatrix * wp;
    vDepth = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const BEAM_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vT;
  varying float vFacing;
  varying float vDepth;
  ${FOG_GLSL}
  void main() {
    float a = uOpacity * pow(vFacing, 1.5) * pow(1.0 - vT, 2.0) * (1.0 - mzFogFactor(vDepth, 1.0));
    gl_FragColor = vec4(uColor * a, 1.0);
  }
`;

const TOWER_TINTS = [0xffd36b, 0xffe9a8, 0xffc85a, 0xffd36b, 0xc9b6ff];
const ROD_TINT = new THREE.Color(0xffe14d);
const LIGHT_TINT = new THREE.Color(0xffe7a0);

export class TempestSpireTheme implements WorldTheme {
  readonly id = 'tempest-spire';
  readonly group = new THREE.Group();
  /** The brightest patch of the storm ceiling (no sun shows): high behind the start. */
  readonly sunDirection = new THREE.Vector3(0.35, 0.75, 0.55).normalize();
  readonly shimmer = 0;
  /**
   * The storm (IMPLEMENTATION §X4): heavier rain than Neon Bay's, slanting even between gusts (the wind zones slant it
   * further, and it returns to this slant after), lightning every 12 s or so, a wet deck with spray, and mist banks
   * on the cloud floor below the road. No light shafts: the searchlight beams are the theme's own.
   */
  readonly envfx: EnvFxSpec = {
    grade: { lift: [0.002, 0, 0.006], gamma: [1, 1, 1.03], gain: [0.98, 0.97, 1.06], saturation: 0.95 },
    weather: { kind: 'rain', count: 3400, fall: 42, wind: [6, 2], size: 0.035, color: 0xb6b0ff, streak: 0.035, opacity: 0.38 },
    heightFog: { base: CLOUD_Y + 22, falloff: 28, color: 0x4a3a7a, density: 0.3, bankScale: 600, bankSpeed: 7 },
    lightning: { rate: 5, color: 0xc8b8ff, flash: 0.18 },
    surface: { kind: 'spray', color: 0xc8d0ff },
    wetDeck: { gloss: 0.7, streak: 0.35 },
  };
  readonly lighting: ThemeLighting = {
    hemiSky: 0x8a7cd8,
    hemiGround: 0x1c1530,
    hemiIntensity: 0.85,
    keyColor: 0xb8b0ff,
    keyIntensity: 1.25,
    keyDirection: new THREE.Vector3(-0.3, 0.85, 0.45).normalize(),
    fillColor: 0x2be0c8,
    fillIntensity: 0.35,
    fogColor: 0x2a2446,
    fogDensity: 0.0004,
    clearColor: 0x0b0918,
    environmentIntensity: 0.7,
  };

  private readonly sky: THREE.Mesh;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly floor: THREE.Mesh;
  private readonly floorMat: THREE.ShaderMaterial;
  private readonly beamMat: THREE.ShaderMaterial;
  private readonly beamGeo: THREE.BufferGeometry;
  private beams: THREE.InstancedMesh | null = null;
  private lightCount = 0;
  private readonly disposables: { dispose(): void }[] = [];
  private props: PropInstancer | null = null;
  private readonly propMaterials = new Map<string, THREE.Material>();
  private density = 1;

  constructor(fog: FogUniforms) {
    this.group.name = 'theme:tempest-spire';
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: { uTime: { value: 0 }, uBolts: { value: 1 }, uHorizon: { value: new THREE.Color(this.lighting.fogColor) } },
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

    this.floorMat = new THREE.ShaderMaterial({
      vertexShader: FLOOR_VERT,
      fragmentShader: FLOOR_FRAG,
      uniforms: { uTime: { value: 0 }, uBolts: { value: 1 }, uFogColor: fog.uFogColor, uFogDensity: fog.uFogDensity },
    });
    const floorGeo = new THREE.PlaneGeometry(26000, 26000, 1, 1);
    floorGeo.rotateX(-Math.PI / 2);
    this.floor = new THREE.Mesh(floorGeo, this.floorMat);
    this.floor.position.y = CLOUD_Y;
    this.floor.frustumCulled = false;
    this.floor.name = 'cloud-floor';
    this.group.add(this.floor);

    this.beamMat = new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT,
      fragmentShader: BEAM_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uMotion: { value: 1 },
        uColor: { value: new THREE.Color(0xfff2c8) },
        uOpacity: { value: 0.14 },
        uFogColor: fog.uFogColor,
        uFogDensity: fog.uFogDensity,
      },
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneFactor,
      toneMapped: false,
    });
    // An open cone, apex at the lamp, opening along +y.
    this.beamGeo = new THREE.ConeGeometry(BEAM_RADIUS, BEAM_LENGTH, 16, 1, true);
    this.beamGeo.rotateX(Math.PI);
    this.beamGeo.translate(0, BEAM_LENGTH / 2, 0);
    this.disposables.push(skyGeo, this.skyMat, floorGeo, this.floorMat, this.beamGeo, this.beamMat);
  }

  sceneryLayout(track: TrackData): PropInstance[] {
    return this.layout(track);
  }

  buildScenery(track: TrackData, props: GLTF | null): void {
    this.clearScenery();
    const layout = this.layout(track);
    this.buildBeams(layout.filter((p) => p.prop === 'searchlight_0'));
    if (props) {
      this.props = new PropInstancer(props, layout, (role) => this.propMaterial(role));
      this.group.add(this.props.group);
    }
    this.setDensity(this.density);
  }

  /** One beam per lamp, in the searchlights' order (so a density fraction keeps a light's beams with it). */
  private buildBeams(lights: readonly PropInstance[]): void {
    const n = lights.length * SEARCHLIGHT_LAMPS.length;
    const mesh = new THREE.InstancedMesh(this.beamGeo, this.beamMat, n);
    const phase = new Float32Array(n);
    const v = new THREE.Vector3();
    const m = new THREE.Matrix4();
    lights.forEach((l, i) =>
      SEARCHLIGHT_LAMPS.forEach(([x, y, z], k) => {
        const j = i * SEARCHLIGHT_LAMPS.length + k;
        v.set(x, y, z).applyMatrix4(l.matrix);
        mesh.setMatrixAt(j, m.makeTranslation(v.x, v.y, v.z));
        const h = Math.sin(j * 12.9898 + 4.1) * 43758.5453;
        phase[j] = h - Math.floor(h);
      }),
    );
    this.beamGeo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.frustumCulled = false;
    mesh.renderOrder = 15;
    mesh.name = 'beams';
    this.lightCount = lights.length;
    this.beams = mesh;
    this.group.add(mesh);
  }

  /** Deterministic scenery layout for a track. */
  private layout(track: TrackData): PropInstance[] {
    const rng = new Rng((track.seed ^ 0x7e3b5a1d) >>> 0);
    const plan = trackPlan(track);
    const L = track.length;
    const taken: TakenSpot[] = [];

    // A spot beside the road near distance d, at least minEdge (+ MARGIN) from every leg past the prop's radius.
    const beside = (d: number, side: number, lateral: readonly [number, number], radius: number, minEdge: number, jitter: number) => {
      for (let t = 0; t < 10; t++) {
        const dd = d + (t ? rng.range(-jitter, jitter) : 0);
        const s = track.sampleAt((((dd % L) + L) % L) / L);
        if (s.up.y < 0.8) continue;
        const lat = side * rng.range(lateral[0], lateral[1]);
        const x = s.position.x + s.right.x * lat;
        const z = s.position.z + s.right.z * lat;
        const near = nearestTrack(plan, x, z);
        if (near.dist - radius < minEdge + MARGIN) continue;
        if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + radius + 6)) continue;
        taken.push({ x, z, r: radius });
        return { x, z, y: near.y, deck: s.position.y, road: s.position };
      }
      return null;
    };

    // Lightning-rod masts: three along each lightning field (alternating sides, within 60 m of its strike line),
    // then one every 300 m along the rest of the road. Their feet sit in the cloud, their tips 40–55 m over the deck.
    const rods: PropInstance[] = [];
    const rod = (d: number, side: number, lateral: readonly [number, number], jitter: number) => {
      const sc = rng.range(1, 1.1);
      const spot = beside(d, side, lateral, TEMPEST_FOOTPRINT.rod_0 * sc, 26, jitter);
      if (spot) rods.push({ prop: 'rod_0', matrix: placement(spot.x, spot.deck - rng.range(78, 92) * sc, spot.z, rng.range(0, Math.PI * 2), sc), neon: ROD_TINT.clone() });
    };
    for (const f of track.features) {
      if (f.type !== 'lightning') continue;
      const span = f.dEnd - f.dStart;
      for (let k = 0; k < 3; k++) rod(f.dStart + span * (0.2 + 0.3 * k), k % 2 ? 1 : -1, [46, 54], 20);
    }
    for (let d = 380, k = 0; d < L - 200; d += 300, k++) rod(d, k % 2 ? -1 : 1, [46, 72], 60);

    // Searchlight platforms: ten round the lap, alternating sides, the cantilever reaching toward the road and its
    // deck at the road's height.
    const lights: PropInstance[] = [];
    for (let k = 0; k < 10; k++) {
      const spot = beside(250 + (k * (L - 400)) / 10, k % 2 ? 1 : -1, [74, 88], TEMPEST_FOOTPRINT.searchlight_0, 26, 80);
      if (!spot) continue;
      const yaw = Math.atan2(-(spot.road.z - spot.z), spot.road.x - spot.x);
      lights.push({ prop: 'searchlight_0', matrix: placement(spot.x, spot.y - 90 + rng.range(-5, 8), spot.z, yaw, 1), neon: LIGHT_TINT.clone() });
    }

    // Deco towers rising out of the cloud: a ring of them near the road, then the skyline out to 3 km.
    const towers: PropInstance[] = [];
    const tower = (prop: string, x: number, z: number, sc: number) => {
      const tint = new THREE.Color(TOWER_TINTS[Math.floor(rng.next() * TOWER_TINTS.length)]);
      const yaw = Math.floor(rng.next() * 4) * (Math.PI / 2) + rng.range(-0.2, 0.2);
      towers.push({ prop, matrix: placement(x, CLOUD_Y - rng.range(15, 120) * sc, z, yaw, sc), neon: tint });
    };
    for (const [prop, count, scale] of [['deco_0', 16, [0.8, 1.25]], ['deco_1', 18, [0.9, 1.4]]] as const)
      for (const s of nearScatter(track, plan, rng, { count, clear: [60 + MARGIN, 520], footprint: TEMPEST_FOOTPRINT[prop], scale, taken, gap: 20 })) tower(prop, s.x, s.z, s.scale);
    const b = planBounds(plan);
    // The skyline: 56 towers, two in three of them the lighter deco_1 (most stand deep in the fog).
    for (let k = 0, placed = 0; k < FAR_TOWERS * 30 && placed < FAR_TOWERS; k++) {
      const prop = placed % 3 ? 'deco_1' : 'deco_0';
      const x = rng.range(b.minX - 3000, b.maxX + 3000);
      const z = rng.range(b.minZ - 3000, b.maxZ + 3000);
      const sc = rng.range(1, 1.9);
      const r = TEMPEST_FOOTPRINT[prop] * sc;
      const { dist } = nearestTrack(plan, x, z);
      if (dist < 600 + r || dist > 3200) continue;
      if (taken.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + r + 30)) continue;
      taken.push({ x, z, r });
      tower(prop, x, z, sc);
      placed++;
    }
    for (let i = towers.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      [towers[i], towers[j]] = [towers[j], towers[i]];
    }
    return [...towers, ...strideOrder(rods.length).map((i) => rods[i]), ...strideOrder(lights.length).map((i) => lights[i])];
  }

  /** Prop materials. */
  roleMaterial(role: string): THREE.Material {
    return this.propMaterial(role);
  }

  private propMaterial(role: string): THREE.Material {
    let m = this.propMaterials.get(role);
    if (m) return m;
    switch (role) {
      case 'neon':
        m = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.4, 1.4) });
        break;
      case 'chrome':
        m = new THREE.MeshStandardMaterial({ color: 0xb8bcd0, metalness: 0.9, roughness: 0.25 });
        break;
      default:
        m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
    }
    this.propMaterials.set(role, m);
    return m;
  }

  private clearScenery(): void {
    this.props?.dispose();
    this.props = null;
    if (this.beams) {
      this.beams.dispose();
      this.group.remove(this.beams);
      this.beams = null;
    }
  }

  setDensity(fraction: number): void {
    this.density = Math.min(1, Math.max(0, fraction));
    this.props?.setDensity(this.density);
    if (this.beams) this.beams.count = Math.round(this.lightCount * this.density) * SEARCHLIGHT_LAMPS.length;
  }

  /** Comfort: no lightning in the sky or the clouds, and the searchlights hold still. */
  setReducedMotion(on: boolean): void {
    const v = on ? 0 : 1;
    this.skyMat.uniforms.uBolts.value = v;
    this.floorMat.uniforms.uBolts.value = v;
    this.beamMat.uniforms.uMotion.value = v;
  }

  update(camera: THREE.Camera, time: number): void {
    const p = camera.position;
    this.sky.position.copy(p);
    this.floor.position.x = p.x;
    this.floor.position.z = p.z;
    this.skyMat.uniforms.uTime.value = time;
    this.floorMat.uniforms.uTime.value = time;
    this.beamMat.uniforms.uTime.value = time;
  }

  dispose(): void {
    this.clearScenery();
    for (const m of this.propMaterials.values()) m.dispose();
    for (const d of this.disposables) d.dispose();
    this.group.clear();
  }
}
