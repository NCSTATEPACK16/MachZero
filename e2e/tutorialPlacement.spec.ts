import { expect, test, type Page } from '@playwright/test';

/**
 * Where the tutorial prompt sits (IMPLEMENTATION §BF.1): top-left under the position box on every screen, clear of
 * the ship, the lap box, the minimap, the touch buttons, the strip and the chips; inside the screen and its safe
 * areas; SKIP a 44-point target. One race (a new Rookie profile's first World Tour race); the viewport, the input
 * device, the touch button size and hand, and the safe-area padding change under it, and each of the five prompts is
 * forced on screen through `__machzero.tutorial.show`.
 */

type Step = 'steer' | 'boost' | 'airbrake' | 'pit' | 'item';
const STEPS: Step[] = ['steer', 'boost', 'airbrake', 'pit', 'item'];

interface Viewport {
  name: string;
  width: number;
  height: number;
  touch: boolean;
  phone: boolean;
}
const VIEWPORTS: Viewport[] = [
  { name: 'iPhone SE', width: 667, height: 375, touch: true, phone: true },
  { name: 'iPhone 13 mini', width: 812, height: 375, touch: true, phone: true },
  { name: 'iPhone 13/14', width: 844, height: 390, touch: true, phone: true },
  { name: 'iPhone 15 Pro Max', width: 932, height: 430, touch: true, phone: true },
  { name: 'iPad Air', width: 1180, height: 820, touch: true, phone: false },
  { name: 'desktop', width: 1280, height: 720, touch: false, phone: false },
];

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Measure {
  prompt: Rect | null;
  skip: Rect | null;
  race: Rect;
  others: { name: string; r: Rect }[];
  ship: Rect | null;
}

const URL = '/?debug=1&quality=low';
const screen = (page: Page) => page.locator('[data-screen]');

/** Pixels two rectangles share (0 when they only touch). */
function overlap(a: Rect, b: Rect): number {
  const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Two frames, so a resize has been laid out, the HUD's ResizeObserver has run and the camera has rendered. */
const settle = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => r())))));

/** The prompt, SKIP and everything it must not touch, read in one task (the chips are shown just for the reading). */
function measure(page: Page): Promise<Measure> {
  return page.evaluate(() => {
    const box = (e: Element) => {
      const r = e.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const shown = (e: Element) => {
      const r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
    };
    const prompt = document.querySelector('.mz-tutorial');
    const skip = document.querySelector('.mz-tutorial-skip');
    const race = document.querySelector('.mz-race')!;
    // Show the chips for the reading only (no frame runs inside this task).
    const chips = [...document.querySelectorAll('.mz-emp-warn, .mz-wind, .mz-draft')] as HTMLElement[];
    const was = chips.map((c) => c.hidden);
    for (const c of chips) c.hidden = false;
    const others: { name: string; r: { left: number; top: number; right: number; bottom: number } }[] = [];
    for (const [name, sel] of [
      ['lap box', '.mz-lapbox'],
      ['minimap', '.mz-mapbox'],
      ['strip', '.mz-strip'],
      ['chip', '.mz-emp-warn, .mz-wind, .mz-draft'],
      ['touch button', '.mz-tb'],
    ] as const) {
      for (const e of document.querySelectorAll(sel)) if (shown(e)) others.push({ name: `${name} ${e.className}`, r: box(e) });
    }
    chips.forEach((c, i) => (c.hidden = was[i]));
    const m = (window as unknown as { __machzero: { shipScreenBox(): { left: number; top: number; right: number; bottom: number } | null } }).__machzero;
    return {
      prompt: prompt && shown(prompt) ? box(prompt) : null,
      skip: skip && shown(skip) ? box(skip) : null,
      race: box(race),
      others,
      ship: m.shipScreenBox(),
    };
  });
}

test('the tutorial prompt sits top-left, clear of the ship and the controls, on every screen', async ({ page }) => {
  test.setTimeout(600_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto(URL);
  await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
  await page.evaluate(() => (window as unknown as { __machzero: { app: { createProfile(n: string, b: number, p: string): void } } }).__machzero.app.createProfile('PLACE', 1, 'rookie'));
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
  await page.getByRole('button', { name: /^WORLD TOUR/ }).click();
  await page.locator('[data-planet="neon-bay"]').click();
  await page.locator('[data-tour-race]').click();
  const dbg = <T,>(fn: string) => page.evaluate(`(${fn})(window.__machzero)`) as Promise<T>;
  await expect.poll(() => dbg<string>('(d) => d.app.route.value.name'), { timeout: 90_000 }).toBe('race');
  await expect.poll(() => dbg<string | undefined>('(d) => d.race?.state'), { timeout: 90_000 }).toMatch(/title|countdown|racing/);
  await dbg('(d) => d.app.endIntro()');
  await expect.poll(() => dbg<string | undefined>('(d) => d.race?.state'), { timeout: 90_000 }).toMatch(/countdown|racing/);
  expect(await dbg<boolean>('(d) => d.tutorial().active')).toBe(true);
  // Measure the race as it is played: racing, with the chase camera settled after its swing in from the intro.
  await expect.poll(() => dbg<string | undefined>('(d) => d.race?.state'), { timeout: 90_000 }).toBe('racing');
  await page.waitForTimeout(2000);

  const failures: string[] = [];
  let checked = 0;
  for (const vp of VIEWPORTS) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.evaluate((touch) => (window as unknown as { __machzero: { app: { setInputDevice(d: string): void } } }).__machzero.app.setInputDevice(touch ? 'touch' : 'keyboard'), vp.touch);
    const sizes = vp.touch ? (['s', 'm', 'l'] as const) : (['m'] as const);
    const hands = vp.touch ? [false, true] : [false];
    const pads = vp.phone ? [false, true] : [false];
    for (const size of sizes) {
      for (const leftHanded of hands) {
        await page.evaluate(([s, lh]) => (window as unknown as { __machzero: { app: { settings: { setTouch(p: object): void } } } }).__machzero.app.settings.setTouch({ buttonSize: s, leftHanded: lh }), [size, leftHanded] as const);
        for (const pad of pads) {
          // The notch and the home indicator in landscape (the emulator has no env() insets): 47 px on the side the
          // notch is on, 21 px at the bottom.
          await page.evaluate(([p, lh]) => {
            const r = document.querySelector('.mz-race') as HTMLElement;
            r.style.inset = p ? (lh ? '0 47px 21px 0' : '0 0 21px 47px') : '';
          }, [pad, leftHanded] as const);
          for (const step of STEPS) {
            await dbg(`(d) => d.tutorial.show('${step}')`);
            await settle(page);
            const m = await measure(page);
            const where = `${vp.name} ${vp.width}×${vp.height} ${vp.touch ? `touch ${size}${leftHanded ? ' left-handed' : ''}` : 'mouse'}${pad ? ' padded' : ''} ${step}`;
            checked++;
            if (!m.prompt || !m.skip) {
              failures.push(`${where}: no prompt`);
              continue;
            }
            const p = m.prompt;
            for (const o of m.others) {
              const a = overlap(p, o.r);
              if (a > 0) failures.push(`${where}: overlaps the ${o.name} by ${a.toFixed(0)} px²`);
            }
            if (!m.ship) failures.push(`${where}: no ship box`);
            else if (overlap(p, m.ship) > 0) failures.push(`${where}: overlaps the ship (${JSON.stringify(m.ship)})`);
            if (p.left < m.race.left - 0.5 || p.top < m.race.top - 0.5 || p.right > m.race.right + 0.5 || p.bottom > m.race.bottom + 0.5) failures.push(`${where}: outside the safe area ${JSON.stringify(p)} in ${JSON.stringify(m.race)}`);
            if (p.left < 0 || p.top < 0 || p.right > vp.width || p.bottom > vp.height) failures.push(`${where}: outside the screen`);
            const sw = m.skip.right - m.skip.left;
            const sh = m.skip.bottom - m.skip.top;
            if (sw < 44 || sh < 44) failures.push(`${where}: SKIP is ${sw.toFixed(0)} × ${sh.toFixed(0)}`);
          }
        }
      }
    }
  }
  await page.evaluate(() => ((document.querySelector('.mz-race') as HTMLElement).style.inset = ''));
  expect(failures, failures.slice(0, 20).join('\n')).toEqual([]);
  expect(checked).toBe(5 * (4 * 3 * 2 * 2 + 3 * 2 + 1));
  expect(errors).toEqual([]);
});
