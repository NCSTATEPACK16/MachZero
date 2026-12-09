import * as THREE from 'three';
import type { Loadout } from '../../core/contracts';
import { describe, expect, it } from 'vitest';
import { HangarStage, RING_STEADY } from '../HangarStage';
import { ShipPreview } from '../ShipPreview';
import { shipAssets } from './shipAssets';

const meshes = (o: THREE.Object3D) => {
  const out: THREE.Mesh[] = [];
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) out.push(c as THREE.Mesh);
  });
  return out;
};

describe('HangarStage (IMPLEMENTATION §G decision 15)', () => {
  it('adds at most three meshes over G1\'s set: the wall and the cone, unlit; the floor and the ring replace the disc and ring', () => {
    const s = new HangarStage();
    const extra = meshes(s.extras);
    expect(extra.length).toBeLessThanOrEqual(3);
    expect(extra.map((m) => m.name).sort()).toEqual(['hangar-cone', 'hangar-wall']);
    for (const m of extra) {
      const mat = m.material as THREE.MeshBasicMaterial;
      expect(mat.isMeshBasicMaterial).toBe(true); // no lighting cost
      expect(mat.vertexColors).toBe(true);
      expect(mat.toneMapped).toBe(false);
      expect(m.castShadow).toBe(false);
    }
    // Everything on the set: floor, ring and the two extras.
    expect(meshes(s.group)).toHaveLength(4);
    s.dispose();
  });

  it('the cone fades downward in vertex alpha, additive, with no depth write and one pass for both sides', () => {
    const s = new HangarStage();
    const cone = s.extras.getObjectByName('hangar-cone') as THREE.Mesh;
    const mat = cone.material as THREE.MeshBasicMaterial;
    expect(mat.blending).toBe(THREE.AdditiveBlending);
    expect(mat.depthWrite).toBe(false);
    expect(mat.transparent).toBe(true);
    expect(mat.forceSinglePass).toBe(true);
    const col = cone.geometry.getAttribute('color');
    const pos = cone.geometry.getAttribute('position');
    expect(col.itemSize).toBe(4);
    let top = -Infinity;
    let bottom = Infinity;
    for (let i = 0; i < pos.count; i++) (pos.getY(i) > 0 ? (top = Math.max(top, col.getW(i))) : (bottom = Math.min(bottom, col.getW(i))));
    expect(top).toBeGreaterThan(bottom);
    s.dispose();
  });

  it('the floor is glossy, reflects the environment (no mirror pass) and keeps the shadow', () => {
    const s = new HangarStage();
    const mat = s.floor.material as THREE.MeshStandardMaterial;
    expect(mat.type).toBe('MeshStandardMaterial');
    expect(mat.metalness).toBe(0.6);
    expect(mat.roughness).toBe(0.18);
    expect(s.floor.receiveShadow).toBe(true);
    s.dispose();
  });

  it('the ring breathes 0.55–0.9 at 0.5 Hz, and holds steady under reduced motion', () => {
    const s = new HangarStage();
    let lo = Infinity;
    let hi = -Infinity;
    for (let t = 0; t < 2; t += 0.01) {
      s.update(t, false);
      lo = Math.min(lo, s.ring.material.opacity);
      hi = Math.max(hi, s.ring.material.opacity);
    }
    expect(lo).toBeCloseTo(0.55, 2);
    expect(hi).toBeCloseTo(0.9, 2);
    s.update(0.5, false);
    const a = s.ring.material.opacity;
    s.update(2.5, false); // one period later
    expect(s.ring.material.opacity).toBeCloseTo(a, 6);
    for (const t of [0, 0.3, 0.9, 1.7]) {
      s.update(t, true);
      expect(s.ring.material.opacity).toBe(RING_STEADY);
    }
    s.dispose();
  });

  it('update() allocates nothing', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../HangarStage.ts', import.meta.url), 'utf8');
    const at = src.indexOf('  update(timeSec');
    const body = src.slice(at, src.indexOf('\n  }\n', at));
    expect(body).not.toMatch(/\bnew\s+[A-Z]/);
    expect(body).not.toMatch(/=>/);
  });
});

describe('ShipPreview with the hangar staging', () => {
  const loadout: Loadout = { chassisId: 'comet', parts: { engine: 0, booster: 0, stabilizer: 0, hull: 0, aero: 0 }, livery: { primary: 1, secondary: 2, glow: 3, decal: 0 } };
  const sceneOf = (p: ShipPreview) => (p as unknown as { scene: THREE.Scene }).scene;

  it('staged: the stage replaces the disc; unstaged (hangar off): today\'s disc and ring, unchanged', () => {
    const staged = new ShipPreview(new THREE.Texture(), { staged: true });
    expect(staged.stage).not.toBeNull();
    expect(sceneOf(staged).getObjectByName('hangar-wall')).toBeDefined();
    const plain = new ShipPreview(new THREE.Texture());
    expect(plain.stage).toBeNull();
    expect(sceneOf(plain).getObjectByName('hangar-wall')).toBeUndefined();
    // Today's set: two meshes (ring and disc) besides the ship; the staged set: four.
    expect(meshes(sceneOf(plain))).toHaveLength(2);
    expect(meshes(sceneOf(staged))).toHaveLength(4);
    staged.dispose();
    plain.dispose();
  });

  it('prewarm() builds the ship and compiles the scene once, through compileAsync', async () => {
    const p = new ShipPreview(new THREE.Texture(), { staged: true });
    const calls: [THREE.Object3D, THREE.Camera][] = [];
    const renderer = {
      compileAsync: (scene: THREE.Object3D, camera: THREE.Camera) => {
        calls.push([scene, camera]);
        return Promise.resolve(scene);
      },
      getRenderTarget: () => null,
      setRenderTarget: () => undefined,
    } as unknown as THREE.WebGLRenderer;
    await p.prewarm(renderer, loadout, await shipAssets());
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(sceneOf(p));
    expect(p.model).not.toBeNull();
    // The garage then shows the same loadout: no rebuild.
    const model = p.model;
    p.setLoadout(loadout, await shipAssets());
    expect(p.model).toBe(model);
    p.dispose();
  });

  it('prewarm() compiles only what the garage draws: hidden objects (the shields) are out of the scene for the call, then back in place', async () => {
    const p = new ShipPreview(new THREE.Texture(), { staged: true });
    const scene = sceneOf(p);
    let seenHidden = -1;
    let seenMeshes = 0;
    const renderer = {
      compileAsync: (s: THREE.Object3D) => {
        seenHidden = 0;
        s.traverse((o) => {
          if (!o.visible) seenHidden++;
          if ((o as THREE.Mesh).isMesh) seenMeshes++;
        });
        return Promise.resolve(s);
      },
      getRenderTarget: () => null,
      setRenderTarget: () => undefined,
    } as unknown as THREE.WebGLRenderer;
    p.setLoadout(loadout, await shipAssets());
    const tree = () => {
      const out: string[] = [];
      scene.traverse((o) => out.push(`${o.uuid}<${o.parent?.uuid ?? ''}@${o.parent ? o.parent.children.indexOf(o) : -1}:${o.visible}`));
      return out;
    };
    const before = tree();
    expect(before.some((t) => t.endsWith(':false'))).toBe(true); // the ship has hidden shields
    await p.prewarm(renderer, loadout, await shipAssets());
    expect(seenHidden).toBe(0);
    expect(seenMeshes).toBeGreaterThan(4);
    expect(tree()).toEqual(before);
    p.dispose();
  });
});
