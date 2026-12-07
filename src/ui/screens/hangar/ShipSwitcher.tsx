/** The header's ship switcher (IMPLEMENTATION §G decision 12): ‹ COMET › with "BALANCED · 3 OF 6". LT / RT do the same. */
import type { App } from '../../../app/App';
import { shipSwitch } from '../../hangarModel';

export function ShipSwitcher({ app, chassisId }: { app: App; chassisId: string }) {
  const now = shipSwitch(chassisId, 0);
  const go = (dir: -1 | 1) => app.selectChassis(shipSwitch(chassisId, dir).id);
  return (
    <div class="mzh-switch" role="group" aria-label="Ship">
      <button type="button" class="mzh-switch-btn" aria-label="Previous ship" onClick={() => go(-1)}>
        ‹
      </button>
      <div class="mzh-switch-name" aria-live="polite">
        <div class="mzh-h" data-ship-name>
          {now.name}
        </div>
        <div class="mzh-switch-label">{now.label}</div>
      </div>
      <button type="button" class="mzh-switch-btn" aria-label="Next ship" onClick={() => go(1)}>
        ›
      </button>
    </div>
  );
}
