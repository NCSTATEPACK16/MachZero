/**
 * Abyss Line, "DEEP BLUE" (IMPLEMENTATION §M6.3): dreamy synth, 104 BPM, D Mixolydian (the major scale with a flat
 * seventh: C natural). A chorused electric piano and a warm pad, a sine sub under a triangle bass, soft drums (a soft
 * kick, a rim, a shaker), blip bubbles, and a breathy flute melody. D–C–G–D: the ♭VII (C) is the mode's colour.
 *
 * Intro (4 bars): the pad, the piano and the bubbles, then the bass. Loop (32 bars, 73.8 s): A B A′ B′.
 *   A   D | C | G | D | D | C | Am | D      the theme rises F♯–A–D, then turns on C natural
 *   B   Em | Am | C | D | Em | Am | C | C   wider, then high
 *   A′  A with an answer that peaks on E6
 *   B′  as B, ending G–E–C–E, which leads to F♯5 at the top
 * Lift (the final lap): a blip arpeggio and a 16th shaker.
 */
import type { SongDef } from './format';
import { arp, hits, join, line, on, rep, rest } from './build';

const CH = {
  D: { pad: 'D3+F#3+A3', ep: 'F#3+A3+C4', arp: ['D6', 'F#6', 'A6', 'D7'], bass: ['D2', 'D3'] },
  C: { pad: 'C3+E3+G3', ep: 'E3+G3+B3', arp: ['C6', 'E6', 'G6', 'C7'], bass: ['C2', 'C3'] },
  G: { pad: 'D3+G3+B3', ep: 'D3+F#3+B3', arp: ['B5', 'D6', 'G6', 'B6'], bass: ['G1', 'G2'] },
  Em: { pad: 'E3+G3+B3', ep: 'D3+G3+B3', arp: ['B5', 'E6', 'G6', 'B6'], bass: ['E2', 'E3'] },
  Am: { pad: 'C3+E3+A3', ep: 'E3+G3+C4', arp: ['A5', 'C6', 'E6', 'A6'], bass: ['A1', 'A2'] },
} as const;
type Chord = keyof typeof CH;

const A: Chord[] = ['D', 'C', 'G', 'D', 'D', 'C', 'Am', 'D'];
const B: Chord[] = ['Em', 'Am', 'C', 'D', 'Em', 'Am', 'C', 'C'];

const pad = (cs: Chord[]) => join(...cs.map((c) => line(`${CH[c].pad}:16`)));
const ep = (cs: Chord[]) => join(...cs.map((c) => on('..x-----..x-x---', CH[c].ep)));
const sub = (cs: Chord[]) => join(...cs.map((c) => line(`${CH[c].bass[0]}:14 .:2`)));
const bass = (cs: Chord[]) => join(...cs.map((c) => line(`${CH[c].bass[0]}:6 ${CH[c].bass[1]}:2 .:4 ${CH[c].bass[0]}:4`)));
const blips = (cs: Chord[]) => join(...cs.map((c) => arp(CH[c].arp, 2, 16)));

const KICK = hits('x.......x.....x.');
const RIM = hits('....x.......x...');
const SHAKER = hits('x.x.x.x.x.x.x.x.');
const SHAKER16 = hits('.x.x.x.x.x.x.x.x');
const BUBBLES = line('.:6 A6:1 .:3 D7:1 .:5 | .:2 F#6:1 .:13');

const A_LEAD = 'F#5:4 A5:4 D6:8 | C6:4 B5:2 A5:2 G5:8 | B5:4 A5:4 G5:4 D5:4 | F#5:16';
const B_LEAD = 'G5:8 B5:8 | A5:8 E5:8 | G5:4 A5:4 C6:8 | A5:8 F#5:8 | G5:8 B5:8 | C6:8 A5:8 | E6:8 D6:4 C6:4';

const full = (cs: Chord[], lead: string) => ({
  kick: rep(KICK, 8),
  rim: rep(RIM, 8),
  shaker: rep(SHAKER, 8),
  pad: pad(cs),
  keys: ep(cs),
  sub: sub(cs),
  bass: bass(cs),
  bubbles: rep(BUBBLES, 4),
  lead: line(lead),
  blips: blips(cs),
  shaker16: rep(SHAKER16, 8),
});

export const abyssLine: SongDef = {
  id: 'abyss-line',
  title: 'ABYSS LINE — "DEEP BLUE"',
  bpm: 104,
  key: 'D Mixolydian',
  swing: 0.1,
  tracks: {
    kick: { instrument: 'kick-soft', gain: 0.6 },
    rim: { instrument: 'rim', gain: 0.55, pan: 0.2, delay: 0.2, reverb: 0.3 },
    shaker: { instrument: 'shaker', gain: 0.55, pan: -0.25 },
    pad: { instrument: 'saw-pad', gain: 0.26, reverb: 0.45, params: { cutoff: 1400, a: 0.8, r: 1.6 } },
    keys: { instrument: 'fm-epiano', gain: 0.36, pan: -0.15, delay: 0.2, reverb: 0.35, params: { chorus: 0.7 } },
    sub: { instrument: 'sine-sub', gain: 0.3, pump: { by: 'kick', depth: 0.25, release: 0.3 } },
    bass: { instrument: 'tri-bass', gain: 0.34 },
    bubbles: { instrument: 'blip', gain: 0.4, pan: 0.35, delay: 0.5, reverb: 0.4 },
    lead: { instrument: 'flute', gain: 0.46, delay: 0.3, reverb: 0.4, params: { noise: 0.09, cutoff: 5000 } },
    blips: { instrument: 'blip', gain: 0.34, delay: 0.3, lift: true },
    shaker16: { instrument: 'shaker', gain: 0.28, lift: true },
  },
  patterns: {
    intro: {
      pad: pad(['D', 'C', 'G', 'D']),
      keys: ep(['D', 'C', 'G', 'D']),
      bubbles: rep(BUBBLES, 2),
      sub: join(rest(2), sub(['G', 'D'])),
      shaker: join(rest(3), SHAKER),
      rim: join(rest(3), hits('....x.......x.x.')),
    },
    A: full(A, `${A_LEAD} | F#5:4 A5:4 D6:6 C6:2 | B5:4 G5:4 E5:8 | C6:4 B5:4 A5:4 E5:4 | D5:16`),
    B: full(B, `${B_LEAD} | G5:8 E5:8`),
    A2: full(A, `${A_LEAD} | F#5:4 A5:4 D6:6 E6:2 | D6:4 B5:4 G5:8 | C6:4 E6:4 D6:4 C6:4 | D6:16`),
    B2: full(B, `${B_LEAD} | G5:4 E5:4 C5:4 E5:4`),
  },
  intro: ['intro'],
  loop: ['A', 'B', 'A2', 'B2'],
  fx: { delay: { beats: 0.75, feedback: 0.5, tone: 2400 }, reverb: { size: 0.85, damp: 0.5 } },
};
