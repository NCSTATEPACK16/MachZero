import { describe, expect, it } from 'vitest';
import { GHOST_HZ, encodeGhost, type GhostData } from '../ghostCodec';
import { DUEL_MAX_BYTES, DUEL_VERSION, REFUSAL_TEXT, decodeDuel, duelCard, duelFileName, encodeDuel, type DuelCard } from '../duel';

/** A plausible ghost: `total` seconds at 20 Hz on `trackId`, three equal laps. */
function ghost(total = 90, trackId = 'neon-bay', chassisId = 'titan'): GhostData {
  const n = Math.floor(total * GHOST_HZ) + 1;
  const pos = new Int16Array(3 * n).map((_, i) => ((i * 37) % 2000) - 1000);
  const quat = new Int16Array(3 * n).map((_, i) => (i % 3) * 1000);
  return { version: 1, trackId, chassisId, totalTime: total, lapTimes: [total / 3, total / 3, total / 3], count: n, min: [-600, 0, -700], size: [1200, 80, 1300], pos, quat, largest: new Uint8Array(n).fill(3) };
}

const card = (g: GhostData, over: Partial<DuelCard> = {}): DuelCard => ({ ...duelCard({ name: 'VEGA', badge: 4 }, { primary: 0xd81b2a, secondary: 0x1a1a1a, glow: 0xff3344 }, g), ...over });

/** Rewrite the card JSON of an encoded duel (the ghost bytes kept). */
function withCard(buf: ArrayBuffer, edit: (c: Record<string, unknown>) => void): ArrayBuffer {
  const v = new DataView(buf);
  const len = v.getUint32(7, true);
  const c = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 11, len))) as Record<string, unknown>;
  edit(c);
  const json = new TextEncoder().encode(JSON.stringify(c));
  const rest = new Uint8Array(buf, 11 + len);
  const out = new Uint8Array(11 + json.length + rest.length);
  out.set(new Uint8Array(buf, 0, 7));
  new DataView(out.buffer).setUint32(7, json.length, true);
  out.set(json, 11);
  out.set(rest, 11 + json.length);
  return out.buffer;
}

const refusal = (buf: ArrayBuffer) => {
  const r = decodeDuel(buf);
  return r.ok ? 'ok' : r.reason;
};

describe('the duel file (IMPLEMENTATION §GD.1–2)', () => {
  it('round-trips the card and the ghost', () => {
    const g = ghost(92.5);
    const buf = encodeDuel(card(g), g);
    const r = decodeDuel(buf);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duel.card).toEqual(card(g));
    expect(r.duel.ghost.count).toBe(g.count);
    expect(Array.from(r.duel.ghost.pos)).toEqual(Array.from(g.pos));
    expect(Array.from(r.duel.ghost.largest)).toEqual(Array.from(g.largest));
    expect(new TextDecoder().decode(new Uint8Array(buf, 0, 6))).toBe('MZDUEL');
    expect(new Uint8Array(buf)[6]).toBe(DUEL_VERSION);
  });

  it('is about the size of the ghost (21–31 KB for an 81–116 s run)', () => {
    for (const t of [81, 116]) {
      const g = ghost(t);
      const size = encodeDuel(card(g), g).byteLength;
      expect(size - encodeGhost(g).byteLength).toBeLessThan(400);
      expect(size).toBeGreaterThan(21_000);
      expect(size).toBeLessThan(31_000);
    }
  });

  it('the card cleans the pilot name and keeps colours to 24 bits', () => {
    const g = ghost();
    const c = duelCard({ name: 'ace<script>', badge: 99 }, { primary: -5, secondary: 0x1ffffff, glow: 1.5 }, g);
    expect(c.pilot).toBe('ACESCRIPT');
    expect(c.badge).toBe(11);
    expect(c.livery).toEqual({ primary: 0, secondary: 0xffffff, glow: 1 });
    expect(c.trackId).toBe('neon-bay');
    expect(c.chassisId).toBe('titan');
    expect(c.app).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it('a decoded card is cleaned again (a hand-edited name or colour)', () => {
    const g = ghost();
    const buf = withCard(encodeDuel(card(g), g), (c) => {
      c.pilot = '  <b>zed</b>  ';
      c.livery = { primary: 'red', secondary: 0x2000000, glow: -1 };
      c.badge = -4;
    });
    const r = decodeDuel(buf);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.duel.card.pilot).toBe('BZEDB');
    expect(r.duel.card.livery).toEqual({ primary: 0, secondary: 0xffffff, glow: 0 });
    expect(r.duel.card.badge).toBe(0);
    const blank = decodeDuel(withCard(encodeDuel(card(g), g), (c) => (c.pilot = '<<>>')));
    expect(blank.ok && blank.duel.card.pilot).toBe('PILOT');
  });

  it('refuses what is not a duel, is truncated or is damaged', () => {
    const g = ghost();
    const buf = encodeDuel(card(g), g);
    expect(refusal(new ArrayBuffer(0))).toBe('notDuel');
    expect(refusal(new TextEncoder().encode('hello there, not a duel').buffer)).toBe('notDuel');
    expect(refusal(encodeGhost(g))).toBe('notDuel');
    expect(refusal(buf.slice(0, 9))).toBe('damaged');
    expect(refusal(buf.slice(0, buf.byteLength - 1))).toBe('damaged');
    const badJson = buf.slice(0);
    new Uint8Array(badJson)[11] = 0x7b + 1;
    expect(refusal(badJson)).toBe('damaged');
    const huge = buf.slice(0);
    new DataView(huge).setUint32(7, 0xffffffff, true);
    expect(refusal(huge)).toBe('damaged');
    expect(refusal(withCard(buf, (c) => delete c.lapTimes))).toBe('damaged');
    expect(refusal(withCard(buf, (c) => (c.totalTime = 'fast')))).toBe('damaged');
  });

  it('refuses a newer version and a file over the size cap', () => {
    const g = ghost();
    const newer = encodeDuel(card(g), g);
    new Uint8Array(newer)[6] = DUEL_VERSION + 1;
    expect(refusal(newer)).toBe('newer');
    const big = new Uint8Array(DUEL_MAX_BYTES + 1);
    big.set(new Uint8Array(encodeDuel(card(g), g)));
    expect(refusal(big.buffer)).toBe('tooBig');
  });

  it('refuses an unknown track or chassis', () => {
    const g = ghost(90, 'moon-base');
    expect(refusal(encodeDuel(card(g), g))).toBe('unknownTrack');
    const h = ghost(90, 'neon-bay', 'zeppelin');
    expect(refusal(encodeDuel(card(h), h))).toBe('unknownChassis');
  });

  it('refuses a card that disagrees with its ghost', () => {
    const g = ghost(90);
    expect(refusal(encodeDuel(card(g, { trackId: 'jade-ruins' }), g))).toBe('mismatch');
    expect(refusal(encodeDuel(card(g, { chassisId: 'comet' }), g))).toBe('mismatch');
    expect(refusal(encodeDuel(card(g, { totalTime: 80 }), g))).toBe('mismatch');
    expect(refusal(encodeDuel(card(g, { lapTimes: [30, 30, 31] }), g))).toBe('mismatch');
  });

  it('refuses times that do not add up', () => {
    const laps = (lapTimes: number[], total = lapTimes.reduce((a, b) => a + b, 0)) => {
      const g = { ...ghost(total), lapTimes };
      return refusal(encodeDuel(card(g), g));
    };
    expect(laps([30, 30, 30])).toBe('ok');
    expect(laps([45, 45])).toBe('badTimes');
    expect(laps([30, 30, 30, 30])).toBe('badTimes');
    expect(laps([30, 30, 30], 90.2)).toBe('badTimes');
    expect(laps([30, -5, 65])).toBe('badTimes');
    expect(laps([5, 5, 5])).toBe('badTimes');
    expect(laps([500, 500, 500])).toBe('badTimes');
    // The samples must cover the total within a second.
    const short = { ...ghost(90), totalTime: 92, lapTimes: [92 / 3, 92 / 3, 92 / 3] };
    expect(refusal(encodeDuel(card(short), short))).toBe('badTimes');
    const near = { ...ghost(90), totalTime: 90.9, lapTimes: [30.3, 30.3, 30.3] };
    expect(refusal(encodeDuel(card(near), near))).toBe('ok');
  });

  it('refuses a ghost box over 5 km', () => {
    const g = { ...ghost(), size: [6000, 80, 1300] as [number, number, number] };
    expect(refusal(encodeDuel(card(g), g))).toBe('damaged');
  });

  it('every refusal has a sentence for the player', () => {
    for (const k of ['notDuel', 'newer', 'tooBig', 'damaged', 'unknownTrack', 'unknownChassis', 'mismatch', 'badTimes'] as const) expect(REFUSAL_TEXT[k]).toMatch(/\.$/);
  });

  it('names the file after the track, the pilot and the time', () => {
    const g = ghost(83.456);
    expect(duelFileName(card(g))).toBe('neon-bay-VEGA-1m23s45.mzduel');
    expect(duelFileName(card(g, { pilot: "D'ART ?!" }))).toBe('neon-bay-DART-1m23s45.mzduel');
  });
});
