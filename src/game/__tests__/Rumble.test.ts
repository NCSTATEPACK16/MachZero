import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus } from '../../core/events';
import type { GameEvents } from '../../core/events';
import { Rumble, RUMBLE } from '../Rumble';

function rig() {
  const bus = new EventBus<GameEvents>();
  const played: [number, number, number][] = [];
  let t = 0;
  const r = new Rumble((s, w, ms) => played.push([s, w, ms]), () => t);
  r.attach(bus, 0);
  return { bus, played, r, tick: (ms: number) => (t += ms) };
}
const v = () => new THREE.Vector3();

describe('Rumble', () => {
  it("rumbles on the player's hits, boosts, big landings and item hits, never on a rival's", () => {
    const { bus, played, tick } = rig();
    bus.emit('ship:railHit', { shipId: 3, point: v(), normal: v(), intensity: 1, impact: 80, slide: 50, damage: 2, side: 1 });
    bus.emit('ship:boost', { shipId: 2 });
    expect(played).toHaveLength(0);
    bus.emit('ship:railHit', { shipId: 0, point: v(), normal: v(), intensity: 0.5, impact: 20, slide: 50, damage: 0.5, side: 1 });
    tick(200);
    bus.emit('ship:boost', { shipId: 0 });
    tick(200);
    bus.emit('ship:land', { shipId: 0, intensity: 0.1 }); // a small landing: nothing
    bus.emit('ship:land', { shipId: 0, intensity: 0.9 });
    tick(200);
    bus.emit('item:emp', { from: 2, target: 0, targetName: 'ME' });
    tick(200);
    bus.emit('ship:shipHit', { a: 4, b: 0, point: v(), intensity: 0.4 });
    expect(played).toHaveLength(5);
    for (const [s, w] of played) {
      expect(s).toBeGreaterThan(0);
      expect(s).toBeLessThanOrEqual(1);
      expect(w).toBeLessThanOrEqual(1);
    }
  });

  it('spaces effects out (a scrape fires every step) and stops after detach', () => {
    const { bus, played, r, tick } = rig();
    for (let i = 0; i < 10; i++) {
      bus.emit('ship:railHit', { shipId: 0, point: v(), normal: v(), intensity: 0.3, impact: 0, slide: 100, damage: 0.05, side: 1 });
      tick(1000 / 120);
    }
    expect(played.length).toBeLessThanOrEqual(Math.ceil((10 * 1000) / 120 / RUMBLE.GAP_MS));
    r.detach();
    tick(1000);
    bus.emit('ship:boost', { shipId: 0 });
    expect(played.length).toBeLessThanOrEqual(1);
  });

  it('rumbles by the wall tier, harder and longer as it rises; ticks while scraping over 40 m/s (BF.3)', () => {
    const { bus, played, tick } = rig();
    const rail = (impact: number, slide: number) => bus.emit('ship:railHit', { shipId: 0, point: v(), normal: v(), intensity: 0.5, impact, slide, damage: 0.1, side: 1 });
    for (const impact of [5, 30, 80]) {
      rail(impact, 20);
      tick(300);
    }
    expect(played).toHaveLength(3);
    expect(played[0][0]).toBeLessThan(played[1][0]);
    expect(played[1][0]).toBeLessThan(played[2][0]);
    expect(played[0][2]).toBeLessThan(played[1][2]);
    expect(played[1][2]).toBeLessThan(played[2][2]);
    // A second's slide at 100 m/s: a light tick every 120 ms, at most.
    const before = played.length;
    for (let i = 0; i < 15; i++) {
      rail(0, 100);
      tick(1000 / 15);
    }
    const ticks = played.slice(before);
    expect(ticks.length).toBeGreaterThanOrEqual(7);
    expect(ticks.length).toBeLessThanOrEqual(9);
    for (const [s] of ticks) expect(s).toBeLessThan(played[0][0]);
    // Under 40 m/s: no ticks.
    const n = played.length;
    for (let i = 0; i < 15; i++) {
      rail(0, 35);
      tick(1000 / 15);
    }
    expect(played).toHaveLength(n);
  });

  it('does nothing while haptics are off (M7c)', () => {
    const { bus, played, r, tick } = rig();
    r.enabled = false;
    tick(1000);
    bus.emit('ship:boost', { shipId: 0 });
    expect(played).toEqual([]);
    r.enabled = true;
    tick(1000);
    bus.emit('ship:boost', { shipId: 0 });
    expect(played).toHaveLength(1);
  });
});
