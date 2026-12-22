/**
 * The Time Trial screen (IMPLEMENTATION §M8b step 8; route `trial`): one row per visible world
 * (its name, mini map, your best time and medal, and the three medal times). Picking an unlocked world starts a
 * trial on its track; a locked world's row says what opens it. Three toggles show or hide the ghosts.
 *
 * Ghost duels (IMPLEMENTATION §GD.7): each row shows its rival; IMPORT DUEL picks a duel file; a dialog says what
 * was imported (RACE NOW / LATER) or why a file was refused.
 */
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { App } from '../../app/App';
import { formatTime } from '../../core/math';
import { DEV_TIMES } from '../../content/devTimes';
import { MEDAL_NAMES, medalTimes } from '../../game/modes/TimeTrial';
import { tourWorlds, worldUnlocked } from '../../game/modes/WorldTour';
import { MEDALS, emptyTour, type Medal } from '../../save/schema';
import { REFUSAL_TEXT, type DuelCard } from '../../game/ghost/duel';
import { chassisById } from '../../content/ships';
import { isNativeApp } from '../../native/haptics';
import { readPickedFile } from '../../native/duelShare';
import { Screen, Toggle } from '../components';
import { focusFirst } from '../nav';
import { miniMap } from '../miniMap';
import { Padlock } from './GrandPrix';
import { lockLine } from './WorldMap';

/** A medal badge: its name's initial in the medal's colour (the name is in the label, so colour is not the only cue). */
export function MedalBadge({ medal, label }: { medal: Medal | null; label?: string }) {
  if (!medal) return <span class="mzu-medal none" aria-label={label ?? 'No medal yet'}>—</span>;
  return (
    <span class="mzu-medal" data-medal={medal} aria-label={label ?? `${MEDAL_NAMES[medal]} medal`}>
      {MEDAL_NAMES[medal][0]}
    </span>
  );
}

export function TimeTrial({ app }: { app: App }) {
  const ref = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const p = app.activeProfile.value;
  const tour = p?.tour ?? emptyTour();
  const worlds = tourWorlds(app.features);
  const ghosts = app.settings.ghosts.value;
  const rivals = app.rivals.value;
  const notice = app.duelNotice.value;
  useLayoutEffect(() => {
    if (ref.current && !notice) focusFirst(ref.current);
  }, []);
  // The list and the toggles are inert under the dialog, so the pad and the keys stay in it; the header's back
  // button (CLOSE while it is up) and Ⓑ close it.
  useEffect(() => {
    const parts = ref.current ? [...ref.current.querySelectorAll<HTMLElement>('.mzu-trial-list, .mzu-trial-toggles')] : [];
    // The attribute, not the property: iOS 15.0–15.3 has no `inert` property (DP.1), and `nav` reads the attribute.
    for (const el of parts) el.toggleAttribute('inert', notice !== null);
    if (!notice && ref.current) focusFirst(ref.current);
  }, [notice]);
  const medals = worlds.reduce((n, w) => n + (p?.records[w.trackId]?.medal ? MEDALS.indexOf(p.records[w.trackId].medal!) + 1 : 0), 0);
  const close = () => (app.duelNotice.value = null);
  const pick = async (e: Event) => {
    const input = e.currentTarget as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (f) void app.receiveDuel(await readPickedFile(f));
  };
  return (
    <Screen id="trial" title="TIME TRIAL" kicker={`SOLO · 3 LAPS · ${medals} OF ${worlds.length * 3} MEDALS`} onBack={notice ? close : () => (app.route.value = { name: 'menu' })} backLabel={notice ? 'CLOSE' : 'MENU'} wide>
      <div ref={ref} class="mzu-trial">
        <ul class="mzu-trial-list" aria-label="Tracks">
          {worlds.map((w) => {
            const open = worldUnlocked(tour, w.id, worlds);
            const rec = p?.records[w.trackId];
            const dev = DEV_TIMES[w.trackId];
            const times = dev ? medalTimes(dev) : null;
            const map = miniMap(w.trackId);
            const style = { '--w-from': w.ui.from, '--w-to': w.ui.to } as Record<string, string>;
            const best = rec?.trialTime;
            const rival = rivals[w.trackId];
            return (
              <li key={w.id}>
                <button
                  type="button"
                  class={`mzu-trial-row${open ? '' : ' locked'}`}
                  style={style}
                  data-trial-world={w.id}
                  data-locked={open ? undefined : ''}
                  data-autofocus={w.id === (p?.world ?? worlds[0].id) ? '' : undefined}
                  aria-label={`${w.name}. ${open ? `${best !== undefined ? `Best ${formatTime(best)}` : 'No time yet'}. ${rec?.medal ? `${MEDAL_NAMES[rec.medal]} medal` : 'No medal'}` : lockLine(worlds, w)}${rival ? `. Rival ${rival.pilot}, ${formatTime(rival.totalTime)}` : ''}`}
                  onClick={() => (open ? void app.startTrial(w.id) : app.events.emit('ui:locked', {}))}
                >
                  <span class="mzu-world-num" aria-hidden="true">
                    {w.order}
                  </span>
                  <span class="mzu-trial-name">
                    {w.name}
                    {rival ? (
                      <span class="mzu-trial-rival" data-rival={rival.pilot}>
                        VS {rival.pilot} · {formatTime(rival.totalTime)}
                      </span>
                    ) : null}
                  </span>
                  {map && open ? (
                    <svg class="mzu-trial-map" viewBox="0 0 120 72" aria-hidden="true">
                      <polygon points={map} fill="none" stroke="currentColor" stroke-width="3.2" stroke-linejoin="round" />
                    </svg>
                  ) : (
                    <span class="mzu-trial-map" aria-hidden="true" />
                  )}
                  {open ? (
                    <>
                      <span class="mzu-trial-best" data-best={best ?? undefined}>
                        <span class="mzu-kicker">BEST</span>
                        <span class="mzu-num">{best !== undefined ? formatTime(best) : '—'}</span>
                      </span>
                      <MedalBadge medal={rec?.medal ?? null} />
                      <span class="mzu-trial-times" aria-hidden="true">
                        {times
                          ? (['gold', 'silver', 'bronze'] as const).map((m) => (
                              <span key={m} class="mzu-trial-time">
                                <span class="mzu-medal small" data-medal={m}>
                                  {MEDAL_NAMES[m][0]}
                                </span>
                                {formatTime(times[m])}
                              </span>
                            ))
                          : null}
                      </span>
                    </>
                  ) : (
                    <span class="mzu-trial-locked">
                      <Padlock />
                      {lockLine(worlds, w)}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <div class="mzu-trial-toggles">
          <Toggle label="MY BEST GHOST" hint="Your fastest run on the track" value={ghosts.best} onChange={(v) => (app.settings.ghosts.value = { ...ghosts, best: v })} />
          <Toggle label="DEV GHOST" hint="The gold-medal pace setter" value={ghosts.dev} onChange={(v) => (app.settings.ghosts.value = { ...ghosts, dev: v })} />
          <Toggle label="RIVAL GHOST" hint="A friend's ghost you imported" value={ghosts.rival} onChange={(v) => (app.settings.ghosts.value = { ...ghosts, rival: v })} />
          <div class="mzu-trial-import">
            <button type="button" class="mzu-chip" data-import-duel onClick={() => picker.current?.click()}>
              <svg class="mzu-chip-icon" viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 15V3M7 10l5 5 5-5M5 14v6h14v-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
              IMPORT DUEL
            </button>
            <span class="mzu-note dim">Race a friend's ghost: they tap CHALLENGE after a run and send you the file.</span>
            {/* No type filter in the app: iOS greys out files it can't match to the declared duel type in some pickers. */}
            <input ref={picker} type="file" accept={isNativeApp() ? undefined : '.mzduel,application/x-machzero-duel'} hidden data-duel-picker onChange={(e) => void pick(e)} />
          </div>
        </div>
      </div>
      {notice ? <DuelDialog app={app} notice={notice} worlds={worlds} tour={tour} onClose={close} /> : null}
    </Screen>
  );
}

/** What was imported (RACE NOW or the lock line, and LATER), or why a file was refused (OK). */
function DuelDialog({ app, notice, worlds, tour, onClose }: { app: App; notice: NonNullable<App['duelNotice']['value']>; worlds: ReturnType<typeof tourWorlds>; tour: ReturnType<typeof emptyTour>; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
  }, [notice]);
  if (!notice.ok) {
    return (
      <div class="mzu-dialog-wrap">
        <div ref={ref} class="mzu-dialog" role="alertdialog" aria-modal="true" aria-labelledby="mzu-duel-title" aria-describedby="mzu-duel-why" data-duel-dialog="refused" data-reason={notice.reason}>
          <div class="mzu-kicker">IMPORT DUEL</div>
          <h2 id="mzu-duel-title" class="mzu-dialog-title">
            CAN'T IMPORT
          </h2>
          <p id="mzu-duel-why" class="mzu-note">
            {REFUSAL_TEXT[notice.reason]}
          </p>
          <div class="mzu-actions">
            <button type="button" class="mzu-chip go" data-autofocus onClick={onClose}>
              OK
            </button>
          </div>
        </div>
      </div>
    );
  }
  const c: DuelCard = notice.card;
  const w = worlds.find((x) => x.trackId === c.trackId);
  const open = w ? worldUnlocked(tour, w.id, worlds) : false;
  return (
    <div class="mzu-dialog-wrap">
      <div ref={ref} class="mzu-dialog mzu-duel" role="alertdialog" aria-modal="true" aria-labelledby="mzu-duel-title" data-duel-dialog="imported" data-pilot={c.pilot}>
        <div class="mzu-kicker">NEW RIVAL</div>
        <h2 id="mzu-duel-title" class="mzu-dialog-title">
          {c.pilot}
        </h2>
        <p class="mzu-duel-line">
          <span>{w?.name ?? c.trackId}</span>
          <span>{chassisById(c.chassisId).name}</span>
          <span class="mzu-num">{formatTime(c.totalTime)}</span>
        </p>
        {open ? null : <p class="mzu-note">{w ? lockLine(worlds, w) : 'This world is not in your game yet.'} The duel is kept for then.</p>}
        <div class="mzu-actions">
          {open && w ? (
            <button
              type="button"
              class="mzu-chip go"
              data-autofocus
              data-duel-race
              onClick={() => {
                onClose();
                void app.startTrial(w.id);
              }}
            >
              RACE NOW
            </button>
          ) : null}
          <button type="button" class={`mzu-chip${open ? '' : ' go'}`} data-autofocus={open ? undefined : ''} data-duel-later onClick={onClose}>
            {open ? 'LATER' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}
