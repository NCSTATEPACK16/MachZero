import type * as THREE from 'three';
import type { AITier, PartSlot, RaceState, RacerStanding, ShipId } from './contracts';
import type { ItemKind } from '../content/items';

/**
 * Every cross-system event. Emitters:
 *  - physics → ship:railHit | shipHit | boost | dash | pit | lowEnergy | respawn | jump | land | ice | wind, hazard:*
 *  - game    → race:*, ship:destroyed, audio:mute
 * Graphics, HUD and Audio only subscribe.
 */
export interface GameEvents {
  'race:state': { state: RaceState; prev: RaceState };
  'race:countdown': { value: 3 | 2 | 1 | 0 };
  'race:lap': { shipId: ShipId; lap: number; /** Laps in the race (IMPLEMENTATION §CD). */ laps: number; lapTime: number; isBest: boolean; isRecord: boolean };
  'race:finish': { shipId: ShipId; position: number; totalTime: number };
  'race:results': { standings: RacerStanding[] };
  /** intensity 0..1 */
  /**
   * A wall contact (throttled to 15 a second, but an impact over 2 m/s after an event with none is always sent).
   * `impact`: closing speed into the wall, m/s (0 for a slide); `slide`: speed along it, m/s; `damage`: energy taken
   * this step; `side`: −1 the wall is on the ship's left, 1 on its right (BF.3).
   */
  'ship:railHit': { shipId: ShipId; point: THREE.Vector3; normal: THREE.Vector3; intensity: number; impact: number; slide: number; damage: number; side: -1 | 1 };
  'ship:shipHit': { a: ShipId; b: ShipId; point: THREE.Vector3; intensity: number };
  'ship:boost': { shipId: ShipId };
  'ship:dash': { shipId: ShipId };
  'ship:pit': { shipId: ShipId; active: boolean };
  'ship:lowEnergy': { shipId: ShipId };
  'ship:destroyed': { shipId: ShipId; position: THREE.Vector3 };
  'ship:respawn': { shipId: ShipId };
  /** A ship's hull moved onto (active) or off an ice patch. */
  'ship:ice': { shipId: ShipId; active: boolean };
  /** Left a jump lip; intensity 0..1 from speed. */
  'ship:jump': { shipId: ShipId; intensity: number };
  /** A ship hit a stone gate (Jade Ruins): `gate` is its index in the track's gates. */
  'hazard:gate': { shipId: ShipId; gate: number; point: THREE.Vector3 };
  /** A ship set off a mine (Orbital Ring, or a dropped mine with `owner`): `mine` is its index in PhysicsSystem.mines. */
  'hazard:mine': { shipId: ShipId; mine: number; owner: ShipId | null; point: THREE.Vector3 };
  /** A ship hit a piece of drifting debris (Orbital Ring): `debris` is its index in PhysicsSystem.debris. */
  'hazard:debris': { shipId: ShipId; debris: number; point: THREE.Vector3 };
  /** Lightning struck a ship (Tempest Spire): `strike` is its index in PhysicsSystem.strikes. */
  'hazard:lightning': { shipId: ShipId; strike: number; point: THREE.Vector3 };
  /** A lava geyser hit a ship (Cinder Forge): `geyser` is its index in PhysicsSystem.geysers. */
  'hazard:geyser': { shipId: ShipId; geyser: number; point: THREE.Vector3 };
  /** A pressure jet hit a ship (Abyss Line's Spine): `jet` is its index in PhysicsSystem.jets. */
  'hazard:jet': { shipId: ShipId; jet: number; point: THREE.Vector3 };
  /** A crosswind gust started (active) or stopped pushing a ship; `dir` is 1 toward the right rail, −1 toward the left. */
  'ship:wind': { shipId: ShipId; active: boolean; dir: 1 | -1 };
  /** A ship entered (active) or left another's slipstream (physics/Drafting.ts hysteresis). */
  'ship:draft': { shipId: ShipId; active: boolean };
  /** Touched down after a jump; intensity 0..1 from the speed into the surface. */
  'ship:land': { shipId: ShipId; intensity: number };
  /** An EMP fired by `from` hit `target` (the racer directly ahead). */
  'item:emp': { from: ShipId; target: ShipId; targetName: string };
  /** An item could not be used: none left, or (EMP) nobody racing ahead. */
  'item:fail': { shipId: ShipId; reason: 'empty' | 'noTarget'; kind: ItemKind };
  /** A ship raised its shield or dropped a mine (the EMP has 'item:emp'). */
  'item:use': { shipId: ShipId; kind: 'shield' | 'mine' };
  /** A CPU fired an EMP at `target`: it lands CONFIG.EMP_WARN_TIME later unless a shield goes up. */
  'item:warn': { from: ShipId; target: ShipId };
  /** A raised shield took an EMP, a mine hit, a lightning strike or a geyser and dropped. */
  'item:shield': { shipId: ShipId; blocked: 'emp' | 'mine' | 'lightning' | 'geyser' | 'jet'; point: THREE.Vector3 };
  /** App → HUD/Audio: credits paid to the player's profile at the results. */
  'economy:credits': { delta: number; total: number };
  /** AudioSystem → HUD: master mute changed (keyboard M or HUD button). */
  'audio:mute': { muted: boolean };
}

/**
 * Sound hooks for the M8 screens (IMPLEMENTATION §M8a step 8), emitted on the App's menu bus (`App.events`), which
 * lives as long as the app (each race has its own `GameBus`). `audio/MenuSounds.ts` plays them.
 */
export interface MenuEvents {
  /** Results screen: one tally line appeared. */
  'results:tally': { amount: number };
  /** Results screen: the credit counter reached the total. */
  'results:total': { credits: number };
  /** Results screen: the race opened a world. */
  'results:unlock': { worldId: string };
  /** Results screen: a World Tour trophy was earned. */
  'results:trophy': { tier: AITier };
  /** Results screen: a Time Trial medal was reached (M8b). */
  'results:medal': { medal: 'bronze' | 'silver' | 'gold' };
  /** Results screen: the season was won (M8c). */
  'results:champion': { tier: AITier };
  /** A tap or press on a locked world or cup. */
  'ui:locked': Record<string, never>;
  /** Tutorial: a step's prompt appeared (M8c). */
  'tutorial:step': { step: string };
  /** Tutorial: finished or skipped (M8c). */
  'tutorial:done': Record<string, never>;
  /** Shop: a part or an item was bought (M6a). */
  'shop:buy': { slot: PartSlot | 'item' };
  /** Garage: a part was equipped (M6a). */
  'shop:equip': { slot: PartSlot };
  /** Shop: a purchase was refused for want of credits (M6a). */
  'shop:deny': Record<string, never>;
  /** The results screen (or the HUD results panel) appeared: the result its stinger is picked from (M6a; played from M6c). */
  'results:open': { mode: 'tour' | 'cup' | 'trial'; position: number | null; medal: 'bronze' | 'silver' | 'gold' | null; previousMedal: 'bronze' | 'silver' | 'gold' | null; best: boolean };
}

export type Handler<T> = (payload: T) => void;

export class EventBus<E extends object> {
  private handlers = new Map<keyof E, Set<Handler<never>>>();

  /** Subscribe; returns an unsubscribe function. */
  on<K extends keyof E>(type: K, handler: Handler<E[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(handler as Handler<never>);
    return () => this.off(type, handler);
  }

  off<K extends keyof E>(type: K, handler: Handler<E[K]>): void {
    this.handlers.get(type)?.delete(handler as Handler<never>);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const h of [...set]) (h as Handler<E[K]>)(payload);
  }

  clear(): void {
    this.handlers.clear();
  }

  /** Live subscriptions across all event types (leak checks). */
  listenerCount(): number {
    let n = 0;
    for (const set of this.handlers.values()) n += set.size;
    return n;
  }
}

export type GameBus = EventBus<GameEvents>;
