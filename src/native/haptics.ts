/**
 * Native haptics in the iOS app (Capacitor): taps for the player's boost, wall and ship hits, landings,
 * gate hits and EMPs, a heavy thump for a KO. Does nothing in a browser. Fires at most one impact per 60 ms; a
 * wall hit taps by its tier, and a scrape along a rail ticks lightly every 120 ms (BF.3).
 */
import { Capacitor } from '@capacitor/core';
import type { ShipId } from '../core/contracts';
import type { GameBus } from '../core/events';
import { SCRAPE_TICK_MS, SCRAPE_TICK_SLIDE, wallTier, type WallTier } from '../core/wallTiers';

type Impact = 'light' | 'medium' | 'heavy';
type Fire = (style: Impact) => void;

let firePromise: Promise<Fire | null> | null = null;

/** Lazily load the plugin (only in the app, so the web bundle never pulls it in eagerly). */
function loadFire(): Promise<Fire | null> {
  firePromise ??= Capacitor.isNativePlatform()
    ? import('@capacitor/haptics').then(({ Haptics, ImpactStyle }) => {
        const map = { light: ImpactStyle.Light, medium: ImpactStyle.Medium, heavy: ImpactStyle.Heavy } as const;
        return (style: Impact) => void Haptics.impact({ style: map[style] }).catch(() => undefined);
      })
    : Promise.resolve(null);
  return firePromise;
}

export const MIN_GAP_MS = 60;

/** The wall tiers' taps (BF.3 decision 7). */
const WALL_HAPTIC: Readonly<Record<WallTier, Impact>> = { tap: 'light', knock: 'medium', slam: 'heavy' };

/** Settings → HAPTICS (save v8): off stops every impact (race events and touch-button ticks). */
let enabled = true;
export function setHapticsEnabled(on: boolean): void {
  enabled = on;
}

let uiLast = -Infinity;
let uiImpl: Fire | null = null;
/**
 * A light tick for a touch-button press (IMPLEMENTATION §M7b), in the iOS app only, under the same 60 ms gap rule.
 * `fire` and `now` are injectable for tests.
 */
export function tapUi(fire?: Fire, now: () => number = () => performance.now()): void {
  if (!enabled) return;
  const t = now();
  if (t - uiLast < MIN_GAP_MS) return;
  const f = fire ?? uiImpl;
  if (!f) {
    if (!fire) void loadFire().then((x) => (uiImpl = x));
    return;
  }
  uiLast = t;
  f('light');
}

/** Map one race's events for `playerId` to impacts; `fire` is injectable for tests. Returns an unsubscribe. */
export function bindHaptics(bus: GameBus, playerId: ShipId, fire?: Fire, now: () => number = () => performance.now()): () => void {
  let impl: Fire | null = fire ?? null;
  if (!fire) void loadFire().then((f) => (impl = f));
  let last = -Infinity;
  const tap = (style: Impact, force = false) => {
    const t = now();
    if (!enabled || !impl || (!force && t - last < MIN_GAP_MS)) return;
    last = t;
    impl(style);
  };
  // A wall impact taps by its tier; a slide over 40 m/s ticks lightly every 120 ms (BF.3 decision 7).
  let lastTick = -Infinity;
  const wall = (impact: number, slide: number) => {
    const tier = wallTier(impact);
    const t = now();
    if (tier) {
      lastTick = t;
      tap(WALL_HAPTIC[tier]);
    } else if (slide > SCRAPE_TICK_SLIDE && t - lastTick >= SCRAPE_TICK_MS) {
      lastTick = t;
      tap('light');
    }
  };
  const offs = [
    bus.on('ship:boost', ({ shipId }) => shipId === playerId && tap('medium')),
    bus.on('ship:railHit', ({ shipId, impact, slide }) => shipId === playerId && wall(impact, slide)),
    bus.on('ship:shipHit', ({ a, b, intensity }) => (a === playerId || b === playerId) && intensity > 0.2 && tap(intensity > 0.7 ? 'medium' : 'light')),
    bus.on('ship:land', ({ shipId, intensity }) => shipId === playerId && intensity > 0.3 && tap('light')),
    bus.on('hazard:gate', ({ shipId }) => shipId === playerId && tap('heavy')),
    bus.on('hazard:debris', ({ shipId }) => shipId === playerId && tap('heavy')),
    bus.on('hazard:mine', ({ shipId }) => shipId === playerId && tap('heavy', true)),
    bus.on('hazard:lightning', ({ shipId }) => shipId === playerId && tap('heavy', true)),
    bus.on('hazard:geyser', ({ shipId }) => shipId === playerId && tap('heavy', true)),
    bus.on('hazard:jet', ({ shipId }) => shipId === playerId && tap('heavy', true)),
    bus.on('ship:destroyed', ({ shipId }) => shipId === playerId && tap('heavy', true)),
    bus.on('item:emp', ({ from, target }) => (from === playerId || target === playerId) && tap('medium', true)),
    bus.on('item:shield', ({ shipId }) => shipId === playerId && tap('medium', true)),
    bus.on('item:use', ({ shipId }) => shipId === playerId && tap('light', true)),
    bus.on('item:warn', ({ target }) => target === playerId && tap('heavy', true)),
  ];
  return () => {
    for (const off of offs) off();
  };
}

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}
