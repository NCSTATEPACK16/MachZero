/**
 * The callouts (IMPLEMENTATION §G decision 10): a chip per slot at a fixed spot in the layout, and a leader line from
 * the chip to its part on the ship. The lines are written imperatively once per rendered turntable frame (the
 * renderer's `onPreviewFrame`): `baseVal` writes on reused elements, nothing through Preact state, nothing allocated.
 *
 * Coordinates (IMPLEMENTATION §HR): the anchors come in the view's pixels, the overlay covers the whole stage, and in
 * the compact layout the view sits beside the chip column, so both ends are drawn at the view's offset in the overlay.
 * The chips are measured again when an animation or a transition ends (the screen's entrance moves them).
 */
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { App } from '../../../app/App';
import type { PartSlot } from '../../../core/contracts';
import { PART_SLOTS } from '../../../content/parts';
import type { Chip } from '../../hangarModel';

/** Where on a chip its line starts, from where the chip sits against the ship's view (cached on layout). */
function edgePoint(chip: DOMRect, view: DOMRect, out: Float32Array, i: number): void {
  const cx = chip.left + chip.width / 2 - view.left;
  const cy = chip.top + chip.height / 2 - view.top;
  const below = cy > view.height * 0.75 && cx > view.width * 0.2 && cx < view.width * 0.8;
  if (below) {
    out[i * 2] = cx;
    out[i * 2 + 1] = chip.top - view.top;
  } else {
    out[i * 2] = cx < view.width / 2 ? chip.right - view.left : chip.left - view.left;
    out[i * 2 + 1] = cy;
  }
}

export function Callouts(props: { app: App; wide: boolean; chips: Chip[]; focus: PartSlot | null; selected: PartSlot; viewRef: { current: HTMLDivElement | null }; onPick: (slot: PartSlot) => void }) {
  const { app, wide, chips, focus, selected, viewRef, onPick } = props;
  const chipEls = useRef<(HTMLButtonElement | null)[]>([]);
  const lineEls = useRef<(SVGLineElement | null)[]>([]);
  const dotEls = useRef<(SVGCircleElement | null)[]>([]);
  const groupEls = useRef<(SVGGElement | null)[]>([]);
  const chipBox = useRef<HTMLDivElement>(null);
  const svgEl = useRef<SVGSVGElement>(null);

  // The chips' slots in PART_SLOTS order, so chip i reads anchor PART_SLOTS.indexOf(slot).
  const key = chips.map((c) => `${c.slot}:${c.part}`).join('|');

  useLayoutEffect(() => {
    const n = chips.length;
    const anchorIndex = chips.map((c) => PART_SLOTS.indexOf(c.slot));
    const edges = new Float32Array(n * 2);
    /** 1 while the chip is on show (the compact column scrolls; a chip scrolled out of it has no line). */
    const onShow = new Uint8Array(n);
    const shown = new Uint8Array(n).fill(2); // 2 = unknown, so the first frame sets every line
    let measured = false;
    /** The view's top left in the overlay's pixels. */
    let offX = 0;
    let offY = 0;
    const measure = () => {
      const view = viewRef.current;
      if (!view) return;
      const v = view.getBoundingClientRect();
      const o = svgEl.current?.getBoundingClientRect();
      offX = o ? v.left - o.left : 0;
      offY = o ? v.top - o.top : 0;
      const box = chipBox.current?.getBoundingClientRect();
      for (let i = 0; i < n; i++) {
        const el = chipEls.current[i];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        edgePoint(r, v, edges, i);
        edges[i * 2] += offX;
        edges[i * 2 + 1] += offY;
        const cy = r.top + r.height / 2;
        // A hidden chip (PAINT and ITEMS on the phone) has no box, and no line.
        onShow[i] = r.width > 0 && r.height > 0 && (!box || box.height === 0 || (cy >= box.top && cy <= box.bottom)) ? 1 : 0;
      }
      measured = true;
    };
    measure();
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    if (viewRef.current) ro?.observe(viewRef.current);
    for (const el of chipEls.current) if (el) ro?.observe(el);
    window.addEventListener('resize', measure);
    chipBox.current?.addEventListener('scroll', measure, { passive: true });
    // The screen's entrance (and any layout transition) moves the chips without resizing them.
    const root = viewRef.current?.closest('[data-hangar]') ?? null;
    root?.addEventListener('animationend', measure);
    root?.addEventListener('transitionend', measure);

    app.onShipPreviewFrame((a) => {
      for (let i = 0; i < n; i++) {
        const g = groupEls.current[i];
        const line = lineEls.current[i];
        const dot = dotEls.current[i];
        if (!g || !line || !dot) continue;
        const k = anchorIndex[i] * 3;
        const vis = measured && onShow[i] === 1 && a[k + 2] === 1 ? 1 : 0;
        if (vis !== shown[i]) {
          g.setAttribute('visibility', vis ? 'visible' : 'hidden');
          shown[i] = vis;
        }
        if (!vis) continue;
        line.x1.baseVal.value = edges[i * 2];
        line.y1.baseVal.value = edges[i * 2 + 1];
        line.x2.baseVal.value = a[k] + offX;
        line.y2.baseVal.value = a[k + 1] + offY;
        dot.cx.baseVal.value = a[k] + offX;
        dot.cy.baseVal.value = a[k + 1] + offY;
      }
    });
    return () => {
      app.onShipPreviewFrame(null);
      ro?.disconnect();
      window.removeEventListener('resize', measure);
      chipBox.current?.removeEventListener('scroll', measure);
      root?.removeEventListener('animationend', measure);
      root?.removeEventListener('transitionend', measure);
    };
  }, [key]);

  return (
    <>
      <svg ref={svgEl} class="mzh-lines" aria-hidden="true">
        {chips.map((c, i) => (
          <g
            key={c.slot}
            ref={(el) => {
              groupEls.current[i] = el;
            }}
            class={`mzh-line ${c.tier > 0 && c.variant === 'b' ? 'b' : c.tier > 0 && c.slot !== 'aero' ? 'a' : 'plain'}${c.slot === focus ? ' on' : ''}`}
            data-line={c.slot}
            visibility="hidden"
          >
            <line
              ref={(el) => {
                lineEls.current[i] = el;
              }}
            />
            <circle
              r="4"
              ref={(el) => {
                dotEls.current[i] = el;
              }}
            />
          </g>
        ))}
      </svg>
      <div ref={chipBox} class="mzh-chips">
        {chips.map((c, i) => (
          <button
            type="button"
            key={c.slot}
            ref={(el) => {
              chipEls.current[i] = el;
            }}
            data-chip={c.slot}
            // Wide: the cards sit right below the hull chip, so the d-pad would skip the tabs.
            data-nav-down={wide && c.slot === 'hull' ? '[data-hangar] [role=tab][aria-selected=true]' : undefined}
            aria-pressed={c.slot === selected}
            class={`mzh-chip at-${c.slot}${c.slot === selected ? ' on' : ''}`}
            aria-label={`${c.label}: ${c.part}, ${c.tier + 1} of 4`}
            onClick={() => onPick(c.slot)}
          >
            <span class="mzh-chip-slot">{c.label}</span>
            <span class="mzh-chip-part">{c.part}</span>
            <span class="mzh-pips" aria-hidden="true">
              {c.pips.map((p) => (
                <i class={`mzh-pip${p ? ` ${p}` : ''}${p === 'b' ? ' striped' : ''}`} />
              ))}
            </span>
          </button>
        ))}
      </div>
    </>
  );
}
