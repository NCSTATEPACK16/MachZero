/**
 * The results stingers (IMPLEMENTATION §M6.2, §M6.3). Pure: `pickStinger` chooses the stinger a results screen
 * opens with; `StingerQueue` orders the ones that follow, on the audio clock.
 *
 * The queue's rules:
 * - At most two stingers per results screen: the one `results:open` picks, and one more from unlock > trophy >
 *   medal (a higher one still waiting replaces a lower one; one that started is final; a repeat is ignored, such as
 *   the trial's `results:medal`, which names the medal the screen opened with).
 * - A champion always plays, first: it pushes out the position stinger if that has not started yet, and goes ahead
 *   of a waiting extra (which then no longer fits).
 * - Each one starts STINGER_GAP after the one before ends. One that is not rendered STINGER_WAIT after it was due is
 *   skipped.
 * - The results theme waits until the queue first drains (`holdingTheme`). An extra arriving after that (the
 *   tally ends late, or the champion on the cup standings) plays over the theme, which the stinger duck lowers.
 * - `arm` (the player finished) holds the theme until `results:open` arrives, so the theme never starts in the
 *   frames before the screen opens; at most ARM_HOLD.
 */
import type { MenuEvents } from '../core/events';
import type { StingerId } from './songs/format';

export type ResultsOpen = MenuEvents['results:open'];

const MEDALS = ['bronze', 'silver', 'gold'] as const;
const rank = (m: ResultsOpen['medal']): number => (m ? MEDALS.indexOf(m) : -1);

/** §M6.3: the stinger a results screen opens with. */
export function pickStinger(r: ResultsOpen): StingerId {
  if (r.mode === 'trial') {
    if (r.medal && rank(r.medal) > rank(r.previousMedal)) return `medal-${r.medal}`;
    return r.best ? 'record' : 'finish';
  }
  if (r.position === 1) return 'win';
  if (r.position === 2 || r.position === 3) return 'podium';
  return 'finish';
}

/** The pause between two stingers (s). */
export const STINGER_GAP = 0.2;
/** How long a due stinger may wait for its render before it is skipped (s). */
export const STINGER_WAIT = 1.5;
/** How long the finish holds the results theme without a `results:open` (s): the results delay and a margin. */
export const ARM_HOLD = 6;
export const MAX_STINGERS = 2;

/** The extras, best first. */
const EXTRA_RANK: readonly string[] = ['unlock', 'trophy', 'medal-gold', 'medal-silver', 'medal-bronze'];
const isPosition = (id: StingerId): boolean => !EXTRA_RANK.includes(id) && id !== 'champion';

export class StingerQueue {
  private pending: StingerId[] = [];
  /** Started on this screen, in order. */
  private played: StingerId[] = [];
  /** When the one playing (or the last one) ends. */
  private endsAt = -Infinity;
  /** When the head of the queue became due (for STINGER_WAIT). */
  private dueSince: number | null = null;
  /** The theme waits until the queue first drains on this screen. */
  private drained = true;
  private armedAt: number | null = null;

  /** The player finished: hold the theme until the results open. */
  arm(now: number): void {
    this.armedAt = now;
  }

  /** A results screen opens with `first`. */
  open(first: StingerId, now: number): void {
    this.pending = [first];
    this.played = [];
    this.endsAt = -Infinity;
    this.dueSince = null;
    this.drained = false;
    this.armedAt = null;
    void now;
  }

  /** An unlock, trophy, medal or champion on the screen that is open. */
  add(id: StingerId, now: number): void {
    void now;
    if (this.played.includes(id) || this.pending.includes(id)) return;
    if (id === 'champion') {
      this.pending = this.pending.filter((p) => !isPosition(p));
      this.pending.unshift('champion');
      this.dueSince = null;
    } else {
      const extra = this.pending.find((p) => EXTRA_RANK.includes(p));
      if (extra) {
        if (EXTRA_RANK.indexOf(id) >= EXTRA_RANK.indexOf(extra)) return;
        this.pending = this.pending.map((p) => (p === extra ? id : p));
        return;
      }
      if (this.played.some((p) => EXTRA_RANK.includes(p))) return;
      this.pending.push(id);
    }
    this.fit();
  }

  /** Keep the total at MAX_STINGERS: the champion stays; the waiting extras go first. */
  private fit(): void {
    while (this.played.length + this.pending.length > MAX_STINGERS) {
      let i = this.pending.length - 1;
      while (i >= 0 && this.pending[i] === 'champion') i--;
      if (i < 0) break;
      this.pending.splice(i, 1);
    }
  }

  /** The stinger to start now, or null. The caller calls `started` once it plays. */
  due(now: number): StingerId | null {
    while (this.pending.length) {
      if (now < this.endsAt + (this.played.length ? STINGER_GAP : 0) - 1e-9) return null;
      if (this.dueSince === null) this.dueSince = now;
      if (now - this.dueSince <= STINGER_WAIT) return this.pending[0];
      // Not rendered in time: skip it.
      this.pending.shift();
      this.dueSince = now;
    }
    this.dueSince = null;
    return null;
  }

  started(id: StingerId, seconds: number, now: number): void {
    const i = this.pending.indexOf(id);
    if (i >= 0) this.pending.splice(i, 1);
    this.played.push(id);
    this.endsAt = now + seconds;
    this.dueSince = null;
  }

  /** A stinger is sounding. */
  playing(now: number): boolean {
    return now < this.endsAt;
  }

  /** The results theme must wait. */
  holdingTheme(now: number): boolean {
    if (this.armedAt !== null) {
      if (now - this.armedAt <= ARM_HOLD) return true;
      this.armedAt = null;
    }
    if (this.drained) return false;
    if (this.pending.length || this.playing(now)) return true;
    this.drained = true;
    return false;
  }

  /** The results screen went away (RACE AGAIN, the menus): drop what waits. */
  close(): void {
    this.pending = [];
    this.dueSince = null;
    this.drained = true;
    this.armedAt = null;
  }
}
