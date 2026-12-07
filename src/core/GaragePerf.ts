/**
 * Frame times in the garage (IMPLEMENTATION §G decision 17). The race's FrameStats only records racing frames, so the
 * garage had no reading; this records the garage's frames in a window of its own (a minute, so a 20 s visit's
 * percentiles cover the whole visit) and hands back the visit's summary when the player leaves, for the perf panel's
 * "last garage" line. The first half second of a visit (the screen and the ship being built) is skipped.
 * Allocation-free per frame, except the summary at the end of a visit.
 */
import { FrameStats, type FrameSample, type FrameSummary } from './FrameStats';

/** Frames in the first this-many ms of a visit are not counted. */
export const GARAGE_SETTLE_MS = 500;

export interface GarageVisit {
  summary: FrameSummary;
  /** The garage frame's draw calls and triangles (the last counted frame). */
  calls: number;
  triangles: number;
}

export class GaragePerf {
  readonly stats = new FrameStats(3600);
  /** The last finished visit (kept for the perf panel). */
  last: GarageVisit | null = null;
  private inside = false;
  private settle = 0;
  private calls = 0;
  private triangles = 0;

  /** In the garage now, with frames being counted. */
  get live(): boolean {
    return this.inside && this.stats.size > 0;
  }

  /** Call once per frame. Returns the visit's summary on the first frame after leaving the garage, else null. */
  frame(inGarage: boolean, sample: FrameSample, calls: number, triangles: number): GarageVisit | null {
    if (inGarage) {
      if (!this.inside) {
        this.inside = true;
        this.settle = 0;
        this.stats.clear();
      }
      if (this.settle < GARAGE_SETTLE_MS) {
        this.settle += sample.frameMs;
        return null;
      }
      this.stats.push(sample);
      this.calls = calls;
      this.triangles = triangles;
      return null;
    }
    if (!this.inside) return null;
    this.inside = false;
    if (this.stats.size === 0) return null;
    this.last = { summary: this.stats.summary(), calls: this.calls, triangles: this.triangles };
    return this.last;
  }
}
