import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { describe, expect, it } from 'vitest';
import type { Loadout } from '../../core/contracts';
import type { ShipAssets } from '../../assets/AssetLoader';
import { CHASSIS } from '../../content/ships';
import { assembleShip, mergeByMaterial } from '../ShipAssembly';

const root = resolve(import.meta.dirname, '../../..');

async function loadGlb(path: string): Promise<GLTF> {
  const buf = readFileSync(resolve(root, 'public/game', path));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return loader.parseAsync(ab, '');
}

let assetsP: Promise<ShipAssets> | null = null;
function assets(): Promise<ShipAssets> {
  assetsP ??= (async () => {
    await MeshoptDecoder.ready;
    const parts = await loadGlb('parts/parts.glb');
    const ships = new Map<string, GLTF>();
    for (const c of CHASSIS) ships.set(c.id, await loadGlb(`ships/${c.id}.glb`));
    return { parts, ships, trim: null };
  })();
  return assetsP;
}

function stats(obj: THREE.Object3D) {
  obj.updateWorldMatrix(true, true);
  let meshes = 0;
  let tris = 0;
  const box = new THREE.Box3();
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    meshes++;
    const g = m.geometry;
    tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
    box.expandByObject(m, true);
  });
  return { meshes, tris, box };
}

const loadout = (chassisId: string, t: 0 | 1 | 2 | 3): Loadout => ({
  chassisId,
  parts: { engine: t, booster: t, stabilizer: t, hull: t, aero: t },
  livery: { primary: 0x2266ff, secondary: 0xffffff, glow: 0x22ffff, decal: 0 },
});

describe('ShipAssembly merge (§V.7 step 1: rivals bake their parts into the chassis)', () => {
  it('mergeByMaterial dequantises, transforms and flips mirrored winding', () => {
    const mat = new THREE.MeshBasicMaterial();
    const geo = new THREE.BufferGeometry();
    // a normalised Int16 position attribute, like meshopt quantisation leaves
    geo.setAttribute('position', new THREE.BufferAttribute(new Int16Array([0, 0, 0, 32767, 0, 0, 0, 32767, 0]), 3, true));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    geo.setIndex([0, 1, 2]);
    const a = new THREE.Mesh(geo, mat);
    const b = new THREE.Mesh(geo, mat);
    const mirror = new THREE.Matrix4().makeScale(-2, 2, 2);
    const out = mergeByMaterial([
      { mesh: a, matrix: new THREE.Matrix4(), part: false },
      { mesh: b, matrix: mirror, part: true },
    ]);
    const g = out.get(mat)!;
    expect(g.attributes.position.count).toBe(6);
    expect(g.attributes.position.getX(4)).toBeCloseTo(-2, 3);
    expect(Array.from(g.index!.array)).toEqual([0, 1, 2, 3, 5, 4]);
    // part vertices carry body coordinates outside every decal mask
    expect(g.attributes.color.getX(3)).toBe(0);
    expect(g.attributes.color.getZ(3)).toBeCloseTo(0.51);
    expect(g.attributes.color.getW(3)).toBe(1);
  });

  it.each(CHASSIS.map((c) => c.id))('%s: the merged rival has ≤ 6 meshes and the same triangles and bounds', async (id) => {
    const a = await assets();
    for (const t of [0, 3] as const) {
      for (const lod of [0, 1] as const) {
        const plain = assembleShip(a, loadout(id, t), lod)!;
        const merged = assembleShip(a, loadout(id, t), lod, { merge: true })!;
        const s0 = stats(plain.root);
        const s1 = stats(merged.root);
        expect(s1.meshes).toBeLessThanOrEqual(6);
        expect(s1.tris).toBe(s0.tris);
        expect(s1.box.min.distanceTo(s0.box.min)).toBeLessThan(1e-3);
        expect(s1.box.max.distanceTo(s0.box.max)).toBeLessThan(1e-3);
        plain.dispose();
        merged.dispose();
      }
    }
  });
});

describe('ShipAssembly parts and anchors (IMPLEMENTATION §G G1 step 5: the callouts point at the parts)', () => {
  const SLOTS = ['engine', 'booster', 'stabilizer', 'hull', 'aero'] as const;
  const withFit = (id: string, t: 0 | 1 | 2 | 3, v: 'a' | 'b'): Loadout => ({
    ...loadout(id, t),
    variants: { engine: v, booster: v, stabilizer: v, hull: v, aero: 'a' },
  });

  it.each(CHASSIS.map((c) => c.id))('%s: every tier and variant has an anchor per slot on the ship; two mirrored boosters', async (id) => {
    const a = await assets();
    for (const t of [0, 1, 2, 3] as const) {
      for (const v of t === 0 ? (['a'] as const) : (['a', 'b'] as const)) {
        const ship = assembleShip(a, withFit(id, t, v), 0)!;
        const hull = stats(ship.root).box.expandByScalar(1);
        for (const slot of SLOTS) {
          const anchors = ship.anchors[slot];
          expect(anchors.length, `${id} ${slot} t${t}${v}`).toBe(slot === 'booster' ? 2 : 1);
          expect(ship.parts[slot].length).toBe(anchors.length);
          for (const p of anchors) expect(hull.containsPoint(p), `${id} ${slot} t${t}${v} ${p.toArray()}`).toBe(true);
        }
        const [r, l] = ship.anchors.booster;
        expect(l.x).toBeCloseTo(-r.x, 1);
        expect(l.z).toBeCloseTo(r.z, 1);
        // The engine sits behind the aero part (ships face −Z).
        expect(ship.anchors.engine[0].z).toBeGreaterThan(ship.anchors.aero[0].z);
        ship.dispose();
      }
    }
  });

  it('a merged rival has neither (it never needs them)', async () => {
    const ship = assembleShip(await assets(), loadout('comet', 3), 1, { merge: true })!;
    for (const slot of SLOTS) {
      expect(ship.parts[slot]).toEqual([]);
      expect(ship.anchors[slot]).toEqual([]);
    }
    ship.dispose();
  });
});

// ---- G3 step 2: the accent lines in the decal hook (IMPLEMENTATION §G decision 16) ----

/** The chassis primary (the decal material): the one material keyed 'mz-livery-decal'. */
function decalMaterial(root: THREE.Object3D): THREE.MeshPhysicalMaterial {
  const found = new Set<THREE.MeshPhysicalMaterial>();
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    for (const mat of m ? (Array.isArray(m) ? m : [m]) : []) if (mat.customProgramCacheKey() === 'mz-livery-decal') found.add(mat as THREE.MeshPhysicalMaterial);
  });
  expect(found.size).toBe(1);
  return [...found][0];
}

/** Run a material's onBeforeCompile on three's own physical shader source, as the renderer would. */
function compiled(mat: THREE.Material): { uniforms: Record<string, THREE.IUniform>; fragmentShader: string } {
  const shader = {
    uniforms: {} as Record<string, THREE.IUniform>,
    vertexShader: THREE.ShaderLib.physical.vertexShader,
    fragmentShader: THREE.ShaderLib.physical.fragmentShader,
  };
  mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
}

describe('ShipAssembly accent lines (IMPLEMENTATION §G G3 step 2)', () => {
  it('the decal material gains uAccent and uAccentColor and adds the mask to the emissive; its program key is unchanged at every level', async () => {
    const ship = assembleShip(await assets(), loadout('comet', 2), 0)!;
    const mat = decalMaterial(ship.root);
    const s = compiled(mat);
    expect(s.uniforms.uAccent.value).toBe(0); // off until set
    expect((s.uniforms.uAccentColor.value as THREE.Color).getHex()).toBe(0x22ffff); // the livery glow
    expect(s.fragmentShader).toContain('float mzAccent(vec3 b)');
    expect(s.fragmentShader).toMatch(/totalEmissiveRadiance \+= uAccentColor \* [\d.]+ \* mzAccent\(vBody\);/);
    expect(s.fragmentShader).toContain('float mzDecal(vec3 b)'); // the decal stays
    for (const level of [0, 1, 2, 3] as const) {
      ship.setAccent(level);
      expect(s.uniforms.uAccent.value).toBe(level);
      expect(mat.customProgramCacheKey()).toBe('mz-livery-decal');
    }
  });

  it('setLivery moves the accent colour with the glow', async () => {
    const ship = assembleShip(await assets(), loadout('dart', 1), 0)!;
    const s = compiled(decalMaterial(ship.root));
    ship.setAccent(2);
    ship.setLivery({ primary: 0x111111, secondary: 0x222222, glow: 0xff2bd6, decal: 1 });
    expect((s.uniforms.uAccentColor.value as THREE.Color).getHex()).toBe(0xff2bd6);
    expect(s.uniforms.uAccent.value).toBe(2);
  });

  it('a merged rival keeps its accent uniform (its parts carry NO_DECAL_BODY, which every mask leaves dark)', async () => {
    for (const lite of [false, true]) {
      const ship = assembleShip(await assets(), loadout('titan', 3), 1, { merge: true, lite })!;
      const s = compiled(decalMaterial(ship.root));
      ship.setAccent(3);
      expect(s.uniforms.uAccent.value).toBe(3);
    }
  });

  it('parts keep their own primary: no accent there', async () => {
    const ship = assembleShip(await assets(), loadout('arrow', 3), 0)!;
    const keys = new Set<string>();
    for (const part of Object.values(ship.parts).flat())
      part.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        for (const mat of m ? (Array.isArray(m) ? m : [m]) : []) keys.add(mat.customProgramCacheKey());
      });
    expect(keys.has('mz-livery-decal')).toBe(false);
  });
});
