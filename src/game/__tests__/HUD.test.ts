import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHIP_ROSTER } from '../../core/config';
import type { HudActions, ShipState } from '../../core/contracts';
import { EventBus, type GameEvents } from '../../core/events';
import { HUD, SPLIT_SECONDS, TUTORIAL_GAP, TUTORIAL_MAX_W, TUTORIAL_MIN_W, TUTORIAL_MIRROR_MAX_W, TUTORIAL_MIRROR_MIN_W, firstClearSlot, formatSplit, separateTags, trialSplit, tutorialPlacement, tutorialPlacementRight } from '../HUD';
import { RaceManager } from '../RaceManager';
import { rosterOf } from '../pilotPortrait';
import { buildRaceField, defaultLoadout } from '../../content/pilots';
import { makeCircleTrack, makeShip, placeShip } from './helpers';

/** Just enough of a DOM to exercise HUD/Minimap code paths in a node environment. */
class FakeEl {
  children: FakeEl[] = [];
  parent: FakeEl | null = null;
  className = '';
  dataset: Record<string, string> = {};
  style: Record<string, unknown> & { setProperty(k: string, v: string): void } = { setProperty: () => undefined };
  attrs: Record<string, string> = {};
  listeners: Record<string, Array<(e: unknown) => void>> = {};
  width = 0;
  height = 0;
  offsetWidth = 1;
  private text = '';
  disabled = false;
  type = '';
  constructor(readonly tag: string) {}
  get textContent(): string {
    return this.children.length ? this.children.map((c) => c.textContent).join('') : this.text;
  }
  set textContent(v: string) {
    this.children = [];
    this.text = v;
  }
  classList = {
    add: (...c: string[]) => {
      for (const n of c) if (!this.className.split(' ').includes(n)) this.className = `${this.className} ${n}`.trim();
    },
    remove: (...c: string[]) => {
      this.className = this.className.split(' ').filter((n) => n && !c.includes(n)).join(' ');
    },
    toggle: (n: string, force?: boolean) => {
      const has = this.className.split(' ').includes(n);
      const want = force ?? !has;
      if (want) this.classList.add(n);
      else this.classList.remove(n);
      return want;
    },
    contains: (n: string) => this.className.split(' ').includes(n),
  };
  appendChild(c: FakeEl): FakeEl {
    c.parent = this;
    this.children.push(c);
    return c;
  }
  remove(): void {
    if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
  }
  setAttribute(k: string, v: string): void {
    this.attrs[k] = v;
  }
  addEventListener(t: string, fn: (e: unknown) => void): void {
    (this.listeners[t] ??= []).push(fn);
  }
  click(): void {
    for (const fn of this.listeners.click ?? []) fn({ stopPropagation: () => undefined });
  }
  blur(): void {}
  getContext(): unknown {
    return new Proxy({}, { get: () => () => undefined, set: () => true });
  }
  find(cls: string): FakeEl | null {
    if (this.className.split(' ').includes(cls)) return this;
    for (const c of this.children) {
      const f = c.find(cls);
      if (f) return f;
    }
    return null;
  }
  findAll(cls: string, out: FakeEl[] = []): FakeEl[] {
    if (this.className.split(' ').includes(cls)) out.push(this);
    for (const c of this.children) c.findAll(cls, out);
    return out;
  }
}

describe('HUD (fake DOM smoke test)', () => {
  const winListeners: Record<string, Array<(e: unknown) => void>> = {};

  beforeEach(() => {
    vi.stubGlobal('document', {
      createElement: (t: string) => new FakeEl(t),
      createElementNS: (_ns: string, t: string) => new FakeEl(t),
    });
    vi.stubGlobal('window', {
      devicePixelRatio: 1,
      addEventListener: (t: string, fn: (e: unknown) => void) => (winListeners[t] ??= []).push(fn),
      removeEventListener: () => undefined,
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows "EMP INCOMING" while a CPU EMP is on its way, with or without items (M6a, §M6.6)', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const root = new FakeEl('div');
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false });
    const warn = root.find('mz-emp-warn')! as unknown as { hidden: boolean };
    const items = root.find('mz-items')! as unknown as { hidden: boolean };
    hud.setItems(null, 0);
    expect(warn.hidden).toBe(true);
    // No items: the chip stays hidden, the warning shows.
    hud.setItems(null, 0.4);
    expect(warn.hidden).toBe(false);
    expect(items.hidden).toBe(true);
    // It lands: hidden again.
    hud.setItems(null, 0);
    expect(warn.hidden).toBe(true);
    // With items, the view's own `incoming` still works for older callers.
    hud.setItems({ selected: 'emp', counts: { emp: 1, shield: 0, mine: 0 }, shield: 0, incoming: 0.2 });
    expect(warn.hidden).toBe(false);
    expect(items.hidden).toBe(false);
    hud.dispose();
  });

  it('shows the grid intro card with every pilot, and the draft chip while the player drafts', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const field = buildRaceField({ playerName: 'ACE', playerLoadout: defaultLoadout(), tier: 'pilot' });
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const root = new FakeEl('div');
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false, roster: rosterOf(field) });
    const container = root.children[0];
    const rows = container.find('mz-intro')!.findAll('mz-intro-row');
    expect(rows).toHaveLength(8);
    // Grid order: P1 first; the player (P5 off Rookie) is marked and has no catchphrase.
    expect(rows[0].find('slot')!.textContent).toBe('P1');
    const mine = rows.find((r) => r.className.includes('player'))!;
    expect(mine.find('slot')!.textContent).toBe('P5');
    expect(mine.find('quote')!.textContent).toBe('YOU');
    expect(rows.some((r) => r.find('quote')!.textContent === '“Smooth is fast, cadet.”')).toBe(true);
    expect(hud.introShown).toBe(false);
    hud.setIntro(true);
    expect(hud.introShown).toBe(true);
    hud.setIntro(false);
    expect(hud.introShown).toBe(false);

    const chip = container.find('mz-draft')! as unknown as { hidden: boolean };
    expect(chip.hidden).toBe(true);
    bus.emit('ship:draft', { shipId: 3, active: true });
    expect(chip.hidden).toBe(true); // a rival's draft
    bus.emit('ship:draft', { shipId: 0, active: true });
    expect(chip.hidden).toBe(false);
    bus.emit('ship:draft', { shipId: 0, active: false });
    expect(chip.hidden).toBe(true);
    hud.dispose();
  });

  it('Time Trial (IMPLEMENTATION §M8b step 7): no position or items, TARGET, the split at each lap line and the DEV tag', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const ship = makeShip(0, true, 'steady');
    placeShip(ship, track, 0.99, 0);
    const race = new RaceManager(track, [ship], bus);
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const root = new FakeEl('div');
    const medalTimes = { gold: 93.6, silver: 97.3, bronze: 102.8 };
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false, trial: { medalTimes, held: 'bronze', bestLaps: [33, 31, 31] } });
    const c = root.children[0];
    expect(c.dataset.mode).toBe('trial');
    // TARGET: the medal after the one held, by name and time.
    const target = c.find('mz-target')!;
    expect(target.find('mz-medal')!.textContent).toBe('SILVER');
    expect(target.textContent).toContain('1:37.300');
    // The split: the player's elapsed time against the best ghost's at each lap line, for 3 s.
    const split = c.find('mz-split')! as unknown as FakeEl & { hidden: boolean };
    expect(split.hidden).toBe(true);
    race.start();
    bus.emit('race:state', { state: 'racing', prev: 'countdown' });
    bus.emit('race:lap', { shipId: 3, lap: 1, laps: 3, lapTime: 30, isBest: true, isRecord: false });
    expect(split.hidden).toBe(true); // not the player
    bus.emit('race:lap', { shipId: 0, lap: 1, laps: 3, lapTime: 32.58, isBest: true, isRecord: false });
    expect(split.hidden).toBe(false);
    expect(split.textContent).toBe('▲ −0.42');
    expect(split.dataset.s).toBe('ahead');
    for (let t = 0; t < SPLIT_SECONDS + 0.1; t += 0.1) hud.update(race.snapshot(), 0.1, 0, [], { x: 0.5, y: 0.25, visible: true });
    expect(split.hidden).toBe(true);
    bus.emit('race:lap', { shipId: 0, lap: 2, laps: 3, lapTime: 31.6, isBest: false, isRecord: false });
    expect(split.textContent).toBe('▼ +0.18');
    expect(split.dataset.s).toBe('behind');
    // The DEV tag follows the projected dev ghost while racing.
    const tag = c.find('mz-ghost-tag')! as unknown as FakeEl & { hidden: boolean };
    hud.update(race.snapshot(), 1 / 60, 0, [], { x: 0.5, y: 0.25, visible: true });
    expect(tag.hidden).toBe(race.state !== 'racing' && race.state !== 'countdown');
    hud.dispose();
  });

  it('a duel (IMPLEMENTATION §GD.4): TARGET reads vs the rival, splits are against the rival, the rival tag shows the name', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const ship = makeShip(0, true, 'steady');
    placeShip(ship, track, 0.99, 0);
    const race = new RaceManager(track, [ship], bus);
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const root = new FakeEl('div');
    const medalTimes = { gold: 93.6, silver: 97.3, bronze: 102.8 };
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false, trial: { medalTimes, held: 'gold', bestLaps: [33, 31, 31], rival: { pilot: 'VEGA', laps: [30, 31, 32] } } });
    const c = root.children[0];
    const target = c.find('mz-target')!;
    expect(target.find('mz-medal')!.textContent).toBe('VS VEGA');
    expect(target.find('mz-medal')!.dataset.medal).toBe('rival');
    expect(target.textContent).toContain('1:33.000');
    const split = c.find('mz-split')! as unknown as FakeEl & { hidden: boolean };
    race.start();
    bus.emit('race:state', { state: 'racing', prev: 'countdown' });
    bus.emit('race:lap', { shipId: 0, lap: 1, laps: 3, lapTime: 30.5, isBest: true, isRecord: false });
    expect(split.textContent).toBe('▼ +0.50');
    expect(split.dataset.s).toBe('behind');
    expect(split.attrs['aria-label']).toBe('0.50 seconds behind VEGA');
    bus.emit('race:lap', { shipId: 0, lap: 2, laps: 3, lapTime: 29.9, isBest: true, isRecord: false });
    expect(split.textContent).toBe('▲ −0.60');
    expect(split.attrs['aria-label']).toBe('0.60 seconds ahead of VEGA');
    // Two tags: DEV over the dev ghost, the rival's name over the rival.
    const tags = c.findAll('mz-ghost-tag') as unknown as (FakeEl & { hidden: boolean })[];
    expect(tags.map((t) => t.textContent)).toEqual(['DEV', 'VEGA']);
    expect(tags[1].dataset.ghost).toBe('rival');
    hud.update(race.snapshot(), 1 / 60, 0, [], { x: 0.5, y: 0.25, visible: false }, { x: 0.3, y: 0.4, visible: true });
    expect(tags[0].hidden).toBe(true);
    expect(tags[1].hidden).toBe(false);
    expect(tags[1].style.transform).toContain('30.0vw');
    hud.update(race.snapshot(), 1 / 60, 0, [], { x: 0.5, y: 0.25, visible: true }, { x: 0.3, y: 0.4, visible: false });
    expect(tags[0].hidden).toBe(false);
    expect(tags[1].hidden).toBe(true);
    hud.dispose();
  });

  it('a party run (IMPLEMENTATION §DP.5): the first run has no ghost and TARGET reads SET THE TIME; the leader races as the rival', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const ship = makeShip(0, true, 'steady');
    placeShip(ship, track, 0.99, 0);
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const medalTimes = { gold: 93.6, silver: 97.3, bronze: 102.8 };
    const r1 = new FakeEl('div');
    const first = new HUD(r1 as unknown as HTMLElement, bus, track, actions, { showTitle: false, trial: { medalTimes, held: null, bestLaps: null, rival: null, party: true } });
    const root1 = r1.children[0];
    const target = root1.find('mz-target')!;
    expect(target.find('mz-medal')!.textContent).toBe('SET THE TIME');
    expect(target.find('mz-medal')!.dataset.medal).toBe('party');
    expect(target.find('mz-num')!.textContent).toBe('');
    first.dispose();
    const r2 = new FakeEl('div');
    const next = new HUD(r2 as unknown as HTMLElement, bus, track, actions, { showTitle: false, trial: { medalTimes, held: null, bestLaps: null, rival: { pilot: 'ORION', laps: [31.25] }, party: true } });
    const root2 = r2.children[0];
    expect(root2.find('mz-target')!.find('mz-medal')!.textContent).toBe('VS ORION');
    expect(root2.find('mz-target')!.textContent).toContain('0:31.250');
    next.dispose();
  });

  it('when the DEV tag and the rival tag would overlap, the rival tag sits above (IMPLEMENTATION §DP.2)', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const ship = makeShip(0, true, 'steady');
    placeShip(ship, track, 0.99, 0);
    const race = new RaceManager(track, [ship], bus);
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const root = new FakeEl('div');
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false, trial: { medalTimes: { gold: 93.6, silver: 97.3, bronze: 102.8 }, held: null, bestLaps: null, rival: { pilot: 'VEGA', laps: [30, 31, 32] } } });
    const tags = root.children[0].findAll('mz-ghost-tag') as unknown as (FakeEl & { hidden: boolean; offsetHeight: number })[];
    // Laid out as on a 1000 × 600 window: DEV 40 px wide, VEGA 90 px, both 18 px tall.
    tags[0].offsetWidth = 40;
    tags[1].offsetWidth = 90;
    tags[0].offsetHeight = 18;
    tags[1].offsetHeight = 18;
    race.start();
    bus.emit('race:state', { state: 'racing', prev: 'countdown' });
    const vh = (t: FakeEl) => Number(/,\s*([\d.-]+)vh/.exec(t.style.transform as string)![1]);
    hud.update(race.snapshot(), 1 / 60, 0, [], { x: 0.5, y: 0.4, visible: true }, { x: 0.51, y: 0.41, visible: true });
    expect(vh(tags[1])).toBeLessThan(vh(tags[0]));
    // Apart: each where its ghost is.
    hud.update(race.snapshot(), 1 / 60, 0, [], { x: 0.2, y: 0.4, visible: true }, { x: 0.8, y: 0.41, visible: true });
    expect(vh(tags[1])).toBeCloseTo(41, 1);
    hud.dispose();
  });

  it('a trial with no rival has one tag, DEV', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const root = new FakeEl('div');
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false, trial: { medalTimes: { gold: 93.6, silver: 97.3, bronze: 102.8 }, held: null, bestLaps: null } });
    expect((root.children[0].findAll('mz-ghost-tag') as unknown as FakeEl[]).map((t) => t.textContent)).toEqual(['DEV']);
    hud.dispose();
  });

  it('a 5-lap cup race (IMPLEMENTATION §CD): the lap box reads /5; FINAL LAP comes after lap 4, not lap 2', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const ship = makeShip(0, true, 'steady');
    placeShip(ship, track, 0.99, 0);
    const race = new RaceManager(track, [ship], bus, undefined, undefined, 5);
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const root = new FakeEl('div');
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false });
    const c = root.children[0];
    race.start();
    hud.update(race.snapshot(), 1 / 60);
    expect(race.state).toBe('countdown');
    expect(c.find('mz-lap-of')!.textContent).toBe('/5');
    const toasts = () => c.find('mz-toasts')!.children.map((t) => t.textContent);
    for (const lap of [1, 2, 3]) bus.emit('race:lap', { shipId: 0, lap, laps: 5, lapTime: 30, isBest: false, isRecord: false });
    expect(toasts()).not.toContain('FINAL LAP');
    bus.emit('race:lap', { shipId: 0, lap: 4, laps: 5, lapTime: 30, isBest: false, isRecord: false });
    expect(toasts()).toContain('FINAL LAP');
    hud.dispose();
  });

  it('the tutorial prompt (IMPLEMENTATION §M8c): icon, line, the control for each device; SKIP and the pause SKIP TUTORIAL', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    let skipped = 0;
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined, onSkipTutorial: () => void skipped++ };
    const root = new FakeEl('div');
    const label = { kb: 'SPACE', pad: 'Ⓧ', touch: 'BOOST' };
    const labels = { steer: { kb: 'A D', pad: 'LEFT STICK', touch: 'SLIDE LEFT THUMB' }, boost: label, airbrake: label, pit: label, item: label };
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false, tutorial: { labels } });
    const c = root.children[0];
    const box = c.find('mz-tutorial')! as unknown as FakeEl & { hidden: boolean };
    expect(box.hidden).toBe(true);
    hud.setTutorial('steer', false);
    expect(box.hidden).toBe(false);
    expect(box.dataset.step).toBe('steer');
    expect(box.find('mz-tutorial-text')!.textContent).toBe('STEER');
    const key = box.find('mz-tutorial-key')!;
    expect([key.find('mz-k-kb')!.textContent, key.find('mz-k-pad')!.textContent, key.find('mz-k-touch')!.textContent]).toEqual(['A D', 'LEFT STICK', 'SLIDE LEFT THUMB']);
    hud.setTutorial('boost', false);
    expect(box.find('mz-k-kb')!.textContent).toBe('SPACE');
    box.find('mz-tutorial-skip')!.click();
    expect(skipped).toBe(1);
    const pauseSkip = c.find('mz-pause')!.findAll('mz-btn').find((b) => b.textContent === 'SKIP TUTORIAL')! as unknown as FakeEl & { hidden: boolean };
    pauseSkip.click();
    expect(skipped).toBe(2);
    hud.setTutorial(null, true);
    expect(box.hidden).toBe(true);
    expect(pauseSkip.hidden).toBe(true);
    hud.dispose();
  });

  it('the health warning (BF.4): 40 → 22 → 9 → the pit → 35%: the bar flashes in the red, faster when critical; the edges pulse, not in the pit', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const ships: ShipState[] = SHIP_ROSTER.map((d) => {
      const s = makeShip(d.id, d.isPlayer, d.personality);
      placeShip(s, track, 0.99 - d.gridIndex * 0.003, 0);
      return s;
    });
    const race = new RaceManager(track, ships, bus);
    const actions: HudActions = { onStart: () => undefined, onRestart: () => undefined, onResume: () => undefined, onToggleMute: () => undefined };
    const root = new FakeEl('div');
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions, { showTitle: false });
    race.start();
    for (let i = 0; i < 4 * 60 && race.state !== 'racing'; i++) race.fixedUpdate(1 / 60);
    expect(race.state).toBe('racing');
    const p = ships[0];
    const max = p.def.stats.energyMax;
    const box = root.find('mz-energy')!;
    const strip = root.find('mz-strip')!;
    const layer = root.find('mz-race')!;
    const at = (pct: number, inPit = false) => {
      p.energy = (pct / 100) * max;
      p.inPit = inPit;
      hud.update(race.snapshot(), 1 / 60);
      return [box.classList.contains('low'), box.classList.contains('critical'), layer.classList.contains('mz-critical'), strip.classList.contains('low'), strip.classList.contains('critical')];
    };
    expect(at(40)).toEqual([false, false, false, false, false]);
    expect(at(22)).toEqual([true, false, false, true, false]);
    expect(at(9)).toEqual([true, true, true, true, true]);
    expect(at(12)).toEqual([true, true, true, true, true]); // critical holds to 13%
    expect(at(12, true)).toEqual([true, true, false, true, true]); // the pit: no edge pulse
    expect(at(28, true)).toEqual([true, false, false, true, false]); // low holds to 30%
    expect(at(35)).toEqual([false, false, false, false, false]);
    hud.dispose();
  });

  it('splits: elapsed time against the best ghost, and their text', () => {
    expect(trialSplit([32, 31], [33, 31, 31], 1)).toBeCloseTo(-1, 9);
    expect(trialSplit([32, 31.5], [33, 31, 31], 2)).toBeCloseTo(-0.5, 9);
    expect(trialSplit([32], null, 1)).toBeNull();
    expect(trialSplit([32], [33], 2)).toBeNull();
    expect(formatSplit(-0.4249)).toBe('▲ −0.42');
    expect(formatSplit(0.4251)).toBe('▼ +0.43');
    expect(formatSplit(0)).toBe('▲ −0.00');
  });

  it('builds all screens, follows race state and renders results', () => {
    const track = makeCircleTrack(500);
    const bus = new EventBus<GameEvents>();
    const ships: ShipState[] = SHIP_ROSTER.map((d) => {
      const s = makeShip(d.id, d.isPlayer, d.personality);
      placeShip(s, track, 0.99 - d.gridIndex * 0.003, 0);
      return s;
    });
    const race = new RaceManager(track, ships, bus);
    const calls = { start: 0, restart: 0, resume: 0, mute: 0 };
    const actions: HudActions = {
      onStart: () => void (calls.start++, race.start()),
      onRestart: () => void calls.restart++,
      onResume: () => void calls.resume++,
      onToggleMute: () => void calls.mute++,
    };
    const root = new FakeEl('div');
    const hud = new HUD(root as unknown as HTMLElement, bus, track, actions);
    const container = root.children[0];
    expect(container.dataset.state).toBe('title');

    hud.update(race.snapshot(), 1 / 60);
    expect(container.dataset.state).toBe('title');

    // Buttons call back into HudActions.
    const big = container.find('mz-title')!.findAll('mz-btn')[0];
    big.click();
    expect(calls.start).toBe(1);
    expect(race.state).toBe('countdown');

    // Countdown text follows the snapshot.
    hud.update(race.snapshot(), 1 / 60);
    expect(container.dataset.state).toBe('countdown');
    expect(container.find('mz-countdown')!.textContent).toBe('3');

    // Race a few seconds; HUD numbers update.
    for (let i = 0; i < 4 * 60; i++) {
      race.fixedUpdate(1 / 60);
      ships[0].speed = 100;
      hud.update(race.snapshot(), 1 / 60);
    }
    expect(container.dataset.state).toBe('racing');
    expect(container.find('mz-speed-num')!.textContent).toBe(String(Math.round(100 * 7.9)));
    expect(container.find('mz-boost')!.dataset.s).toBe('locked');
    bus.emit('race:lap', { shipId: 0, lap: 1, laps: 3, lapTime: 80, isBest: true, isRecord: true });
    bus.emit('ship:lowEnergy', { shipId: 0 });
    expect(container.find('mz-toasts')!.children.length).toBeGreaterThan(0);

    // Pause overlay.
    race.pause(true);
    hud.update(race.snapshot(), 1 / 60);
    expect(container.dataset.state).toBe('paused');
    const pauseBtns = container.find('mz-pause')!.findAll('mz-btn');
    pauseBtns[0].click();
    expect(calls.resume).toBe(1);
    pauseBtns[1].click();
    expect(calls.restart).toBe(1);
    race.pause(false);

    // Results: finish the player then wait for the delay.
    ships[0].energy = 0;
    for (let i = 0; i < 6 * 60; i++) race.fixedUpdate(1 / 60);
    expect(race.state).toBe('results');
    bus.emit('economy:credits', { delta: 1200, total: 4350 }); // the App pays at race:results
    hud.update(race.snapshot(), 1 / 60);
    expect(container.dataset.state).toBe('results');
    const results = container.find('mz-results')!;
    expect(results.find('mz-heading')!.textContent).toBe('RETIRED');
    expect(results.find('mz-table')!.findAll('row').length).toBe(4);
    expect(results.find('mz-credits')!.textContent).toBe('+1,200 CREDITS4,350 IN THE BANK');
    results.findAll('mz-btn')[0].click();
    expect(calls.restart).toBe(2);

    // Mute events from the audio system relabel the buttons.
    bus.emit('audio:mute', { muted: true });
    expect(container.findAll('mz-chip')[0].textContent).toContain('OFF');
  });
});

describe('tutorialPlacement (IMPLEMENTATION §BF.1)', () => {
  const race = { left: 0, top: 0, right: 667, bottom: 375 };
  it('puts the prompt under the position box, left-aligned, as wide as the room before the lap box (at most 280)', () => {
    // The iPhone SE, measured: the position box 24, 22, 102 × 48; the lap box from x 239 to its bottom at 89.
    const p = tutorialPlacement(race, { left: 24, top: 22, right: 126, bottom: 70 }, { left: 239, top: 6, right: 428, bottom: 89 });
    expect(p).toEqual({ left: 24, top: 70 + TUTORIAL_GAP, width: 239 - 24 - 12, under: false });
    const wide = tutorialPlacement({ left: 0, top: 0, right: 1280, bottom: 720 }, { left: 38, top: 35, right: 200, bottom: 120 }, { left: 464, top: 26, right: 816, bottom: 140 });
    expect(wide.width).toBe(TUTORIAL_MAX_W);
    expect(wide.under).toBe(false);
  });
  it('drops below the lap box when the room is under 200, at up to 280', () => {
    // The SE with the notch on the left: the race layer starts 47 px in.
    const r = { left: 47, top: 0, right: 667, bottom: 354 };
    const p = tutorialPlacement(r, { left: 71, top: 22, right: 173, bottom: 70 }, { left: 262, top: 6, right: 451, bottom: 89 });
    expect(262 - 71 - 12).toBeLessThan(TUTORIAL_MIN_W);
    expect(p).toEqual({ left: 24, top: 89 + TUTORIAL_GAP, width: TUTORIAL_MAX_W, under: true });
  });
  it('is measured from the race layer, so the safe-area insets move it', () => {
    const p = tutorialPlacement({ left: 0, top: 10, right: 800, bottom: 400 }, { left: 30, top: 32, right: 130, bottom: 80 }, { left: 300, top: 16, right: 500, bottom: 100 });
    expect(p.top).toBe(80 - 10 + TUTORIAL_GAP);
    expect(p.left).toBe(30);
  });
  it('has a mirrored slot under the minimap, right-aligned with it, as wide as the room after the lap box (at most 240)', () => {
    // The iPhone SE left-handed, measured: the minimap 531..654 down to 123, the lap box 237..430.
    const p = tutorialPlacementRight(race, { left: 237, top: 16, right: 430, bottom: 88 }, { left: 531, top: 18, right: 654, bottom: 123 });
    const width = 654 - 430 - 12;
    expect(p).toEqual({ left: 654 - width, top: 123 + TUTORIAL_GAP, width, under: false });
    // On a wide screen it stops at 240, in the right third of a phone (the iPhone 13 with the notch on the right: the
    // race layer ends 47 px in, its right third starts at 531).
    const wide = tutorialPlacementRight({ left: 0, top: 0, right: 1280, bottom: 720 }, { left: 464, top: 26, right: 816, bottom: 140 }, { left: 1050, top: 30, right: 1240, bottom: 220 });
    expect(wide).toEqual({ left: 1240 - TUTORIAL_MIRROR_MAX_W, top: 220 + TUTORIAL_GAP, width: TUTORIAL_MIRROR_MAX_W, under: false });
    const notch = tutorialPlacementRight({ left: 0, top: 0, right: 797, bottom: 369 }, { left: 302, top: 16, right: 495, bottom: 88 }, { left: 650, top: 18, right: 773, bottom: 123 });
    expect(notch.left + notch.width).toBe(773);
    expect(notch.left).toBeGreaterThanOrEqual(797 * (2 / 3));
  });
  it('narrows the mirrored slot to the room (down to 160) rather than leave the minimap\'s column', () => {
    // The SE left-handed with the notch on the right: the race layer is 620 wide.
    const r = { left: 0, top: 0, right: 620, bottom: 354 };
    const p = tutorialPlacementRight(r, { left: 213, top: 16, right: 406, bottom: 88 }, { left: 484, top: 18, right: 607, bottom: 123 });
    expect(p).toEqual({ left: 607 - (607 - 406 - 12), top: 123 + TUTORIAL_GAP, width: 607 - 406 - 12, under: false });
    const tight = tutorialPlacementRight(r, { left: 213, top: 16, right: 500, bottom: 88 }, { left: 484, top: 18, right: 607, bottom: 123 });
    expect(tight).toEqual({ left: 607 - TUTORIAL_MIRROR_MIN_W, top: 123 + TUTORIAL_GAP, width: TUTORIAL_MIRROR_MIN_W, under: false });
  });
  it('takes the first slot clear of every touch button, the first one when none is', () => {
    const buttons = [{ left: 48, top: 159, right: 115, bottom: 226 }, { left: 24, top: 263, right: 112, bottom: 351 }];
    const left = { left: 24, top: 78, right: 225, bottom: 196 };
    const right = { left: 442, top: 131, right: 654, bottom: 230 };
    expect(firstClearSlot([left, right], buttons)).toBe(1);
    expect(firstClearSlot([left, right], [])).toBe(0);
    // Touching edges are clear.
    expect(firstClearSlot([{ left: 24, top: 78, right: 225, bottom: 159 }, right], buttons)).toBe(0);
    expect(firstClearSlot([left, { ...right, left: 40 }], buttons)).toBe(0);
  });
});

describe('separateTags (IMPLEMENTATION §DP.2)', () => {
  const size = { devW: 0.04, rivalW: 0.08, h: 0.04 };
  const at = (x: number, y: number, visible = true) => ({ x, y, visible });

  it('leaves the rival where it is when the tags are apart, or one is hidden', () => {
    expect(separateTags(at(0.3, 0.5), at(0.6, 0.5), size)).toEqual(at(0.6, 0.5));
    expect(separateTags(at(0.5, 0.3), at(0.5, 0.5), size)).toEqual(at(0.5, 0.5));
    expect(separateTags(at(0.5, 0.5, false), at(0.5, 0.5), size)).toEqual(at(0.5, 0.5));
    expect(separateTags(null, at(0.5, 0.5), size)).toEqual(at(0.5, 0.5));
    expect(separateTags(at(0.5, 0.5), null, size)).toBeNull();
  });

  it('moves an overlapping rival tag up above the DEV tag, clear of it', () => {
    for (const r of [at(0.5, 0.5), at(0.52, 0.52), at(0.47, 0.48)]) {
      const out = separateTags(at(0.5, 0.5), r, size)!;
      expect(out.x).toBe(r.x);
      expect(out.visible).toBe(true);
      // Anchored at the bottom: the rival's bottom is above the DEV tag's top.
      expect(out.y).toBeLessThanOrEqual(0.5 - size.h);
    }
  });
});
