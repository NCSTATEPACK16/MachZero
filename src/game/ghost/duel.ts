/**
 * The duel file (IMPLEMENTATION §GD.1–2): a ghost with a card saying whose it is, to send to a friend.
 *
 * Bytes: `MZDUEL`, a version byte (1), a uint32 (little-endian) card length, the card as JSON, then the ghost
 * exactly as `encodeGhost` writes it. 21–31 KB for an 81–116 s run.
 *
 * A duel comes from outside the app, so `decodeDuel` checks everything before anything else sees it, and says why
 * it refuses a file. There is no speed check: a respawn after a fall is a legal jump in the poses.
 */
import { version as APP_VERSION } from '../../../package.json';
import { CHASSIS } from '../../content/ships';
import { TRACK_DEFS } from '../../content/tracks';
import { BADGE_COUNT, cleanName } from '../../save/schema';
import { GHOST_HZ, decodeGhost, encodeGhost, type GhostData } from './ghostCodec';

export const DUEL_VERSION = 1;
export const DUEL_EXT = '.mzduel';
/** The type the file is shared as (the iOS document type is `com.ncstatepack16.machzero.duel`). */
export const DUEL_MIME = 'application/x-machzero-duel';
export const DUEL_MAX_BYTES = 400 * 1024;
/** The laps a duel races (a Time Trial). */
export const DUEL_LAPS = 3;
/** A total outside these is refused (s). */
export const DUEL_MIN_TIME = 20;
export const DUEL_MAX_TIME = 1200;
/** The laps must add up to the total within this (s). */
const LAP_SUM_TOLERANCE = 0.05;
/** The samples must cover the total within this (s). */
const COVER_TOLERANCE = 1;
/** No axis of the ghost's box may be bigger (m). */
const MAX_BOX = 5000;

const MAGIC = 'MZDUEL';
const HEAD = MAGIC.length + 1 + 4;

export interface DuelLivery {
  primary: number;
  secondary: number;
  glow: number;
}

/** Whose ghost it is and what it did (the ghost holds the same track, chassis and times). */
export interface DuelCard {
  pilot: string;
  badge: number;
  chassisId: string;
  livery: DuelLivery;
  trackId: string;
  totalTime: number;
  lapTimes: number[];
  /** The app version that wrote it. */
  app: string;
}

export interface Duel {
  card: DuelCard;
  ghost: GhostData;
}

export type DuelRefusal = 'notDuel' | 'newer' | 'tooBig' | 'damaged' | 'unknownTrack' | 'unknownChassis' | 'mismatch' | 'badTimes';

export type DuelResult = { ok: true; duel: Duel } | { ok: false; reason: DuelRefusal };

/** What the player is told when a file is refused. */
export const REFUSAL_TEXT: Readonly<Record<DuelRefusal, string>> = {
  notDuel: "That file isn't a MachZero duel.",
  newer: 'This duel is from a newer MachZero. Update the app to race it.',
  tooBig: 'This duel file is damaged.',
  damaged: 'This duel file is damaged.',
  unknownTrack: "This duel is on a track this MachZero doesn't have.",
  unknownChassis: "This duel's ship isn't in this MachZero.",
  mismatch: "This duel's times don't add up.",
  badTimes: "This duel's times don't add up.",
};

const color = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(0xffffff, Math.floor(v))) : 0);
const badge = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(BADGE_COUNT - 1, Math.round(v))) : 0);
const pilot = (v: unknown): string => cleanName(typeof v === 'string' ? v : '') || 'PILOT';

function cleanLivery(v: unknown): DuelLivery {
  const o = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return { primary: color(o.primary), secondary: color(o.secondary), glow: color(o.glow) };
}

/** The card for `ghost`, raced by `profile` in `livery`. */
export function duelCard(profile: { name: string; badge: number }, livery: DuelLivery, ghost: GhostData): DuelCard {
  return {
    pilot: pilot(profile.name),
    badge: badge(profile.badge),
    chassisId: ghost.chassisId,
    livery: cleanLivery(livery),
    trackId: ghost.trackId,
    totalTime: ghost.totalTime,
    lapTimes: [...ghost.lapTimes],
    app: APP_VERSION,
  };
}

export function encodeDuel(card: DuelCard, ghost: GhostData): ArrayBuffer {
  const json = new TextEncoder().encode(JSON.stringify(card));
  const g = new Uint8Array(encodeGhost(ghost));
  const out = new Uint8Array(HEAD + json.length + g.length);
  out.set(new TextEncoder().encode(MAGIC), 0);
  out[MAGIC.length] = DUEL_VERSION;
  new DataView(out.buffer).setUint32(MAGIC.length + 1, json.length, true);
  out.set(json, HEAD);
  out.set(g, HEAD + json.length);
  return out.buffer;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The duel in `buf`, or why it is refused. */
export function decodeDuel(buf: ArrayBuffer): DuelResult {
  const no = (reason: DuelRefusal): DuelResult => ({ ok: false, reason });
  if (buf.byteLength > DUEL_MAX_BYTES) return no('tooBig');
  const bytes = new Uint8Array(buf);
  if (bytes.length < MAGIC.length + 1) return no('notDuel');
  for (let i = 0; i < MAGIC.length; i++) if (bytes[i] !== MAGIC.charCodeAt(i)) return no('notDuel');
  const v = bytes[MAGIC.length];
  if (v > DUEL_VERSION) return no('newer');
  if (v !== DUEL_VERSION || bytes.length < HEAD) return no('damaged');
  const len = new DataView(buf).getUint32(MAGIC.length + 1, true);
  if (HEAD + len > bytes.length) return no('damaged');
  let raw: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(HEAD, HEAD + len)));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return no('damaged');
    raw = parsed as Record<string, unknown>;
  } catch {
    return no('damaged');
  }
  const { trackId, chassisId, totalTime, lapTimes } = raw;
  if (typeof trackId !== 'string' || typeof chassisId !== 'string' || !num(totalTime) || !Array.isArray(lapTimes) || !lapTimes.every(num)) return no('damaged');
  const ghost = decodeGhost(buf.slice(HEAD + len));
  if (!ghost) return no('damaged');
  // The box is at most 5 km a side and sits within 5 km of the origin (the tracks span ±1.7 km): a far `min` would
  // play back as positions past float32's range (DP.1, found by the fuzz test).
  if (!ghost.size.every((s, a) => s >= 0 && s <= MAX_BOX && Math.abs(ghost.min[a]) <= MAX_BOX && Math.abs(ghost.min[a] + s) <= MAX_BOX)) return no('damaged');
  if (!Object.prototype.hasOwnProperty.call(TRACK_DEFS, trackId) || !Object.prototype.hasOwnProperty.call(TRACK_DEFS, ghost.trackId)) return no('unknownTrack');
  if (!CHASSIS.some((c) => c.id === chassisId) || !CHASSIS.some((c) => c.id === ghost.chassisId)) return no('unknownChassis');
  const laps = lapTimes as number[];
  if (ghost.trackId !== trackId || ghost.chassisId !== chassisId || Math.abs(ghost.totalTime - totalTime) > 1e-6) return no('mismatch');
  if (ghost.lapTimes.length !== laps.length || ghost.lapTimes.some((t, i) => Math.abs(t - laps[i]) > 1e-6)) return no('mismatch');
  if (laps.length !== DUEL_LAPS || laps.some((t) => !(t > 0))) return no('badTimes');
  if (Math.abs(laps.reduce((a, b) => a + b, 0) - totalTime) > LAP_SUM_TOLERANCE) return no('badTimes');
  if (totalTime < DUEL_MIN_TIME || totalTime > DUEL_MAX_TIME) return no('badTimes');
  if (ghost.count < 2 || Math.abs((ghost.count - 1) / GHOST_HZ - totalTime) > COVER_TOLERANCE) return no('badTimes');
  const app = typeof raw.app === 'string' ? raw.app.replace(/[^0-9.]/g, '').slice(0, 16) || '?' : '?';
  const card: DuelCard = { pilot: pilot(raw.pilot), badge: badge(raw.badge), chassisId, livery: cleanLivery(raw.livery), trackId, totalTime, lapTimes: [...laps], app };
  return { ok: true, duel: { card, ghost } };
}

/** `neon-bay-VEGA-1m23s45.mzduel`. */
export function duelFileName(card: DuelCard): string {
  const t = Math.max(0, card.totalTime);
  const m = Math.floor(t / 60);
  const cs = Math.floor(Math.round((t - m * 60) * 1000) / 10);
  const s = Math.floor(cs / 100);
  const name = card.pilot.replace(/[^A-Z0-9]/g, '') || 'PILOT';
  return `${card.trackId}-${name}-${m}m${String(s).padStart(2, '0')}s${String(cs % 100).padStart(2, '0')}${DUEL_EXT}`;
}
