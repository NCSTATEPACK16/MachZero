/**
 * Party mode, pass-and-play (IMPLEMENTATION §DP.5): 2–8 drivers take turns on one phone, on one track. Each run
 * races the leader's ghost; the standings are each driver's best time. Pure rules: the App holds the party in a
 * signal, in memory only (nothing here is saved).
 */
import { formatTime } from '../../core/math';
import { PROFILE_NAME_MAX, cleanName } from '../../save/schema';
import type { GhostData } from '../ghost/ghostCodec';

export const PARTY_MIN = 2;
export const PARTY_MAX = 8;
export type PartyLaps = 1 | 3;

export interface PartyDriver {
  readonly name: string;
  /** The best finished time, or null before the first. */
  readonly best: number | null;
  readonly runs: number;
}

/** The last run, for the line on the board. */
export interface PartyRun {
  readonly driver: number;
  readonly total: number | null;
  /** It beat the driver's own earlier best (a first time is not "new best"). */
  readonly best: boolean;
  /** It took the lead from someone else (or set the first time). */
  readonly lead: boolean;
}

export interface Party {
  readonly worldId: string;
  readonly trackId: string;
  readonly laps: PartyLaps;
  readonly drivers: readonly PartyDriver[];
  /** The driver up next (an index into `drivers`). */
  readonly turn: number;
  /** 1 until every driver has had a turn, then 2, … */
  readonly round: number;
  /** The fastest best time's driver and that run's ghost (the next run races it). */
  readonly leader: { readonly driver: number; readonly ghost: GhostData } | null;
  readonly last: PartyRun | null;
}

/** The names cleaned like a profile's (upper case, 12 characters); the first empty one is refused; repeats numbered. */
export function partyNames(raw: readonly string[]): { ok: true; names: string[] } | { ok: false; empty: number } {
  const clean = raw.map(cleanName);
  const empty = clean.findIndex((n) => !n);
  if (empty >= 0) return { ok: false, empty };
  const names: string[] = [];
  for (const n of clean) {
    let name = n;
    for (let k = 2; names.includes(name); k++) {
      const tail = ` ${k}`;
      name = `${n.slice(0, PROFILE_NAME_MAX - tail.length).trimEnd()}${tail}`;
    }
    names.push(name);
  }
  return { ok: true, names };
}

export function newParty(worldId: string, trackId: string, names: readonly string[], laps: PartyLaps): Party {
  if (names.length < PARTY_MIN || names.length > PARTY_MAX) throw new Error(`a party is ${PARTY_MIN}–${PARTY_MAX} drivers`);
  return { worldId, trackId, laps, drivers: names.map((name) => ({ name, best: null, runs: 0 })), turn: 0, round: 1, leader: null, last: null };
}

/** The name of the driver up next. */
export function partyUp(p: Party): string {
  return p.drivers[p.turn].name;
}

/** Book the up driver's run (`total` null: no time) and pass the turn on. A new party; `p` is left as it was. */
export function bookPartyRun(p: Party, total: number | null, ghost: GhostData | null): Party {
  const i = p.turn;
  const d = p.drivers[i];
  const faster = total !== null && (d.best === null || total < d.best);
  const leaderTime = p.leader ? p.drivers[p.leader.driver].best : null;
  const fastest = total !== null && ghost !== null && (leaderTime === null || total < leaderTime);
  const drivers = p.drivers.map((x, k) => (k === i ? { name: x.name, best: faster ? total : x.best, runs: x.runs + 1 } : x));
  const turn = (i + 1) % p.drivers.length;
  return {
    ...p,
    drivers,
    turn,
    round: turn === 0 ? p.round + 1 : p.round,
    leader: fastest ? { driver: i, ghost: ghost! } : p.leader,
    last: { driver: i, total, best: faster && d.best !== null, lead: fastest && p.leader?.driver !== i },
  };
}

/** Best time first with the gap to the leader; drivers with no time last, in their order. */
export function partyStandings(p: Party): { driver: number; name: string; best: number | null; gap: number | null; runs: number }[] {
  const rows = p.drivers.map((d, driver) => ({ driver, name: d.name, best: d.best, runs: d.runs }));
  rows.sort((a, b) => (a.best === null ? (b.best === null ? a.driver - b.driver : 1) : b.best === null ? -1 : a.best - b.best || a.driver - b.driver));
  const top = rows[0]?.best ?? null;
  return rows.map((r) => ({ ...r, gap: r.best === null || top === null ? null : r.best - top }));
}

/** "VEGA 0:31.250 · NEW LEADER", "ORION 0:31.804 · +0.554", "VEGA · NO TIME"; null before the first run. */
export function partyLine(p: Party): string | null {
  const r = p.last;
  if (!r) return null;
  const name = p.drivers[r.driver].name;
  if (r.total === null) return `${name} · NO TIME`;
  const head = `${name} ${formatTime(r.total)}`;
  if (r.lead) return `${head} · NEW LEADER`;
  const leads = p.leader?.driver === r.driver;
  const leaderBest = p.leader ? p.drivers[p.leader.driver].best : null;
  const gap = leaderBest === null ? '' : `+${(r.total - leaderBest).toFixed(3)}`;
  if (r.best) return leads ? `${head} · NEW BEST · STILL LEADS` : `${head} · NEW BEST · ${gap}`;
  return `${head} · ${gap}`;
}
