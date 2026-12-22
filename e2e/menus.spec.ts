import { expect, test, type Page } from '@playwright/test';

/**
 * 2.0 menu flow: create a profile, navigate by keyboard, gamepad and touch, change
 * settings live, race, pause to menu, reload (persistence), and race rebuilds without GPU-memory growth.
 */

interface Debug {
  race?: { state: string };
  app: { route: { value: { name: string } } };
  memory(): { geometries: number; textures: number };
  rebuildRace(): Promise<void>;
}

const URL = '/?debug=1';

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

const screen = (page: Page) => page.locator('[data-screen]');
const route = (page: Page) => page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.app.route.value.name);
const raceState = (page: Page) => page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.race?.state);
/** Text of the focused control; '' when nothing is focused (<body>'s text would contain every label). */
const focusedText = (page: Page) =>
  page.evaluate(() => {
    const a = document.activeElement;
    return a && a !== document.body ? (a.textContent ?? '') : '';
  });

/** Records main-thread long tasks so the menus can be held to "never freezes". */
async function watchLongTasks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const w = window as unknown as { __long: { start: number; duration: number }[] };
    w.__long = [];
    new PerformanceObserver((l) => l.getEntries().forEach((e) => w.__long.push({ start: e.startTime, duration: e.duration }))).observe({ type: 'longtask', buffered: true });
  });
}
const now = (page: Page) => page.evaluate(() => performance.now());
const longestTaskSince = (page: Page, t: number) =>
  page.evaluate((t0) => Math.max(0, ...(window as unknown as { __long: { start: number; duration: number }[] }).__long.filter((e) => e.start >= t0).map((e) => e.duration)), t);

/** A fake standard-mapping gamepad whose buttons the test presses; counts polls so presses span real fixed steps. */
async function installPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }));
    const w = window as unknown as { __pad: { buttons: typeof buttons; polls: number; pulse: number[] } };
    w.__pad = { buttons, polls: 0, pulse: buttons.map(() => -1) };
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        w.__pad.polls++;
        // A pressed button reads pressed for at most its remaining polls, then released (pulse -1: not pressed by padPress). See helpers/pad.ts.
        w.__pad.pulse.forEach((n, i) => {
          if (n < 0) return;
          buttons[i].pressed = n > 0;
          buttons[i].value = n > 0 ? 1 : 0;
          w.__pad.pulse[i] = n > 0 ? n - 1 : -1;
        });
        return [{ connected: true, axes: [0, 0, 0, 0], buttons: w.__pad.buttons }];
      },
    });
  });
}

async function padPress(page: Page, index: number): Promise<void> {
  // Pressed for two of the game's polls, never more than 24 (0.2 s, under the 0.35 s menu repeat), then released for
  // two. The mock counts the cap: helpers/pad.ts.
  type Pulse = { __pad: { pulse: number[]; polls: number } };
  await page.evaluate((i) => ((window as unknown as Pulse).__pad.pulse[i] = 24), index);
  {
    const n = await page.evaluate(() => (window as unknown as Pulse).__pad.polls);
    await page.waitForFunction((n0) => (window as unknown as Pulse).__pad.polls >= n0 + 2, n, { timeout: 60_000 });
  }
  await page.evaluate((i) => {
    const p = (window as unknown as Pulse).__pad.pulse;
    if (p[i] > 0) p[i] = 0;
  }, index);
  await page.waitForFunction((i) => (window as unknown as Pulse).__pad.pulse[i] === -1, index, { timeout: 60_000 });
  {
    const n = await page.evaluate(() => (window as unknown as Pulse).__pad.polls);
    await page.waitForFunction((n0) => (window as unknown as Pulse).__pad.polls >= n0 + 2, n, { timeout: 60_000 });
  }
}

test('profiles, menus (keyboard + gamepad), live settings, race, pause → menu, persistence', async ({ page }) => {
  const errors = collectErrors(page);
  await installPad(page);
  await watchLongTasks(page);
  await page.goto(URL);

  // Fresh device: the create-a-pilot screen, name field focused.
  await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
  await expect(page.locator('input[type=text]')).toBeFocused();
  await page.keyboard.type('tess');
  await page.getByRole('radio', { name: /I'M NEW TO RACING GAMES/ }).click();
  const created = await now(page);
  await page.getByRole('button', { name: "LET'S RACE" }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
  await expect(page.locator('.mzu-pilot-name')).toHaveText('TESS');

  // Keyboard: WORLD TOUR is focused; ↓ GRAND PRIX, ↓ TIME TRIAL, ↓ GARAGE, ↓ SETTINGS; Enter opens it; Escape returns.
  await expect.poll(() => focusedText(page)).toContain('WORLD TOUR');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => focusedText(page)).toContain('GRAND PRIX');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => focusedText(page)).toContain('TIME TRIAL');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => focusedText(page)).toContain('GARAGE');
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => focusedText(page)).toContain('SETTINGS');
  await page.keyboard.press('Enter');
  await expect(screen(page)).toHaveAttribute('data-screen', 'settings');

  // Settings apply live and persist: Comfort → HUD size LARGE.
  await page.getByRole('tab', { name: 'COMFORT' }).click();
  await page.getByRole('radiogroup', { name: 'HUD SIZE' }).getByRole('radio', { name: 'LARGE', exact: true }).click();
  await expect(page.locator('html')).toHaveClass(/mz-hud-large/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('machzero.save')!).settings.hudSize)).toBe('large');
  await page.keyboard.press('Escape');
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');

  // Gamepad (always routed InputManager → App → UI nav): D-pad moves focus, A activates, B goes back.
  await expect.poll(() => focusedText(page)).toContain('WORLD TOUR');
  await padPress(page, 13); // D-pad down
  await expect.poll(() => focusedText(page)).toContain('GRAND PRIX');
  await padPress(page, 12); // D-pad up
  await expect.poll(() => focusedText(page)).toContain('WORLD TOUR');
  await padPress(page, 13);
  await padPress(page, 13);
  await padPress(page, 13);
  await padPress(page, 13);
  await expect.poll(() => focusedText(page)).toContain('SETTINGS');
  await padPress(page, 0); // A
  await expect(screen(page)).toHaveAttribute('data-screen', 'settings');
  await padPress(page, 1); // B
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');

  // The menus never froze (races are built behind the loading screen, not in the background).
  expect(await longestTaskSince(page, created)).toBeLessThan(2000);

  // Race from the menu (WORLD TOUR → Neon Bay's card → RACE), pause with Escape, quit to the menu from the pause screen.
  await page.getByRole('button', { name: /^WORLD TOUR/ }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'tour');
  await page.locator('[data-planet="neon-bay"]').click();
  await page.locator('[data-tour-race]').click();
  // The grid intro card (every racer, portrait and catchphrase) shows first, then the countdown starts by itself.
  await expect(page.locator('.mz-hud.intro .mz-intro-row')).toHaveCount(8, { timeout: 60_000 });
  await expect.poll(() => raceState(page), { timeout: 60_000 }).toMatch(/countdown|racing/);
  expect(await route(page)).toBe('race');
  await expect(page.locator('.mz-hud.intro')).toHaveCount(0);
  await expect(page.locator('.mz-draft')).toBeHidden();
  await page.keyboard.press('Escape');
  await expect.poll(() => raceState(page), { timeout: 60_000 }).toBe('paused');
  await page.locator('.mz-pause').getByRole('button', { name: 'MENU' }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
  expect(await raceState(page)).toBe('title');

  // Reload: the single active profile goes straight to the menu with its settings.
  await page.reload();
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu', { timeout: 60_000 });
  await expect(page.locator('.mzu-pilot-name')).toHaveText('TESS');
  await expect(page.locator('html')).toHaveClass(/mz-hud-large/);

  expect(errors, errors.join('\n')).toEqual([]);
});

test.describe('touch', () => {
  test.use({ hasTouch: true });

  test('menus work by tapping', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto(URL);
    await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
    await page.locator('input[type=text]').fill('KID');
    await page.getByRole('radio', { name: /I'VE RACED BEFORE/ }).tap();
    await page.getByRole('button', { name: "LET'S RACE" }).tap();
    await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
    await page.getByRole('button', { name: /SETTINGS/ }).tap();
    await expect(screen(page)).toHaveAttribute('data-screen', 'settings');
    await page.getByRole('button', { name: 'MENU' }).tap();
    await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
    expect(errors, errors.join('\n')).toEqual([]);
  });
});

test('ten race rebuilds do not grow GPU memory', async ({ page }) => {
  const errors = collectErrors(page);
  // A fixed preset: no first-launch benchmark switching render targets mid-measurement, and cheap frames.
  await page.goto(`${URL}&quality=low`);
  await expect(screen(page)).toBeVisible({ timeout: 60_000 });
  const frames = () => page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const mem = () => page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.memory());
  const rebuild = () => page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.rebuildRace());
  await rebuild();
  await frames();
  const base = await mem();
  for (let i = 0; i < 10; i++) {
    await rebuild();
    await frames();
  }
  const after = await mem();
  expect(after.geometries).toBeLessThanOrEqual(base.geometries + 2);
  expect(after.textures).toBeLessThanOrEqual(base.textures + 2);
  expect(errors, errors.join('\n')).toEqual([]);
});
