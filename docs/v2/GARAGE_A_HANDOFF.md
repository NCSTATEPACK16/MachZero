# Handoff: the Garage redesign, layout A "Hangar Bay" (2026-12-07)

The owner asked to make the race vehicles more impressive and the upgrades more complex in look and feel. Three
clickable prototypes were made; **the owner picked A, "Hangar Bay"** (2026-12-07). No spec had been written yet
when this handoff was made.

> **Update (2026-12-07): the spec is written.** SPEC §13 and IMPLEMENTATION §G, after one round of questions with the owner. Those two sections supersede the open questions below. The build prompt is in `NEXT_SESSION.md`.

## Where things stand (read first)

- **M6 (audio) is merged.** M6d was [NCSTATEPACK16/MachZero#57](https://github.com/NCSTATEPACK16/MachZero/pull/57), merged 2026-12-01; `music` is no longer a flag
  (`FEATURE_NAMES` is `['expansion']`). **Never posted on #57:** the device gate (fps against the baseline on Jade Ruins
  and Orbital Ring, ringer switch, AirPods, background and resume, pad-only and touch-only races), the listening
  approval of the sound set, and **the pre-M6 baseline p95** (still not measured). Ask for them when it helps; don't block
  on them. IMPLEMENTATION §M6d "As built" is the record (every level in `src/audio/mixLevels.ts`; the mix measured
  −17.9 LUFS; v1's sounds rendered once in an OfflineAudioContext).
- **Still waiting on the owner from earlier:** the 2.1 world looks X4–X6 (need `assets/reference/worlds/<id>/chosen.jpg`),
  X3's look approval of the 16 new parts (then `expansion` turns on), §V2/§V3's look approval and iPad gate.
- **This handoff's own branch:** `claude/zen-knuth-uw6y2i` (docs only, restarted from `main` at `6f0c2e2`).

## The three prototypes (for reference)

- Canvas: https://claude.ai/artifact/EeDTetmWN4i4chH8ECpH7h (private to the owner; read it with the Artifact tool's
  `read` action, never a web fetch). Artboards: `Main.dc.html` = **A · Hangar Bay (chosen)**, `Blueprint.dc.html` = B,
  `TechTree.dc.html` = C.
- **A's source is copied into the repo** as `docs/v2/garage-a/HangarBay.dc.html` (a Design-canvas component: the
  markup and its `class Component` logic are the reference; it needs the canvas runtime to render, so read it, don't
  serve it).
- B (Blueprint Workshop: mod sockets per tier, tuning sliders, a power and weight budget) and C (Tech Tree: research
  trees, perks, mastery trims, a chassis Signature capstone, a radar chart) were **not** picked. Don't build their
  mechanics unless the owner asks; a few ideas could be offered as later options (see "Open questions").

## What A is (as prototyped)

One 1280×800 screen, in the game's neon tokens (`src/ui/tokens.css`: night `#05030f`, cyan `#19f0ff`, magenta
`#ff2bd6`, amber `#ffb319` for credits, lime `#7dff3a` for gains, red `#ff3344` for losses; heavy italic condensed headings):

1. **Header:** ‹ MENU; kicker "HANGAR BAY" over "GARAGE"; a chassis switcher in the middle (‹ COMET ›, "BALANCED · 3 OF 6");
   credits on the right.
2. **The ship is the hero (left two-thirds):** the ship large on a glowing hover pad, with **five callout chips** joined to
   their part on the ship by leader lines: ENGINE (rear nozzle), BOOSTER (pods), STABILIZER (tail fins), HULL (side
   plates), AERO (nose/canards). Each chip shows the slot, the fitted part's name and **four tier pips** (filled cyan for
   variant A, magenta for B). Clicking a chip selects that slot.
3. **Performance panel (right third):** six bars (TOP SPEED, ACCEL, BOOST, HANDLING, ARMOR, ENERGY) with the
   preview's gain in lime and loss in red, a "+3 / −2" delta per stat, and "Preview: <part>" / "As fitted".
4. **Upgrade path (bottom strip):** the selected slot's tiers left to right, **STOCK → MK II → MK III → PROTOTYPE**, with
   price per tier and arrows between columns; each tier from Mk II on **forks into its A and B variant cards** (Aero has
   one line). Each card: name ("MK III SPRINT"), its real deltas ("+4 speed · +11 accel"), and a state
   (FITTED in lime, OWNED in cyan, price in amber). Clicking a card **previews it on the ship and the bars**; a
   CANCEL and one action button: "FIT <part>", "BUY & FIT · 1,500 CR", or "NEED 1,500 CR" (disabled).
5. **The ship visibly changes with each preview:** bigger engine flame and cooling fins (engine), boost thrusters
   (booster), extra fins, airbrake flaps and lit fin edges (stabilizer), armour plates and a shield outline at
   Prototype (hull), canards and winglets (aero). **Variant A glows cyan, variant B magenta.**

## What already exists in the game (build on it; don't rebuild it)

- **3D ships and parts are real:** six GROUNDED chassis (§V3) and **32 part models** (§V2 + X3: `<slot>_t<tier>`,
  `<slot>_t<tier>b`, `aero_t0..3`) whose look already climbs the tier ladder (Stock plate → Mk II fins + glow line →
  Mk III carbon + machined collars → Prototype exposed glowing core) and whose B variants differ in silhouette.
  Sockets: `socket_engine`, `socket_booster_R/L`, `socket_stabilizer`, `socket_hull`, `socket_aero`,
  `socket_exhaust_R/L` (`graphics/ShipAssembly.ts`). So A's "ship changes with the part" is **already true in 3D**:
  the spec is about presenting it (the callouts, the preview, the hangar), plus whatever extra "impressive" the owner wants.
- **The Garage today** (`src/ui/screens/Garage.tsx`, 509 lines): two columns. Left: the WebGL turntable
  (`graphics/ShipPreview.ts` via `GraphicsSystem` `setPreview`/`orbitPreview`; drawn in a scissor viewport on a cleared
  canvas; LOD0 + full materials + shadow always; drag/stick orbit, wheel/LB-RB/pinch zoom, auto-spin) and `StatBars`
  (five bars with a ghost for the preview). Right: tabs SHIP · ENGINE · BOOSTER · STABILIZER · HULL · (AERO with
  `expansion`) · PAINT · ITEMS, and tier cards (`offersFor`, paired A/B with `expansion`), hover/focus previews the part
  on the turntable, and `ConfirmBuy`. Stats come from `ui/garageModel.ts`. Economy: `content/economy.ts` (`buyPart`,
  `equipPart` with a variant); parts data `content/parts.ts`; prices 600 / 1,500 / 3,200; nothing can be sold.
- **Gating:** the Aero tab and the B variants show only with `expansion` (off on `main` until X3's look approval).
  The new garage must work both ways (no Aero chip and no B cards with `expansion` off).
- **Tests to keep green:** `e2e/garage.spec.ts` (buys and fits every chassis × tier × variant on Low/Med/High; menus by
  keyboard and pad), the touch specs (44-point targets, drag/pinch), `ui/garageModel` unit tests.
- **Sounds exist** for the shop (`ui.buy`, `ui.equip`, `ui.deny`, menu moves) via `MenuSounds`; reuse them.

## The design gap: from the 2D prototype to the real 3D garage

- **Callouts on a 3D ship:** project each slot's socket (part bounding-box centre) through the preview camera each
  frame to place the chip anchors and leader lines (an SVG/DOM overlay over the turntable). While the ship spins, the
  lines must track (or the turntable stops at a "callout angle" when a slot is selected; decide in the interview).
- **Preview on select, not only hover:** today hover/focus previews; A makes a card **click** a sticky preview with
  FIT / BUY & FIT. Pad: Ⓐ previews, Ⓐ again confirms (or a "hold" pattern); Ⓑ cancels. Touch has no hover: A fits touch better.
- **Variant colours:** A shows variant glow cyan/magenta on the ship. In the game the glow colour comes from the
  **livery**; tinting a part's glow by variant would override the livery on that part. Decide.
- **Small screens:** the iPhone landscape is ~956×440 CSS px; the prototype is 1280×800. The spec needs a compact
  layout (e.g. chips become a slot rail; the upgrade path scrolls horizontally; the stats panel collapses) and the
  44-point rule. `docs/v2/shots/` has current garage shots for both sizes.
- **Where PAINT, ITEMS and the chassis list go** (they are tabs today; A has a chassis switcher in the header).

## Open questions for the design interview (ask once, in one AskUserQuestion round, then decide)

1. Turntable behaviour with callouts: keep spinning with tracking lines, or snap to a 3/4 "callout pose" while in the garage?
2. Variant B shown how on the ship: magenta glow on that part, or keep the livery glow and mark variants only in the UI?
3. "More impressive vehicles": which extras (pick any): hangar staging (lights, floor reflection, pad glow pulse),
   an idle engine/boost-fire preview when a part is selected, a short "fit" animation (the part swaps in with a
   flash/sound), per-tier emissive accents on the chassis itself.
4. PAINT and ITEMS: header buttons, or keep a small tab row?
5. Anything from B or C to keep for later (mod sockets, tuning sliders, perks/mastery trims, a chassis Signature)? Default: none in this milestone.
6. Ship it behind a new flag (e.g. `garage2`) until the owner's look approval, or replace the garage in one PR? Default: a flag, as every milestone did.

## Rules to carry over (IMPLEMENTATION §0)

Opus implements; sub-agents read-only. One branch per milestone, PR into `main`, never merge or push to `main`.
Tests first; never loosen an assertion. Before every push: `npm run typecheck && npm test && npm run build && npm run
size && npm run smoke`. Every PR ships to Netlify and iOS (pad-only, touch, safe areas). Budgets: App JS ≤ 600 KB gzip
(today ~441 KB), `public/game` must not grow without saying so, 60 fps with p95 ≤ baseline + 1 ms on both devices, no new
per-frame allocation, garage draw calls stay one ship. No session ids, model names or attribution lines in commits.
`npm run codebase` at the end. Never commit `ios/App/App.xcodeproj/project.pbxproj`; leave `docs/v2/FABLE_PROMPT*.md` alone.

## Paste this prompt to start the next session

```
You are the Principal Engineer building MachZero, a Three.js + Rapier + Vite anti-gravity racer. It is live at
https://machzero.netlify.app (MachZero 2.0) and on TestFlight as an iOS app (Capacitor 8, version 1.1.0). The owner
tests on an iPhone 18 Pro Max and an iPad Air 11" with an 8BitDo SN30 Pro pad in X-input mode, and by touch. Players
are ages 7 to 70. Repo: NCSTATEPACK16/MachZero; in a cloud container it is the checkout you are in.

THIS SESSION: write the spec for the Garage redesign the owner picked: layout A, "Hangar Bay" (2026-12-07). Docs
only, no game code: a new SPEC.md section (what and why) and a new IMPLEMENTATION.md milestone (the how: design
decisions, files, build steps tests-first, budgets, done-when, the device gate), then update NEXT_SESSION.md with the
prompt for the build session. Work on branch claude/zen-knuth-uw6y2i (fetch it: it holds the handoff); push there;
do not open a PR unless the owner asks.

READ FIRST, in this order:
  1. docs/v2/GARAGE_A_HANDOFF.md (the whole of it: the state of the project, what A is, what already exists, the gap
     from the 2D prototype to the 3D garage, and the open questions).
  2. docs/v2/garage-a/HangarBay.dc.html (the chosen prototype's markup and logic). The canvas with all three
     prototypes is https://claude.ai/artifact/EeDTetmWN4i4chH8ECpH7h (read it with the Artifact tool if you need to).
  3. docs/v2/SPEC.md §5 (ships and parts), §10.5 (upgrades), §11.5 (menus by touch); docs/v2/IMPLEMENTATION.md §0,
     §M2.3 (the garage), §V (vehicle visuals: V.2 rendering rules, the V2/V3 as-built notes), §X3 (variants and Aero).
  4. The code: src/ui/screens/Garage.tsx, src/ui/garageModel.ts, src/graphics/ShipPreview.ts and GraphicsSystem's
     preview methods, src/graphics/ShipAssembly.ts (sockets), src/content/parts.ts, src/content/economy.ts,
     e2e/garage.spec.ts, and the garage screenshots under docs/v2/shots/.

THEN: one AskUserQuestion round with the handoff's open questions (at most 4 questions; fold the rest into
decisions you state). Then write the spec in the house style of §M6 and §X3: settled decisions in a table or list,
facts checked in the code, a file table, build steps tests-first with commits per step, budgets (App JS, draw calls,
fps p95 ≤ baseline + 1 ms on both devices, iPhone landscape ~956×440), done-when, and the owner's gate (look
approval on both devices, pad-only and touch-only garage use). Keep the existing parts, prices, economy and 3D models;
the milestone is the presentation and the "impressive" extras the owner picks. Confirm any library API you rely on
with Context7 (or web search, and say so).

RULES: docs only this session; no session ids, model names or attribution lines in commits. Leave
docs/v2/FABLE_PROMPT*.md alone. At the end, report the branch, what the spec decided, and the build-session prompt.
```
