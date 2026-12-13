/**
 * The health warning's sounds (IMPLEMENTATION §BF.4), ported from the prototypes the owner chose
 * (`docs/v2/sounds/b/render.mjs`: `sting`, `klaxon`). Both are low-passed under 4.5 kHz, so they render at 22.05 kHz.
 */
import { Biquad, softclip } from './wall';

/** The power-down sting entering the red (prototype `08`): a synth sweep down, 0.75 s. */
export function energySting(sr: number): Float32Array {
  const b = new Float32Array(Math.ceil(0.75 * sr));
  const lp = new Biquad(sr);
  const step = Math.max(1, Math.round((64 * sr) / 44100));
  let p1 = 0;
  let p2 = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / sr;
    const f = 90 + 520 * Math.exp(-t / 0.18);
    if (i % step === 0) lp.set('lowpass', 300 + 4200 * Math.exp(-t / 0.2), 4);
    p1 += f / sr;
    p2 += (f * 1.5) / sr;
    const s = (p1 % 1) * 2 - 1 + 0.5 * ((p2 % 1) * 2 - 1);
    b[i] = lp.run(s) * Math.min(1, t / 0.01) * Math.exp(-t / 0.3);
  }
  return softclip(b, 1.5);
}

/**
 * The klaxon (alarm 1, prototypes `09` and `10`): two falling tones, each a square and a triangle an octave down,
 * filtered. Low: 880 → 660 Hz, 0.18 s each; critical: 1175 → 880 Hz, 0.13 s each, brighter.
 */
export function klaxon(critical: boolean, sr: number): Float32Array {
  const notes = critical ? [1175, 880] : [880, 660];
  const dur = critical ? 0.13 : 0.18;
  const gap = critical ? 0.02 : 0.03;
  const b = new Float32Array(Math.ceil((2 * (dur + gap) + 0.15) * sr));
  const lp = new Biquad(sr);
  lp.set('lowpass', critical ? 4200 : 3000, 1.1);
  notes.forEach((f, k) => {
    const o = Math.round(k * (dur + gap) * sr);
    for (let i = 0; i < (dur + 0.08) * sr && o + i < b.length; i++) {
      const t = i / sr;
      const env = Math.min(1, t / 0.006) * (t < dur ? 1 : Math.exp(-(t - dur) / 0.025));
      const sq = (t * f) % 1 < 0.5 ? 1 : -1;
      const tri = 1 - 4 * Math.abs(((t * f * 0.5) % 1) - 0.5);
      b[o + i] += (sq * 0.55 + tri * 0.45) * env;
    }
  });
  for (let i = 0; i < b.length; i++) b[i] = lp.run(b[i]);
  return b;
}
