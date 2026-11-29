/**
 * The composer's measurements (opt-in: `npm run songs:measure`, or `SONG=<id>[,<id>]` for some). For each song
 * and stinger in the registry it prints what the ear is checked against before the owner listens (IMPLEMENTATION
 * §M6b "As built": M6b's first mix was far too bass-heavy until measured):
 *  - the share of the loop's energy per band (sub < 120 Hz, low 120–500, mid 500–2k, high-mid 2–6k, air > 6k);
 *  - the loudness of each loop section (pattern), the loop's LUFS and the true peak with the lift over it;
 *  - the lift's level against the loop; voices at once; render time and MiB.
 */
import { it } from 'vitest';
import { lufs } from '../../dsp/loudness';
import { renderSong, songBytes } from '../../dsp/render';
import { countVoices, patternSteps, stepSeconds } from '../../dsp/sequence';
import { bandEnergy, powerSpectrum, rms } from '../../dsp/__tests__/spectrum';
import { kindOf, type MusicId } from '../format';
import { SONGS } from '../index';

const BANDS: Array<[string, number, number]> = [
  ['sub', 20, 120],
  ['low', 120, 500],
  ['mid', 500, 2000],
  ['hmid', 2000, 6000],
  ['air', 6000, 20000],
];

function bands(l: Float32Array, r: Float32Array, sr: number): string {
  const n = 8192;
  const mono = new Float32Array(l.length);
  for (let i = 0; i < l.length; i++) mono[i] = 0.5 * (l[i] + r[i]);
  const sums = BANDS.map(() => 0);
  for (let off = 0; off + n <= mono.length; off += n) {
    const p = powerSpectrum(mono, n, off);
    BANDS.forEach(([, lo, hi], i) => (sums[i] += bandEnergy(p, sr, lo, hi)));
  }
  const total = sums.reduce((a, b) => a + b, 0) || 1;
  return BANDS.map(([name], i) => `${name} ${((100 * sums[i]) / total).toFixed(0)}%`).join(' · ');
}

const only = process.env.SONG?.split(',');

it.skipIf(!process.env.MEASURE_SONGS)('measures every song', () => {
  for (const [id, def] of Object.entries(SONGS) as Array<[MusicId, NonNullable<(typeof SONGS)[MusicId]>]>) {
    if (only && !only.includes(id)) continue;
    const t0 = performance.now();
    const s = renderSong(def);
    const ms = performance.now() - t0;
    const [L, R] = s.loop;
    const out = [`[measure] ${id} (${kindOf(id)}): ${(s.loopSamples / s.sampleRate).toFixed(1)} s, ${s.lufs.toFixed(2)} LUFS, true peak ${s.truePeakDb.toFixed(2)} dBFS, gain ${s.gain.toFixed(2)}, ${countVoices(def)} voices, ${ms.toFixed(0)} ms, ${(songBytes(s) / 1048576).toFixed(1)} MiB`];
    out.push(`  bands: ${bands(L, R, s.sampleRate)}`);
    if (s.lift) out.push(`  lift: ${(20 * Math.log10(rms(s.lift) / Math.max(1e-9, rms(L)))).toFixed(1)} dB against the loop (left)`);
    if (kindOf(id) !== 'stinger') {
      const st = stepSeconds(def.bpm);
      let at = 0;
      const secs: string[] = [];
      for (const name of def.loop) {
        const len = Math.round(patternSteps(def, name) * st * s.sampleRate);
        const a = Math.min(at, s.loopSamples);
        const b = Math.min(at + len, s.loopSamples);
        secs.push(`${name} ${lufs([L.subarray(a, b), R.subarray(a, b)], s.sampleRate).toFixed(1)}`);
        at += len;
      }
      out.push(`  sections (LUFS): ${secs.join(' · ')}`);
    }
    console.info(out.join('\n'));
  }
}, 600_000);
