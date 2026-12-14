import { describe, expect, it } from 'vitest';
import type { RacerStanding } from '../../core/contracts';
import { buyPart, equipPart, owns, racePayout, selectChassis, settleRace, type Garage } from '../economy';
import { createProfile } from '../../save/schema';

function garage(credits: number): Garage {
  const p = createProfile('T', 0, 'rookie');
  p.credits = credits;
  return p;
}

describe('race payouts (SPEC §4.4)', () => {
  it('pays every place at Rookie', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8].map((p) => racePayout(p, 'rookie'))).toEqual([1000, 750, 550, 400, 300, 220, 160, 120]);
  });

  it('scales by tier and rounds to 10', () => {
    expect(racePayout(1, 'pilot')).toBe(1300);
    expect(racePayout(1, 'ace')).toBe(1700);
    expect(racePayout(1, 'legend')).toBe(2200);
    expect(racePayout(6, 'pilot')).toBe(290); // 220 × 1.3 = 286
  });

  it('a larger field pays last place; nonsense pays nothing', () => {
    expect(racePayout(12, 'rookie')).toBe(120);
    expect(racePayout(0, 'rookie')).toBe(0);
    expect(racePayout(Number.NaN, 'rookie')).toBe(0);
  });
});

describe('settling a race on a profile', () => {
  const standing = (position: number, status: RacerStanding['status'] = 'finished'): RacerStanding => ({ id: 0, name: 'T', position, lap: 3, progress: 3, totalTime: 100, bestLap: 30, status });

  it('a win counts, pays and adds up across races', () => {
    const p = createProfile('T', 0, 'rookie');
    expect(settleRace(p, standing(1), 'rookie')).toBe(1000);
    expect(settleRace(p, standing(4), 'pilot')).toBe(520);
    expect(p).toMatchObject({ credits: 1520, stats: { races: 2, wins: 1 } });
  });

  it('a 5-lap cup race pays for its distance, ×5/3 rounded to 10 (IMPLEMENTATION §CD): three of them pay what five 3-lap races did', () => {
    expect(racePayout(1, 'rookie', 5)).toBe(1670);
    expect(racePayout(1, 'pilot', 5)).toBe(2170); // 1000 × 1.3 × 5/3 = 2166.7
    expect(racePayout(8, 'legend', 5)).toBe(440); // 120 × 2.2 × 5/3 = 440
    expect(racePayout(4, 'ace', 3)).toBe(racePayout(4, 'ace'));
    for (const tier of ['rookie', 'pilot', 'ace', 'legend'] as const)
      for (let pos = 1; pos <= 8; pos++) expect(Math.abs(3 * racePayout(pos, tier, 5) - 5 * racePayout(pos, tier))).toBeLessThanOrEqual(30);
    const p = createProfile('T', 0, 'rookie');
    expect(settleRace(p, standing(1), 'pilot', 5)).toBe(2170);
    expect(p.credits).toBe(2170);
  });

  it('a retired player still earns their final place, but not a win', () => {
    const p = createProfile('T', 0, 'rookie');
    expect(settleRace(p, standing(8, 'retired'), 'rookie')).toBe(120);
    expect(p).toMatchObject({ credits: 120, stats: { races: 1, wins: 0 } });
  });

  it('no standing: the race counts, nothing is paid', () => {
    const p = createProfile('T', 0, 'rookie');
    expect(settleRace(p, undefined, 'rookie')).toBe(0);
    expect(p).toMatchObject({ credits: 0, stats: { races: 1, wins: 0 } });
  });
});

describe('garage rules', () => {
  it('buying pays, owns and fits the part', () => {
    const g = garage(2000);
    expect(buyPart(g, 'engine', 2)).toBe('bought');
    expect(g.credits).toBe(500);
    expect(g.owned.engine).toEqual(['0', '2a']);
    expect(g.loadout.parts.engine).toBe(2);
  });

  it('refuses when short of credits, and changes nothing', () => {
    const g = garage(599);
    expect(buyPart(g, 'booster', 1)).toBe('short');
    expect(g.credits).toBe(599);
    expect(g.owned.booster).toEqual(['0']);
    expect(g.loadout.parts.booster).toBe(0);
  });

  it('never charges twice for an owned part', () => {
    const g = garage(5000);
    expect(buyPart(g, 'hull', 0)).toBe('owned');
    buyPart(g, 'hull', 3);
    expect(buyPart(g, 'hull', 3)).toBe('owned');
    expect(g.credits).toBe(1800);
  });

  it('equips only owned parts; Stock is always owned', () => {
    const g = garage(1000);
    expect(equipPart(g, 'stabilizer', 1)).toBe(false);
    buyPart(g, 'stabilizer', 1);
    expect(equipPart(g, 'stabilizer', 0)).toBe(true);
    expect(g.loadout.parts.stabilizer).toBe(0);
    expect(owns(g, 'stabilizer', 1)).toBe(true);
    expect(equipPart(g, 'stabilizer', 1)).toBe(true);
    expect(g.loadout.parts.stabilizer).toBe(1);
  });

  it('the two variants of a tier are bought separately at the same price, and refit for free (§X3)', () => {
    const g = garage(3000);
    expect(buyPart(g, 'engine', 2, 'b')).toBe('bought');
    expect(g.credits).toBe(1500);
    expect(g.loadout.parts.engine).toBe(2);
    expect(g.loadout.variants?.engine).toBe('b');
    expect(owns(g, 'engine', 2, 'b')).toBe(true);
    expect(owns(g, 'engine', 2, 'a')).toBe(false);
    expect(equipPart(g, 'engine', 2, 'a')).toBe(false);
    expect(buyPart(g, 'engine', 2, 'a')).toBe('bought');
    expect(g.credits).toBe(0);
    expect(g.owned.engine).toEqual(['0', '2a', '2b']);
    expect(g.loadout.variants?.engine).toBe('a');
    expect(equipPart(g, 'engine', 2, 'b')).toBe(true);
    expect(g.loadout.variants?.engine).toBe('b');
    expect(g.credits).toBe(0);
    // Back to Stock: the variant resets with it.
    expect(equipPart(g, 'engine', 0)).toBe(true);
    expect(g.loadout.variants?.engine).toBe('a');
  });

  it('Aero is a fifth slot with one line of parts; Stock has no variant B', () => {
    const g = garage(5000);
    expect(buyPart(g, 'aero', 1, 'b')).toBe('invalid');
    expect(buyPart(g, 'hull', 0, 'b')).toBe('invalid');
    expect(buyPart(g, 'aero', 1)).toBe('bought');
    expect(g.owned.aero).toEqual(['0', '1a']);
    expect(g.loadout.parts.aero).toBe(1);
    expect(g.credits).toBe(4400);
  });

  it('chassis are free; parts and livery carry over; unknown ids are refused', () => {
    const g = garage(0);
    g.loadout.parts.engine = 0;
    const livery = { ...g.loadout.livery };
    expect(selectChassis(g, 'titan')).toBe(true);
    expect(g.loadout.chassisId).toBe('titan');
    expect(g.loadout.livery).toEqual(livery);
    expect(selectChassis(g, 'nope')).toBe(false);
    expect(g.loadout.chassisId).toBe('titan');
  });
});
