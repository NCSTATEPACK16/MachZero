import { describe, expect, it } from 'vitest';
import type { Loadout, PartSlot } from '../../core/contracts';
import type { Garage } from '../../content/economy';
import { CHASSIS } from '../../content/ships';
import { actionFor, chipsFor, shipSwitch, statDeltas, upgradePath } from '../hangarModel';
import { withPart } from '../garageModel';

const LIVERY = { primary: 1, secondary: 2, glow: 3, decal: 0 };
const loadout = (parts: Partial<Record<PartSlot, 0 | 1 | 2 | 3>> = {}, variants: Partial<Record<PartSlot, 'a' | 'b'>> = {}): Loadout => ({
  chassisId: 'comet',
  parts: { engine: 0, booster: 0, stabilizer: 0, hull: 0, aero: 0, ...parts },
  variants: { engine: 'a', booster: 'a', stabilizer: 'a', hull: 'a', aero: 'a', ...variants },
  livery: LIVERY,
});
const garage = (credits: number, l: Loadout, owned: Partial<Record<PartSlot, string[]>> = {}): Garage => ({
  credits,
  loadout: l,
  owned: { engine: ['0'], booster: ['0'], stabilizer: ['0'], hull: ['0'], aero: ['0'], ...owned },
});

describe('chipsFor (the callouts)', () => {
  it('five chips with the expansion, four without (no Aero)', () => {
    expect(chipsFor(loadout(), true).map((c) => c.slot)).toEqual(['engine', 'booster', 'stabilizer', 'hull', 'aero']);
    expect(chipsFor(loadout(), false).map((c) => c.slot)).toEqual(['engine', 'booster', 'stabilizer', 'hull']);
  });

  it('names the part and fills a pip per tier, B pips marked as B', () => {
    const chips = chipsFor(loadout({ engine: 2, stabilizer: 1, aero: 3 }, { engine: 'b', stabilizer: 'a' }), true);
    const by = Object.fromEntries(chips.map((c) => [c.slot, c]));
    expect(by.engine).toMatchObject({ label: 'ENGINE', part: 'MK III SPRINT', tier: 2, variant: 'b', pips: ['b', 'b', 'b', ''] });
    expect(by.stabilizer).toMatchObject({ part: 'MK II GRIP', pips: ['a', 'a', '', ''] });
    expect(by.booster).toMatchObject({ part: 'STOCK', tier: 0, variant: 'a', pips: ['a', '', '', ''] });
    // Aero has one line of parts: always A, named by tier only.
    expect(by.aero).toMatchObject({ part: 'PROTOTYPE', variant: 'a', pips: ['a', 'a', 'a', 'a'] });
  });

  it('without the expansion a B part reads as its tier only (it cannot be fitted, the save sanitizer drops it)', () => {
    const chips = chipsFor(loadout({ engine: 1 }), false);
    expect(chips[0]).toMatchObject({ part: 'MK II VELOCITY', variant: 'a' });
  });
});

describe('upgradePath (the bottom strip)', () => {
  it('four columns with their prices; Stock is free', () => {
    const cols = upgradePath(garage(0, loadout()), 'engine', true);
    expect(cols.map((c) => [c.label, c.price])).toEqual([
      ['STOCK', 'FREE'],
      ['MK II', '600'],
      ['MK III', '1,500'],
      ['PROTOTYPE', '3,200'],
    ]);
  });

  it('from Mk II up each tier forks into A and B with the expansion; Aero and the 2.0 garage have one card', () => {
    const fork = upgradePath(garage(0, loadout()), 'engine', true).map((c) => c.cards.map((k) => k.key));
    expect(fork).toEqual([['0'], ['1a', '1b'], ['2a', '2b'], ['3a', '3b']]);
    const aero = upgradePath(garage(0, loadout()), 'aero', true).map((c) => c.cards.map((k) => k.key));
    expect(aero).toEqual([['0'], ['1a'], ['2a'], ['3a']]);
    const off = upgradePath(garage(0, loadout()), 'hull', false).map((c) => c.cards.map((k) => k.key));
    expect(off).toEqual([['0'], ['1a'], ['2a'], ['3a']]);
  });

  it('names, words and states: fitted, owned, for sale, or short with the shortfall', () => {
    const l = loadout({ engine: 1 }, { engine: 'b' });
    const cols = upgradePath(garage(1000, l, { engine: ['0', '1b', '2a'] }), 'engine', true);
    const card = (key: string) => cols.flatMap((c) => c.cards).find((k) => k.key === key)!;
    expect(card('0')).toMatchObject({ name: 'STOCK', effect: 'Factory fit', state: 'owned' });
    expect(card('1b')).toMatchObject({ name: 'MK II SPRINT', effect: '+2 speed · +6 accel', state: 'fitted', variant: 'b' });
    expect(card('1a')).toMatchObject({ name: 'MK II VELOCITY', state: 'buy', price: 600, need: 0 });
    expect(card('2a')).toMatchObject({ name: 'MK III VELOCITY', state: 'owned' });
    expect(card('2b')).toMatchObject({ state: 'short', price: 1500, need: 500 });
    expect(card('3b')).toMatchObject({ state: 'short', need: 2200 });
  });

  it('the 2.0 garage (no expansion) shows the A parts only, named as today\'s garage names them', () => {
    const cols = upgradePath(garage(0, loadout()), 'engine', false);
    expect(cols[2].cards.map((k) => k.name)).toEqual(['MK III VELOCITY']);
    expect(upgradePath(garage(0, loadout()), 'aero', true)[3].cards[0].name).toBe('PROTOTYPE');
  });
});

describe('actionFor (the one button)', () => {
  it('nothing previewed: a disabled prompt', () => {
    expect(actionFor(garage(0, loadout()), 'engine', null)).toEqual({ kind: 'none', label: 'PICK A PART TO PREVIEW' });
  });

  it('owned: FIT, free; for sale: BUY & FIT with the price; short: NEED n MORE', () => {
    const g = garage(1000, loadout(), { engine: ['0', '2b'] });
    expect(actionFor(g, 'engine', { tier: 2, variant: 'b' })).toEqual({ kind: 'fit', label: 'FIT MK III SPRINT' });
    expect(actionFor(g, 'engine', { tier: 1, variant: 'a' })).toEqual({ kind: 'buy', label: 'BUY & FIT · 600', price: 600 });
    expect(actionFor(g, 'engine', { tier: 3, variant: 'a' })).toEqual({ kind: 'short', label: 'NEED 2,200 MORE', need: 2200 });
    const fittedB = garage(0, loadout({ engine: 2 }, { engine: 'b' }), { engine: ['0', '2b'] });
    expect(actionFor(fittedB, 'engine', { tier: 0, variant: 'a' })).toEqual({ kind: 'fit', label: 'FIT STOCK' });
  });

  it('the fitted part previewed is nothing to do', () => {
    const g = garage(1000, loadout({ hull: 1 }, { hull: 'b' }), { hull: ['0', '1b'] });
    expect(actionFor(g, 'hull', { tier: 1, variant: 'b' }).kind).toBe('none');
  });

  it('a B variant on a slot without variants (Aero) reads as its A part', () => {
    const g = garage(5000, loadout());
    expect(actionFor(g, 'aero', { tier: 2, variant: 'b' })).toEqual({ kind: 'buy', label: 'BUY & FIT · 1,500', price: 1500 });
  });
});

describe('statDeltas (the performance panel)', () => {
  it('as fitted: five bars, no deltas', () => {
    const d = statDeltas(loadout(), null);
    expect(d.map((s) => s.label)).toEqual(['SPEED', 'ACCEL', 'BOOST', 'HANDLING', 'ARMOR']);
    for (const s of d) expect(s).toMatchObject({ delta: 0, dir: 0 });
    for (const s of d) expect(s.next).toBe(s.value);
  });

  it('a better engine: speed and accel up in whole bar points; a stabilizer costs speed', () => {
    const base = loadout();
    const up = statDeltas(base, withPart(base, 'engine', 3, 'a'));
    const by = Object.fromEntries(up.map((s) => [s.key, s]));
    expect(by.speed.dir).toBe(1);
    expect(by.speed.delta).toBe(Math.round((by.speed.next - by.speed.value) * 100));
    expect(by.speed.delta).toBeGreaterThan(0);
    expect(by.accel.delta).toBeGreaterThan(0);
    expect(by.boost).toMatchObject({ delta: 0, dir: 0 });
    const stab = Object.fromEntries(statDeltas(base, withPart(base, 'stabilizer', 3, 'a')).map((s) => [s.key, s]));
    expect(stab.speed.dir).toBe(-1);
    expect(stab.speed.delta).toBeLessThan(0);
    expect(stab.handling.dir).toBe(1);
  });

  it('a change too small to round to a point still shows its direction', () => {
    const base = loadout();
    const tiny = statDeltas(base, withPart(base, 'aero', 1));
    const speed = tiny.find((s) => s.key === 'speed')!;
    expect(speed.dir).toBe(-1);
    expect(speed.delta).toBeLessThanOrEqual(0);
  });
});

describe('shipSwitch (the header switcher, and LT / RT)', () => {
  it('counts the ships in CHASSIS order and wraps both ways', () => {
    expect(shipSwitch('comet', 0)).toEqual({ id: 'comet', name: 'COMET', label: 'BALANCED · 3 OF 6' });
    expect(shipSwitch('comet', 1).id).toBe('arrow');
    expect(shipSwitch('comet', -1).id).toBe('wisp');
    const last = CHASSIS[CHASSIS.length - 1].id;
    expect(shipSwitch(last, 1).id).toBe(CHASSIS[0].id);
    expect(shipSwitch(CHASSIS[0].id, -1).id).toBe(last);
    expect(shipSwitch('titan', 0).label).toBe('HEAVY · 5 OF 6');
  });

  it('an unknown ship falls back to the first', () => {
    expect(shipSwitch('nope', 0).id).toBe(CHASSIS[0].id);
  });
});
