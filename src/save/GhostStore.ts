/**
 * Best ghosts (IMPLEMENTATION §M8b): one per track per profile, in IndexedDB (database `machzero-ghosts`, object
 * store `best`, key `<profileId>:<trackId>`, value the encoded ArrayBuffer). Plain IndexedDB, no library.
 * Ghosts are not part of the save file and so are never exported.
 *
 * Rivals (IMPLEMENTATION §GD.3, database version 2): one imported duel per track for the whole phone, not per
 * profile (object store `rival`, key `<trackId>`, value the duel file). Version 1 databases keep their ghosts.
 *
 * Other tabs (GD_REVIEW F1): a tab of an older build holding the database open blocks the upgrade. The store waits
 * `BLOCKED_WAIT_MS` for it, then keeps ghosts in memory until the old tab closes and the upgrade goes through. It then
 * writes what it kept and uses the database. This store closes its own connection when a newer build asks for a later
 * version, so it never blocks one.
 *
 * When IndexedDB is missing or fails (a private window, a blocked origin), an in-memory map takes over for the
 * rest of the session and nothing throws.
 */
import { decodeDuel, encodeDuel, type Duel, type DuelCard } from '../game/ghost/duel';
import { decodeGhost, encodeGhost, type GhostData } from '../game/ghost/ghostCodec';

export const GHOST_DB = 'machzero-ghosts';
export const GHOST_DB_VERSION = 2;
/** How long an upgrade blocked by another tab is waited for before the store works in memory meanwhile (ms). */
export const BLOCKED_WAIT_MS = 2500;
const STORE = 'best';
const RIVALS = 'rival';

const key = (profileId: string, trackId: string) => `${profileId}:${trackId}`;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export class GhostStore {
  private db: Promise<IDBDatabase | null> | null = null;
  /** The fallback (and only store once IndexedDB has failed). */
  private readonly memory = new Map<string, ArrayBuffer>();
  private readonly memoryRivals = new Map<string, ArrayBuffer>();
  private failed = false;
  /** The upgrade is blocked by another tab past the wait: memory until it goes through. */
  private blocked = false;

  /** `idb` null: no IndexedDB (memory only). `blockedWaitMs`: see `BLOCKED_WAIT_MS` (tests shorten it). */
  constructor(
    private readonly idb: IDBFactory | null = typeof indexedDB === 'undefined' ? null : indexedDB,
    private readonly opts: { blockedWaitMs?: number } = {},
  ) {}

  /** True while the store runs on the in-memory map (for good, or until a blocked upgrade goes through). */
  get inMemory(): boolean {
    return this.failed || this.blocked || !this.idb;
  }

  private open(): Promise<IDBDatabase | null> {
    if (this.db) return this.db;
    const idb = this.idb;
    this.db = new Promise<IDBDatabase | null>((resolve) => {
      if (!idb) return resolve(null);
      let settled = false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const settle = (db: IDBDatabase | null): boolean => {
        if (settled) return false;
        settled = true;
        clearTimeout(timer);
        resolve(db);
        return true;
      };
      try {
        const r = idb.open(GHOST_DB, GHOST_DB_VERSION);
        r.onupgradeneeded = () => {
          for (const name of [STORE, RIVALS]) if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name);
        };
        r.onsuccess = () => {
          const db = r.result;
          this.watch(db);
          // Opened after the wait ran out (the old tab closed): write what memory kept meanwhile, then use it.
          if (!settle(db)) void this.adopt(db);
        };
        r.onerror = () => {
          if (settle(null)) return;
          this.blocked = false;
          this.fail(r.error);
        };
        // Another tab holds an older version open. `onsuccess` follows once it closes; meanwhile, after the wait,
        // work in memory without giving the database up.
        r.onblocked = () => {
          if (settled || timer !== undefined) return;
          timer = setTimeout(() => {
            this.blocked = true;
            settle(null);
          }, this.opts.blockedWaitMs ?? BLOCKED_WAIT_MS);
        };
      } catch {
        settle(null);
      }
    }).then((db) => {
      if (!db && !this.blocked) this.fail();
      return db;
    });
    return this.db;
  }

  /** Close `db` when a newer build asks for a later version, so this tab never blocks its upgrade. */
  private watch(db: IDBDatabase): void {
    db.onversionchange = () => {
      db.close();
      // The next call opens again: a newer database refuses this version, and the store falls back to memory.
      this.db = null;
      this.blocked = false;
    };
  }

  /** The blocked upgrade went through: write the ghosts and rivals kept in memory meanwhile, then use `db`. */
  private async adopt(db: IDBDatabase): Promise<void> {
    const best = new Map(this.memory);
    const rivals = new Map(this.memoryRivals);
    try {
      const keys = [...best.keys()];
      const read = db.transaction(STORE, 'readonly').objectStore(STORE);
      const held = await Promise.all(keys.map((k) => req(read.get(k))));
      const tx = db.transaction([STORE, RIVALS], 'readwrite');
      keys.forEach((k, i) => {
        const mine = decodeGhost(best.get(k)!);
        const old = held[i] instanceof ArrayBuffer ? decodeGhost(held[i] as ArrayBuffer) : null;
        if (mine && (!old || mine.totalTime < old.totalTime)) tx.objectStore(STORE).put(best.get(k)!, k);
      });
      for (const [k, buf] of rivals) tx.objectStore(RIVALS).put(buf, k);
      await done(tx);
      // Forget only what was written: a ghost kept while this ran stays in memory (and is read from there).
      for (const [k, buf] of best) if (this.memory.get(k) === buf) this.memory.delete(k);
      for (const [k, buf] of rivals) if (this.memoryRivals.get(k) === buf) this.memoryRivals.delete(k);
      this.db = Promise.resolve(db);
      this.blocked = false;
    } catch (e) {
      this.blocked = false;
      this.fail(e);
      db.close();
    }
  }

  private fail(e?: unknown): void {
    if (!this.failed && e) console.warn('MachZero: ghost storage is unavailable; ghosts last until the app closes.', e);
    this.failed = true;
  }

  async get(profileId: string, trackId: string): Promise<GhostData | null> {
    const k = key(profileId, trackId);
    const db = this.failed ? null : await this.open();
    let buf: ArrayBuffer | undefined = this.memory.get(k);
    if (db && !this.failed) {
      try {
        // Memory only holds what couldn't reach the database (a ghost kept while a blocked upgrade was written).
        buf = ((await req(db.transaction(STORE, 'readonly').objectStore(STORE).get(k))) as ArrayBuffer | undefined) ?? this.memory.get(k);
      } catch (e) {
        this.fail(e);
        buf = this.memory.get(k);
      }
    }
    return buf instanceof ArrayBuffer ? decodeGhost(buf) : null;
  }

  /** Keep `ghost` when the track has none or it is faster than the one held. Resolves true when it was kept. */
  async put(profileId: string, trackId: string, ghost: GhostData): Promise<boolean> {
    const old = await this.get(profileId, trackId);
    if (old && old.totalTime <= ghost.totalTime) return false;
    const k = key(profileId, trackId);
    const buf = encodeGhost(ghost);
    const db = this.failed ? null : await this.open();
    if (db && !this.failed) {
      try {
        const tx = db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(buf, k);
        await done(tx);
        return true;
      } catch (e) {
        this.fail(e);
      }
    }
    this.memory.set(k, buf);
    return true;
  }

  /** Forget every ghost of a profile (the profile was deleted). */
  async deleteProfile(profileId: string): Promise<void> {
    const prefix = `${profileId}:`;
    for (const k of [...this.memory.keys()]) if (k.startsWith(prefix)) this.memory.delete(k);
    const db = this.failed ? null : await this.open();
    if (!db || this.failed) return;
    try {
      const tx = db.transaction(STORE, 'readwrite');
      // Keys sort as strings: every `<profileId>:…` key lies in [prefix, prefix + U+FFFF).
      tx.objectStore(STORE).delete(IDBKeyRange.bound(prefix, `${prefix}￿`));
      await done(tx);
    } catch (e) {
      this.fail(e);
    }
  }

  // ---------------------------------------------------------------- rivals (IMPLEMENTATION §GD.3)

  /** The rival duel on `trackId`, or null (none, or one that no longer decodes). */
  async getRival(trackId: string): Promise<Duel | null> {
    const db = this.failed ? null : await this.open();
    let buf: ArrayBuffer | undefined = this.memoryRivals.get(trackId);
    if (db && !this.failed) {
      try {
        buf = ((await req(db.transaction(RIVALS, 'readonly').objectStore(RIVALS).get(trackId))) as ArrayBuffer | undefined) ?? this.memoryRivals.get(trackId);
      } catch (e) {
        this.fail(e);
        buf = this.memoryRivals.get(trackId);
      }
    }
    if (!(buf instanceof ArrayBuffer)) return null;
    const r = decodeDuel(buf);
    return r.ok ? r.duel : null;
  }

  /** Make `duel` its track's rival (replacing the one held). */
  async putRival(duel: Duel): Promise<void> {
    const buf = encodeDuel(duel.card, duel.ghost);
    const k = duel.card.trackId;
    const db = this.failed ? null : await this.open();
    if (db && !this.failed) {
      try {
        const tx = db.transaction(RIVALS, 'readwrite');
        tx.objectStore(RIVALS).put(buf, k);
        await done(tx);
        return;
      } catch (e) {
        this.fail(e);
      }
    }
    this.memoryRivals.set(k, buf);
  }

  /** Remove `trackId`'s rival (REMOVE in the RIVALS dialog, IMPLEMENTATION §DP.3), from the database and memory. */
  async deleteRival(trackId: string): Promise<void> {
    this.memoryRivals.delete(trackId);
    const db = this.failed ? null : await this.open();
    if (!db || this.failed) return;
    try {
      const tx = db.transaction(RIVALS, 'readwrite');
      tx.objectStore(RIVALS).delete(trackId);
      await done(tx);
    } catch (e) {
      this.fail(e);
    }
  }

  /** Every track's rival card (for the Time Trial rows). */
  async rivals(): Promise<Record<string, DuelCard>> {
    const out: Record<string, DuelCard> = {};
    let entries: [string, ArrayBuffer][] = [...this.memoryRivals];
    const db = this.failed ? null : await this.open();
    if (db && !this.failed) {
      try {
        const store = db.transaction(RIVALS, 'readonly').objectStore(RIVALS);
        const [keys, values] = await Promise.all([req(store.getAllKeys()), req(store.getAll())]);
        entries = keys.map((k, i) => [String(k), values[i] as ArrayBuffer]);
      } catch (e) {
        this.fail(e);
        entries = [...this.memoryRivals];
      }
    }
    for (const [k, buf] of entries) {
      if (!(buf instanceof ArrayBuffer)) continue;
      const r = decodeDuel(buf);
      if (r.ok && r.duel.card.trackId === k) out[k] = r.duel.card;
    }
    return out;
  }
}
