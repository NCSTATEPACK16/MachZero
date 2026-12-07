/**
 * Pieces the old garage and the Hangar Bay garage (IMPLEMENTATION §G) share: the credits pill, the paint and item
 * tabs, the buy dialog and the part words. Moved out of Garage.tsx unchanged (G1 step 2).
 */
import { useEffect, useRef } from 'preact/hooks';
import type { App } from '../../app/App';
import type { Loadout, PartSlot, PartTier, PartVariant } from '../../core/contracts';
import { partPrice } from '../../content/economy';
import { SLOT_NAMES, partName } from '../../content/parts';
import { effectText, fmt } from '../garageModel';

export { effectText, fmt, withPart } from '../garageModel';
import { ITEM_ICONS, ITEM_KINDS, ITEM_NAMES, ITEM_PRICES, SHIELD_TIME, bagTotal, itemSlots, nextItemSlotAt, type ItemKind } from '../../content/items';
import { chassisById } from '../../content/ships';
import { CONFIG } from '../../core/config';

export function Credits({ value }: { value: number }) {
  return (
    <div class="mzu-credits" aria-label={`${fmt(value)} credits`}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 2 L21 7 V17 L12 22 L3 17 V7 Z" fill="none" stroke="currentColor" stroke-width="2" />
        <path d="M9 9 H15 M9 12 H15 M9 15 H15" stroke="currentColor" stroke-width="1.8" />
      </svg>
      {fmt(value)}
    </div>
  );
}

/** Curated neon swatches (body, trim and glow share them). */
const SWATCHES = [0xff2bd6, 0x19f0ff, 0x7dff3a, 0xffb319, 0xff5a2b, 0x8a4dff, 0xf4f7ff, 0x1a1d29];
const DECALS = ['STRIPES', 'CHEVRONS', 'TWO-TONE', 'FLAMES', 'CHECKER', 'BOLT'];

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;

/** HSL (s = 1, l = 0.55) → 0xRRGGBB: the hue slider covers the rainbow at full neon saturation. */
function hueColor(h: number): number {
  const l = 0.55;
  const a = 1 * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

function hueOf(c: number): number {
  const r = ((c >> 16) & 255) / 255;
  const g = ((c >> 8) & 255) / 255;
  const b = (c & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  if (d === 0) return 0;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  return Math.round(h < 0 ? h + 360 : h);
}

function DecalIcon({ i }: { i: number }) {
  const paths = [
    'M2 9 H22 M2 15 H22',
    'M3 6 L9 12 L3 18 M10 6 L16 12 L10 18',
    'M2 12 H22',
    'M2 18 C6 10 8 16 11 8 C13 14 16 6 22 12',
    'M2 8 H6 V12 H10 V8 H14 V12 H18 V8 H22 M6 12 V16 H10 M14 12 V16 H18',
    'M13 2 L6 13 H12 L10 22 L18 10 H12 Z',
  ];
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1" y="4" width="22" height="16" rx="3" fill="none" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.5" />
      <path d={paths[i]} fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" />
    </svg>
  );
}

function ColorRow({ label, value, onChange }: { label: string; value: number; onChange: (c: number) => void }) {
  return (
    <div class="mzu-color">
      <span class="mzu-row-label">{label}</span>
      <span class="mzu-swatches" role="radiogroup" aria-label={`${label} colour`}>
        {SWATCHES.map((c) => (
          <button type="button" role="radio" aria-checked={c === value} aria-label={hex(c)} class={c === value ? 'on' : ''} style={{ '--c': hex(c) }} onClick={() => onChange(c)} />
        ))}
      </span>
      <input
        class="mzu-hue"
        type="range"
        min={0}
        max={359}
        step={3}
        value={hueOf(value)}
        aria-label={`${label} hue`}
        onInput={(e) => onChange(hueColor(Number((e.currentTarget as HTMLInputElement).value)))}
        style={{ '--c': hex(value) }}
      />
    </div>
  );
}

export function PaintTab({ app }: { app: App }) {
  const l = app.activeProfile.value!.loadout.livery;
  const set = (patch: Partial<Loadout['livery']>) => app.setLivery({ ...l, ...patch });
  const factory = chassisById(app.activeProfile.value!.loadout.chassisId).livery;
  return (
    <div class="mzu-section">
      <ColorRow label="BODY" value={l.primary} onChange={(c) => set({ primary: c })} />
      <ColorRow label="TRIM" value={l.secondary} onChange={(c) => set({ secondary: c })} />
      <ColorRow label="GLOW" value={l.glow} onChange={(c) => set({ glow: c })} />
      <div class="mzu-color">
        <span class="mzu-row-label">DECAL</span>
        <span class="mzu-decals" role="radiogroup" aria-label="Decal">
          {DECALS.map((name, i) => (
            <button type="button" role="radio" aria-checked={l.decal === i} class={l.decal === i ? 'on' : ''} onClick={() => set({ decal: i })}>
              <DecalIcon i={i} />
              <span>{name}</span>
            </button>
          ))}
        </span>
      </div>
      <div class="mzu-actions">
        <button type="button" class="mzu-chip" onClick={() => set({ ...factory })}>
          FACTORY COLOURS
        </button>
      </div>
    </div>
  );
}

/** What each item does, in words a kid can scan. */
function itemBlurb(kind: ItemKind): string {
  switch (kind) {
    case 'emp':
      return `Hits the racer directly ahead: ${Math.round((1 - CONFIG.EMP_SLOW) * 100)}% slower for ${CONFIG.EMP_SLOW_TIME} s, no boost for ${CONFIG.EMP_LOCK_TIME} s.`;
    case 'shield':
      return `Blocks one EMP or mine, for up to ${SHIELD_TIME} s.`;
    case 'mine':
      return `Leaves a mine behind you for ${CONFIG.DROP_MINE_LIFE} s.`;
  }
}

export function ItemsTab({ app }: { app: App }) {
  const p = app.activeProfile.value!;
  const slots = itemSlots(p);
  const total = bagTotal(p.items);
  const full = total >= slots;
  const next = nextItemSlotAt(p);
  // Filled slots in kind order, so the pips show the mix.
  const filled = ITEM_KINDS.flatMap((k) => Array.from({ length: p.items[k] }, () => k));
  const buy = (kind: ItemKind) => {
    const r = app.buyItem(kind);
    if (r === 'bought') app.toast(`${ITEM_NAMES[kind]} ready (${total + 1}/${slots} slots).`, 'good');
    else if (r === 'full') app.toast('Every item slot is full.', 'info');
    else app.toast(`Win races to earn ${fmt(ITEM_PRICES[kind] - p.credits)} more credits.`, 'info');
  };
  return (
    <div class="mzu-section">
      <p class="mzu-note">
        Pick with ◀ ▶ on the d-pad (or C), use with Ⓨ (or F). Every item shares your slots; unused items carry over to your next race.
      </p>
      <div class="mzu-emp-pips mzu-item-slots" aria-label={`${total} of ${slots} slots filled`}>
        {Array.from({ length: slots }, (_, i) => (
          <span class={i < total ? 'on' : ''}>{i < total ? ITEM_ICONS[filled[i]] : ''}</span>
        ))}
      </div>
      {ITEM_KINDS.map((kind, i) => {
        const short = !full && p.credits < ITEM_PRICES[kind];
        return (
          <div class="mzu-emp" data-item={kind}>
            <span class="mzu-choice-name">
              {ITEM_ICONS[kind]} {ITEM_NAMES[kind]} <span class="mzu-item-have">×{p.items[kind]}</span>
            </span>
            <span class="mzu-note mzu-item-blurb">{itemBlurb(kind)}</span>
            <button type="button" class={`mzu-chip${full || short ? '' : ' go'}`} data-autofocus={i === 0 ? true : undefined} onClick={() => buy(kind)} aria-disabled={full || short}>
              {full ? 'SLOTS FULL' : `BUY · ${fmt(ITEM_PRICES[kind])}`}
            </button>
          </div>
        );
      })}
      <p class="mzu-note dim">{next === null ? 'All item slots unlocked.' : `Slot ${slots + 1} unlocks at ${next} wins (you have ${p.stats.wins}).`}</p>
    </div>
  );
}

export function ConfirmBuy({ slot, tier, variant, credits, onYes, onNo }: { slot: PartSlot; tier: PartTier; variant: PartVariant; credits: number; onYes: () => void; onNo: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, []);
  const price = partPrice(tier);
  return (
    <div class="mzu-dialog-wrap">
      <div ref={ref} class="mzu-dialog" role="alertdialog" aria-modal="true" aria-labelledby="mzu-buy-title">
        <div class="mzu-kicker">BUY PART</div>
        <h2 id="mzu-buy-title" class="mzu-dialog-title">
          {SLOT_NAMES[slot].toUpperCase()} · {partName(slot, tier, variant).toUpperCase()}
        </h2>
        <p class="mzu-note">{effectText(slot, tier, variant)}</p>
        <p class="mzu-dialog-price">
          {fmt(price)} credits <span>· {fmt(credits - price)} left after</span>
        </p>
        <div class="mzu-actions">
          <button type="button" class="mzu-chip go" data-autofocus onClick={onYes}>
            BUY &amp; FIT
          </button>
          <button type="button" class="mzu-chip" data-back onClick={onNo}>
            NOT NOW
          </button>
        </div>
      </div>
    </div>
  );
}
