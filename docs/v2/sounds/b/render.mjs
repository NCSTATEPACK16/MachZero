// Prototype sounds for the beta feedback (wall contact and low energy). Pure JS DSP, 44.1 kHz mono 16-bit WAV.
// node docs/v2/sounds/b/render.mjs docs/v2/sounds/b
import { writeFileSync, mkdirSync } from 'node:fs';

const SR = 44100;
const out = process.argv[2];
mkdirSync(out, { recursive: true });

// ---------------------------------------------------------------- helpers
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const buf = (sec) => new Float32Array(Math.ceil(sec * SR));
const TAU = Math.PI * 2;

/** RBJ biquad, coefficients settable per sample (cheap enough for prototypes). */
class Biquad {
  constructor() { this.x1 = this.x2 = this.y1 = this.y2 = 0; this.set('lowpass', 1000, 0.7); }
  set(type, f, q) {
    f = Math.min(Math.max(f, 20), SR * 0.45);
    const w = (TAU * f) / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q);
    let b0, b1, b2;
    if (type === 'lowpass') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = (1 - c) / 2; }
    else if (type === 'highpass') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = (1 + c) / 2; }
    else { b0 = al; b1 = 0; b2 = -al; } // bandpass (0 dB peak)
    const a0 = 1 + al;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
  }
  run(x) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1; this.x1 = x; this.y2 = this.y1; this.y1 = y;
    return y;
  }
}
function mixInto(dst, src, at = 0, gain = 1) {
  const o = Math.round(at * SR);
  for (let i = 0; i < src.length && o + i < dst.length; i++) if (o + i >= 0) dst[o + i] += src[i] * gain;
}
function peak(b) { let p = 0; for (const v of b) p = Math.max(p, Math.abs(v)); return p; }
function normalise(b, db = -1) { const p = peak(b) || 1; const k = 10 ** (db / 20) / p; for (let i = 0; i < b.length; i++) b[i] *= k; return b; }
function softclip(b, drive = 1) { for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i] * drive) / Math.tanh(drive); return b; }
function fadeEdges(b, sec = 0.01) { const n = Math.floor(sec * SR); for (let i = 0; i < n && i < b.length; i++) { b[i] *= i / n; b[b.length - 1 - i] *= i / n; } return b; }
function wav(name, b) {
  const n = b.length, data = Buffer.alloc(44 + n * 2);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * 2, 4); data.write('WAVE', 8); data.write('fmt ', 12);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(SR, 24);
  data.writeUInt32LE(SR * 2, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34); data.write('data', 36); data.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, b[i])) * 32767), 44 + i * 2);
  writeFileSync(`${out}/${name}.wav`, data);
  console.log(`${name}.wav  ${(n / SR).toFixed(2)} s  peak ${(20 * Math.log10(peak(b) || 1e-9)).toFixed(1)} dBFS`);
}
const smooth = (prev, target, tau) => prev + (target - prev) * (1 - Math.exp(-1 / (tau * SR)));

// ---------------------------------------------------------------- wall impact (one-shot)
/**
 * A hull hitting the barrier: a body thump (pitch-dropping sine), a metal clang (inharmonic partials, brighter and
 * longer as the hit is harder), a crunch (band-passed noise) and, for the synth flavour, a short down-zap that says
 * "energy lost". `k` is 0..1 (closing speed / 20 m/s).
 */
function impact(k, seed, zap = true) {
  const r = rng(seed);
  const len = 0.25 + 0.55 * k;
  const b = buf(len + 0.1);
  // thump
  for (let i = 0, ph = 0; i < b.length; i++) {
    const t = i / SR, f = 45 + 75 * Math.exp(-t / 0.05);
    ph += (TAU * f) / SR;
    b[i] += Math.sin(ph) * Math.exp(-t / (0.06 + 0.06 * k)) * (0.5 + 0.5 * k);
  }
  // clang: inharmonic partials of a struck plate
  const f0 = 190 + 70 * r(), ratios = [1, 2.32, 3.87, 5.13, 6.71, 8.2, 10.9];
  ratios.forEach((q, j) => {
    const f = f0 * q * (1 + (r() - 0.5) * 0.02), tau = (0.05 + 0.25 * k) / (1 + j * 0.45), amp = (0.35 / (1 + j * 0.6)) * (0.25 + 0.75 * k) * (j > 3 ? k : 1);
    const ph0 = r() * TAU;
    for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] += Math.sin(ph0 + TAU * f * t) * Math.exp(-t / tau) * amp; }
  });
  // crunch
  const bp = new Biquad(); bp.set('bandpass', 1800 + 2600 * k, 0.9);
  for (let i = 0; i < b.length; i++) { const t = i / SR; b[i] += bp.run(r() * 2 - 1) * Math.exp(-t / (0.02 + 0.05 * k)) * (0.6 + 0.8 * k); }
  // energy zap (synth): a square sliding down, quiet
  if (zap) {
    const lp = new Biquad(); lp.set('lowpass', 2500, 1.2);
    for (let i = 0, ph = 0; i < b.length; i++) {
      const t = i / SR - 0.015; if (t < 0) continue;
      const f = 200 + 900 * Math.exp(-t / 0.07); ph += f / SR;
      b[i] += lp.run((ph % 1) < 0.5 ? 1 : -1) * Math.exp(-t / 0.09) * 0.12 * (0.4 + 0.6 * k);
    }
  }
  return fadeEdges(softclip(b, 1 + 1.5 * k), 0.002);
}

// ---------------------------------------------------------------- scrape (continuous), driven by a speed curve
/**
 * Option A, "metal grind": noise through two resonant band-passes (the barrier's ring), stick-slip chatter (a jittery
 * 20–55 Hz amplitude pulse that speeds up with the slide), a low grind tone, and sparks (clicks whose density grows
 * with speed). Option B, "synth grind": a detuned saw pair ring-modulated and bit-crushed, through a sweeping
 * band-pass, with the same sparks: on-brand for the synthwave sound set.
 * `speed(t)` is the slide speed in m/s (0 = not touching); `drain(t)` is the energy lost per second, `energy(t)` 0..1.
 */
function scrape(kind, sec, speed, drain, energy, seed) {
  const r = rng(seed);
  const b = buf(sec);
  const bp1 = new Biquad(), bp2 = new Biquad(), lp = new Biquad(), hp = new Biquad(), sp = new Biquad(), dlp = new Biquad();
  hp.set('highpass', 300, 0.7);
  let lvl = 0, chatPh = 0, chatRate = 30, grindPh = 0, saw1 = 0, saw2 = 0, ring = 0, held = 0, crushStep = 0, drainPh = 0, trem = 0, dl = 0, spark = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / SR, v = speed(t), on = v > 0 ? 1 : 0, x = Math.min(v / 140, 1.3);
    lvl = smooth(lvl, on * (0.45 + 0.55 * Math.min(x, 1)), on ? 0.02 : 0.08);
    let s = 0;
    if (lvl > 1e-4) {
      if (kind === 'metal') {
        if (i % 64 === 0) { bp1.set('bandpass', 1600 + 1800 * x, 7); bp2.set('bandpass', 3300 + 2200 * x, 9); lp.set('lowpass', 500 + 900 * x, 0.9); }
        const n = r() * 2 - 1;
        const ringing = bp1.run(n) * 2.2 + bp2.run(n) * 1.6;
        // stick-slip chatter: pulse train whose rate follows the slide, with jitter
        chatPh += chatRate / SR;
        if (chatPh >= 1) { chatPh -= 1; chatRate = (20 + 35 * x) * (0.75 + 0.5 * r()); }
        const chatter = 0.45 + 0.55 * Math.exp(-chatPh * 5);
        grindPh += ((70 + 70 * x) * (1 + (r() - 0.5) * 0.1)) / SR;
        const grind = lp.run(((grindPh % 1) * 2 - 1) + (r() - 0.5) * 0.6) * 0.9;
        s = (ringing + grind) * chatter;
      } else {
        if (i % 64 === 0) { bp1.set('bandpass', 900 + 2600 * x, 1.4); lp.set('lowpass', 1800 + 4000 * x, 0.8); }
        saw1 += (55 + 30 * x) / SR; saw2 += (55 + 30 * x) * 1.013 / SR; ring += (900 + 900 * x) / SR;
        const sw = ((saw1 % 1) * 2 - 1) + ((saw2 % 1) * 2 - 1);
        const rm = sw * ((ring % 1) < 0.5 ? 1 : -1);
        // bit-crush and sample-hold (grit)
        if (++crushStep >= 3) { crushStep = 0; held = Math.round(rm * 6) / 6; }
        s = lp.run(bp1.run(held) * 1.6 + sw * 0.25);
        s *= 0.6 + 0.4 * Math.sin(TAU * (18 + 20 * x) * t) ** 2;
      }
      // sparks: random clicks, more at speed
      if (r() < (0.0004 + 0.003 * x * x) * on) spark = 0.6 + 0.6 * r();
      if (i % 128 === 0) sp.set('bandpass', 5200, 2.5);
      s += sp.run((r() * 2 - 1) * spark) * 1.3;
      spark *= 0.992;
      s = hp.run(s) * lvl;
    }
    // energy drain (synth): a falling whine whose pitch says how much energy is left and whose level says how fast it goes
    const d = drain(t), e = energy(t);
    dl = smooth(dl, Math.min(d / 6, 1), 0.05);
    if (dl > 1e-4) {
      if (i % 64 === 0) dlp.set('lowpass', 2400, 2);
      drainPh += (260 + 900 * e) / SR;
      trem += 11 / SR;
      const sq = ((drainPh % 1) * 2 - 1) * 0.6 + Math.sin(TAU * drainPh) * 0.4;
      s += dlp.run(sq) * dl * 0.22 * (0.65 + 0.35 * Math.sin(TAU * trem));
    }
    b[i] = s;
  }
  return softclip(b, 1.3);
}

// ---------------------------------------------------------------- low-energy alarms
/** Today's alarm (v1 `alarm.energy`): three 1200 Hz square pips, 90 ms, 0.16 s apart, at level 0.09. */
function alarmToday() {
  const b = buf(0.6);
  for (let k = 0; k < 3; k++) for (let i = 0; i < 0.09 * SR; i++) { const t = i / SR; const e = Math.min(1, t / 0.005) * Math.exp(-t / 0.05); b[Math.round((k * 0.16) * SR) + i] += ((t * 1200) % 1 < 0.5 ? 1 : -1) * e * 0.09; }
  return b;
}
/** Option 1, "klaxon": two descending synth tones (a square and a triangle an octave apart), filtered. */
function klaxon(critical) {
  const notes = critical ? [1175, 880] : [880, 660];
  const dur = critical ? 0.13 : 0.18, gap = critical ? 0.02 : 0.03;
  const b = buf(2 * (dur + gap) + 0.15);
  const lp = new Biquad(); lp.set('lowpass', critical ? 4200 : 3000, 1.1);
  notes.forEach((f, k) => {
    const o = Math.round(k * (dur + gap) * SR);
    for (let i = 0; i < dur * SR + 0.08 * SR; i++) {
      const t = i / SR, env = Math.min(1, t / 0.006) * (t < dur ? 1 : Math.exp(-(t - dur) / 0.025));
      const sq = (t * f) % 1 < 0.5 ? 1 : -1, tri = 1 - 4 * Math.abs(((t * f * 0.5) % 1) - 0.5);
      b[o + i] += (sq * 0.55 + tri * 0.45) * env;
    }
  });
  for (let i = 0; i < b.length; i++) b[i] = lp.run(b[i]);
  return b;
}
/** Option 2, "heartbeat": a low lub-dub with a short rising chirp on top; faster and brighter when critical. */
function heartbeat(critical) {
  const b = buf(0.6);
  const beat = (at, amp) => { for (let i = 0; i < 0.16 * SR; i++) { const t = i / SR, f = 48 + 40 * Math.exp(-t / 0.03); b[Math.round(at * SR) + i] += Math.sin(TAU * f * t) * Math.exp(-t / 0.05) * amp; } };
  beat(0, 1); beat(0.16, 0.7);
  const f0 = critical ? 900 : 620;
  for (let i = 0; i < 0.12 * SR; i++) { const t = i / SR, f = f0 * (1 + 0.6 * t / 0.12); b[Math.round(0.02 * SR) + i] += Math.sin(TAU * f * t) * Math.min(1, t / 0.01) * Math.exp(-t / 0.06) * (critical ? 0.5 : 0.35); }
  return b;
}
/** The sting when the bar enters the red (once): a synth power-down sweep. */
function sting() {
  const b = buf(0.75);
  const lp = new Biquad();
  let p1 = 0, p2 = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / SR, f = 90 + 520 * Math.exp(-t / 0.18);
    if (i % 64 === 0) lp.set('lowpass', 300 + 4200 * Math.exp(-t / 0.2), 4);
    p1 += f / SR; p2 += (f * 1.5) / SR;
    const s = ((p1 % 1) * 2 - 1) + 0.5 * ((p2 % 1) * 2 - 1);
    b[i] = lp.run(s) * Math.min(1, t / 0.01) * Math.exp(-t / 0.3);
  }
  return softclip(b, 1.5);
}
function repeat(unit, every, sec, gain = 1) { const b = buf(sec); for (let t = 0; t < sec - 0.05; t += every) mixInto(b, unit, t, gain); return b; }

// ---------------------------------------------------------------- a race bed for the scenarios (engine + wind)
function bed(sec, speed) {
  const r = rng(7), b = buf(sec), lp = new Biquad(), wlp = new Biquad();
  let p1 = 0, p2 = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / SR, x = Math.min(speed(t) / 140, 1.2);
    if (i % 64 === 0) { lp.set('lowpass', 400 + 2200 * x, 1); wlp.set('bandpass', 350 + 2600 * x, 0.7); }
    p1 += (46 + 150 * x) / SR; p2 += (46 + 150 * x) * 2.01 / SR;
    const eng = lp.run((p1 % 1) * 2 - 1 + 0.5 * ((p2 % 1) * 2 - 1)) * (0.09 + 0.05 * x);
    const wind = wlp.run(r() * 2 - 1) * 0.28 * x * x;
    b[i] = eng + wind;
  }
  return b;
}

// ---------------------------------------------------------------- today's scrape (RaceSounds): band-passed white noise at 0.32 × intensity
function scrapeToday(sec, speed) {
  const r = rng(3), b = buf(sec), bp = new Biquad();
  let lvl = 0;
  for (let i = 0; i < b.length; i++) {
    const t = i / SR, v = speed(t), inten = v > 0 ? 0.08 + 0.3 * Math.min(v / 140, 1) : 0;
    lvl = smooth(lvl, inten * 0.32, 0.03);
    if (i % 64 === 0) bp.set('bandpass', 900 + inten * 3200, 1.6);
    b[i] = bp.run(r() * 2 - 1) * lvl;
  }
  return b;
}

// ================================================================ renders
// 1. Impacts, three strengths
wav('01-wall-impact-tap', normalise(impact(0.15, 11), -9));
wav('02-wall-impact-knock', normalise(impact(0.45, 12), -5));
wav('03-wall-impact-slam', normalise(impact(1, 13), -1));

// 2. Scrape options, a 4 s slide: on at 0.2 s, speed 60 → 140 → 70 m/s, off at 3.6 s; energy 70% → 52%
const slide = (t) => (t < 0.2 || t > 3.6 ? 0 : t < 1.6 ? 60 + 80 * ((t - 0.2) / 1.4) : 140 - 70 * ((t - 1.6) / 2));
const drainOf = (t) => (slide(t) > 0 ? 3 + 3 * Math.min(slide(t) / 140, 1) : 0);
const energyOf = (t) => 0.7 - 0.18 * Math.min(Math.max((t - 0.2) / 3.4, 0), 1);
wav('04-wall-scrape-A-metal', normalise(scrape('metal', 4.2, slide, drainOf, energyOf, 21), -3));
wav('05-wall-scrape-B-synth', normalise(scrape('synth', 4.2, slide, drainOf, energyOf, 22), -3));
wav('06-wall-scrape-TODAY', normalise(scrapeToday(4.2, slide), -3));

// 3. Low-energy alarms
wav('07-energy-alarm-TODAY', repeat(alarmToday(), 1.1, 3.5, 1 / 0.09 * 0.35));
wav('08-energy-sting-enter-red', normalise(sting(), -3));
wav('09-energy-alarm-1-klaxon-low', normalise(repeat(klaxon(false), 1.2, 3.6), -4));
wav('10-energy-alarm-1-klaxon-critical', normalise(repeat(klaxon(true), 0.6, 3.6), -3));
wav('11-energy-alarm-2-heartbeat-low', normalise(repeat(heartbeat(false), 1.0, 3.6), -4));
wav('12-energy-alarm-2-heartbeat-critical', normalise(repeat(heartbeat(true), 0.55, 3.6), -3));

// 4. Scenarios over a race bed (engine and wind at their in-game balance): today, then A + klaxon, then B + heartbeat
const SEC = 11;
const race = (t) => (t < 1 ? 120 : t < 1.1 ? 110 : t < 2 ? 120 : t >= 2 && t <= 4.5 ? 130 - 20 * ((t - 2) / 2.5) : t < 5 ? 100 : 110);
const sc = (t) => (t >= 2 && t <= 4.5 ? race(t) : 0);
const scDrain = (t) => (sc(t) > 0 ? 5 : 0);
const scEnergy = (t) => (t < 2 ? 0.45 : t < 4.5 ? 0.45 - 0.17 * ((t - 2) / 2.5) : t < 5.2 ? 0.28 - 0.06 * ((t - 4.5) / 0.7) : t < 8 ? 0.22 - 0.13 * ((t - 5.2) / 2.8) : 0.09);
function scenario(kind) {
  const b = bed(SEC, race);
  if (kind === 'today') {
    // today: the 1.0 s glance and the 4.8 s slam are below the impact threshold except the slam (intensity > 0.35)
    mixInto(b, scrapeToday(SEC, sc), 0, 1);
    const slam = buf(0.3); { const r = rng(5), lp = new Biquad(); for (let i = 0; i < slam.length; i++) { const t = i / SR; lp.set('lowpass', 2200 * Math.exp(-t / 0.08) + 180, 0.8); slam[i] = lp.run(r() * 2 - 1) * 0.5 * Math.exp(-t / 0.08) + Math.sin(TAU * (120 * Math.exp(-t / 0.15) + 45) * t) * 0.45 * Math.exp(-t / 0.08); } }
    mixInto(b, slam, 4.8, 0.5);
    for (let t = 5.3; t < SEC - 0.5; t += 1.1) mixInto(b, alarmToday(), t, 1);
  } else {
    mixInto(b, impact(0.2, 31), 1.0, 0.35);
    mixInto(b, scrape(kind === 'A' ? 'metal' : 'synth', SEC, sc, scDrain, scEnergy, 32), 0, kind === 'A' ? 0.6 : 0.42);
    mixInto(b, impact(0.9, 33), 4.8, 0.7);
    mixInto(b, sting(), 5.3, 0.3);
    const low = kind === 'A' ? klaxon(false) : heartbeat(false), crit = kind === 'A' ? klaxon(true) : heartbeat(true);
    for (let t = 6.0; t < 8; t += kind === 'A' ? 1.2 : 1.0) mixInto(b, low, t, kind === 'A' ? 0.24 : 0.42);
    for (let t = 8.0; t < SEC - 0.4; t += kind === 'A' ? 0.6 : 0.55) mixInto(b, crit, t, kind === 'A' ? 0.3 : 0.5);
  }
  return normalise(fadeEdges(b, 0.05), -1);
}
wav('13-scenario-TODAY', scenario('today'));
wav('14-scenario-A-metal-klaxon', scenario('A'));
wav('15-scenario-B-synth-heartbeat', scenario('B'));
