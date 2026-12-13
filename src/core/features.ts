/**
 * 2.0 feature flags. `main` is the live site (every merged PR deploys), so unfinished 2.0 surfaces stay
 * off until their milestone is complete. Previews enable them with `?features=all` or a comma list,
 * e.g. `?features=expansion`. Flip a default to `true` in the PR that completes its milestone.
 *
 * The iOS app has no URL to carry `?features=`, so a build can turn flags on instead: set `VITE_FEATURES` (the same
 * comma list) when building, e.g. `VITE_FEATURES=expansion npm run ios:sync`. Netlify builds do not set it, so the
 * live site and the previews keep the defaults.
 */
export const FEATURE_NAMES = [
  'expansion', // 2.1 (IMPLEMENTATION §X): part variants and the Aero slot (X3), the new worlds (X4–X6)
] as const;

export type FeatureName = (typeof FEATURE_NAMES)[number];
export type FeatureSet = Readonly<Record<FeatureName, boolean>>;

/**
 * Defaults shipped on `main`. A flag turns on in the PR that completes its milestone. MachZero 2.0 (M8d) removed the
 * flags of the finished milestones (profiles, garage, worlds, tiers, touch, modes) with their dead branches, and M6d
 * removed `music`, and G3 step 5 removed `hangar` with the old garage; an old link that names one still loads, since
 * unknown names are ignored. MachZero 2.1 (IMPLEMENTATION §R21) turned `expansion` on and kept the flag as the switch
 * back: `?features=none` (or `false` here) shows 2.0's five worlds, one cup and four part slots.
 */
export const FEATURE_DEFAULTS: FeatureSet = {
  expansion: true,
};

const isFeature = (s: string): s is FeatureName => (FEATURE_NAMES as readonly string[]).includes(s);

/** Resolve flags from a URL query string (`?features=all` | `?features=a,b` | `?features=none`). */
export function resolveFeatures(search: string, defaults: FeatureSet = FEATURE_DEFAULTS): FeatureSet {
  const raw = new URLSearchParams(search).get('features');
  if (raw === null) return { ...defaults };
  const list = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.includes('none')) return Object.fromEntries(FEATURE_NAMES.map((n) => [n, false])) as FeatureSet;
  if (list.includes('all')) return Object.fromEntries(FEATURE_NAMES.map((n) => [n, true])) as FeatureSet;
  const out: Record<FeatureName, boolean> = { ...defaults };
  for (const name of list) if (isFeature(name)) out[name] = true;
  return out;
}

/** The defaults of a build made with `VITE_FEATURES=<list>` (`all`, or a comma list): those flags are on as well. */
export function buildDefaults(list: string | undefined, defaults: FeatureSet = FEATURE_DEFAULTS): FeatureSet {
  if (!list || list.trim() === '') return defaults;
  return resolveFeatures(`?features=${encodeURIComponent(list)}`, defaults);
}

/** Flags for this page load: the build's defaults, then the query string. */
export const FEATURES: FeatureSet = resolveFeatures(
  typeof location !== 'undefined' ? location.search : '',
  buildDefaults(import.meta.env?.VITE_FEATURES as string | undefined),
);

export function isEnabled(name: FeatureName): boolean {
  return FEATURES[name];
}
