/** M6d step 4: the echo send inside a closed pipe or Spine stretch of a fake track (IMPLEMENTATION §M6d). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, RaceSnapshot, ShipState } from '../../core/contracts';
import { EventBus, type GameEvents } from '../../core/events';
import { makeCircleTrack, makeShip, placeShip } from '../../game/__tests__/helpers';
import { AudioSystem } from '../AudioSystem';
import { ECHO } from '../mixLevels';
import { inClosed } from '../RaceSounds';
import { FakeAudioContext, fmt, makeFakeDom, type FakeAudioNode } from './fakeAudio';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => FakeAudioContext.reset('running'));

const stretch = (a: number, b: number) => ({ uStart: a - 0.02, uEnd: b + 0.02, uClosedStart: a, uClosedEnd: b });

describe('inClosed', () => {
  it('is true inside a closed pipe or Spine stretch only, also across the line', () => {
    const track = { pipes: [stretch(0.3, 0.4)], spines: [stretch(0.95, 0.05)] };
    expect(inClosed(track, 0.35)).toBe(true);
    expect(inClosed(track, 0.29)).toBe(false); // the open transition
    expect(inClosed(track, 0.97)).toBe(true);
    expect(inClosed(track, 0.02)).toBe(true);
    expect(inClosed(track, 0.5)).toBe(false);
  });
});

describe('the echo send', () => {
  function setup() {
    const dom = makeFakeDom();
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', dom.document);
    vi.stubGlobal('navigator', dom.navigator);
    const audio = new AudioSystem({ modern: true });
    dom.fire('pointerdown');
    const ac = FakeAudioContext.instances.at(-1)!;
    const track = makeCircleTrack();
    track.pipes = [stretch(0.3, 0.4)];
    const player = makeShip(0, true);
    placeShip(player, track, 0.1);
    player.status = 'racing';
    const ships: ShipState[] = [player];
    const race = { state: 'racing', player, ships } as unknown as RaceSnapshot;
    const ctx: FrameContext = { dt: 1 / 30, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships, player, track, race };
    audio.attach(new EventBus<GameEvents>());
    const frames = (n: number) => {
      for (let i = 0; i < n; i++) {
        ac.currentTime += 1 / 30;
        audio.update(ctx);
      }
    };
    const send = audio.engine.echo as unknown as FakeAudioNode;
    return { audio, ac, ctx, player, frames, send, track };
  }

  it('rises to 0.35 over 0.2 s inside the pipe and falls over 0.4 s on the way out', () => {
    const { audio, ac, player, frames, send, track } = setup();
    frames(3);
    expect(send.param('gain').value).toBe(0);
    player.trackU = 0.35;
    placeShip(player, track, 0.35);
    const before = ac.log.length;
    frames(2);
    expect(audio.engine.echoing).toBe(true);
    const rise = ac.log.slice(before).filter((l) => l.startsWith(`#${send.id}.gain.`));
    expect(rise).toEqual([`#${send.id}.gain.setTargetAtTime(${ECHO.send}, ${fmt(ac.currentTime - 1 / 30)}, ${fmt(0.2 / 3)})`]);
    placeShip(player, track, 0.45);
    const out = ac.log.length;
    frames(2);
    expect(audio.engine.echoing).toBe(false);
    expect(ac.log.slice(out).filter((l) => l.startsWith(`#${send.id}.gain.`))).toEqual([`#${send.id}.gain.setTargetAtTime(0, ${fmt(ac.currentTime - 1 / 30)}, ${fmt(0.4 / 3)})`]);
  });

  it('is off while paused, even inside the pipe', () => {
    const { audio, ctx, player, frames, track } = setup();
    placeShip(player, track, 0.35);
    frames(2);
    expect(audio.engine.echoing).toBe(true);
    ctx.race.state = 'paused';
    frames(2);
    expect(audio.engine.echoing).toBe(false);
  });
});
