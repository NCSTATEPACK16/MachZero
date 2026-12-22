import { describe, expect, it } from 'vitest';
import type { GhostData } from '../../ghost/ghostCodec';
import { PARTY_MAX, PARTY_MIN, bookPartyRun, newParty, partyLine, partyNames, partyStandings, partyUp, type Party } from '../Party';

/** A stand-in ghost of `total` seconds (the rules only carry it). */
const ghost = (total: number): GhostData => ({ version: 1, trackId: 'neon-bay', chassisId: 'titan', totalTime: total, lapTimes: [total], count: 0, min: [0, 0, 0], size: [1, 1, 1], pos: new Int16Array(0), quat: new Int16Array(0), largest: new Uint8Array(0) });

const run = (p: Party, total: number | null): Party => bookPartyRun(p, total, total === null ? null : ghost(total));

describe('party names (IMPLEMENTATION §DP.5)', () => {
  it('cleans each name (upper case, the profile name rules)', () => {
    expect(partyNames(['vega', '  orion  x '])).toEqual({ ok: true, names: ['VEGA', 'ORION X'] });
  });

  it('refuses an empty name and says which one', () => {
    expect(partyNames(['VEGA', '  ', 'NOVA'])).toEqual({ ok: false, empty: 1 });
    expect(partyNames(['💥', 'NOVA'])).toEqual({ ok: false, empty: 0 });
  });

  it('two drivers with the same name become NAME and NAME 2 (kept within 12 characters)', () => {
    expect(partyNames(['VEGA', 'vega', 'VEGA'])).toEqual({ ok: true, names: ['VEGA', 'VEGA 2', 'VEGA 3'] });
    const long = partyNames(['ABCDEFGHIJKL', 'ABCDEFGHIJKL']);
    expect(long).toEqual({ ok: true, names: ['ABCDEFGHIJKL', 'ABCDEFGHIJ 2'] });
  });

  it('a party is 2 to 8 drivers', () => {
    expect(PARTY_MIN).toBe(2);
    expect(PARTY_MAX).toBe(8);
    expect(() => newParty('neon-bay', 'neon-bay', ['SOLO'], 1)).toThrow();
    expect(() => newParty('neon-bay', 'neon-bay', Array.from({ length: 9 }, (_, i) => `P${i}`), 1)).toThrow();
  });
});

describe('party turns (IMPLEMENTATION §DP.5)', () => {
  it('starts with the first driver up, round 1, no leader and no times', () => {
    const p = newParty('neon-bay', 'neon-bay', ['VEGA', 'ORION', 'NOVA'], 1);
    expect(partyUp(p)).toBe('VEGA');
    expect(p.round).toBe(1);
    expect(p.leader).toBeNull();
    expect(p.last).toBeNull();
    expect(p.laps).toBe(1);
    expect(partyStandings(p).map((s) => [s.name, s.best, s.gap, s.runs])).toEqual([
      ['VEGA', null, null, 0],
      ['ORION', null, null, 0],
      ['NOVA', null, null, 0],
    ]);
  });

  it('drivers go in order; a round is everyone once; then round 2 starts with the first again', () => {
    let p = newParty('neon-bay', 'neon-bay', ['VEGA', 'ORION'], 3);
    p = run(p, 90);
    expect(partyUp(p)).toBe('ORION');
    expect(p.round).toBe(1);
    p = run(p, 92);
    expect(partyUp(p)).toBe('VEGA');
    expect(p.round).toBe(2);
  });

  it('the leader is the fastest best time, with its ghost; a tie keeps the first to set it', () => {
    let p = newParty('neon-bay', 'neon-bay', ['VEGA', 'ORION', 'NOVA'], 1);
    p = run(p, 31);
    expect(p.leader?.driver).toBe(0);
    expect(p.leader?.ghost.totalTime).toBe(31);
    p = run(p, 30.5);
    expect(p.leader?.driver).toBe(1);
    p = run(p, 30.5);
    expect(p.leader?.driver).toBe(1);
    // A slower run does not touch a driver's best or the leader.
    p = run(p, 40);
    expect(p.drivers[0].best).toBe(31);
    expect(p.leader?.driver).toBe(1);
  });

  it('a run with no time (null) counts as a turn and changes no best', () => {
    let p = newParty('neon-bay', 'neon-bay', ['VEGA', 'ORION'], 1);
    p = run(p, null);
    expect(p.drivers[0]).toEqual({ name: 'VEGA', best: null, runs: 1 });
    expect(p.leader).toBeNull();
    expect(partyUp(p)).toBe('ORION');
  });

  it('booking leaves the party it was given unchanged (an App signal holds it)', () => {
    const p = newParty('neon-bay', 'neon-bay', ['VEGA', 'ORION'], 1);
    run(p, 30);
    expect(p.drivers[0].best).toBeNull();
    expect(p.turn).toBe(0);
  });
});

describe('party standings and the line after a run (IMPLEMENTATION §DP.5)', () => {
  it('best time first, the gap to the leader, drivers with no time last in their order', () => {
    let p = newParty('neon-bay', 'neon-bay', ['VEGA', 'ORION', 'NOVA', 'LYRA'], 1);
    p = run(p, 31.2);
    p = run(p, null);
    p = run(p, 30.4);
    expect(partyStandings(p).map((s) => [s.name, s.best, s.gap === null ? null : Number(s.gap.toFixed(3))])).toEqual([
      ['NOVA', 30.4, 0],
      ['VEGA', 31.2, 0.8],
      ['ORION', null, null],
      ['LYRA', null, null],
    ]);
  });

  it('says how the run went: new leader, a gap, a new best, no time', () => {
    let p = newParty('neon-bay', 'neon-bay', ['VEGA', 'ORION'], 1);
    expect(partyLine(p)).toBeNull();
    p = run(p, 31.25);
    expect(partyLine(p)).toBe('VEGA 0:31.250 · NEW LEADER');
    p = run(p, 31.804);
    expect(partyLine(p)).toBe('ORION 0:31.804 · +0.554');
    p = run(p, 30.9);
    expect(partyLine(p)).toBe('VEGA 0:30.900 · NEW BEST · STILL LEADS');
    p = run(p, 31.5);
    expect(partyLine(p)).toBe('ORION 0:31.500 · NEW BEST · +0.600');
    p = run(p, null);
    expect(partyLine(p)).toBe('VEGA · NO TIME');
    p = run(p, 30.1);
    expect(partyLine(p)).toBe('ORION 0:30.100 · NEW LEADER');
  });
});
