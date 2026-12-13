/** Enforces scripts/check-assets.mjs in `npm test` (and so in CI, which never runs Blender). */
import { describe, expect, it } from 'vitest';

interface CheckResult {
  problems: string[];
  report: Record<string, number>; // (hull sizes are arrays)
}
type Checker = { checkAssets(root?: string): Promise<CheckResult> };

// Loaded by path so the (Node-only) script stays outside the browser tsconfig.
const load = (): Promise<Checker> => import(/* @vite-ignore */ `${'../../../scripts/check-assets.mjs'}`) as Promise<Checker>;

describe('game assets (public/game)', () => {
  it('ships, parts and world props meet names, sockets, materials, orientation and budgets', async () => {
    const { problems, report } = await (await load()).checkAssets();
    expect(problems).toEqual([]);
    // 6 ships × (2 LODs + a hull size) + the trim and ship-asset totals + 32 parts (16 A, 12 B, 4 Aero) + Neon Bay's 8 (with the X2 airship), Sunset Mesa's 10
    // (with the X7 dust devil), Cryo Station's 8, Jade Ruins' 8 and Orbital Ring's 6 (with the X7 shuttle) props, + the §S near-track props (2, 2, 2, 1, 2),
    // + Tempest Spire's 4 (§X4: two deco towers, the lightning rod and the searchlight platform)
    // + Cinder Forge's 4 (§X5: the smelter tower, the crucible gantry, the lava rock spire and the rim cliff)
    // + Abyss Line's 5 (§X6: the glass dome, the glass tower, the vent tower, the kelp bed and the fish school).
    expect(Object.keys(report).length).toBe(6 * 3 + 2 + 32 + (8 + 2) + (10 + 2) + (8 + 2) + (8 + 1) + (6 + 2) + 4 + 4 + 5);
    // §V.4 budgets: the trim sheet ≤ 400 KB and every ship asset together ≤ 2 MB.
    expect(report.trimKB).toBeLessThanOrEqual(400);
    expect(report.shipAssetsKB).toBeLessThanOrEqual(2048);
  });

  it('the checker reports missing assets', async () => {
    const { problems } = await (await load()).checkAssets('/nonexistent-machzero-root');
    expect(problems.some((p) => p.includes('ships/comet.glb'))).toBe(true);
    expect(problems.some((p) => p.includes('parts.glb'))).toBe(true);
    expect(problems.some((p) => p.includes('worlds/sunset-mesa/props.glb'))).toBe(true);
  });
});
