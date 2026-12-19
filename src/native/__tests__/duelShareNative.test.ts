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
  },
}));

const { listenForDuelFiles } = await import('../duelShare');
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
