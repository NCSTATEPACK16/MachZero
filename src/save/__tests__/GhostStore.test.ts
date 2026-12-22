import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import type { GhostData } from '../../game/ghost/ghostCodec';
import { duelCard, type Duel } from '../../game/ghost/duel';
import { encodeGhost } from '../../game/ghost/ghostCodec';
import { GHOST_DB, GHOST_DB_VERSION, GhostStore } from '../GhostStore';

function ghost(totalTime: number, trackId = 'neon-bay'): GhostData {
  const n = 5;
  const pos = new Int16Array(3 * n).map((_, i) => i * 100 - 700);
  const quat = new Int16Array(3 * n).map((_, i) => (i % 3) * 1000);
  return { version: 1, trackId, chassisId: 'comet', totalTime, lapTimes: [totalTime / 3, totalTime / 3, totalTime / 3], count: n, min: [-10, 0, 5], size: [100, 20, 300], pos, quat, largest: new Uint8Array(n).fill(3) };
}

describe('GhostStore (IMPLEMENTATION §M8b step 2)', () => {
  it('put → get gives the ghost back; a missing one is null', async () => {
    const s = new GhostStore(new IDBFactory());
    expect(await s.get('p1', 'neon-bay')).toBeNull();
    expect(await s.put('p1', 'neon-bay', ghost(95))).toBe(true);
    const g = await s.get('p1', 'neon-bay');
    expect(g?.totalTime).toBe(95);
    expect(Array.from(g!.pos)).toEqual(Array.from(ghost(95).pos));
    expect(s.inMemory).toBe(false);
  });

  it('survives a new store on the same database (a reload)', async () => {
    const idb = new IDBFactory();
    await new GhostStore(idb).put('p1', 'jade-ruins', ghost(104.5, 'jade-ruins'));
    expect((await new GhostStore(idb).get('p1', 'jade-ruins'))?.totalTime).toBe(104.5);
  });

  it('a better ghost replaces the old one; a slower or equal one does not', async () => {
    const s = new GhostStore(new IDBFactory());
    await s.put('p1', 'neon-bay', ghost(95));
    expect(await s.put('p1', 'neon-bay', ghost(96))).toBe(false);
    expect(await s.put('p1', 'neon-bay', ghost(95))).toBe(false);
    expect((await s.get('p1', 'neon-bay'))?.totalTime).toBe(95);
    expect(await s.put('p1', 'neon-bay', ghost(93.2))).toBe(true);
    expect((await s.get('p1', 'neon-bay'))?.totalTime).toBe(93.2);
  });

  it("deleting a profile deletes its ghosts and only its ghosts", async () => {
    const s = new GhostStore(new IDBFactory());
    await s.put('p1', 'neon-bay', ghost(95));
    await s.put('p1', 'cryo-station', ghost(80, 'cryo-station'));
    await s.put('p10', 'neon-bay', ghost(97)); // shares the "p1" prefix but not "p1:"
    await s.put('p2', 'neon-bay', ghost(99));
    await s.deleteProfile('p1');
    expect(await s.get('p1', 'neon-bay')).toBeNull();
    expect(await s.get('p1', 'cryo-station')).toBeNull();
    expect((await s.get('p10', 'neon-bay'))?.totalTime).toBe(97);
    expect((await s.get('p2', 'neon-bay'))?.totalTime).toBe(99);
  });

  it('without IndexedDB it keeps ghosts in memory and never throws', async () => {
    const s = new GhostStore(null);
    expect(s.inMemory).toBe(true);
    expect(await s.get('p1', 'neon-bay')).toBeNull();
    expect(await s.put('p1', 'neon-bay', ghost(95))).toBe(true);
    expect(await s.put('p1', 'neon-bay', ghost(99))).toBe(false);
    expect((await s.get('p1', 'neon-bay'))?.totalTime).toBe(95);
    await s.deleteProfile('p1');
    expect(await s.get('p1', 'neon-bay')).toBeNull();
  });

  it('when opening the database fails it falls back to memory', async () => {
    const broken = { open: () => { throw new Error('SecurityError'); } } as unknown as IDBFactory;
    const s = new GhostStore(broken);
    expect(await s.put('p1', 'neon-bay', ghost(95))).toBe(true);
    expect((await s.get('p1', 'neon-bay'))?.totalTime).toBe(95);
    expect(s.inMemory).toBe(true);
  });

  it('when a transaction throws it falls back to memory and keeps the ghost', async () => {
    const idb = new IDBFactory();
    const s = new GhostStore(idb);
    await s.get('p1', 'neon-bay'); // opens the database
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new Error('InvalidStateError');
    });
    try {
      expect(await s.put('p1', 'neon-bay', ghost(95))).toBe(true);
      expect((await s.get('p1', 'neon-bay'))?.totalTime).toBe(95);
      expect(s.inMemory).toBe(true);
    } finally {
      vi.restoreAllMocks();
      warn.mockRestore();
    }
  });
});

/** A rival duel on `trackId`: `total` seconds at 20 Hz. */
function duel(total: number, trackId = 'neon-bay', pilot = 'VEGA'): Duel {
  const n = Math.floor(total * 20) + 1;
  const g: GhostData = { ...ghost(total, trackId), count: n, pos: new Int16Array(3 * n), quat: new Int16Array(3 * n), largest: new Uint8Array(n).fill(3) };
  return { card: duelCard({ name: pilot, badge: 2 }, { primary: 1, secondary: 2, glow: 3 }, g), ghost: g };
}

describe('GhostStore rivals (IMPLEMENTATION §GD.3)', () => {
  it('one rival per track: put → get, a new one replaces it, the list has every track\'s card', async () => {
    const s = new GhostStore(new IDBFactory());
    expect(await s.getRival('neon-bay')).toBeNull();
    expect(await s.rivals()).toEqual({});
    await s.putRival(duel(95));
    await s.putRival(duel(80, 'cryo-station', 'ORION'));
    expect((await s.getRival('neon-bay'))?.card.pilot).toBe('VEGA');
    await s.putRival(duel(99, 'neon-bay', 'NOVA'));
    const r = await s.getRival('neon-bay');
    expect(r?.card.pilot).toBe('NOVA');
    expect(r?.ghost.totalTime).toBe(99);
    const all = await s.rivals();
    expect(Object.keys(all).sort()).toEqual(['cryo-station', 'neon-bay']);
    expect(all['cryo-station'].pilot).toBe('ORION');
    expect(all['neon-bay'].totalTime).toBe(99);
  });

  it('rivals belong to the phone, not a profile: deleting a profile keeps them; a reload keeps them', async () => {
    const idb = new IDBFactory();
    const s = new GhostStore(idb);
    await s.putRival(duel(95));
    await s.deleteProfile('p1');
    expect((await new GhostStore(idb).getRival('neon-bay'))?.card.pilot).toBe('VEGA');
  });

  it('a database from before (version 1, best ghosts only) opens with its ghosts and takes rivals', async () => {
    const idb = new IDBFactory();
    await new Promise<void>((resolve, reject) => {
      const r = idb.open(GHOST_DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore('best');
      r.onsuccess = () => {
        const tx = r.result.transaction('best', 'readwrite');
        tx.objectStore('best').put(encodeGhost(ghost(91)), 'p1:neon-bay');
        tx.oncomplete = () => (r.result.close(), resolve());
        tx.onerror = () => reject(tx.error);
      };
      r.onerror = () => reject(r.error);
    });
    const s = new GhostStore(idb);
    expect((await s.get('p1', 'neon-bay'))?.totalTime).toBe(91);
    await s.putRival(duel(95));
    expect((await s.getRival('neon-bay'))?.card.totalTime).toBe(95);
    expect(s.inMemory).toBe(false);
  });

  it('a stored rival that no longer decodes is no rival', async () => {
    const idb = new IDBFactory();
    const s = new GhostStore(idb);
    await s.putRival(duel(95));
    await new Promise<void>((resolve) => {
      const r = idb.open(GHOST_DB);
      r.onsuccess = () => {
        const tx = r.result.transaction('rival', 'readwrite');
        tx.objectStore('rival').put(new ArrayBuffer(8), 'neon-bay');
        tx.oncomplete = () => (r.result.close(), resolve());
      };
    });
    expect(await new GhostStore(idb).getRival('neon-bay')).toBeNull();
    expect(await new GhostStore(idb).rivals()).toEqual({});
  });

  it('deleteRival removes one track\'s rival, for good (a reload does not bring it back); the others stay (IMPLEMENTATION §DP.3)', async () => {
    const idb = new IDBFactory();
    const s = new GhostStore(idb);
    await s.putRival(duel(95));
    await s.putRival(duel(80, 'cryo-station', 'ORION'));
    await s.deleteRival('neon-bay');
    expect(await s.getRival('neon-bay')).toBeNull();
    expect(Object.keys(await s.rivals())).toEqual(['cryo-station']);
    expect(await new GhostStore(idb).getRival('neon-bay')).toBeNull();
    await expect(s.deleteRival('jade-ruins')).resolves.toBeUndefined();
  });

  it('deleteRival also clears a rival kept in memory (no IndexedDB, or after a failed write)', async () => {
    const s = new GhostStore(null);
    await s.putRival(duel(95));
    await s.deleteRival('neon-bay');
    expect(await s.getRival('neon-bay')).toBeNull();
    expect(await s.rivals()).toEqual({});
  });

  it('a full disk on putRival (QuotaExceededError) warns once and keeps the rival in memory (GD_REVIEW second look)', async () => {
    const idb = new IDBFactory();
    const s = new GhostStore(idb);
    await s.rivals(); // opens the database
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementation(() => {
      throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    });
    try {
      await expect(s.putRival(duel(95))).resolves.toBeUndefined();
      expect((await s.getRival('neon-bay'))?.card.pilot).toBe('VEGA');
      expect(Object.keys(await s.rivals())).toEqual(['neon-bay']);
      expect(s.inMemory).toBe(true);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      vi.restoreAllMocks();
      warn.mockRestore();
    }
  });

  it('a stored rival under the wrong key (its card names another track) is skipped', async () => {
    const idb = new IDBFactory();
    await new GhostStore(idb).putRival(duel(95));
    await new Promise<void>((resolve) => {
      const r = idb.open(GHOST_DB);
      r.onsuccess = () => {
        const tx = r.result.transaction('rival', 'readwrite');
        const store = tx.objectStore('rival');
        const get = store.get('neon-bay');
        get.onsuccess = () => store.put(get.result, 'cryo-station');
        tx.oncomplete = () => (r.result.close(), resolve());
      };
    });
    expect(Object.keys(await new GhostStore(idb).rivals())).toEqual(['neon-bay']);
  });

  it('without IndexedDB rivals live in memory', async () => {
    const s = new GhostStore(null);
    await s.putRival(duel(95));
    expect((await s.getRival('neon-bay'))?.card.pilot).toBe('VEGA');
    expect(Object.keys(await s.rivals())).toEqual(['neon-bay']);
  });
});


/** Open the ghost database at `version` directly (another tab, an old or a newer build). */
function rawOpen(idb: IDBFactory, version: number, onBlocked?: () => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = idb.open(GHOST_DB, version);
    r.onupgradeneeded = () => {
      if (!r.result.objectStoreNames.contains('best')) r.result.createObjectStore('best');
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.onblocked = () => onBlocked?.();
  });
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

describe('GhostStore and other tabs (GD_REVIEW F1)', () => {
  it('an old tab holding version 1 open delays the upgrade; once it closes, the store uses the database', async () => {
    const idb = new IDBFactory();
    const old = await rawOpen(idb, 1); // an old build's tab, never closed by its own code
    const s = new GhostStore(idb, { blockedWaitMs: 10_000 });
    const put = s.put('p1', 'neon-bay', ghost(95));
    await tick(20);
    old.close();
    expect(await put).toBe(true);
    expect(s.inMemory).toBe(false);
    expect((await new GhostStore(idb).get('p1', 'neon-bay'))?.totalTime).toBe(95);
  });

  it('blocked past the wait: memory for now, then everything kept is written once the old tab closes', async () => {
    const idb = new IDBFactory();
    const old = await rawOpen(idb, 1);
    const s = new GhostStore(idb, { blockedWaitMs: 10 });
    expect(await s.put('p1', 'neon-bay', ghost(95))).toBe(true);
    await s.putRival(duel(97));
    expect(s.inMemory).toBe(true);
    expect((await s.get('p1', 'neon-bay'))?.totalTime).toBe(95);
    old.close();
    await expect.poll(() => s.inMemory).toBe(false);
    // A reload (a new store on the same database) sees both.
    const again = new GhostStore(idb);
    expect((await again.get('p1', 'neon-bay'))?.totalTime).toBe(95);
    expect((await again.getRival('neon-bay'))?.card.totalTime).toBe(97);
  });

  it('a newer build asking for a later version is never blocked by this one', async () => {
    const idb = new IDBFactory();
    const s = new GhostStore(idb);
    await s.put('p1', 'neon-bay', ghost(95));
    let blocked = false;
    const newer = await rawOpen(idb, GHOST_DB_VERSION + 1, () => (blocked = true));
    expect(blocked).toBe(false);
    newer.close();
  });
});
