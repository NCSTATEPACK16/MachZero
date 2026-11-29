/**
 * Cryo Station, "COLD START" (IMPLEMENTATION §M6.3): chiptune-synth, 110 BPM, E minor. Narrow pulse-chip leads
 * (12.5% in A, 25% in B), a triangle bass, crushed chip drums, a fast chip arpeggio, and bell sparkles on a long
 * delay, like ice catching the light. Em–C–G–D, a chord a bar; B leans on B major (D♯) to come home.
 *
 * The table asks for 32nd-note arpeggios; the step grid is 16ths, so the arpeggio runs in 16ths across two octaves.
 *
 * Intro (4 bars): the arpeggio and the sparkles, then the bass and the drums. Loop (32 bars, 69.8 s): A B A′ B′.
 *   A   a rising E–G–B figure, answered by C–E over the C chord, twice
 *   B   C | D | Bm | Em | C | D | B | B: higher, ending on D♯, which leads to E5 at the top
 * Lift (the final lap): a pulse-chip harmony a third above the lead, and 16th chip hats.
 */
import type { SongDef } from './format';
import { arp, hits, join, line, rep, rest } from './build';

const CH = {
  Em: { arp: ['E4', 'G4', 'B4', 'E5'], bass: ['E2', 'E3'] },
  C: { arp: ['C4', 'E4', 'G4', 'C5'], bass: ['C2', 'C3'] },
  G: { arp: ['G4', 'B4', 'D5', 'G5'], bass: ['G2', 'G3'] },
  D: { arp: ['D4', 'F#4', 'A4', 'D5'], bass: ['D2', 'D3'] },
  Bm: { arp: ['B3', 'D4', 'F#4', 'B4'], bass: ['B1', 'B2'] },
  B: { arp: ['B3', 'D#4', 'F#4', 'B4'], bass: ['B1', 'B2'] },
} as const;
type Chord = keyof typeof CH;

const A: Chord[] = ['Em', 'C', 'G', 'D', 'Em', 'C', 'G', 'D'];
const B: Chord[] = ['C', 'D', 'Bm', 'Em', 'C', 'D', 'B', 'B'];

const arps = (cs: Chord[]) => join(...cs.map((c) => arp([...CH[c].arp, ...CH[c].arp.slice(1, 3).reverse()], 1, 16)));
const bass = (cs: Chord[]) => join(...cs.map((c) => line(rep(`${CH[c].bass[0]}:2 ${CH[c].bass[1]}:2`, 4))));

/** A diatonic third above, in E minor (D♯ goes to F♯). */
const THIRD: Record<string, [string, number]> = { E: ['G', 0], 'F#': ['A', 0], G: ['B', 0], A: ['C', 1], B: ['D', 1], C: ['E', 0], D: ['F#', 0], 'D#': ['F#', 0] };
const third = (spec: string) => spec.replace(/([A-G]#?)(\d)/g, (_, n: string, o: string) => `${THIRD[n][0]}${Number(o) + THIRD[n][1]}`);

const KICK = hits('x.....x.x.......');
const SNARE = hits('....x.......x...');
const HAT = hits('x.x.x.x.x.x.x.x.');
const HAT16 = hits('xxXxxxXxxxXxxxXx');
const SPARKLE = line('.:12 B6:4 | .:4 E7:2 .:10');

const A_LEAD = 'E5:4 G5:4 B5:6 A5:2 | G5:4 E5:4 C5:8 | D5:4 G5:4 B5:4 D6:4 | A5:8 F#5:8 | E5:4 G5:4 B5:6 A5:2 | G5:4 E5:4 C6:8 | B5:4 A5:2 G5:2 D5:4 G5:4';
const B_LEAD = 'E5:2 G5:2 C6:4 B5:4 G5:4 | A5:2 F#5:2 D5:4 A5:8 | B5:4 A5:4 F#5:4 D5:4 | E5:16 | E5:2 G5:2 C6:4 B5:4 G5:4 | A5:2 B5:2 C6:4 D6:8 | D#6:8 B5:8';

const sections = {
  A: `${A_LEAD} | F#5:16`,
  A2: `${A_LEAD} | F#5:8 E5:4 F#5:4`,
  B: `${B_LEAD} | F#5:8 D#5:8`,
  B2: `${B_LEAD} | B5:4 A5:4 F#5:4 D#5:4`,
};

const full = (cs: Chord[], lead: string, hat = HAT) => ({
  kick: rep(KICK, 8),
  snare: rep(SNARE, 8),
  hat: rep(hat, 8),
  bass: bass(cs),
  arp: arps(cs),
  sparkle: rep(SPARKLE, 4),
  harmony: line(third(lead)),
  hat16: rep(HAT16, 8),
});

export const cryoStation: SongDef = {
  id: 'cryo-station',
  title: 'CRYO STATION — "COLD START"',
  bpm: 110,
  key: 'E minor',
  tracks: {
    kick: { instrument: 'kick-chip', gain: 0.64 },
    snare: { instrument: 'snare-chip', gain: 0.6, reverb: 0.2 },
    hat: { instrument: 'hat-chip', gain: 0.34, pan: 0.25 },
    bass: { instrument: 'tri-bass', gain: 0.5 },
    arp: { instrument: 'pulse-chip', gain: 0.22, pan: -0.3, delay: 0.2, params: { width: 0.5, d: 0.08, s: 0.4, gate: 0.5 } },
    lead: { instrument: 'pulse-chip', gain: 0.52, delay: 0.2, reverb: 0.15, params: { vib: 0.15, vibRate: 6, vibDelay: 0.2 } },
    lead2: { instrument: 'pulse-chip', gain: 0.48, delay: 0.25, reverb: 0.15, params: { width: 0.25, vib: 0.15, vibRate: 6, vibDelay: 0.2 } },
    sparkle: { instrument: 'bell', gain: 0.22, pan: 0.35, delay: 0.6, reverb: 0.5, params: { index: 2, d: 0.8 } },
    harmony: { instrument: 'pulse-chip', gain: 0.28, delay: 0.2, lift: true, params: { width: 0.25 } },
    hat16: { instrument: 'hat-chip', gain: 0.22, lift: true },
  },
  patterns: {
    intro: {
      arp: arps(['Em', 'C', 'G', 'D']),
      sparkle: rep(SPARKLE, 2),
      bass: join(rest(2), bass(['G', 'D'])),
      kick: join(rest(3), KICK),
      hat: join(rest(2), rep(HAT, 2)),
      snare: join(rest(3), hits('....x.......x.xx')),
    },
    A: { ...full(A, sections.A), lead: line(sections.A) },
    B: { ...full(B, sections.B, HAT16), lead2: line(sections.B) },
    A2: { ...full(A, sections.A2), lead: line(sections.A2) },
    B2: { ...full(B, sections.B2, HAT16), lead2: line(sections.B2) },
  },
  intro: ['intro'],
  loop: ['A', 'B', 'A2', 'B2'],
  fx: { delay: { beats: 0.75, feedback: 0.5, tone: 4000 }, reverb: { size: 0.6, damp: 0.4 } },
};
