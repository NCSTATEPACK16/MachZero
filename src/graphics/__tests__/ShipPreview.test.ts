import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ShipPreview } from '../ShipPreview';
import { shipAssets } from './shipAssets';

describe('ShipPreview orbit (§V.3)', () => {
  it('turns freely but clamps the tilt and the zoom', () => {
    const p = new ShipPreview(new THREE.Texture());
    const yaw0 = p.view.yaw;
    p.orbit(1.5, 0, 0);
    expect(p.view.yaw).toBeCloseTo(yaw0 + 1.5);
    p.orbit(0, 10, 10);
    expect(p.view.pitch).toBeLessThan(0.6);
    expect(p.view.zoom).toBeLessThan(0.5);
    p.orbit(0, -20, -20);
    expect(p.view.pitch).toBeGreaterThan(-0.2);
    expect(p.view.zoom).toBeGreaterThan(-0.5);
    p.nudge(0.25); // the mouse drag goes through the same path
    expect(p.view.yaw).toBeCloseTo(yaw0 + 1.75);
    p.hide();
    expect(p.view.pitch).toBe(0);
    expect(p.view.zoom).toBe(0);
    p.dispose();
  });
});

/** The source text of a class method (from its signature to the matching closing brace). */
function methodBody(src: string, signature: string): string {
  const at = src.indexOf(signature);
  if (at < 0) throw new Error(`no ${signature}`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error(`unbalanced ${signature}`);
}

describe('ShipPreview per-frame work (IMPLEMENTATION §G rules)', () => {
  it('render() allocates nothing: no `new`, no clone, no array or object literal built per frame', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../ShipPreview.ts', import.meta.url), 'utf8');
    // render() and the helpers it calls every frame.
    for (const sig of ['  render(renderer: THREE.WebGLRenderer', '  private runUp(', '  private fitStep(', '  private pulseHighlight(', '  private projectAnchors(']) {
      const body = methodBody(src, sig);
      expect(body).not.toMatch(/\bnew\s+[A-Z]/);
      expect(body).not.toMatch(/\.clone\(\)/);
      expect(body).not.toMatch(/=>/); // no closures
    }
  });

  it('renders into a stub renderer and restores its state', async () => {
    const p = new ShipPreview(new THREE.Texture());
    p.setLoadout({ chassisId: 'comet', parts: { engine: 0, booster: 0, stabilizer: 0, hull: 0, aero: 0 }, livery: { primary: 1, secondary: 2, glow: 3, decal: 0 } }, await shipAssets());
    const calls: string[] = [];
    const renderer = {
      getClearColor: (c: THREE.Color) => c.setHex(0x123456),
      getClearAlpha: () => 0,
      setViewport: (...a: number[]) => calls.push(`vp ${a.join(',')}`),
      setScissor: () => undefined,
      setScissorTest: (on: boolean) => calls.push(`scissor ${on}`),
      setClearColor: (c: THREE.Color | number, a: number) => calls.push(`clear ${typeof c === 'number' ? c.toString(16) : c.getHexString()} ${a}`),
      render: () => calls.push('render'),
      getSize: (v: THREE.Vector2) => v.set(800, 600),
    } as unknown as THREE.WebGLRenderer;
    for (let i = 0; i < 3; i++) p.render(renderer, 10, 20, 300, 200, i / 60);
    expect(calls.filter((c) => c === 'render')).toHaveLength(3);
    expect(calls.at(-1)).toBe('vp 0,0,800,600');
    expect(calls).toContain('clear 123456 0');
    p.dispose();
  });
});

// ---- G1 step 6: focus, poses, anchors and the variant highlight (IMPLEMENTATION §G decisions 1, 2 and 10) ----

import type { Loadout, PartSlot } from '../../core/contracts';
import { PART_SLOTS } from '../../content/parts';
import { POSES, wrapAngle } from '../previewMotion';

/** A stub renderer that does what three's render does to matrices, and nothing else. */
function stubRenderer(): THREE.WebGLRenderer {
  return {
    getClearColor: (c: THREE.Color) => c,
    getClearAlpha: () => 1,
    setViewport: () => undefined,
    setScissor: () => undefined,
    setScissorTest: () => undefined,
    setClearColor: () => undefined,
    render: (scene: THREE.Scene, camera: THREE.Camera) => {
      scene.updateMatrixWorld();
      camera.updateMatrixWorld();
    },
    getSize: (v: THREE.Vector2) => v.set(800, 600),
  } as unknown as THREE.WebGLRenderer;
}

const LIVERY = { primary: 0x2255ff, secondary: 0xffffff, glow: 0x00ffcc, decal: 0 };
const fit = (parts: Partial<Record<PartSlot, 0 | 1 | 2 | 3>> = {}, variants: Partial<Record<PartSlot, 'a' | 'b'>> = {}, chassisId = 'comet'): Loadout => ({
  chassisId,
  parts: { engine: 0, booster: 0, stabilizer: 0, hull: 0, aero: 0, ...parts },
  variants: { engine: 'a', booster: 'a', stabilizer: 'a', hull: 'a', aero: 'a', ...variants },
  livery: LIVERY,
});

/** Run `seconds` of frames at 60 fps from `t0`; returns the time reached. */
function run(p: ShipPreview, r: THREE.WebGLRenderer, t0: number, seconds: number): number {
  let t = t0;
  for (let i = 0; i < Math.round(seconds * 60); i++) p.render(r, 0, 0, 800, 400, (t += 1 / 60));
  return t;
}

describe('ShipPreview focus and poses (decision 1)', () => {
  it('with a focus it glides to that slot\'s pose, within 0.05 rad in 0.8 s', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit(), await shipAssets());
    let t = run(p, r, 1, 0.5);
    for (const slot of ['aero', 'engine', 'hull'] as PartSlot[]) {
      p.setFocus(slot);
      t = run(p, r, t, 0.8);
      expect(Math.abs(wrapAngle(p.view.yaw - POSES[slot].yaw))).toBeLessThan(0.05);
      expect(p.view.pitch).toBeCloseTo(POSES[slot].pitch, 1);
      expect(p.view.zoom).toBeCloseTo(POSES[slot].zoom, 1);
    }
    p.dispose();
  });

  it('an orbit input turns it freely, holds 1.6 s, then glides back to the pose (not into the spin)', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit(), await shipAssets());
    p.setFocus('hull');
    let t = run(p, r, 1, 1.5);
    p.orbit(1.2, 0.2, 0);
    const turned = p.view.yaw;
    t = run(p, r, t, 1.4);
    expect(p.view.yaw).toBeCloseTo(turned, 5); // held: no glide and no spin
    t = run(p, r, t, 1.2);
    expect(Math.abs(wrapAngle(p.view.yaw - POSES.hull.yaw))).toBeLessThan(0.05);
    const at = p.view.yaw;
    run(p, r, t, 1);
    expect(Math.abs(wrapAngle(p.view.yaw - at))).toBeLessThan(0.01); // stays posed: no spin
    p.dispose();
  });

  it('with no focus it spins as today, and clearing the focus goes back to the spin', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit(), await shipAssets());
    let t = run(p, r, 1, 0.1);
    let y0 = p.view.yaw;
    t = run(p, r, t, 1);
    expect(p.view.yaw - y0).toBeCloseTo(0.55, 1);
    p.setFocus('engine');
    t = run(p, r, t, 2);
    p.setFocus(null);
    y0 = p.view.yaw;
    run(p, r, t, 1);
    expect(p.view.yaw - y0).toBeCloseTo(0.55, 1);
    p.dispose();
  });

  it('reduced motion cuts straight to the pose in one frame', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit(), await shipAssets());
    p.reducedMotion = true;
    const t = run(p, r, 1, 0.2);
    p.setFocus('stabilizer');
    run(p, r, t, 1 / 60);
    expect(wrapAngle(p.view.yaw - POSES.stabilizer.yaw)).toBeCloseTo(0, 6);
    expect(p.view.pitch).toBe(POSES.stabilizer.pitch);
    p.dispose();
  });

  it('hide() clears the focus: the garage opens on the spinning showroom', async () => {
    const p = new ShipPreview(new THREE.Texture());
    p.setLoadout(fit(), await shipAssets());
    p.setFocus('aero');
    p.hide();
    expect(p.focus).toBeNull();
    p.dispose();
  });
});

describe('ShipPreview anchors (decision 10)', () => {
  it('hands over one Float32Array of x, y, visible per slot after each frame, the same array every time', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit({ aero: 2 }), await shipAssets());
    const seen: Float32Array[] = [];
    const sizes: number[][] = [];
    p.onFrame = (a, w, h) => {
      seen.push(a);
      sizes.push([w, h]);
    };
    p.setFocus('hull');
    run(p, r, 1, 1);
    expect(seen.length).toBe(60);
    expect(new Set(seen).size).toBe(1);
    expect(seen[0]).toHaveLength(PART_SLOTS.length * 3);
    expect(sizes[0]).toEqual([800, 400]);
    const a = seen[0];
    // At the hull pose the hull is on the stage, in the rect.
    const hull = PART_SLOTS.indexOf('hull') * 3;
    expect(a[hull + 2]).toBe(1);
    expect(a[hull]).toBeGreaterThan(0);
    expect(a[hull]).toBeLessThan(800);
    expect(a[hull + 1]).toBeGreaterThan(0);
    expect(a[hull + 1]).toBeLessThan(400);
    // The engine sits behind the nose: further along the ship than the aero part on screen at this side view.
    const eng = PART_SLOTS.indexOf('engine') * 3;
    const aero = PART_SLOTS.indexOf('aero') * 3;
    expect(a[eng + 2]).toBe(1);
    expect(a[aero + 2]).toBe(1);
    expect(Math.abs(a[eng] - a[aero])).toBeGreaterThan(60);
    p.dispose();
  });

  it('the booster line points at the pod nearer the camera', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit({ booster: 2 }), await shipAssets());
    const b = PART_SLOTS.indexOf('booster') * 3;
    const xs: number[] = [];
    p.onFrame = (a) => xs.push(a[b]);
    p.setFocus('booster');
    let t = run(p, r, 1, 1.5);
    const right = xs.at(-1)!;
    // Swing to the mirrored side: the other pod faces the camera, on the other half of the stage.
    p.orbit(-2 * POSES.booster.yaw, 0, 0);
    t = run(p, r, t, 0.05);
    const left = xs.at(-1)!;
    expect(Math.sign(right - 400)).not.toBe(Math.sign(left - 400));
    p.dispose();
  });

  it('the procedural fallback ship (no GLB) hides every line', () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    // No assets: the v1 procedural ship. It needs a canvas for its livery texture, so skip without a DOM.
    if (typeof document === 'undefined') {
      p.setFocus('engine');
      expect(p.anchors.every((v, i) => i % 3 !== 2 || v === 0)).toBe(true);
      p.dispose();
      return;
    }
    p.setLoadout(fit(), null);
    run(p, r, 1, 0.1);
    for (let i = 0; i < PART_SLOTS.length; i++) expect(p.anchors[i * 3 + 2]).toBe(0);
    p.dispose();
  });
});

/** Every material on the meshes under `objs`. */
function materialsOf(objs: THREE.Object3D[]): THREE.Material[] {
  const out: THREE.Material[] = [];
  for (const o of objs)
    o.traverse((m) => {
      const mesh = m as THREE.Mesh;
      if (mesh.isMesh) out.push(...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]));
    });
  return out;
}

function meshCount(root: THREE.Object3D): number {
  let n = 0;
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) n++;
  });
  return n;
}

describe('ShipPreview variant highlight (decision 2)', () => {
  it('swaps the focused part to preview-owned copies with the same program key, tinted by variant; restores on focus change', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit({ engine: 2, booster: 1 }, { engine: 'b' }), await shipAssets());
    const asm = p.assembled!;
    const engineBefore = materialsOf(asm.parts.engine);
    const boosterBefore = materialsOf(asm.parts.booster);
    const meshes = meshCount(asm.root);
    expect(engineBefore.length).toBeGreaterThan(0);

    p.setFocus('engine');
    run(p, r, 1, 0.3);
    const engineNow = materialsOf(asm.parts.engine);
    expect(engineNow).toHaveLength(engineBefore.length);
    expect(meshCount(asm.root)).toBe(meshes); // no new mesh: draw calls unchanged
    for (let i = 0; i < engineNow.length; i++) {
      const was = engineBefore[i];
      const now = engineNow[i];
      expect(now).not.toBe(was);
      expect(now.type).toBe(was.type);
      expect(now.customProgramCacheKey()).toBe(was.customProgramCacheKey());
    }
    // Lit roles carry the magenta of a B part in their emissive; the glow copy leans to it.
    const lit = engineNow.filter((m): m is THREE.MeshStandardMaterial => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial);
    expect(lit.length).toBeGreaterThan(0);
    for (const m of lit) {
      expect(m.emissive.r).toBeGreaterThan(m.emissive.g);
      expect(m.emissive.b).toBeGreaterThan(m.emissive.g);
    }
    // Other slots keep their own materials.
    expect(materialsOf(asm.parts.booster)).toEqual(boosterBefore);

    p.setFocus('booster');
    run(p, r, 1.3, 0.1);
    expect(materialsOf(asm.parts.engine)).toEqual(engineBefore);
    const boosterNow = materialsOf(asm.parts.booster);
    for (let i = 0; i < boosterNow.length; i++) expect(boosterNow[i]).not.toBe(boosterBefore[i]);
    // Variant A: cyan (more green and blue than red).
    for (const m of boosterNow.filter((m): m is THREE.MeshStandardMaterial => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial)) {
      expect(m.emissive.b).toBeGreaterThan(m.emissive.r);
      expect(m.emissive.g).toBeGreaterThan(m.emissive.r);
    }

    p.setFocus(null);
    expect(materialsOf(asm.parts.booster)).toEqual(boosterBefore);
    p.dispose();
  });

  it('Stock and Aero pulse white', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit({ aero: 3 }), await shipAssets());
    for (const slot of ['aero', 'hull'] as PartSlot[]) {
      p.setFocus(slot);
      run(p, r, 1, 0.2);
      const lit = materialsOf(p.assembled!.parts[slot]).filter((m): m is THREE.MeshStandardMaterial => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial);
      expect(lit.length).toBeGreaterThan(0);
      for (const m of lit) {
        expect(m.emissive.r).toBeCloseTo(m.emissive.g, 5);
        expect(m.emissive.g).toBeCloseTo(m.emissive.b, 5);
      }
    }
    p.dispose();
  });

  it('keeps the highlight on the new model when the loadout changes (a preview), and never on another slot', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    const assets = await shipAssets();
    p.setLoadout(fit(), assets);
    p.setFocus('engine');
    run(p, r, 1, 0.1);
    p.setLoadout(fit({ engine: 3 }, { engine: 'b' }), assets);
    run(p, r, 1.2, 0.1);
    const asm = p.assembled!;
    const glow = asm.glowMaterial;
    const eng = materialsOf(asm.parts.engine);
    expect(eng).not.toContain(glow);
    const lit = (ms: THREE.Material[]) => ms.filter((m): m is THREE.MeshStandardMaterial => (m as THREE.MeshStandardMaterial).isMeshStandardMaterial && !(m as THREE.MeshPhysicalMaterial).transmission && (m as THREE.MeshPhysicalMaterial).clearcoatRoughness !== 0.03);
    for (const m of lit(eng)) expect(m.emissive.getHex()).not.toBe(0);
    // The hull's part keeps the assembly's own materials, untinted.
    for (const m of lit(materialsOf(asm.parts.hull))) expect(m.emissive.getHex()).toBe(0);
    p.dispose();
  });
});

// ---- G2 step 1: the run-up (IMPLEMENTATION §G decision 13) ----

import type { ShipState } from '../../core/contracts';

/** The display ship the model reads, and the flame's uniforms. */
function shipOf(p: ShipPreview): ShipState {
  return p.model!.ship;
}
function flame(p: ShipPreview): { uLen: number; uFlare: number } {
  const u = (p.model as unknown as { flameMat: THREE.ShaderMaterial }).flameMat.uniforms;
  return { uLen: u.uLen.value as number, uFlare: u.uFlare.value as number };
}

describe('ShipPreview run-up (decision 13)', () => {
  it('ENGINE focused: the display ship runs live at full throttle and the flame stretches past idle', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit(), await shipAssets());
    let t = run(p, r, 1, 0.5);
    const idle = flame(p).uLen;
    expect(shipOf(p).status).toBe('grid');
    p.setFocus('engine');
    t = run(p, r, t, 0.6);
    expect(shipOf(p).status).toBe('racing');
    expect(shipOf(p).lastControls.throttle).toBe(1);
    expect(shipOf(p).boosting).toBe(false);
    expect(flame(p).uLen).toBeGreaterThan(idle + 0.5);
    // Back to idle (today's look) on another slot.
    p.setFocus('hull');
    run(p, r, t, 0.6);
    expect(shipOf(p).status).toBe('grid');
    expect(shipOf(p).lastControls.throttle).toBe(0);
    expect(flame(p).uLen).toBeLessThan(idle + 0.2);
    p.dispose();
  });

  it('BOOSTER focused: it boosts for 1.2 s of every 3 s, the flare kicking at each boost start', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit(), await shipAssets());
    p.setFocus('booster');
    let t = 1;
    let on = 0;
    let starts = 0;
    let was = false;
    let flareAtStart = 0;
    for (let i = 0; i < 6 * 60; i++) {
      p.render(r, 0, 0, 800, 400, (t += 1 / 60));
      const b = shipOf(p).boosting;
      if (b) on++;
      if (b && !was) {
        starts++;
        flareAtStart = Math.max(flareAtStart, flame(p).uFlare);
      }
      was = b;
    }
    expect(starts).toBe(2);
    expect(on / 60).toBeCloseTo(2.4, 0);
    expect(flareAtStart).toBeGreaterThan(0);
    p.dispose();
  });

  it('reduced motion: the booster holds a steady boost', async () => {
    const p = new ShipPreview(new THREE.Texture());
    p.reducedMotion = true;
    const r = stubRenderer();
    p.setLoadout(fit(), await shipAssets());
    p.setFocus('booster');
    let t = 1;
    for (let i = 0; i < 4 * 60; i++) {
      p.render(r, 0, 0, 800, 400, (t += 1 / 60));
      expect(shipOf(p).boosting).toBe(true);
    }
    p.dispose();
  });

  it('the run-up follows the model through a loadout change (a preview rebuilds the ship)', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    const assets = await shipAssets();
    p.setLoadout(fit(), assets);
    p.setFocus('engine');
    const t = run(p, r, 1, 0.2);
    p.setLoadout(fit({ engine: 2 }), assets);
    run(p, r, t, 0.1);
    expect(shipOf(p).status).toBe('racing');
    expect(shipOf(p).lastControls.throttle).toBe(1);
    p.dispose();
  });
});

// ---- G2 step 2: the fit moment (IMPLEMENTATION §G decision 14) ----

const positions = (parts: THREE.Object3D[]) => parts.map((o) => o.position.clone());
const maxShift = (parts: THREE.Object3D[], base: THREE.Vector3[]) => Math.max(...parts.map((o, i) => o.position.distanceTo(base[i])));

describe('ShipPreview fit moment (decision 14)', () => {
  it('after a fit the part starts out from its socket on the next frame and is seated within 0.7 s; the glow flashes; the camera pushes and returns', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit({ booster: 2 }), await shipAssets());
    p.setFocus('booster');
    let t = run(p, r, 1, 1.5); // posed
    const parts = p.assembled!.parts.booster;
    expect(parts).toHaveLength(2);
    const base = positions(parts);
    const zoomBefore = p.cameraZoom;
    const glowCopy = () => materialsOf(parts).find((m): m is THREE.MeshBasicMaterial => (m as THREE.MeshBasicMaterial).isMeshBasicMaterial)!;
    const glowBefore = glowCopy().color.getHSL({ h: 0, s: 0, l: 0 }).l;

    p.animateFit('booster');
    expect(p.fitOffset).toBe(1);
    p.render(r, 0, 0, 800, 400, (t += 1 / 60));
    expect(p.fitOffset).toBeGreaterThan(0.5);
    expect(maxShift(parts, base)).toBeGreaterThan(0.3);
    // Each pod goes out away from the hull's centre line (its own side), and up.
    for (let i = 0; i < 2; i++) {
      expect(Math.sign(parts[i].position.x - base[i].x)).toBe(Math.sign(base[i].x));
      expect(parts[i].position.y).toBeGreaterThan(base[i].y);
    }
    expect(glowCopy().color.getHSL({ h: 0, s: 0, l: 0 }).l).toBeGreaterThan(glowBefore);
    t = run(p, r, t, 0.25);
    expect(p.cameraZoom).toBeGreaterThan(zoomBefore + 0.03);
    t = run(p, r, t, 0.45); // 0.7 s in all
    expect(p.fitOffset).toBe(0);
    expect(maxShift(parts, base)).toBeLessThan(1e-6);
    expect(p.cameraZoom).toBeCloseTo(zoomBefore, 3);
    p.dispose();
  });

  it('a centre-line part (the engine) slides out backwards and up', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    p.setLoadout(fit({ engine: 1 }), await shipAssets());
    p.setFocus('engine');
    const t = run(p, r, 1, 0.5);
    const parts = p.assembled!.parts.engine;
    const base = positions(parts);
    p.animateFit('engine');
    p.render(r, 0, 0, 800, 400, t + 1 / 60);
    const d = parts[0].position.clone().sub(base[0]);
    expect(d.length()).toBeGreaterThan(0.3);
    expect(d.y).toBeGreaterThan(0);
    expect(Math.abs(d.x)).toBeLessThan(1e-6);
    p.dispose();
  });

  it('a preview never animates: a loadout change alone seats the part at once', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    const assets = await shipAssets();
    p.setLoadout(fit(), assets);
    p.setFocus('engine');
    let t = run(p, r, 1, 0.3);
    p.setLoadout(fit({ engine: 3 }), assets);
    const parts = p.assembled!.parts.engine;
    const base = positions(parts);
    for (let i = 0; i < 30; i++) {
      p.render(r, 0, 0, 800, 400, (t += 1 / 60));
      expect(p.fitOffset).toBe(0);
      expect(maxShift(parts, base)).toBe(0);
    }
    p.dispose();
  });

  it('follows the new model when the fitted loadout rebuilds the ship mid-slide', async () => {
    const p = new ShipPreview(new THREE.Texture());
    const r = stubRenderer();
    const assets = await shipAssets();
    p.setLoadout(fit(), assets);
    p.setFocus('hull');
    let t = run(p, r, 1, 0.3);
    p.animateFit('hull');
    p.setLoadout(fit({ hull: 2 }), assets);
    const parts = p.assembled!.parts.hull;
    const base = positions(parts);
    p.render(r, 0, 0, 800, 400, (t += 1 / 60));
    expect(maxShift(parts, base)).toBeGreaterThan(0.3);
    run(p, r, t, 0.7);
    expect(maxShift(parts, base)).toBeLessThan(1e-6);
    p.dispose();
  });

  it('reduced motion: the flash only, no slide and no push', async () => {
    const p = new ShipPreview(new THREE.Texture());
    p.reducedMotion = true;
    const r = stubRenderer();
    p.setLoadout(fit({ booster: 1 }), await shipAssets());
    p.setFocus('booster');
    let t = run(p, r, 1, 0.2);
    const parts = p.assembled!.parts.booster;
    const base = positions(parts);
    const zoom = p.cameraZoom;
    p.animateFit('booster');
    for (let i = 0; i < 30; i++) {
      p.render(r, 0, 0, 800, 400, (t += 1 / 60));
      expect(maxShift(parts, base)).toBe(0);
      expect(p.cameraZoom).toBe(zoom);
    }
    p.dispose();
  });
});

// ---- G3 step 3: accent lines in the preview (IMPLEMENTATION §G decision 16) ----

import { accentLevel } from '../shipAccents';

describe('ShipPreview accent lines (decision 16)', () => {
  it('with accents on, the shown loadout sets the level, and a preview of another fit moves it', async () => {
    const p = new ShipPreview(new THREE.Texture(), { staged: true, accents: true });
    const assets = await shipAssets();
    p.setLoadout(fit(), assets);
    expect(p.assembled!.accent).toBe(0);
    const ace = fit({ engine: 2, booster: 2, stabilizer: 2, hull: 1 });
    p.setLoadout(ace, assets);
    expect(p.assembled!.accent).toBe(accentLevel(ace));
    expect(p.assembled!.accent).toBe(2);
    const legend = fit({ engine: 3, booster: 3, stabilizer: 3, hull: 3 });
    p.setLoadout(legend, assets);
    expect(p.assembled!.accent).toBe(3);
    p.setLoadout(fit(), assets);
    expect(p.assembled!.accent).toBe(0);
    p.dispose();
  });

  it('with accents off (the default), every fit shows level 0', async () => {
    const p = new ShipPreview(new THREE.Texture(), { staged: true });
    p.setLoadout(fit({ engine: 3, booster: 3, stabilizer: 3, hull: 3, aero: 3 }), await shipAssets());
    expect(p.assembled!.accent).toBe(0);
    p.dispose();
  });
});
