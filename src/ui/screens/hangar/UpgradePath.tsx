/**
 * The upgrade path (IMPLEMENTATION §G decisions 7 and 8): the selected slot's tiers left to right, each from Mk II up
 * forking into its A and B cards. A card previews on click, tap or Ⓐ; focus or hover only highlights it.
 */
import type { Ref } from 'preact';
import type { PartSlot, PartTier, PartVariant } from '../../../core/contracts';
import { SLOT_BLURBS } from '../../../content/parts';
import type { Card, Column } from '../../hangarModel';
import { fmt } from '../garageShared';

const stateText = (k: Card) => (k.state === 'fitted' ? 'FITTED' : k.state === 'owned' ? 'OWNED' : fmt(k.price));

export function UpgradePath(props: {
  slot: PartSlot;
  columns: Column[];
  preview: { tier: PartTier; variant: PartVariant } | null;
  onPick: (k: Card) => void;
  cardsRef?: Ref<HTMLDivElement>;
}) {
  const { slot, columns, preview, onPick } = props;
  return (
    <div class="mzh-path-wrap">
      <div class="mzh-path-title">
        <span class="mzh-h">{slot.toUpperCase()} UPGRADE PATH</span>
        <span class="mzh-path-blurb">{SLOT_BLURBS[slot]}</span>
      </div>
      <div ref={props.cardsRef} class="mzh-path" role="group" aria-label={`${slot} upgrade path`}>
        {columns.map((col, ci) => (
          <div class="mzh-col" key={col.tier} data-tier={col.tier}>
            <div class="mzh-col-head">
              <span>{col.label}</span>
              <span class="mzh-price">{col.price}</span>
            </div>
            {col.cards.map((k) => {
              const sel = preview !== null && preview.tier === k.tier && preview.variant === k.variant;
              const b = k.variant === 'b' && k.tier > 0;
              return (
                <button
                  type="button"
                  key={k.key}
                  data-part={k.key}
                  data-state={k.state}
                  aria-pressed={sel}
                  class={`mzh-card ${k.state}${b ? ' b' : ''}${sel ? ' sel' : ''}`}
                  onClick={() => onPick(k)}
                >
                  <span class="mzh-card-head">
                    <span class="mzh-card-name">{k.name}</span>
                    <span class="mzh-card-state">{stateText(k)}</span>
                  </span>
                  <span class="mzh-card-effect">{k.effect}</span>
                </button>
              );
            })}
            {ci < columns.length - 1 ? (
              <svg class="mzh-arrow" viewBox="0 0 22 22" aria-hidden="true">
                <path d="M4 11 H17 M12 5 L18 11 L12 17" fill="none" stroke="currentColor" stroke-width="2" />
              </svg>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
