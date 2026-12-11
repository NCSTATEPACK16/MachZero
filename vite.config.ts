import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vitest/config';

/**
 * Rapier's WASM as its own file (see src/physics/rapierWeb.ts). `@dimforge/rapier3d` imports
 * `./rapier_wasm3d_bg.wasm` as an ES module; this plugin serves that import as a module whose exports are bound
 * once `loadRapierWasm()` (from `virtual:rapier-wasm`) has fetched and instantiated the file, so nothing is fetched
 * or compiled before the first race asks for physics.
 */
function rapierWasm(): Plugin {
  const dir = dirname(createRequire(import.meta.url).resolve('@dimforge/rapier3d/rapier_wasm3d_bg.wasm'));
  const wasmPath = join(dir, 'rapier_wasm3d_bg.wasm');
  const gluePath = join(dir, 'rapier_wasm3d_bg.js');
  const virtualId = 'virtual:rapier-wasm';
  const exportsId = '\0rapier-wasm-exports';
  return {
    name: 'rapier-wasm',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === virtualId) return `\0${virtualId}`;
      if (source === exportsId) return exportsId;
      const from = importer?.replace(/\\/g, '/') ?? '';
      if (source.endsWith('rapier_wasm3d_bg.wasm') && from.includes('/@dimforge/rapier3d/')) return exportsId;
      return null;
    },
    load(id) {
      if (id === `\0${virtualId}`) return `export { __loadRapierWasm as loadRapierWasm } from ${JSON.stringify(exportsId)};`;
      if (id !== exportsId) return null;
      const names = WebAssembly.Module.exports(new WebAssembly.Module(readFileSync(wasmPath))).map((e) => e.name);
      const bad = names.filter((n) => !/^[A-Za-z_$][\w$]*$/.test(n) || n === '__loadRapierWasm');
      if (bad.length) throw new Error(`rapier-wasm: export names that cannot be bindings: ${bad.join(', ')}`);
      const list = names.join(', ');
      return [
        `import wasmUrl from ${JSON.stringify(`${wasmPath}?url`)};`,
        `import * as glue from ${JSON.stringify(gluePath)};`,
        `export let ${list};`,
        'export async function __loadRapierWasm() {',
        "  const imports = { './rapier_wasm3d_bg.js': glue };",
        '  const res = await fetch(wasmUrl);',
        "  if (!res.ok) throw new Error('Rapier WASM: HTTP ' + res.status);",
        // Streaming compile needs the right MIME type; a server (or WebView) without it gets the plain path.
        "  const streams = typeof WebAssembly.instantiateStreaming === 'function' && (res.headers.get('content-type') || '').startsWith('application/wasm');",
        '  const { instance } = streams ? await WebAssembly.instantiateStreaming(res, imports) : await WebAssembly.instantiate(await res.arrayBuffer(), imports);',
        `  ({ ${list} } = instance.exports);`,
        '}',
      ].join('\n');
    },
  };
}

// Vitest runs in Node with the compat package (its WASM embedded); the app build and the dev server get the split.
const web = !process.env.VITEST;

export default defineConfig({
  server: { port: 5173, open: false },
  plugins: web ? [rapierWasm()] : [],
  resolve: web ? { alias: [{ find: /^@dimforge\/rapier3d-compat$/, replacement: fileURLToPath(new URL('./src/physics/rapierWeb.ts', import.meta.url)) }] } : {},
  optimizeDeps: { exclude: ['@dimforge/rapier3d'] },
  build: {
    target: 'es2022',
    // Rapier's chunk and its .wasm are budgeted on their own in scripts/check-size.mjs.
    chunkSizeWarningLimit: 5000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'rapier', test: /@dimforge[\\/]rapier3d|rapier-wasm|rapierWeb/ },
            { name: 'three', test: /node_modules[\\/]three[\\/]/ },
          ],
        },
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    exclude: ['e2e/**', 'node_modules/**'],
    // Hard ceiling: no test may run longer than 2 minutes (the whole-race sims take ~20 s on CI).
    testTimeout: 120_000,
  },
});
