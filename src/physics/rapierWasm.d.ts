/** Served by the `rapier-wasm` plugin in `vite.config.ts` (app build and dev server only; see `rapierWeb.ts`). */
declare module 'virtual:rapier-wasm' {
  /** Fetches Rapier's `.wasm`, compiles it as it streams in, and binds its exports for `@dimforge/rapier3d`. */
  export function loadRapierWasm(): Promise<void>;
}
