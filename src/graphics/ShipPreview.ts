/**
 * Garage turntable: one ship (a ShipModel, so it looks exactly as it races) in its own small scene,
 * drawn by GraphicsSystem into a scissored viewport of the shared renderer over the menu backdrop.
 *
 * §V.2/§V.3: the showroom always uses LOD0, full materials and a shadow on the plinth, whatever the race preset.
 * The right stick, a mouse drag or the wheel orbit and zoom it; left alone it settles back into the auto-spin.
 *
 * The Hangar Bay (IMPLEMENTATION §G decisions 1, 2 and 10): a focus slot poses the ship on that part (an orbit input
 * still turns it, then it glides back to the pose); the focused part pulses in its variant colour on preview-owned
 * material copies (same programs, same meshes); and each frame hands the callout overlay the parts' anchors on the stage.
 *
 * G2 (decision 13): with ENGINE or BOOSTER focused the display ship runs up (live, full throttle, BOOSTER boosting on a
 * cycle), so the flame and the nozzle flare show what the part does; any other focus idles as today. After FIT or a
 * confirmed BUY (decision 14) the new part slides onto its socket, its glow flashes and the camera pushes in and back.
 * With `staged` (the Hangar Bay only) the ship stands in the hangar set (decision 15) instead of on today's disc, and
 * `prewarm` compiles the whole scene while the main menu idles.
 */
import * as THREE from 'three';
import { CONFIG } from '../core/config';
import type { Loadout, PartSlot, PartVariant, ShipDefinition, ShipState } from '../core/contracts';
import { PART_SLOTS, hasVariants, variantOf } from '../content/parts';
import { resolveStats } from '../physics/ShipStatsResolver';
import type { ShipAssets } from '../assets/AssetLoader';
import { assembleShip, type AssembledShip } from './ShipAssembly';
import { HangarStage } from './HangarStage';
import { accentLevel } from './shipAccents';
import { ShipModel } from './ShipModel';
import { FIT_OUT, FIT_UP, POSES, fitAnim, glide, nearerSide, projectToRect, runUp, type FitFrame, type RunUp, type View } from './previewMotion';

const BACKGROUND = 0x0b1024;
const SPIN = 0.55; // rad/s
/** Seconds after the last orbit input before the auto-spin resumes and tilt and zoom settle back. */
const HOLD = 1.6;
const PITCH = { min: -0.18, max: 0.55 } as const;
const ZOOM = { min: -0.45, max: 0.4 } as const; // log scale of the camera distance (+ = closer)
const SETTLE = 2.5; // 1/s
const X_AXIS = new THREE.Vector3(1, 0, 0);

/** The variant highlight (decision 2): cyan for A, magenta for B, white for Stock and for one-line slots (Aero). */
const HIGHLIGHT = { a: new THREE.Color(0x19f0ff), b: new THREE.Color(0xff2bd6), plain: new THREE.Color(0xffffff) } as const;
const PULSE_HZ = 1.2;
/** Emissive of a lit highlight copy at the top of the pulse (× the variant colour). */
const PULSE_EMISSIVE = 0.25;
/** How far the glow copy leans from the livery glow to the variant colour at the top of the pulse. */
const PULSE_GLOW = 0.6;
/** Reduced motion: a steady highlight at this pulse level instead of the 1.2 Hz pulse. */
const PULSE_STEADY = 0.7;
/** Extra emissive on a lit highlight copy per unit of the fit flash over 1× (the glow copy is simply scaled). */
const FLASH_EMISSIVE = 0.3;
/** A part whose anchor is nearer the centre line than this (m) slides out along z instead of x. */
const CENTRE_LINE = 0.15;
/** The most parts a slot has (the booster's two pods). */
const MAX_PARTS = 2;

export function highlightColor(slot: PartSlot, tier: number, variant: PartVariant | undefined): THREE.Color {
  const t = tier as 0 | 1 | 2 | 3;
  if (!hasVariants(slot, t)) return HIGHLIGHT.plain;
  return HIGHLIGHT[variantOf(slot, t, variant)];
}

/** The callout anchors' layout: x, y (CSS px from the stage's top left) and visible (1/0) per slot, in PART_SLOTS order. */
export type PreviewFrame = (anchors: Float32Array, width: number, height: number) => void;

/** The few fields ShipModel reads from a ship, for a ship that isn't racing. */
function displayShip(loadout: Loadout): ShipState {
  const def: ShipDefinition = {
    id: 0,
    name: 'PREVIEW',
    isPlayer: true,
    livery: { primary: loadout.livery.primary, secondary: loadout.livery.secondary, glow: loadout.livery.glow },
    gridIndex: 0,
    stats: resolveStats(loadout),
    loadout,
  };
  return {
    def,
    status: 'grid',
    boosting: false,
    heightAboveTrack: CONFIG.HOVER_HEIGHT,
    lastControls: { throttle: 0, brake: 0, steer: 0, airbrakeLeft: 0, airbrakeRight: 0, boost: false },
  } as unknown as ShipState;
}

export class ShipPreview {
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  private readonly turntable = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  /** The ship on show (the e2e debug hook reads its flame). */
  model: ShipModel | null = null;
  /**
   * Replaced models, disposed only after the new one has rendered: its materials then already hold the
   * shared shader programs, so switching ships never releases and recompiles them (a hitch per hover).
   */
  private readonly retired: ShipModel[] = [];
  /** The GLB assembly on show (null: the procedural fallback ship). */
  assembled: AssembledShip | null = null;
  /** chassis + parts (+ livery for procedural ships): a change of key rebuilds the model. */
  private key = '';
  private loadout: Loadout | null = null;
  private readonly v: View = { yaw: 0.6, pitch: 0, zoom: 0 };
  private held = 0;
  private focusSlot: PartSlot | null = null;
  /** Seconds since the focus was set: the run-up's clock. */
  private focusT = 0;
  private readonly runState: RunUp = { throttle: 0, boosting: false };
  /** The fit moment: its clock (< 0: none running), its slot, this frame's state and the parts' seats and paths. */
  private fitT = -1;
  private fitSlot: PartSlot | null = null;
  private readonly fitFrame: FitFrame = { offset: 0, flash: 1, push: 0 };
  private fitParts: THREE.Object3D[] | null = null;
  private readonly fitBase = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly fitDir = [new THREE.Vector3(), new THREE.Vector3()];
  /** Reduced motion (comfort): poses cut instead of gliding, and the highlight holds steady. */
  reducedMotion = false;
  /** Called after each drawn frame with the anchors (the same array every frame). */
  onFrame: PreviewFrame | null = null;
  readonly anchors = new Float32Array(PART_SLOTS.length * 3);
  /** The highlight: the swapped meshes and their own materials, and the preview-owned copies. */
  private readonly swapped: { mesh: THREE.Mesh; own: THREE.Material | THREE.Material[] }[] = [];
  private readonly litCopies: THREE.MeshStandardMaterial[] = [];
  private readonly glowCopies: { copy: THREE.MeshBasicMaterial; src: THREE.MeshBasicMaterial }[] = [];
  /** Copies taken off a replaced model, disposed with it (after the new model has rendered). */
  private readonly retiredCopies: THREE.Material[] = [];
  private hiColor: THREE.Color = HIGHLIGHT.plain;
  private last = 0;
  private readonly baseCam = new THREE.Vector3(0, 3.6, 11.5);
  private readonly target = new THREE.Vector3(0, -0.35, 0);
  // Scratch objects: render() allocates nothing per frame (IMPLEMENTATION §G rules).
  private readonly tmpOffset = new THREE.Vector3();
  private readonly tmpColor = new THREE.Color();
  private readonly tmpSize = new THREE.Vector2();
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();
  /** The hangar set (null: today's ring and disc, for the old garage). */
  readonly stage: HangarStage | null;
  /** The accent lines (§G decision 16): the shown loadout's level, so a preview shows the next step. */
  private readonly accents: boolean;

  constructor(environment: THREE.Texture, opts: { staged?: boolean; accents?: boolean } = {}) {
    this.accents = opts.accents === true;
    this.scene.environment = environment;
    this.scene.environmentIntensity = 0.9;
    this.scene.add(new THREE.HemisphereLight(0x8fb4ff, 0x1a0a38, 0.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(4, 6, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -4;
    key.shadow.camera.right = key.shadow.camera.top = 4;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 20;
    key.shadow.bias = -0.0005;
    key.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight(0xff4fd8, 1.6);
    rim.position.set(-5, 2, -6);
    this.scene.add(key, rim);

    this.stage = opts.staged ? new HangarStage() : null;
    if (this.stage) {
      this.scene.add(this.stage.group, this.turntable);
      this.owned.push(this.stage);
    } else this.addPlinth();

    this.camera.position.set(0, 3.6, 11.5);
    this.camera.lookAt(0, -0.35, 0);
  }

  /** Today's plinth (the old garage): a glowing ring and a disc under the ship. */
  private addPlinth(): void {
    // Glowing plinth ring under the ship.
    const ringGeo = new THREE.RingGeometry(2.7, 2.9, 64);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x2bd9ff, toneMapped: false, transparent: true, opacity: 0.8, side: THREE.DoubleSide });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = -0.55;
    const discGeo = new THREE.CircleGeometry(2.7, 64);
    const discMat = new THREE.MeshStandardMaterial({ color: 0x111633, metalness: 0.3, roughness: 0.5 });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = -0.56;
    disc.receiveShadow = true;
    this.scene.add(ring, disc, this.turntable);
    this.owned.push(ringGeo, ringMat, discGeo, discMat);
  }

  /**
   * Build `loadout`'s ship and compile every program the scene needs, off the critical path (`compileAsync`), so the
   * first garage frame compiles nothing (decision 15). The ship stays: the garage opening on the same loadout reuses it.
   */
  async prewarm(renderer: THREE.WebGLRenderer, loadout: Loadout, assets: ShipAssets | null): Promise<void> {
    this.setLoadout(loadout, assets);
    // compileAsync walks hidden objects too (the respawn and item shields, which the garage never shows): lift them
    // out for its synchronous part, so it compiles only what the garage draws, then put them back where they were.
    const lifted: { obj: THREE.Object3D; at: number }[] = [];
    this.scene.traverse((o) => {
      if (!o.visible && o.parent) lifted.push({ obj: o, at: o.parent.children.indexOf(o) });
    });
    for (const l of lifted) l.obj.parent!.children.splice(l.obj.parent!.children.indexOf(l.obj), 1);
    // Compile for the screen, where the preview draws (a program's key includes the output target's colour space).
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(null);
    let compiled: Promise<unknown>;
    try {
      compiled = renderer.compileAsync(this.scene, this.camera);
    } finally {
      renderer.setRenderTarget(prev);
      for (let i = lifted.length - 1; i >= 0; i--) lifted[i].obj.parent!.children.splice(lifted[i].at, 0, lifted[i].obj);
    }
    await compiled;
  }

  setLoadout(loadout: Loadout, assets: ShipAssets | null): void {
    const procedural = !assets?.ships.has(loadout.chassisId);
    const key = JSON.stringify([loadout.chassisId, loadout.parts, loadout.variants ?? null, procedural ? loadout.livery : null]);
    this.loadout = loadout;
    if (this.model && key === this.key) {
      this.model.setLivery(loadout.livery);
      return;
    }
    // (A rebuild follows: the key holds the parts, and the accent level depends on nothing else.)
    if (this.model) {
      this.clearHighlight(this.retiredCopies);
      this.turntable.remove(this.model.root);
      this.retired.push(this.model);
    }
    this.key = key;
    const assembled = assets ? assembleShip(assets, loadout, 0) : null;
    assembled?.setAccent(this.accents ? accentLevel(loadout) : 0);
    this.assembled = assembled;
    this.model = new ShipModel(displayShip(loadout), assembled);
    this.turntable.add(this.model.root);
    this.applyHighlight();
    if (this.fitT >= 0) this.seatFit();
  }

  /**
   * The fit moment (decision 14): after FIT or a confirmed BUY, `slot`'s part slides from 0.6 m out (and 0.2 m up) onto
   * its socket over 0.55 s, its glow flashes 2.5× → 1× and the camera pushes in and back. Reduced motion: the flash only.
   * Armed before the new loadout lands; if it rebuilds the ship, the new part takes over the slide.
   */
  animateFit(slot: PartSlot): void {
    this.endFit();
    this.fitSlot = slot;
    this.fitT = 0;
    fitAnim(0, this.reducedMotion, this.fitFrame);
    this.seatFit();
  }

  /** How far out the fitting part still is (1 → 0; 0 when no fit is running). The e2e and unit tests read it. */
  get fitOffset(): number {
    return this.fitT >= 0 ? this.fitFrame.offset : 0;
  }

  /** The camera's zoom this frame: the view's, plus the fit push. */
  get cameraZoom(): number {
    return this.v.zoom + (this.fitT >= 0 ? this.fitFrame.push : 0);
  }

  /** Record the fitting slot's parts' seats and their way out: away from the centre line along x, else along z; and up. */
  private seatFit(): void {
    const asm = this.assembled;
    const slot = this.fitSlot;
    this.fitParts = null;
    if (!asm || !slot) return;
    const parts = asm.parts[slot];
    const anchors = asm.anchors[slot];
    const n = Math.min(parts.length, MAX_PARTS);
    for (let i = 0; i < n; i++) {
      const a = anchors[i];
      this.fitBase[i].copy(parts[i].position);
      if (a && Math.abs(a.x) >= CENTRE_LINE) this.fitDir[i].set(Math.sign(a.x) * FIT_OUT, FIT_UP, 0);
      else this.fitDir[i].set(0, FIT_UP, (a && a.z < 0 ? -1 : 1) * FIT_OUT);
    }
    this.fitParts = parts;
  }

  /** Seat the parts and stop the fit moment. */
  private endFit(): void {
    const parts = this.fitParts;
    if (parts) for (let i = 0; i < Math.min(parts.length, MAX_PARTS); i++) parts[i].position.copy(this.fitBase[i]);
    this.fitParts = null;
    this.fitT = -1;
    this.fitSlot = null;
    this.fitFrame.offset = 0;
    this.fitFrame.flash = 1;
    this.fitFrame.push = 0;
  }

  /** One frame of the fit moment (no allocation). */
  private fitStep(dt: number): void {
    if (this.fitT < 0) return;
    this.fitT += dt;
    if (!fitAnim(this.fitT, this.reducedMotion, this.fitFrame)) {
      this.endFit();
      return;
    }
    const parts = this.fitParts;
    if (!parts) return;
    const k = this.fitFrame.offset;
    for (let i = 0; i < Math.min(parts.length, MAX_PARTS); i++) parts[i].position.copy(this.fitBase[i]).addScaledVector(this.fitDir[i], k);
  }

  /** The slot the ship is posed on and whose part is highlighted (null: the auto-spin, no highlight). */
  get focus(): PartSlot | null {
    return this.focusSlot;
  }

  /** Pose on `slot` (and highlight its part), or go back to the spin with null. A new focus glides at once. */
  setFocus(slot: PartSlot | null): void {
    if (slot === this.focusSlot) return;
    this.clearHighlight(null);
    this.focusSlot = slot;
    this.focusT = 0;
    this.held = 0;
    this.applyHighlight();
  }

  /** Swap the focused slot's part meshes to preview-owned copies of their materials (decision 2). */
  private applyHighlight(): void {
    const slot = this.focusSlot;
    const asm = this.assembled;
    if (!slot || !asm || !this.loadout || this.swapped.length > 0) return;
    this.hiColor = highlightColor(slot, this.loadout.parts[slot] ?? 0, this.loadout.variants?.[slot]);
    const copies = new Map<THREE.Material, THREE.Material>();
    const copyOf = (m: THREE.Material): THREE.Material => {
      let c = copies.get(m);
      if (c) return c;
      if ((m as THREE.MeshBasicMaterial).isMeshBasicMaterial) {
        const glow = (m as THREE.MeshBasicMaterial).clone();
        this.glowCopies.push({ copy: glow, src: m as THREE.MeshBasicMaterial });
        c = glow;
      } else if ((m as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
        const lit = (m as THREE.MeshStandardMaterial).clone();
        // Material.copy drops onBeforeCompile: hook the copy again with the same hook and program key (the vertex
        // AO's 'mz-ao'), so it reuses the original's compiled program.
        lit.onBeforeCompile = m.onBeforeCompile;
        lit.customProgramCacheKey = m.customProgramCacheKey;
        lit.emissiveIntensity = 1;
        this.litCopies.push(lit);
        c = lit;
      } else c = m;
      copies.set(m, c);
      return c;
    };
    for (const part of asm.parts[slot])
      part.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        this.swapped.push({ mesh, own: mesh.material });
        mesh.material = Array.isArray(mesh.material) ? mesh.material.map(copyOf) : copyOf(mesh.material);
      });
  }

  /** Give the swapped meshes their own materials back; the copies are disposed now, or later into `defer`. */
  private clearHighlight(defer: THREE.Material[] | null): void {
    for (const s of this.swapped) s.mesh.material = s.own;
    this.swapped.length = 0;
    for (const m of this.litCopies) (defer ? defer.push(m) : m.dispose());
    for (const g of this.glowCopies) (defer ? defer.push(g.copy) : g.copy.dispose());
    this.litCopies.length = 0;
    this.glowCopies.length = 0;
  }

  /**
   * One frame of the run-up (decision 13): write the timeline into the display ship. A running ship is live
   * ('racing', at rest) so the flame and the flare follow it; otherwise it sits on the grid as today.
   */
  private runUp(dt: number): void {
    const ship = this.model!.ship;
    this.focusT += dt;
    const r = runUp(this.focusSlot, this.focusT, this.reducedMotion, this.runState);
    const running = r.throttle > 0;
    ship.status = running ? 'racing' : 'grid';
    if (running) ship.speed = 0;
    ship.lastControls.throttle = r.throttle;
    ship.lastControls.boost = r.boosting;
    ship.boosting = r.boosting;
  }

  /** One frame of the highlight pulse (no allocation). */
  private pulseHighlight(timeSec: number): void {
    if (this.swapped.length === 0) return;
    const k = this.reducedMotion ? PULSE_STEADY : 0.5 + 0.5 * Math.sin(timeSec * PULSE_HZ * Math.PI * 2);
    // The fit flash (1× when no fit is running) brightens the fitted part's copies on top of the pulse.
    const flash = this.fitT >= 0 && this.fitSlot === this.focusSlot ? this.fitFrame.flash : 1;
    for (const m of this.litCopies) m.emissive.copy(this.hiColor).multiplyScalar(PULSE_EMISSIVE * k + FLASH_EMISSIVE * (flash - 1));
    for (const g of this.glowCopies) g.copy.color.copy(g.src.color).lerp(this.hiColor, PULSE_GLOW * k).multiplyScalar(flash);
  }

  /** Project each slot's anchor onto the w × h stage (the booster's pod nearer the camera). */
  private projectAnchors(w: number, h: number): void {
    const out = this.anchors;
    const asm = this.assembled;
    for (let i = 0; i < PART_SLOTS.length; i++) {
      const list = asm ? asm.anchors[PART_SLOTS[i]] : null;
      if (!asm || !list || list.length === 0) {
        out[i * 3 + 2] = 0;
        continue;
      }
      const a = asm.root.localToWorld(this.tmpA.copy(list[0]));
      if (list.length > 1 && nearerSide(a, asm.root.localToWorld(this.tmpB.copy(list[1])), this.camera) === 1) a.copy(this.tmpB);
      projectToRect(a, this.camera, w, h, out, i);
    }
  }

  /** Spin by a drag (radians). */
  nudge(radians: number): void {
    this.orbit(radians, 0, 0);
  }

  /** Turn (rad), tilt (rad, clamped) and zoom (log steps, clamped); pauses the auto-spin for a moment. */
  orbit(yaw: number, pitch: number, zoom: number): void {
    const v = this.v;
    v.yaw += yaw;
    v.pitch = Math.min(PITCH.max, Math.max(PITCH.min, v.pitch + pitch));
    v.zoom = Math.min(ZOOM.max, Math.max(ZOOM.min, v.zoom + zoom));
    this.held = HOLD;
  }

  /** Current orbit (tests and the e2e check). */
  get view(): View {
    return { yaw: this.v.yaw, pitch: this.v.pitch, zoom: this.v.zoom };
  }

  /** Draw into the CSS-pixel rectangle (x from the left, y from the bottom of the canvas). */
  render(renderer: THREE.WebGLRenderer, x: number, y: number, w: number, h: number, timeSec: number): void {
    if (!this.model || w < 2 || h < 2) return;
    const dt = this.last > 0 ? Math.min(0.1, timeSec - this.last) : 0;
    this.last = timeSec;
    const v = this.v;
    if (this.held > 0) this.held -= dt;
    else if (this.focusSlot) glide(v, POSES[this.focusSlot], dt, this.reducedMotion);
    else {
      v.yaw += SPIN * dt;
      const k = Math.exp(-SETTLE * dt);
      v.pitch *= k;
      v.zoom *= k;
    }
    this.turntable.rotation.y = v.yaw;
    // Tilt around the target, then move along the view line for zoom.
    const offset = this.tmpOffset.copy(this.baseCam).sub(this.target);
    offset.applyAxisAngle(X_AXIS, -v.pitch);
    this.fitStep(dt);
    offset.multiplyScalar(Math.exp(-this.cameraZoom));
    this.camera.position.copy(this.target).add(offset);
    this.camera.lookAt(this.target);
    this.runUp(dt);
    this.model.updateVisuals(dt, timeSec);
    this.stage?.update(timeSec, this.reducedMotion);
    this.pulseHighlight(timeSec);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    const clear = renderer.getClearColor(this.tmpColor);
    const alpha = renderer.getClearAlpha();
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.setScissorTest(true);
    renderer.setClearColor(BACKGROUND, 1);
    renderer.render(this.scene, this.camera);
    this.disposeRetired();
    // After the render: the scene's and the camera's world matrices are this frame's.
    if (this.onFrame) {
      this.projectAnchors(w, h);
      this.onFrame(this.anchors, w, h);
    }
    renderer.setScissorTest(false);
    renderer.setClearColor(clear, alpha);
    const size = renderer.getSize(this.tmpSize);
    renderer.setViewport(0, 0, size.x, size.y);
  }

  private disposeRetired(): void {
    for (const m of this.retired) m.dispose();
    this.retired.length = 0;
    for (const m of this.retiredCopies) m.dispose();
    this.retiredCopies.length = 0;
  }

  private clearModel(): void {
    this.endFit();
    this.clearHighlight(null);
    this.disposeRetired();
    this.anchors.fill(0);
    if (!this.model) return;
    this.turntable.remove(this.model.root);
    this.model.dispose();
    this.model = null;
    this.assembled = null;
    this.loadout = null;
    this.key = '';
  }

  /** Drop the ship (leaving the garage); the scene stays for next time. */
  hide(): void {
    this.clearModel();
    this.focusSlot = null;
    this.last = 0;
    this.v.pitch = 0;
    this.v.zoom = 0;
    this.held = 0;
  }

  dispose(): void {
    this.clearModel();
    for (const d of this.owned) d.dispose();
  }
}
