/**
 * The results theme, "VICTORY LAP" (IMPLEMENTATION §M6.3): upbeat and bright, 112 BPM, C major, a 16-bar loop with
 * no intro (it fades in after the stingers, which end in C major). The MachZero motif (C5 G5 A5 G5 C6) opens it on
 * pulse-lead and returns at bar 5 and bar 13. No lift (only the world songs have one).
 *
 *   bars 1–8   C | G | Am | F | C | G | F | G      the motif, its answer, the motif again, a turn on G
 *   bars 9–16  C | G | Am | F | C | G | F | G      higher, then the motif once more, falling to B4, which leads to C5
 */
import type { SongDef } from './format';
import { arp, hits, join, line, rep } from './build';

const CH = {
  C: { pad: 'E3+G3+C4', arp: ['C4', 'E4', 'G4', 'C5'], bass: ['C2', 'C3'] },
  G: { pad: 'D3+G3+B3', arp: ['B3', 'D4', 'G4', 'B4'], bass: ['G1', 'G2'] },
  Am: { pad: 'E3+A3+C4', arp: ['A3', 'C4', 'E4', 'A4'], bass: ['A1', 'A2'] },
  F: { pad: 'F3+A3+C4', arp: ['A3', 'C4', 'F4', 'A4'], bass: ['F1', 'F2'] },
} as const;
type Chord = keyof typeof CH;
const PROG: Chord[] = ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'G'];

const pad = (cs: Chord[]) => join(...cs.map((c) => line(`${CH[c].pad}:16`)));
const arps = (cs: Chord[]) => join(...cs.map((c) => arp(CH[c].arp, 1, 16)));
const bass = (cs: Chord[]) => join(...cs.map((c) => line(`${CH[c].bass[0]}:2 ${CH[c].bass[0]}:2 ${CH[c].bass[1]}:2 ${CH[c].bass[0]}:2 .:2 ${CH[c].bass[0]}:2 ${CH[c].bass[1]}:2 ${CH[c].bass[0]}:2`)));

const KICK = hits('x...x...x...x...');
const CLAP = hits('....x.......x...');
const HAT = hits('..x...x...x...x.');
const HAT16 = hits('x.xxx.xxx.xxx.xx');

const MOTIF = 'C5:4 G5:2 A5:2 G5:4 C6:8'; // 20 steps: the held C6 runs 4 steps into the second bar

export const results: SongDef = {
  id: 'results',
  title: 'RESULTS — "VICTORY LAP"',
  bpm: 112,
  key: 'C major',
  swing: 0.06,
  tracks: {
    kick: { instrument: 'kick', gain: 0.62 },
    clap: { instrument: 'clap', gain: 0.42, reverb: 0.3 },
    hat: { instrument: 'hat', gain: 0.3, pan: 0.2 },
    bass: { instrument: 'saw-bass', gain: 0.4, params: { cutoff: 520 }, pump: { by: 'kick', depth: 0.3, release: 0.18 } },
    pad: { instrument: 'saw-pad', gain: 0.28, reverb: 0.35, pump: { by: 'kick', depth: 0.2, release: 0.25 } },
    arp: { instrument: 'square-arp', gain: 0.26, pan: -0.25, delay: 0.25 },
    lead: { instrument: 'pulse-lead', gain: 0.46, delay: 0.22, reverb: 0.2 },
  },
  patterns: {
    A: {
      kick: rep(KICK, 8),
      clap: rep(CLAP, 8),
      hat: rep(HAT, 8),
      bass: bass(PROG),
      pad: pad(PROG),
      arp: arps(PROG),
      lead: line(`${MOTIF} B5:4 G5:4 D5:4 | E5:4 A5:4 C6:4 B5:4 | A5:8 F5:8 | ${MOTIF} D6:4 B5:4 G5:4 | A5:4 C6:4 F5:4 A5:4 | G5:12 .:4`),
    },
    B: {
      kick: rep(KICK, 8),
      clap: rep(CLAP, 8),
      hat: rep(HAT16, 8),
      bass: bass(PROG),
      pad: pad(PROG),
      arp: arps(PROG),
      lead: line(`E6:8 D6:4 C6:4 | B5:8 G5:8 | C6:4 B5:4 A5:4 E5:4 | F5:8 A5:8 | ${MOTIF} E6:4 D6:4 C6:4 | A5:4 C6:4 F5:4 A5:4 | G5:8 D5:4 B4:4`),
    },
  },
  intro: [],
  loop: ['A', 'B'],
  fx: { delay: { beats: 0.75, feedback: 0.35, tone: 3500 }, reverb: { size: 0.6, damp: 0.5 } },
};
