/**
 * The two rival engine voices (IMPLEMENTATION §M6d, decision G): two pooled voices (a saw and a square an octave
 * down, a low-pass, a gain, a StereoPanner) for the two nearest rivals within 60 m. Ghosts never get one (they are
 * not in the race's ships). Pitch and cutoff follow the rival's speed and class as the player's engine does; the level
 * is the rival's engine level × v1's nearness × RIVAL_LEVEL; the pan is decision G's; a Doppler shift of
 * 1 + clamp(closing speed / 340, ±0.06). When the nearest pair changes, the voice that changes ship fades out in
 * 150 ms and in again on its new ship.
 */
import { Vector3 } from 'three';
import { CONFIG } from '../core/config';
import type { ShipId, ShipState } from '../core/contracts';
import { clamp } from '../core/math';
import type { AudioEngine } from './AudioEngine';
import { ENGINE_CLASSES, engineClassOf } from './EngineVoice';
import { RIVAL_LEVEL, RIVAL_MATCH } from './mixLevels';

export const RIVAL_RANGE = 60;
/** The hand-over: fade out over this long, then in on the new ship over the same. */
export const HANDOVER = 0.15;
export const DOPPLER_MAX = 0.06;
const SOUND_SPEED = 340;
const HAND_TAU = HANDOVER / 3;

/** v1's nearness: (1 − d/60)² × 0.85, 0 beyond. */
export const nearnessAt = (d: number): number => (d >= RIVAL_RANGE ? 0 : (1 - d / RIVAL_RANGE) ** 2 * 0.85);

/** The Doppler factor for a rival: > 1 while it closes on the player. */
export function dopplerFor(rival: Pick<ShipState, 'position' | 'velocity'>, player: Pick<ShipState, 'position' | 'velocity'>, tmp = new Vector3()): number {
  const to = tmp.subVectors(player.position, rival.position);
  const d = to.length();
  if (d < 1e-6) return 1;
  const closing = (rival.velocity.x - player.velocity.x) * to.x + (rival.velocity.y - player.velocity.y) * to.y + (rival.velocity.z - player.velocity.z) * to.z;
  return 1 + clamp(closing / d / SOUND_SPEED, -DOPPLER_MAX, DOPPLER_MAX);
}

/** The two nearest rivals within range (by distance), as ship ids; `out` is reused (no allocation per update). */
export function nearestRivals(player: ShipState, ships: readonly ShipState[], out: ShipId[] = []): ShipId[] {
  let a: ShipState | null = null;
  let b: ShipState | null = null;
  let da = RIVAL_RANGE;
  let db = RIVAL_RANGE;
  for (const s of ships) {
    if (s === player || s.def.id === player.def.id || s.status === 'retired') continue;
    const d = s.position.distanceTo(player.position);
    if (d < da) {
      b = a;
      db = da;
      a = s;
      da = d;
    } else if (d < db) {
      b = s;
      db = d;
    }
  }
  out.length = 0;
  if (a) out.push(a.def.id);
  if (b) out.push(b.def.id);
  return out;
}

/** Skip a param update that would not be heard: within 0.5% of what was last sent (and both not zero). */
const same = (a: number, b: number): boolean => a === b || Math.abs(a - b) <= 0.005 * Math.max(Math.abs(a), Math.abs(b));

interface Voice {
  oscs: OscillatorNode[];
  filter: BiquadFilterNode;
  gain: GainNode;
  panner: StereoPannerNode;
  /** The ship it sounds now, and (while `swapping`) the one it fades over to (null: it falls idle). */
  ship: ShipId | null;
  next: ShipId | null;
  swapping: boolean;
  /** When the fade-out of a hand-over ends (audio clock). */
  swapAt: number;
  /** The next update sets pitch and pan at once (a new ship on a silent voice). */
  snap: boolean;
  /** The values last sent: pitch, cutoff, level, pan (an update that changes none of them sends nothing). */
  sent: [number, number, number, number];
}

export interface RivalFrame {
  player: ShipState;
  ships: readonly ShipState[];
  /** The race is live (racing or counting down, not paused). */
  live: boolean;
  /** The pan for a point (decision G), 0 under MONO. */
  pan(point: Vector3): number;
}

export class RivalVoices {
  private readonly voices: Voice[] = [];
  private readonly tmp = new Vector3();
  private readonly want: ShipId[] = [];

  constructor(
    private readonly engine: AudioEngine,
    ac: AudioContext,
    out: AudioNode,
  ) {
    for (let i = 0; i < 2; i++) this.voices.push(this.build(ac, out));
  }

  private build(ac: AudioContext, out: AudioNode): Voice {
    const filter = ac.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 300;
    filter.Q.value = 3.5;
    const gain = ac.createGain();
    gain.gain.value = 0;
    const panner = ac.createStereoPanner();
    panner.pan.value = 0;
    filter.connect(gain);
    gain.connect(panner);
    panner.connect(out);
    this.engine.panners.add(panner);
    const oscs: OscillatorNode[] = [];
    for (const [type, detune] of [['sawtooth', 0], ['square', -1200 + 6]] as const) {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.value = 60;
      o.detune.value = detune;
      o.connect(filter);
      o.start();
      oscs.push(o);
    }
    this.engine.made(5);
    return { oscs, filter, gain, panner, ship: null, next: null, swapping: false, swapAt: 0, snap: false, sent: [0, 0, 0, 0] };
  }

  /** Per audio update (40 Hz, after physics): who the voices follow, and their pitch, level and pan. */
  update(t: number, f: RivalFrame): void {
    const want = nearestRivals(f.player, f.live ? f.ships : [], this.want);
    // A voice keeps a ship that is still wanted; the others take the wanted ships no voice has.
    const targetOf = (v: Voice) => (v.swapping ? v.next : v.ship);
    const keep = this.voices.map((v) => {
      const target = targetOf(v);
      return target !== null && want.includes(target);
    });
    const free = want.filter((id) => !this.voices.some((v, i) => keep[i] && targetOf(v) === id));
    this.voices.forEach((v, i) => {
      if (keep[i]) return;
      const take = free.shift() ?? null;
      if (v.swapping) v.next = take;
      else if (v.ship === null) {
        v.ship = take; // an idle voice is silent: it starts on its ship at once
        v.snap = true;
      } else {
        // Hand over: fade out, then follow `take` (or fall idle).
        v.swapping = true;
        v.next = take;
        v.swapAt = t + HANDOVER;
        this.level(v, 0, t);
      }
    });
    for (const v of this.voices) {
      if (v.swapping) {
        if (t < v.swapAt) continue; // still fading out
        v.swapping = false;
        v.ship = v.next;
        v.next = null;
        v.snap = true;
      }
      const ship = v.ship === null ? undefined : f.ships.find((s) => s.def.id === v.ship);
      if (!ship) {
        v.ship = null;
        this.level(v, 0, t);
        continue;
      }
      this.sound(v, ship, t, f);
    }
  }

  private sound(v: Voice, ship: ShipState, t: number, f: RivalFrame): void {
    const def = ENGINE_CLASSES[engineClassOf(ship.def)];
    const ratio = clamp(ship.speed / CONFIG.TOP_SPEED, 0, 1.4);
    const throttle = ship.status === 'racing' ? ship.lastControls.throttle : 0.25;
    const base = (46 + 150 * Math.min(ratio, 1) + 42 * Math.max(0, ratio - 1) + throttle * 14) * def.pitch * dopplerFor(ship, f.player, this.tmp);
    const cutoff = (260 + 2300 * Math.min(ratio, 1.2) + throttle * 700 + (ship.boosting ? 1400 : 0)) * def.cutoff;
    const level = (0.035 + 0.075 * throttle + 0.05 * Math.min(ratio, 1)) * nearnessAt(ship.position.distanceTo(f.player.position)) * RIVAL_LEVEL * RIVAL_MATCH;
    const pan = this.engine.mono ? 0 : f.pan(ship.position);
    const sent = v.sent;
    if (v.snap) {
      // A new ship: its pitch and pan at once (the voice is silent), then it fades in.
      v.snap = false;
      for (const o of v.oscs) o.frequency.setValueAtTime(base, t);
      v.filter.frequency.setValueAtTime(cutoff, t);
      v.panner.pan.setValueAtTime(pan, t);
      sent[0] = base;
      sent[1] = cutoff;
      sent[3] = pan;
    } else {
      if (!same(sent[0], base)) for (const o of v.oscs) o.frequency.setTargetAtTime((sent[0] = base), t, 0.05);
      if (!same(sent[1], cutoff)) v.filter.frequency.setTargetAtTime((sent[1] = cutoff), t, 0.08);
      if (Math.abs(sent[3] - pan) > 0.01) v.panner.pan.setTargetAtTime((sent[3] = pan), t, 0.05);
    }
    this.level(v, level, t);
  }

  private level(v: Voice, level: number, t: number): void {
    if (same(v.sent[2], level)) return;
    v.sent[2] = level;
    v.gain.gain.setTargetAtTime(level, t, HAND_TAU);
  }

  /** Fade both voices out (detach, pause). */
  silence(t: number, tau: number): void {
    for (const v of this.voices) {
      v.gain.gain.setTargetAtTime(0, t, tau);
      v.sent[2] = 0;
      v.ship = null;
      v.next = null;
      v.swapping = false;
    }
  }

  /** Which ship each voice follows (tests, debug). */
  get ships(): Array<ShipId | null> {
    return this.voices.map((v) => v.ship);
  }

  /** Tests: the voices' nodes. */
  debugNodes(): Array<{ oscs: OscillatorNode[]; gain: GainNode; panner: StereoPannerNode; filter: BiquadFilterNode }> {
    return this.voices.map(({ oscs, gain, panner, filter }) => ({ oscs, gain, panner, filter }));
  }
}
