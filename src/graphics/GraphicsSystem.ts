import * as THREE from 'three';
import { CONFIG, PALETTE, readUrlFlags } from '../core/config';
import type { FrameContext, GhostFrame, IGraphicsSystem, ShipId, ShipState, TrackData } from '../core/contracts';
import type { GameBus } from '../core/events';
import { clamp } from '../core/math';
import { ChaseCamera } from './ChaseCamera';
import { DebugOverlay } from './DebugOverlay';
import { Effects } from './Effects';
import { MineVisual } from './MineVisual';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { createTheme, type WorldTheme } from './themes';
import { PostFX } from './PostFX';
import { ShipModel } from './ShipModel';
import { SpeedLines } from './SpeedLines';
import { GhostShips } from './GhostShips';
import { createFogUniforms, type FogUniforms } from './shaders/fog';
import { QUALITY_PROFILES, type QualityProfile } from '../settings/QualityManager';
import type { ShipAssets } from '../assets/AssetLoader';
import { assembleShip } from './ShipAssembly';
import { accentLevel } from './shipAccents';
import { ShipPreview, type PreviewFrame } from './ShipPreview';
import type { PartSlot } from '../core/contracts';
import type { Loadout } from '../core/contracts';
import { worldById } from '../content/worlds';
import { EnvFx } from './envfx/EnvFx';
import { NO_ENVFX } from './envfx/EnvFxSpec';

/** Sky flash colour of a lightning strike on a ship, and the sideways weather drift (m/s) of a gust on the player. */
const LIGHTNING_FLASH = 0xfff3b0;
const WIND_WEATHER_SPEED = 18;


/** Procedural neon "studio": gradient dome + emissive light strips, prefiltered with PMREM. */
function buildEnvironmentMap(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const envScene = new THREE.Scene();
  const domeGeo = new THREE.SphereGeometry(40, 32, 16);
  const domeMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: /* glsl */ `
      varying vec3 vD;
      void main() {
        vD = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vD;
      void main() {
        vec3 d = normalize(vD);
        float e = d.y;
        vec3 top = vec3(0.06, 0.03, 0.24);
        vec3 hor = vec3(0.85, 0.2, 0.62);
        vec3 bot = vec3(0.015, 0.008, 0.05);
        vec3 c = e > 0.0 ? mix(hor, top, pow(clamp(e, 0.0, 1.0), 0.5)) : mix(hor * 0.25, bot, clamp(-e * 2.0, 0.0, 1.0));
        gl_FragColor = vec4(c, 1.0);
      }
    `,
  });
  envScene.add(new THREE.Mesh(domeGeo, domeMat));

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const mats: THREE.Material[] = [];
  const panel = (sx: number, sy: number, sz: number, x: number, y: number, z: number, hex: number, k: number): void => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) });
    mats.push(mat);
    const m = new THREE.Mesh(boxGeo, mat);
    m.scale.set(sx, sy, sz);
    m.position.set(x, y, z);
    envScene.add(m);
  };
  panel(0.9, 0.9, 32, -15, 10, 0, PALETTE.cyan, 10);
  panel(0.9, 0.9, 32, 15, 10, 0, PALETTE.cyan, 10);
  panel(32, 0.9, 0.9, 0, 7, -17, PALETTE.magenta, 9);
  panel(32, 0.9, 0.9, 0, 7, 17, PALETTE.magenta, 9);
  panel(24, 0.6, 24, 0, 33, 0, 0x8fa8ff, 3.2);
  panel(0.9, 12, 0.9, 20, 0, -20, PALETTE.amber, 7);
  panel(0.9, 12, 0.9, -20, 0, 20, PALETTE.violet, 7);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(envScene, 0.02);
  pmrem.dispose();
  domeGeo.dispose();
  domeMat.dispose();
  boxGeo.dispose();
  for (const m of mats) m.dispose();
  return target;
}

/** Textures a material samples (its maps and any shader uniforms), skipping render-target textures. */
function collectTextures(mat: THREE.Material, out: Set<THREE.Texture>): void {
  const add = (v: unknown) => {
    if (v instanceof THREE.Texture && !(v as THREE.Texture & { isRenderTargetTexture?: boolean }).isRenderTargetTexture && v.image) out.add(v);
  };
  for (const v of Object.values(mat)) add(v);
  const uniforms = (mat as THREE.ShaderMaterial).uniforms;
  if (uniforms) for (const u of Object.values(uniforms)) add(u?.value);
}

/**
 * Owns the renderer, scene and every visual subsystem. Subscribes to game events
 * (never emits) and renders through the post-processing chain.
 */
export class GraphicsSystem implements IGraphicsSystem {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly post: PostFX;
  private theme: WorldTheme;
  /** Blender props per world id (public/game/worlds/<id>/props.glb). */
  private readonly worldProps = new Map<string, GLTF>();
  private readonly hemi: THREE.HemisphereLight;
  private readonly sunLight: THREE.DirectionalLight;
  private fogBase = 0.0006;
  private readonly fx: Effects;
  private readonly mineVisual = new MineVisual();
  /** The active world's weather, atmosphere and light effects (IMPLEMENTATION §X2). */
  private readonly envfx: EnvFx;
  /** Theme light levels before any lightning flash. */
  private hemiBase = 0.85;
  private fillBase = 0.7;
  private readonly speedLines: SpeedLines;
  private readonly chase: ChaseCamera;
  private readonly debug: DebugOverlay | null;
  private readonly envTarget: THREE.WebGLRenderTarget;

  private readonly moon: THREE.DirectionalLight;
  private readonly moonDir = new THREE.Vector3(-0.35, 0.85, 0.4).normalize();
  private readonly models = new Map<ShipId, ShipModel>();
  private readonly modelList: ShipModel[] = [];
  private readonly unsubs: Array<() => void> = [];
  private trackVisual: THREE.Object3D | null = null;
  private quality: QualityProfile = QUALITY_PROFILES.high;
  private fogUniforms!: FogUniforms;
  private hasRace = false;
  /** Time Trial ghosts (IMPLEMENTATION §M8b). */
  private ghostShips: GhostShips | null = null;
  private shipAssets: ShipAssets | null = null;
  private preview: ShipPreview | null = null;
  /** The garage element the turntable is drawn into (null = no preview). */
  private previewEl: HTMLElement | null = null;
  /** The Hangar Bay's callout overlay, called after each turntable frame (IMPLEMENTATION §G decision 10). */
  private previewFrame: PreviewFrame | null = null;

  private playerId: ShipId = 0;
  private width: number;
  private height: number;
  private lastDt = 1 / 60;
  private reducedMotion = false;
  private disposed = false;
  /** Dynamic-resolution factor on top of the preset's pixel ratio (1 = the preset's full resolution). */
  private dynScale = 1;

  // scratch
  private readonly tmpV = new THREE.Vector3();
  private readonly windScratch = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();

  /** A bus given here is attached at once (v1 style); the App attaches one per race via attachBus(). */
  constructor(container: HTMLElement, bus?: GameBus) {
    this.width = container.clientWidth || window.innerWidth;
    this.height = container.clientHeight || window.innerHeight;

    const debugFlag = readUrlFlags().debug;
    // preserveDrawingBuffer only in ?debug=1 so external screenshot tooling can read the canvas
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: debugFlag });
    renderer.setPixelRatio(this.pixelRatio());
    renderer.setSize(this.width, this.height);
    renderer.setClearColor(PALETTE.night, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    // the composer issues several renders per frame; accumulate stats across all of them
    renderer.info.autoReset = false;
    container.appendChild(renderer.domElement);
    this.renderer = renderer;

    this.camera = new THREE.PerspectiveCamera(CONFIG.FOV_MIN, this.width / this.height, 0.1, 9000);
    this.camera.position.set(0, 60, 0);

    // ---- fog / lighting / reflections ----
    this.scene.fog = new THREE.FogExp2(0x1a0a38, this.fogBase);
    const fogUniforms = createFogUniforms(0x1a0a38, this.fogBase);
    this.fogUniforms = fogUniforms;

    this.hemi = new THREE.HemisphereLight(0x6a55d8, 0x1a0b33, 0.85);
    this.scene.add(this.hemi);

    this.moon = new THREE.DirectionalLight(0xa9bcff, 1.5);
    this.moon.castShadow = true;
    this.moon.shadow.mapSize.set(1024, 1024);
    const sc = this.moon.shadow.camera;
    sc.left = -14;
    sc.right = 14;
    sc.top = 14;
    sc.bottom = -14;
    sc.near = 1;
    sc.far = 130;
    this.moon.shadow.bias = -0.0004;
    this.moon.shadow.normalBias = 0.06;
    this.scene.add(this.moon, this.moon.target);

    this.sunLight = new THREE.DirectionalLight(0xff4fa0, 0.7);
    this.scene.add(this.sunLight);

    this.envTarget = buildEnvironmentMap(renderer);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = 0.85;

    this.fx = new Effects();
    this.fx.setCamera(this.camera);
    this.scene.add(this.fx.group);
    this.scene.add(this.mineVisual.group);

    this.speedLines = new SpeedLines();
    this.scene.add(this.speedLines.object);

    this.chase = new ChaseCamera(this.camera);
    this.post = new PostFX(renderer, this.scene, this.camera, this.width, this.height);
    this.envfx = new EnvFx({
      setGrade: (g) => this.post.setGrade(g),
      setFlash: (r, g, b) => this.post.setFlash(r, g, b),
      setSurface: (s) => this.fx.setSurface(s),
    });
    this.scene.add(this.envfx.group);
    this.theme = createTheme('neon-bay', fogUniforms);
    this.scene.add(this.theme.group);
    this.applyTheme();
    this.debug = debugFlag ? new DebugOverlay(document.body) : null;

    if (bus) this.attachBus(bus);
    if (debugFlag) {
      (window as unknown as Record<string, unknown>).__machzeroGfx = {
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        post: this.post,
        fx: this.fx,
        envfx: this.envfx,
        chase: this.chase,
        models: this.modelList,
      };
    }
  }

  /** Listen to one race's events (replaces any previous race's subscriptions). */
  attachBus(bus: GameBus): void {
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
    this.unsubs.push(
      bus.on('ship:railHit', (e) => {
        const model = this.models.get(e.shipId);
        this.fx.railSparks(e.point, e.normal, e.intensity, model ? model.ship.velocity : null);
        if (e.shipId === this.playerId) {
          this.chase.addImpact(0.03 + e.intensity * e.intensity * 0.5);
          this.post.kickAberration(e.intensity * 0.45);
        }
      }),
      bus.on('ship:shipHit', (e) => {
        this.fx.shipHit(e.point, e.intensity);
        if (e.a === this.playerId || e.b === this.playerId) {
          this.chase.addImpact(0.06 + e.intensity * 0.3);
          this.post.kickAberration(e.intensity * 0.3);
        }
      }),
      bus.on('ship:boost', (e) => {
        const model = this.models.get(e.shipId);
        if (model) this.fx.boostBurst(model);
        if (e.shipId === this.playerId) {
          this.chase.punchFov(7);
          this.chase.addImpact(0.1);
          this.post.kickAberration(0.9);
        }
      }),
      bus.on('ship:dash', (e) => {
        const model = this.models.get(e.shipId);
        if (model) this.fx.dashFlash(model);
        if (e.shipId === this.playerId) {
          this.chase.punchFov(4);
          this.post.kickAberration(0.5);
        }
      }),
      bus.on('item:emp', (e) => {
        const model = this.models.get(e.target);
        if (model) {
          this.fx.empHit(model);
          model.flicker(0.6);
        }
        if (e.target === this.playerId) {
          this.chase.addImpact(0.25);
          this.post.kickAberration(1);
        }
      }),
      bus.on('hazard:mine', (e) => {
        this.fx.mineBlast(e.point, null);
        this.models.get(e.shipId)?.flicker(0.4);
        if (e.shipId === this.playerId) {
          this.chase.addImpact(0.45);
          this.post.kickAberration(1);
        }
      }),
      bus.on('item:shield', (e) => {
        const model = this.models.get(e.shipId);
        if (e.blocked === 'mine' || e.blocked === 'geyser' || e.blocked === 'jet') this.fx.mineBlast(e.point, null);
        else if (model) this.fx.empHit(model);
        model?.shieldBlocked();
        if (e.shipId === this.playerId) {
          this.chase.addImpact(0.15);
          this.post.kickAberration(0.5);
        }
      }),
      bus.on('hazard:geyser', (e) => {
        // A burst at the hull, like a mine: the column itself is drawn with the track (features/geyserVisual.ts).
        this.fx.mineBlast(e.point, null);
        this.models.get(e.shipId)?.flicker(0.4);
        if (e.shipId === this.playerId) {
          this.chase.addImpact(0.45);
          this.post.kickAberration(1);
        }
      }),
      bus.on('hazard:jet', (e) => {
        // A burst at the hull: the jet's column is drawn with the track (features/jetVisual.ts). A sideways shove, so a
        // smaller kick than a geyser's.
        this.fx.mineBlast(e.point, null);
        this.models.get(e.shipId)?.flicker(0.3);
        if (e.shipId === this.playerId) {
          this.chase.addImpact(0.35);
          this.post.kickAberration(0.8);
        }
      }),
      bus.on('hazard:lightning', (e) => {
        const model = this.models.get(e.shipId);
        if (model) this.fx.empHit(model);
        model?.flicker(0.5);
        // The sky flashes for a strike on any ship near enough to see; the player's own also shakes the camera.
        this.envfx.flashNow(e.shipId === this.playerId ? 0.7 : 0.25, LIGHTNING_FLASH);
        if (e.shipId === this.playerId) {
          this.chase.addImpact(0.35);
          this.post.kickAberration(1);
        }
      }),
      bus.on('ship:wind', (e) => {
        // The weather slants with the gust on the player's ship (worlds with weather particles).
        if (e.shipId !== this.playerId) return;
        const ship = this.models.get(e.shipId)?.ship;
        if (!e.active || !ship) this.envfx.resetWeatherWind();
        else {
          const right = this.windScratch.set(1, 0, 0).applyQuaternion(ship.quaternion);
          this.envfx.setWeatherWind(right.x * e.dir * WIND_WEATHER_SPEED, right.z * e.dir * WIND_WEATHER_SPEED);
        }
      }),
      bus.on('hazard:debris', (e) => {
        this.fx.shipHit(e.point, 0.8);
        if (e.shipId === this.playerId) this.chase.addImpact(0.3);
      }),
      bus.on('ship:destroyed', (e) => {
        const model = this.models.get(e.shipId);
        this.fx.explosion(e.position, model ? model.ship.velocity : null);
        if (model) model.destroyed = true;
        if (e.shipId === this.playerId) {
          this.chase.addImpact(1);
          this.post.kickAberration(1.2);
        }
      }),
      bus.on('ship:respawn', (e) => {
        const model = this.models.get(e.shipId);
        if (model) {
          model.destroyed = false;
          model.flicker(1.2);
        }
      }),
      bus.on('race:state', (e) => {
        if (e.state === 'countdown' || e.state === 'title') this.resetEffects();
      }),
    );
  }

  private resetEffects(): void {
    for (const m of this.modelList) m.reset();
    this.fx.reset();
    this.post.reset();
    this.speedLines.reset();
    this.chase.snap();
  }

  /**
   * Remove everything that belongs to the current race: bus subscriptions, ship models (disposed), effect
   * emitters and the track visual (disposed by its owner, RaceSession). Renderer, post chain, environment
   * map and sky stay alive for the next race.
   */
  clearRace(): void {
    this.ghostShips?.clear();
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
    for (const m of this.modelList) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.modelList.length = 0;
    this.models.clear();
    this.fx.clearShips();
    this.fx.reset();
    this.speedLines.reset();
    this.post.reset();
    if (this.trackVisual) this.scene.remove(this.trackVisual);
    this.trackVisual = null;
    this.envfx.clear();
    this.hasRace = false;
  }

  /** Quality preset (IMPLEMENTATION §M1.6). Reduced motion stays applied on top. */
  setQuality(q: QualityProfile): void {
    this.quality = q;
    this.post.setQuality(q);
    this.moon.castShadow = q.shadowMap > 0;
    if (q.shadowMap > 0 && this.moon.shadow.mapSize.x !== q.shadowMap) {
      this.moon.shadow.mapSize.set(q.shadowMap, q.shadowMap);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    this.theme.setDensity(q.scenery);
    this.envfx.setQuality(q.level);
    this.fx.setBudget(q.particles);
    this.speedLines.budget = q.particles;
    this.applyFogDensity();
    this.resize(this.width, this.height);
  }

  private applyFogDensity(): void {
    const density = this.fogBase * this.quality.fog;
    (this.scene.fog as THREE.FogExp2).density = density;
    this.fogUniforms.uFogDensity.value = density;
  }

  /** Switch the world look (sky, fog, lights, scenery set) for the next track. */
  setWorld(worldId: string): void {
    if (this.theme.id === worldId) return;
    const next = createTheme(worldId, this.fogUniforms);
    if (next.id === this.theme.id) {
      next.dispose();
      return;
    }
    this.envfx.clear();
    this.scene.remove(this.theme.group);
    this.theme.dispose();
    this.theme = next;
    this.scene.add(next.group);
    this.applyTheme();
  }

  get worldId(): string {
    return this.theme.id;
  }

  /** Blender props for a world (scenery falls back to procedural-only without them). */
  setWorldProps(worldId: string, props: GLTF): void {
    this.worldProps.set(worldId, props);
  }

  private applyTheme(): void {
    const t = this.theme;
    const l = t.lighting;
    this.hemi.color.setHex(l.hemiSky);
    this.hemi.groundColor.setHex(l.hemiGround);
    this.hemi.intensity = this.hemiBase = l.hemiIntensity;
    this.moon.color.setHex(l.keyColor);
    this.moon.intensity = l.keyIntensity;
    this.moonDir.copy(l.keyDirection);
    this.sunLight.color.setHex(l.fillColor);
    this.sunLight.intensity = this.fillBase = l.fillIntensity;
    this.sunLight.position.copy(t.sunDirection).multiplyScalar(100);
    (this.scene.fog as THREE.FogExp2).color.setHex(l.fogColor);
    this.fogUniforms.uFogColor.value.setHex(l.fogColor);
    this.fogBase = l.fogDensity;
    this.applyFogDensity();
    this.renderer.setClearColor(l.clearColor, 1);
    this.scene.environmentIntensity = l.environmentIntensity;
    this.post.setShimmer(t.shimmer);
    t.setDensity(this.quality.scenery);
    t.setReducedMotion?.(this.reducedMotion);
    const palette = worldById(t.id)?.palette;
    this.envfx.setWorld({
      spec: t.envfx ?? NO_ENVFX,
      leftNeon: palette?.left ?? 0xffffff,
      rightNeon: palette?.right ?? 0xffffff,
      sunDirection: t.sunDirection,
      materials: t.roleMaterial ? (role) => t.roleMaterial!(role) : undefined,
    });
  }

  get qualityLevel(): QualityProfile['level'] {
    return this.quality.level;
  }

  /** Comfort settings (SPEC §2). Applied on top of any quality preset. */
  /** This race's Time Trial ghosts (cleared with the race). */
  setGhosts(frames: readonly GhostFrame[]): void {
    this.ghostShips ??= new GhostShips(this.scene);
    this.ghostShips.setColorBlind(this.colorBlind);
    this.ghostShips.set(frames, this.shipAssets);
  }

  /** Where the HUD draws the dev ghost's tag (fractions of the canvas), or hidden. */
  get ghostTag(): { readonly x: number; readonly y: number; readonly visible: boolean } | null {
    return this.ghostShips?.devTag ?? null;
  }

  /** Where the HUD draws the rival's name tag (IMPLEMENTATION §GD.4), or hidden. */
  get rivalTag(): { readonly x: number; readonly y: number; readonly visible: boolean } | null {
    return this.ghostShips?.rivalTag ?? null;
  }

  /** Ghost meshes drawn in the last frame (one draw call each). */
  get ghostsDrawn(): number {
    return this.ghostShips?.drawn ?? 0;
  }

  private colorBlind = false;

  /** Colour-blind mode (IMPLEMENTATION §M7c): the ghosts' colours. */
  setColorBlind(on: boolean): void {
    this.colorBlind = on;
    this.ghostShips?.setColorBlind(on);
  }

  setComfort(opts: { reducedMotion: boolean }): void {
    this.reducedMotion = opts.reducedMotion;
    this.theme.setReducedMotion?.(opts.reducedMotion);
    this.envfx.setReducedMotion(opts.reducedMotion);
    this.chase.reducedMotion = opts.reducedMotion;
    this.post.reducedMotion = opts.reducedMotion;
    this.speedLines.disabled = opts.reducedMotion;
    if (this.preview) this.preview.reducedMotion = opts.reducedMotion;
  }

  /** Renderer memory counters (leak checks). */
  get memoryInfo(): { geometries: number; textures: number } {
    return { geometries: this.renderer.info.memory.geometries, textures: this.renderer.info.memory.textures };
  }

  setTrack(track: TrackData): void {
    this.hasRace = true;
    if (this.trackVisual) this.scene.remove(this.trackVisual);
    this.trackVisual = track.visual;
    track.visual.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.receiveShadow = true;
    });
    this.scene.add(track.visual);
    const props = this.worldProps.get(this.theme.id) ?? null;
    this.theme.buildScenery(track, props);
    this.envfx.build(track, props);
  }

  /** Blender GLB ships for the next races (null = v1 procedural ships). */
  setShipAssets(assets: ShipAssets | null): void {
    this.shipAssets = assets;
  }

  /** Show `loadout` on the garage turntable inside `el` (its on-screen rectangle), or hide it with null. */
  showPreview(el: HTMLElement | null, loadout: Loadout | null): void {
    if (!el || !loadout) {
      this.previewEl = null;
      this.preview?.hide();
      return;
    }
    this.preview ??= this.makePreview();
    this.preview.setLoadout(loadout, this.shipAssets);
    this.previewEl = el;
  }

  /**
   * The player hull's box on screen, in CSS px (BF.1's geometry test; debug, read once): the model's bounding box
   * projected through the chase camera as last rendered. Null before a race.
   */
  shipScreenBox(): { left: number; top: number; right: number; bottom: number } | null {
    const m = this.modelList.find((x) => x.ship.def.isPlayer && x.visible);
    if (!m) return null;
    m.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m.root, true);
    if (box.isEmpty()) return null;
    let left = Infinity;
    let top = Infinity;
    let right = -Infinity;
    let bottom = -Infinity;
    const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).project(this.camera);
      const x = ((v.x + 1) / 2) * this.width;
      const y = ((1 - v.y) / 2) * this.height;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    return { left, top, right, bottom };
  }

  /** Each ship's accent level in the race (e2e): its id, whether it is the player's, and the level (null: procedural). */
  accentLevels(): { id: number; player: boolean; level: number | null }[] {
    return this.modelList.map((m) => ({ id: m.ship.def.id, player: m.ship.def.isPlayer, level: m.assembled ? m.assembled.accent : null }));
  }

  /** Prewarms finished (the e2e waits on it). */
  previewWarmed = 0;

  /**
   * Hangar Bay (§G decision 15): build `loadout`'s ship on the turntable and compile its scene while the main menu
   * idles, so opening the garage compiles nothing.
   */
  async prewarmPreview(loadout: Loadout): Promise<void> {
    if (this.previewEl || this.disposed) return;
    this.preview ??= this.makePreview();
    await this.preview.prewarm(this.renderer, loadout, this.shipAssets);
    this.previewWarmed++;
  }

  private makePreview(): ShipPreview {
    const p = new ShipPreview(this.envTarget.texture);
    p.reducedMotion = this.reducedMotion;
    p.onFrame = this.previewFrame;
    return p;
  }

  /** Pose the turntable on a slot and highlight its part, or back to the spin with null (§G decisions 1 and 2). */
  setPreviewFocus(slot: PartSlot | null): void {
    this.preview?.setFocus(slot);
  }

  /** The callout overlay's per-frame hook: the anchors on the stage after each turntable frame (null to stop). */
  onPreviewFrame(cb: PreviewFrame | null): void {
    this.previewFrame = cb;
    if (this.preview) this.preview.onFrame = cb;
  }

  /** Hangar Bay (§G decision 14): play the fit moment on `slot` (armed before the fitted loadout lands). */
  animatePreviewFit(slot: PartSlot): void {
    this.preview?.animateFit(slot);
  }

  nudgePreview(radians: number): void {
    this.preview?.nudge(radians);
  }

  /** Garage orbit: turn (rad), tilt (rad) and zoom (log steps, + = closer). */
  orbitPreview(yaw: number, pitch: number, zoom: number): void {
    this.preview?.orbit(yaw, pitch, zoom);
  }

  addShip(ship: ShipState): void {
    if (this.models.has(ship.def.id)) return;
    // Ship LOD and materials (§V.2): your ship is always LOD0 with full materials. Rivals: High LOD0; Med and
    // Low LOD1, and on Low without normal maps or clearcoat. Rivals' parts are baked into the chassis, one mesh per
    // role (§V.7 step 1: parts were half of every ship's draw calls).
    const q = this.quality.level;
    const player = ship.def.isPlayer;
    const lod: 0 | 1 = player || q === 'high' ? 0 : 1;
    const lite = !player && q === 'low';
    const assembled = this.shipAssets && ship.def.loadout ? assembleShip(this.shipAssets, ship.def.loadout, lod, { lite, merge: !player }) : null;
    // The accent lines (§G decision 16): every ship's level from its parts.
    if (assembled && ship.def.loadout) assembled.setAccent(accentLevel(ship.def.loadout));
    const model = new ShipModel(ship, assembled, { fxLite: lite });
    this.models.set(ship.def.id, model);
    this.modelList.push(model);
    this.scene.add(model.root);
    this.fx.addShip(model);
    if (ship.def.isPlayer) this.playerId = ship.def.id;
    model.updatePose(1);
    model.updateVisuals(0, 0);
  }

  update(ctx: FrameContext): void {
    const state = ctx.race.state;
    // paused: freeze ships, camera and particles entirely (physics is not stepping)
    if (state === 'paused') return;

    const dt = Math.min(ctx.dt, CONFIG.MAX_FRAME_DT);
    this.lastDt = dt;
    const time = ctx.time;
    const player = ctx.player;

    for (const m of this.modelList) m.updatePose(ctx.alpha);
    const pm = this.models.get(player.def.id);
    if (pm) {
      this.chase.update(dt, time, state, ctx.race.countdown, pm, ctx.track);
    }
    this.camera.updateMatrixWorld();

    for (const m of this.modelList) m.updateVisuals(dt, time);
    if (ctx.ghosts) this.ghostShips?.update(this.camera);
    ctx.track.animateHazards?.(ctx.hazardTime);
    this.mineVisual.update(ctx.mines, player.position, time, dt);
    this.fx.update(dt, this.height * this.renderer.getPixelRatio(), this.modelList);
    this.speedLines.update(dt, this.camera, player.velocity, state === 'results' ? 0 : player.speed, player.boosting, player.drafting);
    this.theme.update(this.camera, time);
    this.envfx.update(this.camera, time, dt);
    // A lightning flash lifts the sky and fill light for a moment (the frame-wide flash is in the post chain).
    const flash = this.envfx.flash;
    this.hemi.intensity = this.hemiBase * (1 + 2.5 * flash);
    this.sunLight.intensity = this.fillBase * (1 + 2 * flash);

    if (pm) {
      // tight shadow frustum following the player
      this.moon.target.position.copy(pm.pos);
      this.moon.position.copy(pm.pos).addScaledVector(this.moonDir, 70);
    }

    // motion-blur focus: where the player is heading, projected on screen
    const speed = player.speed;
    if (speed > 5) this.tmpDir.copy(player.velocity).multiplyScalar(1 / speed);
    else this.camera.getWorldDirection(this.tmpDir);
    this.tmpV.copy(this.camera.position).addScaledVector(this.tmpDir, 100).project(this.camera);
    let cu = 0.5;
    let cv = 0.5;
    if (this.tmpV.z < 1) {
      cu = clamp(this.tmpV.x * 0.5 + 0.5, 0.2, 0.8);
      cv = clamp(this.tmpV.y * 0.5 + 0.5, 0.2, 0.8);
    }
    // Horizon line on screen (heat shimmer band): a far point straight ahead at eye height.
    this.camera.getWorldDirection(this.tmpDir);
    this.tmpDir.y = 0;
    let horizonV = 0.5;
    if (this.tmpDir.lengthSq() > 1e-6) {
      this.tmpV.copy(this.camera.position).addScaledVector(this.tmpDir.normalize(), 4000).project(this.camera);
      horizonV = clamp(this.tmpV.y * 0.5 + 0.5, -0.5, 1.5);
    }
    this.post.update(dt, {
      speed: state === 'results' ? 0 : speed,
      boosting: player.boosting && state !== 'results',
      centerU: cu,
      centerV: cv,
      horizonV,
      time,
    });
  }

  render(): void {
    if (this.disposed) return;
    this.renderer.info.reset();
    if (this.previewEl && this.preview) {
      // The garage covers the backdrop, so draw only its turntable on a cleared canvas (half the GPU cost).
      this.renderer.setRenderTarget(null);
      this.renderer.clear();
      this.renderPreview(this.previewEl, this.preview);
      return;
    }
    if (!this.hasRace) return;
    this.post.render(this.lastDt);
    if (this.debug) {
      const pm = this.models.get(this.playerId);
      this.debug.update(this.lastDt, this.renderer, pm ? pm.ship : null);
    }
  }

  private renderPreview(el: HTMLElement, preview: ShipPreview): void {
    const r = el.getBoundingClientRect();
    const c = this.renderer.domElement.getBoundingClientRect();
    const x = Math.max(0, r.left - c.left);
    const y = Math.max(0, c.bottom - r.bottom);
    const w = Math.min(r.width, c.width - x);
    const h = Math.min(r.height, c.height - y);
    preview.render(this.renderer, x, y, w, h, performance.now() / 1000);
  }

  private pixelRatio(): number {
    const q = this.quality ?? QUALITY_PROFILES.high;
    return Math.min(window.devicePixelRatio || 1, q.pixelRatioCap) * q.renderScale * this.dynScale;
  }

  /** Dynamic resolution (settings/DynamicResolution): a factor on the preset's resolution. */
  setDynamicScale(scale: number): void {
    if (scale === this.dynScale) return;
    this.dynScale = scale;
    this.resize(this.width, this.height);
  }

  /** Render pixels per CSS pixel right now (preset × dynamic scale), for the perf overlay. */
  get renderPixelRatio(): number {
    return this.renderer.getPixelRatio();
  }

  /** Shader programs compiled so far (the warm-up test checks none appear mid-race). */
  get programCount(): number {
    return this.renderer.info.programs?.length ?? 0;
  }

  /** Draw calls and triangles of the last frame. */
  get renderStats(): { calls: number; triangles: number } {
    return this.renderer.info.render;
  }

  /**
   * Compile every shader and upload every texture the race can show, behind the loading screen, so nothing
   * compiles mid-race (a compile stalls the GPU for tens to hundreds of ms on phones). `compileAsync` walks the
   * whole scene, hidden objects included (boost flames, shields, effect pools); one full post-processing frame
   * with every effect pass the preset allows then builds the passes that only switch on at speed (speed blur,
   * heat shimmer) and the shadow pass.
   */
  async warmUp(): Promise<void> {
    if (this.disposed || !this.hasRace) return;
    const textures = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (!m) return;
      for (const mat of Array.isArray(m) ? m : [m]) collectTextures(mat, textures);
    });
    for (const t of textures) this.renderer.initTexture(t);
    // Compile for the composer's scene target, not the screen: a program's key includes the output colour
    // space and tone mapping, which differ between the two, so screen variants would never be used.
    const prev = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.post.sceneTarget);
    const compiled = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(prev);
    await compiled;
    if (this.disposed || !this.hasRace) return;
    this.renderer.info.reset();
    this.post.warmUp(this.lastDt);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, Math.floor(width));
    this.height = Math.max(1, Math.floor(height));
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.setSize(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.post.setSize(this.width, this.height);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const off of this.unsubs) off();
    this.unsubs.length = 0;
    for (const m of this.modelList) {
      this.scene.remove(m.root);
      m.dispose();
    }
    this.modelList.length = 0;
    this.models.clear();
    this.fx.dispose();
    this.envfx.dispose();
    this.speedLines.dispose();
    this.scene.remove(this.theme.group);
    this.theme.dispose();
    this.post.dispose();
    this.preview?.dispose();
    this.envTarget.dispose();
    this.moon.shadow.map?.dispose();
    this.debug?.dispose();
    if (this.trackVisual) this.scene.remove(this.trackVisual);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
