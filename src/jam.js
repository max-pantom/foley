// jam(options, code): music as live code. Text patterns (pattern.js) say when, chain methods say how, one cycle is one bar.
// Nothing is rendered until somebody asks for audio. renderBars() is linear and depends only on absolute bar time, so windows laid
// end to end (tails added) equal the full render. Timing feel, tempo, arc and seams are worked out in perform.js. Browser safe.
import { SR, Sound, bounce, reverb, rng, hash, db, clamp, checkOptions, pick } from './dsp.js';
import { INSTRUMENTS, LEVEL, SEND } from './instruments.js';
import { chord as readChord, voicing, loudness, note as readNote, CHORD } from './music.js';
import { finish } from './core.js';
import { keyOf, degree, roman, ROMAN, NAMES } from './theory.js';
import * as synthMod from './synths.js';
import { SAMPLED, SAMPLE_LEVEL, SAMPLE_SEND, sample } from './samples.js';
import { SPACES, spaceOf, impulse, convolve } from './space.js';
import { master as processMaster } from './master.js';
import { tempoMap, driftAt, readArc, tensionGain, tensionForce, brightScale, brightCut, playsAt, seamGain } from './perform.js';
import { makePatch } from './patch.js';
import { PATCHES, patchInfo } from './patches.js';
import { Fr, parse, cycleOf, fastCycle, held, atoms, period, euclid, chance, patternError, Signal, curve } from './pattern.js';

const { SYNTHS, SYNTH_LEVEL, synthInfo } = synthMod;

// ---------- the players: recordings, synths and built-in instruments share one namespace ----------
const BUILT = { // group and a few words for the built-in instruments
  felt: ['keys', 'soft upright piano'], epiano: ['keys', 'electric piano with tines'], keys: ['keys', 'electric piano with tines'], upright: ['bass', 'upright bass'], bass: ['bass', 'fingered electric bass'], synthbass: ['bass', 'two saws over a sine'], logdrum: ['bass', 'hollow bending bass'],
  guitar: ['strings', 'nylon guitar'], mallet: ['mallets', 'marimba'], vibes: ['mallets', 'vibraphone'], brass: ['winds', 'soft horns'], strings: ['strings', 'small string section'], pad: ['pads', 'warm wide pad'], lead: ['leads', 'flute-like lead'],
  kick: ['drums', 'kick drum'], snare: ['drums', 'snare'], rim: ['drums', 'rim click'], hat: ['drums', 'closed hat'], hatOpen: ['drums', 'open hat'], ride: ['drums', 'ride cymbal'], crash: ['drums', 'crash cymbal'], tom: ['drums', 'tom'], tomLow: ['drums', 'low tom'], conga: ['drums', 'conga'], brush: ['drums', 'brush tap'], sweep: ['drums', 'brush circle'], clap: ['drums', 'hand claps'], shaker: ['drums', 'shaker'],
};
/** Every instrument jam() can play: { name: { group, about, drum, from } } */
export function instruments() {
  const out = {};
  for (const [name, f] of Object.entries(INSTRUMENTS)) out[name] = { group: BUILT[name]?.[0] ?? (f.drum ? 'drums' : 'other'), about: BUILT[name]?.[1] ?? name, drum: !!f.drum, from: 'built' };
  for (const [name, f] of Object.entries(SYNTHS)) out[name] = { group: synthInfo[name]?.group ?? 'synth', about: synthInfo[name]?.about ?? name, drum: !!(f.drum || synthInfo[name]?.group === 'drums'), from: 'synth' };
  for (const [name, x] of Object.entries(SAMPLED)) out[name] = { group: x.group, about: x.about, drum: !!x.drum, from: 'sample' };
  for (const name of Object.keys(PATCHES)) out[name] ??= { ...patchInfo(name), drum: patchInfo(name).group === 'drums', from: 'patch' };
  return out;
}
const HELD = ['strings', 'pad', 'brass', 'tapechoir', 'tapestrings']; // built-ins and synths that hold a note like a section does
function player(name) {
  const found = playerOf(name);
  if (found && !found.f.patch) found.sustained = !found.drum && (Object.hasOwn(SAMPLED, name) ? SAMPLED[name].kind === 'sustain' || found.kind === 'sustain' : HELD.includes(name) || ['pad', 'pads'].includes(synthInfo[name]?.group));
  return found;
}
// The same spec gives the same instrument, so its notes stay made across live edits. A changed spec is another instrument.
const MADE = new Map();
function patchPlayer(spec, group = 'other') {
  const key = JSON.stringify(spec);
  let f = MADE.get(key);
  if (!f) { f = makePatch(spec); if (MADE.size > 256) MADE.delete(MADE.keys().next().value); MADE.set(key, f); }
  const drum = group === 'drums';
  return { f, drum, bass: group === 'bass', level: f.level, send: group === 'bass' || drum ? 0.3 : 1, sustained: !drum && f.holds && ['pad', 'pads'].includes(group) };
}
function playerOf(name) {
  if (String(name).startsWith('patch:')) { const n = name.slice(6); return Object.hasOwn(PATCHES, n) ? patchPlayer(PATCHES[n], patchInfo(n).group) : null; } // the patch, where an instrument has the same name
  if (Object.hasOwn(SAMPLED, name)) {
    const f = sample(name);
    return { f, kind: f.holds ? 'sustain' : undefined, drum: !!SAMPLED[name].drum, bass: SAMPLED[name].group === 'bass' || SAMPLED[name].kind === 'bass', level: SAMPLE_LEVEL[name] ?? (SAMPLED[name].drum ? -18 : -20), send: SAMPLE_SEND[name] ?? 1, takes: true };
  }
  if (Object.hasOwn(SYNTHS, name)) { const f = SYNTHS[name], group = synthInfo[name]?.group; return { f, drum: !!(f.drum || group === 'drums'), bass: group === 'bass', level: SYNTH_LEVEL[name] ?? -20, send: SEND[name] ?? (group === 'bass' || group === 'drums' ? 0.3 : 1) }; }
  if (Object.hasOwn(INSTRUMENTS, name)) return { f: INSTRUMENTS[name], drum: !!INSTRUMENTS[name].drum, bass: BUILT[name]?.[0] === 'bass', level: LEVEL[name] ?? -20, send: SEND[name] ?? 1, built: true };
  if (Object.hasOwn(PATCHES, name)) return patchPlayer(PATCHES[name], patchInfo(name).group);
  return null;
}
const distance = (a, b) => { let row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length]; };
const meant = (word, list) => { const best = list.map((x) => [distance(word.toLowerCase(), x.toLowerCase()), x]).sort((a, b) => a[0] - b[0])[0]; return best && best[0] <= 2 ? `. Did you mean "${best[1]}"?` : ''; };

// ---------- where in the agent's file a pattern is written ----------
const readFile = globalThis.process?.getBuiltinModule?.('node:fs')?.readFileSync;
let readSource = null;
/** For a studio or bundler: f(url) -> the text of that file as the agent wrote it, or null. */
export const setSourceReader = (f) => { readSource = f; };
function sourceOf(url) {
  try {
    const given = readSource?.(url); if (typeof given === 'string') return given;
    if (url.startsWith('file:')) return readFile ? readFile(new URL(url), 'utf8') : null;
    if (globalThis.XMLHttpRequest && globalThis.WorkerGlobalScope) { const x = new globalThis.XMLHttpRequest(); x.open('GET', url, false); x.send(); return x.status === 200 ? x.responseText : null; }
  } catch { /* no source, no highlighting */ }
  return null;
}
const SELF = import.meta.url;
function whereCalled(stack) {
  for (const line of String(stack).split('\n')) {
    const m = /((?:file|https?|blob|data):.*?):(\d+):(\d+)\)?\s*$/.exec(line); if (!m || m[1] === SELF) continue;
    return { url: m[1], line: +m[2], column: +m[3] };
  }
  return null;
}
function findPattern(at, pattern, cache) {
  if (!at) return null;
  if (!cache.has(at.url)) cache.set(at.url, sourceOf(at.url));
  const text = cache.get(at.url); if (!text) return null;
  let line = 0; for (let n = 1; n < at.line; n++) { line = text.indexOf('\n', line) + 1; if (!line) return null; }
  for (const from of [line + at.column - 1, line]) {
    let best = -1;
    for (const q of ["'", '"', '`']) { const i = text.indexOf(q + pattern + q, from); if (i >= 0 && (best < 0 || i < best)) best = i; }
    if (best >= 0) return best + 1;
  }
  return null;
}

// ---------- reading the words of a pattern for one part ----------
const HIT = { X: 1, x: 0.75, o: 0.42, g: 0.2 };
const NOTE_WORD = /^([A-G])([#b]?)(-1|[0-68])?$/; // C7, C9 and C13 are chords; C, C4 and C5 are notes
// A1^ is an accent, A1_ slides into the next note. Only after a note with its octave, or a degree, so chords like C^ keep their meaning.
const MARKED = /^([A-G][#b]?(?:-1|[0-68])|[b#]?(?:1[0-5]|[1-9]))([\^_]+)$/;
const isChord = (w) => { const q = /^[A-G][#b]?(.*?)(\/[A-G][#b]?)?$/.exec(w); return !!q && (Object.hasOwn(CHORD, q[1]) || Object.hasOwn(CHORD, `${q[1]}${q[2] ?? ''}`)); };
function instrumentSpec(value) {
  const match = /^(.*):(\d+)$/.exec(value);
  return match ? { name: match[1], take: Number(match[2]) } : { name: value };
}

function meaning(word, { drum, kit, chordal, names }) {
  if (drum) {
    if (Object.hasOwn(HIT, word) && !kit) return { kind: 'hit', vel: HIT[word] };
    if (/^[1-9]$/.test(word) && !kit) return { kind: 'hit', vel: +word / 10 };
    const { name, take } = instrumentSpec(word);
    const p = player(name) || names(name);
    if (p) return { kind: 'hit', vel: 0.75, inst: name, take };
    return kit ? `"${word}" is not a drum or sound I know. In j.play('drums', ...) write names: ${Object.entries(instruments()).filter(([, x]) => x.drum).map(([n]) => n).join(' ')}` : `"${word}" is not a hit. A drum pattern takes x (normal), X (loud), o (quiet), g (ghost), 1 to 9 (force), ~ (rest), or a drum name`;
  }
  const marked = MARKED.exec(word);
  if (marked) { const m = meaning(marked[1], { drum, kit, chordal, names }); return typeof m === 'string' ? m : { ...m, accent: marked[2].includes('^'), slide: marked[2].includes('_') }; }
  const n = NOTE_WORD.exec(word);
  if (n && !(chordal && n[3] === undefined)) return { kind: 'note', midi: readNote(`${n[1]}${n[2]}${n[3] ?? 4}`) };
  const d = /^([b#]?)(\d{1,2})$/.exec(word);
  if (d && +d[2] >= 1 && +d[2] <= 15) return { kind: 'degree', n: +d[2], accidental: d[1] === 'b' ? -1 : d[1] === '#' ? 1 : 0 };
  if (/^[A-G]/.test(word) && isChord(word)) return { kind: 'chord', name: word };
  if (ROMAN.test(word)) { try { roman(word, 'C major'); } catch (e) { return e.message; } return { kind: 'roman', name: word }; }
  if (Object.hasOwn(HIT, word)) return `"${word}" is a drum hit, and this is not a drum. Write notes (C4 Bb3), chords (Gm9), degrees (1 b3 5) or roman numerals (ii V I); give the rhythm with .hits('x ~ x')`;
  return `"${word}" is not a note, chord or degree. Write notes like C4 or Bb3, chords like Gm9 or C/E (endings: ${Object.keys(CHORD).filter(Boolean).join(' ')}), degrees 1 to 15 with b or #, or roman numerals like ii V I`;
}

// ---------- numbers that may move ----------
const KNOBS = { // name: [low, high]
  force: [0, 1], gain: [-60, 24], pan: [-1, 1], width: [0, 3], attack: [0, 4], decay: [0.005, 30], sustain: [0, 1], release: [0, 10], length: [0, 2],
  lowpass: [20, 20000], highpass: [20, 20000], bandpass: [20, 20000], q: [0.1, 30], drive: [0, 20], crush: [1, 16], fm: [0, 20], detune: [0, 100], vibrato: [0, 1], tremolo: [0, 1], glide: [0, 2], wah: [0, 1], phaser: [0, 1], chorus: [0, 1], stutter: [1, 32], room: [0, 2], rate: [0.01, 40], behind: [-100, 200], roll: [-500, 500], legato: [0, 1], swell: [0, 1],
};
function value(where, v, [lo, hi] = [-1e6, 1e6], seed = 0, clock) { // a number, a signal or pattern text -> t => number
  const check = (x) => { if (!(x >= lo && x <= hi)) throw new Error(`${where} goes from ${lo} to ${hi}, got ${x}`); return x; };
  if (typeof v === 'number') { check(v); return () => v; }
  if (v instanceof Signal) {
    if (v.ranged) { check(v.o.lo); check(v.o.hi); return (t) => v.at(t, seed, clock); }
    if (v.real) { // points, arithmetic, signal(): the numbers are meant as they are
      const near = (x) => (x < lo && x > lo - 1e-6 ? lo : x > hi && x < hi + 1e-6 ? hi : x), b = v.bounds;
      if (b) b.forEach((x) => check(near(x)));
      return (t) => { const x = near(v.at(t, seed, clock)); if (!(x >= lo && x <= hi)) throw new Error(`${where} goes from ${lo} to ${hi}, got ${x} at bar ${+t.toFixed(3)}`); return x; };
    }
    if (lo === -1 && hi === 1) return (t) => 2 * v.at(t, seed, clock) - 1; // a bare wave sweeps the whole of pan
    if (lo === 0 && hi <= 3) return (t) => v.at(t, seed, clock);
    throw new Error(`${where}: give the signal a range, like sine.range(${lo > 0 ? lo : 1}, ${Math.min(hi, 2000)})`);
  }
  if (typeof v === 'string') {
    const tree = parse(v), seen = new Map();
    for (const a of atoms(tree)) { const x = Number(a.value); if (!(x >= lo && x <= hi)) throw patternError(v, a.s, `${where} takes numbers from ${lo} to ${hi}, got "${a.value}"`); }
    const get = held((c) => cycleOf(tree, c, seed));
    const steps = (c) => { let s = seen.get(c); if (!s) seen.set(c, (s = get(c).sort((a, b) => a.b.cmp(b.b)).map((h) => [h.b.value, +h.w.value]))); return s; };
    return (t) => { for (let c = Math.floor(t + 1e-9), back = 0; back < 16; back++, c--) { const x = steps(c).findLast((y) => y[0] <= t + 1e-9); if (x) return x[1]; } return +atoms(tree)[0].value; };
  }
  throw new Error(`${where} takes a number, a signal like sine.range(a, b), or pattern text like '<1 2>', got ${v === null ? 'null' : typeof v}`);
}

// ---------- voices: each different note is made once ----------
const VOICES = new WeakMap(); let cached = 0, caches = [];
// Notes whose controls move are only good at one place in the song, so they live in their own small store, oldest out first.
const PASSING = new Map(); let passing = 0;
const PASSING_MOST = 8e6; // samples: about 64 MB
function voiceOf(name, p, note, vel, secs, take, more) {
  let mine = VOICES.get(p.f); if (!mine) { VOICES.set(p.f, (mine = new Map())); caches.push(mine); }
  const force = Math.max(1, Math.round(vel * 12)) / 12, size = p.f.long ? secs : p.built && p.drum && name !== 'sweep' ? 0.1 : 1.1 ** Math.round(Math.log(Math.max(0.04, secs)) / Math.log(1.1));
  const plain = `${name} ${note} ${force.toFixed(3)} ${p.f.long ? size : size.toFixed(4)} ${take} ${p.level}`, moving = !!more?.moving, key = more ? `${plain}${more.key}` : plain;
  const whose = moving ? `${p.f.id ?? (p.f.id = ++patches)} ${key}` : key;
  let v = (moving ? PASSING : mine).get(whose); if (v) { if (moving) { PASSING.delete(whose); PASSING.set(whose, v); } return v; }
  // moving controls keep the loudness of the note as the patch is written, so turning something down is heard as quieter
  const written = moving ? voiceOf(name, p, note, vel, secs, take, more.still) : null;
  const s = new Sound(rng(hash(plain))), hzOf = 440 * 2 ** ((note - 69) / 12);
  p.f(s, { hz: hzOf, note, secs: size, vel: force, slide: 0, vib: undefined, swell: undefined, ...(p.takes ? { take } : {}), ...more?.n });
  if (!s.layers.length) throw new Error(`Instrument "${name}" made no sound for note ${note}`);
  if (s.layers.some((l) => l.t0 < 0)) throw new Error(`Instrument "${name}" has a layer that starts before 0`);
  const y = bounce(s.layers), loud = loudness(y), gain = written?.heard ? written.gain : db(p.level) / Math.sqrt(loud);
  let n = y.L.length; while (n > 64 && Math.abs(y.L[n - 1]) * gain < 2e-5 && Math.abs(y.R[n - 1]) * gain < 2e-5) n--;
  const L = y.L.slice(0, n), R = y.R.slice(0, n), f = Math.min(96, n);
  for (let i = 0; i < n; i++) { L[i] *= gain; R[i] *= gain; }
  for (let i = 0; i < f; i++) { L[n - 1 - i] *= i / f; R[n - 1 - i] *= i / f; }
  v = { L, R, gain, heard: loud > 1e-9 };
  if (moving) {
    for (passing += n; passing > PASSING_MOST && PASSING.size; ) { const [old, x] = PASSING.entries().next().value; PASSING.delete(old); passing -= x.L.length; }
    PASSING.set(whose, v);
  } else {
    if ((cached += n) > 3e7) { for (const c of caches) c.clear(); cached = n; }
    mine.set(key, v);
  }
  return v;
}
let patches = 0;

// ---------- what is done to one voice. Every step is per note, so notes still add up ----------
function resample({ L, R }, n, at) { // at(i) -> the place in the voice to read for output sample i
  const l = new Float32Array(n), r = new Float32Array(n), m = L.length - 1;
  for (let i = 0; i < n; i++) { const p = at(i); if (p < 0 || p >= m) continue; const j = p | 0, f = p - j; l[i] = L[j] + (L[j + 1] - L[j]) * f; r[i] = R[j] + (R[j + 1] - R[j]) * f; }
  return { L: l, R: r };
}
function filter({ L, R }, type, freq, q) { // freq(i) is asked every 32 samples, so a sweep moves inside a held note
  const k = 1 / q;
  for (const y of [L, R]) {
    let a = 0, b = 0, g = 0, h = 0;
    for (let i = 0; i < y.length; i++) {
      if (!(i & 31)) { g = Math.tan((Math.PI * clamp(freq(i), 15, 21000)) / SR); h = 1 / (1 + g * (g + k)); }
      const v = (y[i] - b - (g + k) * a) * h, bp = g * v + a, lp = g * bp + b;
      a = 2 * bp - a; b = 2 * lp - b;
      y[i] = type === 0 ? lp : type === 1 ? v : bp * k;
    }
  }
}
const copy = ({ L, R }, extra = 0) => { const l = new Float32Array(L.length + extra), r = new Float32Array(R.length + extra); l.set(L); r.set(R); return { L: l, R: r }; };
const TAU = 2 * Math.PI;
function shape(voice, ev, when) { // when(i) -> the bar (counted like the part's own signals) at output sample i
  const p = ev.p, onset = when(0), has = (k) => p[k] !== undefined, at = (k, t = onset) => p[k].v(t), rate = (k, d) => (p[k].rate ? p[k].rate(onset) : d);
  let y = voice, own = false;
  const mine = (extra = 0) => { if (!own || extra) { y = copy(y, extra); own = true; } return y; };
  const vib = has('vibrato') ? at('vibrato') : 0, fm = has('fm') ? at('fm') : 0, det = has('detune') ? at('detune') : 0, glide = ev.from === null || ev.native ? 0 : has('glide') ? at('glide') : ev.slid ? 0.06 : 0;
  if (vib || fm || glide) {
    const vr = vib ? rate('vibrato', 5.3) : 0, hzNote = 440 * 2 ** ((ev.note - 69) / 12), gap = glide ? ev.from - ev.note : 0;
    let pos = 0, last = 0;
    const read = new Float64Array(y.L.length);
    for (let i = 0; i < read.length; i++) {
      const t = i / SR; let step = 1;
      if (vib) step *= 2 ** ((vib * 0.6 * Math.sin(TAU * vr * t) * Math.min(1, t / 0.25)) / 12);
      if (glide && t < glide) step *= 2 ** ((gap * (1 - t / glide) ** 2) / 12);
      pos += last; last = step;
      read[i] = fm ? pos + ((fm / (TAU * hzNote)) * SR) * Math.sin(TAU * hzNote * t) : pos;
    }
    y = resample(y, read.length, (i) => read[i]); own = true;
  }
  if (det) {
    const up = 2 ** (det / 2400), a = resample(y, y.L.length, (i) => i * up), b = resample(y, y.L.length, (i) => i / up);
    for (let i = 0; i < a.L.length; i++) { a.L[i] = 0.62 * a.L[i] + 0.45 * b.L[i]; a.R[i] = 0.45 * a.R[i] + 0.62 * b.R[i]; }
    y = a; own = true;
  }
  if (ev.slice) { const [k, n] = ev.slice, size = Math.floor(y.L.length / n), from = k * size; y = { L: y.L.slice(from, from + size), R: y.R.slice(from, from + size) }; own = true; fadeEnds(y); }
  if (has('stutter')) {
    const n = Math.round(at('stutter'));
    if (n > 1) { const size = Math.max(96, Math.floor((ev.secs * SR) / n)), one = { L: y.L.slice(0, size), R: y.R.slice(0, size) }; fadeEnds(one); const l = new Float32Array(size * n), r = new Float32Array(size * n); for (let k = 0; k < n; k++) { l.set(one.L.subarray(0, Math.min(size, one.L.length)), k * size); r.set(one.R.subarray(0, Math.min(size, one.R.length)), k * size); } y = { L: l, R: r }; own = true; }
  }
  if (has('attack') || has('decay') || has('sustain') || has('release')) {
    mine();
    const a = has('attack') ? at('attack') * SR : 0, s = has('sustain') ? at('sustain') : has('decay') ? 0 : 1, d = (has('decay') ? at('decay') : 0.2) * SR, off = ev.secs * SR, rel = has('release') ? Math.max(48, at('release') * SR) : 0;
    for (const c of [y.L, y.R]) for (let i = 0; i < c.length; i++) {
      if (s === 1 && i >= a && !(rel && i > off)) { if (!rel || i >= off) break; i = Math.max(i, Math.floor(off)); continue; } // nothing to do until the note is let go
      let g = i < a ? i / a : s === 1 ? 1 : s + (1 - s) * Math.exp((-3 * (i - a)) / d);
      if (rel && i > off) g *= Math.max(0, 1 - (i - off) / rel) ** 2;
      c[i] *= g;
    }
  }
  if (has('drive') && at('drive') > 0) { mine(); const g = 1 + 4 * at('drive'), back = g ** -0.6; for (const c of [y.L, y.R]) for (let i = 0; i < c.length; i++) c[i] = Math.tanh(c[i] * g) * back; }
  if (has('crush')) { mine(); const step = 2 ** (1 - at('crush')) / 2; for (const c of [y.L, y.R]) for (let i = 0; i < c.length; i++) c[i] = Math.round(c[i] / step) * step; }
  const q = has('q') ? p.q.v : () => 0.75, bright = brightScale(ev.bright);
  for (const [k, type] of [['highpass', 1], ['lowpass', 0], ['bandpass', 2]]) if (has(k)) { mine(); const by = k === 'lowpass' ? bright : 1; filter(y, type, (i) => p[k].v(when(i)) * by, clamp(q(onset), 0.1, 30)); }
  const dark = has('lowpass') ? null : brightCut(ev.bright);
  if (dark !== null) { mine(); filter(y, 0, () => dark, 0.7); }
  if (ev.soft > 0) { mine(); const n = Math.min(y.L.length, Math.round(ev.soft * SR)); for (const c of [y.L, y.R]) for (let i = 0; i < n; i++) c[i] *= 0.5 - 0.5 * Math.cos((Math.PI * i) / n); }
  if (ev.swell > 0) { // a hairpin: grows to the middle of the note and eases off
    mine(); const depth = 0.85 * ev.swell, len = ev.secs * SR;
    for (let i = 0, { L, R } = y; i < L.length; i++) { const g = 1 - depth * (1 - Math.sin(Math.PI * Math.min(1, i / len))); L[i] *= g; R[i] *= g; }
  }
  if (has('wah') && at('wah') > 0) {
    mine(); const depth = at('wah'), speed = rate('wah', 2), wet = copy(y);
    filter(wet, 2, (i) => 350 * 8 ** (0.5 - 0.5 * Math.cos(TAU * speed * (when(i) - 0))), 4);
    for (const c of ['L', 'R']) for (let i = 0; i < y[c].length; i++) y[c][i] = y[c][i] * (1 - depth) + wet[c][i] * depth * 1.6;
  }
  if (has('phaser') && at('phaser') > 0) {
    mine(); const depth = at('phaser'), speed = rate('phaser', 0.5);
    for (const c of [y.L, y.R]) { const z = [0, 0, 0, 0]; let a = 0; for (let i = 0; i < c.length; i++) { if (!(i & 31)) { const g = Math.tan((Math.PI * 300 * 10 ** (0.5 - 0.5 * Math.cos(TAU * speed * when(i)))) / SR); a = (g - 1) / (g + 1); } let x = c[i]; for (let s = 0; s < 4; s++) { const out = a * x + z[s]; z[s] = x - a * out; x = out; } c[i] += (x - c[i]) * depth * 0.5; } }
  }
  if (has('chorus') && at('chorus') > 0) {
    const depth = at('chorus'), extra = Math.ceil(0.03 * SR), dry = copy(y, extra);
    const n = dry.L.length, one = resample(dry, n, (i) => i - SR * (0.014 + 0.004 * Math.sin((TAU * 0.8 * i) / SR))), two = resample(dry, n, (i) => i - SR * (0.021 + 0.005 * Math.sin((TAU * 1.1 * i) / SR + 2)));
    for (let i = 0; i < n; i++) { dry.L[i] += one.L[i] * 0.7 * depth; dry.R[i] += two.R[i] * 0.7 * depth; dry.L[i] *= 1 - 0.2 * depth; dry.R[i] *= 1 - 0.2 * depth; }
    y = dry; own = true;
  }
  if (has('tremolo') && at('tremolo') > 0) { mine(); const depth = at('tremolo'), speed = rate('tremolo', 5); for (const c of [y.L, y.R]) for (let i = 0; i < c.length; i++) c[i] *= 1 - depth * (0.5 - 0.5 * Math.cos((TAU * speed * i) / SR)); }
  if (has('width')) {
    const w = at('width'), extra = w > 1 ? 480 : 0; mine(extra);
    const { L, R } = y, mid = w > 1 ? new Float32Array(L.length) : null; if (mid) for (let i = 0; i < mid.length; i++) mid[i] = (L[i] + R[i]) / 2;
    for (let i = 0; i < L.length; i++) { const m = (L[i] + R[i]) / 2; let s = ((L[i] - R[i]) / 2) * w; if (mid && i >= 432) s += mid[i - 432] * (w - 1) * 0.35; L[i] = m + s; R[i] = m - s; }
  }
  return y;
}
function fadeEnds({ L, R }) { const n = L.length, f = Math.min(144, n >> 1); for (let i = 0; i < f; i++) { L[i] *= i / f; R[i] *= i / f; L[n - 1 - i] *= i / f; R[n - 1 - i] *= i / f; } }

class Grow { // a buffer that gets longer when something lands past its end
  constructor(n) { this.y = new Float32Array(n); this.used = 0; }
  room(n) { if (n > this.y.length) { const more = new Float32Array(Math.max(n, this.y.length * 1.5 | 0)); more.set(this.y); this.y = more; } if (n > this.used) this.used = n; return this.y; }
  out(n) { const out = new Float32Array(n); out.set(this.y.subarray(0, Math.min(n, this.y.length))); return out; }
}

// ---------- a part and everything that can be chained on it ----------
const friendly = (target, what) => new Proxy(target, { get(t, k) { if (typeof k !== 'string' || k in t || k === 'then' || k === 'toJSON') return t[k]; const list = [...Object.getOwnPropertyNames(Object.getPrototypeOf(t)).filter((x) => x !== 'constructor'), ...Object.keys(t)].filter((x) => !x.startsWith('_')); throw new Error(`No ${what} "${k}". Use: ${list.join(', ')}${meant(k, list)}`); } });
const COLORS = ['#ff6b6b', '#ffa94d', '#ffd43b', '#69db7c', '#38d9a9', '#4dabf7', '#748ffc', '#da77f2', '#f783ac', '#a9e34b'];

class Part {
  constructor(root, pat) { this._root = root; this._pat = pat; this._inner = false; }
  get _seed() { return this._root.seed; }
  _wrap(f) { const old = this._pat, memo = new Map(); this._pat = (c) => { let v = memo.get(c); if (!v) { if (memo.size > 512) memo.clear(); memo.set(c, (v = f(old, c))); } return v; }; return friendlyOf(this); }
  _map(f) { return this._wrap((old, c) => old(c).map(f)); }
  _sub(f, where) {
    if (typeof f !== 'function') throw new Error(`${where} needs a function of the part, like (p) => p.fast(2)`);
    const sub = new Part(this._root, this._pat); sub._inner = true; const made = f(friendlyOf(sub));
    if (!made?._pat) throw new Error(`${where}: the function should return the part, like (p) => p.fast(2)`);
    return made._pat;
  }
  _number(where, v, limits) { const time = this._root.time, f = value(where, v, limits, this._seed, (t) => time.of(t)); return (t) => f(t); }
  _knob(name, v, more) { const f = this._number(`.${name}()`, v, KNOBS[name]); return this._map((h) => ({ ...h, p: { ...h.p, [name]: { v: f, ...more } } })); }
  _op() { return ++this._root.ops; }

  voice(name) {
    const { name: inst, take } = instrumentSpec(name);
    const player = this._root.find(inst);
    if (!player) throw new Error(`No instrument "${inst}"`);
    Object.assign(this._root, { inst, player, take, drum: !!player.drum });
    return friendlyOf(this);
  }
  sound(name) { return this.voice(name); }
  synth(spec) {
    if (typeof spec === 'string') return this.voice(spec);
    const fallback = synthMod.makeSynth ? null : this._root.find(spec?.wave) ?? this._root.find('felt');
    let compiled;
    const f = (s, n) => (compiled ??= synthMod.makeSynth?.(spec) ?? fallback.f)(s, n);
    f.long = true;
    Object.assign(this._root, { inst: 'custom', player: { f, level: -20, send: 1 }, drum: false, take: undefined });
    return friendlyOf(this);
  }
  rhythm(pat) { return this.hits(pat); }
  cutoff(v) { return this.lowpass(v); }
  res(v) { return this.q(v); }
  root(octave = 2) {
    return this._pitch('.root()', octave, [0, 8], (x) => ({ rootOctave: x }));
  }
  anchor(noteName) { this._root.voicing.around = readNote(noteName); return friendlyOf(this); }
  _branch(pat) { const branch = new Part({ ...this._root, voicing: { ...this._root.voicing } }, pat); branch._inner = true; return branch; }
  split(fn) {
    const left = this._pat;
    const branch = this._branch(left);
    const right = fn(friendlyOf(branch)) ?? branch;
    if (!right._pat) throw new Error('.split() needs a part transform');
    const leftPan = { v: () => -0.75 }, rightPan = { v: () => 0.75 };
    const rightVoice = right._root.player === this._root.player ? {} : { voice: right._root };
    return this._wrap((old, c) => [
      ...old(c).map((h) => ({ ...h, p: { ...h.p, pan: leftPan } })),
      ...right._pat(c).map((h) => ({ ...h, p: { ...h.p, pan: rightPan }, o: { ...h.o, ...rightVoice } })),
    ]);
  }
  chunk(n, fn) {
    if (!(Number.isInteger(n) && n > 0 && n <= 64)) throw new Error('.chunk() needs 1 to 64 slices');
    const old = this._pat;
    const sliceAt = (c) => ((c % n) + n) % n;
    const stretched = (c) => {
      const slice = sliceAt(c), start = new Fr(c).add(new Fr(slice, n)), end = start.add(new Fr(1, n));
      return old(c).filter((h) => h.b.cmp(end) < 0 && h.e.cmp(start) > 0).map((h) => ({
        ...h, b: new Fr(c).add((h.b.cmp(start) < 0 ? start : h.b).sub(start).mul(n)),
        e: new Fr(c).add((h.e.cmp(end) > 0 ? end : h.e).sub(start).mul(n)),
      }));
    };
    const sub = this._branch(stretched);
    const changed = fn(friendlyOf(sub)) ?? sub;
    if (!changed._pat) throw new Error('.chunk() needs a part transform');
    const voice = changed._root.player === this._root.player ? {} : { voice: changed._root };
    return this._wrap((get, c) => {
      const start = new Fr(c).add(new Fr(sliceAt(c), n)), end = start.add(new Fr(1, n));
      const outside = get(c).flatMap((h) => {
        if (h.e.cmp(start) <= 0 || h.b.cmp(end) >= 0) return [h];
        return [...(h.b.cmp(start) < 0 ? [{ ...h, e: start }] : []), ...(h.e.cmp(end) > 0 ? [{ ...h, b: end }] : [])];
      });
      const inside = changed._pat(c).map((h) => ({ ...h, b: start.add(h.b.sub(c).div(n)), e: start.add(h.e.sub(c).div(n)), o: { ...h.o, ...voice } }));
      return [...outside, ...inside];
    });
  }
  label(text) { this._root.label = String(text); return friendlyOf(this); }
  show(mode = 'punchcard', opts = {}) { this._root.viz = { mode, ...opts }; return friendlyOf(this); }
  hide() { this._root.viz = null; return friendlyOf(this); }

  // ----- time -----
  fast(n) { const f = this._number('.fast()', n, [1 / 64, 64]); return this._wrap((old, c) => fastCycle(old, Fr.of(f(c)), c)); }
  slow(n) { const f = this._number('.slow()', n, [1 / 64, 64]); return this._wrap((old, c) => fastCycle(old, new Fr(1).div(Fr.of(f(c))), c)); }
  rev() { return this._wrap((old, c) => old(c).map((h) => { const b = new Fr(2 * c + 1).sub(h.e); return { ...h, b: b.cmp(c) < 0 ? new Fr(c) : b, e: new Fr(2 * c + 1).sub(h.b) }; }).sort((a, b) => a.b.cmp(b.b))); }
  every(n, f) {
    if (!(Number.isInteger(n) && n >= 1)) throw new Error(`.every(n, f): n is a whole number of bars from 1, got ${n}`);
    const other = this._sub(f, '.every(n, f)');
    return this._wrap((old, c) => (((c % n) + n) % n === n - 1 ? other(c) : old(c)));
  }
  sometimes(p, f) {
    const odds = this._number('.sometimes() chance', p, [0, 1]), other = this._sub(f, '.sometimes(p, f)'), op = this._op(), seed = this._seed;
    return this._wrap((old, c) => {
      const base = old(c), changed = other(c), starts = base.map((h) => h.b).sort((a, b) => a.cmp(b)).filter((b, i, a) => !i || !b.eq(a[i - 1])), out = [];
      starts.forEach((b, i) => {
        if (chance(seed, 'some', op, b) < odds(b.value)) out.push(...changed.filter((h) => (!i || h.b.cmp(b) >= 0) && h.b.cmp(starts[i + 1] ?? c + 1) < 0));
        else out.push(...base.filter((h) => h.b.eq(b)));
      });
      return out;
    });
  }
  _shifted(get, d) { return (c) => { const first = new Fr(c).sub(d).floor(), out = []; for (let n = first; n <= first + 1; n++) for (const h of get(n)) { const b = h.b.add(d); if (b.cmp(c) >= 0 && b.cmp(c + 1) < 0) out.push({ ...h, b, e: h.e.add(d) }); } return out; }; }
  _time(where, t) { if (!(Number.isFinite(t) && t >= 0 && t <= 16)) throw new Error(`${where} takes a time in bars from 0 to 16, like 1/8, got ${t}`); return Fr.of(t); }
  off(t, f) { const d = this._time('.off(time, f)', t), other = this._shifted(this._sub(f, '.off(time, f)'), d); return this._wrap((old, c) => [...old(c), ...other(c)].sort((a, b) => a.b.cmp(b.b))); }
  late(t) { const d = this._time('.late()', t), old = this._pat; this._pat = this._shifted(old, d); return friendlyOf(this); }
  early(t) { const d = this._time('.early()', t), old = this._pat; this._pat = this._shifted(old, new Fr(0).sub(d)); return friendlyOf(this); }
  _split(n, extra) { return this._wrap((old, c) => old(c).flatMap((h) => { const k = Math.round(n(h.b.value)), size = h.e.sub(h.b).div(k); return Array.from({ length: k }, (_, i) => ({ ...h, b: h.b.add(size.mul(i)), e: h.b.add(size.mul(i + 1)), ...extra?.(i, k, h) })).filter((x) => x.b.cmp(c + 1) < 0); })); }
  ply(n) { return this._split(this._number('.ply()', n, [1, 64])); }
  chop(n) { return this._split(this._number('.chop()', n, [1, 64]), (i, k, h) => ({ o: { ...h.o, slice: [i, k], whole: h.e.sub(h.b) } })); }
  _rhythm(where, text) {
    if (typeof text !== 'string') throw new Error(`${where} needs pattern text, like 'x ~ ~ x ~ ~ x ~'`);
    const tree = parse(text);
    const vel = new Map(atoms(tree).map((a) => { const v = HIT[a.value] ?? (/^[1-9]$/.test(a.value) ? +a.value / 10 : a.value === '0' ? 0 : null); if (v === null) throw patternError(text, a.s, `"${a.value}" is not a rhythm step. Use x (normal), X (loud), o (quiet), g (ghost), 1 to 9 (force), ~ (rest), - (hold)`); return [a, v]; }));
    const get = held((c) => cycleOf(tree, c, hash(`${this._seed} ${text}`)));
    this._root.periods.push(period(tree));
    return (c) => get(c).filter((r) => vel.get(r.w) > 0).map((r) => ({ ...r, vel: vel.get(r.w) }));
  }
  _struct(rhythm, strength) {
    return this._wrap((old, c) => rhythm(c).flatMap((r) => [...old(c - 1), ...old(c)].filter((h) => h.b.cmp(r.b) <= 0 && h.e.cmp(r.b) > 0).map((h) => ({ ...h, b: r.b, e: r.e, o: strength ? { ...h.o, vel: r.vel } : h.o }))));
  }
  hits(text) { return this._struct(this._rhythm('.hits()', text), true); }
  struct(text) { return this._struct(this._rhythm('.struct()', text), true); }
  mask(text) { const m = this._rhythm('.mask()', text); return this._wrap((old, c) => { const on = m(c); return old(c).filter((h) => on.some((r) => r.b.cmp(h.b) <= 0 && r.e.cmp(h.b) > 0)); }); }
  euclid(k, n, turn = 0) {
    if (!(Number.isInteger(k) && Number.isInteger(n) && Number.isInteger(turn) && n >= 1 && n <= 128 && k >= 0 && k <= n)) throw new Error(`.euclid(hits, steps, turn) takes whole numbers with hits from 0 to steps, got ${k}, ${n}, ${turn}`);
    const on = euclid(k, n, turn);
    return this._struct((c) => on.flatMap((x, i) => (x ? [{ b: new Fr(c * n + i, n), e: new Fr(c * n + i + 1, n), vel: HIT.x }] : [])), false);
  }
  swing(amount = 0.58, on = 8) {
    if (!(amount >= 0.4 && amount <= 0.8) || ![8, 16].includes(on)) throw new Error(`.swing(amount, on): amount goes from 0.4 to 0.8 (0.5 is straight) and on is 8 or 16, got ${amount}, ${on}`);
    return this._map((h) => ({ ...h, o: { ...h.o, swing: [amount, on] } }));
  }
  bars(from, to = Infinity) {
    if (!(from >= 0 && to > from)) throw new Error(`.bars(from, to): bar numbers from 0, with to after from, got ${from}, ${to}`);
    return this._wrap((old, c) => (c >= from && c < to ? old(c) : []));
  }

  // ----- pitch -----
  _pitch(where, v, limits, set) { const f = this._number(where, v, limits); return this._map((h) => ({ ...h, o: { ...h.o, ...set(Math.round(f(h.b.value)), h.o) } })); }
  add(n) { return this._pitch('.add()', n, [-48, 48], (x, o) => ({ add: (o.add || 0) + x })); }
  transpose(n) { return this._pitch('.transpose()', n, [-48, 48], (x, o) => ({ trans: (o.trans || 0) + x })); }
  octave(n) { return this._pitch('.octave()', n, [0, 8], (x) => ({ oct: x })); }
  invert(n = 1) { return this._pitch('.invert()', n, [-6, 6], (x, o) => ({ inv: (o.inv || 0) + x })); }
  scale(name) {
    let key; try { key = keyOf(name); } catch { key = keyOf(`C ${name}`); key = { ...key, anyTonic: true }; } // 'minor pentatonic' keeps the song's key note
    return this._map((h) => ({ ...h, o: { ...h.o, scale: key } }));
  }
  arp(mode = 'up') {
    const MODES = ['up', 'down', 'updown', 'random'], op = this._op(), seed = this._seed;
    let tree = null;
    if (!MODES.includes(mode)) {
      if (typeof mode !== 'string' || !/[\d<[]/.test(mode)) throw new Error(`.arp() takes ${MODES.map((x) => `'${x}'`).join(', ')} or a pattern of places in the chord like '0 2 1 2', got ${JSON.stringify(mode)}`);
      tree = parse(mode); for (const a of atoms(tree)) if (!/^\d{1,2}$/.test(a.value)) throw patternError(mode, a.s, `.arp() takes places in the chord from 0, got "${a.value}"`);
    }
    const size = this._root.voices;
    return this._wrap((old, c) => {
      const groups = new Map(); for (const h of old(c)) { const k = `${h.b} ${h.e}`; (groups.get(k) || groups.set(k, []).get(k)).push(h); }
      return [...groups.values()].flatMap((g) => {
        const chordal = g.length === 1 && (g[0].w.kind === 'chord' || g[0].w.kind === 'roman'), count = chordal ? size : g.length;
        if (count < 2) return g;
        const up = Array.from({ length: count }, (_, i) => i), at = (i) => (chordal ? { ...g[0], o: { ...g[0].o, pick: i } } : { ...g[i % count], o: { ...g[i % count].o, add: (g[i % count].o.add || 0) } });
        const { b, e } = g[0];
        if (tree) return cycleOf(tree, c, seed).filter((s) => s.b.cmp(b) >= 0 && s.b.cmp(e) < 0).map((s) => ({ ...at(+s.w.value), b: s.b, e: s.e.cmp(e) > 0 ? e : s.e }));
        const order = mode === 'up' ? up : mode === 'down' ? [...up].reverse() : mode === 'updown' ? [...up, ...up.slice(1, -1).reverse()] : up.map((i) => Math.floor(chance(seed, 'arp', op, b, i) * count));
        const step = e.sub(b).div(order.length);
        return order.map((i, k) => ({ ...at(i), b: b.add(step.mul(k)), e: b.add(step.mul(k + 1)) }));
      }).sort((a, b) => a.b.cmp(b.b));
    });
  }

  // ----- sound -----
  force(v) { return this._knob('force', v); }
  gain(v) { return this._knob('gain', v); }
  pan(v) { return this._knob('pan', v); }
  width(v) { return this._knob('width', v); }
  attack(v) { return this._knob('attack', v); }
  decay(v) { return this._knob('decay', v); }
  sustain(v) { return this._knob('sustain', v); }
  release(v) { return this._knob('release', v); }
  length(v) { return this._knob('length', v); }
  lowpass(v) { return this._knob('lowpass', v); }
  highpass(v) { return this._knob('highpass', v); }
  bandpass(v) { return this._knob('bandpass', v); }
  q(v) { return this._knob('q', v); }
  drive(v) { return this._knob('drive', v); }
  crush(bits) { return this._knob('crush', bits); }
  fm(v) { return this._knob('fm', v); }
  detune(cents) { return this._knob('detune', cents); }
  _rated(name, v, rate) { return this._knob(name, v, rate === undefined ? {} : { rate: this._number(`.${name}() rate`, rate, KNOBS.rate) }); }
  vibrato(depth = 0.4, hz) { return this._rated('vibrato', depth, hz); }
  tremolo(depth = 0.5, hz) { return this._rated('tremolo', depth, hz); }
  wah(depth = 0.7, perBar) { return this._rated('wah', depth, perBar); }
  phaser(depth = 0.7, perBar) { return this._rated('phaser', depth, perBar); }
  chorus(v = 0.5) { return this._knob('chorus', v); }
  glide(seconds = 0.08) { return this._knob('glide', seconds); }
  stutter(n = 4) { return this._knob('stutter', n); }
  room(v = 0.3) { return this._knob('room', v); }
  /** This part in another space: a name like 'cathedral' or { type, secs, wet }. .room(x) says how much goes there. */
  space(name) { this._root.space = readSpace(name); return friendlyOf(this); }
  behind(ms = 15) { return this._knob('behind', ms); }
  roll(ms = 60) { return this._knob('roll', ms); }
  pedal(on = true) { return this._map((h) => ({ ...h, o: { ...h.o, pedal: !!on } })); }
  legato(x = 0.5) { return this._knob('legato', x); }
  swell(x = 0.5) { return this._knob('swell', x); }
  echo(times = 3, bars = 3 / 16, feedback = 0.5) {
    if (!(Number.isInteger(times) && times >= 0 && times <= 32)) throw new Error(`.echo(times, bars, feedback): times is a whole number from 0 to 32, got ${times}`);
    if (!(bars > 0 && bars <= 4) || !(feedback >= 0 && feedback <= 1)) throw new Error(`.echo(times, bars, feedback): bars is above 0 up to 4 (3/16 is a dotted eighth) and feedback is 0 to 1, got ${bars}, ${feedback}`);
    return this._map((h) => ({ ...h, p: { ...h.p, echo: { times, bars, feedback } } }));
  }
  duck(targets, depth = 0.5, { release = 0.18 } = {}) {
    const list = [targets].flat();
    if (!list.length || !list.every((x) => typeof x === 'string')) throw new Error(`.duck(['grand', 'pad'], depth): name the parts that should dip, got ${JSON.stringify(targets)}`);
    if (!(depth >= 0 && depth <= 1) || !(release >= 0.02 && release <= 2)) throw new Error(`.duck(targets, depth, { release }): depth is 0 to 1 and release 0.02 to 2 seconds, got ${depth}, ${release}`);
    for (const t of list) this._root.targets.add(t);
    this._root.ducks = true;
    return this._map((h) => ({ ...h, p: { ...h.p, duck: { targets: list, depth, release } } }));
  }
  // ----- controls, reusable treatments and routing -----
  /** Moves a control of a patch: a macro name or a path like 'filter.cutoff'. It keeps moving while a note sounds. */
  set(name, v) {
    if (typeof name !== 'string' || !name) throw new Error(`.set(name, value) takes a patch control like 'bite' or 'filter.cutoff', got ${JSON.stringify(name)}`);
    const f = this._number(`.set('${name}')`, v);
    this._root.sets.add(name);
    return this._map((h) => ({ ...h, p: { ...h.p, set: { ...h.p.set, [name]: { v: f } } } }));
  }
  /** Runs a treatment made with define(name, (p, ...args) => ...). */
  use(name, ...args) {
    const f = this._root.defs.get(name);
    if (!f) throw new Error(`Nothing is defined as "${name}"${meant(String(name), [...this._root.defs.keys()])}. ${this._root.defs.size ? `Use: ${[...this._root.defs.keys()].join(', ')}` : "Write define(name, (p) => p...) first"}`);
    f(friendlyOf(this), ...args);
    return friendlyOf(this);
  }
  _whole(where) { if (this._inner) throw new Error(`${where} works on the whole part, so it cannot go inside every(), sometimes(), off(), split() and the like`); }
  /** Effects on everything this part plays, in the order given. */
  fx(...effects) { this._whole('.fx()'); this._root.chain.push(...readChain('.fx()', effects)); return friendlyOf(this); }
  /** A copy of this part, after its effects, to a bus declared with bus(name, ...). */
  send(bus, amount = 0.3) {
    this._whole('.send()');
    if (typeof bus !== 'string' || !bus) throw new Error(`.send(bus, amount) takes the name of a bus, got ${JSON.stringify(bus)}`);
    this._root.sends.set(bus, this._number(`.send('${bus}')`, amount, [0, 2]));
    return friendlyOf(this);
  }
  /** This part goes into a group bus instead of the main mix. */
  to(bus) {
    this._whole('.to()');
    if (typeof bus !== 'string' || !bus) throw new Error(`.to(bus) takes the name of a bus, got ${JSON.stringify(bus)}`);
    this._root.dest = bus;
    return friendlyOf(this);
  }
  mute(on = true) { this._root.mute = !!on; return friendlyOf(this); }
  solo(on = true) { this._root.solo = !!on; return friendlyOf(this); }
  color(css) { if (typeof css !== 'string') throw new Error(`.color() takes a CSS colour as text, like '#4dabf7', got ${css}`); this._root.color = css; return friendlyOf(this); }
  name(text) { if (typeof text !== 'string' || !text) throw new Error('.name() takes a text'); this._root.name = text; return friendlyOf(this); }
}
const PROXIES = new WeakMap();
const friendlyOf = (part) => { let p = PROXIES.get(part); if (!p) PROXIES.set(part, (p = friendly(part, 'method on a part'))); return p; };

// ---------- effects on whole parts, buses and the master ----------
function readChain(where, effects) {
  return effects.flat().map((x) => {
    if (typeof x === 'function') throw new Error(`${where}: call the effect, like ${x.name || 'delay'}(...), not ${x.name || 'delay'}`);
    if (!x || typeof x.process !== 'function') throw new Error(`${where} takes effects like delay({ time: 3/16 }), reverb() or dist(), got ${JSON.stringify(x) ?? x}`);
    return x;
  });
}
const linear = (chain) => chain.every((x) => x.linear);
const tailOf = (chain, barSecs) => Math.min(60, chain.reduce((s, x) => s + (x.tailBars === undefined ? x.tail || 0 : Math.min(x.tail, x.tailBars * barSecs + 0.05)), 0));

// ---------- where the band plays ----------
function readSpace(value) { // -> { key, type, the settings of an old room or of a new space }
  const s = spaceOf(value), o = s ?? (typeof value === 'string' ? { type: value } : value);
  return { ...o, key: JSON.stringify(o), old: !s };
}

// ---------- jam ----------
const OPTIONS = ['name', 'bpm', 'key', 'swing', 'swingOn', 'bars', 'meter', 'seed', 'room', 'level', 'human', 'loop', 'end', 'space', 'master', 'drift', 'rubato', 'ritard', 'arc'];
const range = (where, v, lo, hi) => { if (!(typeof v === 'number' && v >= lo && v <= hi)) throw new Error(`${where} goes from ${lo} to ${hi}, got ${v}`); return v; };

export function jam(options = {}, code) {
  checkOptions('jam()', options, OPTIONS);
  if (typeof code !== 'function') throw new Error("jam() is written jam({ bpm: 92, key: 'G dorian' }, (j) => { j.play('keys', '<Gm9 C13>'); j.play('kick', 'x*4') })");
  const { name = 'jam', bpm = 100, key = 'C major', swing = 0.5, swingOn = 8, bars: asked, meter = 4, seed = 1, room = 0.12, level = -16, end = false } = options, where = `jam "${name}"`;
  let { human = 0.3, drift, rubato = 0, ritard = 0 } = options, hall = readSpace(options.space ?? 'room'), mastering = options.master ?? 'gentle', arcs = { ...options.arc };
  const silence = { L: new Float32Array(0), R: new Float32Array(0) };
  const checkMaster = (v) => { processMaster(silence, v); return v; };
  const checkArc = (v) => { readArc(v, 1, 0); return v; };
  const time = { of: (t) => (t * 240) / bpm }; // seconds at bar t; the tempo map takes over once it exists
  checkMaster(mastering); checkArc(options.arc ?? {});
  if (drift !== undefined) range(`${where}: drift`, drift, 0, 1);
  range(`${where}: rubato`, rubato, 0, 1); range(`${where}: ritard (bars at the end that slow down)`, ritard, 0, 64);
  range(`${where}: bpm`, bpm, 20, 400); range(`${where}: swing (0.5 is straight)`, swing, 0.4, 0.8); range(`${where}: room`, room, 0, 2); range(`${where}: level`, level, -40, -6); range(`${where}: human`, human, 0, 1);
  if (![8, 16].includes(swingOn)) throw new Error(`${where}: swingOn is 8 or 16, got ${swingOn}`);
  if (!Number.isInteger(meter) || meter < 2 || meter > 12) throw new Error(`${where}: meter is the beats in a bar, 2 to 12, got ${meter}`);
  if (asked !== undefined && !(Number.isInteger(asked) && asked > 0 && asked <= 1000)) throw new Error(`${where}: bars is a whole number from 1 to 1000, got ${asked}`);
  const seedNo = typeof seed === 'number' ? seed >>> 0 : hash(seed), keys = [{ at: 0, key: keyOf(key) }], tempos = [], sections = [], roots = [], own = new Map(), sources = new Map();
  let section = null, next = 0;
  const defs = new Map(), buses = new Map(), mainChain = [];

  const names = () => [...new Set([...own.keys(), ...Object.keys(instruments()), ...Object.keys(PATCHES)])];
  const find = (inst) => own.get(inst) ?? player(inst);
  const api = {
    /** j.play('grand', '<Gm9 C13>', { voices: 4, around: 'D4', open: true, root: true }) */
    play: (voice, pattern, opts = {}) => {
      const { name: inst, take } = instrumentSpec(voice);
      const at = whereCalled(new Error().stack), kit = inst === 'drums' || inst === 'kit', p = kit ? { drum: true } : find(inst);
      if (!p) {
        throw new Error(`No instrument "${inst}"${meant(String(inst), [...names(), ...Object.keys(PATCHES).map((x) => `patch:${x}`)])}. Use: ${names().join(', ')}, or 'drums' with drum names in the pattern`);
      }
      checkOptions(`j.play('${inst}')`, opts, ['voices', 'around', 'open', 'root', 'source', 'id', 'patternKind']);
      const { voices = p.bass ? 1 : 4, around = 'D4', open = false, root: withRoot = false } = opts;
      if (!(Number.isInteger(voices) && voices >= 1 && voices <= 6)) throw new Error(`j.play('${inst}'): voices is 1 to 6, got ${voices}`);
      const tree = parse(pattern), words = atoms(tree);
      const parseDrum = opts.patternKind ? opts.patternKind === 'drum' : p.drum;
      const chordal = opts.patternKind === 'chord' || (!parseDrum && words.some((a) => !NOTE_WORD.test(a.value) && !MARKED.test(a.value) && isChord(a.value)));
      const read = new Map(words.map((a) => { const m = meaning(a.value, { drum: parseDrum, kit, chordal, names: (w) => own.get(w) }); if (typeof m === 'string') throw patternError(pattern, a.s, m); return [a, { ...m, s: a.s, e: a.e, token: a.value }]; }));
      const n = roots.filter((r) => r.inst === inst).length + 1, id = opts.id ?? (n > 1 ? `${inst}-${n}` : inst), partSeed = hash(`${seedNo} ${roots.length} ${inst}`);
      const leaf = held((c) => cycleOf(tree, c, partSeed).map((h) => (h.w.hold ? h : { ...h, w: read.get(h.w), vc: c, p: {}, o: {} })));
      const root = { id, name: id, label: null, viz: null, inst, player: p, find, take, kit, drum: !!p.drum, color: COLORS[roots.length % COLORS.length], mute: false, solo: false, seed: partSeed, ops: 0, voices: Math.max(2, voices), voicing: { around: readNote(around), voices: Math.max(2, voices), open, root: withRoot }, bass: voices === 1, chords: words.some((a) => ['chord', 'roman'].includes(read.get(a).kind)), leaf, section, src: Object.hasOwn(opts, 'source') ? opts.source : findPattern(at, pattern, sources), time, defs, chain: [], sends: new Map(), dest: null, sets: new Set(), targets: new Set(), ducks: false, periods: [period(tree)], led: [], events: new Map(), index: roots.length, space: null, seam: null, raw: new Map() };
      root.part = new Part(root, leaf);
      roots.push(root);
      return friendlyOf(root.part);
    },
    /** j.instrument('zap', (s, n) => { s.tone(n.hz, n.secs).fade() }, { drum: false, level: -20 }) */
    instrument: (n, f, { drum = false, level: lvl = -20, send = 1 } = {}) => {
      if (typeof n !== 'string' || typeof f !== 'function') throw new Error(`j.instrument('name', (s, n) => { ... }) needs a name and a function that plays one note`);
      own.set(n, { f, drum, level: lvl, send });
    },
    /** j.patch('growl', { osc: [...], ... }): your own synth, then played by name. See patch.js for the format. */
    patch: (n, spec) => {
      if (typeof n !== 'string' || !n || !spec || typeof spec !== 'object') throw new Error("patch(name, spec) needs a name and an object like { osc: [{ wave: 'saw' }] }");
      if (n === 'drums' || n === 'kit') throw new Error(`patch("${n}"): that name is taken by drum patterns`);
      const moving = {}, macros = { ...spec.macros };
      for (const [k, v] of Object.entries(macros)) if (v instanceof Signal || typeof v === 'string') { moving[k] = value(`patch("${n}") macro ${k}`, v, undefined, seedNo, time.of); macros[k] = moving[k](0); }
      const group = spec.from && Object.hasOwn(PATCHES, spec.from) ? patchInfo(spec.from).group : 'other';
      const made = patchPlayer(spec.macros ? { ...spec, macros } : spec, group);
      own.set(n, Object.keys(moving).length ? { ...made, moving } : made);
    },
    /** j.define('dubstab', (p, feedback) => p.voice('stab').fx(delay({ feedback }))), then part.use('dubstab', 0.7). */
    define: (n, f) => {
      if (typeof n !== 'string' || !n || typeof f !== 'function') throw new Error("define(name, (p) => p...) needs a name and a function of the part");
      defs.set(n, f);
    },
    /** j.bus('space', reverb({ mix: 1 })): a shared bus. Parts reach it with .send('space', 0.4) or .to('space'). */
    bus: (n, ...effects) => {
      if (typeof n !== 'string' || !n) throw new Error("bus(name, ...effects) needs a name, like bus('space', reverb({ mix: 1 }))");
      const chain = readChain(`bus('${n}')`, effects);
      buses.set(n, [...(buses.get(n) ?? []), ...chain]);
    },
    /** Effects on the whole mix, before mastering. */
    mainfx: (...effects) => { mainChain.push(...readChain('mainfx()', effects)); },
    section: (title, o, f) => {
      if (typeof title !== 'string' || typeof f !== 'function') throw new Error("j.section is written j.section('verse', { bars: 8 }, (j) => { ... })");
      checkOptions(`j.section("${title}")`, o, ['bars', 'from', 'fade']);
      if (!(Number.isInteger(o?.bars) && o.bars > 0)) throw new Error(`j.section("${title}") needs { bars: how many }`);
      if (section) throw new Error(`j.section("${title}") is inside "${section.name}". Close that one first`);
      const fade = range(`j.section("${title}", { fade }): fade (bars)`, o.fade ?? 0, 0, o.bars);
      section = { name: title, from: o.from ?? next, bars: o.bars, fade }; sections.push(section);
      try { f(j); } finally { next = section.from + section.bars; section = null; }
    },
    key: (k, { at = section?.from ?? 0 } = {}) => { range('j.key(name, { at }): at (a bar, from 0)', at, 0, 10000); keys.push({ at, key: keyOf(k) }); },
    bpm: (v, { at = section?.from ?? 0, over = 0 } = {}) => { range('j.bpm(value): bpm', v, 20, 400); range('j.bpm(value, { at }): at (a bar, from 0)', at, 0, 10000); range('j.bpm(value, { over }): over (bars)', over, 0, 1000); tempos.push({ at, bpm: v, over }); },
    tempo: (v, o) => api.bpm(v, o),
    space: (v) => { hall = readSpace(v); },
    master: (v) => { mastering = checkMaster(v); },
    human: (v) => { human = range('j.human(x)', v, 0, 1); },
    drift: (v) => { drift = range('j.drift(x)', v, 0, 1); },
    rubato: (v) => { rubato = range('j.rubato(x)', v, 0, 1); },
    ritard: (v) => { ritard = range('j.ritard(bars)', v, 0, 64); },
    arc: (v) => { arcs = { ...arcs, ...checkArc(v) }; },
  };
  const j = friendly(api, 'j method');
  code(j);
  if (!roots.length) throw new Error(`${where}: no parts. Write j.play('keys', '<Gm9 C13>') or j.play('kick', 'x*4')`);
  for (const r of roots) for (const t of r.targets) if (!roots.some((x) => x !== r && [x.id, x.inst, x.name].includes(t))) throw new Error(`.duck(): no part called "${t}". The parts are: ${roots.map((x) => x.name).join(', ')}`);

  const busNames = [...buses.keys()], partNames = roots.flatMap((r) => [r.id, r.name, r.inst]);
  const needBus = (where, name) => { if (!buses.has(name)) throw new Error(`${where}: no bus "${name}"${meant(name, busNames)}. ${busNames.length ? `The buses are: ${busNames.join(', ')}` : `Declare it first, like bus('${name}', reverb({ mix: 1 }))`}`); };
  for (const r of roots) {
    for (const name of r.sends.keys()) needBus('.send()', name);
    if (r.dest !== null) needBus('.to()', r.dest);
    for (const name of r.sets) {
      if (!r.player.f) continue; // a drum kit: each hit is its own instrument
      if (!r.player.f.patch) throw new Error(`.set('${name}'): "${r.inst}" is not a patch, so it has no controls to set. ${Object.hasOwn(PATCHES, r.inst) && !own.has(r.inst) ? `There is a patch of the same name that has: play "patch:${r.inst}"` : 'Use .lowpass(), .drive() and the like, or play a patch'}`);
      if (!r.player.f.knobs.includes(name)) throw new Error(`.set('${name}'): the patch "${r.inst}" has no control "${name}"${meant(name, r.player.f.knobs)}. It has: ${r.player.f.knobs.join(', ')}`);
    }
  }
  for (const fx of [...mainChain, ...roots.flatMap((r) => r.chain), ...[...buses.values()].flat()]) {
    if (typeof fx.key === 'string' && !buses.has(fx.key) && !partNames.includes(fx.key)) throw new Error(`${fx.kind}({ key: '${fx.key}' }): no part or bus called "${fx.key}"${meant(fx.key, [...partNames, ...busNames])}. Use: ${[...roots.map((r) => r.name), ...busNames].join(', ')}`);
  }
  const routed = !!(mainChain.length || roots.some((r) => r.chain.length || r.sends.size || r.dest !== null));

  // ---------- time, key, form ----------
  const total = asked ?? (sections.length ? Math.max(...sections.map((s) => s.from + s.bars)) : Math.min(64, Math.max(1, ...roots.flatMap((r) => r.periods))));
  if (ritard && options.loop) throw new Error(`${where}: loop cannot be used with ritard, because a loop has no ending`);
  const loop = options.loop ?? !(end || ritard), wraps = !!(sections.length || loop);
  const { timeOf, barOf } = tempoMap(bpm, tempos, meter, { rubato, ritard, total, wraps, seed: seedNo });
  time.of = (t) => timeOf(Math.max(0, t));
  const arc = readArc(arcs, total, seedNo, time.of), strays = drift ?? human;
  const form = [...sections].sort((a, b) => a.from - b.from), plays = (s, inst) => roots.some((r) => r.section === s && r.inst === inst);
  for (const r of roots) { // at a seam with a fade, players who arrive grow in and players who leave die away
    const s = r.section; if (!s?.fade) continue;
    const i = form.indexOf(s), before = form[i - 1] ?? (loop ? form.at(-1) : null), after = form[i + 1] ?? (loop ? form[0] : null);
    r.seam = { bars: s.bars, fade: s.fade, rise: !!before && !plays(before, r.inst), fall: !!after && !plays(after, r.inst) };
  }
  keys.sort((a, b) => a.at - b.at);
  let slowest = 0; const slowestBar = () => { if (!slowest) for (let b = 0; b <= total; b++) slowest = Math.max(slowest, timeOf(b + 1) - timeOf(b)); return slowest; };
  const wrap = (c) => (wraps ? ((c % total) + total) % total : c);
  const keyAt = (bar) => keys.findLast((k) => k.at <= bar + 1e-9)?.key ?? keys[0].key;
  const local = (root, C) => { // -> [the part's own cycle number, how far that is from the song's] or null when the part is silent
    const s = root.section; if (!s) return [C, 0];
    const m = wrap(C); return m >= s.from && m < s.from + s.bars ? [m - s.from, C - (m - s.from)] : null;
  };

  // ---------- chords ----------
  const chordNames = (w, bar) => (w.kind === 'roman' ? roman(w.name, keyAt(bar)) : w.name);
  const chordHaps = (root, c) => root.leaf(c).filter((h) => h.w.kind === 'chord' || h.w.kind === 'roman').sort((a, b) => a.b.cmp(b.b));
  function voiced(root, c, name) { // voice leading: each chord sits close to the one before, worked out from bar 0 so it never depends on the window
    const to = Math.max(0, Math.min(c, 2048)), start = root.section?.from ?? 0;
    while (root.led.length <= to) {
      const n = root.led.length; let last = root.led.at(-1)?.last ?? null, lastName = root.led.at(-1)?.name ?? null;
      const map = new Map();
      for (const h of chordHaps(root, n)) {
        const nm = chordNames(h.w, wrap(start + n));
        if (nm !== lastName) { last = voicing(readChord(nm), root.voicing.root && last ? last.slice(1) : last, root.voicing); lastName = nm; }
        map.set(nm, last);
      }
      root.led.push({ last, name: lastName, map });
    }
    return root.led[to].map.get(name) ?? voicing(readChord(name), null, root.voicing);
  }
  const shiftName = (name, semis) => (semis ? name.replace(/[A-G][#b]?/g, (x) => NAMES[(((readNote(`${x}4`) + semis) % 12) + 12) % 12]) : name);
  function chordAt(bar) {
    for (const root of roots) {
      if (!root.chords) continue;
      const where = local(root, Math.floor(bar + 1e-9)); if (!where) continue;
      const [c, off] = where, x = bar - off;
      for (let n = c; n >= Math.max(0, c - 3); n--) {
        const h = chordHaps(root, n).findLast((y) => y.b.value <= x + 1e-9);
        if (!h) continue;
        if (h.e.value <= x + 1e-9) break;
        const o = root.part._pat(c)[0]?.o;
        return shiftName(chordNames(h.w, wrap(Math.floor(bar + 1e-9))), (o?.add || 0) + (o?.trans || 0));
      }
    }
    return null;
  }

  // ---------- events ----------
  const swung = (x, [amount, on]) => { // x in bars
    if (amount === 0.5) return x;
    const unit = (on === 16 ? 0.5 : 1) / meter, u = x / unit, w = Math.floor(u + 1e-7), f = Math.max(0, u - w);
    return (w + (f <= 0.5 ? f * 2 * amount : amount + (f - 0.5) * 2 * (1 - amount))) * unit;
  };
  function writtenOf(root, C) { // the notes of one bar as written and played, before they are tied to their neighbours
    const had = root.raw.get(C); if (had) return had;
    const out = [], place = local(root, C), floor = timeOf(Math.floor(C / total) * total); // no note starts before its own time round
    if (place) {
      const [c, off] = place, haps = [...root.part._pat(c)].sort((a, b) => a.b.cmp(b.b));
      let count = 0;
      haps.forEach((h, hi) => {
        const w = h.w, o = h.o, p = h.p, onset = h.b.value, voice = o.voice ?? root, inst = w.inst ?? voice.inst, pl = w.inst ? find(w.inst) : voice.player, sw = o.swing ?? [swing, swingOn];
        const bar = off + swung(onset, sw), dur = Math.max(1e-4, off + swung(h.e.value, sw) - bar), t = timeOf(bar), stepSecs = timeOf(bar + dur) - t, songBar = wrap(C) + (bar - C);
        const knob = (k, d) => (p[k] ? p[k].v(onset) : d);
        const secs = Math.max(0.02, stepSecs * knob('length', pl.drum || o.slice ? 1 : 0.95));
        const base = Math.min(1, (o.vel ?? w.vel ?? 0.75) + (w.accent ? 0.25 : 0)), beats = h.b.value * meter;
        if (base < 0.9 && !w.slide && Math.abs(beats - Math.round(beats)) > 1e-6 && !playsAt(arc.density(songBar), chance(root.seed, 'thin', C, h.b))) return;
        let notes, chordName = null;
        if (w.kind === 'hit') notes = [60 + (o.add || 0) + (o.trans || 0)];
        else if (w.kind === 'note') notes = [w.midi + (o.add || 0) + (o.trans || 0) + ((o.oct ?? 4) - 4) * 12];
        else if (w.kind === 'degree') {
          let k = keyAt(songBar); if (o.scale) k = o.scale.anyTonic ? { ...o.scale, tonic: k.tonic } : o.scale;
          const step = w.n + (o.add || 0);
          notes = [degree(k, step, { octave: o.oct ?? (root.bass ? 2 : 4), accidental: w.accidental }) + (o.trans || 0)];
        } else {
          chordName = chordNames(w, songBar);
          let v;
          if (o.rootOctave !== undefined) v = [readChord(chordName).root + 12 * (o.rootOctave + 1)];
          else if (root.bass) v = [readChord(chordName).bass + 36 + ((o.oct ?? 2) - 2) * 12];
          else v = voiced(root, h.vc, chordName).map((x) => x + ((o.oct ?? 4) - 4) * 12);
          for (let k = 0; k < Math.abs(o.inv || 0); k++) v = o.inv > 0 ? [...v.slice(1), v[0] + 12] : [v.at(-1) - 12, ...v.slice(0, -1)];
          v = v.map((x) => x + (o.add || 0) + (o.trans || 0));
          notes = o.pick === undefined ? v : [v[o.pick % v.length] + 12 * Math.floor(o.pick / v.length)];
          chordName = shiftName(chordName, (o.add || 0) + (o.trans || 0));
        }
        const force = p.force ? (knob('force') * base) / 0.75 : base, tension = arc.tension(songBar);
        const behind = knob('behind', 0) / 1000 + driftAt(seedNo, root.seed, bar, strays, !!pl.drum);
        const chordNow = chordName ?? chordAt(bar);
        const src = root.src === null || w.s === undefined ? null : typeof root.src === 'function' ? root.src(w.s, w.e) : [root.src + w.s, root.src + w.e];
        notes.forEach((note, k) => {
          const strum = p.roll ? 0 : k * 0.007, jitter = (chance(root.seed, 'hand', h.b, note) - 0.5) * 0.16 * human, note_ = clamp(Math.round(note), 0, 127);
          const mods = {}; for (const key of Object.keys(p)) if (p[key].v) mods[key === 'lowpass' ? 'cutoff' : key] = +p[key].v(onset).toFixed(3); if (p.echo) mods.echo = p.echo.times; if (p.duck) mods.duck = p.duck.depth; if (p.set) for (const k of Object.keys(p.set)) mods[k] = +p.set[k].v(onset).toFixed(3); if (w.accent) mods.accent = 1; if (w.slide) mods.slide = 1;
          const drum = !!pl.drum;
          out.push({ id: `${root.id}:${C}:${hi}:${k}`, part: root.id, label: root.label ?? root.name, color: root.color, token: (w.take ?? voice.take) !== undefined ? `${inst}:${w.take ?? voice.take}` : w.token, inst, t: t + strum + behind, grid: t, secs, bar, dur, note: drum && w.kind === 'hit' ? (o.add || o.trans ? note_ : null) : note_, vel: clamp(force * (1 + jitter) * tensionForce(tension), 0.02, 1), chord: chordNow, drum, src, mods,
            midi: note_, p, off, slice: o.slice || null, whole: o.whole ? timeOf(bar + o.whole.value) - t : null, comp: notes.length > 1 ? notes.length ** -0.45 : 1, player: pl, root, take: w.take ?? voice.take ?? (drum ? (C * 2 + count) % 5 : (C + count) % 2), from: null,
            gain: db(tensionGain(tension)), bright: arc.brightness(songBar), roll: knob('roll', 0), legato: drum ? 0 : knob('legato', 0), swell: knob('swell', 0), pedal: !drum && !!o.pedal, soft: 0, accent: !!w.accent, slide: !drum && !!w.slide, slid: false });
          count++;
        });
      });
    }
    const chords = new Map();
    for (const e of out) if (e.roll) (chords.get(e.bar) || chords.set(e.bar, []).get(e.bar)).push(e);
    for (const chord of chords.values()) { // a rolled chord: low to high, or high to low
      chord.sort((a, b) => (a.midi - b.midi) * Math.sign(a.roll));
      chord.forEach((e, i) => { e.t += (Math.abs(e.roll) / 1000) * (i / Math.max(1, chord.length - 1)); });
    }
    for (const e of out) e.t = Math.max(floor, e.t);
    if (root.raw.size > 2048) root.raw.clear();
    root.raw.set(C, out);
    return out;
  }
  function changeAfter(bar) { // where the harmony next moves inside this bar, or the bar line
    const end = Math.floor(bar + 1e-9) + 1, now = chordAt(bar);
    for (const root of roots) {
      if (!root.chords) continue;
      const where = local(root, end - 1); if (!where) continue;
      for (const h of chordHaps(root, where[0])) { const x = where[1] + swung(h.b.value, [swing, swingOn]); if (x > bar + 1e-6 && x < end - 1e-6 && chordAt(x) !== now) return x; }
    }
    return end;
  }
  function tie(root, C, head, out) { // the notes a sliding patch note runs into become steps of its own pitch
    const steps = [{ at: 0, up: 0, amp: 1 }]; let cur = head, end = head.t + head.secs;
    for (let n = C; n <= C + 8 && cur.slide && steps.length < 64; ) {
      const next = writtenOf(root, n).find((x) => x.bar > cur.bar + 1e-9);
      if (!next) { n++; continue; }
      if (next.player !== head.player) break;
      steps.push({ at: next.t - head.t, up: next.midi - head.midi, amp: next.vel / head.vel }); end = next.t + next.secs; cur = next;
    }
    if (steps.length > 1) { out.tie = steps; out.secs = end - head.t; }
  }
  function eventsOf(root, C) {
    const had = root.events.get(C); if (had) return had;
    const written = writtenOf(root, C), out = written.map((e) => ({ ...e }));
    if (out.some((e) => e.p.glide)) { // slide from the note before, even one in the bar before
      let prev = null; for (let n = Math.max(0, C - 2); n < C; n++) prev = writtenOf(root, n).at(-1)?.midi ?? prev;
      for (const e of out) { if (e.p.glide) e.from = prev; prev = e.midi; }
    }
    const slides = (list) => list.some((e) => e.slide);
    if (slides(written) || (C && slides(writtenOf(root, C - 1)))) { // a slide is tied into the next note, which starts from its pitch
      let before = C ? writtenOf(root, C - 1).at(-1) : null;
      out.forEach((e, i) => {
        const tied = before?.slide && before.bar < e.bar - 1e-9;
        if (tied && e.player.f.patch && before.player === e.player) e.tied = true; // a patch holds one voice through it
        else if (tied) { e.from = before.midi; e.slid = true; e.soft = Math.min(0.012, e.secs / 2); }
        if (e.slide && e.player.f.patch) { if (!e.tied) tie(root, C, written[i], e); }
        else if (e.slide) { const next = written.find((x) => x.bar > e.bar + 1e-9) ?? writtenOf(root, C + 1)[0] ?? writtenOf(root, C + 2)[0]; if (next) e.secs = Math.max(e.secs, next.t - e.t + 0.03); }
        before = e;
      });
    }
    for (const e of out) if (e.player.f?.mono && !e.tie) { // one voice: a note stops when the next one starts
      const next = written.find((x) => x.t > e.t + 0.005) ?? writtenOf(root, C + 1).find((x) => x.t > e.t + 0.005);
      if (next) e.secs = Math.min(e.secs, Math.max(0.02, next.t - e.t));
    }
    for (const e of out) {
      if (e.legato) { // hold into the next note, and let that one speak softly
        const next = written.find((x) => x.bar > e.bar + 1e-9) ?? writtenOf(root, C + 1)[0];
        const prev = written.findLast((x) => x.bar < e.bar - 1e-9) ?? (C ? writtenOf(root, C - 1).at(-1) : null);
        if (next && next.bar <= e.bar + e.dur + 1 / 32) e.secs = Math.max(e.secs, next.t - e.t + 0.2 * e.legato);
        if (prev && e.bar <= prev.bar + prev.dur + 1 / 32) e.soft = Math.min(0.08 * e.legato, e.secs / 2);
      }
      if (e.pedal) e.secs = Math.max(e.secs, timeOf(changeAfter(e.bar)) - e.t);
    }
    if (root.events.size > 2048) root.events.clear();
    root.events.set(C, out);
    return out;
  }
  const audible = () => { const solo = roots.some((r) => r.solo); return roots.filter((r) => !r.mute && (!solo || r.solo)); };
  const window = (list, from, to) => { const out = []; for (const root of list) for (let C = Math.max(0, Math.floor(from)); C < Math.ceil(to); C++) for (const e of eventsOf(root, C)) if (e.bar >= from - 1e-9 && e.bar < to - 1e-9) out.push(e); return out; };
  // Audio is shared out by where a note really starts, so a note that comes in early belongs to the window before its bar.
  const sounding = (root, from, to) => { const out = []; for (let C = Math.max(0, Math.floor(from)); C <= Math.ceil(to); C++) for (const e of eventsOf(root, C)) { const x = e.t < e.grid - 1e-9 ? barOf(e.t) : e.bar; if (x >= from - 1e-9 && x < to - 1e-9) out.push(e); } return out; };
  const span = (from, to) => { if (!(Number.isFinite(from) && Number.isFinite(to) && from >= 0 && to > from && to - from <= 2000)) throw new Error(`Give bars as (from, to) with 0 <= from < to, got (${from}, ${to})`); };
  const open = ({ id, part, label, color, token, inst, t, secs, bar, dur, note, vel, chord, drum, src, mods }) => ({ id, part, label, color, token, inst, t, secs, bar, dur, note, vel: +vel.toFixed(3), chord, drum, src, mods });
  /** The events that start in bars [from, to). Instant: no audio is made. */
  const query = (from = 0, to = total) => { span(from, to); return window(audible(), from, to).sort((a, b) => a.t - b.t || a.midi - b.midi).map(open); };

  // ---------- audio ----------
  const trim = db(level + 16 + 2);
  // What a patch note needs to know about its place in the song, and the part of that which makes it a different sound.
  function patchNote(e, secs) {
    const f = e.player.f, spec = f.patch, bar = e.bar - e.off, barSecs = +(timeOf(e.bar + 1) - timeOf(e.bar)).toFixed(6), n = { bar, barSecs };
    let key = '';
    const synced = Object.entries(spec.lfo ?? {}).filter(([, l]) => l.sync);
    if (synced.length) { // a wave tied to the bar: where in its turn the note starts
      const steady = synced.every(([name, l]) => l.wave !== 'random' && l.wave !== 'smooth' && !e.p.set?.[`lfo.${name}.rate`] && !(spec.mod ?? []).some((m) => m.to === `lfo.${name}.rate`));
      key += ` s${barSecs} ${steady ? synced.map(([, l]) => (((bar * (l.rate ?? 1)) % 1 + 1) % 1).toFixed(5)).join(' ') : bar.toFixed(6)}`;
    }
    if (e.slid || (e.from !== null && !e.p.glide)) { n.slide = e.midi - e.from; key += ` >${n.slide}`; }
    const set = {}; for (const [k, v] of Object.entries(e.player.moving ?? {})) set[k] = v; for (const [k, v] of Object.entries(e.p.set ?? {})) if (f.knobs.includes(k)) set[k] = v.v;
    if (!Object.keys(set).length && !e.tie) return { n, key };
    const still = { n: { ...n }, key };
    // the patch asks every 32 samples; work those out once, and name the note after what they say
    const count = Math.ceil(((Math.min(secs, 120) + (spec.env?.amp?.[3] ?? 0.1) + 0.05) * SR) / 32) + 3, curves = new Map();
    for (const [name, v] of Object.entries(set)) {
      const y = new Float64Array(count);
      for (let i = 0; i < count; i++) y[i] = v(barOf(e.t + (i * 32) / SR) - e.off);
      curves.set(name, y);
    }
    if (e.tie) {
      const glide = e.p.glide ? e.p.glide.v(bar) : f.glide || 0.06, tune = new Float64Array(count), amp = new Float64Array(count), base = curves.get('tune'), level = curves.get('amp');
      for (let i = 0, k = 0; i < count; i++) {
        const t = (i * 32) / SR; while (k + 1 < e.tie.length && e.tie[k + 1].at <= t) k++;
        const now = e.tie[k], was = e.tie[Math.max(0, k - 1)], u = glide > 0 ? clamp((t - now.at) / glide, 0, 1) : 1, w = u * u * (3 - 2 * u);
        tune[i] = was.up + (now.up - was.up) * w + (base ? base[i] : 0);
        amp[i] = (was.amp + (now.amp - was.amp) * Math.min(1, (t - now.at) / 0.01 + (k ? 0 : 1))) * (level ? level[i] : 1);
      }
      curves.set('tune', tune); if (level || e.tie.some((x) => x.amp !== 1)) curves.set('amp', amp);
    }
    for (const [name, y] of curves) {
      let a = 0x811c9dc5, b = 0x01000193, same = true;
      const bits = new Uint32Array(y.buffer);
      for (let i = 0; i < bits.length; i++) { a = Math.imul(a ^ bits[i], 16777619); b = Math.imul(b ^ bits[i], 2246822519) ^ (b >>> 13); }
      for (let i = 1; i < y.length && same; i++) same = y[i] === y[0];
      key += same ? ` ${name}=${y[0]}` : ` ${name}~${a >>> 0}.${b >>> 0}.${y.length}`;
    }
    n.knob = (name, t) => { const y = curves.get(name); return y && y[Math.min(y.length - 1, Math.round((t * SR) / 32))]; };
    return { n, key, moving: true, still };
  }
  function place(bus, e) {
    if (e.tied) return;
    const pl = e.player, i0 = Math.round(e.t * SR), release = e.p.release ? e.p.release.v(e.bar - e.off) : 0;
    const length = (e.slice ? e.whole : e.secs) + (pl.f.long ? 0 : release);
    const more = pl.f.patch ? patchNote(e, length) : undefined;
    const raw = voiceOf(e.inst, pl, e.midi, e.vel, length, e.take, more);
    const when = (i) => barOf((i0 + i) / SR) - e.off;
    let y = shape(raw, more?.n.slide ? { ...e, native: true } : e, when);
    if (!e.slice && e.p.length && pl.drum) { const n = Math.min(y.L.length, Math.ceil(e.secs * SR) + 240); y = { L: y.L.slice(0, n), R: y.R.slice(0, n) }; fadeEnds(y); }
    const echo = e.p.echo, gainAt = e.p.gain?.v, panAt = e.p.pan?.v, roomAt = e.p.room?.v;
    const space = e.root.space ?? hall, lush = !space.old && pl.sustained && options.room === undefined ? 2.2 : 1, seam = e.root.seam;
    const moving = !!(gainAt || panAt || roomAt || seam), level0 = trim * e.vel ** 1.25 * e.comp * e.gain;
    for (let k = 0; k <= (echo?.times ?? 0); k++) {
      const start = k ? Math.round(timeOf(e.bar + k * echo.bars) * SR) + (i0 - Math.round(timeOf(e.bar) * SR)) : i0, at = start - bus.origin, n = y.L.length, g0 = level0 * (k ? echo.feedback ** k : 1);
      if (at < 0 || g0 < 1e-5) continue;
      const L = bus.L.room(at + n), R = bus.R.room(at + n), SL = bus.SL.room(at + n), SR_ = bus.SR.room(at + n), size = moving ? 64 : n;
      for (let i = 0; i < n; i += size) {
        const t = moving ? when(Math.min(i, n - 1)) : 0;
        const fade = seam ? seamGain(barOf((start + i) / SR) - e.off, seam) : 1, g = (gainAt ? g0 * db(gainAt(t)) : g0) * fade, pan = panAt ? clamp(panAt(t), -1, 1) : 0, a = ((pan + 1) * Math.PI) / 4, gl = panAt ? g * Math.cos(a) * Math.SQRT2 : g, gr = panAt ? g * Math.sin(a) * Math.SQRT2 : g;
        const send = (roomAt ? roomAt(t) : room * pl.send * lush) / 0.15, sl = gl * send, sr = gr * send;
        for (let x = i, z = Math.min(n, i + size); x < z; x++) { const l = y.L[x], r = y.R[x], j = at + x; L[j] += l * gl; R[j] += r * gr; SL[j] += l * sl; SR_[j] += r * sr; }
      }
    }
  }
  function ducking(from, to, origin, length) { // -> Map of part -> the gain it is turned down to, sample by sample
    const curves = new Map(), sources = audible().filter((r) => r.ducks); if (!sources.length) return curves;
    const first = Math.max(0, Math.floor(barOf(Math.max(0, timeOf(from) - 16))) ), last = Math.ceil(barOf((origin + length) / SR));
    for (const root of sources) for (let C = first; C <= last; C++) for (const e of eventsOf(root, C)) {
      const d = e.p.duck; if (!d) continue;
      const start = Math.round(e.t * SR) - origin, rise = 240, fall = d.release * SR, end = Math.min(length, start + rise + Math.ceil(fall * 8));
      const decay = Math.exp(-1 / fall);
      if (end <= 0 || start >= length) continue;
      for (const other of roots) {
        if (other === root || !d.targets.some((t) => [other.id, other.inst, other.name].includes(t))) continue;
        let y = curves.get(other); if (!y) curves.set(other, (y = new Float32Array(length).fill(1)));
        const first = Math.max(0, start), decayStart = start + rise;
        let tail = Math.exp(-Math.max(0, first - decayStart) / fall);
        for (let i = first; i < end; i++) {
          const g = 1 - d.depth * (i < decayStart ? (i - start) / rise : tail);
          if (g < y[i]) y[i] = g;
          if (i >= decayStart) tail *= decay;
        }
      }
    }
    return curves;
  }
  function wetOf(L, R, space) { // the space alone, with the rumble taken out. Linear, so parts add up
    let used = L.length; while (used && L[used - 1] === 0 && R[used - 1] === 0) used--;
    const old = space.old && { type: space.type, ...(space.type === 'room' && { wet: 0.15 }), ...(space.wet !== undefined && { wet: space.wet }), ...(space.secs !== undefined && { secs: space.secs }) };
    if (!used || space.type === 'none' || space.wet === 0) return null;
    const l = new Float32Array(used + (old ? Math.ceil(0.9 * SR) : 0)), r = new Float32Array(l.length), a = 1 - Math.exp((-TAU * 170) / SR);
    for (const [to, from] of [[l, L], [r, R]]) { let lo = 0; for (let i = 0; i < to.length; i++) { const v = i < used ? from[i] : 0; lo += a * (v - lo); to[i] = v - lo; } }
    if (!old) {
      const out = convolve({ L: l, R: r }, impulse(space.type, { secs: space.secs }));
      for (const y of [out.L, out.R]) for (let i = 0; i < y.length; i++) y[i] *= space.wet;
      return out;
    }
    const out = reverb({ L: l, R: r }, old);
    for (const [y, x] of [[out.L, l], [out.R, r]]) for (let i = 0; i < x.length; i++) y[i] -= x[i];
    return out;
  }
  // ---------- routing: chains on parts, buses, and the whole mix ----------
  // A linear chain (delay, reverb, eq) can be run on one window's notes and the windows still add up. Anything else
  // (compressor, distortion) has to hear the whole signal, so it is run once from the start and windows are cut out of it.
  const sampleOf = (bar) => Math.round(timeOf(bar) * SR);
  const addInto = (grow, sig) => { // add a signal into a growing stereo buffer
    const n = sig.L.length; if (!n) return;
    const L = grow.L.room(n), R = grow.R.room(n);
    for (let i = 0; i < n; i++) { L[i] += sig.L[i]; R[i] += sig.R[i]; }
  };
  const stereo = () => { const g = { L: new Grow(1024), R: new Grow(1024) }; g.done = () => ({ L: g.L.out(g.L.used), R: g.R.out(g.R.used) }); return g; };
  const mixed = (list) => { const g = stereo(); for (const x of list) addInto(g, x); return g.done(); };
  const times = (sig, gainAt, origin) => { // gainAt(sample) is asked every 64 samples of the song
    const n = sig.L.length, L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0, j; i < n; i = j) {
      const block = Math.floor((origin + i) / 64) * 64, g = gainAt(block); j = Math.min(n, block + 64 - origin);
      for (let x = i; x < j; x++) { L[x] = sig.L[x] * g; R[x] = sig.R[x] * g; }
    }
    return { L, R };
  };
  const partBar = (root, x) => { // the bar as the part's own signals count it
    const sec = root.section; if (!sec) return x;
    const at = x - sec.from; return wraps ? at - Math.floor(Math.max(0, at) / total) * total : at;
  };
  function runChain(chain, sig, origin, name, scope, barFor = (x) => x) {
    if (!chain.length) return sig;
    if (!sig.L.length && linear(chain)) return sig;
    const want = Math.max(sig.L.length, scope.least) + Math.ceil(tailOf(chain, slowestBar()) * SR);
    let y = { L: new Float32Array(want), R: new Float32Array(want) }; y.L.set(sig.L); y.R.set(sig.R);
    const ctx = {
      SR, seed: hash(`${seedNo} ${name}`), t0: origin / SR, barOf, timeOf,
      at: (v, secs) => { const bar = barFor(barOf(Math.max(0, secs))); return v instanceof Signal ? v.at(bar, ctx.seed, time.of) : typeof v === 'function' ? v(bar) : v; },
      key: (who) => scope.key(who),
    };
    for (const fx of chain) y = fx.process(y, ctx);
    let n = y.L.length; while (n > scope.least && Math.abs(y.L[n - 1]) < 1e-5 && Math.abs(y.R[n - 1]) < 1e-5) n--;
    return n === y.L.length ? y : { L: y.L.slice(0, n), R: y.R.slice(0, n) };
  }
  // One stretch of audio starting at sample `origin`: the notes of one window, or (whole) everything from bar 0 to `bars`.
  function scopeOf({ origin, notes, parts, whole, bars, cut, sliced, once }) {
    const memo = new Map(), keep = (key, make) => { let v = memo.get(key); if (v === undefined) memo.set(key, (v = make())); return v; };
    const scope = { origin, least: whole ? sampleOf(bars) : 0, busy: new Set() };
    const fromWhole = (chain) => !whole && (!linear(chain) || (sliced && chain.length > 0));
    const placed = (root) => keep(`placed ${root.index}`, () => {
      const bus = { root, origin, L: new Grow(1024), R: new Grow(1024), SL: new Grow(1024), SR: new Grow(1024) };
      for (const e of notes(root)) place(bus, e);
      return bus;
    });
    const ducks = () => keep('ducks', () => new Map());
    const ducked = (root, sig) => { // duck curves are a function of absolute time, made to the length needed
      if (!roots.some((r) => r.ducks && r.targets.size) || !sig.L.length) return sig;
      let had = ducks().get(root);
      if (!had || had.n < sig.L.length) ducks().set(root, (had = { n: sig.L.length, y: ducking(whole ? 0 : scope.from, whole ? bars : scope.to, origin, sig.L.length).get(root) }));
      if (!had.y) return sig;
      const L = sig.L.slice(), R = sig.R.slice();
      for (let i = 0; i < L.length; i++) { L[i] *= had.y[i]; R[i] *= had.y[i]; }
      return { L, R };
    };
    // the signal of a part after its effects and ducking
    scope.part = (root) => keep(`part ${root.index}`, () => {
      if (fromWhole(root.chain)) return cut((w) => w.part(root));
      const bus = placed(root);
      return ducked(root, runChain(root.chain, { L: bus.L.out(bus.L.used), R: bus.R.out(bus.R.used) }, origin, `part ${root.index}`, scope, (x) => partBar(root, x)));
    });
    // what a part sends to its room
    scope.air = (root) => keep(`air ${root.index}`, () => {
      if (!root.chain.length) { const bus = placed(root); return ducked(root, { L: bus.SL.out(bus.SL.used), R: bus.SR.out(bus.SR.used) }); }
      const y = scope.part(root), end = barOf((origin + y.L.length) / SR), steps = [];
      for (let C = Math.max(0, Math.floor(barOf(origin / SR)) - 16); C <= end + 1; C++) for (const e of eventsOf(root, C)) { // a bar further: its first note may come in early
        const space = root.space ?? hall, lush = !space.old && e.player.sustained && options.room === undefined ? 2.2 : 1;
        steps.push({ at: e.t * SR, v: e.p.room?.v, fixed: room * e.player.send * lush, off: e.off });
      }
      steps.sort((a, b) => a.at - b.at);
      let k = 0;
      return times(y, (i) => {
        while (k + 1 < steps.length && steps[k + 1].at <= i + 64) k++;
        const at = steps[k]; return at ? (at.v ? at.v(barOf(i / SR) - at.off) : at.fixed) / 0.15 : 0;
      }, origin);
    });
    const sentTo = (root, name) => keep(`sent ${root.index} ${name}`, () => { const amount = root.sends.get(name); return times(scope.part(root), (i) => amount(partBar(root, barOf(Math.max(0, i) / SR))), origin); });
    const members = (name) => parts.filter((r) => r.dest === name), senders = (name) => parts.filter((r) => r.sends.has(name));
    const guard = (what, make) => {
      if (scope.busy.has(what)) throw new Error(`The effects key off each other in a circle, at ${what}. A compressor cannot be keyed by something that passes through it`);
      scope.busy.add(what); try { return make(); } finally { scope.busy.delete(what); }
    };
    const poured = new Map(); // once: what has already been added up for a bus
    scope.busIn = (name) => poured.has(name) ? poured.get(name) : mixed([...members(name).map((r) => scope.part(r)), ...senders(name).map((r) => sentTo(r, name))]);
    scope.bus = (name) => keep(`bus ${name}`, () => (fromWhole(buses.get(name)) ? cut((w) => w.bus(name)) : guard(`bus "${name}"`, () => runChain(buses.get(name), scope.busIn(name), origin, `bus ${name}`, scope))));
    scope.wet = (list) => { // one reverb for each space in use
      const spaces = new Map(); for (const r of list) { const k = (r.space ?? hall).key; (spaces.get(k) || spaces.set(k, []).get(k)).push(r); }
      return [...spaces.values()].map((group) => { const air = mixed(group.map((r) => scope.air(r))); return wetOf(air.L, air.R, group[0].space ?? hall); }).filter(Boolean);
    };
    // A full render needs every part only once: add each to where it goes, then let it go, or a long song fills the memory.
    const pour = () => {
      const keyed = new Set([...mainChain, ...roots.flatMap((r) => r.chain), ...[...buses.values()].flat()].map((x) => x.key).filter((k) => typeof k === 'string'));
      const main = stereo(), ins = new Map(busNames.map((n) => [n, stereo()])), airs = new Map();
      for (const r of parts) {
        addInto(r.dest === null ? main : ins.get(r.dest), scope.part(r));
        for (const name of r.sends.keys()) addInto(ins.get(name), sentTo(r, name));
        const space = r.space ?? hall;
        if (!airs.has(space.key)) airs.set(space.key, { space, sum: stereo() });
        addInto(airs.get(space.key).sum, scope.air(r));
        if ([r.id, r.name, r.inst].some((k) => keyed.has(k))) continue;
        for (const k of [`placed ${r.index}`, `part ${r.index}`, `air ${r.index}`, ...[...r.sends.keys()].map((name) => `sent ${r.index} ${name}`)]) memo.delete(k);
        ducks().delete(r);
      }
      for (const [name, sum] of ins) { poured.set(name, sum.done()); ins.delete(name); }
      for (const name of busNames) { addInto(main, scope.bus(name)); if (!keyed.has(name)) { memo.delete(`bus ${name}`); poured.delete(name); } }
      for (const [key, { space, sum }] of airs) { airs.delete(key); const y = sum.done(), wet = wetOf(y.L, y.R, space); if (wet) addInto(main, wet); }
      return main.done();
    };
    scope.premix = () => keep('premix', () => once ? pour() : mixed([...parts.filter((r) => r.dest === null).map((r) => scope.part(r)), ...busNames.map((n) => scope.bus(n)), ...scope.wet(parts)]));
    scope.main = () => keep('main', () => (fromWhole(mainChain) ? cut((w) => w.main()) : runChain(mainChain, scope.premix(), origin, 'main', scope)));
    scope.stems = () => { // the mix before mainfx, shared out: they add up to it
      const out = parts.map((root) => {
        const list = [];
        if (root.dest === null) list.push(scope.part(root));
        else if (linear(buses.get(root.dest))) list.push(runChain(buses.get(root.dest), scope.part(root), origin, `bus ${root.dest}`, scope));
        else list.push(scope.part(root));
        for (const name of root.sends.keys()) if (linear(buses.get(name))) list.push(runChain(buses.get(name), sentTo(root, name), origin, `bus ${name}`, scope));
        return { id: root.id, make: () => mixed([...list, ...scope.wet([root])]) };
      });
      // a compressor or a distortion on a bus cannot be shared out: what the bus did is a stem of its own
      for (const name of busNames) if (!linear(buses.get(name))) out.push({ id: `bus:${name}`, make: () => {
        const routedIn = mixed(members(name).map((r) => scope.part(r)));
        return mixed([scope.bus(name), times(routedIn, () => -1, origin)]);
      } });
      return out;
    };
    // the sidechain of a compressor: a part or a bus by name, lined up with this stretch
    scope.key = (who) => (buses.has(who) ? scope.bus(who) : mixed(audible().filter((r) => [r.id, r.name, r.inst].includes(who)).map((r) => guard(`part "${who}"`, () => scope.part(r)))));
    return scope;
  }
  let wholes = new Map();
  function wholeOf(bars, only) { // everything from the start, kept for as long as this song is
    const key = `${bars} ${audible().map((r) => r.index)} ${only ?? ''}`;
    let w = wholes.get(key);
    if (!w) {
      const list = audible(), kept = new Map();
      w = scopeOf({ origin: 0, whole: true, bars, parts: only ? list.filter((r) => only.includes(r.id)) : list, notes: (root) => { let n = kept.get(root); if (!n) kept.set(root, (n = sounding(root, 0, bars))); return n; } });
      w.from = 0; w.to = bars;
      if (wholes.size > 3) wholes.delete(wholes.keys().next().value);
      wholes.set(key, w);
    }
    return w;
  }
  function wholeOnce() { // the whole song from start to end, keeping nothing
    const w = scopeOf({ origin: 0, whole: true, once: true, bars: total, parts: audible(), notes: (root) => sounding(root, 0, total) });
    w.from = 0; w.to = total;
    return w.main();
  }
  function routedAudio(list, from, to, origin, notes, { nominal, only }) {
    const tail = !nominal && (to === total || (!loop && to > total)); // the last window of the song carries what rings on
    // a loop goes on for ever: the second time round is made, and stands for every time after it
    const bars = loop ? (to <= total ? total : 2 * total) : Math.max(total, Math.ceil(to));
    const parts = only ? list.filter((r) => only.includes(r.id)) : list;
    const cut = (pick) => {
      const whole = wholeOf(bars, only), y = pick(whole), L = new Grow(1024), R = new Grow(1024);
      const put = (a, b, at) => { b = Math.min(b, y.L.length); if (b <= a || at < 0) return; L.room(at + b - a).set(y.L.subarray(a, b), at); R.room(at + b - a).set(y.R.subarray(a, b), at); };
      for (let a = from; a < to - 1e-9; ) {
        const round = loop && a >= bars - 1e-9 ? Math.floor(a / total + 1e-9) - 1 : 0, shift = round * total, b = Math.min(to, loop && round ? (round + 2) * total : loop ? bars : to);
        const begin = sampleOf(a - shift), length = sampleOf(b) - sampleOf(a), at = sampleOf(a) - origin; // a sample more or less than that time round, never a hole
        put(begin, begin + length, at);
        if (b >= to - 1e-9) { L.room(sampleOf(to) - origin); R.room(sampleOf(to) - origin); if (tail) put(begin + length, y.L.length, at + length); }
        a = b;
      }
      return { L: L.out(L.used), R: R.out(R.used) };
    };
    // Long tails make a window slow to work out (a delay rings for a minute), so live playback then cuts those out of the whole too.
    const sliced = nominal && [mainChain, ...list.map((r) => r.chain), ...buses.values()].reduce((s, chain) => s + tailOf(chain, slowestBar()), 0) > 40;
    const scope = scopeOf({ origin, whole: false, parts, notes: (root) => notes[list.indexOf(root)], cut, sliced });
    scope.from = from; scope.to = to;
    const out = scope.main(), stems = mainChain.length ? scope.premix() : null;
    const length = Math.max(out.L.length, stems?.L.length ?? 0, sampleOf(to) - origin);
    const pad = (y) => { const L = new Float32Array(length), R = new Float32Array(length); L.set(y.L.subarray(0, length)); R.set(y.R.subarray(0, length)); return { L, R }; };
    let shares;
    const share = () => (shares ??= scope.stems());
    const ids = [...parts.map((r) => r.id), ...busNames.filter((n) => !linear(buses.get(n))).map((n) => `bus:${n}`)];
    const stemList = ids.map((id, i) => { let made; const make = () => (made ??= pad(share()[i].make())); return { id, get L() { return make().L; }, get R() { return make().R; } }; });
    return { from, ...(nominal && { fromSeconds: origin / SR }), seconds: length / SR, parts: stemList, master: pad(out) };
  }
  let recent;
  // Keep the most recent small window for repeated playback. Returned buffers belong to the caller.
  const copyWindow = ({ from, fromSeconds, seconds, master, parts }) => ({
    ...(fromSeconds !== undefined && { fromSeconds }),
    from, seconds, master: copy(master),
    parts: parts.map((part) => {
      let L, R;
      return { id: part.id, get L() { return (L ??= part.L.slice()); }, get R() { return (R ??= part.R.slice()); } };
    }),
  });
  /** Audio of the events that start in bars [from, to), tails included. It begins at timeOf(from). */
  // pickup clamps early attacks at entry. nominal groups notes by score bar so
  // Studio can cancel the entire next bar, including its pre-roll, on edits.
  function renderBars(from = 0, to = total, options = {}) {
    checkOptions('renderBars', options, ['pickup', 'nominal', 'only']);
    const { pickup = false, nominal = false, only } = options; // only: the ids of the parts to hear, for mute and solo
    span(from, to);
    const list = audible(), chosen = only ? String(only) : '';
    if (recent?.from === from && recent.pickup === pickup && recent.nominal === nominal && recent.chosen === chosen && recent.to === to && list.length === recent.list.length &&
        list.every((root, i) => root === recent.list[i])) return copyWindow(recent.audio);
    recent = undefined;
    const start = timeOf(from);
    let origin = Math.round(start * SR);
    const notes = list.map(root => {
      if (nominal) return window([root], from, to);
      const events = sounding(root, from, to);
      if (pickup) for (const e of window([root], from, to)) {
        if (e.t < e.grid - 1e-9 && barOf(e.t) < from - 1e-9) events.push(e);
      }
      return events;
    });
    if (nominal && !pickup) for (const events of notes) for (const e of events) origin = Math.min(origin, Math.round(e.t * SR));
    const keep = (audio, length) => {
      if (to - from <= 1 && length * (list.length + 1) <= 6_000_000) { recent = { from, to, pickup, nominal, chosen, list, audio }; return copyWindow(audio); }
      return audio;
    };
    if (routed) {
      if (pickup) for (const events of notes) events.forEach((e, i) => { if (e.t < start) events[i] = { ...e, t: start }; });
      const audio = routedAudio(list, from, to, origin, notes, { nominal, only });
      return keep(audio, audio.master.L.length);
    }
    const guess = Math.round(timeOf(to) * SR) - origin;
    let lanes = list.map((root, i) => {
      const bus = { root, origin, L: new Grow(guess), R: new Grow(guess), SL: new Grow(guess), SR: new Grow(guess) };
      for (const e of notes[i]) place(bus, pickup && e.t < start ? { ...e, t: start } : e);
      return bus;
    });
    if (only) lanes = lanes.filter((b) => only.includes(b.root.id));
    const dry = Math.max(Math.round(timeOf(to) * SR) - origin, ...lanes.map((b) => b.L.used)), curves = ducking(from, to, origin, dry);
    for (const b of lanes) { const y = curves.get(b.root); if (y) for (const g of [b.L, b.R, b.SL, b.SR]) for (let i = 0; i < Math.min(g.used, y.length); i++) g.y[i] *= y[i]; }
    const sum = (list, key) => { const out = new Float32Array(dry); for (const b of list) { const y = b[key].y; for (let i = 0; i < b[key].used; i++) out[i] += y[i]; } return out; };
    const spaces = new Map(); for (const b of lanes) { const k = (b.root.space ?? hall).key; (spaces.get(k) || spaces.set(k, []).get(k)).push(b); } // one send bus for each space in use
    const wets = [...spaces.values()].map((list) => wetOf(sum(list, 'SL'), sum(list, 'SR'), list[0].root.space ?? hall)).filter(Boolean);
    const length = Math.max(dry, ...wets.map((w) => w.L.length));
    const master = { L: new Float32Array(length), R: new Float32Array(length) };
    for (const c of ['L', 'R']) { master[c].set(sum(lanes, c)); for (const wet of wets) for (let i = 0; i < wet[c].length; i++) master[c][i] += wet[c][i]; }
    const parts = lanes.map((b) => { // each part with its own share of the room, made only if somebody asks
      let made;
      const make = () => { if (!made) { const w = wetOf(b.SL.out(dry), b.SR.out(dry), b.root.space ?? hall); made = { L: b.L.out(length), R: b.R.out(length) }; if (w) for (const c of ['L', 'R']) for (let i = 0; i < Math.min(length, w[c].length); i++) made[c][i] += w[c][i]; } return made; };
      return { id: b.root.id, get L() { return make().L; }, get R() { return make().R; } };
    });
    const audio = { from, ...(nominal && { fromSeconds: origin / SR }), seconds: length / SR, parts, master };
    return keep(audio, length);
  }

  // ---------- the clip ----------
  let done = null, listed = null;
  const full = () => {
    if (done) return done;
    let { L, R } = routed ? wholeOnce() : renderBars(0, total).master;
    if (loop) { const body = Math.round(timeOf(total) * SR), l = new Float32Array(body), r = new Float32Array(body); for (let i = 0; i < L.length; i++) { l[i % body] += L[i]; r[i % body] += R[i]; } L = l; R = r; }
    return (done = finish(name, { L, R }, { level, meter: 'whole', loop, trim: !loop, master: mastering }));
  };
  const clip = {
    kind: 'music', master: mastering, name, bpm, swing, bars: total, beat: 60 / bpm, loop, key: keys[0].key.name, meter, options,
    get parts() { return roots.map((r) => ({ id: r.id, name: r.name, label: r.label ?? r.name, viz: r.viz, inst: r.inst, color: r.color, drum: r.drum, mute: r.mute, solo: r.solo })); },
    routed, buses: busNames,
    get visuals() { return roots.filter((r) => r.viz).map((r) => ({ part: r.id, label: r.label ?? r.name, color: r.color, ...r.viz })); },
    query, renderBars, timeOf, barOf,
    with: (more) => jam({ ...options, ...more }, code),
    get events() { return (listed ??= query(0, total).map((e) => ({ ...e, beat: +((e.bar - Math.floor(e.bar)) * meter).toFixed(3) }))); },
    get L() { return full().L; }, get R() { return full().R; },
    get seconds() { return done ? done.seconds : loop ? +timeOf(total).toFixed(3) : full().seconds; },
    get peak() { return full().peak; }, get level() { return full().level; }, get squash() { return full().squash; }, get gain() { return full().gain; },
  };
  if (sections.length) clip.sections = sections.map((s) => ({ name: s.name, from: s.from, bars: s.bars, t: +timeOf(s.from).toFixed(3) }));
  return clip;
}
