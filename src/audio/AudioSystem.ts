/**
 * The App's audio (IMPLEMENTATION §M6a): one object for the page's lifetime that keeps v1's public surface
 * (`attach`, `detach`, `update`, `setVolumes`, `muted`, `setMuted`, `dispose`) over the M6 parts: the engine (context
 * and graph), the SFX bank, the race sounds, the menu sounds, the music, the ambience and the render client.
 */
import type { FrameContext, IAudioSystem } from '../core/contracts';
import type { EventBus, GameBus, MenuEvents } from '../core/events';
import { AmbiencePlayer } from './AmbiencePlayer';
import { AudioEngine } from './AudioEngine';
import { LoudnessTap } from './LoudnessTap';
import { MenuSounds } from './MenuSounds';
import { MusicDirector, type JukeboxPick, type MusicInput } from './MusicDirector';
import { MusicPlayer } from './MusicPlayer';
import { RaceSounds } from './RaceSounds';
import { catalogEntry } from './songs/catalog';
import type { MusicId, StingerId } from './songs/format';
import { RenderClient, type RenderClientOptions } from './render/RenderClient';
import { SfxBank } from './SfxBank';
import { PRESET_IDS, PRESET_RATES, type PresetId } from './sfx/presetMeta';
import type { SoundId, UiSoundKind } from './soundTable';

export interface AudioDebug {
  state: string;
  /** BF.2 recovery: contexts rebuilt, the "Tap for sound" chip showing, the gesture step waiting, the audio session. */
  rebuilds: number;
  stuck: boolean;
  gestureWaiting: boolean;
  session: 'ambient' | 'playback';
  nodes: number;
  voices: number;
  bufferBytes: number;
  /** Milliseconds the preset batch took to render (null until it has). */
  presetsMs: number | null;
  /** Where the presets rendered: the Worker, or the main-thread fallback. */
  presetsBy: 'worker' | 'main' | null;
  /** v1's sounds playing from their rendered buffers (M6d; 24 once all are: 22 recipes and two variants). */
  v1Rendered: number;
  /** The last 64 sound ids played. */
  played: string[];
  /** The music: the song playing, the lift, the pause muffle, the duck (dB). */
  song: MusicId | null;
  lift: boolean;
  muffle: boolean;
  duckDb: number;
  /** ms of the last frame's audio work (RaceSounds.update, its queue, MusicPlayer.tick). */
  audioMs: number;
  /** The world's ambience loop playing. */
  ambience: string | null;
  /** The rival engine voices' ships, the player's engine class and whether the echo is on. */
  rivals: Array<number | null>;
  engine: string | null;
  echo: boolean;
  /** The loudness meter's reading (LUFS; with `?perf=1`). */
  loudness: { short: number; integrated: number } | null;
  /** The stingers started so far (the last 16), and whether one sounds now. */
  stingers: string[];
  stingerPlaying: boolean;
}

/** What the App tells the music each frame; the race's own part (the player's laps) comes from RaceSounds. */
export type MusicScene = Omit<MusicInput, 'playerLap' | 'totalLaps' | 'playerFinished' | 'jukebox' | 'stinger'>;

export interface AudioSystemOptions {
  render?: RenderClientOptions;
  /** Whether a song is written (default: the catalogue's `ready`); tests set it. */
  songReady?: (id: MusicId) => boolean;
}

export class AudioSystem implements IAudioSystem {
  readonly engine: AudioEngine;
  readonly bank: SfxBank;
  readonly race: RaceSounds;
  readonly menu: MenuSounds;
  /** The music player. */
  readonly player: MusicPlayer;
  /** The ambience and the crowd. */
  readonly ambience: AmbiencePlayer;
  private readonly director: MusicDirector;
  private lastPrepare = '';
  /** The results were showing last frame (for `closeResults`), and the player had finished. */
  private inResults = false;
  private finished = false;
  private tap: LoudnessTap | null = null;
  private meterOn = false;
  /** SOUND TEST's song. */
  private jukeboxPick: JukeboxPick | null = null;
  private jukeboxSeq = 0;
  /** ms of the last `update`'s work. */
  audioMs = 0;
  private readonly renderOptions: RenderClientOptions;
  private render: RenderClient | null = null;
  private bus: GameBus | null = null;
  private master = 1;
  private effects = 1;
  private music = 0.7;
  private _muted = false;
  private presetsMs: number | null = null;
  private presetsBy: 'worker' | 'main' | null = null;

  /** Pass a bus to attach immediately (v1 style); the App attaches one per race instead. */
  constructor(busOrOptions?: GameBus | AudioSystemOptions, options: AudioSystemOptions = {}) {
    const opts = busOrOptions && !('on' in busOrOptions) ? busOrOptions : options;
    const bus = busOrOptions && 'on' in busOrOptions ? busOrOptions : undefined;
    this.renderOptions = opts.render ?? {};
    this.engine = new AudioEngine();
    this.bank = new SfxBank(this.engine);
    this.race = new RaceSounds(this.engine, this.bank);
    this.menu = new MenuSounds(this.engine, this.bank);
    this.engine.onContext(() => this.bank.flushPending());
    const music = new MusicPlayer(this.engine, { request: (id, purpose) => this.render?.renderSong(id, purpose) ?? Promise.resolve(null) });
    this.player = music;
    this.director = new MusicDirector(opts.songReady ?? ((id) => catalogEntry(id)?.ready ?? false));
    this.bank.onWarning = () => music.warning();
    this.race.music = music;
    this.menu.music = music;
    this.ambience = new AmbiencePlayer(this.engine, { request: (id) => this.render?.renderAmbience(id) ?? Promise.resolve(null) });
    this.race.ambience = this.ambience;
    if (bus) this.attach(bus);
  }

  /** Listen to one race's events (detaches from the previous race). */
  attach(bus: GameBus): void {
    this.bus = bus;
    this.race.attach(bus);
  }

  /** Stop listening to the current race and fade its continuous voices out. */
  detach(): void {
    this.race.detach();
    this.bus = null;
  }

  update(ctx: FrameContext): void {
    const t0 = now();
    this.race.update(ctx);
    this.player.tick();
    this.audioMs = now() - t0;
    this.tap?.read();
  }

  /** A frame with no race to update (the music still ticks). */
  tick(): void {
    const t0 = now();
    this.player.tick();
    this.audioMs = now() - t0;
    this.tap?.read();
  }

  /** The loudness meter (`?perf=1`): a tap on the output, built when the context exists. */
  startMeter(): void {
    if (this.meterOn) return;
    this.meterOn = true;
    this.engine.onContext((ac) => {
      if (!this.engine.clip) return;
      this.tap = new LoudnessTap(ac, this.engine.clip);
      this.engine.made(5);
    });
  }

  /** Short-term (3 s) and integrated loudness (LUFS) since the last reset, or null without the meter. */
  get loudness(): { short: number; integrated: number } | null {
    const g = this.tap?.gauge;
    return g ? { short: g.short, integrated: g.integrated } : null;
  }

  /** A race begins: its integrated loudness starts again. */
  resetLoudness(): void {
    this.tap?.gauge.reset();
  }

  /**
   * The music's view of the game, once per frame (nothing happens before the render Worker starts after
   * the first frame). The director answers a cue, which the player applies when anything changed.
   */
  setScene(scene: MusicScene): void {
    const director = this.director;
    if (!this.render) return;
    // The stingers (M6c): armed at the finish, closed when the results go away, started when due.
    const finished = this.race.playerFinished;
    if (finished && !this.finished) this.menu.armResults();
    this.finished = finished;
    const inResults = !scene.intro && (scene.route === 'results' || scene.route === 'cup' || scene.resultsOpen || (scene.route === 'race' && scene.race === 'results'));
    if (this.inResults && !inResults) this.menu.closeResults();
    this.inResults = inResults;
    this.menu.tick();
    const cue = director.update({ ...scene, playerLap: this.race.playerLap, totalLaps: this.race.totalLaps, playerFinished: finished, stinger: this.menu.holdingTheme, jukebox: scene.route === 'soundtest' ? this.jukeboxPick : null });
    const prepare = cue.prepare.join();
    if (cue.changed || prepare !== this.lastPrepare) {
      this.lastPrepare = prepare;
      if (cue.restart && cue.song !== null && scene.race !== 'countdown') this.player.resetRace();
      this.player.apply(cue);
    }
  }

  /** SOUND TEST: play a stinger now (it is rendered first if it must be; answers whether it started). */
  playStinger(id: StingerId): boolean {
    if (this.engine.ac?.state !== 'running') this.engine.unlock();
    const s = this.player.playStinger(id);
    if (s !== null) {
      this.menu.stingersPlayed.push(id);
      if (this.menu.stingersPlayed.length > 16) this.menu.stingersPlayed.shift();
    }
    return s !== null;
  }

  /** SOUND TEST: play a song (from its intro, or straight into its loop), set its lift, or stop it. */
  jukebox(cmd: { play: MusicId; fromIntro?: boolean; lift?: boolean } | { lift: boolean } | 'stop'): void {
    if (this.engine.ac?.state !== 'running') this.engine.unlock();
    if (cmd === 'stop') this.jukeboxPick = null;
    else if ('play' in cmd) this.jukeboxPick = { id: cmd.play, fromIntro: cmd.fromIntro ?? true, lift: cmd.lift ?? this.jukeboxPick?.lift ?? false, seq: ++this.jukeboxSeq };
    else if (this.jukeboxPick) this.jukeboxPick = { ...this.jukeboxPick, lift: cmd.lift };
  }

  /** SOUND TEST's song now. */
  get jukeboxSong(): JukeboxPick | null {
    return this.jukeboxPick;
  }

  /** Settings volumes, 0..1: MASTER, EFFECTS (sfx, ui and ambience) and MUSIC. */
  setVolumes(master: number, effects: number, music = this.music): void {
    this.master = master;
    this.effects = effects;
    this.music = music;
    this.applyLevels();
  }

  get muted(): boolean {
    return this._muted;
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    this.applyLevels();
    this.bus?.emit('audio:mute', { muted });
  }

  /** MONO (Settings → Sound): one channel to both speakers, every pan at 0. */
  setMono(on: boolean): void {
    this.engine.setMono(on);
  }

  /** What to do when the page is hidden: the App pauses a race that is running or counting down. */
  onHidden(fn: (() => void) | null): void {
    this.engine.onHidden(fn);
  }

  /** The menu bus (`App.events`): shop, results and tutorial sounds. */
  bindMenus(events: EventBus<MenuEvents>): () => void {
    return this.menu.bind(events);
  }

  /** A UI sound from the DOM (`ui/uiSounds.ts`). */
  uiSound(kind: UiSoundKind, value?: number): void {
    this.menu.ui(kind, value);
  }

  /** SOUND TEST: play one sound now, as the player's own. */
  test(id: SoundId, opts: { pan?: number; gain?: number } = {}): boolean {
    if (this.engine.ac?.state !== 'running') this.engine.unlock();
    return this.bank.play(id, { priority: 1, gain: opts.gain ?? 1, pan: opts.pan ?? 0, bus: id.startsWith('ui.') ? 'ui' : 'sfx' });
  }

  /**
   * Render the M6 presets. The App calls this after the first rendered frame, so nothing new happens
   * before it; nothing waits on the result.
   */
  startRendering(): void {
    if (this.render) return;
    this.render = new RenderClient(this.renderOptions);
    this.engine.onContext(() => this.bank.renderV1());
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    void this.render.renderPresets(PRESET_IDS, 44100).then((res) => {
      for (const [id, data] of res.samples) this.bank.addRendered(id, data, PRESET_RATES[id as PresetId] ?? res.sampleRate);
      this.presetsMs = res.ms ?? (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
      this.presetsBy = res.by;
    });
  }

  debug(): AudioDebug {
    const m = this.player.debug();
    return {
      state: this.engine.state,
      rebuilds: this.engine.rebuilds,
      stuck: this.engine.stuck,
      gestureWaiting: this.engine.gestureWaiting,
      session: this.engine.sessionType,
      nodes: this.engine.nodeCount,
      voices: this.bank.activeVoices,
      bufferBytes: this.bank.bufferBytes + (m?.bufferBytes ?? 0) + this.ambience.bufferBytes,
      ambience: this.ambience.playing,
      loudness: this.loudness,
      rivals: this.race.rivals?.ships ?? [],
      engine: this.race.engineVoice?.cls ?? null,
      echo: this.engine.echoing,
      presetsMs: this.presetsMs,
      presetsBy: this.presetsBy,
      v1Rendered: this.bank.v1Rendered,
      played: [...this.bank.played],
      song: m?.song ?? null,
      lift: m?.lift ?? false,
      muffle: m?.muffle ?? false,
      duckDb: m?.duckDb ?? 0,
      audioMs: this.audioMs,
      stingers: [...this.menu.stingersPlayed],
      stingerPlaying: this.player.stingerPlaying,
    };
  }

  /** SOUND TEST: a rendered song's render time, bytes, loudness, true peak and loop length (null until rendered). */
  songStats(id: MusicId): { renderMs: number; bytes: number; lufs: number; truePeakDb: number; seconds: number } | null {
    return this.player.stats(id);
  }

  /** Where songs render now (SOUND TEST). */
  get renderedBy(): 'worker' | 'main' | null {
    return this.render ? (this.render.fallback ? 'main' : 'worker') : null;
  }

  dispose(): void {
    this.detach();
    this.player.dispose();
    this.menu.dispose();
    this.render?.dispose();
    this.engine.dispose();
  }

  private applyLevels(): void {
    this.engine.setLevels({ master: this.master, music: this.music, effects: this.effects, muted: this._muted });
  }
}

const now = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());
