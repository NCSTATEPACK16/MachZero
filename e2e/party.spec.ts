import { expect, test, type Page } from '@playwright/test';
import { PAD, installPad, padPress } from './helpers/pad';

/**
 * Party mode (IMPLEMENTATION §DP.5): friends take turns on one phone. Each run races the leader's ghost, the board
 * shows the standings between runs, and nothing is saved.
 */

interface Debug {
  race?: { state: string };
  ships?: { boostUnlocked: boolean }[];
  simulate(seconds: number): Promise<void>;
  ghosts(): { kind: string; totalTime: number; visible: boolean }[];
  duelFile(trackId: string): Promise<unknown>;
  app: {
    createProfile(name: string, badge: number, preset: string): void;
    quitToMenu(): void;
    save: { value: { profiles: { credits: number; records: Record<string, unknown> }[] } };
  };
}

const URL = '/?debug=1&quality=low';
const screen = (page: Page) => page.locator('[data-screen]');
const dbg = <T>(page: Page, fn: (d: Debug) => T) => page.evaluate(`(${fn.toString()})(window.__machzero)`) as Promise<T>;

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function newProfile(page: Page, name: string): Promise<void> {
  await page.goto(URL);
  await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
  await page.evaluate((n) => (window as unknown as { __machzero: Debug }).__machzero.app.createProfile(n, 3, 'classic'), name);
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
}

const racing = (page: Page) => expect.poll(() => dbg(page, (d) => d.race?.state), { timeout: 90_000 }).toMatch(/countdown|racing/);

/** Let the player's AI drive the run to the end; the board comes back. */
async function finishRun(page: Page): Promise<void> {
  await racing(page);
  await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.simulate(300));
  await expect(screen(page)).toHaveAttribute('data-screen', 'party', { timeout: 30_000 });
}

const saved = (page: Page) => dbg(page, (d) => JSON.stringify(d.app.save.value.profiles.map((p) => [p.credits, p.records])));

test('a two-driver party by mouse: the first run sets the time, the second races its ghost, nothing is saved (IMPLEMENTATION §DP.5)', async ({ page }) => {
  const errors = collectErrors(page);
  await newProfile(page, 'VEGA');
  const before = await saved(page);
  await page.getByRole('button', { name: /^TIME TRIAL/ }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  await page.locator('[data-party]').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'party-setup');

  // The first driver is the profile; the second starts as a callsign. Typed names are cleaned.
  const names = page.locator('[data-driver-name]');
  await expect(names).toHaveCount(2);
  await expect(names.nth(0)).toHaveValue('VEGA');
  await expect(names.nth(1)).toHaveValue(/^[A-Z]+-\d\d$/);
  // An empty name is refused with which one.
  await names.nth(1).fill('');
  await page.locator('[data-party-start]').click();
  await expect(page.locator('.mzu-error')).toHaveText('Type a name for driver 2.');
  await names.nth(1).fill('orion');
  await expect(names.nth(1)).toHaveValue('ORION');
  // A third driver, then removed again.
  await page.locator('[data-add-driver]').click();
  await expect(names).toHaveCount(3);
  await page.locator('[data-driver="2"] [data-driver-remove]').click();
  await expect(names).toHaveCount(2);
  await expect(page.getByRole('radio', { name: '1 LAP' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('[data-party-world="neon-bay"]')).toHaveAttribute('aria-checked', 'true');
  await page.locator('[data-party-start]').click();

  // The board: VEGA is up, no times yet.
  await expect(screen(page)).toHaveAttribute('data-screen', 'party');
  await expect(page.locator('.mzu-title')).toHaveText('ROUND 1');
  await expect(page.locator('[data-party-up]')).toHaveAttribute('data-party-up', 'VEGA');
  await expect(page.locator('[data-party-go]')).toBeFocused();

  // VEGA's run: no ghost, SET THE TIME; one lap.
  await page.locator('[data-party-go]').click();
  await racing(page);
  expect(await dbg(page, (d) => d.ghosts())).toEqual([]);
  await expect(page.locator('.mz-target .mz-medal')).toHaveText('SET THE TIME');
  // One lap: the boost is open from the start (the usual rule opens it on lap 2, which a 1-lap run never reaches).
  expect(await dbg(page, (d) => d.ships![0].boostUnlocked)).toBe(true);
  await finishRun(page);
  await expect(page.locator('[data-party-line]')).toContainText(/^VEGA 0:\d\d\.\d{3} · NEW LEADER$/);
  await expect(page.locator('[data-party-up]')).toHaveAttribute('data-party-up', 'ORION');
  await expect(page.locator('[data-party-row="VEGA"]')).toContainText('LEADER');

  // ORION's run races VEGA's ghost. QUIT from the pause comes back with ORION still up (the run doesn't count).
  await page.locator('[data-party-go]').click();
  await racing(page);
  expect(await dbg(page, (d) => d.ghosts().map((g) => g.kind))).toEqual(['rival']);
  await expect(page.locator('.mz-target .mz-medal')).toHaveText('VS VEGA');
  await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.app.quitToMenu());
  await expect(screen(page)).toHaveAttribute('data-screen', 'party');
  await expect(page.locator('[data-party-up]')).toHaveAttribute('data-party-up', 'ORION');
  await expect(page.locator('[data-party-row="ORION"]')).toContainText('—');

  await page.locator('[data-party-go]').click();
  await finishRun(page);
  await expect(page.locator('.mzu-title')).toHaveText('ROUND 1 DONE');
  await expect(page.locator('[data-party-round]')).toContainText('LEADS AFTER ROUND 1');
  await expect(page.locator('[data-party-up]')).toHaveAttribute('data-party-up', 'VEGA');
  await expect(page.locator('[data-party-row] .mzu-num:not(.mzu-party-gap)')).toHaveText([/^0:\d\d\.\d{3}$/, /^0:\d\d\.\d{3}$/]);

  // Nothing saved: no credits, no records, no best ghost.
  expect(await saved(page)).toBe(before);
  expect(await dbg(page, (d) => d.duelFile('neon-bay'))).toBeNull();

  // Back to Time Trial keeps the party (PARTY · ON); NEW PARTY starts from the same names; END PARTY ends it.
  await page.getByRole('button', { name: 'TIME TRIAL' }).click();
  await expect(page.locator('[data-party]')).toContainText('PARTY · ON');
  await page.locator('[data-party]').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'party');
  await page.locator('[data-party-new]').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'party-setup');
  await expect(names).toHaveCount(2);
  await expect(names.nth(1)).toHaveValue('ORION');
  await page.locator('[data-party-start]').click();
  await page.locator('[data-party-end]').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  await expect(page.locator('[data-party]')).not.toContainText('ON');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('a party by pad only: PARTY, START PARTY, two runs, the board between (IMPLEMENTATION §DP.5)', async ({ page }) => {
  const errors = collectErrors(page);
  await installPad(page);
  await newProfile(page, 'VEGA');
  await page.getByRole('button', { name: /^TIME TRIAL/ }).focus();
  await padPress(page, PAD.A);
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  // The bar sits above the tracks: up from the first row lands in it (on IMPORT DUEL), and PARTY is to its left.
  await padPress(page, PAD.UP);
  await expect(page.locator('[data-import-duel]')).toBeFocused();
  await padPress(page, PAD.LEFT);
  await expect(page.locator('[data-party]')).toBeFocused();
  await padPress(page, PAD.A);
  await expect(screen(page)).toHaveAttribute('data-screen', 'party-setup');
  // Every name is filled in (a callsign for the second driver), so START PARTY works without a keyboard.
  await expect(page.locator('[data-party-start]')).toBeFocused();
  await padPress(page, PAD.A);
  await expect(screen(page)).toHaveAttribute('data-screen', 'party');
  await expect(page.locator('[data-party-go]')).toBeFocused();
  await padPress(page, PAD.A);
  await finishRun(page);
  await expect(page.locator('[data-party-go]')).toBeFocused();
  const second = await page.locator('[data-party-up]').getAttribute('data-party-up');
  expect(second).not.toBe('VEGA');
  await padPress(page, PAD.A);
  await racing(page);
  expect(await dbg(page, (d) => d.ghosts().map((g) => g.kind))).toEqual(['rival']);
  await finishRun(page);
  await expect(page.locator('[data-party-row]')).toHaveCount(2);
  // Ⓑ goes back to Time Trial; the party stays on.
  await padPress(page, PAD.B);
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  await expect(page.locator('[data-party]')).toContainText('PARTY · ON');
  expect(errors, errors.join('\n')).toEqual([]);
});
