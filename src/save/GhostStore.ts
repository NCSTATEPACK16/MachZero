/**
 * Best ghosts (IMPLEMENTATION §M8b): one per track per profile, in IndexedDB (database `machzero-ghosts`, object
 * store `best`, key `<profileId>:<trackId>`, value the encoded ArrayBuffer). Plain IndexedDB, no library.
 * Ghosts are not part of the save file and so are never exported.
 *
 * Rivals (IMPLEMENTATION §GD.3, database version 2): one imported duel per track for the whole phone, not per
 * profile (object store `rival`, key `<trackId>`, value the duel file). Version 1 databases keep their ghosts.
 *
 * When IndexedDB is missing or fails (a private window, a blocked origin), an in-memory map takes over for the
 * rest of the session and nothing throws.
 */
import { decodeDuel, encodeDuel, type Duel, type DuelCard } from '../game/ghost/duel';
import { decodeGhost, encodeGhost, type GhostData } from '../game/ghost/ghostCodec';

export const GHOST_DB = 'machzero-ghosts';
export const GHOST_DB_VERSION = 2;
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

  /** `null`: no IndexedDB (memory only). */
  constructor(private readonly idb: IDBFactory | null = typeof indexedDB === 'undefined' ? null : indexedDB) {}

  /** True once the store runs on the in-memory map. */
  get inMemory(): boolean {
    return this.failed || !this.idb;
  }

  private open(): Promise<IDBDatabase | null> {
    if (this.db) return this.db;
    const idb = this.idb;
    this.db = new Promise<IDBDatabase | null>((resolve) => {
      if (!idb) return resolve(null);
      try {
        const r = idb.open(GHOST_DB, GHOST_DB_VERSION);
        r.onupgradeneeded = () => {
          for (const name of [STORE, RIVALS]) if (!r.result.objectStoreNames.contains(name)) r.result.createObjectStore(name);
        };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => resolve(null);
        r.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    }).then((db) => {
      if (!db) this.fail();
      return db;
    });
    return this.db;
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
        buf = (await req(db.transaction(STORE, 'readonly').objectStore(STORE).get(k))) as ArrayBuffer | undefined;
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
        buf = (await req(db.transaction(RIVALS, 'readonly').objectStore(RIVALS).get(trackId))) as ArrayBuffer | undefined;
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
