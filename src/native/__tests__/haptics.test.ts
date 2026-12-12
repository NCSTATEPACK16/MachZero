import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../../core/events';
import { MIN_GAP_MS, bindHaptics } from '../haptics';

describe('bindHaptics', () => {
  it("taps only for the player's own events, scaled by intensity, rate-limited except a KO", () => {
    const bus = new EventBus<GameEvents>();
    const fired: string[] = [];
    let t = 0;
    const off = bindHaptics(bus, 0, (s) => fired.push(s), () => t);
    const p = new THREE.Vector3();
    bus.emit('ship:boost', { shipId: 3 });
    bus.emit('ship:boost', { shipId: 0 });
    t += MIN_GAP_MS / 2;
    bus.emit('ship:railHit', { shipId: 0, point: p, normal: p, intensity: 0.9, impact: 70, slide: 60, damage: 2, side: 1 }); // too soon after the boost
    t += MIN_GAP_MS;
    bus.emit('ship:railHit', { shipId: 0, point: p, normal: p, intensity: 0.1, impact: 0, slide: 10, damage: 0, side: 1 }); // a graze: nothing
    bus.emit('ship:railHit', { shipId: 0, point: p, normal: p, intensity: 0.9, impact: 70, slide: 60, damage: 2, side: 1 });
    bus.emit('ship:destroyed', { shipId: 0, position: p }); // a KO always lands
    expect(fired).toEqual(['medium', 'heavy', 'heavy']);
    off();
    t += 1000;
    bus.emit('ship:boost', { shipId: 0 });
    expect(fired).toHaveLength(3);
  });
});

describe('bindHaptics: the wall tiers (BF.3 decision 7)', () => {
  const rail = (impact: number, slide: number, shipId = 0) =>
    ({ shipId, point: new THREE.Vector3(), normal: new THREE.Vector3(), intensity: 0.5, impact, slide, damage: 0.1, side: 1 }) as const;

  it('taps light, medium and heavy for a tap, a knock and a slam', () => {
    const bus = new EventBus<GameEvents>();
    const fired: string[] = [];
    let t = 0;
    bindHaptics(bus, 0, (s) => fired.push(s), () => t);
    for (const impact of [5, 30, 80]) {
      bus.emit('ship:railHit', rail(impact, 20));
      t += 200;
    }
    bus.emit('ship:railHit', rail(80, 20, 2)); // a rival's slam: nothing
    expect(fired).toEqual(['light', 'medium', 'heavy']);
  });

  it('ticks lightly every 120 ms while the slide is over 40 m/s, never under it', () => {
    const bus = new EventBus<GameEvents>();
    const fired: number[] = [];
    let t = 1000;
    bindHaptics(bus, 0, () => fired.push(t), () => t);
    // A second along the wall at 100 m/s: events at 15 a second, as the physics sends them.
    for (let i = 0; i < 15; i++) {
      bus.emit('ship:railHit', rail(0, 100));
      t += 1000 / 15;
    }
    expect(fired.length).toBeGreaterThanOrEqual(7);
    expect(fired.length).toBeLessThanOrEqual(9);
    for (let i = 1; i < fired.length; i++) expect(fired[i] - fired[i - 1]).toBeGreaterThanOrEqual(120);
    const n = fired.length;
    for (let i = 0; i < 15; i++) {
      bus.emit('ship:railHit', rail(0, 35));
      t += 1000 / 15;
    }
    expect(fired).toHaveLength(n);
  });
});

describe('tapUi (IMPLEMENTATION §M7b)', () => {
  it('ticks lightly per press, at most one per 60 ms, and nothing when haptics are off', async () => {
    const { setHapticsEnabled, tapUi } = await import('../haptics');
    const fired: string[] = [];
    const fire = (s: string) => fired.push(s);
    let t = 10_000;
    tapUi(fire, () => t);
    t += MIN_GAP_MS / 2;
    tapUi(fire, () => t);
    t += MIN_GAP_MS;
    tapUi(fire, () => t);
    expect(fired).toEqual(['light', 'light']);
    setHapticsEnabled(false);
    t += 1000;
    tapUi(fire, () => t);
    const bus = new EventBus<GameEvents>();
    const raceFired: string[] = [];
    bindHaptics(bus, 0, (s) => raceFired.push(s), () => t);
    bus.emit('ship:boost', { shipId: 0 });
    expect(fired).toHaveLength(2);
    expect(raceFired).toEqual([]);
    setHapticsEnabled(true);
  });
});
