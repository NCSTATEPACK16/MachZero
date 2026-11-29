/**
 * Fewer AudioParam calls per frame (§M6.5's audio line): a continuous voice's parameters are set every audio update,
 * and most updates repeat the last target (a hum, a scrape or a boost at 0, a steady telegraph). `target` sends a
 * `setTargetAtTime` only when the target moved by more than 0.3% (or to or from 0). Every target for a param must go
 * through the same sender, so its record is the param's real target.
 */
export class ParamSender {
  private readonly last = new Map<AudioParam, number>();

  target(p: AudioParam, v: number, t: number, tau: number): void {
    const l = this.last.get(p);
    if (l !== undefined && (l === v || (l !== 0 && v !== 0 && Math.abs(l - v) <= 0.003 * Math.max(Math.abs(l), Math.abs(v))))) return;
    this.last.set(p, v);
    p.setTargetAtTime(v, t, tau);
  }
}
