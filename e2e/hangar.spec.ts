import { expect, test, type Page } from '@playwright/test';
import { POSES, wrapAngle } from '../src/graphics/previewMotion';
import { PAD, installPad, padPress } from './helpers/pad';
import { accentLevel } from '../src/graphics/shipAccents';
import type { Loadout } from '../src/core/contracts';
import { PART_SLOTS } from '../src/content/parts';

/**
 * The Hangar Bay garage (SPEC §13, IMPLEMENTATION §G), the only garage since G3 step 5. The first test ports every check of
 * garage.spec's first test to the new screen; the rest cover what is new: chips and their lines, poses, layouts,
 * touch, pad, comfort and the render matrix.
 */

interface Debug {
  app: {
    route: { value: { name: string } };
    activeProfile: { value: { credits: number; owned: Record<string, string[]>; loadout: { chassisId: string; parts: Record<string, number>; livery: { primary: number; decal: number } } } | null };
    graphics: { preview: { model: unknown; view: { yaw: number; pitch: number; zoom: number }; focus: string | null; anchors: Float32Array; cameraZoom: number } | null; previewEl: unknown };
    createProfile(name: string, badge: number, preset: 'rookie' | 'classic'): void;
    selectChassis(id: string): void;
    orbitShipPreview(yaw: number, pitch: number, zoom: number): void;
  };
  ships?: { def: { loadout: { chassisId: string; parts: Record<string, number>; livery: { decal: number } } } }[];
  race?: { state: string };
  memory(): { geometries: number; textures: number };
  programs(): number;
  grantCredits(n: number): void;
}

const URL = (features: string, quality = 'low') => `/?debug=1&quality=${quality}${features ? `&features=${features}` : ''}`;
/** Run `fn` against the page's debug handle (window.__machzero). */
const dbg = <T>(page: Page, fn: (d: Debug) => T) => page.evaluate(`(${fn.toString()})(window.__machzero)`) as Promise<T>;
const screen = (page: Page) => page.locator('[data-screen]');
const profile = (page: Page) => page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.app.activeProfile.value!);
const action = (page: Page) => page.locator('[data-action]');
const card = (page: Page, key: string) => page.locator(`[data-part="${key}"]`);
const frames = (page: Page) => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** A new pilot with `credits`, then the garage. */
async function toHangar(page: Page, features: string, credits = 2000, quality = 'low'): Promise<void> {
  await page.goto(URL(features, quality));
  await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
  await page.evaluate((n) => {
    const d = (window as unknown as { __machzero: Debug }).__machzero;
    d.app.createProfile('HANGAR', 3, 'rookie');
    d.grantCredits(n);
  }, credits);
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
  await page.getByRole('button', { name: /^GARAGE/ }).click();
  await expect(page.locator('[data-hangar]')).toBeVisible();
}

/** The leader lines as drawn: slot, visible, end point (x2, y2) in the view's pixels; and the view's size. */
const lines = (page: Page) =>
  page.evaluate(() => {
    const v = document.querySelector('[data-hangar] [data-preview]')!.getBoundingClientRect();
    return {
      w: v.width,
      h: v.height,
      lines: [...document.querySelectorAll<SVGGElement>('[data-line]')].map((g) => {
        const l = g.querySelector('line')!;
        return { slot: g.getAttribute('data-line')!, visible: g.getAttribute('visibility') === 'visible', x: l.x2.baseVal.value, y: l.y2.baseVal.value };
      }),
    };
  });

test.describe('wide (1280 × 800)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('preview, buy and fit a part, switch ship, paint, persist, race with it (garage.spec ported)', async ({ page }) => {
    const errors = collectErrors(page);
    await toHangar(page, 'none');
    await expect(page.locator('[data-hangar]')).toHaveAttribute('data-layout', 'wide');
    await expect(page.locator('.mzu-credits')).toHaveText('2,000');
    await expect.poll(() => dbg(page, (d) => Boolean(d.app.graphics.preview?.model && d.app.graphics.previewEl))).toBe(true);
    // The garage opens on the spinning showroom (no focus); with the expansion off (`none`, 2.0's garage) there is no
    // Aero and no B part. The wide test below has them with it on.
    expect(await dbg(page, (d) => d.app.graphics.preview?.focus ?? null)).toBeNull();
    await expect(page.locator('[data-chip]')).toHaveCount(4);
    await expect(page.locator('[data-chip="aero"]')).toHaveCount(0);
    await expect(page.locator('[data-part$="b"]')).toHaveCount(0);
    await expect(action(page)).toHaveText('PICK A PART TO PREVIEW');
    await expect(action(page)).toBeDisabled();

    // Engine: Mk III previews on a click (the bars and the label follow), and the action is BUY & FIT · 1,500.
    await page.locator('[data-chip="engine"]').click();
    await card(page, '2a').click();
    await expect(card(page, '2a')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('[data-preview-label]')).toHaveText('Preview: MK III VELOCITY');
    await expect(page.locator('[data-stat="speed"] [data-delta]')).not.toHaveText('');
    await expect(action(page)).toHaveText('BUY & FIT · 1,500');
    await expect(action(page)).toBeFocused();
    await action(page).click();
    const dialog = page.getByRole('alertdialog');
    await expect(dialog).toContainText('1,500 credits');
    await expect(dialog.getByRole('button', { name: /BUY/ })).toBeFocused();
    // Escape: the dialog closes and the preview stays; again: the preview goes; the garage stays.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(card(page, '2a')).toHaveAttribute('aria-pressed', 'true');
    await expect(action(page)).toBeFocused();
    expect((await profile(page)).credits).toBe(2000);
    await page.keyboard.press('Escape');
    await expect(card(page, '2a')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-preview-label]')).toHaveText('As fitted');
    await expect(screen(page)).toHaveAttribute('data-screen', 'garage');

    // Buy it: 2,000 → 500, fitted.
    await card(page, '2a').click();
    await action(page).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /BUY/ }).click();
    await expect(page.locator('.mzu-credits')).toHaveText('500');
    await expect(card(page, '2a')).toHaveAttribute('data-state', 'fitted');
    await expect(card(page, '2a')).toContainText('FITTED');
    // Prototype is out of reach: NEED 2,700 MORE, no dialog.
    await card(page, '3a').click();
    await expect(action(page)).toHaveText('NEED 2,700 MORE');
    await expect(action(page)).toBeFocused();
    await page.keyboard.press('Enter'); // aria-disabled, not disabled: it still answers, with a hint
    await expect(page.getByText('Win races to earn 2,700 more credits.')).toBeVisible();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Stock is owned: refitting it is free and immediate (no dialog), and Mk III stays owned.
    await card(page, '0').click();
    await expect(action(page)).toHaveText('FIT STOCK');
    await action(page).click();
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(card(page, '0')).toHaveAttribute('data-state', 'fitted');
    await expect(card(page, '2a')).toHaveAttribute('data-state', 'owned');
    await card(page, '2a').click();
    await expect(action(page)).toHaveText('FIT MK III VELOCITY');
    await action(page).click();
    await expect(card(page, '2a')).toHaveAttribute('data-state', 'fitted');
    expect((await profile(page)).credits).toBe(500);

    // The switcher: ‹ COMET › → BASTION (free, like today's SHIP tab).
    for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Next ship' }).click();
    await expect(page.locator('[data-ship-name]')).toHaveText('BASTION');
    await expect(page.locator('.mzh-switch-label')).toHaveText('HEAVY · 6 OF 6');

    // Paint: lime body and the BOLT decal, applied live.
    await page.getByRole('tab', { name: 'PAINT' }).click();
    await page.getByRole('radiogroup', { name: 'BODY colour' }).getByRole('radio', { name: '#7dff3a' }).click();
    await page.getByRole('radio', { name: /BOLT/ }).click();
    const p = await profile(page);
    expect(p.loadout).toMatchObject({ chassisId: 'bastion', parts: { engine: 2 }, livery: { primary: 0x7dff3a, decal: 5 } });

    // Back to the menu; the turntable stops drawing.
    await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
    expect(await dbg(page, (d) => d.app.graphics.previewEl)).toBeNull();

    // Reload: everything persisted.
    await page.reload();
    await expect(screen(page)).toHaveAttribute('data-screen', 'menu', { timeout: 60_000 });
    await expect(page.getByRole('button', { name: /^GARAGE/ })).toContainText('BASTION · 500 CREDITS');
    expect((await profile(page)).owned.engine).toEqual(['0', '2a']);

    // The race uses the garage loadout.
    await page.getByRole('button', { name: /^WORLD TOUR/ }).click();
    await page.locator('[data-planet="neon-bay"]').click();
    await page.locator('[data-tour-race]').click();
    await expect.poll(() => dbg(page, (d) => d.race?.state), { timeout: 60_000 }).toMatch(/countdown|racing/);
    const ship = await dbg(page, (d) => d.ships![0].def.loadout);
    expect(ship).toMatchObject({ chassisId: 'bastion', parts: { engine: 2 }, livery: { decal: 5 } });

    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('with the expansion: five chips and the B parts; the lines track the parts; a chip poses the ship', async ({ page }) => {
    const errors = collectErrors(page);
    await toHangar(page, 'expansion');
    await expect(page.locator('[data-chip]')).toHaveCount(5);
    await expect(card(page, '2b')).toContainText('MK III SPRINT');
    await expect(card(page, '1b')).toBeVisible();

    // Each chip poses the ship on its slot (the yaw converges to the pose) and highlights it.
    for (const slot of ['aero', 'hull', 'engine'] as const) {
      await page.locator(`[data-chip="${slot}"]`).click();
      await expect(page.locator(`[data-chip="${slot}"]`)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator(`[data-line="${slot}"]`)).toHaveClass(/\bon\b/);
      await expect.poll(() => dbg(page, (d) => d.app.graphics.preview?.focus ?? null)).toBe(slot);
      const pose = POSES[slot].yaw;
      await expect.poll(async () => Math.abs(wrapAngle((await dbg(page, (d) => d.app.graphics.preview!.view.yaw)) - pose)), { timeout: 20_000 }).toBeLessThan(0.05);
    }

    // Posed on the hull: the five lines end inside the stage.
    await page.locator('[data-chip="hull"]').click();
    await expect.poll(async () => Math.abs(wrapAngle((await dbg(page, (d) => d.app.graphics.preview!.view.yaw)) - POSES.hull.yaw)), { timeout: 20_000 }).toBeLessThan(0.05);
    await frames(page);
    const at = await lines(page);
    expect(at.lines.map((l) => l.slot)).toEqual(['engine', 'booster', 'stabilizer', 'hull', 'aero']);
    for (const l of at.lines) {
      expect(l.visible, `${l.slot} line shown`).toBe(true);
      expect(l.x, l.slot).toBeGreaterThanOrEqual(0);
      expect(l.x, l.slot).toBeLessThanOrEqual(at.w);
      expect(l.y, l.slot).toBeGreaterThanOrEqual(0);
      expect(l.y, l.slot).toBeLessThanOrEqual(at.h);
    }
    // Turn the ship: the end points move with it.
    await dbg(page, (d) => d.app.orbitShipPreview(0.9, 0, 0));
    await frames(page);
    await frames(page);
    const turned = await lines(page);
    const moved = turned.lines.filter((l, i) => Math.hypot(l.x - at.lines[i].x, l.y - at.lines[i].y) > 4);
    expect(moved.length).toBeGreaterThanOrEqual(4);

    // PAINT clears the focus (the showroom spins); back on UPGRADES the pick poses it again.
    await page.getByRole('tab', { name: 'PAINT' }).click();
    await expect.poll(() => dbg(page, (d) => d.app.graphics.preview?.focus ?? null)).toBeNull();
    await page.getByRole('tab', { name: 'UPGRADES' }).click();
    await expect.poll(() => dbg(page, (d) => d.app.graphics.preview?.focus ?? null)).toBe('hull');

    expect(errors, errors.join('\n')).toEqual([]);
  });
});

/**
 * Where each shown line meets the page (IMPLEMENTATION §HR): its end against its part's anchor (the turntable's own
 * projection, on the view), and its start against its chip's nearer edge, in page pixels. Read in one go, so the
 * lines and the anchors are the same frame's.
 */
const onParts = (page: Page) =>
  page.evaluate((slots) => {
    const a = (window as unknown as { __machzero: Debug }).__machzero.app.graphics.preview!.anchors;
    const v = document.querySelector('[data-hangar] [data-preview]')!.getBoundingClientRect();
    const svg = document.querySelector('[data-hangar] .mzh-lines')!.getBoundingClientRect();
    return [...document.querySelectorAll<SVGGElement>('[data-line]')]
      .filter((g) => g.getAttribute('visibility') === 'visible')
      .map((g) => {
        const slot = g.getAttribute('data-line')!;
        const l = g.querySelector('line')!;
        const k = slots.indexOf(slot) * 3;
        const chip = document.querySelector(`[data-chip="${slot}"]`)!.getBoundingClientRect();
        const x1 = svg.left + l.x1.baseVal.value;
        const y1 = svg.top + l.y1.baseVal.value;
        return {
          slot,
          end: Math.hypot(svg.left + l.x2.baseVal.value - (v.left + a[k]), svg.top + l.y2.baseVal.value - (v.top + a[k + 1])),
          start: Math.min(Math.abs(x1 - chip.right), Math.abs(x1 - chip.left), Math.abs(y1 - chip.top)),
        };
      });
  }, [...PART_SLOTS] as string[]);

for (const size of [
  { width: 956, height: 440 },
  { width: 852, height: 393 },
  { width: 1280, height: 800 },
] as const) {
  test(`the lines end on their parts and start on their chips at ${size.width} × ${size.height} (IMPLEMENTATION §HR)`, async ({ page }) => {
    await page.setViewportSize(size);
    const errors = collectErrors(page);
    await toHangar(page, 'expansion');
    for (const slot of ['booster', 'hull', 'engine'] as const) {
      await page.locator(`[data-chip="${slot}"]`).click();
      await expect.poll(async () => Math.abs(wrapAngle((await dbg(page, (d) => d.app.graphics.preview!.view.yaw)) - POSES[slot].yaw)), { timeout: 20_000 }).toBeLessThan(0.05);
      await frames(page);
      const at = await onParts(page);
      expect(at.length, `${slot}: lines shown`).toBeGreaterThanOrEqual(3);
      for (const l of at) {
        expect(l.end, `${slot} pose: the ${l.slot} line ends on its part`).toBeLessThan(1.5);
        expect(l.start, `${slot} pose: the ${l.slot} line starts on its chip`).toBeLessThan(1.5);
      }
    }
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

/** The view's and the panel's boxes, and the window's height. */
const boxes = (page: Page) =>
  page.evaluate(() => {
    const r = (s: string) => {
      const e = document.querySelector<HTMLElement>(s);
      if (!e || e.offsetParent === null) return null;
      const b = e.getBoundingClientRect();
      return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.width, height: b.height };
    };
    return { innerHeight, view: r('[data-hangar] [data-preview]')!, panel: r('[data-hangar] .mzh-panel'), perf: r('[data-hangar] .mzh-perf'), chips: r('[data-hangar] .mzh-chips') };
  });

for (const size of [
  { width: 852, height: 393 },
  { width: 956, height: 440 },
] as const) {
  test.describe(`room for the ship on the phone at ${size.width} × ${size.height} (IMPLEMENTATION §HR)`, () => {
    test.use({ viewport: size, hasTouch: true, isMobile: true });

    test('UPGRADES frames the ship closer; PAINT and ITEMS put the ship beside the panel; FULL VIEW gives it the screen', async ({ page }) => {
      const errors = collectErrors(page);
      await toHangar(page, 'expansion');
      await expect(page.locator('[data-hangar]')).toHaveAttribute('data-layout', 'compact');
      await frames(page);
      // A short view: the camera comes in on top of the player's zoom (×1.3 at least).
      const extra = await dbg(page, (d) => d.app.graphics.preview!.cameraZoom - d.app.graphics.preview!.view.zoom);
      expect(extra).toBeGreaterThan(0.26);

      for (const tab of ['PAINT', 'ITEMS']) {
        await page.getByRole('tab', { name: tab }).tap();
        await frames(page);
        const b = await boxes(page);
        expect(b.view.height, `${tab}: the ship's view height`).toBeGreaterThanOrEqual(0.6 * b.innerHeight);
        expect(b.panel!.left, `${tab}: the panel sits right of the ship`).toBeGreaterThanOrEqual(b.view.right - 1);
        expect(b.chips, `${tab}: no chips`).toBeNull();
        expect(b.perf, `${tab}: no bars`).toBeNull();
        await expect(page.locator('[data-line][visibility="visible"]')).toHaveCount(0);
        expect(await tooSmall(page), tab).toEqual([]);
        expect(await sideways(page), `${tab} sideways`).toBeLessThanOrEqual(0);
      }
      // The paint still works beside the ship.
      await page.getByRole('tab', { name: 'PAINT' }).tap();
      await page.getByRole('radiogroup', { name: 'BODY colour' }).getByRole('radio', { name: '#ff2bd6' }).tap();
      expect((await profile(page)).loadout.livery.primary).toBe(0xff2bd6);

      // FULL VIEW on UPGRADES: the panel and the bars go, the ship takes the screen, the lines still meet their parts.
      await page.getByRole('tab', { name: 'UPGRADES' }).tap();
      const before = (await boxes(page)).view;
      const full = page.locator('[data-full-toggle]');
      await expect(full).toHaveAttribute('aria-pressed', 'false');
      await full.tap();
      await expect(full).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[data-hangar]')).toHaveAttribute('data-full', '');
      await frames(page);
      let b = await boxes(page);
      expect(b.panel).toBeNull();
      expect(b.perf).toBeNull();
      expect(b.view.height).toBeGreaterThanOrEqual(0.75 * b.innerHeight);
      expect(b.view.width).toBeGreaterThan(before.width);
      await page.locator('[data-chip="hull"]').tap();
      await expect.poll(async () => Math.abs(wrapAngle((await yaw(page)) - POSES.hull.yaw)), { timeout: 20_000 }).toBeLessThan(0.05);
      await frames(page);
      const at = await onParts(page);
      expect(at.length).toBeGreaterThanOrEqual(3);
      for (const l of at) expect(l.end, `full view: the ${l.slot} line ends on its part`).toBeLessThan(1.5);
      expect(await tooSmall(page), 'full view').toEqual([]);
      expect(await sideways(page), 'full view sideways').toBeLessThanOrEqual(0);
      // A drag on the big view still turns the ship.
      const c = { x: b.view.left + b.view.width * 0.6, y: b.view.top + b.view.height * 0.5 };
      const y0 = await yaw(page);
      await (await fingers(page)).drag(c, { x: c.x + 120, y: c.y }, 10);
      expect(Math.abs((await yaw(page)) - y0)).toBeGreaterThan(0.5);
      // Escape (Ⓑ) leaves FULL VIEW before it leaves the garage; the button does too.
      await page.keyboard.press('Escape');
      await expect(page.locator('[data-hangar]')).not.toHaveAttribute('data-full', '');
      await expect(screen(page)).toHaveAttribute('data-screen', 'garage');
      b = await boxes(page);
      expect(b.panel).not.toBeNull();
      await full.tap();
      await full.tap();
      await expect(page.locator('[data-hangar]')).not.toHaveAttribute('data-full', '');
      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
}

/** Every button, tab, radio and input that is smaller than 44 × 44 points (touch.spec's check). */
const tooSmall = async (page: Page) => {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
  return page.evaluate(() => {
    const out: string[] = [];
    for (const el of document.querySelectorAll<HTMLElement>('button, [role=tab], [role=radio], input')) {
      if (el instanceof HTMLInputElement && (el.type === 'file' || el.type === 'hidden')) continue;
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      if (r.width === 0 || r.height === 0 || st.visibility === 'hidden' || el.closest('[hidden]')) continue;
      if (r.width < 43.5 || r.height < 43.5) out.push(`${(el.getAttribute('aria-label') ?? el.textContent ?? el.className).trim().slice(0, 30)} (${r.width.toFixed(0)}×${r.height.toFixed(0)})`);
    }
    return out;
  });
};

/** Nothing scrolls the page sideways. */
const sideways = (page: Page) => page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth) - innerWidth);

/** Raw CDP touches (Chromium turns them into touch pointer events): one finger, or two for a pinch. */
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  type Pt = { x: number; y: number };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: Pt[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i + 1 })) });
  return {
    async drag(from: Pt, to: Pt, steps = 8) {
      await send('touchStart', [from]);
      for (let i = 1; i <= steps; i++) await send('touchMove', [{ x: from.x + ((to.x - from.x) * i) / steps, y: from.y + ((to.y - from.y) * i) / steps }]);
      await send('touchEnd', []);
    },
    async pinch(c: Pt, from: number, to: number, steps = 8) {
      const at = (d: number): Pt[] => [
        { x: c.x - d / 2, y: c.y },
        { x: c.x + d / 2, y: c.y },
      ];
      await send('touchStart', at(from));
      for (let i = 1; i <= steps; i++) await send('touchMove', at(from + ((to - from) * i) / steps));
      await send('touchEnd', []);
    },
  };
}

const yaw = (page: Page) => dbg(page, (d) => d.app.graphics.preview!.view.yaw);
const zoom = (page: Page) => dbg(page, (d) => d.app.graphics.preview!.view.zoom);

for (const size of [
  { width: 956, height: 440, layout: 'compact' },
  { width: 1180, height: 820, layout: 'wide' },
] as const) {
  test.describe(`touch at ${size.width} × ${size.height}`, () => {
    test.use({ viewport: { width: size.width, height: size.height }, hasTouch: true, isMobile: true });

    test('targets ≥ 44 points on every tab, no sideways scroll; buy and paint by taps; drag, pinch and chip taps', async ({ page }) => {
      const errors = collectErrors(page);
      await toHangar(page, 'expansion');
      const hangar = page.locator('[data-hangar]');
      await expect(hangar).toHaveAttribute('data-layout', size.layout);
      for (const tab of ['UPGRADES', 'PAINT', 'ITEMS']) {
        await page.getByRole('tab', { name: tab }).tap();
        await expect(hangar).toHaveAttribute('data-tab', tab.toLowerCase());
        expect(await tooSmall(page), `${tab} at ${size.width}`).toEqual([]);
        expect(await sideways(page), `${tab} sideways`).toBeLessThanOrEqual(0);
      }
      await page.getByRole('tab', { name: 'UPGRADES' }).tap();
      // A preview too: CANCEL and the action button sit in the same row.
      await page.locator('[data-chip="booster"]').tap();
      await card(page, '1b').tap();
      expect(await tooSmall(page), 'with a preview').toEqual([]);
      expect(await sideways(page)).toBeLessThanOrEqual(0);
      await page.getByRole('button', { name: 'CANCEL' }).tap();

      // Compact: the path scrolls sideways to PROTOTYPE by a drag.
      if (size.layout === 'compact') {
        const path = page.locator('.mzh-path');
        const box = (await path.boundingBox())!;
        const proto = card(page, '3a');
        const inView = async () => {
          const b = (await proto.boundingBox())!;
          return b.x >= box.x - 1 && b.x + b.width <= box.x + box.width + 1;
        };
        expect(await inView()).toBe(false);
        const f = await fingers(page);
        for (let i = 0; i < 3 && !(await inView()); i++) await f.drag({ x: box.x + box.width - 20, y: box.y + box.height / 2 }, { x: box.x + 20, y: box.y + box.height / 2 }, 12);
        await expect.poll(inView).toBe(true);
        expect(await sideways(page)).toBeLessThanOrEqual(0);
      }

      // A purchase by taps alone: Engine Mk II Sprint for 600.
      await page.locator('[data-chip="engine"]').tap();
      await card(page, '1b').tap();
      await expect(action(page)).toHaveText('BUY & FIT · 600');
      await action(page).tap();
      await page.getByRole('alertdialog').getByRole('button', { name: /BUY/ }).tap();
      await expect(page.locator('.mzu-credits')).toHaveText('1,400');
      await expect(card(page, '1b')).toHaveAttribute('data-state', 'fitted');
      // A livery change by taps.
      await page.getByRole('tab', { name: 'PAINT' }).tap();
      await page.getByRole('radiogroup', { name: 'BODY colour' }).getByRole('radio', { name: '#ff2bd6' }).tap();
      expect((await profile(page)).loadout.livery.primary).toBe(0xff2bd6);
      await page.getByRole('tab', { name: 'UPGRADES' }).tap();

      // Drag turns the ship and pinch zooms it, starting on the ship (off the chips).
      const view = (await page.locator('[data-hangar] [data-preview]').boundingBox())!;
      const c = { x: view.x + view.width * 0.6, y: view.y + view.height * 0.5 };
      const f = await fingers(page);
      const y0 = await yaw(page);
      await f.drag(c, { x: c.x + 120, y: c.y }, 10);
      expect(Math.abs((await yaw(page)) - y0)).toBeGreaterThan(0.5);
      const z0 = await zoom(page);
      await f.pinch(c, 60, 200, 10);
      expect(await zoom(page)).toBeGreaterThan(z0 + 0.05);

      // A drag that starts on a chip is a tap on the chip, not an orbit: posed on Hull, the yaw stays at the pose.
      await page.locator('[data-chip="hull"]').tap();
      await expect.poll(async () => Math.abs(wrapAngle((await yaw(page)) - POSES.hull.yaw)), { timeout: 20_000 }).toBeLessThan(0.05);
      const chip = (await page.locator('[data-chip="stabilizer"]').boundingBox())!;
      await f.drag({ x: chip.x + chip.width / 2, y: chip.y + chip.height / 2 }, { x: chip.x + chip.width / 2 + 150, y: chip.y + chip.height / 2 }, 10);
      await frames(page);
      expect(Math.abs(wrapAngle((await yaw(page)) - POSES.hull.yaw))).toBeLessThan(0.05);

      expect(errors, errors.join('\n')).toEqual([]);
    });
  });
}

/** Is focus on an element matching `selector`? */
const focusedIs = (page: Page, selector: string) => page.evaluate((s) => document.activeElement?.matches(s) ?? false, selector);

/** Press `button` until focus lands on `selector` (at most `max` presses). */
async function padTo(page: Page, button: number, selector: string, max = 10): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (await focusedIs(page, selector)) return;
    await padPress(page, button);
  }
  if (!(await focusedIs(page, selector))) {
    const at = await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120));
    throw new Error(`pad did not reach ${selector} (focus on ${at})`);
  }
}

test.describe('pad and keyboard (1280 × 800)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the d-pad walks chips, tabs, cards and buttons; Ⓐ previews, fits and buys; the Ⓑ chain; LT / RT switch ship', async ({ page }) => {
    const errors = collectErrors(page);
    await installPad(page);
    await toHangar(page, 'expansion');
    // Chips, then tabs, then cards, by the d-pad.
    await padTo(page, PAD.DOWN, '[data-chip="hull"]');
    await padTo(page, PAD.LEFT, '[data-chip="booster"]');
    await padTo(page, PAD.UP, '[data-chip="engine"]');
    await padPress(page, PAD.A);
    await expect(page.locator('[data-chip="engine"]')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => dbg(page, (d) => d.app.graphics.preview?.focus ?? null)).toBe('engine');
    await padTo(page, PAD.DOWN, '[role=tab]');
    await expect(page.getByRole('tab', { name: 'UPGRADES' })).toBeFocused();
    await padTo(page, PAD.DOWN, '[data-part]');
    await padTo(page, PAD.RIGHT, '[data-part="1a"]');
    await padTo(page, PAD.DOWN, '[data-part="1b"]');
    await padTo(page, PAD.RIGHT, '[data-part="2b"]');

    // Ⓐ on a card previews it and focuses the action; Ⓐ opens the dialog with BUY focused.
    await padPress(page, PAD.A);
    await expect(card(page, '2b')).toHaveAttribute('aria-pressed', 'true');
    await expect(action(page)).toBeFocused();
    await expect(action(page)).toHaveText('BUY & FIT · 1,500');
    await padPress(page, PAD.A);
    const dialog = page.getByRole('alertdialog');
    await expect(dialog.getByRole('button', { name: /BUY/ })).toBeFocused();
    // Ⓑ: the dialog closes, the preview stays; Ⓑ again: the preview goes.
    await padPress(page, PAD.B);
    await expect(dialog).toHaveCount(0);
    await expect(card(page, '2b')).toHaveAttribute('aria-pressed', 'true');
    await padPress(page, PAD.B);
    await expect(card(page, '2b')).toHaveAttribute('aria-pressed', 'false');
    await expect(screen(page)).toHaveAttribute('data-screen', 'garage');

    // Ⓐ Ⓐ Ⓐ buys through the dialog.
    await card(page, '2b').focus();
    await padPress(page, PAD.A);
    await padPress(page, PAD.A);
    await padPress(page, PAD.A);
    await expect(page.locator('.mzu-credits')).toHaveText('500');
    await expect(card(page, '2b')).toHaveAttribute('data-state', 'fitted');
    await expect(card(page, '2b')).toBeFocused();
    // Ⓐ Ⓐ fits an owned part (Stock): no dialog.
    await padTo(page, PAD.LEFT, '[data-part="0"]');
    await padPress(page, PAD.A);
    await expect(action(page)).toHaveText('FIT STOCK');
    await padPress(page, PAD.A);
    await expect(page.getByRole('alertdialog')).toHaveCount(0);
    await expect(card(page, '0')).toHaveAttribute('data-state', 'fitted');

    // LT / RT switch the ship, wrapping both ways.
    const ship = page.locator('[data-ship-name]');
    await padPress(page, PAD.RT);
    await expect(ship).toHaveText('ARROW');
    await padPress(page, PAD.LT);
    await padPress(page, PAD.LT);
    await padPress(page, PAD.LT);
    await expect(ship).toHaveText('DART');
    await padPress(page, PAD.LT);
    await expect(ship).toHaveText('BASTION');
    await padPress(page, PAD.RT);
    await expect(ship).toHaveText('DART');

    // Ⓑ with nothing previewed leaves the garage.
    await padPress(page, PAD.B);
    await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
    expect(await dbg(page, (d) => d.app.graphics.previewEl)).toBeNull();
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('the keyboard does the same with Enter and Escape', async ({ page }) => {
    const errors = collectErrors(page);
    await toHangar(page, '');
    await page.locator('[data-chip="hull"]').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-chip="hull"]')).toHaveAttribute('aria-pressed', 'true');
    await card(page, '1a').focus();
    await page.keyboard.press('Enter');
    await expect(action(page)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alertdialog').getByRole('button', { name: /BUY/ })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.mzu-credits')).toHaveText('1,400');
    await expect(card(page, '1a')).toHaveAttribute('data-state', 'fitted');
    // Escape: preview → garage.
    await card(page, '0').focus();
    await page.keyboard.press('Enter');
    await expect(action(page)).toHaveText('FIT STOCK');
    await page.keyboard.press('Escape');
    await expect(action(page)).toHaveText('PICK A PART TO PREVIEW');
    await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('ITEMS by pad (the garage half of items.spec)', async ({ page }) => {
    const errors = collectErrors(page);
    await installPad(page);
    await toHangar(page, '', 1000);
    await page.getByRole('tab', { name: 'ITEMS' }).focus();
    await padPress(page, PAD.A);
    await expect(page.locator('[data-item]')).toHaveCount(3);
    for (const kind of ['shield', 'mine']) {
      for (let i = 0; i < 10; i++) {
        const on = await page.evaluate((k) => document.activeElement?.closest(`[data-item="${k}"]`) !== null && document.activeElement?.tagName === 'BUTTON', kind);
        if (on) break;
        await padPress(page, PAD.DOWN);
      }
      await padPress(page, PAD.A);
    }
    await expect.poll(() => profile(page).then((p) => (p as unknown as { items: Record<string, number> }).items)).toEqual({ emp: 0, shield: 1, mine: 1 });
    expect((await profile(page)).credits).toBe(1000 - 300 - 350);
    await expect(page.locator('[data-item="emp"] button')).toHaveText('SLOTS FULL');
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test.describe('comfort', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('reduced motion: a pick reaches the pose on the next frame', async ({ page }) => {
    const errors = collectErrors(page);
    await toHangar(page, 'expansion');
    await dbg(page, (d) => ((d.app as unknown as { settings: { reducedMotion: { value: boolean } } }).settings.reducedMotion.value = true));
    for (const slot of ['aero', 'booster', 'stabilizer'] as const) {
      await page.locator(`[data-chip="${slot}"]`).click();
      await frames(page);
      expect(Math.abs(wrapAngle((await yaw(page)) - POSES[slot].yaw)), slot).toBeLessThan(1e-3);
      expect(await dbg(page, (d) => d.app.graphics.preview!.view.pitch)).toBeCloseTo(POSES[slot].pitch, 5);
    }
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('colour-blind mode: the deltas use its good and bad colours with ▲ / ▼; B pips are striped', async ({ page }) => {
    const errors = collectErrors(page);
    await toHangar(page, 'expansion', 5000);
    await dbg(page, (d) => ((d.app as unknown as { settings: { colorBlind: { value: boolean } } }).settings.colorBlind.value = true));
    await expect(page.locator('html')).toHaveClass(/\bmz-cb\b/);
    await page.locator('[data-chip="stabilizer"]').click();
    await card(page, '3a').click();
    const speed = page.locator('[data-stat="speed"] .mzh-delta');
    const handling = page.locator('[data-stat="handling"] .mzh-delta');
    await expect(speed).toContainText('▼');
    await expect(handling).toContainText('▲');
    expect(await speed.evaluate((e) => getComputedStyle(e).color)).toBe('rgb(255, 106, 0)'); // --mz-bad in colour-blind mode
    expect(await handling.evaluate((e) => getComputedStyle(e).color)).toBe('rgb(61, 155, 255)'); // --mz-good
    // A B part's pips carry the stripe, not only the colour.
    await page.locator('[data-chip="engine"]').click();
    await card(page, '2b').click();
    await action(page).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /BUY/ }).click();
    await expect(page.locator('[data-chip="engine"] .mzh-pip.striped')).toHaveCount(3);
    await expect(page.locator('[data-chip="booster"] .mzh-pip.striped')).toHaveCount(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('HUD SIZE extra large at 1180 × 820: the compact layout, nothing overlaps', async ({ page }) => {
    await page.setViewportSize({ width: 1180, height: 820 });
    const errors = collectErrors(page);
    await toHangar(page, 'expansion');
    await dbg(page, (d) => ((d.app as unknown as { settings: { hudSize: { value: string } } }).settings.hudSize.value = 'xl'));
    await expect(page.locator('[data-hangar]')).toHaveAttribute('data-layout', 'compact');
    await page.locator('[data-chip="engine"]').click();
    await card(page, '1b').click();
    const overlaps = await page.evaluate(() => {
      const els = [...document.querySelectorAll<HTMLElement>('[data-hangar] button')].filter((e) => e.getClientRects().length > 0);
      const path = document.querySelector('.mzh-path')!.getBoundingClientRect();
      const out: string[] = [];
      const rects = els.map((e) => ({ e, r: e.getBoundingClientRect() }));
      for (let i = 0; i < rects.length; i++)
        for (let j = i + 1; j < rects.length; j++) {
          const a = rects[i].r;
          const b = rects[j].r;
          // Cards scrolled out of the path's box are clipped, not drawn over anything.
          const clipped = (x: DOMRect, e: HTMLElement) => e.closest('.mzh-path') && (x.right <= path.left || x.left >= path.right);
          if (clipped(a, rects[i].e) || clipped(b, rects[j].e)) continue;
          if (a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) out.push(`${rects[i].e.textContent?.trim().slice(0, 20)} × ${rects[j].e.textContent?.trim().slice(0, 20)}`);
        }
      return out;
    });
    expect(overlaps).toEqual([]);
    expect(await tooSmall(page)).toEqual([]);
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});
// §G G1 step 11: the render matrix (garage.spec's, ported in G3 step 5). Every chassis × tier × variant renders in the hangar with the lines
// drawn to every slot and a highlight on, the shader programs do not rise while focus and highlights cycle, and
// cycling ships does not grow GPU memory.
for (const quality of ['low', 'med', 'high'] as const) {
  test(`the hangar renders every chassis, part tier and variant with lines and highlights on ${quality}`, async ({ page }) => {
    test.setTimeout(300_000); // + garage.spec's race on the preset
    const errors = collectErrors(page);
    await page.goto(URL('expansion', quality));
    await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
    await page.evaluate(() => {
      const d = (window as unknown as { __machzero: Debug & { app: { buyPart(s: string, t: number, v?: string): string } } }).__machzero;
      d.app.createProfile('PARTS', 2, 'classic');
      d.grantCredits(200_000);
      for (const t of [1, 2, 3]) {
        for (const s of ['engine', 'booster', 'stabilizer', 'hull']) for (const v of ['a', 'b']) d.app.buyPart(s, t, v);
        d.app.buyPart('aero', t);
      }
    });
    const owned = (await profile(page)).owned;
    for (const s of ['engine', 'booster', 'stabilizer', 'hull']) expect(owned[s]).toEqual(['0', '1a', '1b', '2a', '2b', '3a', '3b']);
    expect(owned.aero).toEqual(['0', '1a', '2a', '3a']);
    await page.getByRole('button', { name: /^GARAGE/ }).click();
    await expect(screen(page)).toHaveAttribute('data-screen', 'garage');
    await expect(page.locator('[data-hangar]')).toBeVisible();
    const slots = ['engine', 'booster', 'stabilizer', 'hull', 'aero'] as const;
    let base = 0;
    let n = 0;
    for (const id of ['dart', 'wisp', 'comet', 'arrow', 'titan', 'bastion']) {
      for (const tier of [0, 1, 2, 3]) {
        for (const variant of tier === 0 ? ['a'] : ['a', 'b']) {
          const fitted = await page.evaluate(
            ([c, t, v]) => {
              const d = (window as unknown as { __machzero: { app: { selectChassis(c: string): void; equipPart(s: string, t: number, v?: string): boolean } } }).__machzero;
              d.app.selectChassis(c as string);
              const ok = ['engine', 'booster', 'stabilizer', 'hull'].map((s) => d.app.equipPart(s, t as number, v as string));
              return [...ok, d.app.equipPart('aero', t as number)].every(Boolean);
            },
            [id, tier, variant] as const,
          );
          expect(fitted, `${id} tier ${tier} variant ${variant} fits`).toBe(true);
          // A highlight on (a different slot each fit), then a drawn frame with a line to every slot.
          const slot = slots[n++ % slots.length];
          await page.locator(`[data-chip="${slot}"]`).click();
          await expect.poll(() => dbg(page, (d) => d.app.graphics.preview?.focus ?? null)).toBe(slot);
          await frames(page);
          const drawn = await lines(page);
          expect(drawn.lines.filter((l) => l.visible).map((l) => l.slot), `${id} ${tier}${variant} lines`).toEqual([...slots]);
          // The first ship, fully cycled, has compiled every program the hangar needs.
          if (id === 'dart' && tier === 3 && variant === 'b') base = await dbg(page, (d) => d.programs());
        }
      }
      await expect(page.locator('[data-ship-name]')).toHaveText(id.toUpperCase());
    }
    for (const slot of slots) {
      await page.locator(`[data-chip="${slot}"]`).click();
      await frames(page);
    }
    expect(await dbg(page, (d) => d.programs()), 'programs after cycling focus and highlights').toBeLessThanOrEqual(base);
    // garage.spec's matrix, ported: the Aero chip and both lines of parts are on screen with the expansion on.
    await page.locator('[data-chip="aero"]').click();
    await expect(card(page, '3a')).toHaveAttribute('data-state', 'fitted');
    await page.locator('[data-chip="engine"]').click();
    await expect(card(page, '1b')).toBeVisible();
    await expect(card(page, '1b').locator('.mzh-card-name')).toHaveText(/^MK II SPRINT/);
    await expect(card(page, '3b').locator('.mzh-card-name')).toHaveText(/^PROTOTYPE SPRINT/);
    await expect(card(page, '3b')).toHaveAttribute('data-state', 'fitted');
    expect(await dbg(page, (d) => Boolean(d.app.graphics.preview?.model))).toBe(true);
    // A race on this preset builds its rivals (merged parts, LOD1, lite materials on Low) without a console error.
    // Escape walks back (the focus, then the garage) to the menu.
    for (let i = 0; i < 3 && (await screen(page).getAttribute('data-screen')) !== 'menu'; i++) await page.keyboard.press('Escape');
    await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
    await page.getByRole('button', { name: /^WORLD TOUR/ }).click();
    await page.locator('[data-planet="neon-bay"]').click();
    await page.locator('[data-tour-race]').click();
    await expect.poll(() => dbg(page, (d) => d.race?.state), { timeout: 60_000 }).toMatch(/countdown|racing/);
    await frames(page);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

test('cycling ships in the hangar with a highlight on and a fit moment on each does not grow GPU memory', async ({ page }) => {
  const errors = collectErrors(page);
  await toHangar(page, 'expansion');
  await page.evaluate(() => (window as unknown as { __machzero: { app: { buyPart(s: string, t: number): string } } }).__machzero.app.buyPart('booster', 1));
  await page.locator('[data-chip="engine"]').click();
  await card(page, '2b').click(); // a preview, so the highlight follows the previewed part through the rebuilds
  const mem = () => dbg(page, (d) => d.memory());
  // G2: each ship also gets a fit (the booster, Stock and Mk I in turn), the fit moment armed as the Hangar does it.
  let tier = 0;
  const cycle = async () => {
    for (const id of ['dart', 'wisp', 'comet', 'arrow', 'titan', 'bastion']) {
      await page.evaluate((c) => (window as unknown as { __machzero: Debug }).__machzero.app.selectChassis(c), id);
      await frames(page);
      tier = 1 - tier;
      await page.evaluate((t) => {
        const a = (window as unknown as { __machzero: { app: { equipPart(s: string, t: number): boolean; fitShipPreview(s: string): void } } }).__machzero.app;
        if (a.equipPart('booster', t)) a.fitShipPreview('booster');
      }, tier);
      await frames(page);
      await expect(page.locator('[data-ship-name]')).toHaveText(id.toUpperCase());
    }
  };
  await cycle();
  const base = await mem();
  await cycle();
  await cycle();
  const after = await mem();
  expect(after.geometries).toBeLessThanOrEqual(base.geometries + 2);
  expect(after.textures).toBeLessThanOrEqual(base.textures + 2);
  expect(errors, errors.join('\n')).toEqual([]);
});

// ---- G2: the extras (IMPLEMENTATION §G decisions 13–15) ----

/**
 * Sample the display ship and its flame once per animation frame, for `ms` or until `starts` boost starts have been
 * seen (the preview's clock caps a frame at 0.1 s, so in a slow software renderer it runs behind the wall clock).
 */
const sampleRunUp = (page: Page, ms: number, starts = Infinity) =>
  page.evaluate(([span, want]) => {
    type Flame = { flameMat: { uniforms: { uLen: { value: number }; uFlare: { value: number } } }; ship: { status: string; boosting: boolean } };
    const d = (window as unknown as { __machzero: { app: { graphics: { preview: { model: Flame } } } } }).__machzero;
    const out: { status: string; boosting: boolean; uLen: number; uFlare: number }[] = [];
    let seen = 0;
    return new Promise<typeof out>((resolve) => {
      const t0 = performance.now();
      const tick = () => {
        const m = d.app.graphics.preview.model;
        const u = m.flameMat.uniforms;
        const prev = out.at(-1);
        out.push({ status: m.ship.status, boosting: m.ship.boosting, uLen: u.uLen.value, uFlare: u.uFlare.value });
        if (prev && !prev.boosting && m.ship.boosting) seen++;
        if (performance.now() - t0 < span && seen < want) requestAnimationFrame(tick);
        else resolve(out);
      };
      requestAnimationFrame(tick);
    });
  }, [ms, starts] as const);

test.describe('G2 extras (1280 × 800)', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('the run-up: ENGINE stretches the flame, BOOSTER boosts on a cycle with a flare at each start, HULL idles', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await toHangar(page, 'expansion');
    await expect.poll(() => dbg(page, (d) => Boolean(d.app.graphics.preview?.model))).toBe(true);
    // No focus on entry: the ship idles on the grid as today.
    const idle = await sampleRunUp(page, 600);
    expect(idle.every((s) => s.status === 'grid' && !s.boosting)).toBe(true);
    const idleLen = Math.max(...idle.map((s) => s.uLen));

    await page.locator('[data-chip="engine"]').click();
    await page.waitForTimeout(800); // the engine level eases up
    const engine = await sampleRunUp(page, 600);
    expect(engine.every((s) => s.status === 'racing' && !s.boosting)).toBe(true);
    expect(Math.min(...engine.map((s) => s.uLen))).toBeGreaterThan(idleLen);

    await page.locator('[data-chip="booster"]').click();
    const booster = await sampleRunUp(page, 30_000, 2); // two boost starts (a cycle is 3 s of preview time)
    expect(booster.some((s) => s.boosting)).toBe(true);
    expect(booster.some((s) => !s.boosting)).toBe(true);
    const starts = booster.map((s, i) => (s.boosting && i > 0 && !booster[i - 1].boosting ? i : -1)).filter((i) => i >= 0);
    expect(starts.length).toBeGreaterThanOrEqual(2);
    for (const i of starts) expect(booster[i].uFlare, `the flare at the boost start (frame ${i})`).toBeGreaterThan(0);

    await page.locator('[data-chip="hull"]').click();
    await page.waitForTimeout(800);
    const hull = await sampleRunUp(page, 600);
    expect(hull.every((s) => s.status === 'grid' && !s.boosting && s.uFlare === 0)).toBe(true);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  /** Sample the fit offset once per frame until it has been 0 for `rest` frames: [offset, the preview's dt]. */
  const sampleFit = (page: Page, rest = 10, ms = 8000) =>
    page.evaluate(
      ([restFrames, span]) => {
        const d = (window as unknown as { __machzero: { app: { graphics: { preview: { fitOffset: number } } } } }).__machzero;
        const out: [number, number][] = [];
        return new Promise<typeof out>((resolve) => {
          const t0 = performance.now();
          let last = t0;
          let zeros = 0;
          const tick = (now: number) => {
            const off = d.app.graphics.preview.fitOffset;
            out.push([off, Math.min(0.1, (now - last) / 1000)]); // the preview caps a frame at 0.1 s
            last = now;
            zeros = off === 0 ? zeros + 1 : 0;
            if (zeros < restFrames && now - t0 < span) requestAnimationFrame(tick);
            else resolve(out);
          };
          requestAnimationFrame(tick);
        });
      },
      [rest, ms] as const,
    );

  test('the fit moment: FIT and BUY slide the part in (seated within 0.7 s of preview time); a preview never animates', async ({ page }) => {
    const errors = collectErrors(page);
    await toHangar(page, 'expansion', 5000);
    await page.locator('[data-chip="engine"]').click();
    // A preview alone never animates.
    await card(page, '1a').click();
    await expect(page.locator('[data-preview-label]')).toHaveText(/^Preview:/);
    expect((await sampleFit(page, 20)).every(([o]) => o === 0)).toBe(true);
    // BUY & FIT, confirmed: the part starts out on the next frame and is seated within 0.7 s.
    await action(page).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /BUY/ }).click();
    let s = await sampleFit(page);
    expect(s[0][0], 'out from its socket on the first frame after the buy').toBeGreaterThan(0);
    let seatedAt = s.findIndex(([o]) => o === 0);
    expect(seatedAt).toBeGreaterThan(0);
    expect(s.slice(1, seatedAt + 1).reduce((t, [, dt]) => t + dt, 0)).toBeLessThanOrEqual(0.7);
    // Refit Stock (owned): FIT plays it too.
    await card(page, '0').click();
    await expect(action(page)).toHaveAttribute('data-action', 'fit');
    await action(page).click();
    s = await sampleFit(page);
    expect(s[0][0]).toBeGreaterThan(0);
    seatedAt = s.findIndex(([o]) => o === 0);
    expect(s.slice(1, seatedAt + 1).reduce((t, [, dt]) => t + dt, 0)).toBeLessThanOrEqual(0.7);
    expect((await profile(page)).loadout.parts.engine).toBe(0);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('the fit moment under reduced motion: no slide', async ({ page }) => {
    const errors = collectErrors(page);
    await toHangar(page, 'expansion', 5000);
    await dbg(page, (d) => ((d.app as unknown as { settings: { reducedMotion: { value: boolean } } }).settings.reducedMotion.value = true));
    await page.locator('[data-chip="booster"]').click();
    await card(page, '1a').click();
    await action(page).click();
    await page.getByRole('alertdialog').getByRole('button', { name: /BUY/ }).click();
    expect((await sampleFit(page, 20)).every(([o]) => o === 0)).toBe(true);
    expect((await profile(page)).loadout.parts.booster).toBe(1);
    expect(errors, errors.join('\n')).toEqual([]);
  });

  test('the staging costs at most 3 draw calls and 3k triangles, compiles nothing when the garage opens, and its ring breathes', async ({ page }) => {
    test.setTimeout(120_000);
    const errors = collectErrors(page);
    await page.goto(URL('expansion', 'high'));
    await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
    await page.evaluate(() => {
      const d = (window as unknown as { __machzero: Debug }).__machzero;
      d.app.createProfile('STAGE', 1, 'rookie');
    });
    await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
    // The main menu prewarms the turntable: its programs are compiled before the garage opens.
    await expect.poll(() => dbg(page, (d) => (d.app.graphics as unknown as { previewWarmed: number }).previewWarmed), { timeout: 30_000 }).toBeGreaterThan(0);
    await frames(page);
    const warmed = await dbg(page, (d) => d.programs());
    await page.getByRole('button', { name: /^GARAGE/ }).click();
    await expect(page.locator('[data-hangar]')).toBeVisible();
    await expect.poll(() => dbg(page, (d) => Boolean(d.app.graphics.preview?.model && d.app.graphics.previewEl))).toBe(true);
    await frames(page);
    await frames(page);
    expect(await dbg(page, (d) => d.programs()), 'no program compiled by the first garage frames').toBe(warmed);

    // The staging's cost: the same frame with and without its extras (the wall and the cone).
    type Stats = { calls: number; triangles: number };
    const stats = async (extras: boolean): Promise<Stats> => {
      await page.evaluate((on) => {
        const d = (window as unknown as { __machzero: { app: { graphics: { preview: { stage: { extras: { visible: boolean } } } } } } }).__machzero;
        d.app.graphics.preview.stage.extras.visible = on;
      }, extras);
      await frames(page);
      return dbg(page, (d) => {
        const r = (d.app.graphics as unknown as { renderStats: { calls: number; triangles: number } }).renderStats;
        return { calls: r.calls, triangles: r.triangles };
      });
    };
    const without = await stats(false);
    const staged = await stats(true);
    expect(staged.calls - without.calls, `${JSON.stringify(without)} → ${JSON.stringify(staged)}`).toBeLessThanOrEqual(3);
    expect(staged.calls - without.calls).toBeGreaterThan(0);
    expect(staged.triangles - without.triangles).toBeLessThanOrEqual(3000);
    expect(await dbg(page, (d) => d.programs()), 'the extras were compiled by the prewarm too').toBe(warmed);

    // The ring breathes; under reduced motion it holds steady.
    const ring = (n: number) =>
      page.evaluate(
        (count) =>
          new Promise<number[]>((resolve) => {
            const d = (window as unknown as { __machzero: { app: { graphics: { preview: { stage: { ring: { material: { opacity: number } } } } } } } }).__machzero;
            const out: number[] = [];
            const tick = () => {
              out.push(d.app.graphics.preview.stage.ring.material.opacity);
              if (out.length < count) requestAnimationFrame(tick);
              else resolve(out);
            };
            requestAnimationFrame(tick);
          }),
        n,
      );
    await page.waitForTimeout(300);
    const breathing = await ring(20);
    expect(Math.max(...breathing) - Math.min(...breathing)).toBeGreaterThan(0.01);
    for (const o of breathing) {
      expect(o).toBeGreaterThanOrEqual(0.55 - 1e-6);
      expect(o).toBeLessThanOrEqual(0.9 + 1e-6);
    }
    await dbg(page, (d) => ((d.app as unknown as { settings: { reducedMotion: { value: boolean } } }).settings.reducedMotion.value = true));
    await frames(page);
    const steady = await ring(20);
    expect(new Set(steady).size).toBe(1);
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

// ---- G3: accent lines in the race (IMPLEMENTATION §G decision 16) ----

interface AccentDebug {
  app: {
    createProfile(name: string, badge: number, preset: 'rookie' | 'classic'): void;
    setAiTier(tier: string): void;
    buyPart(slot: string, tier: number, variant?: string): string;
    activeProfile: { value: { loadout: { parts: Record<string, number> } } | null };
  };
  grantCredits(n: number): void;
  startRace(): Promise<void>;
  race?: { state: string };
  accents(): { id: number; player: boolean; level: number | null }[];
  programs(): number;
}

/**
 * A Classic pilot into a World Tour race against `tier` rivals. With `fitted`, it first buys Mk II engine and booster
 * and a Mk I hull (sum 5 → level 1); without, it races Stock (level 0).
 */
async function accentRace(page: Page, tier: 'rookie' | 'legend', fitted: boolean): Promise<{ parts: Record<string, number>; atGo: number }> {
  await page.goto(URL(''));
  await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
  const parts = await page.evaluate(
    ([t, f]) => {
      const d = (window as unknown as { __machzero: AccentDebug }).__machzero;
      d.app.createProfile('ACCENT', 2, 'classic');
      d.app.setAiTier(t as string);
      d.grantCredits(50_000);
      if (f) for (const [slot, tier] of [['engine', 2], ['booster', 2], ['hull', 1]] as const) if (d.app.buyPart(slot, tier) !== 'bought') throw new Error(`buy ${slot}`);
      return { ...d.app.activeProfile.value!.loadout.parts };
    },
    [tier, fitted] as const,
  );
  await page.evaluate(() => void (window as unknown as { __machzero: AccentDebug }).__machzero.startRace());
  await page.waitForFunction(() => (window as unknown as { __machzero: AccentDebug }).__machzero.race?.state === 'racing', undefined, { timeout: 90_000 });
  const atGo = await page.evaluate(() => (window as unknown as { __machzero: AccentDebug }).__machzero.programs());
  return { parts, atGo };
}

const accents = (page: Page) => page.evaluate(() => (window as unknown as { __machzero: AccentDebug }).__machzero.accents());

test('accent lines: Legend rivals show level ≥ 2, the player its fit\'s level, and nothing compiles mid-race', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const { parts, atGo } = await accentRace(page, 'legend', true);
  expect(accentLevel({ parts: parts as Loadout['parts'] })).toBe(1);
  const levels = await accents(page);
  const rivals = levels.filter((l) => !l.player);
  expect(rivals.length).toBeGreaterThan(0);
  for (const r of rivals) expect(r.level, `rival ${r.id}`).toBeGreaterThanOrEqual(2);
  expect(levels.find((l) => l.player)!.level).toBe(accentLevel({ parts: parts as Loadout['parts'] }));
  // Run a few seconds of the race: the levels hold and no program compiles.
  const t0 = Date.now();
  while (Date.now() - t0 < 4000) await frames(page);
  expect(await page.evaluate(() => (window as unknown as { __machzero: AccentDebug }).__machzero.programs()), 'shader programs compiled mid-race').toBe(atGo);
  expect(await accents(page)).toEqual(levels);
  expect(errors, errors.join('\n')).toEqual([]);
});

// Before G3 step 5 this was "with hangar off, every ship is at level 0". With the flag gone, level 0 is what a Stock
// player and Rookie rivals (all Stock) show: the same assertions, the shader's early return, nothing compiled mid-race.
test('accent lines: a Stock player against Rookie rivals is at level 0 everywhere', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  const { parts, atGo } = await accentRace(page, 'rookie', false);
  expect(accentLevel({ parts: parts as Loadout['parts'] })).toBe(0);
  const levels = await accents(page);
  expect(levels.length).toBeGreaterThan(1);
  for (const l of levels) expect(l.level, `ship ${l.id}`).toBe(0);
  const t0 = Date.now();
  while (Date.now() - t0 < 4000) await frames(page);
  expect(await page.evaluate(() => (window as unknown as { __machzero: AccentDebug }).__machzero.programs()), 'shader programs compiled mid-race').toBe(atGo);
  expect(errors, errors.join('\n')).toEqual([]);
});
