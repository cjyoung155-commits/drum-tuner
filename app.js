import { HitDetector, hzToNote, cents } from './detector.js';
import { KIT, STYLES, RELATIONS, stepsFor, targetsFor, headAdvice, howTo, starOrder } from './tunings.js';

// ---------- Saved state ----------
const KEY = 'drumTuner.v1';
const defaults = () => ({
  style: 'rock',
  lugs: Object.fromEntries(KIT.map((d) => [d.id, d.lugs])),
  confirmed: {},
  relation: {},
  readings: {},
});

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...defaults(), ...JSON.parse(raw) };
  } catch (e) { /* storage unavailable */ }
  return defaults();
}
let state = load();
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ }
}

function readingsFor(drumId) {
  const n = state.lugs[drumId];
  let r = state.readings[drumId];
  if (!r || r.bottom?.length !== n) {
    r = { bottom: Array(n).fill(null), top: Array(n).fill(null), note: null };
    state.readings[drumId] = r;
  }
  return r;
}

// ---------- Screen state ----------
const ui = {
  view: 'kit',
  drumId: null,
  step: 'bottom',
  lug: 0, // index into the lugs, clockwise from the one nearest you
  taps: [],
  miss: false,
  clearArmed: false,
  howto: null, // null = open by default only before the first reading
};

const $app = document.getElementById('app');
const drumById = (id) => KIT.find((d) => d.id === id);

function targets(drum) {
  return targetsFor(drum, state.style, state.relation[drum.id]);
}

// ---------- Feedback ----------
const TOLERANCE = 15; // cents counted as in tune

function verdict(hz, target) {
  const c = cents(hz, target);
  const a = Math.abs(c);
  if (a <= TOLERANCE) return { kind: 'good', text: 'In tune', c };
  const dir = c < 0 ? 'Tighten' : 'Loosen';
  const kind = c < 0 ? 'up' : 'down';
  const amount = a <= 50 ? 'a hair' : a <= 150 ? 'a little' : 'more';
  return { kind, text: `${dir} ${amount}`, c };
}

const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const fmtHz = (hz) => (hz >= 100 ? Math.round(hz) : hz.toFixed(1)) + ' Hz';
const noteName = (hz) => hzToNote(hz).name;

// ---------- Microphone ----------
const mic = { ctx: null, detector: null, state: 'off', error: '', level: 0, wake: null };

async function startMic() {
  if (mic.state === 'starting') return;
  mic.state = 'starting';
  mic.error = '';
  render();
  // iPhone Safari only lets audio start inside the tap itself, so create it before any waiting.
  let ctx = mic.ctx;
  try {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.resume();
  } catch (e) { /* handled below */ }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (ctx.state === 'suspended') await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    mute.connect(ctx.destination);

    mic.detector = new HitDetector(ctx.sampleRate, onHit, (rms) => { mic.level = rms; });
    mic.ctx = ctx;
    applyBand();

    let node;
    try {
      await ctx.audioWorklet.addModule('worklet.js');
      node = new AudioWorkletNode(ctx, 'tap-capture');
      node.port.onmessage = (e) => mic.detector.push(e.data);
    } catch (e) {
      node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (e) => mic.detector.push(new Float32Array(e.inputBuffer.getChannelData(0)));
    }
    src.connect(node);
    node.connect(mute);
    mic.state = ctx.state === 'running' ? 'on' : 'paused';
    keepAwake();
    requestAnimationFrame(drawLevel);
  } catch (e) {
    mic.state = 'error';
    mic.error = e && e.name === 'NotAllowedError'
      ? 'The microphone is blocked. Allow microphone access for this site in your browser settings, then reload.'
      : 'The microphone didn\u2019t start. Close other apps using it and try again.';
  }
  render();
}

async function keepAwake() {
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible') {
      mic.wake = await navigator.wakeLock.request('screen');
    }
  } catch (e) { /* not supported */ }
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && mic.ctx) {
    keepAwake();
    if (mic.ctx.state !== 'running') { mic.state = 'paused'; render(); }
  }
});

async function resumeMic() {
  try { await mic.ctx.resume(); mic.state = 'on'; } catch (e) { mic.state = 'error'; }
  render();
}

function applyBand() {
  if (!mic.detector || ui.view !== 'drum') return;
  const t = currentTarget();
  if (!t) return;
  if (ui.step === 'note') mic.detector.setBand(t * 0.7, t * 1.45);
  else mic.detector.setBand(t * 0.65, t * 1.5);
}

function drawLevel() {
  const el = document.querySelector('.level i');
  if (el) {
    const db = 20 * Math.log10(mic.level + 1e-6);
    const pct = Math.max(0, Math.min(100, ((db + 70) / 60) * 100));
    el.style.width = pct + '%';
  }
  requestAnimationFrame(drawLevel);
}

function onHit(hit) {
  if (ui.view !== 'drum') return;
  if (!hit) { ui.miss = true; renderLive(); return; }
  ui.miss = false;
  ui.taps.push(hit.freq);
  if (ui.taps.length > 3) ui.taps.shift();
  render();
}

// ---------- Tuning flow ----------
function currentTarget() {
  const drum = drumById(ui.drumId);
  if (!drum) return null;
  const t = targets(drum);
  return ui.step === 'note' ? t.note : t[ui.step];
}

function firstUnlogged(drumId, head) {
  const r = readingsFor(drumId)[head];
  const order = starOrder(r.length);
  const i = order.find((lug) => r[lug] == null);
  return i == null ? null : i;
}

function openDrum(id) {
  const r = readingsFor(id);
  ui.view = 'drum';
  ui.drumId = id;
  const order = stepsFor(drumById(id)).map((s) => s.key);
  ui.step = order.find((k) => (k === 'note' ? r.note == null : r[k].some((v) => v == null))) || 'bottom';
  selectDefaultLug();
  ui.taps = [];
  ui.howto = null;
  applyBand();
  render();
  window.scrollTo(0, 0);
}

function selectDefaultLug() {
  if (ui.step === 'note') return;
  const next = firstUnlogged(ui.drumId, ui.step);
  ui.lug = next == null ? starOrder(state.lugs[ui.drumId])[0] : next;
}

function setStep(key) {
  ui.step = key;
  ui.howto = null;
  ui.taps = [];
  ui.miss = false;
  selectDefaultLug();
  applyBand();
  render();
}

function logCurrent() {
  if (!ui.taps.length) return;
  const r = readingsFor(ui.drumId);
  const hz = median(ui.taps);
  if (ui.step === 'note') {
    r.note = hz;
  } else {
    r[ui.step][ui.lug] = hz;
    const next = firstUnlogged(ui.drumId, ui.step);
    if (next != null) ui.lug = next;
  }
  ui.taps = [];
  save();
  render();
}

function skipLug() {
  const order = starOrder(state.lugs[ui.drumId]);
  ui.lug = order[(order.indexOf(ui.lug) + 1) % order.length];
  ui.taps = [];
  render();
}

function restartHead() {
  const r = readingsFor(ui.drumId);
  if (ui.step === 'note') r.note = null;
  else r[ui.step] = Array(state.lugs[ui.drumId]).fill(null);
  ui.taps = [];
  selectDefaultLug();
  save();
  render();
}

function setLugs(id, n) {
  n = Math.max(4, Math.min(12, n));
  if (n === state.lugs[id]) return;
  state.lugs[id] = n;
  delete state.readings[id];
  readingsFor(id);
  ui.taps = [];
  selectDefaultLug();
  save();
  render();
}

// ---------- Summaries ----------
function headSummary(drum, head) {
  const r = readingsFor(drum.id)[head];
  const t = targets(drum)[head];
  const logged = r.filter((v) => v != null);
  if (!logged.length) return { status: 'none', text: 'Not logged' };
  const vs = logged.map((v) => verdict(v, t));
  if (logged.length < r.length) return { status: 'partial', text: `${logged.length} of ${r.length} lugs` };
  if (vs.every((v) => v.kind === 'good')) return { status: 'good', text: 'In tune' };
  return { status: 'work', text: 'Needs work' };
}

function noteSummary(drum) {
  const hz = readingsFor(drum.id).note;
  if (hz == null) return { status: 'none', text: 'Not logged' };
  const v = verdict(hz, targets(drum).note);
  return v.kind === 'good' ? { status: 'good', text: 'On the note' } : { status: 'work', text: v.kind === 'up' ? 'Low' : 'High' };
}

function headAdviceLine(drum, head) {
  const r = readingsFor(drum.id)[head];
  const t = targets(drum)[head];
  const vs = r.map((v) => verdict(v, t));
  if (vs.every((v) => v.kind === 'good')) return 'This head is even and on target.';
  if (vs.every((v) => v.kind === 'up')) return 'The whole head is low. Tighten every lug the same small amount in star order, then log again.';
  if (vs.every((v) => v.kind === 'down')) return 'The whole head is high. Loosen every lug the same small amount in star order, then log again.';
  return 'Adjust the lugs marked below, then tap one to check it again.';
}

// ---------- Rendering ----------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function render() {
  $app.innerHTML = ui.view === 'kit' ? kitView() : drumView();
}

function renderLive() {
  const el = document.querySelector('.miss');
  if (el) el.hidden = !ui.miss;
}

function kitView() {
  const style = STYLES[state.style];
  const rows = KIT.map((d) => {
    const t = targets(d);
    const steps = stepsFor(d);
    const badges = steps.map((s) => {
      const sum = s.key === 'note' ? noteSummary(d) : headSummary(d, s.key);
      return `<span class="badge ${sum.status}"><b>${s.label}</b> ${sum.text}</span>`;
    }).join('');
    const px = Math.round(18 + (d.size - 8) * 2.6);
    return `
      <button class="drum-row" data-act="open" data-id="${d.id}">
        <span class="drum-icon"><span style="width:${px}px;height:${px}px"></span></span>
        <span class="drum-info">
          <span class="drum-name">${d.name} <small>${d.size}″</small></span>
          <span class="badges">${badges}</span>
        </span>
        <span class="drum-note"><strong>${noteName(t.note)}</strong><small>${fmtHz(t.note)}</small></span>
      </button>`;
  }).join('');

  return `
    <header class="kit-head">
      <h1>Drum tuner</h1>
      <p class="kit-sub">Gretsch Catalina Birch</p>
    </header>
    <section class="styles" aria-label="Tuning style">
      ${Object.entries(STYLES).map(([k, s]) => `
        <button class="seg ${k === state.style ? 'on' : ''}" data-act="style" data-key="${k}" aria-pressed="${k === state.style}">${s.name}</button>`).join('')}
    </section>
    <p class="style-blurb">${style.blurb}</p>
    <section class="kit-list">${rows}</section>
    <p class="kit-foot">
      The note on the right is what each drum should sound like when you hit the center.
    </p>
    <button class="text-btn danger" data-act="clear">${ui.clearArmed ? 'Tap again to clear every reading' : 'Clear all readings'}</button>
  `;
}

function lugPos(i, n, r) {
  const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; // lug 1 at the top, then clockwise
  return [150 + r * Math.cos(a), 150 + r * Math.sin(a)];
}

function drumSvg(drum, head) {
  const n = state.lugs[drum.id];
  const order = starOrder(n);
  const r = head === 'note' ? null : readingsFor(drum.id)[head];
  const t = head === 'note' ? null : targets(drum)[head];

  let lines = '';
  for (let k = 0; k < order.length; k++) {
    const a = order[k];
    const b = order[(k + 1) % order.length];
    if (k === order.length - 1 && n % 2 === 0) break;
    const [x1, y1] = lugPos(a, n, 104);
    const [x2, y2] = lugPos(b, n, 104);
    const done = r && r[a] != null && r[b] != null;
    lines += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" class="star ${done ? 'done' : ''}"/>`;
  }

  let lugs = '';
  for (let i = 0; i < n; i++) {
    const [x, y] = lugPos(i, n, 141);
    let cls = 'lug';
    if (r && r[i] != null) cls += ' ' + verdict(r[i], t).kind;
    const current = head !== 'note' && i === ui.lug;
    if (current) cls += ' current';
    const label = head === 'note' ? '' : `<text x="${x}" y="${y + 5}" class="lug-num">${i + 1}</text>`;
    lugs += `<g class="${cls}" data-act="${head === 'note' ? '' : 'lug'}" data-i="${i}">
      <circle cx="${x}" cy="${y}" r="14"/>${label}</g>`;
  }

  let tapMark = '';
  if (head !== 'note') {
    const [x, y] = lugPos(ui.lug, n, 100);
    tapMark = `<circle cx="${x}" cy="${y}" r="9" class="tap-mark"/>`;
  } else {
    tapMark = `<circle cx="150" cy="150" r="16" class="tap-mark"/>`;
  }

  return `
    <svg viewBox="0 0 300 300" class="drum-svg" role="img" aria-label="${drum.name} head with ${n} lugs">
      <circle cx="150" cy="150" r="126" class="hoop"/>
      <circle cx="150" cy="150" r="121" class="head"/>
      ${head === 'note' ? '' : lines}
      ${tapMark}
      ${lugs}
    </svg>`;
}

function liveReadout(drum) {
  if (mic.state !== 'on') {
    const msg = {
      off: 'Turn on the mic',
      starting: 'Starting…',
      paused: 'Resume the mic',
      error: 'Try the mic again',
    }[mic.state];
    return `<button class="mic-btn" data-act="${mic.state === 'paused' ? 'resume' : 'mic'}">${msg}</button>`;
  }
  const target = currentTarget();
  if (!ui.taps.length) {
    const where = ui.step === 'note' ? 'Hit the center' : `Tap by lug ${ui.lug + 1}`;
    return `<div class="readout idle"><span class="prompt">${where}</span><span class="target">Target ${noteName(target)}, ${fmtHz(target)}</span></div>`;
  }
  const hz = ui.taps[ui.taps.length - 1];
  const v = verdict(hz, target);
  return `
    <div class="readout">
      <span class="big">${fmtHz(hz).replace(' Hz', '')}<small>Hz</small></span>
      <span class="pill ${v.kind}">${v.text}</span>
      <span class="target">Target ${fmtHz(target)}</span>
    </div>`;
}

function drumView() {
  const drum = drumById(ui.drumId);
  const t = targets(drum);
  const steps = stepsFor(drum);
  const stepIdx = steps.findIndex((s) => s.key === ui.step);
  const step = steps[stepIdx];
  const n = state.lugs[drum.id];
  const r = readingsFor(drum.id);
  const isHead = ui.step !== 'note';
  const headDone = isHead && r[ui.step].every((v) => v != null);
  const relation = state.relation[drum.id] || STYLES[state.style].relation;
  const labelOf = (k) => steps.find((s) => s.key === k).label;

  const tabs = steps.map((s, i) => {
    const sum = s.key === 'note' ? noteSummary(drum) : headSummary(drum, s.key);
    return `<button class="tab ${s.key === ui.step ? 'on' : ''} ${sum.status}" data-act="step" data-key="${s.key}">
      <span class="tab-n">${i + 1}</span>${s.label}</button>`;
  }).join('');

  const confirmBanner = state.confirmed[drum.id] ? '' : `
    <div class="banner">
      <p>Count the tension rods on one head. Gretsch puts 5 on its 10″ and 12″ toms, so yours may not have the usual 6.</p>
      <button class="small-btn" data-act="confirm">${n} is right</button>
    </div>`;

  const lugCtl = `
    <div class="lug-ctl">
      <button class="round" data-act="lugs" data-d="-1" aria-label="Fewer lugs">−</button>
      <span><strong>${n}</strong> lugs per head</span>
      <button class="round" data-act="lugs" data-d="1" aria-label="More lugs">+</button>
    </div>`;

  let actions = '';
  if (mic.state === 'on' || ui.taps.length) {
    if (isHead) {
      const taps = ui.taps.length ? `${ui.taps.length} tap${ui.taps.length > 1 ? 's' : ''}: ${ui.taps.map((h) => Math.round(h)).join(', ')} Hz` : 'Tap 1 to 3 times, then log it.';
      actions = `
        <p class="taps">${taps}</p>
        <button class="primary" data-act="log" ${ui.taps.length ? '' : 'disabled'}>Log lug ${ui.lug + 1}</button>
        <div class="row-btns">
          <button class="text-btn" data-act="skip">Skip this lug</button>
          <button class="text-btn" data-act="restart">Start this head over</button>
        </div>`;
    } else {
      actions = `
        <p class="taps">${ui.taps.length ? 'Last hit: ' + ui.taps.map((h) => h.toFixed(1)).join(', ') + ' Hz' : 'Hit the center once and let it ring.'}</p>
        <button class="primary" data-act="log" ${ui.taps.length ? '' : 'disabled'}>Log drum note</button>`;
    }
  }

  let results = '';
  if (isHead && r[ui.step].some((v) => v != null)) {
    const order = starOrder(n);
    const target = t[ui.step];
    const list = order.filter((i) => r[ui.step][i] != null).map((i) => {
      const v = verdict(r[ui.step][i], target);
      return `<li><button data-act="lug" data-i="${i}" class="${i === ui.lug ? 'sel' : ''}">
        <span class="res-lug">Lug ${i + 1}</span>
        <span class="res-hz">${fmtHz(r[ui.step][i])}</span>
        <span class="pill ${v.kind}">${v.text}</span></button></li>`;
    }).join('');
    const vals = r[ui.step].filter((v) => v != null);
    const spread = Math.max(...vals) - Math.min(...vals);
    results = `
      <section class="results">
        <h2>${headDone ? labelOf(ui.step) + ' logged' : 'Logged so far'}</h2>
        ${headDone ? `<p class="advice">${headAdviceLine(drum, ui.step)}</p>` : ''}
        ${vals.length > 1 ? `<p class="spread">Spread across the head: ${spread.toFixed(1)} Hz</p>` : ''}
        <ol class="res-list">${list}</ol>
        ${headDone && stepIdx < steps.length - 1 ? `<button class="secondary" data-act="step" data-key="${steps[stepIdx + 1].key}">Next: ${steps[stepIdx + 1].label}</button>` : ''}
      </section>`;
  }
  if (!isHead && r.note != null) {
    const v = verdict(r.note, t.note);
    const line = v.kind === 'good' ? 'Right on the note.'
      : v.kind === 'up' ? 'The drum note is low. Bring both heads up a little, keeping the same gap between them, then hit it again.'
      : 'The drum note is high. Bring both heads down a little, keeping the same gap between them, then hit it again.';
    results = `
      <section class="results">
        <h2>Drum note logged</h2>
        <p class="advice">${line}</p>
        <ol class="res-list"><li><span class="res-row"><span class="res-lug">Drum note</span><span class="res-hz">${fmtHz(r.note)}</span><span class="pill ${v.kind}">${v.text}</span></span></li></ol>
        <button class="secondary" data-act="back">Back to the kit</button>
      </section>`;
  }

  const relSelect = drum.type === 'tom' ? `
    <label class="rel">How the heads relate
      <select data-act="relation">
        ${Object.entries(RELATIONS).map(([k, v]) => `<option value="${k}" ${k === relation ? 'selected' : ''}>${v.label}${k === STYLES[state.style].relation ? ' (style default)' : ''}</option>`).join('')}
      </select>
    </label>` : '';

  const caption = drum.type === 'kick'
    ? 'Lug 1 is the one at the top. Numbers go clockwise as you face the head.'
    : 'Lug 1 is the one farthest from you. Numbers go clockwise.';

  return `
    <header class="drum-head">
      <button class="back" data-act="back" aria-label="Back to the kit">‹ Kit</button>
      <div class="drum-title">
        <h1>${drum.name} <span>${drum.size}″</span></h1>
        <p>Drum note <strong>${noteName(t.note)}</strong> (${fmtHz(t.note)}) for ${STYLES[state.style].name.toLowerCase()}</p>
      </div>
    </header>
    ${confirmBanner}
    <nav class="tabs">${tabs}</nav>
    <div class="level" aria-hidden="true"><i></i></div>
    ${mic.error ? `<p class="error">${esc(mic.error)}</p>` : ''}
    <div class="stage">
      ${drumSvg(drum, ui.step)}
      <div class="center">${liveReadout(drum)}</div>
    </div>
    <p class="caption">${isHead ? caption : 'Hit the center with both heads free to ring.'}</p>
    <p class="miss" ${ui.miss ? '' : 'hidden'}>No clear pitch on that one. Tap a little firmer, an inch in from the rim.</p>
    ${actions}
    ${results}
    <details class="howto" ${(ui.howto ?? (ui.step === 'bottom' && !r.bottom.some((v) => v != null))) ? 'open' : ''}>
      <summary>How to tune the ${step.label.toLowerCase()}</summary>
      <p>${howTo(drum, ui.step)}</p>
      ${isHead ? '<p>Turn in small steps, an eighth of a turn at most, then tap again. If a lug is high, loosen it a bit past the target and tighten back up to it. Heads hold their pitch better when you finish by tightening.</p>' : ''}
      <h3>${drum.type === 'kick' ? 'Front and back heads' : drum.type === 'snare' ? 'Top head and snare side' : 'Top and bottom heads'}</h3>
      <p>${headAdvice(drum, state.style, relation)}</p>
      <p class="targets-line">${labelOf('bottom')}: <strong>${fmtHz(t.bottom)}</strong> (${noteName(t.bottom)}) at each lug.<br>${labelOf('top')}: <strong>${fmtHz(t.top)}</strong> (${noteName(t.top)}) at each lug.<br>Whole drum: <strong>${fmtHz(t.note)}</strong> (${noteName(t.note)}) from a center hit.</p>
      ${relSelect}
      ${lugCtl}
    </details>
  `;
}

// ---------- Events ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || !el.dataset.act) return;
  const act = el.dataset.act;
  if (act !== 'clear') ui.clearArmed = false;
  switch (act) {
    case 'style': state.style = el.dataset.key; save(); render(); break;
    case 'open': openDrum(el.dataset.id); break;
    case 'back': ui.view = 'kit'; ui.taps = []; render(); window.scrollTo(0, 0); break;
    case 'step': setStep(el.dataset.key); window.scrollTo(0, 0); break;
    case 'mic': startMic(); break;
    case 'resume': resumeMic(); break;
    case 'lug': ui.lug = +el.dataset.i; ui.taps = []; render(); break;
    case 'log': logCurrent(); break;
    case 'skip': skipLug(); break;
    case 'restart': restartHead(); break;
    case 'lugs': setLugs(ui.drumId, state.lugs[ui.drumId] + +el.dataset.d); break;
    case 'confirm': state.confirmed[ui.drumId] = true; save(); render(); break;
    case 'clear':
      if (ui.clearArmed) { state.readings = {}; ui.clearArmed = false; save(); }
      else ui.clearArmed = true;
      render();
      break;
  }
});

document.addEventListener('toggle', (e) => {
  if (e.target.matches && e.target.matches('details.howto')) ui.howto = e.target.open;
}, true);

document.addEventListener('change', (e) => {
  if (e.target.matches('select[data-act="relation"]')) {
    state.relation[ui.drumId] = e.target.value;
    save();
    applyBand();
    render();
  }
});

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

render();

// For testing in a desktop browser.
window.__drumTuner = { state, ui, mic };
