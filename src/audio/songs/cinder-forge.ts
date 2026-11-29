/**
 * Cinder Forge, "HAMMERFALL" (IMPLEMENTATION §M6.3): industrial synth, 140 BPM, C Phrygian (C D♭ E♭ F G A♭ B♭,
 * written with sharps: C♯ D♯ G♯ A♯). A driven FM bass in 16ths, metal hits on the off-beats, an anvil on 2 and 4,
 * a four-on-the-floor kick, and a driven saw-lead.
 *
 * Intro (8 bars): the metal, the anvil and the bass; the kick from bar 5. Loop (40 bars, 68.6 s): A B A′ C B′.
 *   A   Cm | D♭ | Cm | B♭m | Cm | D♭ | E♭ | D♭      a figure climbing C–E♭–G, falling to A♭ over D♭, answered higher
 *   B   A♭ | B♭m | Cm | Cm | A♭ | B♭m | D♭ | D♭      high, long notes
 *   A′  A with a higher answer
 *   C   a breakdown: Cm | Cm | D♭ | D♭ | B♭m | B♭m | D♭ | D♭, the metal and the bass, then the lead returns
 *   B′  as B, ending F–E♭–D♭–E♭, which leads to C5 at the top
 * Lift (the final lap): 16th metal ticks, and the bass doubled an octave down (where the range allows: an FM bass
 * goes no lower than C1).
 */
import type { SongDef } from './format';
import { hits, join, line, rep, rest } from './build';

const CH = {
  Cm: ['C2', 'C3'],
  'C#': ['C#2', 'C#3'],
  'A#m': ['A#1', 'A#2'],
  'D#': ['D#2', 'D#3'],
  'G#': ['G#1', 'G#2'],
} as const;
type Chord = keyof typeof CH;

const A: Chord[] = ['Cm', 'C#', 'Cm', 'A#m', 'Cm', 'C#', 'D#', 'C#'];
const B: Chord[] = ['G#', 'A#m', 'Cm', 'Cm', 'G#', 'A#m', 'C#', 'C#'];
const C: Chord[] = ['Cm', 'Cm', 'C#', 'C#', 'A#m', 'A#m', 'C#', 'C#'];

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const midi = (n: string) => {
  const m = /^([A-G]#?)(\d)$/.exec(n)!;
  return 12 * (Number(m[2]) + 1) + NAMES.indexOf(m[1]);
};
/** An octave down, when that stays at C1 or above. */
const down = (n: string) => (midi(n) - 12 >= 24 ? `${n[0]}${n[1] === '#' ? '#' : ''}${Number(n.slice(-1)) - 1}` : n);

const bassLine = (cs: Chord[], f: (n: string) => string = (n) => n) => join(...cs.map((c) => line(rep(`${f(CH[c][0])}:1 ${f(CH[c][0])}:1 ${f(CH[c][1])}:1 ${f(CH[c][0])}:1`, 4))));

const KICK = hits('x...x...x...x...');
const ANVIL = hits('....x.......x...');
const METAL = hits('..x...x...x...X.');
const TICKS = hits('xxXxxxXxxxXxxxXx');

const A_LEAD = 'C5:4 D#5:4 G5:6 F5:2 | F5:4 C#5:4 G#4:8 | C5:4 D#5:4 G5:4 A#5:4 | G#5:8 F5:8';
const B_LEAD = 'C6:8 G#5:8 | A#5:8 F5:8 | G5:4 D#5:4 C5:8 | C5:16 | C6:4 A#5:4 G#5:8 | A#5:4 C6:4 C#6:8 | C6:8 G#5:4 F5:4';

const full = (cs: Chord[], lead: string) => ({
  kick: rep(KICK, 8),
  anvil: rep(ANVIL, 8),
  metal: rep(METAL, 8),
  bass: bassLine(cs),
  lead: line(lead),
  ticks: rep(TICKS, 8),
  sub: bassLine(cs, down),
});

export const cinderForge: SongDef = {
  id: 'cinder-forge',
  title: 'CINDER FORGE — "HAMMERFALL"',
  bpm: 140,
  key: 'C Phrygian',
  tracks: {
    kick: { instrument: 'kick', gain: 0.68 },
    anvil: { instrument: 'anvil', gain: 0.36, pan: 0.15, reverb: 0.35 },
    metal: { instrument: 'metal', gain: 0.3, pan: -0.3, delay: 0.15 },
    bass: { instrument: 'fm-bass', gain: 0.4, params: { drive: 1.0, index: 2.6 }, pump: { by: 'kick', depth: 0.35, release: 0.12 } },
    lead: { instrument: 'saw-lead', gain: 0.46, delay: 0.22, reverb: 0.22, params: { drive: 1.2, cutoff: 2600 } },
    ticks: { instrument: 'metal', gain: 0.24, lift: true, params: { drum: { kind: 'metal', tune: 1200, decay: 0.03, length: 0.08 } } },
    sub: { instrument: 'fm-bass', gain: 0.24, lift: true, params: { index: 1.2, drive: 0.2 } },
  },
  patterns: {
    intro: {
      metal: rep(METAL, 8),
      anvil: join(rest(2), rep(ANVIL, 6)),
      bass: join(rest(4), bassLine(['Cm', 'C#', 'Cm', 'C#'])),
      kick: join(rest(4), rep(KICK, 3), hits('x...x...x.x.xxxx')),
    },
    A: full(A, `${A_LEAD} | C5:4 D#5:4 G5:6 F5:2 | G#5:4 F5:4 C#5:8 | D#5:4 G5:4 A#5:4 G5:4 | F5:16`),
    B: full(B, `${B_LEAD} | F5:8 C#5:8`),
    A2: full(A, `${A_LEAD} | G5:4 A#5:4 C6:6 A#5:2 | G#5:4 F5:4 C#5:8 | D#5:4 G5:4 A#5:4 C6:4 | G5:16`),
    C: {
      ...full(C, '.:64 | A#4:4 C#5:4 F5:8 | D#5:4 C#5:4 A#4:8 | C#5:4 F5:4 G#5:8 | G#5:16'),
      kick: join(rest(4), rep(KICK, 3), hits('x...x...x.x.xxxx')),
      anvil: join(rest(4), rep(ANVIL, 4)),
    },
    B2: full(B, `${B_LEAD} | F5:4 D#5:4 C#5:4 D#5:4`),
  },
  intro: ['intro'],
  loop: ['A', 'B', 'A2', 'C', 'B2'],
  fx: { delay: { beats: 0.5, feedback: 0.3, tone: 3000 }, reverb: { size: 0.55, damp: 0.6 } },
};
