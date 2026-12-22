# Ghost duels: review before the PR into `main` (written 2026-12-19)

This is for the session that opens the ghost-duels PR. Ghost duels (IMPLEMENTATION §GD, branch `v2/ghost-duels`)
are built and tested. A code review of the branch against `main` found three bugs (F1–F3).

> **2026-12-19: F1–F3 are fixed** on the branch, each with its test written first (red, then green):
> - F1 is d993199 (`GhostStore.test` "other tabs", 3 tests);
> - F2 is dd45bfa (`duelShareNative.test`, 5 tests);
> - F3 is 6d7867b (`sessionKey.test`, 3 tests; the key is now `app/sessionKey.ts`).
>
> **2026-12-22: the second look is done** with "Duels and Party" (IMPLEMENTATION §DP, "As built" lists what was checked
> and found). The fuzz test found one more bug: a ghost box far from the track. It is fixed (ca4c973).
> - The second look's product questions became RIVALS (remove a rival) and the bar above the track list.
> - The PR into `main` carries GD and DP together.
> - F4 is still the owner's question, in the PR.

The rest of this file is the bugs as found, a checklist for a thorough second look, the process, and the PR
description to finish.

**State when this was written:**
- `v2/ghost-duels` is 6 GD commits ahead of `main` (6e6c848, #73 merged), plus this file. It is pushed; no PR is open.
- **Gate on db31b46:**
  - Typecheck passes.
  - Unit: 1583 passed.
  - Build passes; size is 477.2 / 600 KB.
  - Smoke: 67 passed, 1 failed. The failure was `tutorialPlacement.spec.ts` ("overlaps the ship" on the iPhone SE,
    left-handed). It passed on its own (1.6 min). It's a load flake: the branch changes nothing in the tutorial or its
    placement. `audioResume.spec.ts` did the same in the #73 gate.
- The owner's rules apply as always:
  - Tests first, one commit per step; never loosen an assertion.
  - The full gate (`npm run typecheck && npm test && npm run build && npm run size && npm run smoke`) before every
    push. Never edit a size budget.
  - Never commit `ios/App/App.xcodeproj/project.pbxproj`. Leave `docs/v2/FABLE_PROMPT*.md` alone.
  - No session ids, model names or attribution lines in commits or the PR body.
  - Run `npm run codebase` at the end. Never merge; never push to `main`.

## Fix before the PR (each: a failing test first, then the fix, one commit). F1–F3 done 2026-12-19

### F1. A held version-1 connection sends ghost storage to memory for the session (important)
`save/GhostStore.ts` `open()`: the database moved to version 2. If another tab or window still holds a version-1
connection (an old build in a second tab, or a PWA window), `indexedDB.open` fires `onblocked`. That resolves null
and calls `fail()`, so for the rest of the session:
- best ghosts look missing;
- new bests and imported rivals are kept only in memory and lost on reload.

Nothing sets `db.onversionchange`, so this tab would block the next upgrade the same way. The bug predates the
branch, but version 1 never had to upgrade.

- **Fix:**
  - On `onblocked`, keep waiting for `onsuccess`; it fires once the other connection closes. Fall back to memory
    only on `onerror`, or after a timeout of a few seconds while still blocked. Say which in a comment.
  - Set `db.onversionchange = () => { db.close(); this.db = null; }` on every connection opened, so a newer build
    in another tab is never blocked by this one.
- **Tests (fake-indexeddb, `GhostStore.test.ts`):**
  - Hold a version-1 connection open, open a version-2 `GhostStore`, then close the old connection: `get` and
    `putRival` work, and `inMemory` is false.
  - A version-2 store closes when a version-3 open asks it to.

### F2. On iOS, a duel that starts the app is imported twice, and an old duel can come back (important)
`native/duelShare.ts` `listenForDuelFiles`:
- `@capacitor/app` sends `appUrlOpen` with `retainUntilConsumed: true`
  (`node_modules/@capacitor/app/ios/Sources/AppPlugin/AppPlugin.swift:55,63`). So the listener gets the launch URL,
  and `getLaunchUrl()` hands back the same URL a second time.
- `getLaunchUrl` returns `ApplicationDelegateProxy.shared.lastURL`, which is the last URL opened, not the one that
  launched the app.
- After a web view reload (iOS does that under memory pressure), `listenForDuelFiles` runs again and re-imports that
  file. It can replace a newer rival on the same track.

- **Fix, both parts:**
  1. Handle each URL once per page life (a `Set` of handled URLs).
  2. After a file is read, delete it with `Filesystem.deleteFile({ path: url })`. iOS copied it into the app's
     `Documents/Inbox` (`LSSupportsOpeningDocumentsInPlace` is false), so it is the app's copy to delete. A stale
     `lastURL` then points at nothing, and the read fails quietly.
  - Keep the `stat` size check before the read.
- **Tests:** a new unit test that mocks `@capacitor/core` (`isNativePlatform` true), `@capacitor/app` and
  `@capacitor/filesystem` with `vi.mock`:
  - the same URL from `appUrlOpen` and `getLaunchUrl` gives one `onFile` call;
  - the file is deleted after reading;
  - a URL whose file is gone gives no call and no throw.
- **On the device:** add to the owner's checklist: AirDrop a duel to a closed app (cold start) and count the
  imports. There must be one toast or dialog, not two.

### F3. The race can show the old rival's name (important, rare)
`app/App.ts`, the session key in `ensureSession` (≈ line 1321):
`trial = [ghosts.map(kind, totalTime), held]` leaves out the rival's name and laps. A new rival with the same total
(the same run sent again after a rename) reuses the built session, so TARGET and the tag still show the old name.

- **Fix:** add `setup.trial.hud.rival` (pilot and laps) to the key.
- **Tests:** the simplest proof is to move the key into a pure `sessionKey(setup, profileId, cupRace)` function in
  `app/` and unit-test it: two setups that differ only in the rival's pilot give different keys. The e2e alternative:
  import the same file with the pilot renamed in its card, and expect TARGET to read the new name.

### F4. The size numbers (docs already corrected; a question for the owner)
The PR text said +1.1 KB, which was measured before step 5. `check-size` reports 469.3 → 477.2 KB (+7.9):
- +3.2 KB is in `index-*.js`;
- about 4.7 KB is the three plugins' small chunks (`esm-*`, `web-*`). The app reaches them only through a dynamic
  import in the iOS branch, and the web build never fetches them, but the script counts them as app JS.

§GD "As built" now says this. **Ask the owner** whether `scripts/check-size.mjs` should count the plugin chunks as
on-demand. That is their call ("never edit a size budget"), so leave the script as it is unless they say so.

## A thorough second look (record what you check, and what you find, in §GD "As built")

**Untrusted input (`game/ghost/duel.ts`):**
- Add a fuzz test of a few thousand seeded mutations of a real duel: bytes flipped, truncated, extended, the card
  length changed, JSON values swapped (strings for numbers, `1e308`, `-0`, `NaN` written as `null`, very long arrays
  within the 400 KB cap, a `__proto__` key).
- `decodeDuel` must never throw. When it returns ok, the card and ghost must agree and pass every rule in §GD.2.
- Check that nothing reads a card field it hasn't checked (`app`, `badge` and `livery` are cleaned; confirm nothing
  else is read).
- Names reach the DOM only as text: Preact text nodes, and the HUD's `el()` sets `textContent`. Keep it that way:
  `innerHTML` is used only for the constant pilot portraits.

**Storage (`save/GhostStore.ts`):** besides F1, check:
- a quota error on `putRival` (the warning, and the fallback to memory);
- `rivals()` with a stored entry whose key doesn't match its card (it's skipped);
- that deleting a profile leaves rivals alone, which is decision 3.

**The iOS flows (on the device; write down anything that needs one):**
- a cold start;
- a warm open on each screen: menu, garage, mid-race (a toast, and the dialog later), the results, and the profile
  picker with no active profile (the notice must wait for TIME TRIAL);
- two files opened quickly;
- a file over 400 KB;
- `inert` needs iOS 15.4 or later, and the app supports iOS 15.0. Below 15.4 the pad's focus can leave the dialog:
  decide whether that matters, or trap focus in the dialog another way.

**Sharing:**
- On the iPad the Share plugin anchors its own popover (`SharePlugin.swift:81–86`); check on the iPad Air.
- In the web build, Safari may refuse to share a `.mzduel` (an unknown type). Check that the download fallback runs
  and the toast says so.
- `Filesystem.writeFile` overwrites a cache file with the same name, which is fine. Consider deleting it after the
  share sheet closes.

**The race:**
- In `shots/gd/race-rival.jpg` the rival's tag overlaps the DEV tag when the two ghosts are close. Consider moving
  the rival's tag up.
- A rival on a different chassis: check its scale against the player's.
- Frame time with three ghosts on the iPhone (Settings → Graphics → Performance panel), against two.

**Product questions for the owner (ask, don't decide):**
- Rivals are per phone, not per profile (decision 3).
- There is no way to remove a rival, only replace it or hide it with the toggle.
- On the phone, IMPORT DUEL sits below the eight track rows.

**Docs:**
- §GD "As built", `PVP.md`, `IOS_TESTFLIGHT.md` (Ghost duels), `OWNER_CHECKS.md` (add the cold-start count from
  F2), `NEXT_SESSION.md`, `CODEBASE.md`.

## Process

1. Pull `v2/ghost-duels`, then `npm ci`.
2. ~~F1, F2, F3: one commit each, each with its failing test first.~~ Done 2026-12-19.
3. The fuzz test, plus any small fixes from the second look, each with its test. Put product questions in the PR, not
   in code.
4. Run the full gate. If a smoke test fails under load, re-run it alone and report both runs; never loosen it.
5. Run `npm run codebase` and update the docs above.
6. Push `v2/ghost-duels`. Open the PR with
   `gh api -X POST repos/NCSTATEPACK16/MachZero/pulls -f title=... -f head=v2/ghost-duels -f base=main -F body=@<file>`,
   with the body from the appendix below (fill in the gate and the fixes).
7. Report to the owner: the PR link, what the review fixed, the F4 question, and the device checklist.

**A prompt for that session:**

> Read `docs/v2/GD_REVIEW.md` and do what it says on `v2/ghost-duels` (F1–F3 are already fixed): add the fuzz test,
> go through the second-look checklist, run the full gate, then open the PR into `main` with the appendix's
> description, filled in. Ask me the F4 size question and the product questions in your report.

## Appendix: the PR description (finish the FILL IN lines)

## Ghost duels: race a friend's ghost (IMPLEMENTATION §GD, PvP phase 1)

Asked: "Build ghost duels", phase 1 of `docs/v2/PVP.md`. After a Time Trial, tap **CHALLENGE** to send your best ghost on that track to a friend. They open it in MachZero, race it, and can send theirs back. No server, no accounts.

### What a player sees
- **CHALLENGE** on Time Trial results. On iOS it opens the share sheet (AirDrop, Messages, Mail, Files). On the web it uses Web Share where the browser can share files, otherwise it downloads the file. The message reads: "Beat my 1:36.250 on NEON BAY in MachZero".
- **Receiving:**
  - On iOS, tap a `.mzduel` file and choose MachZero, or use **IMPORT DUEL** on the Time Trial screen.
  - A **NEW RIVAL** dialog shows the pilot, world, ship and time, with **RACE NOW** / **LATER**. On a locked world it shows the lock line instead, and the duel is kept for later.
  - A bad file gets **CAN'T IMPORT** with the reason.
- **Racing the rival:**
  - The rival is a magenta third ghost (white in colour-blind mode) with its name tag, plus a ring on the minimap.
  - TARGET reads `VS VEGA` with their time, and the lap splits are measured against the rival.
- **Results:** a duel line: `▲ YOU BEAT VEGA BY 1.23 S`, `▼ VEGA WINS BY 0.42 S`, or `VEGA WINS` on a DNF.
- **Track rows** show each rival (`VS VEGA · 1:36.250`), and there is a new **RIVAL GHOST** toggle.

### Decisions (taken in §GD; reverse any of them here)
1. **The `.mzduel` file:** `MZDUEL`, a version byte, a JSON card (pilot, badge, ship, paint, track, times, app version), then the ghost exactly as Time Trial stores it. About 26 KB. No compression, because `CompressionStream` needs iOS 16.4 and the app supports iOS 15.
2. **Every file is checked as outside input,** and refused with a reason if it:
   - isn't a duel, is truncated, or is damaged;
   - is from a newer version, or is over 400 KB;
   - is on an unknown track or ship;
   - has a card that disagrees with its ghost;
   - has laps that aren't 3 or don't add up, or a total outside 20 s–20 min;
   - has samples that don't cover the total, or a box over 5 km.

   Names are cleaned like profile names. There's no speed check, because a respawn after a fall is a legal jump in the recording.
3. **One rival per track, per phone** (not per profile). It lives in the ghost database (now version 2, and old databases keep their ghosts). A new import replaces the old rival, and rivals are never put in the save file.
4. **The rival changes nothing about pay.** Medals and credits work as in any Time Trial, and the world must be unlocked to race it.
5. **Pass-and-play is not in this PR.** It needs a driver name per run, which one profile doesn't have. It's the natural next step.

### iOS
- Three official plugins, pinned like haptics: `@capacitor/share` 8.0.3, `@capacitor/filesystem` 8.1.6, `@capacitor/app` 8.1.2. They're only loaded in the app, so the web bundle doesn't grow.
- `npx cap sync ios` changed only `ios/App/CapApp-SPM/Package.swift` (committed). **`project.pbxproj` is untouched.**
- `Info.plist` declares the `.mzduel` type (`com.ncstatepack16.machzero.duel`) and MachZero as its viewer, so iOS offers "Open in MachZero".
- **Before Xcode: `npm ci`, then `npm run ios:sync`.**

### Screenshots (`docs/v2/shots/gd/`, iPhone landscape 852 × 393)
- `import-dialog.jpg`: NEW RIVAL VEGA · NEON BAY · TITAN · 1:36.250, with RACE NOW and LATER.
- `trial-rows.jpg`: Neon Bay's row with `VS VEGA · 1:36.250`.
- `race-rival.jpg`: `TARGET VS VEGA 1:36.250` in the lap box, and the rival's magenta ghost ahead with its VEGA tag.
- `results-duel.jpg`: `DUEL · VEGA 1:36.250 ▼ VEGA WINS BY 1.13 S`, and the CHALLENGE button.
- `refused.jpg`: CAN'T IMPORT, "That file isn't a MachZero duel."

### Tests
- **Unit:**
  - The file format and every refusal (12).
  - The rival store, including the upgrade from version 1 (5).
  - The share helpers (3).
  - The HUD's TARGET, splits and two tags; the ghost colours and rival tag; the duel line; the setting.
- **e2e `duel.spec.ts`:**
  - A rival races as the third ghost.
  - CHALLENGE downloads a duel; a second profile imports it with IMPORT DUEL and races it with RACE NOW; their CHALLENGE file carries their own name.
  - A refused file, and Escape closes its dialog.
  - A duel on a locked world is kept.
- **`touch.spec.ts`:** IMPORT DUEL, both dialogs and CHALLENGE are 44-point targets.
- **Gate:** FILL IN from the gate run before the PR (typecheck; unit count; build; size; smoke count).

### Notes
- The app's JavaScript as `check-size` counts it grows 469.3 → 477.2 KB gzip of 600. +3.2 KB is the main bundle; about 4.7 KB is the plugins' small chunks, which only the iOS app loads but the script counts as app JS. No budget was changed.
- `npm audit` reports one moderate advisory, in `semver`. It's already on `main` (it comes in through `@capacitor/cli` and `sharp`), and this PR doesn't touch it.
- On the phone, IMPORT DUEL sits below the eight track rows, so it's a scroll away. "Open in MachZero" is the main path on iOS.
- **Two things found while testing (test harness only):**
  - The first tap on a results screen only finishes the credit tally, so the tests wait for it.
  - Playwright drops files whose paths have non-ASCII characters, so the test reads the downloaded file back as bytes.

### Review fixes (GD_REVIEW.md)
- **F1:** an older build's tab holding the ghost database open no longer sends ghosts to memory for the whole session. The store waits for the upgrade, keeps ghosts in memory only meanwhile, then writes them. It also closes its own connection when a newer build needs the database. (`GhostStore.test`, "other tabs")
- **F2:** a duel opened with the iOS app is imported once, and an old one never comes back after a reload: each URL is handled once, and the Inbox copy is deleted after reading. (`duelShareNative.test`)
- **F3:** a new rival with the same total builds a new race, so its name shows. The session key is now a pure, tested function. (`sessionKey.test`)

### For the owner: two devices with this build
- [ ] Finish a Time Trial and tap **CHALLENGE**. The share sheet opens; AirDrop the file to the other device.
- [ ] On the other device, tap the file and choose **MachZero**. NEW RIVAL appears; **RACE NOW**. The rival ghost is magenta with its name, and TARGET reads VS NAME.
- [ ] Check the results' duel line, then **CHALLENGE** back the other way.
- [ ] Repeat with a file sent by **Messages** (tap the attachment), and with one saved to **Files** and picked with **IMPORT DUEL**.
- [ ] A non-duel file (e.g., rename a photo to `.mzduel`) is refused with its reason.
