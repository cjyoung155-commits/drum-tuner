// Pitch detection for drum taps.
// Works in the browser and in Node (for tests). No dependencies.

export function nextPow2(n) {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

// In-place iterative radix-2 FFT.
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k, b = a + half;
        const xr = re[b] * cr - im[b] * ci;
        const xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi;
        re[a] += xr; im[a] += xi;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

// Magnitude spectrum of a Hann-windowed, zero-padded block.
export function magnitudeSpectrum(samples, nfft) {
  const n = samples.length;
  const re = new Float64Array(nfft);
  const im = new Float64Array(nfft);
  for (let i = 0; i < n; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    re[i] = samples[i] * w;
  }
  fft(re, im);
  const half = nfft >> 1;
  const mag = new Float64Array(half);
  for (let k = 0; k < half; k++) mag[k] = Math.hypot(re[k], im[k]);
  return mag;
}

// Find the pitch of one drum tap inside [lo, hi] Hz.
// Picks the lowest strong peak (at least half as loud as the loudest one),
// which keeps it from jumping to a drumhead overtone.
export function analyzeHit(samples, sampleRate, { lo, hi, noise = null }) {
  const nfft = Math.min(65536, nextPow2(samples.length) * 4);
  const mag = magnitudeSpectrum(samples, nfft);
  if (noise && noise.length >= samples.length) {
    const nmag = magnitudeSpectrum(noise.subarray(0, samples.length), nfft);
    for (let k = 0; k < mag.length; k++) mag[k] = Math.max(0, mag[k] - 1.5 * nmag[k]);
  }
  const binHz = sampleRate / nfft;
  const kLo = Math.max(2, Math.floor(lo / binHz));
  const kHi = Math.min(mag.length - 2, Math.ceil(hi / binHz));
  if (kHi <= kLo + 2) return null;

  const peaks = [];
  let maxMag = 0;
  for (let k = kLo; k <= kHi; k++) {
    if (mag[k] > mag[k - 1] && mag[k] >= mag[k + 1]) {
      peaks.push(k);
      if (mag[k] > maxMag) maxMag = mag[k];
    }
  }
  if (!peaks.length || maxMag <= 0) return null;

  // Prominence: loudest peak against the typical level in the band.
  const band = Array.from(mag.subarray(kLo, kHi + 1)).sort((a, b) => a - b);
  const median = band[band.length >> 1] || 1e-12;
  const confidence = maxMag / (median + 1e-12);

  let k = peaks.find((p) => mag[p] >= 0.5 * maxMag);
  // Refine with a parabola through the log magnitudes.
  const a = Math.log(mag[k - 1] + 1e-12);
  const b = Math.log(mag[k] + 1e-12);
  const c = Math.log(mag[k + 1] + 1e-12);
  const denom = a - 2 * b + c;
  const offset = denom !== 0 ? (0.5 * (a - c)) / denom : 0;
  const freq = (k + Math.max(-0.5, Math.min(0.5, offset))) * binHz;
  return { freq, confidence };
}

// Watches a live stream of samples, spots each stick tap,
// and reports the pitch of the ring that follows it.
export class HitDetector {
  constructor(sampleRate, onHit, onLevel = () => {}) {
    this.sr = sampleRate;
    this.onHit = onHit;
    this.onLevel = onLevel;
    this.size = Math.round(sampleRate * 3);
    this.buf = new Float32Array(this.size);
    this.total = 0; // samples written so far
    this.block = 256;
    this.blockPos = 0;
    this.blockSum = 0;
    this.recent = [];
    this.floor = 1e-4;
    this.lastOnset = -Infinity;
    this.pending = null;
    this.quiet = null; // a copy of recent background noise
    this.quietCheckAt = 0;
    this.setBand(60, 600);
  }

  setBand(lo, hi) {
    this.lo = lo;
    this.hi = hi;
    // Low notes need a longer listen to measure accurately.
    const seconds = lo < 70 ? 0.34 : lo < 140 ? 0.25 : 0.17;
    this.win = nextPow2(Math.round(this.sr * seconds));
    this.skip = Math.round(this.sr * 0.025); // skip the stick click
  }

  sampleAt(abs) {
    return this.buf[abs % this.size];
  }

  copy(start, len) {
    const out = new Float32Array(len);
    for (let i = 0; i < len; i++) out[i] = this.buf[(start + i) % this.size];
    return out;
  }

  push(chunk) {
    for (let i = 0; i < chunk.length; i++) {
      const s = chunk[i];
      this.buf[this.total % this.size] = s;
      this.total++;
      this.blockSum += s * s;
      if (++this.blockPos === this.block) {
        this.endBlock(Math.sqrt(this.blockSum / this.block));
        this.blockPos = 0;
        this.blockSum = 0;
      }
    }
    if (this.pending && this.total >= this.pending.end) {
      const { start } = this.pending;
      this.pending = null;
      const samples = this.copy(start, this.win);
      const noise = this.quiet && this.quiet.length >= this.win ? this.quiet : null;
      const r = analyzeHit(samples, this.sr, { lo: this.lo, hi: this.hi, noise });
      let peak = 0;
      for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]));
      this.onHit(r && r.confidence >= 4 ? { freq: r.freq, confidence: r.confidence, peak } : null);
    }
  }

  endBlock(rms) {
    this.onLevel(rms);
    const avg = this.recent.length
      ? this.recent.reduce((x, y) => x + y, 0) / this.recent.length
      : rms;
    const since = this.total - this.lastOnset;
    const isOnset =
      rms > 0.004 &&
      rms > this.floor * 6 &&
      rms > avg * 3 &&
      since > this.sr * 0.35;

    if (isOnset) {
      this.lastOnset = this.total - this.block;
      const start = this.lastOnset + this.skip;
      this.pending = { start, end: start + this.win };
    } else if (since > this.sr * 1.5) {
      // Quiet stretch: learn the background noise level and sound.
      this.floor = this.floor * 0.97 + rms * 0.03;
      if (this.total > this.quietCheckAt && this.total > this.sr * 0.5) {
        this.quietCheckAt = this.total + this.sr * 0.5;
        this.quiet = this.copy(this.total - Math.round(this.sr * 0.4), nextPow2(Math.round(this.sr * 0.34)));
      }
    }
    this.recent.push(rms);
    if (this.recent.length > 4) this.recent.shift();
  }
}

// Music helpers
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function hzToNote(hz) {
  const midi = 69 + 12 * Math.log2(hz / 440);
  const n = Math.round(midi);
  return {
    name: NAMES[((n % 12) + 12) % 12] + (Math.floor(n / 12) - 1),
    cents: Math.round((midi - n) * 100),
  };
}

export function cents(measured, target) {
  return 1200 * Math.log2(measured / target);
}
