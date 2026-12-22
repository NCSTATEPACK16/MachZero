import { readFileSync } from 'node:fs';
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
    quitToMenu(): void;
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
  await expect(page.locator('[data-results-done]')).toBeVisible({ timeout: 10_000 });
  // The first input only finishes the tally: wait for it before pressing a button.
  await expect(page.locator('[data-results-done]')).toBeVisible({ timeout: 10_000 });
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
  await expect(page.locator('[data-results-done]')).toBeVisible({ timeout: 10_000 });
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

test('CHALLENGE sends a duel file; another profile imports it with IMPORT DUEL and races it; a bad file is refused (IMPLEMENTATION §GD.6–7)', async ({ page }, info) => {
  const errors = collectErrors(page);
  await newProfile(page, 'VEGA');
  await trialRun(page);
  await expect(page.locator('[data-results-done]')).toBeVisible({ timeout: 10_000 });

  // CHALLENGE: no Web Share for files in this browser, so the file downloads.
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('[data-res-challenge]').click()]);
  expect(download.suggestedFilename()).toMatch(/^neon-bay-VEGA-\d+m\d\ds\d\d\.mzduel$/);
  // Saved and read back as bytes: Playwright's setInputFiles can't take a path with non-ASCII characters (§ in
  // this test's output folder).
  const path = info.outputPath(download.suggestedFilename());
  await download.saveAs(path);
  const sent = { name: download.suggestedFilename(), mimeType: 'application/octet-stream', buffer: readFileSync(path) };
  await expect(page.locator('.mzu-toast', { hasText: 'Duel file saved' })).toBeVisible();

  // A second pilot on the same device.
  await page.locator('[data-res-trial]').click();
  await page.getByRole('button', { name: 'MENU' }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
  await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.app.createProfile('ORION', 5, 'classic'));
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu');
  await page.getByRole('button', { name: /^TIME TRIAL/ }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  // VEGA's run on this phone is not a rival until it is imported.
  await expect(page.locator('.mzu-trial-rival')).toHaveCount(0);

  // A file that isn't a duel: refused with its reason; Escape (Ⓑ) closes the dialog and stays on the screen.
  await page.locator('[data-duel-picker]').setInputFiles({ name: 'notes.mzduel', mimeType: 'application/octet-stream', buffer: Buffer.from('not a duel at all') });
  const refused = page.locator('[data-duel-dialog="refused"]');
  await expect(refused).toBeVisible();
  await expect(refused).toHaveAttribute('data-reason', 'notDuel');
  await expect(refused).toContainText("That file isn't a MachZero duel.");
  await expect(page.locator('[data-trial-world="neon-bay"]')).not.toBeFocused();
  await page.keyboard.press('Escape');
  await expect(refused).toHaveCount(0);
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');

  // The real file: NEW RIVAL VEGA, RACE NOW.
  await page.locator('[data-duel-picker]').setInputFiles(sent);
  const dialog = page.locator('[data-duel-dialog="imported"]');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('data-pilot', 'VEGA');
  await expect(dialog).toContainText('NEON BAY');
  await expect(page.locator('[data-duel-race]')).toBeFocused();
  await expect(page.locator('[data-trial-world="neon-bay"] .mzu-trial-rival')).toContainText('VS VEGA');
  await page.locator('[data-duel-race]').click();
  await expect.poll(() => dbg(page, (d) => d.race?.state), { timeout: 90_000 }).toMatch(/countdown|racing/);
  expect(await dbg(page, (d) => d.ghosts().map((g) => g.kind))).toEqual(['dev', 'rival']);
  await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.simulate(600));
  await expect(screen(page)).toHaveAttribute('data-screen', 'results', { timeout: 30_000 });
  await expect(page.locator('[data-results-done]')).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('[data-duel]')).toContainText('VEGA', { timeout: 10_000 });

  // ORION sends one back: the file carries ORION's name.
  const [back] = await Promise.all([page.waitForEvent('download'), page.locator('[data-res-challenge]').click()]);
  expect(back.suggestedFilename()).toMatch(/^neon-bay-ORION-/);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('a duel on a locked world is kept, and its dialog says what opens it (IMPLEMENTATION §GD.4, §GD.7)', async ({ page }) => {
  const errors = collectErrors(page);
  await newProfile(page, 'VEGA');
  // Neon Bay's duel, rewritten to Cryo Station (world 3, locked on a new profile): the ghost and card both say so.
  await trialRun(page);
  const file = await dbg(page, (d) => d.duelFile('neon-bay'));
  const moved = await page.evaluate((bytes) => {
    const buf = new Uint8Array(bytes);
    const len = new DataView(buf.buffer).getUint32(7, true);
    const card = JSON.parse(new TextDecoder().decode(buf.subarray(11, 11 + len)));
    const ghost = buf.subarray(11 + len);
    const glen = new DataView(ghost.buffer, ghost.byteOffset).getUint32(0, true);
    const head = JSON.parse(new TextDecoder().decode(ghost.subarray(4, 4 + glen)));
    card.trackId = head.trackId = 'cryo-station';
    let hj = JSON.stringify(head);
    if (hj.length % 2) hj += ' ';
    const cj = new TextEncoder().encode(JSON.stringify(card));
    const hb = new TextEncoder().encode(hj);
    const rest = ghost.subarray(4 + glen);
    const out = new Uint8Array(11 + cj.length + 4 + hb.length + rest.length);
    out.set(buf.subarray(0, 7));
    new DataView(out.buffer).setUint32(7, cj.length, true);
    out.set(cj, 11);
    new DataView(out.buffer).setUint32(11 + cj.length, hb.length, true);
    out.set(hb, 15 + cj.length);
    out.set(rest, 15 + cj.length + hb.length);
    return Array.from(out);
  }, file!.bytes);
  await page.locator('[data-res-trial]').click();
  await page.locator('[data-duel-picker]').setInputFiles({ name: 'cryo.mzduel', mimeType: 'application/octet-stream', buffer: Buffer.from(moved) });
  const dialog = page.locator('[data-duel-dialog="imported"]');
  await expect(dialog).toContainText('CRYO STATION');
  await expect(page.locator('[data-duel-race]')).toHaveCount(0);
  await expect(dialog.locator('.mzu-note')).toContainText('kept for then');
  await page.locator('[data-duel-later]').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-trial-world="cryo-station"]')).toHaveAttribute('data-locked', '');
  await expect(page.locator('[data-trial-world="cryo-station"] .mzu-trial-rival')).toContainText('VS VEGA');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the duel dialog holds the keys and the pad in a browser without the inert property, as on iOS 15.0–15.3 (IMPLEMENTATION §DP.1)', async ({ page }) => {
  const errors = collectErrors(page);
  // iOS before 15.4 has no `inert` property: setting it only adds a JS field, and nothing is inert.
  await page.addInitScript(() => {
    delete (HTMLElement.prototype as { inert?: boolean }).inert;
  });
  await newProfile(page, 'VEGA');
  await page.getByRole('button', { name: /^TIME TRIAL/ }).click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  await page.locator('[data-duel-picker]').setInputFiles({ name: 'notes.mzduel', mimeType: 'application/octet-stream', buffer: Buffer.from('not a duel at all') });
  const refused = page.locator('[data-duel-dialog="refused"]');
  await expect(refused).toBeVisible();
  await expect(page.locator('.mzu-trial-list')).toHaveAttribute('inert', '');
  // The keys move only among the dialog and the header's CLOSE.
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft', 'ArrowDown']) {
    await page.keyboard.press(key);
    expect(await page.evaluate(() => !!document.activeElement?.closest('.mzu-trial-list, .mzu-trial-toggles, .mzu-trial-bar'))).toBe(false);
  }
  await page.keyboard.press('Escape');
  await expect(refused).toHaveCount(0);
  await expect(page.locator('.mzu-trial-list')).not.toHaveAttribute('inert', /.*/);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('RIVALS lists the rivals on this phone; REMOVE asks once and forgets one; RACE races it (IMPLEMENTATION §DP.3–4)', async ({ page }) => {
  const errors = collectErrors(page);
  await newProfile(page, 'VEGA');
  await trialRun(page);
  // VEGA's own run, imported back: a rival on this phone.
  expect(await dbg(page, (d) => d.duelFile('neon-bay').then((f) => d.importDuel(f!.bytes)).then((r) => r.ok))).toBe(true);
  await page.locator('[data-res-trial]').click();
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  // The bar sits above the track list, so IMPORT DUEL is in view without a scroll.
  const bar = await page.locator('.mzu-trial-bar').boundingBox();
  const list = await page.locator('.mzu-trial-list').boundingBox();
  expect(bar!.y).toBeLessThan(list!.y);
  await expect(page.locator('[data-rivals]')).toHaveText(/RIVALS · 1/);
  await page.locator('[data-rivals]').click();
  const dialog = page.locator('[data-rivals-dialog]');
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('[data-rival-row="neon-bay"]')).toContainText('VEGA');
  await expect(page.locator('.mzu-trial-list')).toHaveAttribute('inert', '');
  // REMOVE asks; NO keeps it.
  await dialog.locator('[data-rival-remove]').click();
  await expect(dialog).toContainText('REMOVE VEGA?');
  await expect(dialog.locator('[data-rival-no]')).toBeFocused();
  await dialog.locator('[data-rival-no]').click();
  await expect(dialog.locator('[data-rival-row]')).toHaveCount(1);
  // RACE starts the duel.
  await dialog.locator('[data-rival-race]').click();
  await expect.poll(() => dbg(page, (d) => d.race?.state), { timeout: 90_000 }).toMatch(/countdown|racing/);
  expect(await dbg(page, (d) => d.ghosts().map((g) => g.kind))).toContain('rival');
  await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.app.quitToMenu());
  await expect(screen(page)).toHaveAttribute('data-screen', 'trial');
  // YES forgets it: the row's rival line, the RIVALS chip and the dialog go; a reload does not bring it back.
  await page.locator('[data-rivals]').click();
  await dialog.locator('[data-rival-remove]').click();
  await dialog.locator('[data-rival-yes]').click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('[data-rivals]')).toHaveCount(0);
  await expect(page.locator('.mzu-trial-rival')).toHaveCount(0);
  await expect(page.locator('.mzu-trial-list')).not.toHaveAttribute('inert', /.*/);
  await page.reload();
  await expect(screen(page)).toHaveAttribute('data-screen', 'menu', { timeout: 60_000 });
  await page.getByRole('button', { name: /^TIME TRIAL/ }).click();
  await expect(page.locator('.mzu-trial-rival')).toHaveCount(0);
  expect(errors, errors.join('\n')).toEqual([]);
});
