/** M6d step 2: the two rival engine voices (IMPLEMENTATION §M6d, decision G), against the fake context. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, GhostFrame, RaceSnapshot, ShipState } from '../../core/contracts';
import { CONFIG } from '../../core/config';
import { EventBus, type GameEvents } from '../../core/events';
import { makeCircleTrack, makeShip, placeShip } from '../../game/__tests__/helpers';
import { AudioSystem } from '../AudioSystem';
import { RIVAL_MATCH } from '../mixLevels';
import { dopplerFor, HANDOVER, nearestRivals, nearnessAt } from '../RivalVoices';
import { FakeAudioContext, makeFakeDom, type FakeAudioNode } from './fakeAudio';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => FakeAudioContext.reset('running'));

/** A race with the player and rivals `ahead` metres ahead (and `side` metres to the right). */
function setup(rivals: Array<{ ahead: number; side?: number }>) {
  const dom = makeFakeDom();
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.document);
  vi.stubGlobal('navigator', dom.navigator);
  const audio = new AudioSystem();
  dom.fire('pointerdown');
  const ac = FakeAudioContext.instances.at(-1)!;
  const track = makeCircleTrack();
  const player = makeShip(0, true);
  placeShip(player, track, 0.1);
  player.status = 'racing';
  const ships: ShipState[] = [player];
  rivals.forEach((r, i) => {
    const s = makeShip(i + 1, false);
    placeShip(s, track, 0.1 + r.ahead / track.length, r.side ?? 0);
    s.status = 'racing';
    s.speed = 70;
    s.lastControls.throttle = 1;
    ships.push(s);
  });
  const race = { state: 'racing', player, ships } as unknown as RaceSnapshot;
  const ctx: FrameContext = { dt: 1 / 30, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships, player, track, race };
  audio.attach(new EventBus<GameEvents>());
  const frames = (n: number) => {
    for (let i = 0; i < n; i++) {
      ac.currentTime += 1 / 30;
      audio.update(ctx);
    }
  };
  const move = (id: number, ahead: number, side = 0) => placeShip(ships[id], track, 0.1 + ahead / track.length, side);
  const voices = () => audio.race.rivals!.debugNodes() as unknown as Array<{ oscs: FakeAudioNode[]; gain: FakeAudioNode; panner: FakeAudioNode; filter: FakeAudioNode }>;
  return { audio, ac, ctx, ships, frames, move, voices, track };
}

describe('the two nearest rivals', () => {
  it('picks the two nearest within 60 m, never the player or a retired ship', () => {
    const { ships } = setup([{ ahead: 50 }, { ahead: 10 }, { ahead: 20 }, { ahead: 70 }, { ahead: 5 }]);
    expect(nearestRivals(ships[0], ships)).toEqual([5, 2]);
    ships[5].status = 'retired';
    expect(nearestRivals(ships[0], ships)).toEqual([2, 3]);
    ships[2].status = 'retired';
    ships[3].status = 'retired';
    expect(nearestRivals(ships[0], ships)).toEqual([1]);
  });

  it('gives the voices to them; nobody beyond 60 m gets one', () => {
    const { audio, frames } = setup([{ ahead: 30 }, { ahead: 10 }, { ahead: 70 }]);
    frames(3);
    expect([...audio.race.rivals!.ships].sort()).toEqual([1, 2]);
    const far = setup([{ ahead: 70 }, { ahead: -65 }]);
    far.frames(3);
    expect(far.audio.race.rivals!.ships).toEqual([null, null]);
  });

  it('never gives a voice to a ghost', () => {
    const { audio, ctx, frames, track } = setup([{ ahead: 80 }]);
    ctx.ghosts = [{ position: track.sampleAt(0.1 + 5 / track.length).position.clone() } as unknown as GhostFrame];
    frames(3);
    expect(audio.race.rivals!.ships).toEqual([null, null]);
  });

  it('a voice that changes ship fades out over 150 ms, then in on the new ship', () => {
    const { audio, ac, frames, move, voices } = setup([{ ahead: 10 }, { ahead: 20 }, { ahead: 55 }]);
    frames(3);
    const ships = audio.race.rivals!.ships;
    const slotOf2 = ships.indexOf(2);
    expect(slotOf2).toBeGreaterThanOrEqual(0);
    const g = voices()[slotOf2].gain;
    const before = ac.log.length;
    // Ship 3 comes alongside (5 m), ship 2 drops back to 40 m: ship 2's voice goes over to ship 3.
    move(3, 5);
    move(2, 40);
    frames(2); // the rivals update at 20 Hz: one of these two frames is theirs
    const fadeOut = ac.log.slice(before).find((l) => l.startsWith(`#${g.id}.gain.setTargetAtTime(0, `));
    expect(fadeOut, 'the old ship fades out').toBeDefined();
    expect(fadeOut).toMatch(/, 0\.05\)$/);
    const tSwap = Number(/setTargetAtTime\(0, ([\d.]+),/.exec(fadeOut!)![1]);
    expect(audio.race.rivals!.ships[slotOf2], 'still on its old ship while it fades').toBe(2);
    // Before 150 ms: still fading, no level set on it.
    const mid = ac.log.length;
    frames(2); // under 150 ms since the fade began
    expect(ac.currentTime - tSwap).toBeLessThan(HANDOVER);
    expect(ac.log.slice(mid).some((l) => l.startsWith(`#${g.id}.gain.setTargetAtTime(`) && !l.includes('(0,'))).toBe(false);
    frames(4); // past 150 ms
    expect(ac.currentTime - tSwap).toBeGreaterThanOrEqual(HANDOVER);
    expect(audio.race.rivals!.ships[slotOf2]).toBe(3);
    expect(g.param('gain').value).toBeGreaterThan(0);
    // The other voice kept ship 1 all along.
    expect(audio.race.rivals!.ships[1 - slotOf2]).toBe(1);
  });

  it('pans per decision G and follows MONO', () => {
    const { audio, frames, voices } = setup([{ ahead: 0, side: 15 }]);
    frames(3);
    const slot = audio.race.rivals!.ships.indexOf(1);
    expect(voices()[slot].panner.param('pan').value).toBeCloseTo(0.5, 5);
    audio.setMono(true);
    frames(2);
    expect(voices()[slot].panner.param('pan').value).toBe(0);
  });

  it('shifts the pitch by Doppler, ±6% at most, and levels by nearness × 0.6', () => {
    const { ships, frames, voices, audio } = setup([{ ahead: -20 }]);
    const [player, rival] = ships;
    const fwd = player.velocity.set(0, 0, 0).clone();
    // Closing from behind at 10 m/s.
    const dir = rival.position.clone().sub(player.position).normalize().multiplyScalar(-1);
    rival.velocity.copy(dir).multiplyScalar(10);
    expect(dopplerFor(rival, player)).toBeCloseTo(1 + 10 / 340, 6);
    rival.velocity.copy(dir).multiplyScalar(100);
    expect(dopplerFor(rival, player)).toBeCloseTo(1.06, 6);
    rival.velocity.copy(dir).multiplyScalar(-100);
    expect(dopplerFor(rival, player)).toBeCloseTo(0.94, 6);
    rival.velocity.copy(dir).multiplyScalar(10);
    frames(3);
    const slot = audio.race.rivals!.ships.indexOf(1);
    const ratio = 70 / CONFIG.TOP_SPEED;
    const base = 46 + 150 * ratio + 14;
    for (const o of voices()[slot].oscs) expect(o.param('frequency').value).toBeCloseTo(base * (1 + 10 / 340), 4);
    const d = rival.position.distanceTo(player.position);
    expect(voices()[slot].gain.param('gain').value).toBeCloseTo((0.035 + 0.075 + 0.05 * ratio) * nearnessAt(d) * 0.6 * RIVAL_MATCH, 6);
    void fwd;
  });

  it('falls silent when paused and when the race is not live', () => {
    const { audio, ctx, frames, voices } = setup([{ ahead: 10 }]);
    frames(3);
    ctx.race.state = 'title';
    frames(8);
    expect(audio.race.rivals!.ships).toEqual([null, null]);
    for (const v of voices()) expect(v.gain.param('gain').value).toBe(0);
  });
});
