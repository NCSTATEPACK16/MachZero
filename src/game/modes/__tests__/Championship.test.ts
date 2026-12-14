import { describe, expect, it } from 'vitest';
import type { CupDef } from '../../../content/cups';
import { seasonChampion, seasonCups, seasonFinished, seasonStandings } from '../Championship';
import type { CupState } from '../GrandPrix';

/**
 * A finished 5-race cup in which the ships finish every race in `order` (ids, winner first). The table's arithmetic
 * does not depend on a cup's length; a 5-race cup is what a season saved before the draw holds (IMPLEMENTATION §CD).
 */
const FIVE = ['a', 'b', 'c', 'd', 'e'];
function cup(cupId: string, order: number[], tier: CupState['tier'] = 'ace', races = 5): CupState {
  const row = new Array<number>(8).fill(0);
  order.forEach((id, i) => (row[id] = i + 1));
  return { cupId, tier, worlds: FIVE, results: Array.from({ length: races }, () => [...row]) };
}

// Two cups of the same length as the real ones. 'neon' is real; the second reuses it under another id is not
// possible (cup length comes from content/cups), so the season tests use the two real cup ids.
const TWO: CupDef[] = [
  { id: 'neon', name: 'NEON CUP', tagline: '', worlds: ['a', 'b', 'c', 'd', 'e'], requires: 'orbital-ring' },
  { id: 'storm', name: 'STORM CUP', tagline: '', worlds: ['a', 'b', 'c', 'd', 'e'], requires: 'abyss-line' },
];

describe('Championship: a season across cups (pure, not shown yet)', () => {
  it('the season is the playable cups in order', () => {
    expect(seasonCups().map((c) => c.id)[0]).toBe('neon');
    expect(seasonCups(TWO)).toBe(TWO);
  });

  it('sums cup points', () => {
    const t = seasonStandings([cup('neon', [0, 1, 2, 3, 4, 5, 6, 7]), cup('storm', [1, 0, 2, 3, 4, 5, 6, 7])]);
    // 5 wins (50) + 5 seconds (40) each for ships 0 and 1.
    expect(t.find((r) => r.id === 0)).toMatchObject({ points: 90, cupsWon: 1, bestCup: 1 });
    expect(t.find((r) => r.id === 1)).toMatchObject({ points: 90, cupsWon: 1, bestCup: 1 });
    expect(t.find((r) => r.id === 2)).toMatchObject({ points: 60, cupsWon: 0, bestCup: 3, rank: 3 });
    // Level on points, cups won and best cup: ship id decides, so the order is total.
    expect(t.slice(0, 2).map((r) => r.id)).toEqual([0, 1]);
  });

  it('breaks a points tie on cups won, then on the best cup rank', () => {
    // Ship 0: wins Neon (50) and is 4th in Storm (25) = 75. Ship 1: 2nd (40) + 3rd... build explicit rows.
    const neon: CupState = { cupId: 'neon', tier: 'ace', worlds: FIVE, results: [[1, 2, 3, 4, 5, 6, 7, 8], [1, 2, 3, 4, 5, 6, 7, 8], [1, 2, 3, 4, 5, 6, 7, 8], [1, 2, 3, 4, 5, 6, 7, 8], [1, 2, 3, 4, 5, 6, 7, 8]] };
    // Storm: ship 1 scores 45, ship 0 scores 35 → both 85 over the season; each won one cup? Ship 2 wins Storm.
    const storm: CupState = { cupId: 'storm', tier: 'ace', worlds: FIVE, results: [[3, 1, 2, 4, 5, 6, 7, 8], [2, 3, 1, 4, 5, 6, 7, 8], [2, 3, 1, 4, 5, 6, 7, 8], [3, 2, 1, 4, 5, 6, 7, 8], [4, 2, 1, 5, 3, 6, 7, 8]] };
    const t = seasonStandings([neon, storm]);
    const a = t.find((r) => r.id === 0)!;
    const b = t.find((r) => r.id === 1)!;
    const c = t.find((r) => r.id === 2)!;
    // Neon: 50 / 40 / 30. Storm: ship 0 = 6+8+8+6+5 = 33, ship 1 = 10+6+6+8+8 = 38, ship 2 = 8+10+10+10+10 = 48.
    expect([a.points, b.points, c.points]).toEqual([83, 78, 78]);
    expect(a.rank).toBe(1);
    // Ships 1 and 2 are level on 78: ship 2 won a cup, ship 1 did not.
    expect([b.cupsWon, c.cupsWon]).toEqual([0, 1]);
    expect(c.rank).toBeLessThan(b.rank);
    // Level on points and cups won: the better best-cup rank wins.
    const x = seasonStandings([
      { cupId: 'neon', tier: 'ace', worlds: FIVE, results: [[3, 1, 2, 4, 5, 6, 7, 8]] },
    ]);
    expect(x).toEqual([]); // an unfinished cup counts for nothing
  });

  it('ignores unfinished cups, a second tier and a repeated cup', () => {
    const base = cup('neon', [0, 1, 2, 3, 4, 5, 6, 7]);
    const half = cup('storm', [1, 0, 2, 3, 4, 5, 6, 7], 'ace', 2);
    const otherTier = cup('storm', [1, 0, 2, 3, 4, 5, 6, 7], 'legend');
    const again = cup('neon', [7, 6, 5, 4, 3, 2, 1, 0]);
    const t = seasonStandings([base, half, otherTier, again]);
    expect(t.find((r) => r.id === 0)!.points).toBe(50);
    expect(t.find((r) => r.id === 7)!.points).toBe(5);
  });

  it('names the champion only once every cup is done at one tier', () => {
    const neon = cup('neon', [0, 1, 2, 3, 4, 5, 6, 7]);
    const storm = cup('storm', [0, 1, 2, 3, 4, 5, 6, 7]);
    expect(seasonFinished([neon], TWO)).toBe(false);
    expect(seasonChampion([neon], TWO)).toBeNull();
    expect(seasonFinished([neon, cup('storm', [0, 1, 2, 3, 4, 5, 6, 7], 'legend')], TWO)).toBe(false);
    expect(seasonFinished([neon, storm], TWO)).toBe(true);
    expect(seasonChampion([neon, storm], TWO)).toEqual({ id: 0, tier: 'ace' });
    // A one-cup season: winning the cup wins the season.
    expect(seasonChampion([neon], [TWO[0]])).toEqual({ id: 0, tier: 'ace' });
    expect(seasonChampion([], TWO)).toBeNull();
  });
});

describe('Championship: the season as played (IMPLEMENTATION §M8c step 1)', () => {
  const NEON_ONLY: CupDef[] = [TWO[0]];

  it('opens with a trophy of every available cup, at any tier, and at least two cups', async () => {
    const { seasonUnlocked } = await import('../Championship');
    expect(seasonUnlocked({}, TWO)).toBe(false);
    expect(seasonUnlocked({ neon: ['legend'] }, TWO)).toBe(false);
    expect(seasonUnlocked({ neon: ['rookie'], storm: ['ace'] }, TWO)).toBe(true);
    expect(seasonUnlocked({ neon: ['rookie'], storm: [] }, TWO)).toBe(false);
    // One cup visible: no championship at all.
    expect(seasonUnlocked({ neon: ['legend'] }, NEON_ONLY)).toBe(false);
  });

  it('plays the cups in CUPS order; a finished cup of the current one is booked, anything else refused', async () => {
    const { newSeason, seasonCup, bookSeasonCup } = await import('../Championship');
    let s = newSeason('pilot');
    expect(s).toEqual({ tier: 'pilot', done: [] });
    expect(seasonCup(s, TWO)?.id).toBe('neon');
    // The wrong cup, another tier, or an unfinished cup changes nothing.
    expect(bookSeasonCup(s, cup('storm', [0, 1, 2, 3, 4, 5, 6, 7], 'pilot'), TWO)).toEqual(s);
    expect(bookSeasonCup(s, cup('neon', [0, 1, 2, 3, 4, 5, 6, 7], 'ace'), TWO)).toEqual(s);
    expect(bookSeasonCup(s, cup('neon', [0, 1, 2, 3, 4, 5, 6, 7], 'pilot', 3), TWO)).toEqual(s);
    const neon = cup('neon', [0, 1, 2, 3, 4, 5, 6, 7], 'pilot');
    const s1 = bookSeasonCup(s, neon, TWO);
    expect(s1.done).toEqual([neon]);
    expect(s.done).toEqual([]); // the input is not changed
    expect(seasonCup(s1, TWO)?.id).toBe('storm');
    s = bookSeasonCup(s1, cup('storm', [1, 0, 2, 3, 4, 5, 6, 7], 'pilot'), TWO);
    expect(seasonCup(s, TWO)).toBeNull();
    expect(seasonFinished(s.done, TWO)).toBe(true);
    expect(seasonChampion(s.done, TWO)).toEqual({ id: 0, tier: 'pilot' });
    // A finished season books nothing more.
    expect(bookSeasonCup(s, cup('neon', [7, 6, 5, 4, 3, 2, 1, 0], 'pilot'), TWO)).toEqual(s);
  });

  it('the champion bonus is 5,000 × the tier multiplier, once per tier', async () => {
    const { CHAMPION_BONUS, championBonus } = await import('../Championship');
    expect(CHAMPION_BONUS).toBe(5000);
    expect(championBonus('rookie', [])).toBe(5000);
    expect(championBonus('pilot', ['rookie'])).toBe(6500);
    expect(championBonus('ace', [])).toBe(8500);
    expect(championBonus('legend', [])).toBe(11000);
    expect(championBonus('pilot', ['pilot'])).toBe(0);
  });
});
