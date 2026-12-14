import { describe, expect, it } from 'vitest';
import type { RacerStanding, ShipId } from '../../../core/contracts';
import { CUPS, CUP_LAPS, CUP_RACES, availableCups, cupAvailable, cupById, cupUnlocked } from '../../../content/cups';
import { WORLDS } from '../../../content/worlds';
import { Rng } from '../../../core/rng';
import { AI_TIERS, createProfile } from '../../../save/schema';
import {
  addTrophy,
  cupAward,
  cupBonus,
  cupFinished,
  cupRaces,
  cupWorlds,
  cupGridOrder,
  cupStandings,
  cupWorld,
  newCup,
  pointsFor,
  recordRace,
  sanitizeCup,
  sanitizeTrophies,
  trophiesOf,
  trophyCount,
  type CupState,
} from '../GrandPrix';

/** Standings with ships finishing in `order` (ids); ids in `retired` retired. */
function standings(order: ShipId[], retired: ShipId[] = []): RacerStanding[] {
  const run = order.filter((id) => !retired.includes(id));
  return [...run, ...retired].map((id, i) => ({
    id,
    name: `S${id}`,
    position: i + 1,
    lap: 3,
    progress: 3,
    totalTime: 100 + i,
    bestLap: 30,
    status: retired.includes(id) ? 'retired' : 'finished',
  }));
}

const IDS = [0, 1, 2, 3, 4, 5, 6, 7];

describe('Grand Prix: points and the table', () => {
  it('scores 10-8-6-5-4-3-2-1 and nothing for a retire', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map(pointsFor)).toEqual([10, 8, 6, 5, 4, 3, 2, 1]);
    expect(pointsFor(0)).toBe(0);
    const cup = recordRace(newCup('neon', 'pilot'), standings([3, 0, 1, 2, 4, 5, 6, 7], [0]));
    const t = cupStandings(cup);
    expect(t.find((r) => r.id === 0)).toMatchObject({ points: 0, best: 0, last: 0, rank: 8 });
    // The others close up: ship 1 is 2nd once the player is out.
    expect(t.find((r) => r.id === 1)).toMatchObject({ points: 8, rank: 2 });
  });

  it('breaks a tie on best finish, then on the last race', () => {
    // Rows are per ship id: that ship's finishing position.
    const best: CupState = { cupId: 'neon', tier: 'rookie', worlds: ['neon-bay', 'sunset-mesa', 'cryo-station'], results: [[8, 1, 2, 3, 4, 5, 6, 7], [8, 5, 3, 1, 2, 4, 6, 7]] };
    // Ship 3: 6 + 10 = 16. Ship 1: 10 + 4 = 14 (best 1st). Ship 2: 8 + 6 = 14 (best 2nd). Ship 4: 5 + 8 = 13.
    const t = cupStandings(best);
    expect(t.slice(0, 4).map((r) => [r.id, r.points, r.best])).toEqual([[3, 16, 1], [1, 14, 1], [2, 14, 2], [4, 13, 2]]);
    const last: CupState = { cupId: 'neon', tier: 'rookie', worlds: ['neon-bay', 'sunset-mesa', 'cryo-station'], results: [[8, 1, 5, 2, 3, 4, 6, 7], [8, 5, 1, 2, 3, 4, 6, 7]] };
    // Ship 3: 16. Ships 1 and 2: 14 each, both with a win; ship 2 won the last race.
    expect(cupStandings(last).slice(0, 3).map((r) => r.id)).toEqual([3, 2, 1]);
  });

  it('reports movement since the race before', () => {
    let cup = recordRace(newCup('neon', 'rookie'), standings([1, 2, 3, 4, 5, 6, 7, 0]));
    expect(cupStandings(cup).every((r) => r.moved === 0)).toBe(true);
    cup = recordRace(cup, standings([0, 7, 6, 5, 4, 3, 2, 1]));
    const t = cupStandings(cup);
    const me = t.find((r) => r.id === 0)!;
    expect(me.points).toBe(11);
    expect(me.rank).toBeLessThan(8);
    expect(me.moved).toBe(8 - me.rank);
    expect(t.reduce((a, r) => a + r.moved, 0)).toBe(0);
  });
});

describe('Grand Prix: the cup', () => {
  it('draws three different worlds of the cup\'s own five (IMPLEMENTATION §CD) and races them in that order, with a retire, then stops', () => {
    expect(CUP_RACES).toBe(3);
    expect(CUP_LAPS).toBe(5);
    // A random source of 0.99 picks from the end of the pool each time: Orbital Ring, then Neon Bay, then Sunset Mesa.
    let cup = newCup('neon', 'ace', () => 0.99);
    expect(cup).toEqual({ cupId: 'neon', tier: 'ace', worlds: ['orbital-ring', 'neon-bay', 'sunset-mesa'], results: [] });
    expect(cupRaces(cup)).toBe(3);
    expect(cupWorlds(cup)).toEqual(['orbital-ring', 'neon-bay', 'sunset-mesa']);
    expect(newCup('neon', 'ace', () => 0).worlds).toEqual(['neon-bay', 'sunset-mesa', 'cryo-station']);
    const seen: string[] = [];
    for (let i = 0; i < cupRaces(cup); i++) {
      seen.push(cupWorld(cup)!);
      expect(cupFinished(cup)).toBe(false);
      cup = recordRace(cup, i === 1 ? standings([7, 6, 5, 4, 3, 2, 1, 0], [0]) : standings(IDS));
    }
    expect(seen).toEqual(['orbital-ring', 'neon-bay', 'sunset-mesa']);
    expect(cupFinished(cup)).toBe(true);
    expect(cupWorld(cup)).toBeNull();
    expect(recordRace(cup, standings(IDS))).toBe(cup);
    // Player won 2 of 3 and retired once: 20 points, still the cup (ship 1: 8 + 8 + 2).
    const me = cupStandings(cup).find((r) => r.id === 0)!;
    expect(me).toMatchObject({ points: 20, rank: 1 });
    expect(cupAward(cup)).toEqual({ position: 1, bonus: cupBonus('ace'), trophy: 'ace' });
  });

  it('a new draw each time: three different worlds, always of the cup\'s own pool; every world and many orders come up', () => {
    for (const id of ['neon', 'storm']) {
      const pool = cupById(id)!.worlds;
      const rng = new Rng(id.length * 101);
      const firsts = new Set<string>();
      const used = new Set<string>();
      const draws = new Set<string>();
      for (let i = 0; i < 300; i++) {
        const { worlds } = newCup(id, 'pilot', () => rng.next());
        expect(worlds).toHaveLength(CUP_RACES);
        expect(new Set(worlds).size).toBe(CUP_RACES);
        for (const w of worlds) expect(pool).toContain(w);
        firsts.add(worlds[0]);
        worlds.forEach((w) => used.add(w));
        draws.add(worlds.join());
      }
      expect(firsts.size).toBe(pool.length);
      expect(used.size).toBe(pool.length);
      expect(draws.size).toBeGreaterThan(30); // 60 ordered draws of 3 from 5 are possible
    }
    // Without a random source given, the draw uses Math.random and is still well formed.
    expect(new Set(newCup('storm', 'rookie').worlds).size).toBe(CUP_RACES);
  });

  it('a forced retire (quit mid-race) scores 0 and moves everyone behind up', () => {
    const cup = recordRace(newCup('neon', 'rookie'), standings([0, 1, 2, 3, 4, 5, 6, 7]), 0);
    expect(cup.results[0]).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('race 1 keeps the normal grid; from race 2 the leader starts last', () => {
    let cup = newCup('neon', 'pilot', () => 0);
    expect(cupGridOrder(cup)).toBeNull();
    cup = recordRace(cup, standings([4, 2, 0, 1, 3, 5, 6, 7]));
    const grid = cupGridOrder(cup)!;
    expect(grid).toHaveLength(8);
    expect([...grid].sort()).toEqual(IDS);
    expect(grid[7]).toBe(4); // leader at the back
    expect(grid[0]).toBe(7); // last on pole
    expect(grid).toEqual([7, 6, 5, 3, 1, 0, 2, 4]);
  });

  it('pays the cup bonus × tier and a trophy only for 1st overall', () => {
    expect(cupBonus('rookie')).toBe(3000);
    expect(cupBonus('pilot')).toBe(3900);
    expect(cupBonus('ace')).toBe(5100);
    expect(cupBonus('legend')).toBe(6600);
    let cup = newCup('neon', 'legend');
    for (let i = 0; i < cupRaces(cup); i++) cup = recordRace(cup, standings([1, 0, 2, 3, 4, 5, 6, 7]));
    expect(cupAward(cup)).toEqual({ position: 2, bonus: 0, trophy: null });
    expect(cupAward(newCup('neon', 'legend'))).toBeNull();
  });

  it('keeps one trophy per cup and tier, in tier order', () => {
    let t = addTrophy({}, 'neon', 'ace', AI_TIERS);
    t = addTrophy(t, 'neon', 'rookie', AI_TIERS);
    t = addTrophy(t, 'neon', 'ace', AI_TIERS);
    t = addTrophy(t, 'storm', 'legend', AI_TIERS);
    expect(t).toEqual({ neon: ['rookie', 'ace'], storm: ['legend'] });
    expect(trophiesOf(t, 'neon')).toEqual(['rookie', 'ace']);
    expect(trophiesOf(t, 'nope')).toEqual([]);
    expect(trophyCount(t)).toBe(3);
  });

  it('sanitizes saved trophies: known cups and tiers only', () => {
    expect(sanitizeTrophies({ neon: ['legend', 'rookie', 'boss', 'rookie'], bogus: ['ace'], storm: 'x' }, AI_TIERS)).toEqual({ neon: ['rookie', 'legend'] });
    expect(sanitizeTrophies(['rookie'], AI_TIERS)).toEqual({});
    expect(sanitizeTrophies(null, AI_TIERS)).toEqual({});
  });

  it('sanitizes a saved cup', () => {
    const ok = recordRace(newCup('neon', 'pilot', () => 0.5), standings(IDS));
    expect(sanitizeCup(JSON.parse(JSON.stringify(ok)), AI_TIERS)).toEqual(ok);
    expect(sanitizeCup(null, AI_TIERS)).toBeNull();
    expect(sanitizeCup({ cupId: 'neon', tier: 'boss', results: [] }, AI_TIERS)).toBeNull();
    // No cup id (a pre-v6 cup that skipped its migration), an unknown cup, and a cup whose worlds aren't built yet.
    expect(sanitizeCup({ tier: 'ace', results: [] }, AI_TIERS)).toBeNull();
    expect(sanitizeCup({ cupId: 'bogus', tier: 'ace', results: [] }, AI_TIERS)).toBeNull();
    if (!cupAvailable(cupById('storm')!)) expect(sanitizeCup({ cupId: 'storm', tier: 'ace', results: [] }, AI_TIERS)).toBeNull();
    expect(sanitizeCup({ cupId: 'neon', tier: 'ace', results: [[1, 2]] }, AI_TIERS)).toBeNull();
    expect(sanitizeCup({ cupId: 'neon', tier: 'ace', worlds: ['jade-ruins', 'neon-bay', 'cryo-station'], results: [[1, 2, 3, 4, 5, 6, 7, 'x']] }, AI_TIERS)).toEqual({ cupId: 'neon', tier: 'ace', worlds: ['jade-ruins', 'neon-bay', 'cryo-station'], results: [[1, 2, 3, 4, 5, 6, 7, 0]] });
    const row = [1, 2, 3, 4, 5, 6, 7, 8];
    const drawn = (worlds: unknown, results = 0) => sanitizeCup({ cupId: 'neon', tier: 'ace', worlds, results: Array.from({ length: results }, () => [...row]) }, AI_TIERS);
    // A draw must be distinct worlds of the cup's own pool, at least the three races long.
    expect(drawn(['neon-bay', 'neon-bay', 'cryo-station'])).toBeNull();
    expect(drawn(['neon-bay', 'tempest-spire', 'cryo-station'])).toBeNull();
    expect(drawn(['neon-bay', 'cryo-station'])).toBeNull();
    expect(drawn('neon-bay')).toBeNull();
    expect(drawn(['neon-bay', 'sunset-mesa', 'cryo-station'], 3)).toBeNull(); // in progress, but every race done
    expect(sanitizeCup({ cupId: 'neon', tier: 'ace', worlds: ['jade-ruins', 'neon-bay', 'cryo-station'], results: [row, row, row] }, AI_TIERS, true)?.results).toHaveLength(3);
    expect(sanitizeCup({ cupId: 'neon', tier: 'ace', worlds: ['jade-ruins', 'neon-bay', 'cryo-station'], results: [row, row] }, AI_TIERS, true)).toBeNull();
  });

  it('a cup saved before the draw (2.1 and older: no worlds) keeps its fixed order, cut to three races where it can be', () => {
    const NEON = ['neon-bay', 'sunset-mesa', 'cryo-station', 'jade-ruins', 'orbital-ring'];
    const row = [1, 2, 3, 4, 5, 6, 7, 8];
    const legacy = (done: number, finished = false) => sanitizeCup({ cupId: 'neon', tier: 'pilot', results: Array.from({ length: done }, () => [...row]) }, AI_TIERS, finished);
    expect(legacy(0)).toEqual({ cupId: 'neon', tier: 'pilot', worlds: NEON.slice(0, 3), results: [] });
    expect(legacy(2)?.worlds).toEqual(NEON.slice(0, 3)); // one race to go
    expect(legacy(3)?.worlds).toEqual(NEON.slice(0, 4)); // three done: the next race ends it
    expect(legacy(4)?.worlds).toEqual(NEON); // four done: the fifth ends it, as before
    expect(cupWorld(legacy(3)!)).toBe('jade-ruins');
    expect(cupFinished(recordRace(legacy(3)!, standings(IDS)))).toBe(true);
    expect(legacy(5)).toBeNull(); // over: dropped, as before
    // A season's finished cup from before keeps the worlds it raced.
    expect(legacy(5, true)?.worlds).toEqual(NEON);
  });
});

describe('Cups are data (IMPLEMENTATION §X1)', () => {
  it('every cup has a pool of five distinct worlds, more than its three races, and a unique id', () => {
    expect(new Set(CUPS.map((c) => c.id)).size).toBe(CUPS.length);
    for (const c of CUPS) {
      expect(c.worlds).toHaveLength(5);
      expect(new Set(c.worlds).size).toBe(5);
      expect(c.worlds.length).toBeGreaterThan(CUP_RACES);
    }
  });

  it('the Neon Cup is the five original worlds, whatever else is in WORLDS', () => {
    expect(cupById('neon')!.worlds).toEqual(['neon-bay', 'sunset-mesa', 'cryo-station', 'jade-ruins', 'orbital-ring']);
    // A sixth world (the bug this replaces: the cup used to be WORLDS.map) changes no cup.
    const more = [...WORLDS, { id: 'world-six', built: true }];
    expect(availableCups(more).find((c) => c.id === 'neon')!.worlds).toHaveLength(5);
    expect(cupRaces(newCup('neon', 'rookie'))).toBe(CUP_RACES);
  });

  it('a cup is available only when all of its worlds are built', () => {
    const built = (ids: string[]) => ids.map((id) => ({ id, built: true }));
    const storm = cupById('storm')!;
    expect(cupAvailable(storm, built(['sunset-mesa', 'jade-ruins', 'tempest-spire', 'cinder-forge']))).toBe(false);
    expect(cupAvailable(storm, [...built(['sunset-mesa', 'jade-ruins', 'tempest-spire', 'cinder-forge']), { id: 'abyss-line', built: false }])).toBe(false);
    expect(cupAvailable(storm, built([...storm.worlds]))).toBe(true);
    expect(availableCups().map((c) => c.id)).toContain('neon');
  });

  it('an unknown cup has no races and counts as finished', () => {
    const ghost: CupState = newCup('bogus', 'ace');
    expect(ghost.worlds).toEqual([]);
    expect(cupRaces(ghost)).toBe(0);
    expect(cupFinished(ghost)).toBe(true);
    expect(cupWorld(ghost)).toBeNull();
  });
});

describe('Cup unlocks (IMPLEMENTATION §M8a)', () => {
  const neon = cupById('neon')!;
  const storm = cupById('storm')!;
  const fresh = createProfile('cup', 0, 'rookie');

  it('the Neon Cup needs Orbital Ring cleared, the Storm Cup Abyss Line', () => {
    expect(neon.requires).toBe('orbital-ring');
    expect(storm.requires).toBe('abyss-line');
    expect(cupUnlocked(neon, fresh)).toBe(false);
    expect(cupUnlocked(storm, fresh)).toBe(false);
    const cleared = { ...fresh, tour: { granted: [], trophies: { 'orbital-ring': ['rookie' as const] } } };
    expect(cupUnlocked(neon, cleared)).toBe(true);
    expect(cupUnlocked(storm, cleared)).toBe(false);
  });

  it('a granted world is not a cleared one', () => {
    const granted = { ...fresh, tour: { granted: WORLDS.map((w) => w.id), trophies: {} } };
    expect(cupUnlocked(neon, granted)).toBe(false);
  });

  it('a profile that holds any trophy of a cup keeps that cup open', () => {
    const old = { ...fresh, trophies: { storm: ['ace' as const] } };
    expect(cupUnlocked(storm, old)).toBe(true);
    expect(cupUnlocked(neon, old)).toBe(false);
  });
});
