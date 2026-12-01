/**
 * The player's engine voice per weight class (IMPLEMENTATION §M6d, SPEC §8.4). Balanced is v1's engine exactly (three
 * oscillators through a low-pass, the boost's octave saw into the same filter); Light is higher and thinner (no sub
 * square); Heavy is lower, with a louder sub and a tanh drive after the filter. The class scales the pitch and the
 * cutoff that `RaceSounds` computes from v1's formulas, so with Balanced every number is v1's.
 */
import type { ShipDefinition } from '../core/contracts';
import { chassisById } from '../content/ships';
import type { AudioEngine } from './AudioEngine';
import { ParamSender } from './ParamSender';

export type EngineClass = 'light' | 'balanced' | 'heavy';

export interface EngineLayer {
  type: OscillatorType;
  /** Cents. */
  detune: number;
  level: number;
}

export interface EngineClassDef {
  /** × v1's frequency. */
  pitch: number;
  layers: readonly EngineLayer[];
  /** × v1's cutoff. */
  cutoff: number;
  q: number;
  /** A tanh drive after the filter (0: none). */
  drive: number;
}

const SAW: EngineLayer = { type: 'sawtooth', detune: 0, level: 0.5 };
const SAW_UP: EngineLayer = { type: 'sawtooth', detune: 14, level: 0.4 };
const SUB = (level: number): EngineLayer => ({ type: 'square', detune: -1200 + 6, level });
const semis = (n: number): number => Math.pow(2, n / 12);

export const ENGINE_CLASSES: Readonly<Record<EngineClass, EngineClassDef>> = {
  light: { pitch: semis(5), layers: [SAW, SAW_UP], cutoff: 1.15, q: 5, drive: 0 },
  balanced: { pitch: 1, layers: [SAW, SAW_UP, SUB(0.32)], cutoff: 1, q: 3.5, drive: 0 },
  heavy: { pitch: semis(-4), layers: [SAW, SAW_UP, SUB(0.55)], cutoff: 0.9, q: 3, drive: 2 },
};

/** A ship's weight class: its chassis's, or Balanced for a ship with no loadout (v1's roster). */
export function engineClassOf(def: Pick<ShipDefinition, 'loadout'>): EngineClass {
  const id = def.loadout?.chassisId;
  if (!id) return 'balanced';
  try {
    return chassisById(id).cls;
  } catch {
    return 'balanced';
  }
}

/** The drive's curve: tanh(g·x), scaled so ±1 stays ±1. */
export function driveCurve(gain: number, points = 1024): Float32Array<ArrayBuffer> {
  const c = new Float32Array(points);
  const k = Math.tanh(gain);
  for (let i = 0; i < points; i++) c[i] = Math.tanh(gain * ((i / (points - 1)) * 2 - 1)) / k;
  return c;
}

/** What `RaceSounds` sets each update, in v1's terms (the class scales frequency and cutoff). */
export interface EngineParams {
  base: number;
  cutoff: number;
  level: number;
  levelTau: number;
  boost: number;
  boostTau: number;
}

export class EngineVoice {
  readonly def: EngineClassDef;
  private readonly oscs: OscillatorNode[] = [];
  private readonly filter: BiquadFilterNode;
  private readonly gain: GainNode;
  private readonly shaper: WaveShaperNode | null = null;
  private readonly boostOsc: OscillatorNode;
  private readonly boostGain: GainNode;
  private readonly nodes: AudioNode[] = [];
  private readonly send = new ParamSender();

  /** Built in v1's order, so Balanced's calls are v1's exactly (the golden test). */
  constructor(
    private readonly engine: AudioEngine,
    ac: AudioContext,
    out: AudioNode,
    readonly cls: EngineClass,
  ) {
    const def = (this.def = ENGINE_CLASSES[cls]);
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    filter.Q.value = def.q;
    const gain = ac.createGain();
    gain.gain.value = 0;
    this.nodes.push(filter, gain);
    if (def.drive > 0) {
      const shaper = ac.createWaveShaper();
      shaper.curve = driveCurve(def.drive);
      filter.connect(shaper);
      shaper.connect(gain);
      this.nodes.push(shaper);
      this.shaper = shaper;
    } else {
      filter.connect(gain);
    }
    gain.connect(out);
    this.filter = filter;
    this.gain = gain;

    for (const l of def.layers) {
      const osc = ac.createOscillator();
      osc.type = l.type;
      osc.frequency.value = 60;
      osc.detune.value = l.detune;
      const g = ac.createGain();
      g.gain.value = l.level;
      osc.connect(g);
      g.connect(filter);
      osc.start();
      this.oscs.push(osc);
      this.nodes.push(osc, g);
    }

    // Boost layer: bright octave-up saw.
    const bo = ac.createOscillator();
    bo.type = 'sawtooth';
    bo.frequency.value = 120;
    const bg = ac.createGain();
    bg.gain.value = 0;
    bo.connect(bg);
    bg.connect(filter);
    bo.start();
    this.boostOsc = bo;
    this.boostGain = bg;
    this.nodes.push(bo, bg);
    engine.made(this.nodes.length);
  }

  update(t: number, p: EngineParams): void {
    const base = p.base * this.def.pitch;
    const tc = 0.05;
    const send = this.send;
    for (const osc of this.oscs) send.target(osc.frequency, base, t, tc);
    send.target(this.boostOsc.frequency, base * 2.01, t, tc);
    send.target(this.filter.frequency, p.cutoff * this.def.cutoff, t, 0.08);
    send.target(this.gain.gain, p.level, t, p.levelTau);
    send.target(this.boostGain.gain, p.boost, t, p.boostTau);
  }

  /** Fade the engine and its boost to silence. */
  silence(t: number, tau: number): void {
    this.send.target(this.gain.gain, 0, t, tau);
    this.send.target(this.boostGain.gain, 0, t, tau);
  }

  /** Fade out and let the nodes go (a new class replaces this voice). */
  dispose(t: number): void {
    this.silence(t, 0.02);
    let left = this.oscs.length + 1;
    const release = () => {
      if (--left > 0) return;
      for (const n of this.nodes) n.disconnect();
      this.engine.freed(this.nodes.length);
    };
    for (const o of [...this.oscs, this.boostOsc]) {
      o.onended = release;
      o.stop(t + 0.15);
    }
  }

  /** Tests: the voice's nodes. */
  debugNodes(): { oscs: OscillatorNode[]; boost: OscillatorNode; filter: BiquadFilterNode; shaper: WaveShaperNode | null; gain: GainNode; all: AudioNode[] } {
    return { oscs: [...this.oscs], boost: this.boostOsc, filter: this.filter, shaper: this.shaper, gain: this.gain, all: [...this.nodes] };
  }

  /** The output gain (the echo and tests). */
  get output(): GainNode {
    return this.gain;
  }
}
