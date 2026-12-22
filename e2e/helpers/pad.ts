import type { Page } from '@playwright/test';

/**
 * A mocked standard-mapping gamepad for e2e specs (one copy; IMPLEMENTATION §G). `installPad` before `goto`, then
 * `padPress` a button (pressed for two of the game's polls, then released for two) or `padHold` a trigger value.
 *
 * The mock also caps a press at PRESS_MAX_POLLS polls (`pulse`): the game polls on every fixed step, and a slow frame
 * runs up to 12 steps at once. Without the cap, a press released by a round trip from the test could look held past
 * the menu's 0.35 s repeat delay on a loaded machine, and one press would move twice.
 */

export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

type PadWindow = Window & { __pad: { buttons: { pressed: boolean; value: number }[]; axes: number[]; polls: number; pulse: number[] } };

export async function installPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const w = window as unknown as PadWindow;
    w.__pad = { buttons, axes: [0, 0, 0, 0], polls: 0, pulse: buttons.map(() => -1) };
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        w.__pad.polls++;
        // A pressed button reads pressed for at most its remaining polls, then released (pulse -1: not pressed by padPress).
        w.__pad.pulse.forEach((n, i) => {
          if (n < 0) return;
          buttons[i].pressed = n > 0;
          buttons[i].value = n > 0 ? 1 : 0;
          w.__pad.pulse[i] = n > 0 ? n - 1 : -1;
        });
        return [{ connected: true, mapping: 'standard', axes: w.__pad.axes, buttons: w.__pad.buttons }];
      },
    });
  });
}

/** Wait until the game has polled the pad twice more. */
export async function polled(page: Page): Promise<void> {
  const n = await page.evaluate(() => (window as unknown as PadWindow).__pad.polls);
  await page.waitForFunction((n0) => (window as unknown as PadWindow).__pad.polls >= n0 + 2, n, { timeout: 60_000 });
}

/** Set a button's value (pressed above half travel, as a trigger reads). */
export async function padHold(page: Page, index: number, value: number): Promise<void> {
  await page.evaluate(
    ([i, v]) => {
      const b = (window as unknown as PadWindow).__pad.buttons[i];
      b.value = v;
      b.pressed = v > 0.5;
    },
    [index, value] as const,
  );
  await polled(page);
}

/** Polls a press may last at most: 0.2 s of fixed steps, under the menu's 0.35 s repeat delay. */
const PRESS_MAX_POLLS = 24;

/** Press and release a button: pressed for two of the game's polls (never more than PRESS_MAX_POLLS), then released. */
export async function padPress(page: Page, index: number): Promise<void> {
  await page.evaluate(([i, max]) => ((window as unknown as PadWindow).__pad.pulse[i] = max), [index, PRESS_MAX_POLLS] as const);
  await polled(page);
  await page.evaluate((i) => {
    const p = (window as unknown as PadWindow).__pad.pulse;
    if (p[i] > 0) p[i] = 0;
  }, index);
  await page.waitForFunction((i) => (window as unknown as PadWindow).__pad.pulse[i] === -1, index, { timeout: 60_000 });
  await polled(page);
}
