# Owner checks still open (2026-12-13)

Everything below is built and merged (or in the release PR). Each line is a look, listening or device check that only
the owner can make on the iPhone 18 Pro Max and the iPad Air 11". They were spread over a dozen sections of
`IMPLEMENTATION.md`; the 2.1 QA checklist (`RELEASE_2.1.md`) covers them all in one pass, and the last column says
which item does.

When a check passes, tick it in the section named in the second column and delete its line here. When one fails, open
an issue or a PR comment; the section says what the levers are.

| What | Section | PR | The check | QA item |
|---|---|---|---|---|
| Ships: the six chassis and the parts | §V.7 | #29, #30 | Look approval; 8 ships on Neon Bay, every chassis, 60 fps | 9 |
| Cups | §X1 | #33 | A cup by pad only on iOS | 5 |
| Environment effects | §X2 | #34 | Neon Bay's set; device gate | 4 |
| Sidegrades and Aero | §X3 | #35 | The new parts' look; device gate | 7, 9 |
| Tempest Spire, Cinder Forge, Abyss Line | §X4–§X6 | #37–#39, #66 (with #68, #70) | Looks approved with #66 (2026-12-13); the device gate on each | 3, 5, 6 |
| Effects on the 2.0 worlds | §X7 | #52 | Look per world; Jade Ruins and Cryo Station on both devices | 4 |
| Audio | §M6 | #54–#57 | The listening approval of the whole sound set; the device gate with every sound on; the pre-M6 baseline was never posted, so compare against the last TestFlight build | 10, 3 |
| Touch, tilt, assists, comfort | §M7 | #41–#44 | Device gates by touch with no pad | 2, 7, 14 |
| World Tour, Time Trial, the championship, the tutorial | §M8 | #45–#50 | The 2.0 QA checklist (§M8d) | 1, 2, 5, 6, 15 |
| Hangar Bay | §G | #59–#62 | Pad-only and touch-only flows; garage fps; accent lines in races | 7, 8, 9 |
| Scenery on the five 2.0 worlds | §S | #64 | Look per world; Jade Ruins and Neon Bay, p95 ≤ 0.5 ms over the build before | 4 |
| Beta feedback | §BF | #69 | The app-switch matrix; silent mode; walls and the energy warning by ear | 11, 12, 13, 15 |
| The 2.1 release | §R21 | the release PR | The whole QA checklist, then the merge | 1–16 |
| Ghost duels | §GD | the GD+DP PR | Two devices: CHALLENGE → AirDrop → open in MachZero → RACE NOW → send one back; Messages and Files too; a non-duel file is refused; AirDrop to a closed app gives one NEW RIVAL dialog, not two | — |
| Duels: the second look | §DP | the GD+DP PR | On the iPad Air, CHALLENGE's share popover; in Safari, CHALLENGE downloads when sharing is refused; a rival on another chassis beside yours; frame time with three ghosts on the iPhone (Performance panel); a duel opened mid-race (a toast, then the dialog on TIME TRIAL) and while no profile is active | — |
| Party mode | §DP | the GD+DP PR | A 3-driver party on the iPhone by touch: names by keyboard and 🎲; each run races the leader's ghost; the board between runs; the same by pad | — |
