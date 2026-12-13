/**
 * Grand Prix cups (IMPLEMENTATION §GP, §X1 and §CD, SPEC §4.2 and §10.4): three races drawn at the start from one
 * cup's worlds (`content/cups`), five laps each, against one CPU tier, points 10-8-6-5-4-3-2-1, ties broken on best finish. From race 2 the grid is the reverse of the cup standings (the
 * leader starts last). Every race pays its normal payout; 1st overall adds the cup bonus and that cup's trophy
 * for the tier.
 *
 * Pure and Node-safe: the App feeds it each race's standings and stores the `CupState` in the profile after
 * every race, so a cup survives the app being closed between races.
 */
import type { AITier, RacerStanding, ShipId } from '../../core/contracts';
import { GP_CUP_BONUS, TIER_MULTIPLIER } from '../../content/economy';
import { CUP_RACES, cupAvailable, cupById } from '../../content/cups';
import { RACE_SIZE } from '../../content/pilots';

/** Points by finishing position (index 0 = 1st). */
export const GP_POINTS: readonly number[] = [10, 8, 6, 5, 4, 3, 2, 1];

/** A cup in progress, as saved in the profile. */
export interface CupState {
  /** Which cup of `content/cups`. */
  cupId: string;
  /** CPU difficulty, fixed for the cup. */
  tier: AITier;
  /** The worlds drawn when the cup started, in race order (IMPLEMENTATION §CD). */
  worlds: string[];
  /** Per race done: the finishing position of each ship id (index = ship id), 0 = retired (no points). */
  results: number[][];
}

/** One racer's line in the cup table. */
export interface CupStanding {
  id: ShipId;
  /** 1-based cup position. */
  rank: number;
  points: number;
  /** Best finishing position so far (0 = none yet). */
  best: number;
  /** Points from the last race done. */
  last: number;
  /** Places gained (+) or lost (−) in the table with the last race. */
  moved: number;
}

/** `n` different entries of `pool` in a random order (a partial Fisher–Yates shuffle). `random` returns [0, 1). */
export function drawWorlds(pool: readonly string[], n: number, random: () => number = Math.random): string[] {
  const left = [...pool];
  const out: string[] = [];
  for (let i = 0; i < Math.min(n, left.length); i++) {
    const j = i + Math.min(left.length - i - 1, Math.floor(random() * (left.length - i)));
    [left[i], left[j]] = [left[j], left[i]];
    out.push(left[i]);
  }
  return out;
}

/** A new cup: `CUP_RACES` worlds drawn from the cup's pool (none for an unknown cup), no race done. */
export function newCup(cupId: string, tier: AITier, random: () => number = Math.random): CupState {
  return { cupId, tier, worlds: drawWorlds(cupById(cupId)?.worlds ?? [], CUP_RACES, random), results: [] };
}

/** The cup's worlds, in race order. */
export function cupWorlds(cup: Pick<CupState, 'worlds'>): readonly string[] {
  return cup.worlds;
}

/** Races in the cup. */
export function cupRaces(cup: Pick<CupState, 'worlds'>): number {
  return cup.worlds.length;
}

export function racesDone(cup: CupState): number {
  return cup.results.length;
}

export function cupFinished(cup: CupState): boolean {
  return cup.results.length >= cupRaces(cup);
}

/** The world of the next race (null once the cup is over). */
export function cupWorld(cup: CupState): string | null {
  return cupFinished(cup) ? null : (cupWorlds(cup)[cup.results.length] ?? null);
}

export function pointsFor(position: number): number {
  return position >= 1 ? (GP_POINTS[position - 1] ?? 0) : 0;
}

/**
 * Book a race. Retired ships score nothing; everyone else scores their position (unfinished CPUs are already
 * ranked behind the finishers by the race). `retire` forces one ship out, e.g. the player quitting mid-race.
 */
export function recordRace(cup: CupState, standings: readonly RacerStanding[], retire?: ShipId): CupState {
  if (cupFinished(cup)) return cup;
  const order = [...standings].sort((a, b) => a.position - b.position);
  const row = new Array<number>(RACE_SIZE).fill(0);
  let pos = 0;
  for (const s of order) {
    if (s.status === 'retired' || s.id === retire) continue;
    if (s.id >= 0 && s.id < RACE_SIZE) row[s.id] = ++pos;
  }
  return { ...cup, results: [...cup.results, row] };
}

function table(results: readonly number[][]): CupStanding[] {
  const rows: CupStanding[] = [];
  for (let id = 0; id < RACE_SIZE; id++) {
    let points = 0;
    let best = 0;
    for (const r of results) {
      const p = r[id] ?? 0;
      points += pointsFor(p);
      if (p > 0 && (best === 0 || p < best)) best = p;
    }
    const last = results.length ? pointsFor(results[results.length - 1][id] ?? 0) : 0;
    rows.push({ id, rank: 0, points, best, last, moved: 0 });
  }
  // Points, then best finish, then the last race's finish, then ship id (stable and total).
  const lastPos = (id: ShipId) => (results.length ? results[results.length - 1][id] || RACE_SIZE + 1 : 0);
  rows.sort((a, b) => b.points - a.points || (a.best || RACE_SIZE + 1) - (b.best || RACE_SIZE + 1) || lastPos(a.id) - lastPos(b.id) || a.id - b.id);
  rows.forEach((r, i) => (r.rank = i + 1));
  return rows;
}

/** The cup table after the races done, leader first, with each racer's movement since the race before. */
export function cupStandings(cup: CupState): CupStanding[] {
  const now = table(cup.results);
  if (cup.results.length < 2) return now;
  const before = table(cup.results.slice(0, -1));
  const was = new Map(before.map((r) => [r.id, r.rank]));
  for (const r of now) r.moved = (was.get(r.id) ?? r.rank) - r.rank;
  return now;
}

/**
 * Grid for the next race: index = grid slot (0 = pole), value = ship id. Null for race 1 (the tier's normal
 * grid); from race 2, the reverse of the cup standings, so the leader starts last.
 */
export function cupGridOrder(cup: CupState): ShipId[] | null {
  if (cup.results.length === 0) return null;
  return cupStandings(cup)
    .map((r) => r.id)
    .reverse();
}

/** Credits for winning the cup at `tier` (rounded to 10, like race payouts). */
export function cupBonus(tier: AITier): number {
  return Math.round((GP_CUP_BONUS * TIER_MULTIPLIER[tier]) / 10) * 10;
}

/** The player's (id 0) final cup position, or null while the cup runs. */
export function cupResult(cup: CupState, playerId: ShipId = 0): number | null {
  if (!cupFinished(cup)) return null;
  return cupStandings(cup).find((r) => r.id === playerId)?.rank ?? null;
}

/** Trophies won: per cup id, the tiers that cup was won at, kept in tier order. */
export type Trophies = Record<string, AITier[]>;

/** The tiers `cupId` was won at. */
export function trophiesOf(trophies: Readonly<Trophies>, cupId: string): readonly AITier[] {
  return trophies[cupId] ?? [];
}

export function trophyCount(trophies: Readonly<Trophies>): number {
  return Object.values(trophies).reduce((n, t) => n + t.length, 0);
}

/** Add the trophy for winning `cupId` at `tier` (one per cup and tier). */
export function addTrophy(trophies: Readonly<Trophies>, cupId: string, tier: AITier, order: readonly AITier[]): Trophies {
  const won = trophiesOf(trophies, cupId);
  return { ...trophies, [cupId]: order.filter((t) => t === tier || won.includes(t)) };
}

/** Trophies from an untrusted save: known cups and tiers only, in tier order, no empty entries. */
export function sanitizeTrophies(v: unknown, tiers: readonly AITier[]): Trophies {
  const out: Trophies = {};
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  for (const [id, list] of Object.entries(v as Record<string, unknown>)) {
    if (!cupById(id) || !Array.isArray(list)) continue;
    const won = tiers.filter((t) => list.includes(t));
    if (won.length) out[id] = won;
  }
  return out;
}

/** What finishing a cup earned the player. */
export interface CupAward {
  position: number;
  bonus: number;
  /** The tier of the trophy won for this cup, or null. */
  trophy: AITier | null;
}

/** The award once the cup is over: the bonus and trophy for 1st overall only. */
export function cupAward(cup: CupState, playerId: ShipId = 0): CupAward | null {
  const position = cupResult(cup, playerId);
  if (position === null) return null;
  return position === 1 ? { position, bonus: cupBonus(cup.tier), trophy: cup.tier } : { position, bonus: 0, trophy: null };
}

/**
 * A saved cup from an untrusted save: well formed, or null. A cup that is unknown or can't be played (one of
 * its worlds is not built) is dropped: the cup ends and nothing else in the profile is touched. With `finished`
 * the cup must have every race recorded (a championship season's finished cups, IMPLEMENTATION §M8c).
 *
 * The draw (IMPLEMENTATION §CD) must be distinct worlds of the cup's pool, at least `CUP_RACES` of them. A cup saved
 * before the draw has none: it keeps its pool's fixed order, cut to the first max(`CUP_RACES`, races done + 1)
 * worlds while it runs (no race done is lost, and it ends as soon as it can); finished, it raced the whole pool.
 */
export function sanitizeCup(v: unknown, tiers: readonly AITier[], finished = false): CupState | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const def = typeof o.cupId === 'string' ? cupById(o.cupId) : undefined;
  if (!def || !cupAvailable(def)) return null;
  if (!tiers.includes(o.tier as AITier) || !Array.isArray(o.results)) return null;
  let worlds: string[];
  if (o.worlds === undefined) {
    const n = o.results.length;
    worlds = finished ? [...def.worlds] : def.worlds.slice(0, Math.max(CUP_RACES, n + 1));
  } else {
    const w = o.worlds;
    if (!Array.isArray(w) || w.length < CUP_RACES || new Set(w).size !== w.length || !w.every((x) => typeof x === 'string' && def.worlds.includes(x))) return null;
    worlds = w as string[];
  }
  const races = worlds.length;
  if (o.results.length > races) return null;
  const results: number[][] = [];
  for (const r of o.results) {
    if (!Array.isArray(r) || r.length !== RACE_SIZE) return null;
    const row = r.map((x) => (Number.isInteger(x) && x >= 0 && x <= RACE_SIZE ? (x as number) : 0));
    results.push(row);
  }
  // A finished cup is settled at its last race; one left over is dropped.
  if (finished ? results.length !== races : results.length >= races) return null;
  return { cupId: def.id, tier: o.tier as AITier, worlds: [...worlds], results };
}
