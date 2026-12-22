/**
 * Party mode, pass-and-play (IMPLEMENTATION §DP.5; route `party`). With no party on, the setup: a track, 2–8
 * drivers (a name field, 🎲 and ✕ each) and the laps. With a party on, the board between runs: the standings, how
 * the last run went, and whose turn it is.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { App } from '../../app/App';
import { formatTime } from '../../core/math';
import { randomCallsign } from '../../content/callsigns';
import { PARTY_MAX, PARTY_MIN, partyLine, partyStandings, partyUp, type Party, type PartyLaps } from '../../game/modes/Party';
import { tourWorlds, worldUnlocked } from '../../game/modes/WorldTour';
import { PROFILE_NAME_MAX, emptyTour } from '../../save/schema';
import { isNativeApp } from '../../native/haptics';
import { Screen, Segmented } from '../components';

export function PartyScreen({ app }: { app: App }) {
  const party = app.party.value;
  return party ? <PartyBoard app={app} party={party} /> : <PartySetup app={app} />;
}

/** A callsign none of `names` already has. */
function freshCallsign(names: readonly string[]): string {
  let n = randomCallsign();
  for (let i = 0; i < 8 && names.includes(n); i++) n = randomCallsign(Math.random, n);
  return n;
}

function PartySetup({ app }: { app: App }) {
  const p = app.activeProfile.value;
  const all = tourWorlds(app.features);
  const tour = p?.tour ?? emptyTour();
  const open = all.filter((w) => worldUnlocked(tour, w.id, all));
  const draft = app.partyDraft.value;
  const [worldId, setWorldId] = useState(() => (draft && open.some((w) => w.id === draft.worldId) ? draft.worldId : open.some((w) => w.id === p?.world) ? p!.world : (open[0]?.id ?? '')));
  // The first driver is the profile; the second starts as a callsign, so a pad can start at once.
  const [names, setNames] = useState<string[]>(() => draft?.names.slice() ?? [p?.name ?? 'PILOT', randomCallsign()]);
  const [laps, setLaps] = useState<PartyLaps>(draft?.laps ?? 1);
  const [error, setError] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const focusRow = useRef<number | null>(null);
  // After ADD DRIVER or ✕, focus the row's name (added) or the next ✕ (removed) so the pad doesn't lose its place.
  useEffect(() => {
    const i = focusRow.current;
    if (i === null || !list.current) return;
    focusRow.current = null;
    list.current.querySelectorAll<HTMLElement>('[data-driver-name]')[Math.min(i, names.length - 1)]?.focus();
  }, [names.length]);
  const set = (i: number, v: string) => {
    setNames((n) => n.map((x, k) => (k === i ? v : x)));
    setError('');
  };
  const submit = (e?: Event) => {
    e?.preventDefault();
    const r = app.startParty(worldId, names, laps);
    if (!r.ok) setError(r.empty >= 0 ? `Type a name for driver ${r.empty + 1}.` : 'Pick an open track.');
  };
  return (
    <Screen id="party-setup" title="PARTY" kicker="PASS THE PHONE · ONE TRACK, TURN BY TURN" onBack={() => (app.route.value = { name: 'trial' })} backLabel="TIME TRIAL" wide>
      <form class="mzu-party" onSubmit={submit}>
        <div class="mzu-field">
          <span class="mzu-field-label">DRIVERS · {names.length} OF {PARTY_MAX}</span>
          <ol ref={list} class="mzu-party-drivers">
            {names.map((n, i) => (
              <li key={i} data-driver={i}>
                <span class="mzu-party-num" aria-hidden="true">
                  {i + 1}
                </span>
                <input
                  type="text"
                  data-driver-name
                  aria-label={`Driver ${i + 1} name`}
                  maxLength={PROFILE_NAME_MAX}
                  autocomplete="off"
                  autocapitalize="characters"
                  spellcheck={false}
                  placeholder={`DRIVER ${i + 1}`}
                  value={n}
                  // Typing replaces the name (a callsign, often): select it all on focus, except in the iOS app,
                  // where the player taps the field and edits. The on-screen keyboard must not hide the field (M7c).
                  onFocus={(e) => {
                    const f = e.currentTarget as HTMLInputElement;
                    if (!isNativeApp()) f.select();
                    setTimeout(() => f.scrollIntoView?.({ block: 'center', behavior: 'smooth' }), 300);
                  }}
                  onInput={(e) => set(i, (e.currentTarget as HTMLInputElement).value.toUpperCase())}
                />
                <button type="button" class="mzu-chip" aria-label={`Random name for driver ${i + 1}`} data-driver-roll onClick={() => set(i, freshCallsign(names))}>
                  🎲
                </button>
                {names.length > PARTY_MIN ? (
                  <button
                    type="button"
                    class="mzu-chip"
                    aria-label={`Remove driver ${i + 1}, ${n || 'no name'}`}
                    data-driver-remove
                    onClick={() => {
                      focusRow.current = i;
                      setNames((x) => x.filter((_, k) => k !== i));
                      setError('');
                    }}
                  >
                    ✕
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
          {names.length < PARTY_MAX ? (
            <button
              type="button"
              class="mzu-chip mzu-party-add"
              data-add-driver
              onClick={() => {
                focusRow.current = names.length;
                setNames((x) => [...x, freshCallsign(x)]);
                setError('');
              }}
            >
              + ADD DRIVER
            </button>
          ) : null}
        </div>
        <div class="mzu-field">
          <span class="mzu-field-label">TRACK</span>
          <div class="mzu-party-worlds" role="radiogroup" aria-label="Track">
            {open.map((w) => (
              <button
                type="button"
                role="radio"
                key={w.id}
                aria-checked={w.id === worldId}
                class={`mzu-chip${w.id === worldId ? ' on' : ''}`}
                data-party-world={w.id}
                style={{ '--w-from': w.ui.from, '--w-to': w.ui.to } as Record<string, string>}
                onClick={() => setWorldId(w.id)}
              >
                {w.name}
              </button>
            ))}
          </div>
        </div>
        <Segmented
          label="LAPS"
          hint="One lap is about half a minute a turn"
          options={[
            { value: '1', label: '1 LAP' },
            { value: '3', label: '3 LAPS' },
          ]}
          value={String(laps) as '1' | '3'}
          onChange={(v) => setLaps(v === '3' ? 3 : 1)}
        />
        <p class="mzu-note dim">Everyone flies {p ? 'this pilot’s' : 'the same'} ship. Each run races the leader’s ghost. Nothing is saved: no credits, records or medals.</p>
        {error ? (
          <p class="mzu-error" role="alert">
            {error}
          </p>
        ) : null}
        <button type="submit" class="mzu-item big go" data-autofocus data-party-start>
          <span class="mzu-item-text">
            <span class="mzu-item-label">START PARTY</span>
          </span>
        </button>
      </form>
    </Screen>
  );
}

function PartyBoard({ app, party }: { app: App; party: Party }) {
  const all = tourWorlds(app.features);
  const world = all.find((w) => w.id === party.worldId);
  const rows = partyStandings(party);
  const line = partyLine(party);
  const up = partyUp(party);
  const roundDone = party.turn === 0 && party.round > 1;
  const leader = rows[0]?.best !== null ? rows[0] : null;
  return (
    <Screen id="party" title={roundDone ? `ROUND ${party.round - 1} DONE` : `ROUND ${party.round}`} kicker={`PARTY · ${world?.name ?? ''} · ${party.laps === 1 ? '1 LAP' : `${party.laps} LAPS`}`} onBack={() => (app.route.value = { name: 'trial' })} backLabel="TIME TRIAL" wide>
      <div class="mzu-party-board">
        <div class="mzu-party-side">
          {line ? (
            <p class="mzu-party-line" data-party-line aria-live="polite">
              {line}
            </p>
          ) : null}
          {roundDone && leader ? (
            <p class="mzu-party-round" data-party-round>
              {leader.name} LEADS AFTER ROUND {party.round - 1}
            </p>
          ) : null}
          <p class="mzu-party-up" data-party-up={up}>
            <span class="mzu-kicker">PASS THE PHONE TO</span>
            <span class="mzu-party-up-name">{up}</span>
            <span class="dim">{party.leader ? `Race ${party.drivers[party.leader.driver].name}'s ghost` : 'Set the time to beat'}</span>
          </p>
          <div class="mzu-actions">
            <button type="button" class="mzu-chip go" data-autofocus data-party-go onClick={() => void app.partyRun()}>
              START
            </button>
            <button type="button" class="mzu-chip" data-party-new onClick={() => app.newPartySetup()}>
              NEW PARTY
            </button>
            <button type="button" class="mzu-chip" data-party-end onClick={() => app.endParty()}>
              END PARTY
            </button>
          </div>
        </div>
        <ol class="mzu-party-standings" aria-label="Standings">
          {rows.map((r, i) => (
            <li key={r.driver} data-party-row={r.name} data-up={r.driver === party.turn ? '' : undefined} aria-label={`${i + 1}. ${r.name}. ${r.best === null ? 'No time yet' : `Best ${formatTime(r.best)}`}${r.gap ? `, ${r.gap.toFixed(3)} behind` : ''}${r.driver === party.turn ? '. Up next' : ''}`}>
              <span class="mzu-party-pos">{r.best === null ? '—' : i + 1}</span>
              <span class="mzu-party-name">{r.name}</span>
              <span class="mzu-num">{r.best === null ? '—' : formatTime(r.best)}</span>
              <span class="mzu-num mzu-party-gap">{r.gap === null ? '' : r.gap === 0 ? 'LEADER' : `+${r.gap.toFixed(3)}`}</span>
            </li>
          ))}
        </ol>
      </div>
    </Screen>
  );
}
