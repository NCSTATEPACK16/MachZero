/**
 * Sunset Mesa, "HIGHWAY 66" (IMPLEMENTATION §M6.3): outrun, 124 BPM, D Dorian. Its signature is the Dorian major IV
 * (G major, with the B natural) under a pulse-lead, a gated snare on 2 and 4, and a driving 16th saw bass that
 * ducks on every kick. Dm–G–Am–C, a chord a bar.
 *
 * Intro (4 bars): the bass and hats, then the kick and the brass stabs. Loop (40 bars, 77.4 s): A B A′ C B′.
 *   A   the theme: A–D–F, then B–D–G over the G chord (the Dorian colour), answered higher
 *   B   F | C | G | Dm, twice: long, high notes
 *   A′  the theme, its answer climbing to D6
 *   C   a breakdown: Dm | Dm | G | G | Am | Am | C | C, four bars of stabs and hats, then the lead comes back
 *   B′  as B, ending on a run down to C5 that leads to A4 at the top
 * Lift (the final lap): off-beat stab chords an octave up, and a ride on the beats.
 */
import type { SongDef } from './format';
import { hits, join, line, on, rep, rest } from './build';

const CH = {
  Dm: { stab: 'D4+F4+A4', hi: 'D5+F5+A5', bass: ['D2', 'D3'] },
  G: { stab: 'D4+G4+B4', hi: 'D5+G5+B5', bass: ['G1', 'G2'] },
  Am: { stab: 'C4+E4+A4', hi: 'C5+E5+A5', bass: ['A1', 'A2'] },
  C: { stab: 'C4+E4+G4', hi: 'C5+E5+G5', bass: ['C2', 'C3'] },
  F: { stab: 'C4+F4+A4', hi: 'C5+F5+A5', bass: ['F1', 'F2'] },
} as const;
type Chord = keyof typeof CH;

const A: Chord[] = ['Dm', 'G', 'Am', 'C', 'Dm', 'G', 'Am', 'C'];
const B: Chord[] = ['F', 'C', 'G', 'Dm', 'F', 'C', 'G', 'G'];
const C: Chord[] = ['Dm', 'Dm', 'G', 'G', 'Am', 'Am', 'C', 'C'];

/** The driving bass: 16ths, the octave on each beat's third 16th. */
const bass = (cs: Chord[]) => join(...cs.map((c) => line(rep(`${CH[c].bass[0]}:1 ${CH[c].bass[0]}:1 ${CH[c].bass[1]}:1 ${CH[c].bass[0]}:1`, 4))));
const stabs = (cs: Chord[], pic = '......x.....x...') => join(...cs.map((c) => on(pic, CH[c].stab)));
const offbeats = (cs: Chord[]) => join(...cs.map((c) => on('..x...x...x...x.', CH[c].hi)));

const KICK = hits('x...x...x...x...');
const SNARE = hits('....x.......x...');
const HAT8 = hits('x.X.x.X.x.X.x.X.');
const HAT16 = hits('xxXxxxXxxxXxxxXx');
const RIDE = hits('X...x...X...x...');

const THEME = 'A4:4 D5:4 F5:4 E5:2 D5:2 | B4:4 D5:4 G5:8 | A5:4 G5:2 E5:2 C5:4 E5:4 | D5:12 .:4';
const HIGH = 'C6:8 A5:8 | G5:8 E5:8 | D5:4 G5:4 B5:8 | A5:16 | C6:4 A5:4 F5:8 | E5:4 G5:4 C6:8 | B5:8 A5:4 G5:4';

export const sunsetMesa: SongDef = {
  id: 'sunset-mesa',
  title: 'SUNSET MESA — "HIGHWAY 66"',
  bpm: 124,
  key: 'D Dorian',
  tracks: {
    kick: { instrument: 'kick', gain: 0.66 },
    snare: { instrument: 'snare-gated', gain: 0.56, reverb: 0.4 },
    hat: { instrument: 'hat', gain: 0.3, pan: 0.25 },
    bass: { instrument: 'saw-bass', gain: 0.4, params: { cutoff: 640, envAmt: 1.8 }, pump: { by: 'kick', depth: 0.55, release: 0.16 } },
    stab: { instrument: 'stab', gain: 0.34, pan: -0.2, reverb: 0.3, delay: 0.15 },
    lead: { instrument: 'pulse-lead', gain: 0.46, delay: 0.25, reverb: 0.22 },
    stabLift: { instrument: 'stab', gain: 0.34, delay: 0.2, reverb: 0.25, lift: true },
    ride: { instrument: 'ride', gain: 0.34, lift: true },
  },
  patterns: {
    intro: {
      bass: bass(['Dm', 'G', 'Am', 'C']),
      hat: rep(HAT8, 4),
      kick: join(rest(2), rep(KICK, 2)),
      stab: join(rest(2), stabs(['Am', 'C'])),
      snare: join(rest(3), hits('....x.......x.xx')),
    },
    A: {
      kick: rep(KICK, 8),
      snare: rep(SNARE, 8),
      hat: rep(HAT8, 8),
      bass: bass(A),
      stab: stabs(A),
      lead: line(`${THEME} | A4:4 D5:4 F5:4 A5:4 | B5:4 A5:2 G5:2 D5:8 | E5:4 C5:4 A4:4 C5:4 | D5:16`),
      stabLift: offbeats(A),
      ride: rep(RIDE, 8),
    },
    B: {
      kick: rep(KICK, 8),
      snare: rep(SNARE, 8),
      hat: rep(HAT16, 8),
      bass: bass(B),
      stab: stabs(B, 'x.....x.....x...'),
      lead: line(`${HIGH} | D5:8 .:8`),
      stabLift: offbeats(B),
      ride: rep(RIDE, 8),
    },
    A2: {
      kick: rep(KICK, 8),
      snare: rep(SNARE, 8),
      hat: rep(HAT8, 8),
      bass: bass(A),
      stab: stabs(A),
      lead: line(`${THEME} | A5:4 D6:4 C6:4 A5:4 | B5:4 A5:2 G5:2 E5:8 | A5:4 G5:4 E5:4 C5:4 | D5:16`),
      stabLift: offbeats(A),
      ride: rep(RIDE, 8),
    },
    C: {
      kick: join(rest(4), rep(KICK, 4)),
      snare: join(rest(4), rep(SNARE, 3), hits('....x.......xxXX')),
      hat: join(rep(HAT8, 4), rep(HAT16, 4)),
      bass: join(rest(2), line(rep('G1:4', 8)), bass(C.slice(4))),
      stab: join(stabs(C.slice(0, 4), 'x.....x...x.....'), stabs(C.slice(4))),
      lead: line('.:64 | A4:4 C5:4 E5:8 | G5:4 E5:4 C5:8 | E5:4 G5:4 C6:8 | D6:8 B5:8'),
      stabLift: offbeats(C),
      ride: join(rest(4), rep(RIDE, 4)),
    },
    B2: {
      kick: rep(KICK, 8),
      snare: rep(SNARE, 8),
      hat: rep(HAT16, 8),
      bass: bass(B),
      stab: stabs(B, 'x.....x.....x...'),
      lead: line(`${HIGH} | F5:4 E5:4 C5:4 E5:4`),
      stabLift: offbeats(B),
      ride: rep(RIDE, 8),
    },
  },
  intro: ['intro'],
  loop: ['A', 'B', 'A2', 'C', 'B2'],
  fx: { delay: { beats: 0.75, feedback: 0.35, tone: 3200 }, reverb: { size: 0.65, damp: 0.5 } },
};
