/**
 * Rapier's WASM as its own file (src/physics/rapierWeb.ts, the `rapier-wasm` plugin in vite.config.ts). The app
 * ships `@dimforge/rapier3d`; the unit tests and sims run `@dimforge/rapier3d-compat`. These hold the two to the
 * same physics, and the plugin's way of instantiating the file to what the bindings expect.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import RAPIER from '@dimforge/rapier3d-compat';

const require = createRequire(import.meta.url);
const webDir = dirname(require.resolve('@dimforge/rapier3d/rapier_wasm3d_bg.wasm'));
const compatDir = join(process.cwd(), 'node_modules', '@dimforge', 'rapier3d-compat');
const json = (p: string) => JSON.parse(readFileSync(p, 'utf8')) as { version: string; dependencies: Record<string, string> };

describe('Rapier split: the app and the tests run the same physics', () => {
  it('pins both packages to the same range and installs the same version', () => {
    const deps = json(join(process.cwd(), 'package.json')).dependencies;
    expect(deps['@dimforge/rapier3d']).toBe(deps['@dimforge/rapier3d-compat']);
    expect(json(join(webDir, 'package.json')).version).toBe(json(join(compatDir, 'package.json')).version);
  });

  it('ships a WASM byte-identical to the one the tests run', () => {
    const web = readFileSync(join(webDir, 'rapier_wasm3d_bg.wasm'));
    const compat = readFileSync(join(compatDir, 'dist', 'rapier_wasm3d_bg.wasm'));
    expect(web.length).toBeGreaterThan(1_000_000);
    expect(web.equals(compat)).toBe(true);
  });

  it("instantiates as the plugin does: the bindings' module as the only import, its exports bound for the bindings", async () => {
    const bytes = readFileSync(join(webDir, 'rapier_wasm3d_bg.wasm'));
    const mod = new WebAssembly.Module(bytes);
    expect([...new Set(WebAssembly.Module.imports(mod).map((i) => i.module))]).toEqual(['./rapier_wasm3d_bg.js']);
    // Every export must be usable as an ES binding name (the plugin declares `export let <name>` for each).
    for (const e of WebAssembly.Module.exports(mod)) expect(e.name).toMatch(/^[A-Za-z_$][\w$]*$/);

    const glue = (await import(join(webDir, 'rapier_wasm3d_bg.js'))) as { __wbg_set_wasm(w: unknown): void; version(): string };
    const { instance } = await WebAssembly.instantiate(bytes, { './rapier_wasm3d_bg.js': glue as unknown as WebAssembly.ModuleImports });
    glue.__wbg_set_wasm(instance.exports);
    await RAPIER.init();
    expect(glue.version()).toBe(RAPIER.version());
  });
});
