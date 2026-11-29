/**
 * The ambience of each world and the crowd (IMPLEMENTATION §M6d, SPEC §8.4): mono loops of 8–12 s rendered by the M6b
 * synthesiser in the render Worker (or the main-thread fallback). Only the Worker and the fallback load this file.
 *
 * A recipe is layers of three kinds, each summed into its own part so the loop is seamless:
 * - `tone`: oscillators at frequencies rounded to whole cycles per loop, with tremolo in whole cycles per loop: the
 *   part is exactly periodic, so it needs no fold;
 * - `bed`: filtered noise, its cutoff swept and its level swelled in whole cycles per loop; rendered past the loop's
 *   end and crossfaded (equal power, as uncorrelated noise needs) onto the start;
 * - `hits`: seeded short events (chirps, blips, crackles, clanks, bubbles, thunder); the tail of an event that runs
 *   past the end is added onto the start, as the songs fold their tails.
 * The loop is normalised to AMBIENCE_LUFS with its peak at most 0.9; levels in the game are in `mixLevels.ts`.
 */
import { Svf, type FilterMode } from '../dsp/filter';
import { lufs } from '../dsp/loudness';
import { hash, Osc, pinkNoise, rng, TAU, type Wave } from '../dsp/osc';
import { AMBIENCE_RATE_HZ, type AmbienceId } from './ambienceMeta';

export const AMBIENCE_RATE = AMBIENCE_RATE_HZ;
export const AMBIENCE_LUFS = -18;
const FOLD = 0.5;

/** Whole cycles per loop: [cycles, depth 0..1, sharpness (1 = a sine; higher = shorter peaks)]. */
type Lfo = [number, number, number?];
type Noise = 'white' | 'pink' | 'brown';

interface Tone {
  t: 'tone';
  wave: Wave;
  hz: number;
  gain: number;
  trem?: Lfo;
  lp?: number;
}
interface Bed {
  t: 'bed';
  noise: Noise;
  mode: FilterMode;
  hz: number;
  /** The cutoff sweeps between `hz` and `hz2`, `sweep` cycles per loop (phase `at`, 0..1). */
  hz2?: number;
  sweep?: number;
  res?: number;
  gain: number;
  swell?: Lfo;
  at?: number;
}
interface Hits {
  t: 'hits';
  count: number;
  /** Each event is a burst of 1..`burst` copies, `gap` s apart. */
  burst?: number;
  gap?: number;
  wave: Wave;
  /** Start frequency range (Hz) and the glide's end ratio. */
  hz: [number, number];
  glide?: number;
  dur: [number, number];
  attack?: number;
  gain: [number, number];
  /** Noise hits: the filter. */
  mode?: FilterMode;
  res?: number;
  /** A second partial (× the frequency) at half level: metal. */
  partial?: number;
}
type Layer = Tone | Bed | Hits;

export interface AmbienceRecipe {
  seconds: number;
  layers: readonly Layer[];
}

const bed = (noise: Noise, mode: FilterMode, hz: number, gain: number, o: Partial<Bed> = {}): Bed => ({ t: 'bed', noise, mode, hz, gain, ...o });
const tone = (wave: Wave, hz: number, gain: number, o: Partial<Tone> = {}): Tone => ({ t: 'tone', wave, hz, gain, ...o });

export const AMBIENCE: Readonly<Record<AmbienceId, AmbienceRecipe>> = {
  // A low city hum and slow sea waves.
  'neon-bay': {
    seconds: 8,
    layers: [
      tone('saw', 55, 0.035, { lp: 300, trem: [4, 0.2] }),
      tone('sine', 110, 0.03),
      bed('brown', 'lp', 220, 0.15),
      bed('white', 'lp', 600, 0.5, { hz2: 1800, sweep: 1, swell: [1, 0.9, 3] }),
      bed('pink', 'bp', 1100, 0.45, { hz2: 2600, sweep: 1, res: 0.2, swell: [1, 0.9, 4], at: 0.15 }),
    ],
  },
  // Desert wind: band-passed noise sweeping slowly.
  'sunset-mesa': {
    seconds: 12,
    layers: [
      bed('pink', 'bp', 280, 0.8, { hz2: 1100, sweep: 1, res: 0.35, swell: [2, 0.6] }),
      bed('pink', 'bp', 700, 0.35, { hz2: 2000, sweep: 3, res: 0.55, swell: [3, 0.7, 2], at: 0.4 }),
      bed('brown', 'lp', 160, 0.4),
    ],
  },
  // The station's hum (60 Hz and harmonics) and an icy whistle.
  'cryo-station': {
    seconds: 10,
    layers: [
      tone('sine', 60, 0.06),
      tone('sine', 120, 0.06),
      tone('sine', 180, 0.05, { trem: [5, 0.3] }),
      tone('saw', 240, 0.02, { lp: 1200 }),
      bed('white', 'bp', 2300, 0.09, { hz2: 3100, sweep: 2, res: 0.92, swell: [2, 0.8, 2] }),
      bed('pink', 'lp', 400, 0.2),
    ],
  },
  // Insects (amplitude-modulated noise bands) and sparse bird chirps.
  'jade-ruins': {
    seconds: 12,
    layers: [
      bed('white', 'bp', 4800, 0.22, { res: 0.6, swell: [300, 0.85] }),
      bed('white', 'bp', 6200, 0.12, { res: 0.7, swell: [228, 0.9], at: 0.3 }),
      bed('pink', 'lp', 700, 0.25, { swell: [2, 0.4] }),
      { t: 'hits', count: 6, burst: 3, gap: 0.13, wave: 'sine', hz: [2200, 3400], glide: 1.35, dur: [0.07, 0.12], attack: 0.01, gain: [0.08, 0.16] },
    ],
  },
  // A very low drone and soft radio blips.
  'orbital-ring': {
    seconds: 12,
    layers: [
      tone('sine', 41, 0.12, { trem: [2, 0.3] }),
      tone('saw', 82, 0.08, { lp: 520, trem: [3, 0.4] }),
      tone('tri', 164, 0.05, { trem: [1, 0.6] }),
      bed('pink', 'bp', 450, 0.3, { hz2: 900, sweep: 1, res: 0.3, swell: [2, 0.6] }),
      { t: 'hits', count: 5, burst: 2, gap: 0.09, wave: 'pulse', hz: [1100, 1600], dur: [0.04, 0.06], attack: 0.004, gain: [0.05, 0.08] },
    ],
  },
  // Rain (high-passed noise) and distant thunder rolls.
  'tempest-spire': {
    seconds: 12,
    layers: [
      bed('white', 'hp', 2600, 0.3, { swell: [3, 0.15] }),
      bed('pink', 'bp', 1200, 0.25, { res: 0.1 }),
      { t: 'hits', count: 90, wave: 'noise', hz: [3000, 6000], dur: [0.01, 0.025], mode: 'bp', res: 0.3, gain: [0.05, 0.14] },
      { t: 'hits', count: 2, wave: 'noise', hz: [140, 260], glide: 0.6, dur: [2.4, 3.4], attack: 0.35, mode: 'lp', res: 0.2, gain: [3, 4.5] },
    ],
  },
  // A lava rumble (noise low-passed at 150 Hz), crackles, far metal clanks.
  'cinder-forge': {
    seconds: 10,
    layers: [
      bed('brown', 'lp', 150, 0.35, { swell: [2, 0.4] }),
      bed('pink', 'bp', 380, 0.45, { hz2: 650, sweep: 1, res: 0.3, swell: [2, 0.5] }),
      { t: 'hits', count: 50, wave: 'noise', hz: [1800, 4200], dur: [0.004, 0.015], mode: 'hp', gain: [0.2, 0.5] },
      { t: 'hits', count: 3, wave: 'sine', hz: [520, 760], partial: 2.76, dur: [0.35, 0.6], attack: 0.002, gain: [0.08, 0.14] },
    ],
  },
  // Underwater (noise low-passed at 400 Hz), slow swells, bubbles.
  'abyss-line': {
    seconds: 12,
    layers: [
      bed('white', 'lp', 400, 0.6, { swell: [2, 0.55, 2] }),
      bed('brown', 'lp', 250, 0.2, { hz2: 600, sweep: 1, at: 0.5 }),
      tone('sine', 55, 0.03, { trem: [1, 0.8] }),
      { t: 'hits', count: 14, burst: 4, gap: 0.07, wave: 'sine', hz: [380, 900], glide: 1.8, dur: [0.04, 0.08], attack: 0.004, gain: [0.15, 0.3] },
    ],
  },
  // The crowd: many band-passed noise voices with slow swells.
  crowd: {
    seconds: 8,
    layers: [
      bed('pink', 'bp', 420, 0.5, { res: 0.4, swell: [3, 0.45], at: 0.1 }),
      bed('pink', 'bp', 650, 0.45, { res: 0.45, swell: [5, 0.5], at: 0.6 }),
      bed('pink', 'bp', 900, 0.4, { res: 0.5, swell: [4, 0.55], at: 0.3 }),
      bed('pink', 'bp', 1300, 0.3, { res: 0.5, swell: [7, 0.6], at: 0.8 }),
      bed('pink', 'bp', 1900, 0.2, { res: 0.4, swell: [6, 0.6], at: 0.45 }),
      bed('white', 'bp', 3200, 0.06, { res: 0.2, swell: [9, 0.7] }),
      { t: 'hits', count: 10, wave: 'noise', hz: [1600, 2600], glide: 1.15, dur: [0.25, 0.5], attack: 0.05, mode: 'bp', res: 0.6, gain: [0.06, 0.12] },
    ],
  },
};

/** An LFO's level at loop phase p (0..1): 1 − depth at its trough, 1 at its peak. */
const lfo = (l: Lfo | undefined, p: number, at = 0): number => {
  if (!l) return 1;
  const v = (Math.sin(TAU * (l[0] * p + at)) + 1) / 2;
  return 1 - l[1] + l[1] * Math.pow(v, l[2] ?? 1);
};

function noiseOf(kind: Noise, r: () => number): () => number {
  if (kind === 'white') return () => r() * 2 - 1;
  const pink = pinkNoise(r);
  if (kind === 'pink') return pink;
  let b = 0;
  return () => (b = b * 0.985 + (r() * 2 - 1) * 0.12);
}

/**
 * Render one ambience: a seamless mono loop at `sampleRate`. `raw` (tests) gives instead the unfolded render, a loop
 * and half a second more, with the same gain as the loop: across its loop point it is continuous by construction.
 */
export function renderAmbience(id: AmbienceId, sampleRate = AMBIENCE_RATE, raw = false): Float32Array {
  const def = AMBIENCE[id];
  const n = Math.round(def.seconds * sampleRate);
  const fold = Math.round(FOLD * sampleRate);
  const per = new Float32Array(n);
  const beds = new Float32Array(n + fold);
  const hits = new Float32Array(n + Math.round(4 * sampleRate));
  const r = rng(hash(id));
  for (const l of def.layers) {
    if (l.t === 'tone') {
      const hz = Math.max(1, Math.round(l.hz * def.seconds)) / def.seconds;
      const o = new Osc(l.wave, r);
      const f = l.lp ? new Svf(sampleRate).set(l.lp) : null;
      // Run a loop's worth first, so the filter's state is settled and the part is exactly periodic.
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < n; i++) {
          let v = o.next(hz / sampleRate);
          if (f) v = f.process(v, 'lp');
          if (pass) per[i] += v * l.gain * lfo(l.trem, i / n);
        }
      }
    } else if (l.t === 'bed') {
      const src = noiseOf(l.noise, r);
      const f = new Svf(sampleRate);
      for (let i = 0; i < n + fold; i++) {
        const p = i / n;
        if ((i & 31) === 0) {
          const s = l.hz2 ? (1 - Math.cos(TAU * ((l.sweep ?? 1) * p + (l.at ?? 0)))) / 2 : 0;
          f.set(l.hz * Math.pow((l.hz2 ?? l.hz) / l.hz, s), l.res ?? 0);
        }
        beds[i] += f.process(src(), l.mode) * l.gain * lfo(l.swell, p, l.at);
      }
    } else {
      for (let k = 0; k < l.count; k++) {
        const t0 = r() * def.seconds;
        const copies = 1 + Math.floor(r() * (l.burst ?? 1));
        const hz = l.hz[0] + r() * (l.hz[1] - l.hz[0]);
        const dur = l.dur[0] + r() * (l.dur[1] - l.dur[0]);
        const g = l.gain[0] + r() * (l.gain[1] - l.gain[0]);
        for (let c = 0; c < copies; c++) hit(hits, l, Math.round((t0 + c * (l.gap ?? 0.1)) * sampleRate), hz, dur, g, sampleRate, r);
      }
    }
  }
  const open = new Float32Array(n + fold);
  for (let i = 0; i < n + fold; i++) open[i] = per[i % n] + beds[i] + hits[i];
  const out = per;
  for (let i = 0; i < n; i++) out[i] += beds[i] + hits[i];
  // Beds: the noise past the end crossfades onto the start (equal power).
  for (let i = 0; i < fold; i++) {
    const a = (i / fold) * (Math.PI / 2);
    out[i] += beds[i] * (Math.sin(a) - 1) + beds[n + i] * Math.cos(a);
  }
  // Hits: tails past the end land on the start.
  for (let i = n; i < hits.length; i++) out[i % n] += hits[i];
  const g = gainFor(out, sampleRate);
  const res = raw ? open : out;
  for (let i = 0; i < res.length; i++) res[i] *= g;
  return res;
}

function hit(out: Float32Array, l: Hits, start: number, hz: number, dur: number, gain: number, sr: number, r: () => number): void {
  const len = Math.round(dur * sr);
  const att = Math.max(1, Math.round((l.attack ?? 0.002) * sr));
  const o = new Osc(l.wave, r);
  const o2 = l.partial ? new Osc('sine', r) : null;
  const f = l.wave === 'noise' ? new Svf(sr) : null;
  for (let i = 0; i < len && start + i < out.length; i++) {
    const p = i / len;
    const f0 = hz * Math.pow(l.glide ?? 1, p);
    const env = (i < att ? i / att : 1) * Math.pow(1 - p, 2) * Math.exp(-4 * p);
    let v: number;
    if (f) {
      if ((i & 15) === 0) f.set(f0, l.res ?? 0);
      v = f.process(o.next(0), l.mode ?? 'bp');
    } else {
      v = o.next(f0 / sr) + (o2 ? o2.next((f0 * l.partial!) / sr) * 0.5 : 0);
    }
    out[start + i] += v * env * gain;
  }
}

/** The gain to AMBIENCE_LUFS, with the peak at most 0.9. */
function gainFor(x: Float32Array, sr: number): number {
  let peak = 0;
  for (let i = 0; i < x.length; i++) peak = Math.max(peak, Math.abs(x[i]));
  const l = lufs([x], sr);
  if (!Number.isFinite(l) || peak === 0) return 1;
  return Math.min(Math.pow(10, (AMBIENCE_LUFS - l) / 20), 0.9 / peak);
}
