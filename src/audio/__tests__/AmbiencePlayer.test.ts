/** M6d steps 3 and 4: the ambience bus in a race (the world's loop, the speed fade) and the crowd, against the fake. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, RaceSnapshot, ShipState } from '../../core/contracts';
import { CONFIG } from '../../core/config';
import { EventBus, type GameEvents } from '../../core/events';
import { makeCircleTrack, makeShip, placeShip } from '../../game/__tests__/helpers';
import { crowdGain, speedFadeDb } from '../AmbiencePlayer';
import { AMBIENCE_LEVEL } from '../AudioEngine';
import { AudioSystem } from '../AudioSystem';
import { CROWD_LEVEL } from '../mixLevels';
import type { AmbienceId } from '../sfx/ambienceMeta';
import { FakeAudioContext, makeFakeDom, type FakeAudioNode } from './fakeAudio';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => FakeAudioContext.reset('running'));

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

function setup(world = 'neon-bay') {
  const dom = makeFakeDom();
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.document);
  vi.stubGlobal('navigator', dom.navigator);
  const audio = new AudioSystem();
  dom.fire('pointerdown');
  const ac = FakeAudioContext.instances.at(-1)!;
  const asked: AmbienceId[] = [];
  // The render client: every loop is 1 s of a constant, at once.
  (audio as unknown as { render: unknown }).render = {
    renderAmbience: (id: AmbienceId) => {
      asked.push(id);
      return Promise.resolve(new Float32Array(22050).fill(0.1));
    },
  };
  const track = makeCircleTrack();
  track.worldId = world;
  const player = makeShip(0, true);
  placeShip(player, track, 0.1);
  player.status = 'racing';
  const ships: ShipState[] = [player];
  const race = { state: 'countdown', player, ships } as unknown as RaceSnapshot;
  const ctx: FrameContext = { dt: 1 / 30, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships, player, track, race };
  const bus = new EventBus<GameEvents>();
  audio.attach(bus);
  const frames = async (n: number) => {
    for (let i = 0; i < n; i++) {
      ac.currentTime += 1 / 30;
      audio.update(ctx);
      await flush();
    }
  };
  const busGain = () => (audio.engine.ambience as unknown as FakeAudioNode).param('gain').value;
  return { audio, ac, ctx, bus, track, player, frames, asked, busGain };
}

describe('the ambience in a race', () => {
  it('renders the world’s loop and the crowd, and plays them on the ambience bus', async () => {
    const { audio, frames, asked } = setup('jade-ruins');
    await frames(3);
    expect(asked.sort()).toEqual(['crowd', 'jade-ruins']);
    expect(audio.ambience!.playing).toBe('jade-ruins');
    expect(audio.debug().ambience).toBe('jade-ruins');
    expect(audio.debug().bufferBytes).toBeGreaterThanOrEqual(2 * 22050 * 4);
  });

  it('fades with speed: 0 dB at rest and at 100 km/h, −12 dB at top speed; silent in the menus and while paused', async () => {
    const { ctx, player, frames, busGain, bus } = setup();
    await frames(3);
    expect(busGain()).toBeCloseTo(AMBIENCE_LEVEL, 6);
    ctx.race.state = 'racing';
    player.speed = 27.8;
    await frames(2);
    expect(busGain()).toBeCloseTo(AMBIENCE_LEVEL, 6);
    player.speed = CONFIG.TOP_SPEED;
    await frames(2);
    expect(busGain()).toBeCloseTo(AMBIENCE_LEVEL * Math.pow(10, -12 / 20), 6);
    expect(speedFadeDb(CONFIG.TOP_SPEED)).toBeCloseTo(-12, 9);
    bus.emit('race:state', { state: 'paused', prev: 'racing' });
    ctx.race.state = 'paused';
    await frames(2);
    expect(busGain()).toBe(0);
    bus.emit('race:state', { state: 'racing', prev: 'paused' });
    ctx.race.state = 'title';
    await frames(2);
    expect(busGain()).toBe(0);
  });

  it('a new world crossfades: the old loop fades out and is let go', async () => {
    const { audio, ac, track, frames } = setup('neon-bay');
    await frames(3);
    const nodes = audio.engine.nodeCount;
    track.worldId = 'abyss-line';
    await frames(6); // the ambience updates at 20 Hz: it asks, then starts the new loop when it lands
    expect(audio.ambience!.playing).toBe('abyss-line');
    // The old loop is told to stop after its fade; when it ends its two nodes go.
    const old = ac.nodes.filter((x) => x.kind === 'BufferSource' && x.onended);
    expect(old.length).toBe(1);
    expect(ac.log.some((l) => l.startsWith(`#${old[0].id}.stop(`))).toBe(true);
    old[0].onended?.();
    expect(audio.engine.nodeCount).toBe(nodes);
  });

  it('a track with no world ambience (a test track) plays none', async () => {
    const { audio, frames } = setup('circle');
    await frames(3);
    expect(audio.ambience!.playing).toBeNull();
  });
});

describe('the crowd', () => {
  it('is full within 30 m of the start line, falling to 0 at 150 m', () => {
    expect(crowdGain(0)).toBe(1);
    expect(crowdGain(30)).toBe(1);
    expect(crowdGain(90)).toBeCloseTo(0.5, 9);
    expect(crowdGain(150)).toBe(0);
    expect(crowdGain(400)).toBe(0);
  });

  it('follows the player’s distance along the track to the line, and cheers at GO and at the finish', async () => {
    const { audio, ac, bus, track, player, frames } = setup();
    placeShip(player, track, 10 / track.length);
    await frames(3);
    const crowdNode = ac.nodes.find((n) => n.kind === 'Gain' && [...n.outputs][0] === (audio.engine.ambience as unknown as FakeAudioNode) && n.inputs.size === 1 && [...n.inputs][0].kind === 'Gain');
    expect(crowdNode).toBeDefined();
    expect(crowdNode!.param('gain').value).toBeCloseTo(CROWD_LEVEL, 6);
    placeShip(player, track, 1 - 90 / track.length); // 90 m before the line
    await frames(2);
    expect(crowdNode!.param('gain').value).toBeCloseTo(0.5 * CROWD_LEVEL, 6);
    const before = ac.log.length;
    bus.emit('race:countdown', { value: 0 });
    await frames(1);
    const t = ac.currentTime;
    const cheer = ac.log.slice(before).filter((l) => l.includes('linearRampToValueAtTime'));
    expect(cheer.some((l) => l.includes('(2, '))).toBe(true);
    expect(cheer.at(-1)).toContain(`(1, `);
    void t;
    const before2 = ac.log.length;
    bus.emit('race:finish', { shipId: 0, position: 3, totalTime: 100 });
    await frames(1);
    expect(ac.log.slice(before2).some((l) => l.includes('linearRampToValueAtTime(2, '))).toBe(true);
  });
});
