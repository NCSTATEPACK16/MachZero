import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioEngine, HEARTBEAT_MS, REBUILD_GAP_MS } from '../AudioEngine';
import { FakeAudioContext, makeFakeDom, type FakeAudioNode, type FakeDom } from './fakeAudio';

/**
 * Sound after an app switch (IMPLEMENTATION §BF.2): the one recovery path. A fake context whose state, clock and
 * `resume()` the test drives: the heartbeat, the gesture step, the rebuild and its cap, the chip, the music's loop
 * position across a rebuild, and the session type.
 */

let dom: FakeDom;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
  FakeAudioContext.reset('running');
  dom = makeFakeDom();
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.document);
  vi.stubGlobal('navigator', dom.navigator);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve();
};

/** Let a heartbeat run: the clock moves by `moved` s over HEARTBEAT_MS (0 = frozen). */
async function beat(ac: FakeAudioContext, moved: number): Promise<void> {
  ac.currentTime += moved;
  await vi.advanceTimersByTimeAsync(HEARTBEAT_MS);
  await flush();
}

/** A context whose `resume()` leaves it as `state` and whose clock stays frozen (WebKit after an interruption). */
function stick(ac: FakeAudioContext, state: 'interrupted' | 'running'): void {
  ac.resume = () => {
    ac.record('ctx.resume()');
    ac.forceState(state);
    return Promise.resolve();
  };
}

function started(): { engine: AudioEngine; ac: FakeAudioContext; built: number[] } {
  const engine = new AudioEngine();
  const built: number[] = [];
  engine.onContext(() => built.push(FakeAudioContext.instances.length));
  dom.fire('pointerdown');
  return { engine, ac: FakeAudioContext.instances[0], built };
}

describe('the recovery path (BF.2)', () => {
  it('an interrupted context: its statechange arms the unlock listeners', async () => {
    const { engine, ac } = started();
    expect(dom.listeners('pointerdown')).toBe(0);
    stick(ac, 'interrupted');
    ac.forceState('interrupted');
    await flush();
    expect(ac.log.filter((l) => l === 'ctx.resume()').length).toBeGreaterThan(0);
    expect(dom.listeners('pointerdown')).toBe(1);
    expect(dom.listeners('touchend')).toBe(1);
    void engine;
  });

  it('running but silent (a frozen clock): the heartbeat arms the gesture, which suspends then resumes', async () => {
    const { engine, ac } = started();
    stick(ac, 'running');
    dom.setHidden(true);
    dom.setHidden(false);
    await beat(ac, 0);
    expect(engine.gestureWaiting).toBe(true);
    for (const t of ['touchend', 'pointerup', 'keydown', 'click']) expect(dom.listeners(t), t).toBeGreaterThan(0);
    ac.log.length = 0;
    dom.fire('touchend');
    expect(ac.log.slice(0, 2)).toEqual(['ctx.suspend()', 'ctx.resume()']);
    expect(engine.gestureWaiting).toBe(false);
    // The clock moves now: healthy, no rebuild.
    await beat(ac, 0.3);
    expect(engine.rebuilds).toBe(0);
    expect(FakeAudioContext.instances.length).toBe(1);
  });

  it('still frozen after the gesture: a rebuild, with every onContext listener called once more', async () => {
    const { engine, ac, built } = started();
    const rebuilt = vi.fn();
    engine.onRebuild(rebuilt);
    expect(built).toEqual([1]);
    stick(ac, 'running');
    engine.ensureRunning('test');
    await beat(ac, 0);
    dom.fire('pointerup');
    await beat(ac, 0);
    expect(rebuilt).toHaveBeenCalledTimes(1);
    expect(engine.rebuilds).toBe(1);
    expect(ac.state).toBe('closed');
    expect(FakeAudioContext.instances.length).toBe(2);
    expect(built).toEqual([1, 2]);
    const fresh = FakeAudioContext.instances[1];
    expect(engine.ac).toBe(fresh as unknown as AudioContext);
    // The new graph is whole: sfx → master → … → destination, at the levels in state, the master fading in.
    expect(engine.sfx).not.toBeNull();
    const m = (engine.master as unknown as FakeAudioNode).id;
    expect(fresh.log).toContain(`#${m}.gain.linearRampToValueAtTime(0.8, 0.5)`);
    // Its heartbeat passes: nothing is stuck.
    await beat(fresh, 0.3);
    expect(engine.stuck).toBe(false);
  });

  it('at most one rebuild per 10 s; two failed rebuilds show the chip, whose tap rebuilds at once', async () => {
    const { engine } = started();
    const chip = vi.fn();
    engine.onStuck = chip;
    const freezeCurrent = () => stick(FakeAudioContext.instances[FakeAudioContext.instances.length - 1], 'running');
    const now = () => FakeAudioContext.instances[FakeAudioContext.instances.length - 1];
    freezeCurrent();
    engine.ensureRunning('test');
    await beat(now(), 0);
    // Gesture 1: suspend/resume, still frozen → rebuild 1, its new context frozen too → failed rebuild 1.
    dom.fire('click');
    await beat(now(), 0);
    expect(engine.rebuilds).toBe(1);
    freezeCurrent();
    await beat(now(), 0);
    expect(engine.gestureWaiting).toBe(true);
    // Gesture 2, inside 10 s: suspend/resume only, no rebuild; the gesture waits again.
    dom.fire('click');
    await beat(now(), 0);
    expect(engine.rebuilds).toBe(1);
    expect(engine.gestureWaiting).toBe(true);
    // After 10 s, gesture 3: rebuild 2, which fails too → the chip.
    await vi.advanceTimersByTimeAsync(REBUILD_GAP_MS);
    dom.fire('click');
    await beat(now(), 0);
    expect(engine.rebuilds).toBe(2);
    freezeCurrent();
    await beat(now(), 0);
    expect(engine.stuck).toBe(true);
    expect(chip).toHaveBeenLastCalledWith(true);
    // The chip's tap: a rebuild right away (no 10 s wait); its clock moves → the chip goes.
    engine.tapForSound();
    expect(engine.rebuilds).toBe(3);
    await beat(now(), 0.3);
    expect(engine.stuck).toBe(false);
    expect(chip).toHaveBeenLastCalledWith(false);
  });

  it('no timer runs while sound is healthy', async () => {
    const { engine, ac } = started();
    expect(vi.getTimerCount()).toBe(0);
    engine.ensureRunning('test');
    expect(vi.getTimerCount()).toBe(1);
    await beat(ac, 0.3);
    expect(vi.getTimerCount()).toBe(0);
    expect(engine.gestureWaiting).toBe(false);
    // Nothing more on its own.
    await vi.advanceTimersByTimeAsync(60_000);
    expect(vi.getTimerCount()).toBe(0);
    expect(engine.rebuilds).toBe(0);
  });

  it('"Sound in silent mode" maps to the audio session type, at build and when it changes', () => {
    const session = { type: 'auto' };
    dom.navigator.audioSession = session;
    const engine = new AudioEngine();
    engine.setSessionType('playback');
    // No context yet: set at build.
    expect(session.type).toBe('auto');
    dom.fire('pointerdown');
    expect(session.type).toBe('playback');
    engine.setSessionType('ambient');
    expect(session.type).toBe('ambient');
  });
});
