import { expect, test, type Page } from '@playwright/test';

/**
 * BF.2 (IMPLEMENTATION §BF.7 step 3): sound after an app switch. In a race, fake a hidden then a visible page, with
 * the context stuck the way WebKit leaves it (it reads `running`, `resume()` does nothing, `currentTime` is frozen).
 * The heartbeat arms the gesture step; a key press suspends and resumes, the clock still does not move, so the engine
 * rebuilds: a new context, the race's music back on the music bus at its loop position, and the engine voice back
 * with gain once the race resumes. Playwright's first key press unlocks the audio, as a player's first input would.
 */

interface Internals {
  __machzero: {
    race?: { state: string };
    audio(): { state: string; rebuilds: number; stuck: boolean; gestureWaiting: boolean; song: string | null; nodes: number };
    app: {
      session: { togglePause(): void; state: string };
      audio: {
        engine: { ac: AudioContext | null };
        player: { current: { srcs: AudioBufferSourceNode[]; gain: GainNode } | null };
        race: { engineVoice: { debugNodes(): { gain: GainNode } } | null };
      };
    };
  };
}

const audio = (page: Page) => page.evaluate(() => (window as unknown as Internals).__machzero.audio());

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** Fake the page's visibility: override `document.hidden` and `visibilityState`, then dispatch the event. */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

test('a stuck context after an app switch: the gesture step, then a rebuild; the music and the engine come back', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/?autopilot=1&debug=1&quality=low');
  await page.waitForFunction(() => (window as unknown as Internals).__machzero?.race?.state === 'racing', undefined, { timeout: 60_000 });
  await page.keyboard.press('Shift');
  await expect.poll(async () => (await audio(page)).state, { timeout: 30_000 }).toBe('running');
  await expect.poll(async () => (await audio(page)).song, { timeout: 60_000 }).not.toBeNull();
  expect((await audio(page)).rebuilds).toBe(0);

  // Stick the context: it still reads `running`, but its clock stops and suspend/resume do nothing.
  await page.evaluate(() => {
    const ac = (window as unknown as Internals).__machzero.app.audio.engine.ac!;
    const t = ac.currentTime;
    (window as unknown as { __stuck: AudioContext }).__stuck = ac;
    Object.defineProperty(ac, 'currentTime', { configurable: true, get: () => t });
    ac.resume = () => Promise.resolve();
    ac.suspend = () => Promise.resolve();
  });

  // Away and back: the race pauses; the heartbeat finds the clock frozen and arms the gesture step.
  await setHidden(page, true);
  await expect.poll(() => page.evaluate(() => (window as unknown as Internals).__machzero.app.session.state)).toBe('paused');
  await setHidden(page, false);
  await expect.poll(async () => (await audio(page)).gestureWaiting, { timeout: 10_000 }).toBe(true);
  expect((await audio(page)).rebuilds).toBe(0);

  // The tap: suspend and resume (still frozen), then the rebuild.
  await page.keyboard.press('Shift');
  await expect.poll(async () => (await audio(page)).rebuilds, { timeout: 10_000 }).toBe(1);
  await expect.poll(async () => (await audio(page)).state, { timeout: 10_000 }).toBe('running');
  await expect.poll(async () => (await audio(page)).gestureWaiting, { timeout: 10_000 }).toBe(false);
  const a = await audio(page);
  expect(a.stuck).toBe(false);
  expect(a.nodes, 'audio nodes alive').toBeLessThanOrEqual(150);

  // A new context; the race's music restarted on it (no re-render); its clock moves.
  const music = await page.evaluate(async () => {
    const w = window as unknown as Internals & { __stuck: AudioContext };
    const ac = w.__machzero.app.audio.engine.ac!;
    const cur = w.__machzero.app.audio.player.current;
    const t0 = ac.currentTime;
    await new Promise((r) => setTimeout(r, 400));
    return {
      fresh: ac !== w.__stuck,
      oldState: w.__stuck.state,
      moved: ac.currentTime - t0,
      srcs: cur?.srcs.length ?? 0,
      onNew: !!cur && cur.srcs.every((s) => s.context === ac) && cur.gain.context === ac,
    };
  });
  expect(music.fresh, 'the context was rebuilt').toBe(true);
  expect(music.oldState, 'the old context is closed').toBe('closed');
  expect(music.moved).toBeGreaterThan(0.2);
  expect(music.srcs, 'the music bus has a source playing').toBeGreaterThan(0);
  expect(music.onNew, 'the music plays on the new context').toBe(true);
  expect((await audio(page)).song).not.toBeNull();

  // Resume the race: the engine voice is on the new context and has gain.
  await page.evaluate(() => (window as unknown as Internals).__machzero.app.session.togglePause());
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const m = (window as unknown as Internals).__machzero.app.audio;
          const g = m.race.engineVoice?.debugNodes().gain;
          return !!g && g.context === m.engine.ac && g.gain.value > 0;
        }),
      { timeout: 15_000 },
    )
    .toBe(true);
  expect(errors, errors.join('\n')).toEqual([]);
});
