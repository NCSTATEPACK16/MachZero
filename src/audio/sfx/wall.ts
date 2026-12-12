/**
 * The beta feedback's wall sounds (IMPLEMENTATION §BF.3), ported from the prototypes the owner approved
 * (`docs/v2/sounds/b/render.mjs`: `impact`, `scrape('metal', …)`). Pure DSP at any sample rate, rendered at load in the
 * audio Worker with the other presets (no asset files). Only the render Worker and the main-thread fallback load it.
 */

const TAU = Math.PI * 2;

/** The prototypes' seeded noise (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type BiquadType = 'lowpass' | 'highpass' | 'bandpass';

/** An RBJ biquad whose coefficients can be set per sample (bandpass: 0 dB peak). */
export class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;

  constructor(private readonly sr: number) {
    this.set('lowpass', 1000, 0.7);
  }

  set(type: BiquadType, f: number, q: number): void {
    const fc = Math.min(Math.max(f, 20), this.sr * 0.45);
    const w = (TAU * fc) / this.sr;
    const c = Math.cos(w);
    const al = Math.sin(w) / (2 * q);
    let b0: number;
    let b1: number;
    let b2: number;
    if (type === 'lowpass') {
      b0 = (1 - c) / 2;
      b1 = 1 - c;
      b2 = (1 - c) / 2;
    } else if (type === 'highpass') {
      b0 = (1 + c) / 2;
      b1 = -(1 + c);
      b2 = (1 + c) / 2;
    } else {
      b0 = al;
      b1 = 0;
      b2 = -al;
    }
    const a0 = 1 + al;
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * c) / a0;
    this.a2 = (1 - al) / a0;
  }

  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

export function softclip(b: Float32Array, drive: number): Float32Array {
  const k = Math.tanh(drive);
  for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i] * drive) / k;
  return b;
}

function fadeEdges(b: Float32Array, n: number): Float32Array {
  for (let i = 0; i < n && i < b.length; i++) {
    b[i] *= i / n;
    b[b.length - 1 - i] *= i / n;
  }
  return b;
}

/** The clang's partials: the inharmonic modes of a struck plate. */
const PLATE = [1, 2.32, 3.87, 5.13, 6.71, 8.2, 10.9];

/**
 * A hull hitting the barrier (prototypes `01`–`03`): a pitch-dropping thump, a metal clang (brighter and longer as the
 * hit is harder: the upper partials grow with `k`), a band-passed crunch and, from a knock up, a quiet down-zap that
 * says "energy lost". `k` is 0..1; `seed` sets the clang's pitch, its partials' phases and the noise.
 */
export function wallImpact(k: number, seed: number, zap: boolean, sr: number): Float32Array {
  const r = rng(seed);
  const len = 0.25 + 0.55 * k;
  const b = new Float32Array(Math.ceil((len + 0.1) * sr));
  // Decays and sines run recursively (a multiply per sample, a rotating phasor): the same signal as exp() and sin() per
  // sample to rounding, at a fraction of the render time (BF.5: the load budget).
  const decay = (tau: number) => Math.exp(-1 / (tau * sr));
  // thump
  const dDrop = decay(0.05);
  const dBody = decay(0.06 + 0.06 * k);
  for (let i = 0, ph = 0, drop = 1, body = 0.5 + 0.5 * k; i < b.length; i++) {
    ph += (TAU * (45 + 75 * drop)) / sr;
    b[i] += Math.sin(ph) * body;
    drop *= dDrop;
    body *= dBody;
  }
  // clang
  const f0 = 190 + 70 * r();
  for (let j = 0; j < PLATE.length; j++) {
    const f = f0 * PLATE[j] * (1 + (r() - 0.5) * 0.02);
    const tau = (0.05 + 0.25 * k) / (1 + j * 0.45);
    const amp = (0.35 / (1 + j * 0.6)) * (0.25 + 0.75 * k) * (j > 3 ? k : 1);
    const ph0 = r() * TAU;
    const w = (TAU * f) / sr;
    const c = Math.cos(w);
    const sn = Math.sin(w);
    const d = decay(tau);
    // (re, im) = env × (cos, sin)(ph0 + w i)
    let re = Math.cos(ph0) * amp;
    let im = Math.sin(ph0) * amp;
    for (let i = 0; i < b.length; i++) {
      b[i] += im;
      const nr = (re * c - im * sn) * d;
      im = (im * c + re * sn) * d;
      re = nr;
    }
  }
  // crunch
  const bp = new Biquad(sr);
  bp.set('bandpass', 1800 + 2600 * k, 0.9);
  const dCrunch = decay(0.02 + 0.05 * k);
  for (let i = 0, env = 0.6 + 0.8 * k; i < b.length; i++) {
    b[i] += bp.run(r() * 2 - 1) * env;
    env *= dCrunch;
  }
  // energy zap: a square sliding down, quiet
  if (zap) {
    const lp = new Biquad(sr);
    lp.set('lowpass', 2500, 1.2);
    const i0 = Math.ceil(0.015 * sr);
    const t0 = i0 / sr - 0.015;
    const dSlide = decay(0.07);
    const dZap = decay(0.09);
    for (let i = i0, ph = 0, slide = Math.exp(-t0 / 0.07), env = Math.exp(-t0 / 0.09) * 0.12 * (0.4 + 0.6 * k); i < b.length; i++) {
      ph += (200 + 900 * slide) / sr;
      b[i] += lp.run(ph % 1 < 0.5 ? 1 : -1) * env;
      slide *= dSlide;
      env *= dZap;
    }
  }
  return fadeEdges(softclip(b, 1 + 1.5 * k), Math.round(0.002 * sr));
}

/**
 * The metal grind (prototype `04`, option A): noise through two resonant band-passes (the barrier's ring), stick-slip
 * chatter (a jittery 20–55 Hz pulse) and a low grind tone, rendered at a full slide (x = 1) as a loop; the game shapes
 * its rate, brightness and level live from the slide (`WallVoice`). `samples` includes the fold the loop needs.
 */
export function wallScrape(samples: number, seed: number, sr: number): Float32Array {
  const r = rng(seed);
  const b = new Float32Array(samples);
  const bp1 = new Biquad(sr);
  const bp2 = new Biquad(sr);
  const lp = new Biquad(sr);
  const hp = new Biquad(sr);
  const x = 1;
  bp1.set('bandpass', 1600 + 1800 * x, 7);
  bp2.set('bandpass', 3300 + 2200 * x, 9);
  lp.set('lowpass', 500 + 900 * x, 0.9);
  hp.set('highpass', 300, 0.7);
  let chatPh = 0;
  let chatRate = 30;
  let grindPh = 0;
  for (let i = 0; i < b.length; i++) {
    const n = r() * 2 - 1;
    const ringing = bp1.run(n) * 2.2 + bp2.run(n) * 1.6;
    chatPh += chatRate / sr;
    if (chatPh >= 1) {
      chatPh -= 1;
      chatRate = (20 + 35 * x) * (0.75 + 0.5 * r());
    }
    const chatter = 0.45 + 0.55 * Math.exp(-chatPh * 5);
    grindPh += ((70 + 70 * x) * (1 + (r() - 0.5) * 0.1)) / sr;
    const grind = lp.run((grindPh % 1) * 2 - 1 + (r() - 0.5) * 0.6) * 0.9;
    b[i] = hp.run((ringing + grind) * chatter);
  }
  return softclip(b, 1.3);
}

/** The sparks (prototype `04`'s crackle): band-passed clicks at about 5 kHz, as dense as at a full slide. */
export function wallSparks(samples: number, seed: number, sr: number): Float32Array {
  const r = rng(seed);
  const b = new Float32Array(samples);
  const sp = new Biquad(sr);
  sp.set('bandpass', 5200, 2.5);
  // The prototype's click chance per sample at 44.1 kHz, kept per second at any rate.
  const chance = (0.0004 + 0.003) * (44100 / sr);
  const decay = Math.pow(0.992, 44100 / sr);
  let spark = 0;
  for (let i = 0; i < b.length; i++) {
    if (r() < chance) spark = 0.6 + 0.6 * r();
    b[i] = sp.run((r() * 2 - 1) * spark) * 1.3;
    spark *= decay;
  }
  return b;
}
