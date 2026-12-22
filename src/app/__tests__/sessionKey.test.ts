import { describe, expect, it } from 'vitest';
import type { GhostData } from '../../game/ghost/ghostCodec';
import { sessionKey, type KeyedSetup } from '../sessionKey';

const ghost = (totalTime: number) => ({ totalTime }) as unknown as GhostData;

/** A trial setup: the dev ghost and a rival, both 93.5 s. */
function trial(pilot: string, laps = [31, 31, 31.5]): KeyedSetup {
  return {
    trackKey: 'neon-bay',
    hazards: undefined,
    tutorial: undefined,
    field: [],
    trial: {
      ghosts: [
        { kind: 'dev', data: ghost(93.6) },
        { kind: 'rival', data: ghost(93.5) },
      ],
      hud: { medalTimes: { gold: 93.6, silver: 97.3, bronze: 102.8 }, held: 'gold', bestLaps: null, rival: { pilot, laps } },
    },
  };
}

describe('the race session key (GD_REVIEW F3)', () => {
  it('the same setup gives the same key', () => {
    expect(sessionKey(trial('VEGA'), 'p1', false)).toBe(sessionKey(trial('VEGA'), 'p1', false));
  });

  it("a rival with the same total but another name or other laps is a new race (the HUD shows the rival's name)", () => {
    const a = sessionKey(trial('VEGA'), 'p1', false);
    expect(sessionKey(trial('NOVA'), 'p1', false)).not.toBe(a);
    expect(sessionKey(trial('VEGA', [30, 32, 31.5]), 'p1', false)).not.toBe(a);
  });

  it('the profile, the cup flag and the medal held still count', () => {
    const a = sessionKey(trial('VEGA'), 'p1', false);
    expect(sessionKey(trial('VEGA'), 'p2', false)).not.toBe(a);
    expect(sessionKey(trial('VEGA'), 'p1', true)).not.toBe(a);
    const silver = trial('VEGA');
    silver.trial!.hud.held = 'silver';
    expect(sessionKey(silver, 'p1', false)).not.toBe(a);
  });

  it('the laps and a party run count (IMPLEMENTATION §DP.5): 1 and 3 laps on a track are different races', () => {
    const a = sessionKey(trial('VEGA'), 'p1', false);
    expect(sessionKey({ ...trial('VEGA'), laps: 1 }, 'p1', false)).not.toBe(sessionKey({ ...trial('VEGA'), laps: 3 }, 'p1', false));
    const party = trial('VEGA');
    party.trial!.hud.party = true;
    expect(sessionKey(party, 'p1', false)).not.toBe(a);
  });
});
