/**
 * The Hangar Bay garage (SPEC §13, IMPLEMENTATION §G), behind the `hangar` flag: the ship is the hero, with a callout
 * chip per slot; the performance panel; and a bottom panel with UPGRADES (the slot's upgrade path), PAINT and ITEMS.
 * A card previews a part on the ship and the bars; one action button fits it (owned) or buys it through today's
 * confirm dialog. Ⓑ / Escape steps back: dialog → preview → garage.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { App } from '../../../app/App';
import type { PartSlot, PartTier, PartVariant } from '../../../core/contracts';
import { SLOT_NAMES, partName, variantOf } from '../../../content/parts';
import { focusFirst, onUiKeyDown } from '../../nav';
import { pinchZoom } from '../../garageModel';
import { actionFor, chipsFor, hangarSlots, statDeltas, upgradePath, type Card } from '../../hangarModel';
import { ConfirmBuy, Credits, ItemsTab, PaintTab, fmt, withPart } from '../garageShared';
import { Callouts } from './Callouts';
import { Performance } from './Performance';
import { ShipSwitcher } from './ShipSwitcher';
import { UpgradePath } from './UpgradePath';

type Tab = 'upgrades' | 'paint' | 'items';
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: 'upgrades', label: 'UPGRADES' },
  { id: 'paint', label: 'PAINT' },
  { id: 'items', label: 'ITEMS' },
];

export type HangarLayout = 'wide' | 'compact' | 'narrow';

/**
 * The layout for a viewport (IMPLEMENTATION §G "Layout"): narrow at ≤ 760 px wide or portrait; compact at ≤ 520 px
 * high, or with HUD SIZE extra large (the menus' unit grows by 1.3); wide otherwise.
 */
export function hangarLayout(width: number, height: number, hudXl: boolean): HangarLayout {
  if (width <= 760 || width < height) return 'narrow';
  if (height <= 520 || hudXl) return 'compact';
  return 'wide';
}

function useLayout(): HangarLayout {
  const read = () => hangarLayout(window.innerWidth, window.innerHeight, document.documentElement.classList.contains('mz-hud-xl'));
  const [layout, setLayout] = useState<HangarLayout>(read);
  // A layout effect, and a fresh read once listening: a plain effect waits for the next paint, and a resize or a HUD SIZE
  // change landing between the first render and the listeners would otherwise be missed for good.
  useLayoutEffect(() => {
    const on = () => setLayout(read());
    window.addEventListener('resize', on);
    // HUD SIZE changes a class on <html>.
    const mo = new MutationObserver(on);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    on();
    return () => {
      window.removeEventListener('resize', on);
      mo.disconnect();
    };
  }, []);
  return layout;
}

interface Preview {
  tier: PartTier;
  variant: PartVariant;
}

export function Hangar({ app }: { app: App }) {
  const ref = useRef<HTMLElement>(null);
  const view = useRef<HTMLDivElement>(null);
  const actionBtn = useRef<HTMLButtonElement>(null);
  const cards = useRef<HTMLDivElement>(null);
  const layout = useLayout();
  const [tab, setTab] = useState<Tab>('upgrades');
  const [slot, setSlot] = useState<PartSlot>('engine');
  /** The posed slot: set by a chip or a card pick, cleared on entering (the spinning showroom). */
  const [focus, setFocus] = useState<PartSlot | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [buying, setBuying] = useState(false);
  /** FULL VIEW (IMPLEMENTATION §HR): the panel and the bars hidden, the ship on the whole screen under the header. */
  const [full, setFull] = useState(false);
  /** After a pick or a fit, focus moves here once the screen has rendered it. */
  const pendingFocus = useRef<'action' | 'fitted' | null>(null);
  const r = app.route.value;
  const fromCup = r.name === 'garage' && r.back === 'cup';
  const p = app.activeProfile.value;
  const loadout = p?.loadout ?? null;
  const expansion = app.features.expansion;

  const shown = useMemo(() => (loadout && preview ? withPart(loadout, slot, preview.tier, preview.variant) : loadout), [loadout, preview, slot]);
  const shownFocus = tab === 'upgrades' ? focus : null;

  useLayoutEffect(() => {
    if (ref.current) focusFirst(ref.current);
  }, []);
  // The turntable shows the previewed (else the fitted) loadout, posed on the focus slot; it stops on the way out.
  useEffect(() => {
    app.showShipPreview(view.current, shown);
  }, [shown]);
  useEffect(() => {
    app.setShipPreviewFocus(shownFocus);
  }, [shownFocus, shown !== null]);
  useEffect(() => () => app.showShipPreview(null, null), []);
  // A new ship (the switcher, LT / RT) drops the preview and keeps the slot.
  const chassisId = loadout?.chassisId;
  useEffect(() => setPreview(null), [chassisId]);
  // Without the expansion there is no Aero slot.
  useEffect(() => {
    if (!hangarSlots(expansion).includes(slot)) setSlot('engine');
  }, [expansion]);
  // A layout effect, after the DOM commit: Preact flushes a render's pending plain effects at the start of the next
  // render, so a plain effect could take the request before the button it focuses is enabled. The request stays until
  // its target can take focus.
  useLayoutEffect(() => {
    const to = pendingFocus.current;
    const el = to === 'action' ? actionBtn.current : to === 'fitted' ? cards.current?.querySelector<HTMLElement>('[data-state="fitted"]') : null;
    if (!el || (el as HTMLButtonElement).disabled || el.closest('[inert]')) return;
    pendingFocus.current = null;
    el.focus();
  });

  // Drag turns and tilts the ship, the wheel zooms, two fingers pinch (as today's garage). A drag that starts on a chip
  // is a tap on the chip, not an orbit.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const spread = (): number => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onPointerDown = (e: PointerEvent) => {
    if ((e.target as Element | null)?.closest('[data-chip], [data-full-toggle]')) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if (pointers.current.size === 2) pinch.current = spread();
  };
  const onPointerMove = (e: PointerEvent) => {
    const at = pointers.current.get(e.pointerId);
    if (!at) return;
    if (pointers.current.size >= 2) {
      at.x = e.clientX;
      at.y = e.clientY;
      const d = spread();
      const dz = pinchZoom(pinch.current, d);
      if (dz !== 0) app.orbitShipPreview(0, 0, dz);
      pinch.current = d;
      return;
    }
    app.orbitShipPreview((e.clientX - at.x) * 0.012, (e.clientY - at.y) * 0.006, 0);
    at.x = e.clientX;
    at.y = e.clientY;
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    app.orbitShipPreview(0, 0, -Math.sign(e.deltaY) * 0.08);
  };
  const onPointerUp = (e: PointerEvent) => {
    pointers.current.delete(e.pointerId);
    pinch.current = pointers.current.size === 2 ? spread() : 0;
  };

  if (!p || !loadout) {
    return (
      <section ref={ref} class="mzu-screen" data-screen="garage" aria-label="Garage">
        <div class="mzu-body">
          <p class="mzu-lead">Pick a pilot first.</p>
          <button type="button" class="mzu-chip" data-back onClick={() => app.showProfiles()}>
            PILOTS
          </button>
        </div>
      </section>
    );
  }

  const chips = chipsFor(shown!, expansion);
  const columns = upgradePath(p, slot, expansion);
  const action = actionFor(p, slot, preview);
  const stats = statDeltas(loadout, shown === loadout ? null : shown);
  const previewName = preview ? partName(slot, preview.tier, expansion ? variantOf(slot, preview.tier, preview.variant) : 'a').toUpperCase() : null;

  const pickChip = (s: PartSlot) => {
    if (s !== slot) setPreview(null);
    setSlot(s);
    setFocus(s);
    setTab('upgrades');
  };
  const pickCard = (k: Card) => {
    setFocus(slot);
    // The fitted card, or the previewed one again, clears the preview (decision 7).
    if (k.state === 'fitted' || (preview && preview.tier === k.tier && preview.variant === k.variant)) {
      setPreview(null);
      return;
    }
    setPreview({ tier: k.tier, variant: k.variant });
    pendingFocus.current = 'action';
  };
  const act = () => {
    if (!preview) return;
    if (action.kind === 'fit') {
      // The fit moment (decision 14) plays on the fitted part; a preview never animates.
      if (app.equipPart(slot, preview.tier, preview.variant)) app.fitShipPreview(slot);
      setPreview(null);
      pendingFocus.current = 'fitted';
    } else if (action.kind === 'buy') setBuying(true);
    else if (action.kind === 'short') app.toast(`Win races to earn ${fmt(action.need)} more credits.`, 'info');
  };
  const confirmBuy = () => {
    if (!preview) return;
    const res = app.buyPart(slot, preview.tier, preview.variant);
    if (res === 'bought') app.fitShipPreview(slot);
    if (res === 'bought') app.toast(`${partName(slot, preview.tier, preview.variant)} ${SLOT_NAMES[slot].toLowerCase()} fitted!`, 'good');
    else if (res === 'short') app.toast('Not enough credits yet.', 'warn');
    setBuying(false);
    setPreview(null);
    pendingFocus.current = 'fitted';
  };
  const cancelBuy = () => {
    setBuying(false);
    pendingFocus.current = 'action';
  };
  /** FULL VIEW is offered where the panel shares the screen with the ship (not the narrow layout, which scrolls). */
  const fullOn = full && layout !== 'narrow';
  /** Ⓑ / Escape: the dialog's NOT NOW, else CANCEL while previewing, else FULL VIEW's way back, else ‹ MENU. */
  const backAt: 'dialog' | 'preview' | 'full' | 'menu' = buying ? 'dialog' : preview ? 'preview' : fullOn ? 'full' : 'menu';

  return (
    <section
      ref={ref}
      class={`mzh mzh-${layout}`}
      data-screen="garage"
      data-hangar
      data-layout={layout}
      data-tab={tab}
      data-full={fullOn ? '' : undefined}
      aria-label="Garage"
      onKeyDown={(e) => ref.current && onUiKeyDown(ref.current, e)}
    >
      <header class="mzh-head" inert={buying}>
        <button type="button" class="mzu-back" data-back={backAt === 'menu' ? '' : undefined} onClick={() => app.closeGarage()} aria-label={fromCup ? 'Cup standings' : 'Menu'}>
          <span aria-hidden="true">‹</span> {fromCup ? 'CUP' : 'MENU'}
        </button>
        <div class="mzh-titles">
          <div class="mzh-kicker">HANGAR BAY</div>
          <h1 class="mzh-h mzh-title">GARAGE</h1>
        </div>
        <ShipSwitcher app={app} chassisId={loadout.chassisId} />
        <Credits value={p.credits} />
      </header>
      <div class="mzh-main" inert={buying}>
        <div class="mzh-stage" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel}>
          <div ref={view} class="mzh-view" data-preview />
          {layout !== 'narrow' ? (
            <button
              type="button"
              class="mzh-full"
              data-full-toggle
              data-back={backAt === 'full' ? '' : undefined}
              aria-pressed={fullOn}
              aria-label={fullOn ? 'Show the panel' : 'Full view of the ship'}
              title={fullOn ? 'Show the panel' : 'Full view'}
              onClick={() => setFull(!fullOn)}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                {fullOn ? <path d="M9 3v6H3M15 3v6h6M9 21v-6H3M15 21v-6h6" /> : <path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" />}
              </svg>
            </button>
          ) : null}
          <Callouts app={app} wide={layout === 'wide'} chips={chips} focus={shownFocus} selected={slot} viewRef={view} onPick={pickChip} />
        </div>
        <Performance stats={stats} label={previewName ? `Preview: ${previewName}` : 'As fitted'} />
      </div>
      <div class="mzh-panel" inert={buying}>
        <div class="mzh-panel-head">
          <div class="mzu-tabs mzh-tabs" role="tablist">
            {TABS.map((t) => (
              <button
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                class={tab === t.id ? 'on' : ''}
                onClick={() => {
                  setTab(t.id);
                  setPreview(null);
                }}
              >
                {t.label}
              </button>
            ))}
          </div>
          {tab === 'upgrades' ? (
            <div class="mzh-actions">
              {preview ? (
                <button type="button" class="mzh-btn ghost" data-back={backAt === 'preview' ? '' : undefined} onClick={() => setPreview(null)}>
                  CANCEL
                </button>
              ) : null}
              <button
                ref={actionBtn}
                type="button"
                class={`mzh-btn go ${action.kind}`}
                data-action={action.kind}
                disabled={action.kind === 'none'}
                aria-disabled={action.kind === 'short' ? 'true' : undefined}
                onClick={act}
              >
                {action.label}
              </button>
            </div>
          ) : null}
        </div>
        <div class="mzh-body">
          {tab === 'upgrades' ? <UpgradePath slot={slot} columns={columns} preview={preview} onPick={pickCard} cardsRef={cards} /> : null}
          {tab === 'paint' ? <PaintTab app={app} /> : null}
          {tab === 'items' ? <ItemsTab app={app} /> : null}
        </div>
      </div>
      {buying && preview ? <ConfirmBuy slot={slot} tier={preview.tier} variant={preview.variant} credits={p.credits} onYes={confirmBuy} onNo={cancelBuy} /> : null}
    </section>
  );
}
