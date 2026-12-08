/**
 * Garage: pick a chassis, buy and fit parts, paint the ship, stock up on items. The turntable is WebGL,
 * drawn by GraphicsSystem into the transparent stage element; hovering or focusing an option previews it on
 * the turntable and as ghost stat bars. Chassis are free, parts cost credits, nothing can be sold.
 */
import { useEffect, useRef, useState, useLayoutEffect } from 'preact/hooks';
import type { App } from '../../app/App';
import type { Loadout, PartSlot, PartTier, PartVariant } from '../../core/contracts';
import { owns, partPrice } from '../../content/economy';
import { PART_SLOTS, PART_TIERS, PART_VARIANT_BLURBS, SLOT_BLURBS, SLOT_NAMES, hasVariants, partName, variantOf } from '../../content/parts';
import { CHASSIS, CLASS_LABEL, chassisById } from '../../content/ships';
import { focusFirst, onUiKeyDown } from '../nav';
import { pinchZoom, statBars } from '../garageModel';
import { ConfirmBuy, Credits, ItemsTab, PaintTab, effectText, fmt, withPart } from './garageShared';

type Tab = 'ship' | PartSlot | 'paint' | 'items';
/** The Aero tab and the B variants belong to the 2.1 expansion (feature `expansion`). */
const tabsFor = (expansion: boolean): ReadonlyArray<{ id: Tab; label: string }> => [
  { id: 'ship', label: 'SHIP' },
  ...PART_SLOTS.filter((s) => expansion || s !== 'aero').map((s) => ({ id: s as Tab, label: SLOT_NAMES[s].toUpperCase() })),
  { id: 'paint', label: 'PAINT' },
  { id: 'items', label: 'ITEMS' },
];

/** A part on sale: a tier and, where the slot has two lines of parts, which one. */
interface Offer {
  tier: PartTier;
  variant: PartVariant;
}

/** Stock, then each tier (both variants side by side when the slot has them and the expansion is on). */
function offersFor(slot: PartSlot, expansion: boolean): Offer[] {
  return PART_TIERS.flatMap((tier): Offer[] => (expansion && hasVariants(slot, tier) ? [{ tier, variant: 'a' }, { tier, variant: 'b' }] : [{ tier, variant: 'a' }]));
}

function StatBars({ current, preview }: { current: Loadout; preview: Loadout | null }) {
  const now = statBars(current);
  const next = preview ? statBars(preview) : null;
  return (
    <div class="mzu-stats" aria-label="Ship stats">
      {now.map((b, i) => {
        const n = next?.[i].value ?? b.value;
        const up = n > b.value + 1e-6;
        const down = n < b.value - 1e-6;
        return (
          <div class={`mzu-stat${up ? ' up' : ''}${down ? ' down' : ''}`} key={b.key}>
            <span class="mzu-stat-label">{b.label}</span>
            <span class="mzu-stat-track" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(b.value * 100)} aria-label={b.label}>
              {/* The ghost shows the previewed value: longer (green) for a gain, the lost part (red) for a loss. */}
              <span class="mzu-stat-ghost" style={{ width: `${Math.max(n, b.value) * 100}%` }} />
              <span class="mzu-stat-fill" style={{ width: `${Math.min(n, b.value) * 100}%` }} />
            </span>
            <span class="mzu-stat-arrow" aria-hidden="true">
              {up ? '▲' : down ? '▼' : ''}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Hover / focus preview handlers for an option. */
function previewProps(set: (l: Loadout | null) => void, l: Loadout) {
  return { onMouseEnter: () => set(l), onMouseLeave: () => set(null), onFocus: () => set(l), onBlur: () => set(null) };
}

function ShipTab({ app, loadout, setPreview }: { app: App; loadout: Loadout; setPreview: (l: Loadout | null) => void }) {
  return (
    <div class="mzu-choices" role="radiogroup" aria-label="Ships">
      {CHASSIS.map((c) => {
        const on = c.id === loadout.chassisId;
        return (
          <button
            type="button"
            role="radio"
            aria-checked={on}
            class={`mzu-choice${on ? ' on' : ''}`}
            onClick={() => app.selectChassis(c.id)}
            {...previewProps(setPreview, { ...loadout, chassisId: c.id })}
          >
            <span class="mzu-choice-head">
              <span class="mzu-choice-name">{c.name}</span>
              <span class={`mzu-tagpill ${c.cls}`}>{CLASS_LABEL[c.cls].toUpperCase()}</span>
            </span>
            <span class="mzu-choice-sub">{c.blurb}</span>
            <span class="mzu-choice-state">{on ? 'IN USE' : 'FREE'}</span>
          </button>
        );
      })}
    </div>
  );
}

function PartTab(props: { app: App; slot: PartSlot; setPreview: (l: Loadout | null) => void; onBuy: (slot: PartSlot, offer: Offer) => void }) {
  const { app, slot, setPreview, onBuy } = props;
  const p = app.activeProfile.value!;
  const fitted = p.loadout.parts[slot] ?? 0;
  const fittedVariant = variantOf(slot, fitted, p.loadout.variants?.[slot]);
  const expansion = app.features.expansion;
  return (
    <>
      <p class="mzu-note">{SLOT_BLURBS[slot]}</p>
      <div class={`mzu-choices${expansion && hasVariants(slot, 1) ? ' paired' : ''}`} role="radiogroup" aria-label={SLOT_NAMES[slot]}>
        {offersFor(slot, expansion).map((offer) => {
          const { tier: t, variant } = offer;
          const paired = expansion && hasVariants(slot, t);
          const have = owns(p, slot, t, variant);
          const on = fitted === t && fittedVariant === variant;
          const price = partPrice(t);
          const short = !have && p.credits < price;
          let state: string;
          if (on) state = 'FITTED';
          else if (have) state = 'OWNED · FIT';
          else if (short) state = `NEED ${fmt(price - p.credits)} MORE`;
          else state = `${fmt(price)} CREDITS`;
          return (
            <button
              type="button"
              role="radio"
              aria-checked={on}
              data-part={`${t}${variant}`}
              class={`mzu-choice tier-${t}${paired ? ` variant-${variant}` : ''}${on ? ' on' : ''}${short ? ' locked' : ''}`}
              onClick={() => {
                if (on) return;
                if (have) app.equipPart(slot, t, variant);
                else if (short) app.toast(`Win races to earn ${fmt(price - p.credits)} more credits.`, 'info');
                else onBuy(slot, offer);
              }}
              {...previewProps(setPreview, withPart(p.loadout, slot, t, variant))}
            >
              <span class="mzu-choice-head">
                <span class="mzu-choice-name">{(paired ? partName(slot, t, variant) : partName(slot, t)).toUpperCase()}</span>
                {short ? (
                  <svg class="mzu-lock" viewBox="0 0 24 24" aria-label="Locked">
                    <path d="M7 11 V8 A5 5 0 0 1 17 8 V11 M5 11 H19 V21 H5 Z" fill="none" stroke="currentColor" stroke-width="2" />
                  </svg>
                ) : null}
              </span>
              <span class="mzu-choice-sub">{effectText(slot, t, variant)}</span>
              {paired ? <span class="mzu-choice-sub dim">{PART_VARIANT_BLURBS[slot][variant]}</span> : null}
              <span class="mzu-choice-state">{state}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function Garage({ app }: { app: App }) {
  const ref = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>('ship');
  const [preview, setPreview] = useState<Loadout | null>(null);
  const [buying, setBuying] = useState<{ slot: PartSlot; tier: PartTier; variant: PartVariant } | null>(null);
  const r = app.route.value;
  const fromCup = r.name === 'garage' && r.back === 'cup';
  /** The card that opened the buy dialog gets focus back when it closes. */
  const opener = useRef<HTMLElement | null>(null);
  const p = app.activeProfile.value;
  const loadout = p?.loadout ?? null;
  const shown = preview ?? loadout;

  // Layout effect: focus lands with the first paint, so keys pressed right away reach the screen (not <body>).
  useLayoutEffect(() => {
    if (ref.current) focusFirst(ref.current);
  }, []);
  // The turntable follows the previewed (else the fitted) loadout; stop drawing it on the way out.
  useEffect(() => {
    app.showShipPreview(stage.current, shown);
  }, [shown]);
  useEffect(() => () => app.showShipPreview(null, null), []);
  // Leaving a tab drops its preview.
  useEffect(() => setPreview(null), [tab]);
  useEffect(() => {
    if (buying) return;
    opener.current?.focus();
    opener.current = null;
  }, [buying]);

  // Drag the turntable (sideways turns, up and down tilts); the wheel zooms (§V.3); two fingers pinch to zoom (§M7c).
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const spread = (): number => {
    const [a, b] = [...pointers.current.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const onPointerDown = (e: PointerEvent) => {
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

  const c = chassisById(shown!.chassisId);
  const confirmBuy = () => {
    if (!buying) return;
    const r = app.buyPart(buying.slot, buying.tier, buying.variant);
    if (r === 'bought') app.toast(`${partName(buying.slot, buying.tier, buying.variant)} ${SLOT_NAMES[buying.slot].toLowerCase()} fitted!`, 'good');
    else if (r === 'short') app.toast('Not enough credits yet.', 'warn');
    setBuying(null);
    setPreview(null);
  };

  return (
    <section ref={ref} class="mzu-garage" data-screen="garage" aria-label="Garage" onKeyDown={(e) => ref.current && onUiKeyDown(ref.current, e)}>
      <header class="mzu-garage-head" inert={buying !== null}>
        <button type="button" class="mzu-back" data-back={buying ? undefined : ''} onClick={() => app.closeGarage()} aria-label={fromCup ? 'Cup standings' : 'Menu'}>
          <span aria-hidden="true">‹</span> {fromCup ? 'CUP' : 'MENU'}
        </button>
        <div class="mzu-titles">
          <div class="mzu-kicker">{p.name}</div>
          <h1 class="mzu-title">GARAGE</h1>
        </div>
        <Credits value={p.credits} />
      </header>
      <div class="mzu-garage-main" inert={buying !== null}>
        <div class="mzu-stage-col">
          <div ref={stage} class="mzu-stage" data-preview onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} onWheel={onWheel}>
            <div class="mzu-stage-label">
              <span class="mzu-choice-name">{c.name}</span>
              <span class={`mzu-tagpill ${c.cls}`}>{CLASS_LABEL[c.cls].toUpperCase()}</span>
            </div>
          </div>
          <StatBars current={loadout} preview={preview} />
        </div>
        <div class="mzu-garage-panel">
          <div class="mzu-tabs" role="tablist">
            {tabsFor(app.features.expansion).map((t) => (
              <button type="button" role="tab" aria-selected={tab === t.id} class={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          <div class="mzu-garage-body">
            {tab === 'ship' ? <ShipTab app={app} loadout={loadout} setPreview={setPreview} /> : null}
            {tab === 'paint' ? <PaintTab app={app} /> : null}
            {tab === 'items' ? <ItemsTab app={app} /> : null}
            {tab !== 'ship' && tab !== 'paint' && tab !== 'items' ? <PartTab app={app} slot={tab} setPreview={setPreview} onBuy={(slot, offer) => {
                  opener.current = document.activeElement as HTMLElement | null;
                  setBuying({ slot, ...offer });
                }} /> : null}
          </div>
        </div>
      </div>
      {buying ? <ConfirmBuy slot={buying.slot} tier={buying.tier} variant={buying.variant} credits={p.credits} onYes={confirmBuy} onNo={() => setBuying(null)} /> : null}
    </section>
  );
}
