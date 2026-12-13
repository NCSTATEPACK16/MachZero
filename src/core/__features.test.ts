import { describe, expect, it } from 'vitest';
import { FEATURE_DEFAULTS, FEATURE_NAMES, buildDefaults, resolveFeatures } from './features';

describe('feature flags', () => {
  it('one flag, `expansion`, on since 2.1 (M8d removed the finished ones, M6d `music`, G3 step 5 `hangar`)', () => {
    expect([...FEATURE_NAMES]).toEqual(['expansion']);
    expect(resolveFeatures('')).toEqual(FEATURE_DEFAULTS);
    expect(FEATURE_DEFAULTS).toEqual({ expansion: true });
    // The switch back to 2.0's content (R21 kept the flag for it).
    expect(resolveFeatures('?features=none')).toEqual({ expansion: false });
  });
  it('a G preview link or iOS build command naming `hangar` still loads: the name is ignored (the Hangar Bay is the garage)', () => {
    expect(resolveFeatures('?features=hangar')).toEqual(FEATURE_DEFAULTS);
    expect(resolveFeatures('?features=hangar,expansion')).toEqual({ expansion: true });
    expect(buildDefaults('hangar,expansion')).toEqual({ expansion: true });
    expect(buildDefaults('hangar')).toEqual(FEATURE_DEFAULTS);
  });
  it('enables all, a list, or none from the query string', () => {
    const all = resolveFeatures('?features=all');
    for (const n of FEATURE_NAMES) expect(all[n]).toBe(true);
    const some = resolveFeatures('?features=expansion, bogus');
    expect(some).toEqual({ expansion: true });
    const none = resolveFeatures('?features=none', { ...FEATURE_DEFAULTS, expansion: true });
    expect(none.expansion).toBe(false);
  });
  it('an old link naming a removed flag still loads: the name is ignored', () => {
    expect(resolveFeatures('?features=modes,garage,touch')).toEqual(FEATURE_DEFAULTS);
    // M6d: a preview or build command from M6 (`music`, `music,expansion`) still loads, with the music always on.
    expect(resolveFeatures('?features=music')).toEqual(FEATURE_DEFAULTS);
    expect(resolveFeatures('?features=music,expansion')).toEqual({ expansion: true });
    expect(buildDefaults('music,expansion')).toEqual({ expansion: true });
    expect(resolveFeatures('?features=modes,expansion')).toEqual({ expansion: true });
    expect(Object.keys(resolveFeatures('?features=modes'))).toEqual([...FEATURE_NAMES]);
  });
  it('a build made with VITE_FEATURES turns those flags on as defaults (the iOS app has no query string)', () => {
    expect(buildDefaults(undefined)).toEqual(FEATURE_DEFAULTS);
    expect(buildDefaults('')).toEqual(FEATURE_DEFAULTS);
    const ios = buildDefaults('expansion');
    expect(ios.expansion).toBe(true);
    // An old build command that names `modes` still works: `modes` is ignored, `expansion` is on.
    expect(buildDefaults('modes,expansion, bogus')).toEqual({ expansion: true });
    for (const n of FEATURE_NAMES) expect(buildDefaults('all')[n]).toBe(true);
    // The query string still wins over the build: ?features=none turns everything off.
    expect(resolveFeatures('?features=none', ios).expansion).toBe(false);
  });
});
