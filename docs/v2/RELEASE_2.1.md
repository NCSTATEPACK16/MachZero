# MachZero 2.1 (iOS 1.2.0): release notes and QA checklist

IMPLEMENTATION §R21 is the build plan. This file holds the text for App Store Connect and the one device pass that
closes every check still open (`OWNER_CHECKS.md` maps each one to an item here).

## What's New (App Store, version 1.2.0)

Written against 1.1.0 (MachZero 2.0, 2026-11-23). Builds after it reached TestFlight under 1.1.0, so trim the lines
your testers already had if the App Store's last version is newer than that.

> **MachZero 2.1**
>
> • Three new worlds. Tempest Spire: an art-deco city above a thunderstorm, with crosswinds and lightning strikes.
> Cinder Forge: a foundry in a volcano, with a dive into the crater (the Plunge) and lava geysers. Abyss Line: an
> undersea city of glass and brass, where you ride around the outside of a tube (the Spine) past pressure jets.
> • The World Tour runs on to eight worlds. If you've cleared Orbital Ring, Tempest Spire is already open.
> • The Storm Cup: five races across old and new worlds. Win both cups to open the Championship.
> • A fifth part slot, Aero, and two versions of every part from Mk II up, so you can trade speed for grip or armour.
> • The new garage, Hangar Bay: see each part on your ship before you buy it.
> • A soundtrack made for every world, engine sounds for each class, the crowd and each world's ambience.
> • Weather and more scenery on every world: rain, embers, bubbles, fog and light shafts.
> • Fixes from TestFlight: sound comes back after you leave the app, walls and scraping make a sound, a warning when
> energy runs low, and the tutorial's prompts stay clear of your ship on iPhone.

## What to Test (TestFlight, build notes)

> MachZero 2.1. New: three worlds (Tempest Spire, Cinder Forge, Abyss Line), the Storm Cup and the Championship, the
> Aero slot and A/B parts. Please race each new world and tell us if anything feels unfair, if the frame rate drops,
> or if the sound cuts out (especially after a call, Siri, or switching apps).

## QA checklist (the owner, iPhone 18 Pro Max and iPad Air 11")

Build: `npm run ios:sync` from the release branch (no flags needed: `expansion` is on), then Archive and Upload
(`docs/IOS_TESTFLIGHT.md`). Turn on Settings → Graphics → PERFORMANCE PANEL, and screenshot its end-of-race summary
for every fps item. Pass is 60 fps with p95 no more than 1 ms above the last TestFlight build (0.5 ms for item 4).

**Saves and progress**

1. Before updating: export the save from the current build (Settings → Saves). After updating, it loads with its
   credits, parts, records and trophies; if Orbital Ring was cleared, Tempest Spire is open and the next two are
   locked.
2. A new Rookie profile by touch: the tutorial on the first race, clear Neon Bay, the unlock, buy a Mk II part.

**The new worlds** (looks approved with #66; these are the device gates)

3. An 8-ship race on Tempest Spire, Cinder Forge and Abyss Line at the device's own preset: 60 fps on each. Watch
   Abyss Line's kelp near the road and the glass tunnel: they are its heaviest parts.
4. An 8-ship race on Jade Ruins (the heaviest of the five 2.0 worlds) and Neon Bay: 60 fps, p95 ≤ 0.5 ms over the
   last build (the scenery pass, §S). Look over each 2.0 world's new scenery once.
5. The Storm Cup start to finish by pad on iOS, then the Championship card (locked until both cups are won).
6. Time Trial on Abyss Line with both ghosts: 60 fps.

**Garage (Hangar Bay) and ships**

7. Pad only, then touch only: buy, fit, refit, cancel, switch ship, paint, items, leave. The Aero tab and a B part.
8. ENGINE picked for 20 s, then BOOSTER for 20 s: 60 fps. On the iPhone, the callout lines follow the parts.
9. Each chassis (Comet, Dart, Arrow, Wisp, Bastion, Titan) and the parts across the tiers look right, in the hangar
   and in a race against Legend rivals (the accent lines).

**Sound** (one listening pass covers M6 and BF)

10. A race on each class of ship: the engine voices, the rivals passing, each world's ambience, the crowd, the echo
    in Cryo Station's pipe. Nothing harsh at the default volume.
11. Leave and come back in the menu, the countdown, a race and the pause menu: Home, lock, the app switcher, Control
    Center, a call or FaceTime, Siri, a timer alarm, a notification banner, AirPods on and off mid-race. Note whether
    sound returns by itself or on the first touch.
12. Ringer on silent: Settings → Sound → Sound in silent mode off (silent), then on (plays). Pad only, no touch: a pad
    button brings sound back, or "Tap for sound" shows.
13. Walls: a tap on a brush, a clang on a hit, a slam with a ring; scraping grinds from that side. Under 25% energy
    one sting then a klaxon every 1.2 s; under 10% faster with a red edge pulse.

**Comfort**

14. Reduced motion, colour-blind mode and EXTRA LARGE once each on the map, the results, the hangar and a race.
15. The tutorial prompt on a new Rookie profile's first race: top-left, clear of the ship; SKIP is easy to hit.

**Release**

16. All clear: merge the release PR, then upload the 1.2.0 build for review with the What's New above.
