import { expect, test } from '@playwright/test';

/**
 * The audio-thread proxy of IMPLEMENTATION §M6.5: 30 s of the race graph rendered in an OfflineAudioContext, timed
 * against real time. The graph: a looping song (stereo, 30 s) and its lift through the song chain (duck gain,
 * low-pass, EQ dip); the player's engine as M6d builds it for Heavy, the costliest class (three oscillators with
 * their gains, the boost saw, a low-pass, the tanh drive); the two rival engines (a saw and a square, a low-pass, a
 * gain and a StereoPanner each); the echo send (a delay with its low-pass feedback loop) on the sfx bus; the world's
 * ambience (mono, 12 s at 22.05 kHz) and the crowd (8 s, through its own gain) on the ambience bus; 12 one-shots a
 * second, each built as it plays and let go as it ends (as the SFX bank does); the master's compressor, limiter and
 * soft clip. Node for node, M6d's race graph.
 * The ratio is printed for the PR; the test fails only above 10% (it catches a blow-up, not a device number).
 *
 * It renders on a blank page, not over the game: the game's own frames (the menu's backdrop race in SwiftShader, and
 * with `music` the render Worker) share the CPU with the offline render and were most of what it measured. On a
 * 4-core cloud container, back to back: 1.9% of real time on a blank page, 11.2% over the game with `music` off,
 * 17% with it on (on `main` too, 17.1%). The graph is the same Web Audio either way.
 */
test('the race graph renders 30 s offline at under 10% of real time', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto('about:blank');
  const r = await page.evaluate(async () => {
    const SR = 44100;
    const SECONDS = 30;
    const ac = new OfflineAudioContext(2, SR * SECONDS, SR);
    const noise = (seconds: number, channels: number) => {
      const b = ac.createBuffer(channels, Math.round(seconds * SR), SR);
      for (let c = 0; c < channels; c++) {
        const d = b.getChannelData(c);
        for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.2;
      }
      return b;
    };
    // The master: compressor → limiter → soft clip.
    const comp = ac.createDynamicsCompressor();
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -4;
    limiter.ratio.value = 20;
    const clip = ac.createWaveShaper();
    const curve = new Float32Array(2048);
    for (let i = 0; i < curve.length; i++) curve[i] = 0.708 * Math.tanh((i / 1023.5 - 1) / 0.708);
    clip.curve = curve;
    clip.oversample = '2x';
    const master = ac.createGain();
    master.connect(comp).connect(limiter).connect(clip).connect(ac.destination);
    // The song chain on the music bus.
    const duck = ac.createGain();
    const lp = ac.createBiquadFilter();
    const eq = ac.createBiquadFilter();
    eq.type = 'peaking';
    eq.frequency.value = 1500;
    eq.gain.value = -4;
    const music = ac.createGain();
    music.gain.value = 0.35;
    duck.connect(lp).connect(eq).connect(music).connect(master);
    const song = ac.createGain();
    song.connect(duck);
    for (const ch of [2, 1]) {
      const s = ac.createBufferSource();
      s.buffer = noise(SECONDS, ch);
      s.loop = true;
      s.connect(song);
      s.start(0);
    }
    // The player's engine (Heavy: three layers, the boost saw, a low-pass, the drive).
    const sfx = ac.createGain();
    sfx.connect(master);
    const engineLp = ac.createBiquadFilter();
    const drive = ac.createWaveShaper();
    const dc = new Float32Array(1024);
    for (let i = 0; i < dc.length; i++) dc[i] = Math.tanh(2 * ((i / 1023) * 2 - 1)) / Math.tanh(2);
    drive.curve = dc;
    const engineGain = ac.createGain();
    engineGain.gain.value = 0.1;
    engineLp.connect(drive).connect(engineGain).connect(sfx);
    for (const [type, f, lv] of [['sawtooth', 120, 0.5], ['sawtooth', 121, 0.4], ['square', 60, 0.55], ['sawtooth', 241, 0.32]] as const) {
      const o = ac.createOscillator();
      o.type = type;
      o.frequency.value = f;
      const g = ac.createGain();
      g.gain.value = lv;
      o.connect(g).connect(engineLp);
      o.start(0);
    }
    // Two rival engines, panned.
    for (let k = 0; k < 2; k++) {
      const filt = ac.createBiquadFilter();
      const g = ac.createGain();
      g.gain.value = 0.05;
      const pan = ac.createStereoPanner();
      pan.pan.value = k ? 0.5 : -0.5;
      filt.connect(g).connect(pan).connect(sfx);
      for (const type of ['sawtooth', 'square'] as const) {
        const o = ac.createOscillator();
        o.type = type;
        o.frequency.value = 100 + k * 13;
        o.connect(filt);
        o.start(0);
      }
    }
    // The echo send on the sfx bus (on, as in the pipe): a 90 ms delay with a low-passed feedback of 0.35.
    const send = ac.createGain();
    send.gain.value = 0.35;
    const delay = ac.createDelay(0.5);
    delay.delayTime.value = 0.09;
    const echoLp = ac.createBiquadFilter();
    echoLp.frequency.value = 2500;
    const fb = ac.createGain();
    fb.gain.value = 0.35;
    sfx.connect(send).connect(delay).connect(echoLp).connect(fb).connect(delay);
    echoLp.connect(master);
    // The ambience bus: the world's loop and the crowd's (mono, at 22.05 kHz), the crowd through its own gain.
    const amb = ac.createGain();
    amb.gain.value = 0.3;
    amb.connect(master);
    const mono = (seconds: number) => {
      const b = ac.createBuffer(1, Math.round(seconds * 22050), 22050);
      const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.2;
      return b;
    };
    for (const [seconds, own] of [[12, false], [8, true]] as const) {
      const s = ac.createBufferSource();
      s.buffer = mono(seconds);
      s.loop = true;
      const g = ac.createGain();
      s.connect(g);
      if (own) {
        const crowd = ac.createGain();
        g.connect(crowd).connect(amb);
      } else g.connect(amb);
      s.start(0);
    }
    // 12 one-shots a second: buffer sources through a gain and a panner, as the SFX bank plays presets. As in the game,
    // each is built when it plays and disconnected when it ends (the render suspends at each start to build it):
    // building all 360 up front keeps every one alive in the graph for the whole render, which is not the game's cost.
    const shot = noise(0.4, 1);
    const STEP = 1 / 12;
    const play = (t: number) => {
      const s = ac.createBufferSource();
      s.buffer = shot;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.3, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      const p = ac.createStereoPanner();
      p.pan.value = Math.sin(t);
      s.connect(g).connect(p).connect(sfx);
      s.onended = () => {
        s.disconnect();
        g.disconnect();
        p.disconnect();
      };
      s.start(t);
    };
    for (let k = 1; k * STEP < SECONDS; k++) {
      const t = k * STEP;
      void ac.suspend(t).then(() => {
        play(ac.currentTime);
        void ac.resume();
      });
    }
    play(0);
    const t0 = performance.now();
    await ac.startRendering();
    const ms = performance.now() - t0;
    return { ms, ratio: ms / (SECONDS * 1000) };
  });
  console.log(`[audio perf] 30 s of the race graph rendered in ${r.ms.toFixed(0)} ms: ${(r.ratio * 100).toFixed(2)}% of real time`);
  expect(r.ratio).toBeLessThan(0.1);
});
