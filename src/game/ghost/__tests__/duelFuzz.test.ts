import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BADGE_COUNT, PROFILE_NAME_MAX } from '../../../save/schema';
import { GhostPlayer } from '../GhostPlayer';
import { GHOST_HZ, type GhostData } from '../ghostCodec';
import { DUEL_MAX_BYTES, decodeDuel, duelCard, encodeDuel, type DuelResult } from '../duel';

/**
 * The duel file comes from outside (IMPLEMENTATION §DP.1, GD_REVIEW second look): thousands of seeded mutations of a
 * good file. `decodeDuel` never throws, and a file it accepts still keeps every rule and plays back finite poses.
 */

/** mulberry32: the same mutations on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ghost(total = 60): GhostData {
  const n = Math.floor(total * GHOST_HZ) + 1;
  const pos = new Int16Array(3 * n).map((_, i) => ((i * 37) % 2000) - 1000);
  const quat = new Int16Array(3 * n).map((_, i) => (i % 3) * 1000);
  return { version: 1, trackId: 'neon-bay', chassisId: 'titan', totalTime: total, lapTimes: [20, 20, 20], count: n, min: [-600, 0, -700], size: [1200, 80, 1300], pos, quat, largest: new Uint8Array(n).fill(3) };
}

const G = ghost();
const GOOD = new Uint8Array(encodeDuel(duelCard({ name: 'VEGA', badge: 4 }, { primary: 0xd81b2a, secondary: 0x1a1a1a, glow: 0xff3344 }, G), G));
const HEAD = 11;
const cardLen = new DataView(GOOD.buffer).getUint32(7, true);

/** Rebuild a file from a card object and a ghost section. */
function build(card: unknown, ghostBytes: Uint8Array): ArrayBuffer {
  const json = new TextEncoder().encode(JSON.stringify(card));
  const out = new Uint8Array(HEAD + json.length + ghostBytes.length);
  out.set(GOOD.subarray(0, 7));
  new DataView(out.buffer).setUint32(7, json.length, true);
  out.set(json, HEAD);
  out.set(ghostBytes, HEAD + json.length);
  return out.buffer;
}

const ghostPart = (): Uint8Array => GOOD.slice(HEAD + cardLen);
const goodCard = (): Record<string, unknown> => JSON.parse(new TextDecoder().decode(GOOD.subarray(HEAD, HEAD + cardLen))) as Record<string, unknown>;

/** The ghost section's own JSON header, edited (the samples kept). */
function editGhostHeader(edit: (h: Record<string, unknown>) => void): Uint8Array {
  const g = ghostPart();
  const len = new DataView(g.buffer).getUint32(0, true);
  const h = JSON.parse(new TextDecoder().decode(g.subarray(4, 4 + len))) as Record<string, unknown>;
  edit(h);
  const json = new TextEncoder().encode(JSON.stringify(h));
  const out = new Uint8Array(4 + json.length + g.length - 4 - len);
  new DataView(out.buffer).setUint32(0, json.length, true);
  out.set(json, 4);
  out.set(g.subarray(4 + len), 4 + json.length);
  return out;
}

const WILD: unknown[] = [0, -1, 1e-9, 1e9, 1e308, -1e308, 0.5, 3, 12, 1200.5, '', 'x', '9', 'neon-bay', 'titan', null, true, [], [1, 2, 3], {}, { a: 1 }, 'Ω'.repeat(40), [20, 20, 20], [1e308, 1e308, 1e308], [-1e300, 0, 0]];
const CARD_KEYS = ['pilot', 'badge', 'chassisId', 'livery', 'trackId', 'totalTime', 'lapTimes', 'app'];
const GHOST_KEYS = ['version', 'trackId', 'chassisId', 'totalTime', 'lapTimes', 'count', 'min', 'size'];

function mutate(r: () => number): ArrayBuffer {
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  switch (Math.floor(r() * 6)) {
    case 0: {
      // Flip a few bytes anywhere.
      const b = GOOD.slice();
      for (let k = 1 + Math.floor(r() * 8); k > 0; k--) b[Math.floor(r() * b.length)] ^= 1 + Math.floor(r() * 255);
      return b.buffer;
    }
    case 1: {
      // Flip a few bytes in the card or the ghost header (the JSON parts).
      const b = GOOD.slice();
      const end = HEAD + cardLen + 4 + new DataView(GOOD.buffer).getUint32(HEAD + cardLen, true);
      for (let k = 1 + Math.floor(r() * 4); k > 0; k--) b[7 + Math.floor(r() * (end - 7))] ^= 1 + Math.floor(r() * 255);
      return b.buffer;
    }
    case 2:
      // Truncated, or with bytes after the end.
      return r() < 0.5 ? GOOD.slice(0, Math.floor(r() * GOOD.length)).buffer : new Uint8Array([...GOOD, ...new Uint8Array(1 + Math.floor(r() * 64)).map(() => Math.floor(r() * 256))]).buffer;
    case 3: {
      // A wrong card length.
      const b = GOOD.slice();
      new DataView(b.buffer).setUint32(7, Math.floor(r() * 0xffffffff), true);
      return b.buffer;
    }
    case 4: {
      // A card field set to something wild.
      const c = goodCard();
      for (let k = 1 + Math.floor(r() * 3); k > 0; k--) c[pick(CARD_KEYS)] = pick(WILD);
      return build(c, ghostPart());
    }
    default:
      // A ghost header field set to something wild (the card kept).
      return build(
        goodCard(),
        editGhostHeader((h) => {
          for (let k = 1 + Math.floor(r() * 2); k > 0; k--) h[pick(GHOST_KEYS)] = pick(WILD);
        }),
      );
  }
}

/** Every rule an accepted duel keeps, and a playback that stays finite and near the track. */
function checkAccepted(res: DuelResult, size: number): void {
  if (!res.ok) return;
  const { card, ghost: g } = res.duel;
  expect(size).toBeLessThanOrEqual(DUEL_MAX_BYTES);
  expect(card.lapTimes).toHaveLength(3);
  expect(card.lapTimes.every((t) => t > 0)).toBe(true);
  expect(Math.abs(card.lapTimes.reduce((a, b) => a + b, 0) - card.totalTime)).toBeLessThanOrEqual(0.05);
  expect(card.totalTime).toBeGreaterThanOrEqual(20);
  expect(card.totalTime).toBeLessThanOrEqual(1200);
  expect(g.trackId).toBe(card.trackId);
  expect(g.chassisId).toBe(card.chassisId);
  expect(Math.abs((g.count - 1) / GHOST_HZ - card.totalTime)).toBeLessThanOrEqual(1);
  expect(g.pos).toHaveLength(3 * g.count);
  expect(g.quat).toHaveLength(3 * g.count);
  expect(g.largest).toHaveLength(g.count);
  expect(card.pilot.length).toBeGreaterThan(0);
  expect(card.pilot.length).toBeLessThanOrEqual(PROFILE_NAME_MAX);
  expect(Number.isInteger(card.badge) && card.badge >= 0 && card.badge < BADGE_COUNT).toBe(true);
  for (const c of [card.livery.primary, card.livery.secondary, card.livery.glow]) expect(Number.isInteger(c) && c >= 0 && c <= 0xffffff).toBe(true);
  const player = new GhostPlayer(g);
  const p = new Vector3();
  const q = new Quaternion();
  for (let t = 0; t <= player.duration; t += player.duration / 7) {
    expect(player.pose(t, p, q)).toBe(true);
    for (const v of [p.x, p.y, p.z, q.x, q.y, q.z, q.w]) expect(Number.isFinite(v)).toBe(true);
    expect(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z))).toBeLessThanOrEqual(20_000);
  }
}

describe('decodeDuel under fuzzing (IMPLEMENTATION §DP.1)', () => {
  it('the good file is accepted (the fuzz starts from a valid duel)', () => {
    expect(decodeDuel(GOOD.slice().buffer).ok).toBe(true);
  });

  it('never throws on 4000 seeded mutations, and every accepted file keeps the rules', () => {
    const r = rng(0x6d7a);
    let accepted = 0;
    for (let i = 0; i < 4000; i++) {
      const buf = mutate(r);
      let res: DuelResult | undefined;
      expect(() => (res = decodeDuel(buf)), `mutation ${i}`).not.toThrow();
      checkAccepted(res!, buf.byteLength);
      if (res!.ok) accepted++;
    }
    // Some mutations are harmless (a flipped sample byte, a wild pilot name): the accepted path is exercised.
    expect(accepted).toBeGreaterThan(50);
  });

  it('a `__proto__` key in the card is plain data: no prototype is touched, and the card is still checked', () => {
    const json = JSON.stringify(goodCard()).replace(/^\{/, '{"__proto__":{"polluted":1,"pilot":"EVIL"},');
    const bytes = new TextEncoder().encode(json);
    const g = ghostPart();
    const out = new Uint8Array(HEAD + bytes.length + g.length);
    out.set(GOOD.subarray(0, 7));
    new DataView(out.buffer).setUint32(7, bytes.length, true);
    out.set(bytes, HEAD);
    out.set(g, HEAD + bytes.length);
    const res = decodeDuel(out.buffer);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.duel.card.pilot).toBe('VEGA');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('refuses a ghost whose box sits far from the track (a huge `min`)', () => {
    for (const min of [[1e308, 0, 0], [-1e300, 0, 0], [0, 1e7, 0]]) {
      const res = decodeDuel(build(goodCard(), editGhostHeader((h) => (h.min = min))));
      expect(res.ok ? 'ok' : res.reason).toBe('damaged');
    }
  });
});
