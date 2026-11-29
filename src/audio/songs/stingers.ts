/**
 * The ten results stingers (IMPLEMENTATION §M6.3): no loop, stereo, C major (they lead into the results theme), all
 * at 120 BPM, where a 16th lasts 0.125 s. Each is one pattern of its written length (± 0.25 s); the render adds at
 * most 2 s of tail, so held notes and the reverb ring out.
 *
 * The MachZero motif in C: C5 G5 A5 G5 C6 (quarter, eighth, eighth, quarter, half).
 *
 * | Stinger                 | Steps (s)  | What it is                                                                        |
 * | win                     | 24 (3.0)   | the motif on saw-lead and pulse-lead in octaves; a snare fill; C major and a crash |
 * | podium                  | 20 (2.5)   | the motif on pulse-lead, a kick and hats, a held chord                            |
 * | finish                  | 16 (2.0)   | warm, never sad: the motif gently on the electric piano, into C add9              |
 * | record                  | 10 (1.25)  | a quick rising run, then G5 C6 on bell                                            |
 * | unlock                  | 12 (1.5)   | a bell arpeggio rising two octaves, and a shimmer                                 |
 * | trophy                  | 10 (1.25)  | the motif's first three notes on bell, over a held F/C chord                      |
 * | medal-bronze/silver/gold| 10 (1.25)  | the same figure (root, fifth, octave) from C5, E5 and G5: gold sounds highest     |
 * | champion                | 32 (4.0)   | the motif over a snare build, a lift to D major for the last bar, a long chord    |
 *
 * "finish" keeps the motif's own rhythm: slower would not fit its 2.0 s at the stingers' tempo.
 */
import type { SongDef, StingerId, TrackDef } from './format';
import { hits, line } from './build';

const FX: SongDef['fx'] = { delay: { beats: 0.75, feedback: 0.3, tone: 3500 }, reverb: { size: 0.7, damp: 0.45 } };

function stinger(id: StingerId, title: string, tracks: Record<string, TrackDef>, pattern: Record<string, string>): SongDef {
  return { id, title, bpm: 120, key: 'C major', tracks, patterns: { S: pattern }, intro: ['S'], loop: [], fx: FX };
}

const MOTIF = 'C5:4 G5:2 A5:2 G5:4'; // the first four notes (12 steps); the fifth, C6, is held to taste

const PAD: TrackDef = { instrument: 'saw-pad', gain: 0.3, reverb: 0.4, params: { a: 0.05, r: 1.4 } };
const BELL: TrackDef = { instrument: 'bell', gain: 0.45, delay: 0.2, reverb: 0.4 };

export const win = stinger(
  'win',
  'WIN',
  {
    lead: { instrument: 'saw-lead', gain: 0.45, delay: 0.15, reverb: 0.25 },
    low: { instrument: 'pulse-lead', gain: 0.32, reverb: 0.2 },
    pad: PAD,
    bass: { instrument: 'saw-bass', gain: 0.38 },
    kick: { instrument: 'kick', gain: 0.62 },
    snare: { instrument: 'snare', gain: 0.4, reverb: 0.3 },
    crash: { instrument: 'crash', gain: 0.32, reverb: 0.3 },
  },
  {
    lead: line(`${MOTIF} C6!:12`),
    low: line('C4:4 G4:2 A4:2 G4:4 C5:12'),
    pad: line('.:12 E4+G4+C5:12'),
    bass: line('C2:4 .:4 F2:4 G2:2 G2:2 C2:8'),
    kick: hits('x...x...x...x.......x...'),
    snare: hits('..........xxXxxX..x.....'),
    crash: hits('............X...........'),
  },
);

export const podium = stinger(
  'podium',
  'PODIUM',
  {
    lead: { instrument: 'pulse-lead', gain: 0.45, delay: 0.2, reverb: 0.25 },
    pad: PAD,
    bass: { instrument: 'saw-bass', gain: 0.34 },
    kick: { instrument: 'kick-soft', gain: 0.6 },
    hat: { instrument: 'hat', gain: 0.28 },
  },
  {
    lead: line(`${MOTIF} C6:8`),
    pad: line('.:12 E4+G4+C5:8'),
    bass: line('C2:6 .:2 G2:4 C2:8'),
    kick: hits('x.......x...x.......'),
    hat: hits('..x...x...x...x.....'),
  },
);

export const finish = stinger(
  'finish',
  'FINISH',
  {
    keys: { instrument: 'fm-epiano', gain: 0.5, delay: 0.25, reverb: 0.35 },
    chord: { instrument: 'fm-epiano', gain: 0.36, reverb: 0.4, params: { d: 2.4, s: 0.35, r: 1.2 } },
    pad: { ...PAD, gain: 0.24 },
    sub: { instrument: 'sine-sub', gain: 0.3 },
  },
  {
    keys: line('C5:4 G5:2 A5:2 G5:2 C6:6'),
    chord: line('.:10 C4+E4+G4+D5:6'),
    pad: line('G3+C4+E4:16'),
    sub: line('C2:16'),
  },
);

export const record = stinger(
  'record',
  'NEW RECORD',
  {
    run: { instrument: 'pulse-lead', gain: 0.36, delay: 0.15, reverb: 0.2, params: { vib: 0 } },
    bell: { ...BELL, gain: 0.5 },
    pad: { ...PAD, gain: 0.22 },
  },
  {
    run: line('C5:1 E5:1 G5:1 A5:1 B5:1 .:5'),
    bell: line('.:5 G5:2 C6:3'),
    pad: line('.:5 E4+G4+C5:5'),
  },
);

export const unlock = stinger(
  'unlock',
  'UNLOCK',
  {
    bell: BELL,
    shimmer: { instrument: 'bell', gain: 0.2, pan: 0.3, delay: 0.5, reverb: 0.6, params: { ratio: 5, index: 1.5, d: 1.0 } },
    ride: { instrument: 'ride', gain: 0.22, reverb: 0.5 },
    pad: { ...PAD, gain: 0.22 },
  },
  {
    bell: line('C5:1 E5:1 G5:1 C6:1 E6:1 G6:1 C7:6'),
    shimmer: line('.:6 G6:1 C7:1 E7:1 G7:1 C7:2'),
    ride: hits('......x.....'),
    pad: line('.:6 E4+G4+C5:6'),
  },
);

export const trophy = stinger(
  'trophy',
  'TROPHY',
  {
    bell: BELL,
    pad: PAD,
    sub: { instrument: 'sine-sub', gain: 0.28 },
  },
  {
    bell: line('C5:4 G5:2 A5:4'),
    pad: line('.:4 C4+F4+A4:6'),
    sub: line('.:4 F2:6'),
  },
);

/** The medals: the figure root, fifth, octave from `n`, over C major. */
const medal = (id: StingerId, title: string, notes: [string, string, string]) =>
  stinger(
    id,
    title,
    { bell: BELL, lead: { instrument: 'pulse-lead', gain: 0.24, reverb: 0.25 }, pad: PAD },
    {
      bell: line(`${notes[0]}:2 ${notes[1]}:2 ${notes[2]}:6`),
      lead: line(`.:4 ${notes[2]}:6`),
      pad: line('E4+G4+C5:10'),
    },
  );

export const medalBronze = medal('medal-bronze', 'BRONZE MEDAL', ['C5', 'G5', 'C6']);
export const medalSilver = medal('medal-silver', 'SILVER MEDAL', ['E5', 'B5', 'E6']);
export const medalGold = medal('medal-gold', 'GOLD MEDAL', ['G5', 'D6', 'G6']);

export const champion = stinger(
  'champion',
  'CHAMPION',
  {
    lead: { instrument: 'saw-lead', gain: 0.45, delay: 0.15, reverb: 0.3 },
    high: { instrument: 'pulse-lead', gain: 0.26, reverb: 0.25 },
    pad: { ...PAD, gain: 0.3 },
    bass: { instrument: 'saw-bass', gain: 0.38 },
    kick: { instrument: 'kick', gain: 0.62 },
    snare: { instrument: 'snare', gain: 0.38, reverb: 0.3 },
    crash: { instrument: 'crash', gain: 0.34, reverb: 0.35 },
  },
  {
    // Bar 1 in C: the motif, then the leading tone; bar 2 lifts to D major and holds.
    lead: line(`${MOTIF} C6:2 C#6:2 | D6!:16`),
    high: line('.:16 F#5:4 A5:4 D6:8'),
    pad: line('E4+G4+C5:12 G4+B4+D5:4 | F#4+A4+D5:16'),
    bass: line('C2:4 C2:4 F2:4 A2:4 | D2:16'),
    kick: hits('x...x...x...x... | x.......x.......'),
    snare: hits('....x.......xxXX | ................'),
    crash: hits('................ | X...............'),
  },
);

export const STINGERS: Record<StingerId, SongDef> = {
  win,
  podium,
  finish,
  record,
  unlock,
  trophy,
  'medal-bronze': medalBronze,
  'medal-silver': medalSilver,
  'medal-gold': medalGold,
  champion,
};
