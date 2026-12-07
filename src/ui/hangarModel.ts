/**
 * The Hangar Bay garage's view model (SPEC §13, IMPLEMENTATION §G): the callout chips, the upgrade path, the one action
 * button, the performance deltas and the ship switcher. Pure (no Preact, no DOM) for tests. Prices, ownership and
 * fitting stay in content/economy; this only reads them.
 */
import type { Loadout, PartSlot, PartTier, PartVariant } from '../core/contracts';
import { owns, partPrice, type Garage } from '../content/economy';
import { PART_SLOTS, PART_TIERS, TIER_NAMES, hasVariants, partName, variantOf } from '../content/parts';
import { CHASSIS, CLASS_LABEL } from '../content/ships';
import { effectText, fmt, statBars, type StatKey } from './garageModel';

/** A pip: filled by variant A or B, or empty. */
export type Pip = 'a' | 'b' | '';

export interface Chip {
  slot: PartSlot;
  /** ENGINE */
  label: string;
  /** MK III SPRINT */
  part: string;
  tier: PartTier;
  variant: PartVariant;
  /** Four pips: filled up to the tier (Stock fills one). */
  pips: Pip[];
}

/** The slots on show: Aero belongs to the 2.1 expansion. */
export function hangarSlots(expansion: boolean): readonly PartSlot[] {
  return expansion ? PART_SLOTS : PART_SLOTS.filter((s) => s !== 'aero');
}

/** The name a card or chip shows ("MK III SPRINT"; without the expansion only A parts exist, named as today). */
function shownName(slot: PartSlot, tier: PartTier, variant: PartVariant, expansion: boolean): string {
  return partName(slot, tier, expansion ? variant : 'a').toUpperCase();
}

/** The chips for the loadout on show (the previewed one while a part is previewed). */
export function chipsFor(loadout: Pick<Loadout, 'parts' | 'variants'>, expansion: boolean): Chip[] {
  return hangarSlots(expansion).map((slot) => {
    const tier = loadout.parts[slot] ?? 0;
    const variant = expansion ? variantOf(slot, tier, loadout.variants?.[slot]) : 'a';
    return {
      slot,
      label: slot.toUpperCase(),
      part: shownName(slot, tier, variant, expansion),
      tier,
      variant,
      pips: [0, 1, 2, 3].map((i): Pip => (i <= tier ? variant : '')),
    };
  });
}

export type CardState = 'fitted' | 'owned' | 'buy' | 'short';

export interface Card {
  tier: PartTier;
  variant: PartVariant;
  /** The part key ('0', '1a', '3b'). */
  key: string;
  name: string;
  /** What it adds, in words a kid can scan. */
  effect: string;
  state: CardState;
  price: number;
  /** Credits still needed (state 'short'), else 0. */
  need: number;
}

export interface Column {
  tier: PartTier;
  /** STOCK, MK II, MK III, PROTOTYPE */
  label: string;
  /** FREE, 600, 1,500, 3,200 */
  price: string;
  cards: Card[];
}

/** The fitted tier and variant of a slot. */
function fittedOf(g: Garage, slot: PartSlot): { tier: PartTier; variant: PartVariant } {
  const tier = g.loadout.parts[slot] ?? 0;
  return { tier, variant: variantOf(slot, tier, g.loadout.variants?.[slot]) };
}

/** The selected slot's tiers left to right; from Mk II up each forks into its A and B parts (with the expansion). */
export function upgradePath(g: Garage, slot: PartSlot, expansion: boolean): Column[] {
  const fitted = fittedOf(g, slot);
  return PART_TIERS.map((tier) => {
    const variants: PartVariant[] = expansion && hasVariants(slot, tier) ? ['a', 'b'] : ['a'];
    const price = partPrice(tier);
    return {
      tier,
      label: TIER_NAMES[tier].toUpperCase(),
      price: tier === 0 ? 'FREE' : fmt(price),
      cards: variants.map((variant): Card => {
        const have = owns(g, slot, tier, variant);
        const on = fitted.tier === tier && fitted.variant === variant;
        const state: CardState = on ? 'fitted' : have ? 'owned' : g.credits >= price ? 'buy' : 'short';
        return {
          tier,
          variant,
          key: tier === 0 ? '0' : `${tier}${variant}`,
          name: shownName(slot, tier, variant, expansion),
          effect: effectText(slot, tier, variant),
          state,
          price,
          need: state === 'short' ? price - g.credits : 0,
        };
      }),
    };
  });
}

export type Action =
  | { kind: 'none'; label: string }
  | { kind: 'fit'; label: string }
  | { kind: 'buy'; label: string; price: number }
  | { kind: 'short'; label: string; need: number };

/** The action button for the previewed part (null: nothing previewed). */
export function actionFor(g: Garage, slot: PartSlot, preview: { tier: PartTier; variant: PartVariant } | null): Action {
  if (!preview) return { kind: 'none', label: 'PICK A PART TO PREVIEW' };
  const tier = preview.tier;
  const variant = variantOf(slot, tier, preview.variant);
  const fitted = fittedOf(g, slot);
  if (fitted.tier === tier && fitted.variant === variant) return { kind: 'none', label: 'PICK A PART TO PREVIEW' };
  if (owns(g, slot, tier, variant)) return { kind: 'fit', label: `FIT ${partName(slot, tier, variant).toUpperCase()}` };
  const price = partPrice(tier);
  if (g.credits >= price) return { kind: 'buy', label: `BUY & FIT · ${fmt(price)}`, price };
  return { kind: 'short', label: `NEED ${fmt(price - g.credits)} MORE`, need: price - g.credits };
}

export interface StatDelta {
  key: StatKey;
  label: string;
  /** The fitted bar, FLOOR..1. */
  value: number;
  /** The previewed bar (= value when nothing is previewed). */
  next: number;
  /** Whole bar points (0..100 scale), rounded; 0 when too small to show. */
  delta: number;
  /** The direction of the change, even when it rounds to 0 points. */
  dir: -1 | 0 | 1;
}

const EPS = 1e-6;

/** The five bars with the preview's gain or loss. */
export function statDeltas(fitted: Pick<Loadout, 'chassisId' | 'parts' | 'variants'>, preview: Pick<Loadout, 'chassisId' | 'parts' | 'variants'> | null): StatDelta[] {
  const now = statBars(fitted);
  const next = preview ? statBars(preview) : now;
  return now.map((b, i) => {
    const n = next[i].value;
    const d = n - b.value;
    return { key: b.key, label: b.label, value: b.value, next: n, delta: Math.round(d * 100) || 0, dir: d > EPS ? 1 : d < -EPS ? -1 : 0 };
  });
}

/** The ship `dir` steps from `chassisId` in CHASSIS order (wrapping), with its switcher label. */
export function shipSwitch(chassisId: string, dir: -1 | 0 | 1): { id: string; name: string; label: string } {
  const n = CHASSIS.length;
  const at = Math.max(0, CHASSIS.findIndex((c) => c.id === chassisId));
  const i = (at + dir + n) % n;
  const c = CHASSIS[i];
  return { id: c.id, name: c.name, label: `${CLASS_LABEL[c.cls].toUpperCase()} · ${i + 1} OF ${n}` };
}
