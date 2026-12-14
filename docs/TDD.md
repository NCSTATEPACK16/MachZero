# MachZero — Technical Design Document

## Context
Build a polished, single-player F-Zero-style anti-gravity racer ("MachZero") in Three.js + Vite, fully procedural (no external assets), in an empty directory (`/Users/johnbradner/Documents/ClaudeWork/MachZero`, Node 26.4 / npm 11.17). Work is split across 4 parallel Sonnet sub-agents with strict file ownership; the orchestrator (me) owns contracts, wiring, review, integration, and verification. Output is pushed to `https://github.com/NCSTATEPACK16/MachZero` (user-created) on `main` at the end of every phase.

### Decisions settled via grilling
| # | Decision |
|---|---|
| Q1 | TypeScript strict; `tsc --noEmit` is the merge gate |
| Q2 | Rapier (`@dimforge/rapier3d-compat`, WASM inlined) — zero world gravity, per-ship track-normal "magnet" gravity |
| Q3 | F-Zero X-style track: elevation, banking ≤60°, one 360° corkscrew |
| Q4 | Full energy loop: energy = health, collisions drain, boost costs energy (unlocked lap 2), pit strip recharges, 0 = explode/retire |
| Q5 | Closed rails everywhere; rail hits bounce + drain; auto-respawn safety net |
| Q6 | Keyboard + Gamepad (W/↑ thrust, S/↓ brake, A/D/←/→ steer, Q/E air-brakes, Space/Shift boost, Esc pause, M mute, R restart) |
| Q7 | Custom speed-scaled radial blur pass + chromatic aberration on boost (no velocity buffer) |
| Q8 | Procedural WebAudio (engine pitch by speed, boost, rail scrape, countdown, explosion) |
| Q9 | 1 seeded track, 3 laps; Title → Countdown → Race → Results → Restart; 3 AI personalities + mild rubber-banding; best lap in localStorage |
| Q10 | Orchestrator scaffolds project + contracts + compiling stubs first; agents write only in their own dirs in the same tree |
| Q11 | Files on disk canonical; final report = TDD + tree + commands; generated `CODEBASE.md` with every file verbatim |
| Q12 | `git init` locally; push to `main` at every phase. **Never commit** `.claude/`, plan files, transcripts, session IDs; commit messages carry no session/chat metadata |

---

## 1. Stack & conventions
- **Deps:** `three`, `@dimforge/rapier3d-compat`; dev: `typescript`, `vite`, `vitest`, `@types/three`. `package.json` is orchestrator-owned; agents may not add deps.
- **Scripts:** `dev`, `build` (`tsc --noEmit && vite build`), `preview`, `test` (`vitest run`), `typecheck`, `codebase` (`node scripts/gen-codebase.mjs`).
- **Ground/elevation:** centerline elevation in `[TRACK_MIN_ELEVATION 25, TRACK_MAX_ELEVATION 60]` m; world ground plane at `GROUND_Y = −40`.
- **Units/axes:** 1 unit = 1 m, world Y-up, right-handed. **Ship local frame: forward = −Z, up = +Y, right = +X.** Track frame: `right = forward × up`. `lateral` > 0 = right of centerline.
- **Scale:** track half-width 14 m, rail height 2.5 m, lap ≈ 4–5 km, ship ≈ 4.5 m long, hover height 1.2 m, top speed ≈ 140 m/s, boost ≈ 190 m/s. HUD speed = `speed * SPEED_DISPLAY_SCALE` (≈ 7.9 → ~1100 km/h).
- **Loop:** fixed physics step **120 Hz** (accumulator, max 5 substeps), render on rAF with interpolation `alpha`. Physics/AI/race logic run in the fixed step; graphics/HUD/audio per frame.
- **Rendering:** WebGL2, `ACESFilmicToneMapping`, SRGB output. Bloom is "selective by intensity": neon materials use emissive HDR colors (>1) and `UnrealBloomPass` threshold ≈ 0.8.
- **URL flags:** `?autopilot=1` (player driven by AIDriver — used for verification), `?debug=1` (FPS/physics overlay), `?seed=N` (track seed override).

## 2. File structure (ownership in brackets)
```
MachZero/
  index.html  package.json  tsconfig.json  vite.config.ts  .gitignore  README.md  CODEBASE.md   [ORCH]
  docs/TDD.md                                                                   [ORCH]
  scripts/gen-codebase.mjs                                                      [ORCH]
  src/
    main.ts                    bootstrap + wiring + game loop                   [ORCH]
    core/                                                                       [ORCH, frozen after Phase 1]
      contracts.ts             all cross-system types & system interfaces
      config.ts                tunables, palette, collision groups, roster
      events.ts                typed EventBus<GameEvents>
      rng.ts                   mulberry32 seeded RNG
      loop.ts                  fixed-step loop w/ interpolation
      math.ts                  shared small helpers (clamp, damp, wrap01, lerpAngle)
    physics/   [AGENT 1]  index.ts, PhysicsSystem.ts, ShipController.ts, InputManager.ts, __tests__/
    track/     [AGENT 2]  index.ts, TrackGenerator.ts, TrackFrames.ts, TrackSweep.ts, TrackMesh.ts,
                          TrackQuery.ts, TrackTextures.ts, __tests__/
    graphics/  [AGENT 3]  index.ts, GraphicsSystem.ts, PostFX.ts, shaders/speedBlur.ts,
                          shaders/chromatic.ts, SpeedLines.ts, ShipModel.ts, ChaseCamera.ts,
                          Environment.ts, Effects.ts (boost flame, sparks, explosion)
    game/      [AGENT 4]  index.ts, AIDriver.ts, RaceManager.ts, HUD.ts, hud.css, Minimap.ts,
                          AudioSystem.ts, __tests__/
    sim/                  headless integration sim test                         [ORCH, Phase 3]
```
Rule: an agent writes **only** inside its directory. Anything it needs from another domain goes through `core/contracts.ts` types. Contract change requests are reported back to the orchestrator, never self-applied.

## 3. Core data contracts (`src/core/contracts.ts`)
```ts
import type * as THREE from 'three';
export type ShipId = 0 | 1 | 2 | 3;               // 0 = player

// ---------- Track → Physics / AI / Graphics / Game ----------
export interface TrackSample {
  u: number;              // arc-length param [0,1)
  distance: number;       // metres from start line
  position: THREE.Vector3;// centerline, on driving surface
  forward: THREE.Vector3; // unit tangent
  up: THREE.Vector3;      // unit surface normal (includes bank + corkscrew roll)
  right: THREE.Vector3;   // forward × up
  roll: number;           // radians, total roll vs rotation-minimising frame
  curvature: number;      // signed, 1/m (+ = turning right)
  halfWidth: number;
}
export interface TrackProjection {
  u: number; distance: number;
  lateral: number;        // signed metres along sample.right
  height: number;         // metres along sample.up above surface
  sample: TrackSample;    // interpolated frame at u
}
export interface TriMesh { vertices: Float32Array; indices: Uint32Array; } // world space, xyz triples
export interface TrackCollisionData {
  surface: TriMesh;       // drivable top surface — hover raycast target only (GROUP_SURFACE)
  rails: TriMesh;         // closed wall solids both sides (GROUP_RAIL)
}
export type TrackZoneType = 'pit' | 'dash' | 'startLine';
export interface TrackZone { type: TrackZoneType; uStart: number; uEnd: number; lateralMin: number; lateralMax: number; }
export interface GridSlot { u: number; lateral: number; position: THREE.Vector3; quaternion: THREE.Quaternion; }
export interface TrackData {
  seed: number; length: number; halfWidth: number; railHeight: number;
  curve: THREE.CatmullRomCurve3;          // closed, centripetal
  samples: TrackSample[];                 // TRACK_SAMPLES (2048) uniform by arc length
  sampleAt(u: number, out?: TrackSample): TrackSample;          // interpolated, wraps
  project(pos: THREE.Vector3, hintU?: number): TrackProjection; // O(window) with hint, O(N) without
  zones: TrackZone[];
  startGrid: GridSlot[];                  // 4 slots, index = grid position (0 = pole)
  collision: TrackCollisionData;
  visual: THREE.Group;                    // surface, rails, neon strips, dash plates, pit, start gate, pylons
  corkscrew: { uStart: number; uEnd: number };
}

// ---------- Input / AI → Physics ----------
export interface ControlInput {
  throttle: number; brake: number; steer: number;        // 0..1, 0..1, -1..1 (+ = right)
  airbrakeLeft: number; airbrakeRight: number;           // 0..1
  boost: boolean;                                        // edge-triggered request
}
export type MenuAction = 'pause' | 'confirm' | 'back' | 'mute' | 'restart' | 'up' | 'down';

// ---------- Ship state (single source of truth, shared by reference) ----------
export type ShipStatus = 'grid' | 'racing' | 'finished' | 'retired';
export interface ShipLivery { primary: number; secondary: number; glow: number; }
export type AIPersonality = 'aggressive' | 'steady' | 'erratic';
export interface ShipDefinition { id: ShipId; name: string; isPlayer: boolean; livery: ShipLivery; personality?: AIPersonality; gridIndex: number; }
export interface ShipState {
  readonly def: ShipDefinition;
  // --- written by PHYSICS only ---
  position: THREE.Vector3; quaternion: THREE.Quaternion;       // body pose (track-aligned heading, no visual bank)
  prevPosition: THREE.Vector3; prevQuaternion: THREE.Quaternion;// pose at previous fixed step (for interpolation)
  velocity: THREE.Vector3; speed: number; forwardSpeed: number;
  bank: number;           // visual roll (rad), graphics applies on top of quaternion
  grounded: boolean;
  energy: number;         // 0..ENERGY_MAX
  boosting: boolean; boostTimer: number;
  inPit: boolean; onDash: boolean;
  trackU: number; lateral: number; heightAboveTrack: number;   // cached projection each step
  lastControls: ControlInput;
  // --- written by GAME only ---
  status: ShipStatus;
  boostUnlocked: boolean;
  thrustScale: number;    // rubber-band multiplier, default 1
}

// ---------- Race → HUD / Graphics / Audio ----------
export type RaceState = 'title' | 'countdown' | 'racing' | 'paused' | 'results';
export interface RacerStanding { id: ShipId; name: string; position: number; lap: number; progress: number; totalTime: number | null; bestLap: number | null; status: ShipStatus; }
export interface RaceSnapshot {
  state: RaceState; countdown: number;        // 3,2,1,0(GO), -1 none
  raceTime: number; lap: number; totalLaps: number;
  lapTimes: number[]; currentLapTime: number; bestLap: number | null; recordLap: number | null;
  standings: RacerStanding[];                 // sorted by position
  player: ShipState; ships: readonly ShipState[]; wrongWay: boolean;
}

// ---------- Per-frame context for render-side systems ----------
export interface FrameContext { dt: number; alpha: number; time: number; ships: ShipState[]; player: ShipState; track: TrackData; race: RaceSnapshot; }

// ---------- System interfaces (concrete classes must implement these exactly) ----------
export interface IPhysicsSystem {
  addShip(def: ShipDefinition, slot: GridSlot): ShipState;
  step(dt: number, controls: ReadonlyMap<ShipId, ControlInput>): void;
  resetShip(id: ShipId, slot: GridSlot): void;          // teleport, zero velocity, energy full
  readonly ships: ShipState[];
  dispose(): void;
}
export interface IInputManager { sample(): ControlInput; consume(action: MenuAction): boolean; update(): void; dispose(): void; }
export interface IGraphicsSystem { setTrack(track: TrackData): void; addShip(ship: ShipState): void; update(ctx: FrameContext): void; render(): void; resize(w: number, h: number): void; dispose(): void; }
export interface IAIDriver { readonly shipId: ShipId; update(dt: number): ControlInput; }
export interface IRaceManager { fixedUpdate(dt: number): void; snapshot(): RaceSnapshot; start(): void; pause(p: boolean): void; reset(): void; readonly state: RaceState; }
export interface IHUD { update(snap: RaceSnapshot, dt: number): void; }
export interface IAudioSystem { update(ctx: FrameContext): void; setMuted(m: boolean): void; readonly muted: boolean; }
```

### Factory exports (each agent's `index.ts` must export exactly these)
```ts
// physics/index.ts
export class PhysicsSystem implements IPhysicsSystem { static create(track: TrackData, bus: GameBus): Promise<PhysicsSystem>; }
export class InputManager implements IInputManager { constructor(target: Window); }
// track/index.ts
export function generateTrack(opts: { seed: number }): TrackData;
// graphics/index.ts
export class GraphicsSystem implements IGraphicsSystem { constructor(container: HTMLElement, bus: GameBus); }
// game/index.ts
export class AIDriver implements IAIDriver { constructor(ship: ShipState, track: TrackData, personality: AIPersonality, rngSeed: number, rivals?: readonly ShipState[]); }
export class RaceManager implements IRaceManager { constructor(track: TrackData, ships: ShipState[], bus: GameBus); }
export class HUD implements IHUD { constructor(root: HTMLElement, bus: GameBus, track: TrackData, actions: HudActions); }
export class AudioSystem implements IAudioSystem { constructor(bus: GameBus); }
export interface HudActions { onStart(): void; onRestart(): void; onResume(): void; onToggleMute(): void; }
```

### Event bus (`core/events.ts`) — `GameBus = EventBus<GameEvents>`
```ts
export interface GameEvents {
  'race:state':     { state: RaceState; prev: RaceState };
  'race:countdown': { value: 3 | 2 | 1 | 0 };
  'race:lap':       { shipId: ShipId; lap: number; lapTime: number; isBest: boolean; isRecord: boolean };
  'race:finish':    { shipId: ShipId; position: number; totalTime: number };
  'race:results':   { standings: RacerStanding[] };
  'ship:railHit':   { shipId: ShipId; point: THREE.Vector3; normal: THREE.Vector3; intensity: number }; // 0..1
  'ship:shipHit':   { a: ShipId; b: ShipId; point: THREE.Vector3; intensity: number };
  'ship:boost':     { shipId: ShipId };
  'ship:dash':      { shipId: ShipId };
  'ship:pit':       { shipId: ShipId; active: boolean };
  'ship:lowEnergy': { shipId: ShipId };
  'ship:destroyed': { shipId: ShipId; position: THREE.Vector3 };
  'ship:respawn':   { shipId: ShipId };
  'audio:mute':     { muted: boolean };
}
```
Emitters: physics → `ship:railHit|shipHit|boost|dash|pit|lowEnergy|respawn`; game → `race:*`, `ship:destroyed`, `audio:mute`. Graphics/HUD/Audio only subscribe.

### Track → Physics collision handoff (the key interface)
1. `generateTrack()` builds world-space `TriMesh` arrays for `surface` and `rails` from the same swept frames as the visual mesh.
2. `PhysicsSystem.create()` does `RAPIER.init()`, creates a world with gravity `(0,0,0)`, then one **fixed** body with two `ColliderDesc.trimesh(vertices, indices)`:
   - surface collider: `COLLISION.SURFACE` = `groups(GROUP_SURFACE, GROUP_QUERY)` — no body carries `GROUP_QUERY`, so it **never generates contacts**; it exists only for hover raycasts.
   - rail collider: `COLLISION.RAIL` = `groups(GROUP_RAIL, GROUP_SHIP | GROUP_QUERY)`, `ActiveEvents.COLLISION_EVENTS | CONTACT_FORCE_EVENTS`.
3. Ship colliders: cuboid, `COLLISION.SHIP` = `groups(GROUP_SHIP, GROUP_RAIL | GROUP_SHIP)`, CCD enabled, rotations locked (orientation set manually each step).
4. Hover rays: `world.castRayAndGetNormal(ray, HOVER_RAY_LENGTH, true, undefined, COLLISION.HOVER_RAY)` where `HOVER_RAY = groups(GROUP_QUERY, GROUP_SURFACE)`.

Rapier's pairwise rule is `((a >> 16) & b) != 0 && ((b >> 16) & a) != 0` — **both** directions must match, which is why queries carry their own `GROUP_QUERY` membership bit (a surface filter of `0` would make it invisible to raycasts). Groups live in `src/core/config.ts` (`GROUP_SURFACE=1<<0, GROUP_RAIL=1<<1, GROUP_SHIP=1<<2, GROUP_QUERY=1<<3`, `groups(membership, filter)`), and `src/core/__core.test.ts` asserts the matrix.

### Ownership of mutable state
`ShipState` is created by Physics and shared by reference. Physics writes pose/kinematics/energy/zones; Game writes `status`, `boostUnlocked`, `thrustScale`. Graphics/HUD/Audio are read-only. Physics ignores controls when `status !== 'racing'` (holds ships on grid, coasts finished ships, freezes retired ships).

## 4. Domain specs (agent briefs)

### Agent 1 — Physics & Controls (`src/physics/`)
- `PhysicsSystem`: Rapier world, colliders as above, event queue drain → energy drain + events; per-ship `ShipController`.
- Hover: 4 corner raycasts along −shipUp (max 10 m) against `GROUP_SURFACE` using `castRayAndGetNormal`; averaged hit normal → target up, slerp body up toward it (fast when grounded). Spring-damper along up to `HOVER_HEIGHT`; **magnet gravity** `−up × MAGNET_G` (≈ 40 m/s²) when grounded, falls back to `−track.project().sample.up` when airborne (so the corkscrew and inverted sections hold).
- Propulsion: thrust along forward projected onto surface plane; quadratic drag sets top speed; **no wheel friction** — lateral velocity damped by `LATERAL_GRIP` (anti-slip thrusters), reduced by air-brakes; air-brake adds yaw torque + drag on that side (sharp slides). Yaw rate from steer scaled by speed curve. Momentum preserved over crests.
- Banking: `bank` = damped `steer × MAX_VISUAL_BANK × speedFactor ± airbrake roll`. Convention: **bank > 0 = right side dips**; graphics renders `quaternion * axisAngle(+Z, −bank)`.
- Boost: if `boostUnlocked && energy > BOOST_COST` on edge → `boosting` for `BOOST_TIME`, extra thrust + top speed, `energy −= BOOST_COST`. Dash zone → impulse + `ship:dash`. Pit zone → `energy += PIT_RATE × dt` (capped), `ship:pit`.
- Rail/ship collision: energy drain ∝ impact normal speed; reflect/bleed velocity; rail scrape continuous events (intensity).
- Safety respawn: if `heightAboveTrack < −4` or `|lateral| > halfWidth + 6` for > 0.5 s → reset to centerline at last valid u, `ship:respawn`.
- `InputManager`: keyboard (keydown/keyup map) + Gamepad API (left stick/triggers/bumpers/A), dead-zones, smoothed steer ramp; `consume()` edge-triggered menu actions.
- Tests: controller math (spring converges to hover height on a flat trimesh in headless Rapier).

### Agent 2 — Track Generation (`src/track/`)
- Seeded (`core/rng.ts`) star-shaped control-point loop (angle monotonic → no plan-view self-intersection), 16–20 points, radius noise, elevation noise (0–60 m), a guaranteed long **main straight** (start line, pit strip) and a long straight-ish segment hosting the **corkscrew**. Closed centripetal `CatmullRomCurve3`; validate min curvature radius ≥ 60 m (smooth/retry deterministically).
- Frames: rotation-minimising (parallel-transport) frames with closure twist distributed around the loop; roll = clamp(curvature × BANK_FACTOR, ±60°) smoothed + corkscrew term `2π·smootherstep` over `corkscrew.uStart..uEnd`.
- Geometry: a custom `THREE.Shape` cross-section **swept with our own frames** (custom sweep in `TrackSweep.ts`; `ExtrudeGeometry` Frenet frames can't bank/twist). Surface (with CanvasTexture: grid, lane lines, chevrons, start checker), rails (wall shape both sides), emissive neon strips atop rails (HDR cyan/magenta), dash plates (animated emissive), pit strip (distinct colour), start gate arch, support pylons down to ground. Merge per material to keep draw calls low.
- Collision `TriMesh`es from the same sweep (surface at lower lateral resolution, rails as closed solids ~1 m thick).
- `TrackQuery.ts`: `sampleAt` interpolation, `project` via windowed search around `hintU` then segment refinement.
- Start grid: 4 slots behind start line, 2 staggered columns.
- Tests: determinism by seed, frame orthonormality/continuity (no flips, loop closure), project() round-trip accuracy.

### Agent 3 — Graphics & VFX (`src/graphics/`)
- `GraphicsSystem`: renderer (antialias off when composer MSAA via `WebGLRenderTarget samples: 4`), scene fog, hemisphere + directional light, PMREM env from a procedural `RoomEnvironment`-style scene for glossy reflections.
- `Environment`: procedural gradient/star sky shader dome, neon synth-grid ground plane, instanced procedural skyline towers with emissive windows, distant mountains.
- `ShipModel`: procedural ship mesh per livery (hull from extruded shapes, canopy, fins, engine nozzles with emissive glow), faces −Z; applies interpolated pose + `bank`; hover shimmer.
- `ChaseCamera`: damped follow in track-up frame (camera.up = smoothed ship up — survives the corkscrew), look-ahead, FOV 70→95 with speed, boost shake, countdown intro orbit, results orbit.
- `PostFX`: `EffectComposer` → `RenderPass` → `UnrealBloomPass` → `SpeedBlurPass` (radial, strength ∝ speed/topSpeed, centred on projected look-ahead point) → `ChromaticAberrationPass` (boost/impacts) + vignette → `OutputPass`.
- `SpeedLines`: velocity-scaled particle streaks (instanced/`LineSegments` in camera space), count/length/opacity ∝ speed, boost tint.
- `Effects`: boost flame, rail sparks (from `ship:railHit`), dash flash, explosion (`ship:destroyed`), pit energy shimmer.
- `?debug=1`: FPS/draw-call overlay.

### Agent 4 — AI & Game Logic (`src/game/`)
- `AIDriver`: look-ahead point at `u + (LOOKAHEAD_BASE + speed × LOOKAHEAD_K)/length` with target lateral (racing line = inside of upcoming curvature, personality bias, overtaking avoidance of nearby ships); steer via PD on signed angle in track plane; throttle/brake/airbrake from upcoming curvature vs speed; boost on straights when energy > threshold; returns to pit when energy low. Personalities: aggressive (late braking, rams, boosts often), steady (clean line), erratic (noise, mistakes). Deterministic RNG per driver.
- `RaceManager`: state machine `title → countdown(3,2,1,GO) → racing ⇄ paused → results`; lap counting via `trackU` wrap with half-lap checkpoint (anti-cheat/wrong-way); positions by `lap + u`; lap/total/best times; `boostUnlocked` from lap 2; retire at energy 0 (`ship:destroyed`); rubber-band `thrustScale` (0.97–1.06) for AI only; results when player finishes/retires (+ AI times estimated from pace); record lap in `localStorage` (try/catch).
- `HUD` (DOM + `hud.css`): title screen, countdown, speedometer (km/h, animated), energy bar (flashing when low, pit recharge glow), boost-ready indicator, lap x/3 + lap times, position (big "1st"), minimap (canvas, track outline + ship dots), wrong-way warning, pause and results screens with buttons calling `HudActions`. Neon styling, responsive.
- `AudioSystem`: WebAudio graph created on first user gesture; engine (detuned saw oscillators + filter, pitch ∝ speed), boost whoosh (noise burst), rail scrape (filtered noise ∝ intensity), countdown beeps, lap chime, explosion, master mute.
- Tests: lap counting / wrap / wrong-way; standings sort; AI steering sign on a synthetic track.

## 5. `main.ts` wiring (orchestrator, written in Phase 1)
```
bus = new EventBus<GameEvents>()
track = generateTrack({ seed: urlSeed ?? CONFIG.TRACK_SEED })
physics = await PhysicsSystem.create(track, bus); input = new InputManager(window)
graphics = new GraphicsSystem(container, bus); graphics.setTrack(track)
ships = SHIP_ROSTER.map(d => physics.addShip(d, track.startGrid[d.gridIndex])); ships.forEach(graphics.addShip)
drivers = AI ships (+ player if ?autopilot) → new AIDriver(ship, track, personality, seed+id)
race = new RaceManager(track, ships, bus); hud = new HUD(root, bus, track, actions); audio = new AudioSystem(bus)
loop.fixed(dt):  input.update(); handle menu actions; if race.state==='racing'|'countdown': controls = player?input.sample():… ; physics.step(dt, controls); race.fixedUpdate(dt)
loop.frame(dt, alpha): ctx = {…, race: race.snapshot()}; graphics.update(ctx); hud.update(ctx.race, dt); audio.update(ctx); graphics.render()
```
Player starts from grid slot 3 (back of grid).

## 6. Execution plan

### Phase 1 — Scaffold & contracts (orchestrator)
1. `git init -b main`; `.gitignore` (`node_modules/ dist/ .claude/ .DS_Store *.log .vite/`); `git remote add origin https://github.com/NCSTATEPACK16/MachZero.git`.
2. Write `package.json`, `tsconfig.json` (strict, `moduleResolution: bundler`), `vite.config.ts`, `index.html`; `npm install three @dimforge/rapier3d-compat` + dev deps. Confirm current Rapier/Three APIs via Context7 before writing contracts that touch them.
3. Write `docs/TDD.md` (this document's §1–5), `src/core/*`, `src/main.ts`, and **compiling stubs** for every export in each agent dir (correct signatures, no-op bodies) so `npm run typecheck` passes from day one.
4. Verify `npm run typecheck && npm run build`; commit "Phase 1: architecture, contracts, scaffold"; `git push -u origin main` (if the remote does not exist yet, keep committing locally and push once it does).

### Phase 2 — Parallel delegation (4 × Sonnet `general-purpose` agents, background, one message)
Each prompt contains: TDD path, its exclusive directory, forbidden paths (`src/core`, `src/main.ts`, `package.json`, other agents' dirs), exact exports to implement, domain spec (§4), acceptance criteria (`npm run typecheck` clean, own vitest tests pass, no `TODO`/placeholder code, no external assets/network), instruction to use Context7 for three/Rapier API checks, and to report any contract change needed instead of making it. On completion: typecheck + test + build; commit per domain; push.

### Phase 3 — Review, integrate, verify, deliver (orchestrator)
1. Contract review of each domain against §3 (signatures, ownership rules, event usage); run `/code-review`-style pass; fix integration issues directly.
2. Add `src/sim/race.sim.test.ts`: headless Rapier + track + 4 AIDrivers run ≥1 lap — asserts every ship completes a lap, never triggers respawn more than once, stays within rails, corkscrew traversed.
3. Browser play-test (built-in browser via `.claude/launch.json` → `npm run dev`, launch file not committed): title renders, countdown, `?autopilot=1&debug=1` completes 3 laps, no console errors, FPS ≥ 60 on desktop, screenshots at start line / corkscrew / boost; manual keyboard spot-check. Tune feel constants in `config.ts`.
4. `README.md` (controls, commands), `npm run codebase` → `CODEBASE.md`; final commit "Phase 3: integration, review, polish"; push.
5. Final report: implementation plan, file tree, CLI commands, pointer to `CODEBASE.md` (sent via SendUserFile).

## Verification (end-to-end)
```
npm install
npm run typecheck
npm test            # unit tests + headless race sim
npm run build
npm run dev         # open http://localhost:5173 (and ?autopilot=1&debug=1)
```
Pass criteria: all green; autopilot race completes 3 laps with all 4 ships, results screen shows; zero console errors; stable 60 fps; GitHub `main` contains only project output (no `.claude/`, plans, transcripts, session IDs).

## 7. Phase 3 integration notes (post-review)
- **Hover through the corkscrew.** The headless race sim showed every ship detaching once per lap at the corkscrew's inverted point. Fixes in `ShipController`:
  1. The hover damper acts on velocity *relative to the surface* (`dh/dt`), because a twisting surface at lateral offset L moves along its own normal at L·ω.
  2. The repulsor is two-sided (a "magnetic lock" up to `MAGNET_LOCK_G`) while the hover rays see the surface.
  3. A grounded hull locks to the measured surface normal and carries its momentum through the re-alignment rotation.
  4. Twist compensation yaws heading and momentum at the geodesic rate `L·k²·v/(1+L²k²)` (k = twist rate, rad/m), so ships hold their line through the roll.
- **Curvature.** `TrackSample.curvature` is measured in the unbanked (rotation-minimising) frame: the bend a ship must steer through, independent of bank and corkscrew roll.
- **Contract additions.** `RaceSnapshot.ships` (the minimap needs every ship) and the `audio:mute` event (keeps the HUD mute buttons and the M key in sync).
- **Rendering.** The composer runs single-sample; the scene renders into a private 4× MSAA HalfFloat target (`MsaaScenePass`, NaN-sanitised) because bloom's additive blend fails on multisampled read buffers.
- **Tests.** `src/sim/race.sim.test.ts` runs a full 3-lap, 4-ship race on two seeds with real track, physics, AI and race logic. `src/sim/corkscrew.sim.test.ts` holds a line through the corkscrew at 5 lateral offsets.

## 8. MachZero 2.0 architecture (M1–M8)

Sections 1–7 describe v1: one procedural track, four ships, the HUD's own start and results screens. 2.0 keeps that race core (`core`, `track`, `physics`, `graphics`, `game`) and wraps it in an app. [`v2/SPEC.md`](v2/SPEC.md) says what 2.0 is and why; [`v2/IMPLEMENTATION.md`](v2/IMPLEMENTATION.md) records each milestone's decisions and "As built" notes. This section is the map.

### 8.1 The app shell (`src/app`, `src/ui`)
- **`App`** is the long-lived object: the renderer, audio, input, settings, the save, and the current route. It is built once in `main.ts` and runs the fixed-step loop.
- **`RaceSession`** is one race: track, Rapier world, drivers, `RaceManager`, items, the HUD and (in a trial) ghosts and (once per profile) the tutorial. `RaceSession.create` builds it from a `RaceSetup`; `dispose` frees everything, so the App runs any number of races in one page. The next race is built behind the loading screen while a menu is up, and waits in the `title` state.
- **Routes** (`app/routes.ts`): `race` shows the HUD; every other route is a Preact screen (`ui/screens/*`) drawn over the live 3D backdrop: `profiles`, `menu`, `settings`, `garage`, `tour` (the world map), `gp` and `cup` (Grand Prix and its standings), `trial`, `results`, `loading`. `?autopilot=1` and `?seed=N` skip the menus and start a race at once; there the HUD keeps v1's title and results panels.
- **Screens are DOM and SVG, not WebGL** (no draw calls): the world map, the results tally, the standings and the season table. The garage turntable is the only menu that renders in 3D. Every screen works with keyboard, pad (`ui/nav.ts`: focus moves by `data-nav-<dir>` or geometry) and touch (targets of at least 44 points).
- **Booking a race** happens in one place: `App.bindStats` listens for `race:results` and, inside one save update, pays the race (`content/economy.settleRace`), books the World Tour (`game/modes/WorldTour.bookTourRace`), the cup and the season (`game/modes/cupBooking`), and builds the `RaceResult` the results screen draws (`game/modes/raceResult`).
- **Sound hooks:** M8 emits named bus events on `App.events` (`ui:locked`, `results:*` and others); M6's `MenuSounds` plays them (§8.8).

### 8.2 Content as data (`src/content`)
Ships and chassis, parts and their effects (`ShipStatsResolver` turns a loadout into stats), pilots and their fits per tier, the four AI tiers, worlds and their authored tracks, cups, item prices and the economy (payouts × tier multiplier, part prices, first-clear and cup bonuses). The sims in `src/sim` hold these numbers to their targets: the tier matrix and balance per track, the economy bands (`economy.*.sim.test.ts`), medals, the World Tour and the season.

### 8.3 Saves and migrations (`src/save`)
- **One JSON save** in `localStorage` (`machzero.save`), **version 9**: profiles (name, badge, loadout, owned parts, credits, items, assists, CPU tier, records and medals per track, the World Tour, cup trophies, Champion crowns, a cup or season in progress, the tutorial flag) and the device's settings (graphics, comfort, controls and their bindings, touch).
- **`migrations.ts`** upgrades any save from v1 (the bare lap record) step by step to v9; each step has its own test with a fixture. `sanitizeSave` then repairs anything out of range, so a hand-edited or corrupt save still loads with safe defaults. A save from a newer build, a full store or a blocked store falls back to memory with one toast.
- **Saves export and import** as a file (Settings → Saves). Ghosts are not in the save.

### 8.4 Modes (`src/game/modes`)
Each mode is pure rules plus a little App wiring:
- **`WorldTour.ts`:** the chain of visible worlds, unlocks (top 3 on the world before), trophies per tier, the first-clear bonus.
- **`GrandPrix.ts`:** cups of three races drawn from the cup's five worlds (five laps each, IMPLEMENTATION §CD), points, the reverse grid, the retire rule, trophies and the cup bonus. A cup opens when its `requires` world is cleared.
- **`Championship.ts`:** a season of every visible cup at one tier, the season table, the Champion crown and bonus once per tier.
- **`TimeTrial.ts`:** a solo race with no items, medal times from each track's dev time (`content/devTimes.ts`), medals paid once.
- **`game/Tutorial.ts`:** a state machine of five prompts over a real race, fed each fixed step with the player's state and raw input.

### 8.5 Ghosts (`src/game/ghost`, `src/save/GhostStore.ts`, `graphics/GhostShips.ts`)
- **A ghost is a pose recording** at 20 Hz (position and rotation, 13 bytes a sample, about 25 KB a run), not an input replay, so it plays back the same on every device.
- `GhostRecorder` and `GhostCapture` record the player in a trial; `ghostCodec` packs it; `GhostStore` keeps the best run per profile and track in IndexedDB (in memory if IndexedDB fails); `GhostPlayer` interpolates it; `GhostShips` draws each ghost in one draw call.
- **The dev ghosts** are committed in `public/game/ghosts/` and baked by `npm run ghosts:bake`. A guard test fails when a track or the physics changes until they are re-baked.

### 8.6 Input devices (`src/physics`)
- **`InputManager`** merges keyboard, pad (standard mapping, polled each frame) and touch into one `ControlInput` per fixed step, and edge-triggered menu actions for the UI. It tracks the last-used device, and prompts, the layout and the touch controls follow it.
- **Bindings** for keys and pad buttons are settings (`save/schema` defaults, rebound in Settings → Controls). `core/controlNames.ts` names them for prompts.
- **Touch** (`TouchInput`, `touchSteer.ts`, and `game/TouchControls.ts` for the DOM): a floating steering slider under the left thumb (pushed to the edge it air-brakes, or the air-brakes are buttons), BOOST, BRAKE and ITEM under the right thumb, auto-accelerate by default.
- **Tilt** (`TiltInput`, `tilt.ts`) can replace the slider's steer, after the motion permission on iOS, with CALIBRATE.
- **Assists** (`Assists.ts`): auto-accelerate, steering help, no knock-outs and early boost, from the profile, applied on top of the raw input before physics.
- **The iOS app** (Capacitor, `ios/`, `src/native`) adds haptics; pad rumble goes through the browser's Gamepad API where it exists.

### 8.7 Flags (`src/core/features.ts`)
One flag remains: `expansion` (the three 2.1 worlds, the Storm Cup, part variants and the Aero slot, waiting for their looks). M8d removed the flags of the finished milestones (`profiles`, `garage`, `worlds`, `tiers`, `touch`, `modes`) and every branch that read them; M6d removed `music` with v1's audio graph. `?features=` and `VITE_FEATURES` ignore names they do not know, so old links and build commands still work.

### 8.8 Audio (`src/audio`, M6)
[`v2/SPEC.md`](v2/SPEC.md) §8 says what and why; [`v2/IMPLEMENTATION.md`](v2/IMPLEMENTATION.md) §M6 has the graph, the event-to-sound table, the song table and each PR's "As built" notes.
- **`AudioSystem`** is the App's one audio object (it replaced v1's `game/AudioSystem.ts`). Beneath it: `AudioEngine` (the context, created on the first input; the graph: music, sfx, ui and ambience buses under the master, v1's compressor, an output trim, a limiter and a −3 dBFS soft clip, MONO, the echo send; the ringer switch through `navigator.audioSession = 'ambient'`; a hidden page pauses the race), `SfxBank` (v1's procedural recipes and the jsfxr-style presets, a 28-voice pool by priority), `RaceSounds` (one race: the player's engine per class, `RivalVoices` for the two nearest rivals, the telegraphs, `AmbiencePlayer` for the world's ambience and the crowd, the echo in the pipe and on the Spine), `MenuSounds` (menus, shop, results, the stinger queue) and `MusicPlayer` with the pure `MusicDirector`.
- **Nothing audio happens in the physics step:** the race bus's handlers only queue; `RaceSounds.update` drains the queue once per rendered frame.
- **The music, the presets and the ambience are rendered, not played live:** a synthesiser in plain TypeScript (`audio/dsp/`) renders them in a Web Worker (`audio/render/`) into looping buffers, with a sliced main-thread fallback. The same code runs in the unit tests, which measure every song's loudness and seam.
- **Every level is in one table**, `audio/mixLevels.ts`. The mix measures about −18 LUFS over a race at the default sliders (`?perf=1` shows the meter).
- **SOUND TEST** (Settings → Sound, or `?jukebox=1`) plays every song, stinger and sound by name. `npm run songs:export` writes listening files of the songs, stingers, ambience and crowd.
