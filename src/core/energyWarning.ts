/**
 * The health warning's tiers (IMPLEMENTATION §BF.4), presentation only: no sim reads them. Low below
 * LOW_ENERGY_THRESHOLD (25%, unchanged), critical below 10%; low ends at 30% and critical at 13%, so a ship hovering at
 * a line does not chatter. The sound (RaceSounds) and the HUD read the player's energy through the same function.
 */
import { CONFIG } from './config';
import { clamp } from './math';

export type EnergyTier = 'ok' | 'low' | 'critical';

/** Critical below this energy (%). */
export const CRITICAL_ENERGY_THRESHOLD = 10;
/** The low tier ends at this energy (%): the sting re-arms only past it. */
export const LOW_ENERGY_EXIT = 30;
/** The critical tier ends at this energy (%). */
export const CRITICAL_ENERGY_EXIT = 13;

/** The tier at `pct`% energy, coming from `prev`. */
export function nextEnergyTier(prev: EnergyTier, pct: number): EnergyTier {
  if (pct < CRITICAL_ENERGY_THRESHOLD || (prev === 'critical' && pct < CRITICAL_ENERGY_EXIT)) return 'critical';
  if (pct < CONFIG.LOW_ENERGY_THRESHOLD || (prev !== 'ok' && pct < LOW_ENERGY_EXIT)) return 'low';
  return 'ok';
}

/** The energy bar's hue: red (0) at 25% and below, amber at about 40%, green (132) from 60%; in steps of 4. */
export function energyHue(pct: number): number {
  return Math.round((clamp((pct - CONFIG.LOW_ENERGY_THRESHOLD) / 35, 0, 1) * 130) / 4) * 4;
}
