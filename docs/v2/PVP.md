# PvP: how MachZero could race people (exploration, 2026-12-14)

> **Phase 1 is built:** ghost duels (option A, IMPLEMENTATION §GD, 2026-12-18) and pass-and-play (option D, "party
> mode", §DP, 2026-12-22), on branch `v2/ghost-duels`.
> - Party mode lets 2–8 drivers take turns on one phone. Each run races the leader's ghost rather than the previous
>   driver's, and a board between runs shows the standings.
> - Phase 2 (B, leaderboards) waits for the owner.

Asked: "explore how we would do PvP either in the beta or once it launches". This is a study, not a plan of record. Nothing here is built. SPEC §Non-goals lists online multiplayer, accounts, cloud saves and global leaderboards as 2.0 non-goals and "candidates for 2.1; Supabase is available". Before any of it moves into IMPLEMENTATION, the owner picks a phase below.

## What we already have

| Piece | Where | Why it matters for PvP |
|---|---|---|
| Ghosts: a **pose** recording at 20 Hz, 13 bytes a sample, 21–30 KB a run | `game/ghost/ghostCodec.ts` | It plays back the same on every device, whatever the physics does there. You can race a ghost from someone else's phone today; the only missing part is getting the file onto your phone. |
| Time Trial already races two ghosts (`kind: 'best' \| 'dev'`) | `app/App.ts` (`trial.ghosts`), `modes/TimeTrial.ts` | A friend's ghost would be a third kind (`'rival'`), not a new mode. |
| Fixed 120 Hz physics step | `core/config.ts` `FIXED_DT` | Every client steps the same way. |
| Hazards run on the race clock (`PhysicsSystem.hazardTime`), not wall-clock | gates, mines, lightning | Two phones that agree on the start time see the same gates and mines, with no extra sync. |
| Headless sims of whole races in Node | `src/sim/*.sim.test.ts` | A server could re-run a submitted race to check it (see "Cheating"). |
| Ghost storage per profile and track | `save/GhostStore.ts` (IndexedDB) | Would need a separate slot for rival ghosts. |

What is missing for live racing: the race assumes one human. `RaceManager` picks `isPlayer`, and `ItemSystem` has a single `host.player`. Every other ship is CPU-driven (`AIDriver`). A remote racer would be a new driver type that is fed from the network instead of the AI.

## The options

### A. Ghost duels: asynchronous, "beat my time" (fits the beta)

You finish a Time Trial and tap **Challenge**. The share sheet sends a small file or link (the ghost plus your track, chassis and time) by Messages or AirDrop. Your friend opens it, MachZero races them against your ghost, and they can send theirs back.

- **No server, no accounts, no netcode.** The data already exists and already plays back on every device.
- **Cost:** about $0 to run. The build is one Capacitor share/open-URL plugin, an import screen, a `'rival'` ghost kind, and a rival slot in `GhostStore`.
- **It is PvP in the way most players use it:** the friend race, the trash talk. Trackmania-style racers live on this.
- **Limits:** not head-to-head. Items, the EMP and the shield are off, as in Time Trial today, so this is a pure driving duel.
- **Cheating:** a file can be edited. Between friends that doesn't matter. It does matter the moment there is a public leaderboard (option B).

### B. Leaderboards with downloadable ghosts: asynchronous, with a backend (late beta or 2.1)

These are option A's ghosts, kept on a server: a top-10 per track, a weekly challenge track, "race the ghost just above you".

- **Backend:** Supabase is already earmarked (SPEC). It would hold a `runs` table (track, chassis, time, lap times, player), the ghost files in Storage, and anonymous sign-in, plus Sign in with Apple for a name that follows you between devices.
- **Game Center** on iOS gives leaderboards and friends for free, but it cannot store a ghost with a score (an entry carries only a 64-bit context). It also leaves out the web build. It could be used for friends lists and leaderboards next to our own ghost storage.
- **Cheating is now real.** A pose recording can be faked, so a server must check what it accepts:
  1. **Cheap plausibility checks, from day one:** top speed and acceleration per sample against the chassis's stats, checkpoint order, lap times that add up to the total, no teleports between samples.
  2. **Replay verification, later:** record the **inputs** alongside the poses, and have the server re-run the race in the Node sim we already have. Accept the run if its finish time matches. This needs the sim to agree across devices (see "Determinism"). Until it does, flag outliers for review instead of rejecting them.

### C. Live online races: 2–6 people in one race (after launch)

This is the real thing, and by far the biggest build. The design that suits a fast physics racer on phones:

- **Each phone owns its own ship.** You simulate your ship locally, exactly as now, so steering has no added latency. About 20–30 times a second you send its state (position, rotation, velocity, boost and energy: roughly 40 bytes).
- **Other ships are drawn from those snapshots,** about 100 ms in the past and interpolated, with a short extrapolation when a packet is late. This is the usual model for kart and arcade racers.
- **Ship-to-ship contact:** remote ships are kinematic bodies on your phone. You feel the bump; they get a matching nudge in your next message. Contact feels soft at high ping, which is acceptable for a hover racer.
- **Items:** the user of an EMP or mine sends the event. The **victim's** phone decides whether it hit, against its own true position, and broadcasts the result. Nobody is hit by something that missed on their own screen.
- **Hazards:** a shared start time on the race clock, and they already match.
- **Not lockstep or rollback.** Rollback re-simulates the whole Rapier world several steps per frame whenever a late input arrives. With 6–8 hover ships at 120 Hz on a phone, that is too much CPU and battery. It also needs bit-for-bit determinism on every device (below).
- **Not a server-authoritative simulation either.** Running Rapier per room on a server costs real money per match, and without heavy client prediction it adds round-trip lag to your own steering.

**Transport:**

| Option | For | Against |
|---|---|---|
| **WebSocket relay** (one small room server: Node or Bun on Fly.io, or Cloudflare Durable Objects with one object per room) | Simple, works in every WKWebView and browser, one place to check messages | TCP: one lost packet stalls the others for a moment (fine at 20 Hz on good networks, noticeable on poor 4G) |
| **WebRTC data channels**, peer-to-peer (unreliable and unordered) | Lowest latency, no traffic through our server | Needs signalling plus a TURN server for phones behind strict NAT (often mobile carriers), harder to debug, no central check |
| **Supabase Realtime** broadcast | Already earmarked, no new service | Per-project message quotas: 6 ships × 20 Hz is 120 messages a second per room before fan-out, so check the plan's limits before relying on it |
| **Game Center** real-time matches (`GKMatch`) | Friends invites and matchmaking built in, Apple carries the traffic | iOS only, needs a native Swift plugin for Capacitor, no web build |

The recommendation, if we go live: a **WebSocket relay with private room codes** (a 6-letter code, friends only) for the first version. Add Game Center invites as a native extra later.

**Fairness in live races:** turn off the CPU catch-up assists. Offer a **Stock** class (every ship at fixed stats, parts ignored) so progression doesn't decide the race, next to an **Open** class with your own build. Match by tier.

### D. Local multiplayer

- **Pass-and-play ("hot seat")** on one phone: take turns on the same track, each driver races the previous driver's ghost, and the standings are shown at the end. It is option A with no sharing, so it is nearly free once A exists. It is good for the beta and for parties.
- **Split-screen** on a phone: no. The screen is too small, and two views double the render cost on the devices we already budget for. It might come later on iPad or desktop only.

## Determinism: how far the sim agrees between devices

Rapier itself runs in WebAssembly, and WASM float maths is IEEE-defined, so the same `.wasm` should step identically on any phone. The risk is in our own TypeScript. JavaScript's `Math.sin`, `cos`, `atan2`, `exp` and `pow` are allowed to differ between engines: V8 in Node and Chrome, JavaScriptCore on the iPhone. There are 18 such calls in `src/physics/`, 9 of them in `ShipController.ts`. Also, the app uses `@dimforge/rapier3d` while the sims use `-compat`, two builds of the same version.

Replay verification (B.2) and any lockstep design depend on this. The test before trusting it: record the inputs of one race on an iPhone, replay them in the Node sim, and compare the finish times and the final pose. If they drift, route the physics maths through one deterministic implementation. Live racing as described in C does **not** need any of this, because each phone owns its ship.

## Beyond the code

- **App Store:**
  - Online features change the privacy label: identifiers and gameplay content.
  - Accounts must be deletable in the app (guideline 5.1.1(v)).
  - A third-party login means also offering Sign in with Apple (4.8).
  - Anything other players can see, such as pilot names or ship liveries, counts as user-generated content (1.2): it needs a name filter plus report and block.
  - **No text or voice chat** keeps most of this away. Stick to preset quick messages ("GG", "Rematch?").
  - The age rating questionnaire also needs revisiting.
- **Costs:**
  - A: about none.
  - B: a Supabase plan plus storage of about 25 KB a ghost, small.
  - C: a relay server per region. It is cheap while traffic is small, but it is a service someone must keep running, along with on-call, abuse handling and versioning: clients on old builds must be kept out of a room by a protocol version check.
- **Beta testers:** TestFlight testers are few and spread over time zones. A live mode would often find no one to race. Asynchronous modes (A and B) suit a small, spread-out audience. Live (C) needs launch-level numbers, or friends who arrange to play.

## Recommendation, in phases

| Phase | What | Backend | Size |
|---|---|---|---|
| **Beta, next** | **Ghost duels** (A) and **pass-and-play** (D) | None | Small: share/import plugin, rival ghost kind and slot, import screen, e2e |
| **Late beta or 2.1** | **Leaderboards and a weekly challenge with downloadable ghosts** (B), with plausibility checks | Supabase: anonymous plus Sign in with Apple; runs table plus storage | Medium |
| **Spike before committing to C** | Two phones, one relay, two ships, no items: measure latency, bandwidth and feel on 4G. Run the input-replay determinism test at the same time | Throwaway relay | 1–2 sessions |
| **After launch** | **Live rooms** (C): friend room codes, 2–6 ships, Stock and Open classes, victim-side item hits, quick messages only | WebSocket relay; Game Center invites later | Large: a milestone of its own |

Ghost duels deliver most of what people want from PvP (beating a friend) at a fraction of the risk. They work for a small beta audience, and every piece of them carries over: the ghosts and the rival slot become the leaderboard downloads of B and the warm-up for C.
