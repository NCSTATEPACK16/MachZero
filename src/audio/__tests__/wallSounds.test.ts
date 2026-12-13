/**
 * BF step 5 (IMPLEMENTATION §BF.3 decision 2): the wall impact tiers. The presets offline (each tier's true peak, the
 * loudness order tap < knock < slam, the variants differ), the tier thresholds, and RaceSounds playing them: the tier
 * by closing speed, the variants in turn, one impact per ship every 0.08 s unless the new one is a higher tier, rivals
 * knocks and slams only, a slide plays no impact.
 */
import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, RaceSnapshot, ShipState } from '../../core/contracts';
import { EventBus, type GameEvents } from '../../core/events';
import { WALL_KNOCK_MIN, WALL_SLAM_MIN, wallTier } from '../../core/wallTiers';
import { makeCircleTrack, makeShip, placeShip } from '../../game/__tests__/helpers';
import { AudioSystem } from '../AudioSystem';
import { lufs, toDb, truePeak } from '../dsp/loudness';
import { PRESET_LEVELS } from '../mixLevels';
import { PRESET_IDS, PRESETS, renderPreset } from '../sfx/presets';
import { WALL_SOUNDS } from '../soundTable';
import { FakeAudioContext, makeFakeDom } from './fakeAudio';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => FakeAudioContext.reset('running'));

const SR = 44100;
const TIERS = ['tap', 'knock', 'slam'] as const;

describe('the wall impact presets (offline)', () => {
  const rendered = new Map<string, Float32Array>();
  const render = (id: keyof typeof PRESETS) => {
    let r = rendered.get(id);
    if (!r) rendered.set(id, (r = renderPreset(PRESETS[id], SR)));
    return r;
  };
  /** The sound at its playback level (the tier's top gain). */
  const atLevel = (id: keyof typeof PRESETS) => {
    const r = render(id);
    const k = PRESET_LEVELS[id];
    return r.map((v) => v * k);
  };

  it('has three variants per tier, each a preset with a level', () => {
    for (const t of TIERS) {
      expect(WALL_SOUNDS[t]).toHaveLength(3);
      for (const id of WALL_SOUNDS[t]) {
        expect(PRESET_IDS).toContain(id);
        expect(PRESET_LEVELS[id]).toBe(PRESET_LEVELS[WALL_SOUNDS[t][0]]);
      }
    }
  });

  it('keeps the tiers 4 dB apart in level, the slam the loudest (the master holds its peak: wallMix.spec)', () => {
    const level = (t: (typeof TIERS)[number]) => toDb(PRESET_LEVELS[WALL_SOUNDS[t][0]]);
    expect(level('knock') - level('tap')).toBeCloseTo(4, 0);
    expect(level('slam') - level('knock')).toBeCloseTo(4, 0);
    for (const t of TIERS) for (const id of WALL_SOUNDS[t]) expect(Number.isFinite(toDb(truePeak([atLevel(id)]))), id).toBe(true);
  });

  it('orders the loudness tap < knock < slam, at least 2 LU apart', () => {
    const loud = TIERS.map((t) => Math.max(...WALL_SOUNDS[t].map((id) => lufs([atLevel(id)], SR))));
    const quiet = TIERS.map((t) => Math.min(...WALL_SOUNDS[t].map((id) => lufs([atLevel(id)], SR))));
    expect(quiet[1] - loud[0]).toBeGreaterThan(2);
    expect(quiet[2] - loud[1]).toBeGreaterThan(2);
  });

  it('makes the variants differ (clang pitch and phases), the slam longest', () => {
    for (const t of TIERS) {
      const [a, b, c] = WALL_SOUNDS[t].map((id) => render(id));
      for (const [x, y] of [[a, b], [b, c], [a, c]]) {
        const n = Math.min(x.length, y.length);
        let dot = 0;
        let xx = 0;
        let yy = 0;
        for (let i = 0; i < n; i++) {
          dot += x[i] * y[i];
          xx += x[i] * x[i];
          yy += y[i] * y[i];
        }
        expect(dot / Math.sqrt(xx * yy), t).toBeLessThan(0.95);
      }
    }
    expect(render(WALL_SOUNDS.tap[0]).length).toBeLessThan(render(WALL_SOUNDS.knock[0]).length);
    expect(render(WALL_SOUNDS.knock[0]).length).toBeLessThan(render(WALL_SOUNDS.slam[0]).length);
  });
});

describe('the tiers (step 0 audit: taps the majority, slams under 5%)', () => {
  it('reads the tier from the closing speed', () => {
    expect(wallTier(0)).toBeNull();
    expect(wallTier(0.9)).toBe('tap');
    expect(wallTier(WALL_KNOCK_MIN - 0.01)).toBe('tap');
    expect(wallTier(WALL_KNOCK_MIN)).toBe('knock');
    expect(wallTier(WALL_SLAM_MIN - 0.01)).toBe('knock');
    expect(wallTier(WALL_SLAM_MIN)).toBe('slam');
    expect(wallTier(150)).toBe('slam');
    expect(WALL_KNOCK_MIN).toBe(10);
    expect(WALL_SLAM_MIN).toBe(54);
  });
});

describe('RaceSounds plays the tiers', () => {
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
    const rival = makeShip(1, false);
    placeShip(player, track, 0.1);
    placeShip(rival, track, 0.1, 15);
    player.status = 'racing';
    const ships: ShipState[] = [player, rival];
    const race = { state: 'racing', player, ships } as unknown as RaceSnapshot;
    const ctx: FrameContext = { dt: 1 / 60, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships, player, track, race };
    const bus = new EventBus<GameEvents>();
    audio.attach(bus);
    const hit = (shipId: number, impact: number, slide = 40) =>
      bus.emit('ship:railHit', { shipId, point: new THREE.Vector3(), normal: new THREE.Vector3(), intensity: 0.5, impact, slide, damage: 0.1, side: 1 });
    const step = (seconds: number) => {
      ac.currentTime += seconds;
      audio.update(ctx);
    };
    const walls = () => audio.debug().played.filter((id) => id.startsWith('wall.') || id === 'hit.rail');
    return { audio, hit, step, walls };
  }

  it('plays the tier of each impact, the variants in turn, and nothing for a slide', () => {
    const { hit, step, walls } = setup();
    hit(0, 0); // a slide
    step(0.1);
    expect(walls()).toEqual([]);
    for (const v of [3, 5, 7, 4]) {
      hit(0, v);
      step(0.1);
    }
    hit(0, 20);
    step(0.1);
    hit(0, 80);
    step(0.1);
    expect(walls()).toEqual(['wall.tap', 'wall.tap.2', 'wall.tap.3', 'wall.tap', 'wall.knock', 'wall.slam']);
  });

  it('spaces impacts 0.08 s per ship, unless the new one is a higher tier', () => {
    const { hit, step, walls } = setup();
    hit(0, 5);
    step(0.03);
    hit(0, 6); // a tap 0.03 s later: dropped
    step(0.03);
    hit(0, 30); // a knock: plays at once
    step(0.03);
    hit(0, 30); // a knock again 0.03 s later: dropped
    step(0.03);
    hit(0, 70); // a slam: plays
    step(0.1);
    hit(0, 5); // 0.1 s later: a tap plays again
    step(0.1);
    expect(walls()).toEqual(['wall.tap', 'wall.knock', 'wall.slam', 'wall.tap.2']);
  });

  it('plays rivals knocks and slams only (Q8), and no more hit.rail', () => {
    const { hit, step, walls } = setup();
    hit(1, 5);
    step(0.1);
    hit(1, 30);
    step(0.1);
    hit(1, 90);
    step(0.1);
    expect(walls()).toEqual(['wall.knock', 'wall.slam']);
  });
});
