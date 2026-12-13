/**
 * BF step 8 (IMPLEMENTATION §BF.4): the health warning. The tiers with their hysteresis, the bar's hue, the sting
 * and klaxon presets offline, and a scripted energy curve through RaceSounds (40 → 22 → 9 → the pit → 35%): exactly one
 * sting, the right klaxon per tier at its pace, none in the pit, the paused race or after the finish.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, RaceSnapshot, ShipState } from '../../core/contracts';
import { CONFIG } from '../../core/config';
import { CRITICAL_ENERGY_THRESHOLD, energyHue, nextEnergyTier, type EnergyTier } from '../../core/energyWarning';
import { EventBus, type GameEvents } from '../../core/events';
import { makeCircleTrack, makeShip, placeShip } from '../../game/__tests__/helpers';
import { AudioSystem } from '../AudioSystem';
import { lufs, toDb, truePeak } from '../dsp/loudness';
import { PRESET_LEVELS } from '../mixLevels';
import { PRESET_RATES } from '../sfx/presetMeta';
import { PRESET_IDS, PRESETS, renderPreset } from '../sfx/presets';
import { WARNING_TWINS } from '../soundTable';
import { FakeAudioContext, makeFakeDom } from './fakeAudio';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => FakeAudioContext.reset('running'));

describe('the energy tiers', () => {
  const walk = (pcts: number[]) => {
    let tier: EnergyTier = 'ok';
    return pcts.map((p) => (tier = nextEnergyTier(tier, p)));
  };

  it('low below 25%, critical below 10% (LOW_ENERGY_THRESHOLD unchanged)', () => {
    expect(CONFIG.LOW_ENERGY_THRESHOLD).toBe(25);
    expect(CRITICAL_ENERGY_THRESHOLD).toBe(10);
    expect(walk([60, 25, 24.9])).toEqual(['ok', 'ok', 'low']);
    expect(walk([60, 10, 9.9])).toEqual(['ok', 'low', 'critical']);
  });

  it('holds low to 30% and critical to 13%, so a ship hovering at a line does not chatter', () => {
    expect(walk([24, 26, 29.9, 30])).toEqual(['low', 'low', 'low', 'ok']);
    expect(walk([9, 11, 12.9, 13])).toEqual(['critical', 'critical', 'critical', 'low']);
    expect(walk([9, 24, 10.5, 31])).toEqual(['critical', 'low', 'low', 'ok']);
  });

  it('colours the bar fully red at 25% and below, amber at about 40%, green from 60%', () => {
    expect(energyHue(25)).toBe(0);
    expect(energyHue(10)).toBe(0);
    expect(energyHue(60)).toBe(132);
    expect(energyHue(100)).toBe(132);
    expect(energyHue(40)).toBeGreaterThanOrEqual(48);
    expect(energyHue(40)).toBeLessThanOrEqual(60);
    for (let p = 25; p <= 100; p++) expect(energyHue(p) % 4).toBe(0);
  });
});

describe('the sting and the klaxons (offline)', () => {
  const ids = ['energy.sting', 'energy.klaxon', 'energy.klaxon.critical'] as const;

  it('render at their own 22.05 kHz (they are low-passed under 4.5 kHz), within −1 dBTP at their levels', () => {
    for (const id of ids) {
      expect(PRESET_RATES[id]).toBe(22050);
      expect(PRESETS[id].rate).toBe(22050);
      const b = renderPreset(PRESETS[id], 44100);
      // Rendered at the preset's own rate, whatever the batch's.
      expect(b.length).toBeLessThan(0.8 * 22050);
      const tp = toDb(truePeak([b.map((v) => v * PRESET_LEVELS[id])]));
      expect(tp, id).toBeLessThanOrEqual(-1);
      expect(lufs([b], 22050), id).toBeGreaterThan(-30);
    }
    // The sting is 0.75 s; a klaxon pair is two tones (0.18 s each low, 0.13 s each critical) and its tail.
    expect(renderPreset(PRESETS['energy.sting']).length).toBe(Math.ceil(0.75 * 22050));
    expect(renderPreset(PRESETS['energy.klaxon.critical']).length).toBeLessThan(renderPreset(PRESETS['energy.klaxon']).length);
  });

  it('gives every warning its visual twin (§M6.6)', () => {
    for (const id of ids) expect(WARNING_TWINS[id]?.visual, id).toBeTruthy();
  });
});

describe('RaceSounds: a scripted energy curve', () => {
  function setup() {
    const dom = makeFakeDom();
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', dom.document);
    vi.stubGlobal('navigator', dom.navigator);
    const audio = new AudioSystem();
    dom.fire('pointerdown');
    const ac = FakeAudioContext.instances.at(-1)!;
    for (const id of PRESET_IDS) audio.bank.addRendered(id, new Float32Array(441).fill(0.5), 44100);
    const track = makeCircleTrack();
    const player = makeShip(0, true);
    placeShip(player, track, 0.1);
    player.status = 'racing';
    const ships: ShipState[] = [player];
    const race = { state: 'racing', player, ships } as unknown as RaceSnapshot;
    const ctx: FrameContext = { dt: 1 / 40, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships, player, track, race };
    const bus = new EventBus<GameEvents>();
    audio.attach(bus);
    const max = player.def.stats.energyMax;
    /** Run `seconds` at `pct`% energy; returns the warning sounds played meanwhile, with their times. */
    const hold = (pct: number, seconds: number) => {
      player.energy = (pct / 100) * max;
      const from = audio.debug().played.length;
      const out: Array<[string, number]> = [];
      for (let t = 0; t < seconds - 1e-9; t += 1 / 40) {
        ac.currentTime += 1 / 40;
        audio.update(ctx);
        const played = audio.debug().played;
        for (const id of played.slice(from + out.length)) out.push([id, Math.round(t * 1000) / 1000]);
      }
      return out.filter(([id]) => id.startsWith('energy.') || id === 'alarm.energy');
    };
    return { audio, player, ctx, bus, hold, race: race as { state: string } };
  }

  it('40 → 22 → 9 → the pit → 35%: one sting, the low klaxon every 1.2 s, the critical every 0.6 s, none in the pit', () => {
    const { player, hold, bus } = setup();
    expect(hold(40, 2)).toEqual([]);
    bus.emit('ship:lowEnergy', { shipId: 0 }); // the physics' once-a-race event: no sound of its own now
    const low = hold(22, 3.7);
    expect(low[0][0]).toBe('energy.sting');
    const lowK = low.filter(([id]) => id === 'energy.klaxon').map(([, t]) => t);
    expect(lowK).toHaveLength(3); // at 1.2, 2.4 and 3.6 s
    expect(lowK[1] - lowK[0]).toBeCloseTo(1.2, 1);
    expect(low.filter(([id]) => id === 'energy.sting')).toHaveLength(1);
    const crit = hold(9, 2.5);
    const critK = crit.filter(([id]) => id === 'energy.klaxon.critical').map(([, t]) => t);
    expect(critK.length).toBeGreaterThanOrEqual(4);
    expect(critK[1] - critK[0]).toBeCloseTo(0.6, 1);
    expect(crit.some(([id]) => id === 'energy.klaxon' || id === 'energy.sting')).toBe(false);
    // The pit: energy filling, at 12% and then 20%: silence.
    player.inPit = true;
    expect(hold(12, 1.5)).toEqual([]);
    expect(hold(20, 1.5)).toEqual([]);
    player.inPit = false;
    // Out at 35%: back above 30%, no alarm; no second sting until it goes red again.
    expect(hold(35, 2)).toEqual([]);
    const again = hold(24, 0.5);
    expect(again.map(([id]) => id)).toEqual(['energy.sting']);
  });

  it('a ship hovering at 25% stings once; v1 alarm.energy never plays', () => {
    const { hold } = setup();
    const all = [...hold(26, 1), ...hold(24, 1), ...hold(26, 1), ...hold(24.5, 1), ...hold(28, 1), ...hold(24, 1)];
    expect(all.filter(([id]) => id === 'energy.sting')).toHaveLength(1);
    expect(all.some(([id]) => id === 'alarm.energy')).toBe(false);
  });

  it('is silent while paused, in the countdown, after the finish and once retired', () => {
    for (const state of ['paused', 'countdown', 'finished', 'retired'] as const) {
      const { hold, race, player } = setup();
      if (state === 'finished' || state === 'retired') player.status = state;
      else race.state = state;
      expect(hold(8, 2), state).toEqual([]);
    }
  });

  it('plays the sting with the warning duck on the music', () => {
    const { audio, hold } = setup();
    const warn = vi.fn();
    audio.race.music = { countdown: () => undefined, warning: warn };
    hold(22, 0.1);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

