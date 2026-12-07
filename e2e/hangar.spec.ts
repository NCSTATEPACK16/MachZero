import { expect, test, type Page } from '@playwright/test';
import { POSES, wrapAngle } from '../src/graphics/previewMotion';

/**
 * The Hangar Bay garage (SPEC §13, IMPLEMENTATION §G), behind the `hangar` flag. The first test ports every check of
 * garage.spec's first test to the new screen; the rest cover what is new: chips and their lines, poses, layouts,
 * touch, pad, comfort and the render matrix.
 */

interface Debug {
  app: {
    route: { value: { name: string } };
    activeProfile: { value: { credits: number; owned: Record<string, string[]>; loadout: { chassisId: string; parts: Record<string, number>; livery: { primary: number; decal: number } } } | null };
    graphics: { preview: { model: unknown; view: { yaw: number; pitch: number; zoom: number }; focus: string | null } | null; previewEl: unknown };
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

const URL = (features: string, quality = 'low') => `/?debug=1&quality=${quality}&features=${features}`;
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
    await toHangar(page, 'hangar');
    await expect(page.locator('[data-hangar]')).toHaveAttribute('data-layout', 'wide');
    await expect(page.locator('.mzu-credits')).toHaveText('2,000');
    await expect.poll(() => dbg(page, (d) => Boolean(d.app.graphics.preview?.model && d.app.graphics.previewEl))).toBe(true);
    // The garage opens on the spinning showroom (no focus); without the expansion there is no Aero and no B part.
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
    await toHangar(page, 'hangar,expansion');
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
