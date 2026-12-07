import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIG } from '../../core/config';
import { InputManager, NAV_REPEAT_DELAY, NAV_REPEAT_EVERY, PAD_ECHO_MS } from '../InputManager';

interface KeyInit {
  key?: string;
  repeat?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
}

function fakeWindow(): { win: Window; target: EventTarget } {
  const target = new EventTarget();
  return { win: target as unknown as Window, target };
}

function key(target: EventTarget, type: 'keydown' | 'keyup', code: string, init: KeyInit = {}): Event {
  const e = new Event(type, { cancelable: true });
  Object.assign(e, { code, key: '', repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...init });
  target.dispatchEvent(e);
  return e;
}

function tick(input: InputManager, n = 1): void {
  for (let i = 0; i < n; i++) input.update();
}

interface PadInit {
  axes?: number[];
  pressed?: number[];
  values?: Record<number, number>;
}

function stubPad(init: PadInit): void {
  const buttons = Array.from({ length: 16 }, (_, i) => ({
    pressed: (init.pressed ?? []).includes(i) || (init.values?.[i] ?? 0) > 0.5,
    value: init.values?.[i] ?? ((init.pressed ?? []).includes(i) ? 1 : 0),
  }));
  vi.stubGlobal('navigator', {
    getGamepads: () => [{ connected: true, axes: init.axes ?? [0, 0, 0, 0], buttons }],
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('InputManager keyboard', () => {
  it('maps throttle, brake and air-brakes while held', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'KeyS');
    key(target, 'keydown', 'KeyQ');
    let c = input.sample();
    expect(c).toMatchObject({ throttle: 1, brake: 1, airbrakeLeft: 1, airbrakeRight: 0, boost: false });
    key(target, 'keyup', 'KeyW');
    key(target, 'keydown', 'KeyE');
    c = input.sample();
    expect(c).toMatchObject({ throttle: 0, airbrakeRight: 1 });
    input.dispose();
  });

  it('accepts arrow keys for throttle/brake/steer', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'ArrowUp');
    key(target, 'keydown', 'ArrowRight');
    tick(input, 60);
    const c = input.sample();
    expect(c.throttle).toBe(1);
    expect(c.steer).toBeGreaterThan(0.9);
    input.dispose();
  });

  it('ramps steering smoothly and never snaps between -1 and 1', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'KeyD');
    tick(input);
    const first = input.sample().steer;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(0.2);
    tick(input, 120);
    expect(input.sample().steer).toBeGreaterThan(0.98);

    key(target, 'keyup', 'KeyD');
    key(target, 'keydown', 'KeyA');
    let prev = input.sample().steer;
    let maxJump = 0;
    let crossedZero = false;
    for (let i = 0; i < 120; i++) {
      tick(input);
      const s = input.sample().steer;
      maxJump = Math.max(maxJump, Math.abs(s - prev));
      if (prev > 0 && s <= 0) crossedZero = true;
      prev = s;
    }
    expect(maxJump).toBeLessThan(0.17);
    expect(crossedZero).toBe(true);
    expect(prev).toBeLessThan(-0.98);

    key(target, 'keyup', 'KeyA');
    tick(input, 120);
    expect(input.sample().steer).toBe(0);
    input.dispose();
  });

  it('boost is edge-triggered: one true sample per press, ignoring key repeat', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'Space');
    expect(input.sample().boost).toBe(true);
    expect(input.sample().boost).toBe(false);
    key(target, 'keydown', 'Space', { repeat: true });
    expect(input.sample().boost).toBe(false);
    key(target, 'keyup', 'Space');
    key(target, 'keydown', 'ShiftLeft');
    expect(input.sample().boost).toBe(true);
    expect(input.sample().boost).toBe(false);
    input.dispose();
  });

  it('consume() returns true once per press for every menu action', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    const cases: Array<[string, Parameters<InputManager['consume']>[0]]> = [
      ['Escape', 'pause'],
      ['KeyP', 'pause'],
      ['Enter', 'confirm'],
      ['Backspace', 'back'],
      ['KeyM', 'mute'],
      ['KeyR', 'restart'],
      ['ArrowUp', 'up'],
      ['ArrowDown', 'down'],
    ];
    for (const [code, action] of cases) {
      expect(input.consume(action)).toBe(false);
      key(target, 'keydown', code);
      expect(input.consume(action)).toBe(true);
      expect(input.consume(action)).toBe(false);
      key(target, 'keyup', code);
    }
    input.dispose();
  });

  it('arrow left/right are also menu left/right', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'ArrowLeft');
    key(target, 'keydown', 'ArrowRight');
    expect(input.consume('left')).toBe(true);
    expect(input.consume('right')).toBe(true);
    input.dispose();
  });

  it('setBindings remaps driving keys', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    input.setBindings({ throttle: ['KeyI'], brake: ['KeyK'], left: ['KeyJ'], right: ['KeyL'], airLeft: ['KeyU'], airRight: ['KeyO'], boost: ['KeyB'], item: ['KeyG'], itemNext: ['KeyH'] });
    key(target, 'keydown', 'KeyW');
    expect(input.sample().throttle).toBe(0);
    key(target, 'keydown', 'KeyI');
    key(target, 'keydown', 'KeyB');
    const c = input.sample();
    expect(c.throttle).toBe(1);
    expect(c.boost).toBe(true);
    input.dispose();
  });

  it('C (itemNext) cycles the item once per press; F uses it', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'KeyC');
    key(target, 'keydown', 'KeyF');
    const c = input.sample();
    expect(c.itemCycle).toBe(1);
    expect(c.fire).toBe(true);
    expect(input.sample().itemCycle).toBe(0);
    input.dispose();
  });

  it('ignores keys typed into text fields or the menu UI', () => {
    class FakeEl extends EventTarget {
      constructor(
        readonly tagName: string,
        private readonly inUi = false,
      ) {
        super();
      }
      isContentEditable = false;
      uiRoot = false;
      closest(): object | null {
        return this.inUi ? {} : null;
      }
      hasAttribute(name: string): boolean {
        return name === 'data-ui-root' && this.uiRoot;
      }
    }
    vi.stubGlobal('HTMLElement', FakeEl);
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    const at = (el: FakeEl, code: string) => {
      const e = new Event('keydown', { cancelable: true });
      Object.assign(e, { code, key: '', repeat: false, ctrlKey: false, metaKey: false, altKey: false });
      Object.defineProperty(e, 'target', { value: el });
      target.dispatchEvent(e);
      return e;
    };
    const typed = at(new FakeEl('INPUT'), 'Backspace');
    expect(typed.defaultPrevented).toBe(false);
    expect(input.consume('back')).toBe(false);
    at(new FakeEl('BUTTON', true), 'Enter');
    expect(input.consume('confirm')).toBe(false);
    at(new FakeEl('CANVAS'), 'Enter');
    expect(input.consume('confirm')).toBe(true);

    // A menu button removed from the DOM while its own keydown is still being dispatched (the UI re-rendered
    // between listeners): closest() no longer finds the UI root, but the event path still contains it.
    const root = new FakeEl('DIV');
    root.uiRoot = true;
    const detached = new FakeEl('BUTTON');
    const e = new Event('keydown', { cancelable: true });
    Object.assign(e, { code: 'Escape', key: '', repeat: false, ctrlKey: false, metaKey: false, altKey: false });
    Object.defineProperty(e, 'target', { value: detached });
    Object.defineProperty(e, 'composedPath', { value: () => [detached, root, target] });
    target.dispatchEvent(e);
    expect(input.consume('pause')).toBe(false);
    input.dispose();
  });

  it('does not repeat menu actions from key auto-repeat', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'Escape');
    expect(input.consume('pause')).toBe(true);
    key(target, 'keydown', 'Escape', { repeat: true });
    expect(input.consume('pause')).toBe(false);
    input.dispose();
  });

  it('expires unconsumed menu presses', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'Backspace');
    tick(input, 40);
    expect(input.consume('back')).toBe(false);
    input.dispose();
  });

  it('clears held keys on window blur', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'KeyW');
    key(target, 'keydown', 'KeyD');
    tick(input, 30);
    target.dispatchEvent(new Event('blur'));
    tick(input, 120);
    const c = input.sample();
    expect(c.throttle).toBe(0);
    expect(c.steer).toBe(0);
    input.dispose();
  });

  it('prevents default for game keys only, and ignores browser shortcuts', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    expect(key(target, 'keydown', 'ArrowDown').defaultPrevented).toBe(true);
    expect(key(target, 'keydown', 'Space').defaultPrevented).toBe(true);
    expect(key(target, 'keydown', 'KeyW').defaultPrevented).toBe(false);
    expect(key(target, 'keydown', 'KeyR', { metaKey: true }).defaultPrevented).toBe(false);
    expect(input.consume('restart')).toBe(false);
    input.dispose();
  });

  it('dispose removes listeners', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    input.dispose();
    key(target, 'keydown', 'KeyW');
    expect(input.sample().throttle).toBe(0);
  });
});

describe('InputManager gamepad', () => {
  it('reads triggers, bumpers and the deadzoned left stick', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    stubPad({ axes: [0.1, 0], values: { 7: 0.8, 6: 0.3 }, pressed: [4] });
    input.update();
    let c = input.sample();
    expect(c.steer).toBe(0);
    expect(c.throttle).toBeCloseTo(0.8, 5);
    expect(c.brake).toBeCloseTo(0.3, 5);
    expect(c.airbrakeLeft).toBe(1);
    expect(c.airbrakeRight).toBe(0);

    stubPad({ axes: [-1, 0], pressed: [5] });
    input.update();
    c = input.sample();
    expect(c.steer).toBeCloseTo(-1, 5);
    expect(c.airbrakeRight).toBe(1);
    input.dispose();
  });

  it('A and B double as throttle and brake', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    stubPad({ pressed: [0, 1] });
    input.update();
    const c = input.sample();
    expect(c.throttle).toBe(1);
    expect(c.brake).toBe(1);
    input.dispose();
  });

  it('d-pad left/right pick the item (once per press, not the stick); Y uses it', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    stubPad({ pressed: [15, 3] });
    input.update();
    let c = input.sample();
    expect(c.itemCycle).toBe(1);
    expect(c.fire).toBe(true);
    input.update(); // still held
    expect(input.sample().itemCycle).toBe(0);
    stubPad({ pressed: [14] });
    input.update();
    expect(input.sample().itemCycle).toBe(-1);
    stubPad({ axes: [-0.9, 0, 0, 0] });
    input.update();
    c = input.sample();
    expect(c.itemCycle).toBe(0);
    input.dispose();
  });

  it('d-pad and left stick navigate menus in all four directions', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    stubPad({ pressed: [14] });
    input.update();
    expect(input.consume('left')).toBe(true);
    stubPad({ pressed: [15] });
    input.update();
    expect(input.consume('right')).toBe(true);
    stubPad({});
    input.update();
    stubPad({ axes: [0.9, 0, 0, 0] });
    input.update();
    expect(input.consume('right')).toBe(true);
    input.update();
    expect(input.consume('right')).toBe(false); // held: no repeat yet
    stubPad({ axes: [-0.9, 0, 0, 0] });
    input.update();
    expect(input.consume('left')).toBe(true);
    input.dispose();
  });

  it('a held direction repeats after a delay, then steadily', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    stubPad({ pressed: [13] });
    let presses = 0;
    const ticks = Math.round(1 / CONFIG.FIXED_DT); // hold 1 s
    for (let i = 0; i < ticks; i++) {
      input.update();
      if (input.consume('down')) presses++;
    }
    // first press + repeats at 0.35, 0.47, … ≤ 1 s
    expect(presses).toBe(1 + 1 + Math.floor((1 - NAV_REPEAT_DELAY) / NAV_REPEAT_EVERY));
    input.dispose();
  });

  it('drops arrow / Enter key echoes that follow a pad press, but not later keys', () => {
    let t = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => t);
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    stubPad({ pressed: [13] });
    input.update();
    expect(input.consume('down')).toBe(true);
    expect(key(target, 'keydown', 'ArrowDown', { key: 'ArrowDown' }).defaultPrevented).toBe(true);
    expect(input.lastDevice).toBe('pad'); // the echo never reached the keyboard handler
    t += PAD_ECHO_MS + 50;
    key(target, 'keydown', 'ArrowDown', { key: 'ArrowDown' });
    expect(input.lastDevice).toBe('keyboard');
    input.dispose();
  });

  it('boost (X), EMP (Y) and menu buttons are edge-triggered', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    stubPad({ pressed: [2, 9, 0] });
    input.update();
    expect(input.sample().boost).toBe(true);
    expect(input.sample().boost).toBe(false);
    expect(input.consume('pause')).toBe(true);
    expect(input.consume('confirm')).toBe(true);
    // Still held: no new edges.
    input.update();
    expect(input.sample().boost).toBe(false);
    expect(input.consume('pause')).toBe(false);
    expect(input.consume('confirm')).toBe(false);
    // Release and press again.
    stubPad({});
    input.update();
    stubPad({ pressed: [2] });
    input.update();
    expect(input.sample().boost).toBe(true);
    // Y fires the EMP (once per press) and no longer boosts.
    stubPad({ pressed: [3] });
    input.update();
    const c = input.sample();
    expect(c.fire).toBe(true);
    expect(c.boost).toBe(false);
    input.update();
    expect(input.sample().fire).toBe(false);
    input.dispose();
  });

  it('the item key (F by default) fires the EMP once per press', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'KeyF');
    expect(input.sample().fire).toBe(true);
    expect(input.sample().fire).toBe(false);
    input.dispose();
  });

  it('merges with the keyboard using the larger steering magnitude', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    key(target, 'keydown', 'KeyD');
    tick(input, 3); // small keyboard steer
    stubPad({ axes: [-1, 0] });
    input.update();
    expect(input.sample().steer).toBeCloseTo(-1, 5);
    input.dispose();
  });

  it('works without a gamepad API (node / older browsers)', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    vi.stubGlobal('navigator', {});
    expect(() => input.update()).not.toThrow();
    expect(input.sample().throttle).toBe(0);
    input.dispose();
  });
});

describe('InputManager devices', () => {
  it('reports a gamepad connecting and disconnecting once each', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    const changes: boolean[] = [];
    input.onPadChange = (c) => changes.push(c);
    vi.stubGlobal('navigator', { getGamepads: () => [] });
    tick(input, 3);
    expect(input.padConnected).toBe(false);
    stubPad({});
    tick(input, 3);
    expect(input.padConnected).toBe(true);
    vi.stubGlobal('navigator', { getGamepads: () => [null] });
    tick(input, 3);
    expect(input.padConnected).toBe(false);
    expect(changes).toEqual([true, false]);
    input.dispose();
  });

  it('the last-used device follows real input, not an idle connected pad', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    const devices: string[] = [];
    input.onDeviceChange = (d) => devices.push(d);
    stubPad({ axes: [0.2, 0.1] }); // resting stick drift is not use
    tick(input);
    expect(input.lastDevice).toBe('keyboard');
    stubPad({ pressed: [0] });
    tick(input);
    expect(input.lastDevice).toBe('pad');
    key(target, 'keydown', 'KeyW');
    expect(input.lastDevice).toBe('keyboard');
    stubPad({ axes: [-0.9, 0] });
    tick(input);
    expect(devices).toEqual(['pad', 'keyboard', 'pad']);
    input.dispose();
  });
});

describe('InputManager touch (IMPLEMENTATION §M7b)', () => {
  function pointer(target: EventTarget, pointerType: string): void {
    const e = new Event('pointerdown');
    Object.assign(e, { pointerType });
    target.dispatchEvent(e);
  }

  it('the device follows the last input: keyboard → touch → pad → touch', async () => {
    const { TouchInput } = await import('../TouchInput');
    const { win, target } = fakeWindow();
    const touch = new TouchInput();
    const input = new InputManager(win, touch);
    const seen: string[] = [];
    input.onDeviceChange = (d) => seen.push(d);
    key(target, 'keydown', 'KeyW');
    expect(input.lastDevice).toBe('keyboard');
    pointer(target, 'touch');
    expect(input.lastDevice).toBe('touch');
    pointer(target, 'mouse'); // a mouse click is not touch
    expect(input.lastDevice).toBe('touch');
    stubPad({ pressed: [0] });
    tick(input);
    expect(input.lastDevice).toBe('pad');
    touch.press('boost', true); // a press on a touch control also counts
    expect(input.lastDevice).toBe('touch');
    key(target, 'keydown', 'KeyS');
    expect(input.lastDevice).toBe('keyboard');
    expect(seen).toEqual(['touch', 'pad', 'touch', 'keyboard']);
  });

  it('merges: steer is the largest of the three, the rest the largest, the latches OR-ed; pause is a menu press', async () => {
    const { TouchInput } = await import('../TouchInput');
    const { win, target } = fakeWindow();
    const touch = new TouchInput();
    const input = new InputManager(win, touch);
    stubPad({ axes: [0.5, 0, 0, 0], values: { 6: 0.4 } });
    tick(input);
    touch.steerStart(1, 0);
    touch.steerMove(1, -60); // full left on medium sensitivity
    touch.press('throttle', true);
    let c = input.sample();
    expect(c.steer).toBe(-1);
    expect(c.throttle).toBe(1);
    expect(c.brake).toBeCloseTo(0.4, 5);
    touch.steerMove(1, -10); // small: the pad's steer is larger now
    c = input.sample();
    expect(c.steer).toBeGreaterThan(0.4);
    touch.press('boost', true);
    touch.press('item', true);
    touch.press('itemNext', true);
    c = input.sample();
    expect(c.boost).toBe(true);
    expect(c.fire).toBe(true);
    expect(c.itemCycle).toBe(1);
    c = input.sample();
    expect(c.boost).toBe(false);
    touch.press('pause', true);
    tick(input);
    expect(input.consume('pause')).toBe(true);
    expect(input.consume('pause')).toBe(false);
    // Blur lets go of every touch control.
    target.dispatchEvent(new Event('blur'));
    expect(touch.isHeld('throttle')).toBe(false);
    expect(touch.steerOrigin).toBeNull();
  });

  it('without a TouchInput nothing changes (no pointer listener)', () => {
    const { win, target } = fakeWindow();
    const input = new InputManager(win);
    pointer(target, 'touch');
    expect(input.lastDevice).toBe('keyboard');
  });
});

describe('InputManager pad remapping (IMPLEMENTATION §M7c)', () => {
  it('the default bindings drive as before; a remap moves boost and throttle and keeps the menu buttons', async () => {
    const { DEFAULT_PAD_BINDINGS } = await import('../../save/schema');
    const { win } = fakeWindow();
    const input = new InputManager(win);
    input.setPadBindings(DEFAULT_PAD_BINDINGS);
    stubPad({ pressed: [2], values: { 7: 0.6 } });
    tick(input);
    let c = input.sample();
    expect(c.throttle).toBeCloseTo(0.6, 5);
    expect(c.boost).toBe(true);
    // Remap: boost on RB, throttle on Ⓧ (and LT); Ⓧ no longer boosts.
    input.setPadBindings({ ...DEFAULT_PAD_BINDINGS, boost: [5], throttle: [2, 6], airRight: [0] });
    stubPad({ pressed: [2] });
    tick(input);
    c = input.sample();
    expect(c.throttle).toBe(1);
    expect(c.boost).toBe(false);
    stubPad({ pressed: [2, 5] });
    tick(input);
    expect(input.sample().boost).toBe(true);
    // Ⓐ is still confirm in the menus, whatever it drives.
    stubPad({ pressed: [0] });
    tick(input);
    expect(input.consume('confirm')).toBe(true);
    expect(input.sample().airbrakeRight).toBe(1);
    expect(input.padButtonsDown()).toEqual([0]);
  });
});

describe('InputManager garageShipStep (IMPLEMENTATION §G decision 12)', () => {
  it('LT steps back and RT forward, once per press, above half travel', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    expect(input.garageShipStep()).toBe(0); // no pad API stubbed yet
    stubPad({ values: { 7: 0.8 } });
    expect(input.garageShipStep()).toBe(1);
    expect(input.garageShipStep()).toBe(0); // held: no repeat
    stubPad({ values: { 7: 0.3 } });
    expect(input.garageShipStep()).toBe(0); // released below half
    stubPad({ values: { 7: 0.9 } });
    expect(input.garageShipStep()).toBe(1);
    stubPad({ values: { 6: 0.4 } });
    expect(input.garageShipStep()).toBe(0); // half travel not reached
    stubPad({ values: { 6: 0.7 } });
    expect(input.garageShipStep()).toBe(-1);
    expect(input.garageShipStep()).toBe(0);
    input.dispose();
  });

  it('both triggers pressed together cancel; no pad gives 0', () => {
    const { win } = fakeWindow();
    const input = new InputManager(win);
    stubPad({ values: { 6: 1, 7: 1 } });
    expect(input.garageShipStep()).toBe(0);
    vi.stubGlobal('navigator', { getGamepads: () => [] });
    expect(input.garageShipStep()).toBe(0);
    input.dispose();
  });
});
