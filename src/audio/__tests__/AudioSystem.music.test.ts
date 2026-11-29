import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FrameContext, RaceSnapshot } from '../../core/contracts';
import { EventBus, type GameEvents, type MenuEvents } from '../../core/events';
import { makeCircleTrack, makeShip, placeShip } from '../../game/__tests__/helpers';
import { AudioSystem, type MusicScene } from '../AudioSystem';
import type { WorkerLike } from '../render/RenderClient';
import { FakeAudioContext, makeFakeDom, type FakeDom } from './fakeAudio';

class Worker implements WorkerLike {
  onmessage: ((ev: MessageEvent) => void) | null = null;
  onerror: ((ev: unknown) => void) | null = null;
  sent: Array<{ kind: string; req: number; id?: string }> = [];
  postMessage(msg: unknown): void {
    this.sent.push(msg as (typeof this.sent)[number]);
  }
  terminate(): void {}
}

let dom: FakeDom;
beforeEach(() => {
  FakeAudioContext.reset('running');
  dom = makeFakeDom();
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.document);
  vi.stubGlobal('navigator', dom.navigator);
});
afterEach(() => vi.unstubAllGlobals());

const scene = (over: Partial<MusicScene> = {}): MusicScene => ({ route: 'menu', overRace: false, worldId: 'neon-bay', race: 'title', intro: false, run: 0, resultsOpen: false, ...over });
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe('AudioSystem and the music (§M6b step 7)', () => {
  it('with music off there is no player, no director and no song chain', () => {
    const audio = new AudioSystem({ modern: false });
    expect(audio.player).toBeNull();
    dom.fire('pointerdown');
    audio.setScene(scene());
    const ac = FakeAudioContext.instances[0];
    expect(ac.nodes.some((n) => n.kind === 'BiquadFilter' && n.prop('type') === 'peaking')).toBe(false);
    expect(audio.debug().song).toBeNull();
  });

  it('with music on, the song chain sits on the music bus once the context exists', () => {
    const audio = new AudioSystem({ modern: true, render: { makeWorker: () => new Worker() } });
    dom.fire('pointerdown');
    expect(audio.player!.chain).not.toBeNull();
  });

  it('nothing is asked of the Worker before rendering starts (after the first frame); then the menu theme is', async () => {
    const w = new Worker();
    const audio = new AudioSystem({ modern: true, render: { makeWorker: () => w }, songReady: () => true });
    audio.setScene(scene());
    expect(w.sent).toHaveLength(0);
    audio.startRendering();
    audio.setScene(scene());
    await flush();
    // The presets go first; the menu theme waits its turn (one request at a time).
    expect(w.sent.map((m) => m.kind)).toEqual(['presets']);
    w.onmessage?.({ data: { kind: 'presets', req: w.sent[0].req, ids: [], data: [], ms: 1 } } as MessageEvent);
    await flush();
    expect(w.sent.map((m) => m.id ?? m.kind)).toEqual(['presets', 'menu']);
  });

  it('the race forwards the countdown and the player’s laps; a priority-0 sound ducks the music', async () => {
    const bus = new EventBus<GameEvents>();
    const audio = new AudioSystem({ modern: true, render: { makeWorker: () => new Worker() } });
    dom.fire('pointerdown');
    audio.attach(bus);
    const track = makeCircleTrack();
    const player = makeShip(0, true);
    placeShip(player, track, 0.1);
    const ctx: FrameContext = { dt: 1 / 60, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships: [player], player, track, race: { state: 'countdown', player, ships: [player] } as unknown as RaceSnapshot };
    bus.emit('race:countdown', { value: 3 });
    bus.emit('race:lap', { shipId: 0, lap: 2, lapTime: 30, isBest: false, isRecord: false });
    audio.update(ctx);
    expect(audio.race.playerLap).toBe(2);
    expect(audio.debug().duckDb).toBe(-8);
    expect(audio.debug().audioMs).toBeGreaterThanOrEqual(0);
    bus.emit('race:finish', { shipId: 0, position: 1, totalTime: 90 });
    audio.update(ctx);
    expect(audio.race.playerFinished).toBe(true);
  });

  it('SOUND TEST’s jukebox picks a song; stop gives the menu theme back', () => {
    const audio = new AudioSystem({ modern: true, render: { makeWorker: () => new Worker() } });
    audio.jukebox({ play: 'orbital-ring' });
    expect(audio.jukeboxSong).toMatchObject({ id: 'orbital-ring', fromIntro: true, lift: false, seq: 1 });
    audio.jukebox({ lift: true });
    expect(audio.jukeboxSong).toMatchObject({ lift: true, seq: 1 });
    audio.jukebox({ play: 'orbital-ring', fromIntro: false });
    expect(audio.jukeboxSong).toMatchObject({ fromIntro: false, lift: true, seq: 2 });
    audio.jukebox('stop');
    expect(audio.jukeboxSong).toBeNull();
  });
});

/** A Worker that answers every request at once with a small rendered piece (a stinger: 3 s; a song: 2 s loops). */
class AnsweringWorker extends Worker {
  override postMessage(msg: unknown): void {
    super.postMessage(msg);
    const m = msg as { kind: string; req: number; id?: string };
    queueMicrotask(() => {
      if (m.kind === 'presets') this.onmessage?.({ data: { kind: 'presets', req: m.req, ids: [], data: [], ms: 1 } } as MessageEvent);
      else {
        const n = 44100 * 3;
        const song = { id: m.id, sampleRate: 44100, bpm: 120, intro: null, introSamples: 0, loopOffset: 0, loop: [new Float32Array(n), new Float32Array(n)], loopSamples: n, lift: null, introBars: 0, loopBars: 1, lufs: -14, truePeakDb: -2, gain: 1, renderMs: 5 };
        this.onmessage?.({ data: { kind: 'song', req: m.req, ok: true, song } } as MessageEvent);
      }
    });
  }
}

describe('AudioSystem: the results stingers (§M6c step 4)', () => {
  async function finishedRace() {
    const w = new AnsweringWorker();
    const audio = new AudioSystem({ modern: true, render: { makeWorker: () => w }, songReady: () => true });
    dom.fire('pointerdown');
    const ac = FakeAudioContext.instances[0];
    const menus = new EventBus<MenuEvents>();
    audio.bindMenus(menus);
    audio.startRendering();
    const bus = new EventBus<GameEvents>();
    audio.attach(bus);
    const track = makeCircleTrack();
    const player = makeShip(0, true);
    placeShip(player, track, 0.1);
    const ctx: FrameContext = { dt: 1 / 60, alpha: 1, time: 0, hazardTime: 0, telegraphScale: 1, ships: [player], player, track, race: { state: 'racing', player, ships: [player] } as unknown as RaceSnapshot };
    audio.setScene(scene({ route: 'race', race: 'racing' }));
    bus.emit('race:finish', { shipId: 0, position: 1, totalTime: 90 });
    audio.update(ctx);
    audio.setScene(scene({ route: 'race', race: 'racing' }));
    // Every request answers at once: the stingers and the results theme were prepared at the finish.
    for (let i = 0; i < 40; i++) await flush();
    return { audio, ac, menus, w };
  }

  const frame = (audio: AudioSystem, over: Partial<MusicScene>) => audio.setScene(scene(over));

  it('the finish prepares all ten stingers before the results theme', async () => {
    const { w } = await finishedRace();
    const ids = w.sent.filter((m) => m.kind === 'song').map((m) => m.id);
    expect(ids.indexOf('win')).toBeGreaterThanOrEqual(0);
    expect(ids.indexOf('champion')).toBeLessThan(ids.indexOf('results'));
    for (const id of ['win', 'podium', 'finish', 'record', 'unlock', 'trophy', 'medal-bronze', 'medal-silver', 'medal-gold', 'champion']) expect(ids).toContain(id);
  });

  it('results:open plays the stinger at once; the results theme waits, then fades in when it ends', async () => {
    const { audio, ac, menus } = await finishedRace();
    // The frames before the results screen opens: the theme does not start yet.
    frame(audio, { route: 'results', race: 'results' });
    await flush();
    frame(audio, { route: 'results', race: 'results' });
    expect(audio.debug().song).toBeNull();
    menus.emit('results:open', { mode: 'tour', position: 1, medal: null, previousMedal: null, best: false });
    expect(audio.debug().stingers).toEqual(['win']);
    expect(audio.debug().stingerPlaying).toBe(true);
    frame(audio, { route: 'results', race: 'results' });
    expect(audio.debug().duckDb).toBe(-10);
    expect(audio.debug().song).toBeNull();
    ac.currentTime += 3.2;
    frame(audio, { route: 'results', race: 'results' });
    await flush();
    frame(audio, { route: 'results', race: 'results' });
    expect(audio.debug().song).toBe('results');
  });

  it('a win with an unlock and a trophy plays win, then unlock 0.2 s after it ends; the cup standings keep the theme', async () => {
    const { audio, ac, menus } = await finishedRace();
    frame(audio, { route: 'results', race: 'results' });
    menus.emit('results:open', { mode: 'cup', position: 1, medal: null, previousMedal: null, best: false });
    ac.currentTime += 1;
    menus.emit('results:unlock', { worldId: 'sunset-mesa' });
    menus.emit('results:trophy', { tier: 'pilot' });
    frame(audio, { route: 'results', race: 'results' });
    ac.currentTime += 2.1;
    frame(audio, { route: 'results', race: 'results' });
    expect(audio.debug().stingers).toEqual(['win']);
    ac.currentTime += 0.15;
    frame(audio, { route: 'results', race: 'results' });
    expect(audio.debug().stingers).toEqual(['win', 'unlock']);
    ac.currentTime += 1.6;
    frame(audio, { route: 'results', race: 'results' });
    await flush();
    frame(audio, { route: 'results', race: 'results' });
    expect(audio.debug().song).toBe('results');
    frame(audio, { route: 'cup', race: null, worldId: null });
    menus.emit('results:champion', { tier: 'pilot' });
    // The champion always plays (0.2 s after the unlock ended), over the theme, which keeps playing (ducked).
    ac.currentTime += 0.2;
    frame(audio, { route: 'cup', race: null, worldId: null });
    expect(audio.debug().stingers).toEqual(['win', 'unlock', 'champion']);
    frame(audio, { route: 'cup', race: null, worldId: null });
    expect(audio.debug().song).toBe('results');
    expect(audio.debug().duckDb).toBe(-10);
  });

  it('leaving the results (RACE AGAIN) fades a stinger that still plays and drops the queue', async () => {
    const { audio, ac, menus } = await finishedRace();
    frame(audio, { route: 'results', race: 'results' });
    menus.emit('results:open', { mode: 'tour', position: 5, medal: null, previousMedal: null, best: false });
    menus.emit('results:unlock', { worldId: 'sunset-mesa' });
    expect(audio.debug().stingers).toEqual(['finish']);
    frame(audio, { route: 'race', race: 'results', intro: true, run: 1 });
    expect(audio.debug().stingerPlaying).toBe(false);
    ac.currentTime += 5;
    frame(audio, { route: 'race', race: 'countdown', run: 1 });
    expect(audio.debug().stingers).toEqual(['finish']);
  });

  it('SOUND TEST plays a stinger by id', async () => {
    const { audio } = await finishedRace();
    expect(audio.playStinger('medal-gold')).toBe(true);
    expect(audio.debug().stingers.at(-1)).toBe('medal-gold');
  });
});
