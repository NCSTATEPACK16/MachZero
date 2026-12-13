/**
 * The wall impact tiers (IMPLEMENTATION §BF.3 decision 2), by `ship:railHit`'s `impact` (closing speed, m/s). Set from
 * the step-0 audit (`scripts/wall-audit.mjs`, 160 headless races, 3,715 impacts): taps 58% of impacts, knocks 38%,
 * slams 3.9%. Sound, haptics and rumble read the same tiers.
 */
export type WallTier = 'tap' | 'knock' | 'slam';

/** A knock from this closing speed (m/s); a tap below it. */
export const WALL_KNOCK_MIN = 10;
/** A slam from this closing speed (m/s). */
export const WALL_SLAM_MIN = 54;

/** The tier of an impact, or null for a slide (no impact). */
export function wallTier(impact: number): WallTier | null {
  if (!(impact > 0)) return null;
  return impact >= WALL_SLAM_MIN ? 'slam' : impact >= WALL_KNOCK_MIN ? 'knock' : 'tap';
}

/** The tiers' order (a higher rank overrides the 0.08 s spacing). */
export const WALL_TIER_RANK: Readonly<Record<WallTier, number>> = { tap: 1, knock: 2, slam: 3 };

/** While the slide is over this (m/s), haptics and rumble tick lightly (decision 7, Q9)... */
export const SCRAPE_TICK_SLIDE = 40;
/** ...every this many ms. */
export const SCRAPE_TICK_MS = 120;
