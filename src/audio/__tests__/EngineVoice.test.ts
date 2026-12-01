/**
 * M6d step 1: the player's engine voice per class (IMPLEMENTATION §M6d), against the fake context. Balanced is v1's
 * engine: its layers, pitch and filter are v1's numbers (below), and until M6d removed v1's graph a test held its
 * whole log, call for call, to v1's (with the v1 golden test).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, Loadout, RaceSnapshot, ShipState } from '../../core/contracts';
import { CONFIG } from '../../core/config';
import { EventBus, type GameEvents } from '../../core/events';
import { makeCircleTrack, makeShip, placeShip } from '../../game/__tests__/helpers';
import { AudioSystem } from '../AudioSystem';
import { ENGINE_CLASSES, engineClassOf, type EngineClass } from '../EngineVoice';
import { FakeAudioContext, makeFakeDom, type FakeAudioNode } from './fakeAudio';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => FakeAudioContext.reset('running'));

const CHASSIS: Record<EngineClass, string> = { light: 'dart', balanced: 'comet', heavy: 'titan' };

export function withClass(ship: ShipState, cls: EngineClass | null): ShipState {
  if (cls === null) return ship;
  const loadout = { chassisId: CHASSIS[cls] } as Loadout;
  return Object.assign(ship, { def: { ...ship.def, loadout } });
}

/** A race with the player at `speed` m/s and full throttle; `frames` updates at 30 fps. */
export function race(opts: { cls?: EngineClass | null; speed?: number }) {
  const dom = makeFakeDom();
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.document);
  vi.stubGlobal('navigator', dom.navigator);
  const audio = new AudioSystem();
  dom.fire('pointerdown');
  const ac = FakeAudioContext.instances.at(-1)!;
  const track = makeCircleTrack();
  const player = withClass(makeShip(0, true), opts.cls ?? null);
  placeShip(player, track, 0.1);
  player.status = 'racing';
  player.speed = opts.speed ?? 70;
  player.lastControls.throttle = 1;
  const ships: ShipState[] = [player];
  const r = { state: 'racing', player, ships } as unknown as RaceSnapshot;
  const ctx: FrameContext = { dt: 1 / 30, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships, player, track, race: r };
  const bus = new EventBus<GameEvents>();
  audio.attach(bus);
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) {
      ac.currentTime += 1 / 30;
      audio.update(ctx);
    }
  };
  return { audio, ac, ctx, player, frames };
}

/** v1's numbers at a speed and full throttle. */
const v1At = (speed: number) => {
  const ratio = Math.min(speed / CONFIG.TOP_SPEED, 1.4);
  return { base: 46 + 150 * Math.min(ratio, 1) + 42 * Math.max(0, ratio - 1) + 14, cutoff: 260 + 2300 * Math.min(ratio, 1.2) + 700 };
};

const oscs = (n: readonly FakeAudioNode[]) => n.filter((x) => x.kind === 'Oscillator');

describe('the engine voice per class', () => {
  it('reads the class from the chassis; no loadout is Balanced', () => {
    expect(engineClassOf({})).toBe('balanced');
    expect(engineClassOf({ loadout: { chassisId: 'wisp' } as Loadout })).toBe('light');
    expect(engineClassOf({ loadout: { chassisId: 'bastion' } as Loadout })).toBe('heavy');
    expect(engineClassOf({ loadout: { chassisId: 'arrow' } as Loadout })).toBe('balanced');
  });

  for (const cls of ['light', 'balanced', 'heavy'] as const) {
    it(`${cls}: its layers, pitch and filter at 70 m/s`, () => {
      const { audio, frames } = race({ cls });
      frames(3);
      const voice = audio.race.engineVoice!;
      expect(voice.cls).toBe(cls);
      const nodes = voice.debugNodes() as unknown as { oscs: FakeAudioNode[]; boost: FakeAudioNode; filter: FakeAudioNode; shaper: FakeAudioNode | null; gain: FakeAudioNode };
      const def = ENGINE_CLASSES[cls];
      const v1 = v1At(70);
      // The layers: types, detunes and levels.
      expect(nodes.oscs.map((o) => [o.prop('type'), o.param('detune').value])).toEqual(def.layers.map((l) => [l.type, l.detune]));
      const levels = nodes.oscs.map((o) => [...o.outputs][0].param('gain').value);
      expect(levels).toEqual(def.layers.map((l) => l.level));
      for (const o of nodes.oscs) expect(o.param('frequency').value).toBeCloseTo(v1.base * def.pitch, 6);
      expect(nodes.boost.param('frequency').value).toBeCloseTo(v1.base * def.pitch * 2.01, 6);
      expect(nodes.filter.param('frequency').value).toBeCloseTo(v1.cutoff * def.cutoff, 6);
      expect(nodes.filter.param('Q').value).toBe(def.q);
      // Heavy: a drive after the filter; the others go straight to the gain.
      if (cls === 'heavy') {
        expect(nodes.shaper).not.toBeNull();
        expect([...nodes.filter.outputs]).toEqual([nodes.shaper]);
        expect([...nodes.shaper!.outputs]).toEqual([nodes.gain]);
      } else {
        expect(nodes.shaper).toBeNull();
        expect([...nodes.filter.outputs]).toEqual([nodes.gain]);
      }
    });
  }

  it('Light is +5 semitones with no sub square; Heavy −4 with the sub at 0.55', () => {
    expect(ENGINE_CLASSES.light.pitch).toBeCloseTo(1.335, 3);
    expect(ENGINE_CLASSES.heavy.pitch).toBeCloseTo(0.794, 3);
    expect(ENGINE_CLASSES.light.layers.some((l) => l.type === 'square')).toBe(false);
    expect(ENGINE_CLASSES.heavy.layers.find((l) => l.type === 'square')?.level).toBe(0.55);
    expect(ENGINE_CLASSES.balanced.layers).toEqual([
      { type: 'sawtooth', detune: 0, level: 0.5 },
      { type: 'sawtooth', detune: 14, level: 0.4 },
      { type: 'square', detune: -1194, level: 0.32 },
    ]);
  });

  it('a new class between races replaces the voice and lets the old one go', () => {
    const { audio, ac, player, frames } = race({ cls: 'balanced' });
    frames(2);
    const old = audio.race.engineVoice!;
    const nodes = audio.engine.nodeCount;
    withClass(player, 'heavy');
    frames(2);
    expect(audio.race.engineVoice!.cls).toBe('heavy');
    expect(audio.race.engineVoice).not.toBe(old);
    // The old oscillators were told to stop; when they end their nodes go.
    for (const o of oscs(old.debugNodes().all as unknown as FakeAudioNode[])) o.onended?.();
    expect(audio.engine.nodeCount).toBe(nodes + 1); // Heavy has a drive node more than Balanced
    void ac;
  });
});
