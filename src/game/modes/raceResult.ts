/**
 * What the results screen shows (IMPLEMENTATION §M8a step 6): the credit tally, line by line, and the rest of a
 * finished race's outcome. Pure: App builds a RaceResult from the race and the save update, the screen draws it.
 */
import type { AITier, RacerStanding, ShipId } from '../../core/contracts';
import { CONFIG } from '../../core/config';
import { ordinal } from '../../core/math';
import { RACE_PAYOUTS, TIER_MULTIPLIER, racePayout } from '../../content/economy';
import { TIERS } from '../../content/tiers';
import type { WorldId } from '../../content/worlds';
import type { Medal } from '../../save/schema';
import type { RosterEntry } from '../pilotPortrait';

export interface TallyLine {
  label: string;
  amount: number;
}

/** What a Time Trial run did (IMPLEMENTATION §M8b step 5). */
export interface TrialOutcome {
  /** The run's 3-lap total, or null when the ship did not finish. */
  total: number | null;
  lapTimes: number[];
  devTime: number;
  medalTimes: Record<Medal, number>;
  /** The best total before this run, or null on a first run. */
  previousBest: number | null;
  /** This run is the new best (its ghost was kept). */
  best: boolean;
  /** The medal this run reached, and the best medal held before it. */
  reached: Medal | null;
  previous: Medal | null;
  /** A duel (IMPLEMENTATION §GD.5): the rival raced, or null. */
  rival: { pilot: string; total: number } | null;
}

export interface RaceResult {
  mode: 'tour' | 'cup' | 'trial';
  worldId: WorldId;
  tier: AITier;
  standings: RacerStanding[];
  playerId: ShipId;
  /** Portraits and catchphrases for the standings table. */
  roster: RosterEntry[];
  tally: TallyLine[];
  /** The profile's credits after the tally. */
  credits: number;
  unlocked: WorldId | null;
  newTrophies: AITier[];
  /** Time Trial (M8b): the run against the clock. */
  trial?: TrialOutcome;
  /** The winner's catchphrase when a rival won. */
  quote: { pilot: string; text: string } | null;
}

/**
 * The tally for a race: the position's payout, the tier's extra (Pilot ×1.3 and up), the first-clear bonus and the
 * cup bonus. The lines add up to what `settleRace` paid plus the bonuses. No standing → no lines.
 */
/** The `results:open` sound hook (IMPLEMENTATION §M6a): what the result's stinger is picked from (M6c). */
export function resultsOpenOf(r: Pick<RaceResult, 'mode' | 'standings' | 'playerId' | 'trial'>): { mode: RaceResult['mode']; position: number | null; medal: Medal | null; previousMedal: Medal | null; best: boolean } {
  const me = r.standings.find((s) => s.id === r.playerId);
  const position = me && me.status !== 'retired' ? Math.floor(me.position) : null;
  return { mode: r.mode, position, medal: r.trial?.reached ?? null, previousMedal: r.trial?.previous ?? null, best: r.trial?.best ?? false };
}

export function raceTally(me: RacerStanding | undefined, tier: AITier, bonuses: { firstClear?: number; cup?: number; champion?: number } = {}, laps: number = CONFIG.TOTAL_LAPS): TallyLine[] {
  const lines: TallyLine[] = [];
  if (me) {
    const pos = Math.min(RACE_PAYOUTS.length, Math.floor(me.position));
    const base = RACE_PAYOUTS[pos - 1];
    const pay = racePayout(me.position, tier);
    lines.push({ label: me.status === 'retired' ? 'RETIRED' : `${ordinal(pos).toUpperCase()} PLACE`, amount: base });
    if (pay !== base) lines.push({ label: `${TIERS[tier].label} ×${TIER_MULTIPLIER[tier]}`, amount: pay - base });
    // A longer race (a 5-lap cup race, IMPLEMENTATION §CD) pays for its distance on its own line.
    const long = racePayout(me.position, tier, laps);
    if (long !== pay) lines.push({ label: `${laps} LAPS ×${laps}/${CONFIG.TOTAL_LAPS}`, amount: long - pay });
  }
  if (bonuses.firstClear) lines.push({ label: 'FIRST CLEAR', amount: bonuses.firstClear });
  if (bonuses.cup) lines.push({ label: 'CUP BONUS', amount: bonuses.cup });
  if (bonuses.champion) lines.push({ label: 'CHAMPION BONUS', amount: bonuses.champion });
  return lines;
}

/** The winner's catchphrase, when a rival (not the player) won. */
export function winnerQuote(standings: readonly RacerStanding[], roster: readonly RosterEntry[], playerId: ShipId): RaceResult['quote'] {
  const winner = standings.find((s) => s.position === 1);
  if (!winner || winner.id === playerId) return null;
  const text = roster.find((r) => r.id === winner.id)?.catchphrase;
  return text ? { pilot: winner.name, text } : null;
}
