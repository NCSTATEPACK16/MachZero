/**
 * The audio context and the mix graph (IMPLEMENTATION §M6.1, decisions B, I, J, K). Owned by the App for the page's
 * lifetime through `AudioSystem`.
 *
 * Four buses (music, sfx, ui, ambience) under the master (MASTER × 0.8, v1's level), then v1's compressor, the output
 * trim, a limiter and a tanh soft clip (ceiling −3 dBFS), and a mono node while MONO is on; the echo send off the sfx
 * bus; `navigator.audioSession.type = 'ambient'` before the
 * context (the ringer switch); a hidden page pauses the race and suspends the context; a visible one resumes it and
 * raises the master from silence over 0.5 s; `touchend` also unlocks, and the unlock listeners come back whenever the
 * context is not running after a resume (iOS can leave it `interrupted`).
 *
 * Sound after an app switch (IMPLEMENTATION §BF.2): one recovery path, `ensureRunning`, on visible, `pageshow`,
 * `focus`, the context's `statechange`, `devicechange` and every unpause. It resumes, then checks that the clock
 * really moves (the heartbeat: 0.2 s in 300 ms; WebKit can read `running` and stay silent). If not, the next gesture
 * suspends and resumes; if still not, the context is rebuilt (at most once per 10 s): every `onRebuild` listener lets
 * the old context's nodes go, and every `onContext` listener builds again on the new one. After two failed rebuilds
 * `onStuck` shows the "Tap for sound" chip, whose tap rebuilds at once.
 */
import { clamp } from '../core/math';
import { AMBIENCE_LEVEL, ECHO, MUSIC_TRIM, OUTPUT_TRIM, UI_LEVEL } from './mixLevels';

/** v1's master level at MASTER = 1. */
export const MASTER_LEVEL = 0.8;
/** The bus levels live in the mix table. */
export { AMBIENCE_LEVEL, MUSIC_TRIM, UI_LEVEL };
/** Slider changes ramp with this time constant (v1's). */
export const LEVEL_TAU = 0.02;
/** The master rises from silence over this long when the page is shown again. */
export const RESUME_FADE = 0.5;
/** The soft clip's ceiling (−3 dBFS). */
export const CLIP_CEILING = 0.708;
const NOISE_SECONDS = 2;
/** The heartbeat (BF.2): sound flows if the context's clock moved at least HEARTBEAT_MIN s in HEARTBEAT_MS. */
export const HEARTBEAT_MS = 300;
export const HEARTBEAT_MIN = 0.2;
/** At most one rebuild per this many ms (the chip's tap excepted). */
export const REBUILD_GAP_MS = 10_000;
/** Failed rebuilds before the "Tap for sound" chip. */
export const REBUILDS_BEFORE_CHIP = 2;
/** The events that count as a gesture for the recovery (BF.2 step 3). */
const GESTURES = ['touchend', 'pointerup', 'keydown', 'click'] as const;

/** The audio session (BF.2 decision 5): `ambient` obeys the ringer switch; `playback` plays through it. */
export type SessionType = 'ambient' | 'playback';

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const hasWindow = (): boolean => typeof window !== 'undefined' && typeof window.addEventListener === 'function';

export interface EngineLevels {
  master: number;
  music: number;
  effects: number;
  muted: boolean;
}

type Ctor = new (opts?: AudioContextOptions) => AudioContext;

/** Build the soft clip's curve: tanh, scaled so the output never exceeds `ceiling`. */
export function softClipCurve(points = 2048, ceiling = CLIP_CEILING): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(points);
  for (let i = 0; i < points; i++) {
    const x = (i / (points - 1)) * 2 - 1;
    curve[i] = ceiling * Math.tanh(x / ceiling);
  }
  return curve;
}

export class AudioEngine {
  ac: AudioContext | null = null;
  master: GainNode | null = null;
  compressor: DynamicsCompressorNode | null = null;
  /** The sfx bus (race sounds). */
  sfx: GainNode | null = null;
  music: GainNode | null = null;
  ui: GainNode | null = null;
  ambience: GainNode | null = null;
  limiter: DynamicsCompressorNode | null = null;
  /** The echo send off the sfx bus (§M6.1; on in a pipe or on the Spine, M6d). */
  echo: GainNode | null = null;
  private echoOn = false;
  clip: WaveShaperNode | null = null;
  monoNode: GainNode | null = null;
  noiseBuffer: AudioBuffer | null = null;

  /** Every node audio code has alive (the fixed graph and every voice): the §M6.5 budget. */
  nodeCount = 0;
  mono = false;
  /** Panners alive, so MONO can zero them. */
  readonly panners = new Set<StereoPannerNode>();

  private levels: EngineLevels = { master: 1, music: 0.7, effects: 1, muted: false };
  /** The ambience's speed fade (M6d): × the ambience bus; 0 until a race sounds it. */
  private ambienceFade = 0;
  private listening = false;
  private readonly contextListeners: Array<(ac: AudioContext) => void> = [];
  private readonly rebuildListeners: Array<() => void> = [];
  private hiddenHandler: (() => void) | null = null;
  private readonly hasDom: boolean;
  private session: SessionType = 'ambient';
  /** The heartbeat in flight for `ensureRunning` (one at a time). */
  private beat: Promise<boolean> | null = null;
  private gestureArmed = false;
  private recovering = false;
  private lastRebuild = -Infinity;
  private failedRebuilds = 0;
  /** Contexts rebuilt so far (tests, debug). */
  rebuilds = 0;
  /** Sound is stuck after two failed rebuilds: the "Tap for sound" chip shows (`onStuck`). */
  stuck = false;
  onStuck: ((stuck: boolean) => void) | null = null;

  constructor() {
    this.hasDom = typeof window !== 'undefined' && typeof document !== 'undefined';
    if (this.hasDom) {
      this.listen();
      document.addEventListener('visibilitychange', this.onVisibility);
      window.addEventListener('pageshow', this.onShown);
      window.addEventListener('focus', this.onShown);
      const md = (navigator as Navigator & { mediaDevices?: EventTarget }).mediaDevices;
      md?.addEventListener?.('devicechange', this.onShown);
    }
  }

  /** Before a rebuild: let everything that belongs to the old context go (its `onContext` listener builds it again). */
  onRebuild(fn: () => void): void {
    this.rebuildListeners.push(fn);
  }

  /** Run `fn` when the context exists (now, if it already does). Voices are built here. */
  onContext(fn: (ac: AudioContext) => void): void {
    this.contextListeners.push(fn);
    if (this.ac) fn(this.ac);
  }

  /** What to do when the page is hidden (the App pauses a race that is running or counting down). */
  onHidden(fn: (() => void) | null): void {
    this.hiddenHandler = fn;
  }

  get state(): string {
    return this.ac ? this.ac.state : 'none';
  }

  get running(): boolean {
    return this.ac?.state === 'running';
  }

  setLevels(levels: EngineLevels): void {
    this.levels = { master: clamp(levels.master, 0, 1), music: clamp(levels.music, 0, 1), effects: clamp(levels.effects, 0, 1), muted: levels.muted };
    this.applyLevels();
  }

  /** MONO is on (a voice's own pan goes to the centre). */
  get isMono(): boolean {
    return this.mono;
  }

  get muted(): boolean {
    return this.levels.muted;
  }

  setMono(on: boolean): void {
    if (this.mono === on) return;
    this.mono = on;
    this.wireOutput();
    const ac = this.ac;
    if (on && ac) for (const p of this.panners) p.pan.setTargetAtTime(0, ac.currentTime, LEVEL_TAU);
  }

  /** Count nodes made by audio code (`made`) and released at `disconnect` (`freed`). */
  made(n = 1): void {
    this.nodeCount += n;
  }
  freed(n = 1): void {
    this.nodeCount = Math.max(0, this.nodeCount - n);
  }

  dispose(): void {
    if (this.listening) this.stopListening();
    this.disarmGesture();
    if (this.hasDom) {
      document.removeEventListener('visibilitychange', this.onVisibility);
      window.removeEventListener('pageshow', this.onShown);
      window.removeEventListener('focus', this.onShown);
      (navigator as Navigator & { mediaDevices?: EventTarget }).mediaDevices?.removeEventListener?.('devicechange', this.onShown);
    }
    this.ac?.removeEventListener?.('statechange', this.onStateChange);
    void this.ac?.close().catch(() => undefined);
    this.ac = null;
  }

  /** "Sound in silent mode" (BF.2 decision 5): `playback` plays with the ringer switch on silent. Set now and at build. */
  setSessionType(type: SessionType): void {
    this.session = type;
    if (this.ac) setAudioSession(type);
  }

  get sessionType(): SessionType {
    return this.session;
  }

  // ---------------------------------------------------------------------
  // Levels
  // ---------------------------------------------------------------------

  private masterLevel(): number {
    return this.levels.muted ? 0 : MASTER_LEVEL * this.levels.master;
  }

  private applyLevels(): void {
    if (!this.ac || !this.master || !this.sfx) return;
    const t = this.ac.currentTime;
    this.master.gain.setTargetAtTime(this.masterLevel(), t, LEVEL_TAU);
    this.sfx.gain.setTargetAtTime(this.levels.effects, t, LEVEL_TAU);
    this.music?.gain.setTargetAtTime(this.levels.music * MUSIC_TRIM, t, LEVEL_TAU);
    this.ui?.gain.setTargetAtTime(this.levels.effects * UI_LEVEL, t, LEVEL_TAU);
    this.ambience?.gain.setTargetAtTime(this.levels.effects * AMBIENCE_LEVEL * this.ambienceFade, t, LEVEL_TAU);
  }

  /** The ambience bus's speed fade: EFFECTS × AMBIENCE_LEVEL × `fade`, ramping with `tau`. */
  setAmbienceFade(fade: number, tau: number): void {
    this.ambienceFade = fade;
    if (this.ac && this.ambience) this.ambience.gain.setTargetAtTime(this.levels.effects * AMBIENCE_LEVEL * fade, this.ac.currentTime, tau);
  }

  // ---------------------------------------------------------------------
  // Context lifecycle
  // ---------------------------------------------------------------------

  private listen(): void {
    window.addEventListener('pointerdown', this.unlock, { passive: true });
    window.addEventListener('keydown', this.unlock, { passive: true });
    window.addEventListener('touchstart', this.unlock, { passive: true });
    window.addEventListener('touchend', this.unlock, { passive: true });
    this.listening = true;
  }

  private stopListening(): void {
    this.listening = false;
    window.removeEventListener('pointerdown', this.unlock);
    window.removeEventListener('keydown', this.unlock);
    window.removeEventListener('touchstart', this.unlock);
    window.removeEventListener('touchend', this.unlock);
  }

  /** Create the context on the first input; resume it on every later one until it runs. */
  readonly unlock = (): void => {
    if (!this.ac) this.build();
    const ac = this.ac;
    if (!ac) return;
    if (ac.state === 'suspended' || (ac.state as string) === 'interrupted') void ac.resume().catch(() => undefined);
    if (ac.state === 'running' && this.listening) this.stopListening();
  };

  private readonly onVisibility = (): void => {
    const ac = this.ac;
    if (document.hidden) {
      this.hiddenHandler?.();
      if (ac) void ac.suspend().catch(() => undefined);
      return;
    }
    if (!ac) return;
    this.fadeIn(ac);
    this.ensureRunning('visible');
  };

  /** `pageshow`, `focus`, `devicechange` (AirPods): check the sound. */
  private readonly onShown = (): void => {
    this.ensureRunning('shown');
  };

  /** The context's state moved (an interruption, a resume): check the sound, unless we moved it ourselves. */
  private readonly onStateChange = (): void => {
    if (this.recovering || (this.hasDom && document.hidden)) return;
    this.ensureRunning('statechange');
  };

  /** The master rises from silence over RESUME_FADE. */
  private fadeIn(ac: AudioContext): void {
    const master = this.master;
    if (!master) return;
    const t = ac.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setValueAtTime(0, t);
    master.gain.linearRampToValueAtTime(this.masterLevel(), t + RESUME_FADE);
  }

  // ---------------------------------------------------------------------
  // Recovery (BF.2)
  // ---------------------------------------------------------------------

  /**
   * Make sure sound flows: resume if not running (the unlock listeners come back if that fails), then the heartbeat;
   * a clock that does not move arms the gesture step. `reason` is for debugging only. Does nothing without a context
   * or while the page is hidden.
   */
  ensureRunning(reason: string): void {
    void reason;
    const ac = this.ac;
    if (!ac || ac.state === 'closed' || (this.hasDom && document.hidden)) return;
    if (ac.state !== 'running') {
      void ac
        .resume()
        .catch(() => undefined)
        .then(() => {
          if (this.ac === ac && ac.state !== 'running' && !this.listening && hasWindow()) this.listen();
        });
    }
    void this.heartbeat(ac, false).then((ok) => {
      if (this.ac !== ac || this.recovering) return;
      if (ok) this.healthy();
      else this.armGesture();
    });
  }

  /**
   * The heartbeat: read the clock, read it again HEARTBEAT_MS later (one timer, never per frame). `fresh` starts a
   * new one; otherwise a heartbeat in flight is shared.
   */
  private heartbeat(ac: AudioContext, fresh: boolean): Promise<boolean> {
    if (this.beat && !fresh) return this.beat;
    const t0 = ac.currentTime;
    const p = new Promise<boolean>((resolve) => {
      setTimeout(() => {
        if (this.beat === p) this.beat = null;
        resolve(this.ac === ac && ac.currentTime - t0 >= HEARTBEAT_MIN);
      }, HEARTBEAT_MS);
    });
    if (!fresh) this.beat = p;
    return p;
  }

  private healthy(): void {
    this.failedRebuilds = 0;
    this.disarmGesture();
    this.setStuck(false);
  }

  private setStuck(stuck: boolean): void {
    if (this.stuck === stuck) return;
    this.stuck = stuck;
    this.onStuck?.(stuck);
  }

  /** Step 3: the next gesture suspends and resumes the context (once). */
  private armGesture(): void {
    if (this.gestureArmed || !hasWindow()) return;
    this.gestureArmed = true;
    for (const t of GESTURES) window.addEventListener(t, this.onGesture, { passive: true });
  }

  private disarmGesture(): void {
    if (!this.gestureArmed) return;
    this.gestureArmed = false;
    if (!hasWindow()) return;
    for (const t of GESTURES) window.removeEventListener(t, this.onGesture);
  }

  /** Whether the gesture step is waiting (tests, debug). */
  get gestureWaiting(): boolean {
    return this.gestureArmed;
  }

  private readonly onGesture = (): void => {
    this.disarmGesture();
    void this.recover();
  };

  /**
   * The gesture step: suspend, then resume, inside the gesture; then the heartbeat. Still silent: a rebuild (step 4),
   * unless one ran in the last 10 s, then its own heartbeat. Two failed rebuilds show the chip.
   */
  private async recover(): Promise<void> {
    const ac = this.ac;
    if (!ac || this.recovering) return;
    this.recovering = true;
    try {
      void ac.suspend().catch(() => undefined);
      void ac.resume().catch(() => undefined);
      if (await this.heartbeat(ac, true)) {
        this.healthy();
        return;
      }
      if (this.ac !== ac) return;
      if (nowMs() - this.lastRebuild < REBUILD_GAP_MS) {
        this.armGesture();
        return;
      }
      await this.rebuildAndCheck();
    } finally {
      this.recovering = false;
    }
  }

  /** Rebuild, resume, and judge the new context by its heartbeat. */
  private async rebuildAndCheck(): Promise<void> {
    this.rebuild();
    const ac = this.ac;
    if (!ac) return;
    if (ac.state !== 'running') {
      void ac.resume().catch(() => undefined);
      if (!this.listening && hasWindow()) this.listen();
    }
    if (await this.heartbeat(ac, true)) {
      this.healthy();
      return;
    }
    if (this.ac !== ac) return;
    this.failedRebuilds++;
    if (this.failedRebuilds >= REBUILDS_BEFORE_CHIP) this.setStuck(true);
    else this.armGesture();
  }

  /** The "Tap for sound" chip: rebuild now, inside the tap (no 10 s wait), and check. */
  tapForSound(): void {
    if (!this.ac) {
      this.unlock();
      return;
    }
    if (this.recovering) return;
    this.recovering = true;
    void this.rebuildAndCheck().finally(() => {
      this.recovering = false;
    });
  }

  /**
   * Step 4: close the old context and build a new graph. Every `onRebuild` listener lets the old context's nodes go;
   * every `onContext` listener runs again on the new one; the levels, MONO and the session come from state. The
   * master rises from silence over RESUME_FADE.
   */
  rebuild(): void {
    const old = this.ac;
    this.lastRebuild = nowMs();
    this.rebuilds++;
    for (const fn of this.rebuildListeners) fn();
    if (old) {
      old.removeEventListener?.('statechange', this.onStateChange);
      void old.close().catch(() => undefined);
    }
    this.ac = null;
    this.master = this.compressor = this.sfx = this.music = this.ui = this.ambience = this.limiter = this.echo = this.clip = this.monoNode = null;
    this.noiseBuffer = null;
    this.echoOn = false;
    this.nodeCount = 0;
    this.panners.clear();
    this.beat = null;
    this.build();
    if (this.ac) this.fadeIn(this.ac);
  }

  private build(): void {
    setAudioSession(this.session);
    const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
    const C = w.AudioContext ?? w.webkitAudioContext;
    if (!C) return;
    let ac: AudioContext;
    try {
      ac = new C({ latencyHint: 'interactive' });
    } catch {
      return;
    }
    this.ac = ac;
    ac.addEventListener?.('statechange', this.onStateChange);

    const compressor = ac.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 5;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.2;
    const master = ac.createGain();
    master.gain.value = this.masterLevel();
    master.connect(compressor);
    this.compressor = compressor;
    this.buildOutput(ac, compressor);
    this.master = master;
    const sfx = ac.createGain();
    sfx.gain.value = this.levels.effects;
    sfx.connect(master);
    this.sfx = sfx;
    this.made(3);
    this.buildBuses(ac, master);

    // Shared white-noise buffer used by every noise source.
    const len = Math.floor(ac.sampleRate * NOISE_SECONDS);
    const buf = ac.createBuffer(1, len, ac.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = buf;

    for (const fn of this.contextListeners) fn(ac);
  }

  /** Compressor → output trim → limiter → soft clip → (mono) → destination. */
  private buildOutput(ac: AudioContext, compressor: DynamicsCompressorNode): void {
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.1;
    const clip = ac.createWaveShaper();
    clip.curve = softClipCurve();
    clip.oversample = '2x';
    const mono = ac.createGain();
    mono.channelCount = 1;
    mono.channelCountMode = 'explicit';
    mono.channelInterpretation = 'speakers';
    // The output trim (M6d's mix pass): after v1's compressor, which works hard at race levels, so a lower input would
    // barely lower its output.
    const trim = ac.createGain();
    trim.gain.value = OUTPUT_TRIM;
    compressor.connect(trim);
    trim.connect(limiter);
    limiter.connect(clip);
    mono.connect(ac.destination);
    this.limiter = limiter;
    this.clip = clip;
    this.monoNode = mono;
    this.made(4);
    this.wireOutput();
  }

  private wireOutput(): void {
    const ac = this.ac;
    const clip = this.clip;
    const mono = this.monoNode;
    if (!ac || !clip || !mono) return;
    clip.disconnect();
    clip.connect(this.mono ? mono : ac.destination);
  }

  private buildBuses(ac: AudioContext, master: GainNode): void {
    const bus = (level: number): GainNode => {
      const g = ac.createGain();
      g.gain.value = level;
      g.connect(master);
      return g;
    };
    this.music = bus(this.levels.music * MUSIC_TRIM);
    this.ui = bus(this.levels.effects * UI_LEVEL);
    this.ambience = bus(this.levels.effects * AMBIENCE_LEVEL * this.ambienceFade);
    this.made(3);
    // The echo: sfx → send → delay ⟲ (low-pass → feedback) → master. It returns to the master, not into the sfx bus,
    // so its only loop is its own feedback; the sfx bus's level (EFFECTS) is already on what it sends.
    const send = ac.createGain();
    send.gain.value = 0;
    const delay = ac.createDelay(0.5);
    delay.delayTime.value = ECHO.delay;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = ECHO.lowpass;
    const fb = ac.createGain();
    fb.gain.value = ECHO.feedback;
    this.sfx!.connect(send);
    send.connect(delay);
    delay.connect(lp);
    lp.connect(fb);
    fb.connect(delay);
    lp.connect(master);
    this.echo = send;
    this.made(4);
  }

  /** The echo send rises to its level over 0.2 s (in a pipe, on the Spine) and falls over 0.4 s. */
  setEcho(on: boolean): void {
    if (on === this.echoOn || !this.ac || !this.echo) return;
    this.echoOn = on;
    this.echo.gain.setTargetAtTime(on ? ECHO.send : 0, this.ac.currentTime, (on ? ECHO.rise : ECHO.fall) / 3);
  }

  /** Whether the echo is on (tests, debug). */
  get echoing(): boolean {
    return this.echoOn;
  }
}

/**
 * The audio session (Safari 16.4+), set before the context exists and when the setting changes: `ambient` respects
 * the ringer switch and mixes with other apps; `playback` (BF.2's "Sound in silent mode") plays through it and stops
 * other apps' audio.
 */
export function setAudioSession(type: SessionType): void {
  try {
    const nav = (typeof navigator !== 'undefined' ? navigator : undefined) as (Navigator & { audioSession?: { type: string } }) | undefined;
    if (nav && 'audioSession' in nav && nav.audioSession) nav.audioSession.type = type;
  } catch {
    // Not supported: the default session behaves like `ambient` on iOS.
  }
}

/** The ringer switch is respected: an `ambient` audio session. */
export function setAmbientSession(): void {
  setAudioSession('ambient');
}
