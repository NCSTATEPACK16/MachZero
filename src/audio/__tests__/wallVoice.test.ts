/**
 * BF step 6 (IMPLEMENTATION §BF.3 decisions 3–6): the scrape (option A, metal) and its sparks shaped live by the
 * slide, panned to the wall's side; the drain whine while energy goes; the wind dip; rivals scrape silently; at most
 * +6 nodes always present. The offline mix test (margins and true peak) is `e2e/wallMix.spec.ts`.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, RaceSnapshot, ShipState } from '../../core/contracts';
import { EventBus, type GameEvents } from '../../core/events';
import { makeCircleTrack, makeShip, placeShip } from '../../game/__tests__/helpers';
import { AudioSystem } from '../AudioSystem';
import { PRESET_LEVELS } from '../mixLevels';
import { PRESET_IDS, PRESETS, renderPreset } from '../sfx/presets';
import { DRAIN_LEVEL, DRAIN_TAIL, drainPitch, SCRAPE_PAN, scrapeShape, WIND_DIP } from '../WallVoice';
import { FakeAudioContext, makeFakeDom } from './fakeAudio';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => FakeAudioContext.reset('running'));

describe('the scrape loop and the sparks (presets)', () => {
  it('render as seamless loops of 1.5 s and 0.5 s', () => {
    const scrape = renderPreset(PRESETS['wall.scrape'], 44100);
    const sparks = renderPreset(PRESETS['wall.sparks'], 44100);
    expect(scrape.length).toBe(Math.round(1.5 * 44100));
    expect(sparks.length).toBe(Math.round(0.5 * 44100));
    for (const b of [scrape, sparks]) {
      expect(b.every(Number.isFinite)).toBe(true);
      // The seam: the step from the last sample to the first is no bigger than the loop's usual steps.
      let maxStep = 0;
      for (let i = 1; i < b.length; i++) maxStep = Math.max(maxStep, Math.abs(b[i] - b[i - 1]));
      expect(Math.abs(b[0] - b[b.length - 1])).toBeLessThanOrEqual(maxStep);
    }
  });
});

describe('the scrape follows the slide', () => {
  it('rises in level, rate, brightness and sparks with the slide; silent with none', () => {
    expect(scrapeShape(0)).toMatchObject({ level: 0, sparks: 0 });
    const s = [30, 60, 100, 140].map(scrapeShape);
    for (let i = 1; i < s.length; i++) {
      expect(s[i].level).toBeGreaterThan(s[i - 1].level);
      expect(s[i].rate).toBeGreaterThan(s[i - 1].rate);
      expect(s[i].cutoff).toBeGreaterThan(s[i - 1].cutoff);
      expect(s[i].sparks).toBeGreaterThan(s[i - 1].sparks);
    }
    expect(s[3].level).toBe(1);
    expect(s[3].rate).toBeCloseTo(1.2, 9);
    expect(s[3].sparks).toBeCloseTo(1, 9);
    expect(scrapeShape(70).sparks).toBeCloseTo(0.25, 9); // the square of the slide
    expect(s[0].rate).toBeGreaterThanOrEqual(0.85);
  });

  it('pitches the drain by the energy left: falling as the bar empties', () => {
    expect(drainPitch(1)).toBe(1160);
    expect(drainPitch(0)).toBe(260);
    expect(drainPitch(0.5)).toBe(710);
  });
});

describe('RaceSounds: the wall voice in a race', () => {
  function setup() {
    const dom = makeFakeDom();
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', dom.document);
    vi.stubGlobal('navigator', dom.navigator);
    const audio = new AudioSystem();
    dom.fire('pointerdown');
    const ac = FakeAudioContext.instances.at(-1)!;
    const nodesBefore = audio.engine.nodeCount;
    for (const id of PRESET_IDS) audio.bank.addRendered(id, new Float32Array(441).fill(0.5), 44100);
    const track = makeCircleTrack();
    const player = makeShip(0, true);
    const rival = makeShip(1, false);
    placeShip(player, track, 0.1);
    placeShip(rival, track, 0.1, 15);
    player.velocity.copy(track.sampleAt(0.1).forward).multiplyScalar(140);
    player.status = 'racing';
    const ships: ShipState[] = [player, rival];
    const race = { state: 'racing', player, ships } as unknown as RaceSnapshot;
    const ctx: FrameContext = { dt: 1 / 40, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships, player, track, race };
    const bus = new EventBus<GameEvents>();
    audio.attach(bus);
    const slide = (shipId: number, speed: number, side: -1 | 1, impact = 0) =>
      bus.emit('ship:railHit', { shipId, point: new THREE.Vector3(), normal: new THREE.Vector3(), intensity: 0.4, impact, slide: speed, damage: 0.05, side });
    const step = (seconds = 1 / 40) => {
      ctx.dt = seconds;
      ac.currentTime += seconds;
      audio.update(ctx);
    };
    const wall = () => audio.race.wallVoice!.debug();
    return { audio, ac, player, ctx, slide, step, wall, nodesBefore };
  }

  it('builds the panner and starts the loops at the first contact: at most +6 nodes always present', () => {
    const { audio, slide, step, wall } = setup();
    step();
    const before = audio.engine.nodeCount;
    expect(wall().looping).toBe(false);
    step();
    expect(audio.engine.nodeCount).toBe(before); // no contact, nothing more
    slide(0, 50, 1);
    step();
    expect(wall().looping).toBe(true);
    // The scrape's filter and gain and the sparks' gain (built with the race sounds), then the panner and the two
    // loops: 6 nodes in all, for the race. v1's scrape (noise, band-pass, gain) is gone: 3 more than before BF.
    expect(audio.engine.nodeCount - before).toBe(3);
    slide(0, 50, 1);
    step();
    expect(audio.engine.nodeCount - before).toBe(3);
  });

  it('a 140 m/s slide on the right wall: full scrape panned right, sparks, a brighter filter; the wind dips', () => {
    const { audio, slide, step, wall } = setup();
    step();
    const windBefore = audio.race.debugWind();
    slide(0, 140, 1);
    step();
    const w = wall();
    expect(w.gain).toBeCloseTo(PRESET_LEVELS['wall.scrape'], 9);
    expect(w.sparks).toBeCloseTo(PRESET_LEVELS['wall.sparks'], 9);
    expect(w.pan).toBeCloseTo(SCRAPE_PAN, 9);
    expect(w.rate).toBeCloseTo(1.2, 9);
    expect(w.cutoff).toBeCloseTo(scrapeShape(140).cutoff, 9);
    expect(audio.race.debugWind()).toBeCloseTo(windBefore * (1 - WIND_DIP), 6);
    // The left wall pans left; a slower slide is quieter and duller.
    slide(0, 60, -1);
    step();
    expect(wall().pan).toBeCloseTo(-SCRAPE_PAN, 9);
    expect(wall().gain).toBeCloseTo(PRESET_LEVELS['wall.scrape'] * scrapeShape(60).level, 9);
    expect(wall().cutoff).toBeLessThan(w.cutoff);
  });

  it('holds the scrape 120 ms after the last event, then releases; the wind comes back', () => {
    const { audio, slide, step, wall } = setup();
    step();
    const windFull = audio.race.debugWind();
    slide(0, 120, 1);
    step(0.05); // the event is handled at this frame
    expect(wall().gain).toBeGreaterThan(0);
    step(0.05); // 0.05 s after
    step(0.05); // 0.1 s after: held
    expect(wall().gain).toBeGreaterThan(0);
    step(0.05); // 0.15 s after: released
    expect(wall().gain).toBe(0);
    expect(wall().sparks).toBe(0);
    expect(audio.race.debugWind()).toBeCloseTo(windFull, 6);
  });

  it("plays no scrape or drain for a rival's slide (Q8)", () => {
    const { slide, step, wall } = setup();
    step();
    slide(1, 140, 1, 0);
    step();
    expect(wall().gain).toBe(0);
    expect(wall().drain).toBe(false);
  });

  it('the drain: on while energy goes, pitched by the energy left; its oscillators stop 0.3 s after it falls silent', () => {
    const { audio, player, slide, step, wall } = setup();
    step();
    const max = player.def.stats.energyMax;
    player.energy = max * 0.7;
    step();
    expect(wall().drain).toBe(false);
    // A first touch with no energy lost: the scrape's panner and loops are built, no drain.
    slide(0, 50, 1);
    step();
    step(0.2);
    expect(wall().drain).toBe(false);
    const nodes = audio.engine.nodeCount;
    // Losing 6 energy a second while sliding: the drain at full after its 50 ms smoothing.
    for (let i = 0; i < 12; i++) {
      slide(0, 100, 1);
      player.energy -= 6 / 40;
      step();
    }
    const d = wall();
    expect(d.drain).toBe(true);
    expect(d.drainGain).toBeGreaterThan(DRAIN_LEVEL * 0.95);
    expect(d.drainGain).toBeLessThanOrEqual(DRAIN_LEVEL);
    // Within ParamSender's 0.3% (a smaller change is not sent again).
    expect(Math.abs(d.drainPitch! / drainPitch(player.energy / max) - 1)).toBeLessThanOrEqual(0.003);
    expect(audio.engine.nodeCount).toBe(nodes + 9);
    // Off the wall: it fades with its 50 ms smoothing (under 1% within 0.25 s), then the oscillators go after DRAIN_TAIL.
    for (let t = 0; t < 0.25; t += 1 / 40) step();
    expect(wall().drainGain).toBe(0);
    expect(wall().drain).toBe(true);
    for (let t = 0; t < DRAIN_TAIL + 0.05; t += 1 / 40) step();
    expect(wall().drain).toBe(false);
    expect(audio.engine.nodeCount).toBe(nodes);
  });

  it('an impact bursts the drain even with no energy loss yet', () => {
    const { slide, step, wall } = setup();
    step();
    slide(0, 50, 1, 30);
    step();
    expect(wall().drain).toBe(true);
    expect(wall().drainGain).toBeGreaterThan(0);
  });

  it('silences the scrape and the drain on pause, and after the race', () => {
    const { audio, ctx, player, slide, step, wall } = setup();
    step();
    player.energy = 50;
    slide(0, 140, 1, 30);
    step();
    expect(wall().gain).toBeGreaterThan(0);
    (ctx.race as { state: string }).state = 'paused';
    step();
    expect(wall().gain).toBe(0);
    expect(wall().drainGain).toBe(0);
    (ctx.race as { state: string }).state = 'racing';
    step();
    slide(0, 140, 1);
    step();
    expect(wall().gain).toBeGreaterThan(0);
    audio.race.detach();
    expect(wall().gain).toBe(0);
  });
});
