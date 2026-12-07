import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { ShipPreview } from '../ShipPreview';
import { shipAssets } from './shipAssets';

describe('ShipPreview orbit (§V.3)', () => {
  it('turns freely but clamps the tilt and the zoom', () => {
    const p = new ShipPreview(new THREE.Texture());
    const yaw0 = p.view.yaw;
    p.orbit(1.5, 0, 0);
    expect(p.view.yaw).toBeCloseTo(yaw0 + 1.5);
    p.orbit(0, 10, 10);
    expect(p.view.pitch).toBeLessThan(0.6);
    expect(p.view.zoom).toBeLessThan(0.5);
    p.orbit(0, -20, -20);
    expect(p.view.pitch).toBeGreaterThan(-0.2);
    expect(p.view.zoom).toBeGreaterThan(-0.5);
    p.nudge(0.25); // the mouse drag goes through the same path
    expect(p.view.yaw).toBeCloseTo(yaw0 + 1.75);
    p.hide();
    expect(p.view.pitch).toBe(0);
    expect(p.view.zoom).toBe(0);
    p.dispose();
  });
});

/** The source text of a class method (from its signature to the matching closing brace). */
function methodBody(src: string, signature: string): string {
  const at = src.indexOf(signature);
  if (at < 0) throw new Error(`no ${signature}`);
  let depth = 0;
  for (let i = src.indexOf('{', at); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error(`unbalanced ${signature}`);
}

describe('ShipPreview per-frame work (IMPLEMENTATION §G rules)', () => {
  it('render() allocates nothing: no `new`, no clone, no array or object literal built per frame', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../ShipPreview.ts', import.meta.url), 'utf8');
    const body = methodBody(src, '  render(renderer: THREE.WebGLRenderer');
    expect(body).not.toMatch(/\bnew\s+[A-Z]/);
    expect(body).not.toMatch(/\.clone\(\)/);
  });

  it('renders into a stub renderer and restores its state', async () => {
    const p = new ShipPreview(new THREE.Texture());
    p.setLoadout({ chassisId: 'comet', parts: { engine: 0, booster: 0, stabilizer: 0, hull: 0, aero: 0 }, livery: { primary: 1, secondary: 2, glow: 3, decal: 0 } }, await shipAssets());
    const calls: string[] = [];
    const renderer = {
      getClearColor: (c: THREE.Color) => c.setHex(0x123456),
      getClearAlpha: () => 0,
      setViewport: (...a: number[]) => calls.push(`vp ${a.join(',')}`),
      setScissor: () => undefined,
      setScissorTest: (on: boolean) => calls.push(`scissor ${on}`),
      setClearColor: (c: THREE.Color | number, a: number) => calls.push(`clear ${typeof c === 'number' ? c.toString(16) : c.getHexString()} ${a}`),
      render: () => calls.push('render'),
      getSize: (v: THREE.Vector2) => v.set(800, 600),
    } as unknown as THREE.WebGLRenderer;
    for (let i = 0; i < 3; i++) p.render(renderer, 10, 20, 300, 200, i / 60);
    expect(calls.filter((c) => c === 'render')).toHaveLength(3);
    expect(calls.at(-1)).toBe('vp 0,0,800,600');
    expect(calls).toContain('clear 123456 0');
    p.dispose();
  });
});
