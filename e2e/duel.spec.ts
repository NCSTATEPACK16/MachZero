import { expect, test, type Page } from '@playwright/test';

/**
 * Ghost duels (IMPLEMENTATION §GD): a Time Trial's best ghost leaves as a duel file and comes back as a rival,
 * which races as a third ghost with its name on TARGET, and the result says who won.
 */

interface Card {
  pilot: string;
  trackId: string;
  totalTime: number;
}
interface Debug {
  race?: { state: string };
  simulate(seconds: number): Promise<void>;
  ghosts(): { kind: string; totalTime: number; visible: boolean }[];
  duelFile(trackId: string): Promise<{ name: string; bytes: number[] } | null>;
  importDuel(bytes: number[]): Promise<{ ok: true; card: Card } | { ok: false; reason: string }>;
  app: {
    createProfile(name: string, badge: number, preset: string): void;
    lastResult: { value: { mode: string; trial?: { total: number | null; rival: { pilot: string; total: number } | null } } | null };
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

async function finishRace(page: Page): Promise<void> {
  await expect.poll(() => dbg(page, (d) => d.race?.state), { timeout: 90_000 }).toMatch(/countdown|racing/);
  await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.simulate(600));
  await expect(screen(page)).toHaveAttribute('data-screen', 'results', { timeout: 30_000 });
}

async function newProfile(page: Page, name: string): Promise<void> {
  await page.goto(URL);
  await expect(screen(page)).toHaveAttribute('data-screen', 'create', { timeout: 60_000 });
  await page.evaluate((n) => (window as unknown as { __machzero: Debug }).__machzero.app.createProfile(n, 3, 'classic'), name);
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
}

async function trialRun(page: Page, worldId = 'neon-bay'): Promise<void> {
  await page.getByRole('button', { name: /^TIME TRIAL/ }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  await page.locator(`[data-trial-world="${worldId}"]`).click();
  await finishRace(page);
}

test('a rival races as a third ghost: TARGET reads VS its pilot, and the result says who won (IMPLEMENTATION §GD.4)', async ({ page }) => {
  const errors = collectErrors(page);
  await newProfile(page, 'VEGA');
  // No best ghost yet: no duel file.
  expect(await dbg(page, (d) => d.duelFile('neon-bay'))).toBeNull();
  await trialRun(page);
  const file = await dbg(page, (d) => d.duelFile('neon-bay'));
  expect(file?.name).toMatch(/^neon-bay-VEGA-\d+m\d\ds\d\d\.mzduel$/);
  expect(file!.bytes.length).toBeGreaterThan(15_000);

  // Refused files say why; a good one becomes Neon Bay's rival.
  expect(await page.evaluate((b) => (window as unknown as { __machzero: Debug }).__machzero.importDuel(b), [1, 2, 3])).toEqual({ ok: false, reason: 'notDuel' });
  const truncated = file!.bytes.slice(0, file!.bytes.length - 10);
  expect(await page.evaluate((b) => (window as unknown as { __machzero: Debug }).__machzero.importDuel(b), truncated)).toEqual({ ok: false, reason: 'damaged' });
  const ok = await page.evaluate((b) => (window as unknown as { __machzero: Debug }).__machzero.importDuel(b), file!.bytes);
  expect(ok.ok && ok.card.pilot).toBe('VEGA');

  // RACE AGAIN: best, dev and the rival.
  await page.locator('[data-res-again]').click();
  await expect.poll(() => dbg(page, (d) => d.race?.state), { timeout: 90_000 }).toMatch(/countdown|racing/);
  expect(await dbg(page, (d) => d.ghosts().map((g) => g.kind))).toEqual(['best', 'dev', 'rival']);
  await expect(page.locator('.mz-target .mz-medal')).toHaveText('VS VEGA');
  await expect(page.locator('.mz-target .mz-medal')).toHaveAttribute('data-medal', 'rival');
  await expect(page.locator('.mz-ghost-tag[data-ghost="rival"]')).toHaveText('VEGA');
  await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.simulate(600));
  await expect(screen(page)).toHaveAttribute('data-screen', 'results', { timeout: 30_000 });
  const r = await dbg(page, (d) => d.app.lastResult.value);
  expect(r?.trial?.rival?.pilot).toBe('VEGA');
  expect(r?.trial?.rival?.total).toBeCloseTo(ok.ok ? ok.card.totalTime : 0, 6);
  const line = page.locator('[data-duel]');
  await expect(line).toBeVisible({ timeout: 10_000 });
  await expect(line).toContainText('VEGA');
  expect(['won', 'lost', 'tie']).toContain(await line.getAttribute('data-duel'));

  // The rival toggle hides it.
  await page.locator('[data-res-trial]').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  await page.getByRole('switch', { name: /RIVAL GHOST/ }).click();
  await expect(page.getByRole('switch', { name: /RIVAL GHOST/ })).toHaveAttribute('aria-checked', 'false');
  await page.locator('[data-trial-world="neon-bay"]').click();
  await expect.poll(() => dbg(page, (d) => d.race?.state), { timeout: 90_000 }).toMatch(/countdown|racing/);
  expect(await dbg(page, (d) => d.ghosts().map((g) => g.kind))).toEqual(['best', 'dev']);
  await expect(page.locator('.mz-target .mz-medal')).not.toHaveText('VS VEGA');
  expect(errors, errors.join('\n')).toEqual([]);
});
