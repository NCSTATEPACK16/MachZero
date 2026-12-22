/**
 * The race session key (App.ensureSession): two setups with the same key are the same race, and the built session
 * is reused. Everything a session bakes in at build time belongs in it.
 */
import type { RaceSetup } from './RaceSession';

export type KeyedSetup = Pick<RaceSetup, 'trackKey' | 'hazards' | 'trial' | 'tutorial' | 'field' | 'laps'>;

export function sessionKey(setup: KeyedSetup, profileId: string | null, cupRace: boolean): string {
  // A trial: the ghosts, the medal held and the rival (its name is on TARGET, the splits and its tag: GD_REVIEW F3).
  // A party run (DP.5) shows SET THE TIME on TARGET, and its laps (1 or 3) are baked into the race.
  const trial = setup.trial ? [setup.trial.ghosts.map((g) => [g.kind, g.data.totalTime]), setup.trial.hud.held, setup.trial.hud.rival ?? null, setup.trial.hud.party === true] : null;
  return JSON.stringify([setup.trackKey, profileId, setup.hazards?.mode, cupRace, setup.laps ?? null, trial, setup.tutorial ? [setup.tutorial.hasItem, setup.tutorial.hud.labels] : null, setup.field.map((d) => [d.name, d.tier, d.loadout, d.gridIndex])]);
}
