import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DUEL_MAX_BYTES } from '../../game/ghost/duel';

/** The iOS app, faked: the plugins `listenForDuelFiles` uses (GD_REVIEW F2). */
const files = new Map<string, Uint8Array>();
let launchUrl: string | null = null;
let listener: ((e: { url: string }) => void) | null = null;

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock('@capacitor/app', () => ({
  App: {
    // The plugin retains `appUrlOpen` until a listener takes it, so the launch URL arrives here as well.
    addListener: vi.fn(async (_: string, fn: (e: { url: string }) => void) => {
      listener = fn;
      if (launchUrl) fn({ url: launchUrl });
      return { remove: async () => undefined };
    }),
    getLaunchUrl: vi.fn(async () => (launchUrl ? { url: launchUrl } : undefined)),
  },
}));
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: {
    stat: vi.fn(async ({ path }: { path: string }) => {
      const f = files.get(path);
      if (!f) throw new Error('File does not exist.');
      return { size: f.length };
    }),
    readFile: vi.fn(async ({ path }: { path: string }) => {
      const f = files.get(path);
      if (!f) throw new Error('File does not exist.');
      return { data: btoa(String.fromCharCode(...f)) };
    }),
    deleteFile: vi.fn(async ({ path }: { path: string }) => {
      files.delete(path);
    }),
    // The Cache folder, as `cache:<path>` keys.
    writeFile: vi.fn(async ({ path, data, directory, recursive }: { path: string; data: string; directory: string; recursive?: boolean }) => {
      if (path.includes('/') && !recursive) throw new Error('Parent folder does not exist.');
      files.set(`${directory}:${path}`, Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
      return { uri: `file:///cache/${path}` };
    }),
    rmdir: vi.fn(async ({ path, directory }: { path: string; directory: string }) => {
      const pre = `${directory}:${path}/`;
      const had = [...files.keys()].filter((k) => k.startsWith(pre));
      if (!had.length) throw new Error('Folder does not exist.');
      for (const k of had) files.delete(k);
    }),
  },
  Directory: { Cache: 'CACHE' },
}));
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn(async () => ({ activityType: 'airdrop' })) } }));

const { listenForDuelFiles, shareDuel } = await import('../duelShare');
const { Share } = await import('@capacitor/share');
const { Filesystem } = await import('@capacitor/filesystem');

const INBOX = 'file:///var/mobile/Containers/Data/Application/X/Documents/Inbox/';
const settle = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  files.clear();
  launchUrl = null;
  listener = null;
  vi.clearAllMocks();
});

describe('duel files opened with the iOS app (GD_REVIEW F2)', () => {
  it('a duel that starts the app is handed on once (the retained event and getLaunchUrl carry the same URL), then deleted', async () => {
    const url = `${INBOX}neon-bay-VEGA.mzduel`;
    files.set(url, new Uint8Array([1, 2, 3]));
    launchUrl = url;
    const got: unknown[] = [];
    await listenForDuelFiles((b) => got.push(b));
    await settle();
    expect(got).toHaveLength(1);
    expect(Array.from(new Uint8Array(got[0] as ArrayBuffer))).toEqual([1, 2, 3]);
    expect(Filesystem.deleteFile).toHaveBeenCalledWith({ path: url });
    expect(files.has(url)).toBe(false);
  });

  it('a later open of a second file is handed on; the same URL again is not', async () => {
    const got: unknown[] = [];
    await listenForDuelFiles((b) => got.push(b));
    const a = `${INBOX}a.mzduel`;
    files.set(a, new Uint8Array([7]));
    listener!({ url: a });
    await settle();
    listener!({ url: a });
    await settle();
    expect(got).toHaveLength(1);
  });

  it('after a reload the last URL, already read and deleted, brings nothing back and throws nothing', async () => {
    launchUrl = `${INBOX}old.mzduel`; // getLaunchUrl returns the last URL opened, long after it was imported
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const got: unknown[] = [];
    await expect(listenForDuelFiles((b) => got.push(b))).resolves.toBeUndefined();
    await settle();
    expect(got).toEqual([]);
    warn.mockRestore();
  });

  it('a file over the cap is refused unread, and deleted', async () => {
    const url = `${INBOX}big.mzduel`;
    files.set(url, new Uint8Array(DUEL_MAX_BYTES + 1));
    const got: unknown[] = [];
    await listenForDuelFiles((b) => got.push(b));
    listener!({ url });
    await settle();
    expect(got).toEqual(['tooBig']);
    expect(Filesystem.readFile).not.toHaveBeenCalled();
    expect(files.has(url)).toBe(false);
  });

  it('a URL that is not a duel is left alone', async () => {
    const url = `${INBOX}photo.jpg`;
    files.set(url, new Uint8Array([1]));
    const got: unknown[] = [];
    await listenForDuelFiles((b) => got.push(b));
    listener!({ url });
    await settle();
    expect(got).toEqual([]);
    expect(files.has(url)).toBe(true);
  });
});

describe('sending a duel from the iOS app (IMPLEMENTATION §DP.1)', () => {
  const card = { pilot: 'VEGA', badge: 1, chassisId: 'titan', livery: { primary: 1, secondary: 2, glow: 3 }, trackId: 'neon-bay', totalTime: 83.45, lapTimes: [27, 28, 28.45], app: '1.2.0' };

  it('writes the file under Cache/duels and shares it', async () => {
    const out = await shareDuel({ name: 'neon-bay-VEGA-1m23s45.mzduel', bytes: new Uint8Array([9, 8]).buffer, card }, 'NEON BAY');
    expect(out).toBe('shared');
    expect([...files.keys()]).toEqual(['CACHE:duels/neon-bay-VEGA-1m23s45.mzduel']);
    expect(Share.share).toHaveBeenCalledWith(expect.objectContaining({ files: ['file:///cache/duels/neon-bay-VEGA-1m23s45.mzduel'] }));
  });

  it('empties the folder before the next share, so old duel files do not pile up in the cache', async () => {
    await shareDuel({ name: 'a.mzduel', bytes: new Uint8Array([1]).buffer, card }, 'NEON BAY');
    await shareDuel({ name: 'b.mzduel', bytes: new Uint8Array([2]).buffer, card }, 'NEON BAY');
    expect([...files.keys()]).toEqual(['CACHE:duels/b.mzduel']);
  });
});
