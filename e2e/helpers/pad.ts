import type { Page } from '@playwright/test';

/**
 * A mocked standard-mapping gamepad for e2e specs (one copy; IMPLEMENTATION §G). `installPad` before `goto`, then
 * `padPress` a button (pressed for two of the game's polls, then released for two) or `padHold` a trigger value.
 */

export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 } as const;

type PadWindow = Window & { __pad: { buttons: { pressed: boolean; value: number }[]; axes: number[]; polls: number } };

export async function installPad(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    const w = window as unknown as PadWindow;
    w.__pad = { buttons, axes: [0, 0, 0, 0], polls: 0 };
    Object.defineProperty(navigator, 'getGamepads', {
      value: () => {
        w.__pad.polls++;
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

/** Press and release a button. */
export async function padPress(page: Page, index: number): Promise<void> {
  await padHold(page, index, 1);
  await padHold(page, index, 0);
}
