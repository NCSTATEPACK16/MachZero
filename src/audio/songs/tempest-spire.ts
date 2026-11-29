/**
 * Tempest Spire, "EYE OF THE STORM" (IMPLEMENTATION §M6.3): dark synth, 132 BPM, F♯ minor. A driven 16th saw bass,
 * minor stabs, a clap on 2 and 4, thunder toms with a long reverb at each phrase's end, and a gliding saw-lead
 * (portamento 60 ms). The table lists no kick or hats; a four-on-the-floor kick and off-beat hats carry the drive
 * under the clap, as in every other driving song.
 *
 * Intro (4 bars): thunder toms and the bass, then the stabs and the kick. Loop (40 bars, 72.7 s): A B A′ C B′.
 *   A   F♯m | D | A | E (twice): a figure climbing C♯–F♯–A, answered up to D6
 *   B   Bm | D | E | C♯m | Bm | D | E | E: high, long notes
 *   A′  A with a falling answer
 *   C   a breakdown: F♯m | F♯m | D | D | Bm | Bm | E | E, toms and stabs, then the lead returns
 *   B′  as B, ending on G♯5 F♯5 E5 G♯5, which leads to C♯5 at the top
 * Lift (the final lap): a tremolo saw-pad (the chord retriggered every 16th) and a crash at each 8-bar phrase.
 */
import type { SongDef } from './format';
import { hits, join, line, on, rep, rest } from './build';

const CH = {
  'F#m': { stab: 'F#4+A4+C#5', pad: 'F#3+A3+C#4', bass: ['F#1', 'F#2'] },
  D: { stab: 'D4+F#4+A4', pad: 'D3+F#3+A3', bass: ['D2', 'D3'] },
  A: { stab: 'E4+A4+C#5', pad: 'E3+A3+C#4', bass: ['A1', 'A2'] },
  E: { stab: 'E4+G#4+B4', pad: 'E3+G#3+B3', bass: ['E2', 'E3'] },
  Bm: { stab: 'D4+F#4+B4', pad: 'D3+F#3+B3', bass: ['B1', 'B2'] },
  'C#m': { stab: 'E4+G#4+C#5', pad: 'E3+G#3+C#4', bass: ['C#2', 'C#3'] },
} as const;
type Chord = keyof typeof CH;

const A: Chord[] = ['F#m', 'D', 'A', 'E', 'F#m', 'D', 'A', 'E'];
const B: Chord[] = ['Bm', 'D', 'E', 'C#m', 'Bm', 'D', 'E', 'E'];
const C: Chord[] = ['F#m', 'F#m', 'D', 'D', 'Bm', 'Bm', 'E', 'E'];

const bass = (cs: Chord[]) => join(...cs.map((c) => line(rep(`${CH[c].bass[0]}:1 ${CH[c].bass[0]}:1 ${CH[c].bass[1]}:1 ${CH[c].bass[0]}:1`, 4))));
const stabs = (cs: Chord[], pic = 'x.....x.....x...') => join(...cs.map((c) => on(pic, CH[c].stab)));
const tremolo = (cs: Chord[]) => join(...cs.map((c) => on('xxxxxxxxxxxxxxxx', CH[c].pad)));

const KICK = hits('x...x...x...x...');
const CLAP = hits('....x.......x...');
const HAT = hits('..x...x...x...x.');
/** Thunder: the toms roll at the end of every fourth bar. */
const THUNDER = join(rest(3), hits('........x..x.xxX'));
const CRASH = join(hits('X...............'), rest(7));

const A_LEAD = 'C#5:4 F#5:4 A5:6 G#5:2 | F#5:4 D5:4 A4:8 | C#5:4 E5:4 A5:4 C#6:4 | B5:8 G#5:8';
const B_LEAD = 'D6:8 B5:8 | A5:8 F#5:8 | G#5:4 B5:4 D6:8 | C#6:16 | D6:4 C#6:4 B5:8 | A5:4 B5:4 D6:8 | D6:8 C#6:4 B5:4';

const full = (cs: Chord[], lead: string, stabPic?: string) => ({
  kick: rep(KICK, 8),
  clap: rep(CLAP, 8),
  hat: rep(HAT, 8),
  toms: rep(THUNDER, 2),
  bass: bass(cs),
  stab: stabs(cs, stabPic),
  lead: line(lead),
  tremolo: tremolo(cs),
  crash: CRASH,
});

export const tempestSpire: SongDef = {
  id: 'tempest-spire',
  title: 'TEMPEST SPIRE — "EYE OF THE STORM"',
  bpm: 132,
  key: 'F# minor',
  tracks: {
    kick: { instrument: 'kick', gain: 0.66 },
    clap: { instrument: 'clap', gain: 0.62, reverb: 0.35 },
    hat: { instrument: 'hat', gain: 0.4, pan: 0.25 },
    toms: { instrument: 'tom-lo', gain: 0.26, reverb: 0.6, params: { drum: { kind: 'tom', tune: 85, decay: 0.45, length: 0.7 } } },
    bass: { instrument: 'saw-bass', gain: 0.4, params: { drive: 1.1, cutoff: 700, envAmt: 1.8 }, pump: { by: 'kick', depth: 0.4, release: 0.15 } },
    stab: { instrument: 'stab', gain: 0.32, pan: -0.2, reverb: 0.35, delay: 0.15 },
    lead: { instrument: 'saw-lead', gain: 0.46, delay: 0.25, reverb: 0.25, params: { glide: 0.06, drive: 0.6 } },
    tremolo: { instrument: 'saw-pad', gain: 0.3, reverb: 0.3, lift: true, params: { a: 0.004, d: 0.08, s: 0.5, r: 0.04, gate: 0.5, chorus: 0 } },
    crash: { instrument: 'crash', gain: 0.34, reverb: 0.3, lift: true },
  },
  patterns: {
    intro: {
      toms: join(hits('x.......x..x.xxX'), rest(2), hits('........x..x.xxX')),
      bass: bass(['F#m', 'D', 'A', 'E']),
      stab: join(rest(2), stabs(['A', 'E'])),
      kick: join(rest(2), rep(KICK, 2)),
      clap: join(rest(3), hits('....x.......x.xx')),
    },
    A: full(A, `${A_LEAD} | C#5:4 F#5:4 A5:6 G#5:2 | F#5:4 A5:4 D6:8 | C#6:4 B5:2 A5:2 E5:4 A5:4 | G#5:16`),
    B: full(B, `${B_LEAD} | G#5:8 E5:8`, 'x.....x...x.....'),
    A2: full(A, `${A_LEAD} | F#5:4 A5:4 C#6:6 B5:2 | A5:4 F#5:4 D5:8 | E5:4 A5:4 C#6:8 | B5:8 G#5:8`),
    C: {
      ...full(C, '.:64 | B4:4 D5:4 F#5:8 | A5:4 F#5:4 D5:8 | E5:4 G#5:4 B5:8 | G#5:16'),
      kick: join(rest(4), rep(KICK, 4)),
      clap: join(rest(4), rep(CLAP, 3), hits('....x.......xxXX')),
      bass: join(rest(2), line(rep('D2:4', 8)), bass(C.slice(4))),
    },
    B2: full(B, `${B_LEAD} | G#5:4 F#5:4 E5:4 G#5:4`, 'x.....x...x.....'),
  },
  intro: ['intro'],
  loop: ['A', 'B', 'A2', 'C', 'B2'],
  fx: { delay: { beats: 0.75, feedback: 0.4, tone: 2800 }, reverb: { size: 0.8, damp: 0.5 } },
};
