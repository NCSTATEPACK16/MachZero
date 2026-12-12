/**
 * The wall-contact audit (IMPLEMENTATION §BF.7 step 0): 20 headless 8-ship races per world (4 tiers × 5 grids), every
 * wall contact recorded from `ShipController.applyWallContact` (wrapped here, so the game is unchanged): the closing
 * speed of each impact, the slide speed and length of each contact, and the energy each one takes, for the player's
 * autopilot and the AI apart. It sets the BF.3 impact tiers. Run with `node scripts/wall-audit.mjs` (it is skipped in
 * `npm test`); `WALL_AUDIT_RACES` lowers the races per world.
 */
import { it, vi } from 'vitest';
import type { AITier, ShipId } from '../core/contracts';
import { CONFIG } from '../core/config';
import { ShipController } from '../physics/ShipController';
import { WORLDS } from '../content/worlds';
import { runWorldRace } from './worldRace';

vi.setConfig({ testTimeout: 6 * 60 * 60_000 });

interface Contact {
  player: boolean;
  /** Peak closing speed into the wall over the contact, m/s (0 = a pure slide). */
  impact: number;
  /** Mean tangential speed over the contact, m/s. */
  slide: number;
  /** Seconds in contact. */
  seconds: number;
  /** Energy taken over the contact. */
  damage: number;
}

interface Open extends Contact {
  last: number;
  steps: number;
  slideSum: number;
}

const TIERS: AITier[] = ['rookie', 'pilot', 'ace', 'legend'];
const GRIDS = 5;

function grid(k: number): ShipId[] {
  const ids: ShipId[] = [0, 1, 2, 3, 4, 5, 6, 7];
  return ids.map((_, i) => ids[(i + k * 3) % 8]);
}

function pct(sorted: number[], p: number): number {
  if (!sorted.length) return 0;
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

it.skipIf(!process.env.WALL_AUDIT)('audits the wall contacts of every world', async () => {
  const contacts: Contact[] = [];
  const open = new Map<ShipController, Open>();
  const proto = ShipController.prototype as unknown as {
    applyWallContact: (this: ShipController, ...a: Parameters<ShipController['applyWallContact']>) => void;
  };
  const orig = proto.applyWallContact;
  const gap = CONFIG.FIXED_DT * 1.5;
  const close = (c: ShipController) => {
    const o = open.get(c);
    if (!o) return;
    contacts.push({ player: o.player, impact: o.impact, slide: o.slideSum / o.steps, seconds: o.seconds, damage: o.damage });
    open.delete(c);
  };
  proto.applyWallContact = function (n, point, dt, now, damage) {
    const self = this as unknown as { preVel: { dot(v: unknown): number }; state: { energy: number; velocity: { dot(v: unknown): number; length(): number }; def: { id: ShipId } } };
    const closing = -self.preVel.dot(n);
    const e0 = self.state.energy;
    orig.call(this, n, point, dt, now, damage);
    const v = self.state.velocity;
    const vn = v.dot(n);
    const slide = Math.sqrt(Math.max(0, v.length() ** 2 - vn * vn));
    let o = open.get(this);
    if (o && now - o.last > gap) {
      close(this);
      o = undefined;
    }
    if (!o) {
      o = { player: self.state.def.id === 0, impact: 0, slide: 0, seconds: 0, damage: 0, last: now, steps: 0, slideSum: 0 };
      open.set(this, o);
    }
    if (closing > 0.8) o.impact = Math.max(o.impact, closing);
    o.slideSum += slide;
    o.steps++;
    o.seconds += dt;
    o.damage += Math.max(0, e0 - self.state.energy);
    o.last = now;
  };

  const races = Number(process.env.WALL_AUDIT_RACES ?? TIERS.length * GRIDS);
  const lines: string[] = [];
  try {
    for (const w of WORLDS) {
      const before = contacts.length;
      let n = 0;
      let raceSeconds = 0;
      outer: for (const tier of TIERS) {
        for (let k = 0; k < GRIDS; k++) {
          if (n >= races) break outer;
          const r = await runWorldRace(w.trackId, tier, { gridOrder: grid(k) });
          for (const c of [...open.keys()]) close(c);
          raceSeconds += r.simTime;
          n++;
        }
      }
      const mine = contacts.slice(before);
      lines.push(`${w.id}: ${n} races, ${raceSeconds.toFixed(0)} s, ${mine.length} contacts (${mine.filter((c) => c.player).length} the player's)`);
    }
  } finally {
    proto.applyWallContact = orig;
  }

  const impacts = contacts.filter((c) => c.impact > 0).map((c) => c.impact).sort((a, b) => a - b);
  const slides = contacts.filter((c) => c.impact === 0);
  const show = (label: string, xs: number[]) =>
    `${label}: n=${xs.length} p10=${pct(xs, 0.1).toFixed(2)} p25=${pct(xs, 0.25).toFixed(2)} p50=${pct(xs, 0.5).toFixed(2)} p75=${pct(xs, 0.75).toFixed(2)} p90=${pct(xs, 0.9).toFixed(2)} p95=${pct(xs, 0.95).toFixed(2)} p99=${pct(xs, 0.99).toFixed(2)} max=${(xs[xs.length - 1] ?? 0).toFixed(2)}`;
  lines.push(show('impact closing m/s (all)', impacts));
  lines.push(show('impact closing m/s (player)', contacts.filter((c) => c.player && c.impact > 0).map((c) => c.impact).sort((a, b) => a - b)));
  lines.push(show('impact closing m/s (AI)', contacts.filter((c) => !c.player && c.impact > 0).map((c) => c.impact).sort((a, b) => a - b)));
  lines.push(show('slide m/s (every contact)', contacts.map((c) => c.slide).sort((a, b) => a - b)));
  lines.push(show('contact seconds', contacts.map((c) => c.seconds).sort((a, b) => a - b)));
  lines.push(show('damage per contact', contacts.map((c) => c.damage).sort((a, b) => a - b)));
  lines.push(`pure slides (no impact): ${slides.length} of ${contacts.length}`);
  for (const [tap, slam] of [
    [4, 12],
    [3, 10],
    [2.5, 8],
    [5, 14],
  ]) {
    const nt = impacts.filter((x) => x < tap).length;
    const nk = impacts.filter((x) => x >= tap && x < slam).length;
    const ns = impacts.filter((x) => x >= slam).length;
    const f = (x: number) => `${((100 * x) / Math.max(1, impacts.length)).toFixed(1)}%`;
    lines.push(`tiers tap<${tap} knock<${slam} slam: tap ${nt} (${f(nt)}), knock ${nk} (${f(nk)}), slam ${ns} (${f(ns)})`);
  }
  // The rule of §BF.7 step 0: taps the majority of impacts, slams under 5% of them.
  const tapMax = Math.ceil(pct(impacts, 0.55));
  const slamMin = Math.ceil(pct(impacts, 0.96));
  const pick = (lo: number, hi: number) => impacts.filter((x) => x >= lo && x < hi).length;
  lines.push(`proposed: tap < ${tapMax} m/s (${pick(0, tapMax)}), knock < ${slamMin} m/s (${pick(tapMax, slamMin)}), slam ≥ ${slamMin} m/s (${pick(slamMin, Infinity)}) of ${impacts.length}`);
  console.log(`\nWALL AUDIT\n${lines.join('\n')}\n`);
});
