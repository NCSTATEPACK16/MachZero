/**
 * The ambience bus's voices (IMPLEMENTATION §M6d): the world's loop and the crowd's, both mono, rendered in the
 * Worker (`sfx/ambience.ts`) when a world is selected (the backdrop race's track), played as looping buffers.
 *
 * - The bus's level is EFFECTS × AMBIENCE_LEVEL × the speed fade: 0 dB up to 100 km/h (27.8 m/s), falling linearly
 *   in dB to −12 dB at CONFIG.TOP_SPEED (time constant 0.3 s); silent in the menus (`title`) and while paused, on
 *   from the countdown.
 * - A new world's loop crossfades with the old one over 0.5 s when it lands.
 * - The crowd's gain follows the player's distance along the track to the start line: 1 within 30 m, falling to 0
 *   at 150 m; a cheer (+6 dB over 1 s, back over 2 s) at GO and at the player's finish.
 */
import { CONFIG } from '../core/config';
import type { AudioEngine } from './AudioEngine';
import { AMBIENCE_SHARE } from './BufferCache';
import { AMBIENCE_TRIM, CROWD_LEVEL } from './mixLevels';
import { AMBIENCE_RATE_HZ, isAmbienceId, type AmbienceId } from './sfx/ambienceMeta';

/** The speed fade starts above this speed (100 km/h). */
export const FADE_FROM = 27.8;
export const FADE_DB = -12;
export const FADE_TAU = 0.3;
/** One world's loop and the crowd's, held at once (§M6.5: mono, ≤ 12 s each). */
export const AMBIENCE_BYTES = AMBIENCE_SHARE;
const CROSSFADE = 0.5;
export const CROWD_NEAR = 30;
export const CROWD_FAR = 150;
/** The cheer: +6 dB over 1 s, back over 2 s. */
export const CHEER = 2;
const CHEER_UP = 1;
const CHEER_DOWN = 2;

/** Bytes of a mono loop of `seconds` at the ambience rate. */
export const ambienceBytes = (seconds: number): number => Math.round(seconds * AMBIENCE_RATE_HZ) * 4;

/** The ambience's speed fade in dB. */
export function speedFadeDb(speed: number): number {
  if (speed <= FADE_FROM) return 0;
  return FADE_DB * Math.min(1, (speed - FADE_FROM) / (CONFIG.TOP_SPEED - FADE_FROM));
}

/** The crowd's gain at `metres` from the start line, along the track. */
export function crowdGain(metres: number): number {
  if (metres <= CROWD_NEAR) return 1;
  return Math.max(0, 1 - (metres - CROWD_NEAR) / (CROWD_FAR - CROWD_NEAR));
}

/** Where the samples come from (the render client, or a test). */
export interface AmbienceSource {
  request(id: AmbienceId): Promise<Float32Array | null>;
}

interface Loop {
  id: AmbienceId;
  src: AudioBufferSourceNode;
  gain: GainNode;
}

export interface AmbienceFrame {
  /** The track's world (each world has an ambience). */
  worldId: string;
  /** The ambience sounds (countdown, racing, results); silent in `title` and while paused. */
  on: boolean;
  speed: number;
  /** The player's distance along the track to the start line (m). */
  toLine: number;
}

export class AmbiencePlayer {
  private world: Loop | null = null;
  private crowd: Loop | null = null;
  private crowdGainNode: GainNode | null = null;
  private wanted: AmbienceId | null = null;
  private readonly samples = new Map<AmbienceId, Float32Array>();
  private readonly asked = new Set<AmbienceId>();
  private fade = 0;
  private crowdSent = -1;

  constructor(
    private readonly engine: AudioEngine,
    private readonly source: AmbienceSource,
  ) {
    // A rebuilt context (BF.2): the loops go with the old one; the next update starts them again from the samples kept.
    engine.onRebuild(() => {
      this.world = null;
      this.crowd = null;
      this.crowdGainNode = null;
      this.crowdSent = -1;
    });
  }

  /** Bytes of loop samples held (the debug hook's bufferBytes). */
  get bufferBytes(): number {
    let n = 0;
    for (const s of this.samples.values()) n += s.byteLength;
    return n;
  }

  /** The world loop playing now (tests, debug). */
  get playing(): AmbienceId | null {
    return this.world?.id ?? null;
  }

  /** The ambience bus's speed fade now (linear; tests). */
  get level(): number {
    return this.fade;
  }

  /** Per audio update. */
  update(t: number, f: AmbienceFrame): void {
    const id = isAmbienceId(f.worldId) && f.worldId !== 'crowd' ? f.worldId : null;
    if (id !== this.wanted) {
      this.wanted = id;
      if (id) this.ask(id);
      else this.stopWorld(t);
    }
    this.ask('crowd');
    if (id && this.world?.id !== id && this.samples.has(id)) this.startWorld(t, id);
    if (!this.crowd && this.samples.has('crowd')) this.startCrowd(t);
    // The fade in steps of 0.25 dB, and the crowd's gain only when it moves: an update that changes nothing sends nothing.
    const fade = f.on ? Math.pow(10, Math.round(speedFadeDb(f.speed) * 4) / 80) : 0;
    if (fade !== this.fade) {
      this.fade = fade;
      this.engine.setAmbienceFade(fade, FADE_TAU);
    }
    const crowd = Math.round(crowdGain(f.toLine) * 100) / 100;
    if (this.crowdGainNode && crowd !== this.crowdSent) {
      this.crowdSent = crowd;
      this.crowdGainNode.gain.setTargetAtTime(crowd * CROWD_LEVEL, t, 0.25);
    }
  }

  /** A cheer from the crowd (GO, the player's finish). */
  cheer(t: number): void {
    const g = this.crowd?.gain.gain;
    if (!g) return;
    g.cancelScheduledValues(t);
    g.setValueAtTime(1, t);
    g.linearRampToValueAtTime(CHEER, t + CHEER_UP);
    g.linearRampToValueAtTime(1, t + CHEER_UP + CHEER_DOWN);
  }

  /** Silence now (detach, pause). */
  silence(): void {
    if (this.fade === 0) return;
    this.fade = 0;
    this.engine.setAmbienceFade(0, 0.08 / 3);
  }

  private ask(id: AmbienceId): void {
    if (this.samples.has(id) || this.asked.has(id)) return;
    this.asked.add(id);
    void this.source.request(id).then((data) => {
      this.asked.delete(id);
      if (!data) return;
      // Keep the crowd and the world wanted now; let any other world go.
      for (const k of [...this.samples.keys()]) if (k !== 'crowd' && k !== this.wanted && k !== this.world?.id) this.samples.delete(k);
      if (id === 'crowd' || id === this.wanted) this.samples.set(id, data);
    });
  }

  private loop(id: AmbienceId, out: AudioNode, level: number): Loop | null {
    const ac = this.engine.ac;
    const data = this.samples.get(id);
    if (!ac || !data) return null;
    const buf = ac.createBuffer(1, data.length, AMBIENCE_RATE_HZ);
    buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ac.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(out);
    const t = ac.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + CROSSFADE);
    src.start(t);
    this.engine.made(2);
    return { id, src, gain };
  }

  private startWorld(t: number, id: AmbienceId): void {
    const bus = this.engine.ambience;
    if (!bus) return;
    this.stopWorld(t);
    this.world = this.loop(id, bus, AMBIENCE_TRIM[id as Exclude<AmbienceId, 'crowd'>] ?? 1);
    // The old world's samples go now that its loop is let go.
    for (const k of [...this.samples.keys()]) if (k !== 'crowd' && k !== id) this.samples.delete(k);
  }

  private stopWorld(t: number): void {
    const w = this.world;
    if (!w) return;
    this.world = null;
    w.gain.gain.cancelScheduledValues(t);
    w.gain.gain.setTargetAtTime(0, t, CROSSFADE / 3);
    w.src.stop(t + CROSSFADE + 0.05);
    w.src.onended = () => {
      w.src.disconnect();
      w.gain.disconnect();
      this.engine.freed(2);
    };
  }

  private startCrowd(t: number): void {
    const ac = this.engine.ac;
    const bus = this.engine.ambience;
    if (!ac || !bus) return;
    const g = ac.createGain();
    g.gain.value = 0;
    g.connect(bus);
    this.engine.made(1);
    this.crowdGainNode = g;
    this.crowd = this.loop('crowd', g, 1);
    void t;
  }
}
