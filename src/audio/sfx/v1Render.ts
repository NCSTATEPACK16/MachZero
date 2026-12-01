/**
 * v1's sounds rendered once (M6d, §M6.5's audio line): each recipe of `v1Sounds.ts` is built, with the same nodes and
 * parameters as `SfxBank`'s live primitives, in an OfflineAudioContext at level 1, and its buffer then plays as one
 * voice (a source and a gain) instead of a node pair or trio per layer. Rendered after the first frame, on the audio
 * thread; until a sound's buffer lands, its live recipe plays. Each layer's noise starts at a random place in the
 * noise buffer, as v1's did, chosen once at the render.
 */
import { V1_SOUNDS, type NoiseOptions, type SfxOut, type ToneOptions, type V1SoundId } from './v1Sounds';

type OfflineCtor = new (channels: number, length: number, sampleRate: number) => OfflineAudioContext;

/** The recipes whose extra argument changes them (the lap record, the win), rendered both ways. */
const VARIANTS: Partial<Record<V1SoundId, boolean>> = { 'lap.chime': true, 'finish.fanfare': true };
const NOISE_SECONDS = 2;
/** The render's rate: 32 kHz keeps everything to 16 kHz and the buffers to 2.3 MB (the context resamples them). */
export const V1_RATE = 32000;

/** A buffer's key: the id, and `#1` for the variant with x = 1. */
export const v1Key = (id: string, x: number): string => (x && VARIANTS[id as V1SoundId] ? `${id}#1` : id);

/** The length a recipe needs (its last layer's end, as the live primitives stop it). */
function lengthOf(id: V1SoundId, x: number): number {
  let end = 0;
  const out: SfxOut = {
    tone: (_f, dur, _t, _v, o: ToneOptions = {}) => (end = Math.max(end, (o.delay ?? 0) + dur + 0.05)),
    noise: (dur, _v, o: NoiseOptions) => (end = Math.max(end, (o.delay ?? 0) + dur + 0.05)),
  };
  V1_SOUNDS[id](out, 1, x);
  return end;
}

async function render(C: OfflineCtor, id: V1SoundId, x: number, sampleRate: number): Promise<AudioBuffer> {
  const ac = new C(1, Math.ceil(lengthOf(id, x) * sampleRate), sampleRate);
  const len = Math.floor(sampleRate * NOISE_SECONDS);
  const noiseBuf = ac.createBuffer(1, len, sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const dest = ac.destination;
  // SfxBank's tone() and noise(), on the offline context.
  const out: SfxOut = {
    tone: (freq, dur, type, vol, opts = {}) => {
      if (vol <= 0) return;
      const t0 = opts.delay ?? 0;
      const attack = Math.min(opts.attack ?? 0.006, dur * 0.5);
      const osc = ac.createOscillator();
      const g = ac.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (opts.freqEnd) osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(dest);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    },
    noise: (dur, vol, o) => {
      if (vol <= 0) return;
      const t0 = o.delay ?? 0;
      const attack = Math.min(o.attack ?? 0.004, dur * 0.5);
      const src = ac.createBufferSource();
      src.buffer = noiseBuf;
      const filter = ac.createBiquadFilter();
      filter.type = o.filter;
      filter.Q.value = o.q ?? 1;
      filter.frequency.setValueAtTime(o.f0, t0);
      if (o.f1) filter.frequency.exponentialRampToValueAtTime(o.f1, t0 + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(dest);
      src.start(t0, Math.random() * Math.max(0, NOISE_SECONDS - dur - 0.1), dur + 0.05);
    },
  };
  V1_SOUNDS[id](out, 1, x);
  return ac.startRendering();
}

/** Seconds of every buffer `renderV1Sounds` makes (the memory budget's test). */
export function v1Seconds(): number {
  let s = 0;
  for (const id of Object.keys(V1_SOUNDS) as V1SoundId[]) for (const x of VARIANTS[id] ? [0, 1] : [0]) s += lengthOf(id, x);
  return s;
}

/** Render every v1 sound (and its variant) at `sampleRate`; nothing when OfflineAudioContext is missing. */
export async function renderV1Sounds(sampleRate: number = V1_RATE, onEach: (key: string, buf: AudioBuffer) => void): Promise<void> {
  const w = (typeof window !== 'undefined' ? window : undefined) as unknown as { OfflineAudioContext?: OfflineCtor; webkitOfflineAudioContext?: OfflineCtor } | undefined;
  const C = w?.OfflineAudioContext ?? w?.webkitOfflineAudioContext;
  if (!C) return;
  for (const id of Object.keys(V1_SOUNDS) as V1SoundId[]) {
    for (const x of VARIANTS[id] ? [0, 1] : [0]) {
      try {
        onEach(v1Key(id, x), await render(C, id, x, sampleRate));
      } catch (err) {
        console.warn(`[audio] v1 sound ${id} could not be rendered; it plays live`, err);
        return;
      }
    }
  }
}
