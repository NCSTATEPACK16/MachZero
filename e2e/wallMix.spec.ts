import { expect, test } from '@playwright/test';
import { ENGINE_CLASSES } from '../src/audio/EngineVoice';
import { lufs, toDb, truePeak } from '../src/audio/dsp/loudness';
import { ENGINE_TRIM, OUTPUT_TRIM, PRESET_LEVELS, WALL_GAIN_FLOOR } from '../src/audio/mixLevels';
import { PRESETS, renderPreset } from '../src/audio/sfx/presets';
import { SCRAPE_PAN, scrapeShape, WIND_DIP } from '../src/audio/WallVoice';
import { CONFIG } from '../src/core/config';

/**
 * BF step 6's offline mix test (SPEC §15.4, IMPLEMENTATION §BF.7 step 6): scenario 14 at 140 m/s, built from the
 * game's own rendered presets and levels with the game's node types in an OfflineAudioContext (Chromium's Web Audio, as
 * the device runs it): the engine and wind at their in-race formulas at full throttle, a 2.5 s scrape on the right-hand
 * wall (the wind dipped), then a slam. The game's master chain (compressor, output trim, limiter, soft clip) at the
 * default sliders. Checks: the scrape at least 6 dB above the engine and wind (undipped), the slam at the bottom of its
 * tier at least 9 dB above, and the master's true peak at most −1 dBTP with the slam at the top of its tier (the wall
 * sounds run above full scale on their own; the master holds them).
 */

const SR = 44100;
const SECONDS = 6;
const SCRAPE_AT = 1;
const SCRAPE_END = 3.5;
const SLAM_AT = 4.5;

/** Momentary loudness (400 ms windows, 100 ms apart): the loudest. */
function maxMomentary(chs: Float32Array[]): number {
  const w = Math.round(0.4 * SR);
  let best = -Infinity;
  for (let i = 0; i + w <= chs[0].length; i += Math.round(0.1 * SR)) best = Math.max(best, lufs(chs.map((c) => c.subarray(i, i + w)), SR));
  return best;
}

const toB64 = (a: Float32Array) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
const fromB64 = (s: string) => {
  const b = Buffer.from(s, 'base64');
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4);
};

test('the wall mix at 140 m/s: scrape ≥ +6 dB and slam ≥ +9 dB over engine and wind; ≤ −1 dBTP on the master', async ({ page }) => {
  test.setTimeout(120_000);
  const ratio = 140 / CONFIG.TOP_SPEED;
  const throttle = 1;
  const def = ENGINE_CLASSES.balanced;
  const shape = scrapeShape(140);
  const input = {
    SR,
    SECONDS,
    SCRAPE_AT,
    SCRAPE_END,
    SLAM_AT,
    // RaceSounds' engine and wind at full throttle and this speed (no boost).
    engine: {
      base: (46 + 150 * Math.min(ratio, 1) + 42 * Math.max(0, ratio - 1) + throttle * 14) * def.pitch,
      cutoff: (260 + 2300 * Math.min(ratio, 1.2) + throttle * 700) * def.cutoff,
      q: def.q,
      level: (0.035 + 0.075 * throttle + 0.05 * Math.min(ratio, 1)) * ENGINE_TRIM.balanced,
      layers: def.layers.map((l) => ({ type: l.type, detune: l.detune, level: l.level })),
    },
    wind: { level: 0.28 * ratio * ratio, f: 350 + 2600 * Math.min(ratio, 1.3), dip: 1 - WIND_DIP * shape.level },
    scrape: { data: toB64(renderPreset(PRESETS['wall.scrape'], SR)), gain: PRESET_LEVELS['wall.scrape'] * shape.level, rate: shape.rate, cutoff: shape.cutoff, pan: SCRAPE_PAN },
    sparks: { data: toB64(renderPreset(PRESETS['wall.sparks'], SR)), gain: PRESET_LEVELS['wall.sparks'] * shape.sparks },
    // A slam at the bottom of its tier (54 m/s), the quietest, for the margin; in the master mix the loudest (the top of
    // its tier), for the true peak.
    slam: { data: toB64(renderPreset(PRESETS['wall.slam'], SR)), gain: PRESET_LEVELS['wall.slam'] * WALL_GAIN_FLOOR, top: PRESET_LEVELS['wall.slam'] },
    master: 0.8 * 0.8, // MASTER_LEVEL × the default master slider; EFFECTS at its default, 1
    trim: OUTPUT_TRIM,
  };
  await page.goto('about:blank');
  const out = await page.evaluate(async (inp) => {
    const dec = (s: string) => {
      const bin = atob(s);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return new Float32Array(u.buffer);
    };
    const enc = (a: Float32Array) => {
      const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
      let s = '';
      for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000));
      return btoa(s);
    };
    type Stem = 'bed' | 'scrape' | 'slam' | 'mix';
    const render = async (stem: Stem) => {
      const ac = new OfflineAudioContext(2, inp.SR * inp.SECONDS, inp.SR);
      const buffer = (data: Float32Array) => {
        const b = ac.createBuffer(1, data.length, inp.SR);
        b.getChannelData(0).set(data);
        return b;
      };
      let dest: AudioNode = ac.destination;
      if (stem === 'mix') {
        // AudioEngine's master: compressor → output trim → limiter → soft clip.
        const master = ac.createGain();
        master.gain.value = inp.master;
        const comp = ac.createDynamicsCompressor();
        comp.threshold.value = -16;
        comp.knee.value = 18;
        comp.ratio.value = 5;
        comp.attack.value = 0.004;
        comp.release.value = 0.2;
        const trim = ac.createGain();
        trim.gain.value = inp.trim;
        const lim = ac.createDynamicsCompressor();
        lim.threshold.value = -4;
        lim.knee.value = 0;
        lim.ratio.value = 20;
        lim.attack.value = 0.001;
        lim.release.value = 0.1;
        const clip = ac.createWaveShaper();
        const curve = new Float32Array(2048);
        for (let i = 0; i < curve.length; i++) curve[i] = 0.708 * Math.tanh(((i / 2047) * 2 - 1) / 0.708);
        clip.curve = curve;
        clip.oversample = '2x';
        master.connect(comp).connect(trim).connect(lim).connect(clip).connect(ac.destination);
        dest = master;
      }
      if (stem === 'bed' || stem === 'mix') {
        const f = ac.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.value = inp.engine.cutoff;
        f.Q.value = inp.engine.q;
        const g = ac.createGain();
        g.gain.value = inp.engine.level;
        f.connect(g).connect(dest);
        for (const l of inp.engine.layers) {
          const o = ac.createOscillator();
          o.type = l.type as OscillatorType;
          o.frequency.value = inp.engine.base;
          o.detune.value = l.detune;
          const lg = ac.createGain();
          lg.gain.value = l.level;
          o.connect(lg).connect(f);
          o.start();
        }
        const noise = new Float32Array(inp.SR * 2);
        for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
        const n = ac.createBufferSource();
        n.buffer = buffer(noise);
        n.loop = true;
        const bp = ac.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = inp.wind.f;
        bp.Q.value = 0.6;
        const wg = ac.createGain();
        wg.gain.value = inp.wind.level;
        // The bed stem stays undipped (the margin is against the full wind); the mix dips it as the game does.
        if (stem === 'mix') {
          wg.gain.setTargetAtTime(inp.wind.level * inp.wind.dip, inp.SCRAPE_AT, 0.02 / 3);
          wg.gain.setTargetAtTime(inp.wind.level, inp.SCRAPE_END, 0.12 / 3);
        }
        n.connect(bp).connect(wg).connect(dest);
        n.start();
      }
      if (stem === 'scrape' || stem === 'mix') {
        const pan = ac.createStereoPanner();
        pan.pan.value = inp.scrape.pan;
        pan.connect(dest);
        const lp = ac.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = inp.scrape.cutoff;
        lp.Q.value = 0.7;
        const g = ac.createGain();
        g.gain.value = 0;
        g.gain.setTargetAtTime(inp.scrape.gain, inp.SCRAPE_AT, 0.02 / 3);
        g.gain.setTargetAtTime(0, inp.SCRAPE_END, 0.12 / 3);
        const s = ac.createBufferSource();
        s.buffer = buffer(dec(inp.scrape.data));
        s.loop = true;
        s.playbackRate.value = inp.scrape.rate;
        s.connect(lp).connect(g).connect(pan);
        s.start();
        const sg = ac.createGain();
        sg.gain.value = 0;
        sg.gain.setTargetAtTime(inp.sparks.gain, inp.SCRAPE_AT, 0.02 / 3);
        sg.gain.setTargetAtTime(0, inp.SCRAPE_END, 0.12 / 3);
        const sp = ac.createBufferSource();
        sp.buffer = buffer(dec(inp.sparks.data));
        sp.loop = true;
        sp.connect(sg).connect(pan);
        sp.start();
      }
      if (stem === 'slam' || stem === 'mix') {
        const g = ac.createGain();
        g.gain.value = stem === 'mix' ? inp.slam.top : inp.slam.gain;
        const s = ac.createBufferSource();
        s.buffer = buffer(dec(inp.slam.data));
        s.connect(g).connect(dest);
        s.start(inp.SLAM_AT);
      }
      const r = await ac.startRendering();
      return [enc(r.getChannelData(0)), enc(r.getChannelData(1))];
    };
    return { bed: await render('bed'), scrape: await render('scrape'), slam: await render('slam'), mix: await render('mix') };
  }, input);

  const stem = (s: string[]) => s.map(fromB64);
  const cut = (chs: Float32Array[], a: number, b: number) => chs.map((c) => c.subarray(Math.round(a * SR), Math.round(b * SR)));
  const bed = lufs(stem(out.bed), SR);
  // The scrape while held (past its 20 ms attack), and the slam's loudest 400 ms.
  const scrape = lufs(cut(stem(out.scrape), SCRAPE_AT + 0.1, SCRAPE_END), SR);
  const slam = maxMomentary(cut(stem(out.slam), SLAM_AT, SECONDS));
  const tp = toDb(truePeak(stem(out.mix)));
  console.log(`[wall mix] engine+wind ${bed.toFixed(1)} LUFS; scrape ${scrape.toFixed(1)} (${(scrape - bed).toFixed(1)} dB over); slam ${slam.toFixed(1)} (${(slam - bed).toFixed(1)} dB over); master true peak ${tp.toFixed(2)} dBTP`);
  expect(scrape - bed).toBeGreaterThanOrEqual(6);
  expect(slam - bed).toBeGreaterThanOrEqual(9);
  expect(tp).toBeLessThanOrEqual(-1);
});
