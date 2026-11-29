/**
 * The loudness meter (IMPLEMENTATION §M6d): with `?perf=1` only, a tap on the output (after the soft clip) through an
 * approximate K-weighting (a high-shelf of +4 dB at 1.5 kHz and a high-pass at 38 Hz) into one AnalyserNode per
 * channel. Each frame reads the samples the audio clock moved on since the last read (at most the analyser's window),
 * and `LoudnessGauge` turns their power into short-term (3 s) and integrated loudness (BS.1770's 400 ms blocks with
 * 75% overlap, the −70 LUFS absolute and −10 LU relative gates).
 */
const SUB = 0.1;
const SHORT = 30; // sub-blocks of 100 ms in 3 s
const BLOCK = 4; // sub-blocks in a 400 ms gating block
const lufsOf = (power: number): number => -0.691 + 10 * Math.log10(power);

/** Pure: power in, loudness out. `feed` takes the summed channel power (mean square L + R) over `seconds`. */
export class LoudnessGauge {
  private sum = 0;
  private time = 0;
  private readonly subs: number[] = [];
  private readonly blocks: number[] = [];

  feed(power: number, seconds: number): void {
    while (seconds > 0) {
      const take = Math.min(seconds, SUB - this.time);
      this.sum += power * take;
      this.time += take;
      seconds -= take;
      if (this.time >= SUB - 1e-9) {
        this.subs.push(this.sum / SUB);
        if (this.subs.length > SHORT) this.subs.shift();
        if (this.subs.length >= BLOCK) {
          let b = 0;
          for (let i = this.subs.length - BLOCK; i < this.subs.length; i++) b += this.subs[i];
          this.blocks.push(b / BLOCK);
        }
        this.sum = 0;
        this.time = 0;
      }
    }
  }

  /** Short-term loudness (the last 3 s), or −∞ before any. */
  get short(): number {
    if (this.subs.length === 0) return -Infinity;
    return lufsOf(this.subs.reduce((a, b) => a + b, 0) / this.subs.length);
  }

  /** Integrated loudness since the last reset, gated. */
  get integrated(): number {
    const abs = this.blocks.filter((p) => lufsOf(p) > -70);
    if (abs.length === 0) return -Infinity;
    const rel = lufsOf(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
    const gated = abs.filter((p) => lufsOf(p) > rel);
    return gated.length ? lufsOf(gated.reduce((a, b) => a + b, 0) / gated.length) : -Infinity;
  }

  reset(): void {
    this.sum = 0;
    this.time = 0;
    this.subs.length = 0;
    this.blocks.length = 0;
  }
}

/** The Web Audio side: the K-weighting filters and two analysers on `from`. */
export class LoudnessTap {
  readonly gauge = new LoudnessGauge();
  private readonly analysers: AnalyserNode[] = [];
  private readonly buf: Float32Array<ArrayBuffer>;
  private last: number;

  constructor(
    private readonly ac: AudioContext,
    from: AudioNode,
  ) {
    const shelf = ac.createBiquadFilter();
    shelf.type = 'highshelf';
    shelf.frequency.value = 1500;
    shelf.gain.value = 4;
    const hp = ac.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 38;
    hp.Q.value = 0.5;
    const split = ac.createChannelSplitter(2);
    from.connect(shelf);
    shelf.connect(hp);
    hp.connect(split);
    for (let c = 0; c < 2; c++) {
      const a = ac.createAnalyser();
      a.fftSize = 4096;
      split.connect(a, c);
      this.analysers.push(a);
    }
    this.buf = new Float32Array(4096);
    this.last = ac.currentTime;
  }

  /** Per frame: the power of the samples since the last read. */
  read(): void {
    const now = this.ac.currentTime;
    const seconds = now - this.last;
    this.last = now;
    if (seconds <= 0 || this.ac.state !== 'running') return;
    const n = Math.min(this.buf.length, Math.max(1, Math.round(seconds * this.ac.sampleRate)));
    let power = 0;
    for (const a of this.analysers) {
      a.getFloatTimeDomainData(this.buf);
      let s = 0;
      for (let i = this.buf.length - n; i < this.buf.length; i++) s += this.buf[i] * this.buf[i];
      power += s / n;
    }
    this.gauge.feed(power, seconds);
  }
}
