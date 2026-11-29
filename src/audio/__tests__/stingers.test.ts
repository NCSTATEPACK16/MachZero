/**
 * pickStinger (every case of §M6.3) and the stinger queue (§M6.2): at most two per results screen, champion first,
 * one more from unlock > trophy > medal, 0.2 s apart, and the results theme held until the queue first drains.
 */
import { describe, expect, it } from 'vitest';
import { pickStinger, STINGER_GAP, STINGER_WAIT, ARM_HOLD, StingerQueue } from '../stingers';
import type { StingerId } from '../songs/format';

type Open = Parameters<typeof pickStinger>[0];
const race = (position: number | null, mode: Open['mode'] = 'tour'): Open => ({ mode, position, medal: null, previousMedal: null, best: false });
const trial = (medal: Open['medal'], previousMedal: Open['previousMedal'], best: boolean): Open => ({ mode: 'trial', position: 1, medal, previousMedal, best });

describe('pickStinger (§M6.3)', () => {
  it('a race: 1st → win; 2nd and 3rd → podium; 4th or lower → finish', () => {
    expect(pickStinger(race(1))).toBe('win');
    expect(pickStinger(race(2))).toBe('podium');
    expect(pickStinger(race(3, 'cup'))).toBe('podium');
    expect(pickStinger(race(4))).toBe('finish');
    expect(pickStinger(race(8, 'cup'))).toBe('finish');
  });

  it('a race not finished (retired, KO) → finish', () => {
    expect(pickStinger(race(null))).toBe('finish');
  });

  it('a trial: a medal better than the one held → that medal', () => {
    expect(pickStinger(trial('gold', null, true))).toBe('medal-gold');
    expect(pickStinger(trial('silver', 'bronze', true))).toBe('medal-silver');
    expect(pickStinger(trial('bronze', null, true))).toBe('medal-bronze');
  });

  it('a trial: a new best with no better medal → record', () => {
    expect(pickStinger(trial('silver', 'silver', true))).toBe('record');
    expect(pickStinger(trial('bronze', 'gold', true))).toBe('record');
    expect(pickStinger(trial(null, null, true))).toBe('record');
  });

  it('a trial: no new best and no better medal → finish (warm, never sad)', () => {
    expect(pickStinger(trial(null, null, false))).toBe('finish');
    expect(pickStinger(trial('gold', 'gold', false))).toBe('finish');
  });

  it('the position never matters in a trial', () => {
    expect(pickStinger({ ...trial(null, null, false), position: 1 })).toBe('finish');
  });
});

/** Run the queue as the player would: start what is due, each stinger lasting `len` s. */
function drive(q: StingerQueue, from: number, to: number, len: (id: StingerId) => number = () => 1): Array<[number, StingerId]> {
  const out: Array<[number, StingerId]> = [];
  for (let t = from; t <= to + 1e-9; t = Math.round((t + 0.05) * 1000) / 1000) {
    const id = q.due(t);
    if (id) {
      q.started(id, len(id), t);
      out.push([t, id]);
    }
  }
  return out;
}

describe('StingerQueue (§M6.2)', () => {
  it('plays the opening stinger at once and holds the results theme until it ends', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    expect(q.holdingTheme(0)).toBe(true);
    expect(drive(q, 0, 5, () => 3)).toEqual([[0, 'win']]);
    expect(q.holdingTheme(2.9)).toBe(true);
    expect(q.holdingTheme(3.01)).toBe(false);
  });

  it('a win with an unlock and a trophy → win, then unlock (unlock outranks trophy), 0.2 s after', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    q.started(q.due(0)!, 3, 0);
    q.add('trophy', 1);
    q.add('unlock', 1);
    expect(drive(q, 1, 6, () => 1.5)).toEqual([[3.2, 'unlock']]);
    expect(q.holdingTheme(4)).toBe(true);
    expect(q.holdingTheme(4.75)).toBe(false);
  });

  it('a lower extra never replaces a higher one, and an extra that started is final', () => {
    const q = new StingerQueue();
    q.open('podium', 0);
    q.add('unlock', 0);
    q.add('trophy', 0);
    q.add('medal-gold', 0);
    expect(drive(q, 0, 8, () => 1)).toEqual([
      [0, 'podium'],
      [1.2, 'unlock'],
    ]);
    q.add('trophy', 9);
    expect(q.due(9)).toBeNull();
  });

  it('at most two stingers per results screen', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    q.add('trophy', 0);
    expect(drive(q, 0, 10, () => 1).map(([, id]) => id)).toEqual(['win', 'trophy']);
    q.add('unlock', 10);
    expect(q.due(10.5)).toBeNull();
  });

  it('a champion goes first and pushes out the position stinger that has not started', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    q.add('champion', 0);
    expect(drive(q, 0, 10, () => 4)).toEqual([[0, 'champion']]);
  });

  it('a champion after the position stinger started plays next, ahead of a queued extra', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    q.started(q.due(0)!, 3, 0);
    q.add('trophy', 0.5);
    q.add('champion', 1);
    expect(drive(q, 0.5, 12, (id) => (id === 'champion' ? 4 : 1.2))).toEqual([[3.2, 'champion']]);
  });

  it('a champion on the cup standings (the queue drained long ago) plays at once, over the results theme', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    q.started(q.due(0)!, 3, 0);
    expect(q.holdingTheme(10)).toBe(false);
    q.add('champion', 10);
    expect(q.due(10)).toBe('champion');
    q.started('champion', 4, 10);
    // The results theme already plays: it is ducked, never stopped again.
    expect(q.holdingTheme(11)).toBe(false);
    expect(q.playing(11)).toBe(true);
  });

  it('a trial with a gold medal → medal-gold once (results:medal repeats the opening pick)', () => {
    const q = new StingerQueue();
    q.open('medal-gold', 0);
    q.add('medal-gold', 0.5);
    expect(drive(q, 0, 5, () => 1.2)).toEqual([[0, 'medal-gold']]);
  });

  it('a trial with a new best and no new medal → record', () => {
    const q = new StingerQueue();
    q.open(pickStinger(trial('silver', 'silver', true)), 0);
    expect(drive(q, 0, 3, () => 1.2)).toEqual([[0, 'record']]);
  });

  it('a trophy plays once per results screen', () => {
    const q = new StingerQueue();
    q.open('finish', 0);
    q.add('trophy', 0);
    q.add('trophy', 0);
    expect(drive(q, 0, 8, () => 1).map(([, id]) => id)).toEqual(['finish', 'trophy']);
  });

  it('an extra after the theme started plays over it (ducking it), without holding it again', () => {
    const q = new StingerQueue();
    q.open('podium', 0);
    q.started(q.due(0)!, 2.5, 0);
    expect(q.holdingTheme(4)).toBe(false);
    q.add('unlock', 5);
    expect(q.due(5)).toBe('unlock');
    expect(q.holdingTheme(5)).toBe(false);
  });

  it('a stinger that is not rendered in time is skipped', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    q.add('unlock', 0);
    expect(q.due(0)).toBe('win');
    expect(q.due(STINGER_WAIT - 0.01)).toBe('win');
    // Still not started: dropped; the next one is due at once.
    expect(q.due(STINGER_WAIT + 0.01)).toBe('unlock');
    q.started('unlock', 1.5, STINGER_WAIT + 0.01);
    expect(q.holdingTheme(STINGER_WAIT + 1.6)).toBe(false);
  });

  it('a new results screen starts afresh', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    q.add('unlock', 0);
    q.open('finish', 1);
    expect(drive(q, 1, 6, () => 2)).toEqual([[1, 'finish']]);
  });

  it('close drops what is queued and lets the theme go', () => {
    const q = new StingerQueue();
    q.open('win', 0);
    q.close();
    expect(q.due(0)).toBeNull();
    expect(q.holdingTheme(0)).toBe(false);
  });

  it('armed at the finish, it holds the theme until results:open, or ARM_HOLD at most', () => {
    const q = new StingerQueue();
    q.arm(0);
    expect(q.holdingTheme(1)).toBe(true);
    expect(q.holdingTheme(ARM_HOLD + 0.01)).toBe(false);
    q.arm(10);
    q.open('podium', 11);
    expect(q.holdingTheme(11)).toBe(true);
  });

  it('STINGER_GAP is 0.2 s', () => expect(STINGER_GAP).toBe(0.2));
});
