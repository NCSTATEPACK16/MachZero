/** The ship GLBs loaded in Node (tests only): every chassis and the parts, no trim textures. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { ShipAssets } from '../../assets/AssetLoader';
import { CHASSIS } from '../../content/ships';

const root = resolve(import.meta.dirname, '../../..');

async function loadGlb(path: string): Promise<GLTF> {
  const buf = readFileSync(resolve(root, 'public/game', path));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return loader.parseAsync(ab, '');
}

let assetsP: Promise<ShipAssets> | null = null;
export function shipAssets(): Promise<ShipAssets> {
  assetsP ??= (async () => {
    await MeshoptDecoder.ready;
    const parts = await loadGlb('parts/parts.glb');
    const ships = new Map<string, GLTF>();
    for (const c of CHASSIS) ships.set(c.id, await loadGlb(`ships/${c.id}.glb`));
    return { parts, ships, trim: null };
  })();
  return assetsP;
}
