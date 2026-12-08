/**
 * Garage stat bars: five kid-readable numbers from ShipStats, each normalised over every class and part
 * combination, so a bar's length means the same thing on every ship. Pure (no Preact) for tests.
 */
import type { Loadout, PartSlot, PartTier, PartVariant, ShipClass, ShipStats } from '../core/contracts';
import { AERO_EFFECTS, PART_SLOTS, PART_TIERS, STOCK_VARIANTS, VARIANT_SLOTS, partEffects, variantOf } from '../content/parts';
import { CHASSIS } from '../content/ships';
import { resolveStats } from '../physics/ShipStatsResolver';

export type StatKey = 'speed' | 'accel' | 'boost' | 'handling' | 'armor';

interface Metric {
  key: StatKey;
  label: string;
  of(s: ShipStats): number;
}

export const METRICS: readonly Metric[] = [
  { key: 'speed', label: 'SPEED', of: (s) => s.topSpeed },
  { key: 'accel', label: 'ACCEL', of: (s) => s.thrustAccel },
  // Boost value: speed × duration per unit of energy.
  { key: 'boost', label: 'BOOST', of: (s) => (s.boostTopSpeed * s.boostTime) / s.boostCost },
  { key: 'handling', label: 'HANDLING', of: (s) => s.steerRate * s.lateralGrip },
  // Effective energy: how much punishment the ship soaks.
  { key: 'armor', label: 'ARMOR', of: (s) => s.energyMax / s.damageTakenScale },
];

/** Shortest bar (so a minimum still shows). */
const FLOOR = 0.12;

type StatLoadout = Pick<Loadout, 'chassisId' | 'parts' | 'variants'>;

/** One chassis per class × every tier in every slot × every A/B choice (about 49,000 loadouts, resolved once). */
function everyLoadout(): StatLoadout[] {
  const byClass = new Map<ShipClass, string>();
  for (const c of CHASSIS) if (!byClass.has(c.cls)) byClass.set(c.cls, c.id);
  const out: StatLoadout[] = [];
  for (const chassisId of byClass.values()) {
    for (let code = 0; code < 4 ** PART_SLOTS.length; code++) {
      const parts = {} as Record<PartSlot, PartTier>;
      PART_SLOTS.forEach((slot, i) => (parts[slot] = PART_TIERS[Math.floor(code / 4 ** i) % 4]));
      for (let vc = 0; vc < 2 ** VARIANT_SLOTS.length; vc++) {
        const variants: Partial<Record<PartSlot, PartVariant>> = {};
        VARIANT_SLOTS.forEach((slot, i) => (variants[slot] = (vc >> i) & 1 ? 'b' : 'a'));
        out.push({ chassisId, parts, variants });
      }
    }
  }
  return out;
}

let ranges: Map<StatKey, [number, number]> | null = null;
function rangeOf(key: StatKey): [number, number] {
  if (!ranges) {
    ranges = new Map(METRICS.map((m) => [m.key, [Infinity, -Infinity] as [number, number]]));
    for (const l of everyLoadout()) {
      const s = resolveStats(l);
      for (const m of METRICS) {
        const r = ranges.get(m.key)!;
        const v = m.of(s);
        r[0] = Math.min(r[0], v);
        r[1] = Math.max(r[1], v);
      }
    }
  }
  return ranges.get(key)!;
}

export interface StatBar {
  key: StatKey;
  label: string;
  /** FLOOR..1 */
  value: number;
}

export function statBars(loadout: StatLoadout): StatBar[] {
  const s = resolveStats(loadout);
  return METRICS.map((m) => {
    const [lo, hi] = rangeOf(m.key);
    const t = hi > lo ? (m.of(s) - lo) / (hi - lo) : 1;
    return { key: m.key, label: m.label, value: FLOOR + (1 - FLOOR) * Math.min(1, Math.max(0, t)) };
  });
}

/** Zoom steps per unit of log pinch ratio: spreading two fingers to twice their distance zooms in by PINCH_ZOOM·ln 2. */
export const PINCH_ZOOM = 1.5;

/**
 * Garage turntable pinch (IMPLEMENTATION §M7c): the zoom (log steps, + = closer, as the mouse wheel's) for two fingers
 * moving from `prevDist` to `dist` apart (CSS points). 0 for a degenerate distance.
 */
export function pinchZoom(prevDist: number, dist: number): number {
  if (!(prevDist > 1) || !(dist > 1)) return 0;
  return Math.log(dist / prevDist) * PINCH_ZOOM;
}

// ---- Part words (shared by the old garage and the Hangar Bay garage; moved here from Garage.tsx in §G step 3) ----

export const fmt = (n: number) => n.toLocaleString('en-US');

const pct = (scale: number) => Math.round(Math.abs(scale - 1) * 100);

/** What a part adds, in words a kid can scan. */
export function effectText(slot: PartSlot, t: PartTier, variant: PartVariant = 'a'): string {
  if (t === 0) return 'Factory fit';
  const fx = partEffects(variantOf(slot, t, variant));
  switch (slot) {
    case 'engine':
      return `+${fx.engine.topSpeed[t]} speed · +${fx.engine.thrustAccel[t]} accel`;
    case 'booster':
      return `+${fx.booster.boostTopSpeed[t]} boost speed · ${fx.booster.boostTime[t]} s boosts`;
    case 'stabilizer':
      return `+${pct(fx.stabilizer.steerScale[t])}% steering · ${fx.stabilizer.lateralGrip[t] > 0 ? `+${fx.stabilizer.lateralGrip[t]} grip` : 'stock grip'}`;
    case 'hull':
      return `+${fx.hull.energyMax[t]} energy · −${pct(fx.hull.damageScale[t])}% damage${fx.hull.ramMass[t] > 1 ? ` · +${pct(fx.hull.ramMass[t])}% shove` : ''}`;
    case 'aero':
      return `+${pct(AERO_EFFECTS.draftScale[t])}% slipstream · −${pct(AERO_EFFECTS.pushScale[t])}% wind push · +${pct(AERO_EFFECTS.airSteerScale[t])}% air steering`;
  }
}

export function withPart(l: Loadout, slot: PartSlot, tier: PartTier, variant: PartVariant = 'a'): Loadout {
  return { ...l, parts: { ...l.parts, [slot]: tier }, variants: { ...STOCK_VARIANTS, ...l.variants, [slot]: variantOf(slot, tier, variant) } };
}
