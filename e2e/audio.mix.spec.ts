import { expect, test, type Page } from '@playwright/test';

/**
 * M6d (IMPLEMENTATION §M6d step 7): 8-ship autopilot races on Jade Ruins and Orbital Ring with every sound (the music,
 * the class's engine, the two rival engines, the world's ambience, the crowd): the node budget, the `audio` line's
 * p95 ≤ 1 ms (CI, SwiftShader), no console errors. And, opt-in (`MEASURE_LOUDNESS=1`), the mix's loudness over a whole
 * autopilot race on Neon Bay at the default sliders, read from the perf overlay's meter (§M6d step 5).
 */

interface AudioDebug {
  state: string;
  nodes: number;
  presetsMs: number | null;
  song: string | null;
  ambience: string | null;
  rivals: Array<number | null>;
  engine: string | null;
  played: string[];
  v1Rendered: number;
  loudness: { short: number; integrated: number } | null;
  bufferBytes: number;
}
interface Debug {
  audio(): AudioDebug;
  perf(): { audioP95: number | null; p95: number; fps: number };
  race?: { state: string };
  ships: unknown[];
  simulate(seconds: number): Promise<void>;
}

const audio = (page: Page) => page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.audio());
const perf = (page: Page) => page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.perf());

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

async function unlock(page: Page): Promise<void> {
  await page.keyboard.press('Shift');
  await expect.poll(async () => (await audio(page)).state, { timeout: 30_000 }).toBe('running');
  await expect.poll(async () => (await audio(page)).presetsMs !== null, { timeout: 60_000 }).toBe(true);
}

for (const world of ['jade-ruins', 'orbital-ring']) {
  test(`an 8-ship autopilot race on ${world} with every sound: nodes ≤ 150, audio p95 ≤ 1 ms, no errors`, async ({ page }) => {
    test.setTimeout(300_000);
    const errors = collectErrors(page);
    await page.goto(`/?autopilot=1&debug=1&quality=low&world=${world}`);
    await page.waitForFunction(() => (window as unknown as { __machzero?: Debug }).__machzero?.race?.state === 'racing', undefined, { timeout: 60_000 });
    await unlock(page);
    expect(await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.ships.length)).toBe(8);
    let peak = 0;
    let rivalsHeard = false;
    // The song, the ambience and the crowd land from the Worker; the field runs together off the grid.
    await expect
      .poll(
        async () => {
          const a = await audio(page);
          peak = Math.max(peak, a.nodes);
          rivalsHeard ||= a.rivals.some((r) => r !== null);
          return [a.song, a.ambience];
        },
        { timeout: 120_000, intervals: [250] },
      )
      .toEqual([world, world]);
    // v1's sounds play from their buffers rendered once (24: the 22 recipes and two variants).
    await expect.poll(async () => (await audio(page)).v1Rendered, { timeout: 30_000 }).toBe(24);
    // Skip ahead in 5 s chunks with real frames between, so the field spreads and closes (the node peak, the rivals).
    for (let i = 0; i < 6; i++) {
      for (let k = 0; k < 8; k++) {
        const a = await audio(page);
        peak = Math.max(peak, a.nodes);
        rivalsHeard ||= a.rivals.some((r) => r !== null);
        await page.waitForTimeout(250);
      }
      if ((await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.race?.state)) !== 'racing') break;
      await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.simulate(5));
    }
    // Then 50 s of real frames only, which fill the perf overlay's window (its last 240 frames; SwiftShader runs at
    // 5–6 fps): the frame after a 5 s skip drains up to 64 queued sounds at once, which no race does.
    for (let k = 0; k < 200; k++) {
      const a = await audio(page);
      peak = Math.max(peak, a.nodes);
      rivalsHeard ||= a.rivals.some((r) => r !== null);
      await page.waitForTimeout(250);
    }
    const a = await audio(page);
    expect(a.engine, 'the player has a class engine').not.toBeNull();
    expect(rivalsHeard, 'a rival engine voice followed a ship').toBe(true);
    expect(peak, 'audio nodes alive').toBeLessThanOrEqual(150);
    const p = await perf(page);
    console.log(`[audio mix] ${world}: nodes peak ${peak}; audio p95 ${p.audioP95?.toFixed(3)} ms; frame p95 ${p.p95.toFixed(1)} ms`);
    expect(p.audioP95).not.toBeNull();
    expect(p.audioP95!).toBeLessThanOrEqual(1);
    expect(errors, errors.join('\n')).toEqual([]);
  });
}

test('the mix measures −18 ± 2 LUFS over an autopilot race on Neon Bay at the default sliders', async ({ page }) => {
  test.skip(!process.env.MEASURE_LOUDNESS, 'a measurement for the mix pass: MEASURE_LOUDNESS=1');
  test.setTimeout(1_500_000);
  await page.goto('/?autopilot=1&perf=1&debug=1&quality=low&world=neon-bay');
  await page.waitForFunction(() => (window as unknown as { __machzero?: Debug }).__machzero?.race !== undefined, undefined, { timeout: 60_000 });
  await unlock(page);
  await expect.poll(async () => (await audio(page)).song, { timeout: 120_000 }).toBe('neon-bay');
  type Sliders = { music: number; effects: number };
  /** Restart (the meter starts again at the countdown) and read the loudness after `seconds`, or at the results. */
  const measure = async (sl: Sliders, seconds: number) => {
    await page.evaluate((v) => {
      const s = (window as unknown as { __machzero: { app: { settings: { musicVolume: { value: number }; sfxVolume: { value: number } } } } }).__machzero.app.settings;
      s.musicVolume.value = v.music;
      s.sfxVolume.value = v.effects;
      (window as unknown as { __machzero: { restartRace(): void } }).__machzero.restartRace();
    }, sl);
    const t0 = Date.now();
    const log: string[] = [];
    for (;;) {
      await page.waitForTimeout(5000);
      const a = await audio(page);
      const st = await page.evaluate(() => (window as unknown as { __machzero: Debug }).__machzero.race?.state);
      log.push(`${((Date.now() - t0) / 1000).toFixed(0)} s: S ${a.loudness?.short.toFixed(1)} I ${a.loudness?.integrated.toFixed(1)}`);
      if (st === 'results' || Date.now() - t0 > seconds * 1000) break;
    }
    const a = await audio(page);
    return { integrated: a.loudness?.integrated ?? NaN, seconds: (Date.now() - t0) / 1000, log };
  };
  // The parts first (100 s of racing each), then the whole race at the default sliders.
  const fx = await measure({ music: 0, effects: 1 }, 100);
  const music = await measure({ music: 0.7, effects: 0 }, 100);
  const all = await measure({ music: 0.7, effects: 1 }, 800);
  console.log(
    `[loudness] Neon Bay: effects alone ${fx.integrated.toFixed(2)} LUFS (${fx.seconds.toFixed(0)} s); music alone ${music.integrated.toFixed(2)} (${music.seconds.toFixed(0)} s); ` +
      `the whole race at the default sliders ${all.integrated.toFixed(2)} LUFS over ${all.seconds.toFixed(0)} s\n  ${all.log.join('\n  ')}`,
  );
  expect(Math.abs(all.integrated + 18)).toBeLessThanOrEqual(2);
});
