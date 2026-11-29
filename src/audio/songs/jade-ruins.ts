/**
 * Jade Ruins, "TEMPLE RUN" (IMPLEMENTATION §M6.3): tribal-synth, 128 BPM, G Phrygian (G A♭ B♭ C D E♭ F, written
 * with sharps: G♯ A♯ D♯). Its signature is a pluck ostinato that leans on the flat second (A♭ against G), over a
 * tom pattern, a shaker, an FM bass in a 3-3-4-3-3 pulse and a breathy pad. A saw-lead sings the melody.
 *
 * Intro (8 bars): the toms and the shaker, the ostinato from bar 3, the bass and the pad from bar 5.
 * Loop (40 bars, 75.0 s): A B A′ C B′.
 *   A   Gm | A♭ | Gm | Fm | Gm | A♭ | B♭ | A♭      a figure rising G–B♭–C–D, falling back to A♭, then answered higher
 *   B   E♭ | Fm | Gm | Gm | E♭ | Fm | A♭ | A♭      high, long notes
 *   A′  A with a higher answer
 *   C   a breakdown: Gm | Gm | A♭ | A♭ | Gm | Gm | Fm | Fm, toms and the ostinato, then the lead returns
 *   B′  as B, ending C–B♭–A♭–B♭, which leads to G4 at the top
 * Lift (the final lap): the toms in double time (the off-beat 16ths), and a high pluck line on the off-beats.
 */
import type { SongDef } from './format';
import { hits, join, line, rep, rest } from './build';

const CH = {
  Gm: { pad: 'G3+A#3+D4', bass: ['G1', 'G2'], ost: 'G4 . D5 G4 . G#4 G4 . D5 G4 . A#4 G#4 . G4 .' },
  'G#': { pad: 'G#3+C4+D#4', bass: ['G#1', 'G#2'], ost: 'G#4 . D#5 G#4 . G4 G#4 . D#5 G#4 . C5 G#4 . G4 .' },
  Fm: { pad: 'F3+G#3+C4', bass: ['F1', 'F2'], ost: 'F4 . C5 F4 . G4 G#4 . C5 F4 . G#4 G4 . F4 .' },
  'A#': { pad: 'F3+A#3+D4', bass: ['A#1', 'A#2'], ost: 'A#4 . F5 A#4 . C5 A#4 . F5 A#4 . D5 C5 . A#4 .' },
  'D#': { pad: 'G3+A#3+D#4', bass: ['D#2', 'D#3'], ost: 'D#4 . A#4 D#4 . F4 G4 . A#4 D#4 . G4 F4 . D#4 .' },
} as const;
type Chord = keyof typeof CH;

const A: Chord[] = ['Gm', 'G#', 'Gm', 'Fm', 'Gm', 'G#', 'A#', 'G#'];
const B: Chord[] = ['D#', 'Fm', 'Gm', 'Gm', 'D#', 'Fm', 'G#', 'G#'];
const C: Chord[] = ['Gm', 'Gm', 'G#', 'G#', 'Gm', 'Gm', 'Fm', 'Fm'];

const pad = (cs: Chord[]) => join(...cs.map((c) => line(`${CH[c].pad}:16`)));
const ost = (cs: Chord[]) => join(...cs.map((c) => CH[c].ost));
/** The bass's 3-3-4-3-3 pulse: low, low, high, low, low. */
const bass = (cs: Chord[]) => join(...cs.map((c) => line(`${CH[c].bass[0]}:3 ${CH[c].bass[0]}:3 ${CH[c].bass[1]}:4 ${CH[c].bass[0]}:3 ${CH[c].bass[0]}:3`)));
/** The lift's pluck line: the ostinato's off-beat eighths an octave up (off the downbeats, where the drums land). */
const high = (cs: Chord[]) => join(...cs.map((c) => CH[c].ost.split(' ').map((t, i) => (t !== '.' && i % 4 === 2 ? t.replace(/\d/, (o) => String(Number(o) + 1)) : '.')).join(' ')));

const LO = hits('x.....x...x.....');
const MID = hits('....x.......x.x.');
const HI = hits('..x.....x......x');
const SHAKER = hits('xxXxxxXxxxXxxxXx');
const DOUBLE = hits('.x.x.x.x.x.x.x.X');

const A_LEAD = 'G4:4 A#4:4 C5:4 D5:4 | D#5:6 D5:2 C5:4 D5:4 | G4:4 A#4:4 C5:4 A#4:4 | G#4:12 .:4';
const B_LEAD = 'A#5:8 G5:8 | G#5:8 F5:8 | G5:4 F5:4 D5:8 | D5:16 | A#5:8 G5:8 | G#5:4 A#5:4 C6:8 | A#5:8 G#5:4 G5:4';

const drums = (bars: number) => ({ lo: rep(LO, bars), mid: rep(MID, bars), hi: rep(HI, bars), shaker: rep(SHAKER, bars), double: rep(DOUBLE, bars) });

export const jadeRuins: SongDef = {
  id: 'jade-ruins',
  title: 'JADE RUINS — "TEMPLE RUN"',
  bpm: 128,
  key: 'G Phrygian',
  tracks: {
    lo: { instrument: 'tom-lo', gain: 0.42, reverb: 0.25 },
    mid: { instrument: 'tom-mid', gain: 0.36, pan: -0.25, reverb: 0.2 },
    hi: { instrument: 'tom-hi', gain: 0.36, pan: 0.25, reverb: 0.2 },
    shaker: { instrument: 'shaker', gain: 0.32, pan: 0.3 },
    bass: { instrument: 'fm-bass', gain: 0.42, params: { drive: 0.3, index: 2.4 } },
    pluck: { instrument: 'pluck', gain: 0.4, pan: -0.2, delay: 0.3 },
    pad: { instrument: 'breath-pad', gain: 0.24, reverb: 0.4 },
    lead: { instrument: 'saw-lead', gain: 0.44, delay: 0.25, reverb: 0.25, params: { cutoff: 2400, vib: 0.2 } },
    double: { instrument: 'tom-mid', gain: 0.16, lift: true },
    pluckHi: { instrument: 'pluck', gain: 0.32, delay: 0.3, reverb: 0.2, lift: true },
  },
  patterns: {
    intro: {
      lo: rep(LO, 8),
      mid: join(rest(2), rep(MID, 6)),
      hi: join(rest(4), rep(HI, 4)),
      shaker: rep(SHAKER, 8),
      pluck: join(rest(2), ost(['Gm', 'G#', 'Gm', 'G#', 'Gm', 'G#'])),
      bass: join(rest(4), bass(['Gm', 'G#', 'Gm', 'Fm'])),
      pad: join(rest(4), pad(['Gm', 'G#', 'Gm', 'Fm'])),
    },
    A: { ...drums(8), bass: bass(A), pad: pad(A), pluck: ost(A), pluckHi: high(A), lead: line(`${A_LEAD} | G4:4 A#4:4 C5:4 D5:4 | D#5:4 F5:4 G5:8 | F5:4 D5:4 A#4:4 D5:4 | C5:8 G#4:8`) },
    B: { ...drums(8), bass: bass(B), pad: pad(B), pluck: ost(B), pluckHi: high(B), lead: line(`${B_LEAD} | G5:8 F5:4 D#5:4`) },
    A2: { ...drums(8), bass: bass(A), pad: pad(A), pluck: ost(A), pluckHi: high(A), lead: line(`${A_LEAD} | D5:4 G5:4 A#5:4 G5:4 | C6:8 A#5:4 G#5:4 | A#5:4 F5:4 D5:4 F5:4 | D#5:8 C5:8`) },
    C: {
      lo: rep(LO, 8),
      mid: rep(MID, 8),
      hi: join(rest(4), rep(HI, 4)),
      shaker: join(rest(2), rep(SHAKER, 6)),
      double: rep(DOUBLE, 8),
      pluck: ost(C),
      pluckHi: high(C),
      pad: pad(C),
      bass: join(rest(4), bass(C.slice(4))),
      lead: line('.:64 | D5:4 D#5:4 D5:4 C5:4 | A#4:8 G4:8 | G#4:4 A#4:4 C5:4 G#4:4 | G4:16'),
    },
    B2: { ...drums(8), bass: bass(B), pad: pad(B), pluck: ost(B), pluckHi: high(B), lead: line(`${B_LEAD} | C5:4 A#4:4 G#4:4 A#4:4`) },
  },
  intro: ['intro'],
  loop: ['A', 'B', 'A2', 'C', 'B2'],
  fx: { delay: { beats: 0.75, feedback: 0.4, tone: 3000 }, reverb: { size: 0.75, damp: 0.4 } },
};
