import { describe, expect, it } from 'vitest';
import { FEATURE_DEFAULTS, FEATURE_NAMES, buildDefaults, resolveFeatures } from './features';

describe('feature flags', () => {
  it('two flags, `expansion` and `hangar` (§G), both off (M8d removed the finished ones, M6d removed `music`)', () => {
    expect([...FEATURE_NAMES]).toEqual(['expansion', 'hangar']);
    expect(resolveFeatures('')).toEqual(FEATURE_DEFAULTS);
    expect(FEATURE_DEFAULTS).toEqual({ expansion: false, hangar: false });
  });
  it('`hangar` turns on alone or with `expansion` (the G previews and the iOS build)', () => {
    expect(resolveFeatures('?features=hangar')).toEqual({ expansion: false, hangar: true });
    expect(resolveFeatures('?features=hangar,expansion')).toEqual({ expansion: true, hangar: true });
    expect(buildDefaults('hangar,expansion')).toEqual({ expansion: true, hangar: true });
  });
  it('enables all, a list, or none from the query string', () => {
    const all = resolveFeatures('?features=all');
    for (const n of FEATURE_NAMES) expect(all[n]).toBe(true);
    const some = resolveFeatures('?features=expansion, bogus');
    expect(some).toEqual({ expansion: true, hangar: false });
    const none = resolveFeatures('?features=none', { ...FEATURE_DEFAULTS, expansion: true });
    expect(none.expansion).toBe(false);
  });
  it('an old link naming a removed flag still loads: the name is ignored', () => {
    expect(resolveFeatures('?features=modes,garage,touch')).toEqual(FEATURE_DEFAULTS);
    // M6d: a preview or build command from M6 (`music`, `music,expansion`) still loads, with the music always on.
    expect(resolveFeatures('?features=music')).toEqual(FEATURE_DEFAULTS);
    expect(resolveFeatures('?features=music,expansion')).toEqual({ expansion: true, hangar: false });
    expect(buildDefaults('music,expansion')).toEqual({ expansion: true, hangar: false });
    expect(resolveFeatures('?features=modes,expansion')).toEqual({ expansion: true, hangar: false });
    expect(Object.keys(resolveFeatures('?features=modes'))).toEqual([...FEATURE_NAMES]);
  });
  it('a build made with VITE_FEATURES turns those flags on as defaults (the iOS app has no query string)', () => {
    expect(buildDefaults(undefined)).toEqual(FEATURE_DEFAULTS);
    expect(buildDefaults('')).toEqual(FEATURE_DEFAULTS);
    const ios = buildDefaults('expansion');
    expect(ios.expansion).toBe(true);
    // An old build command that names `modes` still works: `modes` is ignored, `expansion` is on.
    expect(buildDefaults('modes,expansion, bogus')).toEqual({ expansion: true, hangar: false });
    for (const n of FEATURE_NAMES) expect(buildDefaults('all')[n]).toBe(true);
    // The query string still wins over the build: ?features=none turns everything off.
    expect(resolveFeatures('?features=none', ios).expansion).toBe(false);
  });
});
