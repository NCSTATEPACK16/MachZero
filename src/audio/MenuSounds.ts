/**
 * Menu sounds (IMPLEMENTATION §M6.2, menu rows): the UI layer's sound events (`ui/uiSounds.ts`) and the menu bus
 * (`App.events`), on the ui bus. Modern (`music`) only: with the flag off the menus stay silent, as in v1.
 *
 * Rate limit: at most one UI sound per 40 ms, except that a confirm, back or tab inside 40 ms of a move still plays
 * (the move tick is shorter than the window). The touch race buttons never reach here (`uiSounds` ignores them).
 * The stingers (M6c, §M6.2): `results:open` picks the screen's stinger (`pickStinger`), and unlock, trophy, medal
 * and champion queue more (`StingerQueue`); `tick` starts each when it is due, on the music player. Leaving the
 * results (`closeResults`) drops what waits and fades what plays.
 */
import type { EventBus, MenuEvents } from '../core/events';
import type { AudioEngine } from './AudioEngine';
import type { MusicPlayer } from './MusicPlayer';
import type { SfxBank } from './SfxBank';
import type { StingerId } from './songs/format';
import { pickStinger, StingerQueue } from './stingers';
import type { SoundId, UiSoundKind } from './soundTable';

export const UI_RATE_LIMIT = 0.04;
/** The tally tick rises this much per line, up to TALLY_MAX_RATE. */
const TALLY_STEP = 0.06;
const TALLY_MAX_RATE = 1.6;
/** Navigation sounds are decoration (priority 3); shop, results and tutorial sounds are priority 1 (§M6.2). */
const DECORATION = new Set<string>(['ui.move', 'ui.confirm', 'ui.back', 'ui.slider', 'ui.tab', 'ui.locked']);

/** A stinger still sounding when the results go away fades over this long (s). */
export const STINGER_FADE = 0.5;

export class MenuSounds {
  /** The music player (modern); stingers play on it. */
  music: MusicPlayer | null = null;
  readonly stingers = new StingerQueue();
  /** Every stinger started, in order (the debug hook; the last 16). */
  readonly stingersPlayed: StingerId[] = [];
  private last = -Infinity;
  private lastKind: UiSoundKind | null = null;
  private tally = 0;
  private offs: Array<() => void> = [];

  constructor(
    private readonly engine: AudioEngine,
    private readonly bank: SfxBank,
    readonly modern: boolean,
  ) {}

  /** Subscribe to the menu bus; returns the unsubscribe. */
  bind(events: EventBus<MenuEvents>): () => void {
    if (!this.modern) return () => undefined;
    const play = (id: SoundId, rate?: number) => () => this.play(id, 1, rate);
    const offs = [
      events.on('ui:locked', play('ui.locked')),
      events.on('shop:buy', play('ui.buy')),
      events.on('shop:equip', play('ui.equip')),
      events.on('shop:deny', play('ui.deny')),
      events.on('results:open', (e) => {
        this.tally = 0;
        this.stingers.open(pickStinger(e), this.now());
        this.tick();
      }),
      events.on('results:unlock', () => this.stingers.add('unlock', this.now())),
      events.on('results:trophy', () => this.stingers.add('trophy', this.now())),
      events.on('results:medal', ({ medal }) => this.stingers.add(`medal-${medal}`, this.now())),
      events.on('results:champion', () => {
        this.stingers.add('champion', this.now());
        this.tick();
      }),
      events.on('results:tally', () => {
        const rate = Math.min(TALLY_MAX_RATE, 1 + TALLY_STEP * this.tally++);
        this.play('ui.tally', 1, rate);
      }),
      events.on('results:total', () => {
        this.tally = 0;
        this.play('ui.coin', 1);
      }),
      events.on('tutorial:step', play('ui.tutorial')),
      events.on('tutorial:done', play('ui.sparkle')),
    ];
    this.offs.push(...offs);
    return () => {
      for (const off of offs) off();
      this.offs = this.offs.filter((o) => !offs.includes(o));
    };
  }

  private now(): number {
    return this.engine.ac?.currentTime ?? 0;
  }

  /** Per frame: start the stinger that is due. */
  tick(): void {
    const music = this.music;
    if (!music || !this.engine.ac) return;
    const now = this.now();
    const id = this.stingers.due(now);
    if (!id) return;
    const seconds = music.playStinger(id);
    if (seconds === null) return;
    this.stingers.started(id, seconds, now);
    this.stingersPlayed.push(id);
    if (this.stingersPlayed.length > 16) this.stingersPlayed.shift();
  }

  /** The player finished: the results theme waits for the results screen's stinger. */
  armResults(): void {
    this.stingers.arm(this.now());
  }

  /** Whether the results theme must wait for the stingers. */
  get holdingTheme(): boolean {
    return this.stingers.holdingTheme(this.now());
  }

  /** The results went away (RACE AGAIN, the menus): drop the queue and fade what plays. */
  closeResults(): void {
    this.stingers.close();
    this.music?.stopStingers(STINGER_FADE);
  }

  /** A UI sound event. `value` is a slider's position 0..1 (its pitch). */
  ui(kind: UiSoundKind, value?: number): void {
    if (!this.modern) return;
    const ac = this.engine.ac;
    if (!ac) return;
    const now = ac.currentTime;
    const soon = now - this.last < UI_RATE_LIMIT;
    if (soon && !(kind !== 'move' && kind !== 'slider' && this.lastKind === 'move')) return;
    this.last = now;
    this.lastKind = kind;
    const rate = kind === 'slider' ? 0.7 + 0.8 * Math.min(1, Math.max(0, value ?? 0.5)) : 1;
    this.play(`ui.${kind}` as SoundId, 1, rate);
  }

  private play(id: SoundId, gain: number, rate?: number): void {
    this.bank.play(id, { bus: 'ui', priority: DECORATION.has(id) ? 3 : 1, gain, rate });
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }
}
