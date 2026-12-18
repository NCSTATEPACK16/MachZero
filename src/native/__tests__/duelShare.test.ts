import { describe, expect, it } from 'vitest';
import { DUEL_MAX_BYTES, type DuelCard } from '../../game/ghost/duel';
import { duelShareText, isDuelUrl, readPickedFile } from '../duelShare';

const card: DuelCard = { pilot: 'VEGA', badge: 1, chassisId: 'titan', livery: { primary: 0, secondary: 0, glow: 0 }, trackId: 'neon-bay', totalTime: 83.456, lapTimes: [27.8, 27.8, 27.856], app: '1.2.0' };

describe('sending and receiving duels (IMPLEMENTATION §GD.6–7)', () => {
  it('the message names the time and the world', () => {
    expect(duelShareText(card, 'NEON BAY')).toBe('Beat my 1:23.456 on NEON BAY in MachZero');
  });

  it('only .mzduel URLs are taken as duel files (any case, encoded names too)', () => {
    expect(isDuelUrl('file:///private/var/mobile/Containers/Data/Application/X/Documents/Inbox/neon-bay-VEGA-1m23s45.mzduel')).toBe(true);
    expect(isDuelUrl('file:///Inbox/My%20Duel.MZDUEL')).toBe(true);
    expect(isDuelUrl('file:///Inbox/photo.jpg')).toBe(false);
    expect(isDuelUrl('machzero://duel')).toBe(false);
    expect(isDuelUrl('not a url')).toBe(false);
  });

  it('a picked file over the size cap is refused unread', async () => {
    expect(await readPickedFile(new Blob([new Uint8Array(DUEL_MAX_BYTES + 1)]))).toBe('tooBig');
    const small = await readPickedFile(new Blob([new Uint8Array([1, 2, 3])]));
    expect(small).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(small as ArrayBuffer))).toEqual([1, 2, 3]);
  });
});
