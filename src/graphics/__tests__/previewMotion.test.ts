import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { PART_SLOTS } from '../../content/parts';
import { GLIDE_RATE, POSES, approachAngle, glide, nearerSide, projectToRect, wrapAngle } from '../previewMotion';

describe('wrapAngle / approachAngle', () => {
  it('wraps into (-π, π]', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2);
    expect(wrapAngle(-7)).toBeCloseTo(-7 + 2 * Math.PI);
  });

  it('goes the short way round, however many turns the yaw has made', () => {
    // From just below a full turn to just above zero: forward by a little, not back by almost 2π.
    const from = 2 * Math.PI - 0.1;
    const to = 0.1;
    expect(approachAngle(from, to, 1)).toBeCloseTo(from + 0.2);
    expect(approachAngle(from, to, 0.5)).toBeCloseTo(from + 0.1);
    // Many turns in (the auto-spin adds up): still the short way.
    expect(approachAngle(20 * Math.PI + 0.3, 0.1, 1)).toBeCloseTo(20 * Math.PI + 0.1);
  });
});

describe('glide (pose on select, IMPLEMENTATION §G decision 1)', () => {
  const settle = (fps: number, from: { yaw: number; pitch: number; zoom: number }, seconds: number) => {
    const v = { ...from };
    const pose = POSES.engine;
    for (let t = 0; t < seconds; t += 1 / fps) glide(v, pose, 1 / fps, false);
    return { v, pose };
  };

  it('every slot has a pose inside the orbit clamps', () => {
    for (const s of PART_SLOTS) {
      const p = POSES[s];
      expect(p.pitch).toBeGreaterThanOrEqual(-0.18);
      expect(p.pitch).toBeLessThanOrEqual(0.55);
      expect(p.zoom).toBeGreaterThanOrEqual(-0.45);
      expect(p.zoom).toBeLessThanOrEqual(0.4);
    }
  });

  for (const fps of [60, 30]) {
    it(`converges within 0.05 rad in 0.8 s from the far side (${fps} fps)`, () => {
      const far = { yaw: POSES.engine.yaw + Math.PI - 0.01, pitch: -0.18, zoom: -0.45 };
      const { v, pose } = settle(fps, far, 0.8);
      expect(Math.abs(wrapAngle(v.yaw - pose.yaw))).toBeLessThan(0.05);
      expect(Math.abs(v.pitch - pose.pitch)).toBeLessThan(0.05);
      expect(Math.abs(v.zoom - pose.zoom)).toBeLessThan(0.05);
    });
  }

  it('is smooth: the first step moves only part of the way', () => {
    const v = { yaw: 0, pitch: 0, zoom: 0 };
    glide(v, { yaw: 1, pitch: 0, zoom: 0 }, 1 / 60, false);
    expect(v.yaw).toBeCloseTo(1 - Math.exp(-GLIDE_RATE / 60), 5);
  });

  it('reduced motion cuts straight to the pose', () => {
    const v = { yaw: 5, pitch: 0.5, zoom: -0.3 };
    const pose = POSES.aero;
    glide(v, pose, 1 / 60, true);
    expect(wrapAngle(v.yaw - pose.yaw)).toBeCloseTo(0);
    expect(v.pitch).toBe(pose.pitch);
    expect(v.zoom).toBe(pose.zoom);
  });
});

describe('projectToRect (callout anchors)', () => {
  const camera = new THREE.PerspectiveCamera(28, 800 / 400, 0.1, 100);
  camera.position.set(0, 3.6, 11.5);
  camera.lookAt(0, -0.35, 0);
  camera.updateMatrixWorld();
  const out = new Float32Array(6);

  it('maps the look-at point to the centre of the rect, in CSS pixels from its top left', () => {
    projectToRect(new THREE.Vector3(0, -0.35, 0), camera, 800, 400, out, 0);
    expect(out[0]).toBeCloseTo(400, 3);
    expect(out[1]).toBeCloseTo(200, 3);
    expect(out[2]).toBe(1);
  });

  it('up is up on screen and right is right', () => {
    projectToRect(new THREE.Vector3(1, 0.5, 0), camera, 800, 400, out, 1);
    expect(out[3]).toBeGreaterThan(400);
    expect(out[4]).toBeLessThan(200);
    expect(out[5]).toBe(1);
  });

  it('hides a point behind the camera or outside the rect', () => {
    projectToRect(new THREE.Vector3(0, 3.6, 20), camera, 800, 400, out, 0);
    expect(out[2]).toBe(0);
    projectToRect(new THREE.Vector3(40, 0, 0), camera, 800, 400, out, 0);
    expect(out[2]).toBe(0);
  });

  it('allocates nothing (writes into the array it is given)', () => {
    const before = out.slice();
    const r = projectToRect(new THREE.Vector3(0, 0, 0), camera, 800, 400, out, 0);
    expect(r).toBeUndefined();
    expect(out).not.toEqual(before);
  });
});

describe('nearerSide (the booster callout points at the pod facing the camera)', () => {
  const camera = new THREE.PerspectiveCamera(28, 2, 0.1, 100);
  camera.position.set(5, 1, 0);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  it('picks the side closer to the camera', () => {
    expect(nearerSide(new THREE.Vector3(1.2, 0, 1), new THREE.Vector3(-1.2, 0, 1), camera)).toBe(0);
    expect(nearerSide(new THREE.Vector3(-1.2, 0, 1), new THREE.Vector3(1.2, 0, 1), camera)).toBe(1);
  });
});

// ---- G2 step 1: the run-up (IMPLEMENTATION §G decision 13) ----

import { BOOST_CYCLE, BOOST_ON, runUp, type RunUp } from '../previewMotion';

describe('runUp', () => {
  const out: RunUp = { throttle: -1, boosting: true };

  it('ENGINE runs at full throttle without boosting, all the time', () => {
    for (const t of [0, 0.4, 1.9, 2.9, 7.3]) {
      expect(runUp('engine', t, false, out)).toBe(out); // into the passed object
      expect(out).toEqual({ throttle: 1, boosting: false });
    }
  });

  it('BOOSTER runs at full throttle and boosts for 1.2 s of every 3.0 s', () => {
    expect(BOOST_CYCLE).toBe(3.0);
    expect(BOOST_ON).toBe(1.2);
    let on = 0;
    let starts = 0;
    let was = false;
    const dt = 1 / 600;
    for (let t = 0; t < 9 - 1e-9; t += dt) {
      runUp('booster', t, false, out);
      expect(out.throttle).toBe(1);
      if (out.boosting) on += dt;
      if (out.boosting && !was) starts++;
      was = out.boosting;
    }
    expect(on).toBeCloseTo(3 * 1.2, 1);
    expect(starts).toBe(3); // one boost start per cycle: the flare kicks each time
    // A run-up first, then the boost.
    expect(runUp('booster', 0.1, false, out).boosting).toBe(false);
    expect(runUp('booster', 2.5, false, out).boosting).toBe(true);
  });

  it('every other slot, and no focus, idles (today\'s look)', () => {
    for (const slot of ['stabilizer', 'hull', 'aero', null] as const)
      for (const t of [0, 2.5]) expect(runUp(slot, t, false, out)).toEqual({ throttle: 0, boosting: false });
  });

  it('reduced motion: the booster holds a steady boost instead of cycling; ENGINE and the rest are unchanged', () => {
    for (const t of [0, 0.5, 1.7, 2.5, 4.1]) expect(runUp('booster', t, true, out)).toEqual({ throttle: 1, boosting: true });
    expect(runUp('engine', 2.5, true, out)).toEqual({ throttle: 1, boosting: false });
    expect(runUp('hull', 2.5, true, out)).toEqual({ throttle: 0, boosting: false });
  });
});

// ---- G2 step 2: the fit moment (IMPLEMENTATION §G decision 14) ----

import { FIT_FLASH_TIME, FIT_TIME, fitAnim, type FitFrame } from '../previewMotion';

describe('fitAnim', () => {
  const out: FitFrame = { offset: -1, flash: -1, push: -1 };

  it('slides the part in over 0.55 s: offset 1 → 0, monotonic, easing out (fast first)', () => {
    expect(FIT_TIME).toBe(0.55);
    fitAnim(0, false, out);
    expect(out.offset).toBe(1);
    let prev = 1;
    for (let t = 0.01; t <= 0.55 + 1e-9; t += 0.01) {
      fitAnim(t, false, out);
      expect(out.offset).toBeLessThanOrEqual(prev);
      prev = out.offset;
    }
    expect(fitAnim(0.55, false, out)).toBe(false);
    expect(out.offset).toBe(0);
    // Cubic ease-out: more than half the way in by a third of the time.
    fitAnim(0.55 / 3, false, out);
    expect(out.offset).toBeLessThan(0.5);
    expect(fitAnim(0.3, false, out)).toBe(true);
  });

  it('flashes the glow 2.5× → 1×', () => {
    fitAnim(0, false, out);
    expect(out.flash).toBeCloseTo(2.5);
    let prev = out.flash;
    for (let t = 0.05; t <= 0.55; t += 0.05) {
      fitAnim(t, false, out);
      expect(out.flash).toBeLessThanOrEqual(prev);
      prev = out.flash;
    }
    fitAnim(0.55, false, out);
    expect(out.flash).toBe(1);
  });

  it('pushes the camera in by 0.06 and back to 0', () => {
    fitAnim(0, false, out);
    expect(out.push).toBe(0);
    fitAnim(0.275, false, out);
    expect(out.push).toBeCloseTo(0.06, 5);
    fitAnim(0.55, false, out);
    expect(out.push).toBeCloseTo(0, 10);
    for (let t = 0; t <= 0.55; t += 0.01) {
      fitAnim(t, false, out);
      expect(out.push).toBeGreaterThanOrEqual(0);
      expect(out.push).toBeLessThanOrEqual(0.06 + 1e-9);
    }
  });

  it('after it ends it rests at offset 0, flash 1, push 0', () => {
    expect(fitAnim(2, false, out)).toBe(false);
    expect(out.offset).toBe(0);
    expect(out.flash).toBe(1);
    expect(out.push).toBeCloseTo(0, 10);
  });

  it('reduced motion: the flash only (0.3 s), with no slide and no push', () => {
    expect(FIT_FLASH_TIME).toBe(0.3);
    for (let t = 0; t <= 0.4; t += 0.02) {
      fitAnim(t, true, out);
      expect(out.offset).toBe(0);
      expect(out.push).toBe(0);
    }
    fitAnim(0, true, out);
    expect(out.flash).toBeCloseTo(2.5);
    expect(fitAnim(0.29, true, out)).toBe(true);
    expect(fitAnim(0.3, true, out)).toBe(false);
    expect(out.flash).toBe(1);
  });
});

import { FRAME_REF_H, frameZoom } from '../previewMotion';

describe('frameZoom (a short view frames the ship closer, IMPLEMENTATION §HR)', () => {
  it('tall views are unchanged; the phone in landscape comes in; the dolly is capped at ×1.5', () => {
    expect(FRAME_REF_H).toBe(330);
    expect(frameZoom(800)).toBe(0);
    expect(frameZoom(330)).toBe(0);
    expect(frameZoom(400)).toBe(0);
    // UPGRADES on a 852 × 393 iPhone: a 191 px view, ≈ ×1.47 closer.
    expect(frameZoom(191)).toBeCloseTo(0.7 * Math.log(330 / 191), 6);
    expect(Math.exp(frameZoom(191))).toBeGreaterThan(1.4);
    // Very short views stop at 0.4 (×1.49), so the ship never crowds the view.
    expect(frameZoom(100)).toBe(0.4);
    expect(frameZoom(0)).toBe(0.4);
    // It never decreases as the view gets shorter.
    for (let h = 400; h > 50; h -= 10) expect(frameZoom(h - 10)).toBeGreaterThanOrEqual(frameZoom(h));
  });
});
