/** M6d: v1's sounds rendered once and played as one voice (§M6.5's audio line and node budget). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioSystem } from '../AudioSystem';
import { V1_SHARE } from '../BufferCache';
import { v1Key, v1Seconds, V1_RATE } from '../sfx/v1Render';
import { V1_SOUND_IDS } from '../sfx/v1Sounds';
import { FakeAudioContext, makeFakeDom } from './fakeAudio';

afterEach(() => vi.unstubAllGlobals());
beforeEach(() => FakeAudioContext.reset('running'));

describe('v1 sounds rendered once', () => {
  it('fit their share of the 100 MB at the render rate', () => {
    expect(v1Seconds() * V1_RATE * 4).toBeLessThanOrEqual(V1_SHARE);
    expect(V1_SOUND_IDS.length).toBeGreaterThan(20);
  });

  it('keys the two recipes with a variant apart', () => {
    expect(v1Key('lap.chime', 1)).toBe('lap.chime#1');
    expect(v1Key('lap.chime', 0)).toBe('lap.chime');
    expect(v1Key('boost', 1)).toBe('boost');
  });

  it('a rendered sound plays as one voice at its level: a source and a gain (and a panner when panned)', () => {
    const dom = makeFakeDom();
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', dom.document);
    vi.stubGlobal('navigator', dom.navigator);
    const audio = new AudioSystem();
    dom.fire('pointerdown');
    const ac = FakeAudioContext.instances.at(-1)!;
    const buf = ac.createBuffer(1, 3200, V1_RATE);
    (audio.bank as unknown as { v1: Map<string, unknown> }).v1.set('hit.ship', buf);
    const before = ac.nodes.length;
    expect(audio.bank.play('hit.ship', { gain: 0.4, priority: 2, pan: 0.5 })).toBe(true);
    const made = ac.nodes.slice(before);
    expect(made.map((n) => n.kind)).toEqual(['BufferSource', 'Gain', 'StereoPanner']);
    expect(made[0].prop('buffer')).toBe(buf);
    expect(made[1].param('gain').value).toBeCloseTo(0.4);
    // Not rendered: the live recipe, one node pair or trio per layer.
    const live = ac.nodes.length;
    audio.bank.play('ko', { gain: 1, priority: 1 });
    expect(ac.nodes.length - live).toBe(3 + 2 + 2);
  });
});
