/**
 * The garage turntable's motion (IMPLEMENTATION §G decisions 1 and 10): the slot poses, the glide to a pose, and the
 * projection of a part's anchor onto the stage for the callout lines; and G2's run-up and fit moment (decisions 13 and 14). Pure and allocation-free (module scratch
 * objects only), so it is tested in Node and runs every frame.
 */
import * as THREE from 'three';
import type { PartSlot } from '../core/contracts';

/** The turntable's view: yaw (turntable rotation.y; 0 shows the rear), pitch (rad, + = from above), zoom (log, + = closer). */
export interface View {
  yaw: number;
  pitch: number;
  zoom: number;
}

/**
 * A pose per slot: the view that shows that part. The camera looks at the ship's rear at yaw 0 (ships face −Z), so the
 * engine sits near 0 and the nose (Aero) near π. Tuned by screenshot on all six chassis in G1 step 12, from the spec's
 * starting table: Engine and Aero zoom 0.1 → 0.15; Booster yaw 1.05 → 0.95, pitch 0.05 → 0.08, zoom 0 → 0.05. The heavy
 * ships already fill the stage at these zooms, so the bumps stay small.
 */
export const POSES: Readonly<Record<PartSlot, Readonly<View>>> = {
  engine: { yaw: 0.45, pitch: 0.12, zoom: 0.15 },
  booster: { yaw: 0.95, pitch: 0.08, zoom: 0.05 },
  stabilizer: { yaw: 0.6, pitch: 0.4, zoom: 0 },
  hull: { yaw: 1.57, pitch: 0.2, zoom: 0 },
  aero: { yaw: 2.55, pitch: 0.25, zoom: 0.15 },
};

/** Views at least this tall (CSS px) keep the standard framing (IMPLEMENTATION §HR). */
export const FRAME_REF_H = 330;
/** How strongly a shorter view dollies in, and the most it does (log zoom: 0.4 ≈ ×1.49). */
const FRAME_K = 0.7;
const FRAME_MAX = 0.4;

/**
 * Extra log zoom for a view `h` CSS px tall: the camera frames the ship for a tall view, so on a short one (the phone in
 * landscape) the hull is a few dozen pixels high. Under FRAME_REF_H it comes in by 0.7 · ln(330 / h), at most 0.4.
 */
export function frameZoom(h: number): number {
  if (!(h < FRAME_REF_H)) return 0;
  if (h <= 0) return FRAME_MAX;
  return Math.min(FRAME_MAX, FRAME_K * Math.log(FRAME_REF_H / h));
}

/**
 * Glide rate (1/s). The spec's starting figure was 4/s; at 4/s a half-turn takes 1.06 s to come within 0.05 rad, so
 * the rate is 5.5/s, which does it in 0.8 s (the spec's "within 0.05 rad in about 0.8 s").
 */
export const GLIDE_RATE = 5.5;

const TAU = Math.PI * 2;

/** An angle in (-π, π]. */
export function wrapAngle(a: number): number {
  let r = a % TAU;
  if (r <= -Math.PI) r += TAU;
  else if (r > Math.PI) r -= TAU;
  return r;
}

/** `from` moved fraction `k` of the short way round towards `to` (k = 1 lands on it, whatever turn `from` is on). */
export function approachAngle(from: number, to: number, k: number): number {
  return from + wrapAngle(to - from) * k;
}

/** One frame of the glide towards `pose`; reduced motion cuts straight to it. Mutates `view`. */
export function glide(view: View, pose: Readonly<View>, dt: number, reduced: boolean): void {
  if (reduced) {
    view.yaw = approachAngle(view.yaw, pose.yaw, 1);
    view.pitch = pose.pitch;
    view.zoom = pose.zoom;
    return;
  }
  const k = 1 - Math.exp(-GLIDE_RATE * dt);
  view.yaw = approachAngle(view.yaw, pose.yaw, k);
  view.pitch += (pose.pitch - view.pitch) * k;
  view.zoom += (pose.zoom - view.zoom) * k;
}

const scratch = new THREE.Vector3();

/**
 * Project a world point through `camera` into a `w` × `h` rect: writes x and y (CSS px from the rect's top left) and
 * visible (1 or 0: 0 behind the camera or outside the rect) at `out[i * 3 ..]`.
 */
export function projectToRect(p: THREE.Vector3, camera: THREE.Camera, w: number, h: number, out: Float32Array, i: number): void {
  const v = scratch.copy(p).project(camera);
  const o = i * 3;
  out[o] = (v.x * 0.5 + 0.5) * w;
  out[o + 1] = (0.5 - v.y * 0.5) * h;
  out[o + 2] = v.z > -1 && v.z < 1 && v.x >= -1 && v.x <= 1 && v.y >= -1 && v.y <= 1 ? 1 : 0;
}

/** 0 when world point `a` is nearer the camera than `b` (by view depth), else 1. */
export function nearerSide(a: THREE.Vector3, b: THREE.Vector3, camera: THREE.Camera): 0 | 1 {
  const za = scratch.copy(a).applyMatrix4(camera.matrixWorldInverse).z;
  const zb = scratch.copy(b).applyMatrix4(camera.matrixWorldInverse).z;
  // View space looks down −Z: the nearer point has the larger (less negative) z.
  return za >= zb ? 0 : 1;
}

/** The run-up's state for one frame: what the display ship's controls say. */
export interface RunUp {
  throttle: number;
  boosting: boolean;
}

/** BOOSTER's cycle (decision 13): full throttle, with a boost of BOOST_ON seconds at the end of every BOOST_CYCLE. */
export const BOOST_CYCLE = 3.0;
export const BOOST_ON = 1.2;

/**
 * The engine and boost run-up (§G decision 13) at `t` seconds into the focus: ENGINE runs at full throttle; BOOSTER
 * too, boosting for the last 1.2 s of every 3.0 s (a run-up, then the boost), or holding a steady boost under reduced
 * motion; any other slot (or none) idles. Writes into `out` (no allocation) and returns it.
 */
export function runUp(slot: PartSlot | null, t: number, reduced: boolean, out: RunUp): RunUp {
  if (slot === 'engine') {
    out.throttle = 1;
    out.boosting = false;
  } else if (slot === 'booster') {
    out.throttle = 1;
    out.boosting = reduced || ((t % BOOST_CYCLE) + BOOST_CYCLE) % BOOST_CYCLE >= BOOST_CYCLE - BOOST_ON;
  } else {
    out.throttle = 0;
    out.boosting = false;
  }
  return out;
}

/** The fit moment's state for one frame. */
export interface FitFrame {
  /** How far out the new part still is: 1 = the full 0.6 m out and 0.2 m up, 0 = seated. */
  offset: number;
  /** The part's glow multiplier: 2.5 at the start back to 1. */
  flash: number;
  /** The camera push (zoom, log): 0 → 0.06 → 0. */
  push: number;
}

export const FIT_TIME = 0.55;
/** Reduced motion: the flash only, over this long. */
export const FIT_FLASH_TIME = 0.3;
export const FIT_OUT = 0.6; // m, along the socket's outward direction
export const FIT_UP = 0.2; // m
export const FIT_FLASH = 2.5;
export const FIT_PUSH = 0.06;

/**
 * The fit moment (§G decision 14) at `t` seconds after FIT: the part eases out (cubic) from 0.6 m out onto its socket,
 * its glow flashes from 2.5× back to 1× and the camera pushes in and back. Reduced motion: the flash only, over 0.3 s.
 * Returns false once it is over (then `out` is at rest: 0, 1, 0).
 */
export function fitAnim(t: number, reduced: boolean, out: FitFrame): boolean {
  const len = reduced ? FIT_FLASH_TIME : FIT_TIME;
  const u = Math.min(1, Math.max(0, t / len));
  const ease = 1 - (1 - u) ** 3;
  out.offset = reduced ? 0 : 1 - ease;
  out.flash = 1 + (FIT_FLASH - 1) * (1 - ease);
  out.push = reduced ? 0 : FIT_PUSH * Math.sin(Math.PI * u);
  return t < len;
}
