/**
 * The 2.1 release (IMPLEMENTATION §R21): the live site ran save v9 with `expansion` off, so a player saw five worlds,
 * one cup and four part slots. The same save under 2.1 keeps everything it had and gains the new content in the right
 * places: the tour runs on to the three new worlds (Tempest Spire opens for whoever cleared Orbital Ring), the Storm
 * Cup and the championship appear, and the Aero slot shows with its stock part fitted.
 */
import { describe, expect, it } from 'vitest';
import { FEATURE_DEFAULTS } from '../../../core/features';
import { availableCups, cupById, cupUnlocked } from '../../../content/cups';
import { worldsFor } from '../../../content/worlds';
import { SaveStore, type StorageLike } from '../../../save/SaveStore';
import { SAVE_KEY, createProfile, defaultSettings } from '../../../save/schema';
import { chipsFor, hangarSlots } from '../../../ui/hangarModel';
import { tourWorlds, worldUnlocked } from '../WorldTour';

function load(save: unknown) {
  const map = new Map<string, string>([[SAVE_KEY, JSON.stringify(save)]]);
  const storage: StorageLike = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
  return new SaveStore(storage).load();
}

const FIVE = ['neon-bay', 'sunset-mesa', 'cryo-station', 'jade-ruins', 'orbital-ring'];

/** A profile as the live site (save v9, `expansion` off) wrote it: the five 2.0 worlds cleared on Pilot, the Neon Cup won. */
function liveProfile(cleared: string[] = FIVE) {
  const p = createProfile('veteran', 4, 'classic');
  return {
    ...p,
    credits: 8_200,
    owned: { ...p.owned, engine: ['0', '1a', '2a'], booster: ['0', '1a'] },
    loadout: { ...p.loadout, chassisId: 'arrow', parts: { ...p.loadout.parts, engine: 2, booster: 1 } },
    records: { 'orbital-ring': { bestLap: 36.2 } },
    stats: { races: 41, wins: 12 },
    trophies: { neon: ['rookie', 'pilot'] },
    tour: { granted: [], trophies: Object.fromEntries(cleared.map((id) => [id, ['rookie', 'pilot']])) },
    tutorialDone: true,
  };
}

const loadOne = (p: ReturnType<typeof liveProfile>) =>
  load({ version: 9, profiles: [p], activeProfileId: p.id, settings: defaultSettings() }).profiles[0];

describe('MachZero 2.1: a save from the live site (expansion off) under 2.1', () => {
  const features = FEATURE_DEFAULTS;

  it('the tour runs through all eight worlds; clearing Orbital Ring has opened Tempest Spire, and only it', () => {
    const worlds = tourWorlds(features);
    expect(worlds.map((w) => w.id)).toEqual([...FIVE, 'tempest-spire', 'cinder-forge', 'abyss-line']);
    const q = loadOne(liveProfile());
    expect(worlds.map((w) => worldUnlocked(q.tour, w.id, worlds))).toEqual([true, true, true, true, true, true, false, false]);
    // Nothing it had is lost.
    expect(q.credits).toBe(8_200);
    expect(q.owned.engine).toEqual(['0', '1a', '2a']);
    expect(q.loadout).toMatchObject({ chassisId: 'arrow', parts: { engine: 2, booster: 1 } });
    expect(q.records['orbital-ring']).toEqual({ bestLap: 36.2 });
    expect(q.stats).toEqual({ races: 41, wins: 12 });
    expect(q.trophies).toEqual({ neon: ['rookie', 'pilot'] });
  });

  it('a save part-way along the tour still sees the new worlds locked', () => {
    const worlds = tourWorlds(features);
    const q = loadOne(liveProfile(['neon-bay', 'sunset-mesa']));
    expect(worlds.map((w) => worldUnlocked(q.tour, w.id, worlds))).toEqual([true, true, true, false, false, false, false, false]);
  });

  it('the Storm Cup shows beside the Neon Cup (so the championship card does), and opens once Abyss Line is cleared', () => {
    const cups = availableCups(worldsFor(features));
    expect(cups.map((c) => c.id)).toEqual(['neon', 'storm']);
    const storm = cupById('storm')!;
    const q = loadOne(liveProfile());
    expect(cupUnlocked(cupById('neon')!, q)).toBe(true);
    expect(cupUnlocked(storm, q)).toBe(false);
    expect(cupUnlocked(storm, loadOne(liveProfile([...FIVE, 'tempest-spire', 'cinder-forge', 'abyss-line'])))).toBe(true);
  });

  it('the hangar shows the Aero slot, with the stock part fitted on a ship that never had one', () => {
    expect(hangarSlots(features.expansion)).toEqual(['engine', 'booster', 'stabilizer', 'hull', 'aero']);
    const q = loadOne(liveProfile());
    expect(q.owned.aero).toEqual(['0']);
    const chips = chipsFor(q.loadout, features.expansion);
    expect(chips.map((c) => c.slot)).toEqual(['engine', 'booster', 'stabilizer', 'hull', 'aero']);
    expect(chips[4]).toMatchObject({ tier: 0, variant: 'a' });
    expect(chips[0]).toMatchObject({ tier: 2, variant: 'a' });
  });
});
