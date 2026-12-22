/**
 * Sending and receiving duel files (IMPLEMENTATION §GD.6–7).
 *
 * Sending: in the iOS app the share sheet (AirDrop, Messages, Mail, Files) through `@capacitor/share`, with the
 * file written to the cache by `@capacitor/filesystem`. In a browser, the Web Share API with the file where the
 * browser can share files, otherwise a download. The plugins are imported only in the app.
 *
 * Receiving: a `.mzduel` opened with MachZero (AirDrop, Messages, Mail, Files) reaches `@capacitor/app`'s
 * `appUrlOpen` (or `getLaunchUrl` when it started the app); the file is read and handed on. The Time Trial screen's
 * IMPORT DUEL picks a file in any build.
 */
import { Capacitor } from '@capacitor/core';
import { formatTime } from '../core/math';
import { DUEL_EXT, DUEL_MAX_BYTES, DUEL_MIME, type DuelCard } from '../game/ghost/duel';

/** The Cache sub-folder the share sheet's file is written to. */
const SHARE_DIR = 'duels';

export type ShareOutcome = 'shared' | 'downloaded' | 'cancelled' | 'failed';

/** "Beat my 1:23.450 on NEON BAY in MachZero". */
export function duelShareText(card: DuelCard, worldName: string): string {
  return `Beat my ${formatTime(card.totalTime)} on ${worldName} in MachZero`;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromBase64(b64: string): ArrayBuffer {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

const cancelled = (e: unknown): boolean => {
  const m = e instanceof Error ? `${e.name} ${e.message}` : String(e);
  return /abort|cancel/i.test(m);
};

/** Send a duel file: the share sheet in the app, Web Share or a download in a browser. */
export async function shareDuel(file: { name: string; bytes: ArrayBuffer; card: DuelCard }, worldName: string): Promise<ShareOutcome> {
  const text = duelShareText(file.card, worldName);
  if (Capacitor.isNativePlatform()) {
    try {
      const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
      // One folder for sent duels, emptied before each share: the last file stays until then, since AirDrop may still
      // be reading it when the sheet closes (IMPLEMENTATION §DP.1).
      await Filesystem.rmdir({ path: SHARE_DIR, directory: Directory.Cache, recursive: true }).catch(() => undefined);
      const { uri } = await Filesystem.writeFile({ path: `${SHARE_DIR}/${file.name}`, data: toBase64(new Uint8Array(file.bytes)), directory: Directory.Cache, recursive: true });
      await Share.share({ title: 'MachZero duel', text, files: [uri], dialogTitle: 'Send your ghost' });
      return 'shared';
    } catch (e) {
      return cancelled(e) ? 'cancelled' : 'failed';
    }
  }
  const blob = new File([file.bytes], file.name, { type: DUEL_MIME });
  const nav = typeof navigator === 'undefined' ? null : navigator;
  if (nav?.canShare?.({ files: [blob] }) && nav.share) {
    try {
      await nav.share({ files: [blob], title: 'MachZero duel', text });
      return 'shared';
    } catch (e) {
      if (cancelled(e)) return 'cancelled';
      // A refused share (no user gesture left, a blocked type): fall through to the download.
    }
  }
  try {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.rel = 'noopener';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}

/** The bytes of a picked file, or `tooBig` when it is over the size cap (refused unread). */
export async function readPickedFile(f: Blob): Promise<ArrayBuffer | 'tooBig'> {
  if (f.size > DUEL_MAX_BYTES) return 'tooBig';
  return f.arrayBuffer();
}

/** A URL the app was opened with that is a duel file (by extension; the contents are checked later). */
export function isDuelUrl(url: string): boolean {
  try {
    const path = decodeURIComponent(new URL(url).pathname);
    return path.toLowerCase().endsWith(DUEL_EXT);
  } catch {
    return false;
  }
}

/**
 * In the iOS app: call `onFile` with the bytes of every duel file MachZero is opened with, including the one that
 * started it. Does nothing in a browser.
 *
 * Each file is handed on once (GD_REVIEW F2). The plugin keeps `appUrlOpen` until a listener takes it, so a file that
 * started the app arrives there and from `getLaunchUrl` both. And `getLaunchUrl` is the last URL opened, which after
 * a web view reload is a file imported long ago. So a URL is handled once per page, and the file (iOS's copy in the
 * app's `Documents/Inbox`) is deleted once read: a stale URL then finds nothing.
 */
export async function listenForDuelFiles(onFile: (bytes: ArrayBuffer | 'tooBig') => void): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const [{ App }, { Filesystem }] = await Promise.all([import('@capacitor/app'), import('@capacitor/filesystem')]);
    const handled = new Set<string>();
    const read = async (url: string) => {
      if (!isDuelUrl(url) || handled.has(url)) return;
      handled.add(url);
      let stat: { size: number };
      try {
        stat = await Filesystem.stat({ path: url });
      } catch {
        return; // gone: read and deleted before (a stale launch URL after a reload)
      }
      try {
        if (stat.size > DUEL_MAX_BYTES) onFile('tooBig');
        else {
          const { data } = await Filesystem.readFile({ path: url });
          onFile(typeof data === 'string' ? fromBase64(data) : await data.arrayBuffer());
        }
      } catch (e) {
        console.warn('MachZero: could not read the duel file.', e);
      }
      await Filesystem.deleteFile({ path: url }).catch(() => undefined);
    };
    await App.addListener('appUrlOpen', (e) => void read(e.url));
    const launch = await App.getLaunchUrl();
    if (launch?.url) void read(launch.url);
  } catch (e) {
    console.warn('MachZero: duel files cannot be opened in this build.', e);
  }
}
