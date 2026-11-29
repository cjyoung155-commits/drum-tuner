// Feeds synthetic drum taps through the detector and checks the readings.
import { HitDetector, analyzeHit } from '../detector.js';

const SR = 48000;
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

// Drumhead modes (ideal membrane ratios) with decays; the first mode is the lug pitch.
function tap(f, { overtone = 0.6, dur = 0.8, amp = 0.5 } = {}) {
  const modes = [
    [1, 1, 0.35],
    [1.594, overtone, 0.22],
    [2.136, 0.35, 0.16],
    [2.296, 0.3, 0.14],
    [2.653, 0.2, 0.1],
  ];
  const n = Math.round(SR * dur);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let s = 0;
    for (const [r, a, tau] of modes) s += a * Math.exp(-t / tau) * Math.sin(2 * Math.PI * f * r * t + r);
    if (i < SR * 0.004) s += rand() * 2 * (1 - i / (SR * 0.004)); // stick click
    out[i] = s * amp * 0.4;
  }
  return out;
}

function background(n, t0) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = (t0 + i) / SR;
    out[i] = 0.002 * rand() + 0.003 * Math.sin(2 * Math.PI * 60 * t) + 0.002 * Math.sin(2 * Math.PI * 120 * t) + 0.0015 * Math.sin(2 * Math.PI * 180 * t);
  }
  return out;
}

function run(f, band, opts) {
  const hits = [];
  const det = new HitDetector(SR, (h) => hits.push(h));
  det.setBand(band[0], band[1]);
  let pos = 0;
  const feed = (arr) => {
    for (let i = 0; i < arr.length; i += 1024) det.push(arr.subarray(i, i + 1024));
    pos += arr.length;
  };
  feed(background(SR * 2, 0)); // 2 s of room noise first
  for (let k = 0; k < 3; k++) {
    const t = tap(f, opts);
    const bg = background(t.length, pos);
    for (let i = 0; i < t.length; i++) t[i] += bg[i];
    feed(t);
    feed(background(Math.round(SR * 0.4), pos));
  }
  return hits;
}

let fails = 0;
function check(label, f, target, opts) {
  const band = [target * 0.65, target * 1.5];
  const hits = run(f, band, opts);
  const got = hits.map((h) => (h ? h.freq.toFixed(1) : 'none'));
  const ok = hits.length === 3 && hits.every((h) => h && Math.abs(h.freq - f) / f < 0.004);
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${label}: true ${f} Hz, target ${target}, got [${got.join(', ')}]`);
}

check('8" tom top lug, on target', 294, 294);
check('10" tom lug, 5% flat', 209, 220);
check('14" floor lug near 120 Hz hum', 123.6, 123.6);
check('12" lug, loud overtone, 8% flat', 152, 165, { overtone: 1.4 });
check('snare top lug', 240, 240);
check('snare side lug', 359, 359, { dur: 0.5 });
check('kick back head lug', 58.3, 58.3, { dur: 1.2 });
check('kick front head lug, 10% sharp', 96, 87.5, { dur: 1.2 });
check('drum note 14" floor (fundamental)', 82.4, 82.4, { dur: 1.2 });

// Silence and a decaying ring should not create extra hits.
{
  const det = new HitDetector(SR, () => extra++);
  let extra = 0;
  const bg = background(SR * 3, 0);
  for (let i = 0; i < bg.length; i += 1024) det.push(bg.subarray(i, i + 1024));
  const ok = extra === 0;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} no false hits in 3 s of room noise (got ${extra})`);
}

// Direct analyzer precision sweep
{
  let worst = 0;
  for (let f = 50; f <= 480; f += 7.3) {
    const t = tap(f, { dur: 0.6 });
    const n = f < 70 / 0.65 ? 16384 : f < 140 / 0.65 ? 16384 : 8192;
    const r = analyzeHit(t.subarray(1200, 1200 + n), SR, { lo: f * 0.65, hi: f * 1.5 });
    worst = Math.max(worst, Math.abs(r.freq - f) / f);
  }
  const ok = worst < 0.003;
  if (!ok) fails++;
  console.log(`${ok ? 'PASS' : 'FAIL'} sweep 50-480 Hz, worst error ${(worst * 100).toFixed(2)}%`);
}

process.exit(fails ? 1 : 0);
