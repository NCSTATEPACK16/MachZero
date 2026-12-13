/**
 * The player's wall contact voices (IMPLEMENTATION §BF.3 decisions 3–5): the metal scrape loop and its sparks, panned
 * to the wall's side, and the energy-drain whine. The filter and the two gains are built with the race sounds; the
 * panner and the two loops at the first contact, once their rendered buffers are in the bank (they render at load with
 * the presets), and they stay (6 nodes in all). The drain's oscillators exist only during contact. Every target goes
 * through a ParamSender: nothing is allocated per frame.
 */
import type { AudioEngine } from './AudioEngine';
import { PRESET_LEVELS } from './mixLevels';
import { ParamSender } from './ParamSender';
import type { SfxBank } from './SfxBank';

/** The slide (m/s) at which the scrape is at full level, rate and brightness: the top speed. */
export const SCRAPE_FULL = 140;
/** How long a contact holds the scrape after its last event (s); events come at 15 a second while sliding. */
export const SCRAPE_HOLD = 0.12;
const ATTACK_TAU = 0.02 / 3;
const RELEASE_TAU = 0.12 / 3;
/** The scrape comes from the wall's side: ± this pan (centred in mono by the engine's downmix). */
export const SCRAPE_PAN = 0.35;
/** The drain whine: full at this energy loss (per second); its smoothing; how long it runs on after it falls silent. */
export const DRAIN_FULL_RATE = 6;
const DRAIN_TAU = 0.05;
export const DRAIN_TAIL = 0.3;
/** The drain's level at full, under the scrape. */
export const DRAIN_LEVEL = 0.06;
/** The wind dips by this share at a full scrape (decision 5; the music does not dip). */
export const WIND_DIP = 0.4;

/** The scrape's live shape at a slide speed: level (0..1), playback rate, low-pass cutoff (Hz) and sparks (0..1.69). */
export function scrapeShape(slide: number): { level: number; rate: number; cutoff: number; sparks: number } {
  if (!(slide > 0)) return { level: 0, rate: 0.85, cutoff: 1500, sparks: 0 };
  const x = slide / SCRAPE_FULL;
  const xc = Math.min(x, 1);
  return { level: 0.45 + 0.55 * xc, rate: 0.85 + 0.35 * xc, cutoff: 1500 + 8500 * Math.min(x, 1.3), sparks: Math.min(x, 1.3) ** 2 };
}

/** The drain's pitch (Hz) at an energy fraction: it falls as the bar empties. */
export const drainPitch = (energyFrac: number): number => 260 + 900 * Math.min(Math.max(energyFrac, 0), 1);

interface Drain {
  sq: OscillatorNode;
  sine: OscillatorNode;
  lfo: OscillatorNode;
  gain: GainNode;
  nodes: AudioNode[];
}

export class WallVoice {
  private readonly send = new ParamSender();
  private panner: StereoPannerNode | null = null;
  private readonly filter: BiquadFilterNode;
  private readonly gain: GainNode;
  private readonly sparksGain: GainNode;
  private scrapeSrc: AudioBufferSourceNode | null = null;
  private sparksSrc: AudioBufferSourceNode | null = null;
  private drain: Drain | null = null;
  private lastContact = -Infinity;
  private slide = 0;
  private side: -1 | 1 = 1;
  private burst = 0;
  private drainLevel = 0;
  private drainQuiet = 0;
  private lastEnergy = -1;
  private paused = false;
  /** The scrape's level target now (0..1): the wind dips by it. */
  level = 0;

  constructor(
    private readonly engine: AudioEngine,
    private readonly ac: AudioContext,
    private readonly out: AudioNode,
    private readonly bank: SfxBank,
  ) {
    const filter = (this.filter = ac.createBiquadFilter());
    filter.type = 'lowpass';
    filter.frequency.value = 1500;
    filter.Q.value = 0.7;
    const gain = (this.gain = ac.createGain());
    gain.gain.value = 0;
    const sparks = (this.sparksGain = ac.createGain());
    sparks.gain.value = 0;
    filter.connect(gain);
    engine.made(3);
  }

  /** A wall contact of the player's: hold the scrape, take the side; an impact adds a burst to the drain. */
  contact(t: number, slide: number, side: -1 | 1, impact: number): void {
    this.build();
    this.lastContact = t;
    this.slide = slide;
    this.side = side;
    if (impact > 0) this.burst = Math.max(this.burst, Math.min(1, impact / 30));
  }

  /** Paused: everything fades in 80 ms (RaceSounds' pause), and stays silent until unpaused. */
  setPaused(paused: boolean, t: number, tau: number): void {
    this.paused = paused;
    if (paused) this.silence(t, tau);
  }

  silence(t: number, tau: number): void {
    this.level = 0;
    this.lastContact = -Infinity;
    this.send.target(this.gain.gain, 0, t, tau);
    this.send.target(this.sparksGain.gain, 0, t, tau);
    if (this.drain) this.send.target(this.drain.gain.gain, 0, t, tau);
    this.drainLevel = 0;
    this.burst = 0;
  }

  /** Every audio update (40 Hz): the scrape's shape, the drain from the player's energy loss while in contact. */
  update(t: number, dt: number, live: boolean, energy: number, energyMax: number): void {
    const touching = live && !this.paused && t - this.lastContact <= SCRAPE_HOLD;
    const shape = scrapeShape(touching ? this.slide : 0);
    this.level = shape.level;
    const tau = touching ? ATTACK_TAU : RELEASE_TAU;
    this.send.target(this.gain.gain, PRESET_LEVELS['wall.scrape'] * shape.level, t, tau);
    this.send.target(this.sparksGain.gain, PRESET_LEVELS['wall.sparks'] * shape.sparks, t, tau);
    if (touching) {
      this.send.target(this.filter.frequency, shape.cutoff, t, 0.04);
      if (this.scrapeSrc) this.send.target(this.scrapeSrc.playbackRate, shape.rate, t, 0.04);
      if (this.panner) this.send.target(this.panner.pan, this.engine.isMono ? 0 : this.side * SCRAPE_PAN, t, 0.02);
    }

    // The drain: the energy lost per second while touching, smoothed over 50 ms; an impact's burst on top.
    const lost = this.lastEnergy >= 0 && touching && dt > 0 ? Math.max(0, (this.lastEnergy - energy) / dt) : 0;
    this.lastEnergy = energy;
    const target = Math.max(Math.min(lost / DRAIN_FULL_RATE, 1), this.burst);
    this.burst = 0;
    this.drainLevel += (target - this.drainLevel) * (1 - Math.exp(-dt / DRAIN_TAU));
    if (!live || this.paused || this.drainLevel < 1e-3) this.drainLevel = 0;
    const frac = energyMax > 0 ? energy / energyMax : 0;
    if (this.drainLevel > 0.01) {
      this.drainQuiet = 0;
      const d = this.drain ?? (this.drain = this.buildDrain());
      this.send.target(d.gain.gain, DRAIN_LEVEL * this.drainLevel, t, DRAIN_TAU);
      this.send.target(d.sq.frequency, drainPitch(frac), t, 0.05);
      this.send.target(d.sine.frequency, drainPitch(frac), t, 0.05);
    } else if (this.drain) {
      this.send.target(this.drain.gain.gain, 0, t, DRAIN_TAU);
      this.drainQuiet += dt;
      if (this.drainQuiet >= DRAIN_TAIL) this.stopDrain(t);
    }
  }

  /** What the tests read: the targets sent, and whether the drain runs. */
  debug(): { gain: number; sparks: number; cutoff: number; rate: number | null; pan: number; drain: boolean; drainGain: number; drainPitch: number | null; looping: boolean } {
    return {
      gain: this.gain.gain.value,
      sparks: this.sparksGain.gain.value,
      cutoff: this.filter.frequency.value,
      rate: this.scrapeSrc ? this.scrapeSrc.playbackRate.value : null,
      pan: this.panner ? this.panner.pan.value : 0,
      drain: this.drain !== null,
      drainGain: this.drain ? this.drain.gain.gain.value : 0,
      drainPitch: this.drain ? this.drain.sq.frequency.value : null,
      looping: this.scrapeSrc !== null && this.sparksSrc !== null,
    };
  }

  /** At the first contact: the panner, then the loops once their buffers have rendered (a no-op after). */
  private build(): void {
    if (!this.panner) {
      const panner = (this.panner = this.ac.createStereoPanner());
      panner.pan.value = 0;
      this.gain.connect(panner);
      this.sparksGain.connect(panner);
      panner.connect(this.out);
      this.engine.panners.add(panner);
      this.engine.made(1);
    }
    if (!this.scrapeSrc) this.scrapeSrc = this.loop('wall.scrape', this.filter);
    if (!this.sparksSrc) this.sparksSrc = this.loop('wall.sparks', this.sparksGain);
  }

  private loop(id: 'wall.scrape' | 'wall.sparks', to: AudioNode): AudioBufferSourceNode | null {
    const buf = this.bank.buffer(id);
    if (!buf) return null;
    const src = this.ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(to);
    src.start(0, Math.random() * buf.duration);
    this.engine.made(1);
    return src;
  }

  /** The whine: a square and a sine in unison, through a 2.4 kHz low-pass, with an 11 Hz tremolo. */
  private buildDrain(): Drain {
    const ac = this.ac;
    const sq = ac.createOscillator();
    sq.type = 'square';
    const sqG = ac.createGain();
    sqG.gain.value = 0.6;
    const sine = ac.createOscillator();
    sine.type = 'sine';
    const sineG = ac.createGain();
    sineG.gain.value = 0.4;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    lp.Q.value = 2;
    // The tremolo: 0.65–1 at 11 Hz (a base of 0.825 and a swing of ±0.175).
    const trem = ac.createGain();
    trem.gain.value = 0.825;
    const lfo = ac.createOscillator();
    lfo.frequency.value = 11;
    const depth = ac.createGain();
    depth.gain.value = 0.175;
    const gain = ac.createGain();
    gain.gain.value = 0;
    sq.connect(sqG);
    sine.connect(sineG);
    sqG.connect(lp);
    sineG.connect(lp);
    lp.connect(trem);
    lfo.connect(depth);
    depth.connect(trem.gain);
    trem.connect(gain);
    gain.connect(this.out);
    for (const o of [sq, sine, lfo]) o.start();
    const nodes: AudioNode[] = [sq, sqG, sine, sineG, lp, trem, lfo, depth, gain];
    this.engine.made(nodes.length);
    return { sq, sine, lfo, gain, nodes };
  }

  private stopDrain(t: number): void {
    const d = this.drain;
    if (!d) return;
    this.drain = null;
    this.drainQuiet = 0;
    for (const o of [d.sq, d.sine, d.lfo]) o.stop(t + 0.05);
    d.gain.disconnect();
    this.engine.freed(d.nodes.length);
  }
}
