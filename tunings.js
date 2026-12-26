// Kit, styles and target pitches.
// Tom, snare and kick numbers follow the tune-bot drum tuning guide:
// lug pitch = drum note x a multiplier that sets how the two heads relate.

export const KIT = [
  { id: 'snare', name: 'Snare', size: 14, type: 'snare', lugs: 8 },
  { id: 'floor', name: 'Floor tom', size: 14, type: 'tom', lugs: 6 },
  { id: 'mid', name: 'Mid tom', size: 12, type: 'tom', lugs: 5 },
  { id: 'small', name: 'Small tom', size: 10, type: 'tom', lugs: 5 },
  { id: 'mini', name: 'Mini tom', size: 8, type: 'tom', lugs: 5 },
  { id: 'kick', name: 'Kick', size: 22, type: 'kick', lugs: 8 },
];

// Head relationships for toms: [top lug multiplier, bottom lug multiplier]
export const RELATIONS = {
  equal: {
    label: 'Both heads the same',
    mult: [1.75, 1.75],
    text: 'Tune both heads to the same pitch. This gives the longest ring and the clearest note.',
  },
  high: {
    label: 'Bottom a little higher',
    mult: [1.5, 1.85],
    text: 'Tune the bottom head a little higher than the top, about three or four notes up. The pitch dips slightly after each hit, which sounds big but controlled.',
  },
  medium: {
    label: 'Bottom well above top',
    mult: [1.4, 2.0],
    text: 'Tune the bottom head well above the top, about six notes up. The ring is shorter and punchier, with a clear pitch drop.',
  },
  muchLower: {
    label: 'Bottom well below top',
    mult: [2.0, 1.4],
    text: 'Tune the bottom head well below the top, about six notes down. The ring is short and the note bends noticeably, which gives a deep, punchy thud. If the bottom head wrinkles or sounds papery, it\u2019s too loose, so bring it up a little.',
  },
  lower: {
    label: 'Bottom a little lower',
    mult: [1.85, 1.5],
    text: 'Tune the bottom head a little below the top, about three or four notes down. The ring is shorter and the note bends a bit, which gives a big, punchy thud. It\u2019s a common choice for metal.',
  },
};

// Snare: drum note -> [top lug, snare side lug] (snare side about a fifth up, capped near 400 Hz)
const SNARE = {
  'E3': [164.81, 229, 343],
  'F3': [174.61, 240, 359],
  'F#3': [185.0, 252, 378],
  'G3': [196.0, 266, 398],
  'G#3': [207.65, 299, 398],
  'A3': [220.0, 318, 400],
};

export const STYLES = {
  rock: {
    name: 'Rock',
    blurb: 'Low and fat. The toms step down in fourths and the snare sits low.',
    toms: { 8: 196.0, 10: 146.83, 12: 110.0, 14: 82.41 },
    relation: 'high',
    snare: 'F3',
    kick: { note: 38.89, frontRatio: 1.5 },
  },
  metal: {
    name: 'Metal',
    blurb: 'Deep, punchy toms with a short ring, a high cracking snare, and a deep kick.',
    toms: { 8: 174.61, 10: 130.81, 12: 98.0, 14: 73.42 },
    relation: 'muchLower',
    snare: 'A3',
    kick: { note: 38.89, frontRatio: 1.5 },
  },
  allround: {
    name: 'All-around',
    blurb: 'The toms spell a G major chord with both heads matched, so every drum sings.',
    toms: { 8: 196.0, 10: 146.83, 12: 123.47, 14: 98.0 },
    relation: 'equal',
    snare: 'G3',
    kick: { note: 41.2, frontRatio: 1.5 },
  },
  funk: {
    name: 'Funk / pop',
    blurb: 'Higher and tighter. Short, punchy toms and a crisp snare.',
    toms: { 8: 220.0, 10: 164.81, 12: 138.59, 14: 110.0 },
    relation: 'medium',
    snare: 'G#3',
    kick: { note: 43.65, frontRatio: 1.5 },
  },
  jazz: {
    name: 'Jazz',
    blurb: 'High and open. Toms in a C major chord that ring out, and a bright snare.',
    toms: { 8: 261.63, 10: 196.0, 12: 164.81, 14: 130.81 },
    relation: 'equal',
    snare: 'A3',
    kick: { note: 55.0, frontRatio: 1.12 },
  },
};

// The steps for each drum, bottom head first.
export function stepsFor(drum) {
  if (drum.type === 'kick') return [
    { key: 'bottom', label: 'Front head' },
    { key: 'top', label: 'Back head' },
    { key: 'note', label: 'Drum note' },
  ];
  if (drum.type === 'snare') return [
    { key: 'bottom', label: 'Snare side' },
    { key: 'top', label: 'Top head' },
    { key: 'note', label: 'Drum note' },
  ];
  return [
    { key: 'bottom', label: 'Bottom head' },
    { key: 'top', label: 'Top head' },
    { key: 'note', label: 'Drum note' },
  ];
}

// Targets in Hz: note = the drum's own note (hit in the center),
// top / bottom = lug pitch for each head (tap near the lug, other head muted).
export function targetsFor(drum, styleKey, relationOverride) {
  const style = STYLES[styleKey];
  if (drum.type === 'snare') {
    const [note, top, bottom] = SNARE[style.snare];
    return { note, top, bottom, relation: 'snare' };
  }
  if (drum.type === 'kick') {
    const note = style.kick.note;
    const top = note * 1.5;
    return { note, top, bottom: top * style.kick.frontRatio, relation: 'kick' };
  }
  const note = style.toms[drum.size];
  const relation = relationOverride || style.relation;
  const [mt, mb] = RELATIONS[relation].mult;
  return { note, top: note * mt, bottom: note * mb, relation };
}

export function headAdvice(drum, styleKey, relation) {
  if (drum.type === 'snare') {
    return 'The snare side sits about a fifth above the top head, which keeps the wires crisp. Keep it at or under about 400 Hz so the snares don’t choke.';
  }
  if (drum.type === 'kick') {
    if (styleKey === 'metal') {
      return 'Keep the back head low for a deep thud. If your pedals feel mushy on fast double bass, tighten it a little for more rebound. Set the front head about a fifth higher. Leave your foam in when you play, since it cuts the boom and brings out the beater click. Pop it out only for the drum note check.';
    }
    return STYLES[styleKey].kick.frontRatio > 1.3
      ? 'Keep the back head fairly loose for punch and good pedal feel. Set the front head about a fifth higher. Your port hole lets air out, so the front head adds less boom and doesn’t need to be tight.'
      : 'Keep the back head loose to medium and set the front head just a little higher for a round, open tone. With the port hole, don’t crank the front head.';
  }
  return RELATIONS[relation].text;
}

export function howTo(drum, stepKey) {
  const t = drum.type;
  if (stepKey === 'note') {
    if (t === 'kick') return 'Set the kick back up and give it one normal stroke with the pedal. Phone mics hear very low notes poorly, so if this won’t read, trust your lug readings.';
    if (t === 'snare') return 'Put the snare on its stand, turn the snares back on, and hit the center once.';
    return 'Put the drum back on its mount or legs so both heads ring. Hit the center once and let it ring.';
  }
  if (t === 'kick') {
    return stepKey === 'bottom'
      ? 'Mute the back head by pressing a pillow or blanket against it. Tap the front head a couple of inches in from the hoop, right in front of the lit lug.'
      : 'Now mute the front head the same way and tap the back head a couple of inches in from the hoop, in front of the lit lug.';
  }
  if (t === 'snare') {
    return stepKey === 'bottom'
      ? 'Flip the throw-off lever so the snares are off, then set the drum top-down on a towel or rug. Tap lightly an inch in from the rim, in front of the lit lug. This head is thin, so go easy.'
      : 'Flip the drum so the snare side rests on the towel, snares still off. Tap an inch in from the rim in front of the lit lug.';
  }
  return stepKey === 'bottom'
    ? 'Set the drum upside down on a towel or rug so the top head can’t ring. Tap an inch in from the rim, right in front of the lit lug.'
    : 'Flip the drum so the bottom head rests on the towel. Tap an inch in from the rim, right in front of the lit lug.';
}

// Star (criss-cross) order. Lugs are numbered 0..n-1 clockwise from the one nearest you.
export function starOrder(n) {
  if (n % 2 === 1) {
    const step = Math.floor(n / 2);
    return Array.from({ length: n }, (_, i) => (i * step) % n);
  }
  const half = n / 2;
  // Spread the starting lug of each opposite pair around the half circle.
  const starts = [];
  const used = new Set();
  const stride = half % 2 === 0 ? half / 2 : Math.ceil(half / 2);
  for (let i = 0, s = 0; starts.length < half; i++) {
    let v = s % half;
    while (used.has(v)) v = (v + 1) % half;
    used.add(v);
    starts.push(v);
    s = v + stride;
  }
  const order = [];
  for (const s of starts) order.push(s, s + half);
  return order;
}
