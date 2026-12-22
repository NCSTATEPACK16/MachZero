# MachZero 2.0 — Implementation Guide (for the Opus 5.5 build sessions)

Read [`SPEC.md`](SPEC.md) first (the *what*). This file is the *how*: operating rules, target architecture, interface changes, and milestones **M0 → M8** pinned to v1's real files. **M7 and M8 were designed on 2026-11-16** (SPEC §11 and §12) and are full build plans, in the style of §X. v1's architecture and its corkscrew-physics notes are in [`../TDD.md`](../TDD.md) §7. The **2.1 expansion** (SPEC §10: cups, environment effects, upgrades, three new worlds) is section **X**, after §V. The **Garage redesign, Hangar Bay** (SPEC §13, designed 2026-12-07) is section **G**, after §M8. The **scenery pass on the five 2.0 worlds** (SPEC §14, proposed 2026-12-09) is section **S**, after §G. The **beta feedback** fixes (SPEC §15, approved 2026-12-11: the tutorial prompt, sound after an app switch, wall and low-energy sounds) are section **BF**, after §S.

---

## 0. Operating rules for every session (read before touching code)

1. **Opus implements everything, sequentially.**
   - No parallel Sonnet builders.
   - Sub-agents only for read-only lookups or an optional second-opinion review of a finished PR.
   - v1 has 115 tests, so no separate audit pass is needed. Refactor a v1 module when a milestone needs it, and keep its tests green or update them deliberately.
2. **Git and PR flow (agreed): PRs straight into `main`.**
   - One branch per milestone, or per sub-phase for big milestones: `v2/m<N>-<slug>` (e.g. `v2/m1-architecture`).
   - Open a PR into `main` with `gh pr create`. The CI must be green. Netlify posts a deploy preview on the PR.
   - **Post the preview URL for the user and stop at that point.** The user playtests and merges. **Never merge, force-push `main` or enable auto-merge yourself.**
   - If the user hasn't merged yet and you continue, stack the next branch on the previous one and note it in the PR body ("stacked on #N"). Rebase once the earlier PR merges.
3. **`main` is live** (Netlify site `machzero`, https://machzero.netlify.app, connected to this repo). Every merge must leave the game complete and playable.
   - Unfinished 2.0 surfaces sit behind `src/core/features.ts` flags, off on `main` builds until their milestone is complete.
   - The URL param `?features=all` (or a list such as `?features=garage,worlds`) enables them in previews.
4. **Commit hygiene.**
   - No session IDs, chat transcripts or `.claude/` content in commits or PR bodies (`.claude/` is git-ignored).
   - Conventional, descriptive messages.
   - Run `npm run codebase` at the end of each milestone so `CODEBASE.md` stays current.
5. **Local gates before every push:**

   ```
   npm run typecheck && npm test && npm run build && npm run size && npm run smoke
   ```

   The headless sims are the physics and AI guardrail: when one fails, **debug the root cause** (see TDD §7 for how the corkscrew bug was found) instead of loosening assertions.
6. **Library docs:** confirm current APIs through Context7 before using them. That covers three.js r186 addons, Rapier 0.21, Preact and Signals, `@gltf-transform`, Playwright and the Web Audio details.
7. **Local dev port:** 5173 is taken on this machine by another project, so use `npm run dev -- --port 5180`. `.claude/launch.json` already points there.
8. **Performance budget is a feature.** Any new effect must declare how it scales across Low, Med and High (§M1.6).
9. **Every PR ships to both targets: the Netlify site and the iOS app** (Capacitor, `ios/App`; see [`../IOS_TESTFLIGHT.md`](../IOS_TESTFLIGHT.md)).
   - Check that changes work in the iOS WKWebView: controller-only play (8BitDo in X-input mode), safe areas, no on-screen keyboard popping up, offline assets.
   - Note any iOS-only effects in the PR.
   - **End every PR hand-off** with the deploy-preview URL **and** the iOS build command, so the user can choose to ship it to TestFlight:

     ```
     cd /Users/johnbradner/Documents/ClaudeWork/MachZero && git checkout main && git pull && npm ci && npm run ios:sync && npm run ios:open
     ```

     Then in Xcode: Any iOS Device (arm64) → Product → Archive → Distribute App → App Store Connect → Upload. The version is `package.json`'s (1.1.0 since MachZero 2.0; raise it in a release's PR); `ios:sync` writes it into the Xcode project and raises the build number.

---

## 1. Where v1 stands (map of the code you'll change)

| Area | Files | 2.0 impact |
|---|---|---|
| Contracts | `src/core/contracts.ts`, `events.ts`, `config.ts` | `ShipId` becomes `number`. Per-ship `ShipStats` replace the global physics constants in `CONFIG`. Track features, branches and hazards are added. |
| Boot/loop | `src/main.ts` (single race, built once), `core/loop.ts` | Becomes `src/app/App.ts` with a scene flow; each race is a disposable `RaceSession`. |
| Track | `track/TrackGenerator.ts` (seeded pipeline), `TrackLayout.ts` (random star layout), `TrackFrames.ts` (frames, bank, corkscrew roll), `TrackSweep.ts`, `TrackMesh.ts`, `TrackQuery.ts`, `TrackTextures.ts` | Split into a **layout source** (seeded *or* authored JSON) → shared frames, sweep and collision. Adds jump gaps, pipe cross-sections, a loop and branches. |
| Physics | `physics/ShipController.ts` (≈35 `CONFIG.*` reads + local `TUNING`), `PhysicsSystem.ts`, `InputManager.ts` | Reads `ShipStats`. Adds air sections and gravity scale, pipe handling, drafting, hazards, assists and touch input. |
| Graphics | `GraphicsSystem.ts`, `Environment.ts` (synthwave only), `ShipModel.ts` (procedural ship), `PostFX.ts`, `Effects.ts`, `SpeedLines.ts`, `ChaseCamera.ts` | Adds a `WorldTheme` per world, GLB ships with sockets, quality presets, reduced motion and ghost rendering. |
| Game | `AIDriver.ts` (`PROFILES` per personality), `RaceManager.ts`, `HUD.ts` + `hud.css`, `Minimap.ts`, `AudioSystem.ts` | Adds AI tiers × personalities, 8 ships, modes (Tour/GP/TT), the Preact menus, a music sequencer and an SFX bank. |
| Tests | `src/**/__tests__`, `src/sim/race.sim.test.ts`, `src/sim/corkscrew.sim.test.ts` | Sims become a 5-tracks × 4-tiers matrix plus a per-gimmick hold test. |

**Physics invariants to keep** (all from v1 Phase 3; their tests enforce them):
- The hover damper uses velocity *relative to the surface*.
- A two-sided magnetic lock (`TUNING.MAGNET_LOCK_G`) holds ships down while grounded.
- A grounded hull locks to the ray normal and carries its velocity through the re-alignment rotation.
- Twist compensation yaws the heading at `L·k²·v/(1+L²k²)`.
- `TrackSample.curvature` is measured in the unbanked frame.

---

## 2. Target architecture

```
src/
  app/            App.ts (scene flow), RaceSession.ts (one race: build → run → dispose), routes.ts
  core/           contracts.ts, events.ts, config.ts (global only), features.ts, loop.ts, math.ts, rng.ts, controls.ts
  content/        ships.ts, parts.ts, pilots.ts, worlds.ts, tiers.ts, economy.ts, tracks/*.json, registry.ts
  save/           SaveStore.ts (versioned localStorage), migrations.ts, GhostStore.ts (IndexedDB)
  settings/       Settings.ts (signals), QualityManager.ts (presets + auto-detect)
  assets/         AssetLoader.ts (GLTFLoader + MeshoptDecoder, per-world bundles, progress)
  track/          (v1) + TrackSource.ts (seeded | authored), features/{jump,pipe,loop,branch}.ts, TrackValidate.ts
  physics/        (v1) + ShipStatsResolver.ts, Drafting.ts, Hazards.ts, Assists.ts, TouchInput.ts
  graphics/       (v1) + themes/{neonBay,sunsetMesa,cryoStation,jadeRuins,orbitalRing}.ts, ShipAssembly.ts, Ghosts.ts
  game/           (v1) + modes/{WorldTour,GrandPrix,TimeTrial}.ts, GhostRecorder.ts, Tiers.ts
  audio/          (moved from game; §M6) AudioEngine.ts, RaceSounds.ts, MenuSounds.ts, SfxBank.ts, VoicePool.ts, duck.ts,
                  soundTable.ts, BufferCache.ts, MusicDirector.ts, MusicPlayer.ts, sfx/{v1Sounds,sfxr,presets}.ts,
                  dsp/*.ts (the synthesiser), songs/*.ts, render/{audio.worker,RenderClient}.ts
  ui/             Preact screens: Boot, ProfileSelect, MainMenu, WorldMap, Garage, LiveryEditor, TimeTrialSelect,
                  Settings, Pause, Results, CupStandings, components/*, ui.css
  sim/            headless sims (matrix), gimmick hold tests, balance tests
blender/
  lib/            common.py (materials by name, sockets, export helpers)
  ships/          build_ships.py → public/game/ships/*.glb
  parts/          build_parts.py → public/game/parts/parts.glb
  props/          build_props_<world>.py → public/game/worlds/<world>/props.glb
scripts/          gen-codebase.mjs, build-assets.mjs (Blender + gltf-transform), check-assets.mjs, check-size.mjs,
                  bake-ghosts.mjs, track-preview.mjs (SVG top-down previews into docs/v2/tracks/)
public/game/    ships/ parts/ worlds/<id>/ ghosts/<trackId>.json  (committed build outputs)
e2e/              smoke.spec.ts (Playwright)
.github/workflows/ci.yml   netlify.toml   public/manifest.webmanifest   public/icons/*
```

**Dependencies to add:**
- `preact`
- `@preact/signals`
- dev: `@gltf-transform/core`, `@gltf-transform/extensions`, `@gltf-transform/functions`, `meshoptimizer`, `fake-indexeddb` (tests)

`@playwright/test` was added in M0.

Three.js ships `MeshoptDecoder` (`three/addons/libs/meshopt_decoder.module.js`). Do **not** add KTX2: ship textures are avoided by design (§M2), and the few world textures are WebP or procedural.

---

## 3. Contract changes (land in M1, extend per milestone)

```ts
// core/contracts.ts (additions/changes; keep v1 names where possible)
export type ShipId = number;                       // was 0|1|2|3 — 8 ships now (0 = player)
export type ShipClass = 'light' | 'balanced' | 'heavy';
export type PartSlot = 'engine' | 'booster' | 'stabilizer' | 'hull';
export type PartTier = 0 | 1 | 2 | 3;              // Stock, Mk II, Mk III, Prototype
export type AITier = 'rookie' | 'pilot' | 'ace' | 'legend';

export interface ShipStats {                        // replaces per-ship reads of CONFIG.* in physics
  topSpeed: number; thrustAccel: number; boostTopSpeed: number; boostAccel: number;
  boostCost: number; boostTime: number; steerRate: number; steerRateHighSpeed: number;
  lateralGrip: number; airbrakeGrip: number; energyMax: number; damageTakenScale: number;
  mass: number;                                     // relative, 1 = v1; used for ship–ship push + accel
}
export interface Loadout { chassisId: string; parts: Record<PartSlot, PartTier>; livery: ShipLivery & { decal: number } }
export interface ShipDefinition {                   // extended
  id: ShipId; name: string; isPlayer: boolean; gridIndex: number;
  pilotId: string; loadout: Loadout; stats: ShipStats;   // stats resolved once by ShipStatsResolver
  personality?: AIPersonality; tier?: AITier;
  livery: ShipLivery;                               // kept for v1 consumers (= loadout.livery)
}
export interface Assists { autoAccelerate: boolean; steering: 0 | 1 | 2; noKO: boolean; earlyBoost: boolean }

// Track features (authored tracks carry them; the seeded generator emits only 'corkscrew', 'dash', 'pit')
export type TrackFeature =
  | { type: 'corkscrew'; dStart: number; dEnd: number; turns?: number }
  | { type: 'jump'; dTakeoff: number; dLanding: number; kick: number }        // open-air gap: no surface, no rails
  | { type: 'pipe'; dStart: number; dEnd: number; radius: number; transition: number }
  | { type: 'loop'; dStart: number; dEnd: number; sideOffset: number }
  | { type: 'branch'; id: string; dFork: number; dMerge: number; points: [number, number, number][]; halfWidth: number }
  | { type: 'dash' | 'pit'; dStart: number; dEnd: number; lateralMin: number; lateralMax: number }
  | { type: 'ice'; dStart: number; dEnd: number; lateralMin: number; lateralMax: number; grip: number }
  | { type: 'gate'; d: number; period: number; phase: number; closedFraction: number }
  | { type: 'mines'; dStart: number; dEnd: number; count: number; drift: number };

export interface TrackDefinition {                   // content/tracks/<id>.json
  id: string; worldId: string; name: string; laps: number;
  points: [number, number, number][];               // closed centripetal Catmull-Rom control points (m)
  halfWidth?: number; bankFactor?: number; maxBank?: number;
  airGravityScale?: number;                         // Orbital Ring < 1
  features: TrackFeature[];
  devTime?: number;                                 // total 3-lap time of the dev ghost (filled by bake-ghosts)
}
// TrackData (v1) gains:
//   id, worldId, laps, features, airGravityScale,
//   branches: TrackBranch[], hazards: HazardDef[],
//   surfaceKindAt(u, lateral): 'road' | 'air' | 'pipe' | 'ice'
// project(pos, hintU, hintBranch?) → TrackProjection + { branch: string | null; kind: SurfaceKind }
// ShipState gains: branch: string | null; drafting: number (0..1); airborne: boolean; lapsDone mirrors stay in RaceManager.
```

**New events:**
- `ship:jump` and `ship:land` `{intensity}`
- `ship:draft` `{active}`
- `hazard:mine` and `hazard:gate` `{point}`
- `ship:ice` `{active}`
- `ui:navigate`, `ui:confirm`, `ui:back`
- `economy:credits` `{delta, total}`
- `progress:unlock` `{worldId}`
- `race:cupStandings`

---

## M0 — v1 wrap-up, CI and deploy plumbing — ✅ DONE (PR `v2/m0-wrapup`)

What M0 delivered, so later milestones can rely on it:

- **`CODEBASE.md`** is generated by `npm run codebase`, which now also includes `.github`, `e2e`, `netlify.toml` and the Playwright config. Regenerate it at the end of every milestone.
- **`netlify.toml`:**
  - build `npm run build` → `dist`, `NODE_VERSION = "24"`
  - `/assets/*` (Vite's hashed bundles) are cached `immutable`
  - `/game/*` is cached 1 h with stale-while-revalidate
  - `/index.html` is `no-cache`
  
  **All 2.0 game content (GLB models, audio, ghosts) goes in `public/game/`**, never `public/assets/`: those files are unhashed and would otherwise be cached forever. Deploy previews on PRs are confirmed working (e.g. `deploy-preview-1--machzero.netlify.app`).
- **`.github/workflows/ci.yml`** runs two required jobs on every PR and on `main`:
  - `verify`: typecheck, `npm test` (unit + headless sims), build, `npm run size`
  - `smoke`: Playwright on Chromium with SwiftShader, run against `vite preview`; the report is uploaded on failure
- **`.nvmrc`** is 24. The scripts `npm run size` and `npm run smoke` exist.
- **Size budgets** (`scripts/check-size.mjs`), per bundle:

  | Bundle | Budget | Size at M0 |
  |---|---|---|
  | App JS (our code + three.js) | ≤ 600 KB gz | 197 KB (game 53 KB, three.js 145 KB) |
  | Rapier chunk | ≤ 1.7 MB gz | 1,615 KB |
  | `public/game/` | ≤ 15 MB | empty |

  `rapier3d-compat` embeds its 3 MB WASM as base64. **Optional M1 task:** load Rapier's WASM as a separate `.wasm` file (non-compat `@dimforge/rapier3d` + `vite-plugin-wasm`, keeping Node/vitest working). That saves about 470 KB gz and allows streaming compilation, which is worth it for phones. Afterwards, lower the Rapier budget to 1.2 MB.
- **Chunks:** `vite.config.ts` splits `rapier` and `three` into their own chunks (`build.rolldownOptions.output.codeSplitting.groups`).
- **`src/core/features.ts`:**
  - flags `profiles`, `garage`, `worlds`, `tiers`, `music`, `touch`, `modes`, all `false` on `main`
  - `?features=all` / `?features=a,b` / `?features=none`
  - `isEnabled(name)`
  - tested in `src/core/__features.test.ts`
  
  Flip a default to `true` in the PR that completes that milestone.

## M1 — Architecture refactor: data-driven content, 8 ships, app flow, saves, settings, quality — ✅ DONE (PRs #3 M1a, #4 M1b, #5 M1c)

**As built** (read this before M2; the plan below is kept for reference):

- **Where things live:** `app/App.ts` (routes, the long-lived renderer, audio, input, save and settings) and `app/RaceSession.ts` (one disposable race). The menus are in `ui/` (Preact) and share `ui/tokens.css` with the HUD. Saves are in `save/` (`schema.ts`, `migrations.ts`, `SaveStore.ts`); settings are in `settings/` (`Settings.ts` signals and `QualityManager.ts`).
- **Flags:** `profiles` is **on** by default from M1c. `?features=none` still gives the v1 start-screen flow on the new core; in that flow nothing is written to the v2 save, so the v1 → 2 migration can still pick up the v1 record later.
- **Difficulty:** races use the **Rookie fit** (stock rivals, player at the back) until M5. `App.raceTier()` switches to the profile's tier when the `tiers` flag is on.
- **v1 record migration:** `machzero.recordLap` becomes the Classic record (`records.classic`) of an active profile named PILOT (Classic preset).
- **Ship LOD row:** not applicable until the M2 GLB ships (the procedural ships have no LODs). **M2 must add a `lod` field to `QualityProfile`.**
- **Quality:**
  - Auto uses the device hint, which is recomputed at each launch.
  - Otherwise a benchmark runs: High is measured, then Med once if High is under 50 fps; a slow Med settles at Low. The result is saved as `settings.detectedQuality`.
  - `?quality=low|med|high` overrides it for QA and isn't saved.
- **Settings UI:**
  - Music volume shows only with the `music` flag (M6).
  - `touchSteer` is stored but has no UI until M7.
  - Comfort colour-blind mode covers the energy bar; M7 extends it to track markers.
- **Not done in M0:** the optional separate-WASM Rapier task. The Rapier budget stayed at 1.7 MB until it was built on 2026-12-10 (below).
- **Built 2026-12-10 (branch `v2/rapier-wasm`): Rapier's WASM as its own file.**
  - **How:**
    - The app build and the dev server alias `@dimforge/rapier3d-compat` to `src/physics/rapierWeb.ts`, which re-exports the non-compat `@dimforge/rapier3d` of the same version, so the game's imports are unchanged.
    - A small plugin in `vite.config.ts` (`rapier-wasm`, not `vite-plugin-wasm`) serves the package's `import * as wasm from './rapier_wasm3d_bg.wasm'`. It exports live bindings that `init()` fills once it has fetched the file and instantiated it with the bindings' module as its only import.
    - Nothing is fetched or compiled before the first race (or the first-launch benchmark) creates physics, as with the compat `init()`.
    - The file compiles as it streams in where it is served as `application/wasm`, as on Netlify and `vite preview`. Elsewhere, such as a WebView with another type, it falls back to download-then-compile; the fallback was checked by serving it as `application/octet-stream`.
  - **Tests unchanged:** Vitest keeps the compat package in Node.
  - **`rapierSplit.test.ts`** checks three things:
    - both packages are at the same version;
    - their `.wasm` files are byte-identical, so the sims test the physics the app ships;
    - the plugin's way of instantiating matches what the bindings expect.
  - **Sizes:** Rapier 1,605.7 → **1,201.9 KB gzip** (JS 52.7 KB plus `.wasm` 1,149.1 KB), so 404 KB less to download.
  - **Budget:** `check-size` counts the JS and the `.wasm` together, against the planned **1.2 MB**. It fails if the `.wasm` is missing or Rapier's JS passes 100 KB gzip (the base64 back in the bundle). App JS is unchanged.
- **AI fix found by the 8-ship sim:** each AI keeps to its own side of the rival it avoids (`AIDriver`, avoidance block).
- **Input:** `InputManager` ignores key events whose event path contains `[data-ui-root]` or a text field. The menu UI handles its own keyboard focus; gamepad input reaches the UI through `App.navHandler`.


The biggest refactor, done first so every later milestone plugs into it. Split it into 2–3 PRs if large (1a contracts + stats + 8 ships; 1b app flow + saves + settings; 1c quality).

### M1.1 Per-ship stats
- Add `ShipStats` and `content/ships.ts` (chassis → class → base stats), `content/parts.ts` (slot × tier deltas, Appendix A) and `physics/ShipStatsResolver.ts` (`resolveStats(loadout) → ShipStats`, pure and unit-tested).
- `ShipController`: replace every per-ship `CONFIG.*` read (`TOP_SPEED`, `THRUST_ACCEL`, `BOOST_*`, `STEER_RATE*`, `LATERAL_GRIP`, `AIRBRAKE_GRIP`, `ENERGY_MAX`, damage) with `this.stats.*`.
- World constants (hover, magnet and respawn values) stay in `CONFIG`.
- The COMET/Balanced stock stats **equal v1 constants exactly**, so every v1 test must pass unchanged. That is the refactor's proof.
- Ship–ship collisions: collider density ∝ `mass`.
- Energy: replace `CONFIG.ENERGY_MAX` everywhere, including the HUD bar and AI pit logic, with `ship.def.stats.energyMax`.

### M1.2 Eight ships
- `ShipId: number`.
- `SHIP_ROSTER` moves to `content/pilots.ts` and is built from a race setup (player loadout + 7 rival pilots at tier-appropriate parts).
- The track generator builds **8 grid slots**: 4 rows × 2 staggered, 12 m apart. The player starts P8 on Rookie, P5 otherwise.
- Update the HUD standings (8 rows), the minimap dots and the results table.
- Physics performance: 8 ships × 120 Hz × 4 rays. Measure; the v1 budget was 0.19 ms per step for 4 ships.

### M1.3 App flow and RaceSession
- `src/app/App.ts` replaces the body of `main.ts`. It holds a scene state machine: `boot → profileSelect → mainMenu → (worldMap | garage | timeTrialSelect | settings) → loading → race → results → …`.
- `RaceSession` owns track, physics, graphics scene contents, drivers, `RaceManager`, HUD and audio bindings for one race, with a full `dispose()`.
- Keep one `WebGLRenderer` and `GraphicsSystem` for the app's lifetime; add `GraphicsSystem.clearRace()`.
- Rapier world: create and `free()` per race.
- Verify there are no leaks by starting and quitting 10 races in a vitest loop with node-safe systems, and in the browser with `renderer.info.memory`.
- The v1 flags `?autopilot=1`, `?debug=1` and `?seed=N` keep working. `?seed` starts a Bonus Track race directly.

### M1.4 UI shell (Preact + Signals)
- `src/ui/` with the `ProfileSelect`, `MainMenu` and `Settings` screens, plus placeholders gated by feature flags for the rest.
- All menus are fully navigable by keyboard, gamepad (reuse `InputManager.consume` menu actions) and touch.
- Neon style shared with `hud.css` (extract tokens into `ui/tokens.css`).
- The in-race HUD stays as v1 direct DOM.

### M1.5 Saves and settings
- `save/SaveStore.ts`: key `machzero.save`, shape `{ version, profiles[], activeProfileId, settings }`. Ordered migrations `migrations.ts` (`v1 → 2`: import `machzero.recordLap` as `records.classic`).
- Wrap all storage in try/catch; fall back to in-memory with a one-time toast.
- Export/import JSON through a file download and a file input.
- `settings/Settings.ts` holds signals for volumes, reduced motion, colour-blind mode, large text, key bindings, quality preset and touch layout.
- **Tests:** round-trip, each migration, corrupt data → safe defaults, quota errors.

### M1.6 Quality presets

| Setting | Low | Med | High (= v1) |
|---|---|---|---|
| Render scale (× devicePixelRatio, capped) | 0.75 × 1 | 1 × 1.5 | 1 × 2 |
| MSAA scene pass | off | 2× | 4× |
| Bloom resolution | ¼ | ½ | ½ |
| Radial speed blur | off | 6 taps | 10 taps |
| Chromatic aberration | off | on | on |
| Shadows | off | ships only, 512 | ships only, 1024 |
| Scenery density | 35% | 70% | 100% |
| Particles / speed lines | 30% | 60% | 100% |
| Ship model | LOD1 | LOD0 player, LOD1 rivals | LOD0 |
| Draw distance (fog) | shorter | medium | v1 |

- `QualityManager.detect()`: iOS/Android or ≤ 4 cores → start at Low. Otherwise run a 2 s title-screen benchmark: under 50 fps on High steps down, and it repeats once.
- **Reduced motion** is applied on top of any preset.
- `PostFX` and `Effects` expose `setQuality(q)`.

**M1 done when:**
- All v1 tests pass (stats parity).
- A new 8-ship sim finishes on the v1 seed track.
- Profiles persist across reloads.
- Settings apply live.
- The smoke test passes.
- Menus work by keyboard, gamepad and touch.
- Flags keep the unfinished garage and world map hidden on `main`.

---

## M2 — Blender ships, parts, garage, livery editor — ✅ DONE (PRs #6 M2a, #7 M2b)

**As built** (read this before M3; the plan below is kept for reference):

- **Assets:** `npm run assets` runs the scripts in `blender/` and then glTF Transform (dedup, weld, meshopt with quantisation) into `public/game/`. Sizes: ships ≈ 48–50 KB each, `parts.glb` 84 KB, 377 KB in total. LOD0 is ≈ 3.1k triangles, LOD1 ≈ 0.85k.
  - `scripts/check-assets.mjs` runs inside `npm test`.
  - Meshopt quantisation puts the dequantisation scale and offset on the **node transform**. Clone the LOD node with its transform; never reset it.
- **Runtime:**
  - `assets/AssetLoader.ts` loads the GLBs when the `garage` flag is on (it is on by default from M2b). If loading fails, the procedural v1 ships are used.
  - `graphics/ShipAssembly.ts` clones the chassis, bolts the parts to the sockets, and applies livery materials with 6 procedural decals (body coordinates in `COLOR_0`). `setLivery()` recolours in place.
  - `ShipModel` takes an optional assembled ship and keeps v1's motion and effects.
  - **LOD is picked in `GraphicsSystem.addShip` by preset** (High LOD0; Med LOD0 for the player, LOD1 for rivals; Low LOD1). There is no `lod` field on `QualityProfile`.
- **Economy** (`content/economy.ts`): payouts × tier multiplier (every place pays, rounded to 10), plus `settleRace`, `buyPart`, `equipPart` and `selectChassis`. These are pure and unit-tested.
  - Chassis are free.
  - Buying pays, owns and fits the part. Owned parts refit for free. Nothing can be sold.
  - The App pays at `race:results` and emits `economy:credits {delta, total}`; the HUD results screen shows it.
- **Garage** (`ui/screens/Garage.tsx`, route `garage`): tabs SHIP / ENGINE / BOOSTER / STABILIZER / HULL / PAINT.
  - Hovering or focusing an option previews it on the turntable and as ghost stat bars. Stat bars come from `ui/garageModel.ts` (5 bars, normalised over every class × part combination).
  - A confirm dialog (Escape or B cancels) guards purchases. Locked tiers say how many credits are missing.
  - **Turntable:** `graphics/ShipPreview.ts` is drawn by `GraphicsSystem` into the stage element's rectangle with a scissor viewport. **While the garage is open the race backdrop is not rendered** (the garage is a dark studio), which halves the GPU cost.
  - Replaced turntable ships are disposed only after the new one has rendered, so shader programs aren't recompiled on every hover.
- **Livery editor:** 8 curated neon swatches plus a full-saturation hue slider for body, trim and glow; 6 decals; a FACTORY COLOURS reset.
- **Menu fix found by a flaky e2e:** profile changes no longer rebuild the race in the background (that froze the menus for 5.6 s on SwiftShader). Races are built in `startRace`, behind the loading screen, after one paint. The menus e2e asserts that no main-thread task is ≥ 2 s.
- **Tests:** whole-race sim files set `vi.setConfig({ testTimeout: 300_000 })`. These are wall-clock allowances for busy machines; the assertions are unchanged.
- **Deviation:** `worlds` stays **off**. It would only show a "coming soon" placeholder until M3 builds the world map, so M3 turns it on.

### M2.1 Asset pipeline

```
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P blender/ships/build_ships.py -- --out public/game/ships
```

- The pipeline is wrapped by `npm run assets` (`scripts/build-assets.mjs`): it runs each Blender script, then optimises every GLB with gltf-transform (`dedup`, `weld`, `quantize`, `meshopt`) and prints sizes.
- Committed GLBs are the source of truth for the web build. CI does **not** run Blender, but `check-assets.mjs` validates the committed files.

**Blender script conventions** (`blender/lib/common.py`):
- Deterministic: no unseeded randomness. Blender 5.2 LTS. Metric units; 1 BU = 1 m.
- **Nose along Blender +Y**, up +Z. The glTF exporter converts this to Y-up with the nose at −Z, which matches v1's ship frame (forward −Z).
- **No textures.** Materials are named by role, and `ShipAssembly` replaces them at runtime:
  - `livery_primary`, `livery_secondary`: MeshPhysicalMaterial tinted from the livery.
  - `glow`: emissive HDR at the livery glow colour, driven by throttle and boost as in v1's `ShipModel`.
  - `metal`, `glass`, `dark`.
  - Decals are baked as vertex-colour masks: `COLOR_0` channels select the decal pattern.
- **Sockets:** empties named `socket_engine`, `socket_booster_L`, `socket_booster_R`, `socket_stabilizer`, `socket_hull`, `socket_exhaust_L`, `socket_exhaust_R` (effects anchor there), `socket_camera` (optional chase offset).
- **Two LODs per ship:** `<id>_LOD0` ≤ 12k triangles, `<id>_LOD1` ≤ 4k. Parts ≤ 1.5k triangles each, in `parts.glb` named `engine_t0..t3`, `booster_t0..t3`, `stabilizer_t0..t3`, `hull_t0..t3`, with class-specific variants where needed (`hull_t2_heavy`).
- **Size:** the hull fits inside SHIP_LENGTH × SHIP_WIDTH × SHIP_HEIGHT scaled by class (Light 0.9, Heavy 1.12). The physics collider stays a cuboid resized from class dimensions (add them to `content/ships.ts`).

**Blender MCP (optional, for iteration):** the add-on was updated to protocol 11 on 2026-09-29. Start it with Blender → Preferences → Add-ons → enable **MCP for Blender** → *Start MCP Server*. Use `mcp__blender__execute_blender_code` to run the same `blender/` scripts live and `get_viewport_screenshot` to review shapes. Commit only the script changes, never `.blend` binaries.

`scripts/check-assets.mjs` uses `@gltf-transform/core` in Node. It checks:
- the expected node and socket names exist;
- the triangle budgets;
- the material role names;
- the nose direction (the hull's bounding box is longer toward −Z);
- file size ≤ 400 KB per ship and ≤ 600 KB for `parts.glb`.

It runs in `npm test` through a vitest wrapper, so CI enforces it.

### M2.2 Runtime
- `assets/AssetLoader.ts`: GLTFLoader + MeshoptDecoder, promise cache, progress events for the loading screen.
- `graphics/ShipAssembly.ts`: clones a chassis, attaches the part meshes at sockets, applies livery materials and picks the LOD by quality.
- `ShipModel` (v1, procedural) is kept as a **fallback** if loading fails and for headless contexts. Refactor it to accept an assembled `Object3D` while keeping its v1 behaviour: bank, hover bob, flaps from airbrake inputs, glow driven by throttle and boost, flicker and destroyed.
- `Effects` reads exhaust positions from the sockets.

### M2.3 Garage and livery editor (Preact)
- **Garage:** chassis carousel (3D turntable in a dedicated small render using the shared renderer and scissor viewport), 4 slot tabs, tier cards with price and owned/equipped state, stat bars with a before/after ghost bar, a purchase confirm dialog and the credit balance.
- **Livery editor:** 3 colour pickers (curated neon swatches plus a hue slider suitable for kids) and 6 decal patterns, with a live turntable preview.
- Economy rules are in `content/economy.ts` (prices, payouts, tier multipliers). The garage can't sell parts, which keeps things simple for kids.

**M2 done when:**
- All 6 ships and 16 parts render correctly on Low, Med and High.
- Purchases persist.
- Stats change race behaviour: the sims show a Prototype-engine ship's top speed is higher.
- `check-assets` passes.
- Assets fit their budgets.
- The garage and world map are enabled on `main` (flags on).

---

## M3 — Track framework + Neon Bay + Sunset Mesa — ✅ DONE (PR #9)

**As built** (read this before M4; the plan below is kept for reference):

- **Track sources:** `track/TrackSource.ts` (`{ kind: 'seeded' | 'authored' }` → `BuiltLayout`) feeds one `buildTrack` in `TrackGenerator.ts`. `generateTrack({ seed })` is unchanged for the v1 / Bonus Track and produces the identical seed-7331 track. `TrackData` gained `id`, `worldId`, `name`, `laps`, `features`, `jumps`, `airGravityScale`, `surfaceKindAt()` and `safeRespawnU()`; `corkscrew` is now nullable (the first corkscrew).
- **Authoring:** tracks are designed as turtle segments (straights and arcs with end elevations) in `scripts/track-design.mjs` (`npm run tracks:design`), which solves two marked straights so the loop closes exactly and writes `src/content/tracks/<id>.json` (control points + features in metres). Validate with `npm run tracks:check`; `npm run tracks:preview` writes `docs/v2/tracks/<id>.svg` (plan by elevation, gaps dashed, features, elevation profile). `track/TrackValidate.ts` checks radius, clearance, elevation, start straight, feature overlap, straights under corkscrews/jumps (plus a 250 m run-out after each landing) and a 30–45 s lap estimate.
- **Jumps** (`track/features/jump.ts`): the builder adds a quadratic kicker (`kick` m over 60 m) and bends the centerline through the gap along the flight path of a ship at `designSpeed` (default **95 m/s**, so every racing speed flies at or above it), then blends back over 110 m. The displacement is applied to the fine spline samples before arc-length resampling, so frames/project()/AI need no special cases. Gaps snap to frame samples; deck, slab, rails and collision are swept per road section, with end caps, lip lights and accent chevrons on the ramp.
- **Jump physics** (`ShipController`): no hover spring over a gap; air gravity × `airGravityScale`; a jump lasts until the hull is back in hover range (rays that see the deck from metres up must not engage the magnetic lock — that held boosted ships in a slow damped glide); `ship:jump` / `ship:land`; `lastValidU` is never a gap position and respawns near a jump go to the landing side.
- **AI:** corkscrews and jump approaches are driven near the centre; the AI no longer boosts below its pit threshold unless the pit is within reach (a boost-happy Light ship chained boosts to 26 energy and one collision destroyed it).
- **Worlds:** `content/worlds.ts` (5 worlds, palettes, `built`), `content/tracks/` (Neon Bay 4.2 km, Sunset Mesa 4.36 km with 2 jumps). Profiles store `world`; `?world=<id>` overrides it for QA. Menu: **WORLDS** → `ui/screens/WorldSelect.tsx` (mini maps, gimmick, best lap, locked cards for worlds 3–5); RACE goes to the last world. Records are keyed by track id.
- **Themes:** `graphics/themes/` (`WorldTheme` interface; `neonBay.ts` is v1's Environment plus Blender landmarks; `sunsetMesa.ts`). `GraphicsSystem.setWorld()` swaps sky/fog/lights/scenery; `setWorldProps()` takes `public/game/worlds/<id>/props.glb` (loaded by the App; procedural fallback). Track neon colours come from the world palette. Heat shimmer is a PostFX pass on Med/High, off with reduced motion.
- **Props:** `blender/props/build_props.py` (`npm run assets -- props`): baked vertex colours, flat-shaded, roles `sandstone`, `chrome`, `dark`, `neon`, `foliage`. Quantisation can move a prop's mesh to an unnamed child node — always use the subtree's `matrixWorld`. Neon Bay 28 KB, Sunset Mesa 72 KB; `check-assets` validates them.
- **Tests (M3):** authored-track tests, jump hold sim (2 jumps × 4 speeds × 3 lines + a missed jump), corkscrew hold on the v1 seed and Neon Bay, world race sims. **Deviation (user decision):** keep every test fast, so the world sims run the Rookie and Legend fits per world (the v1 seed sims cover Pilot) instead of 4 tiers; the full `npm test` runs in ~14 s locally. Visual checks are left to human playtesting.


### M3.1 Authored tracks
`track/TrackSource.ts` defines `TrackLayoutSource = { kind: 'seeded', seed } | { kind: 'authored', def: TrackDefinition }`. Refactor `generateTrack` into two steps:
1. `layoutFrom(source)`: points → curve → resample → differentials. The seeded source reuses `TrackLayout.createLayout`; the authored source builds a centripetal Catmull-Rom directly from `def.points`.
2. `buildTrack(layout, features)`: frames → sweep → collision → zones → grid. This is the existing v1 pipeline, generalised.

**`TrackValidate.ts`** runs in tests and in `npm run tracks:check`. It checks:
- minimum radius ≥ 60 m (≥ 45 m allowed inside a `loop`);
- 3D clearance ≥ 12 m between non-adjacent sections (overpasses and loops);
- elevation stays within the world's bounds;
- features don't overlap each other or the start and pit areas;
- lap length gives the target lap time.

`scripts/track-preview.mjs` writes an **SVG top-down plus elevation profile** per track to `docs/v2/tracks/` for review.

### M3.2 Gimmick features
- **Corkscrew:** generalise v1's `corkscrewRoll` to `turns` and to any authored range.
- **Jump (air section):**
  - No surface or rails between `dTakeoff` and `dLanding`. The sweep skips those rings and the collision meshes stay open.
  - A ramp `kick` raises the takeoff lip. The centerline continues through the gap as a ballistic-ish arc, so `project()` and the AI still work.
  - Physics when airborne: gravity `−sample.up × MAGNET_G × airGravityScale`. v1's air branch already pulls toward `sample.up`; add the scale.
  - Landing: the spring catches the ship, and `ship:land` fires with intensity from the normal speed.
  - A missed landing falls into the respawn net. That is by design, not a bug.
  - The sims allow one respawn per jump for the **erratic** personality only. Every other ship must clear every jump.
- **Pipe:**
  - The cross-section transitions from ribbon to half-pipe to a full circle of radius `R` (≈ 9 m) over `transition` metres, then back.
  - Inside the pipe there are no rails. `project()` returns `lateral = R·θ` (θ is the angle from the floor, wrapping ±πR) and `height = R − radial distance`, and adds `kind = 'pipe'`.
  - Physics needs little change, because hover rays follow the ray normal and v1's magnet lock plus velocity transport already hold on curved surfaces. Only the respawn lateral check is disabled for `kind = 'pipe'`.
  - Graphics adds interior neon rings. The AI steers to a target θ, and the racing line may climb the walls.
  - **Hold test:** as with v1's corkscrew test, drive the pipe at θ ∈ {0, ±60°, ±120°, 180°}.
- **Loop:**
  - The centerline forms a vertical loop with `sideOffset` so the exit passes beside the entry. RMF frames with bank forced to 0.
  - Validate 3D clearance. The magnet lock holds the ship at speed.
  - Speed-floor safeguard (arcade): inside a loop, forward speed is floored at 55 m/s so a stalled ship can't fall off the top.
  - **Hold test:** 5 lateral offsets, as in `corkscrew.sim.test.ts`.
- **Branch (split path):**
  - A second centerline between `dFork` and `dMerge`, swept and collided like the main track, with a divider wall at the fork.
  - `TrackQuery` gains a branch-aware `project(pos, hintU, hintBranch)`. Branch distance maps linearly onto main-loop `u` over `[dFork, dMerge]`, so `trackU` and race progress stay one-dimensional.
  - `ShipState.branch` is set by physics when the projection prefers the branch.
  - The AI chooses per tier and personality: Rookie always safe; Legend takes the shortcut unless low on energy; erratic 50/50.

### M3.3 World themes (graphics)
- Refactor `Environment.ts` into `graphics/themes/*.ts`. Each theme exposes `WorldTheme { sky, fog, lights, palette, trackPalette (neon strip colours), buildScenery(track, quality), update(camera, t), dispose }`.
- Track neon colours come from the theme; `TrackMesh` takes a palette parameter instead of hard-coded `PALETTE`.
- Scenery combines instanced procedural geometry with Blender prop GLBs (`blender/props/build_props_<world>.py`, ≤ 2.5 MB per world including everything). Everything stays outside the ~80 m track corridor (v1 skyline logic).
- **Neon Bay:** rebuild v1's look on an authored track with the corkscrew, and remaster the skyline with Blender props.
- **Sunset Mesa:** gradient sunset sky with airbrush bands, sandstone mesas (Blender props), chrome pylons, retro billboards (procedural neon text), heat shimmer (Med/High only) and 2 jumps.

**M3 done when:**
- Both worlds are playable via a feature-flagged world select.
- The sims pass on both tracks × 4 tiers, and the jump and corkscrew hold tests pass.
- SVG previews are committed.
- The Bonus Track (seeded) still works.

---

## M4 — Cryo Station, Jade Ruins, Orbital Ring + hazards — ✅ DONE: M4a (#13), M4b (#14), M4c (#20)

**Design decisions (grilling session with the user, 2026-10-04 — settled, don't re-open):**

- **Order and PRs:** M4 before M5, as three stacked PRs: **M4a** Cryo Station (adds the hazard framework, `HazardPolicy` and ice), **M4b** Jade Ruins, **M4c** Orbital Ring. M4's world sims use the existing Rookie and Legend fits (as in M3); the 5 tracks × 4 tiers matrix moves to M5.
- **HazardPolicy before tiers:** part of the race setup, default `normal`; `?hazards=rookie` turns the Rookie rules on for QA. M5 sets it from the Rookie tier, and M7's No-KO assist sets it too.
- **World locks:** every built world is selectable in M4. The top-3 unlock rule arrives with M8's World Tour.
- **Full-pipe (Cryo):** a real closed tube, not a rolling ribbon. About 500 m, gently curving, the tube's circumference about the track width (≈ 8–9 m across); entry and exit blend over ≈ 80 m with the road edges curling up into the tube. Inside it, the lateral offset becomes an angle θ around the tube, the hover rays aim at the tube wall, and the corkscrew's magnetic hold keeps the ship on any wall at any speed. The camera rolls with the ship. Ice patches appear inside the pipe and on the main road. The pipe hold test (θ sweep) is written first.
- **Split path (Jade):** a real branch. A second swept section leaves at a fork and rejoins the main loop; each ship's progress maps back to main-loop `u`, so positions, laps, AI and respawns keep working. The shortcut saves ≈ 1.5 s per lap when driven cleanly. It is half-width with rails on one side only. Falling off it respawns you on the shortcut (≈ 3 s lost).
- **AI shortcut choice:** Rookie never, Pilot ≈ 30%, Ace ≈ 60%, Legend always unless a gate is closing; PIXEL (erratic) picks at random and the aggressive pilots lean towards it. Choices come from a fixed seed so the sims are reproducible.
- **Stone gates:** on the main road they slide across **half** the width, alternating sides, so there is always a way through. One gate can close the **whole** shortcut.
- **Loop (Orbital):** built from the centre line, nudged sideways so it doesn't cross itself; the magnetic hold keeps the ship on at **any** speed (no minimum speed). Low-g jumps use `airGravityScale` 0.35.
- **Debris:** solid kinematic obstacles on **every** preset (Low only draws simpler meshes), so the game plays the same on every device and the sims match.

**M4c, Orbital Ring: design decisions (grilling session with the user, 2026-11-01; settled, don't re-open).** These add to the 2026-10-04 decisions above (loop at any speed, low-g 0.35, Lissajous mines, solid debris on every preset).

- **Shape:** one loop-the-loop about 30 m tall, 2 low-gravity jumps, the pit strip and dash plates as usual, a lap of about 38–42 s at Pilot pace.
- **Mine hit** (`hazard:mine`):
  - Normal rules: a sideways and upward knock plus `CONFIG.MINE_DAMAGE` = **8 energy** (about a medium wall hit at the halved damage rates from PR #18).
  - Rookie rules (`HazardPolicy`): no energy loss, velocity × 0.85, as for the stone gates.
  - The mine reappears 6 s later. Mines are sensors on the hazard clock (`PhysicsSystem.hazardTime`), so the sims are deterministic.
- **Layout:** two mine fields of 4–5 mines each and one debris field (a broken satellite section). **There is always a clear lane through** (the stone-gate rule).
- **AI:** steers round mines and debris from the hazard timeline (`hazardClock`). Rookie CPUs keep a wider margin.
- **Shared mine code:** the mine (pose, collider, hit handling, visual) is written so the **Drop Mine** item (§P below) reuses it: the same hit effect and visual, with a different spawn and lifetime.

**As built — M4a, Cryo Station** (read before M4b):

- **Pipe geometry** (`track/features/pipe.ts`): one parameter, `curl` ∈ [0, 1] per frame sample, bends the cross-section onto an arc of curvature `curl·π/W` centred on the centreline. `curl` 1 closes the deck into a tube of circumference 2W (radius ≈ 4.46 m). Arc length is preserved, so `lateral` stays the position around the tube everywhere (±W is the top seam). The `pipe` feature is `{ dStart, dEnd, transition }` (the unused `radius` field was dropped from the contract). Bank fades out with the curl (`buildFrames` takes the curl array).
- **Queries:** `FrameSet.curl`; `TrackQuery.project()` un-curls the point (lateral = arc position, height along the curled normal) and returns `surfaceUp`, the true surface normal, which includes the along-track pitch where the curl changes. New `TrackData.surfacePoint(u, lateral, out, outUp?)`, `pipes` (`uStart/uEnd/uClosedStart/uClosedEnd`), `gripAt(u, lateral)`; `surfaceKindAt` returns `pipe` / `ice`.
- **Mesh and collision:** `SweepFrames.curl` plus `splitByCurl()`. The flat deck and slab stop where the curl starts; the curled stretch is a subdivided frosted-glass deck (`TrackPipeGlass`, transparent, double-sided) with light rings round the closed part; rails sink into the deck as the tube closes and end flush at curl 0.85 (no blunt rail ends). The collision surface uses 40 pieces across inside pipes.
- **Physics** (`ShipController`): hover rays, magnet gravity and the magnetic lock needed no change (gravity always points into the surface). New: `sampleUp` = `surfaceUp`; **pipe magnetism** (`physics/PipeCompensation.ts`) yaws heading and momentum by the extra geodesic curvature of the constant-lateral line caused by the curl *changing*. It is tabulated per track, and is zero inside the closed tube, so bends stay the player's to steer. **Seam guard:** from 60 m before the tube opens, ships within 4.5 m of the top seam are eased down the wall at up to 70 m/s², because the deck splits there and the rails come back.
- **Ice:** `ice` features (lateral band, `grip` 0.3) multiply grounded lateral grip; `ship:ice { active }` on entry and exit. Glossy pulsing decals; Rookie races pulse harder.
- **HazardPolicy** (`core/hazards.ts`): `normal` / `rookie` (telegraph ×2, no damage, hit speed ×0.85). It is in `RaceSetup.hazards`, passed to `PhysicsSystem.create(…, { hazards })` (M4b/M4c consume it) and to the track build (`telegraphScale`). `?hazards=rookie` forces it for QA.
- **AI:** aims at `track.surfacePoint` (the curled wall inside the pipe); lines inside a pipe stay within ±9 m (off the seam); ice in the next 140 m that leaves a lane is steered round with a 2.5 m margin; curves on ice are planned at half the lateral budget; on ice the target lateral moves slowly (steady line).
- **Track:** `cryo-station.json` (3,653 m, ~31 s/lap): a 560 m pipe (80 m transitions) through a 420 m-radius 50° bend, and 3 ice patches (back straight, inside the pipe on the left wall, long straight). `TrackValidate` checks pipes (plan radius ≥ 300 m, transition ≥ 60 m, closed ≥ 150 m); the preview draws pipes and ice.
- **Theme** (`graphics/themes/cryoStation.ts`): aurora night sky (two drifting curtains, stars), moonlit snowfield, a ring of jagged ice peaks; Blender props (`build_cryo_station`, role `ice` added): 3 ice spires, 2 glacier shelves, a CRT control tower, a research dome and neon masts lining the track; 1,408 tris, 46 KB.
- **Tests:** `sim/pipe.hold.sim.test.ts` (5 lines up to 154° up either wall × 70 and 125 m/s, plus a 1¾-turn spiral: height and axis error < 0.6 m, hull aligned, never airborne, no respawn), `sim/cryo-station.sim.test.ts` (Rookie and Legend fits), pipe geometry unit tests, the hazard policy and URL flag.
- **Deviation:** the frosted glass is faked (a transparent standard material) on every preset. Real transmission would add a render pass that the custom MSAA/post chain does not support yet. Revisit with M8 polish if the user wants it.

**As built — M4b, Jade Ruins** (read before M4c):

- **Split path contract** (`core/contracts.ts`): `TrackBranch` (`uFork/uMerge`, `length`, `halfWidth`, `side`, `overlapFork/overlapMerge`, `samples`, `sampleAt(s)`, `surfacePoint(s, lat)`, `progressU(s, lateral?)`, `sAtProgress(u)`, `openEdge`); `TrackData.branches`; `ShipState.path` (null = main loop) and `pathS`; `TrackProjection.path/pathS`; `project(pos, hintU, hintPath)`; `surfaceKindAt`/`gripAt` take the path. The `branch` feature is `{ id, dFork, dMerge, points, halfWidth, side, openFrom?, openTo? }`, the `gate` feature `{ d, branch?, period, phase, closedFraction, span: left|right|full }`.
- **Branch geometry** (`track/features/branch.ts`, `BuiltBranch`): an open centripetal Catmull-Rom from the design points, resampled every ~1.5 m. It starts and ends beside the main centre at `side·(W − w)` with the main heading, so it overlaps that half of the main deck until the centrelines are `W + w + 2·rail` apart (`overlapFork/overlapMerge`, `dSepFork/dSepMerge`). **Over the overlaps the branch lies on the main deck's surface and takes its normal** (the main road is straight there but keeps some smoothed bank from the corners either side, up to ~5° on Jade, which left a 1.1 m step at the shortcut's edge before this), then eases onto its own centreline and bank over 60 m. Race progress is the main projection through the overlaps and linear in between (monotonic), plus a **lateral term** through the overlaps (`progressU(s, lateral)`), so it is continuous for a ship that changes road anywhere across the deck.
- **Projection** (`TrackGenerator.projectWithBranches`): stays on the hinted road while the point is on it (|lateral| ≤ w + 0.5, height −3..12); otherwise main, then any branch it is on; a falling ship keeps its hinted road, so the respawn puts it back on the shortcut (`ShipController` remembers `lastValidPath/S`). Branches have no twist, pipe magnetism, seam guard, dash plates or pit.
- **Mesh and collision** (`TrackMesh`): the main rail on the shortcut's side is cut from the fork to the separation and from the separation to the merge; the branch deck (polygon offset over the main deck), slab, inner rail after separation, outer rail except over the open edge, neon; a crash-barrier **nose** capping the two rail ends at the separation (its back face at the separation, so it never reaches into either road).
- **Authoring** (`scripts/track-design.mjs`): `branches: [{ id, side, halfWidth, segments }]`, with `fork` and `merge` markers on flat main straights. The branch is its own turtle walk from main(fork) + right·side·(W − w), closed onto the merge by two `adjust` straights; its arcs must sum to the main heading change. `gate` and `open` features on main or branch segments. `TrackValidate` checks the main road is straight over both overlaps, the branch radius and elevation, and that once separated the branch keeps a rail's width from every main section (or 12 m of height). Previews draw the branch at its width with the open edge dashed red and the gates; the HUD minimap draws it thinner.
- **AI routes** (`track/TrackRoute.ts`): a route is the main loop, or fork → branch → main round to the fork, in route metres. `shipR(path, u, pathS)` (NaN when the ship missed the shortcut it meant to take), `curvatureAt`, `surfacePoint`, `halfWidthAt`, `pathAt`, `mainUAt` (main-loop features are skipped on a branch) and `lateralShift` across the fork and merge. `AIDriver` scans curvature, aims and sizes its line along its route; moves to the shortcut's side over the last 160 m before the fork; compares rivals on the same road (or sharing a deck in an overlap). **Route choice** once per approach, 300 m before the fork, from a separate rng stream: `shortcutOdds` = Rookie 0, Pilot 0.3, Ace 0.6, Legend 1; PIXEL 0.5; aggressive +0.2 (M5 replaces the table). Every tier skips the shortcut if its gate will be shut on arrival. The tier is the ship's `def.tier` (the race's rival fit), so **with the `tiers` flag off every rival is Rookie and none takes the shortcut on main until M5**.
- **Stone gates** (`track/features/gate.ts`): `buildGates(track)`, `gateClosure(g, t)` (shut for `closedFraction·period`, sliding over 0.6 s at each end), `gateWarning`, `gateBlocksDuring`, `gatePose`. Half gates slide in from out of the temple wall on their side; the shortcut's full gate drops like a portcullis. **Physics**: kinematic slabs in the RAIL group posed each step from `PhysicsSystem.hazardTime` (physics seconds since `resetTime()`, which `RaceSession` calls on every reset); gate colliders are told apart from rails by handle. A hit is a rail-like bounce; under a damaging policy it drains energy like a rail, otherwise no energy loss and velocity × `hitSpeedScale` once per hit (1 s per ship and gate); `hazard:gate { shipId, gate, point }`. **Visual** (`gateVisual.ts`, `TrackData.animateHazards(t)`, `FrameContext.hazardTime`): a doorway (pillars outside the rails, lintel 15 m up), the stone slab and glyph bands that pulse through the warning (1.5 s × `telegraphScale`) and glow solid while shut. **AI**: gates in the next 240 m that will be shut in a ±0.4 s window around arrival push the line to the open half (3 m margin); a shut full gate caps speed to arrive once it has opened. The AI reads the physics clock (`new AIDriver(…, { hazardClock })`).
- **Track:** `jade-ruins.json` (4,873 m, ~41.3 s/lap): the main road swings out round the temple through three half gates (left, right, left on the return straight); the 1,158 m shortcut (half width, 12.8% shorter than the 1,328 m it skips, a 160 m open edge over the ravine, one full gate) saves ≈ 2.0 s at 90 m/s, ≈ 1.4 s at racing pace.
- **Theme** (`graphics/themes/jadeRuins.ts`): misty dusk sky (amber haze, low sun, drifting mist, early stars), jungle floor with a river sheen 80 m below the deck, 420 giant trees (trunks plus crowns of crossed alpha-tested leaf cards, instanced), 34 holographic glyph panels beside the road, 1,800 fireflies (off with reduced motion: `WorldTheme.setReducedMotion`), and Blender props (`build_jade_ruins`): 2 stepped temples, 3 columns (2 ruined), a guardian statue, 2 giant ferns; 1,744 tris, 46 KB. The smaller ruins stand on instanced karst rock pillars rising to just below the deck. Scenery corridor tests include the branch (`trackPlan`).
- **Tests:** `track/__tests__/authored.test.ts` (split path: decks meet, progress monotonic and continuous at any lateral, project keeps and switches road, rails open only where the shortcut leaves and rejoins, nose position), `route.test.ts`, `gate.test.ts`, `sim/branch.hold.sim.test.ts` (shortcut at 70 and 125 m/s, stays on main, off the open edge respawns on the shortcut where it left, time saved, a Legend AI takes it when the gate will be open and skips it when shut, a Rookie never), `sim/hazards.sim.test.ts` (gate hit and policy, open half clear, same race twice gives identical standings), `sim/jade-ruins.sim.test.ts` (Rookie and Legend).
- **Deviations:** gate damage reuses the rail-impact damage (no separate constant); the warning glow is on the slab's glyph bands rather than a separate light.

**As built — M4c, Orbital Ring** (read before §P):

- **Loop geometry** (`track/features/loop.ts`): the authoring tool writes the loop into the control points: `P(t) = P0 + f·(A·t + R·sin θ) + up·R·(1 − cos θ) + r·S·σ((t − e)/(1 − 2e))`, θ = 2π·σ(t), σ = smootherstep, 30 m tall (R = 15), advance A = 40 m, side offset S = 38 m (`LOOP_MIN_SIDE` = 32: both decks plus rails and a 2 m gap), with the side shift eased over the middle 70% only (`LOOP_SIDE_EASE` 0.15) so the climbing and descending legs never cross. The segment is `{ loop: { side, advance?, height? }, y }`; the feature is `{ type: 'loop', dStart, dEnd, sideOffset }`; `TrackData.loops` (u ranges).
- **Frames** (`TrackFrames`): the rotation-minimising frame has a holonomy of 2π·sin(lean) round a side-shifted loop, which would leave the deck rolled after it. Inside a loop the frame is built about the loop's axis (right = entry right less its along-track part, up = right × forward), and the transport re-seeds from it on exit. Bank is zeroed inside loops before smoothing and faded out over 60 m either side (the loop's lateral curvature had leaked ~0.1 rad of bank into the straights).
- **Loop magnetism** (`physics/LoopCompensation.ts`, shared table code in `physics/lineTables.ts`): a constant-lateral line across the twisting, sliding deck is not a geodesic, so heading and momentum yaw at the line's geodesic curvature (as for the corkscrew and the pipe), tabulated per track per loop (samples × 1 m of lateral) **for the line the hull actually flies**, HOVER_HEIGHT above the true deck normal. Measuring it on the deck left a ~2 m error (the 1/(1 − h·κn) stretch and h·dτ/ds yaw of hovering above a concave twisting deck).
- **Heading fix** (`ShipController`): the grounded alignment now rotates `fwd` with the same quaternion as the velocity instead of re-projecting it. The re-projection gave a second-order yaw under combined pitch and twist, a drift proportional to speed. It also reshuffled races slightly (see ship-to-ship damage below).
- **Ship-to-ship damage** (`PhysicsSystem`): now applied once per pair per 0.2 s (the event throttle) instead of every step while two hulls stay pressed together. The per-step damage ground NOVA BLAZE from 15.7 to 0 energy in a 0.6 s side-by-side landing on Sunset Mesa once the heading fix changed that race. A deliberate balance change.
- **Respawn:** `safeRespawnU` inside a loop returns 20 m past its exit.
- **Validator:** loops need |side| ≥ `LOOP_MIN_SIDE`, legs that pass within 4 m in the loop plane must be ≥ `LOOP_MIN_SIDE` apart along the axis, and the road is level and unbanked 20 m either side. The in-loop minimum radius is 8 m (the 45 m track minimum predates the 30 m-tall loop).
- **Mines** (`track/features/mine.ts`, `physics/MineField.ts`): `buildMines(track)` spaces each field's mines evenly along it, placed by golden-ratio spread in the free road either side of the clear lane. The lane's half-width is hull + 1.5 m + mine radius + drift, so a hull on the lane centre clears every mine by 1.5 m at full drift. `minePose(m, t)` is a Lissajous drift on the hazard clock (sideways by `drift`, along by half, 0.9 and 1.4 rad/s). The physics test is an exact sphere (radius 1 m, at hover height) against each hull box every step, not a Rapier sensor: deterministic and allocation-free. A hit runs `ShipController.applyMineHit`: a 10 m/s knock across the road away from the mine plus 6 m/s up the road's normal, and either `CONFIG.MINE_DAMAGE` (8) × damageTakenScale energy or, under the Rookie policy, no energy and velocity × 0.85. Then `hazard:mine { shipId, mine, owner, point }`. The mine re-arms `MINE_RESPAWN` (6 s) later. `PhysicsSystem.mines` (= `MineView[]`, in `FrameContext.mines`) is what graphics, audio and the AI read; `owner` is null for track mines, ready for the Drop Mine.
- **Debris** (`track/features/debris.ts`): 6 pieces of a satellite section, boxes 3–5 m across, 2–2.8 m tall, floating 0.25 m off the deck, drifting ±1.5 m sideways and swaying ±0.25 rad on the hazard clock, all clear of the lane. **Physics:** the stone gates' kinematic-box code is now general (`PhysicsSystem` obstacles: gates, then debris; `ShipController.obstacleContacts`). A hit is a rail-like bounce with rail damage under the normal policy (× 0.85 under Rookie), once per ship and piece per second, and `hazard:debris`.
- **AI** (`AIDriver.avoidHazards`): mines and debris within 2.6 s (≥ 120 m) block a lateral band of hull + margin (1.2 m, Rookie 2.5 m). Hazards reached within 0.6 s block where the timeline puts them over ±0.25 s of arrival; further ones block their whole drift, so the line commits early to one side instead of weaving between moving gaps. `clearOfBands` picks the nearest free lateral. The first mine field was moved 60 m further from the corner before it: Legend ships drifting wide out of that corner at 150+ m/s could not recover in time.
- **Track:** `orbital-ring.json`, 4,934 m, ~41.8 s/lap, elevation 42–76 m, `airGravityScale` 0.35. Pit, a rounded rectangle with two low-gravity jumps (70 m and 80 m), two dash plates, the loop, mine fields of 5 (lane +5 m) and 4 (lane −5 m), and the debris field (lane −4 m).
- **Feedback:** `Effects.mineBlast` (white flash, red embers, sparks, a flat shock ring), a flicker on the hit ship, a camera kick for the player. Audio: a crack-and-boom per blast, and a **proximity beep** that quickens as the player closes on an armed mine ahead (within 70 m). Haptics: heavy for mine and debris hits. Debris hits reuse the ship-hit sparks; their bounce sound is the rail hit.
- **Visuals:** `graphics/MineVisual.ts` (instanced spiked spheres with a spinning red band that pulses faster as the player nears; amber for dropped mines; spent mines hidden, re-armed ones grow back in) and `track/features/debrisVisual.ts` (a foil-wrapped bus, a torn solar wing and a blinking red beacon, posed by `animateHazards`, which now runs every hazard animator).
- **Theme** (`graphics/themes/orbitalRing.ts`): one sky shader for all of space: two-scale starfield, a faint Milky Way band, a white sun, and **the Earth ray-traced in the sky shader** (camera-relative, never clips): fbm oceans, continents and drifting clouds lit by the sun, city lights on the night side, ocean glint, grazing-angle atmosphere haze and the thin blue limb. The station orbits tilted, so the horizon rises above eye level on one side and is seen past the deck from the chase camera. There is no ground. Blender props (`build_orbital_ring`): chrome **station ribs** (27 m hoops square to the road every 180 m on level straights, clear of the loop and jumps, their neon strips alternating dimmed electric blue and red), trusses, solar arrays, habitat modules and comms dishes drifting around the track. 5 props, 38.9 KB. The world's left neon is a pale blue-white (0x9fb4e0): pure white bloomed into a haze over the whole frame.
- **Tests:** `sim/loop.hold.sim.test.ts`, 25 cases:
  - Geometry: 30 m tall, exit beside the entry, level; respawn after the loop.
  - 4 speeds (25–180 m/s) × 5 lines held within 1.5 m round the loop, exit within 1 m.
  - Hands-off lines; **the chase camera stays on the ship's side of the deck with a clear sight line** (≥ 2.4 m clearance measured).
  - `sim/hazards.sim.test.ts`, Orbital Ring:
    - Layout.
    - A mine hit under normal rules (8 energy, a knock, re-arms after 6 s) and under Rookie rules (no energy, × 0.85).
    - The clear lane through every field at 70 and 140 m/s.
    - Debris is solid.
    - The same race twice gives identical standings and mine hits.
  - `sim/orbital-ring.sim.test.ts`, Rookie and Legend: all finish with no respawns, and every ship takes ≥ 6 jumps. Mine hits are ≤ 4 at Rookie (measured 0) and ≤ 8 at Legend (measured 4); debris hits ≤ 2 (measured 0).
- **Deviations:**
  - Mines are an analytic sphere-vs-box test rather than Rapier sensor colliders (same behaviour, deterministic, no solver work).
  - Debris is one mesh on every preset (about 140 triangles a piece, so there is no Low variant).
  - A known residual: a ship left **hands-off** off the centreline leaves the loop about 1.7 m nearer the centre at ±8 m and 140 m/s (proportional to the offset, independent of the step size). Any steering input holds the line within 1.5 m.
  - The left neon colour above.

- **Cryo Station:**
  - Pipe section, aurora sky shader, ice spires, frosted-glass tube material (transmission on High, faked on Low).
  - **Ice patches:** zone `ice`, where lateral grip is multiplied by `grip` (≈ 0.3), with a glossy decal on the surface and `ship:ice`.
- **Jade Ruins:**
  - Split path, jungle canopy (instanced cards), temple props, holographic glyphs, fireflies (particles).
  - **Stone gates:** kinematic Rapier cuboids in the `RAIL` group, animated by a deterministic timeline from **race time**, not wall-clock, so the sims are reproducible. They show a 1.5 s warning glow before closing.
- **Orbital Ring:**
  - Loop plus low-gravity jumps (`airGravityScale ≈ 0.35`), Earth sphere with an atmosphere shader, station ribs, starfield.
  - **Mines:** kinematic sensor balls drifting on deterministic Lissajous paths. On contact: impulse + `CONFIG.MINE_DAMAGE` energy loss + `hazard:mine`. The mine respawns after 6 s.
  - **Debris:** small kinematic obstacles on every preset (simpler meshes on Low).
- **Rookie/No-KO rule:** a `HazardPolicy` from the race setup gives earlier telegraphing (a 2× longer warning glow), no energy damage, and a slowdown only (a velocity scale of 0.85 on hit).
- **AI hazard awareness:** the look-ahead scans upcoming hazards. Ice → brake earlier and hold a straighter line. Gates → wait or accelerate based on the timeline. Mines → lateral avoidance like v1's rival avoidance.

**M4 done when:**
- All 5 worlds pass the sims at the Rookie and Legend fits (the 4-tier matrix is M5's).
- The pipe and loop hold tests pass.
- Hazards are deterministic in the sims.
- Each world is ≤ 2.5 MB and the total is ≤ 15 MB.
- Low preset holds ≥ 30 fps on the Cryo pipe on the iPad smoke test (manual, by the user on the preview).

---

## H — Housekeeping: dependency audit + Low-preset haze — ✅ DONE (PR #22)

Found at the end of M4c (2026-11-02). Branch `v2/h-housekeeping` from `main`.

**As built (PR #22):**
- `npm audit fix`: 10 advisories (8 moderate, 2 high) → 6 moderate, all under `@capacitor/cli` (accepted). vite 8.3.5, vitest 5.1.0 (newest in range, not 5.0.5), source-map-js 1.2.2.
- **Haze cause, measured** (Orbital Ring, same autopilot moment, sky luminance): Med 16, Low 66. Bloom scale, the chromatic pass, pixel-ratio cap, render scale and MSAA each moved it; **fog did not**. Two causes:
  1. UnrealBloom's blur kernels are fixed in texels, so the glow's on-screen spread is inversely proportional to the bloom buffer width. Low's buffer on a phone is ¼ of Med's (1 × 0.75 × 0.5 vs 1.5): every mip two octaves wider.
  2. Low disabled the chromatic pass, which also draws the vignette.
- **Fix:** `graphics/bloomSpread.ts` + `ScaledBloomPass` re-weight the 5 mip levels (via `bloomTintColors`) by the octave shift against Med's width on the same screen; shift 0 (Med, High, any buffer at least Med's width) leaves the bloom untouched. The chromatic pass stays on for every preset; `q.chromatic` now only gates the aberration fetches and the heat shimmer. After: Low 8 / Med 16 / High 13.
- Before/after screenshots: `docs/v2/shots/h/`.

**1. Dependency audit.** On 2026-11-02, `npm ci` reported 10 vulnerabilities (8 moderate, 2 high), all in dev and build tooling. None reach the shipped bundle (three, Rapier, `@capacitor/haptics`).
- **Fix:** run `npm audit fix` (no `--force`). Its dry run updated 16 packages:
  - vite 8.3.1 → 8.3.5 (the two high advisories: dev-server `server.fs` bypasses, cross-origin middleware, launch-editor);
  - vitest and `@vitest/mocker` 5.0.2 → 5.0.5;
  - source-map-js 1.2.1 → 1.2.2;
  - rolldown, postcss and others as transitive bumps.
  
  Commit the `package-lock.json` change (and `package.json` only if the ranges move).
- **Don't fix:** glob, minimatch, rimraf, uuid@7 and xcode, all pulled in by `@capacitor/cli` 8.5.3 and run only by `ios:sync`.
  - `npm audit fix --force` would downgrade the CLI to 4.8.2 and break iOS sync.
  - Leave them until Capacitor updates them, and list them as accepted in the PR body.
- Re-run `npm audit` and paste the before and after summary in the PR.
- Expect the vitest Windows path-traversal advisory (GHSA-xp26-3454-mjgp) may remain. The dry run's report still listed it, and it doesn't apply on macOS.
- **Check:** the full gate (typecheck, test, build, size, smoke), plus `npm run ios:sync` succeeds with the new vite.

**2. Low-preset haze.** At `?quality=low`:
- **Symptom:** every world looks washed out. Orbital Ring's black sky turns lilac with a large white sun glow (phone 375×812), and Jade Ruins is also pale. Med and High look right.
- **Not yet diagnosed.** Suspects, in the Low profile (`settings/QualityManager.ts`):
  - `bloomScale` 0.5: `UnrealBloomPass` at half resolution, so each mip blurs twice as wide on screen;
  - `msaa` 0;
  - `renderScale` 0.75;
  - `fog` ×1.6, which `GraphicsSystem.applyFogDensity` multiplies into the theme fog.
- **Find the cause with evidence:**
  - Change one Low field at a time to its Med value (a temporary debug override, or edit `PROFILES.low` locally).
  - Screenshot Orbital Ring and Jade Ruins at the same race moment (`?world=…&autopilot=1&quality=low`, mobile viewport).
  - Note which field removes the wash.
- **Fix that field's effect, not the symptom.** For example, if it's bloom: keep the half-resolution bloom (the cost saving) but scale the bloom radius and strength so the on-screen spread matches Med.
- The fix must not change Med or High (screenshot both before and after).
- **Done when:**
  - Low on a phone looks like Med but softer: black space on Orbital Ring, no full-frame wash on any world.
  - The `?perf=1` frame time at Low doesn't rise by more than 0.3 ms.
  - The PR body has before and after screenshots of Low for Orbital Ring and Jade Ruins.

---

## P — Powerups: Shield, Drop Mine, item select, CPU items — ✅ DONE (PR #23)

**As built (PR #23)** (read before §GP or M5):
- **Code:** `content/items.ts` (kinds, prices, `itemSlots`, `buyItem(kind)`, `clampBag`, `nextHeldKind`, `CPU_ITEM_COUNT`); `game/ItemSystem.ts` owns everything in play (player selection and use, CPU bags and decisions, shields ticking, CPU EMPs in flight, per-target cooldown). `RaceSession` calls `items.fixed(dt, human)` before `physics.step`, and `items.reset()` on a reset. `RaceSetup.items` is now `PlayerItems { counts(), use(kind) }`.
- **`ShipState.shield`** (seconds; GAME raises and counts down, PHYSICS zeroes it when it blocks a mine). New events: `item:use { shipId, kind }`, `item:warn { from, target }`, `item:shield { shipId, blocked, point }`; `item:fail` gained `kind`.
- **Dropped mines:** `MineField` appends a fixed pool of `DROP_MINE_MAX` slots after the track mines (`dropBase`), so `PhysicsSystem.mines` is never empty now (track mines + 6, unarmed when free). `PhysicsSystem.dropMine(owner)` places on the main loop (u − 6 m, same lateral), or behind the hull in the ship's frame on a split path.
- **AI:** `AIDriverOptions.liveMines` (RaceSession and `sim/worldRace.ts` pass `physics.mines`). Dropped mines are passed **on the side the hull is already on** (the nearest band edge to the *desired* line could cross the mine) with `DROPPED_MARGIN` 2.5 m at every tier: the hull settles ~1.3 m short of its target lateral on a gentle bend (found in `items.sim`; the steering itself is unchanged). Rookies use 0.7× lookahead.
- **CPU decisions** (every 0.25 s after the first 4 s): EMP at the racer ahead 5–70 m away (25%); Shield with a rival ≤ 12 m behind (30%) or against an incoming EMP (Pilot 50%, Ace 80%, Legend 100%); Drop Mine on a straight with a rival 15–60 m behind (35%).
- **Sims:** `runWorldRace` runs CPU items by default (`opts.items: false` turns them off) and reports `itemUses` and `droppedMineHits` separately from track `mineHits`. All five worlds stay green at Rookie (no items) and Legend (items used).
- **Input:** `KeyControl` gained `itemNext` (C); `ControlInput.itemCycle` (±1 per press; d-pad left/right on the pad, not the stick). Save v4.

**Build notes from M4c as built** (read before coding §P):
- **The mine is already shared:**
  - `physics/MineField.ts` does the physics: an exact sphere-vs-hull-box test every step, then `ShipController.applyMineHit(side, up, hazards)`.
  - `MineView.owner` is ready: `null` for track mines.
  - `graphics/MineVisual.ts` already draws owned mines with the amber band.
  - Events and the HUD: `hazard:mine { shipId, mine, owner, point }`. Effects, audio (including the proximity beep) and haptics already react to it.
  - `FrameContext.mines` carries `physics.mines` to graphics.
- **What the Drop Mine needs:**
  - `MineField` grows a dynamic list beside the track mines: `drop(owner, u, lateral, t)`.
    - Fixed pose (no drift) and no re-arm: the mine is removed when hit or at 20 s.
    - The owner is skipped for the first 1.5 s.
    - At most 6; the oldest is removed.
    - Keep the dynamic mines in a preallocated pool (no per-step allocation; `MineVisual` has `MAX_MINES` = 24, enough for 9 track mines plus 6 dropped).
  - Dropped-mine hits use the same `applyMineHit` and emit `hazard:mine` with `owner` set.
  - Spawn about 6 m behind: `u` from the ship's track progress minus 6 m, lateral from `TrackQuery.project`.
- **AI gap:** `AIDriver` builds its *own* copy of the track mines (`this.mines = buildMines(track)`) and predicts them from the timeline. It never sees dropped mines.
  - Give `avoidHazards` the live dropped mines (from `PhysicsSystem.mines` entries with `owner !== null`, through whatever `AIDriver.update` already gets per step) as static bands.
  - Keep the timeline path for track mines, so the sims stay deterministic.
  - Rookie "a little worse": shorter lookahead for dropped mines (e.g. ×0.7).
- **EMP code to generalise:**
  - `RaceSession.fireEmp` (player only today) and `RaceManager.racerAhead`.
  - `content/items.ts` has `ItemBag { emp }`, `empSlots` and `buyEmp`. Rename these to kind-generic (`itemSlots`, `buyItem(kind)`), and keep the slot unlock wins (3, 10).
- **Save:** `SAVE_VERSION` is 3. §P makes it 4: the migration turns `items: { emp }` into `{ emp, shield, mine }`.
  - Follow `save/migrations.ts`.
  - The sanitizer clamps the *total* to the slot count, keeping EMPs first.
- **Seeded randomness:** use `core/rng.ts` (mulberry32) for the CPU item draws and decisions, seeded from the race seed plus the ship index. Never use `Math.random` in the fixed step.
- **Shield and mines:** the shield is checked in `PhysicsSystem.checkMines` before `applyMineHit`, and in the EMP landing.
  - A block emits a new `item:shield { shipId, blocked: 'emp' | 'mine' }`, so graphics (crack and flash), audio and haptics can react.

**Design decisions (grilling session with the user, 2026-11-01; settled, don't re-open).**

**Already shipped** (PR #18; read `src/content/items.ts` and `RaceSession.fireEmp`):
- The **EMP**: 400 credits, bought in Garage → Items, carried over between races. Ⓨ / F fires it at the nearest racer ahead who is still racing (`RaceManager.racerAhead`).
- Its effect: `ShipState.empSlow` (2.5 s at 70% pace) and `empLock` (5 s with no boost, and a running boost is cut). It isn't spent when there's no target.
- Slots: 2, a 3rd at 3 wins, a 4th at 10 (`empSlots`).
- Feedback: `item:emp` / `item:fail` events, the HUD chip, the "BOOST JAMMED" state, VFX (`Effects.empHit`), audio and haptics.

**Scope of this PR:**
- **Two new items** (no repair item; the pit does that job):
  - **Shield** (300 credits):
    - Switched on by the player; lasts until it blocks one hit or for 8 s, whichever comes first.
    - Blocks **EMPs, track mines and dropped mines** only. It doesn't reduce wall or ship-to-ship damage.
    - Visual: a glowing hexagon bubble round the ship with a hum; a crack and flash when it blocks something.
    - HUD: a "🛡 SHIELD" chip state.
  - **Drop Mine** (350 credits):
    - Lands about 6 m behind the ship, at its position across the track, and stays armed for 20 s before fading out.
    - The dropper can't hit it for the first 1.5 s.
    - Hit effect is the same as a track mine (M4c): 8 energy plus a knock, or on Rookie rules no damage and × 0.85.
    - At most 6 dropped mines on the track at once; the oldest disappears.
    - The AI steers round dropped mines like track mines; Rookie CPUs are a little worse at it.
  - **EMP:** stays at 400 credits.
- **Shared slots:** one set of slots (2, then 3 and 4 as above), filled with any mix in Garage → Items.
  - Save change: `Profile.items` becomes counts per kind (`{ emp, shield, mine }`), with a save migration.
  - The sanitizer limits the total to the slot count.
- **Choosing an item:**
  - Controller: in a race, **d-pad left/right** picks the item (the d-pad has no race job today) and **Ⓨ** uses it.
  - Keyboard: **C** cycles and **F** uses (`KeyControl` `itemNext`, alongside `item`).
  - HUD: the item chip shows the selected item and the count of each.
- **Garage only:** no item boxes on the track and no random draws.
- **CPU items:**
  - Rookie: none.
  - Pilot: 1 random item per CPU per race.
  - Ace and Legend: 2 random items each.
  - The draw and the decisions use a seeded random stream, so the sims are reproducible.
  - When they use them:
    - **EMP** at the racer ahead, which can be the player.
    - **Shield** when a rival closes in behind or an EMP warning is on them.
    - **Drop Mine** on a straight with a rival close behind.
- **Fairness when the player is the target:**
  - A CPU EMP shows "⚠ EMP INCOMING" for **0.5 s** before it lands, so a Shield can be raised in time.
  - A CPU can't EMP the same racer twice within **10 s**.
  - The player's own EMP stays instant.
- **No restrictions** on which items go into a Grand Prix beyond the slots; no restocking during a race.

**Tests:**
- **Items:** Shield blocks one EMP or mine and then pops; the Shield expires at 8 s; the Drop Mine's lifetime, 1.5 s grace for its owner and 6-mine limit; selection cycling.
- **Saves:** the migration of per-kind counts.
- **CPU items:** never on Rookie; seeded and reproducible (same race twice gives the same standings); the per-target EMP cooldown.
- **e2e:** buy a Shield and a Drop Mine by pad, pick with the d-pad, use with Ⓨ.

**Done when:**
- All three items work for the player and for CPUs on Pilot and above.
- The sims are green at Rookie and Legend fits with CPU items.
- Garage → Items sells any mix.
- The iOS app is checked with the 8BitDo (d-pad select, Ⓨ use).

---

## GP — Grand Prix cups — ✅ DONE (PR #24)

**As built (PR #24)** (read before M5 or M8):
- **Code:** `game/modes/GrandPrix.ts` is pure: `CupState { tier, results }` (per race, per ship id, the finishing position; 0 = retired), `recordRace(cup, standings, retire?)`, `cupStandings` (points, best finish, last-race points, movement), `cupGridOrder` (null for race 1, then the reverse of the table), `cupBonus`, `cupAward`, `addTrophy`, `sanitizeCup`. M8 adds World Tour and Time Trial beside it.
- **Tiebreak:** points, then best finish, then the last race's finish, then ship id (so the order is total and stable).
- **Grid:** `buildRaceField({ gridOrder })` (index = slot, value = ship id); a malformed order is ignored and the default path is unchanged. `runWorldRace(…, { gridOrder })` too.
- **App:** `cupRace` signal marks the race session as a cup race (part of the session key, so a cup race always builds its own session and HUD). `currentWorld` and the tier come from the cup. `bindStats` pays the normal payout, then `bookCupRace` records the result and, after race 5, pays the bonus (one combined `economy:credits` on the results), awards the trophy, clears `Profile.cup` and keeps the final table in `lastCup` for the standings screen.
- **No restarts:** `HudActions.cup` hides RESTART on the pause screen (MENU becomes **RETIRE**) and turns the results' RACE AGAIN into **CUP STANDINGS**. Keyboard R and Ⓑ on the pause panel do nothing in a cup; Ⓐ or Ⓑ on the results go to the standings. RETIRE books the race with the player at 0 points and the rivals scored in their running order.
- **Screens:** `ui/screens/GrandPrix.tsx` (worlds, trophies, START / CONTINUE / QUIT CUP) and `CupStandings.tsx` (table with movement, NEXT RACE, GARAGE, QUIT CUP with a confirmation; the final table after race 5). Routes `gp` and `cup`; the Garage takes `back: 'cup'`. Main menu: CONTINUE CUP (first and focused) while a cup is in progress, GRAND PRIX after WORLDS otherwise. Trophies show on the pilot card.
- **Flag:** shipped ON (behind `worlds`, like the world select), not behind `modes`, which stays off for M8.
- **Save v5:** `Profile.cup` and `Profile.trophies` (migration 4 → 5 adds `null` and `[]`).
- **Known gap:** closing the app *mid-race* and reopening resumes the cup at that race (the cup is saved between races only). Accepted: counting it as a retire would punish a crash or a phone call.
- **Debug:** `__machzero.simulate(seconds)` steps the race with nobody driving (the player's AI drives), for the e2e.
- **Tests:** `game/modes/__tests__/GrandPrix.test.ts` (9), `sim/grandPrix.sim.test.ts` (five real races, reload mid-cup), the migration in `SaveStore.test.ts`, the grid order in `ShipStatsResolver.test.ts`, and `e2e/grandprix.spec.ts` (pad only: start, race 1, standings, reload, CONTINUE CUP, race 2 on the reverse grid).


**Build notes (where things are, 2026-11-02):**
- **Grid:** `content/pilots.ts` `buildRaceField(opts)` already takes `playerGridIndex` (Rookie defaults to the back). The reverse-standings grid needs an explicit order for *every* ship: add `gridOrder?: ShipId[]` and keep the default path unchanged so the existing sims don't move.
- **Results:** `race:results { standings }` (`core/events.ts`) is handled in `app/App.ts` twice: the perf log near line 490, and the payout and save near line 585. The cup hooks in there.
  - `game/modes/GrandPrix.ts` stays pure: the state machine, points, tiebreak, grid order and payouts.
  - `App` only feeds it standings and saves the result.
- **Restart paths to block during a cup:**
  - keyboard R: `input.consume('restart')` in `App.ts` around line 413;
  - the pause menu's `restartRace` / `onRestart` (`App.ts` around lines 169 and 571);
  - the HUD key legend `ESC M R` (`game/HUD.ts`).
- **Screens:** `ui/screens/` holds MainMenu, WorldSelect, Garage, Settings and ProfileSelect.
  - Add `GrandPrix.tsx` (cup start, trophies) and `CupStandings.tsx`.
  - Route them through `app/routes.ts`.
  - Use the pad focus and spatial navigation from PR #18 (`ui/nav.ts`).
- **Save:** `SAVE_VERSION` is 4 after §P. §GP makes it 5: `Profile.cup` (null or the cup state) and `Profile.trophies`.
- **Flag:** the Grand Prix entry is a finished, complete feature. Ship it on (don't hide it behind `modes`, which stays off for M8's World Tour and Time Trial), and record that in the as-built notes.

**Design decisions (grilling session with the user, 2026-11-01; settled, don't re-open).** These add to SPEC §4.2:
- 5 tracks, points 10‑8‑6‑5‑4‑3‑2‑1, tiebreak on best finish.
- Retiring mid-cup costs that race's points, not the cup.
- Cup bonus: 3000 × the tier multiplier for 1st overall.

- **Unlocked from the start.** World Tour doesn't exist until M8; M8 adds SPEC's "clear World Tour world 5" lock.
- **Track order:** world order (Neon Bay → Sunset Mesa → Cryo Station → Jade Ruins → Orbital Ring).
- **Tier:** the profile's CPU difficulty (Settings → Race, PR #18), fixed for the cup.
- **Saved after every race:** cup progress (races done, points and standings, the tier) is stored in the profile, so the iOS app can be closed between races.
  - The main menu shows **CONTINUE CUP** while a cup is in progress.
  - Save change: `Profile.cup` (with a save migration).
- **No restarts mid-cup.**
  - The pause menu hides RESTART during a cup (keyboard R does nothing either).
  - **QUIT CUP** asks for confirmation, then ends the cup.
  - A destroyed or retired player scores 0 for that race, and the cup goes on.
- **Grid:**
  - Race 1 uses the normal grid for the tier (Rookie puts the player at the back).
  - From race 2, the grid is the **reverse of the cup standings**: the leader starts last. `buildRaceField` takes an explicit grid order.
- **Between races:** a cup standings screen (points table with the movement since the last race; pad and touch friendly). From it you can **open the Garage** to buy items and parts, then go to the next race. Items carry over race to race.
- **Credits:** every race pays its normal payout (× the tier multiplier), plus the cup bonus for 1st overall at the end.
- **Trophies:** one per tier (Rookie, Pilot, Ace, Legend) per profile, for winning the cup. They show on the Grand Prix screen and the pilot card in the menu.
  - Save change: `Profile.trophies`.
- **Code shape:** start M8's `game/modes/` with `GrandPrix` (the cup state machine, points, grid and payouts as pure, tested functions), driving `RaceSession` setup and results. M8 later adds World Tour and Time Trial beside it.

**Tests:**
- **Unit:** points, the tiebreak, the reverse grid, the cup state across 5 races including a retire, the migration, and trophy awarding per tier.
- **App level:** a headless cup run (5 short autopilot races, or results injected through `race:results`) that saves and resumes mid-cup.
- **e2e:** start a cup, finish race 1 by autopilot, see the standings, reload, CONTINUE CUP.

**Done when:**
- A full cup can be played on web and iOS with only the pad.
- Closing and reopening the app between races resumes the cup.
- Trophies and the cup bonus are awarded.

---

## M5 — AI tiers, pilots, drafting — ✅ DONE (PR #26)

**As built (PR #26)** (read before §V or M6; the plan below is kept for reference):
- **Tiers:** `content/tiers.ts` (`TIERS`, `TIER_ORDER`, `TIER_OPTIONS`, `tierDef`) replaces `AI_PACE` and `CONFIG.AI_RUBBER_BAND_*`. `AIDriver.tunedProfile(personality, tier)` scales v1's `PROFILES` (lat budget, yaw, brake, overspeed, look-ahead, boost energy and cooldown, pit energy); Legend is v1 unchanged. Each tier also sets `paceScale`, `rubberBand`, `mistakeRate` (Poisson throttle lifts on their own RNG; the erratic personality keeps its own), `lineInset`, `aggression` (block, yield, ram), `draftSeeking`, `shortcutOdds` (replaces `SHORTCUT_ODDS`), `hazardMargin` and `droppedLookahead`.
- **Deviations from the plan:** Rookie `paceScale` is **0.90**, not 0.75 (the user's iPhone playtest), with no catch-up (band 0.92–1.0). Pilot is **0.94**, not 0.88, so it stays above Rookie; its band is 0.97–1.06. Ace 0.97, Legend 1.0.
- **Drafting:** `physics/Drafting.ts` (30 m, ±12°, ±4 m, ±3 m vertical, 0.6 s build, 0.4 s fade, ≥ 25 m/s, never airborne). `ShipController`: top speed and boost top × (1 + 0.06·draft), thrust × (1 + 0.15·draft), coast drag × (1 − 0.5·draft). `ShipState.drafting`, `ship:draft` with hysteresis (on 0.3, off 0.15). HUD **≋ DRAFT** chip, cyan speed lines, a soft whoosh.
- **AI racecraft:** Ace and Legend look for a draft 15–34 m ahead; aggressive tiers block a rival ≤ 12 m behind, Rookie yields. Only on straights, never in centre sections, the pit, split paths or on the way to a chosen shortcut. Shortcut-bound drivers keep inside the shortcut deck at the fork, and the fork approach scales with speed (1.6 s, ≥ 160 m).
- **Loops (fix found by the matrix):** inside a loop the AI holds its lateral line (`LOOP_STEER_KP/KD`), sees zero curvature and treats the loop as a centre section: `LoopCompensation` carries the hull, and steering at the side-shifted aim point drove Rookie DARTs into the Orbital Ring rail.
- **Assists:** `physics/Assists.ts` `PlayerAssists` (auto-accelerate, steering weight 0 / 0.3 / 0.6, rail push) as tested logic; no settings UI yet (M7). The sims use it for the Rookie balance race.
- **Pilots:** each pilot has a `mark`; `game/pilotPortrait.ts` draws a helmet badge in the livery (SVG) and `rosterOf(field)` feeds the HUD. **Grid intro card** before every menu race: 8 rows in grid order with portrait, ship and catchphrase, ≈ 3 s on the **wall clock** (the fixed loop runs behind real time on slow GPUs), any input skips. Results rows show portraits; a rival winner's catchphrase shows under the table.
- **Picker:** CPU DIFFICULTY (4 tiers + hint) on World Select and in Settings, saved to `Profile.aiTier`. Rookie switches on the Rookie hazard policy. `buildRaceField({ rivalTiers })` builds mixed fields (each rival with its tier's fits).
- **Sims:** `sim/tierMatrix.ts` adds to every per-world file: Pilot and Ace fields, a mixed field (Legend rivals ahead of Rookie rivals on average: P2.0 vs P7.0 on every track), Rookie-assisted from P8 (P1–P2 everywhere) and Pilot balance. "Mid-pack" is defined as P2–P7 and within 1.5 % of the field's median time: the Pilot field finishes as a ~1 s pack, so the exact place is a lottery. `runWorldRace(…, { untilAllFinish })` uses `RaceManager`'s new `resultsDelay = Infinity` so every ship finishes. Jade Ruins Legend sits at `maxLateral` 15.00 (limit < 16): watch it.

**Design decisions (grilling session with the user, 2026-10-04 — settled, don't re-open):**

> **Partly shipped early (PR #18, after the first iPhone test):**
> - **Picker:** Settings → Race → CPU DIFFICULTY (Rookie / Pilot / Ace) saves `Profile.aiTier`, and races use it. New profiles start on Rookie, and save v3 moved existing profiles to Rookie. M5 can move the picker to World Select as planned, or keep it in Settings, and must add Legend.
> - **Pace:** `AI_PACE` in `core/config.ts` gives each tier a base thrust scale and a rubber-band range. Rookie is 0.90 with no catch-up; Pilot, Ace and Legend keep v1's band. M5's `content/tiers.ts` `paceScale` and `rubberBand` should replace `AI_PACE` and keep Rookie no slower than today: the user playtested 0.90 on iPhone and liked it.
> - **CPU items** (EMP, Shield, Drop Mine) arrive with §P before M5.
> - **Damage:** wall, scrape and ship-to-ship damage were halved in PR #18 at the user's request. Balance against those values.

- **One PR**, after M4c, §P and §GP.
- **Tier picker:** a 4-way toggle (Rookie, Pilot, Ace, Legend) on World Select, saved to the profile. New profiles default to Rookie. Rival parts follow the tier, as the field builder already does. Rookie switches on the Rookie `HazardPolicy`.
- **Drafting** applies to every ship. Only the AI's eagerness to look for a draft depends on tier (Ace and Legend hunt for it).
- **Pilot intro card:** before every race; it moves on after ≈ 3 s, and any input skips it.
- **Assists early:** `physics/Assists.ts` (auto-accelerate, steering assist, rail repulsion) lands in M5 as tested logic with no settings UI, so the Rookie balance test can run. M7 adds the toggles plus No-KO and early boost.
- **Sim budget:** one sim file per track, each under 60 s on CI (vitest runs them in parallel). If a file can't stay under 60 s, fall back to Rookie and Legend plus one mixed-field ordering race per track, and record that in the as-built notes.

- `content/tiers.ts` scales v1's `AIDriver` `PROFILES` (latBudget, yawFactor, brakeDecel, overspeedTol, boost policy, pitEnergy, lookScale) per tier. Each tier also adds:
  - `paceScale` (a throttle cap: Rookie 0.75, Pilot 0.88, Ace 0.97, Legend 1.0)
  - `mistakeRate`
  - `lineInset`
  - `rubberBand` (min/max), replacing `CONFIG.AI_RUBBER_BAND_*`
  - `aggression`
  - `draftSeeking`
- Final behaviour is the tier ceiling combined with the personality flavour (§SPEC 5.3).
- **Drafting** (`physics/Drafting.ts`): if a ship is within 30 m directly ahead in a ±12° cone relative to your forward direction and within 4 m laterally, draft builds over 0.6 s to a drag reduction plus an acceleration bonus of up to +6% top speed. It is shown by a HUD icon, a shimmer effect and `ship:draft`.
- **Pilots:** `content/pilots.ts` holds the 7 rivals: name, chassis, livery, personality, a portrait-badge recipe (procedural SVG) and a catchphrase. Show them on a grid intro card before the countdown (skippable) and on the results screen.
- **Sims:** the matrix of 5 tracks × 4 tiers asserts that everyone finishes and that the order roughly follows tier: the mean finishing position of Legend-parts AI is better than Rookie-parts AI in a mixed field.
- **Balance tests:**
  - A Rookie-assisted autopilot (strong steering assist) on stock parts finishes top 3 against Rookie AI.
  - An unassisted Pilot-level autopilot on stock parts finishes mid-pack against Pilot AI.
- Run the sims with fixed seeds, and budget CI time: each race ≈ 1–2 s headless, 20 races + holds ≈ 60 s.

---

## V — Vehicle visual pass: grounded sci-fi ships and parts — V1 ✅ DONE (PR #27); V2 parts built (PR #29) and V3 chassis built (PR #30), both awaiting the user's look approval and the iPhone + iPad gate (§V.7)

**V1 gate result (2026-11-08):**
- **Look approved** by the user (2026-11-07).
- **Device fps:** the user ran an 8-ship Neon Bay race on the iPhone (the screenshot aspect matches the iPhone 18 Pro Max), with the performance panel on, before and after COMET. The device auto-picked **Med** (render ×1.50, dynamic resolution 100% throughout).

  | Build | fps | p50 / p95 / p99 (ms) | CPU sim / upd / draw (ms) | Draw calls | Triangles | Missed | Hitches (worst) |
  |---|---|---|---|---|---|---|---|
  | Before (the TestFlight build at the time, pre-M5) | 60 | 17.0 / 17.0 / 17.0 | 0.9 / 0.4 / 1.2 | 94 | 122k | 0.1% | 1 (151 ms) |
  | After (`v2/gp-grand-prix` with M5 + COMET) | 60 | 17.0 / 17.0 / 18.0 | 1.2 / 0.5 / 1.0 | 220 | 145k | 0.1% | 1 (105 ms) |

  **p95 unchanged, so V1 passes.** The user approved going ahead ("looks great") **without an iPad reading**: the iPad Air reading moves to V3's gate.
- **Watch item: draw calls rose 94 → 220.** This is not COMET's mesh: every ship LOD has 6 primitives, before and after. The "before" build also lacked §P, §GP and M5, so the rise is from those or from the per-ship trim/lite material split. Frame time didn't move, but V2/V3 must not add to it. See the draw-call rule in §V.7.

**As built — V1 COMET (PR #27)** (read before V2):
- **Model:** `blender/ships/build_ships.py` `build_comet` (GROUNDED chassis; the other 5 still use `build_ship` until V3), from `assets/reference/ships/comet/chosen.jpg`: blue tube fuselage with a painted scheme by position (white spine stripe nose → canopy, white lower chine, dark belly), a dark ram-intake mouth with a louvred tunnel, bubble canopy in a white surround, dark louvred side scoops with cyan strips, short pods at the rear on carbon outrigger pylons (white intake collars, glowing turbine faces, ribbed nozzles), swept white wings outboard of the pods with carbon trailing edges, twin canted tail fins with blue tips. LOD0 5,628 tris, LOD1 1,314. Size 2.74 × 1.03 × 4.53 m (pre-§V 2.56 × 1.04 × 4.52; width +7%, inside ±10%). Sockets moved with the pods (exhausts at the new pod tails; boosters on the pod flanks).
- **Trim sheet:** `blender/textures/build_trim.py`, 8 strips × 128 px (panel, plate, carbon, brushed, vent, ribbed, grip, flat; `common.TRIM_BANDS`). **Deviation:** the strips are numpy height fields (normals from the gradient, AO from a multi-radius cavity term) instead of a Cycles bake of modelled strips: exact, deterministic, ~1 s. Blender writes PNGs; `npm run assets -- trim` ships WebP via sharp: `trim_normal.webp` 105 KB + `trim_orm.webp` 76 KB = 181 KB (budget 400). The neutral `flat` strip sits where UV (0, 0) samples, so meshes without UVs (parts, other chassis) render exactly as before.
- **UVs:** `common.py` helpers take `strip=` (loft: u along the tube, the circumference split into panels that each span the strip; slab: caps u along y / f across x, sides u along the edge; fin, torus, disc likewise). `export_glb(..., texcoords=True)` for GROUNDED ships only.
- **AO:** `common.bake_vertex_ao` (Cycles AO bake to vertex colours, 96 samples, 0.6 m, each LOD alone) into `COLOR_0.a`. Runtime (`ShipAssembly.withVertexAO`): indirect diffuse × AO, indirect specular × mix(1, AO, 0.7), direct diffuse × mix(1, AO, 0.5). Vertex density is enough on COMET; no atlas fallback needed.
- **Materials:** `AssetLoader.loadShips` also loads the trim (flipY off, u repeat, v clamp, anisotropy 4). Role materials get `aoMap`/`roughnessMap`/`metalnessMap` = ORM and `normalMap` (normalScale (s, −s): derivative tangents). `assembleShip(…, { lite })`: rivals on Low drop the normal map and clearcoat (warm-up compiles them since they're in the scene).
- **LOD rule:** your ship is always LOD0 with full materials; rivals High LOD0, Med/Low LOD1, Low lite.
- **Garage:** turntable always LOD0 + full materials; the key light casts a shadow on the plinth (disc now metalness 0.3, roughness 0.5 so it shows). Orbit: right stick (yaw + clamped pitch), LB/RB zoom, mouse drag (x turn, y tilt) and wheel; it settles back to the auto-spin 1.6 s after the last input. `InputManager.orbitInput()`, `GraphicsSystem.orbitPreview`.
- **Rumble:** `game/Rumble.ts` on the player's rail/ship hits, boost, landings ≥ 0.35, EMP, mine, destruction; spaced ≥ 90 ms; `InputManager.rumble` feature-detects `vibrationActuator` (nothing on iOS WKWebView, as expected).
- **Checks:** `check-assets` — ship GLB ≤ 300 KB (COMET 121 KB), trim ≤ 400 KB, ships + parts + trim ≤ 2 MB (632 KB), Khronos `gltf-validator` on every GLB (errors fail), `TEXCOORD_0` on GROUNDED chassis, LOD0 size within ±10% of `HULL_SIZE`.
- **Not done in V1:** nozzle flare on boost and hover-pad glow (§V.2 animation) → V2; parts keep their M2 look → V2.
- **Desktop (High, autopilot, Neon Bay, 25 s, headless Chrome on Metal):** before 60 fps, p95 16.8 ms; after 60 fps, p95 16.8 ms. Device fps pending.

**As built — V2 parts (PR #29, branch `v2/v2-parts`, stacked on #28):**
- **Draw-call audit (§V.7 step 1).** `scripts/perf-desktop.mjs` (serve `dist/`, 8-ship Neon Bay autopilot in headless Chrome on Metal, per preset; `--audit` counts one frame's calls by category by hiding groups and re-rendering, on the grid and mid-race).
  - **The 94 → 220 rise was screenshot timing, not code.** The perf panel's "calls" is one frame's count, and it swings 82–281 within a single race depending on how many ships are on screen. `origin/main` (the old TestFlight code) draws the same 250-call grid frame as M5 + COMET (252: the +2 is §P's mine group).
  - **Ships were 80% of the worst frame:** 204 of 252 calls on the grid (High), with parts at 114 of them. Each part was multi-role, so each ship's 5 part instances cost about 12 draw calls, more than its chassis (6) and effects (4).
  - **Fix:** `assembleShip(…, { merge: true })` for rivals bakes chassis + parts into **one mesh per material role** (≤ 6 calls per rival) once per race (`mergeByMaterial`). It dequantises meshopt attributes through `getX…`, flips the winding of the mirrored left booster, keeps COLOR_0.a (AO) and TEXCOORD_0, and gives part vertices body coordinates that no decal covers. The player's ship and the Garage stay unmerged (`setLivery`, part swaps). A unit test checks every chassis × Stock/Prototype × LOD for ≤ 6 meshes with the same triangles and bounds.
  - **Result (desktop):** grid frame 252 → 161 calls on High/Med and 224 → 141 on Low; race peak 264 → 166; median 114 → 107. p95 unchanged at 16.7–16.8 ms on every preset. Triangles unchanged (135k / 129k / 116k).
- **Parts** (`blender/parts/build_parts.py`): all 16 rebuilt on the COMET look and the tier ladder. Stock is painted plate. Mk II adds cooling fins (vent/ribbed) and a glow line. Mk III is carbon and brushed metal with machined collars. Prototype has an exposed glowing core: a caged core on the engine, a core band on the booster, a twin element on the stabilizer and a crest over a core window on the hull. Trim UVs on every face, AO baked (`bake_vertex_ao`, 64 samples, 0.25 m), **≤ 3 roles each** (the build fails above that). 24–968 triangles; `parts.glb` 166 KB (was 102 KB). Sizes stay at the M2 parts', so they sit on COMET's sockets and the 5 legacy chassis (checked on TITAN in the Garage). There are no `_heavy` class variants: none existed, and the runtime only asks for `<slot>_t<tier>`.
- **Nozzle flare and hover-pad glow (§V.2), 0 extra draw calls.** The flare is one quad per nozzle inside the existing merged flame mesh (`aFlare` attribute; a hot core with a horizontal streak). It bursts when a boost starts (decays over ~0.45 s) and holds at 0.6 × the boost level while boosting. The pads are four hot spots in the hover-pool shader under the hull sides, fore and aft: brightest at the bottom of the bob, fading to 25% by 90 m/s. Both use the livery glow colour and are off for rivals on Low (`ShipModel` option `fxLite`).
- **Checks:** `check-assets`: ≤ 3 primitives, `TEXCOORD_0` and `COLOR_0` on every part; ≤ 6 primitives per chassis LOD. `e2e/garage.spec.ts`: on each of Low, Med and High, cycle every chassis × tier (all four slots at each tier) on the turntable, then start a race (merged rivals), with no console errors. `blender/tools/preview.py --parts` renders the parts sheet (`docs/v2/shots/v2/parts-sheet.jpg`).
- **Tests:** 445 unit/sim tests in 52 files; e2e 13/13. App JS 324.8 KB gzip; `public/game` 944 KB; ship assets (ships + parts + trim) 714 KB of 2 MB.
- **Commit granularity:** the four slots landed in one commit (they share one script and one GLB) instead of one commit per slot.

**As built — V3 chassis (PR #30, branch `v2/v3-chassis`, stacked on #29):**
- **All six chassis are now GROUNDED**, each modelled from its `chosen.jpg` (looked at before modelling), in the order DART → WISP → ARROW → TITAN → BASTION, one commit each. The legacy `build_ship`/`DESIGNS`/`LODS` path is deleted; `ShipModel`'s procedural ship stays as the load-failure fallback. A full `npm run assets -- ships` rebuilds all six byte-identical to the committed GLBs (COMET included).
- **Shared helpers** in `build_ships.py`:
  - `hull_rows` and `comet_loft`: a painted loft whose paint scheme is a function of position.
  - `canopy` (optional facets), `pod` (collar/main paint, turbine or grille intake, ribbed glowing nozzle, power 2 round to 5 square).
  - `beam` (truss struts, grab rails, chine pinlines), `tail_bay`, `hull_nozzle`, `hazard_band`, `mirror_outline`.
  - **Per-chassis sockets:** each config carries pod geometry, the nose/tail/spike z, the COLOR_0 box half-width and optional `hullSock`/`stabSock` (WISP's big canopy covers the default hull-part spot; TITAN's and BASTION's decks sit differently).
- **Per chassis** (LOD0 / LOD1 triangles, LOD0 size x × y × z, GLB):
  - **DART** 4,910 / 1,110, 2.60 × 1.14 × 5.25 m, 115 KB.
    - A needle spike (counts toward length; LOD1 is a 4-sided cone), an exposed lattice truss along the lower mid-fuselage (LOD1: a flat dark slab), and canards.
    - Slim pods with grille intakes and amber rings, dark (livery secondary) swept wings and tall fins with orange tips.
  - **WISP** 5,192 / 1,242, 3.00 × 1.42 × 4.56 m, 118 KB.
    - 48 loft rings on LOD0, a very large canopy, white swooshes edged with a magenta pinline (glow faces in the paint scheme).
    - A dark ram nose and scoops, fat pods with brushed lips, and very tall fins canted 0.5 rad.
  - **ARROW** 3,180 / 842, 2.28 × 1.19 × 5.21 m, 88 KB.
    - An 8-facet loft (power 1.6, every face a flat plate), a long flat pointed nose, and a faceted canopy.
    - A glow pinline beam along the chine over a dark underbody, faceted pods, straight-edged wings, twin canted fins and small pod fins.
  - **TITAN** 3,560 / 920, 2.97 × 1.16 × 4.38 m, 98 KB.
    - A box loft (power 6) of red plates with black inset deck panels, a steel ram with twin intakes, louvred vents and lower armour strakes.
    - Square grille pods, **four nozzles** (two hull, two pod), a small armoured canopy far back on a dark deck, and a triple fin.
  - **BASTION** 4,508 / 1,178, 2.84 × 1.06 × 4.50 m, 112 KB.
    - COMET's layout boxier (power 3.6) and wider, with a silver spine and chine, twin louvred scoops and lime strips.
    - Square pods behind silver collars with a **hazard band of alternating dark/glow quads**, grab rails, canards and a wide canopy.
  - Every LOD has 6 primitives, LOD1 ≤ 1.5k, and hulls are within ±10% of `HULL_SIZE`. `check-assets` now requires TEXCOORD_0 on every chassis.
- **Deviation:** the livery secondary is dark on DART, ARROW and TITAN's factory liveries, so the concepts' dark carbon panels use `livery_secondary`, and a player's livery recolours them. Fixed-dark details (intakes, truss, nozzles) use `dark`.
- **Desktop (same method as V2):** grid frame 161 / 161 / 141 draw calls on High / Med / Low, the same as PR #29. Race median 107 / 107 / 86. p95 16.8 ms on every preset. Ship assets 999 KB of 2 MB; `public/game` 1,229 KB.
- **Tests:** 445 unit/sim tests (52 files) and e2e 13/13, unchanged and green.
- **Screenshots:** `docs/v2/shots/v3/<id>-before-after.jpg` (top: PR #29 build; bottom: V3. Columns: Garage, race chase at Med, at Low) and `<id>-views.jpg`. The "before" race shots carry Prototype parts, as do the after shots.
- **Gate (pending):** the user approves each chassis's look, then reads the perf panel on the iPhone 18 Pro Max **and** the iPad Air: 8-ship Neon Bay, mixed field, 60 fps, p95 ≤ the PR #29 build's + 1 ms. The iPad's "before" reading is taken on the #29 build.

**Design decisions (grilling session with the user, 2026-11-07; settled, don't re-open):**

- **Placement:** after M5, as its own PRs. Each PR ships to Netlify and iOS (§0 rule 9).
- **Look: grounded sci-fi.** Today's silhouettes get mechanical detail: intakes, vents, panel seams, exposed engine parts, armour plates on the heavies. Materials read as real ones: carbon fibre, brushed and anodised metal, slight edge wear, baked AO. The livery still tints the paint. Not photoreal.
- **Concepts are reference only.** The user makes concept images in Gemini from `docs/v2/VEHICLE_CONCEPTS.md`. Every ship and part is still built procedurally in `blender/` scripts, which keeps sockets, livery roles, both LODs and `npm run assets` deterministic. **No AI image-to-3D for ships or parts** (it loses sockets and roles). It may be used for one-off scenery props only.
- **Concept files:** `assets/reference/ships/<id>/` (and `assets/reference/parts/`), JPEG, ≤ 500 KB each, ≤ 4 per chassis. They're committed, never shipped (not under `public/`), and listed in `assets/LICENSES.md`. The user marks the winner `chosen.jpg`, with optional `notes.md` ("nose from image 2"). **Model only from a `chosen.jpg`.**
- **Identity is locked:** each chassis keeps its name, class, blurb, personality and factory livery (`content/ships.ts`). The hull stays within ±10% of today's bounding box per axis (SHIP_LENGTH × SHIP_WIDTH × SHIP_HEIGHT × class scale). Stats, collider, camera, items and sims don't change. §V is visual only; any sim or physics test diff is a bug.
- **Order and gates:**
  1. **V0, docs (this spec, the prompt sheet, `assets/`):** lands before M5 is built, so the user can generate images in parallel.
  2. **V1, COMET pilot:** the default chassis end to end. This PR carries the shared machinery (UVs, trim sheet, AO bake, material changes, LOD rule, Garage High, Garage orbit, rumble, budget checks). **Gate:** user approval of look and fps (below) before V2.
  3. **V2, the 16 bolt-on parts** in one PR (they're shared by every chassis, so new-look parts must follow COMET straight away).
  4. **V3, the other 5 chassis** (one PR, or split light/balanced/heavy if large).

### V.1 Geometry and textures

- **Detail lives in surfaces, not triangle count.** Budgets stay: `<id>_LOD0` ≤ 12k triangles, `<id>_LOD1` ≤ 4k, parts ≤ 1.5k each (LOD0 is ≈ 3.1k today, so there is headroom for real shape detail such as intakes, plates and nozzles).
- **One shared 1024² texture atlas for every ship and part, with surface detail only and no colour:** a **trim sheet** of tiling strips (panel seams, vents, rivet rows, carbon weave, brushed metal, grille, worn edge). Each surface is UV-mapped (`TEXCOORD_0`) onto the strip it needs, so all 22 meshes share the 1024² without each one needing its own texture space.
  - Channels: a normal map, plus one packed texture (glTF ORM: R = detail AO, G = roughness, B = metalness).
  - The trim sheet is **generated in Blender** by a script (`blender/textures/build_trim.py`): high-detail strips baked onto a plane with Cycles. The bake is small (1024², a few minutes at most), and its output PNGs are committed like the GLBs. Nothing is hand-painted.
- **Large-scale AO is baked per vertex into `COLOR_0.a`.** `COLOR_0.rgb` already holds the decal body coordinates, so the decal shader is untouched. That way AO costs no texture space and each ship keeps its own occlusion. If vertex density makes it blotchy, V1 may switch to a per-ship AO region in the atlas instead and record why.
- **Livery is unchanged in behaviour:** `ShipAssembly.makeMaterials` keeps the role materials, the livery tint, the 6 decals and `setLivery()` in place. The trim maps are added as `normalMap` / `roughnessMap` / `aoMap` (or ORM via `onBeforeCompile`) on top of the existing tints. Saved liveries and the livery editor keep working without a save migration.
- **Texture format:** WebP (`EXT_texture_webp`) through glTF Transform. iOS Safari decodes WebP. KTX2 is out for now (`toktx` isn't installed); revisit only if texture memory or decode time shows up in profiles.

### V.2 Rendering rules

- **Your ship always uses LOD0, on every preset.** This replaces the `GraphicsSystem.addShip` rule. Rivals keep today's rule (High LOD0; Med and Low LOD1). Today iOS auto-selects Low, so the player sees the 850-triangle LOD1. LOD0 for close rivals is a later option, only if V1 measures headroom.
- **Low preset:** rivals drop the normal map and clearcoat (keeping AO and roughness). The player keeps full materials. These are separate material instances, so add them to the shader warm-up.
- **Garage is the showroom:** the turntable always renders LOD0 with full materials and shadows at High quality, whatever the race preset (it's a single ship and the race backdrop isn't rendered while the garage is open, §M2 as built).
- **Animation, all in shaders on existing meshes:** engine glow already follows throttle and boost (v1 `ShipModel`). §V adds a nozzle flare on boost (at `socket_exhaust_L/R`) and a hover-pad glow under the hull that pulses with hover bob and speed. **No new moving meshes** beyond today's flaps and bank.

### V.3 Controls

- **Garage orbit:** the right stick turns the turntable (yaw, plus limited pitch), a shoulder button (LB/RB) zooms, and releasing the stick lets it settle back into the auto-spin. Mouse drag and wheel do the same on the web; touch drag can follow in M7. It must not steal the d-pad or left-stick menu navigation.
- **Rumble is a nice-to-have where supported:** `gamepad.vibrationActuator?.playEffect('dual-rumble', …)` on wall hits, item hits, boost start and big landings, feature-detected and silently skipped when null. iOS's WKWebView doesn't reliably expose it (MDN compat lists iOS Safari as unsupported; WebKit's newer work is experimental), so **don't expect rumble on the TestFlight build.** A native Capacitor plugin (GCController haptics) is an M7 option, not §V.

### V.4 Budgets and checks (extend `scripts/check-assets.mjs`)

- Each ship GLB ≤ **300 KB** (was 400). `parts.glb` stays ≤ 600 KB. The trim sheet (all its textures) ≤ 400 KB. **All ship assets together ≤ 2 MB** (ships, parts and the trim textures).
- Run the official glTF validation (`@gltf-transform` `validate`, or `gltf-validator`) on every GLB; errors fail.
- Keep today's checks (node, socket and role names, triangle budgets, nose direction). Add checks for `TEXCOORD_0` on every textured mesh and for each hull's bounds staying within ±10% of the pre-§V values (store them in the test).
- Retune the numbers after V1 is measured on device; record the result in the as-built notes.

### V.5 Done when

**V1 COMET (the gate):**
- [ ] The PR body has before-and-after screenshots of the Garage turntable, the race chase camera at Med, and the Low preset.
- [ ] An 8-ship race on Neon Bay holds 60 fps on the iPhone 18 Pro Max and the iPad Air 11" (the user reads the perf overlay). The 95th-percentile frame time is no more than 1 ms worse than the pre-§V build.
- [ ] Desktop web on High shows no frame-time regression.
- [ ] The look is approved by the user.
- [ ] All sims, unit tests and e2e tests pass unchanged. `check-assets` passes with the new budgets.

**V2 parts / V3 chassis:** the same screenshots and checks per PR. The total asset budget holds. Every chassis × part combination renders on Low, Med and High (extend `e2e/garage.spec.ts` to cycle them).

### V.6 Not adopted from the cross-game asset-pipeline doc (decided, 2026-11-07)

The user's `ASSET_PIPELINE.md` (written for GolfCartSimulator) was reviewed. Adopted: scripted headless export (already the case), glTF Transform optimisation (already), CI validation and budget enforcement, `assets/LICENSES.md`, `assets/reference/`, and AO/normal/roughness for realism instead of triangle count. **Not adopted:** GIS terrain, Git LFS (assets total under 1 MB), a shared `asset-tools` repo (maybe later, if a second game uses the same scripts), Windows-PC offloading (no job is heavy enough), and KTX2 (for now).

### V.7 V2 + V3 build plan: one session, two PRs (agreed 2026-11-08)

The user asked for the rest of the ships "in one big session". One session builds both, as **two stacked PRs**: the parts are shared by every chassis, and each PR gets its own preview to review.
- **PR A, V2:** the 16 parts, plus the V1 leftovers (nozzle flare, hover-pad glow).
- **PR B, V3:** the other 5 chassis.

Commit after each part slot and each chassis, and push PR A before starting V3, so a usage-limit stop loses little. The first M5 session stopped partway through.

**Step 0: setup and baseline**
- Branch `v2/v2-parts` from the newest open stack branch (`v2/gp-grand-prix` while #24 is open), and later `v2/v3-chassis` from `v2/v2-parts`.
- Read "As built — V1 COMET" above. It covers the trim strips (`common.TRIM_BANDS`), the `strip=` UV helpers, `bake_vertex_ao`, `export_glb(texcoords=True)`, `ShipAssembly.withVertexAO`, the lite materials and the `check-assets` checks.
- Record a desktop baseline before changing anything: `?perf=1`, an 8-ship Neon Bay race, High and Med, autopilot, giving fps, p95, draw calls and triangles. Use it for both PRs' before/after tables.

**Step 1: draw-call audit (before modelling)**
- Find where the 94 → 220 rise comes from (§V gate result). Use `renderer.info` per pass, and toggle ships, parts, scenery, items and effects in a dev build.
- **Rule for V2/V3:** ship-related draw calls must not grow.
  - Each chassis LOD keeps at most **6 primitives** (one per role).
  - Each part keeps at most **3**.
- If ships turn out to be a large share, merge each **rival's** parts into its chassis per material role at assembly time (`BufferGeometryUtils.mergeGeometries`, once per race, in `ShipAssembly`). The player's ship and the Garage stay unmerged so `setLivery()` and part previews keep working.
- Record what the audit found in the as-built notes, even if nothing changes.

**Step 2, PR A (V2): parts in COMET's language**
- **No part concepts exist** (`assets/reference/parts/` is empty). Parts follow the approved COMET look and the tier ladder in `VEHICLE_CONCEPTS.md`:
  - **Stock:** plain painted steel and panel strip.
  - **Mk II:** adds cooling fins (vent and ribbed strips).
  - **Mk III:** carbon and brushed, machined collars, more glow.
  - **Prototype:** exposed glowing core, the most glow, still believable.
  - If the user adds part concepts later, they replace this ladder.
- Every part follows these rules:
  - It is UV-mapped to trim strips, has AO baked into `COLOR_0.a`, and has at most 1.5k triangles and 3 primitives.
  - It keeps its node name (`engine_t0..t3`, `booster_t0..t3`, `stabilizer_t0..t3`, `hull_t0..t3`, plus the class variants such as `hull_t2_heavy`).
  - **It must sit right on both COMET's new sockets and the 5 old chassis**, which are still pre-§V during V2.
  - `parts.glb` ≤ 600 KB.
- **V1 leftovers (§V.2 animation, shader only):**
  - **Nozzle flare on boost** at `socket_exhaust_L/R` (an additive cone or sprite, scaled by boost, `toneMapped: false`).
  - **Hover-pad glow** under the hull that pulses with the hover bob and fades with speed.
  - Both reuse the livery glow colour, add no moving meshes, and add at most 2 draw calls per ship. They're off for rivals on Low.
- **Checks:**
  - `check-assets` covers part UVs, per-part primitive and triangle counts, and the total of 2 MB or less.
  - `e2e/garage.spec.ts` cycles every chassis × slot × tier on Low, Med and High with no console errors.
  - `blender/tools/preview.py` produces a parts sheet for the PR body.
- **PR A done when:**
  - The PR has Garage screenshots of all 4 tiers per slot on COMET and on one heavy (TITAN), plus a race shot with boost flare.
  - The desktop before/after table shows no p95 regression, and draw calls are not up.
  - CI is green.
  - The user approves the parts' look on the preview.

**Step 3, PR B (V3): the other 5 chassis, from each `chosen.jpg`**
- Build each as `build_<id>` (GROUNDED, like `build_comet`) in this order, committing after each: **DART → WISP → ARROW → TITAN → BASTION**.
- When all 5 are done, delete the legacy `build_ship`/`DESIGNS` path. Keep v1's procedural `ShipModel` as the load-failure fallback.
- **Every chassis:**
  - LOD0 ≤ 12k triangles (aim 5–7k like COMET).
  - LOD1 ≤ 4k (**aim ≤ 1.5k**, like COMET's 1,314: rivals use LOD1 on Med and Low, so V3 is the first time many new LOD1s are on screen together).
  - 6 primitives per LOD.
  - Hull within ±10% of `HULL_SIZE` per axis.
  - Sockets moved with the pods.
  - Colour stripes are geometry split by role, as on COMET: the trim sheet carries no colour.
- **Per-chassis notes from the concepts:**
  - **DART (light):**
    - An orange tube fuselage behind a **long thin needle spike**.
    - An exposed dark lattice truss along the lower mid-fuselage.
    - Small canards near the nose.
    - Long slim pods on pylons with amber nozzle rings.
    - Dark swept wings and tall swept twin fins.
    - **The spike counts toward length:** shorten the body so the spike keeps its read. LOD1 may reduce the spike to a 4-sided cone and the truss to a flat dark slab.
  - **WISP (light):**
    - A short, wide, rounded fuselage, almost all canopy: a very large bubble canopy.
    - White swoosh panels edged with a magenta pinline.
    - A small dark ram nose.
    - Short fat pods with magenta turbine faces.
    - Small swept wings and very tall, strongly canted fins.
    - Use more loft rings on LOD0 for the curves.
  - **ARROW (balanced):**
    - **Faceted, folded-plate surfaces, not tubes:** build from slabs and folded panels.
    - A long flat pointed nose and a long low canopy.
    - A thin glowing yellow pinline along the chine, over a dark underbody.
    - Slim pods with forward intakes.
    - Straight-edged wings.
    - **Twin canted fins** (the concept overrides the prompt's single centre fin).
  - **TITAN (heavy):**
    - A box-section armoured fuselage with bolted plates (plate strip) and black inset panels.
    - A **worn steel ram nose** (worn-edge strip).
    - Big pods with grille intakes.
    - **Four rear nozzles**: two on the hull, two on the pods.
    - A small armoured canopy set far back, and a triple fin.
    - Mostly flat slabs, so cheap in triangles.
  - **BASTION (heavy):**
    - COMET's layout made boxier and wider: green paint with silver panels and flat armour panels.
    - Lime glow strips.
    - Louvred side scoops.
    - Square-edged pods with large intakes and a **hazard-stripe band**: geometry stripes in the dark and glow roles, not a texture.
    - Grab rails and a wide canopy.
- **PR B done when:**
  - A before/after sheet of all 5 (Garage plus race chase camera at Med and Low) is in the PR body.
  - Sims, unit tests and e2e are unchanged and green, and `check-assets` passes.
  - Total ship assets are ≤ 2 MB, and draw calls are not up versus PR A.
  - **The device gate holds on BOTH devices:** an 8-ship Neon Bay race with a mixed field (every chassis present), at 60 fps, p95 ≤ the PR A build's + 1 ms.
    - On the iPhone, the PR A build is the baseline (its pre-V2 reading was p95 17.0 ms).
    - **The iPad Air needs its own before reading, taken on the PR A build before PR B merges.**
  - The user approves each chassis's look. A rejected chassis can stay on the legacy build for a follow-up PR, recorded in the as-built notes.

**Step 4: hand-off**
- Update this section's header and as-built notes.
- Run `npm run codebase`.
- Put both PRs' preview URLs, the iOS build command and the device-test steps in the final report. Those steps are: Settings → Graphics → PERFORMANCE PANEL, then an 8-ship Neon Bay race, then screenshot the end-of-race summary.

---

## X — 2.1 expansion: cups, environment effects, upgrades, three new worlds (planned 2026-11-10) — ✅ BUILT; released by §R21

SPEC §10 says what and why. This section is the how. **Design decisions (grilling session with the user, 2026-11-10; settled, don't re-open)** are listed per milestone below.

**Milestones, in build order. One branch and one PR each, stacked in this order on the §V V3 catch-up PR (#31):**

| # | Milestone | Branch | Save | Needs from the user |
|---|---|---|---|---|
| X0 | Design docs (this section, SPEC §10, `WORLD_CONCEPTS.md`) | `v2/x-design-docs` | — | — |
| X1 | Cups groundwork | `v2/x1-cups` | v5 → v6 | Device check (pad-only cup) |
| X2 ✅ built (#34) | Environment effects framework | `v2/x2-envfx` | — | Look approval of Neon Bay; device gate (fps) |
| X3 ✅ built (#35) | Upgrades: sidegrades and the Aero slot | `v2/x3-upgrades` | v6 → v7 | Look approval of the new parts; device gate |
| X4 ✅ built (gameplay #37, look #66) | World 6, Tempest Spire | `v2/x4-tempest-spire`, look on `v2/x4-tempest-look` | — | Look approved with #66 (2026-12-13); the device gate (`OWNER_CHECKS.md`) |
| X5 ✅ built (gameplay #38, look #68 in #66) | World 7, Cinder Forge | `v2/x5-cinder-forge`, look on `v2/x5-cinder-look` | — | Look approved with #66 (2026-12-13); the device gate |
| X6 ✅ built (gameplay #39, look #70 in #66) | World 8, Abyss Line (and the Storm Cup) | `v2/x6-abyss-line`, look on `v2/x6-abyss-look` | — | Look approved with #66 (2026-12-13); the device gate |
| X7 ✅ built (#52) | Effects polish on the five 2.0 worlds | `v2/x7-old-world-fx` | — | Look approval per world; device gate |

**Rules for every X milestone** (in addition to §0):
- **Scope:** audio (M6), touch (M7), World Tour, Time Trial and ghosts (M8) are not touched. Nothing here may block them.
- **Flags:** `src/core/features.ts` gains `expansion` (off on `main`). It hides the new worlds' cards, the Storm Cup and the Aero tab and variant picker until their milestone is complete. Each milestone says below what it turns on.
- **Device gate, the same for every milestone:** on the iPhone 18 Pro Max and the iPad Air 11", at the device's own preset, Settings → Graphics → PERFORMANCE PANEL on, an 8-ship race on the milestone's world (Neon Bay for shared changes), then a screenshot of the end-of-race summary. Pass is 60 fps with p95 no more than 1 ms above the build before the PR.
- **PR body:** a before/after table (fps, p50/p95/p99, draw calls, triangles) from `scripts/perf-desktop.mjs`, the "done when" list ticked or explained, and a list of any change nobody asked for.
- **Sims:** every sim file stays under 60 s on CI. An assertion is never loosened to go green.
- **A world's look is never built without `assets/reference/worlds/<id>/chosen.jpg`.** The track, gimmick, hazard, AI and sims do not need it: they are built first on a placeholder theme (flat sky, the palette's neon, no props). If the image has not arrived when the gameplay half is done, push the PR as a draft with the world still behind `expansion` and start the next milestone.

---

### X1 — Cups groundwork — ✅ BUILT (PR #33; waiting on the user's pad-only cup check on iOS)

**As built (PR #33)** (read before X2 or M8):
- **Code:** `content/cups.ts` (`CUPS`, `CupDef { id, name, tagline, worlds }`, `cupById`, `cupAvailable`, `availableCups`, `DEFAULT_CUP_ID` = `neon`). `game/modes/GrandPrix.ts` no longer reads `WORLDS`: `GP_WORLDS` and `GP_RACES` are gone; `CupState` has `cupId`; `newCup(cupId, tier)`, `cupWorlds`, `cupRaces`. Trophies are `Trophies = Record<cupId, AITier[]>` with `trophiesOf`, `trophyCount`, `addTrophy(trophies, cupId, tier, order)` and `sanitizeTrophies`.
- **Availability:** a cup can be played when every world it names exists in `WORLDS` and is `built`. The Storm Cup is in the data now and stays hidden until `abyss-line` is built (X6). `sanitizeCup` drops a saved cup that is unknown or unavailable.
- **Save v6:** migration 5 → 6 gives a cup in progress `cupId: 'neon'` and turns the trophy list into `{ neon: [...] }` (an empty list becomes `{}`).
- **Championship:** `game/modes/Championship.ts` (`seasonCups`, `seasonStandings`, `seasonFinished`, `seasonChampion`). Pure; nothing saves, pays or shows it.
- **UI:** the Grand Prix screen shows the picked cup (name, tagline, its worlds, its trophies). A row of cup tabs appears only when more than one cup is available, so today the screen has the same layout. The start button reads `START NEON CUP · PILOT`. Standings and the menu's CONTINUE CUP name the cup; the pilot card shows one trophy row per cup won. `App.startCup(cupId = 'neon')`.
- **Tests:** 458 unit and sim tests in 54 files; e2e 13/13. New: the cups-are-data tests (a sixth world changes no cup), trophies per cup, the v5 → v6 migration through `SaveStore`, and `Championship.test.ts`.
- **Deviations from the plan:**
  - No `CupDef.requires` field and no `expansion` flag yet. Every cup is open, and availability already follows the built worlds, so neither has a reader until X3 (flag) and M8 (unlock rules).
  - The cup sim still runs the five real Neon Cup races. The "second cup is honoured" proof is in the unit tests (a cup's length and worlds come from its own definition), not in a second 5-race sim, which would add about 10 s to CI for no new coverage.


**Design decisions:**
- A cup is data: `content/cups.ts` exports `CUPS: readonly CupDef[]`, with `CupDef { id, name, worlds: readonly WorldId[] (5), requires?: … }`.
  - `neon` — **NEON CUP**: `neon-bay`, `sunset-mesa`, `cryo-station`, `jade-ruins`, `orbital-ring`. This is the §GP cup with its worlds unchanged.
  - `storm` — **STORM CUP**: `sunset-mesa`, `tempest-spire`, `jade-ruins`, `cinder-forge`, `abyss-line`.
- A cup is **available** when every one of its worlds is `built` (and, for a cup with a world behind `expansion`, when that flag is on). The Storm Cup therefore appears by itself in X6. Until then the Grand Prix screen shows one cup and looks as it does today.
- Unlock rules are data (`CupDef.requires`), but every cup is open until M8's World Tour exists, as §GP decided.
- Points, grid, tiebreak, retire and no-restart rules do not change. The cup bonus is paid per cup.
- **Trophies are per cup and tier.** Trophies won before save v6 belong to the Neon Cup.
- **Championship:** designed now, built as data and pure functions only. No screen, no save field, no payout. M8 decides those.
  - A season is every available cup, in `CUPS` order, at one tier.
  - Season score = the sum of a racer's cup points. Ties break on cups won, then on the best cup rank, then on ship id (a total, stable order, as in §GP).
  - The winner earns a Champion trophy for that tier (the function returns it; nothing stores it yet).

**Build steps:**
1. `content/cups.ts` with `CUPS`, `cupById`, `availableCups(features)`, and a unit test that every cup has 5 distinct known worlds.
2. `game/modes/GrandPrix.ts`: remove `GP_WORLDS = WORLDS.map(…)` and `GP_RACES`. `CupState` gains `cupId`. `newCup(cupId, tier)`, `cupRaces(cup)`, `cupFinished`, `cupWorld` read the cup's own world list. **This is the fix for the hidden bug: today a sixth world would make the existing cup 6 races long.** Add a regression test that adding a world to `WORLDS` does not change any cup.
3. Trophies: `Profile.trophies` becomes `Record<cupId, AITier[]>`. `addTrophy(trophies, cupId, tier)`, `hasTrophy`.
4. Save v6 (`save/schema.ts`, `migrations.ts`): migration 5 → 6 sets `cup.cupId = 'neon'` on a cup in progress and turns `trophies: AITier[]` into `{ neon: [...] }`. The sanitizer drops a saved cup whose `cupId` is unknown or unavailable (the cup ends; nothing else is lost) and drops unknown cup ids from trophies. `SaveStore` tests: the migration, an old v5 save with a cup in progress, a bad `cupId`.
5. `game/modes/Championship.ts` (pure): `seasonCups`, `seasonStandings(cupResults)`, `seasonChampion`. Unit tests for the sum, each tiebreak and a season with one cup.
6. UI: `ui/screens/GrandPrix.tsx` lists the available cups (one card each: name, the 5 world chips, the trophies per tier). With one cup it keeps today's layout. `CupStandings.tsx` shows the cup's name and "RACE n OF 5". The pilot card shows trophies grouped by cup. Pad focus and spatial navigation as today.
7. `App`: `cupRace`, `currentWorld` and `bookCupRace` read the cup through `cupById(cup.cupId)`.
8. Tests: update `GrandPrix.test.ts`, `grandPrix.sim.test.ts` (five real races of the Neon Cup, reload mid-cup; plus a synthetic second cup made of built worlds, to prove the list is honoured) and `e2e/grandprix.spec.ts`.

**Done when:**
- [ ] The Neon Cup plays exactly as the §GP cup did (same e2e, same sim).
- [ ] A v5 save with a cup in progress and trophies loads as v6 with both kept.
- [ ] Adding a world to `WORLDS` changes no cup (test).
- [ ] The championship functions are tested; nothing in the UI shows them.
- [ ] Web and iOS: a pad-only cup start, race, standings, reload, CONTINUE CUP.

**Device check (no fps gate; nothing renders differently in a race):** on iOS with the 8BitDo, start the Neon Cup, finish race 1, close the app on the standings screen, reopen, CONTINUE CUP.

---

### X2 — Environment effects framework — ✅ BUILT (PR #34; waiting on the user's look approval of Neon Bay and the device gate)

**As built (PR #34)** (read before X4 or X7):
- **Code:**
  - `graphics/envfx/EnvFxSpec.ts`: the data format, `ENVFX_QUALITY` per preset, `resolveEnvFx(spec, level, reducedMotion)`, `planDrawCalls`, `flashTime` (pure, 7 tests).
  - `graphics/envfx/Weather.ts` (one instanced quad mesh in a 90 × 50 × 90 m box round the camera, wrapped in the vertex shader; streaks follow the motion relative to the camera), `FogSheets.ts`, `Shafts.ts`, `SetPieces.ts`, `WetDeck.ts`, and `EnvFx.ts` (the orchestrator; 5 tests on Neon Bay).
  - Colour grade and the lightning flash are uniforms in the final pass (`shaders/chromatic.ts`, `PostFX.setGrade` / `setFlash`). The grade maths is compiled in only when a world has a grade (`GRADE` define, set at world change, before the warm-up).
  - Surface particles: `Effects.setSurface` and `emitSurface` in the shared point pool.
  - `WorldTheme` gained optional `envfx` and `roleMaterial(role)`. `GraphicsSystem` owns one `EnvFx`: `applyTheme` → `setWorld`, `setTrack` → `build`, `update`, and the flash lifts the hemisphere and fill lights.
- **Neon Bay's set** (`themes/neonBay.ts` `envfx`): rain, wet-look deck, sea mist, searchlight shafts, 2 airships (`airship_0` in `build_props.py`; `props.glb` 28 → 36 KB; the other four worlds' GLBs rebuilt byte-identical), far lightning, spray, a cool grade.
- **Checks made:**
  - Every effect sits outside the track corridor: shafts 94 m or more from the centre line, airships 390 m or more.
  - The wet-deck streak colours match their rails (the deck's v coordinate is 0 at the left rail, 1 at the right).
  - The airships were lowered from 240 m to 130 m above the track centre. At 240 m they were above the chase camera's view; at 130 m one is in view for about a third of a lap.
  - Low drops the shafts and the wet deck and draws 1 fog sheet; Med draws half the shafts and 2 sheets. Reduced motion stops the flash and halves the streaks.
  - Sunset Mesa (no `envfx`) is unchanged: an empty effects group, the same 41 shader programs, the same 104 draw calls, an untouched deck material. Shots: `docs/v2/shots/x2/sunset-mesa-before.jpg` and `-after.jpg`.
  - The smoke test now runs one race per preset (High, Med, Low) and fails on a console error or a shader compiled mid-race.
- **Desktop perf** (`scripts/perf-desktop.mjs --quality high,med,low --seconds 25 --audit`, 8-ship Neon Bay):

  | Preset | fps | p50 / p95 / p99 ms | Grid-frame draw calls | Race median draw calls | Triangles |
  |---|---|---|---|---|---|
  | High, before (#33) | 60 | — / 16.8 / — | 161 | 106 | 147k |
  | High, after | 60.0 | 16.7 / 16.8 / 16.8 | 166 (+5) | 112 | 153k |
  | Med, before | 60 | — / 16.8 / — | 161 | 107 | 140k |
  | Med, after | 59.9 | 16.7 / 16.8 / 16.8 | 166 (+5) | 111 | 144k |
  | Low, before | 60 | — / 16.8 / — | 141 | 86 | 126k |
  | Low, after | 59.9 | 16.7 / 16.7 / 16.8 | 145 (+4) | 90 | 128k |

  The effects group costs 5 draw calls (4 on Low) against a budget of 6. Ship draw calls are unchanged (113 on the grid frame at High and Med, 93 at Low).
- **Tests:** 470 unit and sim tests in 56 files; e2e 15/15.
- **Deviations from the plan:**
  - Height fog is drawn as up to 3 drifting sheets in one instanced draw call, not as a height term in every material's fog. A height term would mean patching every lit and custom shader.
  - The Sunset Mesa check is structural (programs, draw calls, materials) plus a pair of shots, not a pixel diff. The sky and speed lines animate on the wall clock, so two runs never match pixel for pixel.
- **Still open:** the user's look approval of Neon Bay's set, and the device gate (iPhone and iPad, 8-ship Neon Bay).


**Design decisions:**
- Effects in priority order (impact per frame-time cost): colour grading; weather particles; height fog and fog banks; animated sky layers and lightning flashes; surface reactions; drifting set pieces; wet-look deck; light-shaft cards.
- Every effect is **data in the world's theme**; it scales by preset (Low may drop it); reduced motion turns off flashes and shakes; **no draw calls per ship**; it never changes gameplay.
- Time of day per race is not built. `EnvFxSpec` is plain data so a later variant can swap it.
- X2 builds the framework and proves each effect on **Neon Bay only** (light rain, wet-look deck, one drifting airship, a colour grade). The other four 2.0 worlds get their sets in X7; the new worlds get theirs in X4–X6.

**Shape of the code:**
- `graphics/envfx/EnvFxSpec.ts`: the data a theme declares.

  ```ts
  export interface EnvFxSpec {
    grade?: { lift: [r, g, b]; gamma: [r, g, b]; gain: [r, g, b]; saturation: number };
    weather?: { kind: 'rain' | 'snow' | 'embers' | 'spores' | 'dust' | 'bubbles' | 'meteors';
                count: number; fall: number; wind: [x, z]; size: number; color: number; streak: number };
    heightFog?: { base: number; falloff: number; color: number; bankScale?: number; bankSpeed?: number };
    lightning?: { rate: number; color: number; flash: number };          // visual only; hazard strikes call flash() too
    surface?: { kind: 'spray' | 'dust' | 'sparks'; color: number };       // behind grounded ships
    setPieces?: { prop: string; count: number; path: 'orbit' | 'line'; radius: number; height: number; speed: number }[];
    wetDeck?: { gloss: number; streak: number };
    shafts?: { count: number; color: number; angle: number; width: number; opacity: number };
  }
  ```
- `WorldTheme` gains `readonly envfx: EnvFxSpec` (empty object = today's behaviour, so the four untouched themes need one line each).
- `graphics/envfx/EnvFx.ts` owns the runtime for the active theme: `setSpec(spec, track, props)`, `setQuality(q)`, `setReducedMotion(on)`, `update(camera, time, dt, ships)`, `flash(strength)`, `dispose()`. `GraphicsSystem.setWorld()` hands it the theme's spec.
- **Colour grading:** uniforms in the existing final pass (`ChromaticPass`, which already draws the vignette on every preset since §H). No new pass, no LUT texture.
- **Weather:** one `THREE.Points` (or one instanced quad mesh for streaks) in a box that follows the camera; positions wrap in the vertex shader from a time uniform, so there is **no per-frame CPU work and one draw call**. Bubbles and embers rise (negative `fall`). The track feature `wind` (X4) can lend its direction to `weather.wind` so the rain slants with the gust.
- **Height fog:** extend `shaders/fog.ts` (`FOG_GLSL`, `FogUniforms`) with a height term and an optional drifting bank term. Every material that already includes `FOG_GLSL` gets it with no extra pass.
- **Lightning flash:** scales the hemisphere and fill light and a sky uniform for ~120 ms. With reduced motion the flash is skipped.
- **Surface reactions:** new emit kinds in the existing `Effects` point pool (`MAX_POINTS` 4096, one draw call already), spawned behind grounded ships above a speed threshold.
- **Set pieces:** instances of a named prop from the world's `props.glb` on a slow path outside the 80 m corridor (`PropInstancer`, one instanced mesh per role).
- **Wet-look deck:** a branch in the deck material (lower roughness, plus a streak term that stretches the rail neon along the view direction). No planar reflection, no extra pass.
- **Light shafts:** a handful of additive, depth-tested cards in one instanced mesh, faded by view angle.

**Quality scaling** (`QualityProfile` gains an `envfx` block; `settings/QualityManager.ts`):

| Effect | Low | Med | High |
|---|---|---|---|
| Colour grading | on | on | on |
| Weather particles (× `weather.count`) | 0.3 | 0.6 | 1 |
| Height fog | on (no bank motion) | on | on |
| Sky layers and lightning flash | on | on | on |
| Surface reactions | player only | all ships, 0.6 | all ships |
| Set pieces | 1 per kind | all | all |
| Wet-look deck | off | on | on |
| Light shafts | off | on (half count) | on |

Reduced motion: no lightning flash, no camera shake from effects, weather streak length halved.

**Budgets:** at most **+6 draw calls per world** for all effects together (weather 1, set pieces ≤ 3, shafts 1, spare 1); 0 per ship. No new render pass. Shader warm-up covers the new materials (no first-rain hitch).

**Build steps** (commit after each): spec and `EnvFx` skeleton with unit tests for quality scaling → colour grading → weather particles → height fog → lightning flash → surface reactions → set pieces → wet-look deck → light shafts → Neon Bay's spec and `perf-desktop` table.

**Done when:**
- [ ] Each of the 8 effects works from data on Neon Bay at Low, Med and High, and respects reduced motion.
- [ ] A theme with `envfx: {}` renders as before (screenshot diff on Sunset Mesa).
- [ ] Draw calls: +6 or fewer on Neon Bay, 0 per ship (`perf-desktop --audit`).
- [ ] Desktop p95 unchanged on every preset.
- [ ] e2e: a race on each preset with no console errors.
- [ ] **Device gate** (8-ship Neon Bay) and the user's look approval of Neon Bay's set.

---

### X3 — Upgrades: sidegrades and the Aero slot — ✅ BUILT (PR #35; waiting on the user's look approval of the new parts and the device gate)

**As built (PR #35)** (read before X4):
- **Data:** `content/parts.ts` holds variant A (`PART_EFFECTS`, the 2.0 numbers, unchanged), variant B (`PART_EFFECTS_B`) and `AERO_EFFECTS`. Helpers: `hasVariants(slot, tier)`, `variantOf`, `partKey` / `parsePartKey` (`'0'`, `'1a'`, `'3b'`), `partName` ("Mk III Sprint"), `PART_VARIANT_NAMES`, `STOCK_VARIANTS`. Stock and Aero have one line of parts: their variant is always `'a'`.
- **Contracts:** `PartSlot` has `'aero'`; `PartVariant = 'a' | 'b'`; `ShipStats` has `draftScale`, `pushScale`, `airSteerScale`, `ramMass` (all 1 on a 2.0 loadout).
- **Physics:** `ShipStatsResolver` picks each slot's table by variant. `ShipController` multiplies the slipstream by `draftScale` and the air steering by `airSteerScale`. `PhysicsSystem` sets the collider density to `mass × ramMass`. **`pushScale` has no reader yet: X4's wind and X6's jets must multiply their push by it.**
- **Final B numbers** (Mk II / Mk III / Prototype; two were tuned by the balance sim, see below): Appendix A.
- **Balance sim:** `sim/partsBalance.sim.test.ts`. A solo Legend autopilot races three laps on each of the five tracks with one part fitted. Each B part is within 1% of its A part (the worst pair is the Prototype booster, 0.82%).
- **Save v7:** `Profile.owned` is `Record<PartSlot, string[]>` of part keys. Migration 6 → 7 maps every owned tier to its A key, adds `aero: ['0']`, `parts.aero = 0` and all-A `variants`. The sanitizer drops a key the slot cannot have and unfits a part that is not owned in that variant.
- **Economy:** `owns`, `buyPart` and `equipPart` take a variant (default `'a'`). The two variants of a tier are bought separately at the same price; an owned part refits for free.
- **Rival fits:** `RIVAL_FITS` gained Aero (Stock, Stock, Mk II, Mk III by tier). `RIVAL_VARIANTS` by personality: aggressive fits Sprint, Burst and Plate; steady fits variant A; erratic fits Sprint and Agility. Rookie rivals stay all Stock.
- **Assets:** `blender/parts/build_parts.py` builds 32 parts (`<slot>_t<tier>`, `<slot>_t<tier>b`, `aero_t0..3`). `parts.glb` is 296 KB of 600 KB; the largest new part has 564 triangles; every part has 3 primitives or fewer. `build_ships.py` adds `socket_aero` on the nose deck of each chassis (ARROW's sits further back, where the deck is wide enough). The six hull meshes are bit-identical to before: every mesh primitive was hashed before and after the rebuild.
- **Rendering:** `ShipAssembly.partNodeName` and the `socket_aero` entry. Rivals still merge every part into one mesh per material.
- **Garage** (behind `expansion`): an AERO tab; in the four 2.0 slots, Stock on its own row and then each tier's A and B parts side by side, each with its stat preview and a one-line trade-off. With `expansion` off the Garage is the 2.0 one.
- **Desktop perf** (`perf-desktop --audit`, 8-ship Neon Bay; before = the X2 build, #34): 60 fps and p95 16.8 ms on High, Med and Low, before and after. Grid-frame draw calls 166 → 170 on High and Med and 145 → 147 on Low: the player's ship gained the Aero part (2 meshes, drawn again in the shadow pass on High and Med). Rival ships did not change. Race median 112 → 114, 111 → 115, 90 → 92.
- **Tests (484 in 57 files; e2e 15/15):** unit tests for the data, resolver, economy, migration and sanitizer; `e2e/garage.spec.ts` buys and fits every chassis × tier × variant plus Aero on Low, Med and High.
- **Deviations from the plan:**
  - `Loadout.variants` is optional and partial (missing means `'a'`), not a required record. Every 2.0 loadout literal, test and sim then stays valid as written.
  - Sprint's top speed is +2 / +4 / +7, not +1 / +2 / +4, and the Prototype Burst costs 11 energy, not 12. With the planned numbers Sprint lapped 1.0–1.4% slower than Velocity and the Prototype Burst 1.4% slower than Longburn.
  - No permanent hash check of the hull meshes in `check-assets`. A pinned hash would fail on every later, intended chassis change. The comparison was run once for this PR.
  - `expansion` stays **off** in this PR. The plan turns it on when X3 is complete, but the user has not approved the look of the new parts yet. Turn it on in the commit that records that approval. Rivals already use the new parts whatever the flag says.
  - The Garage has 8 tabs with `expansion` on; at 1280 px they wrap to two rows.
- **Still open:** the user's look approval of the 16 new parts (`docs/v2/shots/x3/parts-sheet.jpg`), and the device gate.

**Design decisions:**
- **Sidegrades** at Mk II, Mk III and Prototype in the four 2.0 slots. Variant A is the 2.0 part with unchanged numbers; variant B is new. Same price per tier (600 / 1500 / 3200). Each is bought separately; owned parts refit for free; nothing can be sold.

  | Slot | A (2.0 numbers) | B | B's starting numbers (Mk II / Mk III / Prototype); tuned by the sims |
  |---|---|---|---|
  | Engine | Velocity | Sprint | topSpeed +1/+2/+4; thrustAccel +6/+11/+15; weight as A |
  | Booster | Longburn | Burst | boostTopSpeed +8/+15/+22; boostCost 14/13/12; boostTime 1.3/1.35/1.4 |
  | Stabilizer | Grip | Agility | steer ×1.08/1.15/1.22; lateralGrip +0/+0.2/+0.5; topSpeed −0.5/−1/−1.5 |
  | Hull | Cell | Plate | energyMax +3/+7/+10; damageTakenScale ×0.85/0.75/0.65; weight +0.05/+0.09/+0.14; ram mass ×1.1/1.2/1.3 |

- **Balance rule:** for each slot and tier, the mean lap-time difference between A and B over every built track (Legend autopilot, other slots Stock) is ≤ 1%. `sim/parts.sim.test.ts` enforces it. Tune B's numbers, never the assertion.
- **Aero**, a fifth slot, four tiers, no variants, the same prices:

  | Tier | Draft bonus | Push from wind and jets | Steering in the air | topSpeed |
  |---|---|---|---|---|
  | Stock / Mk II / Mk III / Prototype | ×1 / 1.15 / 1.3 / 1.5 | ×1 / 0.9 / 0.8 / 0.7 | ×1 / 1.1 / 1.2 / 1.3 | −0 / −0.3 / −0.6 / −1 |

  The wind and jet term has no effect until X4 and X6; the draft and air terms work on every 2.0 world.
- **Models:** every new part is its own model: 12 variant-B parts and 4 Aero parts (32 in total), built in `blender/parts/build_parts.py` under the §V rules (trim UVs, baked vertex AO, ≤ 1.5k triangles, ≤ 3 primitives, `parts.glb` ≤ 600 KB). B variants must read as different at a glance from their A part (silhouette, not only colour). Node names: `<slot>_t<tier>` stay for A; B is `<slot>_t<tier>b`; Aero is `aero_t0..t3`.
- **Aero socket:** `socket_aero` near the nose of each of the 6 chassis (per-chassis position in `build_ships.py`, like `hullSock`). This re-exports the six ship GLBs; **the hull meshes must come out byte-identical** apart from the added empty. The §V V3 look approval is not affected.
- **Rival fits** (Appendix A): variants by personality; Aero Stock on Rookie and Pilot, Mk II on Ace, Mk III on Legend. Rookie stays all Stock, so SPEC §4.4's rule holds.
- **Save v7.**

**Build steps** (commit after each slot):
1. Contracts: `PartSlot` gains `'aero'`; `PartVariant = 'a' | 'b'`; `Loadout.variants: Record<PartSlot, PartVariant>`; `ShipStats` gains `draftScale`, `pushScale`, `airSteerScale`, `ramMass` (all 1 at Stock, so every 2.0 test passes unchanged: the same proof as M1's stats parity).
2. `content/parts.ts`: effects per slot → variant → tier; `PART_VARIANT_NAMES`; `partKey(slot, tier, variant)`. `physics/ShipStatsResolver.ts` reads them. `physics/Drafting.ts` and `ShipController` consume `draftScale` and `airSteerScale`; ship-to-ship push uses `ramMass`.
3. Save v7: `owned: Record<PartSlot, PartTier[]>` becomes `owned: Record<PartSlot, string[]>` of part keys (`'1a'`, `'2b'`…); migration 6 → 7 maps each owned tier to its A variant, adds `aero: ['0']`, `loadout.parts.aero = 0` and `variants` all `'a'`. Sanitizer and `SaveStore` tests.
4. `content/economy.ts`: `buyPart` and `equipPart` take the variant.
5. Blender: one slot per commit (engine B, booster B, stabilizer B, hull B, aero), then `socket_aero` on the six chassis. `check-assets`: the new node names, the socket, the budgets, and a hash check that the hull meshes did not change.
6. `ShipAssembly`: the Aero part on `socket_aero`; `mergeByMaterial` for rivals already merges every part, so **rival draw calls stay ≤ 6**. The player's ship gains one part (≤ 3 calls) on one ship only.
7. Garage: an AERO tab; in each slot tab a two-way A/B picker per tier with both stat previews; `ui/garageModel.ts` normalises the bars over the new range. Behind `expansion` until this PR is complete, then on.
8. `content/pilots.ts` `RIVAL_FITS`: variants by personality, Aero by tier.
9. Sims: the A/B balance test; the tier matrix on all 5 worlds with the new fits; the SPEC §9 balance targets.
10. `e2e/garage.spec.ts`: cycle every chassis × slot × tier × variant on Low, Med and High.

**Done when:**
- [ ] Every 2.0 physics and sim test passes unchanged with all-A, Stock-Aero loadouts.
- [ ] Each A/B pair is within 1% per lap (sim).
- [ ] A v6 save loads as v7 with every owned and fitted part kept.
- [ ] 32 parts pass `check-assets`; `parts.glb` ≤ 600 KB; ship assets ≤ 2 MB; hull meshes unchanged.
- [ ] Rival draw calls are not up (`perf-desktop --audit`).
- [ ] Rookie-assisted autopilot on Stock still finishes top 3 on every track.
- [ ] **The user approves the look of the new parts** (a parts sheet in the PR body) and the **device gate** passes (8-ship Neon Bay, mixed field).

---

### X4 — World 6: Tempest Spire (crosswinds and lightning) — ✅ BUILT (gameplay PR #37; the look in #66, 2026-12-11; the look approved with #66, 2026-12-13); the device gate is in `OWNER_CHECKS.md`

**As built: the look (branch `v2/x4-tempest-look`, from `main` at `279936c`)** (read before X5's and X6's looks):
- **Source:** `assets/reference/worlds/tempest-spire/chosen.jpg` (the owner's Gemini pick, committed with Cinder Forge's and Abyss Line's, resized to 2000 × 1125). Art-deco towers in a violet storm, a lightning-rod mast and a searchlight platform on the concept sheet; yellow and teal rails (the world palette already had them, unchanged).
- **Theme** (`graphics/themes/tempestSpire.ts`, `TempestSpireTheme`, registered in `themes/index.ts`; `props: false` is gone from the world entry):
  - **Sky:** a violet storm ceiling. Cloud masses drift on a ceiling plane over a near-black zenith, and the horizon takes the fog's colour. A forked bolt (a jagged core, one branch, the cloud lit where it leaves it) may appear in each 1.9 s slot somewhere round the horizon.
  - **Cloud floor** (`cloud-floor`): a plane at `CLOUD_Y` = 0, 56–75 m under the road, following the camera. Billows at two scales drift with the wind. Cells of 900 m flicker with in-cloud lightning, violet or now and then teal. It fades into the fog. There is no ground: tower, mast and pier feet stand in the cloud, and so do the track's pylons.
  - **Beams** (`beams`): one instanced draw call of open additive cones, two per searchlight, aimed from the lamp lenses. They lean out from the vertical and sweep slowly in the vertex shader. They are built with the scenery (from the layout, even without `props.glb`), so nothing compiles mid-race.
  - **Reduced motion:** no bolts in the sky or the clouds, and the beams hold still (`setReducedMotion`).
  - **Layout** (deterministic, `sceneryLayout`):
    - 90 deco towers: 34 within 520 m of the road, at least 60 m clear past their footprint, and 56 on the skyline 600 m–3.2 km out, two in three of them the lighter `deco_1`. Their bases are 15–120 m (× scale) under the cloud floor.
    - 19 lightning-rod masts: three along each lightning field, within 60 m of its strike line, plus one every 300 m elsewhere. The tips stand 40–55 m over the deck.
    - 9 searchlight platforms (10 tried round the lap; one found no clear ground): the deck is at the road's height and the cantilever reaches toward the road.
    - Every prop is at least 26 m clear of the road past its footprint (`TEMPEST_FOOTPRINT`).
- **Props** (`blender/props/build_props.py` `build_tempest_spire`; `props.glb` **49.9 KB**, 2,916 triangles):
  - `deco_0` (892 triangles; dark, chrome, neon): four setbacks with lit window strips up every face, gold cornices, chrome corner fins, low side wings, a three-step glowing crown and a chrome mast.
  - `deco_1` (448; dark, neon): a slimmer three-setback tower with the same crown and a dark mast.
  - `rod_0` (860; dark, chrome, neon): 130 m tall. A splayed lattice tower with X-bracing, a gold collar, chrome insulator discs and a spike with a glowing tip.
  - `searchlight_0` (716; dark, neon): a stepped pier, a 90 m-high deck cantilevered on brackets, gold railings and two lamp drums (`SEARCHLIGHT_LAMPS`; the theme reads the same positions).
- **Effects (`envfx`):**
  - rain: 3,400 drops falling at 42 m/s, slanting [6, 2] even between gusts;
  - lightning 5 times a minute;
  - a wet deck (gloss 0.7) with spray;
  - violet mist banks with their base at 22 m, on the cloud floor;
  - a cool, slightly desaturated grade.

  They use 2 draw calls (rain and mist) on every preset, within X2's 6. Low drops the wet deck; reduced motion drops the flashes.
- **Gust end:** `EnvFx.resetWeatherWind()` returns the rain to the spec's slant. `GraphicsSystem` calls it on `ship:wind` with `active: false`, replacing `setWeatherWind(0, 0)` (the deviation below).
- **Tests:** `themes/__tests__/tempestSpire.test.ts` (16) holds:
  - the parts of the concept;
  - the roles (at most 3 per prop);
  - `props.glb` ≤ 150 KB, and footprints that cover each prop;
  - a deterministic layout and the counts;
  - clearances (26 m; towers 60 m), and tower feet under the cloud;
  - rods by each field with their tips 15 m over the deck, and searchlight decks within 25 m of the road;
  - the scenery's draw calls ≤ 14 (13: sky, cloud floor, beams and 10 prop meshes);
  - the beams built with the scenery;
  - the storm's numbers, its budget per preset, and Low and reduced motion.

  `EnvFx.test.ts` holds the gust reset. `assets.test.ts` counts the four props. 1,441 unit and sim tests in total (main: 1,424).
- **Desktop perf** (`perf-desktop --audit --world tempest-spire --features expansion`, 8 ships; SwiftShader in a cloud container, so fps is not meaningful here and the device gate is the owner's):

  | Preset | Race median draw calls (main → look) | Race-frame triangles (main → look) | Theme draw calls | Effects draw calls |
  |---|---|---|---|---|
  | High | 154 → 169 | 156k → 243k | 13 | 2 |
  | Med | — → 169 | — → 191k | 13 | 2 |
  | Low | 119 → 137 | 108k → 146k | 13 | 2 |

  The placeholder drew 1 call for the theme and none for effects. The props cast no shadows. The skyline's 56 towers carry most of the triangles; the levers are `FAR_TOWERS` and the window strips per tier.
- **Sizes:** `public/game` 1,657.5 KB (+49.9 KB); app JS **+3.0 KB** gzip (462,503 → 465,526 bytes; 454.6 of 600 KB). `check-size`'s S line now stops at `main` (462,503 bytes), as G's stops at S. A `looks` line reports the X4–X6 looks' growth with no limit of its own, under the 600 KB total (the owner's choice, 2026-12-11).
- **Shots:** `docs/v2/shots/x4/`: `tempest-spire-{high,low}-t{10,34}.jpg`, `tempest-spire-high-t16.jpg` (over the jump, a flash on), and `tempest-spire-props.jpg` (the four props).
- **Deviations from the plan:**
  - **No `shafts` in the `envfx`** (step 8 listed "searchlight shafts"). The beams come from the searchlights, aim from their lamps and sweep, which the effect set's sun-leaning cards cannot do. They are the theme's own single draw call.
  - **The window glow is 1.4** (Orbital Ring's neon is 3). Towers beside the road bloomed to white under a flash at 1.8.


**As built: the gameplay half (PR #37)** (read before X5, and before building the look):
- **What is done:** build steps 1–7, the placeholder theme of step 8 and the HUD chip of step 9. **What is left (commit point 5):** the real theme, the props, the effect set, the perf table on the real look and the shots. All of it needs `chosen.jpg`.
- **Wind** (`track/features/wind.ts`): `buildWinds`, `windGust(w, t)` (0..1), `windSpan` (the push fades over the first and last 20 m of a zone), `windAccel`, `windAt`. `PhysicsSystem.applyWind` hands each ship the push at its place every step (`ShipController.setWind`); the controller adds it to the sideways speed of a **grounded** ship, times `pushScale`. Ships on the grid, retired ships and ships on a split path get none. `ship:wind { shipId, active, dir }` fires when a gust starts or stops pushing a ship (above 0.7 m/s²).
- **Wind numbers** (`sim/wind.hold.sim.test.ts`, 15 cases, on a 280 m zone put on Neon Bay's longest plain straight): a steering ship stays within 0.12 m of its line at 70 and 125 m/s on three lines; a hands-off ship drifts 3.5 m at 70 m/s and 2.0 m at 125 m/s and touches no rail; Aero Prototype drifts 1.75 m where Stock drifts 2.48 m; a ship held above the hover rays is not pushed; the same run twice is identical.
- **Lightning** (`track/features/lightning.ts`): `buildStrikes` places `count` points along a field, either side of the clear lane (`lane`, the same helpers as the mine fields). **The bolt is the last 0.2 s of each point's cycle**, so no point strikes at t = 0 without a warning. The points of a field are staggered by the golden ratio. `PhysicsSystem.checkLightning` tests a 3 m sphere at hull height against each hull box while a bolt is down, one hit per ship per strike. Normal: 6 energy × `damageTakenScale` and `empLock` = 3 s. Rookie: velocity × 0.85 only. A Shield takes the strike and drops (`item:shield` with `blocked: 'lightning'`). Event: `hazard:lightning { shipId, strike, point }`.
- **Track** (`content/tracks/tempest-spire.json`, from `scripts/track-design.mjs`): 4,341 m, about 36.8 s at Pilot pace, minimum radius 102 m, elevation 56–75 m. Three wind zones: 290 m on the long bridge pushing right; 320 m through the 420 m-radius sweeper pushing outward; 240 m pushing inward before the chicane. Two lightning fields of 5 points (periods 4.5 s and 5 s, lanes +2 m and −2 m). One 60 m jump, the pit and two dash plates. The design tool takes `{ type: 'wind', from, len | to, dir, period, phase, duty, accel? }` and `{ type: 'lightning', from, to, count, period, phase, lane }`.
- **Validator** (`TrackValidate.ts`, issue codes `wind` and `lightning`): no zone or field on a jump (ramp to landing blend), a pipe, a loop or the start and pit area; wind not within 60 m of a corkscrew; zones do not overlap; a zone is at least 80 m long; gust 0–12 m/s²; the gust is on and off for at least 1.5 s; a field's period is at least 3.7 s (the Rookie warning must fit); a field is never inside a wind zone.
- **AI** (`AIDriver`): it aims upwind by `look · push / (grip · speed)` (the offset that cancels the gust's steady drift, from its own copy of the wind timeline), and `avoidHazards` adds a band for a strike circle only when its bolt lands within 0.45 s of the hull crossing it.
- **World entry:** `WorldDef.expansion` and `worldsFor(features)` (`content/worlds.ts`). The Worlds screen and the Grand Prix cup list read it. `?world=tempest-spire` races the world whatever the flag says. `WorldDef.props: false` stops the app from fetching a `props.glb` that does not exist yet.
- **Placeholder theme** (`graphics/themes/placeholder.ts`): a flat two-colour sky tinted with the world's left rail colour, plain lights, no props, no `envfx`. Registered under `tempest-spire` in `themes/index.ts`. **Replace that one line when the real theme exists, and delete `props: false` from the world entry.**
- **Telegraph visuals** (built with the track, so the warm-up compiles them; 4 draw calls for the whole track): `windVisual.ts` (streamers on both rail tops that stand out across the road in a gust and hang limp between gusts; rows of deck chevrons that light up and run across the road with the gust) and `lightningVisual.ts` (each circle always shows dimly, brightens with a quickening pulse over the warning, goes white under a jagged bolt). Both use the palette's accent (electric yellow).
- **Feedback:** HUD chip `WIND` with an arrow that points the way the gust pushes; toast `⚡ LIGHTNING STRIKE`; the boost indicator already reads `BOOST JAMMED` from `empLock`; a sky flash through `EnvFx.flashNow` (0.7 for the player, 0.25 for a rival; nothing with reduced motion); a heavy haptic tap and pad rumble.
- **Sims** (`sim/tempest-spire.sim.test.ts`, 8 races, about 10 s): Rookie and Legend fits finish with no respawn; the tier matrix passes (Pilot and Ace fields clean; mixed field mean position Legend 2.0, Rookie 7.0; Rookie-assisted autopilot P1 from P8; Pilot autopilot P3, 0.4% off the median); an Ace race replays to the same standings and strikes. The AI takes 0–3 strikes per ship in a race.
- **iOS preview builds:** `VITE_FEATURES=<list>` at build time turns flags on in that build (`core/features.ts` `buildDefaults`). The app has no URL for `?features=`. Netlify does not set it.
- **Tests:** 533 unit and sim tests in 61 files (X3: 484 in 57); e2e 16/16 (one new: a Tempest Spire race past a wind zone and a lightning field, no console error, no shader compiled mid-race). `scripts/perf-desktop.mjs` takes `--world <id>`.
- **Desktop perf on the placeholder theme** (`perf-desktop --audit`, 8 ships; not the gate, which is measured on the real look):

  | World, preset | fps | p50 / p95 / p99 ms | Grid-frame draw calls | Race median draw calls | Triangles |
  |---|---|---|---|---|---|
  | Tempest Spire, High | 60.0 | 16.7 / 16.8 / 16.8 | 152 | 106 | 114k |
  | Tempest Spire, Med | 59.9 | 16.7 / 16.8 / 16.8 | 152 | 106 | 114k |
  | Tempest Spire, Low | 60.0 | 16.7 / 16.8 / 16.8 | 131 | 76 | 108k |
  | Neon Bay, High (shared code; X3 was 170) | 59.9 | 16.7 / 16.7 / 16.8 | 170 | 138 | 141k |
  | Neon Bay, Low (X3 was 147) | 60.0 | 16.7 / 16.7 / 16.8 | 147 | 102 | 118k |

  The track visual is 17 draw calls on Tempest Spire against 9 on Neon Bay: 4 for the wind and lightning telegraphs, the rest for the jump. Ship draw calls did not change.
- **Deviations from the plan:**
  - The lightning flash and the weather slant are wired in `GraphicsSystem.attachBus`, where every other event effect is, not in `RaceSession`. No pass-through methods were needed.
  - **`setWeatherWind(0, 0)` on the end of a gust clears the theme's own base wind.** The placeholder has no weather, so nothing shows it. When the real theme has rain, restore the spec's `weather.wind` at the end of a gust instead. *(Done with the look: `EnvFx.resetWeatherWind()`.)*
  - `LightningFeature` has `lane` (as the mine fields do). The plan's type did not list it, and "always leaving a clear lane" needs it.
  - No track-count assertion failed: `assets.test.ts` only changes when the world has props.
  - The hold sim uses a zone on Neon Bay, so it does not depend on the new track.
- **Not asked for, in this PR:** the `VITE_FEATURES` build switch (without it the owner cannot see a flagged world on a device); haptics and rumble on a strike.

**Original plan.** Branch `v2/x4-tempest-spire` from `v2/x3-upgrades` (PR #35). The design decisions and build steps below are settled. The build notes come first: they are facts about the code as it stands after X1–X3 that the steps rely on.

**Build notes from X1–X3 as built (read before step 1):**
- **What exists and is ready to use:**
  - `ShipStats.pushScale` (Aero, X3). **Nothing reads it yet.** The wind force in `ShipController` must multiply by it; step 1's hold test proves it (Aero Prototype drifts less than Stock).
  - `EnvFx.setWeatherWind(x, z)` and `EnvFx.flashNow(strength, color)` (X2). **`GraphicsSystem` does not expose them yet.** Add two pass-through methods there and call them from `RaceSession` on `ship:wind` (the player's ship only) and `hazard:lightning`. `flashNow` already does nothing with reduced motion on.
  - `PhysicsSystem.hazardTime` is the deterministic hazard clock; the gate hazard is the model for a timed hazard (`track/features/gate.ts`, `gateVisual.ts`, the `hazard:gate` event, `HazardPolicy.telegraphScale`, `damage` and `hitSpeedScale` in `core/hazards.ts`).
  - `ShipState.empLock` is the boost jam; `ItemSystem` owns the Shield. A strike must go through the same "is this ship shielded" check as a mine hit.
  - `AIDriver` already takes `{ hazardClock, liveMines }` and has `avoidHazards`. `sim/worldRace.ts` and `sim/tierMatrix.ts` run a world's races: `describeTierMatrix('tempest-spire')` is all step 7 needs beyond the file's own Rookie and Legend races.
  - The rival fits now include B parts and Aero (X3). Tier-matrix results on the new track are therefore measured with those fits.
- **What does not exist yet and X4 must add:**
  - **A way to hide a built world.** Today a world shows as soon as `built` is true, and a cup is available when all its worlds are `built` (`content/cups.ts` `cupAvailable`). Add `WorldDef.expansion?: true` and one helper, `worldsFor(features)`, that drops expansion worlds when the flag is off. `WorldSelect`, `MainMenu` and `availableCups` read the helper. `?world=tempest-spire` keeps working for QA whatever the flag says. The save sanitizer has no feature set: it keeps a saved world that is `built`, which is correct.
  - **A placeholder theme.** `graphics/themes/index.ts` `createTheme` falls back to Neon Bay's theme for an unknown world. Add `themes/placeholder.ts` (flat sky, the world's palette, no props, no `envfx`) and register it under `tempest-spire` until `chosen.jpg` arrives. Do not let the new world fall back to Neon Bay's look.
  - `WorldId` is a closed union and `content/worlds.ts` says "the five worlds": widen both. Tests that pin counts will fail and must be updated with the reason in a comment, as X2 did for the prop count: `src/assets/__tests__/assets.test.ts` (report keys, once the world has props) and any world-count assertion `tsc` or the tests point to.
  - `scripts/perf-desktop.mjs` always races Neon Bay. Add a `--world <id>` argument so the PR's perf table is measured on Tempest Spire.
- **Rules learned the hard way in X2 and X3:**
  - The smoke test fails on any shader compiled after the lights go out. Every new material (streamers, strike circles, bolts) must exist before the warm-up: build them in `setTrack`, hidden, never on first use.
  - `?seed=N` switches the game to a generated Neon Bay track. Do not put it in screenshot or perf URLs.
  - On this Mac run `npm test -- --maxWorkers=3` and `npm run smoke -- --workers=1`. The full gate takes about 12 minutes; run it in the background.
  - Wind on the hazard clock means an identical force in every run. The hold test's "same run twice is identical" case guards that; do not seed anything from `Math.random` or wall time.

**Commit points** (push after each; open the PR as a draft after the fourth):
1. The wind hold sim (failing), then the wind feature until it passes.
2. The lightning feature with its hazard sim cases.
3. Authoring support, `tempest-spire.json`, the validator rules and the SVG preview.
4. AI, the world entry behind `expansion`, the placeholder theme and `sim/tempest-spire.sim.test.ts` with the tier matrix. **This is the gameplay half: open the PR as a draft here.**
5. Only with `assets/reference/worlds/tempest-spire/chosen.jpg` present: the real theme, props, effect set, HUD chip, perf table and shots; then mark the PR ready. Without the image, leave the draft and start X5's gameplay half on a branch stacked on this one.

**Design decisions:**
- **Look:** art-deco towers above a permanent thunderstorm; rain, lightning rods, searchlights. Palette: storm violet / electric yellow / teal. From `assets/reference/worlds/tempest-spire/chosen.jpg`.
- **Gimmick, crosswind zones.** A new `TrackFeature`: `{ type: 'wind'; dStart; dEnd; dir: 1 | -1; accel; period; phase; duty }`.
  - Inside the zone a lateral acceleration acts on every grounded ship, across the road, while the gust is on. The gust runs on the hazard clock (`PhysicsSystem.hazardTime`), ramps over 0.5 s, and is identical in every sim run.
  - Starting numbers: `accel` 7 m/s² × the ship's `pushScale` (Aero), which drifts a hands-off ship about 3 m across a zone. Steering holds the line. Rails catch a ship that does nothing.
  - No wind on jumps, in the pit, or within 60 m of a corkscrew. The validator checks this.
  - **Telegraph:** streamers on the rails that point with the gust, and the rain slants with it (`EnvFx` weather wind). A zone is visible from 150 m.
- **Hazard, lightning.** A new feature: `{ type: 'lightning'; dStart; dEnd; count; period; phase }` places strike points in lanes, always leaving a clear lane (the stone-gate rule).
  - A strike circle (radius 3 m) glows for 1.5 s × `telegraphScale`, then strikes for 0.2 s.
  - **Normal rules:** 6 energy × `damageTakenScale` and a 3 s boost jam (reuses `empLock`). A Shield blocks it.
  - **Rookie rules:** no energy loss, no boost jam, velocity × 0.85.
  - Reduced motion: no full-screen flash; the circle and the bolt mesh still show.
- **AI:** counter-steers the gust from the timeline (feed-forward on the known `accel`); avoids strike circles as it avoids mines (`avoidHazards` bands that exist only during the warning and strike).
- **Other:** `airGravityScale` 1.0; no unlock gate; `expansion` flag until this PR is complete.
- **Track shape:** about 4.3 km, a 36–40 s lap; three crosswind zones (one on a long straight, one through a fast sweeper pushing outward, one pushing inward before a chicane); two lightning fields; one jump between towers (no wind on it); the pit and two dash plates.

**Build steps** (test first):
1. `sim/wind.hold.sim.test.ts`, written before the feature: at 70 and 125 m/s, on 3 lines, a steering ship holds its line within 1.5 m through a zone; a hands-off ship drifts 2–4 m and stays inside the rails; Aero Prototype drifts less than Stock; the same run twice is identical.
2. `track/features/wind.ts` (`buildWinds`, `windAccel(w, t)`), contracts, `ShipController` force, `ship:wind { active, dir }` event.
3. `track/features/lightning.ts`, `physics` strike test (analytic circle vs hull, like the mines), `hazard:lightning`, `HazardPolicy`, Shield. `sim/hazards.sim.test.ts` cases: normal and Rookie rules, clear lane, determinism.
4. Authoring: `scripts/track-design.mjs` segments take `wind` and `lightning`; `TrackValidate` rules; `tempest-spire.json`; SVG preview draws both.
5. AI: gust feed-forward and strike avoidance.
6. `content/worlds.ts` entry (`WorldId` union, order 6, palette, `built: true`, hidden without `expansion`), `Appendix B` row.
7. `sim/tempest-spire.sim.test.ts` with the `tierMatrix` (4 tiers, mixed field, Rookie-assisted, Pilot balance), under 60 s.
8. Placeholder theme, then **(needs `chosen.jpg`)** `graphics/themes/tempestSpire.ts` (storm sky shader with cloud floor and in-cloud lightning, towers, rods, searchlights), `blender/props/build_props.py` `build_tempest_spire`, and its `envfx` (heavy rain, lightning flash, wet-look deck, spray, searchlight shafts, height fog over the cloud floor).
9. HUD: a wind arrow chip while in a zone; a strike warning uses the existing hazard styling. Audio hooks are events only (M6 adds sound).

**Done when:**
- [x] The wind hold test and the hazard tests pass; hazards are deterministic.
- [x] The 4-tier sims pass: all 8 ships finish, order roughly follows tier, the SPEC §9 balance targets hold.
- [x] `tracks:check` passes; the SVG preview is committed; lap 30–45 s.
- [x] World assets ≤ 2.5 MB; `public/game` ≤ 15 MB; effects within X2's budget. *(The look: `props.glb` 49.9 KB; `public/game` 1.66 MB; 2 effect draw calls of 6.)*
- [ ] **The user approves the look**, and the **device gate** passes on Tempest Spire. *(Built on `v2/x4-tempest-look`; shots in `docs/v2/shots/x4/`.)*

---

### X5 — World 7: Cinder Forge (the Plunge and lava geysers) — ✅ BUILT (gameplay PR #38; the look #68, merged into #66, 2026-12-12; the look approved with #66, 2026-12-13); the device gate is in `OWNER_CHECKS.md`

**As built: the look (branch `v2/x5-cinder-look`, from `v2/x4-tempest-look` at `65f1079`)** (read before X6's look, which follows it):
- **Source:** `assets/reference/worlds/cinder-forge/chosen.jpg`. A road on trestles over a crater of lava, chrome smelter towers with cobalt bands and glowing grates, a crucible gantry pouring molten metal, lava-veined basalt, smoke; on the concept sheet the smelter, the gantry and a lava rock spire. Ember orange and cobalt rails (the world palette, unchanged).
- **Theme** (`graphics/themes/cinderForge.ts`, `CinderForgeTheme`, registered in `themes/index.ts`; `props: false` is gone from the world entry):
  - **Sky:** smoke overhead, near-black, its masses lit orange from beneath toward the horizon; an ember band at the horizon; three plumes rising beyond the crater.
  - **Lava floor** (`lava-floor`): a plane at `LAVA_Y` = 8 m, 30–146 m under the road, following the camera. A basalt crust in plates with glowing cracks between them, slow rivers wandering through it, and two placed rivers: one across the road under the jump (the plan's "jump over a lava river") and one beside the Plunge's floor. The lava runs above 1 so the bloom takes it; it breathes and flows. There is no ground: prop and pylon feet stand in the lava.
  - **Crater walls** (`crater-walls`): one mesh round the track, 420 m past its farthest point from the centre (381 m at the closest), from under the lava up a steep slope to a ragged rim 140–320 m up, with a ring of higher peaks 1.5 km further out. Lit red at their feet, with glowing cracks in the lower slopes and lava falls in about one place in four. Built with the scenery, from the track, so nothing compiles mid-race.
  - **Prop materials:** the baked vertex colours on all three roles; the neon role (molten metal, lava, the cobalt bands) at 1.7 so it blooms. Steel and basalt take **their own lava-lit cube environment** (six 16 px faces: smoke above, lava below), not the shared neon studio, whose magenta horizon lit the steel pink.
  - **Reduced motion:** the lava stops breathing and flowing and the lava falls hold still (`setReducedMotion`).
  - **Layout** (deterministic, `sceneryLayout`):
    - 19 basalt bluffs on the rim, one every 150 m where the road is at 145 m or more (not by the jump), alternating sides; stretched so their tops are 8–24 m under the deck.
    - 14 smelter towers: 7 round the Plunge's floor, 7 out on the lava up to 700 m from the road.
    - 8 crucible gantries: 4 beside the Plunge's floor, 2 on the banks of the jump's river, 2 out on the lava.
    - 72 lava spires: 46 within 420 m of the road (clusters of up to 3), 26 out to 1 km.
    - Every prop is at least 26 m clear of the road past its footprint (`CINDER_FOOTPRINT`), and **40 m clear of the Plunge** (`PLUNGE_CLEAR`), so nothing stands over or into the dive, the floor or the climb.
- **Props** (`blender/props/build_props.py` `build_cinder_forge`; `props.glb` **44.8 KB**, 1,845 triangles):
  - `smelter_0` (690 triangles; dark, chrome, neon): 106 m. A basalt-and-iron plinth, a steel body with two cobalt bands and a glowing grate behind dark bars, a narrower upper stage, a capped chimney, four pipes up the sides and two down into the lava.
  - `gantry_0` (576; chrome, neon): 64 m. Two trussed A-frames under a steel beam, a gear and a pulley, a ladle on trunnions tipped 40° and pouring a molten stream into a splash.
  - `crag_0` (275; dark, neon): 70 m. A broad, jagged basalt spire with three spikes round its foot and two lava cracks running into pools.
  - `cliff_0` (304; dark, neon): 158 m at scale 1. A columnar basalt bluff with a ledge, a broken top and lava veins down two faces.
  - **Each prop is an empty with one child mesh per role** (`done_by_role`). Blender 5.2's glTF exporter writes `COLOR_0` only for a mesh's first material (the others export white), which would have lost the molten orange and the cobalt bands. The other worlds are untouched (Tempest Spire rebuilds byte-identical); their later roles were baked white or near it anyway.
- **Effects (`envfx`):**
  - embers: 1,400 rising at 3.5 m/s, drifting [2.5, 1] with a sway, short streaks;
  - heat shimmer (`shimmer` 1; Med and High, never with reduced motion);
  - a red height fog lying on the lava, its top sheet at 30 m (under the Plunge's floor at 38 m);
  - sparks behind the ships;
  - 3 crucible gantries drifting round the crater floor on a 1 km orbit, feet in the lava (the track's mean height is 127 m; the orbit's height is −121 m);
  - 9 light shafts through the smoke, leaning 0.3 rad toward the lava-lit sky;
  - a warm grade.

  They use 5 draw calls on High and Med (embers, fog, shafts, and the gantry's 2 meshes) and 4 on Low (no shafts; one gantry), within X2's 6.
- **Tests:** `themes/__tests__/cinderForge.test.ts` (25) holds:
  - the parts of the concept, and each prop's roles (at most 3);
  - `props.glb` ≤ 150 KB, and footprints and heights that cover each prop (over the child meshes, with their translations);
  - a deterministic layout and the counts;
  - clearances: 26 m from the road, 40 m from the Plunge; every foot under the lava; bluff tops 4–40 m under the rim road; gantries and smelters by the Plunge's floor;
  - the crater walls at least 300 m from the road, and the drifting gantries outside the 80 m corridor and 40 m clear of the Plunge all the way round their orbit;
  - the scenery's draw calls ≤ 14 (13: sky, lava floor, crater walls and 10 prop meshes);
  - the lava floor and the crater walls built with the scenery, and the drifting gantries sharing the scenery's materials;
  - the forge's numbers, the budget per preset counted from `props.glb`, Low, and reduced motion.

  `assets.test.ts` counts the four props.
- **Desktop perf** (`perf-desktop --audit --world cinder-forge --features expansion`, 8 ships; SwiftShader in a cloud container, so fps is not meaningful here and the device gate is the owner's; main is the placeholder look):

  | Preset | Race median draw calls (main → look) | Race-frame triangles (main → look) | Theme draw calls | Effects draw calls |
  |---|---|---|---|---|
  | High | 149 → 167 | 151k → 205k | 12 | 5 |
  | Med | 149 → 167 | 126k → 166k | 12 | 5 |
  | Low | 127 → 134 | 120k → 138k | 12 | 4 |

  The placeholder drew 1 call for the theme and none for effects. The theme's 13 meshes draw 12 calls in the audited frame. The props cast no shadows. The levers are the far spires (26) and the smelters out on the lava.
- **Sizes:** `public/game` 1,702.3 KB (+44.8 KB); app JS **+3.7 KB** gzip over the X4 look (465,526 → 469,226 bytes; 458.2 of 600 KB). The `looks` line reads +6.6 KB for X4 and X5 together.
- **Shots:** `docs/v2/shots/x5/`: `cinder-forge-{high,low}-t10.jpg` (on the rim), `cinder-forge-{high,low}-d2700.jpg` (on the Plunge's floor), `cinder-forge-high-d2080.jpg` (at the top of the dive), and `cinder-forge-props.jpg` (the four props).
- **Deviations from the plan:**
  - **The rim bluffs are a fourth prop** (the concept sheet has three). The concept's road runs between basalt flanks on the rim; without them the rim read as a bridge over open lava.
  - **The props use their own environment map**, not the shared one (above). Tempest Spire's chrome keeps the shared one.
  - **The gantries drift on an orbit round the crater floor**, like the other worlds' set pieces, not on a line over the track: a line path crosses the corridor, and the Plunge must stay clear.
  - **The steel is less mirror-like than Tempest Spire's chrome** (metalness 0.7, roughness 0.35).


**As built: the gameplay half (PR #38)** (read before X6, and before building the look):
- **What is done:** build steps 1–7 and the placeholder theme of step 8. **What is left:** the real theme, the props, the effect set, the perf table on the real look and the shots. All of it needs `chosen.jpg`.
- **The Plunge** (`track/features/plunge.ts`): `buildPlunges`, `inPlunge`, `plungeAccel`, `plungeDiveFoot`, `plungeClimbFoot`. In `ShipController.simulate`, a grounded ship on the main road inside a Plunge gets `−MAGNET_G · PLUNGE_GRAVITY · forward.y` along its heading (`forward.y` is the world-up part of the ship's own heading, so a ship that points downhill speeds up and one that points uphill slows down). The speed limit there is `PLUNGE_SPEED_CAP` (1.2) × top speed, or × boost top speed while boosting, for the whole feature: the dive, the floor and the climb.
  - **A climb never stalls a ship.** Uphill the pull is full above 60 m/s and fades to nothing at 30 m/s (`PLUNGE_STALL_SPEED`). A ship stopped on the climb does not roll back, and it drives out from rest.
  - **Respawn:** `safeRespawnU` sends a ship lost on the dive to 20 m past the foot of the dive. On the floor and the climb a ship comes back where it was.
- **Plunge numbers** (`sim/plunge.hold.sim.test.ts`, 30 cases): at 40, 90, 140 and 180 m/s on five lines a ship holds its line within 1.3 m (0.03 m down the dive hands-off), height error at most 0.06 m, never airborne, no rail hit, no respawn. A ship that enters at top speed (140 m/s) reaches 169 m/s at the foot of the dive, crosses the floor at 167 m/s and leaves the climb at 138 m/s. A coasting ship goes from 33 to 80 m/s on the dive. A boosting ship reaches 202 m/s (cap 228). From rest at the foot of the climb a ship leaves at 107 m/s. The chase camera stays 3.4 m or more above the deck with the ship on screen. The same run twice is identical.
- **Ramp segments in the authoring tool** (`scripts/track-design.mjs`): `{ ramp: { pitch, radius, plunge?: 'in' | 'out' }, y }` is a plan-straight segment from the elevation before it to `y`: a bend, a straight slope and a bend back to the level. Each bend's curvature is a trapezoid (it builds up and fades over `RAMP_EASE` = 10 m), and control points are 6 m apart. The `'in'` ramp starts the `plunge` feature and the `'out'` ramp ends it. A ramp's metres are road metres, not plan metres.
- **Geysers** (`track/features/geyser.ts`): the same field and timeline as lightning, with other numbers: radius 2.5 m, 1.5 s warning (× `telegraphScale`), 1.2 s eruption at the end of each cycle, one hit per ship per eruption. `PhysicsSystem.checkGeysers` → `ShipController.applyGeyser`: 8 energy × `damageTakenScale` and a 10 m/s knock up the road's normal; Rookie rules: velocity × 0.85 only, no knock. A Shield takes it (`item:shield` with `blocked: 'geyser'`). Event: `hazard:geyser { shipId, geyser, point }`.
  - **`track/features/timedField.ts` is new and shared.** Lightning and geysers both build their points and read their timeline through it (`buildTimedPoints`, `pointActive`, `pointWarning`, `pointActiveDuring`, `pointCycle`). `lightning.ts` keeps its exports. `PhysicsSystem.hitTimedPoint` is the one hit test for both. X6's pressure jets can use the same module.
  - **The magnetic lock holds the knock to a bump.** At 120 m/s a hit lifts the hull from 1.2 m to 1.5 m and it settles in half a second (`hazards.sim.test.ts`). The cost of a geyser is the energy, the camera kick and the line change, not a flight.
- **Track** (`content/tracks/cinder-forge.json`): 4,571 m, about 34.5 s a lap at Pilot pace in the race sims (the validator's flat-road estimate is 38.7 s), minimum radius 105 m, elevation 38–154 m. The rim is level at 150 m: an S-bend, two geyser fields of 5 vents (periods 5 s and 5.5 s, clear lanes at −2 m), the Plunge (112 m down at 54.9°, a 260 m floor straight, a 260 m-radius sweeper, a 160 m straight, the climb), a 130 m-radius corner, one 60 m jump, the pit and two dash plates (none on the Plunge).
- **Validator** (`TrackValidate.ts`, issue codes `plunge` and `geyser`): a Plunge is straight in plan and unbanked wherever it slopes, no steeper than 57°, with a vertical radius of at least 115 m, level at both ends, with no other feature, dash plate, wind zone or hazard field on it. **Outside a Plunge, a jump or a loop the road may not be steeper than 12°** (gravity along the road exists only on a Plunge). A geyser field follows the lightning rules, and is never on a Plunge, in a wind zone or over a lightning field; its period is at least 4.7 s.
- **AI** (`AIDriver`): the Plunge's two slopes (not its floor) are centre sections, as the corkscrew and the loop are: no slipstream hunting, no tier mistakes, a line near the centre. `avoidHazards` adds a band for a vent only when it erupts within 0.6 s of the hull crossing it. The corner after the climb needed no change: the climb takes the dive's speed back, so the ship arrives at its normal speed.
- **World entry:** `cinder-forge`, order 7, `expansion: true`, `props: false`, the placeholder theme (`themes/index.ts`). Palette: ember orange and cobalt blue rails, molten yellow for the vents. **Replace the placeholder line and delete `props: false` when the real theme exists.** The Storm Cup still waits for Abyss Line.
- **Telegraph visuals** (`geyserVisual.ts`, built with the track, 2 draw calls for the whole track): each vent is a dim ring that brightens with a quickening pulse over the warning; the eruption is a 16 m column that shoots up, holds and falls.
- **Feedback:** toast `🌋 LAVA GEYSER` (`🛡 GEYSER BLOCKED` with a Shield), the mine's burst effect at the hull, a camera kick, a heavy haptic tap, pad rumble, and the mine's sound until M6.
- **Sims** (`sim/cinder-forge.sim.test.ts`, 8 races, about 10 s): Rookie and Legend fits finish with no respawn; the tier matrix passes (Pilot and Ace fields clean; mixed field mean position Legend 2.0, Rookie 6.7; Rookie-assisted autopilot on the podium from P8; Pilot autopilot P4, 0.01 s off the median); an Ace race replays to the same standings and hits. A field of 8 takes 1 geyser hit in a Rookie race and 5 to 8 in the others (240 vent passes).
- **Tests:** 594 unit and sim tests in 64 files (X4: 533 in 61); e2e 17/17 (one new: a Cinder Forge race past both geyser fields and down the dive, no console error, no shader compiled mid-race).
- **Desktop perf on the placeholder theme** (`perf-desktop --audit`, 8 ships, 15 s; not the gate, which is measured on the real look):

  | World, preset | fps | p50 / p95 / p99 ms | Grid-frame draw calls | Race median draw calls | Triangles |
  |---|---|---|---|---|---|
  | Cinder Forge, High | 59.9 | 16.7 / 16.7 / 16.8 | 148 | 121 | 115k |
  | Cinder Forge, Med | 60.0 | 16.7 / 16.7 / 16.8 | 148 | 122 | 115k |
  | Cinder Forge, Low | 60.0 | 16.7 / 16.7 / 16.8 | 127 | 88 | 109k |
  | Neon Bay, High (shared code; #37 was 170) | 59.9 | 16.7 / 16.7 / 16.8 | 170 | 138 | 141k |
  | Neon Bay, Low (#37 was 147) | 60.0 | 16.7 / 16.8 / 16.8 | 147 | 101 | 118k |

  The geyser vents and columns are 2 draw calls for the whole track. Ship draw calls did not change.
- **X4's smoke test was passing on the grid.** It waited for "more than 1,900 m", and on the grid, just behind the line, the distance already reads about 4,300 m. Both world smoke tests now wait for a window (`d > 1900 && d < 3000`), so they race through their hazards. Tempest Spire's still passes.
- **Deviations from the plan:**
  - **The dive is 112 m at 54.9° on a vertical radius of 119 m.** The plan said about 55°, roughly 90 m and a radius of at least 120 m. Those three do not fit together: two 120 m bends to 55° already drop 102 m, and the bends must ease in and out or the spline through the control points overshoots (a plain arc–arc profile measured 94–110 m). The pitch was kept, the drop grew, and the validator's limit is 115 m. The hull's height error on the Plunge is 0.06 m, so the hold has a wide margin.
  - **The frames needed no pitch-axis rule.** The dive and the climb are straight in plan, so the rotation-minimising frame has no roll there (the hold sim checks `right.y` < 0.01). `TrackFrames` is unchanged.
  - **The speed cap covers the floor too,** so the speed won on the dive lasts until the climb. The plan did not say where the cap ends.
  - **The Rookie geyser hit has no knock** (slow-down only, as for lightning). The plan gave the Rookie rule as "no energy loss, velocity × 0.85".
  - Per-track elevation bounds already existed (`TrackDefinition.elevation`), so step 4 had nothing to add there.
  - The clear lanes are at −2 m, on the line ships hold out of the corner before each field. With lanes at +3 m and −3 m a Legend field took 13 hits in a race, most of them by ships that had to cross the road right after the corner.
- **Not asked for, in this PR:** `features/timedField.ts` (the lightning code moved into it so geysers did not copy it); the 12° slope rule in the validator; the toast, haptics, rumble and sound on a geyser hit.

**Design decisions:**
- **Look:** a chrome foundry in a volcano crater; lava rivers, smelter towers, ember clouds. Palette: ember orange / cobalt blue / basalt black (the blue keeps it apart from Sunset Mesa). From `assets/reference/worlds/cinder-forge/chosen.jpg`.
- **Gimmick, the Plunge.** A new `TrackFeature`: `{ type: 'plunge'; dStart; dEnd }` over an authored dive of about 55° that drops roughly 90 m, a floor section, and a climb out.
  - The magnetic lock holds ships on the road as everywhere else. **On a Plunge only, gravity also acts along the road:** `g · sin(pitch) · PLUNGE_GRAVITY` is added to the along-track acceleration, and the top-speed cap rises to 1.2 × top speed (1.2 × boost top while boosting). Ships gain speed on the dive and lose it on the climb.
  - The road is unbanked and straight in plan over the dive and the climb; the pitch transitions use a vertical radius ≥ 120 m so the hull never leaves hover range. The frames are built about the pitch axis as for the loop (`TrackFrames`), so there is no roll.
  - Elevation bounds are per world (the validator takes them from the track definition).
  - The chase camera pitches with the road and keeps the horizon in view on the dive (camera test, as for the loop).
- **Hazard, lava geysers.** A new feature: `{ type: 'geysers'; dStart; dEnd; count; period; phase }`: vents in fixed lanes, a clear lane always.
  - A vent glows for 1.5 s × `telegraphScale`, then erupts for 1.2 s (a column of radius 2.5 m).
  - **Normal rules:** a 10 m/s knock up the road normal plus 8 energy × `damageTakenScale` (the mine's numbers). A Shield blocks it.
  - **Rookie rules:** no energy loss, velocity × 0.85.
  - No geysers on the Plunge itself.
- **AI:** treats the Plunge as a centre section (holds its line, no draft seeking); brakes for the corner after the climb from the higher entry speed; avoids vents from the timeline.
- **Other:** `airGravityScale` 1.0; no unlock gate; `expansion` flag.
- **Track shape:** about 4.6 km, a 38–42 s lap; the rim section with two geyser fields; the Plunge; a floor section beside the lava; the climb; one jump over a lava river; the pit and two dash plates.

**Build steps** (test first):
1. `sim/plunge.hold.sim.test.ts`, before the feature: 4 speeds (40–180 m/s) × 5 lines hold within 1.5 m, height error < 0.6 m, never airborne, no respawn; speed gained on the dive and lost on the climb within stated bounds; the cap holds; the camera keeps a clear sight line.
2. `track/features/plunge.ts`, frames, `ShipController` along-road gravity and cap, `safeRespawnU` (a respawn on the dive goes to the floor section).
3. `track/features/geyser.ts`, physics, `hazard:geyser`, policy, Shield, hazard sims.
4. Authoring (`plunge`, `geysers`, per-track elevation bounds), validator, `cinder-forge.json`, preview.
5. AI. 6. World entry and Appendix B. 7. `sim/cinder-forge.sim.test.ts` (tier matrix).
8. Placeholder theme, then **(needs `chosen.jpg`)** `themes/cinderForge.ts`, props, and `envfx` (embers, heat shimmer, a lava-lit height fog, sparks behind ships, drifting crucible gantries, light shafts through smoke). *(Built on `v2/x5-cinder-look`.)*

**Done when** (the same list as X4, with the Plunge hold test in place of the wind test):
- [x] The Plunge hold test and the hazard tests pass; hazards are deterministic.
- [x] The 4-tier sims pass: all 8 ships finish, order roughly follows tier, the SPEC §9 balance targets hold.
- [x] `tracks:check` passes; the SVG preview is committed; lap 30–45 s.
- [x] World assets ≤ 2.5 MB; `public/game` ≤ 15 MB; effects within X2's budget. *(The look: `props.glb` 44.8 KB; `public/game` 1.70 MB; 5 effect draw calls of 6.)*
- [ ] **The user approves the look**, and the **device gate** passes on Cinder Forge. *(Built on `v2/x5-cinder-look`; shots in `docs/v2/shots/x5/`.)*

---

### X6 — World 8: Abyss Line (the Spine and pressure jets), and the Storm Cup — ✅ BUILT (gameplay PR #39; the look #70, merged into #66, 2026-12-13; the look approved with #66 the same day; `expansion` turns on in §R21); the device gate is in `OWNER_CHECKS.md`

**As built: the look (branch `v2/x6-abyss-look`, from `v2/x4-tempest-look` at `19ab1b0`, which holds X5's look)**:
- **Source:** `assets/reference/worlds/abyss-line/chosen.jpg`. An undersea city: a brass geodesic glass dome on legs, warm inside; kelp with glowing pink bulbs; a brass vent tower with red grilles pouring bubbles; glass-and-brass towers; coral on a sandy seabed; light shafts from the surface; fish schools. Aqua and coral pink rails, brass gold for the Spine's rings and the jets (the world palette, unchanged).
- **Theme** (`graphics/themes/abyssLine.ts`, `AbyssLineTheme`, registered in `themes/index.ts`; `props: false` is gone from the world entry; `placeholder.ts` stays for any future world without its look):
  - **Sky:** the water column. Deep blue-black below, teal at the horizon (the fog's colour), brightening overhead to the surface: a Snell's window of moving ripples, brightest at the zenith.
  - **Seabed** (`seabed`): a plane at `SEABED_Y` = 4 m, 36–50 m under the road, following the camera. Pale sand in ripples, darker patches of silt and weed, and caustics playing across it. Prop and pylon feet stand in the sand.
  - **Glass tunnel** (`glass-tunnel`): on the back straight's S-bend (d 3,060–3,500 m, `glassTunnelSpan`, Abyss Line's own track only: §X6's "glass-tunnel section through the city"). One mesh: a squared arch of aqua glass, 20 m out from the centre line and 22 m high, nearly clear head-on and brighter at grazing angles, with caustics drifting over it and a brass rib every 12 m. Drawn after the opaque scene, without writing depth.
  - **Vent bubbles** (`vent-bubbles`): one points draw call, 24 bubbles per vent tower rising 90 m from its mouth, wobbling and growing. They follow the props' density (the drawn vents only) and are hidden when `props.glb` fails to load.
  - **Prop materials:** the baked vertex colours on all three roles; the neon role (the domes' warm glass, the towers' aqua glass, the grilles, the bulbs) at 1.5 so it blooms. Brass and rock take **their own sea cube environment** (the bright surface above, the water darkening round the sides, sand below), as Cinder Forge's steel does.
  - **Reduced motion:** the caustics on the seabed, the tunnel and the surface hold still (`setReducedMotion`). The bubbles keep rising, as the weather does.
  - **Layout** (deterministic, `sceneryLayout`):
    - 10 vent towers: 3 beside each of the Spine's jet fields (they feed the jets), 4 out on the seabed.
    - 11 glass domes: 4 along the glass tunnel, 7 round the track up to 600 m out.
    - 23 glass towers: 9 within 520 m of the road, 14 on the skyline 600 m–1.5 km out.
    - 76 kelp beds: 64 crowding the road (clusters of 2–4, most rising past the deck), 12 out to 700 m.
    - Every prop is at least 26 m clear of the road past its footprint (`ABYSS_FOOTPRINT`) and **36 m clear of the Spine** (`SPINE_CLEAR`): ships ride all the way round it. The open water at the track's centre is kept for the fish.
- **Props** (`blender/props/build_props.py` `build_abyss_line`; `props.glb` **79.2 KB**, 3,568 triangles):
  - `dome_0` (934 triangles; dark, chrome, neon): 66 m. Six raked brass legs on iron pads, a deck ring, a geodesic hemisphere of triangular glass panels, each framed in brass and glowing warm (one in eight dark), a cupola and a beacon.
  - `tower_0` (806; chrome, neon): 113 m. A brass plinth, three aqua glass drums narrowing as they rise, floors as alternating lit and dim bands, brass rings and ribs, a brass spire with a glowing tip.
  - `vent_0` (433; dark, chrome, neon): 54 m. A rock mound with sand at its foot, a banded brass stack, red grilles behind bars on four sides, two feed pipes and a flared mouth glowing red inside.
  - `kelp_0` (975; dark, neon): 67 m. Five swaying strands with blades and glowing pink bulbs, out of a rock ringed with coral.
  - `fish_0` (420; chrome): a school of 42 silver-blue fish, 34 m long, nose along −Z (the set pieces' convention).
  - **Faces that must face one way:** the dome's glass panels and frames and the vent's grilles are lone faces, which `recalc_face_normals` orients at random. `PropBuilder.add(…, keep=True)` records each face's wound normal and `done_by_role` restores it. The other worlds do not use it and rebuild byte-identical.
- **Effects (`envfx`):**
  - bubbles: 1,100 rising at 2.4 m/s with a sway;
  - a blue-green water haze, its top sheet at 22 m (between the seabed and the lowest road at 40 m);
  - spray behind the ships;
  - 3 fish schools (scale 1.6) circling the track's centre on an 80 m orbit, 36 m up, in the open water 120 m and more from the road;
  - 10 aqua light shafts from the surface, nearly vertical;
  - a deep-blue grade.

  They use 4 draw calls on High and Med (bubbles, haze, shafts, the fish) and 3 on Low (no shafts; one school), within X2's 6.
- **Tests:** `themes/__tests__/abyssLine.test.ts` (28) holds:
  - the parts of the concept, and each prop's roles (at most 3);
  - `props.glb` ≤ 150 KB, and footprints and heights that cover each prop (`propBounds`, now shared in `sceneryFixtures.ts` with Cinder Forge's test);
  - a deterministic layout and the counts;
  - clearances: 26 m from the road, 36 m from the Spine; every foot under the sand; at least 20 kelp beds within 90 m of the road and 10 of them rising past the deck; vents by both jet fields; domes along the tunnel;
  - the tunnel: it covers a left and a right turn and no hazard; every vertex is 3 m outside the rails or 12 m over the deck; no tunnel on another track;
  - the vents' bubbles (one points call, built with the scenery), and the fish orbit outside the 60 m corridor and clear of the Spine;
  - the scenery's draw calls ≤ 14 (14: sky, seabed, tunnel, bubbles and 10 prop meshes);
  - the water's numbers, the budget per preset counted from `props.glb`, Low, and reduced motion.

  `assets.test.ts` counts the five props.
- **Desktop perf** (`perf-desktop --audit --world abyss-line --features expansion`, 8 ships; SwiftShader in a cloud container, so fps is not meaningful here and the device gate is the owner's; before is `19ab1b0`, the placeholder look):

  | Preset | Race median draw calls (before → look) | Race-frame triangles (before → look) | Theme draw calls | Effects draw calls |
  |---|---|---|---|---|
  | High | 153 → 174 | 188k → 301k | 14 | 4 |
  | Med | 154 → 173 | 162k → 244k | 14 | 4 |
  | Low | 133 → 141 | 151k → 196k | 14 | 3 |

  The placeholder drew 1 call for the theme and none for effects. The props cast no shadows. The kelp beds carry most of the triangles (76 × 975, about 74k): the first build had 30 far beds and 4 coral branches per cluster (325k on High); 12 far beds and 3 branches brought it to 301k. If the device gate misses, the levers are the near kelp count (64) and the skyline towers (14).
- **Sizes:** `public/game` 1,781.5 KB (+79.2 KB); app JS **+2.3 KB** gzip over the X5 look (460.5 of 600 KB). The `looks` line read +8.8 KB for X4–X6 before BF was merged in; from `main` with BF (470,126 bytes) it reads **+8.6 KB** (467.7 of 600 KB).
- **Shots:** `docs/v2/shots/x6/`: `abyss-line-{high,low}-t8.jpg` (the kelp forest and the domes on the first sweeper), `abyss-line-{high,low}-d1900.jpg` (on the Spine, between the jet fields, rolled round the tube, with the vents' bubbles), `abyss-line-{high,low}-d3150.jpg` (in the glass tunnel), and `abyss-line-props.jpg` (the five props).
- **Deviations from the plan:**
  - **No pipeline the road spirals round.** The concept's brass pipeline is the Spine itself (the track's frosted tube, built by `TrackMesh`); nothing may stand under it, since ships ride all the way round.
  - **The vents' bubbles are the theme's own points**, not the weather: the one weather slot holds the world's bubbles.
  - **The props use their own environment map**, as Cinder Forge's do.
  - **The fish swim round the track's centre** (an 80 m orbit), not outside the track: the open water inside the loop is the only place 60 m from the road that the camera sees up close.

**As built: the gameplay half (PR #39)** (read before X7, and before building the look):
- **What is done:** build steps 1–7 and the placeholder theme of step 8. **What is left:** the real theme, the props, the effect set, the perf table on the real look and the shots. All of it needs `chosen.jpg`. **The `expansion` flag is still off:** whether it turns on here is the owner's call at review (the plan's default was "on here"; see the PR).
- **The Spine** is the pipe's curl with a sign (`track/features/pipe.ts`): `curlSamples(count, ds, pipes, spines)` writes `up − down`, so a spine is −1 on its closed stretch. `isFlatCurl` and the magnitude of the curl drive `TrackQuery`, `TrackSweep` and `TrackFrames`; `uncurlPoint` takes the curl's sign, so `project` inverts `surfacePoint` on the outside of the tube. Lateral is the arc position round the tube (0 = the crown, ±W = the bottom seam); the tube's radius is `PIPE_RADIUS` (W/π ≈ 4.46 m) below the centreline. `TrackData.spines` holds the extents (`uStart`, `uEnd`, `uClosedStart`, `uClosedEnd`); `surfaceKindAt` reports `'spine'`.
  - **Shared with the pipe, unchanged in behaviour:** the magnetic lock, `PipeCompensation` (it iterates pipes and spines; its clamp is now −1..1), the seam guard (`ShipController.seamGuard`: the same ease off the seam before the tube opens), collision 40 pieces across, rails that end at |curl| ≥ 0.85, the AI's ±9 m line limit (`PIPE_MAX_LAT`). Pylons skip each spine ±20 m.
  - **Layout rule found by the hold sim:** a spine must leave its bend before the tube opens. Opening right at the bend's end, a ship holding 154° round the side came out of the bend still heading out and met the rails rising at the seam. The validator's spine rule: both transitions, plus `SPINE_STRAIGHT_CLOSED` (50 m) of closed tube beside each, on a straight.
- **Spine numbers** (`sim/spine.hold.sim.test.ts`, 12 cases): on five lines (±12, ±7 and 0 m round the tube, up to 154° either side) at 70 and 125 m/s, the height error and the distance from the tube axis are within 0.16 m, the hull stays aligned to the surface (dot ≥ 0.986), never airborne, no respawn, and a ship leaves at the speed it came in (118–125 m/s at 125). A spiral drives 46.5 m round the outside (more than a full turn). The chase camera stays 4.2 m or more outside the tube, rolls with the ship (dot ≥ 0.93) and keeps it on screen. The pipe hold test passes unchanged.
- **Pressure jets** (`track/features/jet.ts`): `timedField` (shared with lightning and geysers) with a `jets` type. Vents are placed on the curled surface (`buildJets` needs `TrackData.surfacePoint`; `TimedPoint` gains `lane`), radius 2.2 m, 1.5 s warning (× `telegraphScale`), 0.8 s jet, one hit per ship per jet, never within 1.5 m of the bottom seam, a clear lane of 1.5 m margin beside the hull. `PhysicsSystem.checkJets` → `ShipController.applyJet`: the knock is round the tube (forward × the surface normal at the hull), away from the vent (toward the lane for a hull right on it), 9 m/s × `pushScale`, plus 5 energy × `damageTakenScale`; Rookie rules: velocity × 0.85, then a 5 m/s knock, no energy. A Shield takes it (`item:shield` with `blocked: 'jet'`). Event: `hazard:jet { shipId, jet, point }`.
  - **The knock moves a ship, it does not fling it.** At 120 m/s the full 9 m/s arrives round the tube, and lateral grip bleeds it off in about a tenth of a second: 0.5 s on, the hit ship is 0.81 m further toward the lane than the same pass with the vent idle, at a height error of 0.15 m (`hazards.sim.test.ts`, which compares against that control run). The cost of a jet is the energy, the camera kick and the line change. If the owner wants a bigger shove, raise `JET_KNOCK`.
- **Track** (`content/tracks/abyss-line.json`): 4,807 m, about 35.7 s a lap at Pilot pace in the race sims (the validator's estimate is 40.7 s), minimum radius 146 m, elevation 40–54 m. The pit straight, a 300 m sweeper, an S-bend, the Spine (690 m: 90 m closing on a straight, 510 m closed through a 400 m-radius 50° bend, 90 m opening on a straight) with two jet fields of 4 vents (periods 5 s and 5.5 s, clear lanes at +3 m and −3 m), a hairpin, the glass-tunnel S-bend on the back straight, two sweepers back to the line, the pit and two dash plates. No jump, no corkscrew.
- **Validator** (`TrackValidate.ts`, issue codes `spine` and `jets`): a spine follows the pipe rules (transitions, closed length, a plan radius of at least 300 m), plus the straight rule above, and the bottom of its tube stays above the world's lowest elevation. A jet field lies on the closed stretch of a spine, has a period of at least `JET_MIN_PERIOD` (the Rookie warning must fit between two jets), leaves room beside its lane and off the seam, and overlaps no other hazard field or wind zone.
- **AI** (`AIDriver`): the pipe's `inPipe` covers spines (lines within ±9 m). `avoidHazards` adds a band for a vent only when it fires within 0.5 s of the hull crossing it; inside a spine the way round stays within ±9 m.
- **World entry:** `abyss-line`, order 8, `expansion: true`, `props: false`, the placeholder theme. **Replace the placeholder line and delete `props: false` when the real theme exists.** With Abyss Line built, the **Storm Cup** is available whenever the flag is on (X1's rule, unchanged).
- **Telegraph visuals** (`jetVisual.ts`, built with the track, 3 draw calls for the whole track): each vent is a dim ring on the tube that brightens with a quickening pulse over the warning while a bubble stream rises from it; the jet is an 11 m column of white water straight out of the tube that shoots out, holds and collapses.
- **Feedback:** toast `🫧 PRESSURE JET` (`🛡 JET BLOCKED` with a Shield), the mine's burst at the hull, a camera kick (a little smaller than a geyser's), a heavy haptic tap, pad rumble, and the mine's sound until M6.
- **Sims:**
  - `sim/abyss-line.sim.test.ts` (8 races): Rookie and Legend fits finish with no respawn; the tier matrix passes (Pilot and Ace fields clean; mixed field mean position Legend 2.0, Rookie 7.0; Rookie-assisted autopilot on the podium from P8; Pilot autopilot P2, 0.7% off the median); an Ace race replays to the same standings and hits. A field of 8 takes 4 jet hits in a Rookie race and none in a Legend race (192 vent passes).
  - `sim/stormCup.sim.test.ts`: the whole Storm Cup headless, with a reload mid-cup (the whole-cup sim moved into `sim/cupSim.ts`, shared with the Neon Cup's `grandPrix.sim.test.ts`).
- **Tests:** 630 unit and sim tests in 68 files (X5: 594 in 64). e2e: two new, the Storm Cup by pad (pick its tab, five races in order to the final standings) and an Abyss Line race round the Spine and past both jet fields with no console error and no shader compiled mid-race.
- **Desktop perf on the placeholder theme** (`perf-desktop --audit`, 8 ships, 15 s; not the gate, which is measured on the real look):

  | World, preset | fps | p50 / p95 / p99 ms | Grid-frame draw calls | Race median draw calls | Triangles |
  |---|---|---|---|---|---|
  | Abyss Line, High | 59.4 | 16.7 / 16.7 / 16.8 | 150 | 120 | 146k |
  | Abyss Line, Med | 59.8 | 16.7 / 16.8 / 16.8 | 150 | 116 | 146k |
  | Abyss Line, Low | 59.9 | 16.7 / 16.7 / 16.8 | 129 | 87 | 140k |
  | Neon Bay, High (shared code; #38 was 170) | 59.9 | 16.7 / 16.8 / 16.8 | 170 | 138 | 141k |
  | Neon Bay, Low (#38 was 147) | 60.0 | 16.7 / 16.8 / 16.8 | 147 | 102 | 118k |

  The jet vents, streams and columns are 3 draw calls for the whole track. Ship draw calls did not change.
- **Deviations from the plan:**
  - **The Spine is 690 m (510 m closed), not 500 m,** so the closed tube runs onto a straight before it opens (the layout rule above).
  - **The glass tunnel is an S-bend on the back straight,** not a covered section (that is the look's job). Without it the back straight was 735 m: with the Spine's gentle bend that made one long boost zone, and the Pilot field spread by boost timing alone (the Pilot autopilot finished 1.7% off the median, against the 1.5% target). With it the lap is 4,807 m (the plan said about 4.4 km; the lap time is inside 36–41 s).
  - **The Rookie jet hit keeps a 5 m/s knock,** as the plan says (unlike the geyser's and lightning's Rookie hits, which only slow the ship).
  - **The clear lanes are at ±3 m,** so each field has vents on both sides of its lane (at ±4 m or ±6 m one side had no room off the seam).
- **Not asked for, in this PR:** the whole-cup sim moved into `sim/cupSim.ts`; the toast, haptics, rumble and sound on a jet hit.

**Design decisions:**
- **Look:** an undersea city of glass domes and brass; kelp, light shafts, bubbles. Palette: aqua / brass gold / coral pink. From `assets/reference/worlds/abyss-line/chosen.jpg`.
- **Gimmick, the Spine.** A new `TrackFeature`: `{ type: 'spine'; dStart; dEnd; transition }`. The deck curls **down** around a tube and ships ride its outside, all the way round.
  - It reuses the full-pipe's `curl` machinery (`track/features/pipe.ts`) with the curl signed: −1 closes the deck around a tube of the same circumference (2W, radius ≈ 4.46 m) below the centreline. `curlPoint`, `uncurlPoint`, `splitByCurl`, `surfacePoint`, `surfaceUp` and `PipeCompensation` must all accept a negative curl. Lateral stays the arc position around the tube; ±W is the bottom seam.
  - No rails on the closed Spine. The magnetic lock holds a ship at any angle and any speed; a ship cannot fall off. The seam guard eases ships away from the bottom seam before the tube opens, as on the pipe.
  - The chase camera rolls with the ship and stays outside the tube (camera test).
  - Collision uses 40 pieces across, as inside the pipe.
- **Hazard, pressure jets.** A new feature: `{ type: 'jets'; dStart; dEnd; count; period; phase }` places vents on the Spine, a clear lane always.
  - A bubble stream warns for 1.5 s × `telegraphScale`, then the jet fires for 0.8 s.
  - **Normal rules:** a 9 m/s knock around the tube (lateral, away from the vent) × `pushScale` plus 5 energy × `damageTakenScale`. A Shield blocks it.
  - **Rookie rules:** no energy loss, a 5 m/s knock, velocity × 0.85.
- **AI:** aims at `surfacePoint` on the Spine (as in the pipe), keeps off the seam, avoids vents from the timeline.
- **Other:** `airGravityScale` 1.0; no unlock gate; `expansion` flag.
- **Track shape:** about 4.4 km, a 36–41 s lap; a 500 m Spine through a gentle bend (plan radius ≥ 300 m, transitions ≥ 80 m) with two jet fields; a glass-tunnel section through the city; a corkscrew-free, jump-free layout so the Spine is the whole show; the pit and two dash plates.
- **Storm Cup:** with world 8 built, the `storm` cup becomes available (X1's rule). This PR adds its e2e and a 5-race cup sim.
- **Flag:** this PR completes the expansion's player-facing surfaces. Whether `expansion` turns on by default here or stays off until X7 is the user's call at this PR's review; the default plan is **on here** (X7 only adds polish to worlds that are already live).

**Build steps** (test first):
1. `sim/spine.hold.sim.test.ts`, before the feature: 5 lines up to 154° round either side × 70 and 125 m/s, plus a full 360° spiral: height and axis error < 0.6 m, hull aligned, never airborne, no respawn; the pipe hold test still passes unchanged.
2. Signed curl through geometry, queries, mesh, collision, `PipeCompensation`; `TrackData.spines`.
3. `track/features/jet.ts`, physics, `hazard:jet`, policy, Shield, hazard sims.
4. Authoring, validator (as for pipes), `abyss-line.json`, preview. 5. AI. 6. World entry and Appendix B.
7. `sim/abyss-line.sim.test.ts` (tier matrix); the Storm Cup sim and e2e.
8. Placeholder theme, then **(needs `chosen.jpg`)** `themes/abyssLine.ts` (water-column sky with a caustic surface far above, kelp, domes), props, and `envfx` (bubbles, a deep-blue grade, height fog as water haze, light shafts from the surface, drifting fish schools as set pieces).

**Done when:** the same list as X4 with the Spine hold test, plus: the Storm Cup plays start to finish by pad on web and iOS; the device gate on Abyss Line.

---

### X7 — Effects polish on the five 2.0 worlds — ✅ BUILT (PR #52, base `main`; waiting on the owner's look approval per world and the device gate)

**Design decisions:** each world gets the set in SPEC §10.3, as `envfx` data plus any theme-specific piece. No gameplay change; any sim diff is a bug.

| World | `envfx` | Theme work |
|---|---|---|
| Neon Bay | (done in X2) rain, wet-look deck, airship | Tune after the device reading |
| Sunset Mesa | dust, shafts (low sun), dust behind ships | Dust devils as set pieces |
| Cryo Station | snow, a cold grade | Ice glitter on the deck (a sparkle term in the wet-look branch); aurora pulses in the sky shader |
| Jade Ruins | mist banks (height fog), spores, canopy shafts | The 1,800 fireflies move into the weather system if that saves a draw call |
| Orbital Ring | meteor streaks, a sun glint | Drifting shuttles as set pieces (new props, ≤ 40 KB) |

**Build steps:** one world per commit, each with a before/after screenshot at Med and Low and a `perf-desktop` row.

**Done when:**
- [ ] Each world's set runs on Low, Med and High within X2's budget (+6 draw calls or fewer per world, 0 per ship).
- [ ] Sims and unit tests are unchanged and green.
- [ ] **The user approves each world's look** on the preview; a rejected world's `envfx` is tuned in a follow-up commit.
- [ ] **Device gate:** an 8-ship race on Jade Ruins (the heaviest scenery) and on Cryo Station (the pipe), on both devices.

**As built (branch `v2/x7-old-world-fx`, base `main`):**
- **The sets** (each world's `envfx` in `graphics/themes/<world>.ts`):

  | World | Effects | Draw calls added (High / Med / Low) |
  |---|---|---|
  | Sunset Mesa | blowing dust (weather `dust`, 1,400, wind 9 m/s), low-sun shafts (10), dust behind the ships, a warm grade, 3 dust devils on the desert floor | 3 / 3 / 2 |
  | Cryo Station | snowfall (2,200, drifting, short streaks at speed), a cold grade, ice glitter on the deck, aurora pulses | 1 / 1 / 1 |
  | Jade Ruins | mist banks on the canopy (3 sheets), rising spores (1,600), canopy shafts (12, low amber sun), a greener grade | 3 / 3 / 2 |
  | Orbital Ring | micro-meteor streaks (260), 3 shuttles, a sun glint, a crisp cool grade | 4 / 4 / 4 |

  Every world is within the +6 budget on every preset, counting each set piece's meshes from its `props.glb` (`graphics/envfx/__tests__/worldSets.test.ts`). No draw calls per ship.
- **New props** (`blender/props/build_props.py`):
  - **`dustdevil_0`** (Sunset Mesa, 240 tris): a leaning, twisted funnel in a new role, **`dust`**, which the theme draws see-through. `props.glb` 71.6 → 78.0 KB.
  - **`shuttle_0`** (Orbital Ring, 96 tris; chrome, dark and neon roles). `props.glb` 38.9 → 44.3 KB.
  - `check-assets.mjs` knows both props and the `dust` role.
- **Framework additions:**
  - `SetPieceSpec.spin` (rad/s about the prop's own axis) and `bob` (default 12 m, as before; 0 keeps a dust devil on the ground).
  - `WetDeckSpec.glitter` and `glitterColor`. The deck is split into half-metre cells; about one in 30 holds a crystal that lights when the view lines up with its random facet, so the glints come and go as the ship moves. The glitter compiles under its own program key (`mz-wetdeck-glitter`), so Neon Bay's wet deck is unchanged.
  - Sunset Mesa and Orbital Ring gained `roleMaterial`, so their set pieces use the theme's prop materials.
- **Theme work in the sky shaders:**
  - **Cryo Station's aurora** breathes (±20% over 14 s), and a brighter surge runs along the curtains about every 30 s.
  - **Orbital Ring's sun glint:** a six-pointed star and a thin horizontal streak round the sun, breathing slowly.
  - Both are gentle and never flash, so reduced motion keeps them. If they should stop with reduced motion, that is one uniform each.
- **Decisions made while building:**
  - **Jade Ruins' fireflies stay their own points.** The world's one weather slot is the spores', so moving the fireflies into it would not save a draw call.
  - **Jade Ruins' mist lies on the canopy beside the road (top sheet at 41 m, just under the road's mean height of 45 m).** Next to the road the canopy crowns top out a few metres under the deck, so a sheet below the road's lowest point (38 m) was buried in them. Where the road dips under 41 m the mist drifts over the deck. That is visual only, and the sheets fade as the camera comes level with them.
  - **Set pieces orbit the track's centre at radii checked against the track** (the test keeps each prop, at its scale, outside the 80 m corridor): dust devils at 1,050 m (scale 1.5); shuttles at 1,150 m, 35–85 m above the track's mean height. That keeps the shuttles above the track's highest point, which is 29 m above the mean.
- **The Blender used here** was the `bpy` 5.2.0 module (PyPI), run through a small stand-in for the Blender binary (`BLENDER=<wrapper> npm run assets -- props`). Rebuilt unchanged, all five `props.glb` files came out byte-identical to the committed ones before the new props were added.
- **Checks:**
  - Unit tests: `worldSets.test.ts` (each world's set as the design names it; the budget from `props.glb` on every preset; set pieces clear of the corridor; the dust devils on the ground; the mist height; the shuttles above the road; the glitter compiled in).
  - Sims and gameplay tests unchanged (the effects are visual only).
  - Shots: `docs/v2/shots/x7/<world>-{med,low}-{before,after}.jpg`, at the same moment of the race (10 s in).
- **Perf:** draw calls were measured here, on a CPU-only container. **Frame times need the owner's Mac** (`npm run build && node scripts/perf-desktop.mjs --world <id> --quality high,med,low --seconds 25 --audit`) **and the device gate.**

---

## M6 — Audio: music, sound effects, ambience, the mix — ✅ DONE (designed 2026-11-24; M6a #54, M6b #55, M6c #56 and M6d #57 merged, the last on 2026-12-01; the device gate, the listening approval and the pre-M6 baseline were never posted)

SPEC §8 says what and why. This section is the how. **Design decisions (design interview with the owner, 2026-11-24, 35 questions in two rounds and a summary; settled, don't re-open)** are listed below, first for the whole milestone, then per PR. M6 gives MachZero its soundtrack (8 world songs, a menu theme, a results theme, 8 stingers), the sounds v1 never had (menus, the shop, the results, the road, the 2.1 hazards), an engine voice per class, ambience, and a mix that is safe for children.

**Four PRs, in build order, each stacked on the one before (M6a on `main`, or on the M6 design-docs branch while that PR is open):**

| # | PR | Branch | Save | Flag | Needs from the owner |
|---|---|---|---|---|---|
| M6a | The audio graph and mixer, the move to `src/audio/`, the SFX bank, the event-to-sound table, the menu, shop, results and hazard sounds, SOUND TEST (effects only) | `v2/m6a-audio-graph` | — (`settings.mono` through the sanitizer) | behind `music` | The baseline fps readings; listening to the new effects; the ringer switch, AirPods, background and resume |
| M6b | The synthesiser (`audio/dsp/`), the render Worker, the music player and director, songs in SOUND TEST, the menu theme, Neon Bay and Orbital Ring | `v2/m6b-music-engine` | — | behind `music` | **The style approval** of the three songs (blocks M6c); render times and fps on both devices |
| M6c | The other six world songs, the results theme, the 8 stingers | `v2/m6c-songs` | — | behind `music` | The listening approval of each song and stinger |
| M6d | Engine voices, rival engines, ambience, the crowd, the echo, positional sound, the mix pass; `music` on, then the flag and the v1 graph removed | `v2/m6d-mix-release` | — | `music` → on; removed | The full device gate; the approval of the sound set as a whole; the merge |

**Release order (agreed):** M6a → M6b → (owner's style approval) → M6c → M6d. **The style approval in M6b comes before a note of the other six songs is written.** The world looks (X4–X6) are independent of M6: the 2.1 worlds' songs are written regardless, and they play whenever `expansion` shows those worlds.

**Facts checked on 2026-11-24 (`main` at `23285af` plus the M6 prompt commit):**
- **The code M6 starts from:**
  - `src/game/AudioSystem.ts` (651 lines): a master gain → one `DynamicsCompressor` (threshold −16, knee 18, ratio 5, attack 4 ms, release 200 ms) → destination; one sfx gain under the master; persistent voices (engine: 3 oscillators through a low-pass; a boost saw; wind, scrape and the pit hum); one-shots through `tone()` and `noise()`, at most 28 at once (`MAX_ONE_SHOTS`); a 2 s white-noise buffer; `HEARING_RANGE` 60 m with `nearness()` = (1 − d/60)² × 0.85; parameters refreshed at 40 Hz (`UPDATE_INTERVAL`); the mine proximity beep within 70 m ahead.
  - The App owns one `AudioSystem` (`App.ts:146`). Each `RaceSession` calls `audio.attach(bus)` in `attachView` and `audio.detach()` in `dispose`, and `audio.update(ctx)` at the end of `frame()`. `App.applySettings` calls `setVolumes(master, sfx)` and `setMuted`.
  - **The race bus's handlers run inside `PhysicsSystem.step`** (physics emits synchronously), so v1 builds one-shot nodes from inside the fixed step. M6a moves that out (rule F below).
  - **The menu backdrop is a real race** in `title` state (`App.ensureSession`), on the world the profile has selected. The engine and wind are silent in `title` (`live` is false).
  - `MenuEvents` on `App.events` (M8a): `results:tally`, `results:total`, `results:unlock`, `results:trophy`, `results:medal`, `results:champion`, `ui:locked`, `tutorial:step`, `tutorial:done`. Nothing plays them.
  - Race events with no sound: `ship:jump`, `ship:land`, `ship:ice`, `ship:wind`, `ship:respawn`, `hazard:gate`, `hazard:debris`, `hazard:lightning`. `hazard:geyser` and `hazard:jet` play the mine's sound.
  - **The hazard timelines are pure functions** of the track and the hazard clock: `buildStrikes`/`strikeWarning` (`track/features/lightning.ts`), `buildGeysers`/`geyserWarning`, `buildJets`/`jetWarning`, `gateWarning` (`track/features/gate.ts`); `game/HazardCue.ts` already uses them per frame. The warning time is scaled by `HazardPolicy.telegraphScale` (1, or 2 in Rookie races); `FrameContext` does not carry it yet.
  - `TrackData.pipes` and `TrackData.spines` give the pipe and Spine extents in u (`uClosedStart..uClosedEnd`).
  - **The HUD's "⚠ EMP INCOMING"** (`HUD.ts:370`) is shown from `ItemSystem.playerView().incoming`, but `playerView()` returns null when the player carries no items, so the warning hides. The EMP alarm is then the only cue on the web. M6a fixes this (a warning must never be told by sound alone).
  - Settings save `masterVolume` 0.8, `musicVolume` 0.7, `sfxVolume` 1, `muted`; `sanitizeSettings` fills a missing field with its default, so a new field needs no save version.
  - The ships face −Z; +X is the ship's right (`ChaseCamera`). A ship's class comes from `chassisById(def.loadout.chassisId).class` (`content/ships.ts`); a ship with no loadout (the v1 roster) is Balanced.
  - `CONFIG.RESULTS_DELAY` is 3 s (finish → results). `CONFIG.EMP_WARN_TIME` is 0.5 s. `CONFIG.TOTAL_LAPS` is 3.
- **Experiments (headless Chromium 153 on a 2.1 GHz cloud Xeon, 4 cores; throwaway code, not committed).** The owner's devices were not available to the design session, so every device number is a gate in the PRs below.

  | Approach (a dense Neon Bay arrangement, ~100 s of audio, 48 kHz) | Audio-thread CPU | Main thread | Memory | Load |
  |---|---|---|---|---|
  | Live notes from native Web Audio nodes, created 100 ms ahead (the look-ahead scheduler) | 6.8% of a core (9.0% with a 1.2 s convolver reverb) | 0.9 ms on a busy step (p95 1.4 ms); 4.6 ms per full bar | small | none |
  | The same, every note created up front in one context | 105–127% | — | — | — |
  | The same, nodes not disconnected when a note ends | 10.8% (16–26% with reverb) | — | — | — |
  | Each distinct bar of each track pre-rendered once (22 buffers), then scheduled | 4.1% | ~0 | 14.9 MB mono | 1.05 s |
  | **Pure-JS synthesis** (polyBLEP oscillators, a TPT state-variable filter, per 128-sample block) | **1.0% for 16 voices** (0.55% for 8, 2.1% for 32) | **0** (off the main thread) | — | — |
  | **Playing one looping AudioBuffer** | **0.12%** | 0 | 31.8 MB per 90 s stereo at 44.1 kHz | — |

  - Per layer, native nodes: pads (3 notes × 3 oscillators) 2.8%, lead 1.9%, arpeggio 1.6%, drums 1.3%, bass 1.2%; the bus with a compressor and a delay loop 0.6%.
  - **jsfxr-style presets:** 20 random presets (13.3 s of audio) render in 215–257 ms of plain JS with sfxr's 8× oversampling, or 37–69 ms as Web Audio graphs in `OfflineAudioContext`. None was silent.
  - **Positional cost, 8 engine voices for 30 s:** no panner 1.7%; `StereoPannerNode` 2.4%; `PannerNode` equal-power 10.2%; `PannerNode` HRTF 11.4%.
  - **Main-thread stalls** against a 100 ms look-ahead scheduler (a stall every 600 ms, 25 steps): 0 late notes up to a 50 ms stall; 2 at 90 ms; 4 at 150 ms; 5 at 250 ms.
  - **iOS facts (web search; Context7 was not available in the design session):** Web Audio on iOS follows the ringer switch by default: the default `navigator.audioSession.type` (`auto`) behaves as `ambient`, which obeys the switch and mixes with other apps' audio. `playback` ignores the switch. `navigator.audioSession` exists from Safari 16.4 and is still experimental; WebKit bugs report differences between iOS versions for the `transient` types ([MDN](https://developer.mozilla.org/docs/Web/API/AudioSession/type), [WebKit 237322](https://bugs.webkit.org/show_bug.cgi?id=237322), [WebKit 264473](https://bugs.webkit.org/show_bug.cgi?id=264473)). AudioWorklet exists in WebKit since iOS 14.5, but there are open reports of glitches on iOS ([WebKit 226240](https://bugs.webkit.org/show_bug.cgi?id=226240), [Apple forum 768347](https://developer.apple.com/forums/thread/768347)) and of `addModule` not rejecting when a module throws ([WebKit 250485](https://bugs.webkit.org/show_bug.cgi?id=250485)). **Re-check each of these with Context7 at the start of M6a** and note any difference in the PR.
  - **A style sketch** (16 bars of Neon Bay in native nodes, 35 s) was sent to the owner as an M4A. The owner accepted the style family (decision 8).
- **Correction made while writing (2026-11-24):** round 1 called the loop "48–64 bars (60–80 s)". At these tempos 48–64 bars last 82–160 s, which breaks the memory budget the owner accepted. **The seconds are the decision:** each loop lasts 60–80 s, which is 24–40 bars depending on the tempo (the song table).

**Design decisions for the whole milestone (settled, don't re-open):**

- **A. The engine (decisions 1, 2).**
  - **The music is rendered, not played live.** A synthesiser written in plain TypeScript (`src/audio/dsp/`, no Web Audio nodes) renders each song in a Web Worker into Float32Arrays: an intro, a seamless loop and a mono lift layer. The main thread turns them into `AudioBuffer`s and plays them with `AudioBufferSourceNode`s. The same code renders in Node, so the unit tests hear real output.
  - **Not adopted:** live notes from native nodes (the main-thread spikes alone break the frame budget); a look-ahead scheduler (no notes are scheduled live at all); AudioWorklet (the iOS glitch reports). AudioWorklet stays a possible later change: the DSP is host-independent, so a worklet host would reuse it unchanged.
  - **The new effects (jsfxr-style presets), the ambience loops and the crowd** render in the same Worker.
  - **v1's sounds stay procedural** (oscillators and noise built per sound), moved into the SFX bank with the same parameters.
  - **A race never waits for audio.** Nothing awaits audio before the first frame or before a race starts. A song that is not ready starts when it is, with a fade.
  - **When the Worker or a render fails**, the music stays silent and the effects still play (presets then render on the main thread in slices of one preset, see M6a). There is one `console.warn` per failure, never a `console.error` (the smoke tests fail on errors).
- **B. The graph (decision 3).** §M6.1 has the diagram and the levels. Four buses under the master: **music** (songs and stingers), **sfx** (race sounds), **ui** (menu sounds), **ambience** (world loops and the crowd). On the master: a compressor, a limiter and a soft clipper with a ceiling of −3 dBFS. **Three sliders:** MASTER → master; MUSIC → music; EFFECTS → sfx, ui and ambience together.
- **C. Ducking (decisions 4, 5, 11).** Only the songs are ducked (not the stingers). The deepest active duck wins; ducks do not add up.

  | Source | Music level | Attack | Release | Held |
  |---|---|---|---|---|
  | Countdown | −8 dB | 50 ms | 600 ms | from `race:countdown` 3 until 0.6 s after 0 (GO) |
  | A stinger | −10 dB | 30 ms | 400 ms | the stinger's length |
  | A warning sound (priority 0, §M6.2) | −4 dB | 20 ms | 300 ms | the warning's length (a telegraph: while it sounds) |
  | Pause | −12 dB **and** a low-pass at 1,200 Hz | 150 ms | 300 ms | while the race is paused |

  - **The music never covers information:** the music bus has a fixed trim of −6 dB against the effects, and a peaking filter of −4 dB at 1,500 Hz (Q 1) where the warning beeps sit (1.2–1.8 kHz).
- **D. Pause (decision 5).** Race sounds (engine, boost, wind, scrape, hum, rival engines, ambience, telegraphs) fade to silence in 80 ms. One-shots already playing finish. The song keeps playing, muffled (C). Menu sounds keep working. **[changed]** SPEC §8 said "the music pauses with the game".
- **E. Scene changes (decision 6).** Every level change is a gain ramp (`setTargetAtTime` or a linear ramp), never a jump, so nothing clicks. Each voice has exactly one owner (the music player, `RaceSounds` or `MenuSounds`), so nothing plays twice.

  | Moment | Music | Race sounds |
  |---|---|---|
  | Boot, first menu | The menu theme fades in over 1.5 s once it is rendered and the context is unlocked | — |
  | A world is selected (the backdrop session is built) | The world's song renders in the background | silent (`title`) |
  | RACE pressed (the loading screen) | The menu theme fades out over 1.0 s | — |
  | The grid card, or the countdown when there is no card | The world song's intro starts (fade-in 0.3 s), then its loop | live from the countdown, as v1 |
  | The player starts the final lap | The lift layer fades in over one bar, from the next bar line | v1's final-lap fanfare |
  | The player finishes | v1's finish fanfare plays at once (an effect, as today); the song fades out over 1.5 s | the engine winds down as v1 |
  | The results screen opens (or the HUD results panel) | The result's stinger, then the results theme fades in (0.5 s) when the stinger ends | detached at the session's dispose |
  | Results → RACE AGAIN, or a restart from pause | The results theme (or the song) fades out over 0.5 s; the world song restarts from its intro at the grid | reset, as v1 |
  | Results or pause → the menus | A 1.0 s crossfade to the menu theme | fade 80 ms |
  | The cup standings | The results theme keeps playing | — |
  | App or tab hidden | The race pauses; the context suspends | — |
  | Back | The context resumes and the master rises from silence over 0.5 s; the game stays on the pause menu | — |

- **F. The loop and the physics step.** **Audio never builds or schedules a node from inside the physics step, and the game loop never waits on audio.** `RaceSounds` handlers only push `{ sound, shipId, intensity, point }` onto a queue (at most 64 entries; on overflow the lowest priority is dropped). `RaceSounds.update(ctx)` drains the queue once per rendered frame, after physics. A sound can therefore start up to one frame (≤ 16.7 ms) later than in v1; that is the only accepted difference from v1.
- **G. Positional sound (decision 7).** With `music` on: a sound from another ship goes through a `StereoPannerNode` with `pan = clamp(dot(ship.position − player.position, playerRight) / 30, −0.8, 0.8)`, where `playerRight` is the player's +X axis (`(1,0,0).applyQuaternion(player.quaternion)`). Its gain keeps v1's `nearness()`. No `PannerNode` (4× the cost). Two pooled rival engine voices (§M6d). **MONO** (§M6.1) overrides every pan.
- **H. Priorities (decision 16).** §M6.2 gives each sound one of four priorities: **0 critical** (warnings, the countdown: never dropped), **1** the player's own physical sounds, **2** other ships' sounds, **3** decoration. The pool keeps 28 one-shot voices. A new sound takes a free voice; when none is free, it takes the oldest voice of the lowest priority below its own; when there is none, it is dropped. Priority 0 may take any voice except another priority 0.
- **I. Platforms (decisions 20–23).**
  - **The ringer switch is respected.** Before the context is created: `if ('audioSession' in navigator) navigator.audioSession.type = 'ambient'` (in a try/catch). No Capacitor plugin. The ambient type also lets the player's own music app keep playing.
  - **App or tab hidden:** the race pauses (`RaceSession.pause(true)` when its state is `racing` or `countdown`; new) and the context suspends (as v1). Visible again: `resume()`, then the master ramps from 0 to its level over 0.5 s. If the context is still not `running` after `resume()` (iOS can leave it `interrupted`), the first-input unlock listeners are added again.
  - **Bluetooth:** no latency correction.
  - **The unlock:** v1's listeners (`pointerdown`, `keydown`, `touchstart`) plus `touchend`; the context is created on the first one and resumed on every later one until it runs.
  - **The pad:** menu sounds come from the UI layer's own events, so the pad, the keyboard and touch sound the same.
- **J. Accessibility (decision 24).** Every warning sound has a visual or haptic twin (§M6.6). Defaults unchanged (master 0.8, music 0.7, effects 1). **MONO** in Settings → Sound (`settings.mono`, default false). **Loudness:** songs and stingers are normalised in the render to −14 LUFS (integrated, BS.1770 K-weighting) with peaks ≤ −1 dBFS; the mix at the default sliders measures −18 ± 2 LUFS over a race (the M6d meter); the master limiter's ceiling is −3 dBFS.
- **K. The flag.** Everything new is behind `music` until M6d. **With `music` off the live game sounds as it does today:** the same graph (master → v1 compressor → destination), the same sounds with the same parameters, and the same events; a golden test (M6a step 1) proves it. The only difference is decision F (up to one frame later). With `music` off: no new buses, no ducking, no limiter, no panning, no new sounds, no `audioSession`, no pause on hidden, no Worker.

**Rules for every M6 PR** (in addition to §0):
- **Budgets** (§M6.5). App JS ≤ 600 KB gzip in total, and M6 adds **≤ 45 KB gzip** counting the Worker chunk (**raised from 25 KB by the owner on M6b**, once the synthesiser and the first songs were measured; chunks loaded only on demand, SOUND TEST and the render fallback, are reported apart and not counted against it). `public/game` does not grow (no audio files). Device gates: 60 fps at the device's own preset, with p95 no more than 1 ms above the baseline read in M6a.
- **Tests first.** The DSP, the song data, the event-to-sound table, the voice pool, the ducking, the buffer cache and the music director are pure and tested in Node. Web Audio itself is tested through `audio/__tests__/fakeAudio.ts` (M6a step 1) and the Playwright specs. Never loosen an assertion.
- **Every PR's hand-off** lists what the owner listens to, with the preview URL (`?features=music`, plus `&expansion` for the 2.1 worlds; SOUND TEST is `?features=music&jukebox=1`) and the iOS command `VITE_FEATURES=music,expansion npm run ios:sync`. Listen on the iPhone with the ringer switch on sound.
- **Library facts** (Web Audio, Workers in WKWebView, `navigator.audioSession`, Playwright's audio handling): confirm with Context7 before relying on them, and record what was checked in the PR.
- **No sound is the only carrier of information.** A new warning sound ships with its twin in the same PR.
- **The headless sims are untouched** (no audio in `src/sim`).

---

### M6.1 The audio graph

```
                       ┌ songs (intro, loop, lift) → duck gain → pause low-pass → EQ dip 1.5 kHz ┐
 music bus ────────────┤                                                                           ├→ music trim (−6 dB) ┐
 (MUSIC slider)        └ stingers ─────────────────────────────────────────────────────────────────┘                     │
 sfx bus (EFFECTS) ─── one-shot pool (28) · engine · boost · wind · scrape · hum · rival engines (2) · telegraphs          ├→ master (MASTER × mute)
     └→ echo send (delay 90 ms, feedback 0.35, low-pass 2.5 kHz) → sfx bus                                                 │     → compressor → limiter
 ui bus (EFFECTS) ──── menu sounds                                                                                         │     → soft clip (−3 dBFS)
 ambience bus (EFFECTS × speed fade) ── world loop · crowd loop                                                            ┘     → mono node (MONO) → destination
```

- **Master compressor** (glue): threshold −16 dB, knee 18, ratio 5, attack 4 ms, release 200 ms (v1's values).
- **Limiter:** a second `DynamicsCompressorNode`: threshold −4 dB, knee 0, ratio 20, attack 1 ms, release 100 ms.
- **Soft clip:** a `WaveShaperNode` with a 2,048-point tanh curve scaled so that the output never exceeds 0.708 (−3 dBFS), `oversample: '2x'`. It is the guaranteed ceiling; the limiter keeps it from working hard.
- **Mono node:** a `GainNode` with `channelCount: 1`, `channelCountMode: 'explicit'`, `channelInterpretation: 'speakers'`, inserted between the soft clip and the destination only while MONO is on (the destination spreads the mono signal to both speakers). MONO also sets every `StereoPannerNode` to 0.
- **Base levels:** master = `MASTER × 0.8` (v1's `MASTER_LEVEL`) or 0 when muted; music = `MUSIC × 0.5` (the −6 dB trim); sfx = `EFFECTS`; ui = `EFFECTS × 0.7`; ambience = `EFFECTS × 0.35 × speedFade` (§M6d).
- **Slider changes** ramp with a 20 ms time constant (as v1).
- **Nodes:** the graph's fixed nodes are counted by `AudioEngine.nodeCount` with every voice's nodes (§M6.5).
- **With `music` off** the graph is v1's exactly: master (`MASTER × 0.8`) → compressor → destination, and sfx under the master.

### M6.2 The event-to-sound table

The table is data (`src/audio/soundTable.ts`, M6a). **Who:** `player` = only when the event's ship is the player; `near` = the player or any ship within 60 m (v1's `nearness()`, panned per G). **Prio:** H. **Since:** `v1` rules play with the flag off and on; `M6` rules only with `music` on, and an `M6` rule for an event replaces the `v1` rule for it. **Bus:** all race sounds are on `sfx`; menu sounds on `ui`; stingers on `music`.

**Race events (`GameEvents`, `RaceSounds`):**

| Event | Sound id | Who | Prio | Since | What it sounds like |
|---|---|---|---|---|---|
| `race:countdown` 3, 2, 1 | `countdown.beep` | player | 0 | v1 | v1: 330 Hz square + 165 Hz sine, 0.28 s |
| `race:countdown` 0 | `countdown.go` | player | 0 | v1 | v1: three-tone GO chord |
| `race:lap` (not the final lap) | `lap.chime` | player | 1 | v1 | v1 chime; the record flourish when `isRecord` |
| `race:lap` (the final lap begins) | `lap.final` | player | 1 | v1 | v1 fanfare; the music's lift starts (E) |
| `race:finish` | `finish.fanfare` | player | 1 | v1 | v1: the win variant for position 1 |
| `ship:boost` | `boost` | near | 1/2 | v1 | v1 noise sweep + rising saw |
| `ship:dash` | `dash` | near | 1/2 | v1 | v1 |
| `ship:draft` (active) | `draft.whoosh` | player | 3 | v1 | v1 band-pass whoosh |
| `ship:railHit` | `hit.rail` | near | 1/2 | v1 | v1 scrape level and impact thud (> 0.35, 0.15 s apart per ship) |
| `ship:shipHit` | `hit.ship` | near | 1/2 | v1 | v1 |
| `ship:pit` (active) | `pit.enter` | player | 1 | v1 | v1 two-tone; the hum is a continuous voice |
| `ship:lowEnergy` (and every 1.1 s below the threshold) | `alarm.energy` | player | 0 | v1 | v1 three 1,200 Hz pips |
| `ship:destroyed` | `ko` | near | 1/2 | v1 | v1 explosion |
| `ship:respawn` | `respawn` | player | 1 | M6 | a rising shimmer, 0.6 s (preset) |
| `ship:jump` | `jump.launch` | near | 1/2 | M6 | an air whoosh up, level × intensity (preset) |
| `ship:land` (intensity ≥ 0.15) | `jump.land` | near | 1/2 | M6 | a low thump with a short metal ring, level × intensity (preset) |
| `ship:ice` (active / inactive) | `ice.crackle` (continuous) | player | — | M6 | a crackling loop while the player is on ice, fade 80 ms in and 200 ms out |
| `ship:wind` (active) | `wind.gust` | player | 1 | M6 | a 1.2 s whoosh panned to `dir` (pan ±0.6) |
| `hazard:gate` | `gate.hit` | near | 1/2 | M6 | a stone crunch (preset) |
| `hazard:debris` | `debris.hit` | near | 1/2 | M6 | a metal clang (preset) |
| `hazard:mine` | `mine.blast` | near | 1/2 | v1 | v1 crack and boom |
| `hazard:lightning` | `lightning.hit` | near | 1/2 | M6 | an electric zap and crackle on the ship (preset) |
| `hazard:geyser` | `geyser.hit` | near | 1/2 | M6 (v1: `mine.blast`) | a scalding hiss and a thud (preset) |
| `hazard:jet` | `jet.hit` | near | 1/2 | M6 (v1: `mine.blast`) | a water blast and a knock (preset) |
| `item:use` shield / mine | `shield.up` / `mine.drop` | near | 1/2 | v1 | v1 |
| `item:emp` | `emp.fire` (at the firer), `emp.hit` (at the target) | near | 1/2 | v1 | v1 |
| `item:shield` | `shield.block` | near | 1/2 | v1 | v1 glassy crack |
| `item:warn` (target = player) | `alarm.emp` | player | 0 | v1 | v1 three fast pips |
| `item:fail` | `item.fail` | player | 1 | v1 | v1 buzz |
| `race:state` → `paused` / back | — | — | — | M6 | race sounds fade (D); the music muffles (C) |

**Sounds from the hazard timelines (no event; `RaceSounds.update` reads the built timelines at the hazard clock, like `HazardCue`):**

| Sound id | When | Who | Prio | What it sounds like |
|---|---|---|---|---|
| `mine.beep` | v1: the nearest armed mine within 70 m ahead; faster as it closes | player | 0 | v1 1,760 Hz pip |
| `gate.rumble` | a stone gate within 80 m ahead starts its closing warning (`gateWarning` > 0 after being 0) | player | 0 | a low stone grind, 1.2 s, panned to the gate's side |
| `lightning.charge` | the nearest strike point within 80 m ahead is in its warning (`strikeWarning` > 0, warning × `telegraphScale`) | player | 0 | a crackle that rises in pitch and level with the warning value (continuous voice) |
| `lightning.bolt` | any strike point within 120 m starts its strike | near (by distance) | 1 | a thunder crack, 1.5 s |
| `geyser.rumble` | the nearest vent within 80 m ahead is in its warning | player | 0 | a rising rumble (continuous voice) |
| `geyser.erupt` | a vent within 100 m starts its eruption | near | 1 | a roar, 1.2 s |
| `jet.hiss` | the nearest vent within 80 m ahead is in its warning | player | 0 | a building hiss (continuous voice) |
| `jet.fire` | a vent within 100 m fires | near | 1 | a whoomp, 0.8 s |

"Ahead" is `dot(point − player.position, player.velocity) > 0`, as v1's mine beep. The three telegraph voices are continuous voices (not in the pool) whose level and pitch follow the warning value 0..1 and stop at 0.

**Menu events (`MenuEvents` on `App.events` and the UI layer's events, `MenuSounds`, bus `ui` unless noted):**

| Event | Sound id | Prio | Since | What it sounds like |
|---|---|---|---|---|
| UI `move` (focus moved by `ui/nav.ts`) | `ui.move` | 3 | M6 | a soft short tick |
| UI `confirm` (a button clicked, by any input) | `ui.confirm` | 3 | M6 | a bright two-step blip |
| UI `back` (a `[data-back]` button) | `ui.back` | 3 | M6 | the confirm blip, falling |
| UI `slider` (a range input changed; at most every 60 ms) | `ui.slider` | 3 | M6 | a tick whose pitch follows the value |
| UI `tab` (a `[role="tab"]` clicked) | `ui.tab` | 3 | M6 | a paper-like swish |
| `ui:locked` | `ui.locked` | 3 | M6 | a dull double thunk |
| `shop:buy` (new) | `ui.buy` | 1 | M6 | a coin chime and a register ding |
| `shop:equip` (new) | `ui.equip` | 1 | M6 | a mechanical clunk-click |
| `shop:deny` (new) | `ui.deny` | 1 | M6 | a low soft buzz |
| `results:open` (new) | the result's stinger (§M6.3) on `music` | — | M6 | win / podium / finish / record / medal |
| `results:tally` | `ui.tally` | 1 | M6 | a tick, a little higher per line |
| `results:total` | `ui.coin` | 1 | M6 | a coin-shower chime |
| `results:unlock` | stinger `unlock` (queued) | — | M6 | |
| `results:trophy` | stinger `trophy` (queued; once per results screen) | — | M6 | |
| `results:medal` | stinger `medal-<medal>` (queued; replaces the finish stinger in a trial) | — | M6 | |
| `results:champion` | stinger `champion` (queued; first in the queue) | — | M6 | |
| `tutorial:step` | `ui.tutorial` | 1 | M6 | a soft two-note chime |
| `tutorial:done` | `ui.sparkle` | 1 | M6 | a short sparkle |

- **The stinger queue:** at most two stingers per results screen. The first is the one `results:open` picks; one more from unlock > trophy > medal, in that order (champion always goes first and pushes the position stinger out). A queued stinger starts 0.2 s after the one before ends. The results theme starts when the queue is empty.
- **UI sounds are rate-limited:** at most one UI sound per 40 ms; a confirm inside 40 ms of a move replaces it.
- **The touch race buttons** (boost, brake, item, steer) make no UI sound: their action has its own sound, and they already have the haptic tick.

### M6.3 The song table

Bars: 16 steps of 16th notes, 4/4. Length = bars × 240 / BPM. Every world song: an intro played once, then a loop; the lift layer runs with the loop and is heard only on the final lap. Instruments are ids from the shared set (§M6b, `dsp/instruments.ts`).

| Song id | Tempo, key | Intro + loop (bars → s) | Style; tracks and instruments | Final-lap lift (mono layer) |
|---|---|---|---|---|
| `neon-bay` | 118, A minor | 4 + 32 → 8.1 + 65.1 | Synthwave, as the sketch. Pads `saw-pad`; 16th arpeggio `square-arp`; octave 8th bass `saw-bass`; lead `saw-lead` with vibrato; drums `kick`, `snare-big` (long reverb), `hat`, `hat-open`. i–VI–III–VII (Am–F–C–G); sections A B A′ C (8 bars each) | A `pulse-lead` counter-melody an octave up; open hats on the off-beats |
| `sunset-mesa` | 124, D Dorian | 4 + 40 → 7.7 + 77.4 | Outrun. A driving 16th `saw-bass` that ducks on the kick; `pulse-lead`; `snare-gated`; brass-like `stab`; `hat`, `kick`. Dm–G–Am–C (the Dorian major IV) | Off-beat `stab` chords; a `ride` |
| `cryo-station` | 110, E minor | 4 + 32 → 8.7 + 69.8 | Chiptune-synth. `pulse-chip` leads (12.5% and 25% width); `tri-bass`; crushed noise drums (`kick-chip`, `snare-chip`, `hat-chip`); 32nd-note chip arpeggios on `pulse-chip`; `bell` sparkles on a long delay | A `pulse-chip` harmony a third above the lead; 16th `hat-chip` |
| `jade-ruins` | 128, G Phrygian | 8 + 40 → 15.0 + 75.0 | Tribal-synth. `tom-lo`/`tom-mid`/`tom-hi` pattern; `shaker`; `fm-bass`; a `pluck` ostinato that leans on the flat second (A♭); `breath-pad`; a `saw-lead` melody in the Phrygian mode | Double-time toms; a high `pluck` line |
| `orbital-ring` | 96, C Lydian | 4 + 32 → 10.0 + 80.0 | Ambient arpeggio. `kick-soft`; `rim`; no snare; slow `saw-pad` swells; a `bell` arpeggio on a long dotted delay; `sine-sub`; the Lydian ♯4 (F♯) in the arpeggio | A half-time `snare`; the `bell` arpeggio an octave up |
| `tempest-spire` | 132, F♯ minor | 4 + 40 → 7.3 + 72.7 | Dark synth. A driven 16th `saw-bass`; minor `stab`s; `clap`; thunder toms (`tom-lo` with a long reverb); a gliding `saw-lead` (portamento 60 ms) | A tremolo `saw-pad`; a `crash` at each 8-bar phrase |
| `cinder-forge` | 140, C Phrygian | 8 + 40 → 13.7 + 68.6 | Industrial synth. Driven `fm-bass`; metallic hits (`metal`); `anvil`; four-on-the-floor `kick`; a driven `saw-lead` | 16th `metal` ticks; the bass doubled an octave down |
| `abyss-line` | 104, D Mixolydian | 4 + 32 → 9.2 + 73.8 | Dreamy synth. Chorused `fm-epiano`; warm `saw-pad`; `sine-sub` and `tri-bass`; soft drums (`kick-soft`, `rim`, `shaker`); `blip` bubbles (sine with a pitch drop); a breathy `flute` lead | A `blip` arpeggio; a `shaker` |
| `menu` | 108, F major | 2 + 32 → 4.4 + 71.1 | Relaxed synthwave. It states **the MachZero motif** (below) in its first 4 loop bars. `saw-pad`, `fm-epiano`, `saw-bass`, `kick-soft`, `snare`, `hat`, `saw-lead` | none |
| `results` | 112, C major | 0 + 16 → 0 + 34.3 | Upbeat and bright; the motif in the lead. `square-arp`, `saw-pad`, `saw-bass`, `kick`, `clap`, `hat`, `pulse-lead` | none |

**The MachZero motif:** five notes, scale degrees 1 – 5 – 6 – 5 – 8, rhythm quarter, eighth, eighth, quarter, half (one 4/4 bar plus a held note). In F major: F4 C5 D5 C5 F5; in C major: C5 G5 A5 G5 C6.

**Stingers** (no loop; stereo; C major, so they lead into the results theme):

| Stinger id | Length | What it is |
|---|---|---|
| `win` | 3.0 s | The full motif on `saw-lead` and `pulse-lead` in octaves, a drum fill, a held C major chord with a `crash` |
| `podium` | 2.5 s | The motif on `pulse-lead`, lighter drums, a held chord |
| `finish` | 2.0 s | **Warm, never sad:** the motif slower on `fm-epiano`, ending on a bright C major add-9 chord. Plays for 4th place or lower, a KO, or a trial with no medal |
| `record` | 1.2 s | A quick rising run, then the motif's last two notes (G5 C6) on `bell`. A trial with a new best time and no new medal |
| `unlock` | 1.5 s | A rising `bell` arpeggio over two octaves and a shimmer |
| `trophy` | 1.2 s | The motif's first three notes on `bell`, a held chord |
| `medal-bronze` / `medal-silver` / `medal-gold` | 1.2 s each | The same figure starting on C5, E5 and G5, so the gold sounds highest |
| `champion` | 4.0 s | The full motif with a drum build, a key lift to D major for the last bar, and a long chord |

**Which stinger `results:open` picks** (`pickStinger(result: RaceResult)`, pure): a race: position 1 → `win`; 2–3 → `podium`; otherwise (or not finished) → `finish`. A trial: a medal reached that is better than the previous one → `medal-<medal>`, else a new best → `record`, else `finish`.

**What "good enough" means for a song** (the composer checks this before asking the owner; the owner's ear decides):
- The loop has a lead melody a child could hum: in at least half of its bars, within a range of 1.5 octaves, built from 2–4 bar phrases that repeat with variation.
- Two contrasting sections at least (A and B), and the loop's last bar leads back into its first.
- The world's feel in the first 8 bars (tempo, mode, its signature instrument).
- The drums leave space for the effects: no `crash` or `snare-big` more often than once per 2 bars.
- It passes the validator and the loudness test (M6b step 3).

### M6.4 The song data format

Songs are small TypeScript data files, one per song (`src/audio/songs/<id>.ts`), imported only by the Worker chunk.

```ts
// src/audio/songs/format.ts
export type SongId = 'neon-bay' | 'sunset-mesa' | 'cryo-station' | 'jade-ruins' | 'orbital-ring' | 'tempest-spire' | 'cinder-forge' | 'abyss-line' | 'menu' | 'results';
export type StingerId = 'win' | 'podium' | 'finish' | 'record' | 'unlock' | 'trophy' | 'medal-bronze' | 'medal-silver' | 'medal-gold' | 'champion';

export interface TrackDef {
  /** An instrument id from dsp/instruments.ts, with optional overrides of its parameters. */
  instrument: InstrumentId;
  params?: Partial<InstrumentParams>;
  gain: number;            // 0..1, linear
  pan?: number;            // −1..1 (the lift layer ignores it: mono)
  delay?: number;          // send 0..1
  reverb?: number;         // send 0..1
  /** Duck this track's gain on every hit of the named drum track (a sidechain pump): depth 0..1, release in s. */
  pump?: { by: string; depth: number; release: number };
  /** Rendered into the mono lift layer instead of the main mix. */
  lift?: boolean;
}

/**
 * A step string: one token per 16th note, separated by spaces; 16 tokens per bar; a pattern's tracks all have
 * the same number of bars. Tokens:
 *   .        rest (a held note keeps sounding through a rest only if followed by '-')
 *   -        hold: the previous note is still held through this step
 *   A3  C#4  a note (sharps only, C0..B8), velocity 0.8
 *   A3!      the same note accented (velocity 1)
 *   A3+C4+E4 a chord (at most 4 notes)
 *   x  X     a drum hit / an accented drum hit (drum instruments only)
 * Example (one bar): 'A3 - - - C4 - E4 . A4! . . . E4 - . .'
 */
export type StepString = string;

export interface SongDef {
  id: SongId | StingerId;
  title: string;           // shown in SOUND TEST, e.g. 'NEON BAY — "GRID RUNNER"'
  bpm: number;             // 80..160
  key: string;             // for people only, e.g. 'A minor'
  swing?: number;          // 0..0.3: the off-beat 16ths are delayed by swing × one step
  tracks: Record<string, TrackDef>;
  patterns: Record<string, Partial<Record<string, StepString>>>; // pattern name → track name → steps; a missing track rests
  intro: readonly string[]; // pattern names, played once (a stinger has only an intro)
  loop: readonly string[];  // pattern names, looped; [] for a stinger
  fx: {
    delay: { beats: number; feedback: number; tone: number }; // beats: 0.75 = a dotted 8th; tone: low-pass Hz
    reverb: { size: number; damp: number };                    // 0..1 each
  };
}
```

- **The validator** (`validateSong(def): string[]`, empty when valid) checks: every token parses; every note is inside its instrument's range (`InstrumentDef.range`, MIDI); drum tracks use only `x`, `X`, `.` and `-`; every pattern name in `intro` and `loop` exists; every track named in a pattern exists in `tracks`; within a pattern all tracks have the same number of bars (a stinger's: the same number of steps, since no whole number of bars lasts 1.2 s at 80–160 BPM; M6c); `bpm` in 80–160; a world song's loop lasts 60–80 s and its intro ≤ 8 bars; `results` loops 16 bars; a stinger lasts its table length ± 0.25 s; at most 24 voices sound at once (counted from each note's start to the end of its release); the song has at least one `lift: true` track when it is a world song and none otherwise.
- **The registry** `src/audio/songs/index.ts` maps each id to its def (Worker side). A small catalogue `src/audio/songs/catalog.ts` (`{ id, title, bpm, key, kind: 'world' | 'menu' | 'results' | 'stinger', worldId? }[]`, no notes) is the only song data in the main chunk.

### M6.5 Budgets

| What | Budget | How it is checked |
|---|---|---|
| Frame time | 60 fps at the device's preset; p95 ≤ baseline + 1 ms (Jade Ruins and Orbital Ring, 8 ships, every sound and the music on) | Device gates (M6b, M6d), the perf overlay (`?perf=1`) |
| Main-thread audio work | ≤ 0.3 ms p95 per frame (`RaceSounds.update` + queue drain + `MusicPlayer.tick`) | The perf overlay's new `audio` line; an e2e asserts p95 ≤ 1 ms on CI (SwiftShader) |
| Audio-thread work | ≤ 3% of one core on the devices | Proxy: `e2e/audio.perf.spec.ts` renders 30 s of the race graph (the song loop, the engine, 2 rival engines, ambience, crowd, 12 one-shots per s) in an `OfflineAudioContext` and reports the ratio in the PR; it fails above 10% on CI (that only catches a blow-up). On the devices: no crackle and the fps gate |
| Audio nodes alive | ≤ 150 | `AudioEngine.nodeCount` (every node created by audio code is counted and uncounted at `disconnect`); e2e reads it from `__machzero.audio()` in a race with every sound |
| Audio buffers held | ≤ 100 MB | `BufferCache` byte budget with LRU eviction (§M6b); e2e plays every song in SOUND TEST and reads the peak |
| Render time per song | ≤ 3 s on the iPhone and the iPad (in the Worker); ≤ 10 s on CI | SOUND TEST shows each render's time; a Node test renders every song and reports the time |
| SFX presets, ambience and crowd | ≤ 400 ms of Worker time on the devices; ≤ 3 MB for the presets; ambience and crowd mono, ≤ 12 s each | SOUND TEST shows it; Node test |
| Boot | Nothing new before the first frame: the Worker is created after the first rendered frame; the context still waits for the first input | Code review; a unit test that `new AudioEngine()` creates no Worker and no context |
| App JS | ≤ 45 KB gzip added by M6 in total, the Worker chunk included (25 KB until M6b; on-demand chunks reported apart) | `npm run size` (extend `check-size.mjs` to count the Worker chunk in app JS) |
| `public/game` | + 0 | `npm run size` |
| One-shot voices | 28 (v1) | The pool's test |

**Memory per song** (44.1 kHz, Float32): a loop of 80 s in stereo is 28.2 MB, its mono lift 14.1 MB, an intro of 15 s 5.3 MB. The cache holds at most: the playing song, the song being prepared, the results theme and the queued stingers while results are near, and the menu theme; anything else is evicted. **Since M6c** the music cache's budget is 97 MB (`MUSIC_CACHE_BYTES`: 100 MB less the presets' 3 MB), so songs, stingers and presets together stay within 100 MB; the ten stingers take 13 MB.

### M6.6 Warnings and their twins

| Warning sound | Visual twin | Haptic twin |
|---|---|---|
| `countdown.beep`, `countdown.go` | The 3-2-1-GO numbers | — |
| `alarm.emp` | "⚠ EMP INCOMING" on the HUD (**fixed in M6a**: shown even when the player carries no items) | iOS heavy tap (exists) |
| `alarm.energy` | The energy bar's low-energy flash (exists, `HUD.ts`) | — |
| `mine.beep` | The mine on the road; the hazard cue in colour-blind mode | — |
| `gate.rumble` | The gate closing; the hazard cue | — |
| `lightning.charge` | The glowing circle on the deck (X4); the hazard cue | — |
| `geyser.rumble` | The vent's glow (X5); the hazard cue | — |
| `jet.hiss` | The bubble stream (X6); the hazard cue | — |
| `item.fail` | The item chip (empty) | — |

---

### M6a — The audio graph and mixer, the SFX bank, the event-to-sound table, the menu and hazard sounds — ✅ BUILT (PR #54, `v2/m6a-audio-graph`; waiting on the owner's device check and the size call)

**Design decisions:**
- **`src/audio/` replaces `src/game/AudioSystem.ts`.** The public surface the App and `RaceSession` use stays: `attach(bus)`, `detach()`, `update(ctx)`, `setVolumes(...)`, `muted`, `setMuted()`, `dispose()`. `game/index.ts` re-exports from `audio/` until every import has moved, then the re-export goes.
- **The files:**

  | File | What |
  |---|---|
  | `audio/AudioEngine.ts` | The context's life (create on first input, `audioSession`, unlock, suspend and resume with the 0.5 s fade, hidden → pause callback), the graph (§M6.1, or v1's graph with `music` off), the levels, mute, MONO, `nodeCount`, the duck (applied to the music bus from M6b). Owned by the App for the page's lifetime |
  | `audio/duck.ts` | Pure: `duckTarget(active: readonly DuckSource[]): { db: number; lowpassHz: number | null }` and the attack and release per source (§C) |
  | `audio/VoicePool.ts` | Pure allocation: `claim(priority, now): { slot } | { steal: slot } | null`, `release(slot)`; 28 slots |
  | `audio/soundTable.ts` | §M6.2 as data: `SOUND_RULES: readonly SoundRule[]` and `TIMELINE_SOUNDS` |
  | `audio/sfx/v1Sounds.ts` | v1's sound recipes moved verbatim: `tone()` and `noise()` calls per sound id, as functions `(out: SfxOut, g: number, …) => void` |
  | `audio/sfx/sfxr.ts` | Pure: `renderSfxr(p: SfxrParams, sampleRate: number): Float32Array` (jsfxr's synthesis with 8× oversampling: square, saw, sine, noise; attack, sustain, punch, decay; frequency slide and its delta; vibrato; duty sweep; low-pass with resonance and sweep; high-pass and sweep; arpeggio; repeat) |
  | `audio/sfx/presets.ts` | The M6 sounds as `SfxrParams` (or a small layered recipe of several sfxr layers), by sound id |
  | `audio/SfxBank.ts` | `play(id, opts: { gain, pan?, priority, bus })`: a v1 recipe or a rendered preset buffer; holds the preset buffers |
  | `audio/RaceSounds.ts` | Subscribes to one race's bus (the queue of decision F), the continuous voices (v1's engine, boost, wind, scrape, hum; the ice crackle; the three telegraphs), `update(ctx)` |
  | `audio/MenuSounds.ts` | Subscribes to `App.events` and the UI layer's sound events |
  | `audio/render/audio.worker.ts` | The Worker: renders the preset batch (M6b extends it to songs, stingers and ambience) |
  | `audio/render/RenderClient.ts` | Main-thread side of the Worker: `request(kind, ids): Promise<Rendered>`; the main-thread fallback |
  | `ui/uiSounds.ts` | Dispatches the UI sound events from the DOM (step 7) |
  | `ui/screens/SoundTest.tsx` | SOUND TEST (effects only in M6a) |

- **The Worker** is created with `new Worker(new URL('./audio.worker.ts', import.meta.url), { type: 'module' })` (Vite's pattern; it becomes its own chunk), after the first rendered frame, only with `music` on. It renders every preset once (44.1 kHz, mono) and posts the Float32Arrays back as transferables. **Fallback:** if `new Worker` throws, `error` fires, or there is no answer within 10 s, `RenderClient` renders the presets on the main thread, one preset per `setTimeout(0)` slice (each ≤ 20 ms on a phone), and warns once. A preset that is not rendered yet plays nothing.
- **New `MenuEvents`:** `'shop:buy': { slot: PartSlot | 'item' }`, `'shop:equip': { slot: PartSlot }`, `'shop:deny': Record<string, never>`, `'results:open': { mode: 'tour' | 'cup' | 'trial'; position: number | null; medal: Medal | null; previousMedal: Medal | null; best: boolean }`. `App.buyPart` emits `shop:buy` on `'bought'` and `shop:deny` on `'short'`; `App.buyItem` the same on `'bought'` / `'short'`; `App.equipPart` emits `shop:equip` on success. The results screen (and the HUD results panel) emits `results:open` when it appears.
- **`FrameContext.telegraphScale: number`** (new, from `RaceSession`'s `setup.hazards.telegraphScale`, 1 when absent).
- **The EMP warning fix:** `ItemSystem` gains `incomingAtPlayer(): number` (seconds until the nearest CPU EMP lands on the player, 0 when none), and `HUD.setItems` takes it apart from the item view, so the warning shows even when `playerView()` is null.
- **With `music` off** M6a changes nothing audible (K); the golden test proves it.

**Build steps (tests first):**
1. **The fake context and the golden test** (before any code moves).
   - `src/audio/__tests__/fakeAudio.ts`: a `FakeAudioContext` with the subset audio code uses (`createGain`, `createOscillator`, `createBiquadFilter`, `createBufferSource`, `createBuffer`, `createDynamicsCompressor`, `createStereoPanner`, `createDelay`, `createWaveShaper`, `destination`, `currentTime` (settable), `state`, `resume`, `suspend`, `close`). Every node gets an id; the fake records every `create*`, `connect`, `disconnect`, property set, `AudioParam` call (with value and time), `start` and `stop` into a log. `onended` can be fired by the test.
   - `src/audio/__tests__/v1Golden.test.ts`: a scripted race against v1's `AudioSystem` (a minimal `window` stub provides `AudioContext = FakeAudioContext` and captures the unlock handler; `Math.random` is a seeded LCG): unlock; 40 `update()` frames with set speeds, throttle, boost, the pit, low energy and two armed mines; then every v1 event once (countdown 3–0, boost, dash, draft, rail hits at 0.2 and 0.8, a ship hit, an EMP, a mine, a geyser, a jet, shield up, mine drop, a shield block, a warn, a fail, the pit, low energy, a KO, a lap, the final lap, a winning finish), each followed by one `update()`; then `detach()`. Record the log to `v1-golden.json` (`UPDATE_GOLDEN=1`) **on today's code**, and commit it.
   - The same test then runs against the new `AudioEngine` + `RaceSounds` with `music` off and expects the same log. It must pass at every later step.
2. **Pure parts, tests first:**
   - `duck.test.ts`: each source alone gives its row of §C; countdown and pause together give −12 dB and the low-pass (the deepest wins); none gives 0 dB and no low-pass.
   - `VoicePool.test.ts`: 28 claims succeed; the 29th at priority 1 steals the oldest priority-3 voice; with all 28 at priority 0 a priority-0 claim fails; a release frees the slot; ties steal the oldest.
   - `soundTable.test.ts`: every `GameEvents` key and every `MenuEvents` key is either in the table or in the explicit `SILENT_EVENTS` list (`race:state`, `race:results`, `economy:credits`, `audio:mute`), so a new event cannot be forgotten; every sound id in the table exists in `v1Sounds` or `presets`; every priority-0 sound has a row in §M6.6's twin table (`WARNING_TWINS` in the same file).
   - `sfxr.test.ts`: every preset renders a non-silent buffer (peak > 0.05), peak ≤ 1, its length matches its envelope, and no NaN; the same params give the same samples (the noise is seeded); the whole batch renders in ≤ 2 s in Node (it reports the time).
3. **`AudioEngine`** with the graph of §M6.1 and v1's graph for `music` off (tests against the fake: the node chain, the levels per slider, mute, MONO inserts and removes the mono node and zeroes the pans, a slider change ramps with τ = 20 ms, `nodeCount` rises and falls). The platform rules of I: `audioSession` set before the context with `music` on; hidden → the pause callback (the App passes `() => session.pause(true)` when racing or counting down) and `suspend`; visible → `resume` and the 0.5 s master ramp; still not running → the unlock listeners return.
4. **The move:** `RaceSounds` and `SfxBank` take v1's code (the golden test stays green); `App` and `RaceSession` import from `audio/`; `game/AudioSystem.ts` is deleted, `game/index.ts` re-exports nothing audio. The queue of decision F lands here.
5. **The new race sounds** (behind `music`): the M6 rows of §M6.2, the timeline sounds (tests with a fake track and clock: a strike point 60 m ahead in its warning starts `lightning.charge`; behind the player, nothing; at 90 m, nothing; the voice follows the warning value; `telegraphScale` 2 doubles the warning window), the panning of G for one-shots (a ship 15 m to the right gives pan 0.5; MONO gives 0), the priorities.
6. **Presets:** write the M6 sounds in `presets.ts`; the Worker and `RenderClient` with the fallback (a unit test with a fake Worker that never answers falls back after 10 s of fake time; one that throws falls back at once).
7. **Menu sounds:**
   - `ui/nav.ts`'s `move()` dispatches `new CustomEvent('mz-ui-sound', { bubbles: true, detail: { kind: 'move' } })` on the newly focused element when focus changes.
   - `ui/uiSounds.ts` (`bindUiSounds(root: HTMLElement, emit: (kind: UiSoundKind) => void): () => void`), bound by the App on `els.ui` and `els.hud`: `mz-ui-sound` → its kind; a `click` on a `button` → `back` if it is `[data-back]` or inside one, `tab` if `[role="tab"]`, else `confirm`; `input` on `input[type=range]` → `slider` (60 ms apart); elements inside `.mz-touch` (the race buttons) are ignored. The rate limit of §M6.2.
   - `MenuSounds` plays them, plus the menu events, `shop:*`, the results ticks and the tutorial chimes. The stingers of `results:open` and the queue arrive in M6c (M6a's `results:open` plays nothing yet).
   - Tests: `uiSounds.test.ts` with a small DOM stub (or happy-dom if already a dependency; otherwise the stub style of `nav.test.ts`): a click on a `[data-back]` gives `back`; a move gives `move`; a slider dragged through 10 values in 100 ms gives at most 2 sounds.
8. **The EMP warning fix** (not behind the flag: it is a HUD fix): `ItemSystem.incomingAtPlayer()`, `HUD.setItems(view, incoming)`; tests in `ItemSystem.test.ts` and `HUD.test.ts` (no bag, a CPU EMP in flight → the warning shows; it hides when it lands).
9. **Settings:** `settings.mono` (default false) in `schema.ts` and `sanitizeSettings` (a test: a v9 save without `mono` loads with false); Settings → Sound gains MONO (behind `music`) and SOUND TEST (behind `music`).
10. **SOUND TEST** (`ui/screens/SoundTest.tsx`, route `{ name: 'soundtest' }`, back → Settings): sections RACE, HAZARDS, MENUS (every sound id of §M6.2 with its name and a PLAY button), and the preset render time and size. `?jukebox=1` (read in `readUrlFlags`) opens it as soon as a profile is active; before the context runs it shows "TAP TO START SOUND". Pad, keyboard and touch (the 44-point rule).
11. **The debug hook:** `__machzero.audio()` returns `{ state, nodes, voices, bufferBytes, presetsMs, played: string[] }` (`played`: the last 64 sound ids, for the e2e).
12. **e2e:**
    - `e2e/audio.spec.ts` (`?features=music&debug=1`, Playwright clicks once to unlock): menus by keyboard play `ui.move` and `ui.confirm` (read from `played`); a purchase with too few credits plays `ui.deny`; an autopilot race on Tempest Spire (`?features=music,expansion`) plays `lightning.charge` and `lightning.bolt`; no console errors and no `pageerror`; `nodes` stays ≤ 150.
    - The existing specs run unchanged (they run with `music` off).
    - `e2e/settings.spec.ts` (or the existing settings test): MONO and the three sliders persist across a reload.

**Done when:**
- [x] The golden test passes: with `music` off the graph and every sound are v1's.
- [x] Every event is in the table or in `SILENT_EVENTS`; every sound id exists; every warning has its twin.
- [x] With `?features=music`: every sound in §M6.2 plays in SOUND TEST and in a race; geysers and jets have their own sounds; the three telegraphs follow the warnings; Rookie races telegraph twice as long.
- [x] The EMP warning shows with no items.
- [x] The Worker renders the presets after the first frame, with the fallback tested; nothing waits on it.
- [x] Ducking is not wired yet (no music); the duck table is tested.
- [ ] App JS ≤ +8 KB gzip for this PR. **Not met: +14.8 KB (see As built).**

**Device check (the owner, both devices, `VITE_FEATURES=music,expansion`):**
- **First, the baseline:** on the build before M6 (today's `main`), read the perf overlay's frame time p95 in an 8-ship race on Jade Ruins and on Orbital Ring, on each device, and post the four numbers on the PR. Every later gate compares with them.
- Listen to the new effects in SOUND TEST and in races on Tempest Spire, Cinder Forge and Abyss Line; say which (if any) to rework.
- The ringer switch on silent: no sound. On sound: sound.
- AirPods: sound follows them; disconnecting them mid-race does not stop the sound.
- Background the app mid-race and come back: the race is on the pause menu, and the sound fades in.
- Menus by pad and by touch make the same sounds.

**As built (2026-11-24, branch `v2/m6a-audio-graph`, PR #54)** (read before M6b):
- **Where things are.** `src/audio/`:
  - `AudioSystem.ts` is the App's one audio object, a facade not in the file table above. It keeps v1's surface (`attach`, `detach`, `update`, `setVolumes(master, effects, music)`, `muted`, `setMuted`, `dispose`) and adds `setMono`, `onHidden`, `bindMenus`, `uiSound`, `test` (SOUND TEST), `startRendering` and `debug`. `App.audio` is public, for SOUND TEST.
  - Beneath it: `AudioEngine` (the context and the graph), `SfxBank`, `RaceSounds`, `MenuSounds` and `render/RenderClient` with `render/audio.worker.ts`.
  - `game/AudioSystem.ts` is deleted and `game/index.ts` exports nothing audio.
- **The golden log** (`audio/__tests__/v1-golden.json`, about 2,270 lines) was recorded on v1's code in the first commit, before anything moved.
  - The script: 40 frames, every v1 event, a burst past the 28-voice cap, levels, mute, hide and show.
  - It plays against `new AudioSystem({ modern: false })` (`goldenSubjects.ts`); v1's class was a second subject until step 4 deleted it.
  - It has never been re-recorded.
- **Decision F as built.** `RaceSounds` queues `{ type, e, prio }` per event and drains the queue at the top of `update`, before v1's own checks, so with `music` off the Web Audio calls come in v1's order. A test proves that an emit builds no node.
- **Presets.**
  - `sfx/presetMeta.ts` holds the ids and playback levels, the only preset data the page carries. `sfx/presets.ts` holds the recipes, which only the Worker and the main-thread fallback (a lazy chunk, `import('../sfx/presets')`) load. A test checks that both files name the same presets.
  - There are 30 presets, rendered at 44.1 kHz in 355 ms in Node and about 350 ms in the Worker in headless Chromium, 2.86 MB in all (under the 3 MB budget only after the envelopes were cut to §M6.2's lengths: the first pass was 3.63 MB).
  - The four continuous voices (`ice.crackle` and the three telegraphs) are loops folded with an 80 ms crossfade.
- **Telegraphs.** They are on/off-flagged voices (an `AudioParam.value` read never reaches 0 after `setTargetAtTime`), and each start records its id in `played`.
- **Menu sounds.**
  - `ui/uiSounds.ts` ignores `.mz-touch-layer` (the doc said `.mz-touch`; that class is set on `<html>` after a touch).
  - "A confirm inside 40 ms of a move replaces it" is built as: the confirm (or back, or tab) still plays, and the move tick (about 20 ms) is not cut.
  - `results:open` is emitted by the results screen on mount, and by the App for the HUD results panel (the no-menu flows).
- **The EMP warning.** `ItemSystem.incomingAtPlayer()`; `HUD.setItems(view, incoming = view?.incoming ?? 0)`, so older callers still work.
- **FrameContext.telegraphScale** is required, since only `RaceSession` and the golden test build a `FrameContext`.
- **SOUND TEST:**
  - It is route `{ name: 'soundtest', back }` (`App.openSoundTest` / `closeSoundTest`), and lists `SOUND_GROUPS` (`soundTable.ts`), which a test holds to every sound in the table.
  - `?jukebox=1` (`UrlFlags.jukebox`) opens it once a profile is active.
  - MONO and the SOUND TEST button sit in Settings → Sound, behind `music`.
- **Not built here.** The perf overlay's `audio` line (§M6.5) is not among M6a's steps; it goes to M6b, where `MusicPlayer.tick` joins the measured work.
- **API facts** (Context7 was not available in this session either; web search):
  - `StereoPannerNode` is in Safari from 14.1 (iOS 14.5); `channelCountMode` and `WaveShaperNode.oversample` from Safari 6–7.
  - The default `audioSession` type behaves as `ambient` on iOS, so the explicit `ambient` changes nothing by default and keeps the ringer switch obeyed if the default changes.
  - A WebKit report says WKWebView loads no *service* workers from a custom URL scheme (`capacitor://`). Whether dedicated module workers are affected is not documented, so the iOS device check reads `presetsBy` in SOUND TEST ("background" or "main thread"); either way the sounds play.
- **Size:** app JS (gzip) went from 375.0 to 389.8 KB, **+14.8 KB**:
  - the main chunk +9.0;
  - the Worker 3.0 (loaded only with `music`);
  - the lazy fallback chunk 2.9 (loaded only if the Worker fails).

  **That misses this PR's "≤ +8 KB" line.** The Worker and the fallback each carry the synthesiser and the recipes (decision A). The rest is the engine, the pool, the queue, the telegraphs, the menu layer and SOUND TEST. The PR asks the owner whether to raise the line or trim further. **What M6b–M6d have left of the 25 KB M6 budget: 10.2 KB.** (Settled in M6b: the owner chose to trim M6a first, SOUND TEST became a lazy chunk and on-demand chunks stopped counting, which left 14.0 KB; then, with the synthesiser measured, the owner raised the M6 line to 45 KB.)
- **Tests:**
  - unit: 103 files, 916 passed, 1 skipped (as before);
  - e2e: 36 passed, the 3 tests of `e2e/audio.spec.ts` among them;
  - the other specs run with `music` off, unchanged.

---

### M6b — The synthesiser, the render Worker, the music player, and the first three songs (style approval) — ✅ MERGED (PR #55, `v2/m6b-music-engine`, 2026-11-25; the style checklist was left blank; M6c's PR carries the listening approval of every song)

**Design decisions:**
- **The DSP** (`src/audio/dsp/`, pure TypeScript, no DOM, no Web Audio): all processing in blocks of 128 samples at 44.1 kHz, Float32. Noise comes from a seeded generator (the song id is the seed), so a render is deterministic.

  | File | What |
  |---|---|
  | `dsp/osc.ts` | polyBLEP saw and pulse (width 0.05–0.95, PWM by an LFO), triangle (integrated pulse), sine, white and pink noise |
  | `dsp/filter.ts` | TPT state-variable filter (low-pass, band-pass, high-pass; cutoff and resonance per block, smoothed) |
  | `dsp/env.ts` | ADSR with linear attack and exponential decay and release; a pitch envelope |
  | `dsp/fm.ts` | two-operator FM (ratio, index with its own envelope) |
  | `dsp/drums.ts` | kick (sine with a pitch drop and a click), snares (noise + body tone), clap (3 noise bursts + a tail), hats (6 square partials + high-pass, as the 808), toms, rim, shaker, ride and crash (FM metal + noise), `metal` and `anvil` (inharmonic FM), the `-chip` variants (a bit crusher on the drum) |
  | `dsp/effects.ts` | a stereo tempo-synced delay with feedback and a low-pass in the loop; a reverb (4 parallel combs and 2 all-passes per channel, Freeverb-style, with size and damping); chorus (two modulated short delays); drive (tanh with a gain); bit crush (bits and a sample-hold rate); the sidechain pump |
  | `dsp/instruments.ts` | `INSTRUMENTS: Record<InstrumentId, InstrumentDef>`: each instrument's voice recipe, its parameters (`InstrumentParams`) and its MIDI `range`. Ids: `saw-pad`, `saw-lead`, `pulse-lead`, `square-arp`, `saw-bass`, `fm-bass`, `tri-bass`, `pulse-chip`, `bell`, `fm-epiano`, `pluck`, `stab`, `breath-pad`, `flute`, `sine-sub`, `blip`, and the drums `kick`, `kick-soft`, `kick-chip`, `snare`, `snare-big`, `snare-gated`, `snare-chip`, `clap`, `hat`, `hat-open`, `hat-chip`, `ride`, `crash`, `rim`, `shaker`, `tom-lo`, `tom-mid`, `tom-hi`, `metal`, `anvil` |
  | `dsp/sequence.ts` | Parses step strings into note events (`{ time, midi, velocity, length, track }`), applies swing, counts voices |
  | `dsp/render.ts` | `renderSong(def: SongDef): RenderedSong` |
  | `dsp/loudness.ts` | BS.1770 integrated loudness (K-weighting, 400 ms blocks, the −70 LUFS absolute and −10 LU relative gates) and the true-peak estimate (4× oversampled) |

- **`renderSong`** returns `{ intro: [L, R] | null, loop: [L, R], lift: Float32Array | null, bpm, introBars, loopBars, renderMs }`:
  - It renders the intro, then the loop, then 4 s more of the loop's tails (notes still ringing, delay and reverb). The tail past the loop's end is **added onto the loop's start**, so the loop is seamless (the delay and reverb are linear, and every non-linear step — drive, crush — is inside a voice, so this is exact).
  - The intro's own tail runs into the loop's first seconds (the loop buffer starts right after the intro at playback).
  - `lift: true` tracks go to a separate mono accumulator with their own delay and reverb sends (mono), folded the same way.
  - Normalisation: one gain for intro, loop and lift together, so that the loop measures −14 LUFS and no sample exceeds −1 dBFS (if the peak limits it, the loudness may end lower; the test allows −14 ± 1 LUFS).
  - A stinger renders only its intro plus a 2 s tail, normalised the same way.
- **The Worker** (`audio/render/audio.worker.ts`, M6a's Worker grown): requests `{ id, kind: 'song' | 'stinger' | 'presets' | 'ambience', ids }`; answers with transferable Float32Arrays, or `{ id, ok: false, error }`. One request at a time; a newer song request for the same purpose cancels a queued one.
- **`BufferCache`** (`audio/BufferCache.ts`, pure bookkeeping plus `AudioBuffer` creation): entries by id with their bytes; `pin(id)` and `unpin(id)`; `put` evicts the least recently used unpinned entries until the total fits 100 MB.
- **`MusicDirector`** (`audio/MusicDirector.ts`, pure): input `{ route: Route['name']; worldId: WorldId | null; race: RaceState | null; intro: boolean; playerLap: number; playerFinished: boolean; resultsOpen: boolean; paused: boolean }` → output `{ song: SongId | null; fromIntro: boolean; lift: boolean; muffle: boolean; fadeOut: number; fadeIn: number }`. Its tests are the rows of §E's table.
- **`MusicPlayer`** (`audio/MusicPlayer.ts`): applies the director's output.
  - `play(song)`: the intro source starts at `t0 = ac.currentTime + 0.05` and the loop source (`loop = true`) and the lift source (gain 0) both start exactly at `t0 + introSeconds`, so they stay sample-locked (same length).
  - `setLift(true)`: the next bar line is `tLoop + ceil((now − tLoop) / bar) × bar`; the lift's gain ramps from 0 to 1 linearly over one bar from there.
  - Crossfade: the old song's gain ramps to 0 over `fadeOut`, then its sources stop and disconnect; the new one rises over `fadeIn`.
  - The duck and the pause muffle (§C) act on the song gain and the music low-pass.
  - A song not yet in the cache: request it; play when it lands, if still wanted.
  - **Prefetch:** when the backdrop session's world changes, prepare that world's song; at the player's final lap, prepare `results` and the stingers that `pickStinger` may need (all ten are small: render them together, 21 s of audio); when the results screen closes toward the menus, prepare `menu` if it was evicted.
- **SOUND TEST** gains SONGS (each with PLAY, STOP, LIFT on or off, JUMP TO LOOP; it shows the tempo, key, length, render time, MB and the loudness measured live) and STINGERS (PLAY). Playing a song from SOUND TEST stops the menu theme; leaving SOUND TEST gives it back.
- **The first three songs:** `menu`, `neon-bay`, `orbital-ring` (§M6.3). Their PR body asks the owner for **the style approval**: the sound of the instruments, the mix, and the songs. M6c starts only after it.

**Build steps (tests first):**
1. **DSP unit tests** (`audio/dsp/__tests__/`): a 440 Hz saw has its fundamental at 440 Hz (zero crossings over 1 s, ±1 Hz) and less aliasing than a naive saw (energy above 15 kHz at least 20 dB lower for a 3 kHz saw); the SVF low-pass at 1 kHz passes 100 Hz within 0.5 dB and cuts 10 kHz by more than 30 dB; an ADSR reaches its sustain level and ends at 0 after its release; the delay repeats an impulse at the beat time with the feedback ratio; the reverb's tail decays below −60 dB within 3 s at size 0.5; a drum hit is non-silent and ends within its length; every instrument renders its range's lowest and highest notes without NaN or a peak above 1.
2. **Sequence tests:** a one-bar string with 4 notes gives 4 events at the right times at 120 BPM (step 0.125 s); `-` extends a note's length; a chord gives 3 events; swing 0.2 moves only the odd 16ths, by 0.2 steps; an accent gives velocity 1; a bad token is an error naming the pattern, track and step.
3. **Song tests** (`audio/songs/__tests__/songs.test.ts`, every song and stinger in the registry): `validateSong` returns no errors; `renderSong` gives non-silent audio; the loop measures −14 ± 1 LUFS and peaks ≤ −1 dBFS; **the loop is seamless** (render the loop twice in a row as one buffer; the folded loop equals the second pass within 1e-4); the lift is silent outside lift tracks and non-silent on world songs; two renders give identical samples; each render's time is printed, and each is ≤ 10 s on CI.
4. **`BufferCache` tests:** put 3 songs of 40 MB → the oldest unpinned is evicted; a pinned entry is never evicted; the total never exceeds 100 MB after a put.
5. **`MusicDirector` tests:** one per row of §E (menu → menu theme; race with the grid card → the world song from its intro; final lap → lift; finish → fade out 1.5 s; results open → song null until the stingers end, then `results`; pause → muffle; back to menus → `menu` with a 1.0 s crossfade; a restart → the world song from its intro).
6. **`MusicPlayer` against the fake context:** the three sources start at the right times; `setLift` starts its ramp on the next bar line; a crossfade ramps both gains and stops the old sources after the fade; the duck values reach the song gain.
7. **The App wiring:** an `effect()` over the route, the session state, the profile's world and the results screen feeds the director; `RaceSounds` forwards the player's lap and finish to it; the music bus is used only with `music` on.
8. **The three songs**, composed to §M6.3 and the "good enough" rules, each passing step 3.
9. **SOUND TEST's SONGS and STINGERS sections** (stingers empty until M6c except as placeholders).
10. **e2e** (`e2e/audio.spec.ts` grows; `?features=music&debug=1`): the menu theme starts after the first click (`__machzero.audio().song === 'menu'`); a race on Neon Bay switches to `neon-bay`, and the final lap sets `lift` (autopilot); SOUND TEST plays each of the three songs; `bufferBytes` ≤ 100 MB throughout; no console errors.
11. **`e2e/audio.perf.spec.ts`:** the offline proxy of §M6.5, with the result printed.

**Done when:**
- [ ] The three songs render, pass every song test, and play in SOUND TEST and in the game, with the lift on the final lap.
- [ ] Every scene change of §E behaves as its row (director tests and e2e), with no click (no gain jump in the fake's log).
- [ ] Render times printed on CI; memory ≤ 100 MB.
- [ ] App JS ≤ +12 KB gzip for this PR (the songs are in the Worker chunk, which counts).

**Device check (both devices, `VITE_FEATURES=music`):**
- The render time of each of the three songs, as SOUND TEST shows it: ≤ 3 s.
- Frame time p95 in an 8-ship race on Neon Bay and on Orbital Ring with the music: ≤ baseline + 1 ms.
- No crackle during a race, in the menus or in SOUND TEST.
- **The style approval:** listen to `menu`, `neon-bay` and `orbital-ring` in SOUND TEST (with and without the lift) and in a race. Tick each line of the PR's checklist, or write REWORK and what to change. A rejected song is reworked in a follow-up commit on the same PR; a rejected *style* (the instruments or the mix) is reworked before M6c.

**As built (2026-11-24, branch `v2/m6b-music-engine`, PR #55)** (read before M6c):
- **Owner input at the start.** Size: trim M6a first (done: SOUND TEST is a lazy chunk; `check-size.mjs` reports on-demand chunks, SOUND TEST and the render fallback, apart and does not count them against the M6 line), then, with the synthesiser measured, **the M6 line raised to 45 KB**. Baseline fps: not measured yet (the device check asks for it). iOS Worker: not checked yet, so the sliced main-thread song path is built and tested as a requirement. Effects to rework: none.
- **Where things are.**

  | File | What |
  |---|---|
  | `audio/dsp/osc.ts`, `filter.ts`, `env.ts`, `fm.ts`, `drums.ts`, `effects.ts` | The DSP of the table above |
  | `audio/dsp/instruments.ts` | `INSTRUMENTS` (36 ids, ranges), `resolveInstrument`, `renderNote` (a note rendered whole, controls per 128-sample block) |
  | `audio/dsp/sequence.ts` | `noteToMidi`, `parseSteps`, `sequence(def, 'intro' \| 'loop')`, `countVoices` |
  | `audio/dsp/render.ts` | `SongRender` (resumable, `step(ms)`), `renderSong`, `songBytes` |
  | `audio/dsp/loudness.ts` | `LoudnessMeter`, `TruePeakMeter` (incremental), `lufs`, `truePeak` |
  | `audio/songs/format.ts`, `validate.ts`, `catalog.ts`, `index.ts`, `build.ts` | §M6.4's format; `validateSong`; the page's catalogue (`ready` per piece); the Worker's registry; writing helpers (`line`, `hits`, `arp`, `up`, `rest`, `rep`) |
  | `audio/songs/menu.ts`, `neon-bay.ts`, `orbital-ring.ts` | The three songs |
  | `audio/BufferCache.ts`, `MusicDirector.ts`, `MusicPlayer.ts` | Steps 4–6 |
  | `audio/render/protocol.ts`, `fallback.ts` | The Worker's messages (so the Worker bundles none of the client); the main-thread fallback chunk |
  | `audio/songs/__tests__/export.test.ts` | `npm run songs:export`: listening WAVs (and M4A with ffmpeg) into git-ignored `.song-exports/` |

- **Deviations from the design, each with its reason:**
  - **The tail is not "4 s".** A part's tail runs until its output stays below 1e-6 for max(0.5 s, the delay time + 0.1 s), at most 20 s (and at most one loop). Orbital Ring's dotted delay (feedback 0.55) rings for about 8 s; a 4 s cut breaks the seam.
  - **The intro runs on into the loop's first pass** (`RenderedSong.loopOffset`, 5–8 s). The folded loop's start holds the tail of its own last bar, which is right from the second pass on but not after the intro: measured, the join jumped by 0.16–0.19 with ghosts of the loop's last chord. The intro buffer now holds the intro and the loop's first `loopOffset` samples; the player starts the loop and the lift there with `start(when, offset)`, where both buffers hold the same samples. Bar lines still count from the loop's first bar. A render test plays this against one continuous render (≤ 1e-4).
  - **4-point BLEP oscillators** (integrated cubic B-spline, two samples of delay), not 2-point polyBLEP: the 2-point one cut aliases above 15 kHz by only 13 dB at 3 kHz. The aliasing test measures the alias bins (a 3 kHz saw has true harmonics at 15, 18, 21 kHz that any oscillator keeps); it reads 23 dB.
  - **K-weighting as libebur128 derives it** for any rate (the RBJ shelf with BS.1770's prototype values is 0.26 dB off). BS.1770 references pass: a full-scale 997 Hz sine reads −3.01 LUFS in one channel, 0 in two.
  - **Notes are seeded by what they are, not when** (track, pitch, velocity): a drum hit at a velocity is the same every time, like a drum machine, which also makes the loop exactly periodic. Rendered notes are cached per render (32 MB).
  - **The chorus's rate is fitted** to a whole number of cycles per loop; the pump's hits repeat around each part (the loop before and after; the loop after the intro).
  - **The envelope's release** is an exponential fall (−60 dB over its time) with a 10 ms linear fade to exactly 0 (a per-sample `pow` was the slowest line of a render).
  - **The director is polled once per frame** (`AudioSystem.setScene` from `App.musicFrame`), not an `effect()`: the race's state changes inside the fixed step and is not a signal. Its input adds `overRace` (Settings or SOUND TEST over the pause menu), `run` (`RaceSession.restarts`, new: a restart starts the world song again from its intro), `stinger` (false until M6c) and SOUND TEST's `jukebox` pick. The grid card wins over the results: after RACE AGAIN the race is still on its results until GO resets it.
  - **Warnings that duck:** every priority-0 play in `SfxBank` (`onWarning`, a 0.4 s hold) and every sounding telegraph (`RaceSounds`, a 0.15 s hold refreshed each update).
  - **A song that lands late** (more than 0.25 s after it was wanted) fades in over at least 1 s.
  - **The validator:** the menu theme loops 60–80 s with at most 4 intro bars; world songs 60–80 s with at most 8; `results` 16 bars; a stinger its length ± 0.25 s.
  - **Orbital Ring's melody** is a second `bell` track: the song table gives it no lead instrument, and "good enough" asks for a hummable lead.
  - **Neon Bay's backbeat:** `snare-big` once every two bars (beat 3), as "good enough" allows; there is no regular snare in its instrument list. The style checklist asks the owner about it.
- **Instruments tuned for these songs:** `saw-pad`, `saw-lead`, `pulse-lead`, `square-arp`, `saw-bass`, `fm-epiano`, `bell`, `sine-sub`, `kick`, `kick-soft`, `snare`, `snare-big`, `hat`, `hat-open`, `rim`. **First recipes, to be tuned in M6c by ear:** `fm-bass`, `tri-bass`, `pulse-chip`, `pluck`, `stab`, `breath-pad`, `flute`, `blip`, `kick-chip`, `snare-gated`, `snare-chip`, `clap`, `hat-chip`, `ride`, `crash`, `shaker`, `tom-lo`, `tom-mid`, `tom-hi`, `metal`, `anvil` (each renders its range cleanly; none has been heard in a song).
- **The mix after measuring** (energy below 120 Hz was 59–74%, above 6 kHz under 0.5%): `saw-bass`'s second oscillator sat an octave below the note (a 22 Hz sub on F1, inaudible on a phone; now a detuned unison); a shorter kick; brighter lead, arpeggio and hats; lighter lift layers (the lift over the loop set the true peak). Now 52–61% below 120 Hz.
- **The songs** (a shared 2.1 GHz cloud Xeon; headless Chromium for the Worker column):

  | Song | Loop | Intro + run-on | LUFS | True peak | Voices | MiB (intro, loop, lift) | Render: Node | Render: Chromium Worker |
  |---|---|---|---|---|---|---|---|---|
  | `menu` | 32 bars, 71.1 s | 2 bars + 4.7 s | −14.0 | −1.5 dBFS | 14 | 27.0 (no lift) | 1.6–2.5 s | 1.68 s |
  | `neon-bay` | 32 bars, 65.1 s | 4 bars + 5.0 s | −14.5 | −1.0 | 16 | 37.3 | 1.6–2.5 s | 1.95 s |
  | `orbital-ring` | 32 bars, 80.0 s | 4 bars + 7.8 s | −14.7 | −1.0 | 19 | 46.4 | 1.8–2.6 s | 2.48 s |

  Neon Bay and Orbital Ring are held below −14 LUFS by the true-peak ceiling (the lift over the loop); both are inside ± 1 LU.
- **Size:** app JS in play 386.0 → 403.3 KB gzip, **+17.3 KB for M6b** (the Worker 3.0 → 15.3 KB: the synthesiser about 8 KB, the three songs about 4 KB; the page +5.1 KB: the player, the director, the cache, the catalogue, the client's queue). **M6 so far: +28.3 KB of 45; left: 16.7 KB.** On demand: SOUND TEST 1.4 KB, the fallback 15.1 KB.
- **The perf overlay's audio line:** `audio <avg> p95 <p95> ms` (RaceSounds.update, its queue and MusicPlayer.tick), and `audio p95` in the race summary, with `music` on.
- **API facts** (Context7 was not available; web search): `AudioBufferSourceNode.start(when, offset)` starts a looping source at `offset` into its buffer and then loops the whole buffer (MDN); `cancelScheduledValues` removes a ramp that ends after the cancel time, so the player follows it at once with `setValueAtTime` of the level it computes itself (it never reads `AudioParam.value`); a WebKit list comment says Workers cannot be loaded from a custom URL scheme set with `setURLSchemeHandler` (Capacitor's `capacitor://`), which makes the sliced main-thread fallback likely on iOS.
- **The offline proxy** (`e2e/audio.perf.spec.ts`): 4.35% of real time. Its first version built all 360 one-shots up front, which kept every one in the graph for the whole render (10.1% alone, 13.6% under the smoke's load); it now builds each as it plays and lets it go as it ends, as the SFX bank does.
- **Also found and fixed:** `?jukebox=1` with a new profile opened SOUND TEST and was then replaced by the main menu (creating a profile shows the menu after making it active); it now waits for the menu.
- **Tests:** unit 113 files, 1,047 passed, 2 skipped (the export, opt-in, and one from before); e2e 40 passed (the 3 new music specs and the perf proxy among them).

---

### M6c — The other six world songs, the results theme and the stingers — ✅ MERGED (#56, `v2/m6c-songs`, 2026-11-29; its listening checklist was left blank, so M6d's PR carries the listening approval of the whole sound set, the music included)

**Design decisions:**
- **The songs:** `sunset-mesa`, `cryo-station`, `jade-ruins`, `tempest-spire`, `cinder-forge`, `abyss-line`, and `results` (§M6.3), in the style the owner approved in M6b, with any change the approval asked for applied to every song.
- **The stingers** (§M6.3) and `pickStinger`; the stinger queue of §M6.2 in `MenuSounds`; the stinger duck (§C).
- **The 2.1 worlds' songs play only when `expansion` shows those worlds**; SOUND TEST lists all ten songs regardless.

**Build steps (tests first):**
1. `pickStinger` tests (every case of §M6.3) and stinger-queue tests (a win with an unlock and a trophy → `win`, then `unlock`; a champion → `champion` first; a trial with a gold medal → `medal-gold`; a trial with a new best and no new medal → `record`).
2. The six world songs and `results`, each passing the song tests (M6b step 3).
3. The ten stingers, each passing the song tests (stinger length ± 0.25 s).
4. The results flow: `results:open` plays the stinger; the queue; the results theme after the queue (director and e2e).
5. e2e: an autopilot World Tour race to the results with `?features=music` plays a stinger, then `results`; SOUND TEST plays all ten songs and ten stingers with `bufferBytes` ≤ 100 MB.

**Done when:**
- [x] All ten songs and ten stingers pass the song tests and play in SOUND TEST (the song tests; the SOUND TEST e2e).
- [x] Every results screen (Tour, cup, trial, the season's end) plays the right stinger, then the results theme: `pickStinger` covers every case; the queue and the hold are unit-tested through `AudioSystem` (a cup win with an unlock, the champion on the cup standings, RACE AGAIN mid-stinger); the e2e runs the HUD's results flow. The Results screen and the cup standings emit the same events (`results:open`, `results:unlock`, `results:trophy`, `results:medal`, `results:champion`); a device run through each is the owner's check.
- [x] App JS ≤ +11 KB gzip for this PR: **+6.9 KB** (in play 403.3 → 410.2 KB; the Worker 15.3 → 21.0 KB).

**Owner:** listen to each song (and its lift) and each stinger on the iPhone; tick each line of the PR's checklist or write REWORK. Render times of the six new songs on both devices, from SOUND TEST (≤ 3 s each).

**As built (2026-11-29, branch `v2/m6c-songs`, PR #56)** (read before M6d):
- **Owner input at the start** (one question round): the M6b PR (#55) was merged with its style checklist blank, and the style question went unanswered, so the M6b style carries on unchanged and the M6c PR's checklist covers every song. **Neon Bay gets a snare on 2 and 4** (the owner's call; its own commit). **iOS renders in the background** (SOUND TEST said so on the iPhone): no earlier prefetch needed. The branch is `v2/m6c-songs`.
- **Where things are.**

  | File | What |
  |---|---|
  | `audio/stingers.ts` | `pickStinger` (§M6.3) and `StingerQueue` (§M6.2): pure, on the audio clock |
  | `audio/MenuSounds.ts` | Owns the queue: `results:open` opens it with the picked stinger; unlock, trophy, medal and champion add; `tick` starts what is due; `armResults`, `closeResults`, `holdingTheme` |
  | `audio/MusicPlayer.ts` | `playStinger(id)` (once, onto the music bus, the stinger duck for its written length), `stopStingers(s)`; stingers render with the purpose `'stinger'` |
  | `audio/AudioSystem.ts` | Per frame (`setScene`): arms the queue when the player finishes, closes it when the results go away, ticks it, and gives the director `stinger: holdingTheme` (the App no longer passes it); `playStinger` for SOUND TEST |
  | `audio/songs/sunset-mesa.ts` … `abyss-line.ts`, `results.ts`, `stingers.ts` | The six world songs, the results theme and the ten stingers |
  | `audio/songs/__tests__/measure.test.ts` | `npm run songs:measure` (`SONG=<id>` for some): bands, loudness per section, the lift against the loop, true peak, voices, render time, MiB |

- **The results flow, as built:**
  - **The theme waits** from the player's finish (`arm`: the theme must not start in the frames before the screen opens and emits `results:open`; at most 6 s) until the queue first drains. Then it fades in (0.5 s) as the last stinger's written length ends; the stinger's tail (≤ 2 s) may still ring under the fade.
  - **A stinger that arrives after the theme started** (the tally ending late with an unlock; the champion on the cup standings) plays over the theme, which the stinger duck (−10 dB) lowers; the theme is never stopped again.
  - **The champion** always plays, first: it pushes out a position stinger that has not started and goes ahead of a waiting extra (which then no longer fits the two per screen).
  - **`results:medal` repeats the trial's opening pick** (both come from the same medal), so a repeat is ignored.
  - **A stinger not rendered 1.5 s after it was due is skipped.** All ten are prepared from the final lap (before the results theme), with a purpose that never replaces another stinger's request (the client replaces a queued `prepare` with a newer one).
  - **Leaving the results** (RACE AGAIN's grid card, the menus) drops the queue and fades a stinger that still plays over 0.5 s.
- **Deviations, each with its reason:**
  - **A stinger's pattern may end mid-bar.** At 80–160 BPM no whole number of bars lasts 1.2 s (± 0.25), so the validator counts a stinger's steps (its tracks must still agree). Songs keep whole bars. All stingers are at 120 BPM (a 16th is 0.125 s): win 24 steps, podium 20, finish 16, unlock 12, record, trophy and the medals 10 (1.25 s), champion 32.
  - **`finish` keeps the motif's own rhythm**, on the electric piano, into C add9: "slower" does not fit 2.0 s at the stingers' tempo.
  - **Cryo Station's "32nd-note" arpeggio runs in 16ths**, up and down across two octaves: 16ths are the step grid's smallest unit.
  - **Tempest Spire has a kick and hats** (the table lists neither): a four-on-the-floor kick and off-beat hats carry the drive under the clap, as in every other driving song.
  - **Cinder Forge's lift doubles the bass an octave down only where the FM bass's range allows** (C1 and up): A♯, G♯ and F stay where they are.
  - **Jade Ruins' lift plays on the off-beats** (the toms' double time on the off-beat 16ths, the high pluck on the off-beat eighths): on the downbeats it stacked on the pluck, the low tom and the bass, and the true peak held the song at −15.3 LUFS (outside ± 1); off them it reads −14.75.
  - **Titles:** each new song has a name, as M6b's do (`SUNSET MESA — "HIGHWAY 66"`, `CRYO STATION — "COLD START"`, `JADE RUINS — "TEMPLE RUN"`, `TEMPEST SPIRE — "EYE OF THE STORM"`, `CINDER FORGE — "HAMMERFALL"`, `ABYSS LINE — "DEEP BLUE"`, `RESULTS — "VICTORY LAP"`).
- **Instruments.** No one could listen in the session, so every first-recipe instrument was **measured** against the ones tuned by ear in M6b (one note's loudness, brightness, decay, energy below 120 Hz) and the outliers levelled: `breath-pad` (its band-pass cut 16 dB: now a low-pass over a triangle and a detuned saw), `tri-bass` (all below 120 Hz, inaudible on a phone: an octave square at 12%), `pluck`, `stab`, `blip`, `hat-chip` and `clap` (6–10 dB under), `fm-bass` (+2 dB), the toms (tuned up to 105/155/215 Hz, with a noise attack), `snare-gated` (3 dB over). Used in songs now: `fm-bass`, `tri-bass`, `pulse-chip`, `pluck`, `stab`, `breath-pad`, `flute`, `blip`, `kick-chip`, `snare-gated`, `snare-chip`, `clap`, `hat-chip`, `ride`, `crash`, `shaker`, `tom-lo`, `tom-mid`, `tom-hi`, `metal`, `anvil`. **The owner's ear decides** (the PR's checklist).
- **The mix, measured per track** (each track rendered alone): every song's parts were set against Neon Bay's balance (kick about −16 LUFS alone, lead −19, snares −22 to −27, the lift's lead −23). Found and fixed: Tempest Spire's thunder toms were its loudest part and set its peaks (now 5 dB under the kick); its clap and hats sat 12–24 dB under the kick; three lift layers sat 19–23 dB under their loop (now −11.6 to −18.4 dB; Neon Bay's is −9.9, Orbital Ring's −20); Abyss Line had almost nothing above 2 kHz (the shaker, rim, bubbles and the flute's breath brought up).
- **The songs** (Node on a shared 2.1 GHz cloud Xeon; device render times are the owner's check):

  | Song | Loop | Intro | LUFS | True peak | Lift vs loop | Voices | MiB | Render (Node) | Energy: <120 Hz · 120–500 · 0.5–2k · 2–6k · >6k |
  |---|---|---|---|---|---|---|---|---|---|
  | `sunset-mesa` | 40 bars, 77.4 s | 4 bars | −14.3 | −1.0 dBFS | −14.5 dB | 16 | 43.1 | 1.0–1.6 s | 73 · 12 · 10 · 3 · 1 % |
  | `cryo-station` | 32 bars, 69.8 s | 4 bars | −14.0 | −1.5 | −11.7 | 10 | 40.5 | 0.9–1.0 s | 51 · 31 · 12 · 5 · 1 |
  | `jade-ruins` | 40 bars, 75.0 s | 8 bars | −14.75 | −1.0 | −11.9 | 19 | 44.6 | 1.5–2.1 s | 31 · 49 · 14 · 4 · 2 |
  | `tempest-spire` | 40 bars, 72.7 s | 4 bars | −14.6 | −1.0 | −17.0 | 19 | 41.1 | 0.9–1.2 s | 71 · 13 · 12 · 3 · 1 |
  | `cinder-forge` | 40 bars, 68.6 s | 8 bars | −14.0 | −2.0 | −11.6 | 14 | 40.2 | 0.9–1.0 s | 56 · 27 · 12 · 4 · 1 |
  | `abyss-line` | 32 bars, 73.8 s | 4 bars | −14.0 | −1.5 | −18.4 | 19 | 42.9 | 1.3–1.5 s | 61 · 9 · 28 · 1 · 1 |
  | `results` | 16 bars, 34.3 s | none | −14.0 | −1.7 | — | 14 | 11.5 | 0.4–0.5 s | 70 · 14 · 12 · 3 · 1 |
  | (M6b) `neon-bay` with the backbeat | 32 bars, 65.1 s | 4 bars | −14.4 | −1.0 | −9.9 | 17 | 37.3 | 1.4 s | 65 · 19 · 12 · 3 · 1 |

  Stingers: each −14.0 LUFS, true peaks −1.2 (win) to −5.2 dBFS (record), 70–190 ms to render, 13 MB for all ten with their tails.
- **Size:** app JS in play 403.3 → 410.2 KB gzip, **+6.9 KB for M6c** (the Worker +5.7 KB: seven songs and ten stingers; the page +1.2 KB: the queue, the stinger player, SOUND TEST's row is in its lazy chunk). **M6 so far: +35.2 KB of 45; left: 9.8 KB for M6d.** On demand: SOUND TEST 2.1 KB, the fallback 20.5 KB (it carries the songs too).
- **Tests:** unit 116 files, 1,191 passed, 3 skipped (the export and the measure, opt-in, and one from before); e2e 40 passed (the six touch specs among them): the race spec now runs on to the stinger and the results theme; the SOUND TEST spec plays all ten songs and all ten stingers.
- **The offline proxy (`e2e/audio.perf.spec.ts`) now renders on a blank page.** It timed its render while the game ran in the same tab (the backdrop race in SwiftShader and the render Worker), and that contention was most of the number: on this session's 4-core container, back to back, 1.9% of real time on a blank page, 11.2% over the game with `music` off, 17% with it on, and 17.1% on `main` too. It failed its 10% line on `main` as well; and since the touch project depends on the desktop one, the six touch specs never ran. The 10% line is unchanged. M6d's proxy (with the real engines, rivals, ambience and crowd) reads its ratio the same way.
- **API facts:** nothing new was relied on. `AudioBufferSourceNode` without `loop` plays its buffer once and fires `ended` (MDN), which releases a stinger's nodes.

---

### M6d — Engine voices, rival engines, ambience, the crowd, the echo, the mix pass; `music` on — ✅ MERGED (#57, `v2/m6d-mix-release`, 2026-12-01; its device gate and listening checklist were not posted)

**Design decisions:**
- **Engine voices per class** (the player's engine; v1's voice is Balanced, exactly):

  | Class | Pitch | Layers | Filter | Other |
  |---|---|---|---|---|
  | Light | v1's frequency × 1.335 (+5 semitones) | two saws (0 and +14 cents); no sub square | v1's cutoff × 1.15; Q 5 | — |
  | Balanced | v1 | v1 (saw 0.5, saw +14 c 0.4, square −1 octave 0.32) | v1 (Q 3.5) | — |
  | Heavy | v1's frequency × 0.794 (−4 semitones) | v1's two saws, the sub square at 0.55 | v1's cutoff × 0.9; Q 3 | a `WaveShaper` drive (tanh, gain 2) after the filter |

  Boost keeps v1's octave saw on every class. The Aero slot changes no sound.
- **Rival engines:** two pooled voices (each: a saw, a square −1 octave, a low-pass, a gain, a `StereoPannerNode`) for the two nearest rivals within 60 m (not ghosts). Pitch from the rival's speed and class as above; gain `nearness() × 0.6`; pan per G; a Doppler shift of `1 + clamp(closingSpeed / 340, −0.06, 0.06)`. When the nearest pair changes, the voice that changes ship fades out in 150 ms and in again on the new ship.
- **Ambience** (rendered in the Worker when the world is selected; mono, 8–12 s, seamless by the same fold as the songs; the M6b synthesiser):

  | World | Ambience |
  |---|---|
  | Neon Bay | A low city hum and slow sea waves (filtered noise swells, 8 s) |
  | Sunset Mesa | Desert wind (band-passed noise sweeping slowly) |
  | Cryo Station | The station's hum (60 Hz and harmonics) and an icy whistle |
  | Jade Ruins | Insects (amplitude-modulated noise bands) and sparse bird chirps |
  | Orbital Ring | A very low drone and soft radio blips |
  | Tempest Spire | Rain (high-passed noise) and distant thunder rolls |
  | Cinder Forge | A lava rumble (noise low-passed at 150 Hz), crackles, far metal clanks |
  | Abyss Line | Underwater (noise low-passed at 400 Hz), slow swells, bubbles |

  - Level: the ambience bus × `speedFade`, which is 1 up to 100 km/h (27.8 m/s) and falls linearly in dB to −12 dB at `CONFIG.TOP_SPEED`; time constant 0.3 s. Off in the menus (`title`) and while paused; on from the countdown.
- **The crowd:** a mono loop (many band-passed noise voices with slow random swells), gain by the player's distance along the track to the start line: 1 within 30 m, falling to 0 at 150 m. A cheer (+6 dB over 1 s, back over 2 s) at GO and when the player finishes.
- **The echo:** while the player is inside a closed pipe or Spine stretch (`track.pipes` / `track.spines`, `uClosedStart..uClosedEnd`), the echo send (§M6.1) rises to 0.35 over 0.2 s; it falls over 0.4 s on the way out. The player's engine and the one-shots feed it.
- **The mix pass:** the levels of every sound against the music at the default sliders, on both devices' speakers and on AirPods; the loudness meter (below) reads −18 ± 2 LUFS over a race on Neon Bay at the default sliders.
- **The loudness meter:** with `?perf=1` the perf overlay shows short-term loudness (3 s) and the race's integrated loudness, from a tap on the master (a high-shelf of +4 dB at 1.5 kHz and a high-pass at 38 Hz approximate the K-weighting; an `AnalyserNode` gives the RMS). It is created only with the perf overlay.
- **`music` turns on in its own commit**, so it can be reverted alone. **A second commit removes the flag** (`FEATURE_NAMES` becomes `expansion`; an old link with `music` still loads) **and v1's graph path**; the golden test is then deleted (its job is done), and the SOUND TEST and MONO settings lose their flag checks. SOUND TEST stays in the game.

**Build steps (tests first):**
1. Engine voice tests against the fake (each class's frequencies and layers at a set speed; Balanced's log equals v1's).
2. Rival voice tests: the two nearest within 60 m get the voices; a ghost never does; the hand-over fades; pan and Doppler values.
3. Ambience tests: each world's loop renders non-silent, ≤ 12 s, seamless; `speedFade` at 0, 27.8 m/s and top speed gives 0, 0 and −12 dB.
4. Crowd and echo tests (distance gains; the echo send inside a pipe stretch of a fake track).
5. The mix pass (levels in `audio/mixLevels.ts`, one table, so later tuning is one file).
6. `music` on; then the flag and the v1 path removed; `npm run codebase`; README and TDD §8 audio notes updated.
7. e2e: an 8-ship autopilot race on Jade Ruins and one on Orbital Ring with every sound: `nodes` ≤ 150; the `audio` line's p95 ≤ 1 ms on CI; no console errors.

**Done when:**
- [x] The three engine voices and the rival voices play; ambience on all 8 worlds; the crowd; the echo (unit tests against the fake context; the 8-ship race e2e on Jade Ruins and Orbital Ring reads the class engine, a rival voice following a ship, the song and the world's ambience).
- [ ] The full SPEC §8.7 list holds. **What a cloud session can show holds** (every event's sound and twin: the M6a–M6c tables and tests; the node and audio-line budgets; App JS; `public/game` + 0); **the rest is the owner's** (the listening approval of every song, stinger and the sound set; 60 fps and p95 against the baseline on both devices; the ringer switch, AirPods, background and return, a race by pad only and by touch only).
- [x] `music` is on (its own commit), then removed as a flag with v1's graph (another commit); every existing test passes (the golden test deleted with v1's graph, as planned).
- [x] App JS: M6 in total **+41.4 KB** of 45 (gzip, in play); `public/game` + 0.

**The device gate (both devices, `VITE_FEATURES=expansion`):**
- **fps:** an 8-ship race on Jade Ruins and on Orbital Ring at the device's preset, with the music and every sound: 60 fps, p95 ≤ the M6a baseline + 1 ms.
- **The ringer switch**, **AirPods**, **background and resume**, as in M6a.
- **A race by pad only** and **a race by touch only**: every menu sound, the race sounds, the results stinger.
- **The listening approval of the sound set as a whole:** the engine voices (a race in each class), the ambience of each world, the crowd, the echo, and the mix of music and effects on the speakers and on AirPods. Say what to change; a change is a follow-up commit before the merge.
- **The merge.**

**As built (2026-11-29, branch `v2/m6d-mix-release`)** (read before touching audio again):
- **Owner input at the start:** none needed. #56's comments held no REWORK (its checklist was left blank, so this PR's listening approval covers the whole sound set, the music included). The baseline p95 on pre-M6 `main` is still not measured; the PR asks for it.
- **Where things are.**

  | File | What |
  |---|---|
  | `audio/EngineVoice.ts` | The player's engine per class (`ENGINE_CLASSES`, `engineClassOf`, the drive curve). Built in v1's order, so Balanced's calls were v1's call for call (tested against the golden log until v1's graph went) |
  | `audio/RivalVoices.ts` | The two rival voices: `nearestRivals`, `dopplerFor`, `nearnessAt`, the hand-over |
  | `audio/AmbiencePlayer.ts` | The world's loop and the crowd's on the ambience bus; `speedFadeDb`, `crowdGain`, the cheers |
  | `audio/sfx/ambience.ts`, `sfx/ambienceMeta.ts` | The recipes and their renderer (Worker and fallback only); the ids and the rate (the page) |
  | `audio/ParamSender.ts` | Sends an AudioParam target only when it moves (the continuous voices) |
  | `audio/sfx/v1Render.ts` | v1's recipes rendered once in an OfflineAudioContext, played as one voice each |
  | `audio/LoudnessTap.ts` | The meter: `LoudnessGauge` (pure: 100 ms sub-blocks, 3 s short-term, BS.1770's gated integrated) and the tap |
  | `audio/mixLevels.ts` | Every M6 level: the output trim, the buses, the presets, the engine trims, the rivals, the ambience per world, the crowd, the echo |
  | `e2e/audio.mix.spec.ts` | The 8-ship races on Jade Ruins and Orbital Ring; the opt-in loudness measurement (`MEASURE_LOUDNESS=1`) |

- **Deviations, each with its reason:**
  - **An output trim after the master compressor** (`OUTPUT_TRIM` 0.575, −4.8 dB; not in §M6.1's diagram). The mix measured **−13.2 LUFS** over an autopilot race on Neon Bay at the default sliders before it: v1's effects at race speed (the wind above all) are loud and v1's compressor holds them there, so a lower master input would barely lower its output. With it: **−17.9 LUFS** over the whole race (226 s, on the final build; −17.9 over 327 s before v1's sounds were rendered once); effects alone −18.8, music alone −24.7 (the music sits 5.9 dB under the effects).
  - **The rival voice's level** is the rival's engine level (v1's formula) × v1's nearness × 0.6 × `RIVAL_MATCH` (0.64). "Nearness × 0.6" alone would play a rival louder than the player's own engine; and the rival voice's two oscillators at full level measured 3.9 dB over Balanced at the same level, which `RIVAL_MATCH` takes back.
  - **Engine trims:** measured in an OfflineAudioContext (cruise, top speed, boost, idle), Light read 1.3 dB under Balanced and Heavy 3.7 dB over (its drive and louder sub), so `ENGINE_TRIM` is 1.16 / 1 / 0.65: the class changes the sound, not the level. Heavy's drive is tanh(2x)/tanh(2) (±1 stays ±1).
  - **The ambience and the crowd render at 22.05 kHz** (mono): their content needs nothing above 11 kHz, and it halves their memory. **Their 2 MB comes out of the music cache** (`AMBIENCE_SHARE`), as do v1's rendered sounds' 2.5 MB (below): `MUSIC_CACHE_BYTES` is now 92.5 MB, so presets, v1's sounds, music, ambience and crowd stay within 100 MB. The menu theme is evicted after a race on more worlds than before (it is prepared again on the way back to the menus, §M6b).
  - **A seamless noise loop is built in three parts** (the songs' fold does not fit filtered noise): tones at whole cycles per loop (exactly periodic, no fold); noise beds rendered past the end and crossfaded at equal power over 0.5 s; events whose tails past the end land on the start. The seam test checks that the step at the loop point is no bigger than the loop's own steps (99.9th percentile) and that the level across it (±0.25 s) is within 1 dB of the unfolded render's.
  - **The echo returns to the master, not into the sfx bus:** into the bus, its send would feed itself through the bus as a second, unshaped loop. Every sound on the sfx bus feeds it (the rivals' engines too, which are in the pipe as well).
  - **The crowd is on the ambience bus**, so the speed fade lowers it as §M6.1's diagram has it; at the start and the finish the cheer (+6 dB) carries over it.
  - **The ambience plays in the results state too** (under the stinger and the results theme); off in `title` and while paused, as designed.
  - **On the main-thread fallback an ambience renders in one timer slice** (about 0.1 s on a phone), not in 6 ms slices like a song: a render is short, and iOS renders in the Worker.
  - **The meter** approximates K-weighting with two biquads (a +4 dB high-shelf at 1.5 kHz, a high-pass at 38 Hz) and reads the newest samples per frame from a 4096-sample analyser per channel (a channel splitter, so the power is summed per channel as BS.1770 sums it). A frame longer than the window (85 ms at 48 kHz) counts the window's power for the whole frame.
  - **The test that held Balanced's log to v1's call for call** went with v1's graph (it compared the two paths). The per-class test still holds Balanced's layers, pitch and filter to v1's numbers.
- **The ambience, measured** (Node on a shared 2.1 GHz cloud Xeon; each normalised to −18 LUFS with its peak ≤ 0.9): Neon Bay 8 s, Sunset Mesa 12, Cryo Station 10, Jade Ruins 12, Orbital Ring 12, Tempest Spire 12, Cinder Forge 10, Abyss Line 12, the crowd 8; 64–215 ms each to render. The first recipes had 73–98% of their energy below 120 Hz on four worlds (Neon Bay, Cryo Station, Orbital Ring, Cinder Forge), which a phone's speaker does not play; rebalanced, every world but Abyss Line (65%, underwater by design) has at least half its energy above 120 Hz. **SFX presets and ambience together exceed the 400 ms Worker line in Node** (the presets 355 ms at boot, then one world and the crowd, 150–300 ms, when a world is selected); they are separate requests and nothing waits on them. The device numbers are the owner's.
- **The audio line and the node budget under load (found by the race e2e, step 7).** Run beside another SwiftShader worker (as CI runs two), the first build read an `audio` p95 of 1.1–1.6 ms and peaks of 161–183 nodes on Orbital Ring. Root causes and fixes, none of them a looser assertion:
  - **Most AudioParam calls repeated the last target** (a silent hum, scrape or boost at 0 every update, a steady telegraph, the rivals' pan). `ParamSender` sends a `setTargetAtTime` only when the target moves by more than 0.3% (or to or from 0); the rivals keep their own record (0.5%; pan 0.01).
  - **The slow voices** (the rivals, the ambience and the crowd) update at 20 Hz, every other audio update: their time constants (50–300 ms) hide it. `nearestRivals` allocates nothing.
  - **One-shot layers outlived the 28-voice pool:** a stolen voice is let go when its `ended` event reaches the main thread, which under load is a frame or more later. 42 layers were alive at once, nearly all `hit.ship`. Now: past `ONE_SHOT_NODE_CAP` (140 nodes) another ship's sound or a decoration is dropped and the player's own only plays by taking a lower voice; a warning always plays.
  - **Starting a sound was the cost.** Measured per frame: frames that start no sound cost 0.2 ms at p95, frames that start one 0.2–1.3 ms (a v1 recipe builds a node pair or trio per layer, up to 20 nodes and 40 calls), and those were about 4.5% of all frames, so the p95 fell on one cluster or the other run to run. **v1's sounds are now rendered once** (`sfx/v1Render.ts`): each recipe is built with the same nodes and parameters in an OfflineAudioContext at level 1, after the first frame, and plays as one voice (a source and a gain, and a panner when panned). Until a render lands, the live recipe plays. Differences: each layer's noise starts at one random place chosen at the render (v1 chose per play); the level `g` scales the whole sound after its envelope (v1 scaled each layer's peak, so its exponential attack from 0.0001 differed slightly with the level); a layered sound counts as one voice of the 28; rendered at 32 kHz (everything to 16 kHz), 17.7 s in all, 2.3 MB. The debug hook's `v1Rendered` reads 24 (22 recipes and the lap record's and the win's variants).
  - **The hits came in bursts** from the drain after the e2e's 5 s physics skips (5 s of an 8-ship field's events start at the same instant). One hit sound per pair per 0.15 s on the audio clock, as v1 already did for the rails.
  - **The e2e times the audio line over 50 s of real frames** after the skips (the perf overlay's p95 is over its last 240 frames), not over the frames right after a skip, which drain up to 64 sounds at once, as no race does. The node peak is read throughout.
- **Budgets measured** (this container, 4 cores, SwiftShader, two workers): audio nodes peak 89–101 with v1's sounds rendered (126–138 before; ≤ 150); the `audio` line's p95 0.2 ms on both worlds, three runs in a row (≤ 1 ms on CI). The offline proxy (now node for node M6d's race graph): 1.9–2.2% of real time (≤ 10%).
- **Size:** app JS in play 410.2 → 416.4 KB gzip, **+6.2 KB for M6d** (the page 217.0 → 221.3 KB, +4.3: the engine voices, the rivals, the ambience player, the echo, the meter, the mix table, v1's offline render; the Worker 21.0 → 22.9 KB, +1.9: the ambience recipes and their renderer; the small chunks +0.0). Removing v1's graph path saved almost nothing (it was a few branches). **M6 in total: +41.4 KB of 45; 3.6 KB left.**
- **API facts** (Context7 was not available; web search, MDN and caniuse): an `AnalyserNode` works with its output unconnected; `getFloatTimeDomainData` is in Safari from 14.1 (iOS 14.5); `WaveShaperNode.curve` and `oversample` from iOS 6; `StereoPannerNode` from iOS 14.5.
- **Nobody listened in the session.** Every level was set by measurement. `npm run songs:export` now writes the ambience and the crowd too (`SONG=ambience` for those alone; three passes, so the seam is heard twice); the engine voices and the mix are heard in a race.

---

## M7 — Touch, tilt, assists and comfort — ✅ DONE (PRs #41 M7a, #42 M7b, #43 M7c; shipped in MachZero 2.0, M8d)

SPEC §11 says what and why. This section is the how. **Design decisions (design interview with the owner, 2026-11-16; settled, don't re-open)** are listed per PR below. M7 makes MachZero playable with fingers alone on the iPhone and the iPad, and makes the four player assists real.

**Three PRs, in build order, each stacked on the one before (the first on the newest open stack branch):**

| # | PR | Branch | Save | Flag | Needs from the owner |
|---|---|---|---|---|---|
| M7a ✅ built (#41) | The four assists work, and the assists screen | `v2/m7a-assists` | v7 → v8 | none (it repairs a promise the live game already makes) | Device check with the pad |
| M7b ✅ built (#42) | Touch driving and the touch HUD | `v2/m7b-touch` | — | behind `touch` | Device gate (fps); **the owner picks the default air-brake style** |
| M7c ✅ built | Tilt, menus by touch, comfort settings, pad remapping; `touch` turns on | `v2/m7c-comfort` | — | `touch` → on | Device gate: tilt on the pipe and the Spine, the Storm Cup by touch, menus by touch |

**Facts checked on 2026-11-16 (`v2/x6-abyss-line`), so the builder does not rediscover them:**
- **The assists do nothing in the live game.** `physics/Assists.ts` (`PlayerAssists`) is used only by `sim/worldRace.ts`. `App` and `RaceSession` never apply it. `Assists.noKO` and `Assists.earlyBoost` exist in the save and have no code. The "I'M NEW TO RACING GAMES" preset (`ProfileSelect.tsx`) promises all four.
- **No touch input exists.** `InputManager` reads the keyboard and one gamepad. `InputDevice` is `'keyboard' | 'pad'`. The menus are plain buttons, so taps already work there. The Garage turntable already orbits on a pointer drag (`Garage.tsx`), and zooms only on the wheel.
- **The HUD sits where thumbs go.** At 956 × 440 (iPhone landscape) and 1180 × 820 (iPad landscape) the power bar (`.mz-energy`) and the boost panel (`.mz-boost`) are bottom-left, and the speed dial (`.mz-speed`) is bottom-right. Position is top-left, the lap box top-centre, the minimap and best times top-right.
- **Landscape is already locked** in `ios/App/App/Info.plist` (iPhone and iPad) and set in `public/site.webmanifest` (`"display": "fullscreen"`, `"orientation": "landscape"`). The web has no rotate overlay.
- **Comfort today:** `GraphicsSystem.setComfort({ reducedMotion })` already turns off motion blur, camera shake, colour fringing, speed lines, the draft shimmer, fog motion and lightning flashes, halves weather streaks, and calms the field of view. `colorBlind` only changes the energy bar (`html.mz-cb`). `largeText` sets `html.mz-large-text`. The keyboard remap screen exists (Settings → Controls). `settings.touchSteer` is saved and read by nothing.
- **The flags `tiers` and `touch` have no reader.** M7b adds the first reader of `touch`. (`tiers` is removed in M8.)
- **Steering is relative to the ship.** `ControlInput.steer` turns the ship about its own up axis, and `ChaseCamera` rolls with the ship's smoothed up. "Right on the screen" is therefore "right for the ship" on the corkscrew, in the pipe, on the loop and on the Spine.

**Rules for every M7 PR** (in addition to §0):
- Pad and keyboard play must not change. Every existing test passes unchanged, except where a step below says to update one.
- Everything a player feels in a race (assists, the slider curve, the tilt curve) is a pure function called in the fixed step, so the sims can drive it and a replay is identical.
- **Budgets:** app JS ≤ 600 KB gzip. Touch controls are DOM elements: they add **no draw calls** and no per-frame allocation. Device gate: 60 fps, with p95 no more than 1 ms above the build before the PR.
- Every sim file stays under 60 s on CI. An assertion is never loosened to go green.
- Sizes in this section are **CSS points (`px` in CSS)**. They are not scaled with the screen: a button is the same physical size on the iPhone and the iPad.
- Sounds: M7 adds no audio. Where a step names a **sound hook**, emit the bus event and leave the sound to M6.

---

### M7a — The four assists work, and the assists screen — ✅ BUILT (PR #41, `v2/m7a-assists`; waiting on the owner's device check)

**Design decisions:**
- **All four assists become real** for the human player: auto-accelerate, steering assist (off / light 30% / strong 60%), No-KO, boost from lap 1. The numbers in `physics/Assists.ts` (`ASSIST`) do not change.
- **Presets** are unchanged: Rookie = all four on (`ROOKIE_ASSISTS`), Classic = none (`NO_ASSISTS`).
- **Assists can change at any time**, from the pause menu too, and during a cup. A change takes effect on the next fixed step, with one exception: the hazard rules (below) are fixed at the start of a race.
- **Assists never cost anything.** They do not reduce credits, block trophies or (in M8) block medals.
- **No-KO:**
  - Energy lost to damage is halved, and damage never takes energy below 1. The ship cannot be destroyed by damage.
  - "Damage" is: rail hits and scrapes, ship-to-ship hits, mines, debris, gates, lightning, geysers and jets. Spending energy on a boost is not damage and is unchanged.
  - **No-KO also selects the Rookie hazard rules** (`HAZARDS_ROOKIE`: twice the warning, no energy loss, a hit only slows the ship), as SPEC §6 says. The rules are chosen when the race is built. Turning No-KO on or off mid-race changes the damage rule at once and the hazard rules from the next race.
- **Boost from lap 1:** the player's boost is unlocked when the lights go out. Rivals are unchanged (lap 2).
- **Auto-accelerate:** throttle is 1 unless the brake is held (as `PlayerAssists.apply` does today). M7b adds a second source for it (the touch setting); M7a builds the place where the two are combined.
- **Where the screen lives:** Settings gets an **ASSISTS** tab (per profile; hidden when no profile is active). It is reachable from the pause menu through the existing SETTINGS button.
- **Not behind a flag.** The preset text on the live site already promises these assists. The owner playtests the preview before merging, as for every PR.

**Save v8 (this PR carries every M7 field, so M7b and M7c need no migration):**

```ts
// save/schema.ts
export const SAVE_VERSION = 8;
export type HudSize = 'normal' | 'large' | 'xl';
export type AirbrakeStyle = 'slider' | 'buttons';
export type Step3 = 0 | 1 | 2; // low / medium / high
export type PadControl = 'throttle' | 'brake' | 'airLeft' | 'airRight' | 'boost' | 'item' | 'itemPrev' | 'itemNext';
export type PadBindings = Record<PadControl, number[]>; // standard-mapping button indices 0–15, 1 or 2 per control

export interface TouchSettings {
  steer: TouchSteer;            // 'slider' | 'tilt'; default 'slider' (moved from settings.touchSteer)
  autoAccelerate: boolean;      // default true
  sensitivity: Step3;           // slider; default 1
  airbrake: AirbrakeStyle;      // default 'slider' (the owner may change the default at the M7b gate)
  buttonSize: 's' | 'm' | 'l';  // default 'm'
  leftHanded: boolean;          // default false
  tiltSensitivity: Step3;       // default 1
  tiltNeutral: number;          // degrees, −20..20; default 0
  hintSeen: boolean;            // default false; the first-race touch hint was shown
}

export interface SettingsData {
  // …unchanged fields…
  hudSize: HudSize;             // replaces largeText
  haptics: boolean;             // default true
  touch: TouchSettings;         // replaces touchSteer
  padBindings: PadBindings;     // default DEFAULT_PAD_BINDINGS
}
```

- `DEFAULT_PAD_BINDINGS` is today's layout: `throttle: [7, 0]` (RT, Ⓐ), `brake: [6, 1]` (LT, Ⓑ), `airLeft: [4]`, `airRight: [5]`, `boost: [2]` (Ⓧ), `item: [3]` (Ⓨ), `itemPrev: [14]`, `itemNext: [15]`.
- **Migration 7 → 8** (`save/migrations.ts`): `hudSize = largeText ? 'large' : 'normal'`; `touch = { ...defaults, steer: touchSteer }`; `haptics = true`; `padBindings = DEFAULT_PAD_BINDINGS`; delete `largeText` and `touchSteer`. Profiles do not change.
- `sanitizeSettings` gets `sanitizeTouch` and `sanitizePadBindings` (indices 0–15, at most 2 per control, no index on two controls, a control left empty takes its default).
- `Settings` (`settings/Settings.ts`) gains the signals `hudSize`, `haptics`, `touch` and `padBindings`, and loses `largeText` and `touchSteer`. `App.applySettings` sets `html.mz-hud-large` / `html.mz-hud-xl` from `hudSize`; until M7c restyles them, both classes carry today's `mz-large-text` rules, so nothing looks different in M7a.

**Build steps (tests first):**
1. **Save v8.** Write the `SaveStore` tests first: a v7 save with `largeText: true` and `touchSteer: 'tilt'` loads as v8 with `hudSize: 'large'` and `touch.steer: 'tilt'`; a v7 save with neither loads with the defaults; bad `touch` and `padBindings` values fall back to the defaults; an export from v8 imports unchanged. Then the schema, the migration and the `Settings` signals.
2. **The effective assists, as one pure function** in `physics/Assists.ts`:

   ```ts
   export function effectiveAssists(profile: Readonly<Assists>, device: InputDevice, touch: Readonly<TouchSettings>): Assists
   ```

   It returns the profile's assists, with `autoAccelerate` also true when `device === 'touch' && touch.autoAccelerate`. In M7a `InputDevice` has no `'touch'` yet: add the member to the type now (`'keyboard' | 'pad' | 'touch'`), with nothing producing it. Unit tests cover the four combinations.
3. **Steering assist and auto-accelerate in the race.** `RaceSetup` gains `assists?: Assists` (default `NO_ASSISTS`). `RaceSession` builds one `PlayerAssists(track)` and gains `setAssists(a: Assists)`. In `RaceSession.fixed`, when the player is `driven`, the player's controls are `assists.apply(player, human, current)`; `items.fixed` still gets the raw `human` input. `App` calls `session.setAssists(effectiveAssists(…))` when a race is built, when the profile's assists change and when the input device changes.
4. **No-KO in physics.** Write `sim/assists.sim.test.ts` first (step 7). Then:
   - `ShipState` gains `noKO: boolean` (default false; `PhysicsSystem.addShip` sets it false). `RaceSession.setAssists` sets `player.noKO`.
   - In `ShipController`, every damage call site goes through one new method `takeDamage(amount)`: rail (`RAIL_DAMAGE_PER_MS`), lightning (`STRIKE_DAMAGE`), geyser (`GEYSER_DAMAGE`), jet (`JET_DAMAGE`), mine (`MINE_DAMAGE`), ship-to-ship (`SHIP_DAMAGE_PER_MS`), and any gate or debris site found by searching for `drainEnergy(`. With `noKO`, `takeDamage` halves the amount and leaves `energy ≥ 1`. Without it, it behaves exactly as `drainEnergy` does today. Boost spending keeps calling `drainEnergy`.
   - `App` (`hazardPolicy(…)` near `App.ts:663`): the Rookie hazard rules apply when the tier is Rookie **or the profile's `assists.noKO` is on**. `?hazards=` still overrides.
5. **Boost from lap 1.** `ShipState` gains `earlyBoost: boolean` (default false), set by `RaceSession.setAssists`. `RaceManager` sets `boostUnlocked = ship.earlyBoost` where it resets a racer (near line 300) and sets it true at GO for a ship with `earlyBoost`; the lap-2 unlock (near line 394) is unchanged. The HUD hides "BOOST UNLOCKS LAP 2" when the boost is unlocked (it already reads `boostUnlocked`).
6. **The ASSISTS tab** (`ui/screens/SettingsScreen.tsx`, a new `Assists` component; `App.setAssists(patch)` updates the active profile inside a save update and calls `session.setAssists`):
   - `AUTO-ACCELERATE` toggle. Hint: "The ship accelerates by itself. Hold the brake to slow down."
   - `STEERING HELP` segmented: OFF / LIGHT / STRONG. Hint: "Guides you along the road and away from the rails. You stay in control."
   - `NO KNOCK-OUTS` toggle. Hint: "Half damage, and you can't explode. Hazards warn earlier and only slow you down (from the next race)."
   - `BOOST FROM LAP 1` toggle.
   - Two chips: `ROOKIE PRESET` and `CLASSIC PRESET`.
   - Every control has an icon as well as text (SPEC §2: icon-first). Pad and keyboard focus work as on the other tabs.
7. **Sims and tests:**
   - `sim/assists.sim.test.ts` (new): (a) No-KO: a ship held against a rail at full throttle for 20 s is never destroyed and its energy stays ≥ 1; the same run without No-KO destroys it. (b) No-KO: one mine hit costs half the energy of the same hit without it. (c) Boost from lap 1: a boost request on lap 1 starts a boost with `earlyBoost`, and does not without it. (d) Auto-accelerate: with zero throttle input the ship completes a lap of Neon Bay. (e) Two runs with the same seed and assists are identical.
   - `sim/worldRace.ts`: the assisted player stand-in now goes through the same `RaceSession`-independent path as before, but with `noKO` and `earlyBoost` set from `ROOKIE_ASSISTS`. The Rookie balance test in `tierMatrix.ts` (top 3 from P8 on every track) must still pass, on all 8 tracks.
   - `RaceSession` test: with `assists` set, the player's controls are assisted and the raw input reaches `items.fixed`.
   - e2e (`e2e/assists.spec.ts`): create a Rookie profile, open Settings → ASSISTS, see four controls on; set CLASSIC PRESET, see them off; reload, still off.

**Done when:**
- [ ] A new "I'm new to racing games" profile cannot be knocked out, boosts on lap 1, accelerates by itself and is guided along the road, in a real race in the browser.
- [ ] A Classic profile plays exactly as before (every existing sim and e2e test passes unchanged).
- [ ] The ASSISTS tab works with pad, keyboard and mouse, from the menu and from the pause menu, and its changes survive a reload.
- [ ] A v7 save loads as v8 with nothing lost (test).
- [ ] The Rookie balance sims pass on all 8 tracks with No-KO and boost from lap 1 in play.

**Device check (no fps gate; nothing renders differently):** on the iPhone with the 8BitDo, a Rookie-preset profile races Orbital Ring: drive into mines and rails on purpose, never explode, boost on lap 1. Then pause → SETTINGS → ASSISTS → CLASSIC PRESET, resume, and the next rail hit drains energy as before.

**As built (2026-11-19, PR #41):**
- **Save v8** (`save/schema.ts`, `save/migrations.ts` step 7): every M7 field is in, as specified. `defaultTouch()`, `DEFAULT_PAD_BINDINGS`, `PAD_CONTROLS`, `clonePadBindings`, `sanitizeTouch` and `sanitizePadBindings` are exported. A pad control whose buttons are all taken and whose defaults are taken too makes the whole binding set fall back to the defaults (it cannot be left empty). `Settings` has `hudSize`, `haptics`, `touch` (with `setTouch(patch)`) and `padBindings`.
- **`effectiveAssists`** is in `physics/Assists.ts`. `InputDevice` has `'touch'`, which nothing produces yet.
- **`RaceSession`** builds one `PlayerAssists` and has `setAssists(a)` and `activeAssists`. `App` passes `assists` in the setup and keeps them current with one signal effect (profile assists, input device, touch settings), and again when a session finishes building. `App.setAssists(patch)` updates the active profile.
- **No-KO:** `ShipController.takeDamage(amount)` is the one damage path: rail impacts and scrapes (the stone gates and debris are rail contacts), lightning, geysers, jets, mines and ship-to-ship. With `noKO` it takes half and stops at 1 energy (`NO_KO_SCALE`, `NO_KO_FLOOR`). The boost still calls `drainEnergy`. The Rookie hazard rules apply when the tier is Rookie or the profile's No-KO is on. They are fixed when a race is built. A RESTART of the same race keeps them; the next race from the menu picks up the change, because the hazard mode is in the session key.
- **Boost from lap 1:** `RaceManager` sets `boostUnlocked = earlyBoost` on the grid and unlocks it at GO. The HUD's "BOOST UNLOCKS LAP 2" goes away by itself. Turning the assist on mid-race unlocks the boost at once. Turning it off mid-race leaves an unlocked boost unlocked until the next start.
- **The ASSISTS tab** sits between RACE and SOUND and is hidden with no profile. `Toggle` and `Segmented` (`ui/components.tsx`) take an optional `icon` (and `Segmented` a `hint`). Each assist row has an icon. The tab's footnote says assists never cost credits or trophies. Screenshots: `docs/v2/shots/m7a/assists-desk.jpg`, `assists-phone.jpg` (956 × 440).
- **Sims and tests:** `sim/assists.sim.test.ts` has (a) to (e) and also checks that a boost still costs full energy under No-KO. For (a), the ship starts worn down to 12 energy, because a fresh ship loses only about 50 energy in 20 s of slamming rail to rail and would survive with or without No-KO. Without No-KO the run destroys it; with No-KO it bottoms out at 1 and finishes. In `sim/worldRace.ts` the assisted stand-in has No-KO and boost from lap 1. The Rookie balance test passes on all 8 tracks. There are new tests for the save, `effectiveAssists`, early boost in `RaceManager`, and assisted controls in `RaceSession` (the items still get the raw input object), plus `e2e/assists.spec.ts`, which also changes the assists from the pause menu mid-race.
- **Changes nobody asked for:**
  - `ShipState.noKO` and `earlyBoost` are optional (absent = off), so the ship literals in existing tests did not change.
  - The Comfort tab's LARGE TEXT switch writes `hudSize` ('large' / 'normal') until M7c replaces it with HUD SIZE. `e2e/menus.spec.ts` and two unit tests now read `hudSize` and `mz-hud-large`, as the v8 migration requires.
  - BOOST FROM LAP 1 has a hint: "Your boost is ready when the lights go out, not on lap 2."

---

### M7b — Touch driving and the touch HUD — ✅ BUILT (PR #42, `v2/m7b-touch`; waiting on the owner's device gate and the air-brake default)

**Design decisions:**
- **Platforms:** the iOS app and mobile web. Android is best effort with no gate. Pad and keyboard keep working. The player can change device in the middle of a race: the device that produced input last owns the prompts and the layout.
- **Landscape only.** The app is already locked. The web shows a rotate overlay in portrait on a touch device, and pauses a running race.
- **Default scheme:** auto-accelerate on (the per-device `touch.autoAccelerate`, whatever the profile says); a floating steering slider on the left half; BOOST and BRAKE under the right thumb; the item button above BOOST; pause at the top.
- **The slider:** the origin is the point where the thumb lands. Full lock is 80 / 60 / 44 points of travel for sensitivity low / medium / high. The response is curved (finer near the centre): `steer = sign(x) · |x|^1.5`, with `x` the travel divided by the full-lock travel, clamped to ±1.
- **Air-brakes: both styles are built**, chosen by `touch.airbrake`:
  - `'slider'` (the default): pushing the thumb past full lock applies that side's air-brake. It starts 12 points past full lock and reaches full strength 20 points later.
  - `'buttons'`: two air-brake buttons above the right-thumb cluster. The slider then stops at full lock.
  - **The owner picks the final default at the device gate.** The other style stays as a setting.
- **With auto-accelerate off** an ACCELERATE button appears in the right-thumb cluster.
- **Items:** tapping the item button uses the selected item. A small chip beside it switches to the next item. The pit needs no button (driving onto the strip recharges).
- **The touch HUD:** power and speed move to one compact strip at the bottom centre, between the thumbs. The items panel is hidden (the item button shows the item and its count). Position, the lap box, the minimap and the best times stay where they are.
- **Sizes** are in points and do not grow with the screen. `touch.buttonSize` scales the controls: S × 0.85, M × 1, L × 1.2. `touch.leftHanded` mirrors the whole layout.
- **Haptics:** a light tick on every touch-button press, in the iOS app. (The on/off setting arrives in M7c; the field exists from M7a and is honoured here.)
- **A first-race hint:** the first race started by touch shows the zones with labels for 4 s, or until the first touch. It is shown once (`touch.hintSeen`).
- **Behind `touch`.** Without the flag a touch does nothing in a race, as today.

**Layout (M size; all distances are from the safe-area edge, `env(safe-area-inset-*)`):**

| Control | Size | Place (right-handed) |
|---|---|---|
| Steering zone | the left 45% of the screen, from 25% below the top to the bottom | The slider's ring (96 across) and thumb dot (56) are drawn where the thumb lands |
| BOOST | 88 round | right 24, bottom 24 |
| BRAKE | 64 round | left of BOOST with a 16 gap, bottom 16 |
| ACCELERATE (auto-accelerate off) | 72 round | above BRAKE with a 12 gap |
| ITEM | 56 round | above BOOST with a 12 gap |
| Item switch chip | 44 round | left of ITEM with an 8 gap |
| Air-brake L and R (`'buttons'` style) | 56 round each | a row above ITEM, 12 apart |
| PAUSE | 44 square | top edge, directly right of the lap box |
| Power and speed strip | 320 × 48 on a screen under 500 points tall; 420 × 60 otherwise | bottom centre, bottom 12 |

- The strip holds: the power bar (with its number and the RECHARGING tag), the speed as a number with KM/H (no dial), and the boost state (a padlock while locked; "BOOST" lit while boosting).
- The DRAFT and WIND chips and the EMP warning move to just above the strip.
- On the iPad the layout is the same. The controls sit in the bottom corners at the same point sizes, and the strip uses its larger size.
- Left-handed: BOOST, BRAKE, ACCELERATE, ITEM and the air-brake buttons go to the left corner, and the steering zone to the right 45%.

**Build steps (tests first):**
1. **The slider as a pure function** (`physics/touchSteer.ts`, new), with unit tests written first:

   ```ts
   export const SLIDER_LOCK = [80, 60, 44] as const;      // points of travel to full lock, by sensitivity
   export const AIRBRAKE_START = 12, AIRBRAKE_RAMP = 20;   // points past full lock
   export interface SliderOut { steer: number; airbrakeLeft: number; airbrakeRight: number }
   export function sliderControls(dx: number, sensitivity: Step3, airbrake: AirbrakeStyle, out: SliderOut): SliderOut
   ```

   Tests: zero at the origin; ±1 at full lock for each sensitivity; the 1.5 curve at half travel (0.354); odd symmetry; no air-brake inside full lock; the ramp from 12 to 32 points past it; no air-brake at all with `'buttons'`.
2. **`physics/TouchInput.ts`** (new): the state of the touch controls, with no DOM layout knowledge.
   - Methods called by the controls: `steerStart(pointerId, x)`, `steerMove(pointerId, x)`, `steerEnd(pointerId)`, `press(control, down)` for `'boost' | 'brake' | 'throttle' | 'airLeft' | 'airRight' | 'item' | 'itemNext' | 'pause'`, and `releaseAll()`.
   - `read(out)` returns steer, throttle, brake, both air-brakes, and the boost, fire and item-cycle latches (cleared on read), using `sliderControls`.
   - Unit tests: two pointers at once (steer and boost); a second pointer in the steering zone is ignored; `pointercancel` and `releaseAll` leave everything neutral; a boost press latches exactly once.
3. **`InputManager` merges touch.** It takes an optional `TouchInput`. `sample()`: steer is the largest magnitude of keyboard, pad and touch; the other values are the maximum; the latches are OR-ed. `consume('pause')` also reads the touch pause press. `InputDevice` `'touch'` is set on any `pointerdown` with `pointerType === 'touch'` (a capture listener on `window`), and `App.setInputDevice` toggles `html.mz-touch` beside `html.mz-pad`. The blur handler calls `releaseAll()`. Tests: the device changes keyboard → touch → pad → touch, and the merge rules.
4. **`game/TouchControls.ts`** (new): builds the controls as DOM inside the HUD root (`.mz-touch-layer`) and forwards pointer events to `TouchInput`.
   - Pointer events with `setPointerCapture`; `touch-action: none`, `user-select: none` and `-webkit-touch-callout: none` on the layer; `contextmenu` is prevented.
   - The layer has `pointer-events: none`; only the zone and the buttons take events, so HUD panels and the pause panel still receive taps.
   - Shown only when `features.touch` is on, the device is `'touch'` and the race is in countdown or racing. It hides (and calls `releaseAll()`) on pause, results and the intro card.
   - It reads `touch.buttonSize`, `touch.leftHanded`, `touch.airbrake` and the effective auto-accelerate through signals, and updates without a rebuild of the race.
   - The slider ring and dot move with a CSS `transform` only (no layout work per frame).
   - `RaceView` gains `touch?: TouchInput`; `HUD` creates `TouchControls` when it is given.
5. **The touch HUD** (`game/hud.css`, `game/HUD.ts`): under `html.mz-touch`, `.mz-energy`, `.mz-boost` and `.mz-speed` are replaced by the strip (`.mz-strip`, built once in `HUD.ts` and fed by the same `update` values, hidden without `mz-touch`); `.mz-items` is hidden; the chips and the EMP warning move above the strip. The HUD's prompts gain a third span, `.mz-k-touch`, beside `.mz-k-kb` and `.mz-k-pad`; a prompt with no touch form is hidden under `mz-touch`.
6. **Haptic tick:** `native/haptics.ts` gains `tapUi()` (a light impact, under the existing 60 ms gap rule, nothing in a browser, nothing when `settings.haptics` is off). `TouchControls` calls it on each button press.
7. **The rotate overlay** (`index.html` and `ui/ui.css`): a fixed panel "ROTATE YOUR DEVICE" with an icon, shown by `@media (orientation: portrait) and (pointer: coarse)`, only on the web (`!isNativeApp()`), only with `features.touch`. `App` pauses a running race when the media query starts to match.
8. **The first-race hint:** an overlay inside `.mz-touch-layer` that labels STEER, BOOST, BRAKE and the item button, for 4 s of wall-clock time or until the first touch; then `touch.hintSeen = true`.
9. **The touch-scheme sim** (`sim/touchScheme.sim.test.ts`, new; written before step 4 is wired). A `ScriptedThumbs` driver stands in for a person's two thumbs:
   - It asks the track's `AIDriver` (Pilot tier) for the steer it wants, then moves a virtual left thumb toward the slider position that gives that steer, at no more than 600 points per second, in whole points. The steer the ship gets is `sliderControls(…)` of that thumb.
   - The right thumb does **one** thing per step: brake when the AI brakes, else boost when the AI boosts, else nothing. Throttle comes from auto-accelerate. Air-brakes come only from the slider's overdrive (`'slider'` style).
   - Asserts, on **all 8 tracks** (so the corkscrew, the pipe, the loop, the Plunge and the Spine are covered): 3 laps finished, no respawn, no destruction, `maxLateral` inside the track's limit, and a total time within 12% of the same Pilot `AIDriver` driving directly. Two runs are identical.
   - A second case per track with the Rookie preset (strong steering help, No-KO): 3 laps, no respawn.
   - If the file cannot stay under 60 s, split it into two files of 4 tracks each.
10. **Playwright touch project** (`playwright.config.ts`: a second project, `touch`, with `hasTouch: true`, `isMobile: true`, viewport 956 × 440, running only `e2e/touch.spec.ts` with `?features=touch`):
    - Tap through profile creation and the main menu to a race, with taps only.
    - In the race, a touch drag in the steering zone gives the player a positive then a negative steer (`window.__machzero` gains `input: { device, steer }` in debug builds); a tap on BOOST after the unlock starts a boost; a tap on PAUSE pauses and RESUME resumes.
    - A keyboard key during the race hides the touch layer and shows the keyboard prompts; a touch brings it back.
    - No console errors.

**Done when:**
- [ ] With `?features=touch`, a full race can be driven in a browser's touch emulation with no keyboard: steer, brake, boost, use and switch items, pause, resume, finish.
- [ ] Both air-brake styles work and are switchable in a race from the pause menu (the setting's control arrives in M7c; until then `?airbrake=buttons` selects it for QA).
- [ ] No HUD value is under a control at 956 × 440, 844 × 390 (a small iPhone) and 1180 × 820, right- and left-handed, at sizes S, M and L (screenshots in the PR body).
- [ ] The touch-scheme sim passes on all 8 tracks; pad and keyboard tests pass unchanged.
- [ ] Without the flag nothing changes on the live site.
- [ ] Budgets hold: app JS, zero added draw calls, and the desktop perf table in the PR body.

**Device gate (build with `VITE_FEATURES=touch,expansion npm run ios:sync`):** on the iPhone 18 Pro Max and the iPad Air, with no pad connected:
1. A full 8-ship race on Neon Bay by fingers alone, with the performance panel on: 60 fps, p95 no more than 1 ms above the build before.
2. A race on Cryo Station (the pipe) with each air-brake style. **The owner says which style is the default.**
3. Left-handed and size L once on each device: nothing is cut off by the notch, the Dynamic Island or the home bar.
4. Connect the pad mid-race: the touch controls go away and the pad drives. Touch the screen: they come back.

**As built (2026-11-19, PR #42):**
- **Pure parts, as specified:**
  - `physics/touchSteer.ts` (`sliderControls`, `SLIDER_LOCK`, `AIRBRAKE_START`, `AIRBRAKE_RAMP`, `SLIDER_CURVE`).
  - `physics/TouchInput.ts`. It also has `steerOrigin` / `steerTravel` for drawing, `isHeld`, `consumePause`, an `onActivity` callback (InputManager's device switch), and `externalSteer` for M7c's tilt.
- **`InputManager(window, touch?)`** merges touch as specified. The touch PAUSE becomes a `pause` menu press in `update()`, so it ages like START. A touch `pointerdown` (capture, on `window`) or any touch-control press makes `'touch'` the device. Blur and dispose call `releaseAll()`.
- **`game/TouchControls.ts`:**
  - `TouchRig` is one per App: the input, the live layout config, `haptic`, `onHintSeen`. `TouchControls` belongs to each race's HUD and is built inside `.mz-race`, so every distance is from the safe-area edge.
  - Layout comes from the `TOUCH_LAYOUT` table × `BUTTON_SCALE`. Left-handed mirrors it, with the left air-brake still on the left.
  - CSS shows the layer only under `html.mz-touch` while counting down or racing. The HUD calls `release()` on pause, results and the intro card.
- **Touch HUD:** `.mz-strip` holds the power bar with its number and RECHARGING tag, the speed number with KM/H, and the boost state (🔒 while locked or jammed, lit while boosting). It replaces the power, boost and speed panels and the items panel under `html.mz-touch`. DRAFT, WIND and the EMP warning move above the strip. Prompts take an optional touch form (`.mz-k-touch`); one without it is hidden on touch. The intro card says "TAP TO SKIP" and a tap on it skips it (`HudActions.onSkipIntro`).
- **Haptics:** `tapUi()` and `setHapticsEnabled()` in `native/haptics.ts`. The `haptics` setting already stops `bindHaptics` and `tapUi` (Rumble is M7c).
- **Rotate overlay:** `.mz-rotate` in `index.html`, shown in portrait on a coarse pointer when `App` has set `html.mz-rotate-ok` (web + `touch`). Turning to portrait pauses a running race.
- **QA:** `?airbrake=buttons|slider` (`UrlFlags.airbrake`) until M7c's setting. `__machzero.input = { device, steer }` in debug builds.
- **Sims:** `sim/touchScheme.ts` (`ScriptedThumbs`, `thumbRace`, solo races) runs in two files of 4 tracks each, about 14 s in all.
  - Thumbs vs the Pilot AI driving directly: −0.2% to +1.2% on all 8 tracks.
  - No respawn on any track, Rookie preset too. Runs replay identically.
- **e2e:** a `touch` Playwright project (956 × 440, `hasTouch`, `isMobile`) runs only `e2e/touch.spec.ts`, and the `chromium` project ignores it. Drags use CDP `Input.dispatchTouchEvent`.
- **Changes nobody asked for:**
  - **The layout table overlaps itself.** ACCELERATE "above BRAKE" overlaps the next-item chip "left of ITEM". So ACCELERATE keeps its 12-point gap above BRAKE but moves left to clear the chip (`side` 156).
  - **Air-brake pair moved.** Above ITEM, the pair reached the minimap and the best times on an 844 × 390 phone at size L. It now sits above the BRAKE column (or above ACCELERATE when that shows), left of the chip, 12 apart.
  - **Smaller minimap on short screens.** On a touch screen under 500 points tall the minimap is 10.5 em instead of 12.5 em, so the best times clear ITEM at size L. Both panels keep their places.
  - **PAUSE size.** PAUSE stays 44 × 44 at every button size, so it never drops under 44 points.
  - **Hint labels.** The first-race hint's BOOST and BRAKE labels sit across their buttons.
- **Screenshots:** `docs/v2/shots/m7b/` at 956 × 440, 844 × 390 and 1180 × 820, right- and left-handed, sizes S, M and L, both air-brake styles, with and without ACCELERATE, plus the first-race hint.

---

### M7c — Tilt, menus by touch, comfort settings, pad remapping; `touch` turns on — ✅ BUILT (branch `v2/m7c-comfort`; waiting on the owner's device gate)

**Design decisions:**
- **Tilt** is an option (`touch.steer: 'tilt'`). Steering is the device's **roll about the axis that points out of the screen**, like turning a wheel, measured against real gravity.
  - A 3° deadzone. Full lock at 35° / 25° / 18° for sensitivity low / medium / high. Linear between them. The value is smoothed at 20 per second.
  - A **CALIBRATE** button sets the neutral angle to the way the device is held now (kept within ±20°).
  - **Tilt reads real gravity only.** The game's camera roll never enters it. On the corkscrew, in the pipe and on the Spine, tilting the device right steers the ship right on the screen, exactly as the slider does.
  - When the screen lies nearly flat (gravity in the screen's plane under 3 m/s²) the roll cannot be read: the steer eases to zero and a chip says "HOLD THE DEVICE UPRIGHT".
  - With tilt the left thumb is free: the left corner shows the two air-brake buttons (72 round each). The right-thumb cluster is unchanged.
  - **Permission** is asked from a tap (Settings → Controls → TILT). If motion data does not arrive at the start of a race, the grid intro card shows an "ENABLE TILT" button; if the player skips it, that race uses the slider.
- **Menus by touch:** every target is at least 44 × 44 points. The Garage turntable zooms with a pinch. Lists scroll with a drag. The keyboard and pad hint rows are hidden on touch. No screen needs a different structure.
- **Reduced motion** keeps everything it does today and adds: no hit flashes and no screen-wide flashes in the HUD or the menus, and no menu transitions. **The camera still rolls with the ship** (it is the steering reference). A new save starts with reduced motion on when the device asks for it (`prefers-reduced-motion: reduce`).
- **Colour-blind mode** is one blue-and-orange palette plus shapes, so that nothing is told by colour alone:
  - a hazard cue with an icon and an arrow to the clear side for every hazard (ice, gates, mines, debris, lightning, geysers, jets);
  - shapes on the minimap (the player a triangle, the leader a diamond, the others circles);
  - a marker on low power (it exists), a padlock on the locked boost (it exists).
- **HUD size** replaces LARGE TEXT: NORMAL / LARGE / EXTRA LARGE scale the HUD and the menus by 1 / 1.15 / 1.3. Touch controls keep their own size setting.
- **Pad remapping** uses the same screen as the keyboard, for the eight driving controls in `PadControl`. Steering stays on the left stick. The menu buttons stay fixed (Ⓐ confirm, Ⓑ back, START pause).
- **HAPTICS** on/off (Settings → Controls), for the iOS app's haptics and the pad's rumble.
- **`touch` turns on** in this PR.

**Build steps (tests first):**
1. **Tilt as a pure function** (`physics/tilt.ts`, new), unit tests first:

   ```ts
   export const TILT_LOCK_DEG = [35, 25, 18] as const;
   export const TILT_DEADZONE_DEG = 3, TILT_MIN_GRAVITY = 3; // m/s² in the screen's plane
   /** Roll in degrees (positive = turned clockwise as the player sees it), or null when the screen is too flat. */
   export function deviceRoll(gx: number, gy: number, screenAngle: 0 | 90 | 180 | 270): number | null
   export function tiltSteer(rollDeg: number, neutralDeg: number, sensitivity: Step3): number // −1..1, positive = right
   ```

   Tests: a level device in each landscape orientation gives 0; a clockwise turn gives a positive steer in **both** landscape orientations; the deadzone; full lock at each sensitivity; the neutral offset; `null` under 3 m/s².
2. **`physics/TiltInput.ts`** (new): listens to `devicemotion`, reads `accelerationIncludingGravity` and `screen.orientation.angle`, and gives `TouchInput` a smoothed steer.
   - `requestTiltPermission(): Promise<'granted' | 'denied' | 'unsupported'>` calls `DeviceMotionEvent.requestPermission()` where it exists (iOS 13 and later; it must run inside a tap) and resolves `'granted'` where no permission is needed.
   - **Check before relying on it** (Context7 and the device): the sign of `accelerationIncludingGravity` differs between iOS and Android, and the WKWebView asks for permission again after each app launch. Normalise the sign per platform in one place, with a comment, and prove the direction at the device gate. If the web API does not deliver events in the Capacitor shell, add `@capacitor/motion` and note it in the PR; if iOS needs `NSMotionUsageDescription` in `Info.plist`, add it ("MachZero uses motion to steer when tilt steering is on.").
   - `TouchInput.read` uses the tilt steer in place of the slider when `touch.steer === 'tilt'` and tilt data is fresh (an event in the last 0.5 s); otherwise the slider is used and stays on screen.
   - `TouchControls` in tilt mode: no steering zone; the two air-brake buttons in the left corner; the "HOLD THE DEVICE UPRIGHT" chip.
3. **Settings → Controls on touch** (`SettingsScreen.tsx`): a TOUCH section first on a touch device: STEERING (SLIDER / TILT; choosing TILT asks for permission and falls back to SLIDER with a message when it is denied), SENSITIVITY (LOW / MEDIUM / HIGH, for the active mode), CALIBRATE TILT, AUTO-ACCELERATE, AIR-BRAKES (PUSH PAST FULL LOCK / BUTTONS), BUTTON SIZE (S / M / L), LEFT-HANDED, HAPTICS. The keyboard section shows when a keyboard has been used; the pad section when a pad is connected. Remove the `?airbrake=` QA parameter from M7b.
4. **Pad remapping:** `InputManager.setPadBindings(b)` replaces the fixed `PAD.*` reads for the eight driving controls (the menu edges and the garage orbit keep their fixed buttons). `Settings.bindPad(control, slot, index)` follows `bindKey`'s rules (a button moves from its old control; no control is left empty). The Controls tab lists the pad controls with "press a button" capture, and a RESET button for each device. Tests: the defaults reproduce today's behaviour exactly (the existing controller tests pass unchanged); a swap; a reset.
5. **Menus by touch** (`ui/ui.css`, the screens):
   - Raise any target under 44 × 44 (tabs, chips, badge and colour swatches, the profile delete button, segmented controls, sliders' thumbs).
   - `touch-action: pan-y` and momentum scrolling on the scrolling containers; no rubber-band on the page itself.
   - Hide `.mzu-hints` and focus rings under `html.mz-touch`; `data-autofocus` still sets focus for a later pad.
   - Garage: a two-pointer pinch on the turntable zooms (`app.orbitShipPreview(0, 0, dz)`); a one-pointer drag orbits as today.
   - The profile name field: the on-screen keyboard must not leave the form hidden; scroll the field into view on focus.
   - e2e (`e2e/touch.spec.ts`, more cases): on every screen (profiles, create, menu, worlds, Grand Prix, cup standings, garage and its tabs, livery, settings and its tabs, pause, results) at 956 × 440, every visible `button`, `[role=tab]`, `[role=radio]` and `input` is at least 44 × 44; a garage purchase and a livery change by taps only.
6. **Comfort:**
   - Reduced motion: under `html.mz-reduced-motion`, HUD and menu animations that flash or sweep are off (`animation: none`, `transition: none` on the listed classes; list them in the PR). `App` sets `reducedMotion` from `matchMedia('(prefers-reduced-motion: reduce)')` only when it creates the very first save.
   - Colour-blind: move the HUD's meaning-bearing colours to tokens in `ui/tokens.css` and `game/hud.css` (`--mz-good`, `--mz-warn`, `--mz-bad`, `--mz-rival`, `--mz-player`) with blue-and-orange values under `html.mz-cb`. `game/Minimap.ts` draws the shapes above in every mode.
   - **The hazard cue** (`game/HazardCue.ts`, new, pure; a HUD chip `.mz-hazard`): each frame, find the nearest hazard ahead of the player on its path within 2.5 s at the current speed that is warning or active; give its kind (an icon) and the clear side (an arrow left or right, or none). It reads the same hazard timelines the AI uses (`hazardClock`, the track's features, `physics.mines`). Shown in colour-blind mode. Unit tests per hazard kind with a fixed clock. No 3D change, so no draw calls.
   - HUD size: `--mz-hud-scale` and `--mz-ui-scale` (1 / 1.15 / 1.3) from `html.mz-hud-large` and `html.mz-hud-xl`; replace the `mz-large-text` rules. The Comfort tab shows HUD SIZE as a segmented control. Check every screen at EXTRA LARGE at 956 × 440: nothing is cut off (screenshots in the PR).
   - HAPTICS off stops `bindHaptics`, `tapUi` and `Rumble`.
7. **Turn the flag on:** `FEATURE_DEFAULTS.touch = true`. Update `e2e` so the touch project runs without `?features=touch`.
8. **Docs:** SPEC §3's touch layout already points to §11. Update `docs/IOS_TESTFLIGHT.md` with the tilt permission note, mark M7 done in this file with the PR numbers, run `npm run codebase`.

**Done when:**
- [ ] Tilt steers the right way in both landscape orientations, calibrates, and falls back to the slider when permission is missing (unit tests, and the device gate for the direction).
- [ ] Every screen passes the 44-point test; a garage purchase, a livery change and a cup start work by taps only.
- [ ] Reduced motion, colour-blind mode (with the hazard cue), HUD size and haptics each do what the decisions say; the Comfort tab's hints say so in plain words.
- [ ] The pad's default bindings behave exactly as before; a remap survives a reload.
- [ ] `touch` is on by default; the smoke, controller and touch e2e projects are green.
- [ ] Budgets hold (app JS ≤ 600 KB gzip; zero added draw calls).

**Device gate (`VITE_FEATURES=expansion npm run ios:sync`), iPhone 18 Pro Max and iPad Air, no pad:**
1. **Tilt on curled road:** Cryo Station (the pipe) and Abyss Line (the Spine) by tilt. Tilting right always steers right on the screen, also upside down. Calibrate once while leaning back.
2. **The Storm Cup by touch** (slider), start to final standings: 60 fps, p95 no more than 1 ms above the build before.
3. **Menus by touch only:** create a profile, buy and fit a part, change the livery, start a cup, close and reopen the app, CONTINUE CUP.
4. Reduced motion, colour-blind mode and EXTRA LARGE once each in a race: readable, nothing cut off.

**As built (2026-11-19, branch `v2/m7c-comfort`):**
- **Tilt:** `physics/tilt.ts` (`deviceRoll`, `tiltSteer`, `calibratedNeutral`) and `physics/TiltInput.ts` (`requestTiltPermission`, `isIOS`, smoothing at 20/s, fresh for 0.5 s).
  - **Angles:** `screen.orientation.angle` is the content's counter-clockwise rotation (90 = the device's top to the left).
  - **iOS sign:** iOS readings are negated in one place (`TiltInput`'s `sign`), because WebKit reports the gravity acceleration and the spec reports its reaction.
  - **Not verified:** **neither the iOS sign nor whether WKWebView needs anything beyond `DeviceMotionEvent.requestPermission()` was checked against current docs or a device** (no docs tool in this session). The device gate's tilt step settles both. `@capacitor/motion` and `NSMotionUsageDescription` were not added; `docs/IOS_TESTFLIGHT.md` says what to do if iOS needs them.
  - **Each fixed step** in a race, `App.stepTilt` hands the smoothed steer to `TouchInput.externalSteer` while tilt is chosen and fresh, and sets `TouchRig.tiltActive` / `tiltFlat`.
  - **Tilt mode in `TouchControls`:** no steering zone; the two air-brakes (72) sit in the steering thumb's corner; the "⟲ HOLD THE DEVICE UPRIGHT" chip shows when the screen lies flat.
  - **Grid card:** it shows ENABLE TILT (`HudActions.tilt`) while tilt is chosen and no motion data arrives.
  - **App methods:** `App.enableTilt()` (falls back to the slider with a toast) and `App.calibrateTilt()`.
- **Controls tab:**
  - **TOUCH section first** on a touch screen (a coarse pointer, or touch as the device): steering, sensitivity of the active mode, CALIBRATE TILT, auto-accelerate, air-brakes, button size, left-handed.
  - **HAPTICS** always shows.
  - **KEYBOARD section** once a key was used, or on a fine pointer (`App.keyboardSeen`).
  - **GAMEPAD section** while a pad is connected (`App.padConnected`), with "press a button" capture and RESET BUTTONS. During capture `App.capturePadButton()` pauses menu navigation, so Ⓐ can be captured too.
  - **`?airbrake=` is gone.**
- **Pad remapping:** `InputManager.setPadBindings()` drives the eight controls through `padBindings`. Throttle and brake keep the trigger's analog travel; the rest are pressed or not. The menu edges (Ⓐ, Ⓑ, START, d-pad navigation) and the garage orbit keep their fixed buttons. `InputManager.padButtonsDown()` serves the capture. `Settings.bindPad` / `resetPadBindings` follow `bindKey`'s rules and refuse START (`PAD_START`, it always pauses).
- **Menus by touch** (`ui/ui.css`):
  - **44-point minimum:** under `html.mz-touch` or `html.mz-coarse` (set at boot on a coarse pointer), every `#ui` button, tab, radio and input, and the HUD's `.mz-btn` / `.mz-chip`, is at least 44 × 44. Tab rows keep their labels' width and wrap.
  - **Scrolling:** `touch-action: pan-y` and momentum scrolling on `.mzu-body` / `.mzu-garage-body`; no page overscroll.
  - **Hidden on touch:** hint rows and focus rings under `mz-touch`.
  - **Garage pinch:** two pointers zoom (`pinchZoom` in `ui/garageModel.ts`, ln-ratio × 1.5 wheel steps).
  - **Name field:** scrolls into view 0.3 s after focus.
- **Comfort:**
  - **Reduced motion:** every animation and transition in the HUD, the menus and the rotate overlay is off under `html.mz-reduced-motion` (one rule in `ui/tokens.css`, not a class list). The countdown digits and toasts then simply appear and go.
  - **First save:** reduced motion starts on when `prefers-reduced-motion: reduce` matches (`SaveStore.firstLaunch`).
  - **Colour-blind:** the `--mz-good/warn/bad/player/rival` tokens; every lime, amber and red in `game/hud.css` uses them.
  - **Minimap shapes** in every mode: the player a triangle along its heading, the leader a diamond, the others circles. In colour-blind mode the player is blue and the rivals orange.
  - **Hazard cue:** `game/HazardCue.ts`, pure. It has one spot per ice patch, main-loop gate, mine field and debris field, and one per lightning, geyser and jet point, all on the same timelines. The `.mz-hazard` chip sits under the position, clear of the toasts. It shows in colour-blind mode only, never on a split path, and adds no draw calls.
  - **HUD size:** `--u` × `--mz-hud-scale` (1 / 1.15 / 1.3). The Comfort tab's HUD SIZE replaces LARGE TEXT.
  - **HAPTICS off** also stops `Rumble` (`Rumble.enabled`).
- **`touch` is on by default.** The touch e2e runs without `?features=`.
- **Tests:**
  - unit tests for `tilt`, `TiltInput`, `HazardCue` (one per hazard kind on its real track), pad remapping in `InputManager` and `Settings`, `pinchZoom`, `Rumble` with haptics off, and `SaveStore.firstLaunch`;
  - the touch e2e gains "every menu target is at least 44 × 44" (create, menu, profiles, worlds, Grand Prix, every settings tab, every garage tab, plus a garage purchase and a paint change by taps) and "race screens by touch" (a cup started by taps, pause and results panels at 44 points).
- **Changes nobody asked for:**
  - **Updated tests:** `__features.test.ts`'s list of shipped flags gains `touch`, and `e2e/menus.spec.ts` picks HUD SIZE LARGE instead of the LARGE TEXT switch.
  - **Hazard chip placement:** the chip sits under the position, not in the centre, because the race's toasts use the centre.
- **Screenshots:** `docs/v2/shots/m7c/` has every screen at EXTRA LARGE (956 × 440) and colour-blind mode on Orbital Ring with the hazard cue and the minimap shapes.

**What needs the owner in M7:** the three device gates above, and the default air-brake style (M7b). Everything else is built without questions.

---

## M8 — Progression, modes, ghosts → 2.0 complete — ✅ DONE (designed 2026-11-16; M8a built 2026-11-20; M8b 2026-11-21; M8c and M8d 2026-11-22)

SPEC §12 says what and why. This section is the how. **Design decisions (design interview with the owner, 2026-11-16; settled, don't re-open)** are listed per PR below. M8 gives the game its main path (World Tour), Time Trial with ghosts, the championship season, a first-race tutorial, and the release called "MachZero 2.0".

**Four PRs, in build order, each stacked on the one before (M8a on the last M7 PR, or on `main` once M7 is merged):**

| # | PR | Branch | Save | Flag | Needs from the owner |
|---|---|---|---|---|---|
| M8a ✅ | World Tour, the world map, the results screen | `v2/m8a-world-tour` | v8 → v9 | behind `modes` | Look approval of the map and the results screen; device check |
| M8b ✅ | Time Trial and ghosts | `v2/m8b-time-trial` | — | behind `modes` | Device gate (fps with two ghosts) |
| M8c ✅ | The championship season and the tutorial | `v2/m8c-season-tutorial` | — | behind `modes` | Device check; a child or a new player tries the tutorial if one is at hand |
| M8d ✅ | Balance pass, flags on, flag clean-up, the "MachZero 2.0" release PR | `v2/m8d-release` | — | `modes` → on; six flags removed | The full QA checklist on both devices; the merge |

**Release order (agreed):** M7a → M7b → M7c → M8a → M8b → M8c → M8d. The world looks (X4–X6) and X7 are built whenever their images or approvals arrive. They block nothing, and M8 does not wait for them.

**Facts checked on 2026-11-16 (`v2/x6-abyss-line`):**
- **Save versions:** M7a takes v8. M8a takes **v9**.
- **Today every world and every cup is open.** `WorldSelect.tsx` shows `worldsFor(features)`; `CupDef` has no `requires` field. `Profile.records[trackId].bestLap` is the only per-world progress a v7 or v8 save holds.
- **The results panel is part of the HUD** (`game/HUD.ts`, plain DOM), not a menu screen. `App.bindStats` pays a race on `race:results` through `settleRace` and emits `economy:credits`.
- **`game/modes/Championship.ts` is pure and unused** (`seasonCups`, `seasonStandings`, `seasonFinished`, `seasonChampion`).
- **`MEDAL_CREDITS`** (300 / 600 / 1,000) is in `content/economy.ts` and unused. `MENU_PLACEHOLDERS` (`app/routes.ts`) holds the TIME TRIAL "coming soon" card behind `modes`.
- **A solo race works already:** `sim/partsBalance.sim.test.ts` runs `RaceManager` with one ship.
- **Flags:** nothing reads `tiers` or (before M7b) `touch`. `profiles`, `garage` and `worlds` are on and have readers in `App.ts`, `MainMenu.tsx` and `routes.ts`. `modes` only shows the placeholder card.
- **Measured race lengths:** a 3-lap race lasts 81 s (Cryo Station) to 116 s (Orbital Ring).
- **Measured credits per race** (headless, 8 tracks, an autopilot at the tier's own skill standing in for the player):

  | Tier | Stock | Mk II kit | Mk III kit |
  |---|---|---|---|
  | Rookie (Rookie preset) | 940 (P1–P2) | | |
  | Pilot | 800–860 (P2–P4) | 890 | |
  | Ace | 290–360 (P4–P8) | 710 | 970 |
  | Legend | 270 (P7–P8) | 320 | 600 |

  **Correction (M8d, 2026-11-22):** the two kit columns are one tier too low. They were measured with `PartTier` 2 and 3, which are Mk III and Prototype (`TIER_NAMES`). M8d measured the same numbers on this design commit and on today's code: Ace 359 (Mk II), 706 (Mk III), 970 (Prototype); Legend 321 (Mk III), 604 (Prototype); Pilot 858 (Mk II). The design decisions still hold with the right labels (a player saving for the Prototype kit races Ace on a Mk III kit). §M8d "As built" has the details.

- **Kit prices:** one part in each of the 5 slots costs 3,000 (Mk II), 7,500 (Mk III), 16,000 (Prototype). Every part and variant costs 47,700.
- **Measured solo times** (a Legend autopilot alone on the track, COMET, 3 laps, seconds). "Dev" is the dev-ghost ship: `RIVAL_FITS.legend`, variant A.

  | Track | Dev | Stock | Mk II kit | Mk III kit | Prototype kit |
  |---|---|---|---|---|---|
  | neon-bay | 91.79 | 95.52 (×1.041) | 94.55 (×1.030) | 92.97 (×1.013) | 91.35 (×0.995) |
  | sunset-mesa | 92.11 | 97.06 (×1.054) | 95.80 (×1.040) | 93.92 (×1.020) | 91.88 (×0.997) |
  | cryo-station | 77.38 | 80.74 (×1.043) | 79.88 (×1.032) | 78.43 (×1.013) | 77.25 (×0.998) |
  | jade-ruins | 103.89 | 110.08 (×1.060) | 109.18 (×1.051) | 105.11 (×1.012) | 104.60 (×1.007) |
  | orbital-ring | 109.06 | 112.57 (×1.032) | 112.01 (×1.027) | 110.78 (×1.016) | 108.87 (×0.998) |
  | tempest-spire | 93.58 | 97.71 (×1.044) | 96.36 (×1.030) | 94.65 (×1.011) | 93.87 (×1.003) |
  | cinder-forge | 98.19 | 103.23 (×1.051) | 101.70 (×1.036) | 99.55 (×1.014) | 97.99 (×0.998) |
  | abyss-line | 101.29 | 105.80 (×1.045) | 104.24 (×1.029) | 102.54 (×1.012) | 100.61 (×0.993) |

**Rules for every M8 PR** (in addition to §0):
- **`main` stays as it is until M8d.** With `modes` off the menu, the world select and the open cups are unchanged. The save migration runs for everyone, and nothing reads the new fields while the flag is off.
- **No real money, no online features** (SPEC non-goals).
- **Sounds:** M8 adds none. Each step that wants a sound names a **sound hook**: emit the bus event and leave the sound to M6. The hooks are listed in M8a step 8.
- **Budgets:** app JS ≤ 600 KB gzip; `public/game` ≤ 15 MB. The world map and every new screen are DOM and SVG: no draw calls. A ghost is one draw call. Device gates: 60 fps, with p95 no more than 1 ms above the build before the PR.
- Every sim file stays under 60 s on CI. An assertion is never loosened to go green.
- Every new screen works with pad, keyboard and touch (targets of at least 44 points, M7c's test).
- **The `expansion` flag stays off** until each new world's look is approved (the owner's decision on #39). Every rule below is written for "the worlds the player can see" (`worldsFor(features)`), so 2.0 can ship with 5 worlds and grows to 8 with no further change.

---

### M8a — World Tour, the world map, the results screen (save v9) — ✅ BUILT (PR #45, `v2/m8a-world-tour`; waiting on the owner's look approval and device check)

**Design decisions:**
- **World Tour is the world map.** The main menu becomes, in order: CONTINUE CUP (when a cup is running), **WORLD TOUR**, GRAND PRIX, TIME TRIAL, GARAGE, SETTINGS. RACE and WORLDS go away. There is no separate single-race mode.
- **The unlock chain:** the visible worlds unlock in tour order. World 1 is always open. **A top-3 finish at any tier clears a world and opens the next one.** Worlds 6–8 continue the same chain after world 5.
- **Trophies:** a top-3 finish at a tier earns that world's trophy for that tier **and every lower tier**. "Cleared" means the world has at least one trophy.
- **Rookie never grinds:** the Rookie-preset stand-in finishes P1–P2 on every track in the sims, so 8 races clear the Tour.
- **Old saves:** a migrated profile keeps every world up to the last one it has a lap record on (a "granted" world: open, with no trophy yet). Cup trophies are untouched.
- **Cups:** the Neon Cup opens when Orbital Ring is cleared; the Storm Cup when Abyss Line is cleared. A profile that already holds a trophy of a cup keeps that cup open.
- **Rewards:** race payouts and the tier multiplier are unchanged. **The first clear of a world pays 1,000 credits, once per world** (no tier multiplier). The cup bonus stays 3,000 × the tier multiplier.
- **The world map** shows the visible worlds as planets on a starmap, joined by a path in tour order. Each planet shows its lock, its four tier trophies, the best lap and the best medal. Picking a world opens its card: the tier picker, RACE, and TIME TRIAL (from M8b).
- **A locked world** shows its name and gimmick and the line "Finish top 3 on <previous world> to unlock".
- **The old v1 track** and the bonus tracks stay reachable only by `?seed=N`. No menu entry.
- **The results screen** is a menu screen: a credit tally line by line, then any unlock or trophy, then the winner's quote. Buttons: NEXT WORLD (when one was just unlocked), RACE AGAIN, GARAGE, WORLD MAP.

**Save v9 (this PR carries every M8 field, so M8b and M8c need no migration):**

```ts
// save/schema.ts
export const SAVE_VERSION = 9;
export type Medal = 'bronze' | 'silver' | 'gold';

export interface TrackRecord {
  bestLap?: number;
  /** Time Trial: best 3-lap total (s) and the best medal reached. */
  trialTime?: number;
  medal?: Medal;
}

export interface TourState {
  /** Worlds opened by the 8 → 9 migration (raced before World Tour existed). */
  granted: WorldId[];
  /** World Tour trophies: tiers at which the world was finished in the top 3 (lower tiers filled in), in tier order. */
  trophies: Partial<Record<WorldId, AITier[]>>;
}

export interface SeasonState {
  tier: AITier;
  /** The season's finished cups, in order. The cup in progress is Profile.cup. */
  done: CupState[];
}

export interface Profile {
  // …unchanged fields…
  tour: TourState;             // default { granted: [], trophies: {} }
  season: SeasonState | null;  // default null (M8c)
  champion: AITier[];          // Champion trophies, in tier order; default [] (M8c)
  tutorialDone: boolean;       // default false for a new profile (M8c)
}

export interface SettingsData {
  // …unchanged fields…
  ghosts: { best: boolean; dev: boolean }; // default both true (M8b)
}
```

- **Migration 8 → 9** (`save/migrations.ts`), per profile:
  - `tour.granted` = every world whose `order` is ≤ the highest `order` among the worlds with `records[trackId].bestLap`; empty when there is no such record. (World 1 needs no grant.)
  - `tour.trophies = {}`, `season = null`, `champion = []`.
  - `tutorialDone = stats.races > 0`.
  - `settings.ghosts = { best: true, dev: true }`.
- **Sanitizers:** unknown world ids and tiers are dropped; trophies are sorted in `AI_TIERS` order with no duplicates; `season` is dropped when its tier is unknown or a `done` cup fails `sanitizeCup`; `medal` must be one of the three; `trialTime` must be a positive finite number.

**Build steps (tests first):**
1. **Save v9.** `SaveStore` tests first: a v8 profile with lap records on worlds 1, 2 and 4 loads with `granted` = worlds 1–4; a profile with no records loads with `granted: []`; trophies and credits are untouched; bad `tour`, `season` and `medal` values fall back to the defaults; an export from v9 imports unchanged. Then the schema, the migration and `createProfile`.
2. **`game/modes/WorldTour.ts`** (new, pure), unit tests first:

   ```ts
   export const FIRST_CLEAR_BONUS = 1000;
   export const CLEAR_POSITION = 3;
   export function tourWorlds(features: { expansion: boolean }): readonly WorldDef[];           // worldsFor, in order
   export function worldCleared(tour: Readonly<TourState>, id: WorldId): boolean;
   export function worldUnlocked(tour: Readonly<TourState>, id: WorldId, worlds: readonly WorldDef[]): boolean;
   export function tourTrophies(tour: Readonly<TourState>, id: WorldId): readonly AITier[];
   export interface TourResult { tour: TourState; firstClear: boolean; newTrophies: AITier[]; unlocked: WorldId | null; bonus: number }
   export function bookTourRace(tour: Readonly<TourState>, id: WorldId, tier: AITier, me: RacerStanding | undefined, worlds: readonly WorldDef[]): TourResult;
   ```

   - `worldUnlocked`: the first visible world; or a granted world; or the visible world before it is cleared.
   - `bookTourRace`: a clear needs `me.status === 'finished'` and `me.position ≤ 3`. It adds the tier and every lower tier. `firstClear` is true when the world had no trophy. `unlocked` is the next visible world when this race opened it (it was locked before), else null. `bonus` is 1,000 on a first clear, else 0.
   - Tests: 4th place changes nothing; a destroyed ship in 3rd changes nothing; an Ace clear gives Rookie, Pilot and Ace; a second clear pays no bonus; a granted world that is cleared later still pays its bonus once; the chain with 5 and with 8 visible worlds; a world hidden by the flag neither blocks nor unlocks anything.
3. **Cup unlocks** (`content/cups.ts`): `CupDef` gains `requires: WorldId` (`neon` → `orbital-ring`, `storm` → `abyss-line`). `cupUnlocked(cup, profile)` is true when `requires` is cleared **or** the profile holds any trophy of that cup. `ui/screens/GrandPrix.tsx` shows a locked cup as a card with a padlock and "Clear <world> to unlock"; `App.startCup` refuses a locked cup. With `modes` off every cup is open, as today. Tests for each case.
4. **The world map** (`ui/screens/WorldMap.tsx`, new; route `{ name: 'tour' }`):
   - One SVG, `viewBox="0 0 1000 480"`, over the menu backdrop. Planet centres, in tour order: (90,330) (230,170) (380,300) (520,130) (650,310) (770,150) (870,300) (940,110). A hidden world's planet is not drawn; the path ends at the last visible world.
   - A planet is a circle filled with the world's `ui.from → ui.to` gradient, with its order number. Radius 34; the picked planet 42 with a ring. A locked planet is grey with a padlock. The path is a dashed polyline, bright up to the last unlocked world.
   - Under each unlocked planet: four trophy pips (filled for a held tier, in the tier's colour **and** with the tier's initial, so colour alone tells nothing) and a medal dot once M8b lands.
   - The world card (a side panel on a wide screen, a bottom sheet under 500 points tall): name, tagline, gimmick chip, the mini map (move `miniMap` from `WorldSelect.tsx` to `ui/miniMap.ts`), best lap, trophies, the `TierPicker`, and RACE. For a locked world: the padlock line and no RACE.
   - Navigation: left and right move along the chain; confirm opens the card; in the card up and down move between the tier picker and RACE; back closes the card, then returns to the menu. Taps do the same. The planet of `profile.world` has focus on entry.
   - With `modes` on, `MainMenu.tsx` shows WORLD TOUR (sub-line: `<cleared> OF <visible> WORLDS CLEARED`) in place of RACE and WORLDS, and `App.openWorlds` opens the map. `WorldSelect.tsx` stays for `modes` off and is deleted in M8d.
   - `App.selectWorld` refuses a locked world.
5. **Booking a Tour race** (`App.bindStats`): on `race:results`, for a race that is not a cup race, a Time Trial or a `?seed` race, call `bookTourRace` inside the same save update as `settleRace`, and add `bonus` to the credits. Build an `app.lastResult` signal (step 6) from the outcome. A cup race books the cup as today and **also** books the Tour (a top 3 in a cup race clears that world).
6. **The results screen** (`ui/screens/Results.tsx`, new; route `{ name: 'results' }`):

   ```ts
   export interface TallyLine { label: string; amount: number }
   export interface RaceResult {
     mode: 'tour' | 'cup' | 'trial';
     worldId: WorldId; tier: AITier;
     standings: RacerStanding[]; playerId: ShipId;
     tally: TallyLine[];            // e.g. "2ND PLACE" 750, "PILOT ×1.3" 230, "FIRST CLEAR" 1000, "CUP BONUS" 3900
     credits: number;               // the profile's credits after the tally
     unlocked: WorldId | null; newTrophies: AITier[];
     medal?: { reached: Medal | null; previous: Medal | null; time: number; best: boolean }; // M8b
     quote: { pilot: string; text: string } | null; // the winner's catchphrase when a rival won
   }
   ```

   - Layout: the standings table (as the HUD panel has it: position, portrait, name, time) on the left; on the right the tally lines appearing one after another (0.35 s apart), a credit counter that runs up to the total, then the unlock card ("TEMPEST SPIRE UNLOCKED" with the planet) and trophy pips, then the quote.
   - Any input shows everything at once. With reduced motion everything is shown at once from the start.
   - Buttons: NEXT WORLD (only when `unlocked` is set; it selects that world and opens its card), RACE AGAIN, GARAGE, WORLD MAP. In a cup race the buttons are STANDINGS only, as today's rule says.
   - `HUD` gains the option `results: false`: with menus on, the HUD does not build its own results panel, and `App` moves to the `results` route when `race:results` arrives (after the existing results delay). The no-menu flows (`?autopilot=1`, `?seed=N`) keep the HUD panel.
   - `App.fixed`'s results handling (confirm, back, restart) moves to the screen's buttons.
7. **Tests:**
   - `sim/worldTour.sim.test.ts` (new): the Rookie-preset stand-in (`runWorldRace(…, { player: { tier: 'rookie', pace: 1, assisted: true } })`, Rookie hazards) races the 8 worlds in order and `bookTourRace` after each: after 8 races all 8 worlds are cleared and 8 first-clear bonuses were paid. It may reuse the per-world balance races' results through a shared helper so no race is run twice in one file.
   - e2e (`e2e/worldtour.spec.ts`, `?features=modes`): a new profile sees world 1 open and world 2 locked; a save fixture with world 1 cleared shows world 2 open; the card's RACE starts a race; an autopilot race to the end shows the results screen with a tally; a v8 fixture with records on three worlds shows three worlds open.
8. **Sound hooks** (add to `core/events.ts`; `AudioSystem` ignores them until M6): `results:tally { amount }` (each line), `results:total { credits }`, `results:unlock { worldId }`, `results:trophy { tier }`, `results:medal { medal }`, `results:champion { tier }`, `ui:locked {}` (a tap on a locked world or cup), `tutorial:step { step }`, `tutorial:done {}`.

**Done when:**
- [x] With `?features=modes`: a new profile clears Neon Bay with a top 3, sees the tally with FIRST CLEAR 1,000 and the unlock card, and NEXT WORLD opens Sunset Mesa's card (`e2e/worldtour.spec.ts`).
- [x] 4th place pays its credits and unlocks nothing (`WorldTour.test.ts`; the tally pays the position line regardless).
- [x] An Ace top 3 shows the Rookie, Pilot and Ace pips (`WorldTour.test.ts`; the results screen draws `newTrophies` as pips).
- [x] A v8 save loads as v9: the worlds it raced are open, and its cup trophies keep their cups open (unit and e2e).
- [x] The Neon Cup is locked for a new profile and opens when Orbital Ring is cleared (unit and e2e).
- [x] With `modes` off nothing changes on the live site (the existing e2e tests pass; two existing unit tests changed only for the new version number and the new `requires` field, see below).
- [x] Map, card and results work with pad, keyboard and touch; the 44-point test covers them (`touch.spec.ts`).

**Device check:** on the iPhone and the iPad (`VITE_FEATURES=modes,expansion`), by pad and by touch: the map with 8 worlds, a locked world's message, a race from the card, the results screen, NEXT WORLD. **The owner approves the look of the map and the results screen.** No fps gate: nothing in a race renders differently.


**As built (branch `v2/m8a-world-tour`)** (read before M8b):
- **Files:** `game/modes/WorldTour.ts` (the rules), `game/modes/raceResult.ts` (`RaceResult`, `raceTally`, `winnerQuote`), `ui/screens/WorldMap.tsx`, `ui/screens/Results.tsx`, `ui/miniMap.ts` (moved out of `WorldSelect.tsx`); `App` gains `events` (the menu bus), `lastResult`, `resultsScreen`, `openTourCard`/`takeTourCard`, `raceAgain`, `leaveResults`, `resultsNextWorld`, `resultsStandings`. Routes `tour` and `results`.
- **Save v9** carries every M8 field (`tour`, `season`, `champion`, `tutorialDone`, `records[].trialTime`/`medal`, `settings.ghosts`), as designed.
- **Decisions made while building (none re-opens a design decision):**
  - **Progress further along the chain opens every world before it.** `worldUnlocked` is true for the first world, a granted world, the world after a cleared one, *and* any world before a cleared or granted one. So the open worlds are always a run from world 1, whatever order the save got its progress in.
  - **With `modes` off a race books nothing on the Tour and pays no bonus** (the live economy is unchanged), **but a world raced is added to `tour.granted`**, as the 8 → 9 migration does. A player who races new worlds before M8d turns `modes` on keeps them open.
  - **A season's finished cups needed their own sanitizer path:** `sanitizeCup` drops a finished cup (a cup is settled at its last race), so the spec's "a `done` cup fails `sanitizeCup`" would have dropped every season. `sanitizeCup(v, tiers, finished = true)` accepts a cup only when every race is recorded.
  - **The sound hooks are a separate `MenuEvents` map** on `App.events` (the race's `GameBus` lives only as long as a race), so `GameEvents` and its test fixtures are untouched.
  - **The map's planets are HTML buttons laid over the SVG** (an SVG element has no `click()` for pad confirm). Left and right follow the chain through a new, generic `data-nav-<dir>="<selector>"` attribute in `ui/nav.ts` (the nearest-element rule skipped world 2 from world 1 on the zig-zag).
  - **The world card makes the map `inert`** while it is open, on both layouts; on a screen under 500 points tall it is a bottom sheet inside the map's box (the screen panel's transform makes `position: fixed` unusable).
  - **The results screen's "any input" listeners are registered in a layout effect**, so even an input in the screen's first frame is taken by the tally (the e2e probes it with a mount observer). A pad action reaches it through a cancelable `mz-nav` window event the UI root sends first.
  - **`resultsScreen`** is `menus && modes && worlds && no ?seed`: `?autopilot=1` and `?seed=N` keep the HUD panel, as designed.
- **Existing tests changed:** `SaveStore.test.ts` (two v7 → v8 tests now expect `SAVE_VERSION`, since a v7 save migrates on to v9), `Championship.test.ts` (its `CupDef` fixtures gain `requires`), `nav.test.ts` (the fake element gains `getAttribute` for the new attribute; plus a test for it). No assertion was loosened.
- **Measured:** the World Tour sim (`sim/worldTour.sim.test.ts`, two legs, ~26 s locally): the Rookie-preset stand-in finishes P1 on six worlds and P2 on Cryo Station and Cinder Forge; eight clears, eight bonuses. App JS 362.3 KB gzip (+5.1 KB).
- **Owner:** the look of the map and the results screen; the device check above.

---

### M8b — Time Trial and ghosts — ✅ BUILT (PR #46, `v2/m8b-time-trial`, base `v2/x6-abyss-line` (#39's head, which holds M7 and M8a since #44 and #45 merged); waiting on the owner's device gate)

**Design decisions:**
- **Time Trial:** solo, 3 laps, on any track whose world is unlocked, with the player's own ship and parts. No rivals, no items. RESTART at any time.
- **Assists are allowed and medals still count.** Hazards follow the same rule as in a race (the Rookie rules with No-KO on, else normal).
- **A ghost is a pose recording** (position and rotation at 20 Hz), not an input replay. It does not depend on the physics giving the same result on the iPhone and the desktop.
- **Storage:** one best ghost per track per profile, in IndexedDB. A profile export does **not** include ghosts; best times and medals are in the export.
- **Dev ghosts** are baked for all 8 tracks from a solo Legend autopilot on a COMET with the Legend rival parts (`RIVAL_FITS.legend`, variant A), and committed.
- **Medals** are measured against the dev ghost's total time, the same for every ship and kit, and count whatever tier the profile is set to:

  | Medal | Total time | Who reaches it (from the table at the top of §M8) |
  |---|---|---|
  | Gold | ≤ dev × 1.02 | Near-Prototype parts and clean driving (a perfect Mk III lap just makes it) |
  | Silver | ≤ dev × 1.06 | About Mk II to Mk III parts (a perfect stock run just makes it) |
  | Bronze | ≤ dev × 1.12 | Stock parts, with 6% or more in hand over a perfect stock run |

  This replaces the first sketch's 1.02 / 1.08 / 1.18: the measured gap between stock and Prototype is only 5%, so the old silver and bronze would have asked for nothing.
- **Each medal pays once per track:** 300 / 600 / 1,000 (`MEDAL_CREDITS`). A run pays every medal it newly reaches (gold on a first run pays 1,900).
- **Both ghosts show by default**, each with an on/off toggle (`settings.ghosts`).
- **A ghost is translucent and unlit, one draw call**, and fades out near the camera.

**Ghost format (`game/ghost/ghostCodec.ts`):**

```ts
export const GHOST_HZ = 20;      // one sample every 6 fixed steps (FIXED_DT = 1/120 s)
export const GHOST_VERSION = 1;
export interface GhostData {
  version: 1; trackId: string; chassisId: string;
  totalTime: number; lapTimes: number[];
  count: number;
  min: [number, number, number]; size: [number, number, number]; // the samples' bounding box (m)
  pos: Int16Array;   // 3 per sample: (p − min) / size, scaled to −32767..32767
  quat: Int16Array;  // 3 per sample: the three smallest components × √2, scaled to ±32767
  largest: Uint8Array; // 1 per sample: the index of the dropped (largest) component, made positive
}
export function encodeGhost(g: GhostData): ArrayBuffer;   // a small JSON header (length-prefixed) + the three arrays
export function decodeGhost(buf: ArrayBuffer): GhostData | null; // null on a bad or unknown version
```

- 13 bytes per sample: an 81–116 s run is **21–30 KB**. (The first sketch said 20 KB at 18 bytes per sample; that would be 29–42 KB.) Eight dev ghosts are about 210 KB of `public/game`.
- Position error is under 2 cm on a track 1.3 km across.

**Build steps (tests first):**
1. **Codec and recorder** (`game/ghost/ghostCodec.ts`, `game/ghost/GhostRecorder.ts`, `game/ghost/GhostPlayer.ts`; unit tests first):
   - `GhostRecorder`: `start()`, `sample(ship)` called every fixed step (it keeps every 6th), `finish(totalTime, lapTimes): GhostData`. It grows its arrays in blocks; no allocation per sample.
   - `GhostPlayer(ghost)`: `pose(t, outPos, outQuat): boolean` gives the pose at race time `t` (linear for position, normalised linear for rotation); false after the ghost's end.
   - Tests: encode → decode is exact; a recorded circle plays back within 2 cm and 0.5°; a truncated buffer decodes to null; the size of a 100 s recording is under 30 KB.
2. **`save/GhostStore.ts`** (new): `get(profileId, trackId): Promise<GhostData | null>`, `put(profileId, trackId, ghost)`, `deleteProfile(profileId)`. Database `machzero-ghosts`, version 1, object store `best`, key `<profileId>:<trackId>`, value the encoded `ArrayBuffer`. Plain IndexedDB, no library. When IndexedDB is missing or fails, an in-memory map is used and nothing throws. `App.deleteProfile` calls `deleteProfile`. Tests with the dev dependency `fake-indexeddb` (dev only; it never reaches the bundle): put → get, the better ghost replaces the old one, a profile's ghosts are deleted, the fallback.
3. **`game/modes/TimeTrial.ts`** (new, pure), unit tests first:

   ```ts
   export const MEDAL_FACTORS = { gold: 1.02, silver: 1.06, bronze: 1.12 } as const;
   export function medalTimes(devTime: number): Record<Medal, number>;
   export function medalFor(total: number, devTime: number): Medal | null;
   /** Credits for the medals reached now and not held before. */
   export function medalPayout(previous: Medal | null, reached: Medal | null): number;
   export function bookTrial(rec: Readonly<TrackRecord>, total: number, devTime: number): { record: TrackRecord; pay: number; best: boolean; reached: Medal | null };
   ```

4. **Dev ghosts and times:**
   - `npm run ghosts:bake` runs `BAKE_GHOSTS=1 vitest run src/sim/ghostBake.sim.test.ts`. For each track in `TRACK_DEFS` it runs the solo dev race (COMET, `RIVAL_FITS.legend`, variant A, tier `legend`, personality `steady`, seed 12345, normal hazards; the harness in `sim/partsBalance.sim.test.ts` is the model: move it to `sim/soloRace.ts`), records the ghost, and writes `public/game/ghosts/<trackId>.bin` and the generated file `src/content/devTimes.ts` (`export const DEV_TIMES: Readonly<Record<string, number>>`). Commit both.
   - Without `BAKE_GHOSTS` the same file is a guard: for each track, a fresh solo dev run is within 0.5% of `DEV_TIMES[trackId]`, and the committed `.bin` decodes with the same `totalTime`. A failure means "the track or the physics changed: run `npm run ghosts:bake`".
   - The times in the table at the top of §M8 are what the bake should give today.
   - `scripts/check-size.mjs` already counts `public/game`.
5. **The Time Trial race** (`App`, `RaceSession`):
   - `RaceSetup` gains `trial?: { ghosts: { kind: 'best' | 'dev'; data: GhostData }[] }`. In a trial the field is the player alone (`buildRaceField` with `rivals: 0`, a new option), `items` is undefined, and the grid slot is pole.
   - `RaceSession` owns a `GhostRecorder` in a trial, samples the player in `fixed`, and on the player's finish hands the `GhostData` to `App`. It gives the ghost poses for the frame to the graphics through `FrameContext.ghosts` (a reused array of `{ kind, position, quaternion, visible }`).
   - `App.startTrial(worldId)`: loads the two ghosts (the best from `GhostStore`, the dev ghost by `fetch` of `ghosts/<trackId>.bin`, cached), honours `settings.ghosts`, builds the race. A missing ghost is simply not shown.
   - On `race:results` in a trial: `bookTrial`, pay the medals, save the ghost when `best`, and show the results screen with `mode: 'trial'` (the tally lines are the medals paid; the standings table is replaced by lap times, the total, the three medal times and the gap to the best).
   - RESTART is offered on the pause panel and on the results (RACE AGAIN). The grid intro card is skipped in a trial.
6. **`graphics/GhostShips.ts`** (new): for each ghost, one mesh: the chassis' merged hull geometry (the path rivals use on Low: one geometry per ship) with a single `MeshBasicMaterial` (`transparent`, `opacity 0.35`, `depthWrite: false`, fog on). Colour: the best ghost cyan `#19f0ff`, the dev ghost gold `#ffc23a`; in colour-blind mode blue and orange, and the dev ghost also carries a small "DEV" tag sprite drawn in the HUD layer (DOM, no draw call). Opacity falls to 0 between 12 m and 4 m from the camera. No parts, no trail, no shadow, no bloom contribution beyond the material's own. **One draw call per ghost**; none when a ghost is off or past its end.
7. **HUD in a trial** (`game/HUD.ts`): no position, no items, no rival list on the minimap (ghosts show as hollow markers). The lap box adds TARGET: the next medal's total time and its icon. At each lap line a split shows the gap to the best ghost (`−0.42` green or blue, `+0.42` red or orange, with ▲ / ▼ so colour is not the only cue) for 3 s.
8. **The Time Trial screen** (`ui/screens/TimeTrial.tsx`; route `{ name: 'trial' }`; the menu's TIME TRIAL entry and the world card's TIME TRIAL button open it): one row per visible world: name, mini map, your best time, your medal, the three medal times. A locked world's row shows the padlock line. Two toggles: MY BEST GHOST, DEV GHOST. Remove the placeholder from `MENU_PLACEHOLDERS`. The world map's medal dot reads `records[trackId].medal`.
9. **Tests:**
   - `sim/medals.sim.test.ts` (new), using `sim/soloRace.ts` on all 8 tracks: a stock run is ≤ dev × 1.07 (bronze has 5% in hand); a stock run is > dev × 1.02 (gold is not free); a Prototype-kit run is ≤ dev × 1.01 (gold has 1% in hand); a Mk II-kit run is ≤ dev × 1.06 (silver is reachable). If a track fails, tune that track or the parts with the owner; do not move the factors per track.
   - e2e (`e2e/timetrial.spec.ts`, `?features=modes`): open TIME TRIAL, start Neon Bay on autopilot, finish, see a time and a medal state; start again and see `window.__machzero.ghosts()` report two ghosts with the best one present; reload and the best time is still there.

**Done when:**
- [x] A Time Trial run records a ghost; the next run shows it and the dev ghost; each toggle hides its ghost (`e2e/timetrial.spec.ts`; `RaceSession.test.ts`).
- [x] A better time replaces the ghost; a worse one does not (`GhostStore.test.ts`; `bookTrial` in `TimeTrial.test.ts`).
- [x] Medals are paid once each, and the results screen shows which were paid (the tally has one line per medal paid; `TimeTrial.test.ts`, the e2e).
- [x] The 8 dev ghosts and `devTimes.ts` are committed, and the guard test passes (`sim/ghostBake.sim.test.ts`).
- [x] The medal sims pass on all 8 tracks (`sim/medals.sim.test.ts`).
- [x] A ghost adds one draw call: at most one each, none off screen (the perf table in the PR body; `GhostShips.test.ts`).
- [x] Deleting a profile deletes its ghosts (`GhostStore.test.ts`; `App.deleteProfile`). An exported save imports on a clean browser with times and medals and no ghosts, without an error (`SaveStore.test.ts`).

**Device gate (`VITE_FEATURES=modes,expansion`), iPhone and iPad:** a Time Trial on Neon Bay and on Abyss Line with both ghosts on and the performance panel on: 60 fps, p95 no more than 1 ms above an 8-ship race on the build before. Close the app, reopen it, and the best ghost is still there.


**As built (branch `v2/m8b-time-trial`)** (read before M8c):
- **Files:**
  - `game/ghost/`: `ghostCodec.ts`, `GhostRecorder.ts`, `GhostPlayer.ts`, `GhostCapture.ts` (records one ship's run from the race bus; the Time Trial race and the bake both use it), `devGhosts.ts` (fetch and cache).
  - `save/GhostStore.ts`; `game/modes/TimeTrial.ts` (adds `nextMedal`, `medalTally`, `MEDAL_NAMES`); `graphics/GhostShips.ts`; `ui/screens/TimeTrial.tsx`.
  - Sims: `sim/soloRace.ts` (the harness, with `kit()` and `devLoadout()`), `sim/ghostBake.sim.test.ts`, `sim/medals.sim.test.ts`.
  - Content: `content/devTimes.ts`, `public/game/ghosts/*.bin`.
- **Plumbing:**
  - `buildRaceField` takes `rivals`.
  - `RaceManager` gains `time`: seconds since GO, still running after the player finishes, so the ghosts carry on.
  - `RaceSetup.trial = { ghosts, hud }`; `FrameContext.ghosts` (`GhostFrame`); `GraphicsSystem.setGhosts`, `ghostTag` and `setColorBlind`.
  - `HUD` takes `trial` (`TrialHud`); `Minimap.update` takes the ghosts.
  - `App`: `startTrial`, `openTimeTrial`; route `trial`. `MENU_PLACEHOLDERS` is empty.
- **Decisions made while building (none re-opens a design decision):**
  - **A ghost stores the rotation the ship is drawn with** (the body rotation with its visual bank), so a ghost leans into turns as the ship did.
  - **`GhostStore.put` keeps a ghost only when it is faster than the one held**, so the store itself guarantees "a worse run does not replace the ghost". The next trial waits for the last write, so RACE AGAIN always races the ghost just set.
  - **The best ghost is read even when MY BEST GHOST is off**: the splits are measured against it. The toggles are read when a trial starts.
  - **Trial hazards:** the Rookie rules with No-KO on, else normal, whatever the profile's tier (the design's parenthetical). The tier only sets the autopilot's skill.
  - **A trial pays only medals.** It does not count as a race in `stats`, pays no race credits and books nothing on the World Tour. Its laps still set the track's best lap record.
  - **TARGET** is the next medal above the one held; with gold held it shows the best total. The split is `▲ −0.42` (ahead) or `▼ +0.42` (behind), beside the lap box (the toasts use the space under it; in a trial they sit a row lower, under the taller lap box).
  - **The ghosts show during the countdown at their start pose** and play by race time. Ghost opacity fades by distance to the camera (12 m to 4 m); `MeshBasicMaterial`, fog on, `depthWrite` off, `renderOrder` 2.
  - **Ghost geometry:** the chassis' LOD1 hull with stock parts, merged into one position-only geometry, scaled by its class. Without ship assets it is a wedge.
  - **The DEV tag** is projected by `GhostShips` and drawn by the HUD (DOM): no draw call.
  - **Navigation:**
    - Pause → MENU in a trial, and the results' Ⓑ, go back to the Time Trial screen.
    - Trial results show the laps, the total, the gap to the best and the three medal times. The buttons are RACE AGAIN, TIME TRIAL and GARAGE.
    - The world card gains a TIME TRIAL button, and the map's planets show the medal held.
- **Existing tests changed:** `partsBalance.sim.test.ts` now uses `sim/soloRace.ts`; its assertions are unchanged. No assertion was loosened.
- **Measured:**
  - **Dev times:** 77.38 s (Cryo Station) to 109.06 s (Orbital Ring), the table at the top of §M8 to the hundredth.
  - **Ghost files:** 20–28 KB each, 212 KB for all 8.
  - **Medal sims:** stock ×1.032–1.060, Mk II ×1.027–1.051, Prototype ×0.993–1.007.
  - **Draw calls** (SwiftShader, Neon Bay, 9 s in):

    | Quality | 8-ship race | Trial with ghosts off | Trial with two ghosts |
    |---|---|---|---|
    | Low | 128 | 77 | 78 |
    | High | 173 | 96 | 97 |

    In both samples one ghost was off screen and culled.
  - **App JS:** 369.3 KB gzip (+7.0 KB).
- **Owner:** the device gate below.


---

### M8c — The championship season and the tutorial — ✅ BUILT (PR #48, `v2/m8c-season-tutorial`, base `main`; waiting on the owner's device check)

**Design decisions (championship):**
- **A season is every available cup, in `CUPS` order, at one tier.** With two cups that is 10 races.
- **It opens when the profile holds a trophy of every available cup, at any tier, and at least two cups are available.** With only the Neon Cup visible there is no championship entry.
- It sits on the GRAND PRIX screen as a third card, **CHAMPIONSHIP**.
- **Inside a season each cup plays exactly as a cup does** (points, grid order, retire rule, no restarts, the cup trophy and the cup bonus). After a cup's final standings comes the season table, then the next cup.
- **Scoring** is `Championship.ts` as built: the sum of cup points; ties break on cups won, then the best cup rank, then ship id.
- **Reward:** the player who ends the season in 1st gets the **Champion trophy** for that tier and **5,000 × the tier multiplier** credits, once per tier. A later win at a tier already held pays nothing more.
- **One thing at a time:** while a season runs, the menu shows CONTINUE SEASON, and a single cup cannot be started. A season can be abandoned (QUIT SEASON, with a confirm); nothing already paid is taken back.

**Design decisions (tutorial):**
- It runs **once per profile, on the first World Tour race, for a profile created with the Rookie preset.** A Classic profile gets a one-line note on its first race: "Tutorial: Settings → Race".
- **Prompts appear over the real race**; the race is never paused. Each prompt clears when the player does the action. There is a SKIP button, and the pause panel has SKIP TUTORIAL.
- The steps: **steer, boost, air-brake, pit, item.** Prompts show the last-used device's control (key, pad button or touch zone), with an icon as well as text.
- **So that the item step has an item, a profile's first tutorial race starts with one free Shield** if the profile holds no item.
- It can be replayed: Settings → Race → REPLAY TUTORIAL (it runs on the next World Tour race).

**Build steps (tests first):**
1. **Season state** (`game/modes/Championship.ts`, additions; unit tests first):

   ```ts
   export const CHAMPION_BONUS = 5000;
   export function seasonUnlocked(trophies: Readonly<Trophies>, cups?: readonly CupDef[]): boolean;
   export function newSeason(tier: AITier): SeasonState;
   export function seasonCup(season: Readonly<SeasonState>, cups?: readonly CupDef[]): CupDef | null; // the cup to play now
   export function bookSeasonCup(season: Readonly<SeasonState>, finished: CupState): SeasonState;
   export function championBonus(tier: AITier, held: readonly AITier[]): number; // 0 when the tier is held
   ```

   Tests: unlock needs every available cup and at least two; cups come in `CUPS` order; a cup at another tier is refused; the bonus is paid once per tier; the existing standings and tiebreak tests stay.
2. **App flow:** `App.startSeason(tier)` sets `profile.season` and starts the first cup through the existing cup code (`profile.cup = newCup(cupId, tier)`). When a cup finishes while `profile.season` is set: book the cup as today, then `bookSeasonCup`; if the season is finished, compute `seasonChampion`; if it is the player, add the Champion trophy and the bonus, emit `results:champion`; clear `season`. `App.quitSeason()` clears `season` and `cup`. `sanitizeProfile` drops a `season` whose current cup is missing or at another tier.
3. **Screens:** `GrandPrix.tsx` gains the CHAMPIONSHIP card (locked with "Win every cup to unlock", or the tier picker and START; or CONTINUE SEASON). `CupStandings.tsx` shows "SEASON · CUP n OF m" when a season runs, and after a cup's final standings a **season table** view (rank, portrait, name, points, cups won) with NEXT CUP or, at the end, the champion card. `MainMenu.tsx` reads CONTINUE SEASON. The pilot card shows Champion trophies (a crown per tier, with the tier's initial).
4. **`sim/season.sim.test.ts`** (new): a whole season at Pilot from the shared cup sim (`sim/cupSim.ts`): 10 races, a reload in the middle of the second cup, the season table equals `seasonStandings` of the two cups, and the champion is paid once. If the file cannot stay under 60 s, drive the second cup from recorded standings of `stormCup.sim.test.ts` rather than racing it again.
5. **`game/Tutorial.ts`** (new, pure state machine; unit tests first):

   ```ts
   export type TutorialStep = 'steer' | 'boost' | 'airbrake' | 'pit' | 'item';
   export interface TutorialView { step: TutorialStep | null; done: boolean }
   export class Tutorial {
     constructor(track: TrackData, opts: { hasItem: boolean });
     /** Call every fixed step with the player's state and raw input. */
     update(dt: number, ship: ShipState, input: ControlInput, race: { state: string; lap: number }): TutorialView;
     skip(): void;
   }
   ```

   | Step | Shown when | Cleared when | Gives up after |
   |---|---|---|---|
   | steer | the lights go out | \|steer\| > 0.3 for 1 s in total | 12 s |
   | boost | the boost is unlocked and the road ahead is straight for 2 s | `ship.boosting` | 2 showings of 8 s |
   | airbrake | 1.5 s before a bend the track marks as sharp (use the AI's curvature look-ahead) | an air-brake input > 0.5 for 0.3 s | 2 showings of 6 s |
   | pit | energy < 70%, or lap 2 starts, and the pit strip is within 300 m | the ship is on the pit strip | 2 showings of 8 s |
   | item | 3 s after the steps before it are done, on a straight, when `hasItem` | the item is used | 10 s |

   One prompt at a time, in this order; a step that gives up is marked done. The tutorial is done when every step is done or the race ends. Tests drive each row with a scripted ship.
6. **Wiring:** `RaceSession` owns a `Tutorial` when `RaceSetup.tutorial` is set (`App` sets it for a Tour race of a profile with `tutorialDone === false` that was created with the Rookie preset, or after REPLAY TUTORIAL). The HUD draws the prompt (`.mz-tutorial`: an icon, a short line, the control in the device's form, and SKIP), above the bottom strip and clear of the touch controls. On done or skip `App` sets `tutorialDone = true`. `Profile` needs to know its preset for the Classic note: use `assists` at creation (all four on = Rookie); no new field. The free Shield is added to `profile.items` when the tutorial race is built and the bag is empty.
7. **Tests:** e2e (`e2e/tutorial.spec.ts`, `?features=modes`): a new Rookie profile's first Tour race shows the steer prompt; SKIP removes it and a reload does not show it again; REPLAY TUTORIAL brings it back; a Classic profile sees the note and no prompt. `e2e/grandprix.spec.ts`: the CHAMPIONSHIP card is locked for a new profile and open for a fixture with both cup trophies.

**Done when:**
- [x] A season runs both cups in order with the season table between them, survives a reload at any point, and pays the Champion trophy and bonus once. Covered by `sim/season.sim.test.ts` (reload mid cup 2), `cupBooking.test.ts`, and the championship e2e in `e2e/grandprix.spec.ts` (between cups and the end).
- [x] With one cup visible there is no CHAMPIONSHIP card (the e2e, with `modes` and no `expansion`).
- [x] A new Rookie profile gets the five prompts in a real race, each clearing on the action; SKIP and REPLAY work. Covered by `Tutorial.test.ts` (each row of the table), `RaceSession.test.ts`, and `e2e/tutorial.spec.ts`.
- [x] Prompts show the right control for keyboard, pad and touch, and never cover the power, speed or a touch control. The labels come from the live bindings. `touch.spec.ts` checks the prompt's box against every touch button, the strip, the power and the speed. The prompt does cover the back of the ship on a phone; see "As built".
- [x] `modes` off: nothing changes on the live site. Every M8c entry point checks `modes`, and the existing Grand Prix and Storm Cup e2e (`modes` off) pass unchanged.

**Device check:** on the iPad by touch and on the iPhone by pad (`VITE_FEATURES=modes,expansion`): a new Rookie profile's first race with the tutorial. If a child or a first-time player is at hand, let them play it without help and note where they stop. Then start a season from a fixture profile and play one race.


**As built (branch `v2/m8c-season-tutorial`)** (read before M8d):
- **Files:**
  - `game/modes/Championship.ts` (additions: `CHAMPION_BONUS`, `seasonUnlocked`, `newSeason`, `seasonCup`, `bookSeasonCup`, `championBonus`).
  - `game/modes/cupBooking.ts` (new): `bookCupRaceOn`, booking a cup race on a profile: the cup award; in a season the next cup, or the champion. App and the season sim share it.
  - `game/Tutorial.ts` (new), `core/controlNames.ts` (`keyName` and `PAD_BUTTON_NAMES`, moved so the HUD can use them), `sim/season.sim.test.ts`, `e2e/tutorial.spec.ts`.
- **Plumbing:**
  - `App`: `startSeason`, `nextSeasonCup`, `quitSeason`, `seasonCups`, `seasonOpen`, `seasonBreak`, `lastSeason`, `replayTutorial`. `bookCupRace` now returns `{ cup, champion }`.
  - `raceTally` adds CHAMPION BONUS.
  - `RaceSetup.tutorial = { hasItem, hud, onDone }`; `HudActions.onSkipTutorial`; `HUD.setTutorial`.
  - The debug hook gains `tutorial()`.
- **Decisions made while building (none re-opens a design decision):**
  - **While a season runs, `profile.cup` always holds its current cup.** When a season cup ends, the next cup's race 1 is queued at once, so a reload at any point resumes the season. The sanitizer drops a season whose cup is missing, at another tier, or already played (this updated two M8a v9 fixtures, which now carry the season's cup).
  - **Between cups:** the finished cup's final standings, then SEASON TABLE, then NEXT CUP (the next cup's standings before its race 1). At the end, SEASON TABLE leads to the champion card, or the winner's name when a rival won.
  - **While a cup or a season runs, the menu shows CONTINUE CUP or CONTINUE SEASON in place of GRAND PRIX**, as a cup always did. QUIT SEASON replaces QUIT CUP inside a season.
  - **The CHAMPIONSHIP card is a third tab** on the Grand Prix screen, shown with `modes` when two or more cups are visible. It holds the profile's tier picker (the season runs at the profile's CPU difficulty) and START, or CONTINUE SEASON and QUIT SEASON. A single cup in progress blocks it ("FINISH OR QUIT THE … FIRST").
  - **Champion trophies are crowns** (one per tier with its initial, lit when held), on the card, the champion card and the pilot card.
  - **Which profile gets the tutorial:** all four assists on stands for the Rookie preset (no new field). REPLAY TUTORIAL sets `tutorialDone = false` plus an in-memory flag, so a Classic profile replays it too. A reload before that race drops the flag, and a Classic profile then gets the one-line note again.
  - **Tutorial thresholds, measured on the 8 tracks:**
    - **Sharp bend:** |κ| ≥ 0.006 1/m. Every track has 4–12 such bends; the largest |κ| anywhere is 0.019.
    - **Straight:** |κ| < 0.003 1/m over the next 2 s (at least 80 m).
    - **Pit:** the pit strip is 30–250 m past the line on every track, so "lap 2 starts" is the approach to the line at the end of lap 1.
  - **The tutorial's steps clear on the action even before their prompt shows** (an early boost clears BOOST). A showing that runs out is followed by a 3 s gap.
  - **The prompt** sits bottom centre between the power and speed panels. On touch it sits above the strip, no wider than 280 points, clear of every touch button. On a phone that covers the back of the ship; it is left there for the owner's look check.
  - **The prompt's control comes from the live bindings:**
    - keyboard: the first bound key;
    - pad: the first bound button;
    - touch: SLIDE LEFT THUMB, or TILT, and for the air-brake either SLIDER TO THE EDGE or ◂AIR / AIR▸, by the air-brake style.
- **Existing tests changed:** `SaveStore.test.ts` (two v9 season fixtures now carry their current cup, plus assertions for the new drop rule). No assertion was loosened.
- **CI:** the browser smoke job's time limit is now 30 min (was 20). M8c's first run was cancelled at 20 with every finished spec passing: the M8 specs had grown the suite past it. No test changed.
- **Measured:** the season sim (10 real races at Pilot, a reload in cup 2) takes 31 s locally; in it a rival (REX THUNDER) won the season, so the sim checks the no-bonus path, and `cupBooking.test.ts` checks the player's win and the once-per-tier rule.
- **Owner:** the device check below, and the look of the championship card, the season table, the crowns and the tutorial prompt (shots in `docs/v2/shots/m8c/`).


---

### M8d — Balance pass, flags on, the "MachZero 2.0" release — ✅ BUILT (PR #49, `v2/m8d-release`; #49 was merged into the already-merged M8c branch, so PR #50 carries it to `main`; waiting on the owner's QA checklist and the merge of #50)

**Design decisions:**
- **Prices and payouts stay as they are.** The measurements at the top of §M8 already meet the targets:
  - a first Mk II part (600) after 1 Rookie race (the stand-in earns 750–1,000);
  - a full Mk III kit (7,500) after about 10 Pilot races (800–860 a race on stock);
  - a full Prototype kit (16,000) after about 25 more Ace races (710 a race on a Mk III kit, 970 on Prototype; cups, first clears and medals shorten it). *(Corrected in M8d: the design said Mk II and Mk III; see the correction under §M8's table.)*
- **SPEC §4.4 holds:** stock wins on Rookie and is mid-pack on Pilot; on Ace and Legend a stock ship finishes near the back, so upgrades matter there.
- **Flags:** `modes` turns on. Then the flags `profiles`, `garage`, `worlds`, `tiers`, `touch` and `modes` are **removed** with their dead branches. `music` (M6) and `expansion` (the world looks) stay.
- **A world without an approved look stays hidden.** 2.0 ships with the worlds visible on that day.

**Build steps:**
1. **`sim/economy.sim.test.ts`** (new; the numbers are bands around today's measurements, so a later change to payouts, pace or parts that breaks the economy fails here):
   - Rookie preset, stock, Neon Bay: the first race pays ≥ 600.
   - Pilot, stock, the mean over the visible-in-`expansion` 8 tracks: 650–1,000 credits a race.
   - Ace, Mk II kit: 550–900. Ace, Mk III kit: 750–1,150. *(As built: these bands sit on the Mk III and Prototype kits, the kits they were measured on; see "As built".)*
   - Ace, stock: ≤ 450. Legend, stock: ≤ 400.
   - It uses `runWorldRace` with a new option `player.loadout` (replacing the fixed `defaultLoadout()`); 5 cases × 8 races is about 90 s of sim, so split it into two files.
2. **The §9 matrix on 8 tracks × 4 tiers:** every per-world sim file already runs `describeTierMatrix`. Confirm all 8 are green with M7's assists in play, and record the table (finishing positions of the two balance stand-ins per track) in the PR body. If a target fails, tune `content/tiers.ts` or the track, never the assertion.
3. **The other guards, all green:** `sim/medals.sim.test.ts` (M8b), `sim/worldTour.sim.test.ts` (M8a), `sim/season.sim.test.ts` (M8c), `sim/touchScheme.sim.test.ts` (M7b), `sim/partsBalance.sim.test.ts` (X3).
4. **Play pass (the builder, in the browser, then the owner on the devices):** every visible world on the Rookie preset with touch emulation and on Legend with no assists. Write what was changed, if anything, in the as-built notes.
5. **Flags:** set `FEATURE_DEFAULTS.modes = true` in one commit (so it can be reverted alone). In the next commit reduce `FEATURE_NAMES` to `['music', 'expansion']` and delete: every `features.profiles` / `garage` / `worlds` / `modes` / `touch` branch (`App.ts`, `MainMenu.tsx`, `routes.ts`, `TouchControls`), `MENU_PLACEHOLDERS`, the `soon` route and its screen, `ui/screens/WorldSelect.tsx`, and the v1 title screen inside the HUD if only the no-profile flow used it (`?autopilot=1` and `?seed=N` must still start a race directly: the smoke test depends on it). `?features=all` keeps working for the two flags left; unknown names are ignored as today. Update `__features.test.ts` and every e2e URL that names a removed flag.
6. **Docs:** README (what the game is now, the modes, the controls for keyboard, pad and touch); `docs/TDD.md` gains a v2 architecture section (the app shell, saves and migrations, modes, ghosts, input devices); mark M7 and M8 done in this file; update `NEXT_SESSION.md`; `npm run codebase`.
7. **The release PR**, titled **"MachZero 2.0"**: a feature summary, a screenshot of each visible world, the map, the results screen, a Time Trial with ghosts, the touch layout on iPhone and iPad sizes; the sim tables; the sizes from `npm run size`; and the QA checklist below.

**Done when (SPEC §9 and §12):**
- [x] Every visible world is playable in World Tour, Grand Prix and Time Trial with keyboard, pad and touch. The e2e drive each mode by keyboard, pad and touch on Neon Bay (and the Storm Cup's five worlds by pad); the scripted play pass raced all five visible worlds by touch on the Rookie preset and with no assists on Legend, with no console error. The owner's QA checklist is the check on the devices.
- [x] All sims are green: the 8 × 4 matrix, the balance targets, economy, medals, World Tour, season, touch scheme.
- [x] `FEATURE_NAMES` is `music` and `expansion` only, and no dead flag branch remains (`grep -rn "features\.\(profiles\|garage\|worlds\|tiers\|touch\|modes\)" src` finds nothing).
- [x] Saves from v1 to v8 load as v9 with nothing lost (the migration tests), and a save the live site wrote with `modes` off keeps its worlds, cups and garage under the World Tour (`game/modes/__tests__/release.test.ts`).
- [x] Sizes: app JS ≤ 600 KB gzip, Rapier ≤ 1.7 MB gzip, `public/game` ≤ 15 MB. No console errors in the smoke test.

**Device gate (the owner; the full QA checklist), iPhone 18 Pro Max and iPad Air:**
1. A new Rookie profile by touch: tutorial, clear Neon Bay, the unlock, buy a Mk II part, clear world 2.
2. A Classic profile by pad: a Pilot race, the Neon Cup's first race, close and reopen, CONTINUE CUP.
3. Time Trial with both ghosts: 60 fps, p95 no more than 1 ms above the M8c build.
4. An old save from the live site (export it before updating) imports with its worlds open and its trophies kept.
5. Reduced motion, colour-blind mode and EXTRA LARGE once each on the map, the results and a Time Trial.
6. An 8-ship race on each visible world at the device's own preset: 60 fps.

**What needs the owner in M8:** the look of the map and the results screen (M8a), the device gates above, and the merge of the release PR. Everything else is built without questions.

**As built (branch `v2/m8d-release`)**:
- **The economy table in §M8 was one part tier too low.** Its "Mk II kit" column was measured with `PartTier` 2 (Mk III) and its "Mk III kit" column with `PartTier` 3 (Prototype). The design commit and today's code give the same numbers:

  | Ace | Stock | Mk II kit | Mk III kit | Prototype kit |
  |---|---|---|---|---|
  | credits a race (mean of 8 tracks) | 286 | 359 | 706 | 970 |

  So step 1's bands guard the kits they were measured on: **Ace on a Mk III kit 550–900, on a Prototype kit 750–1,150**. A guard was added for a true Mk II kit (250–600, measured 359): on Ace it is not yet enough against rivals on Mk III engines and boosters. Prices and payouts are unchanged; the design's progression holds with the right labels (Mk III kit after about 10 Pilot races, then Ace on Mk III at 706 a race toward the 16,000 Prototype kit).
- **Economy sims:** `sim/economy.cases.ts` with three files (`economy.a`: the Rookie first race, Pilot and Legend stock; `economy.b`: Ace stock and Mk II; `economy.c`: Ace Mk III and Prototype), so each stays under a minute (about 40 s for the three, in parallel). The stand-in is an autopilot at the tier's skill and full thrust (pace 1, as the balance tests), from its usual grid slot. `runWorldRace` takes `player.loadout`.
- **Measured (this branch):**
  - Rookie first race on Neon Bay: P1, 1,000.
  - Pilot stock: mean 800 (P2–P4).
  - Legend stock: 271 (P7–P8).
  - Ace stock: 286. Mk II: 359. Mk III: 706. Prototype: 970.
- **The tier matrix (8 tracks × 4 tiers) and every guard are green with no change to a tier or a track.** The balance stand-ins: Rookie-assisted from P8 finished P1 on six tracks and P2 on Cryo Station and Cinder Forge; Pilot unassisted finished P2–P4, within 1.5% of the median everywhere.
- **Flags:** `modes` turned on in its own commit; the next commit removed the six flags. Deleted: `ui/screens/WorldSelect.tsx` (its `TierPicker` moved to `ui/screens/TierPicker.tsx`), the `worlds` and `soon` routes, `ComingSoon`, `MENU_PLACEHOLDERS`, `App.openSoon`, the modes-off grant path in `App.bindStats`, `cupUnlocked`'s `modes` argument, the CSS of the world-select cards. The touch rig and tilt are always built. The menu with no profile (not reachable from the normal flow) still offers RACE.
- **The HUD's v1 title screen stays:** `?autopilot=1` (the smoke test) still starts its race from it. `?seed=N` goes straight into a race as before.
- **Found and fixed:** a Classic profile's "Tutorial: Settings → Race" note was shown when the world was picked, so on a slow build it could run out over the loading screen. It now shows once the race is on screen (the tutorial e2e caught it under load).
- **e2e:** every URL that named a removed flag is updated. The specs that raced from RACE now go WORLD TOUR → Neon Bay → RACE; the world-select pad test is now the map's (`controller.spec.ts`); the Grand Prix specs and the touch cup test open their cups with a World Tour fixture and leave the results screen with STANDINGS. No assertion was loosened. Added `game/modes/__tests__/release.test.ts` (a live-site save under the World Tour).
- **Play pass (scripted in the browser):** a new Rookie profile on an iPhone-sized touch screen raced the five visible worlds from the map on the player's AI: the tutorial ran on the first race only, each race was P1 with its first clear (2,000 credits) and opened the next world. A Classic profile on Legend with every assist off finished P8 on all five (260 credits each), as SPEC §4.4 wants for a stock ship there. No console error. Nothing was tuned. The hands-on pass is the owner's QA checklist.
- **Sizes:** app JS 373.5 KB gzip (M8c: 374.4), Rapier 1,605.7 KB, `public/game` 1.6 MB.
- **Docs:** README (2.0, the modes, controls for keyboard, pad and touch), `docs/TDD.md` §8 (the 2.0 architecture), M7 and M8 marked done, NEXT_SESSION.
- **Shots:** `docs/v2/shots/m8d/`.

---

## G — The Garage redesign: Hangar Bay (designed 2026-12-07) — ✅ MERGED (G1–G3, #59–#62; `hangar` on and removed with the old garage in G3 step 5); the owner's device gates (`OWNER_CHECKS.md`) close it

SPEC §13 says what and why. This section is the how. The owner picked prototype A, "Hangar Bay" (`docs/v2/garage-a/HangarBay.dc.html`; the handoff is `docs/v2/GARAGE_A_HANDOFF.md`). **Design decisions (one round of questions with the owner, 2026-12-07; settled, don't re-open)** are listed below. The milestone is **presentation only**. The parts, prices, stats, economy, save and 3D models do not change: any sim, economy or save test diff is a bug.

**Three PRs, in build order, each stacked on the one before (G1 on `main`):**

| # | PR | Branch | Save | Flag | Needs from the owner |
|---|---|---|---|---|---|
| G1 | The Hangar Bay screen: the hero ship with its callouts and slot poses, the performance panel, the upgrade path, preview-then-fit, the bottom tabs, the ship switcher, the variant highlight, the compact layout, pad and touch; the garage perf readout | `v2/g1-hangar-layout` | — | behind `hangar` | **The look of the layout** on the iPhone and the iPad; garage use by pad only and by touch only; **the old garage's baseline reading** (below) and the new one |
| G2 | The extras in the garage: hangar staging, the engine and boost run-up, the fit moment | `v2/g2-hangar-extras` | — | behind `hangar` | The look of the extras; the garage fps gate with them on |
| G3 | The accent lines on the chassis (garage and races, every ship); then `hangar` on, then the flag and the old garage removed | `v2/g3-hangar-accents` | — | `hangar` → on; removed | The look of the accent lines in races; the race fps gate; the merge |

**Release order:** G1 → G2 → G3. Nothing in G2 or G3 waits on G1's look approval to be *built*. **`hangar` turns on only after all three looks and both fps gates are approved** (G3's last two commits). The X4–X6 world looks are independent of G.

**Facts checked on 2026-12-07 (`main` at `6f0c2e2`, plus the handoff commit `b930745`):**
- **The garage today** (`src/ui/screens/Garage.tsx`, 509 lines):
  - The header has ‹ MENU (‹ CUP from a cup), the profile name over GARAGE, and the credits.
  - Two columns. Left: the stage `div.mzu-stage[data-preview]`, transparent, which `GraphicsSystem` draws the turntable behind, and `StatBars` below it. Right: the tabs SHIP · ENGINE · BOOSTER · STABILIZER · HULL · (AERO with `expansion`) · PAINT · ITEMS, then the tab body.
  - `offersFor` lists Stock, then each tier, with A and B side by side when `expansion` is on and the slot has variants. `effectText` turns a part into kid-readable words.
  - **Hover and focus preview a part** (`previewProps`: mouseenter/focus set it, mouseleave/blur clear it).
  - A click fits an owned part at once, toasts "Win races to earn N more credits." when credits are short, and otherwise opens `ConfirmBuy` (an `alertdialog` whose BUY & FIT has `data-autofocus`).
  - While the dialog is open the header and main are `inert`, and ‹ MENU loses `data-back`, so Ⓑ or Escape closes the dialog first.
  - Pointer drag orbits the ship, the wheel zooms and two fingers pinch (`garageModel.pinchZoom`).
- **The stat bars** (`ui/garageModel.ts`) are five metrics: SPEED (topSpeed), ACCEL (thrustAccel), BOOST (boostTopSpeed × boostTime / boostCost), HANDLING (steerRate × lateralGrip) and ARMOR (energyMax / damageTakenScale).
  - Each is normalised over every class × tier × variant loadout (3 × 4⁵ × 2⁴ = 49,152, resolved once) to FLOOR 0.12..1.
  - The prototype's sixth bar, ENERGY, is already inside ARMOR.
- **The turntable** (`graphics/ShipPreview.ts`):
  - **The scene:** its own scene with the environment texture (intensity 0.9); a hemisphere light; a key light with a 1024² shadow; a magenta rim light. The plinth is a glowing ring (`RingGeometry` 2.7–2.9, additive-looking `MeshBasicMaterial`, opacity 0.8) and a disc (`MeshStandardMaterial` metalness 0.3, roughness 0.5, `receiveShadow`).
  - **The camera:** fov 28 at (0, 3.6, 11.5) looking at (0, −0.35, 0), so at yaw 0 it sees the ship's **rear** (ships face −Z).
  - **The motion:** start yaw 0.6; auto-spin 0.55 rad/s; `HOLD` 1.6 s after an orbit input; pitch clamped −0.18..0.55; zoom clamped −0.45..0.4 (log); `SETTLE` 2.5/s back to pitch and zoom 0.
  - **The model:** `setLoadout` rebuilds it when chassis, parts or variants change (a livery change only recolours). A replaced model is disposed after the new one has rendered, so shader programs are never released and recompiled.
  - **`render()` allocates every frame:** `baseCam.clone()`, a new `Vector3(1, 0, 0)`, a new `Color` and a new `Vector2`. G1 removes these (the no-per-frame-allocation rule).
- **The ship's run-up state:** `ShipPreview`'s `displayShip` has status `'grid'`, so `ShipModel.updateVisuals` treats it as not `live`: throttle reads 0, the flame idles and the nozzle flare is off (`uFlare = 0` when not live). The flame follows `lastControls.throttle` and `boosting` (engine level 0.42 idle → 1 full → 2.3 boosting; `flareKick` on a boost start).
- **`GraphicsSystem`:**
  - With a preview element set, `render()` clears the canvas and draws **only** the turntable, in a scissored viewport at the element's `getBoundingClientRect()` (read every frame).
  - `showPreview(el, loadout)`, `nudgePreview`, `orbitPreview`.
  - App wraps these as `showShipPreview`, `nudgeShipPreview` and `orbitShipPreview`. In the garage route, App's loop reads `input.orbitInput()` (right stick and LB/RB) every frame.
- **`ShipAssembly.assembleShip`:**
  - Clones the chassis LOD and clones each slot's part onto its socket (`PART_SOCKET`). Booster parts are mirrored on `socket_booster_L`.
  - Parts get a decal-free primary (`partPrimary`). **The glow material `mats.glow` is one `MeshBasicMaterial` shared by the chassis and every part**; `ShipModel` drives its brightness.
  - `AssembledShip` does not say which object is which slot's part.
  - Rivals merge into one mesh per role, and their part vertices get the body coordinate **`NO_DECAL_BODY` = (0, 0.5, 0.51)**, which no decal covers.
  - The decal is a hook in `livery_primary`'s shader (`withVertexAO(primary, 'mz-livery-decal', …)`), reading the body coordinates from `COLOR_0.rgb` (u tail→nose, v across, w up).
- **three.js r186.1** (read in `node_modules/three/src`):
  - `Material.copy` does **not** copy `onBeforeCompile`, and the default `customProgramCacheKey()` is `onBeforeCompile.toString()`. A highlight copy of a hooked material must therefore get its hook again through `withVertexAO`, with the same key, to reuse the program.
  - `Vector3.project(camera)` = `applyMatrix4(matrixWorldInverse).applyMatrix4(projectionMatrix)`.
  - `renderer.compileAsync(scene, camera, targetScene?)` exists (the race warm-up uses it).
- **SVG:** writing `line.x2.baseVal.value = 42.5` updates the attribute without `setAttribute` and without building a string.
  - **Checked by running it** in this container's Chromium 153 (Playwright).
  - MDN's [`SVGAnimatedLength.baseVal`](https://developer.mozilla.org/docs/Web/API/SVGAnimatedLength/baseVal) page describes the property. A web search did not confirm the write path.
  - **WebKit was not checked:** G1 checks it on the iPhone.
  - Context7 was not available in the design session.
- **Input:** `PAD.LT` = 6 and `PAD.RT` = 7. In races they drive throttle and brake through the pad bindings; no menu reads them. Menus get `up/down/left/right/confirm/back` (`MenuAction`). `ui/nav.ts` does spatial focus moves, honours `data-nav-<dir>` and `data-autofocus`, and Ⓑ clicks the screen's `[data-back]`.
- **Sounds:** App emits `shop:buy`, `shop:equip` and `shop:deny` (`ui.buy`, `ui.equip`, `ui.deny`); a click on `[role=tab]` sounds `tab`.
- **The perf panel** records frames **only while racing** (`App.afterFrame`: route `race`, state racing or countdown). In the garage it shows "p50 0.0 p95 0.0". The X3 garage shot (desktop High, COMET Prototype B + Aero) reads **46 calls and 14k triangles** for the garage frame.
- **Sizes (measured today on `b930745`):** app JS **440.9 KB** gzip (416.4 KB in play, 24.5 KB on demand; the M6 line at +41.4 of 45 KB), Rapier 1,605.7 KB, `public/game` 1,577.4 KB.
- **Tests that touch the garage:**
  - `e2e/garage.spec.ts`: buy and fit, paint, persist, race; GPU memory over ship cycling; every chassis × tier × variant on Low, Med and High.
  - `e2e/touch.spec.ts`: every garage tab's targets ≥ 44 points; a purchase and a livery change by taps.
  - `e2e/items.spec.ts`: Garage → ITEMS by pad.
  - `src/ui/__tests__/garageModel.test.ts`.
  - `installPad` is copied into `controller`, `grandprix` and `items` specs (there is no shared e2e helper).
- **CSS:** the garage block is `ui/ui.css` §"garage" (about lines 899–1130), with `@media (max-width: 760px), (max-aspect-ratio: 1/1)` and `(max-height: 520px)` overrides (about 1343–1365). `.mzu-layer.bare` is the garage's dark studio. `ui/tokens.css` holds `--u`, the neon tokens and the colour-blind `--mz-good/--mz-bad`.

**Design decisions (settled, don't re-open):**

1. **Turntable: pose on select (owner, Q1).** `ShipPreview` gains a **focus slot** (`PartSlot | null`).
   - With no focus it auto-spins, as today. With a focus it **glides** to that slot's pose. The glide approaches the shortest angle exponentially at 4/s on yaw, pitch and zoom, and is within 0.05 rad in about 0.8 s.
   - An orbit input still turns it freely. After `HOLD` (1.6 s) it glides back to the pose, not into the spin.
   - **Focus is set** when the player picks a chip or a card on UPGRADES. **It clears** on PAINT and ITEMS and on entering the garage, so the garage opens on the spinning showroom.
   - **Reduced motion:** cut straight to the pose (one frame).
   - Starting poses (yaw = turntable rotation.y; 0 shows the rear), **tuned by screenshot in G1 on all six chassis** and recorded in the as-built notes:

     | Slot | yaw | pitch | zoom | Shows |
     |---|---|---|---|---|
     | Engine | 0.45 | 0.12 | 0.1 | the rear nozzle, three-quarter |
     | Booster | 1.05 | 0.05 | 0 | a pod's flank |
     | Stabilizer | 0.6 | 0.4 | 0 | the tail from above |
     | Hull | 1.57 | 0.2 | 0 | the side |
     | Aero | 2.55 | 0.25 | 0.1 | the nose, three-quarter |

2. **Variant colour: garage highlight only (owner, Q2).** The focused slot's part (the previewed one, else the fitted one) pulses softly at 1.2 Hz: **cyan `#19f0ff` for variant A, magenta `#ff2bd6` for B, white for Stock and Aero** (one line of parts).
   - Implementation: `ShipPreview` swaps that slot's part meshes to **preview-owned copies** of their materials.
     - Glow: a `MeshBasicMaterial` copy whose colour is the livery glow mixed toward the variant colour by the pulse.
     - Lit roles: copies with `emissive` = variant colour × 0.25 × pulse, re-hooked through `withVertexAO` with **the same program key**.
     - **No new program and no new mesh**, so draw calls are unchanged. Restore on focus change.
   - **Races never tint a part.** The livery glow stays everywhere.
3. **The extras: all four (owner, Q3):** hangar staging, engine and boost run-up, the fit moment (G2), and per-tier accent lines on the chassis (G3; race-visible, so G3 carries a race look approval and a race fps gate).
4. **PAINT and ITEMS: tabs on the bottom panel (owner, Q4):** UPGRADES · PAINT · ITEMS. The SHIP tab goes: ships come from the header switcher. PAINT and ITEMS reuse today's `PaintTab` and `ItemsTab` unchanged.
5. **The flag `hangar`** (the handoff's default; not asked). `FEATURE_NAMES` gains it, default off.
   - With it off, the garage and the races are byte-for-byte today's behaviour: the old `Garage.tsx`, no accent lines, and the old e2e green.
   - G3 turns it on in its own commit, then removes it with the old garage in the next.
6. **Nothing from prototypes B and C** (the handoff's default; not asked): no mod sockets, tuning, budgets, perks or mastery trims.
7. **Preview on select, not on hover or focus.**
   - A card previews on click, tap or Ⓐ, and the preview stays until it is cancelled or replaced. Moving the pad or keyboard focus over a card, or hovering it, only highlights the card.
   - This is a change from today: walking the pad across cards no longer rebuilds the ship at every step. Touch and pad then behave the same.
   - Picking the fitted card, or the previewed card again, clears the preview (as the prototype).
8. **The action button.**
   - **FIT \<part\>** (owned) fits at once (`app.equipPart`).
   - **BUY & FIT · 1,500** opens **today's `ConfirmBuy` dialog** (with "left after"). This keeps a confirm in front of every spend, for children, and the e2e intent of today's buy flow.
   - **NEED 700 MORE** is `aria-disabled` and toasts "Win races to earn 700 more credits." on activation, as today.
   - **PICK A PART TO PREVIEW** (disabled) shows when nothing is previewed.
   - **Pad flow:** Ⓐ on a card previews it and moves focus to the action button (`focus()` after the preview renders). Ⓐ again fits, or opens the dialog, whose BUY & FIT is autofocused.
   - **Ⓑ / Escape chain:** dialog → preview → garage. While a preview is shown, CANCEL carries `data-back` and ‹ MENU does not. That is the same pattern `buying` uses today.
9. **Performance panel:** the **five existing metrics** (`statBars`), not the prototype's six.
   - Each row shows a delta number: `round(100 × (preview − fitted))` bar points, "+3" in `--mz-good` with ▲, "−2" in `--mz-bad` with ▼, nothing at 0.
   - "Preview: \<part name\>" or "As fitted".
10. **Callouts (DOM over WebGL).**
    - **Chips:** five `button`s at fixed spots in the layout, not on the ship. Wide layout: STABILIZER top-left, ENGINE mid-left, BOOSTER bottom-left, HULL bottom-centre, AERO top-right, as the prototype. Compact: a column on the left.
    - **Lines:** one SVG `line` and one `circle` per chip, from the chip's edge point (cached on resize) to the part's **anchor** projected through the preview camera.
      - Updated **imperatively once per rendered frame**: `GraphicsSystem` calls `onPreviewFrame(anchors)` after drawing the turntable, and the overlay writes `x2.baseVal.value` and friends. Nothing goes through Preact state or allocates per frame.
      - **The anchor** is the ship-local centre of the slot's part bounding box, computed once at assembly. The booster uses the side nearer the camera (smaller view depth).
      - A line hides when its anchor is behind the camera or outside the stage. With the procedural fallback ship (no GLB) every line hides and the chips still work.
    - The lines use the slot's colour at 55% opacity; the focused slot's line is solid and 2 px.
11. **The hero stage** is the WebGL viewport: the scissor rectangle grows from today's left column to the hero area.
    - Chips and lines are children of the stage, so a drag that starts on a chip is a tap on the chip and not an orbit.
    - Pinch, wheel, drag and the right stick work as today.
12. **The ship switcher:** ‹ › buttons cycle `CHASSIS` in its order (DART, WISP, COMET, ARROW, TITAN, BASTION, wrapping) through `app.selectChassis`, with the label "BALANCED · 3 OF 6".
    - **LT / RT** do the same in the garage: App's garage branch reads the triggers above 0.5, edge-triggered, beside `orbitInput()`, through a new `InputManager.garageShipStep(): -1 | 0 | 1`.
    - Switching ships clears the preview, keeps the focus slot and re-poses.
13. **The run-up (G2):** a pure timeline `runUp(slot, t)` → `{ throttle, boosting }`.
    - ENGINE: throttle 1.
    - BOOSTER: throttle 1, with a boost of 1.2 s every 3.0 s.
    - Any other slot or no focus: idle (today's look).
    - `ShipPreview` writes it into its display ship and sets status `'racing'` (and `speed: 0`) while running, so the flame and the flare are live.
    - **Reduced motion:** the booster holds a steady boost flame instead of cycling.
14. **The fit moment (G2):** a pure timeline `fitAnim(t)` over 0.55 s → `{ offset, flash, push }`.
    - The new part starts 0.6 m out from its socket, along the socket's outward x (away from the hull's centre line) and 0.2 m up, and eases out (cubic) onto it.
    - The flash takes its glow from 2.5× back to 1×.
    - The camera pushes in by +0.06 zoom and back.
    - The old part is gone from the first frame (the new model replaces it).
    - It runs only after FIT or a confirmed BUY (`app.fitShipPreview(slot)` arms it before the loadout lands), never on a preview.
    - **Reduced motion:** the flash only (0.3 s), no slide and no push.
    - The sound is today's `ui.buy` / `ui.equip`.
15. **Hangar staging (G2):** `graphics/HangarStage.ts`, owned by `ShipPreview`, garage only.
    - **Backdrop:** a curved back wall of strip lights, **one** merged mesh, `MeshBasicMaterial`, `toneMapped: false`.
    - **Floor:** replaces the disc. A larger `CircleGeometry` with `MeshStandardMaterial` (metalness 0.6, roughness 0.18) that reflects the scene's environment (no mirror pass, no reflection render). It keeps `receiveShadow`.
    - **Pad pulse:** the ring's opacity moves 0.55–0.9 at 0.5 Hz (steady under reduced motion).
    - **Spotlight cone:** **one** open cone mesh, `MeshBasicMaterial` with vertex-colour alpha fading downward, additive, `depthWrite: false`. No real `SpotLight` (light cost on every lit material).
    - **At most +3 meshes, so at most +3 draw calls.**
    - Their programs compile **before the garage opens**: `ShipPreview.prewarm(renderer)` calls `renderer.compileAsync(previewScene, camera)` once while the main menu idles, so the first garage visit does not hitch.
16. **Accent lines (G3):** shader masks in `livery_primary`'s existing decal hook (key `mz-livery-decal`, **the same program for every level**).
    - **Uniforms:** `uAccent` (int 0..3) and `uAccentColor` (the livery glow). The mask's colour adds to `totalEmissiveRadiance` at intensity 1.6.
    - **Masks in body coordinates**, each level adding to the one before:
      - Level 1: a chine pinline on both sides (w 0.48–0.52, u 0.12–0.88).
      - Level 2: a spine pinline (|v| < 0.02, w > 0.85, u 0.15–0.9).
      - Level 3: two nose chevrons (u 0.8–0.92) and a tail band (u 0.06–0.1).
    - **Every mask is 0 at `NO_DECAL_BODY` (u = 0)**, so merged rival parts never glow.
    - The numbers start here and are tuned by screenshot on the six chassis. A TS twin `accentMask(u, v, w, level)` in `graphics/shipAccents.ts` is the tested truth, and the GLSL mirrors it (a comment points both ways).
    - **Level:** `accentLevel(loadout)` from the sum of the five slots' tiers: 0–1 → 0, 2–5 → 1, 6–10 → 2, ≥ 11 → 3. With `expansion` off (four slots, max 12) every step is reachable. Rookie rivals (all Stock) stay at 0.
    - **Wiring:**
      - `AssembledShip.setAccent(level)` sets the uniform; the colour follows `setLivery`.
      - `GraphicsSystem.addShip` sets every ship's level from its loadout when `hangar` is on, else 0.
      - `ShipPreview` sets it from the **shown** loadout, so a preview shows the next step.
      - Merged rivals keep it: their `livery_primary` holds the uniform.
      - Rivals on Low keep it: one uniform branch.
17. **Garage perf readout (G1):** App records frames into `FrameStats` while the route is `garage` as well (a garage window, kept apart from the race's). On leaving the garage, the perf panel keeps "last garage: p50 / p95 / p99, calls, tris" until the next visit, as it does for races. Dynamic resolution stays race-only.
18. **No save, economy, stat or asset change.** `public/game` does not grow: staging and accents are procedural.

**Layout** (all in em of `--u`, so HUD SIZE scales it):

| Size | Rule | Layout |
|---|---|---|
| **Wide** | width ≥ 900 px and height > 520 px | The prototype: header; hero (≈ 66% wide) with chips and lines; performance panel (≈ 34%); bottom panel ≈ 32% of the height (UPGRADES) or 48% (PAINT, ITEMS); four path columns in a grid |
| **Compact** | height ≤ 520 px (the iPhone landscape, ≈ 956 × 440 inside the safe areas; or HUD SIZE XL on the iPad) | Header in one 44-pt row (‹ MENU · ‹ SHIP › · credits); a chip column (slot and pips, 44 pt each) left of the stage; a narrow bars column (≥ 9 em) right of it; the bottom panel ≈ 38% (UPGRADES) or 55% (PAINT, ITEMS); **the path scrolls sideways** (`overflow-x: auto`, `scroll-snap-type: x`, columns ≥ 11 em, `touch-action: pan-x`); paddings follow `env(safe-area-inset-*)` |
| **Narrow** | width ≤ 760 px or portrait (desktop windows; touch is landscape-only) | Stacked: header; stage with chips in a row under it; bars; bottom panel |

**Files:**

| File | Change | PR |
|---|---|---|
| `src/core/features.ts` (+ test) | `hangar` flag, default off | G1 (G3 on, then removed) |
| `src/ui/UI.tsx` | route `garage` → `Hangar` when `hangar` is on | G1 (G3 removes the branch) |
| `src/ui/screens/garageShared.tsx` (new) | `PaintTab`, `ItemsTab`, `ConfirmBuy`, `Credits`, `effectText`, `withPart` moved out of `Garage.tsx` unchanged | G1 |
| `src/ui/hangarModel.ts` (new, + `__tests__/hangarModel.test.ts`) | pure: `chipsFor`, `upgradePath`, `actionFor`, `statDeltas`, `shipSwitch` | G1 |
| `src/ui/screens/hangar/Hangar.tsx` (new) | the screen: state (tab, slot, focus, preview, buying), the Ⓑ chain, the action flow | G1 |
| `src/ui/screens/hangar/Callouts.tsx` (new) | chips and the SVG overlay, updated imperatively | G1 |
| `src/ui/screens/hangar/UpgradePath.tsx`, `Performance.tsx`, `ShipSwitcher.tsx` (new) | the panels | G1 |
| `src/ui/hangar.css` (new, imported by `UI.tsx`) | the three layouts | G1 |
| `src/graphics/previewMotion.ts` (new, + tests) | pure: `POSES`, `approachAngle`, `glide`, `projectToRect`, `nearerSide`; G2 adds `runUp`, `fitAnim` | G1, G2 |
| `src/graphics/ShipAssembly.ts` (+ tests) | `AssembledShip.parts: Record<PartSlot, Object3D[]>`, `anchors: Record<PartSlot, Vector3[]>`; G3: accent uniforms and `setAccent` | G1, G3 |
| `src/graphics/ShipPreview.ts` (+ tests with a stub renderer) | focus and poses, anchors out, highlight, no per-frame allocation; G2: run-up, fit moment, staging, `prewarm` | G1, G2 |
| `src/graphics/HangarStage.ts` (new) | backdrop, floor, cone, ring pulse | G2 |
| `src/graphics/shipAccents.ts` (new, + tests) | `accentLevel`, `accentMask` (the TS twin), the GLSL string | G3 |
| `src/graphics/GraphicsSystem.ts` | `setPreviewFocus`, `onPreviewFrame`, `animatePreviewFit`, `prewarmPreview`; G3: accents in `addShip` | G1–G3 |
| `src/app/App.ts` | wrappers; LT/RT in the garage branch; garage frame stats; prewarm on the menu | G1, G2 |
| `src/physics/InputManager.ts` | `garageShipStep()` | G1 |
| `src/graphics/PerfOverlay.ts`, `src/core/FrameStats.ts` | the garage window and "last garage" | G1 |
| `scripts/perf-desktop.mjs` | `--garage`: open the garage, focus ENGINE, sample 15 s (fps, p95, calls, triangles, programs) | G1 |
| `scripts/check-size.mjs` | a `G` line like M6's: `PRE_G_APP_GZIP = 440.9 KB`, `G_BUDGET` | G1 |
| `e2e/hangar.spec.ts` (new), `e2e/helpers/pad.ts` (new: the pad mock, one copy) | the new screen by mouse, keyboard, pad and touch | G1–G3 |
| `src/ui/screens/Garage.tsx`, its CSS, `e2e/garage.spec.ts`, the garage parts of `touch.spec.ts` and `items.spec.ts` | untouched until G3's last commit; then deleted (old screen) or ported to the new screen without loosening (the e2e) | G3 |

**Rules for every G PR** (in addition to §0):
- **Budgets:**
  - **App JS:** ≤ 600 KB gzip in total. G adds **≤ 12 KB** gzip while both garages ship, and **≤ 8 KB** once G3 deletes the old one (both over 440.9 KB; `check-size`'s `G` line enforces them).
  - **`public/game`:** does not grow.
  - **Garage frame:**
    - Draw calls: G1 +0 (the same ship), G2 ≤ +3.
    - Triangles: ≤ +3k.
    - Shader programs: G1 +0, G2 ≤ +3, all compiled before the garage opens.
  - **Race frame (G3):** draw calls +0 and programs +0 (the smoke test's `programs()` mid-race is unchanged).
  - **No new per-frame allocation** in the preview, callouts, run-up, fit moment or staging (and G1 removes today's four).
  - **fps:** 60 on both devices, p95 ≤ baseline + 1 ms (the gates below).
  - **Layout:** at 956 × 440, 1180 × 820 and 1280 × 800, nothing scrolls the page sideways (`scrollWidth ≤ innerWidth`), and every target is ≥ 44 × 44 points.
- **Tests first; never loosen an assertion.** The model, the motion timelines, the projection, the accent masks and the levels are pure and tested in Node. `ShipPreview` is tested with a stub renderer. The screen is tested with Playwright.
- **With `hangar` off, nothing changes:** the old garage's e2e (`garage`, `touch`, `items`) and every race spec pass unchanged at every commit until G3's last.
- **Every PR's hand-off:**
  - The preview URL with `?features=hangar,expansion` (and once with `?features=hangar` alone).
  - The iOS command `VITE_FEATURES=hangar,expansion npm run ios:sync` (then §0's Xcode steps).
  - What the owner looks at and measures (below).
  - Shots in `docs/v2/shots/g1|g2|g3/` at the three sizes.
- **Library facts** (three.js materials and `compileAsync`, SVG `baseVal` writes on WebKit, Preact refs and layout effects, Playwright touch and gamepad emulation): confirm with Context7 before relying on them (web search or a run in the browser if Context7 is not available, and say which), and record what was checked in the PR.
- **The device baseline** comes from **the same build with `hangar` off** wherever possible: one install, two flags (`?features=` on the web; on iOS, two builds from one commit). This avoids chasing an old build.

---

### G1 — The Hangar Bay screen — ✅ MERGED (#59; the device gates are in `OWNER_CHECKS.md`)

**Build steps** (tests first, one commit per step; push after step 7 so a stop loses little):

0. **Setup and baseline.** Branch `v2/g1-hangar-layout` from `main`. Run the §0 gates. Record `npm run size`.
1. **Tooling.**
   - The garage frame window in `FrameStats` and App (decision 17), with a unit test that garage frames count and race frames are untouched.
   - "last garage" in `PerfOverlay`.
   - `perf-desktop --garage`; the `G` size line.
   - `ShipPreview.render` without allocation: a unit test with a stub renderer counts `Vector3`, `Vector2` and `Color` constructions over 100 frames and expects 0.
   - **Desktop baseline of the old garage** (High, COMET with Prototype B + Aero, and COMET Stock) into the as-built notes.
2. **Flag and the move.** `hangar` in `features.ts` (+ test). `UI.tsx` routes the garage to a placeholder `Hangar` when it is on. Move the shared pieces to `garageShared.tsx` (no behaviour change: the old garage e2e must pass untouched).
3. **`hangarModel.ts`, tests first.**
   - `chipsFor(loadout, expansion)`: 4 or 5 chips; pips = tier + 1 filled; the variant; the part name.
   - `upgradePath(profile, slot, expansion)`:
     - Four columns with "FREE" / "600" / "1,500" / "3,200".
     - Cards per column: one, or A and B; Aero and `expansion` off give one.
     - Each card's name, effect text and state (`fitted | owned | buy | short`, with the shortfall).
   - `actionFor(profile, slot, preview)`: `none | fit | buy | short`, with the label and the price.
   - `statDeltas(fitted, preview)`: rounded bar points, sign and direction.
   - `shipSwitch(chassisId, dir)`: wrapping, with the "BALANCED · 3 OF 6" label.
4. **`previewMotion.ts`, tests first.**
   - `approachAngle` (the shortest way round, including ±π).
   - `glide` (converges within 0.05 rad in 0.8 s at 60 fps and at 30 fps; reduced motion converges in one step).
   - `projectToRect` with a real `PerspectiveCamera`: the centre maps to the rect's centre, a point behind the camera is hidden, the output goes into a passed `Float32Array`.
   - `nearerSide`.
5. **Assembly anchors.** `AssembledShip.parts` and `anchors`. A unit test over every chassis × tier × variant (the GLBs load in Node, as the merge test does):
   - every slot with a part has an anchor inside the hull's bounds ± 1 m;
   - the booster has two anchors mirrored in x;
   - with `merge: true` the fields are empty (rivals never need them).
6. **Preview focus, poses, anchors and highlight.** `ShipPreview` and `GraphicsSystem`: `setPreviewFocus(slot | null)`, `onPreviewFrame(cb)`, the highlight swap (decision 2). Unit tests with the stub renderer:
   - yaw reaches the pose;
   - an orbit input holds 1.6 s, then it glides back to the pose (not into the spin);
   - with no focus it spins as today;
   - the highlight material keeps the program key and restores on focus change.
7. **The screen (wide layout).** `Hangar.tsx` and its parts, with the preview-then-fit flow, the Ⓑ chain and `ConfirmBuy` reused. `e2e/hangar.spec.ts` (`?features=hangar` and `?features=hangar,expansion`) **ports every check of `garage.spec.ts`'s first test**:
   - The dialog shows 1,500 and its BUY is focused.
   - Escape cancels the dialog (the preview stays), then the preview, then leaves.
   - The credits go 2,000 → 500.
   - The fitted card and FITTED state; Prototype shows NEED 2,700 MORE.
   - Refitting Stock is free and opens no dialog; Mk III stays owned.
   - The ship switcher to BASTION; paint and the BOLT decal live.
   - The preview stops drawing on the way out; everything persists across a reload; the race uses it.
   - New checks:
     - 4 chips without `expansion` and 5 with it; no B cards without it.
     - The five line end points lie inside the stage rect and move when the yaw changes.
     - After a chip pick the yaw converges to the pose.
     - No console errors.
8. **Compact and narrow layouts, touch.** In `hangar.spec.ts`, at 956 × 440 and 1180 × 820 with `hasTouch`:
   - Every tab's targets ≥ 44 points (the `tooSmall` helper of `touch.spec.ts`).
   - No horizontal page scroll.
   - The path scrolls sideways to PROTOTYPE by a drag.
   - A purchase and a livery change by taps alone.
   - Drag turns the ship and pinch zooms it, starting off the chips.
   - A tap on a chip does not orbit.
9. **Pad and keyboard.** With the pad mock in `e2e/helpers/pad.ts`:
   - The d-pad walks chips, tabs, cards and buttons.
   - Ⓐ on a card previews it and focuses the action; Ⓐ Ⓐ fits an owned part; Ⓐ Ⓐ Ⓐ buys through the dialog.
   - The Ⓑ chain works.
   - LT / RT switch the ship (wrapping).
   - The keyboard does the same with Enter and Escape.
   - ITEMS by pad (the `items.spec.ts` flow under the flag).
10. **Comfort.**
    - Reduced motion: the pose is reached on the next frame after a pick.
    - Colour-blind mode: the deltas use `--mz-good/--mz-bad` with ▲ / ▼, and the B pips carry the stripe class.
    - HUD SIZE XL at 1180 × 820 switches to the compact layout with no overlap: chip and button rects do not intersect.
11. **The render matrix.** Extend the existing chassis × tier × variant loop on Low, Med and High to `?features=hangar,expansion`:
    - Each fit renders, with anchors on every slot and the highlight on.
    - `programs()` does not rise while cycling focus and highlights.
    - The GPU-memory test passes with the new screen.
12. **Hand-off.**
    - Shots `docs/v2/shots/g1/` at the three sizes (UPGRADES with a preview, PAINT, ITEMS, each chassis in its Engine and Aero poses).
    - The desktop before/after table (`perf-desktop --garage`).
    - The pose table as tuned.
    - IMPLEMENTATION's as-built notes and NEXT_SESSION. The PR.

**G1 done when:**
- [ ] Every step's tests pass, the old garage's e2e pass untouched with `hangar` off, and CI is green.
- [x] Garage draw calls on desktop equal the old garage's for the same loadout. Programs +0. App JS within the `G` line.
- [x] The callout lines track on all six chassis at every tier and variant (e2e), and the poses are tuned by screenshot.
- [ ] **The owner approves the layout's look** on the iPhone 18 Pro Max and the iPad Air 11".
- [ ] **The owner uses the garage by pad only and by touch only** on both devices: buy, fit, refit, cancel, switch ship, paint, items, and leave.
- [ ] **Garage fps, both devices:** Settings → Graphics → PERFORMANCE PANEL; with `hangar` off, open the garage, wait 20 s, leave and screenshot "last garage" (**the baseline**); then the same with `hangar` on, with ENGINE picked. Both readings must be 60 fps, and the new p95 must be ≤ the baseline + 1 ms.
- [ ] **WebKit check:** the callout lines move on the iPhone (the `baseVal` write). If they do not, fall back to `setAttribute` with numbers formatted into a reused buffer, and record it.

**G1 as built (2026-12-07):**

- **Branch and base.** `v2/g1-hangar-layout`, one commit per step (0–12). The spec branch `claude/zen-knuth-uw6y2i` was **not merged** into `main` when G1 started, so G1 is **branched from it**; the PR into `main` carries the spec's commit too.
- **What is on screen** (with `?features=hangar`): the header (‹ MENU, HANGAR BAY / GARAGE, ‹ SHIP ›, credits); the hero stage with four or five chips and their leader lines; the performance panel (five bars, deltas, "Preview: …" / "As fitted"); the bottom panel with UPGRADES · PAINT · ITEMS, CANCEL and the one action button; the upgrade path (four columns, A/B forks with `expansion`).
- **Files:** `ui/screens/hangar/{Hangar,Callouts,UpgradePath,Performance,ShipSwitcher}.tsx`, `ui/hangar.css`, `ui/hangarModel.ts`, `graphics/previewMotion.ts`, `core/GaragePerf.ts`, `e2e/hangar.spec.ts`, `e2e/helpers/pad.ts`; changes in `ShipPreview`, `ShipAssembly`, `GraphicsSystem`, `App`, `InputManager`, `PerfOverlay`, `FrameStats`, `features`, `UI.tsx`, `check-size`, `perf-desktop`. The old `Garage.tsx` only lost the pieces moved to `garageShared.tsx` (unchanged).
- **The poses as tuned** (screenshots of all six chassis at 1280 × 800: `docs/v2/shots/g1/poses-engine.jpg`, `poses-aero.jpg`). The heavy ships already fill the stage, so the zoom bumps stay small:

  | Slot | yaw | pitch | zoom | Change from the starting table |
  |---|---|---|---|---|
  | Engine | 0.45 | 0.12 | 0.15 | zoom 0.1 → 0.15 |
  | Booster | 0.95 | 0.08 | 0.05 | yaw 1.05 → 0.95, pitch 0.05 → 0.08, zoom 0 → 0.05 (more of the pod, three-quarter) |
  | Stabilizer | 0.6 | 0.4 | 0 | — |
  | Hull | 1.57 | 0.2 | 0 | — |
  | Aero | 2.55 | 0.25 | 0.15 | zoom 0.1 → 0.15 |

- **Desktop garage, before and after** (`perf-desktop --garage --quality high --seconds 15`, this container's SwiftShader; its fps is CPU-bound and says nothing about a device, so the counts are the check):

  | Loadout (COMET) | Garage | fps | p95 ms | draw calls | triangles | programs (menu → garage) |
  |---|---|---|---|---|---|---|
  | Prototype B + Aero | old (`expansion`) | 12.2 | 83.4 | 46 | 14.1k | 45 → 56 |
  | Prototype B + Aero | hangar, ENGINE picked | 9.7 | 100.1 | **46** | **14.1k** | **45 → 56** |
  | Stock | old (`expansion`) | 12.8 | 83.4 | 45 | 12.6k | 45 → 56 |
  | Stock | hangar, ENGINE picked | 10.9 | 99.9 | **45** | **12.6k** | **45 → 56** |

  Draw calls, triangles and programs are **+0**. The lower SwiftShader fps follows the larger stage (the hero view is about two-thirds of the screen, today's turntable about half) filled on the CPU; the device readings are the gate.
- **Sizes** (`npm run size` at the hand-off): app JS **446.9 KB** gzip (422.4 KB in play, 24.5 KB on demand), from 440.9 KB on `b930745`; **G so far +6.0 KB of +12.0 KB**; M6 frozen at +41.4 of 45 KB; Rapier 1,605.7 KB (unchanged); `public/game` 1,577.4 KB (unchanged).
- **Deviations from the plan (all small, recorded here):**
  - `GLIDE_RATE` is **5.5/s**, not 4/s: at 4/s a half turn takes 1.06 s to come within 0.05 rad; 5.5/s meets the spec's "within 0.05 rad in about 0.8 s".
  - The no-allocation test is a **source check** of `render()`, `pulseHighlight()` and `projectAnchors()` (no `new`, no `.clone()`, no closures), with a stub-renderer run beside it, instead of counting constructions.
  - `GaragePerf` skips the first 500 ms of a visit (the model build and the first compile), so "last garage" reads the steady state.
  - `check-size`'s M6 line is **frozen** at the build before G (G's growth is subtracted), so G's 12 KB does not eat M6's finished 45 KB budget.
  - The highlight copies get **the original's own `onBeforeCompile` and `customProgramCacheKey`** (the same hook and key as re-hooking through `withVertexAO`, without exporting it). Reduced motion holds the highlight steady at 70 % instead of pulsing (the spec was silent).
  - A card for a part you cannot afford shows its **price**; the action button says NEED n MORE (a card has no room for both).
  - The layout is chosen in JS (`hangarLayout(width, height, hudXl)`, unit-tested), because HUD SIZE is a class on `<html>` that a media query cannot see. Compact's bottom panel is 37 % (UPGRADES) and 55 % (PAINT, ITEMS); with the 55 % panel the chip column scrolls, and a chip scrolled out of view hides its line.
  - Focus after a pick or a fit moves in a **layout effect**, and the request waits until its target can take focus: Preact flushes a render's pending plain effects at the start of the next render, so a quick Enter on a chip then a card lost the move (found by step 9's keyboard test).
  - In the wide layout the hull chip's d-pad down goes to the selected tab (`data-nav-down`): the cards sit right below it, so spatial navigation skipped the tabs.
  - `perf-desktop` now stops vite with its `npx` wrapper (a process group); before, the port stayed taken after a run (also in race mode, on `main`).
- **Library facts checked** (Context7 is not available in this container): Preact's effect flush, by running it in Chromium (above); `line.x2.baseVal.value = n` in Chromium 153 through Playwright (**WebKit not checked: the owner's iPhone run is the check**); Playwright touch through CDP `Input.dispatchTouchEvent` (one and two fingers, as `touch.spec` does) and the pad through a mocked `navigator.getGamepads` (`e2e/helpers/pad.ts`); three.js r186 `Material.copy` and `customProgramCacheKey` read in `node_modules/three/src` (the design session) and confirmed by the render matrix (programs do not rise).
- **Tests:** unit (`hangarModel`, `previewMotion`, `ShipAssembly` anchors, `ShipPreview` focus / poses / anchors / highlight with a stub renderer, `GaragePerf`, `garageShipStep`, `hangarLayout`, `features`); e2e `hangar.spec.ts` (the port of garage.spec's first test; chips, lines and poses; touch at 956 × 440 and 1180 × 820; pad and keyboard; ITEMS by pad; reduced motion, colour-blind, HUD XL; the render matrix on Low, Med and High; GPU memory). The old garage's e2e (`garage`, `touch`, `items`) and every race spec pass untouched with `hangar` off.
- **Shots:** `docs/v2/shots/g1/` — UPGRADES with a preview, PAINT and ITEMS at 956 × 440 (`iphone-`), 1180 × 820 (`ipad-`) and 1280 × 800 (`desktop-`), and the two pose sheets.
- **Owner's gates, still open:** the look on the iPhone and the iPad; garage use by pad only and by touch only; the garage fps readings (old garage first as the baseline, then the hangar with ENGINE picked; p95 ≤ baseline + 1 ms, 60 fps); the WebKit check of the lines.

### G2 — The extras: hangar staging, run-up, the fit moment — ✅ MERGED (#60; the device gates are in `OWNER_CHECKS.md`)

**Build steps** (tests first, one commit per step):

1. **Run-up.**
   - `runUp(slot, t)` tests: ENGINE throttle 1; BOOSTER boosting for 1.2 s of every 3.0 s; others idle; reduced motion holds a steady boost.
   - `ShipPreview` drives its display ship.
   - e2e (debug hook): with ENGINE focused the flame's `uLen` exceeds idle; with BOOSTER, `boosting` toggles and `uFlare` > 0 at a boost start; with HULL it idles.
2. **The fit moment.**
   - `fitAnim(t)` tests: offset 1 → 0 by 0.55 s, monotonic; flash 2.5 → 1; push returns to 0; reduced motion has no offset or push.
   - `GraphicsSystem.animatePreviewFit(slot)`; App calls it before `equipPart` / `buyPart` lands.
   - e2e:
     - After FIT, the part's offset is non-zero on the next frame and 0 within 0.7 s.
     - A preview never animates.
     - With reduced motion, no offset.
     - The GPU-memory test passes with fits in the cycle.
3. **Hangar staging.**
   - `HangarStage.ts` (decision 15) replaces the disc. `ShipPreview.prewarm` runs from App when the main menu shows.
   - e2e: garage draw calls ≤ G1's + 3 and triangles ≤ + 3k (debug hook, same loadout); `programs()` after the menu prewarm equals `programs()` after the first garage frame; reduced motion keeps the ring's opacity steady.
4. **Hand-off.**
   - Shots `docs/v2/shots/g2/` (each chassis staged, an ENGINE run-up, a boost, a fit mid-slide).
   - `perf-desktop --garage` before (G1) and after.
   - The as-built notes; the PR, stacked on G1.

**G2 done when:**
- [ ] Tests green and CI green. Draw calls ≤ +3, programs ≤ +3 and compiled before the garage opens. No per-frame allocation (stub-renderer test over the run-up and the fit). *(Tests green, +2 calls, +2 programs compiled at the menu, the allocation checks in; CI on the PR.)*
- [ ] **The owner approves the look of the staging, the run-up and the fit moment** on both devices.
- [ ] **Garage fps, both devices:** the G1 method, with ENGINE picked for 20 s and then BOOSTER for 20 s. 60 fps, and p95 ≤ the G1 baseline (the old garage) + 1 ms.

**G2 as built (2026-12-07):**

- **Branch and base.** `v2/g2-hangar-extras`, stacked on `v2/g1-hangar-layout` (its PR's base is G1's branch), one commit per step (1–4). Everything is behind `hangar`: the old garage keeps today's plinth, never runs up, never animates a fit and is never prewarmed.
- **The run-up** (`previewMotion.runUp(slot, t, reduced, out)`):
  - ENGINE runs at full throttle.
  - BOOSTER runs at full throttle and boosts for the last 1.2 s of every 3.0 s, so there is a run-up first, then the boost and its flare kick. Under reduced motion it holds a steady boost.
  - Any other slot idles.
  - `ShipPreview` writes it into the display ship each frame: status `'racing'` with `speed 0` while running, else `'grid'` as today. The clock restarts on each focus.
- **The fit moment** (`previewMotion.fitAnim(t, reduced, out)`, `ShipPreview.animateFit`, `GraphicsSystem.animatePreviewFit`, `App.fitShipPreview`):
  - The fitted part starts 0.6 m out and 0.2 m up and eases (cubic) onto its socket in 0.55 s.
  - Its highlight copies flash: the glow copy × 2.5 → 1, and the lit copies' emissive + 0.3 × (flash − 1) × the variant colour.
  - The camera pushes +0.06 zoom and back.
  - Reduced motion: a 0.3 s flash only.
  - If the fitted loadout rebuilds the ship mid-slide, the new part takes the slide over.
- **The staging** (`graphics/HangarStage.ts`, owned by `ShipPreview` when `staged`):
  - **Floor:** replaces the disc and uses the disc's program: `MeshStandardMaterial` with metalness 0.6, roughness 0.18 and `envMapIntensity` 0.15. Radius 8, ending at the wall's floor line. It keeps the shadow.
  - **Ring:** breathes, opacity 0.55–0.9 at 0.5 Hz (a steady 0.8 under reduced motion).
  - **Back wall:** an arc of radius 8 with four strip bands and nine ribs, one merged mesh (vertex colours, unlit, `toneMapped: false`).
  - **Cone:** one open cone (RGBA vertex colours fading downward, additive, no depth write, `forceSinglePass`, so both sides cost one call).
  - **Cost:** +2 meshes, +2 draw calls, +2 programs. All procedural; `public/game` does not grow.
- **Prewarm:**
  - Whenever the main menu shows, App calls `graphics.prewarmPreview(loadout)`. It builds the active profile's ship on the turntable and calls `renderer.compileAsync(previewScene, camera)` for the screen target.
  - `compileAsync` walks hidden objects too (`scene.traverse`, read in three's source): the first measurement read **+4** programs, the ship's respawn and item shields, which the garage never shows. So the prewarm lifts hidden objects out of the scene for the call's synchronous part and puts them back at their index. With that, programs are **+2**.
  - The ship stays, so the garage opening on the same loadout reuses it.
  - The e2e checks that programs after the prewarm equal programs after the first garage frames.
- **Desktop garage, before (G1) and after:** (`perf-desktop --garage --quality high --seconds 15`, COMET, this container's SwiftShader; the G1 rows rebuilt from `v2/g1-hangar-layout` and run in the same session):

  | Loadout (COMET) | Garage | fps | p95 ms | draw calls | triangles | programs (menu → garage) |
  |---|---|---|---|---|---|---|
  | Prototype B + Aero | old (`expansion`) | 10.6 | 100.1 | 46 | 14.1k | 45 → 56 |
  | Prototype B + Aero | G1, ENGINE picked | 9.3 | 116.7 | 46 | 14.1k | 45 → 56 |
  | Prototype B + Aero | **G2**, ENGINE picked | 6.7 | 166.6 | **48** | **14.6k** | **58 → 58** |
  | Prototype B + Aero | **G2**, BOOSTER picked | 6.9 | 150.1 | **48** | **14.6k** | **58 → 58** |
  | Stock | old (`expansion`) | 12.5 | 83.4 | 45 | 12.6k | 45 → 56 |
  | Stock | G1, ENGINE picked | 10.2 | 100.1 | 45 | 12.6k | 45 → 56 |
  | Stock | **G2**, ENGINE picked | 6.6 | 166.7 | **47** | **13.0k** | **58 → 58** |
  | Stock | **G2**, BOOSTER picked | 6.3 | 166.6 | **47** | **13.0k** | **58 → 58** |

  Draw calls **+2**, triangles **+0.5k**, programs **+2** over G1, all compiled at the main menu, so the garage compiles nothing on opening (G1 compiled 11 there). SwiftShader's fps drops by about a third: it fills on the CPU, and the new floor is a lit, shadowed `MeshStandardMaterial` over most of the stage where the disc was a small patch. Toggling each piece in the page (median frame, SwiftShader): everything 150–167 ms, no floor 117, nothing staged 100; the wall and the cone cost little each. **The floor is the lever if a device misses the fps gate:** a smaller floor, `receiveShadow` off on it, or a `MeshBasicMaterial` floor (one program fewer).
- **Sizes:** (`npm run size`): app JS **449.0 KB** gzip (424.5 KB in play), G1 446.9 KB; **G so far +8.1 KB of +12.0 KB** (G2 +2.1 KB); M6 frozen at +41.4 of 45 KB; Rapier 1,605.7 KB and `public/game` 1,577.4 KB, both unchanged.
- **Deviations from the plan:**
  - `runUp` and `fitAnim` take the reduced-motion flag and an output object, so a frame allocates nothing.
  - The booster's boost is the **end** of each 3 s cycle, so the run-up comes before it.
  - **The way out:** a part whose anchor is within 0.15 m of the centre line (engine, stabilizer, hull, aero on most chassis) slides out along z, away from the ship's middle, instead of x; the booster pods go out along ±x.
  - The Hangar arms the fit moment once `equipPart` / `buyPart` succeeds (a failed buy plays nothing). That is still before the loadout reaches the turntable, which happens in the screen's effect.
  - The flash rides on the highlight copies. In the Hangar the fitted slot is always the focused one, so no other material is touched.
  - **The floor:**
    - `envMapIntensity` 0.15: tuned by screenshot from 1, at which the glossy floor turned into a magenta sea.
    - Radius 8 instead of "larger": it ends at the wall.
    - The magenta sheen left at its far edge is the rim light's glint at grazing angles; the owner judges it.
  - The wall's strips sit in its lower 2 m: the camera looks down at the ship, so higher strips would be out of frame.
  - **The prewarmed ship stays on the turntable through a race** (one ship's materials, `hangar` on only), so coming back to the menu does not rebuild it.
  - `ShipPreview.model` is public; the e2e reads the flame through it.
  - **A G1 fix found by G2's gate:** the hangar's layout hook listened for resizes and HUD SIZE changes from a plain effect, which runs after the next paint. A change landing in between was missed for good. With G2's heavier frames in SwiftShader, the HUD XL e2e lost that race every time. The hook now listens from a layout effect and re-reads once when it starts listening (`Hangar.tsx`, `useLayout`). G1's branch still has the latent race; it is fixed here.
- **Library facts checked** (Context7 is not available):
  - three r186 `WebGLRenderer.compileAsync`: read in `node_modules/three/src/renderers/WebGLRenderer.js`. It compiles the scene's materials; shadow depth materials are not part of it. The garage's depth programs already exist by then: the programs check passes in Chromium.
  - `Material.forceSinglePass`, `vertexColors` with a 4-component colour (the `vertexAlphas` define) and `AdditiveBlending`: confirmed by the unit tests and by the draw-call count in Chromium.
- **Tests:**
  - **Unit:** `runUp`, `fitAnim`, the `ShipPreview` run-up, fit and staging, `HangarStage`. The no-allocation source check now covers `runUp`, `fitStep` and `HangarStage.update`.
  - **e2e** (`hangar.spec.ts`, "G2 extras"):
    - the run-up: the flame on ENGINE; the boost cycle and the flare on BOOSTER; HULL idles;
    - the fit moment: BUY and FIT seat the part within 0.7 s of preview time; a preview never animates;
    - reduced motion: no slide;
    - the staging: ≤ +3 calls and ≤ +3k triangles, no programs compiled when the garage opens, the ring breathing and then steady.
  - The GPU-memory test now has a fit on every ship.
- **Shots:** `docs/v2/shots/g2/`:
  - the staged screen, an ENGINE run-up and a boost at 956 × 440, 1180 × 820 and 1280 × 800;
  - a fit held mid-slide (`desktop-fit-midslide.jpg`): the hull from its side-on pose, where the slide crosses the frame; the booster pods slide mostly toward the camera in their pose;
  - `staged-chassis.jpg`, all six chassis on the set.
- **Owner's gates, still open:**
  - the look of the staging, the run-up and the fit moment on both devices;
  - garage fps on both devices: the G1 method with ENGINE picked for 20 s, then BOOSTER for 20 s. Both must read 60 fps, with p95 ≤ the old-garage baseline + 1 ms.

### G3 — Accent lines; `hangar` on; the old garage removed — ✅ MERGED (steps 1–4 #61; step 5 #62)

**Build steps** (tests first, one commit per step):

1. **Levels and masks.**
   - `accentLevel` tests:
     - Every threshold.
     - Stock is 0; four Mk III is 2; four Prototype is 3; Mk III ×4 + Aero Mk III is 3.
     - The `RIVAL_FITS` table gives Rookie 0 and Legend ≥ 2.
   - `accentMask` tests:
     - 0 at `NO_DECAL_BODY` at every level.
     - Each level's lit set contains the one before's.
     - Each level adds lit samples on a 64³ grid.
     - Symmetric in v.
2. **The shader.**
   - The masks join the decal hook; `uAccent` and `uAccentColor`; `setAccent`.
   - Unit tests:
     - The material's program key is unchanged.
     - `setLivery` moves the accent colour.
     - A merged rival keeps its accent uniform.
3. **Wiring behind `hangar`.**
   - `addShip` sets each ship's level when `hangar` is on, else 0.
   - The preview shows the shown loadout's level.
   - e2e: a Legend race with `hangar` on has rivals at level ≥ 2 and the player's level matching `accentLevel`; with `hangar` off every level is 0; `programs()` mid-race is unchanged from the start.
4. **Checks.**
   - `perf-desktop --audit`, 8-ship Neon Bay, with `hangar` off and on: draw calls equal, p95 within noise.
   - Shots `docs/v2/shots/g3/`: each chassis at levels 0–3 in the garage and in the race chase camera at Med and Low.
   - The PR, stacked on G2. **Stop here for the owner's approvals.**
5. **After the owner approves** (G1's and G2's looks and garage gates; G3's race look and race gate):
   - **Commit "hangar on":** `FEATURE_DEFAULTS.hangar = true`. Update the URLs in the specs that name it.
   - **Commit "remove the hangar flag and the old garage":**
     - Delete `Garage.tsx`'s screen and its CSS block.
     - Delete the `UI.tsx` branch; `hangar` leaves `FEATURE_NAMES`.
     - Port `garage.spec.ts`, the garage half of `touch.spec.ts` and `items.spec.ts` to the new screen with the same intent, keeping every assertion. Tabs become UPGRADES · PAINT · ITEMS; the ENGINE tab becomes the ENGINE chip; the SHIP tab becomes the switcher. Write down each mapping in the PR.
     - `check-size`: the `G` line's limit becomes 8 KB.
   - `npm run codebase`. Mark §G ✅ in this file and in NEXT_SESSION.

**G3 done when:**
- [ ] Tests green and CI green. Race draw calls and programs unchanged with `hangar` on. *(Tests green; draw calls equal off and on, per category; no program compiled mid-race in the e2e; CI on the PR.)*
- [ ] **The owner approves the accent lines' look in races** (every chassis; a race against Legend rivals).
- [ ] **Race fps, both devices:** 8-ship Neon Bay with every chassis in the field. `hangar` off (the baseline) and on, same build. 60 fps, and p95 ≤ the baseline + 1 ms.
- [x] `hangar` on, then removed with the old garage. The ported e2e are green with nothing loosened. App JS ≤ 440.9 + 8 KB. *(Step 5: 448.0 KB, G +7.1 KB of 8.)*

**G3 as built, steps 1–4 (2026-12-08):**

- **Branch and base.** `v2/g3-hangar-accents`, from `v2/g1-hangar-layout` after G2's PR (#60) merged into it. #59 (G1) had already merged into `main`, so #60 landed on G1's branch and **G2 is not in `main`**. G3's PR therefore targets `main` and carries G2's eight commits. One commit per step; step 4 is three commits (the QA tier, the mask tuning, the docs and shots).
- **Levels** (`graphics/shipAccents.ts`, `accentLevel`): the sum of the five slots' tiers, 0–1 → 0, 2–5 → 1, 6–10 → 2, ≥ 11 → 3, as decision 16 says. `RIVAL_FITS`: Rookie 0, Pilot 1, Ace 2, Legend 3.
- **The shader:**
  - `livery_primary`'s decal hook gains `uAccent` (int) and `uAccentColor` (the livery glow). After `#include <emissivemap_fragment>`: `totalEmissiveRadiance += uAccentColor * 1.6 * mzAccent(vBody)`.
  - The uniforms are shared `{ value }` objects, so `setAccent` and `setLivery` change no program. The key stays `mz-livery-decal` at every level: one program for every ship.
  - `mzAccent` returns at once at level 0 (a uniform branch), so `hangar` off and Rookie rivals cost one comparison per fragment.
  - `AssembledShip.setAccent(level)` and a read-only `accent`. `ShipModel.assembled` is public (the debug readout).
- **Wiring** (behind `hangar`):
  - `GraphicsSystem.accentLines` is set from the flag by App. `addShip` sets each assembled ship's level from its loadout, else 0.
  - `ShipPreview` takes `{ accents }` and sets the **shown** loadout's level, so a preview shows the next step.
  - Debug: `__machzero.accents()` lists each ship's id, player flag and level.
- **The masks, tuned by the look check.** The spec's starting numbers assumed w = 1 is the deck top. Measured on all six chassis, w spans the whole body box (fins and canopy included), so:
  - the decks sit near **w 0.4–0.65**, the side walls between **0.05 and 0.5**, and the belly below;
  - the spec's chine (w 0.48–0.52) lit **whole decks and nacelle tops** at mid-height;
  - the spec's spine (w > 0.85) reached only fin tips.

  The masks now also take **`up`**, how much the surface faces up or down: |n.z| of the face normal in body coordinates. The GLSL gets it from `cross(dFdx(vBody), dFdy(vBody))`, taken before any branch on a non-uniform value. A surface with `up` ≥ 0.5 is a deck (about 30° of real slope, the body being about three times wider than tall); below that it is a wall.
  - **Level 1, chine:** walls, w 0.35–0.39 (a height every chassis has walls at), u 0.12–0.88.
  - **Level 2, spine:** decks above w 0.35, |v − 0.5| < 0.02, u 0.15–0.9.
  - **Level 3, tail band:** walls, u 0.06–0.1. Across a flat rear deck it read as a pale patch.
  - **Level 3, chevrons:** decks above w 0.35, u 0.8–0.92, centres 0.84 and 0.89, sweep 0.5, half-width **0.02** (0.012 barely showed).
  - Every mask still needs u ≥ 0.06, so it is 0 at `NO_DECAL_BODY`.
  - The TS twin `accentMask(u, v, w, level, up)` is the tested truth; the GLSL mirrors it.
- **QA tier.** An autopilot race has no profile, so its rivals were always Rookie (level 0, where the shader returns early). Two additions:
  - `?tier=rookie|pilot|ace|legend` forces the rivals' tier for the page load (not saved).
  - `perf-desktop`'s race mode passes `--tier` and `--features`.
- **Race perf** (`node scripts/perf-desktop.mjs --audit --tier legend --features <f> --quality high,med,low --seconds 20`, 8-ship Neon Bay, the player Stock (level 0) and seven Legend rivals (level 3), this container's SwiftShader):

  | Preset | `hangar` | fps | p50 ms | p95 ms | p99 ms | draw calls (min / median / max) | triangles | audited race frame |
  |---|---|---|---|---|---|---|---|---|
  | High | off | 1.4 | 633.2 | 716.6 | 1016.7 | 147 / 154 / 163 | 186k | 160: ships 106 (chassis 51, parts 27, fx 28), shadow pass 27 |
  | High | **on** | 1.7 | 600.0 | 683.3 | 866.6 | **147 / 154 / 163** | **186k** | **160**, the same split |
  | Med | off | 1.8 | 550.0 | 616.6 | 1000.0 | 147 / 154 / 163 | 155k | 160: the same split as High |
  | Med | **on** | 1.8 | 550.0 | 666.6 | 816.5 | **147 / 154 / 163** | **155k** | **160**, the same split |
  | Low | off | 5.9 | 166.6 | 200.0 | 366.6 | 124 / 131 / 154 | 152k | 153: ships 101 (chassis 48, parts 15, fx 38), no shadow pass |
  | Low | **on** | 5.8 | 166.7 | 200.1 | 333.3 | **124 / 131 / 154** | **152k** | **153**, the same split |

  Draw calls, triangles and the per-category audit (chassis, parts, effects, shadow pass) are **identical** off and on; the accent lines are a shader term, not geometry. SwiftShader's fps (1–6) is a CPU fill rate and only says the two builds cost the same within its noise (two runs of the same `hangar`-off build moved Med p95 by 83 ms); **the 60 fps / p95 gate is the owner's, on both devices**.
- **Sizes** (`npm run size`): app JS **449.8 KB** gzip (425.3 KB in play), G2 449.0 KB; **G so far +8.9 KB of +12.0 KB** (G3 +0.8 KB); M6 frozen at +41.4 of 45 KB; Rapier 1,605.7 KB and `public/game` 1,577.4 KB, both unchanged.
- **Deviations from the plan:**
  - **The step-1 example "Mk III ×4 + Aero Mk III is 3"** contradicts the thresholds (sum 10 → 2). The thresholds win (decision 16 is the rule); the test says four Mk III and an Aero Mk III is still 2, and a Prototype Aero makes 3.
  - **The masks** (above): the `up` term, the chine's height, the spine's and chevrons' deck rule, the tail band on walls only, the wider chevrons. `accentMask` gained its fifth argument.
  - **`?tier=`** is new (QA only, like `?world=`).
  - The race e2e live in `hangar.spec.ts` ("accent lines"). They use a Classic pilot (no tutorial) at Legend with Mk II engine and booster and a Mk I hull (sum 5 → level 1), so the player's level is not 0.
- **Library facts checked** (Context7 is not available):
  - three r186's `ShaderLib.physical` fragment has `#include <emissivemap_fragment>` after `totalEmissiveRadiance` is declared. Read in `node_modules/three/src/renderers/shaders/ShaderLib/meshphysical.glsl.js`; the unit test runs the hook on that source.
  - The compiled program links in Chromium with no errors (`dFdx` / `dFdy` are core in GLSL ES 3.00, which three r186 always uses).
  - An int uniform from a shared `{ value }` object updates without a recompile: the e2e's `programs()` is the same mid-race, and the debug readout shows the level.
- **Tests:**
  - **Unit:** `shipAccents.test.ts` covers the thresholds, the rival fits, and the masks: 0 at `NO_DECAL_BODY` and at level 0, nested and adding, symmetric, every line, walls against decks, the GLSL constants. `ShipAssembly.test.ts` covers the uniforms, the key at every level, the colour following the livery, and a merged rival keeping the uniform. `ShipPreview.test.ts` covers the shown loadout's level with accents on, and 0 with them off. `__core.test.ts` covers `?tier`.
  - **e2e** (`hangar.spec.ts`):
    - with `hangar` on, a Legend race has rivals at level ≥ 2 and the player at its fit's level, holding through 4 s of racing with no program compiled;
    - with it off, every ship is at 0 and no program compiles.
- **Shots:** `docs/v2/shots/g3/`:
  - `garage-levels-real-fits.jpg`: each chassis at levels 0–3 from real fits (Stock; Mk II engine; Mk II engine, booster and stabilizer; Prototype ×4), pinned 3/4 view, stage only;
  - `garage-levels-lines-only.jpg`: the Prototype fit held, the level stepped 0→3, so only the lines change;
  - `garage-comet-L0-vs-L3.jpg` and `garage-bastion-L0-vs-L3.jpg`, full size;
  - `race-chase-{med,low}-hangar-{off,on}.jpg`: the chase camera 2.5 s after the start against Legend rivals. At race distance the lines are a small detail.
- **Owner's gates, still open:**
  - the accent lines' look, in the garage and in races, on every chassis;
  - race fps on both devices: 8-ship Neon Bay, `hangar` off as the baseline, then on, at 60 fps with p95 ≤ baseline + 1 ms;
  - G1's and G2's looks and garage gates.
  
  Then step 5: `hangar` on, the flag and the old garage removed, the e2e ported, the G line at 8 KB.

**G3 as built, step 5 (2026-12-09, branch `v2/g3-hangar-on`, from `main` after #61 merged):**

- **Go-ahead.** The owner merged #61 and asked for the next G work, which this step takes as the approvals step 5 waits on. The device gates (garage fps, race fps, the looks on both devices) are still the owner's to read, now on the shipping build.
- **Built in two parallel tracks**, then joined on one branch:
  - **Source:** `hangar` on, then the flag and the old garage removed, and the G line at 8 KB.
  - **e2e:** an agent in its own worktree, serving its own `dist/` on port 4174. It took the old specs assertion by assertion and ported what the Hangar spec lacked.
- **Commits:**
  1. **"hangar on":** `FEATURE_DEFAULTS.hangar = true`.
  2. **"remove the hangar flag and the old garage":**
     - `screens/Garage.tsx` is deleted, along with the 48 `ui.css` rules whose classes only it used, found and pruned with postcss. The shared pieces stay: dialogs, swatches, credits, items, titles, chips and tabs.
     - `UI.tsx` always shows the Hangar, and `hangar` leaves `FEATURE_NAMES`. An old `?features=hangar` link or `VITE_FEATURES=hangar,…` build still loads, since unknown names are ignored (a unit test checks this).
     - `ShipPreview` always stands in the hangar set and shows accent lines. Its options and the old plinth (ring and disc) are gone.
     - `GraphicsSystem.stagedPreview` and `accentLines` are gone, so every race ship gets its level.
     - The menu prewarm and LT / RT ship switch no longer check the flag.
     - `check-size`'s G line is 8 KB.
  3. `perf-desktop`'s usage examples drop the flag.
  4. **e2e:** `garage.spec` folded into `hangar.spec`, and no `hangar` left in any URL.
  5. **e2e:** `touch.spec`'s garage half on the Hangar, and `items.spec` on its ITEMS tab.
- **The e2e mapping** (old → new; the assertion-by-assertion table is in the PR):
  - `garage.spec`, buy / fit / paint / persist / race → `hangar.spec` "garage.spec ported" (G1), every step mapped.
  - `garage.spec`, GPU-memory cycle → `hangar.spec`'s cycle, which also runs a highlight and a fit moment on each ship.
  - `garage.spec`, render matrix → `hangar.spec`'s matrix, which gained what it lacked: the owned lists, the garage screen, Aero Prototype and engine Sprint 1b / 3b fitted, the preview model, and a World Tour race on each preset. Its timeout went from 240 s to 300 s for that race.
  - `touch.spec`'s garage half, rewritten in place: every tab and every slot chip is tapped with the 44-point check after each, an engine part is bought by taps, and the paint changes by a tap. The menu half is untouched.
  - `items.spec` runs unchanged on the Hangar's ITEMS tab; its race half (pick with the d-pad, use with Ⓨ) is covered nowhere else.
  - "accent lines: with hangar off, every ship is at 0" can't exist without the flag. It becomes "a Stock player against Rookie rivals is at level 0 everywhere", with the same assertions plus `accentLevel(Stock) = 0`.
  - No `expect` line was removed from a kept spec.
- **Unit tests of removed paths:**
  - "staged against unstaged" (`HangarStage.test.ts`) keeps its staged half: the stage's four meshes, no disc.
  - "with accents off, every fit shows 0" (`ShipPreview.test.ts`) is gone with the option.
  - The feature-flag tests now cover one flag and the ignored `hangar` name.
- **Sizes** (`npm run size`): app JS **448.0 KB** gzip (423.5 KB in play), **G +7.1 KB of 8.0 KB**; Rapier and `public/game` unchanged.
- **Gates:** typecheck; unit tests (1,356 passed, 4 skipped); build; size; the full e2e run (57 passed, 1 skipped: the 62 of #61 less `garage.spec`'s five, now in `hangar.spec`).

**Milestone G done when** SPEC §13.7 holds.

**Risks:**
- **Lines crossing the hull** when the ship turns freely. The poses keep the focused part toward the camera; the other lines stay faint.
- **A larger WebGL viewport on the iPhone** costs pixels. If the garage gate fails, cap the preview's pixel ratio at 2 (garage only) and record it.
- **Accent masks in body coordinates** sit differently on each chassis (as the decals do). They are tuned by screenshot. If the owner rejects a level on one chassis, add a per-chassis mask scale before G3 merges.
- **WebKit SVG writes:** G1's device check, with the fallback above.

---

## S — Scenery pass on the five 2.0 worlds (designed 2026-12-09; approved with #63, the defaults taken) — ✅ MERGED (#64, 2026-12-09; the look per world and the device gate are in `OWNER_CHECKS.md`)

SPEC §14 says what and why. This section is the how. The owner picked "more scenery, old worlds" on 2026-12-09 and approved this design by merging #63 (no notes, so the defaults below are taken: the chevron boards stay; today's lined props keep their order). **"As built" at the end of this section records what changed while building.** One PR, one session, branch `v2/s-scenery`. It is **presentation only**: any sim, track, hazard, save or economy test diff is a bug.

**Facts checked on 2026-12-09 (`main` at `b0775a5`):**
- **How scenery is drawn.** Each theme's `buildScenery` (`graphics/themes/<world>.ts`) builds a list of `PropInstance`s once per race. `PropInstancer` (`WorldTheme.ts`) makes one `InstancedMesh` per prop node and material role.
  - **A prop type costs one draw call per role, however many copies there are.** More copies cost triangles only.
  - Props cast no shadows and have no per-frame work. `frustumCulled` is off, so every instance is drawn every frame.
  - `setDensity` draws the first `count × fraction` instances of each mesh: 0.35 on Low, 0.7 on Med, 1 on High (`QualityManager`). Each theme shuffles its list so a fraction keeps a spatially even subset.
- **Why the near band is thin.** Every theme's `scatter` samples x and z uniformly over the track's bounding box plus a margin, then rejects points outside `[minClear, maxClear]` of the centre line. On a 4–5 km track in a 2–3 km box, few samples fall within 150 m of the road. Only the props that *line* the road (Sunset Mesa's pylons, Cryo Station's masts, Orbital Ring's ribs) are placed along it.
- **Props per distance band** (High; measured by building each theme's layout on its own track):

  | World | Track | Props | < 60 m | 60–150 m | 150–400 m | > 400 m | Within 150 m, per km |
  |---|---|---|---|---|---|---|---|
  | Neon Bay | 4,202 m | 67 | 2 | 12 | 33 | 20 | 3.3 |
  | Sunset Mesa | 4,358 m | 118 | 33 (pylons) | 21 | 38 | 26 | 12.4 |
  | Cryo Station | 3,653 m | 83 | 27 (masts) | 9 | 19 | 28 | 9.9 |
  | Jade Ruins | 4,873 m | 116 | 7 | 53 | 50 | 6 | 12.3 (plus 420 procedural trees) |
  | Orbital Ring | 4,934 m | 56 | 16 (ribs) | 3 | 19 | 18 | 3.9 |

  Neon Bay's procedural skyline (up to 950 boxes) starts 80 m out and is low near the road. Jade Ruins' trees reach to about deck height beside the road.
- **Draw calls today** (`node scripts/perf-desktop.mjs --audit --world <id> --quality high,low --seconds 12`, 8 ships, SwiftShader; counts, not frame times):

  | World | Scenery group (High / Low) | Whole frame (High / Low) | Triangles (High / Low) |
  |---|---|---|---|
  | Neon Bay | 22 / 22 | 171 / 149 | 183k / 132k |
  | Sunset Mesa | 19 / 18 | 166 / 143 | 182k / 131k |
  | Cryo Station | 17 / 18 | 163 / 146 | 162k / 141k |
  | Jade Ruins | 21 / 22 | **186** / 172 | **221k** / 164k |
  | Orbital Ring | 15 / 15 | 163 / 132 | 184k / 132k |

  The eight ships are about 117 of the calls on High. Jade Ruins is the heaviest frame.
- **How it looks today:** `docs/v2/shots/s/<world>-med-design.jpg`, the chase camera 4 s into a race at Med (plus Neon Bay's corkscrew at 12 s). On every world the road's sides are empty past the barriers out to the skyline.
- **Props today:** the world `props.glb` files are 35–78 KB (`check-assets` budget: 2.5 MB per world, 6,000 triangles per prop). The roles are `sandstone, chrome, dark, neon, foliage, ice, dust`; a theme maps each to a material, and `dark` falls through to its default. The props are built by `blender/props/build_props.py`. Blender here is the `bpy` module from PyPI through a small stand-in for the binary (as in X7). Rebuilt unchanged, the five files came out byte-identical then.

**Design decisions (proposed; the owner's approval settles them):**
1. **Near band first.** The new dressing goes within 150 m of the road, where it passes the camera fast. Skylines, set pieces, weather and effects stay as they are.
2. **Two placement tools, shared by all five themes** (in `WorldTheme.ts`, so the themes stop each carrying their own copy):
   - **`lineTrack(track, rng, { spacing, lateral: [min, max], sides, start, skip })`** returns posts along the road: one every `spacing` m (both sides, or alternating), at a lateral offset taken from the sample's `right`, skipping jump gaps, loops, pipes, rolled sections (Neon Bay's corkscrew: `up.y` < 0.8, as the pylons do) and the start straight unless asked. It returns the deck height there, so a post can stand on the ground and rise a set height above the deck, as the pylons do.
   - **`nearScatter(track, plan, rng, { count, clear: [min, max], footprint, taken })`** samples a distance along the track, a side and a lateral offset, then keeps the point only if `nearestTrack` agrees it is in `[min + footprint, max]` of *every* part of the track (so a crossing or a hairpin's other leg is respected). It skips points too close to anything in `taken`.
3. **Today's props do not move, on any preset.** Each theme builds its current list with its current random stream, unchanged. The new props come from a **second stream** (`track.seed ^` a new constant per world) and are appended after the shuffle. `PropInstancer` keeps each prop's own order, so a test can pin every existing prop's matrices before and after.
4. **Low keeps a rhythm.** Lined props are ordered by a stride (bit-reversed index, `strideOrder(n)`), so on Low (0.35) the road keeps an even post about every third pair and on Med every other one or so, never random gaps. New scattered props are shuffled as today's are.
5. **Nothing new within 26 m of the centre line** (the road is 28 m wide), nothing over the road, and nothing that moves. The corridor test checks each new instance at its scale.
6. **Every new prop:** at most 2 roles and at most 400 triangles, the world's style, vertex colours, a `neon` part taking the world's tints. All are built in `build_props.py`, listed in `check-assets.mjs` `WORLD_PROPS`, and use only roles the world's theme already maps.

**What each world gets:**

| World | New prop (roles, triangles at most) | Where | Count (High) | More of existing props | Calls added |
|---|---|---|---|---|---|
| **Neon Bay** | **`lamp_0`** streetlight: a chrome pole and a neon bar head (chrome, neon; 200) | `lineTrack`: a pair every 160 m at 30–36 m, rising 10 m above the deck | about 50 | Palms 14 → 22 each, with `nearScatter` at 35–150 m | +4 |
| | **`sign_0`** tall neon sign on a pole, a lit panel in a dark frame (dark, neon; 300) | `nearScatter` at 40–150 m | 24 | | |
| **Sunset Mesa** | **`boulder_0`** sandstone boulder (sandstone; 150) | `nearScatter` in clusters of 3–5, at 30–150 m | 60 | Cacti 18 → 26 each, with `nearScatter` at 35–150 m | +3 |
| | **`chevron_0`** corner board: a neon arrow on a chrome frame (chrome, neon; 100) | On the **outside of the tightest bends** (curvature over a threshold the build picks), 3–5 per bend at 30–34 m, facing the oncoming ships | 40 at most | | |
| **Cryo Station** | **`icerock_0`** ice shard cluster (ice; 200) | `nearScatter` at 30–150 m | 60 | Ice spires (`spire_1`) 14 → 20, with `nearScatter` at 45–150 m | +3 |
| | **`crate_0`** cargo container with a neon stripe (dark, neon; 120) | Small yards of 2–6 (stacked up to 2 high) by the domes and towers and with `nearScatter` at 40–150 m | 30 | | |
| **Jade Ruins** | **`lantern_0`** stone lantern post with a jade-glow lamp (sandstone, neon; 250) | `lineTrack`: alternating sides every 100 m (a post every 200 m each side) at 28–34 m, standing on a karst pillar like the columns (`lift`), the lamp at about deck height; the pillar comes from the existing outcrop rocks (no new call) | about 48 | Statues 10 → 14, with `nearScatter` at 30–60 m | **+2** |
| **Orbital Ring** | **`beacon_0`** nav beacon: a chrome spindle with a neon ring (chrome, neon; 150) | `lineTrack` with **loops and jumps included** (they float): a pair every 140 m at 26–32 m, 4 m above the deck, square to the road's `up` | about 70 | Modules and dishes +6 each, with `nearScatter` at 50–200 m, above and below the road as today | +4 |
| | **`cargo_0`** cargo pod (dark, neon; 300) | Drifting clusters of 3–4, with `nearScatter` at 40–180 m, 10–40 m above or below the road, at any attitude | 30 | | |

**Budgets (per world, every preset; a unit test reads them from `props.glb`):**

| | Neon Bay | Sunset Mesa | Cryo Station | Jade Ruins | Orbital Ring |
|---|---|---|---|---|---|
| Draw calls added (scenery group) | ≤ 4 | ≤ 3 | ≤ 3 | ≤ 2 | ≤ 4 |
| Scenery group after (High) | ≤ 26 | ≤ 22 | ≤ 20 | ≤ 23 | ≤ 19 |
| Triangles added on High | ≤ 25k | ≤ 25k | ≤ 25k | ≤ 15k | ≤ 25k |
| `props.glb` growth | ≤ 25 KB | ≤ 25 KB | ≤ 25 KB | ≤ 20 KB | ≤ 25 KB |
| Within 150 m, per km (High / Low) | ≥ 20 / ≥ 7 | ≥ 20 / ≥ 7 | ≥ 20 / ≥ 7 | ≥ 20 / ≥ 7 | ≥ 20 / ≥ 7 |

- **0 draw calls per ship. No new shadow casters. No per-frame work** (all static; the build adds nothing to `update`).
- **`public/game` grows by ≤ 120 KB in all; app JS by ≤ 3 KB** (the two helpers and the placement code; `check-size.mjs` gets an `S_BUDGET` line like G's).
- **Scenery build time:** `nearScatter` samples along the track, so it needs far fewer tries than today's box scatter. A unit test caps its tries at 40 per prop placed; the build session reports each world's `buildScenery` time on the container before and after.

**Build steps** (tests first, one commit each, every gate green before each push):
1. **The helpers.** `lineTrack`, `nearScatter`, `strideOrder` and a `sceneryBands(track, instances)` test helper (props per km by band), with tests: deterministic per seed; never within 26 m of any part of the track at the instance's scale; `lineTrack` skips jump gaps, loops, pipes and rolled sections unless asked; `strideOrder` keeps the gaps on Low within 1.5× the mean. **No theme changes yet.** Pin each world's current layout (a hash of every instance's prop and matrix) in a test, so later steps prove today's props did not move.
2. **The nine props** in `build_props.py` (one function each, as the existing ones), rebuilt with the PyPI `bpy`. The five `props.glb` files gain only the new nodes; the existing props keep their triangle counts (`check-assets`) and their placements (step 1's hashes). `check-assets.mjs` lists them; the roles and triangle caps above are checked.
3. **Neon Bay**, then 4. **Sunset Mesa**, 5. **Cryo Station**, 6. **Jade Ruins**, 7. **Orbital Ring**, one world per commit. Each commit carries:
   - the theme's new placements (second random stream, appended after the shuffle);
   - its rows in a new `graphics/themes/__tests__/scenery.test.ts`: the budget (draw calls from `props.glb` × roles, triangles, the bands on High and Low), the corridor, the old-layout hash unchanged, determinism;
   - before and after shots at Med and Low, at the same moment of the race (`docs/v2/shots/s/<world>-{med,low}-{before,after}.jpg`);
   - a `perf-desktop --audit` row (High and Low).
8. **Docs and the PR:** this section's as-built, NEXT_SESSION, CODEBASE (`npm run codebase`), sizes, the perf table, the owner's checklist.

**Done when:**
- [ ] Every world meets its row of the budget table on Low, Med and High, and the unit tests say so.
- [ ] Today's props are unchanged on every world and preset (the layout hashes).
- [ ] Sims, gameplay and e2e tests unchanged and green.
- [ ] **The owner approves each world's look** (the shots and the preview). A rejected world is tuned in a follow-up commit: counts, spacing or a prop's shape, within the budget.
- [ ] **Device gate:** an 8-ship race on Jade Ruins (the heaviest) and on Neon Bay (the largest change), on both devices, 60 fps, p95 ≤ 0.5 ms above the build before (`?perf=1`, as for X7).

**For the owner to settle with the approval (the defaults are in bold):**
- **Sunset Mesa's chevron boards:** they mark the tight bends, so they are a small readability aid as well as dressing. **Keep them**, or drop them for boulders only (then +1 call).
- **Today's lined props on Low** (the pylons, masts and ribs) thin out in random gaps, because they share the world's shuffle. Ordering them by stride, like the new posts, would give Low an even rhythm but moves which of them Low and Med draw. **Leave them as they are** (decision 3), or include them.

**Risks:**
- **Clutter at speed.** Props too close or too bright compete with the road and the ships. The 26 m rule and the shots at Med and Low guard it; the lamps' and beacons' neon uses the world's own tints at the existing neon strength, never brighter.
- **Triangles on the iPhone.** All new instances are drawn every frame (no culling). The budgets are small next to the ships (≤ 25k against about 180k), and the device gate is the check.
- **Hairpins and crossings.** A point near one leg of the road can be on the other leg's corridor; `nearScatter` checks the whole plan, not the sample it started from.

**As built (branch `v2/s-scenery`, base `main` at `1f10d78`):**

| World | Within 150 m per km, High (before → after) | Med | Low | Draw calls | Triangles added (High / Med / Low) | `props.glb` | New instances |
|---|---|---|---|---|---|---|---|
| Neon Bay | 3.3 → **26.2** | 2.4 → 16.2 | 1.0 → **7.4** | +4 | +9.2k / +6.2k / +3.3k | +6.7 KB | 48 lamps, 24 signs, 24 palms |
| Sunset Mesa | 12.4 → **34.4** | 8.9 → 22.0 | 5.0 → **11.7** | +3 | +4.7k / +3.2k / +1.7k | +5.7 KB | 20 chevron boards, 60 boulders, 16 cacti |
| Cryo Station | 9.9 → **36.1** | 6.0 → 23.5 | 3.3 → **12.0** | +3 | +8.1k / +5.7k / +2.8k | +6.2 KB | 60 ice shard clusters, 30 containers, 6 spires |
| Jade Ruins | 12.3 → **21.1** | 9.2 → 15.4 | 4.9 → **8.0** | +2 | +2.6k / +1.8k / +0.9k (plus 43 outcrop rocks) | +3.6 KB | 39 lanterns, 4 statues |
| Orbital Ring | 3.9 → **21.3** | 2.8 → 14.6 | 1.6 → **7.3** | +4 | +10.3k / +7.2k / +3.6k | +8.1 KB | 55 beacons, 30 cargo pods, 6 modules, 6 dishes |

`props.glb` grows by 30.3 KB in all. Every row is checked by `graphics/themes/__tests__/scenery.test.ts`.

**App JS: +3.7 KB gzip, over the designed 3 KB.** The owner raised `check-size`'s S line to 4 KB on 2026-12-10.
- **Measured against `main` at `1f10d78`** (458,707 bytes gzip), by building each side. Total app JS is 451.7 of 600 KB.
- **Where it goes:** the shared helpers (`lineTrack`, `nearScatter`, `strideOrder` and the rest) take about 1.5 KB. Each world's dressing takes 0.34 KB (Neon Bay) to 0.62 KB (Sunset Mesa).
- **Squeezing doesn't pay:**
  - a shared preamble for the five themes grew the bundle by 0.1 KB, since gzip had already folded the repetition;
  - dropping the test-only `sceneryLayout` saved 26 bytes.

  Fitting under 3 KB would have meant dropping whole features, such as Cryo Station's container yards and Sunset Mesa's chevron boards.

- **The helpers** (`WorldTheme.ts`): `lineTrack`, `nearScatter`, `strideOrder` and `takenFrom`, as designed. Additions:
  - **`LinePost.deckY`**: the road's height beside a post, using its raised edge on a banked corner. The lamps and lanterns are measured from it, so on a banked corner a lamp stays 10 m above the deck beside it.
  - **`lineTrack`'s `floating` option** and **`nearestTrack3d`**: floating posts (Orbital Ring's beacons) are checked for clearance in 3D, and only a blocked post is dropped, not its pair. Orbital Ring's loop sweeps about 30 m sideways as it climbs, so beside it one side of each pair is the loop's other half.
  - **`strideOrder`**: the plan's bit-reversed order left gaps up to 2.2× the mean on Low. It now spaces Low's share by arithmetic and fills Med's into the largest gaps. The test holds every n from 6 to 160 within 1.5× on Low and on Med.
  - **`WorldTheme.sceneryLayout`**: each theme exposes its prop layout for tests and tools. Building the scenery does not use it.
- **Today's props are pinned.** Each world's layout before §S is hashed in the test, and the new instances come after it from a second random stream. Neon Bay's skyline generator became a pure function (`skylinePlan`, so the signs can keep clear of its towers). Its output is pinned too, and is unchanged.
- **Deviations from the design tables, each to keep the 26 m rule or a count:**
  - **Neon Bay's lamps:**
    - a pair every **140 m at 33–37 m** (designed: 160 m, 30–36 m);
    - the arm reaches 5.5 m toward the road, and skipping the corkscrew left only 44 lamps at 160 m.
  - **Sunset Mesa's chevron boards carry their own pole** (stretched like the pylons, with the board modelled 1.6 m tall so it ends up about 4 m), instead of a `pylon_0` stilt.
    - Stilts would have been extra pylons after today's, and Low draws only the first 35% of the pylons, so Low would have shown boards without stilts.
    - Boards stand only where the road curves their bend's way: in a chicane, the next bend's side is not this bend's outside.
    - That leaves **20 boards** on 7 bends (designed: at most 40).
  - **Jade Ruins' lanterns at 31–35 m** (designed: 28–34 m).
    - Each pillar's edge (2.5 m) stays outside 26 m on the inside of bends.
    - Lanterns keep clear of the glyph panels, which leaves **39** (designed: about 48).
    - They glow in the world's two jade greens.
  - **Orbital Ring's beacons at 29–33 m** (designed: 26–32 m), since the neon ring reaches 2.2 m.
    - Stations at a rib are skipped, which leaves **55** (designed: about 70).
- **Extra copies of today's props** (palms, cacti, ice spires, statues, modules, dishes) come after today's in each prop's list. Low and Med therefore draw today's copies first, and the new ones show mostly on High. The Low numbers above come from the new prop types.
- **The road runs 72–116 m above each world's floor** (measured here). So:
  - **the props that line it rise from the floor to the deck:** Neon Bay's lamps, Sunset Mesa's boards, and Jade Ruins' lanterns on their pillars;
  - **Orbital Ring's beacons float beside it;**
  - **Sunset Mesa's boulders and Cryo Station's ice and containers lie on the floor,** about 80 m below the road. They read as ground detail streaming past below the road, not at eye level, and the owner judges that from the shots.
- **Flat features are closed solids** (`slab` in `build_props.py`). A quad added with both windings keeps only one face, and its facing would be left to chance.
- **The Blender here** was the PyPI `bpy` 5.2.0 module through a small stand-in for the binary, as in §X7. Rebuilt unchanged, the five `props.glb` files came out byte-identical first.
- **Shots and perf in one commit after the five worlds.** On this CPU-only container each set of shots takes about 40 minutes and blocks rebuilding, so the after shots of all five came from one build.
  - Shots: `docs/v2/shots/s/<world>-{med,low}-{before,after}.jpg`, 4 s into a race.
  - Earlier views from the design: `<world>-med-design.jpg`.

**Perf audit after** (`node scripts/perf-desktop.mjs --audit --world <id> --quality high,low --seconds 12`, 8 ships, SwiftShader; counts, not frame times; before is the table at the top of this section):

| World | Scenery group (High / Low) | Whole frame (High / Low) | Triangles (High / Low) |
|---|---|---|---|
| Neon Bay | 22 → 25 / 22 → 25 | 171 → 174 / 149 → 153 | 183k → 193k / 132k → 136k |
| Sunset Mesa | 19 → 21 / 18 → 21 | 166 → 169 / 143 → 147 | 182k → 187k / 131k → 133k |
| Cryo Station | 17 → 20 / 18 → 20 | 163 → 166 / 146 → 149 | 162k → 170k / 141k → 144k |
| Jade Ruins | 21 → 23 / 22 → 23 | **186 → 188** / 172 → 174 | **221k → 224k** / 164k → 166k |
| Orbital Ring | 15 → 18 / 15 → 18 | 163 → 166 / 132 → 146 | 184k → 194k / 132k → 138k |

- **Every world is within its draw-call budget.** The scenery group is counted from the grid frame.
- **A prop type off screen costs no call,** so the counts here can sit below the role totals in the test.
- **Orbital Ring's Low whole frame** is the race median, which moves with what is on screen. Its grid frame is 145, against +3 for the scenery.
- **Jade Ruins is still the heaviest frame.** Frame times on SwiftShader say nothing about a device, so the device gate is the owner's.

---

## BF — Beta feedback: the tutorial prompt, sound after an app switch, wall and low-energy sounds (designed 2026-12-11) — ✅ MERGED (#69, 2026-12-12; the device checklist and the owner's ear are in `OWNER_CHECKS.md`)

SPEC §15 says what and why. This section is the how. TestFlight beta testers reported three problems: the first-race tutorial prompts cover the ship on iPhones; the sound goes out after leaving the app and coming back; and hitting a wall makes no sound although it costs energy. The owner added a warning sound for when energy goes red. **The owner listened to the prototypes and picked scenario A (the metal grind and the klaxon), and took every recommended default (§BF.6), on 2026-12-11.** One branch, `v2/bf-beta-feedback`, one PR. It is **presentation only**: any sim, track, damage, economy or save diff (other than the new `silentModeSound` field) is a bug.

**Facts checked on 2026-12-11 (`main` at `279936c`):**

- **The tutorial prompt.** `Tutorial.ts` shows five prompts (steer, boost, airbrake, pit, item) in the first World Tour race of a new Rookie profile. The race is never paused. The prompt is `.mz-tutorial` in `HUD.ts`, with a SKIP button.
  - On touch screens (`html.mz-touch`), `hud.css` places it bottom-centre, 280 px wide, just above the touch strip (`bottom: calc(12px + 48px + 10px)` on short screens).
  - The chase camera puts the ship in the lower middle of the screen, so the prompt covers it.
  - Reproduced at 844 × 390 (iPhone 13) and 667 × 375 (iPhone SE), touch, `deviceScaleFactor` 2, in the steer prompt: `docs/v2/shots/b/tutorial-iphone13-today.jpg` and `tutorial-iphoneSE-today.jpg`.
- **The top-left corner.**
  - `.mz-pos` (the "3rd / 8" box) sits at top 2.2em, left 2.4em inside `.mz-race`, which is inset by the safe areas.
  - The lap box (`.mz-lapbox`) is top-centre, 22em wide; the minimap (`.mz-mapbox`) is top-right.
  - Measured at 667 × 375: the position box is 24, 22, 102 × 48 px. A 250 px prompt under it, at 31, 78, is clear of the ship and the road (`tutorial-iphoneSE-mock.jpg`, `tutorial-iphone13-mock.jpg`).
  - On the SE the mock's top-right corner (x up to 281, top 78) touches the lap box's bottom-left (from x 239, bottom 89), so the prompt's width or top must follow the lap box.
  - The emulation has no notch. A real iPhone 13 in landscape adds about 47 pt of safe area on the notch side, which `.mz-race` already absorbs.
  - Also bottom-centre, above the strip, and able to touch the ship: the DRAFT and WIND chips, the EMP warning, and the toasts. The toasts sit at 24% from the top (centre), clear of the ship. "LOW POWER" is a sticky toast.
- **How sound pauses and resumes** (`AudioEngine.ts`):
  - There is one `AudioContext`. `setAmbientSession()` sets `navigator.audioSession.type = 'ambient'`, which mixes with other apps' audio and obeys the ringer switch.
  - On `visibilitychange` to hidden, `hiddenHandler` pauses the race and the context is suspended.
  - On visible, the master gain ramps from 0 over `RESUME_FADE` (0.5 s) and `resume()` is called. Only if the state is not `running` once that promise settles are the first-input unlock listeners (`keydown`, `touchstart`, `touchend`) added again. `unlock` calls `resume()` and removes the listeners once the state reads `running`.
  - **Nothing else:** no `statechange` listener, no check that sound really flows, no handling of an interruption without a visibility change (a call, Siri, a timer alarm, Control Center, AirPods), and no way to rebuild the context.
  - The music (`MusicPlayer`) is buffer sources looping in the context: if the context runs, the music runs. `onContext(cb)` listeners build the music chain, the SFX bank and the voices when the context is created.
- **What WebKit does** (web search, 2026-12-11; WebKit bugs [240646](https://bugs.webkit.org/show_bug.cgi?id=240646), [237322](https://bugs.webkit.org/show_bug.cgi?id=237322), [264473](https://bugs.webkit.org/show_bug.cgi?id=264473) and Apple developer forum threads; reports differ by iOS version, so the device checklist is the judge):
  - WebKit exposes a non-standard `interrupted` state. After an interruption or a return from the background, the context can stay `interrupted`, and `resume()` can fail, even from a gesture, mostly in a `WKWebView` (our app), less in Safari.
  - The context can also read `running` while silent, with `currentTime` **not advancing**. That is the reliable test.
  - The workarounds reported: resume on `visibilitychange`; suspend, then resume; and close and recreate the context.
  - `audioSession.type`: `auto` acts as `ambient` in Safari. `ambient` mixes with other apps and is muted by the ringer switch. `playback` plays with the switch on silent but stops other apps' audio (Spotify).
- **Why the walls are silent** (`ShipController.applyWallContact`, `RaceSounds`):
  - Contact physics:
    - an impact (closing speed over `IMPACT_MIN_SPEED` 0.8 m/s) bounces at `RAIL_RESTITUTION` 0.35 and costs `RAIL_DAMAGE_PER_MS` 0.11 × `damageTakenScale` × closing energy (of `ENERGY_MAX` 100);
    - a slide drags at `WALL_SCRAPE_DRAG` 0.9/s and costs `WALL_SCRAPE_DAMAGE` 0.006 × tangential speed per second, so about 0.7 energy/s at 120 m/s.
  - The `ship:railHit` event `{ shipId, point, normal, intensity }`:
    - it is throttled to `RAIL_EVENT_INTERVAL` (1/15 s), forced only when the bounce is over `RAIL_EVENT_FORCE_SPEED` 8 m/s;
    - `intensity = clamp01(max(bounce / 40, 0.08 + 0.3 × tangent / 140))`, so a pure slide peaks near 0.38, and the closing speed itself is lost.
  - `RaceSounds.onRailHit` feeds `scrape = max(scrape, intensity × nearness)`, which decays at 5/s.
    - **The scrape voice** is looped white noise through a band-pass (Q 1.6, 900 + 3200 × scrape Hz) at gain `scrape × 0.32`: at most about 0.12. That is the same kind of noise as the wind voice (level 0.28 × (speed / top)², 350–2950 Hz), so the wind covers it.
    - **The impact one-shot** (`hit.rail`, v1: 0.2 s of low-passed noise plus a 120 → 45 Hz sine) plays only when `intensity > 0.35`, that is a bounce of about 14 m/s or more, at most every 0.15 s. Most glancing hits never play it.
  - Measured on the prototype mix (`docs/v2/sounds/b/13-scenario-TODAY.wav`, today's voices over the engine and wind at their in-game balance, RMS by segment): engine and wind −13.6 dB; **with the scrape −13.3 dB (+0.3 dB)**; with the low alarm −13.9 dB. You cannot hear either.
  - Other listeners of `ship:railHit`: haptics (the player, `intensity > 0.25`, light or heavy over 0.7), `Rumble.ts`, and the sparks in `GraphicsSystem`.
- **The low-energy warning today:**
  - The **alarm** is `alarm.energy` (v1: three 1200 Hz square pips, 90 ms each, level 0.09). It repeats every 1.1 s while driving below `LOW_ENERGY_THRESHOLD` (25%).
  - `ship:lowEnergy` fires once per race (`lowEnergyFired`, never re-armed). It shows a sticky "LOW POWER" toast and plays the alarm.
  - The **energy bar's** hue is `round(clamp(e / 60, 0, 1) × 130 / 4) × 4`: green at 60% and up, amber near 30%, red only near 0. It flashes (`low`) below 25% while racing. **At 25% the bar is orange, not red.** §M6.6 pairs every priority-0 warning with a visual twin (here, the flash).

**Prototype sounds:** `docs/v2/sounds/b/` (rendered by `render.mjs` there, in pure JS with no dependencies; SPEC §15.3 lists the files). Measured RMS by segment over the same engine and wind bed (−20.4 dB in these two mixes):

| Mix | Glance | Scrape | Slam | Low alarm | Critical |
|---|---|---|---|---|---|
| Today | +0.4 | +0.3 | +0.6 | −0.3 | −0.3 |
| A: metal and klaxon | +2.3 | **+6.5** | **+10.7** | +2.5 | +4.1 |
| B: synth and heartbeat | +2.2 | **+7.6** | **+10.6** | +0.9 | +2.9 |

(The alarms are short and tonal, so RMS undersells them. In the listening they cut through.)

### BF.1 The tutorial prompt goes top-left

**Design decisions (approved):**
1. **On every screen** (touch, mouse and pad alike; Q2), `.mz-tutorial` sits under `.mz-pos`, left-aligned with it: `top = pos.bottom + 8 px`, `left = pos.left`, no transform.
2. **Width:** `min(280 px, lapbox.left − pos.left − 12 px)`, at least 200 px. If 200 px does not fit, the prompt drops below the lap box instead (`top = lapbox.bottom + 8 px`), at up to 280 px. The text wraps; the font size stays.
3. **The placement is computed once** when a prompt shows, and again on `resize` and when the HUD size or the touch layout changes, from `getBoundingClientRect` of the two boxes. Never per frame. It sets two CSS variables on the element.
4. It **slides in from the left** (`translateX(−12px)` → 0, 0.25 s; none under reduced motion). The SKIP button stays a 44-point target.
5. **Mid-screen chips (Q3).** DRAFT, WIND and the EMP warning move from bottom-centre to just under the lap box (top-centre), where nothing else lives during a race.

**The geometry test** (`e2e/tutorialPlacement.spec.ts`):
- Viewports: 667 × 375 (SE), 812 × 375 (13 mini), 844 × 390 (13, 14), 932 × 430 (15 Pro Max), 1180 × 820 (iPad Air), 1280 × 720 (desktop, mouse).
- Each touch size runs at button sizes S, M and L, right- and left-handed.
- Each phone viewport runs twice: as is, and with `.mz-race` padded 47 px on one side and 21 px at the bottom (the notch and home indicator in landscape; the emulator has no `env()` insets).
- For each of the five prompts (forced through `__machzero.tutorial()`; the hook gains a `show(step)` for tests), assert:
  - 0 px of overlap with the lap box, the minimap, every touch button, the strip, the chips and the ship's on-screen box;
  - the whole prompt inside the viewport and the padded insets;
  - SKIP at least 44 × 44 CSS px.
- The ship's box comes from a new debug hook, `__machzero.shipScreenBox()`: the player hull's bounding box projected through the chase camera, read once.

### BF.2 Sound after an app switch

**Root cause (most likely first; the device checklist proves which):**
- (a) the context stays `interrupted` or `suspended`, and `resume()` without a gesture is refused, so the unlock listeners wait for a touch;
- (b) the context reads `running` but is silent, with `currentTime` frozen, so nothing re-arms at all;
- (c) an interruption without a visibility change (a call, Siri, an alarm, Control Center) is never handled;
- (d) a player using a game pad only has no touch or key event to unlock with: WebKit does not count pad buttons as a gesture.

Also, the race is paused on return by design, and the pause menu muffles the music (−12 dB, a 1.2 kHz low-pass). It is still playing, but a tester could hear that as "gone". It stays as designed (Q4).

**Design decisions (approved):**
1. **One recovery path, `AudioEngine.ensureRunning(reason)`**, called on:
   - `visibilitychange` to visible, `pageshow`, `focus`;
   - the context's `statechange`;
   - `navigator.mediaDevices`' `devicechange` (AirPods), where it exists.

   It runs these steps in order:
   1. If the state is not `running`, call `resume()`.
   2. **Heartbeat:** read `currentTime`, then read it again 300 ms later (one `setTimeout`, not per frame). Sound is healthy if it moved by at least 0.2 s.
   3. If it is not healthy, **arm the gesture unlock**: `touchend`, `pointerup`, `keydown` and `click`, once each. On the gesture: `suspend()`, then `resume()`, then the heartbeat again.
   4. If it is still not healthy, **rebuild**: `close()` the old context, build a new graph, re-run every `onContext` listener, and apply the master level with the usual 0.5 s fade.
   5. No more than **one rebuild per 10 s**. After two failed rebuilds, show a small "Tap for sound" chip (top-centre, 44-pt) that does steps 3 and 4 on tap.
2. **A rebuild loses nothing:**
   - `MusicPlayer` restarts the cue that was playing, at its loop position (`(now − loopStart) mod loopLength`), with a 1 s fade, using the rendered PCM it already keeps in `BufferCache`. No re-render.
   - `SfxBank` keeps its `AudioBuffer`s: in the Web Audio spec a buffer is not tied to a context, so the new context plays them. If WebKit disagrees on the device, the bank re-renders its presets, which it can do at load anyway.
   - The live voices (engine, wind, scrape, hum, ambience, rivals) rebuild through their `onContext` hooks, as at first start.
   - The volumes, the mono setting and the active ducks are re-applied from state, never read from the old nodes.
3. **The heartbeat also runs on every unpause**, so a context that went silent during the pause is caught before the race resumes.
4. **Game pad players (d):**
   - In the iOS app, a pad button runs `ensureRunning('pad')`, because in a `WKWebView` the app may allow playback without a gesture. The device checklist settles whether it works.
   - If it doesn't, the "Tap for sound" chip names the problem, rather than leaving silence.
5. **The ringer switch (Q1).** Today's `ambient` session goes silent when the iPhone's switch is on silent, which some testers will read as "no sound".
   - **A setting, "Sound in silent mode" (off),** in the Audio settings. On, it sets `audioSession.type = 'playback'`: the game plays with the switch on silent, and other apps' music stops while it plays. Off keeps today's `ambient`.
   - It is one new `settings.silentModeSound: boolean`, sanitized with a default (no `SAVE_VERSION` bump, as `haptics` was added). The type is set at build and again when the setting changes.
6. **No Capacitor plugin.** `visibilitychange` fires in the `WKWebView` on background and foreground. `@capacitor/app` is added only if the checklist finds a case the web events miss (Q5).
7. **Web (Safari on iPhone and iPad, desktop browsers):** the same path. Safari on iOS shares WebKit's behaviour; desktop browsers just resume.

**Tests:**
- **Unit** (`audioResume.test.ts`, with a fake `AudioContext` whose state, `currentTime` and `resume()` the test drives):
  - `interrupted` → `statechange` arms the listeners;
  - a frozen `currentTime` after `resume()` resolves → a gesture does suspend and resume;
  - still frozen → a rebuild, with every `onContext` listener called once more;
  - a music cue restarts at its loop position;
  - at most one rebuild per 10 s;
  - no timer runs while healthy;
  - `silentModeSound` maps to the session type.
- **e2e** (`e2e/audioResume.spec.ts`):
  - in a race, fake a hidden and a visible page (override `document.hidden` and dispatch the event);
  - make the context stuck (`resume` a no-op, `currentTime` frozen);
  - tap; assert that the context was rebuilt, the music bus has a source playing, and the engine voice has gain.
- **Device checklist** (the owner, on the iPhone and the iPad, TestFlight build). Do each of these in the menu, the countdown, a race and the pause menu, and note whether sound returns and how (by itself, or on the first touch):
  - home and back; lock and unlock; the app switcher;
  - Control Center down and up; a phone call or FaceTime; Siri; a timer alarm going off; a notification banner;
  - AirPods connected and disconnected mid-race;
  - the ringer switch on silent with "Sound in silent mode" off, then on;
  - the same in Safari on the web build.

### BF.3 Wall contact sounds

**Design decisions (approved):**
1. **The physics event carries what sound needs.** `ship:railHit` gains `impact` (closing speed into the wall at this contact, m/s; 0 for a pure slide), `slide` (tangential speed, m/s), `damage` (energy taken this step) and `side` (−1 wall on the ship's left, 1 on its right: the sign of `normal · right`).
   - `intensity` stays exactly as it is, so haptics, rumble and sparks are unchanged until step 7.
   - **The throttle no longer drops impacts:** an event is also forced when this step has `impact > 2` m/s and the last emitted event had none.
   - No new allocation: the numbers go on the payload object the event already builds.
   - The sims' results are unchanged; the sim tests prove it.
2. **Three impact tiers**, by `impact`. The starting thresholds below are tuned in step 0 from the sims, so that in a typical 8-ship race taps are common, knocks occasional and slams rare.

   | Tier | Closing speed | Sound (prototype `01`–`03`) | Haptic |
   |---|---|---|---|
   | Tap | 0.8–4 m/s | A short thump, a dull clang (2 partials), a light crunch; −9 dB | light |
   | Knock | 4–12 m/s | Thump, a 4-partial clang, a crunch, the energy zap; −5 dB | medium |
   | Slam | 12 m/s and up | Pitch-dropping thump, a full 7-partial clang (0.8 s ring), a heavy crunch, soft clipping, the zap; −1 dB | heavy |

   - Within a tier the gain scales with the closing speed. Each tier has **3 variants** (different seeds: clang pitch and partial phases) chosen in turn, so repeats don't sound identical.
   - At most one impact per ship every 0.08 s, unless the new one is a higher tier.
3. **The scrape loop replaces today's hiss: option A, the metal grind** (Q6; prototype `04-wall-scrape-A-metal.wav`, `scrape('metal', …)` in `render.mjs`). It is rendered once at load as a 2 s seamless loop by the preset code (`foldLoop`), then shaped live:
   - **The sound:**
     - noise through two resonant band-passes (the barrier ringing, about 1.6–3.4 and 3.3–5.5 kHz);
     - stick-slip chatter (a 20–55 Hz jittery pulse);
     - a low grind tone (70–140 Hz).
   - Option B (the synth grind, `05`) was not chosen.
   - **Live shaping:** playback rate 0.85–1.2 and filter cutoff follow `slide`; the level follows `slide` (attack 20 ms, release 120 ms after the last event); a **stereo pan of ±0.35 by `side`** (centred in mono).
   - **Sparks:** a separate crackle loop (band-passed clicks at about 5 kHz) whose level grows with the square of `slide`.
   - **Level:** full slide is +6 dB or more over engine and wind at 140 m/s (in `mixLevels.ts`; the offline mix test checks it).
4. **The energy-drain whine:** a square and sine pair through a 2.4 kHz low-pass with an 11 Hz tremolo.
   - Pitch: `260 + 900 × energy fraction` Hz, so it falls as the bar empties.
   - Level: the smoothed damage rate (50 ms), reaching full at 6 energy/s. Impacts add a short burst.
   - The player only. Oscillators run only while the level is above 0 (started on contact, stopped 0.3 s after).
5. **The wind dips while you scrape:** the wind gain × `(1 − 0.4 × scrapeLevel)`. The music does not dip (Q7).
6. **Rivals (Q8):** their impacts play at their distance (`nearness`), panned, priority 2, knock and slam only. No scrape loop for rivals.
7. **Haptics** follow the tiers (light, medium, heavy) instead of today's `intensity` test. While the slide is over 40 m/s, a light tick every 120 ms. They follow the `haptics` setting (scrape ticks: Q9). `Rumble.ts` uses the same tiers.
8. **The sound table:** `ship:railHit` maps to `wall.tap`, `wall.knock` and `wall.slam` (source `bf`, priority 1 for the player). The v1 `hit.rail` stays in `v1Sounds.ts` but is no longer played.

### BF.4 The health warning

**Design decisions (approved):**
1. **One meaning of "red."**
   - **Low:** below `LOW_ENERGY_THRESHOLD` (25%, unchanged).
   - **Critical:** below 10% (new `CRITICAL_ENERGY_THRESHOLD`, presentation only).
   - **The bar's colour** reaches full red at 25%: hue `round(clamp((e − 25) / 35, 0, 1) × 130 / 4) × 4`, green at 60%, amber at about 40%, red at 25% and below (Q10).
   - It flashes below 25% as now, and twice as fast below 10%.
2. **Sound:**
   - **Entering low** plays the **power-down sting** (`08`, a synth sweep down, 0.75 s) once, with the warning duck (−4 dB on the music).
   - **While low**, the **klaxon** repeats (Q6; prototype `09`, `klaxon(false)` in `render.mjs`): 880 → 660 Hz, a square and a triangle an octave down, 0.18 s each, every 1.2 s.
   - **While critical**, the **critical klaxon** (prototype `10`): 1175 → 880 Hz, 0.13 s each, every 0.6 s. It replaces the low alarm. (The heartbeat, `11` and `12`, was not chosen.)
   - The alarms are priority 0 and are not ducked by anything. Today's `alarm.energy` beeps are retired from play.
3. **Hysteresis:** the low state ends at 30%, the critical state at 13%. The sting re-arms only after 30%, so a ship hovering at the line does not chatter.
   - `ship:lowEnergy` keeps firing once per race for the "LOW POWER" toast, as now. The new tiers are read from the player's energy in `RaceSounds` and `HUD` (no new event, no allocation).
4. **Silence:** no alarm in the pit lane (energy is filling), while paused, during the countdown, after the finish, or once retired.
5. **Visual twins (§M6.6):**
   - the sting and low alarm: the bar's flash;
   - the critical alarm: a **red pulse at the screen edges** (a CSS vignette on `.mz-race`, its opacity pulsing in step with the alarm, at most 0.35; a steady 0.25 under reduced motion; Q11).

### BF.5 Budgets

- **App JS:** at most +3 KB gzip for all of BF (`check-size.mjs` gets a `BF` line, as S and G did). *Built at +7.5 KB; the owner raised the line to 7.5 KB on 2026-12-12 (see "As built").* **No new asset files:** every sound is rendered by code at load.
- **Load:** the new presets add at most 40 ms of render time on the container (timed in the build session on the container, as the M6 render times were). The scrape loops are rendered in the audio worker with the others.
- **Audio graph:** at most +6 nodes always present (scrape loop, sparks loop, their filters and the panner). The drain oscillators exist only during contact.
- **Per frame:** no allocation; the new voices use `ParamSender` like the others. The HUD computes the prompt placement and the vignette only on change, never per frame.
- **No sim, track, damage, economy or save diff**, except the new `settings.silentModeSound`.

### BF.6 Decisions (the owner, 2026-12-11)

The owner picked scenario A (`14-scenario-A-metal-klaxon.wav`) and took every recommended default:

| # | Question | Decision |
|---|---|---|
| 1 | Sound with the iPhone on silent? | A **"Sound in silent mode" setting, off** by default |
| 2 | Tutorial on iPad and desktop too? | **Yes, top-left everywhere** |
| 3 | Move the DRAFT, WIND and EMP chips off the ship? | **Yes**, under the lap box |
| 4 | The pause menu's music | **Keep it quieter and muffled** |
| 5 | `@capacitor/app` | **Only if the device checklist finds a gap** |
| 6 | Which sounds | **Scrape A (metal grind), alarm 1 (klaxon)** |
| 7 | Music dip while scraping | **No** |
| 8 | Rivals' wall hits | **Knocks and slams at their distance** |
| 9 | Haptic ticks while scraping | **Yes** |
| 10 | The bar fully red at 25% | **Yes** |
| 11 | Critical tier at 10% with the red edge pulse | **Yes** |
| 12 | "Intro run" | **The tutorial prompts in the first World Tour race** |
| 13 | Ship it as | **One PR** |

### BF.7 Build steps (tests first, one commit each, every gate green before each push)

0. **Measure.** A headless-sim audit script (`scripts/wall-audit.mjs`) over 20 races per world: the closing speeds, slide speeds and durations, and damage per contact, for the player's autopilot and the AI. Set the tier thresholds from it (taps the majority; slams under 5% of contacts) and record the table here. No game change.
1. **The tutorial placement** (BF.1) with `tutorialPlacement.spec.ts` and the `shipScreenBox` hook; the chips move under the lap box. Shots before and after on the SE, 13 and iPad.
2. **The resume path** (BF.2: `ensureRunning`, the heartbeat, the gesture step, the rebuild and its cap, the "Tap for sound" chip) with `audioResume.test.ts`.
3. **Rebuild-safe listeners:** the music restarts at its loop position; the SFX bank, voices and ducks rebuild from state. Plus `e2e/audioResume.spec.ts`. Then the `silentModeSound` setting in the Audio settings, with its sanitize test.
4. **The event payload** (BF.3 decision 1): `impact`, `slide`, `damage`, `side` and the forced impact emit. Tests: the payload values in scripted contacts (a 3, 8 and 20 m/s hit; a 120 m/s slide on each side); every sim's result hash unchanged.
5. **The impact tiers** (presets `wall.tap/knock/slam` with 3 variants each, the sound table, the spacing rule). The offline tests check: each tier's true peak, the loudness order tap < knock < slam, and that variants differ.
6. **The scrape (option A), sparks and drain**, the wind dip and the pan. The offline mix test renders the scenario of `14-scenario-…` through the game's own presets and levels and checks the +6 dB and +9 dB margins and −1 dBTP.
7. **Haptics and rumble** on the tiers, and the scrape ticks.
8. **The health warning** (BF.4): tiers with hysteresis, the sting, the klaxons, the silences, the bar colour and the critical vignette. Tests: a scripted energy curve (40 → 22 → 9 → pit → 35%) gives exactly one sting, the right alarm per tier, none in the pit, and the HUD classes in step.
9. **Docs, shots, gates and the PR:**
   - SPEC §15 and this section's "As built"; `npm run codebase`;
   - the PR body: the device checklist (BF.2), what to listen for, sizes, and the iOS build command;
   - stop for the owner.

**Done when:**
- every SPEC §15.4 criterion holds;
- the device checklist passes on the iPhone and the iPad;
- the owner approves the sounds by ear on the device;
- the testers' three reports are closed.

**As built (branch `v2/bf-beta-feedback`, base `main` at `1f1fd89`):**

- **Step 0, the audit** (`node scripts/wall-audit.mjs`, 20 races per world, 8 worlds, the player's autopilot and the AI together): closing speed into the wall per impact, m/s:

  | p10 | p25 | p50 | p75 | p90 | p95 | p99 | max |
  |---|---|---|---|---|---|---|---|
  | 1.91 | 4.30 | 8.37 | 14.22 | 40.09 | 51.75 | 63.05 | 147.77 |

  Contacts per world: Neon Bay 357, Sunset Mesa 211, Cryo Station 342, Jade Ruins 742, Orbital Ring 1,694, Tempest Spire 226, Cinder Forge 196, Abyss Line 221.
  - **The tiers move up from the design's 4 and 12 m/s:** tap under **10**, knock **10–54**, slam **54** and up (`core/wallTiers.ts`). That gives taps 58%, knocks 38%, slams 3.9% of impacts: taps the majority, slams under 5%, as the design asked. At 4 and 12 m/s, half of all contacts would have been knocks or slams.
- **Step 4, the payload:** 16 headless races (8 worlds × rookie and legend, one grid) give byte-identical standings, times, hazard counts, final energy and sim time before and after the step. The scripted hits (3, 8, 20 m/s; 120 m/s slides on each side) are in `PhysicsSystem.test.ts`.
- **The wall levels are set by balance, not by peak.** As first built, each wall sound sat under −1 dBTP at its own level, and the offline mix test failed: scrape −0.7 dB, slam +3.8 dB over engine and wind. At 140 m/s the game's wind bed is about 6 dB hotter than the prototype bed (−14.6 LUFS here). The owner chose scenario A's balance (2026-12-12):
  - the tiers +6.2 dB (tap 0.61, knock 0.96, slam 1.53; still 4 dB apart) and the scrape and sparks +7.6 dB (1.2, 0.6);
  - a slam now runs above full scale on its own, and the master chain (compressor, limiter, soft clip) holds it;
  - the per-sound −1 dBTP test gave way to the master's, as SPEC §15.4 states it.
- **Measured margins** (`e2e/wallMix.spec.ts`: Chromium's `OfflineAudioContext`, the game's presets, levels and master chain; engine and wind −14.6 LUFS):

  | Check | Needed | Measured |
  |---|---|---|
  | Scrape at a full slide over engine and wind | ≥ +6 dB | **+6.9 dB** (−7.7 LUFS) |
  | The quietest slam (54 m/s), loudest 400 ms | ≥ +9 dB | **+10.0 dB** (−4.6 LUFS) |
  | Master true peak with the loudest slam and the scrape | ≤ −1 dBTP | **−5.6 dBTP** |
- **The sound budget:**
  - The 14 BF presets take 1.46 MB of decoded audio. They get their own **`BF_SHARE` of 1.5 MB**, taken from the music cache (the owner, 2026-12-12), so the M6 presets keep their 3 MB test (2.86 MB). The scrape loop is 1.5 s and the sparks 0.5 s (designed: 2 s), and the three alarms render at 22.05 kHz (`PRESET_RATES`) to fit.
  - **Load: 29.6 ms** of render time on the container (budget 40). It was 81 ms until the impacts' decays and clang partials ran recursively, with the same sound to 7.5e-9.
- **Audio graph:** +3 nodes at race start (the scrape filter, its gain, the sparks gain) and +3 at the first wall contact (the panner and the two loops), so +6 in all, as budgeted. The drain whine's 9 nodes exist only while it sounds and stop 0.3 s after.
- **App JS: +7.5 KB gzip**, over the designed 3 KB. The owner raised `check-size`'s BF line to 7.5 KB on 2026-12-12, after measuring per step:

  | Step | 1 tutorial | 2 recovery | 3 rebuild-safe | 4 payload | 5 tiers | 6 scrape, drain | 7 haptics | 8 warning | fixes |
  |---|---|---|---|---|---|---|---|---|---|
  | KB | 0.6 | 1.1 | 0.5 | 0.1 | 1.7 | 1.7 | 0.2 | 1.1 | 0.5 |

  - The wall and alarm DSP ships twice, in the audio Worker and in the main-thread render fallback (1.4 KB each way).
  - The looks line (X4 onward) starts where BF's stops: `main` with BF merged (#69, 470,126 bytes).
- **The tutorial placement, as fixed by its spec's first run** (`e2e/tutorialPlacement.spec.ts`: 5 prompts × 6 screens × button sizes × hands × notch padding, 275 placements):
  - **Two slots.** The first is under the position box (or under the lap box when the room before it is under 200 px). The second is mirrored under the minimap, right-aligned, 160–240 px wide. The HUD lays out both and takes the first clear of every touch button. On a short phone with large buttons the left-handed cluster climbs the left edge to about 80 px under the position box, so there the prompt goes right. 240 keeps it in a phone's right third, out of the ship's lane.
  - **Placed from layout offsets**, not bounding rectangles: the position box's pop on an overtake (a scale) had moved the prompt.
  - **The chips keep to the lap box's width** (`--chips-w`), and the EMP warning is smaller on touch (it was 257 px against a 193 px lap box).
  - **It fades in.** The designed slide carried it 12 px past the safe area for a moment.
  - The HUD re-places it when the touch layout changes (hand, button size), on resize, and when a prompt shows.
  - Shots, touch, 2 s into the first race (the debug overlay hidden): `docs/v2/shots/b/tutorial-{iphoneSE,iphone13,ipad}-{before,after}.jpg`.
- **How the APIs were confirmed:**
  - **Web Audio:** browser runs in Chromium: `audioResume.spec` with a frozen context, `wallMix.spec` through `OfflineAudioContext`.
  - **WebKit's `interrupted` state and silent `running` context:** the design's web search (the WebKit bugs above). No iPhone here, so the device checklist is the judge.

## R21 — The MachZero 2.1 release: `expansion` on, iOS 1.2.0 (asked 2026-12-13) — 🟡 BUILT (branch `v2/r21-release`, PR into `main`, stacked on #66; waiting on the owner's QA pass and the merge)

The owner approved the three 2.1 looks with #66 ("66 is good", 2026-12-13) and asked for the release in the same
message, with the docs brought up to date and the safe library updates. §X is the content; this section ships it. The
pattern is M8d's.

**Decisions (taken here; the owner can reverse any of them in the PR):**
- **`expansion` turns on and the flag stays.** M8d removed its finished flags with their dead branches. This release
  keeps `expansion` as the switch back to 2.0's content (`?features=none`, or one default) in case the device pass
  finds a world that has to come out. Removing it, with the 2.0-only branches in the garage, the cups and the tour, is
  a small follow-up once 2.1 has been out a while.
- **Version 1.2.0** (`package.json`; `ios:sync` writes it to Xcode).
- **The balance pass changes nothing unless a target fails.** The tier matrix, the economy bands, the World Tour, the
  season, the Storm Cup and the parts guards already run over all eight worlds; they are re-run and recorded here.
  A failing target is tuned in `content/tiers.ts` or the track, never in the assertion (§0).
- **The release text and the one device pass** are in `RELEASE_2.1.md`: What's New for 1.2.0, TestFlight's What to
  Test, and a 16-item QA checklist. `OWNER_CHECKS.md` maps every owner check still open since §V to one of its items.

**Build steps (tests first, one commit each, the full gate before each push):**
1. `game/modes/__tests__/release21.test.ts` (red): a live-site save (v9, `expansion` off) under 2.1 keeps its
   credits, parts, records and trophies; the tour has eight worlds and Tempest Spire is open for a save that cleared
   Orbital Ring (and only it); a save part-way along sees the new worlds locked; the Storm Cup shows beside the Neon
   Cup and opens once Abyss Line is cleared; the hangar shows the Aero slot with the stock part fitted.
2. `FEATURE_DEFAULTS.expansion = true` (its own commit, so it can be reverted alone). The two e2e checks of 2.0's
   view ask for it with `features=none`; every other spec now runs as a player sees 2.1. (As built: the World Tour
   spec's new-profile menu line now reads "0 OF 8 WORLDS CLEARED", found by the gate.)
3. Version 1.2.0; `IOS_TESTFLIGHT.md`: a plain sync has 2.1.
4. Docs: `RELEASE_2.1.md`, `OWNER_CHECKS.md`, README for 2.1, stale statuses here (X4–X6, §G, §S, §BF), the header of
   `NEXT_SESSION.md`, `npm run codebase`.
5. Library updates within their major versions: Vite 8.4.2, Vitest 5.1.2, Preact Signals 2.12.0, fake-indexeddb
   6.2.9, and the Capacitor CLI 8.7.1 with its rimraf and glob (the dev tools' audit findings: cross-spawn, tar, uuid,
   glob, minimatch; `npm audit` was clean for the shipped code before and is clean for everything after). **Held:**
   three.js r187 (its notes could not be read from the cloud session, and a three.js minor can change how a world
   looks without failing a test: update it with a look check), Playwright 1.66 (the cloud session's browser matches
   1.63 only, so the e2e gate could not run on it; bump it with the CI image tag together), and the majors,
   Capacitor 9 and Preact 11 (their own PR and a device pass). The Capacitor runtime (`core`, `ios`) stays 8.5.3.
6. The balance pass: every sim re-run with the numbers recorded below.

**Done when:** the release test and every sim are green; the full gate passes with `expansion` on by default (so the
e2e suite plays 2.1); the sizes hold; the PR carries the QA checklist; #58 (turning `expansion` on with the
placeholder looks) and #24 (the November Grand Prix PR, whose work is on `main`) are closed.

**As built (branch `v2/r21-release`, 2026-12-13):**
- **The balance pass changed nothing.** Every sim is green with `expansion` on and the updated libraries (135 files,
  1,547 tests). M8d had already measured the economy over all eight tracks, and the numbers are the same to the credit:

  | Credits a race (mean of 8 tracks) | Mean | Tempest Spire | Cinder Forge | Abyss Line | Band |
  |---|---|---|---|---|---|
  | Pilot, stock | 800 | P3 720 | P4 520 | P2 980 | 650–1,000 |
  | Ace, stock | 286 | P8 200 | P8 200 | P8 200 | ≤ 450 |
  | Ace, Mk II kit | 359 | P6 370 | P7 270 | P4 680 | 250–600 |
  | Ace, Mk III kit | 706 | P5 510 | P4 680 | P2 1,280 | 550–900 |
  | Ace, Prototype kit | 970 | P5 510 | P3 940 | P2 1,280 | 750–1,150 |
  | Legend, stock | 271 | P8 260 | P8 260 | P8 260 | ≤ 400 |

  - The Rookie's first race on Neon Bay: P1, 1,000 credits.
  - The tier matrix's Pilot stand-in (unassisted, stock) finishes P2–P4 on every world, within 1% of the field's median
    time (Tempest Spire P3, 98.95 s against 99.37 s; Cinder Forge P4, 103.80 against 103.81; Abyss Line P2, 107.17
    against 107.91); the Rookie-assisted stand-in holds its band on all eight.
  - **World Tour:** a Rookie clears all eight worlds in eight races (P1 everywhere but Cryo Station and Cinder Forge,
    P2), each first clear paying 1,000 and opening the next.
  - **The Storm Cup** and **a Pilot season over both cups** run to the end headless; the medal times hold for the
    new worlds (dev 93.6 / 98.2 / 101.3 s; stock ×1.044 / ×1.051 / ×1.045).
- **No other change was needed** for 2.1 to be on: the tour, the cups, the championship and the hangar already read
  the flag, and a live-site save loads as `release21.test` says.

## CD — The cup draw: three random worlds, five laps each (asked 2026-12-13) — ✅ MERGED (#72, 2026-12-14)

The owner, after 2.1: "for the world cup, it should not be the same locations five times but 3 random locations for 5
laps". Asked and answered the same day: **three races of five laps** (World Tour and Time Trial stay at three laps);
the worlds come from **the cup's own list** (the Neon Cup from its five, the Storm Cup from its five); **a new draw
each time** a cup starts, saved with the cup so CONTINUE CUP keeps the same three.

**Decisions (taken here; the owner can reverse any of them in the PR):**
- **The draw.** Starting a cup (from the Grand Prix screen, or a season queuing its next cup) draws 3 different worlds
  from the cup's list in a random order, and that order is the cup's race order. `CupState.worlds` holds it.
  `content/cups.ts`: `CUP_RACES = 3`, `CUP_LAPS = 5`; a cup's `worlds` is now its pool, not its order.
- **Race length belongs to the race.** `RaceSetup.laps` (default `CONFIG.TOTAL_LAPS`, 3) goes to the RaceManager; the
  snapshot's `totalLaps` already carried it to the HUD's lap counter. The `race:lap` event now carries `laps`, so the
  FINAL LAP toast, its chime and the music's final-lap lift follow the race and not the constant. A lap record is per
  lap, so a 5-lap race can set one; Time Trial's 3-lap totals and medals are untouched.
- **Pay follows the distance.** A cup used to be 5 races of 3 laps; it is now 3 races of 5, the same 15 laps. A cup
  race pays its position's payout × laps ÷ 3 (rounded to 10), shown on the results as its own tally line
  ("5 LAPS ×5/3"), so a cup pays what it paid before and the economy bands do not move. The cup bonus and the
  champion bonus are unchanged.
- **Saves: no new version.** `worlds` is read when it is there; a cup saved by 2.1 or older has none and keeps its
  fixed order, cut to the three-race length where it can be: a cup in progress with *n* races done keeps the first
  max(3, *n* + 1) worlds of its old order (so no race done is lost and the cup ends as soon as it can); a season's
  finished cup keeps the worlds it raced. A save written by this build still loads in 2.1 (it ignores `worlds`).
- **What the screens say.** The Grand Prix card: "3 RACES · 5 LAPS · drawn from these 5", with the pool shown; the
  menu's CONTINUE CUP and the cup standings already read `cupRaces` (now 3) and the next world from the draw.

**Build steps (tests first, one commit each, the full gate before each push):**
1. This section.
2. Race length per race (`RaceManager.test`, `HUD.test`, the audio tests): a 5-lap race finishes after 5 laps, the
   HUD shows /5, the final-lap toast, chime and music lift come on lap 5. `RaceSetup.laps`.
3. Pay by distance (`economy.test`, `raceResult.test`): a 5-lap race pays ×5/3 and the tally adds up.
4. The draw (`GrandPrix.test`, `cupBooking.test`, `Championship.test`, the save tests): `newCup` draws 3 distinct
   worlds of the cup's pool with an injected random source, races them in that order and is done after 3; a saved cup
   keeps its draw; a legacy cup loads by the rule above. The App passes `CUP_LAPS` to a cup race's setup.
5. The screens and the headless sims (`cupSim`, `season.sim`), then the e2e: the cup specs read the draw from the save
   instead of a fixed order ("RACE 2 OF 3", the Storm Cup's three races); the championship fixtures carry draws.
6. Docs, `npm run codebase`.

**Done when:** a cup is 3 races of 5 laps on a fresh draw each time, CONTINUE CUP keeps it, every sim and e2e is
green, the economy means are unchanged, and the sizes hold.

**As built (branch `v2/cup-draw`, 2026-12-13):**
- **The draw** is `drawWorlds` (a partial Fisher–Yates shuffle) in `GrandPrix.ts`; `newCup` and `bookCupRaceOn` take
  the random source, so the sims draw from a seeded `Rng`. 300 draws per cup in `GrandPrix.test` see every world of
  the pool first at least once and more than 30 of the 60 possible ordered draws.
- **Race length:** `RaceManager`'s sixth argument, `RaceSetup.laps` and `WorldRaceOptions.laps`; the sims' time cap is
  now 120 s a lap. Five laps on every world, measured headless with the player on autopilot:

  | 5 laps | Neon Bay | Sunset Mesa | Cryo Station | Jade Ruins | Orbital Ring | Tempest Spire | Cinder Forge | Abyss Line |
  |---|---|---|---|---|---|---|---|---|
  | Rookie | 171 s | 175 s | 145 s | 196 s | 201 s | 174 s | 182 s | 190 s |
  | Pilot | 165 s | 170 s | 142 s | 191 s | 195 s | 169 s | 177 s | 185 s |

  A cup is about nine minutes of racing, as five 3-lap races were. The e2e's autopilot budgets (`simulate(400)` and
  `simulate(600)`) cover the slowest.
- **Pay:** `racePayout(position, tier, laps)` (× laps ÷ 3, rounded to 10); three 5-lap races pay within 30 credits of
  five 3-lap races at every place and tier (`economy.test`). The economy sims race 3-lap World Tour races and are
  unchanged.
- **The tests that changed with the rule** (the rule changed, not the bar): the cup's "five races in world order"
  became "three drawn races in the drawn order"; the booking and season tests count `CUP_RACES`; the season-table
  tie-break tests keep 5-race cups (the arithmetic does not depend on length, and a season saved before the draw
  holds them); two save tests now expect the legacy rule's `worlds`; the e2e read the draw from the save.
- **Size:** app JS 467.8 KB gzip (+0.4 KB).

## HR — Hangar room: a bigger ship on the phone, lines on the parts (asked 2026-12-14) — 🟡 BUILT (branch `v2/hangar-room`, PR into `main`; waiting on the owner's look on the iPhone)

The owner, with an iPhone screenshot of the garage on PAINT (TITAN): "I need more room in the hangar to see the ship
for the garage. Fix the UI/UX where the ship gets seen more, the lines pointing to different parts track better for
the ship."

**What was wrong (measured at 852 × 393, the screenshot's iPhone in landscape):**
- **The lines missed the parts by the chip column's width.** In the compact layout the view sits in the stage's second
  grid column (95 px in), but the line overlay covers the whole stage and was given the view's coordinates. Every end
  dot landed 95 px left of its part: in the screenshot the ENGINE and BOOSTER dots float in empty space left of the
  ship. The wide and narrow layouts put the view at the stage's corner, so they were right; the e2e only checked that
  the ends fall inside the view.
- **The ship had little room:** a 537 × 191 view on UPGRADES and **537 × 121 on PAINT** and ITEMS (the panel takes
  55%), and the camera frames the ship for a tall view: the hull is about a third of the view's height, so ≈ 40 px tall
  on PAINT.

**Decisions (taken here; the owner can reverse any of them in the PR):**
1. **The lines are drawn in the overlay's own coordinates:** the view's offset inside the stage is measured with the
   chips and added to both ends. A line whose chip is hidden is hidden.
2. **PAINT and ITEMS on the phone (compact) go side by side:** the ship on the left (≈ 55% of the width, the full
   height under the header), the panel on the right, scrolling. Those tabs use neither the chips nor the bars, so they
   are hidden there (the bars come back on UPGRADES). The paint preview is what most needs a big ship.
3. **A short view frames the ship closer:** under 330 px high, the camera dollies in by up to ×1.5
   (`frameZoom(h) = min(0.4, 0.7 · ln(330 / h))` on the log zoom), so on the phone's UPGRADES the ship is about half
   again as big. Tall views (the iPad, the desktop) are unchanged. The poses and the player's pinch add to it as before.
4. **FULL VIEW:** a 44-pt button in the stage's top-right corner hides the bottom panel and the bars so the ship gets
   the whole screen under the header, chips and lines included; the button (now "back"), Ⓑ or Escape brings the panel
   back. It is there in the wide and compact layouts (the narrow layout scrolls). The Ⓑ chain becomes dialog → preview
   → full view → menu.

**Build steps (tests first, one commit each, the full gate before the push):**
1. This section.
2. The lines (e2e red first at 956 × 440 and 852 × 393: each visible line's end is its anchor on the page, within 1.5
   px; the line starts on its chip's edge).
3. `frameZoom` (`previewMotion.test`), and the camera uses it.
4. The layouts: PAINT and ITEMS side by side on compact; FULL VIEW. e2e: on PAINT the view is at least 60% of the
   window's height and the panel sits to its right; FULL VIEW makes the view at least 75% high, hides the panel, and
   Escape brings it back; 44-pt targets and no sideways scroll hold on every tab and in full view.
5. Screenshots before and after for the PR; docs.

**Done when:** the dots sit on the parts in every layout, the phone's PAINT view is several times taller, FULL VIEW
works by touch, pad and keyboard, and every gate is green.

**As built (2026-12-14):**
- **The lines** (`hangar/Callouts.tsx`): the view's offset inside the stage is measured with the chips and added to
  both ends of every line. The chips are measured again when the Hangar's entrance animation ends (`animationend` /
  `transitionend` on `[data-hangar]`): measured mid-animation, the wide layout's lines started 2.7 px off their chips.
  A chip with no size (hidden) gets no line.
- **The views at 852 × 393:**

  | Tab | Before | After |
  |---|---|---|
  | PAINT and ITEMS | 537 × 121 | 447 × 337, beside the panel |
  | UPGRADES | 537 × 191 | 537 × 191, framed closer |
  | FULL VIEW | — | 745 × 337 |

  `frameZoom(191)` ≈ 0.38, so UPGRADES shows the ship about 1.47× as big. At 1280 × 800 and on the iPad, nothing moves
  except the FULL VIEW button.
- **FULL VIEW** (`Hangar.tsx`, `hangar.css` "room for the ship"): `data-full` on the section; a 44-pt
  `[data-full-toggle]` button, `aria-pressed`, labelled "Full view of the ship" / "Show the panel". It is not in the
  narrow layout. Ⓑ and Escape leave full view before they leave the garage.
- **Tests:**
  - e2e `hangar.spec.ts`: lines end on their parts within 1.5 px and start on their chips at 956 × 440, 852 × 393 and
    1280 × 800 (red first: 95 px and 2.7 px); "room for the ship on the phone" at 852 × 393 and 956 × 440, by touch.
    All 25 Hangar tests pass.
  - Unit: `previewMotion.test` covers `frameZoom`.
- **Screenshots** (`shots/hr/`, 852 × 393, before on the left): `paint-before-after.jpg`, `lines-before-after.jpg`
  (BOOSTER posed), `upgrades-before-after.jpg`, `full-view.jpg` (COMET and TITAN).

## GD — Ghost duels: race a friend's ghost (asked 2026-12-18) — 🟡 BUILT, IN REVIEW (branch `v2/ghost-duels`; the review in `GD_REVIEW.md` is done, see §DP; one PR into `main` with §DP)

The owner picked phase 1 of `PVP.md`: "Build ghost duels". You finish a Time Trial, tap **CHALLENGE**, and send your
best ghost on that track to a friend. They open it in MachZero, race it, and can send theirs back. No server, no
accounts: the ghost (§M8b) is already a pose recording that plays back the same on every device.

**Decisions (taken here; the owner can reverse any of them in the PR):**
1. **The duel file** (`.mzduel`, `game/ghost/duel.ts`): the bytes `MZDUEL`, a version byte (1), a uint32 card length,
   the card as JSON, then the ghost exactly as `encodeGhost` writes it. The card: `pilot` (the profile's name),
   `badge`, `chassisId`, `livery` (primary, secondary, glow), `trackId`, `totalTime`, `lapTimes`, `app` (the app
   version that wrote it). 21–31 KB. No compression (`CompressionStream` needs iOS 16.4; the app runs on 15).
2. **It is checked like any outside input.** A file is refused, with a reason the player sees, when:
   - it is not a duel, or is truncated;
   - its version is newer;
   - it is over 400 KB;
   - its track or chassis is unknown;
   - the card and the ghost disagree (track, chassis, time, laps);
   - its laps are not 3, or do not add up to the total within 0.05 s;
   - the total is outside 20 s–20 min;
   - the samples do not cover the total within 1 s;
   - the box is over 5 km.

   The pilot's name goes through `cleanName`, and the colours are clamped to 24 bits. There is **no speed check**: a
   respawn after a fall is a legal jump in the poses. Between friends a hand-edited file is not worth more.
3. **One rival per track, per phone** (`GhostStore` database version 2, new object store `rival`, key `trackId`, the
   duel file as the value). A new import for the track replaces the old one. Rivals are not per profile, so a family
   sharing a phone shares its rivals. They are not in the save file and are never exported.
4. **Racing the rival:**
   - The rival is a third Time Trial ghost (`kind: 'rival'`): magenta (`0xff4fd8`), white in colour-blind mode, with a
     name tag over it like the DEV tag. Its ring on the minimap uses the same colours.
   - While a rival is in the race, the HUD's target and splits are measured against the rival, not your best. The
     target row reads `vs NAME` and the rival's time.
   - The rival toggle (`settings.ghosts.rival`, default on) sits next to the two ghost toggles.
   - The world must be unlocked, as for any Time Trial. A rival on a locked world is kept, and its row says what
     opens it. Medals and credits work as in any trial: the rival changes nothing about pay.
5. **The result:** under the gap to your best, a duel line: `▲ YOU BEAT NAME BY 1.23 S`, `▼ NAME WINS BY 0.42 S`, or
   (a DNF) `NAME WINS`.
6. **Sending** (`platform/duelShare.ts`):
   - **CHALLENGE** on a Time Trial's results sends your best ghost on that track (this run, if it was the best).
   - On iOS it opens the share sheet (AirDrop, Messages, Mail, Files) through `@capacitor/share`, with the file written
     to the cache by `@capacitor/filesystem`.
   - On the web it uses the Web Share API with the file where the browser can share files, otherwise it downloads the
     file.
   - The message: "Beat my 1:23.45 on Neon Bay in MachZero".
   - The native plugins are loaded only on iOS, so the web bundle doesn't grow.
7. **Receiving:**
   - **IMPORT DUEL** on the Time Trial screen opens a file picker (on iOS: Files, where AirDrop and saved attachments
     land).
   - On iOS a `.mzduel` also opens MachZero straight from AirDrop, Messages, Mail or Files. Info.plist declares the type
     (`com.ncstatepack16.machzero.duel`, exported, conforming to `public.data`), and `@capacitor/app`'s `appUrlOpen`
     (and `getLaunchUrl` on a cold start) hands the file to the same import.
   - After an import a dialog says whose ghost it is, the track and the time, with **RACE NOW** (the world unlocked) or
     the lock line, and **LATER**. A refused file says why.
   - Each Time Trial row shows its rival (`vs NAME · 1:23.45`).
8. **Not in this milestone:** pass-and-play ("hand over" the phone with each run as the next target, PVP.md D). It
   needs a driver name per run, which a single profile does not have. It is the natural next step.

**Build steps (tests first, one commit each, the full gate before the push):**
1. This section.
2. `duel.ts`: `encodeDuel` / `decodeDuel` and every refusal above (unit, red first).
3. The rival store: `GhostStore` version 2 with `rival`; an upgrade from version 1 keeps the best ghosts (unit, with
   fake-indexeddb).
4. Racing the rival: `'rival'` through `GhostFrame`, `RaceSession`, `GhostShips` (colour, tag), `Minimap`, the HUD
   (target, splits, tag), `settings.ghosts.rival` (schema sanitised, default on), the result's duel line. Unit tests:
   splits against the rival, the duel line, the setting. e2e: a duel imported through the debug hook races as three
   ghosts and the result names the rival.
5. Sending and receiving: CHALLENGE, IMPORT DUEL, the import dialog, the rival on each row, `duelShare.ts`, the iOS
   plugins, Info.plist, `appUrlOpen`. e2e: run a trial, CHALLENGE downloads a `.mzduel` (the web fallback); on a fresh
   profile IMPORT DUEL takes that file, RACE NOW races it, and the result names its pilot. A refused file shows its
   reason. 44-pt targets by touch.
6. Docs (this section's "As built", `PVP.md`, `IOS_TESTFLIGHT.md`: run `ios:sync` for the new plugins), screenshots,
   CODEBASE, the PR.

**Done when:** a duel file goes from one profile's CHALLENGE to another's IMPORT DUEL and races, by touch and pad; a bad
file is refused with its reason; and every gate is green. **On the owner's iPhone** (the device check in the PR):
AirDrop a duel to a second device, open it in MachZero, race it, and send one back.

**As built (2026-12-18):**
- **Files:**
  - `game/ghost/duel.ts`: the format, `duelCard`, `decodeDuel` with its eight refusals and `REFUSAL_TEXT`, and
    `duelFileName` (`neon-bay-VEGA-1m23s45.mzduel`).
  - `save/GhostStore.ts`: version 2, `getRival`, `putRival` and `rivals`.
  - `native/duelShare.ts`: `shareDuel`, `listenForDuelFiles`, `readPickedFile` and `isDuelUrl`.
  - `App`: `rivals`, `duelNotice`, `importDuel`, `receiveDuel`, `duelFile` and `challenge`.
  - `TimeTrial.tsx`: the rows' rival line, IMPORT DUEL and `DuelDialog`.
  - `Results.tsx`: `ChallengeButton` and `DuelLine`.
  - The rival kind through `GhostKind`, `GhostShips` (`rivalTag`), `Minimap`, `GraphicsSystem.rivalTag` and the HUD
    (`TrialHud.rival`, `placeTag`).
- **Sizes:**
  - A Neon Bay duel is 25.8 KB.
  - App JS as `check-size` counts it: 469.3 → 477.2 KB gzip of 600 (+7.9 KB). Of that, +3.2 KB is the main bundle
    (the format, the dialog, the share code). About 4.7 KB is the three plugins' small chunks (`esm-*`, `web-*`). The
    app loads those only in iOS (a dynamic import behind `isNativePlatform`), and the web build never fetches them,
    but the script counts them as app JS. Whether to count them as on-demand is the owner's call (`GD_REVIEW.md` F4).
- **iOS:**
  - `@capacitor/share` 8.0.3, `@capacitor/filesystem` 8.1.6 and `@capacitor/app` 8.1.2, pinned like haptics.
  - `npx cap sync ios` rewrote `CapApp-SPM/Package.swift` (committed) and nothing in the Xcode project.
  - Info.plist declares `com.ncstatepack16.machzero.duel` (exported, `public.data`, `.mzduel`), a Viewer document
    type for it (`LSHandlerRank` Owner), and `LSSupportsOpeningDocumentsInPlace` false, so iOS copies an opened file
    into the app's Inbox before `appUrlOpen` hands over its URL.
  - In the app, IMPORT DUEL's picker has no type filter: some iOS pickers grey out files they can't match to a
    declared type.
- **Two findings while testing:**
  - The first input on a results screen only finishes the tally, so the e2e waits for `[data-results-done]` before
    pressing a button, as the other trial tests do.
  - Playwright's `setInputFiles` silently drops a file whose path has non-ASCII characters (§ in the test's output
    folder), so the e2e reads the downloaded file back as bytes.
- **Tests:**
  - Unit: `duel.test` (12), `GhostStore.test` rivals (5), `duelShare.test` (3), `HUD.test` (the duel's TARGET,
    splits and tags), `GhostShips.test` (colours, the rival tag), `TimeTrial.test` (`duelLine`), `SaveStore.test`
    (the toggle).
  - e2e `duel.spec.ts`:
    - A rival races as the third ghost.
    - CHALLENGE → download → a second profile's IMPORT DUEL → RACE NOW → the duel line, and the file sent back
      carries the new name.
    - A refused file, and Escape closes its dialog.
    - A duel on a locked world is kept.
  - `touch.spec.ts`: IMPORT DUEL, both dialogs and CHALLENGE are 44-point targets.
- **Screenshots** (`shots/gd/`, 852 × 393): `import-dialog.jpg`, `trial-rows.jpg`, `race-rival.jpg` (VS VEGA on
  TARGET, the rival's tag), `results-duel.jpg` (the duel line and CHALLENGE), `refused.jpg`.
- **Review fixes (2026-12-19, `GD_REVIEW.md`):**
  - F1: `GhostStore` waits for an upgrade blocked by another tab (`BLOCKED_WAIT_MS`), keeps ghosts in memory only
    meanwhile, writes them when the upgrade goes through, and closes on `versionchange`.
  - F2: `listenForDuelFiles` handles each URL once and deletes the Inbox copy after reading it.
  - F3: the session key is `app/sessionKey.ts` and includes the trial's rival.
- **Not done here, done in §DP:**
  - Pass-and-play (decision 8) is party mode, §DP.5.
  - IMPORT DUEL sat under the eight track rows on the phone; it is in a bar above them now (§DP.4).

## DP — Duels and Party: finish PvP phase 1 (asked 2026-12-22) — 🟡 BUILT, IN REVIEW (branch `v2/ghost-duels`, one PR into `main` with §GD)

The owner picked "Duels and Party": finish phase 1 of `PVP.md` as one release-ready PR on top of ghost duels. Four
parts: the rest of `GD_REVIEW.md`, managing rivals, IMPORT DUEL where people see it, and pass-and-play party mode
(`PVP.md` D). Still no server and no accounts.

**Decisions (taken here; the owner can reverse any of them in the PR):**
1. **The review's second look** (`GD_REVIEW.md`):
   - A fuzz test of `decodeDuel`: thousands of seeded mutations of a good file (flipped bytes, truncations, a
     changed card length, cards edited as JSON). It never throws, and an accepted file still passes every rule.
   - The Time Trial dialog sets `inert` as an attribute (`toggleAttribute`), not the property. iOS 15.0–15.4 has
     no `inert` property, so the property was only a JS field there and the pad could leave the dialog. `nav`
     reads the attribute, and the backdrop already blocks touches. Preact's `inert={…}` (Hangar, map) already
     falls back to the attribute.
   - The share sheet's file goes in `Cache/duels/`, and that folder is emptied before each share. The previous
     file stays until the next share, because AirDrop may still be reading it when the sheet closes.
2. **Two name tags never overlap.** When the DEV tag and the rival's tag would overlap on screen, the rival's tag
   moves up above the DEV tag (`separateTags` in the HUD, a pure function). A fixed taller offset would still
   overlap when the ghosts sit at different distances.
3. **Rivals stay per phone** (§GD.3) and get managed:
   - **RIVALS** on the Time Trial screen (shown when there is at least one) opens a dialog with one row per
     rival: world, pilot, ship and time, then **RACE** (an unlocked world) and **REMOVE**.
   - REMOVE asks once ("REMOVE VEGA?" YES / NO). `GhostStore.deleteRival(trackId)`, memory fallback included.
   - Whether rivals should be per profile is the owner's question in the PR.
4. **IMPORT DUEL where people see it:** IMPORT DUEL, RIVALS and PARTY move to a bar above the track list (they sat
   under eight rows on the phone). TIME TRIAL's line on the menu mentions duels and parties.
5. **Party mode (pass-and-play)** (`game/modes/Party.ts` for the rules, a pure module; `ui/screens/Party.tsx`;
   route `party`):
   - **Setup:** PARTY on the Time Trial screen opens it. It asks for:
     - a track (the unlocked worlds);
     - 2–8 drivers, each with a name field, 🎲 (`randomCallsign`, so a pad works without a keyboard) and ✕;
     - laps: **1 LAP** (the default, about 30 s a turn) or **3 LAPS**.

     Names go through `cleanName`. An empty name is refused with a line that says which one. Two drivers with the
     same name become `VEGA` and `VEGA 2`. On a pad, or in the iOS app, the fields start as callsigns, as on the
     new-pilot form. The first driver is the active profile's name.
   - **Turns:**
     - A board shows the standings and **PASS THE PHONE TO NAME**, then **START** (that driver's run).
     - Drivers go in order; a round is everyone once; rounds go on until **END PARTY**.
     - The standings are each driver's best time and the gap to the leader. A driver with no time yet shows "—".
     - After each run a line says how it went: "VEGA 1:23.456 · NEW LEADER", "ORION 1:24.010 · +0.554", or "VEGA
       · NEW BEST" (their own best, not the leader).
   - **The race** is a Time Trial run with one ghost:
     - The ghost is the leader's best run. It races as the rival: magenta, its name tag, "VS NAME" on TARGET, and
       the splits against it.
     - The first run has no ghost; TARGET reads **SET THE TIME**.
     - The leader racing their own ghost is fine: it is the time to beat.
     - The ghost toggles do not apply; the party ghost always shows.
   - **The ship** is the active profile's ship and assists for everyone (one phone, one hangar).
   - **Nothing is saved:** no credits, records, medals or best ghosts; the best-lap store is a no-op. The party
     lives in memory (an App signal) until END PARTY, a new party or closing the app.
   - **Pause:** RESTART runs the same driver again. QUIT goes back to the board with the same driver up (the run
     does not count).
   - **NEW PARTY** goes back to the setup with the same names, track and laps.
   - The session key includes the laps and the party flag, so 1 and 3 laps on one track are different sessions.
6. **Not in this milestone:** a separate ship per driver, saved party history, a party over the network.

**Build steps (tests first, one commit each, the full gate before the push):**
1. This section.
2. The review's second look: the fuzz test, `inert` as an attribute, the share folder (unit: the fuzz,
   `duelShareNative` for the folder; e2e: the existing duel dialog test still holds the pad in the dialog).
3. Tags apart: `separateTags` (unit), wired into the HUD.
4. Rivals: `deleteRival` (unit), the RIVALS dialog and the bar above the list (e2e: remove a rival; RACE from the
   dialog).
5. Party rules: `Party.ts` (unit: names, turns, rounds, leader, standings, gaps).
6. Party in the race: `App` (`startParty`, `partyRun`, `endParty`, `bookPartyRun`), the no-op records, laps, the
   HUD's SET THE TIME, the session key (unit: the HUD and the key).
7. The party screens: the setup and the board (e2e: a two-driver party by mouse; the second run races the first's
   ghost; nothing saved; pause QUIT keeps the driver up; touch 44-pt; a pad-only party).
8. Docs (As built, `PVP.md`, `NEXT_SESSION.md`, `OWNER_CHECKS.md`, `IOS_TESTFLIGHT.md`), screenshots, CODEBASE, the
   gate, the PR (GD and DP together).

**Done when:** two friends can play a party on one phone by touch, pad or keyboard, each racing the leader's ghost,
with nothing written to the save; a rival can be removed; the duel review items are closed; every gate is green.

**As built (2026-12-22):**
- **Files:**
  - `game/modes/Party.ts`: `partyNames`, `newParty`, `bookPartyRun`, `partyStandings`, `partyUp` and `partyLine`
    (pure; the App keeps the party in the `party` signal and the last setup in `partyDraft`).
  - `ui/screens/Party.tsx`: the setup (`party-setup`) and the board (`party`).
  - `App`: `openParty`, `startParty`, `partyRun`, `newPartySetup`, `endParty`, `bookPartyRun` and `removeRival`. A
    party run is a Time Trial run whose `trial.party` names the driver and the laps. `NO_RECORDS` is the best-lap
    store, and `quitToMenu` goes back to the board.
  - `TrialHud.party` (SET THE TIME), `separateTags` in the HUD, and `GhostStore.deleteRival`.
  - On the Time Trial screen: the bar (`.mzu-trial-bar`) and `RivalsDialog`.
  - `sessionKey` adds the laps and the party flag.
- **Found and fixed while building:**
  - **A duel's ghost could sit anywhere.** The fuzz test found that a ghost header with a huge `min` (1e308) was
    accepted and played back at infinite positions. `decodeDuel` now refuses a box beyond ±5 km of the origin; the
    tracks span ±1.7 km.
  - **RIVALS could trap a touch player.** The dialog's backdrop covers the header's CLOSE, and the dialog had no
    button of its own. Found in the screenshot run. It has a CLOSE now, and the touch test taps it.
  - **A 1-lap party could never boost.** The boost opens on lap 2 (§M7a), which a 1-lap run never reaches. A 1-lap
    party run opens the boost from the start (`playerAssists`); 3 laps keep the usual rule.
  - On a pad, up from the first track row lands on IMPORT DUEL (the nearest in line), and PARTY is one step left.
    The pad e2e walks that path.
  - The second driver, and each one added, starts as a callsign on every device (not only on a pad), so a party can
    start at once. On the web a name field selects its text on focus, so typing replaces the callsign.
  - A name field scrolls into view 0.3 s after it gets focus, as the new-pilot form's does (M7c), so the on-screen
    keyboard doesn't hide it. Like that form's, this is checked on the device (`OWNER_CHECKS.md`), not in e2e.
- **The review's second look** (`GD_REVIEW.md`; what was checked and what came of it):
  - `decodeDuel` reads only fields it checks, and cleans `pilot`, `badge`, `livery` and `app`. A `__proto__` key in
    the card is plain data (a test).
  - Names reach the DOM only as text. The `innerHTML` in the HUD and results is the pilot portrait, built from the
    livery and a constant mark, never a name.
  - `GhostStore`:
    - a full disk on `putRival` warns once and keeps the rival in memory (a test);
    - a stored rival under the wrong key is skipped (a test);
    - deleting a profile leaves rivals alone (the GD test).
  - `inert` is set as an attribute (the e2e deletes the property, as on iOS 15.0–15.3).
  - The share file is in `Cache/duels/`, emptied before each share.
  - The rival tag moves above DEV when they would overlap.
  - **Left for the device (`OWNER_CHECKS.md`):**
    - the iPad's share popover;
    - Safari's web share of an unknown type (the download fallback is tested);
    - a rival on another chassis next to the player;
    - frame time with three ghosts on the iPhone;
    - the warm-open cases (a toast mid-race; the notice waiting while no profile is active).
- **Sizes:** app JS 477.6 → 481.0 KB gzip of 600 (+3.4 KB: the party screens and rules, RIVALS, the fuzz fix). Since
  `main`: 469.3 → 481.0 (+11.7, of which about 4.7 KB is the iOS plugins' chunks; `GD_REVIEW.md` F4).
- **Tests:**
  - Unit:
    - `Party.test` (11);
    - `duelFuzz.test` (4: 4000 seeded mutations, the far box, `__proto__`);
    - `GhostStore.test` (`deleteRival` ×2, the full disk, the wrong key);
    - `duelShareNative.test` (the share folder ×2);
    - `HUD.test` (`separateTags` ×2, the overlap in the HUD, SET THE TIME);
    - `sessionKey.test` (laps and party).
  - e2e:
    - `party.spec.ts`: a two-driver party by mouse (the first run has no ghost; the second races the first's ghost;
      pause QUIT keeps the driver up; nothing saved; NEW PARTY keeps the names; END PARTY), and a party by pad only;
    - `duel.spec.ts`: RIVALS (remove asks once; RACE; gone after a reload), and the dialog without the `inert`
      property;
    - `touch.spec.ts`: the party setup and board, and RIVALS (with its CLOSE), at 44 points.
- **Screenshots** (`shots/dp/`, 852 × 393):
  - `trial-bar.jpg` (PARTY, IMPORT DUEL, RIVALS above the tracks);
  - `rivals.jpg` and `rivals-remove.jpg`;
  - `party-setup.jpg`;
  - `party-first-run.jpg` (SET THE TIME);
  - `party-race.jpg` (VS VEGA and the leader's ghost with its tag);
  - `party-board.jpg`.
- **Questions for the owner (in the PR):**
  - Rivals per phone or per profile (decision 3).
  - F4: should `check-size` count the iOS plugins' chunks as on-demand?
  - A party uses the active profile's ship for everyone. Should each driver pick a ship?

## Appendix A — Stats (Balanced/Stock = v1 `CONFIG` values)

| Stat | Light | Balanced | Heavy |
|---|---|---|---|
| topSpeed (m/s) | 134 | 140 | 146 |
| thrustAccel (m/s²) | 70 | 62 | 54 |
| steerRate / steerRateHighSpeed (rad/s) | 2.1 / 1.45 | 1.9 / 1.25 | 1.7 / 1.1 |
| lateralGrip (1/s) | 8.5 | 7.5 | 6.5 |
| energyMax | 85 | 100 | 120 |
| damageTakenScale | 1.15 | 1.0 | 0.85 |
| mass | 0.8 | 1.0 | 1.3 |
| boostTopSpeed / boostAccel | 184 / 100 | 190 / 95 | 196 / 88 |

Part deltas per tier (Stock / Mk II / Mk III / Prototype). The effective thrust is `thrustAccel / (mass + Σ part weight)`, normalised so Balanced Stock = 62.

| Part | Effect | Weight |
|---|---|---|
| Engine | topSpeed +0/+3/+6/+10; thrustAccel +0/+3/+6/+8 | +0/+0.02/+0.04/+0.07 |
| Booster | boostTopSpeed +0/+5/+10/+15; boostCost 14/13/12/11; boostTime 1.6/1.7/1.8/2.0 | 0 |
| Stabilizer | steer ×1/1.04/1.08/1.12; lateralGrip +0/+0.5/+1/+1.5; topSpeed −0/−0.5/−1/−1.5 | 0 |
| Hull | energyMax +0/+10/+20/+30; damageTakenScale ×1/0.95/0.9/0.85 | +0/+0.03/+0.06/+0.1 |

**2.1 (§X3, as built):** the four rows above are variant A of each slot (Velocity, Longburn, Grip, Cell). Variant B, at Mk II / Mk III / Prototype (Stock is the same part):

| Part | Effect | Weight |
|---|---|---|
| Engine, Sprint | topSpeed +2/+4/+7; thrustAccel +6/+11/+15 | as Velocity |
| Booster, Burst | boostTopSpeed +8/+15/+22; boostCost 14/13/11; boostTime 1.3/1.35/1.4 | 0 |
| Stabilizer, Agility | steer ×1.08/1.15/1.22; lateralGrip +0/+0.2/+0.5; topSpeed −0.5/−1/−1.5 | 0 |
| Hull, Plate | energyMax +3/+7/+10; damageTakenScale ×0.85/0.75/0.65; ram mass ×1.1/1.2/1.3 | +0.05/+0.09/+0.14 |

Aero (Stock / Mk II / Mk III / Prototype): draft bonus ×1/1.15/1.3/1.5; push from wind and jets ×1/0.9/0.8/0.7; steering in the air ×1/1.1/1.2/1.3; topSpeed −0/−0.3/−0.6/−1.

Mean lap times of a solo Legend autopilot over the five tracks (`sim/partsBalance.sim.test.ts`; Stock is 33.07 s):

| Slot | Mk II A / B | Mk III A / B | Prototype A / B |
|---|---|---|---|
| Engine | 32.54 / 32.60 (+0.19%) | 32.23 / 32.35 (+0.37%) | 31.88 / 32.02 (+0.46%) |
| Booster | 32.99 / 33.11 (+0.36%) | 32.97 / 33.05 (+0.22%) | 32.56 / 32.83 (+0.82%) |
| Stabilizer | 33.06 / 33.04 (−0.05%) | 33.07 / 33.04 (−0.09%) | 33.16 / 33.12 (−0.12%) |
| Hull | 33.21 / 33.23 (+0.06%) | 33.23 / 33.27 (+0.10%) | 33.12 / 33.34 (+0.64%) |

Prices: 0 / 600 / 1500 / 3200 credits. Rival fits:

| Tier | Parts fitted |
|---|---|
| Rookie | all Stock |
| Pilot | 2 × Mk II |
| Ace | all Mk II + 2 × Mk III |
| Legend | Mk III, with Prototype engine and booster |

**2.1 rival fits (§X3, as built).** Tiers per slot as above. Variant by personality: aggressive and boost-happy pilots (NOVA BLAZE, REX THUNDER, TURBO TIA) fit Sprint, Burst and Plate; steady, precise and veteran pilots (CAPTAIN ZIGGY, LUNA FROST, OLD SPARKY) fit variant A; PIXEL (erratic) fits Sprint, Longburn, Agility, Cell. Aero: Stock on Rookie and Pilot, Mk II on Ace, Mk III on Legend.

## Appendix B — Worlds at a glance

| World | Palette (neon) | Sky | Song | Gimmick | Hazard | Air gravity |
|---|---|---|---|---|---|---|
| Neon Bay | cyan / magenta | Night, synth sun, grid sea | 118 BPM synthwave (A minor) | Corkscrew | — | 1.0 |
| Sunset Mesa | amber / coral / chrome | Airbrush sunset bands | 124 BPM outrun (D Dorian) | 2 jumps | — | 1.0 |
| Cryo Station | ice blue / white / violet | Aurora night | 110 BPM chiptune-synth (E minor) | Full-pipe | Ice patches | 1.0 |
| Jade Ruins | jade / gold / UV purple | Misty dusk, fireflies | 128 BPM tribal-synth (G Phrygian) | Split path | Stone gates | 1.0 |
| Orbital Ring | white / electric blue / red | Space, Earth below | 96 BPM ambient arpeggio (C Lydian) | Loop + low-g jumps | Mines + debris | 0.35 |
| Tempest Spire (2.1, §X4) | storm violet / electric yellow / teal | Thunderstorm below, rain, lightning | 132 BPM dark synth (F♯ minor) | Crosswind zones | Lightning strikes | 1.0 |
| Cinder Forge (2.1, §X5) | ember orange / cobalt blue / basalt black | Crater glow, ember clouds | 140 BPM industrial synth (C Phrygian) | The Plunge | Lava geysers | 1.0 |
| Abyss Line (2.1, §X6) | aqua / brass gold / coral pink | Undersea, light shafts from the surface | 104 BPM dreamy synth (D Mixolydian) | The Spine | Pressure jets | 1.0 |

## Appendix C — Test matrix added in 2.0

| Test | Where | Gate |
|---|---|---|
| Stats parity (Balanced Stock = v1) | `physics/__tests__` | every v1 physics test unchanged |
| Race sim 5 tracks × 4 tiers × 8 ships | `sim/race.matrix.sim.test.ts` | all finish; respawn rules; tier ordering |
| Gimmick holds: corkscrew, pipe (θ sweep), loop (5 offsets), jumps (clear rate) | `sim/*.hold.sim.test.ts` | height error < 0.6 m; no respawns (jumps: no respawn for non-erratic) |
| Balance: assisted Rookie autopilot vs Rookie AI; Pilot autopilot vs Pilot AI | `sim/balance.sim.test.ts` | top 3; mid-pack |
| Hazard determinism (same seed → same outcome) | `sim/hazards.sim.test.ts` | identical standings |
| Crosswind hold (2.1, §X4) | `sim/wind.hold.sim.test.ts` | line held within 1.5 m; hands-off drift 2–4 m, no rail; Aero drifts less; identical replays |
| Lightning (2.1, §X4) | `sim/hazards.sim.test.ts` | one hit per strike; normal and Rookie rules; Shield; clear lane; identical replays |
| Track validation + SVG previews | `track/__tests__`, `npm run tracks:check` | radius, clearance, overlaps |
| Asset checks (sockets, tris, materials, nose, size) | `scripts/check-assets.mjs` via vitest | budgets |
| Save migrations + corrupt data | `save/__tests__` | safe defaults |
| Size budget | `npm run size` | app JS ≤ 600 KB gz; Rapier ≤ 1.7 MB gz; `public/game` ≤ 15 MB |
| Smoke (Playwright, SwiftShader) | `e2e/smoke.spec.ts` | boots, races 10 s, zero console errors |
| Audio: v1 golden, sound table, pool, duck, DSP, songs (valid, −14 LUFS, seamless, deterministic) (§M6) | `audio/**/__tests__` | v1 unchanged with `music` off; every event mapped; every song valid |
| Audio e2e and the offline CPU proxy (§M6) | `e2e/audio.spec.ts`, `e2e/audio.perf.spec.ts` | sounds played by id; nodes ≤ 150; buffers ≤ 100 MB; no console errors |

## Appendix D — Risks and mitigations

| Risk | Mitigation |
|---|---|
| iOS Safari WebGL2 performance, or a HalfFloat MSAA target unsupported | Low preset has no MSAA pass and renders to a UnsignedByte target when HalfFloat isn't renderable (feature-detect `EXT_color_buffer_half_float`) |
| Loop/pipe physics regressions | Hold tests written **before** the feature (TDD), same style as `corkscrew.sim.test.ts` |
| 8 ships × Rapier CCD cost on phones | Measure at M1; if needed, drop to a 60 Hz fixed step on Low with 2 substeps of 120 Hz for player only |
| Asset bloat | `check-size` in CI; per-world lazy bundles; no textures on ships |
| Kid frustration | Rookie preset, No-KO, generous payouts, onboarding, telegraphed hazards; balance test enforces podium on Rookie |
| Save loss across milestones | Versioned migrations with tests from M1; export/import |
| Live-site breakage from PRs | Feature flags; smoke test; user playtests every preview before merge |
