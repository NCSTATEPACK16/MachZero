/** The performance panel (IMPLEMENTATION §G decision 9): the five bars, each with the preview's gain or loss. */
import type { StatDelta } from '../../hangarModel';

export function Performance({ stats, label }: { stats: StatDelta[]; label: string }) {
  return (
    <aside class="mzh-perf" aria-label="Performance">
      <div class="mzh-perf-head">
        <span class="mzh-h">PERFORMANCE</span>
        <span class="mzh-perf-label" data-preview-label>
          {label}
        </span>
      </div>
      {stats.map((s) => {
        const lo = Math.min(s.value, s.next);
        const diff = Math.abs(s.next - s.value);
        const dir = s.dir > 0 ? 'up' : s.dir < 0 ? 'down' : '';
        return (
          <div class={`mzh-stat ${dir}`} key={s.key} data-stat={s.key}>
            <div class="mzh-stat-row">
              <span>{s.label}</span>
              <span class="mzh-delta" data-delta={s.delta}>
                {s.delta > 0 ? `▲ +${s.delta}` : s.delta < 0 ? `▼ −${-s.delta}` : ''}
              </span>
            </div>
            <span class="mzh-bar" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s.value * 100)} aria-label={s.label}>
              <span class="mzh-bar-base" style={{ width: `${lo * 100}%` }} />
              <span class="mzh-bar-diff" style={{ left: `${lo * 100}%`, width: `${diff * 100}%` }} />
            </span>
          </div>
        );
      })}
      <div class="mzh-legend" aria-hidden="true">
        <span>
          <i class="a" />
          Variant A glows cyan
        </span>
        <span>
          <i class="b" />
          Variant B glows magenta
        </span>
      </div>
    </aside>
  );
}
