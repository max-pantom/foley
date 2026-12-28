// Keys, scales, scale degrees and roman-numeral chords. Pure maths, browser safe.
const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const pc = (n) => ((n % 12) + 12) % 12;

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10],
  ionian: [0, 2, 4, 5, 7, 9, 11], dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], locrian: [0, 1, 3, 5, 6, 8, 10],
  'harmonic minor': [0, 2, 3, 5, 7, 8, 11], 'melodic minor': [0, 2, 3, 5, 7, 9, 11], 'harmonic major': [0, 2, 4, 5, 7, 8, 11],
  'major pentatonic': [0, 2, 4, 7, 9], 'minor pentatonic': [0, 3, 5, 7, 10], pentatonic: [0, 2, 4, 7, 9],
  blues: [0, 3, 5, 6, 7, 10], 'major blues': [0, 2, 3, 4, 7, 9],
  'phrygian dominant': [0, 1, 4, 5, 7, 8, 10], 'lydian dominant': [0, 2, 4, 6, 7, 9, 10], altered: [0, 1, 3, 4, 6, 8, 10],
  'hungarian minor': [0, 2, 3, 6, 7, 8, 11], 'double harmonic': [0, 1, 4, 5, 7, 8, 11],
  'whole tone': [0, 2, 4, 6, 8, 10], diminished: [0, 2, 3, 5, 6, 8, 9, 11], chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  hirajoshi: [0, 2, 3, 7, 8], 'in': [0, 1, 5, 7, 8],
};

/** 'G dorian', 'A minor', 'F# blues', 'Bbm', 'C' -> { name, tonic (0 = C), scale, steps } */
export function keyOf(text) {
  const q = typeof text === 'string' && /^\s*([A-G])([#b]?)(m(?![a-z]))?\s*(.*?)\s*$/.exec(text);
  const scale = q && (q[4] ? q[4].toLowerCase() : q[3] ? 'minor' : 'major');
  if (!q || !Object.hasOwn(SCALES, scale) || (q[3] && q[4])) throw new Error(`"${text}" is not a key. Write a note and a scale, like 'C major', 'G dorian' or 'F# blues'. Scales: ${Object.keys(SCALES).join(', ')}`);
  const tonic = pc(LETTER[q[1]] + (q[2] === '#' ? 1 : q[2] === 'b' ? -1 : 0));
  return { name: `${q[1]}${q[2]} ${scale}`, tonic, scale, steps: SCALES[scale] };
}
const asKey = (k) => (typeof k === 'string' ? keyOf(k) : k);

/** The midi note of scale degree n (1 = the key's own note) in a given octave. accidental: -1 flat, 1 sharp. Degrees run on past the octave, and below 1. */
export function degree(key, n, { octave = 4, accidental = 0 } = {}) {
  const k = asKey(key), len = k.steps.length, i = n - 1;
  return 12 * (octave + 1) + k.tonic + k.steps[((i % len) + len) % len] + 12 * Math.floor(i / len) + accidental;
}

/** The note names of a scale: scaleNotes('A harmonic minor') -> ['A', 'B', 'C', ...] */
export const scaleNotes = (key) => { const k = asKey(key); return k.steps.map((s) => NAMES[pc(k.tonic + s)]); };

export const ROMAN = /^([b#]?)(VII|VI|V|IV|III|II|I|vii|vi|v|iv|iii|ii|i)(°|ø|o|\+)?(maj13|maj9|maj7|13|11|9|7|6|sus2|sus4|add9)?$/;
const COUNT = { i: 0, ii: 1, iii: 2, iv: 3, v: 4, vi: 5, vii: 6 };

/** One roman numeral as a chord name in a key: roman('ii7', 'C major') -> 'Dm7', roman('V7', 'A minor') -> 'E7'. Capitals are major, small letters minor. */
export function roman(numeral, key) {
  const q = ROMAN.exec(numeral);
  if (!q) throw new Error(`"${numeral}" is not a roman numeral chord. Write them like I ii iii IV V vi vii°, with 7, maj7, 9, sus4 or a leading b or # (bVII)`);
  const k = asKey(key), [, acc, num, mark, ext = ''] = q, minor = num === num.toLowerCase(), at = COUNT[num.toLowerCase()];
  const seven = k.steps.length === 7 ? k.steps : SCALES[k.steps.includes(3) && !k.steps.includes(4) ? 'minor' : 'major'];
  const root = NAMES[pc(k.tonic + seven[at] + (acc === 'b' ? -1 : acc === '#' ? 1 : 0))];
  let type;
  if (mark === '°' || mark === 'o') type = ext === '7' ? 'dim7' : 'dim';
  else if (mark === 'ø') type = 'm7b5';
  else if (mark === '+') type = ext ? '7#5' : 'aug';
  else if (minor) type = { '': 'm', 7: 'm7', 9: 'm9', 11: 'm11', 13: 'm13', 6: 'm6', maj7: 'mmaj7', add9: 'madd9' }[ext];
  else type = { 11: '9sus4' }[ext] ?? ext;
  if (type === undefined) throw new Error(`"${numeral}": a minor chord can end in 6, 7, 9, 11, 13, maj7 or add9`);
  return root + type;
}
/** progression('ii V I', 'C major') -> ['Dm', 'G', 'C'] */
export const progression = (text, key) => String(text).trim().split(/[\s-]+/).map((x) => roman(x, key));
