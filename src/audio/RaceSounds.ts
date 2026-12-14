/**
 * Race sounds (IMPLEMENTATION §M6a, §M6.2, §M6d): one race's bus at a time, the continuous voices (the player's engine
 * per class, v1's boost, wind, scrape and pit hum, the ice crackle, the three hazard telegraphs, the two rival engines,
 * the ambience and the crowd, the echo), and the sounds read from the hazard timelines.
 *
 * Decision F: the race bus emits from inside the physics step, so the handlers here only queue the event; `update`
 * drains the queue once per rendered frame, after physics, and only then builds nodes. A sound can start up to one
 * frame later than in v1.
 */
import { Vector3 } from 'three';
import { CONFIG } from '../core/config';
import type { FrameContext, ShipId, ShipState } from '../core/contracts';
import type { GameBus, GameEvents } from '../core/events';
import { clamp } from '../core/math';
import { nextEnergyTier, type EnergyTier } from '../core/energyWarning';
import { WALL_KNOCK_MIN, WALL_SLAM_MIN, WALL_TIER_RANK, wallTier, type WallTier } from '../core/wallTiers';
import { buildGates, gateWarning, type BuiltGate } from '../track/features/gate';
import { buildGeysers, GEYSER_TIME, GEYSER_WARNING, geyserActive, geyserWarning } from '../track/features/geyser';
import { buildJets, JET_TIME, JET_WARNING, jetActive, jetWarning } from '../track/features/jet';
import { buildStrikes, STRIKE_TIME, STRIKE_WARNING, strikeActive, strikeWarning } from '../track/features/lightning';
import type { TimedPoint } from '../track/features/timedField';
import type { AmbienceFrame, AmbiencePlayer } from './AmbiencePlayer';
import type { AudioEngine } from './AudioEngine';
import { EngineVoice, engineClassOf, type EngineClass } from './EngineVoice';
import { ENGINE_TRIM, WALL_GAIN_FLOOR } from './mixLevels';
import { ParamSender } from './ParamSender';
import { RivalVoices, type RivalFrame } from './RivalVoices';
import type { PlayOptions, SfxBank } from './SfxBank';
import { PRESET_LEVELS } from './sfx/presetMeta';
import { WALL_SOUNDS, type SoundId } from './soundTable';
import { WallVoice, WIND_DIP } from './WallVoice';
import type { Priority } from './VoicePool';

/** Sound is audible for ships this close to the player (m); the player itself is always audible. */
export const HEARING_RANGE = 60;
const UPDATE_INTERVAL = 1 / 40;
/** Metres inside which an armed mine ahead of the player beeps. */
const MINE_BEEP_RANGE = 70;
/** Decision F's queue length; on overflow the lowest priority goes. */
export const QUEUE_MAX = 64;
/** Decision G: metres to the side for a full pan, and the widest pan. */
export const PAN_METRES = 30;
export const PAN_MAX = 0.8;
/** Decision D: race sounds fade to silence this fast when the race pauses (time constant). */
const PAUSE_TAU = 0.08 / 3;
/** The telegraphs: how far ahead a warning is heard, and how far a hazard going off is heard. */
const TELEGRAPH_RANGE = 80;
const GATE_RANGE = 80;
const BOLT_RANGE = 120;
const BLAST_RANGE = 100;
/** A sounding telegraph holds the music's warning duck this long past each update. */
const TELEGRAPH_DUCK = 0.15;
/** BF.4: the klaxon's pace, low and critical (s), and the sting's length (the music's warning duck holds for it). */
const LOW_KLAXON_EVERY = 1.2;
const CRITICAL_KLAXON_EVERY = 0.6;
const STING_SECONDS = 0.75;
/** BF.3: one wall impact per ship every 0.08 s, unless the new one is a higher tier. */
const WALL_SPACING = 0.08;
/** Each wall tier's closing speeds (m/s) across which its gain rises from WALL_GAIN_FLOOR to 1. */
const WALL_RANGE: Readonly<Record<WallTier, readonly [number, number]>> = {
  tap: [0.8, WALL_KNOCK_MIN],
  knock: [WALL_KNOCK_MIN, WALL_SLAM_MIN],
  slam: [WALL_SLAM_MIN, 100],
};

/** What the music needs from the race (§M6b): the countdown, the player's laps and finish, the warnings. */
export interface RaceMusicHooks {
  countdown(value: number): void;
  warning(seconds?: number): void;
}

type Queued = { [K in keyof GameEvents]: { type: K; e: GameEvents[K]; prio: Priority } }[keyof GameEvents];

interface Telegraph {
  src: AudioBufferSourceNode;
  gain: GainNode;
  /** Its level at full warning. */
  level: number;
  /** Audible now (the edge records the sound id in `played`). */
  on: boolean;
}

type TelegraphId = 'lightning.charge' | 'geyser.rumble' | 'jet.hiss';

/** Pan for a point seen from the player: its distance along the player's right axis (+X), over PAN_METRES, clamped. */
export function panFor(point: Vector3, player: Pick<ShipState, 'position' | 'quaternion'>, out = new Vector3()): number {
  const right = out.set(1, 0, 0).applyQuaternion(player.quaternion);
  const dx = point.x - player.position.x;
  const dy = point.y - player.position.y;
  const dz = point.z - player.position.z;
  return clamp((dx * right.x + dy * right.y + dz * right.z) / PAN_METRES, -PAN_MAX, PAN_MAX);
}

/** Whether `u` is inside a closed pipe or Spine stretch (`uClosedStart..uClosedEnd`, which may wrap past 0). */
export function inClosed(track: Pick<FrameContext['track'], 'pipes' | 'spines'>, u: number): boolean {
  const inside = (s: { uClosedStart: number; uClosedEnd: number }) => (s.uClosedStart <= s.uClosedEnd ? u >= s.uClosedStart && u <= s.uClosedEnd : u >= s.uClosedStart || u <= s.uClosedEnd);
  return track.pipes.some(inside) || track.spines.some(inside);
}

/** Built hazard timelines for one track (cached by track object). */
interface Timelines {
  track: unknown;
  gates: BuiltGate[];
  strikes: TimedPoint[];
  geysers: TimedPoint[];
  jets: TimedPoint[];
  /** Per point: was it active / warning at the last check (edge detection). */
  strikeOn: boolean[];
  geyserOn: boolean[];
  jetOn: boolean[];
  gateWarn: boolean[];
}

export class RaceSounds {
  // persistent voices
  /** The player's engine (its class's voice; v1's is Balanced). */
  private voice: EngineVoice | null = null;
  /** The world's ambience and the crowd (owned by AudioSystem). */
  ambience: AmbiencePlayer | null = null;
  /** The two rival engines. */
  rivals: RivalVoices | null = null;
  /** Every other audio update: the slow voices' turn. */
  private slow = false;
  /** Every continuous voice's param targets go through here (unchanged targets are not sent again). */
  private readonly send = new ParamSender();
  private readonly ambienceFrame: AmbienceFrame = { worldId: '', on: false, speed: 0, toLine: 0 };
  private readonly rivalFrame: RivalFrame = { player: null as unknown as ShipState, ships: [], live: false, pan: (pt) => panFor(pt, this.rivalFrame.player, this.panTmp) };
  private readonly panTmp = new Vector3();
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  /** The player's wall contact: the scrape, its sparks and the drain whine (BF.3). */
  private wall: WallVoice | null = null;
  private humOscs: OscillatorNode[] = [];
  private humGain: GainNode | null = null;
  // the M6 continuous voices
  private ice: Telegraph | null = null;
  private iceOn = false;
  private readonly telegraphs = new Map<TelegraphId, Telegraph>();

  private frame: FrameContext | null = null;
  private accum = 0;
  private alarmClock = 0;
  /** The player's health warning tier (BF.4), with its hysteresis. */
  private energyTier: EnergyTier = 'ok';
  private beepClock = 0;
  private readonly ahead = new Vector3();
  private readonly tmp = new Vector3();
  private readonly lastImpact = new Map<ShipId, number>();
  private readonly lastImpactRank = new Map<ShipId, number>();
  /** Each wall tier's next variant. */
  private readonly wallTurn: Record<WallTier, number> = { tap: 0, knock: 0, slam: 0 };
  private readonly lastPairHit = new Map<number, number>();
  private readonly offs: Array<() => void> = [];
  private readonly queue: Queued[] = [];
  private timelines: Timelines | null = null;
  private paused = false;
  /** The music's hooks. */
  music: RaceMusicHooks | null = null;
  /** Laps the player has completed, and whether the player has finished (the music director reads them). */
  playerLap = 0;
  playerFinished = false;
  /** Laps in the race, from its lap events (IMPLEMENTATION §CD: 5 in a cup). */
  totalLaps: number = CONFIG.TOTAL_LAPS;

  constructor(
    private readonly engine: AudioEngine,
    private readonly bank: SfxBank,
  ) {
    // A rebuilt context (BF.2): the looping voices made on demand go with the old one; the fixed ones are built again.
    engine.onRebuild(() => {
      this.ice = null;
      this.telegraphs.clear();
      this.humOscs = [];
      this.wall = null;
    });
    engine.onContext((ac) => {
      const out = engine.sfx!;
      this.voice = new EngineVoice(engine, ac, out, 'balanced');
      this.buildWind(ac, out);
      this.wall = new WallVoice(engine, ac, out, bank);
      this.buildHum(ac, out);
      this.rivals = new RivalVoices(engine, ac, out);
    });
  }

  /** Listen to one race's events (detaches from the previous race). */
  attach(bus: GameBus): void {
    this.detach();
    const q = <K extends keyof GameEvents>(type: K, prio: (e: GameEvents[K]) => Priority | null) =>
      bus.on(type, (e) => {
        const p = prio(e);
        if (p !== null) this.enqueue({ type, e, prio: p } as Queued);
      });
    const near = (id: ShipId): Priority => (this.isPlayer(id) ? 1 : 2);
    this.offs.push(
      q('race:countdown', () => 0),
      q('ship:boost', (e) => near(e.shipId)),
      q('ship:draft', (e) => (e.active ? 3 : null)),
      q('ship:railHit', (e) => near(e.shipId)),
      q('ship:shipHit', (e) => Math.min(near(e.a), near(e.b)) as Priority),
      q('ship:dash', (e) => near(e.shipId)),
      q('item:emp', (e) => Math.min(near(e.from), near(e.target)) as Priority),
      q('hazard:mine', (e) => near(e.shipId)),
      q('hazard:geyser', (e) => near(e.shipId)),
      q('hazard:jet', (e) => near(e.shipId)),
      q('item:use', (e) => near(e.shipId)),
      q('item:shield', (e) => near(e.shipId)),
      q('item:warn', () => 0),
      q('item:fail', () => 1),
      q('ship:pit', () => 1),
      q('ship:lowEnergy', () => 0),
      q('ship:destroyed', (e) => near(e.shipId)),
      q('race:lap', () => 1),
      q('race:finish', () => 1),
    );
    this.offs.push(
      q('ship:respawn', () => 1),
      q('ship:jump', (e) => near(e.shipId)),
      q('ship:land', (e) => (e.intensity >= 0.15 ? near(e.shipId) : null)),
      q('ship:ice', () => 1),
      q('ship:wind', (e) => (e.active ? 1 : null)),
      q('hazard:gate', (e) => near(e.shipId)),
      q('hazard:debris', (e) => near(e.shipId)),
      q('hazard:lightning', (e) => near(e.shipId)),
      q('race:state', () => 1),
    );
  }

  /** Stop listening to the current race and fade its continuous voices out. */
  detach(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
    this.queue.length = 0;
    this.frame = null;
    this.energyTier = 'ok';
    this.alarmClock = 0;
    this.lastImpact.clear();
    this.lastPairHit.clear();
    this.timelines = null;
    this.paused = false;
    this.iceOn = false;
    this.playerLap = 0;
    this.playerFinished = false;
    this.totalLaps = CONFIG.TOTAL_LAPS;
    const ac = this.engine.ac;
    if (!ac) return;
    const t = ac.currentTime;
    this.voice?.silence(t, 0.08);
    for (const g of [this.windGain, this.humGain]) if (g) this.send.target(g.gain, 0, t, 0.08);
    this.wall?.silence(t, 0.08);
    this.silenceM6(t, 0.08);
  }


  /** Events waiting for the next frame (tests). */
  get queued(): number {
    return this.queue.length;
  }

  private enqueue(item: Queued): void {
    if (this.queue.length >= QUEUE_MAX) {
      // Drop the lowest priority (the newest of them), which may be this one.
      let worst = -1;
      for (let i = 0; i < this.queue.length; i++) if (worst < 0 || this.queue[i].prio >= this.queue[worst].prio) worst = i;
      if (worst < 0 || this.queue[worst].prio < item.prio) return;
      this.queue.splice(worst, 1);
    }
    this.queue.push(item);
  }

  // ---------------------------------------------------------------------
  // Per-frame
  // ---------------------------------------------------------------------

  update(ctx: FrameContext): void {
    this.frame = ctx;
    this.drain();
    const ac = this.engine.ac;
    if (!ac || ac.state !== 'running') return;

    // Audio params are refreshed at a bounded rate.
    this.accum += ctx.dt;
    if (this.accum < UPDATE_INTERVAL) return;
    const dt = this.accum;
    this.accum = 0;

    const t = ac.currentTime;
    const p = ctx.player;
    const state = ctx.race.state;
    const live = (state === 'racing' || state === 'countdown') && p.status !== 'retired';
    const driving = state === 'racing' && p.status === 'racing';
    const ratio = clamp(p.speed / CONFIG.TOP_SPEED, 0, 1.4);
    const throttle = driving ? p.lastControls.throttle : state === 'countdown' ? 0.25 : p.status === 'finished' ? 0.15 : 0;
    const boosting = live && p.boosting;
    // Decision D: a paused race fades in 80 ms.
    const fade = state === 'paused' ? PAUSE_TAU : null;

    // Engine: the player's class's voice, rebuilt when the class changes between races
    const base = 46 + 150 * Math.min(ratio, 1) + 42 * Math.max(0, ratio - 1) + throttle * 14;
    const cutoff = 260 + 2300 * Math.min(ratio, 1.2) + throttle * 700 + (boosting ? 1400 : 0);
    const engineLevel = live ? 0.035 + 0.075 * throttle + 0.05 * Math.min(ratio, 1) : 0;
    if (this.voice && engineClassOf(p.def) !== this.voice.cls) this.swapVoice(ac, engineClassOf(p.def));
    this.voice?.update(t, {
      base,
      cutoff,
      level: engineLevel * (this.voice ? ENGINE_TRIM[this.voice.cls] : 1),
      levelTau: fade ?? (live ? 0.08 : 0.25),
      boost: boosting ? 0.32 : 0,
      boostTau: fade ?? (boosting ? 0.05 : 0.2),
    });

    // The wall: the scrape and the drain (BF.3), before the wind, which dips while the player scrapes.
    this.wall?.update(t, dt, driving, p.energy, p.def.stats.energyMax);

    // Wind
    const windLevel = live ? 0.28 * ratio * ratio * (1 - WIND_DIP * (this.wall?.level ?? 0)) : 0;
    if (this.windGain) this.send.target(this.windGain.gain, windLevel, t, fade ?? 0.12);
    if (this.windFilter) this.send.target(this.windFilter.frequency, 350 + 2600 * Math.min(ratio, 1.3), t, 0.12);

    // Pit hum
    const humOn = live && p.inPit;
    if (this.humGain) this.send.target(this.humGain.gain, humOn ? 0.05 : 0, t, fade ?? (humOn ? 0.15 : 0.3));
    if (humOn) {
      const rise = 1 + (p.energy / p.def.stats.energyMax) * 0.5;
      this.humOscs.forEach((o, i) => this.send.target(o.frequency, [196, 294.3, 392.6][i] * rise, t, 0.2));
    }

    // The slow voices (the rivals, the ambience and the crowd) update at half the rate: 20 Hz is smooth under their
    // time constants, and it halves their main-thread cost (§M6.5's audio line).
    this.slow = !this.slow;
    if (this.ambience && this.slow) {
      const u = p.trackU;
      const af = this.ambienceFrame;
      af.worldId = ctx.track.worldId;
      af.on = (live || state === 'results') && !this.paused;
      af.speed = p.speed;
      af.toLine = Math.min(u, 1 - u) * ctx.track.length;
      this.ambience.update(t, af);
    }

    this.mineBeep(ctx, dt);

    this.energyWarning(p, driving, dt);

    this.m6Update(ctx, t, live);
  }

  private drain(): void {
    if (this.queue.length === 0) return;
    const items = this.queue.splice(0, this.queue.length);
    for (const item of items) this.handle(item);
  }

  private handle(item: Queued): void {
    switch (item.type) {
      case 'race:countdown':
        if (item.e.value === 3) {
          this.playerLap = 0;
          this.playerFinished = false;
        }
        this.music?.countdown(item.e.value);
        if (item.e.value === 0 && this.engine.ac) this.ambience?.cheer(this.engine.ac.currentTime);
        this.play(item.e.value > 0 ? 'countdown.beep' : 'countdown.go', { priority: 0 });
        break;
      case 'ship:boost':
        this.near('boost', item.e.shipId);
        break;
      case 'ship:draft':
        if (item.e.active && this.nearness(item.e.shipId) >= 1) this.play('draft.whoosh', { priority: 3 });
        break;
      case 'ship:railHit':
        this.onRailHit(item.e);
        break;
      case 'ship:shipHit':
        this.onShipHit(item.e.a, item.e.b, item.e.intensity);
        break;
      case 'ship:dash':
        this.near('dash', item.e.shipId);
        break;
      case 'item:emp':
        this.near('emp.fire', item.e.from);
        this.near('emp.hit', item.e.target);
        break;
      case 'hazard:mine':
        this.near('mine.blast', item.e.shipId);
        break;
      case 'hazard:geyser':
        this.near('geyser.hit', item.e.shipId);
        break;
      case 'hazard:jet':
        this.near('jet.hit', item.e.shipId);
        break;
      case 'item:use':
        this.near(item.e.kind === 'shield' ? 'shield.up' : 'mine.drop', item.e.shipId);
        break;
      case 'item:shield':
        this.near('shield.block', item.e.shipId);
        break;
      case 'item:warn':
        // A CPU EMP is on its way to the player: three fast alarm pips inside the 0.5 s warning.
        if (this.isPlayer(item.e.target)) this.play('alarm.emp', { priority: 0 });
        break;
      case 'item:fail':
        if (this.isPlayer(item.e.shipId)) this.play('item.fail', { priority: 1 });
        break;
      case 'ship:pit':
        if (item.e.active && this.isPlayer(item.e.shipId)) this.play('pit.enter', { priority: 1 });
        break;
      case 'ship:lowEnergy':
        // The "LOW POWER" toast's event (once a race); the sting and the klaxons follow the energy tier (BF.4).
        break;
      case 'ship:destroyed':
        this.near('ko', item.e.shipId);
        break;
      case 'race:lap':
        if (!this.isPlayer(item.e.shipId)) break;
        this.playerLap = item.e.lap;
        this.totalLaps = item.e.laps;
        if (item.e.lap === item.e.laps - 1) this.play('lap.final', { priority: 1 });
        else this.play('lap.chime', { priority: 1, x: item.e.isRecord ? 1 : 0 });
        break;
      case 'race:finish':
        if (!this.isPlayer(item.e.shipId)) break;
        this.playerFinished = true;
        if (this.engine.ac) this.ambience?.cheer(this.engine.ac.currentTime);
        this.play('finish.fanfare', { priority: 1, x: item.e.position === 1 ? 1 : 0 });
        break;
      // --- M6 ---
      case 'ship:respawn':
        if (this.isPlayer(item.e.shipId)) this.play('respawn', { priority: 1 });
        break;
      case 'ship:jump':
        this.near('jump.launch', item.e.shipId, clamp(item.e.intensity, 0, 1));
        break;
      case 'ship:land':
        this.near('jump.land', item.e.shipId, clamp(item.e.intensity, 0, 1));
        break;
      case 'ship:ice':
        if (this.isPlayer(item.e.shipId)) this.setIce(item.e.active);
        break;
      case 'ship:wind':
        if (item.e.active && this.isPlayer(item.e.shipId)) this.play('wind.gust', { priority: 1, pan: item.e.dir * 0.6 });
        break;
      case 'hazard:gate':
        this.near('gate.hit', item.e.shipId);
        break;
      case 'hazard:debris':
        this.near('debris.hit', item.e.shipId);
        break;
      case 'hazard:lightning':
        this.near('lightning.hit', item.e.shipId);
        break;
      case 'race:state':
        this.setPaused(item.e.state === 'paused');
        break;
      default:
        break;
    }
  }

  private play(id: SoundId, opts: PlayOptions): void {
    this.bank.play(id, opts);
  }

  /** A sound at a ship: v1's nearness as its level; panned and at priority 2 when not the player. */
  private near(id: SoundId, shipId: ShipId, scale = 1): void {
    const g = this.nearness(shipId);
    if (g <= 0.02) return;
    const player = this.isPlayer(shipId);
    this.play(id, { gain: g * scale, priority: player ? 1 : 2, pan: !player ? this.panOf(shipId) : 0 });
  }

  private panOf(id: ShipId): number {
    const f = this.frame;
    const ship = f?.ships.find((s) => s.def.id === id);
    if (!f || !ship) return 0;
    return panFor(ship.position, f.player, this.tmp);
  }

  private isPlayer(id: ShipId): boolean {
    return this.frame ? this.frame.player.def.id === id : id === 0;
  }

  /** 1 for the player, falling to 0 at HEARING_RANGE for other ships, 0 when unknown. */
  private nearness(id: ShipId): number {
    const f = this.frame;
    if (!f) return id === 0 ? 1 : 0;
    if (f.player.def.id === id) return 1;
    const ship = f.ships.find((s) => s.def.id === id);
    if (!ship) return 0;
    const d = ship.position.distanceTo(f.player.position);
    if (d >= HEARING_RANGE) return 0;
    const k = 1 - d / HEARING_RANGE;
    return k * k * 0.85;
  }

  /**
   * A wall contact (BF.3): the impact's tier plays one of its three variants in turn, its gain rising with the
   * closing speed across the tier; one impact per ship every 0.08 s unless the new one is a higher tier. Rivals play
   * knocks and slams only, at their distance. A slide plays no impact.
   */
  private onRailHit(e: GameEvents['ship:railHit']): void {
    const id = e.shipId;
    const impact = e.impact;
    const g = this.nearness(id);
    if (g <= 0.02) return;
    const ac = this.engine.ac;
    if (!ac) return;
    const player = this.isPlayer(id);
    // The scrape and the drain are the player's only (Q8).
    if (player) this.wall?.contact(ac.currentTime, e.slide, e.side, impact);
    const tier = wallTier(impact);
    if (!tier) return;
    if (!player && tier === 'tap') return;
    const rank = WALL_TIER_RANK[tier];
    const last = this.lastImpact.get(id) ?? -Infinity;
    if (ac.currentTime - last < WALL_SPACING && rank <= (this.lastImpactRank.get(id) ?? 0)) return;
    this.lastImpact.set(id, ac.currentTime);
    this.lastImpactRank.set(id, rank);
    const [lo, hi] = WALL_RANGE[tier];
    const scale = WALL_GAIN_FLOOR + (1 - WALL_GAIN_FLOOR) * clamp((impact - lo) / (hi - lo), 0, 1);
    const variants = WALL_SOUNDS[tier];
    const turn = this.wallTurn[tier]++ % variants.length;
    this.play(variants[turn], { gain: g * scale, priority: player ? 1 : 2, pan: !player ? this.panOf(id) : 0 });
  }

  private onShipHit(a: ShipId, b: ShipId, intensity: number): void {
    const g = Math.max(this.nearness(a), this.nearness(b));
    if (g <= 0.02) return;
    const i = clamp(0.35 + intensity, 0, 1) * g;
    const player = this.isPlayer(a) || this.isPlayer(b);
    // One hit sound per pair per 0.15 s on the audio clock, as for the rails: the hits a frame drains start at the
    // same instant, and one pair's hits stacked there are one sound (that churned the voice pool, M6d).
    const ac = this.engine.ac;
    const key = Math.min(a, b) * 4096 + Math.max(a, b);
    if (ac) {
      if (ac.currentTime - (this.lastPairHit.get(key) ?? -1) <= 0.15) return;
      this.lastPairHit.set(key, ac.currentTime);
    }
    this.play('hit.ship', { gain: i, priority: player ? 1 : 2, pan: !player ? this.panOf(a) : 0 });
  }

  /** Proximity beep: the nearest armed mine ahead of the player beeps faster as it closes in. */
  private mineBeep(ctx: FrameContext, dt: number): void {
    const mines = ctx.mines;
    const p = ctx.player;
    if (!mines || ctx.race.state !== 'racing' || p.status !== 'racing') return;
    let nearest = Infinity;
    for (const m of mines) {
      if (!m.armed) continue;
      const d = m.position.distanceTo(p.position);
      if (d < nearest && this.ahead.subVectors(m.position, p.position).dot(p.velocity) > 0) nearest = d;
    }
    if (nearest > MINE_BEEP_RANGE) {
      this.beepClock = 0;
      return;
    }
    this.beepClock += dt;
    const interval = 0.08 + 0.42 * (nearest / MINE_BEEP_RANGE);
    if (this.beepClock >= interval) {
      this.beepClock = 0;
      this.play('mine.beep', { priority: 0 });
    }
  }

  // ---------------------------------------------------------------------
  // Pause, ice, the hazard timelines
  // ---------------------------------------------------------------------

  private swapVoice(ac: AudioContext, cls: EngineClass): void {
    const out = this.engine.sfx;
    if (!out || !this.voice) return;
    this.voice.dispose(ac.currentTime);
    this.voice = new EngineVoice(this.engine, ac, out, cls);
  }

  /**
   * The health warning (BF.4): entering the red plays the power-down sting once (with the warning duck on the music);
   * while low the klaxon repeats every 1.2 s, while critical the critical klaxon every 0.6 s. Silent in the pit, while
   * paused, in the countdown, after the finish and once retired. The tiers' hysteresis re-arms the sting only past 30%.
   */
  private energyWarning(p: ShipState, driving: boolean, dt: number): void {
    const prev = this.energyTier;
    const tier = (this.energyTier = nextEnergyTier(prev, (p.energy / p.def.stats.energyMax) * 100));
    const on = driving && !p.inPit && !this.paused && tier !== 'ok' && p.energy > 0;
    if (!on) {
      this.alarmClock = 0;
      return;
    }
    if (prev === 'ok') {
      this.play('energy.sting', { priority: 0 });
      this.music?.warning(STING_SECONDS);
      this.alarmClock = 0;
      return;
    }
    const every = tier === 'critical' ? CRITICAL_KLAXON_EVERY : LOW_KLAXON_EVERY;
    // Entering critical sounds its klaxon at once.
    if (tier === 'critical' && prev !== 'critical') this.alarmClock = every;
    else this.alarmClock += dt;
    if (this.alarmClock >= every) {
      this.alarmClock -= every;
      this.play(tier === 'critical' ? 'energy.klaxon.critical' : 'energy.klaxon', { priority: 0 });
    }
  }

  /** The wind's gain target now (tests: the dip while scraping). */
  debugWind(): number {
    return this.windGain?.gain.value ?? 0;
  }

  /** The player's wall voice: the scrape, the sparks and the drain (tests). */
  get wallVoice(): WallVoice | null {
    return this.wall;
  }

  /** The player's engine voice now (tests). */
  get engineVoice(): EngineVoice | null {
    return this.voice;
  }

  private setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    // Every unpause checks the sound (BF.2 decision 3): a context that went silent during the pause is caught here.
    if (!paused) {
      this.engine.ensureRunning('unpause');
      this.wall?.setPaused(false, 0, 0);
    }
    const ac = this.engine.ac;
    if (!ac || !paused) return;
    const t = ac.currentTime;
    this.voice?.silence(t, PAUSE_TAU);
    for (const g of [this.windGain, this.humGain]) if (g) this.send.target(g.gain, 0, t, PAUSE_TAU);
    this.wall?.setPaused(true, t, PAUSE_TAU);
    this.silenceM6(t, PAUSE_TAU);
  }

  private silenceM6(t: number, tau: number): void {
    this.rivals?.silence(t, tau);
    this.ambience?.silence();
    this.engine.setEcho(false);
    for (const v of [this.ice, ...this.telegraphs.values()]) {
      if (!v) continue;
      this.send.target(v.gain.gain, 0, t, tau);
      v.on = false;
    }
  }

  private setIce(on: boolean): void {
    this.iceOn = on;
    const ac = this.engine.ac;
    if (!ac) return;
    const v = this.ice ?? (this.ice = this.loopVoice('ice.crackle'));
    if (!v) return;
    if (on && !v.on) this.bank.note('ice.crackle');
    v.on = on;
    // 80 ms in, 200 ms out.
    this.send.target(v.gain.gain, on && !this.paused ? v.level : 0, ac.currentTime, on ? 0.08 / 3 : 0.2 / 3);
  }

  /** A looping preset voice on the sfx bus, silent until its level is set. */
  private loopVoice(id: TelegraphId | 'ice.crackle'): Telegraph | null {
    const ac = this.engine.ac;
    const buf = this.bank.buffer(id);
    const out = this.engine.sfx;
    if (!ac || !buf || !out) return null;
    const src = ac.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = ac.createGain();
    gain.gain.value = 0;
    src.connect(gain);
    gain.connect(out);
    src.start();
    this.engine.made(2);
    return { src, gain, level: PRESET_LEVELS[id], on: false };
  }

  private telegraph(id: TelegraphId): Telegraph | null {
    let v = this.telegraphs.get(id);
    if (!v) {
      const made = this.loopVoice(id);
      if (!made) return null;
      v = made;
      this.telegraphs.set(id, v);
    }
    return v;
  }

  private timelinesFor(ctx: FrameContext): Timelines {
    if (this.timelines && this.timelines.track === ctx.track) return this.timelines;
    const track = ctx.track;
    const has = (type: string) => track.features.some((f) => f.type === type);
    const gates = has('gate') ? buildGates(track).filter((g) => g.branch === null) : [];
    const strikes = has('lightning') ? buildStrikes(track) : [];
    const geysers = has('geysers') ? buildGeysers(track) : [];
    const jets = has('jets') ? buildJets(track) : [];
    this.timelines = {
      track,
      gates,
      strikes,
      geysers,
      jets,
      strikeOn: strikes.map(() => true),
      geyserOn: geysers.map(() => true),
      jetOn: jets.map(() => true),
      gateWarn: gates.map(() => true),
    };
    return this.timelines;
  }

  private m6Update(ctx: FrameContext, t: number, live: boolean): void {
    const tl = this.timelinesFor(ctx);
    const p = ctx.player;
    if (this.rivals && this.slow) {
      const rf = this.rivalFrame;
      rf.player = p;
      rf.ships = ctx.ships;
      rf.live = live && !this.paused;
      this.rivals.update(t, rf);
    }
    this.engine.setEcho(live && !this.paused && inClosed(ctx.track, p.trackU));
    const now = ctx.hazardTime;
    const scale = ctx.telegraphScale ?? 1;
    const racing = live && ctx.race.state === 'racing';

    // Ice (the voice follows the pause and the race state).
    if (this.ice) this.send.target(this.ice.gain.gain, this.iceOn && live ? this.ice.level : 0, t, this.iceOn && live ? 0.08 / 3 : 0.2 / 3);

    // Gates: a one-shot rumble when a gate ahead starts its closing warning.
    tl.gates.forEach((g, i) => {
      const w = gateWarning(g, now, 1.5 * scale);
      const warning = w > 0 && w < 1;
      if (warning && !tl.gateWarn[i] && racing) {
        const d = g.center.distanceTo(p.position);
        if (d <= GATE_RANGE && this.isAhead(g.center, p)) this.play('gate.rumble', { priority: 0, pan: g.span === 'left' ? -0.5 : g.span === 'right' ? 0.5 : 0 });
      }
      tl.gateWarn[i] = warning;
    });

    this.timedField('lightning.charge', 'lightning.bolt', tl.strikes, tl.strikeOn, (s) => strikeWarning(s, now, STRIKE_WARNING * scale), (s) => strikeActive(s, now), BOLT_RANGE, p, t, racing);
    this.timedField('geyser.rumble', 'geyser.erupt', tl.geysers, tl.geyserOn, (s) => geyserWarning(s, now, GEYSER_WARNING * scale), (s) => geyserActive(s, now), BLAST_RANGE, p, t, racing);
    this.timedField('jet.hiss', 'jet.fire', tl.jets, tl.jetOn, (s) => jetWarning(s, now, JET_WARNING * scale), (s) => jetActive(s, now), BLAST_RANGE, p, t, racing);
    void STRIKE_TIME;
    void GEYSER_TIME;
    void JET_TIME;
  }

  private isAhead(point: Vector3, p: ShipState): boolean {
    return this.ahead.subVectors(point, p.position).dot(p.velocity) > 0;
  }

  /**
   * One timed field: the telegraph follows the warning (0..1, not yet active) of the nearest point within
   * TELEGRAPH_RANGE ahead; a one-shot plays as any point within `blastRange` goes off.
   */
  private timedField(
    telegraphId: TelegraphId,
    startId: SoundId,
    points: readonly TimedPoint[],
    was: boolean[],
    warning: (p: TimedPoint) => number,
    active: (p: TimedPoint) => boolean,
    blastRange: number,
    player: ShipState,
    t: number,
    racing: boolean,
  ): void {
    if (points.length === 0) return;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < points.length; i++) {
      const pt = points[i];
      const on = active(pt);
      const d = pt.position.distanceTo(player.position);
      if (on && !was[i] && racing && d <= blastRange) {
        const k = 1 - d / blastRange;
        this.play(startId, { gain: Math.max(0.15, k * k), priority: 1, pan: panFor(pt.position, player, this.tmp) });
      }
      was[i] = on;
      if (on || d > TELEGRAPH_RANGE || d >= bestD || !this.isAhead(pt.position, player)) continue;
      const w = warning(pt);
      if (w <= 0) continue;
      best = w;
      bestD = d;
    }
    const v = racing && best > 0 ? this.telegraph(telegraphId) : this.telegraphs.get(telegraphId) ?? null;
    if (!v) return;
    const level = racing ? best * v.level : 0;
    if (level > 0 && !v.on) this.bank.note(telegraphId);
    v.on = level > 0;
    // A telegraph is a warning: the music ducks while it sounds (decision C).
    if (v.on) this.music?.warning(TELEGRAPH_DUCK);
    this.send.target(v.gain.gain, level, t, 0.05);
    this.send.target(v.src.playbackRate, 0.8 + 0.6 * best, t, 0.05);
  }

  /** The telegraph voice's level now (tests). */
  telegraphLevel(id: TelegraphId): number | null {
    const v = this.telegraphs.get(id);
    return v ? v.gain.gain.value : null;
  }

  // ---------------------------------------------------------------------
  // v1's persistent voices, verbatim
  // ---------------------------------------------------------------------

  private noiseLoop(ac: AudioContext): AudioBufferSourceNode {
    const src = ac.createBufferSource();
    src.buffer = this.engine.noiseBuffer;
    src.loop = true;
    return src;
  }

  private buildWind(ac: AudioContext, out: AudioNode): void {
    const src = this.noiseLoop(ac);
    const filter = ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 600;
    filter.Q.value = 0.6;
    const gain = ac.createGain();
    gain.gain.value = 0;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    src.start(0, Math.random() * 2 * 0.5);
    this.windFilter = filter;
    this.windGain = gain;
    this.engine.made(3);
  }

  private buildHum(ac: AudioContext, out: AudioNode): void {
    const gain = ac.createGain();
    gain.gain.value = 0;
    gain.connect(out);
    for (const f of [196, 294.3, 392.6]) {
      const osc = ac.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = f;
      const g = ac.createGain();
      g.gain.value = f < 250 ? 0.6 : 0.3;
      osc.connect(g);
      g.connect(gain);
      osc.start();
      this.humOscs.push(osc);
    }
    this.humGain = gain;
    this.engine.made(7);
  }
}
