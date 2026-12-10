/**
 * Rapier for the app build (IMPLEMENTATION §M0's optional task, built 2026-12-10). `vite.config.ts` aliases
 * `@dimforge/rapier3d-compat` to this module outside Vitest, so the game's code keeps importing the compat package
 * while the app gets the non-compat `@dimforge/rapier3d` of the same version. Its WASM ships as its own `.wasm` file,
 * compiled while it downloads, instead of 3 MB of base64 inside the JS.
 *
 * Unit tests and sims run in Node with the compat package as before (it initialises from its embedded bytes).
 * `init()` here matches the compat `init()`: nothing touches Rapier before it resolves, and repeat calls share the
 * first load.
 */
import * as RAPIER from '@dimforge/rapier3d';
import { loadRapierWasm } from 'virtual:rapier-wasm';

export * from '@dimforge/rapier3d';

let ready: Promise<void> | undefined;

export function init(): Promise<void> {
  ready ??= loadRapierWasm();
  return ready;
}

export default { ...RAPIER, init };
