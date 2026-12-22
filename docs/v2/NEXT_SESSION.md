# Next-session brief: MachZero

**Where things stand (2026-12-22):**
- **Live:** MachZero 2.1 on `main`, with the cup draw (#72) and the Hangar room (#73) merged after it (every merge
  deploys the web build). iOS 1.2.0 is the owner's to archive and upload from Xcode (`IOS_TESTFLIGHT.md`); a build
  uploaded already needs a new build number (the git commit count, set by `npm run ios:sync`).
- **In review:** PvP phase 1 from `PVP.md`, as one PR from `v2/ghost-duels` into `main`:
  - **ghost duels** (IMPLEMENTATION §GD): CHALLENGE sends your best Time Trial ghost as a `.mzduel` file; a friend opens
    it in MachZero and races it as a rival ghost;
  - **duels and party** (§DP): the `GD_REVIEW.md` review is done; RIVALS removes a rival; IMPORT DUEL moved above the
    tracks; and **party mode**, where 2–8 friends take turns on one phone, each racing the leader's ghost.

  The iOS build gains three Capacitor plugins: run `npm ci` and `npm run ios:sync` before Xcode.
- **Open for the owner:**
  - the look, listening and device checks in `OWNER_CHECKS.md`, now including the two-device duel check and a party
    on the phone;
  - three questions in the PR: rivals per phone or per profile; whether `check-size` should count the iOS plugins'
    chunks as on-demand (F4); and one ship for every party driver, or a pick each.
- **CI:** the e2e suite runs as two parallel shards (#66), with a last job that keeps the "Browser smoke test" name.
- **Next:**
  - three.js r187, with a look check of every world.
  - Playwright 1.66 with its CI image tag (in a session whose browser matches it).
  - Capacitor 9 and Preact 11 (their own PR and a device pass).
  - Removing the `expansion` flag with 2.0's branches.
  - Closing the old milestone issues #10–#12.
  - PvP phase 2 (`PVP.md` B: leaderboards with downloadable ghosts) when the owner picks it.

The sections below are the history, newest first.

## Duels and Party built (2026-12-22, branch `v2/ghost-duels`, one PR into `main` with ghost duels)

- **Asked:** "Duels and Party": finish PvP phase 1 as one release-ready PR, on top of ghost duels.
- **What:**
  - **The duel review** (`GD_REVIEW.md`):
    - a fuzz test of `decodeDuel`, 4000 seeded mutations. It found a ghost box far from the track that played back
      infinite positions; that is refused now.
    - `inert` set as an attribute (iOS 15.0–15.3 has no property);
    - the share file in its own cache folder, emptied before each share;
    - the rival's name tag moves above DEV when they would overlap;
    - guard tests for storage.
  - **RIVALS** lists the rivals on this phone, with RACE and REMOVE (asked once).
  - IMPORT DUEL, RIVALS and PARTY are in a bar above the track list.
  - **Party mode:** PARTY on the Time Trial screen.
    - Set up 2–8 drivers (names, 🎲), a track, and 1 or 3 laps.
    - Pass the phone: each run races the leader's ghost; the first run reads SET THE TIME.
    - A board between runs shows the standings and whose turn it is.
    - Nothing is saved.
    - A 1-lap run opens the boost from the start.
  - IMPLEMENTATION §DP has the decisions and "As built".
- **Waiting on the owner:** the device checks (`OWNER_CHECKS.md`: duels on two devices, a party on one), the three
  questions in the PR, then the merge.

## Ghost duels built (2026-12-18, branch `v2/ghost-duels`, PR into `main`)

- **Asked:** "Build ghost duels" (PVP.md phase 1, option A).
- **What:**
  - **Sending:** a `.mzduel` file is the best ghost with a card (pilot, ship, paint, times), checked like any outside
    input. CHALLENGE on the trial results sends it through the share sheet on iOS, or downloads it on the web.
  - **Receiving:** IMPORT DUEL on the Time Trial screen, or "Open in MachZero" on iOS. Each track holds one rival
    per phone.
  - **Racing:** the rival is a magenta third ghost with its name tag. TARGET and the splits are measured against the
    rival, and the results say who won.
  - IMPLEMENTATION §GD has the decisions and "As built".
- **Next:** `GD_REVIEW.md` (done 2026-12-22, §DP), then the PR with §DP.
- **Waiting on the owner:** the two-device check (`IOS_TESTFLIGHT.md` → Ghost duels), then the merge.

## Hangar room built, PvP explored (2026-12-14, branch `v2/hangar-room`, PR into `main`)

- **What:**
  - The garage's lines now end on their parts. In the compact layout they had missed by the chip column's width.
  - On the phone, PAINT and ITEMS put a ship ≈ 3× taller beside the panel.
  - A short view frames the ship closer.
  - A FULL VIEW button hides the panel.
  - IMPLEMENTATION §HR has the decisions and "As built".
- **PvP:** `PVP.md` is a study, not a plan. It recommends ghost duels and pass-and-play for the beta, leaderboards with
  downloadable ghosts for 2.1, and live room-code races after launch, after a two-phone spike.
  **The owner picks a phase** before any of it moves into IMPLEMENTATION.
- **Waiting on the owner:** a look on the iPhone (PAINT, FULL VIEW, the lines on each part), then the merge.

## The cup draw built (2026-12-13, merged as #72 on 2026-12-14)

- **Asked:** "for the world cup, it should not be the same locations five times but 3 random locations for 5 laps";
  the owner chose three races of five laps, drawn from the cup's own five worlds, a new draw each time a cup starts.
- **What:** `CupState.worlds` holds the draw (no new save version: a cup saved before keeps its fixed order, cut to
  three races where it can be); `RaceSetup.laps` (5 for a cup race) reaches the RaceManager, the HUD, the final-lap
  sting and the music lift; a 5-lap race pays ×5/3 on its own tally line, so a cup pays what five 3-lap races did.
  IMPLEMENTATION §CD has the detail and "As built".

## 2.1 release built (2026-12-13, branch `v2/r21-release`, PR into `main`, stacked on #66)

- **What:** `expansion` on by default (the flag kept as the switch back, `?features=none`); iOS 1.2.0; the balance pass
  (nothing tuned: the economy over eight tracks is M8d's to the credit, every sim green); `RELEASE_2.1.md` (What's New,
  What to Test, the 16-item QA checklist); `OWNER_CHECKS.md`; docs brought up to date; libraries within their majors
  (`npm audit` clean, dev tools included). IMPLEMENTATION §R21 has the detail and "As built".
- **CI (on #66):** the e2e suite runs as two shards; the world-race smokes allow 8 min on the runner's software
  renderer; `audio.mix.spec`'s audio p95 ≤ 1 ms reads high on a slow GitHub VM (1.5 ms once): don't raise it, give it
  a job of its own if it keeps failing.
- **Held:** three.js r187 (a look check), Playwright 1.66 (with the CI image; this cloud session's browser is 1.63),
  Capacitor 9 and Preact 11.
- **Waiting on the owner:** the QA pass on the devices, then the merges: #66, then the release PR.

**MachZero 2.0 is live** (#50 merged M8d into `main`; #51 set the iOS version to 1.1.0). M7, M8 and X7 are built; what is left of 2.0 is the owner's QA checklist. Beta testing on TestFlight is going well (the owner, 2026-11-29). **M6 (audio):** M6a (#54) and M6b (#55) are merged. **M6c is merged** (#56, 2026-11-29, its listening checklist blank: M6d's PR carries the listening approval of the whole sound set). **M6d is merged** (#57, 2026-12-01): the engine voices, the rivals, the ambience, the crowd, the echo, the mix, the meter; `music` removed as a flag with v1's graph. **M6 is done.** **The Garage redesign is specified** (layout A "Hangar Bay": SPEC §13, IMPLEMENTATION §G, 2026-12-07). **G1 is merged** (#59). **G2 merged into G1's branch** (#60), so it reaches `main` with G3's PR. **G3 steps 1–4 are built** (the accent lines), waiting on the owner's approvals; **next: G3 step 5** (`hangar` on and the old garage removed), after them. The 2.1 prompt at the bottom of this file continues the world looks.

## X6 look built: Abyss Line (2026-12-13, branch `v2/x6-abyss-look`, stacked on #66)

- **What:** the real look replaces the last placeholder (IMPLEMENTATION §X6 "As built: the look"). From the owner's concept (`assets/reference/worlds/abyss-line/chosen.jpg`):
  - a water-column sky, the surface rippling far above;
  - a sandy seabed 36–50 m under the road, with caustics;
  - a glass tunnel ribbed in brass over the back straight's S-bend;
  - 11 geodesic glass domes on brass legs, glowing warm; 23 glass-and-brass towers; 10 brass vent towers with red grilles, 3 by each jet field, pouring bubbles; 76 kelp beds with glowing pink bulbs and coral;
  - bubbles rising, a blue-green haze, spray behind ships, 3 fish schools circling the track's centre, aqua light shafts, a deep-blue grade.
- **The Spine is kept clear:** every prop stands 36 m off it, past its footprint (the test holds it); ships ride all the way round.
- **Cost:**
  - draw calls: High 153 → 174 in a race (14 for the world, 4 for the effects);
  - triangles: High 188k → 301k, Low 151k → 196k (the kelp is most of it);
  - `props.glb`: 79.2 KB;
  - app JS: +2.3 KB gzip.
- **#66 brought up to `main` again** (BF #69 merged into it): `check-size`'s BF line now stops at `main` with BF in (470,126 bytes), and the `looks` line counts from there.
- **Blender here:** PyPI `bpy` 5.2.0 through a stand-in script for the Blender binary (`BLENDER=<script> npm run assets -- props`); the stand-in imports `bpy` before running the build script, so `bmesh` imports. Every other world's `props.glb` rebuilt byte-identical.
- **Waiting on the owner:**
  - **the look:** shots in `docs/v2/shots/x6/` against `chosen.jpg`, and a race on Abyss Line on a device (`VITE_FEATURES=expansion` build);
  - **the device gate:** 60 fps on the iPhone and the iPad, with p95 no more than 1 ms above the build before. If it misses, the levers are the near kelp beds (64) and the skyline towers (14);
  - **`expansion`:** whether it turns on now that all three 2.1 worlds have their looks (the plan's default was on with X6). It stays off here.
- **Next:** the owner's reviews: the §G Hangar Bay, the §S scenery, the X4–X6 looks, BF's device checklist. Merge #66, then this branch's PR.

## X5 look built: Cinder Forge (2026-12-12, branch `v2/x5-cinder-look`, stacked on the X4 look's PR)

- **What:** the real look replaces the placeholder (IMPLEMENTATION §X5 "As built: the look"). From the owner's concept (`assets/reference/worlds/cinder-forge/chosen.jpg`):
  - a smoke sky lit orange from beneath, with plumes beyond the crater;
  - a lava floor 30–146 m under the road: a basalt crust with glowing cracks, slow rivers, a river under the jump and one by the Plunge's floor;
  - crater walls round the track, with lava falls;
  - 14 chrome smelter towers with cobalt bands and molten grates, 8 crucible gantries pouring molten metal, 72 lava rock spires, 19 basalt bluffs on the rim;
  - embers rising, heat shimmer, a red fog on the lava, sparks behind ships, 3 gantries drifting round the crater floor, light shafts through the smoke.
- **The Plunge is kept clear:** every prop stands 40 m off it, past its footprint (the test holds it).
- **Cost:**
  - draw calls: High 149 → 167 in a race (12 for the world, 5 for the effects);
  - triangles: High 151k → 205k, Low 120k → 138k;
  - `props.glb`: 44.8 KB;
  - app JS: +3.7 KB gzip (the `looks` line: +6.6 KB for X4 and X5).
- **Found on the way:** Blender 5.2's glTF exporter writes vertex colours only for a mesh's first material. The Cinder Forge props export one child mesh per role (`done_by_role` in `build_props.py`); use it for X6's props too.
- **Waiting on the owner:**
  - **the look:** shots in `docs/v2/shots/x5/` against `chosen.jpg`, and a race on Cinder Forge on a device (`VITE_FEATURES=expansion` build);
  - **the device gate:** 60 fps on the iPhone and the iPad, with p95 no more than 1 ms above the build before. If it misses, the levers are the far spires and the smelters out on the lava.
- **Next:** X6 Abyss Line's look (same pattern; built, above).

## X4 look built: Tempest Spire (2026-12-11, branch `v2/x4-tempest-look`, PR into `main`)

- **What:** the real look replaces the placeholder (IMPLEMENTATION §X4 "As built: the look"). From the owner's concept (`assets/reference/worlds/tempest-spire/chosen.jpg`):
  - a violet storm ceiling with forked lightning;
  - a storm-cloud floor under the road, lit from inside;
  - 90 art-deco towers with gold windows and crowns;
  - 19 lightning-rod masts (three by each lightning field);
  - 9 searchlight platforms at deck height, their beams sweeping through the rain;
  - heavy slanting rain, lightning, a wet deck with spray, mist on the clouds.
- **Images:** all three `chosen.jpg` (Tempest Spire, Cinder Forge, Abyss Line) are committed. No more Gemini work is needed for X4–X6.
- **Cost:**
  - draw calls: High 154 → 169 in a race (13 for the world, 2 for the effects);
  - triangles: High 156k → 243k, Low 108k → 146k;
  - `props.glb`: 49.9 KB;
  - app JS: +3.0 KB gzip.
- **The size check:** `check-size`'s S line now stops at `main` (462,503 bytes); a `looks` line reports the X4–X6 looks' app JS, with no limit of its own under the 600 KB total (the owner, 2026-12-11).
- **Waiting on the owner:**
  - **the look:** shots in `docs/v2/shots/x4/`, and a race on Tempest Spire on a device (`VITE_FEATURES=expansion` build);
  - **the device gate:** 60 fps on both devices, with p95 no more than 1 ms above the build before. If it misses, the levers are the skyline tower count (`FAR_TOWERS`) and the window strips.
- **Next:** X5 Cinder Forge's look, then X6 Abyss Line's (same pattern: tests, Blender props, theme, perf, shots).

## Beta feedback approved; the new racetracks' looks (2026-12-11; X5 built since, on #66)

### The new racetracks: Cinder Forge (X5) and Abyss Line (X6) looks

- **Where they stand:** both tracks are on `main` and race on placeholder scenery behind the `expansion` flag (off): the track, the hazards, the AI, the sims and the songs. What is missing is the look: the theme, the props, the effect set, the perf table and the shots (IMPLEMENTATION §X5 and §X6, build step 8).
- **The images are in:** `assets/reference/worlds/{cinder-forge,abyss-line}/chosen.jpg`, committed on `v2/x4-tempest-look` (PR #66, open), with X4's.
- **The pattern to follow:** X4's look, IMPLEMENTATION §X4 "As built: the look" (on the #66 branch). It covers the tests first, the props in Blender with the PyPI `bpy`, the theme with the sky, floor and set pieces, the `envfx`, the perf audit, the shots, and the `looks` size line.
- **Order:** Cinder Forge first, then Abyss Line. One world per session, one PR each, and stop for the owner after each. **Cinder Forge is built** (#68, merged into #66's branch); Abyss Line is left.

#### Paste this prompt to build the next racetrack's look (run it twice: X5, then X6)

> Build the look of the next 2.1 world that still runs on its placeholder theme: **Cinder Forge (IMPLEMENTATION §X5)** first; if Cinder Forge's real theme already exists, build **Abyss Line (§X6)** instead. The gameplay half is on `main` (track, hazards, AI, sims); the look is build step 8 of that section: `themes/<world>.ts`, its props in `blender/props/build_props.py`, and its `envfx` set.
>
> Read first: the world's section in IMPLEMENTATION (the "Look" line, step 8, "As built: the gameplay half" and "Done when"), and **§X4 "As built: the look"**, the pattern to follow. Its theme test, layout rules, prop roles, draw-call count, perf audit, shots and size reporting are the template.
>
> **Branch:** if PR #66 (`v2/x4-tempest-look`) is not merged, branch `v2/x5-cinder-look` (or `v2/x6-abyss-look`) from the newest of `v2/x4-tempest-look` or the previous look branch, and say "stacked on #N" in the PR body. Otherwise branch from `main`. The concept image is `assets/reference/worlds/<world>/chosen.jpg` (on the #66 branch). Match it: its palette, its landmarks and its mood. The world palettes in the section stay (Cinder Forge: ember orange, cobalt blue and basalt black, with molten yellow vents; Abyss Line: aqua, brass gold and coral pink).
>
> **Build steps, tests first, one commit per step:**
> 1. The theme test (`themes/__tests__/<world>.test.ts`): the parts of the concept; at most 3 roles per prop; `props.glb` ≤ 150 KB with footprints covering each prop; a deterministic layout and its counts; every prop at least 26 m clear of the road past its footprint (and the Plunge or Spine kept clear of anything over or into it); the scenery's draw calls ≤ 14; set pieces built with the scenery (nothing compiles mid-race); the effect set's numbers within X2's budget per preset; Low and reduced motion.
> 2. The props in Blender with the PyPI `bpy` (as in X7 and X4): low-poly, vertex colours, the world's roles. `check-assets` lists them, and `assets.test.ts` counts them.
> 3. The theme: the sky, the floor or the water and the set pieces from step 8 of the section. Then the `envfx`: for Cinder Forge, embers, heat shimmer, a lava-lit height fog, sparks behind ships, drifting crucible gantries and light shafts through smoke; for Abyss Line, bubbles, a deep-blue grade, water-haze height fog, light shafts from the surface, drifting fish schools, and the glass tunnel over the back-straight S-bend. Register the theme in `themes/index.ts`, and delete `props: false` and the placeholder line from the world entry.
> 4. Perf, shots and docs:
>    - `node scripts/perf-desktop.mjs --audit --world <id> --features expansion --quality high,med,low` (8 ships; SwiftShader, so report draw calls and triangles, not fps), main → look;
>    - the shots in `docs/v2/shots/x5/` (or `x6/`): High and Low at two moments, one on the Plunge or the Spine, and a props sheet;
>    - the section's "As built: the look", in X4's format with the deviations; the status line; NEXT_SESSION; `npm run codebase`.
>
> **For Abyss Line only:** the Storm Cup plays start to finish by pad on web (the iOS check is the owner's). **Do not flip `expansion`.** Ask the owner in the PR whether it turns on now that all three worlds have looks (the plan's default was on with X6).
>
> **Rules:**
> - Tests first, one commit per build step; never loosen an assertion.
> - No change to any track, hazard, part, price, stat, save field or sim result. No per-frame allocation.
> - Before every push run `npm run typecheck && npm test && npm run build && npm run size && npm run smoke`. smoke runs against dist/: rebuild before e2e, and never rebuild while a smoke run is going.
> - The app JS growth is reported on `check-size`'s `looks` line, under the 600 KB total. Never edit a size budget: ask the owner.
> - Context7 is not available: confirm library APIs (three.js r186) by web search or a browser run, and say which in the PR.
> - No session ids, model names or attribution lines in commits or the PR body.
> - Never commit `ios/App/App.xcodeproj/project.pbxproj`; leave `docs/v2/FABLE_PROMPT*.md` alone; run `npm run codebase` at the end.
> - Never merge; never push to `main`. Open the PR with `gh api -X POST repos/NCSTATEPACK16/MachZero/pulls -f title=... -f head=... -f base=... -F body=@file --jq .html_url`.
> - Report the PR link, sizes, the perf table, and what the owner checks (the look against `chosen.jpg`; the device gate on the iPhone and iPad). STOP for the owner.

### Beta feedback approved: the tutorial prompt, sound after an app switch, wall and low-energy sounds (SPEC §15, IMPLEMENTATION §BF)

- **What the testers reported:**
  - the first-race tutorial prompts cover the ship on iPhones;
  - the sound goes out after leaving the app and coming back;
  - hitting a wall makes no sound although it costs energy.

  The owner added a warning sound when energy goes red.
- **Approved on 2026-12-11:** the owner picked **scenario A** (the metal grind and the klaxon, `docs/v2/sounds/b/14-scenario-A-metal-klaxon.wav`) and every recommended default (§BF.6).
  - The prompt moves top-left under the position box, everywhere, and the DRAFT, WIND and EMP chips move under the lap box.
  - Audio gets one recovery path: a heartbeat on `currentTime`, then a gesture, then a rebuild, and a "Tap for sound" chip as the last resort. There is a new "Sound in silent mode" setting (off).
  - Walls get three impact tiers, the metal scrape loop, sparks and an energy-drain whine.
  - Energy gets a low (25%) and a critical (10%) klaxon, with a sting on entering red; the bar is fully red at 25%.
- **Evidence:** shots in `docs/v2/shots/b/`; the prototype sounds and `render.mjs` in `docs/v2/sounds/b/`.
- **Next:** build §BF (independent of the world looks; either can go first).

#### Paste this prompt to build the beta fixes

> Build IMPLEMENTATION §BF (SPEC §15), the beta feedback fixes, on branch `v2/bf-beta-feedback` from `main`, as one PR into `main`. The owner approved scenario A (the metal grind and the klaxon) and every default in §BF.6.
>
> Follow §BF.7's steps in order, tests first, one commit per step:
> - step 0 measures the wall contacts in the sims and sets the tier thresholds;
> - step 1 is the tutorial placement and the chips;
> - steps 2–3 are the audio recovery path, the rebuild and the `silentModeSound` setting;
> - steps 4–7 are the wall sounds;
> - step 8 is the health warning;
> - step 9 is docs and the PR.
>
> The reference sounds are `docs/v2/sounds/b/`, rendered by `render.mjs` there (`scrape('metal', …)`, `impact(…)`, `klaxon(…)`, `sting()`). Port them to the game's preset code (`src/audio/sfx/presets.ts`, `renderPreset`, `foldLoop`), not as asset files.
>
> - Every assertion as written, never loosened. The sims' results must not change. No change to any track, part, price, stat, damage number or save field except the new `settings.silentModeSound`. No per-frame allocation.
> - `check-size` needs a `BF` line for the +3 KB: ask the owner before editing any size budget.
> - Before every push run `npm run typecheck && npm test && npm run build && npm run size && npm run smoke` (smoke runs against dist/: rebuild before e2e, and never rebuild while a smoke run is going).
> - Context7 is not available: confirm Web Audio and WebKit behaviour by web search or a browser run, and say which in the PR.
> - No session ids, model names or attribution lines in commits or the PR body.
> - Never commit `ios/App/App.xcodeproj/project.pbxproj`; leave `docs/v2/FABLE_PROMPT*.md` alone; run `npm run codebase` at the end.
> - Never merge; never push to `main`.
> - Report the PR link, sizes, the measured sound margins, and the device checklist of §BF.2 for the owner (with the iOS build command). STOP for the owner.

## Rapier's WASM as its own file (2026-12-10, branch `v2/rapier-wasm`, PR into `main`)

- **What:** the app loads Rapier's physics as a real `.wasm` file instead of 3 MB of base64 inside the JS. It is 404 KB less to download (Rapier 1,605.7 → 1,201.9 KB gzip), and it compiles while it streams in. Most of the gain is on phones, on the first race of a launch.
- **No gameplay change:** the WASM is byte-identical to the one the tests and sims run (`rapierSplit.test.ts` holds it). The game's code and the tests are unchanged; `vite.config.ts` swaps the package for the app build only.
- **Rapier budget** is now the planned 1.2 MB, counting the JS and the `.wasm` together (IMPLEMENTATION §M0).
- **Waiting on the owner:**
  - a TestFlight build;
  - a race on each device: the first race of a launch starts as before, or quicker, and nothing changes in play.
- **Next:** the X4–X6 world looks once their `chosen.jpg` images arrive (the Gemini prompts are in `docs/v2/WORLD_CONCEPTS.md`); the §G and §S device gates.

## Scenery pass built: more dressing near the track on the five 2.0 worlds (2026-12-10, branch `v2/s-scenery`, PR into `main`)

- **What it is:** nine new low-poly props and more copies of a few existing ones, placed near the road:
  - **Neon Bay:** street lamps, billboards, palms;
  - **Sunset Mesa:** chevron boards on the outside of the tight bends, boulders, cacti;
  - **Cryo Station:** ice shard clusters, container yards, spires;
  - **Jade Ruins:** lanterns on pillars, statues;
  - **Orbital Ring:** floating beacons (in the loop too), cargo pods, modules, dishes.
- **Within 150 m of the road, per km:**
  - High: 21–36 on every world (was 3.3–12.4);
  - Low: 7.3–12.0 (was 1.0–5.0).
- **Cost:**
  - draw calls: +2 to +4 per world, 0 per ship;
  - triangles: at most +10.3k on High (Orbital Ring);
  - `props.glb`: +30.3 KB across the five worlds;
  - app JS: +3.7 KB gzip, over the designed 3 KB; the owner raised the S line to 4 KB (2026-12-10);
  - no shadows and no per-frame work.
- **Today's props are pinned and do not move.** Each world's old layout is hashed in `scenery.test.ts`.
- **The deviations** (spacing to keep the 26 m rule, board and lantern counts, poles on the chevrons, ground dressing 80 m under the road) are in IMPLEMENTATION §S "As built".
- **Waiting on the owner:**
  - **the look of each world:** shots in `docs/v2/shots/s/` (`<world>-{med,low}-{before,after}.jpg`), and a race on each world on a device;
  - **the device gate:** Jade Ruins and Neon Bay on both devices, 60 fps, with p95 no more than 0.5 ms above the build before (Settings → Graphics → PERFORMANCE PANEL).

  A miss has known levers: each world's counts and spacings are set in its theme's `nearDressing`.
- **Next:** mark §S ✅ once approved; the §G device gates and the X4–X6 world looks are independent of it.

## Scenery pass designed: more dressing near the track on the five 2.0 worlds (2026-12-09, approved with #63; built, see above)

- **The owner picked "more scenery, old worlds"** and asked for a design to approve before building. SPEC §14 says what and why; IMPLEMENTATION §S has the measurements, the per-world props, the budgets and the build plan.
- **The finding:** the worlds are thin within 150 m of the road, where scenery passes the camera fast (3.3 props per km on Neon Bay and 3.9 on Orbital Ring; about 12 on the others). Today's scatter samples the whole map, so few props land near the road.
- **The proposal:**
  - Nine new low-poly props: two each on Neon Bay, Sunset Mesa, Cryo Station and Orbital Ring, one on Jade Ruins.
  - More copies of a few existing props, placed along the road by two shared helpers.
  - At least 20 props per km within 150 m on High (7 on Low).
  - At most +4 draw calls per world (+2 on Jade Ruins), 0 per ship, no shadows, no per-frame work.
  - Today's props do not move.
- **Waiting on the owner:** approve §S, or change it, and settle the two questions at the end of §S (the defaults are in bold).
- **Next:** build §S in one session and one PR (branch `v2/s-scenery`), with the prompt below. The §G device gates and the X4–X6 world looks are independent of it.

### Paste this prompt once §S is approved: build the scenery pass

> Build IMPLEMENTATION §S (SPEC §14), the scenery pass on the five 2.0 worlds, on branch `v2/s-scenery` from `main`, as one PR into `main`. Follow §S's build steps in order: tests first, one commit per step, every assertion as written (never loosened). Today's props must not move: pin them in step 1 before any theme changes. Build the props with the PyPI `bpy` module as in §X7. Before every push run `npm run typecheck && npm test && npm run build && npm run size && npm run smoke` (smoke runs against dist/: rebuild before e2e, and never rebuild while a smoke run is going). No change to any track, hazard, part, price, stat or save field. No per-frame allocation. No session ids, model names or attribution lines in commits or the PR body. Never commit `ios/App/App.xcodeproj/project.pbxproj`; leave `docs/v2/FABLE_PROMPT*.md` alone; run `npm run codebase` at the end. Never merge; never push to `main`. Report the PR link, sizes, the perf table (draw calls, triangles, props per km by world and preset), and what the owner checks.

## G3 step 5 built: the Hangar Bay is the garage (2026-12-09, merged as #62)

- **`hangar` is on and gone:** the Hangar Bay, its staging and the accent lines ship to everyone. The old `Garage.tsx`, its CSS and the old plinth are deleted. An old `?features=hangar` link or `VITE_FEATURES=hangar,expansion` build still loads, since the name is ignored. The iOS command is back to `VITE_FEATURES=expansion npm run ios:sync`, or plain `npm run ios:sync`.
- **e2e:** `garage.spec` folded into `hangar.spec`; `touch.spec`'s garage half and `items.spec` run on the Hangar. Every old assertion is mapped (IMPLEMENTATION §G "G3 as built, step 5").
- **Sizes:** app JS 448.0 KB; the milestone's G line is +7.1 of 8 KB.
- **Waiting on the owner,** on the shipping build:
  - the garage and race device gates (garage fps against the old garage's p95, race fps with the lines);
  - the looks, if not yet read.

  A fail has a known lever: G2's floor, G3's masks in `shipAccents.ts`, or the iPhone preview's pixel ratio.
- **Next:** mark §G ✅ once the gates pass; then the X4–X6 world looks when their `chosen.jpg` arrive.

## G3 steps 1–4 built: the accent lines (2026-12-08, merged as #61)

- **Behind `hangar`**, like G1 and G2; with it off every ship is at level 0 and nothing changes.
- **What it is:** glowing pinlines on the chassis in the livery's glow colour, from the sum of the fitted tiers:
  - level 1: a chine down both sides;
  - level 2: a spine along the top;
  - level 3: two nose chevrons and a tail band.

  On every ship in races too, from its loadout. The garage shows the **shown** loadout's level, so a preview shows the next step. Legend rivals are at level 3, Rookies at 0.
- **Cost:** one shader term in the existing decal hook. The same program at every level; draw calls, triangles and programs identical with `hangar` off and on (8-ship Neon Bay audit, Legend rivals).
- **Tuned by the look check:** the spec's mask heights missed the real decks, so the masks also use which way the surface faces (IMPLEMENTATION §G "G3 as built").
- **New QA param:** `?tier=legend` (any AI tier) forces the rivals' tier, and `perf-desktop --tier legend --features hangar,expansion` races it.
- **Sizes:** app JS 449.8 KB; the G line is at +8.9 of 12 KB.
- **The merge trap:** #60 (G2) merged into `v2/g1-hangar-layout`, not `main`. G3's PR targets `main` and carries G2's eight commits too.
- **Waiting on the owner:**
  - the accent lines' look in the garage and in races, every chassis (shots in `docs/v2/shots/g3/`; on a device, race at Legend: Settings → CPU DIFFICULTY);
  - race fps on both devices: 8-ship Neon Bay, `hangar` off then on, same build; 60 fps and p95 ≤ baseline + 1 ms (Settings → Graphics → PERFORMANCE PANEL);
  - G1's and G2's looks and garage gates (below).
- **Next, after the approvals:** G3 step 5 (IMPLEMENTATION §G "G3"):
  - `hangar` on;
  - the flag and the old garage removed;
  - `garage.spec`, the garage half of `touch.spec` and `items.spec` ported with every assertion kept;
  - the G line's limit at 8 KB;
  - `npm run codebase`, §G ✅.

## G2 built: the garage extras (2026-12-07, branch `v2/g2-hangar-extras`, PR stacked on G1)

- **Behind `hangar`**, like G1; with it off nothing changes.
- **What it is:**
  - the engine and boost run-up while ENGINE or BOOSTER is picked;
  - the fit moment after FIT or a confirmed BUY (the part slides onto its socket, its glow flashes, the camera pushes);
  - hangar staging: a glossy floor, a strip-lit back wall, a soft cone, and the ring breathing;
  - a prewarm at the main menu, so the garage opens without compiling.
- **Counts on desktop over G1:** draw calls +2, triangles +0.5k, programs +2, all compiled at the menu. SwiftShader's fps drops by about a third, mostly the floor's fill. The floor is the lever if a device misses the gate (IMPLEMENTATION §G "G2 as built").
- **Sizes:** app JS 449.0 KB; the G line is at +8.1 of 12 KB.
- **Waiting on the owner:**
  - the look of the staging, the run-up and the fit moment (shots in `docs/v2/shots/g2/`);
  - garage fps: ENGINE 20 s, then BOOSTER 20 s; 60 fps, with p95 ≤ the old-garage baseline + 1 ms.
- **Merged** (#60) into G1's branch, not `main`; it reaches `main` with G3's PR.
- **Next:** G3, now steps 1–4 built (above).

## G1 built: the Hangar Bay screen (2026-12-07, branch `v2/g1-hangar-layout`, PR into `main`)

- **Behind the `hangar` flag** (off): `?features=hangar,expansion` on the web, `VITE_FEATURES=hangar,expansion npm run ios:sync` for a device build. With the flag off nothing changes: the old garage's e2e and every race spec pass untouched.
- **Branched from the unmerged spec branch** `claude/zen-knuth-uw6y2i` (the PR says so); merging G1 brings the spec in too.
- **What it is:** the ship as the hero with a callout chip per slot and leader lines that track the parts; picking a chip or a card poses the ship on that part and pulses it cyan (A), magenta (B) or white; the performance panel with deltas; the upgrade path with preview-then-fit (FIT at once, BUY & FIT through today's confirm dialog); Ⓑ / Escape steps dialog → preview → garage; ‹ SHIP › and LT / RT switch ships; UPGRADES · PAINT · ITEMS; wide, compact (iPhone landscape, HUD XL) and narrow layouts; the perf panel's "last garage" readout.
- **Desktop counts:** draw calls, triangles and programs +0 against the old garage (IMPLEMENTATION §G "G1 as built" has the table, the tuned poses, the sizes and every deviation).
- **Waiting on the owner:** the look on the iPhone and the iPad (shots in `docs/v2/shots/g1/`); garage use by pad only and by touch only; garage fps (Settings → Graphics → PERFORMANCE PANEL; open the garage, 20 s, leave, screenshot "last garage"; first with `hangar` off as the baseline, then on with ENGINE picked; 60 fps and p95 ≤ baseline + 1 ms); the callout lines move on the iPhone (the WebKit `baseVal` check).
- **Next:** G2, now built (above).

## Next: build the Hangar Bay garage, G1 then G2 (specified 2026-12-07)

- **The spec is written** (docs only, branch `claude/zen-knuth-uw6y2i`). SPEC §13 has the what and why. IMPLEMENTATION §G has the how: the facts checked in the code, 18 settled decisions, the layout table, the file table, three PRs with their build steps (tests first), the budgets, done-when lists, the owner's gates and the risks. The handoff `docs/v2/GARAGE_A_HANDOFF.md` and the prototype `docs/v2/garage-a/HangarBay.dc.html` are the background.
- **The owner's answers (2026-12-07, one round):**
  1. **Pose on select:** idle, the ship spins; picking a slot glides it to that part's pose, and the callout lines track it.
  2. **Variant colour in the garage only:** the selected part pulses cyan (A) or magenta (B). Races keep the livery glow.
  3. **All four extras:** hangar staging, the engine and boost run-up, the fit moment, and accent lines on the chassis by part tier. The accent lines show in races too, on every ship.
  4. **UPGRADES · PAINT · ITEMS tabs** on the bottom panel; the ships switch from the header (‹ COMET ›, and LT / RT on the pad).
- **Decided without asking** (the handoff's defaults and the facts):
  - A new flag `hangar` (off until the owner approves).
  - Nothing from prototypes B and C.
  - Preview on select (click, tap or Ⓐ), not on hover.
  - BUY & FIT keeps today's confirm dialog.
  - The five existing stat bars with signed deltas.
  - Callouts as DOM chips with SVG lines updated once per frame without allocation.
- **The PRs:**
  - **G1:** the screen, behind `hangar`.
  - **G2:** the extras in the garage, stacked on G1.
  - **G3:** the accent lines; then `hangar` on and the old garage removed after the owner's approvals.
  - The next session builds **G1 and G2**; G3 follows in the session after.
- **Measured today:** app JS 440.9 KB gzip (G may add 12 KB while both garages ship, 8 KB after); the X3 garage frame was 46 draw calls and 14k triangles on desktop High.
- **Not posted on #57 (M6d), still welcome:** the device gate, the listening approval of the sound set, and the pre-M6 baseline p95. Ask; don't block on them.

### Paste this prompt: build G1 and G2 (the Hangar Bay garage)

```
You are the Principal Engineer building MachZero, a Three.js + Rapier + Vite anti-gravity racer. It is live at
https://machzero.netlify.app (MachZero 2.0) and on TestFlight as an iOS app (Capacitor 8, version 1.1.0). The owner
tests on an iPhone 18 Pro Max and an iPad Air 11" with an 8BitDo SN30 Pro pad in X-input mode, and by touch. Players
are ages 7 to 70. Repo: NCSTATEPACK16/MachZero. On the owner's Mac it is /Users/johnbradner/Documents/ClaudeWork/MachZero;
in a cloud container it is the checkout you are in.

GATE: the spec branch claude/zen-knuth-uw6y2i must be merged into main (or, if it is not yet, branch from it and
say so in the PR). Read any comments the owner left on it first.

THIS SESSION: build G1 and G2 of IMPLEMENTATION §G, the Hangar Bay garage, as two stacked PRs into main:
  - G1 on branch v2/g1-hangar-layout (from main): the screen behind the new `hangar` flag;
  - G2 on branch v2/g2-hangar-extras (from G1): hangar staging, the run-up, the fit moment.
Push G1 and open its PR before starting G2, so a stop loses little. G3 (the accent lines, then the flag on) is a
later session. Never merge; never push to main.

READ FIRST, in this order, before writing any code:
  1. docs/v2/NEXT_SESSION.md: "Next: build the Hangar Bay garage" and the environment table.
  2. docs/v2/SPEC.md §13 (what and why; every decision is settled), then §5.2, §10.5 and §11.5.
  3. docs/v2/IMPLEMENTATION.md §0, then §G closely: the facts, decisions 1–18, the layout table, the files, the
     rules, G1 and G2 step by step. Then §V (V.2, the V1/V2/V3 as-built notes) and §X3 for the parts and sockets.
  4. docs/v2/garage-a/HangarBay.dc.html (the chosen prototype: markup and logic) and the shots in docs/v2/shots/x3/
     and docs/v2/shots/p/ (today's garage).
  5. The code: src/ui/screens/Garage.tsx, src/ui/garageModel.ts, src/ui/nav.ts, src/ui/ui.css (the garage block),
     src/graphics/ShipPreview.ts, GraphicsSystem's preview methods and render(), src/graphics/ShipAssembly.ts,
     src/graphics/ShipModel.ts (updateVisuals), src/app/App.ts (the garage branch, afterFrame), src/core/features.ts,
     src/graphics/PerfOverlay.ts, src/core/FrameStats.ts, scripts/perf-desktop.mjs, scripts/check-size.mjs,
     e2e/garage.spec.ts, e2e/touch.spec.ts, e2e/items.spec.ts, e2e/controller.spec.ts (the pad mock).

RULES:
- Tests first, one commit per build step; never loosen an assertion. With `hangar` off, nothing may change: the
  old garage's e2e and every race spec pass untouched at every commit.
- No change to a part, price, stat, save field or asset. Any sim, economy or save diff is a bug.
- Budgets (§G rules): app JS within the new G line of check-size (+12 KB gzip while both garages ship); public/game
  does not grow; garage draw calls +0 in G1 and ≤ +3 in G2; programs +0 in G1, ≤ +3 in G2 and compiled before the
  garage opens; no per-frame allocation in the preview path; 956×440, 1180×820 and 1280×800 with no sideways page
  scroll and every target ≥ 44 points.
- Before every push: npm run typecheck && npm test && npm run build && npm run size && npm run smoke. smoke runs
  against dist/: rebuild before e2e, and never rebuild while a smoke run is going.
- Confirm library APIs with Context7 before relying on them (three.js r186 materials and compileAsync, SVG baseVal
  writes on WebKit, Preact refs and layout effects, Playwright touch and gamepad emulation); if Context7 is not
  available, use a web search or a run in the browser, and say which in the PR.
- Nobody can look at the iPhone or iPad from a cloud session: take the shots at the three sizes in Playwright, put
  them in docs/v2/shots/g1/ and g2/, and let the owner's eyes decide. Tune the slot poses by screenshot on all six
  chassis and record the final table.
- No session ids, model names or attribution lines in commits or PR bodies. Never commit
  ios/App/App.xcodeproj/project.pbxproj. Leave docs/v2/FABLE_PROMPT*.md alone. npm run codebase at the end.

HAND-OFF (each PR): the preview URL with ?features=hangar,expansion (and ?features=hangar alone); the iOS command
VITE_FEATURES=hangar,expansion npm run ios:sync, then Xcode Any iOS Device → Archive → Distribute; and the owner's
checklist from §G's done-when: the look on both devices, garage use by pad only and by touch only, and the garage
fps readings (Settings → Graphics → PERFORMANCE PANEL; open the garage, 20 s, leave, screenshot "last garage";
first with hangar off as the baseline, then on; p95 ≤ baseline + 1 ms, 60 fps). Then update IMPLEMENTATION §G's
as-built notes and this file, and report the PR links, the sizes, the desktop perf table and what the owner checks.
```

## M6d built (2026-11-29, PR #57; merged 2026-12-01)

- **Status.** [NCSTATEPACK16/MachZero#57](https://github.com/NCSTATEPACK16/MachZero/pull/57), branch `v2/m6d-mix-release`, base `main`. Not merged. Waiting on the owner's **device gate** (both devices, `VITE_FEATURES=expansion`):
  - **the baseline** (still not measured): p95 on pre-M6 `main`, 8 ships, Jade Ruins and Orbital Ring, both devices; then the same on this build (p95 ≤ baseline + 1 ms, 60 fps at the device's preset);
  - the ringer switch, AirPods, background and resume; a race by pad only and one by touch only;
  - **the listening approval of the sound set as a whole**, the music included (#56's checklist was left blank): a race in each class (the engine voices), each world's ambience, the crowd, the echo (Cryo Station's pipe, Abyss Line's Spine), the mix on the speakers and on AirPods. A change is a follow-up commit on the PR before the merge; levels are all in `src/audio/mixLevels.ts`.
- **What it built:** IMPLEMENTATION §M6d "As built" is the record: the files, every deviation (the output trim, the rival and engine levels by measurement, the ambience at 22.05 kHz and its 2 MB out of the music cache, the three-part seamless loop, the echo returning to the master, the meter's approximation), the node budget and the audio line under load (fixed: v1's sounds rendered once and played as one voice each, unchanged param targets not resent, the slow voices at 20 Hz, a node cap on the one-shots, one hit sound per pair per 0.15 s).
- **The mix measured −17.9 LUFS** over an autopilot race on Neon Bay at the default sliders (`MEASURE_LOUDNESS=1 npx playwright test e2e/audio.mix.spec.ts -g measures`; effects alone −18.8, music alone −24.7). It was −13.2 before the output trim.
- **Nobody listened in the session.** Listening files: `npm run songs:export` now writes the ambience and the crowd too (`SONG=ambience`), into `.song-exports/` (git-ignored; M4A with ffmpeg). The engine voices and the mix are heard in a race.
- **Size:** M6 is at **+41.4 KB of 45** (M6d +6.2 KB); 3.6 KB left under the M6 line, 159 KB under the 600 KB app budget.
- **After the merge:** M6 is done. Mark §M6 ✅ DONE in IMPLEMENTATION.md and this file's header. What comes next is the 2.1 world looks (X4–X6), when their images arrive (`assets/reference/worlds/<id>/chosen.jpg`); the prompt at the bottom of this file.

## M6c built (2026-11-29, PR #56; merged 2026-11-29)

- **Status.** [NCSTATEPACK16/MachZero#56](https://github.com/NCSTATEPACK16/MachZero/pull/56), branch `v2/m6c-songs`, base `main`. Not merged. Waiting on:
  - **the listening approval**: the PR's checklist, one line per song (its sound, its melody, its lift) and per stinger, APPROVE or REWORK. The M6b songs' style checklist was never filled in, so the menu theme, Neon Bay (now with its snare on 2 and 4) and Orbital Ring are on it too;
  - the device check: the six new songs' render times in SOUND TEST on both devices (≤ 3 s), the results flow on a device (a Tour win, a cup through to the standings, a trial medal, the season's end), no crackle;
  - **the baseline** (still not measured): p95 on pre-M6 `main`, 8 ships, Jade Ruins and Orbital Ring, both devices. M6d's device gate needs it.
- **What it built:** IMPLEMENTATION §M6c "As built" is the record: the stinger queue and the results flow, every deviation (stingers may end mid-bar; Cryo's arpeggio in 16ths; Tempest's kick and hats; Jade's lift off the downbeats), the instruments levelled by measurement, each song's numbers.
- **Nobody listened in the session.** The first-recipe instruments and every mix were set by measurement against M6b's (per-track loudness, bands, peaks; `npm run songs:measure`). The owner's ear decides: a rejected song is reworked on the M6c PR; a rejected instrument is reworked in `dsp/instruments.ts` for every song that uses it.
- **Listening files:** `npm run songs:export` (`SONG=<id>[,<id>]` for some) renders each song (intro + two passes, the lift in the second; a lift A/B) and each stinger to `.song-exports/` (git-ignored; M4A with ffmpeg). Never commit audio.
- **Size:** M6 is at +35.2 KB of 45; **9.8 KB left for M6d.** M6d adds code, not songs: the engine and rival voices, the ambience recipes (which render in the Worker), the crowd, the echo, the meter. Keep the ambience recipes compact.
- **iOS renders in the background** (the owner read SOUND TEST on the iPhone): the Worker loads under `capacitor://`, so the sliced main-thread path is a fallback only.

### The M6d prompt (used on 2026-11-29; M6d is built, see "M6d built" above)

```
You are the Principal Engineer building MachZero, a Three.js + Rapier + Vite anti-gravity racer. It is live at
https://machzero.netlify.app (MachZero 2.0) and on TestFlight as an iOS app (Capacitor 8, version 1.1.0). The owner
tests on an iPhone 18 Pro Max and an iPad Air 11" with an 8BitDo SN30 Pro pad in X-input mode, and by touch. Players
are ages 7 to 70. Repo: NCSTATEPACK16/MachZero. On the owner's Mac it is /Users/johnbradner/Documents/ClaudeWork/MachZero;
in a cloud container it is the checkout you are in.

GATE: start only once the M6c PR (#56) is merged. Read its comments first: every APPROVE / REWORK line of the
listening checklist, the device numbers (render times, crackle), and the baseline p95 on pre-M6 main if the owner
measured it. If a line says REWORK and it was not done on the M6c PR, do it first, on its own commit, and re-export
that song for the owner. If the baseline is still missing, ask for it in the PR (M6d's device gate needs it); do not
wait for it to start building.

THIS SESSION: build M6d: the engine voice per class, the two rival engine voices, the ambience of each world, the
crowd, the echo in the pipes and on the Spine, the mix pass (one table of levels), the loudness meter on the perf
overlay; then `music` on in its own commit, then the flag and v1's graph removed in another. One PR on branch
v2/m6d-mix-release, based on main.

READ FIRST, in this order, before writing any code:
  1. docs/v2/NEXT_SESSION.md: "M6c built", "M6b built", the environment table.
  2. docs/v2/SPEC.md §8 (and §8.7, the list M6d must make hold). Every decision is settled; ask only about what the
     docs leave open.
  3. docs/v2/IMPLEMENTATION.md §0, then §M6: decisions A–K (F, G and K above all), §M6.1 (the graph: the echo send,
     the ambience bus and its speed fade, the mono node), §M6.2, §M6.5 (budgets: nodes ≤ 150, the audio line, the
     offline proxy), §M6.6, then "M6a", "M6b" and "M6c" with their "As built" notes, then "M6d" closely.
  4. The code: src/audio/ (AudioEngine.ts: the buses and the node count; RaceSounds.ts: the v1 engine voice, the
     queue, the telegraph voices; SfxBank.ts; soundTable.ts; MusicPlayer.ts; AudioSystem.ts), src/audio/dsp/ (the
     synthesiser the ambience uses), src/audio/render/ (the Worker's protocol: an 'ambience' kind is planned), the
     v1 golden test (src/audio/__tests__/v1Golden.test.ts and v1-golden.json), src/core/features.ts, src/game/
     (track.pipes, track.spines, RaceSession), src/graphics/PerfOverlay.ts (the audio line), e2e/audio.spec.ts and
     e2e/audio.perf.spec.ts.

LESSONS FROM M6a, M6b AND M6c (they cost time; do not repeat them):
- The v1 golden test must pass at every commit until the commit that removes v1's graph; then delete it with the
  flag, never re-record it. With `music` off nothing may change before that commit.
- `npm run smoke` runs against dist/: rebuild before e2e, and never rebuild while a smoke run is going.
- Never read AudioParam.value; keep your own record of the ramps you schedule (MusicPlayer's Level class).
- Audio never builds or schedules a node inside the physics step (decision F); RaceSounds handlers only queue.
- Measure, do not guess: render each ambience and the crowd in Node and read its loudness, bands and seam (the song
  tests' seamless check is the model); M6c's per-track solo renders found mixes that looked right and were not.
- Nobody can listen in a cloud session. Say so in the PR, export what you made (extend songs:export to the ambience
  and the crowd), and let the owner's ear decide.
- A request through RenderClient with the same purpose replaces one still queued: give ambience its own purpose.
- The debug hook's bufferBytes counts the bank and the music cache; the music cache is 97 MB so the presets fit in
  100 MB. Ambience and crowd loops (mono, ≤ 12 s each) must fit too: budget them before you add them.
- Use `--silent=false` to see console output from vitest.

BUILD (IMPLEMENTATION §M6d's steps in order, tests first; commit after each step; push regularly):
  1. Engine voice tests against the fake (each class's frequencies and layers at a set speed; Balanced's log equals
     v1's exactly), then the code.
  2. Rival voice tests (the two nearest within 60 m; never a ghost; the hand-over fades; pan and Doppler), then the
     code.
  3. Ambience tests (each world's loop renders non-silent, ≤ 12 s, seamless; speedFade at 0, 27.8 m/s and top speed
     gives 0, 0 and −12 dB), then the recipes, rendered in the Worker.
  4. Crowd and echo tests (distance gains; the echo send inside a pipe stretch of a fake track), then the code.
  5. The mix pass: every level in audio/mixLevels.ts (one table); the loudness meter with ?perf=1; read −18 ± 2 LUFS
     over an autopilot race on Neon Bay at the default sliders and say what you measured.
  6. `music` on (its own commit), then the flag and v1's graph removed (another commit): FEATURE_NAMES becomes
     `expansion`, an old link with `music` still loads, the golden test is deleted, SOUND TEST and MONO lose their
     flag checks. Then npm run codebase; README and TDD §8 audio notes.
  7. e2e: an 8-ship autopilot race on Jade Ruins and on Orbital Ring with every sound: nodes ≤ 150, the audio line's
     p95 ≤ 1 ms on CI, no console errors; the offline proxy with the engines, rivals, ambience and crowd.

RULES (agreed with the owner; follow exactly):
- You implement everything yourself, in order. Sub-agents only for read-only lookups.
- Never merge a PR, push to main, enable auto-merge, or upload to App Store Connect.
- Audio never builds or schedules a node inside the physics step; the game loop never awaits audio; no console.error
  from audio code (one console.warn per failure).
- Before every push: npm run typecheck && npm test && npm run build && npm run size && npm run smoke.
  On the shared Mac use npm test -- --maxWorkers=3 and npm run smoke -- --workers=1.
- Never loosen an assertion to go green. Find the root cause and say what it was.
- Confirm current APIs with Context7 before relying on them (WaveShaperNode, StereoPannerNode, AnalyserNode); if it is
  missing, use web search and say so in the PR.
- Never commit ios/App/App.xcodeproj/project.pbxproj. Leave docs/v2/FABLE_PROMPT*.md alone.
- No session IDs, model names or attribution lines in commits or PR bodies. Run npm run codebase at the end.

THE PR (title "M6d: engine voices, rivals, ambience, the mix; music on"): what shipped; §M6d's "done when" ticked or
explained; test counts; npm run size against main and the M6 total against its 45 KB line; nodes and the audio line
from the e2e; the offline proxy's ratio; the loudness measured over a race; any deviation with its reason; the API
facts checked. Then the owner's device gate (both devices, VITE_FEATURES=expansion): fps against the baseline on Jade
Ruins and Orbital Ring (p95 ≤ baseline + 1 ms), the ringer switch, AirPods, background and resume, a race by pad only
and one by touch only, and the listening approval of the sound set as a whole (a race in each class, each world's
ambience, the crowd, the echo, the mix on the speakers and on AirPods). End with:
- the preview: https://deploy-preview-<PR#>--machzero.netlify.app/?features=expansion
- SOUND TEST: ?jukebox=1
- the iOS command:
  git fetch && git checkout v2/m6d-mix-release && npm ci && VITE_FEATURES=expansion npm run ios:sync && npm run ios:open

AT THE END OF THE SESSION: report the PR link and preview URL, what the device gate needs, every deviation, and the
size left; update IMPLEMENTATION.md (M6d built, "As built"; M6 done once merged) and NEXT_SESSION.md with what comes
next (the X4–X6 world looks when their images arrive).
```

## M6b built (2026-11-24, PR #55; merged 2026-11-25)

- **Status.** [NCSTATEPACK16/MachZero#55](https://github.com/NCSTATEPACK16/MachZero/pull/55), branch `v2/m6b-music-engine`, base `main`. **Merged 2026-11-25** with the style checklist blank; the owner then chose a snare on 2 and 4 for Neon Bay, and M6c's checklist carries the rest. It was waiting on:
  - **the style approval** (the checklist in the PR: for `menu`, `neon-bay` and `orbital-ring`, the instruments' sound, the mix, the melody, the lift; APPROVE or REWORK each). **It blocks M6c.** A rejected song is reworked on the M6b PR; a rejected style (instruments or mix) is reworked before M6c, in every instrument the M6c songs will share;
  - the device check: each song's render time in SOUND TEST (≤ 3 s), p95 in an 8-ship race on Neon Bay and Orbital Ring against the baseline (≤ +1 ms), no crackle, every scene change of decision E, and whether SOUND TEST says the songs rendered in the background or on the main thread;
  - **the baseline** (still not measured): p95 on pre-M6 `main`, 8 ships, Jade Ruins and Orbital Ring, both devices.
- **What it built:** IMPLEMENTATION §M6b "As built" is the record, with every deviation (the tail until silent, the intro running on into the loop's first pass, 4-point BLEP, libebur128 K-weighting, the director polled per frame, the instruments still on first recipes).
- **The owner's size calls:** SOUND TEST is lazy and on-demand chunks do not count; then **the M6 line is 45 KB** (it was 25). M6 is at +28.3 KB; **16.7 KB left** for M6c (+11 KB line) and M6d. A song costs 1.2–1.4 KB gzip; write songs compactly with `songs/build.ts` and reuse patterns.
- **Listening files:** `npm run songs:export` renders each song (intro + two loop passes, the lift in the second) and a lift A/B to `.song-exports/` (git-ignored; M4A with ffmpeg). Never commit audio.
- **iOS Worker risk, again:** a WebKit list comment says Workers cannot load from a custom URL scheme (`capacitor://`). The songs then render on the main thread in ~6 ms slices (tested). If the device check confirms "main thread" and the render times are long there, M6c may need to render songs ahead (prefetch earlier) rather than change the engine.

### The M6c prompt (used on 2026-11-29; M6c is built, see "M6c built" above)

```
You are the Principal Engineer building MachZero, a Three.js + Rapier + Vite anti-gravity racer. It is live at
https://machzero.netlify.app (MachZero 2.0) and on TestFlight as an iOS app (Capacitor 8, version 1.1.0). The owner
tests on an iPhone 18 Pro Max and an iPad Air 11" with an 8BitDo SN30 Pro pad in X-input mode, and by touch. Players
are ages 7 to 70. Repo: NCSTATEPACK16/MachZero. On the owner's Mac it is /Users/johnbradner/Documents/ClaudeWork/MachZero;
in a cloud container it is the checkout you are in.

GATE: start only after the owner approved the style on the M6b PR (#55). Read the PR's comments first: every
APPROVE / REWORK line of the style checklist, the device-check numbers (render times, p95 against the baseline,
"background" or "main thread"), and the baseline p95 on pre-M6 main. If the style is not approved, stop and ask the
owner (one AskUserQuestion round). If a style rework was asked for (instruments or mix), do it first, on its own
commit, and re-export the three M6b songs for the owner.

THIS SESSION: build M6c: the other six world songs (sunset-mesa, cryo-station, jade-ruins, tempest-spire,
cinder-forge, abyss-line), the results theme, the ten stingers, pickStinger, the stinger queue and its duck, and the
results flow. One PR on branch v2/m6c-songs, based on main if #55 is merged, else stacked on v2/m6b-music-engine
(say so in the PR).

READ FIRST, in this order, before writing any code:
  1. docs/v2/NEXT_SESSION.md: "M6b built", the M6 build order, the environment table.
  2. docs/v2/SPEC.md §8. Every decision is settled; ask only about what the docs leave open.
  3. docs/v2/IMPLEMENTATION.md §0, then §M6: decisions A–K, §M6.2's stinger queue, §M6.3 (the song table, the motif,
     the stingers, pickStinger, "good enough"), §M6.4, §M6.5 (the M6 line is now 45 KB), then "M6b" with its
     "As built" notes (closely: every deviation, the instruments still on first recipes), then "M6c". Skim M6d.
  4. The code: src/audio/songs/ (format, validate, catalog, index, build, and the three songs as the model),
     src/audio/dsp/ (instruments.ts above all), MusicDirector.ts (`stinger` input, results flow), MusicPlayer.ts
     (`holdDuck('stinger', s)`), MenuSounds.ts (results:* events), AudioSystem.ts, src/game/modes/raceResult.ts
     (resultsOpenOf), src/ui/screens/SoundTest.tsx (the STINGERS placeholders), e2e/audio.spec.ts.

LESSONS FROM M6a AND M6b (they cost time; do not repeat them):
- The v1 golden test must pass at every commit; never re-record it. With `music` off nothing may change.
- `npm run smoke` runs against dist/: rebuild before e2e, and never rebuild while a smoke run is going.
- Never read AudioParam.value; the player keeps its own record of the ramps it scheduled.
- Songs live only in the Worker chunk; the page carries the catalogue. Set `ready: true` in catalog.ts only when the
  song is in the registry (a test holds them equal).
- Measure, do not guess: after composing, check each song's band energies, loudness per section, true peak (the
  lift over the loop sets it), and render time. M6b's first mix was far too bass-heavy until measured.
- A first-recipe instrument has never been heard in a song: tune each one you use before writing parts for it, and
  list which you tuned in the As-built notes.
- Every song must be seamless (the song test) and its intro hands over to the loop at `loopOffset` (render.ts);
  stingers have no loop and at most 2 s of tail.
- Use `--silent=false` to see console output from vitest.

BUILD (IMPLEMENTATION §M6c's steps in order, tests first; commit after each step; push regularly):
  1. pickStinger tests (every case of §M6.3) and stinger-queue tests, then the code.
  2. The six world songs and `results` to §M6.3's rows and "good enough", in the approved style, each passing the
     song tests; tune the first-recipe instruments they use; then export them (npm run songs:export) and send them
     to the owner with SendUserFile (or say where they are). One commit per song.
  3. The ten stingers: the motif in C major (C5 G5 A5 G5 C6), lengths ± 0.25 s, `finish` warm and never sad, medals
     climbing C5/E5/G5, `champion` with its lift to D major. Export them too.
  4. The results flow: results:open plays the stinger (ducking the song −10 dB), the queue (at most two, 0.2 s
     apart, champion first), then the results theme fades in; the cup standings keep it.
  5. SOUND TEST: the stingers playable; all ten songs listed (the 2.1 worlds' songs regardless of `expansion`).
  6. e2e: an autopilot World Tour race to the results plays a stinger, then `results`; SOUND TEST plays all ten songs
     and ten stingers with bufferBytes ≤ 100 MB; no console errors.

RULES (agreed with the owner; follow exactly):
- You implement everything yourself, in order. Sub-agents only for read-only lookups.
- Never merge a PR, push to main, enable auto-merge, or upload to App Store Connect.
- Everything new stays behind `music`. Audio never builds or schedules a node inside the physics step; the game loop
  never awaits audio; no console.error from audio code (one console.warn per failure).
- Before every push: npm run typecheck && npm test && npm run build && npm run size && npm run smoke.
  On the shared Mac use npm test -- --maxWorkers=3 and npm run smoke -- --workers=1.
- Never loosen an assertion to go green. Find the root cause and say what it was.
- Confirm current APIs with Context7 before relying on them; if it is missing, use web search and say so in the PR.
- Never commit ios/App/App.xcodeproj/project.pbxproj. Leave docs/v2/FABLE_PROMPT*.md alone.
- No session IDs, model names or attribution lines in commits or PR bodies. Run npm run codebase at the end.

THE PR (title "M6c: the other six songs, the results theme and the stingers"): what shipped; §M6c's "done when"
ticked or explained; test counts; npm run size against main and what is left of the 45 KB M6 line; render time, MB,
loudness and true peak per song and stinger; any deviation with its reason; the API facts checked. Then the owner's
listening checklist: one line per song (its sound, its melody, its lift) and per stinger, each APPROVE or REWORK, and
the render times of the six new songs on both devices from SOUND TEST (≤ 3 s). End with:
- the preview: https://deploy-preview-<PR#>--machzero.netlify.app/?features=music,expansion
- SOUND TEST: ?features=music,expansion&jukebox=1
- the iOS command:
  git fetch && git checkout v2/m6c-songs && npm ci && VITE_FEATURES=music,expansion npm run ios:sync && npm run ios:open

AT THE END OF THE SESSION: report the PR link and preview URL, what the listening approval needs, every deviation,
and the size left; update IMPLEMENTATION.md (M6c built, "As built") and NEXT_SESSION.md with an M6d prompt written
to the same standard.
```

## M6a built (2026-11-24, PR #54)

- **Status.** PR #54 is [NCSTATEPACK16/MachZero#54](https://github.com/NCSTATEPACK16/MachZero/pull/54), branch `v2/m6a-audio-graph`, base `main`.
  - **Merged (2026-11-24).** Its device check (the baseline, the listening checklist) carries over to M6b's.
  - It is waiting on the owner's device check: the baseline fps on today's `main` (four numbers), listening to the 30 new effects, the ringer switch, AirPods, background and resume, menus by pad and touch, and whether SOUND TEST on iOS says the effects rendered in the "background" or on the "main thread".
- **What it built.** IMPLEMENTATION §M6a "As built" is the record: `src/audio/` (the `AudioSystem` facade, `AudioEngine`, `SfxBank`, `RaceSounds`, `MenuSounds`, the render Worker and `RenderClient`), the pure parts, SOUND TEST, MONO and the EMP warning fix.
  - The v1 golden test (`src/audio/__tests__/v1-golden.json`) must keep passing in every M6 PR until M6d removes the v1 graph.
- **Owner decision on size (settled in M6b: trim, then the M6 line raised to 45 KB):** App JS +14.8 KB gzip against the "+8 KB" line for M6a (main chunk +9.0, Worker 3.0, lazy fallback 2.9). That leaves 10.2 KB of the 25 KB M6 budget for M6b–M6d. The PR asks whether to raise the line or trim (a lazy SOUND TEST screen; not counting the fallback chunk, which only loads on failure). **Ask before M6b grows the bundle.**
- **iOS Worker risk.** WKWebView may refuse module Workers under `capacitor://` (a WebKit report says so for service workers). The main-thread fallback covers effects. M6b's song renders are heavier, so if the device check says "main thread", M6b must slice song renders on the main thread too (render a song in chunks per idle slice) before relying on them.
- **Moved to M6b:** the perf overlay's `audio` line (§M6.5).

### The M6b prompt

Used on 2026-11-24; M6b is built (see "M6b built" above).


## M6 (audio) designed (2026-11-24)

- **The design is agreed with the owner:** 35 decisions in two rounds and a summary. Read SPEC §8 (what and why; changes from the original §8 are marked) and IMPLEMENTATION §M6 (the facts and experiments, the milestone decisions, the audio graph, the event-to-sound table, the song table and format, budgets, warning twins, and M6a–M6d with build steps, "done when" and device gates). It is written to be built with no further questions.
- **The docs PR** is "M6 design docs (audio)" on `claude/zen-knuth-uw6y2i` (base `main`). The owner merges it.
- **The decisions in one line each:** the music is rendered by a pure-TypeScript synthesiser in a Web Worker into looping buffers (not live nodes, not AudioWorklet); four buses (music, sfx, ui, ambience) with a limiter at −3 dBFS and three sliders plus MONO; ducking under the countdown, stingers and warnings; the music plays on, muffled, in the pause menu; 8 world songs, a menu theme with the MachZero motif, a results theme and 10 stingers (the off-podium one warm, never sad); a final-lap lift layer; v1's sounds unchanged, new sounds as jsfxr-style presets; no CC0 samples; StereoPanner for rivals, two rival engine voices; an engine voice per class; ambience per world, the crowd, an echo in the pipe and on the Spine; the ringer switch respected (`audioSession` ambient); the race pauses when the app or tab is hidden; SOUND TEST stays in the game.
- **Experiments** (headless Chromium on a cloud Xeon; no device was available): live native-node music 6.8–9% of a core and 0.9–1.4 ms of main thread per busy step; pure-JS synthesis 1% for 16 voices; a looping buffer 0.12%; 20 jsfxr presets 215–257 ms; PannerNode 4× the cost of StereoPanner. IMPLEMENTATION §M6 "Facts" has the table.
- **Not verified in the design session** (Context7 was not available; web search instead): the iOS facts about `navigator.audioSession`, AudioWorklet and module Workers in WKWebView. M6a re-checks them with Context7 first.
- **Build order, one stacked PR each:**

  | # | PR | Branch | Flag | Needs from the owner |
  |---|---|---|---|---|
  | 1 | M6a: the audio graph and mixer, the move to `src/audio/`, the SFX bank, the event-to-sound table, menu, shop, results and hazard sounds, SOUND TEST (effects) | `v2/m6a-audio-graph` | behind `music` | The baseline fps (on today's `main`), the new effects by ear, ringer switch, AirPods, background and resume |
  | 2 | M6b: the synthesiser, the render Worker, the music player and director, the menu theme, Neon Bay, Orbital Ring | `v2/m6b-music-engine` | behind `music` | **The style approval** (blocks M6c); render times and fps |
  | 3 | M6c: the other six world songs, the results theme, the stingers | `v2/m6c-songs` | behind `music` | Each song and stinger by ear |
  | 4 | M6d: engine voices, rival engines, ambience, the crowd, the echo, the mix pass; `music` on, then the flag removed | `v2/m6d-mix-release` | `music` on; removed | The full device gate; the sound set as a whole; the merge |

- **Found while designing:** the HUD's "⚠ EMP INCOMING" hides when the player carries no items, so the EMP alarm was then the only cue. M6a fixes it (not behind the flag).
- **Correction to round 1:** loops are 60–80 s (24–40 bars by tempo), not "48–64 bars"; the seconds were what the memory budget assumed.

### Paste this prompt: M6a

```
You are the Principal Engineer building MachZero, a Three.js + Rapier + Vite anti-gravity racer in
/Users/johnbradner/Documents/ClaudeWork/MachZero. It is live at https://machzero.netlify.app (MachZero 2.0) and on
TestFlight as an iOS app (Capacitor 8, version 1.1.0). The owner tests on an iPhone 18 Pro Max and an iPad Air 11"
with an 8BitDo SN30 Pro pad in X-input mode, and by touch. Players are ages 7 to 70.

READ FIRST, in this order, before writing any code:
  1. docs/v2/NEXT_SESSION.md: current state, the M6 build order and the environment table. Trust the table.
  2. docs/v2/SPEC.md §8 (and §2): what M6 is and why. Every decision is settled; do not re-open one.
  3. docs/v2/IMPLEMENTATION.md §0 (operating rules), then §M6 in full: the facts, the milestone decisions (A–K),
     §M6.1–§M6.6, then "M6a" closely. Skim M6b–M6d so M6a's files and seams fit them.
  4. The code M6a changes: src/game/AudioSystem.ts and its test, src/app/App.ts (the audio, events and
     applySettings parts), src/app/RaceSession.ts (attachView, frame, dispose), src/core/events.ts,
     src/core/contracts.ts (FrameContext), src/ui/nav.ts, src/game/HUD.ts and ItemSystem.ts (the EMP warning),
     src/save/schema.ts (sanitizeSettings), src/ui/screens/SettingsScreen.tsx, src/game/HazardCue.ts and
     src/track/features/{lightning,geyser,jet,gate}.ts (the hazard timelines).

GOAL: build M6a exactly as IMPLEMENTATION §M6a says: the audio graph and mixer, the move to src/audio/, the SFX
bank, the event-to-sound table, the menu, shop, results and hazard sounds, the EMP warning fix, MONO and SOUND
TEST (effects only). One PR on branch v2/m6a-audio-graph, based on main (or on claude/zen-knuth-uw6y2i while the
M6 design-docs PR is open). Follow the build steps in order, tests first. **Step 1 (the fake context and the v1
golden log, recorded on today's code before anything moves) comes first.** With `music` off the live game must
sound exactly as today; the golden test proves it. Stop only for what the device check needs from the owner,
and carry on meanwhile.

HOW TO WORK (agreed with the owner; follow exactly):
- You implement everything yourself, in order. Sub-agents only for read-only lookups.
- Never merge a PR, push to main or enable auto-merge. The owner playtests each preview and merges.
- main is live: everything new stays behind `music` (except the EMP warning fix). Every existing test passes
  unchanged unless a step says to update one.
- Audio never builds or schedules a node inside the physics step (decision F), and the game loop never waits on
  audio. No console.error from audio code (one console.warn per failure).
- Before every push: npm run typecheck && npm test && npm run build && npm run size && npm run smoke.
  On this shared Mac use npm test -- --maxWorkers=3 and npm run smoke -- --workers=1. Fix red CI before
  moving on. Never loosen an assertion to go green; find the root cause.
- Confirm current APIs with Context7 before relying on them: Web Audio (DynamicsCompressor, WaveShaper,
  StereoPanner, channelCount), module Workers in Vite and in WKWebView (capacitor:// scheme),
  navigator.audioSession on iOS, Playwright and audio. Record what you checked, and any difference from
  IMPLEMENTATION §M6's facts, in the PR. Use jCodemunch for code navigation.
- Local dev server: npm run dev -- --port 5180.
- Never commit ios/App/App.xcodeproj/project.pbxproj. Leave docs/v2/FABLE_PROMPT*.md alone.
- No session IDs or attribution lines in commits or PR bodies. Run npm run codebase at the end of the PR.

AT THE PR: the body holds what shipped, the "done when" list from IMPLEMENTATION ticked or explained, test
counts, sizes from npm run size, any change nobody asked for, and the device check: first the baseline fps on
today's main (Jade Ruins and Orbital Ring, 8 ships, both devices, perf overlay p95), then a listening checklist
of the new effects (one line per sound id of §M6.2's M6 rows), the ringer switch, AirPods, background and
resume, and menus by pad and by touch. End the hand-off with the preview URL
(https://deploy-preview-<PR#>--machzero.netlify.app, add ?features=music,expansion; SOUND TEST is
?features=music&jukebox=1) and the iOS build command for the PR's branch:
git fetch && git checkout <branch> && npm ci && VITE_FEATURES=music,expansion npm run ios:sync && npm run ios:open

AT THE END OF THE SESSION: report the PR (link and preview URL), what the device check needs from the owner, any
deviation from the spec with its reason, and update IMPLEMENTATION.md (mark M6a built, add its "As built" notes)
and this file so the M6b session can resume from the docs alone.

Start now: list the open PRs (gh api repos/NCSTATEPACK16/MachZero/pulls), read the files above, then write
M6a step 1 (the fake context and the golden log on today's code).
```

## X7 built (2026-11-23)

- **X7 is merged** (**NCSTATEPACK16/MachZero#52**, `v2/x7-old-world-fx`). It added effect sets on the four other 2.0 worlds:
  - **Sunset Mesa:** dust, low-sun shafts, dust behind the ships, dust devils.
  - **Cryo Station:** snow, ice glitter on the deck, aurora pulses.
  - **Jade Ruins:** mist banks, spores, canopy shafts.
  - **Orbital Ring:** meteor streaks, shuttles, a sun glint.

  It also adds two new Blender props, `dustdevil_0` and `shuttle_0`. Read IMPLEMENTATION §X7 "As built".
- **Waiting on the owner:**
  - The look approval of each world's set on the preview.
  - Frame times on the Mac (`perf-desktop`).
  - The device gate: an 8-ship race on Jade Ruins and on Cryo Station, on both devices.
- **Blender in a cloud session:** the `bpy` 5.2.0 module from PyPI rebuilds the props byte-identically. In a venv, `uv pip install bpy==5.2.0`. Then point `BLENDER` at a wrapper that runs `python -c 'import sys, runpy, bpy; …runpy.run_path(script)'`; `bpy` has to be imported before the script's `import bmesh`. §X7 "As built" has the details.
- **The concept-art prompts for X4–X6** are in `docs/v2/WORLD_CONCEPTS.md`, and the owner has them. When a `chosen.jpg` lands, build that world's look (§X4–§X6).

## M8d built (2026-11-22)

- **M8d is built** as **NCSTATEPACK16/MachZero#49 "MachZero 2.0"** on `v2/m8d-release`. Read IMPLEMENTATION §M8d "As built".
- **#49 missed `main`:** #48 was merged into `main` (2026-11-22), then #49 14 s later into `v2/m8c-season-tutorial`, which had already been merged. So M8d is not on `main`, and the live site still runs M8c with `modes` off. **NCSTATEPACK16/MachZero#50** (head `v2/m8d-release`, base `main`, no new code) carries it there. Until #50 merges, 2.0 is not live.
- **What it did:**
  - the economy guard (`sim/economy.{a,b,c}.sim.test.ts`);
  - the tier matrix and every guard re-run green;
  - **`modes` on** (its own commit, so it can be reverted alone);
  - **the six finished flags removed** (`profiles`, `garage`, `worlds`, `tiers`, `touch`, `modes`) with their dead branches: `FEATURE_NAMES` is `music` and `expansion`;
  - the README, TDD §8 (the 2.0 architecture) and these docs.
- **Found while building:** §M8's measured economy table is one part tier too low (its "Mk II kit" is Mk III, its "Mk III kit" is Prototype). Today's code reproduces its numbers exactly. The bands guard the kits that were measured; see the correction under §M8's table.
- **Waiting on the owner:**
  - **The QA checklist** in IMPLEMENTATION §M8d (both devices): a new Rookie profile by touch through the tutorial, world 1, the unlock, a Mk II part and world 2; a Classic profile by pad through a Pilot race and CONTINUE CUP; Time Trial fps with both ghosts; an old save from the live site (export it first); the comfort settings on the map, the results and a trial; an 8-ship race on each world at 60 fps.
  - **The merge of #50** (M8d to `main`). #48 and #49 are merged.
  - Still open from earlier PRs: the M7–M8c device gates and look checks (the 2.0 QA checklist covers them), the default air-brake style, and tilt's direction on iOS.
- **Device builds now need only `expansion`:** `VITE_FEATURES=expansion npm run ios:sync`. `modes` is ignored, so the old commands still work.
- **Next:** the M6 audio design session (`docs/v2/FABLE_PROMPT_M6.md`), and the 2.1 world looks (X4–X6) when their `chosen.jpg` images arrive. Use the 2.1 prompt at the bottom of this file. `expansion` stays off until each look is approved.

## M8c built (2026-11-22)

- **#47 merged everything to main** (2026-11-22): #37–#39 (X4–X6 gameplay), M7, M8a (#45) and M8b (#46). #37 shows as merged and #38 is closed; **#39 is still open** and can be closed by hand (its content is on main).
- **M8c is built** as **NCSTATEPACK16/MachZero#48** on `v2/m8c-season-tutorial` (base `main`): the championship season (CHAMPIONSHIP card, season table between cups, champion crowns and bonus) and the first-race tutorial (five prompts over a real race, SKIP, REPLAY TUTORIAL). Behind `modes`. Read IMPLEMENTATION §M8c "As built" before M8d.
- **Waiting on the owner in M8c:**
  - The device check: the iPad by touch and the iPhone by pad, `VITE_FEATURES=modes,expansion`. A new Rookie profile's first race with the tutorial (a first-time player, if one is at hand), then a season from a fixture profile.
  - The look of the championship card, the season table, the crowns and the tutorial prompt. On a phone the prompt covers the back of the ship.
- **M8d stacked on `v2/m8c-season-tutorial`** (built; see above).

## M8b built (2026-11-21)

- **M8b is built** as **NCSTATEPACK16/MachZero#46** on `v2/m8b-time-trial` (base `v2/x6-abyss-line`, which holds M7 and M8a): ghosts (codec, recorder, player, IndexedDB store), Time Trial rules and medals, the 8 baked dev ghosts and `DEV_TIMES` with their guard, the trial race, the ghosts on screen, the trial HUD, the Time Trial screen and the trial results. Behind `modes`. Read IMPLEMENTATION §M8b "As built" before M8c.
- **Waiting on the owner in M8b:** the device gate: fps with two ghosts on Neon Bay and Abyss Line, on both devices, and the best ghost still there after a relaunch.
- **Re-bake the dev ghosts** (`npm run ghosts:bake`) whenever a track or the physics changes. The guard test in `sim/ghostBake.sim.test.ts` fails until you do.
- **#44 and #45 are merged** (2026-11-21): #45 into `v2/m7c-comfort`, then #44 carried M7 and M8a into `v2/x6-abyss-line` (#39's head). So M8b's PR is based on `v2/x6-abyss-line`, and its diff is M8b alone.
- **M8c stacks on `v2/m8b-time-trial`.** Merge order to main: #37 → #38 → #39 → #46 (M8b) → M8c.

## M8a built (2026-11-20)

- **M7's stack was merged into the wrong bases:** #41–#43 were merged a few seconds apart, each into a branch already merged, so none of M7 reached `v2/x6-abyss-line` or main. **NCSTATEPACK16/MachZero#44** (head `v2/m7c-comfort`, base `v2/x6-abyss-line`, no new code) puts all of M7 back in the stack. Merge order to main: #37 → #38 → #39 → #44 → #45 (M8a).
- **M8a is built** on `v2/m8a-world-tour` (base `v2/m7c-comfort`): save v9, World Tour rules, cup unlocks, the world map, booking at the results, the results screen, the sound hooks. Behind `modes`. Read IMPLEMENTATION §M8a "As built" before M8b: it records the decisions made while building (the chain rule, granting with `modes` off, the season sanitizer, `App.events`, `data-nav-<dir>`).
- **Waiting on the owner in M8a:** the look of the map and the results screen; the device check (pad and touch on both devices, with `VITE_FEATURES=modes,expansion`).
- **M8b stacks on `v2/m8a-world-tour`.**

## M7 built (2026-11-19)

- **M7 is built, as three stacked PRs:**
  - **NCSTATEPACK16/MachZero#41 M7a** (`v2/m7a-assists`, base `claude/zen-knuth-uw6y2i` = the M7 + M8 design-docs PR #40);
  - **#42 M7b** (`v2/m7b-touch`, base `v2/m7a-assists`);
  - **#43 M7c** (`v2/m7c-comfort`, base `v2/m7b-touch`).

  `touch` is on in #43. Read IMPLEMENTATION §M7a, §M7b and §M7c "As built" before M8.
- **Waiting on the owner in M7:**
  - the device check of #41;
  - the device gates of #42 and #43;
  - **the default air-brake style** (#42's gate);
  - **tilt's direction and permission on iOS**: not verified on a device or against current WebKit docs (§M7c as built). If tilt steers the wrong way, flip `TiltInput`'s iOS sign.
- **CI:**
  - **The browser smoke job's time limit is now 20 min** (#41). At 10 it was cancelled after every spec had passed, on #39 and #40 as well.
  - **Slow world smokes on a cloud build container:** the Cinder Forge and Abyss Line smokes (and Tempest Spire under load) hit the 2-minute per-test cap on a CPU-only cloud container, on the base branch too. CI and the owner's Mac run them in time.
- **M8a stacked on `v2/m7c-comfort`** (built; see above).


- **M7 (touch, tilt, assists, comfort) and M8 (World Tour, Time Trial and ghosts, the championship, the tutorial, the release) are designed and agreed** (45 decisions, two rounds with the owner). Read SPEC §11 and §12 (what and why) and IMPLEMENTATION §M7 and §M8 (decisions, build steps with tests first, budgets, "done when", device gates). They are written to be built with no further questions.
- **Build order, one stacked PR each:**

  | # | PR | Branch | Save | Flag |
  |---|---|---|---|---|
  | 1 | M7a ✅ #41: the four assists work, the assists screen | `v2/m7a-assists` | v7 → v8 | none |
  | 2 | M7b ✅ #42: touch driving and the touch HUD | `v2/m7b-touch` | — | behind `touch` |
  | 3 | M7c ✅ #43: tilt, menus by touch, comfort, pad remapping | `v2/m7c-comfort` | — | `touch` on |
  | 4 | M8a ✅ #45: World Tour, the world map, the results screen | `v2/m8a-world-tour` | v8 → v9 | behind `modes` |
  | 5 | M8b ✅ #46: Time Trial and ghosts | `v2/m8b-time-trial` | — | behind `modes` |
  | 6 | M8c ✅ #48: the championship season and the tutorial | `v2/m8c-season-tutorial` | — | behind `modes` |
  | 7 | M8d ✅ #49, to main via #50: balance, flags on and removed, the "MachZero 2.0" PR | `v2/m8d-release` | — | `modes` on, six flags removed |

- **The world looks (X4–X6) and X7 fit in whenever their images or approvals arrive.** They block nothing, and M7 and M8 do not wait for them. `expansion` stays off until each world's look is approved (the owner's answer to the open question on #39).
- **Found while designing (IMPLEMENTATION §M7 has the details):** the four assists do nothing in the live game today, although the Rookie preset promises them. M7a repairs that first, with no flag.
- **Waiting on the owner in M7 and M8:** the device gate of each PR; the default air-brake style at the M7b gate; the look of the world map and the results screen (M8a); the merge of every PR.
- **M6 (audio)** was designed on 2026-11-24 (see the top of this file). M7 and M8 add no sounds: they emit named bus events (IMPLEMENTATION §M8a step 8) for M6 to use.

### Paste this prompt: M8d (done; kept for reference)

```
You are the Principal Engineer building MachZero, a Three.js + Rapier + Vite anti-gravity racer in
/Users/johnbradner/Documents/ClaudeWork/MachZero. It is live at https://machzero.netlify.app and on TestFlight
as an iOS app (Capacitor 8). The owner tests on an iPhone 18 Pro Max and an iPad Air 11" with an 8BitDo pad.

READ FIRST, in this order, before writing any code:
  1. docs/v2/NEXT_SESSION.md: current state, the build order and the environment table. Trust the table.
  2. docs/v2/SPEC.md §12 (and §4): what M8 is and why. Every decision is settled; do not re-open one.
  3. docs/v2/IMPLEMENTATION.md §0 (operating rules), §M7's three "As built" notes (M8 builds on save v8, the
     touch HUD and the comfort tokens), then §M8 (the whole section, M8a's, M8b's and M8c's "As built", then "M8d" closely).
  4. The code M8d changes, as §M8d lists it.

GOAL: build M8d exactly as IMPLEMENTATION §M8d says (the balance pass, `modes` on, the flag clean-up, the
"MachZero 2.0" release PR). One PR on branch v2/m8d-release, stacked on v2/m8c-season-tutorial (the M8c PR, or main
once it is merged). Follow the build steps in order, tests first. Stop at the device gate only for what it needs from
the owner (the full QA checklist on both devices, and the merge), and carry on meanwhile.

HOW TO WORK (agreed with the owner; follow exactly):
- You implement everything yourself, in order. Sub-agents only for read-only lookups.
- Never merge a PR, push to main or enable auto-merge. The owner playtests each preview and merges.
- main is live: everything new stays behind `modes` until M8d turns it on. Every existing test passes unchanged
  unless a step says to update one.
- Before every push: npm run typecheck && npm test && npm run build && npm run size && npm run smoke.
  On this shared Mac use npm test -- --maxWorkers=3 and npm run smoke -- --workers=1. Fix red CI before
  moving on. Never loosen an assertion to go green; find the root cause.
- Confirm current library APIs with Context7 before relying on them. Use jCodemunch for code navigation.
- Local dev server: npm run dev -- --port 5180.
- Never commit ios/App/App.xcodeproj/project.pbxproj. Leave docs/v2/FABLE_PROMPT*.md alone.
- No session IDs or attribution lines in commits or PR bodies. Run npm run codebase at the end of each PR.

AT EACH PR: the body holds what shipped, the "done when" list from IMPLEMENTATION ticked or explained, test
counts and sim summaries, sizes from npm run size, screenshots where visual, any change nobody asked for, and
the device-gate steps. End the hand-off with the preview URL
(https://deploy-preview-<PR#>--machzero.netlify.app, add ?features=modes) and the iOS build command for the
PR's branch: git fetch && git checkout <branch> && npm ci && VITE_FEATURES=modes,expansion npm run ios:sync && npm run ios:open

AT THE END OF THE SESSION: report the PRs opened (links and preview URLs), what each device gate needs from
the owner, any deviation from the spec with its reason, and update IMPLEMENTATION.md (mark each built PR, add
its "As built" notes) and this file so the next session can resume from the docs alone.

Start now: list the open PRs (gh api repos/NCSTATEPACK16/MachZero/pulls), read the files above, then run the
balance measurements M8d's first step names.
```

## Where things stand (2026-11-15, after the X6 gameplay half)

- **Resume here:** X0–X3 are merged into `main` (#36 and #35, 2026-11-11). **X4 Tempest Spire, X5 Cinder Forge and X6 Abyss Line each have their gameplay half built, as draft PRs: #37 (`v2/x4-tempest-spire`, base `main`), #38 (`v2/x5-cinder-forge`, stacked on #37) and #39 (`v2/x6-abyss-line`, stacked on #38).** All three worlds run on the placeholder theme. With Abyss Line built, the Storm Cup plays whenever `expansion` is on. Read IMPLEMENTATION §X4, §X5 and §X6 "As built: the gameplay half" first.
  - **For each world whose `assets/reference/worlds/<id>/chosen.jpg` exists** (`tempest-spire`, `cinder-forge`, `abyss-line`): finish its look on its own branch: the theme in `graphics/themes/`, its builder in `blender/props/build_props.py`, the `envfx` set, the perf table on the real look, the shots; swap the placeholder line in `themes/index.ts`, delete `props: false` from the world entry, then mark the PR ready. Go in stack order (Tempest Spire, then Cinder Forge, then Abyss Line), merging each finished branch into the next one up.
  - **If no image exists:** start X7 (effects on the five 2.0 worlds) on `v2/x7-old-world-fx`, stacked on `v2/x6-abyss-line`. X7 needs no concept image: its looks are approved on the preview.
  - **Open decision for the owner (raised in #39):** turn `expansion` on by default in #39, or keep it off until the three looks are approved.
- **`expansion` is still off.** Turn it on when the user approves the look of X3's parts. A world also needs its own look approved before its card shows on `main`.
- **Device builds of flagged features:** `VITE_FEATURES=expansion npm run ios:sync` (docs/IOS_TESTFLIGHT.md). Without it the app hides Tempest Spire, Cinder Forge, Abyss Line and the Storm Cup.
- **Close by hand:** #24, #28, #31, #32 and #33 are still open, and their content is in `main` through #36.
- **The 2.1 expansion is designed and agreed** (25 decisions, grilling session with the user). Read SPEC §10 (what and why) and IMPLEMENTATION §X (milestones X1–X7, each with decisions, build steps, budgets, "done when" and its device gate).
- **Stack, in merge order:** #21, #22, #23 → #24 (Grand Prix) → #28 (§V V2/V3 plan; holds #29 V2 parts) → **#31 (§V V3 catch-up)** → the X0 design-docs PR → X1 … X7. The user playtests and merges; never merge.
- **#31 exists because #30 (V3, the five rebuilt chassis) was merged into `v2/v2-parts` after #29 had already gone into `v2/v23-ships-plan`.** #31 carries exactly #30's 20 files into the stack. Every 2.1 branch starts from its tip.
- **§V V3's gate is still open and belongs to the user:** look approval of DART, WISP, ARROW, TITAN and BASTION, and the iPhone + iPad readings (steps in #30's body). Don't wait for it and don't mark it done.
- **Build order (one stacked PR each):** X1 cups groundwork (save v6) → X2 environment effects framework → X3 upgrades (save v7) → X4 Tempest Spire → X5 Cinder Forge → X6 Abyss Line + the Storm Cup → X7 effects on the five 2.0 worlds. The milestone table at the top of IMPLEMENTATION §X shows which are done.
- **Waiting on the user:**
  - **World concept images:** `assets/reference/worlds/<id>/chosen.jpg` for `tempest-spire`, `cinder-forge`, `abyss-line`, made in Gemini from `docs/v2/WORLD_CONCEPTS.md`. **Never build a world's look without its `chosen.jpg`.** The track, gimmick, hazard, AI and sims come first on a placeholder theme.
  - Look approvals: the new parts (X3), each new world (X4–X6), each 2.0 world's effects (X2 for Neon Bay, X7 for the rest).
  - The device gate of each milestone (IMPLEMENTATION §X "Rules for every X milestone").
- **Flag:** `expansion` (off on `main`, added in X3) hides the new worlds, the Storm Cup and the Aero tab and variant picker until their milestone is complete.
- **Out of scope for 2.1:** M6 audio, M7 touch, M8 (World Tour, Time Trial, ghosts). Each new world has its song row in Appendix B so M6 is not blocked.

## Earlier state (2026-11-08, end of the V2 + V3 session)


- **§V V2 parts: PR #29** (`v2/v2-parts`, stacked on #28). **§V V3 chassis: PR #30** (`v2/v3-chassis`, stacked on #29). Both are built, with CI green and the as-built notes in IMPLEMENTATION §V.
- **Waiting on the user:**
  - their look approval of the parts (#29) and of each of the 5 chassis (#30);
  - **perf-panel readings on the iPhone 18 Pro Max and the iPad Air**: Settings → Graphics → PERFORMANCE PANEL, an 8-ship Neon Bay race, screenshot the end-of-race summary. The iPad needs a "before" reading on a #29 build and an "after" on #30; the iPhone's baseline is #29.
- **A rejected chassis** goes back for a follow-up commit on `v2/v3-chassis`. The legacy builder is deleted, so a rejected chassis is reworked in its `build_<id>` rather than reverted.
- The draw-call audit settled the "94 → 220" watch item: the panel shows one frame's count, and it varies 82–281 within a race. Rivals now merge their parts per role (grid frame 252 → 161).
- **Next after the gate:** M6 (audio) needs a design session with the user first.

## Earlier state (2026-11-08: V1 COMET passed its gate; V2 + V3 were next)

- **Open PRs, stacked (merge in this order):** #21 → **#22 H Housekeeping** → **#23 §P Powerups** (save v4) → **#24 §GP Grand Prix** (save v5). **#25 (§V spec), #26 (M5) and #27 (V1 COMET) are already merged into `v2/gp-grand-prix`**, so #24 now carries them too. The V2/V3 plan PR is stacked on #24 as well. The user playtests and merges. Stack new work on the newest open branch and write "stacked on #N".
- **The user ships TestFlight builds from `v2/gp-grand-prix`** (M5 + COMET) ahead of `main`; the web catches up when the stack merges.
- **§V concepts are in:** `assets/reference/ships/<id>/chosen.jpg` for all 6 chassis (one Gemini concept each, resized to ≤ 300 KB; the full-size originals are git-ignored and local only). They are on the brief: three views, no wheels, grounded materials, factory liveries.
- **M5 (PR #26, branch `v2/m5-tiers`, stacked on #24; #25 already merged into `v2/gp-grand-prix`):** tiers, drafting, assists, pilot intro card, the 5 × 4 tier matrix. Read IMPLEMENTATION's "As built (PR #26)" under §M5 before §V or M6. Pending on device: the intro card and DRAFT chip on iPhone/iPad, and a Pilot-tier race to judge pace 0.94.
- **§V V1 COMET (PR #27) passed its gate on 2026-11-08:** the look is approved, and the iPhone reads 60 fps with p95 17.0 ms before and after. There is no iPad reading yet; it moves to V3's gate. Watch item: draw calls rose 94 → 220. The table and notes are under IMPLEMENTATION §V "V1 gate result". **Next: V2 + V3, following the plan in IMPLEMENTATION §V.7 exactly.**
- Read IMPLEMENTATION's "As built" notes for §H, §P and §GP before M5. Pending on device: the 8BitDo item select (§P) and a pad-only cup (§GP) on iOS.


- **The live site** is https://machzero.netlify.app. Every merge to `main` deploys there, and every PR gets a preview at `https://deploy-preview-<N>--machzero.netlify.app`.
- **The iOS app** (Capacitor 8, `ios/App`, bundle `com.ncstatepack16.machzero`) is on TestFlight. The user tests on an iPhone 18 Pro Max and an iPad Air 11" with an 8BitDo pad in X-input mode.
  - **Every PR must work on both the web and iOS, and end with the iOS build command** (IMPLEMENTATION §0 rule 9).
  - Guide: `docs/IOS_TESTFLIGHT.md`.
  - **Never commit `ios/App/App.xcodeproj/project.pbxproj`**: it carries the user's local build-number bump.
- **Merged into `main`:**
  - M0–M3: #2–#9.
  - **M4a Cryo Station (#13), M4b Jade Ruins (#14).**
  - #15: perf.
  - #16: controller polish.
  - #17: the iOS shell.
  - #18: app icon, pad menus, Rookie pace, damage −50%, **the EMP item**.
  - #19: web icon, plus the specs for M4c, §P and §GP.
  - **#20: M4c Orbital Ring**:
    - the loop-the-loop and low-g jumps;
    - drifting mines (`physics/MineField.ts`, `graphics/MineVisual.ts`) and a debris field;
    - AI hazard avoidance;
    - the Earth/space theme;
    - a heading fix, and ship-to-ship damage applied once per 0.2 s.
  
  M4 is ✅ done. Read IMPLEMENTATION's "As built: M4c" before §P.
- **Flags on `main`:** `profiles`, `garage` and `worlds` are on; `tiers`, `music`, `touch` and `modes` are off. Since #18 the tier comes from the profile (Settings → Race) whatever the `tiers` flag says.
- **Tests:**
  - 352 unit, integration and sim tests in 42 files, about 50 s locally on a loaded machine.
  - 8 Playwright tests (smoke, menus ×3, garage ×2, controller ×2), 8/8 in about 2.8 min.
  - Keep every test file under 60 s.
- **Sizes after M4c:** app 310.7 KB gzip of a 600 KB budget; Rapier 1,615 KB gzip; `public/game` 607.7 KB of 15 MB.

## Next: M5 (spec settled in IMPLEMENTATION §M5; no design session needed)

H, §P and §GP are done (PRs #22–#24). Their original plan follows for reference.

### Done this round (for reference)

1. **H, Housekeeping** (IMPLEMENTATION §H, small): `npm audit fix` without `--force` (vite 8.3.5, vitest 5.0.5, source-map-js 1.2.2), and diagnose and fix the Low-preset haze. Branch `v2/h-housekeeping`.
2. **§P, Powerups:** Shield, Drop Mine, item select, CPU items. IMPLEMENTATION §P. **Read its "Build notes from M4c as built" first.** Three facts from those notes:
   - The mine physics and visual are already shared.
   - The AI must be given the live dropped mines, because it builds its own copy of the track mines.
   - Save v3 becomes v4.
   
   Branch `v2/p-powerups`.
3. **§GP, Grand Prix cups:** IMPLEMENTATION §GP and its build notes. Save v4 becomes v5. It starts `game/modes/`. Branch `v2/gp-grand-prix`.

Stack each branch on the previous PR if that PR is still open (write "stacked on #N").

## What else there is (future sessions; don't start without the user)

- **M5, AI tiers, pilots, drafting** (spec settled in IMPLEMENTATION §M5):
  - Legend in the tier picker; `content/tiers.ts` replacing `AI_PACE`.
  - Drafting; pilot intro cards; `physics/Assists.ts` as logic.
  - The 5 tracks × 4 tiers sim matrix.
  - Ready to build after §GP without a design session.
- **§V, vehicle visual pass** (spec settled in IMPLEMENTATION §V on 2026-11-07; build it after M5):
  - Grounded sci-fi ships and parts, still procedural in `blender/`. A shared trim-sheet atlas (normal and ORM maps), with AO per vertex in `COLOR_0.a`. The livery and decals are unchanged.
  - The player's ship always uses LOD0, cheaper rival materials on Low, the Garage always at High, right-stick orbit in the Garage, rumble only where supported.
  - V1 COMET ✅ (gate passed 2026-11-08). **V2 parts + V3 the other 5 chassis are next: one session, two stacked PRs, per §V.7.**
  - It needs the user's Gemini concepts first: `assets/reference/ships/<id>/chosen.jpg` (prompts in `docs/v2/VEHICLE_CONCEPTS.md`). Don't model a chassis without one.
- **M6, audio (#10):** designed 2026-11-24 (SPEC §8, IMPLEMENTATION §M6). Ready to build: see the top of this file.
- **M7, touch and comfort (#11):** designed 2026-11-16 (SPEC §11, IMPLEMENTATION §M7). Ready to build: see the top of this file.
- **M8, modes and polish (#12):** designed 2026-11-16 (SPEC §12, IMPLEMENTATION §M8). Ready to build after M7.
- **Smaller ideas worth raising with the user:**
  - more scenery for the existing worlds;
  - ~~the optional separate-WASM Rapier task~~ (built 2026-12-10: IMPLEMENTATION §M0);
  - PR screenshots embedded in PR bodies (none so far).

## Environment facts (already verified; don't rediscover)

| Thing | Fact |
|---|---|
| Node / npm | Local Node 26.4, npm 11.17; CI and Netlify use Node 24 (`.nvmrc`) |
| Dev server | Port **5173 is taken** by another project. Use `npm run dev -- --port 5180`; `.claude/launch.json` (git-ignored, local) is already set up for the browser preview on 5180 |
| GitHub | `gh` is logged in as `NCSTATEPACK16`; the remote is `origin` |
| Netlify CLI | Logged in (team NCSTATEPACK16). The folder is not `netlify link`ed and doesn't need to be; previews come from the GitHub integration |
| Blender (headless) | `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P <script.py> -- <args>` works (5.2.0 LTS; a GLB export was verified) |
| Blender MCP | Add-on v1.7 / protocol 11, on port 9876. The user must have Blender open with **Start MCP Server** clicked (N panel → MCP tab). The first call after a Blender restart can fail with "broken pipe"; retry once. Treat it as an optional preview tool: canonical assets come from the headless scripts in `blender/` |
| Playwright | `@playwright/test` installed; Chromium downloaded locally. `npm run smoke` runs every spec in `e2e/` against `vite preview` on port 4173 (SwiftShader). CI runs it in about 2 min. The browser pane's `requestAnimationFrame` stops while the pane is hidden, so drive timing-sensitive UI checks through Playwright |
| Shared machine | Other projects (a Puppeteer Chrome, other Vite servers, other Claude sessions) often load this Mac's 6 cores. Wall-clock timeouts then fail locally while the assertions pass. Rerun with `npm test -- --maxWorkers=3` and `npm run smoke -- --workers=1`; CI (dedicated runners) is the reference. Don't kill other projects' processes |
| Bundle | After M4c: app JS 310.7 KB gz, Rapier 1,615 KB gz (base64 WASM), `public/game` 607.7 KB. See IMPLEMENTATION §M0 for the optional separate-WASM task |
| npm audit | 10 dev-only advisories as of 2026-11-02. §H fixes the vite, vitest and source-map ones. The `@capacitor/cli` ones (glob, minimatch, rimraf, uuid, xcode) are accepted: **never** run `npm audit fix --force`, which downgrades the CLI to 4.8.2 |
| Low preset | Washed out on every world (§H item 2); judge visuals at Med or High until it's fixed |
| Assets | `npm run assets` (Blender + glTF Transform) rebuilds `public/game/`. Commit the GLBs; CI only validates them |

## Paste this prompt: the 2.1 expansion (world looks and X7) (done: every look is built; kept for reference)

```
You are the Principal Engineer building MachZero 2.0, a Three.js + Rapier + Vite anti-gravity racer (F-Zero-like)
in /Users/johnbradner/Documents/ClaudeWork/MachZero. It is live at https://machzero.netlify.app and on TestFlight as an iOS app.

READ FIRST, in this order, before writing any code:
  1. docs/v2/NEXT_SESSION.md: current state and verified environment facts. Trust them; don't rediscover.
  2. docs/v2/SPEC.md: the agreed product spec. Every decision in it is settled; do not re-open it.
  3. docs/v2/IMPLEMENTATION.md: operating rules (§0), v1 code map (§1), target architecture (§2),
     contract changes (§3) and milestones M1 → M8 with "done when" criteria and appendices.
  4. docs/TDD.md: v1 architecture, especially §7 (corkscrew physics invariants you must preserve).

GOAL: continue the 2.1 expansion (SPEC §10, IMPLEMENTATION §X). Find the first milestone in §X's table that
is not marked done, read its section and the "As built" notes of the milestones before it, and build it as one
stacked PR. Hold sim tests come before each new track feature. Never build a world's look without
assets/reference/worlds/<id>/chosen.jpg: build the track, gimmick, hazard, AI and sims on a placeholder theme
and move on. Commit after each meaningful step and push each PR before starting the next. Each milestone ends
at its gate: the user approves the look and reads iPhone AND iPad fps. M6, M7 and M8 are done (M6 once M6d, #57, merges).

HOW TO WORK (agreed with the user; follow exactly):
- Every PR ships to BOTH the Netlify site and the iOS app (IMPLEMENTATION §0 rule 9). Check controller-only play
  and safe areas, and end every PR hand-off with the preview URL plus this iOS build command:
  cd /Users/johnbradner/Documents/ClaudeWork/MachZero && git checkout main && git pull && npm ci && npm run ios:sync && npm run ios:open
  (then in Xcode: Any iOS Device (arm64) → Product → Archive → Distribute App → App Store Connect → Upload).
- You (Opus) implement everything yourself, sequentially. No parallel Sonnet builders. Sub-agents only for
  read-only lookups or an optional second-opinion review of a finished PR.
- One branch per milestone (split big ones such as M1 into sub-PRs): v2/m<N>-<slug>. Open a PR into main with
  gh pr create, bind it with the ccd_pr tools, and give the user the Netlify deploy-preview URL
  (https://deploy-preview-<PR#>--machzero.netlify.app). NEVER merge, never push to main, never enable
  auto-merge: the user playtests each preview and merges. If the previous PR is still open, stack the next
  branch on it and write "stacked on #N" in the PR body.
- main is live: every merge must leave the game complete and playable. Unfinished 2.0 surfaces stay behind
  src/core/features.ts flags (off on main; previews use ?features=all). Flip a flag's default to true
  only in the PR that completes that milestone.
- Before every push, run: npm run typecheck && npm test && npm run build && npm run size && npm run smoke.
  CI runs the same checks. Fix red CI before moving on.
- Test-first for physics and gimmicks: write the hold/sim test (like src/sim/corkscrew.sim.test.ts) before the
  feature. When a sim fails, find the root cause with evidence (instrument, trace), as documented in TDD §7.
  Never loosen an assertion to go green.
- M1's stats refactor must be behaviour-neutral: Balanced/Stock stats equal v1 CONFIG, so every v1 test
  passes unchanged.
- Assets: Blender 5.2 headless Python scripts in blender/ are the source of truth. Output goes to
  public/game/ (NOT public/assets/), optimised with gltf-transform (meshopt; materials named by role). Until §V
  ships had no textures; since §V V1 they use the shared trim sheet (normal and ORM maps, WebP), see §V.1 and V1's as-built notes. Use the Blender MCP (port 9876) only to preview or iterate; if it's not reachable, carry on
  headless.
- Confirm current library APIs with Context7 before using them (three.js r186 addons, Rapier 0.21,
  Preact + Signals, @gltf-transform, Playwright, Web Audio).
- Commit hygiene: descriptive messages; no session IDs, transcripts or .claude/ content in commits or PR
  bodies. Run npm run codebase at the end of each milestone so CODEBASE.md stays current.
- Local dev server: npm run dev -- --port 5180 (5173 is used by another project). Use the built-in browser
  preview to eyeball each milestone at desktop and phone sizes before opening the PR.
- Ask the user only for decisions the spec doesn't cover, or for real-device checks (iPhone/iPad) in M7.
  Otherwise work autonomously.

AT EACH PR: in the PR body, include what shipped, the "done when" checklist from IMPLEMENTATION.md with each
item ticked or explained, the test counts and sim summaries, bundle sizes from npm run size, screenshots
where visual, and a manual QA checklist for the user's preview playtest.

AT THE END OF THE SESSION: report the PRs opened (links plus preview URLs), which milestones are complete,
what remains, and any spec deviations with the reasons. Update IMPLEMENTATION.md's milestone headers
(mark ✅ DONE with the PR number) so the next session can resume from the docs alone.

Start by confirming the open PRs' state (gh pr list). Branch from the newest open stack branch (the last X
branch pushed; from main when no X branch is open). Never commit ios/App/App.xcodeproj/project.pbxproj (the user's local build number). No
attribution lines in commits or PR bodies. End every PR hand-off with the preview URL, the iOS build command
for that PR's branch (git fetch && git checkout <branch> && npm ci && npm run ios:sync && npm run ios:open; put
VITE_FEATURES=expansion before npm run ios:sync when the PR's work is behind that flag) and the device-test steps.
```
