// A synthesiser from scratch, written as data. makePatch(spec) -> (s, n) => void, the same shape as the instruments in synths.js.
// Oscillators are read from band-limited tables; FM and hard sync run oversampled; the ladder filter runs at 2x.
// Modulation is worked out once every 32 samples and interpolated; the loudness envelope runs every sample.
// n may carry: bar (where the note starts), barSecs (seconds in a bar), knob(name, t) -> a new value for a macro or a
// control path, t in seconds from the start of the note (undefined = keep the patch's own), and slide/vib/swell
// (slide: this note minus the one it glides from, in semitones).
//
// osc: wave (sine triangle saw square pulse, or harmonic strengths), to + morph 0..1, width, tune (semitones), cents, ratio,
//   hz (fixed pitch), level, pan, unison 1..16, detune (cents from the middle to the outermost copy), spread 0..1,
//   phase 'free' | 0..1, fm { from, amount (radians) }, sync (master's number), direct (skips the filters).
// noise: color, level, spread, direct.  filter, filter2: type, cutoff (Hz), res 0..1, drive 0..1, key (octaves per octave
//   from C4), vel 0..1 (up to 4 octaves darker when soft); formant takes vowel, to, morph instead of cutoff.
// env: [attack s, decay s (to the sustain level), sustain 0..1, release s (to -60 dB), delay s]. lfo: wave, rate (Hz, or
//   turns per bar with sync), sync, phase (turns), delay, fade (s).  mod: { from, to, amount, via (a second source that
//   multiplies) }: octaves for cutoff, semitones for tune, added for everything else.  velocity 0..1, key in octaves from C4,
//   random -1..1 per note, time in seconds.  drive 0..1, gain, pan, glide (s), mono, level (LUFS a note is set to).
import { SR, TAU, clamp, checkOptions, hash, rng } from './dsp.js';
import { PATCHES } from './patches.js';

const N = 4096, MASK = N - 1, TOP = 19000, B = 32;
const SINE = Float32Array.from({ length: N + 1 }, (_, i) => Math.sin((TAU * i) / N));
const WAVES = ['sine', 'triangle', 'saw', 'square', 'pulse'];
const COLORS = ['white', 'pink', 'brown'];
const FILTERS = ['low', 'high', 'band', 'notch', 'ladder', 'comb', 'formant'];
const LFOS = ['sine', 'triangle', 'saw', 'down', 'square', 'random', 'smooth'];
const VOWELS = { // [Hz, level] of three mouth resonances
  ah: [[730, 1], [1090, 0.6], [2450, 0.12]], eh: [[530, 1], [1850, 0.5], [2500, 0.25]], ee: [[270, 0.7], [2300, 0.9], [3000, 0.5]],
  oh: [[500, 1], [850, 0.55], [2450, 0.08]], oo: [[300, 1], [750, 0.3], [2300, 0.04]],
};
const BUILT = ['velocity', 'key', 'random', 'time'];
const TOPKEYS = ['from', 'osc', 'noise', 'filter', 'filter2', 'route', 'env', 'lfo', 'mod', 'macros', 'drive', 'glide', 'mono', 'level', 'gain', 'pan'];

// ---------- checking ----------
const bad = (where, value, want) => { throw new RangeError(`patch: ${where} must be ${want}, got ${show(value)}`); };
const show = (v) => (typeof v === 'function' ? 'a function' : JSON.stringify(v) ?? String(v));
const num = (where, v, lo, hi, d) => { if (v === undefined) return d; if (!(typeof v === 'number' && v >= lo && v <= hi)) bad(where, v, `a number from ${lo} to ${hi}`); return v; };
const one = (where, v, list, d) => { if (v === undefined) return d; if (!list.includes(v)) bad(where, v, `one of ${list.join(', ')}`); return v; };
const flag = (where, v, d) => { if (v === undefined) return d; if (typeof v !== 'boolean') bad(where, v, 'true or false'); return v; };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && [Object.prototype, null].includes(Object.getPrototypeOf(v));
const obj = (where, v, keys) => { if (!isObj(v)) bad(where, v, `an object with ${keys ? keys.join(', ') : 'named entries'}`); if (keys) checkOptions(`patch: ${where}`, v, keys); return v; };

/** Deep merge for `from`: objects merge key by key, everything else (arrays too) replaces. `osc` may be { 1: {...} } to change one oscillator. */
export function mergeSpec(base, over) {
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const was = out[k];
    if (k === 'osc' && isObj(v) && Array.isArray(was)) {
      const list = was.slice();
      for (const [i, o] of Object.entries(v)) {
        if (!(/^\d+$/.test(i) && +i <= list.length)) bad('osc index', i, `0 to ${list.length}`);
        list[+i] = list[+i] ? mergeSpec(list[+i], o) : o;
      }
      out[k] = list;
    } else if (isObj(v) && isObj(was)) {
      const kept = { ...was };
      if ((k === 'filter' || k === 'filter2') && v.type && v.type !== kept.type) { delete kept.vowel; delete kept.to; delete kept.morph; }
      out[k] = mergeSpec(kept, v);
    } else out[k] = v;
  }
  // a filter that is no longer a formant has no mouth left to move
  for (const at of ['filter', 'filter2']) if (base[at]?.type === 'formant' && out[at]?.type !== 'formant' && over.mod === undefined && out.mod) out.mod = out.mod.filter((m) => m.to !== `${at}.morph`);
  return out;
}
function resolve(spec, seen = []) {
  if (!isObj(spec)) bad('the spec', spec, 'an object like { osc: [...] }');
  if (spec.from === undefined) return spec;
  const { from, ...rest } = spec;
  if (!Object.hasOwn(PATCHES, from)) bad('from', from, `a patch name: ${Object.keys(PATCHES).join(', ')}`);
  if (seen.includes(from)) bad('from', from, 'a patch that does not extend itself');
  return mergeSpec(resolve(PATCHES[from], [...seen, from]), rest);
}

const harmonics = (where, a) => {
  if (!Array.isArray(a) || !a.length || a.length > 256 || a.some((x) => !Number.isFinite(x)) || !a.some((x) => x)) bad(where, a, 'a list of 1 to 256 harmonic strengths, not all zero');
  return userWave(a);
};
function parseOsc(o, i, count) {
  const at = `osc.${i}`;
  obj(at, o, ['wave', 'to', 'morph', 'width', 'tune', 'cents', 'ratio', 'hz', 'level', 'pan', 'unison', 'detune', 'spread', 'phase', 'fm', 'sync', 'direct']);
  const wave = o.wave ?? 'saw', user = Array.isArray(wave);
  if (!user && !WAVES.includes(wave)) bad(`${at}.wave`, wave, `one of ${WAVES.join(', ')}, or a list of harmonic strengths`);
  if (o.to !== undefined && !user) bad(`${at}.to`, o.to, 'used only when wave is a list of harmonics');
  if (o.morph !== undefined && o.to === undefined) bad(`${at}.morph`, o.morph, 'used only with a `to` list');
  if (o.width !== undefined && wave !== 'pulse') bad(`${at}.width`, o.width, `used only with wave 'pulse' (this one is ${show(wave)})`);
  const unison = num(`${at}.unison`, o.unison, 1, 16, 1);
  if (!Number.isInteger(unison)) bad(`${at}.unison`, unison, 'a whole number from 1 to 16');
  const phase = o.phase ?? 'free';
  if (phase !== 'free') num(`${at}.phase`, phase, 0, 1);
  let fm = null;
  if (o.fm !== undefined) {
    obj(`${at}.fm`, o.fm, ['from', 'amount']);
    const from = o.fm.from ?? i;
    if (!(Number.isInteger(from) && from >= 0 && from < count)) bad(`${at}.fm.from`, from, `an oscillator number from 0 to ${count - 1}`);
    fm = { from, amount: num(`${at}.fm.amount`, o.fm.amount, 0, 32, 1) };
  }
  if (o.sync !== undefined && !(Number.isInteger(o.sync) && o.sync >= 0 && o.sync < count && o.sync !== i)) bad(`${at}.sync`, o.sync, `the number of another oscillator (0 to ${count - 1})`);
  return {
    kind: user ? 'user' : wave, a: user ? harmonics(`${at}.wave`, wave) : null, b: o.to !== undefined ? harmonics(`${at}.to`, o.to) : null,
    morph: num(`${at}.morph`, o.morph, 0, 1, 0), width: num(`${at}.width`, o.width, 0.02, 0.98, 0.25),
    tune: num(`${at}.tune`, o.tune, -96, 96, 0), cents: num(`${at}.cents`, o.cents, -1200, 1200, 0), ratio: num(`${at}.ratio`, o.ratio, 0.01, 64, 1),
    hz: num(`${at}.hz`, o.hz, 1, TOP, 0), level: num(`${at}.level`, o.level, 0, 4, 1), pan: num(`${at}.pan`, o.pan, -1, 1, 0),
    unison, detune: num(`${at}.detune`, o.detune, 0, 200, 15), spread: num(`${at}.spread`, o.spread, 0, 1, 0.8), phase, fm, sync: o.sync ?? null, direct: flag(`${at}.direct`, o.direct, false),
  };
}
function parseFilter(at, f) {
  obj(at, f, ['type', 'cutoff', 'res', 'drive', 'key', 'vel', 'vowel', 'to', 'morph']);
  const type = one(`${at}.type`, f.type, FILTERS, 'low');
  if (type !== 'formant') for (const k of ['vowel', 'to', 'morph']) if (f[k] !== undefined) bad(`${at}.${k}`, f[k], `used only with type 'formant' (this one is '${type}')`);
  if (type === 'formant' && f.cutoff !== undefined) bad(`${at}.cutoff`, f.cutoff, "left out for a formant filter (use vowel, to and morph; modulate cutoff to shift the whole mouth)");
  const vowel = one(`${at}.vowel`, f.vowel, Object.keys(VOWELS), 'ah');
  return {
    type, vowel, to: one(`${at}.to`, f.to, Object.keys(VOWELS), vowel), morph: num(`${at}.morph`, f.morph, 0, 1, 0),
    cutoff: num(`${at}.cutoff`, f.cutoff, 20, 20000, type === 'formant' ? 1000 : type === 'high' ? 200 : 2000), res: num(`${at}.res`, f.res, 0, 1, 0.1),
    drive: num(`${at}.drive`, f.drive, 0, 1, 0), key: num(`${at}.key`, f.key, -1, 2, 0), vel: num(`${at}.vel`, f.vel, 0, 1, 0),
  };
}
const parseEnv = (at, e) => {
  if (!Array.isArray(e) || e.length < 4 || e.length > 5) bad(at, e, '[attack, decay, sustain, release] or [attack, decay, sustain, release, delay]');
  const names = ['attack', 'decay', 'sustain', 'release', 'delay'];
  const [a, d, s, r, wait = 0] = e.map((v, i) => num(`${at} ${names[i]}`, v, 0, i === 2 ? 1 : 60));
  return { a, d, s, r, wait };
};

function parse(raw) {
  const spec = resolve(raw);
  obj('the spec', spec, TOPKEYS);
  if ((spec.osc !== undefined && !Array.isArray(spec.osc)) || spec.osc?.length > 6 || (!spec.osc?.length && !spec.noise)) bad('osc', spec.osc, 'a list of 1 to 6 oscillators');
  const P = { osc: (spec.osc ?? []).map((o, i, all) => parseOsc(o, i, all.length)) };
  const visit = (i, seen) => { const f = P.osc[i].fm; if (!f || f.from === i) return; if (seen.includes(f.from)) bad(`osc.${i}.fm.from`, f.from, 'free of loops (only an oscillator may feed itself)'); visit(f.from, [...seen, f.from]); };
  P.osc.forEach((_, i) => visit(i, [i]));
  P.noise = null;
  if (spec.noise !== undefined) {
    obj('noise', spec.noise, ['color', 'level', 'spread', 'direct']);
    P.noise = { color: one('noise.color', spec.noise.color, COLORS, 'white'), level: num('noise.level', spec.noise.level, 0, 4, 0.2), spread: num('noise.spread', spec.noise.spread, 0, 1, 0), direct: flag('noise.direct', spec.noise.direct, false) };
  }
  P.filter = spec.filter === undefined ? null : parseFilter('filter', spec.filter);
  P.filter2 = spec.filter2 === undefined ? null : parseFilter('filter2', spec.filter2);
  P.route = one('route', spec.route, ['series', 'parallel'], 'series');
  if (spec.route === 'parallel' && !(P.filter && P.filter2)) bad('route', spec.route, "'parallel' only with both filter and filter2");
  P.env = { amp: { a: 0.005, d: 0.1, s: 1, r: 0.1, wait: 0 } };
  for (const [k, v] of Object.entries(obj('env', spec.env ?? {}))) P.env[k] = parseEnv(`env.${k}`, v);
  P.lfo = {};
  for (const [k, v] of Object.entries(obj('lfo', spec.lfo ?? {}))) {
    const at = `lfo.${k}`;
    obj(at, v, ['wave', 'rate', 'sync', 'phase', 'delay', 'fade']);
    P.lfo[k] = { wave: one(`${at}.wave`, v.wave, LFOS, 'sine'), rate: num(`${at}.rate`, v.rate, 0, 200, 1), sync: flag(`${at}.sync`, v.sync, false), phase: num(`${at}.phase`, v.phase, 0, 1, 0), delay: num(`${at}.delay`, v.delay, 0, 60, 0), fade: num(`${at}.fade`, v.fade, 0, 60, 0) };
  }
  P.macros = {};
  for (const [k, v] of Object.entries(obj('macros', spec.macros ?? {}))) { if (k.includes('.')) bad('macro name', k, 'a word without dots'); P.macros[k] = num(`macros.${k}`, v, -1e6, 1e6); }
  const names = [...BUILT, ...Object.keys(P.env), ...Object.keys(P.lfo), ...Object.keys(P.macros)];
  const twice = names.find((x, i) => names.indexOf(x) !== i);
  if (twice) bad('the name', twice, `used once: envelopes, lfos and macros share their names with ${BUILT.join(', ')}`);
  P.drive = num('drive', spec.drive, 0, 1, 0); P.pan = num('pan', spec.pan, -1, 1, 0); P.gain = num('gain', spec.gain, 0, 4, 1);
  P.glide = num('glide', spec.glide, 0, 10, 0); P.mono = flag('mono', spec.mono, false); P.level = num('level', spec.level, -60, 0, -20);

  // every control that can be moved: path -> [its own value, lowest, highest, counted in octaves]
  const D = P.dests = new Map(), dest = (path, base, lo, hi, oct = false) => D.set(path, [base, lo, hi, oct]);
  dest('tune', 0, -96, 96); dest('amp', 1, 0, 8); dest('pan', P.pan, -1, 1); dest('drive', P.drive, 0, 1);
  if (P.noise) dest('noise.level', P.noise.level, 0, 4);
  P.osc.forEach((o, i) => {
    const at = `osc.${i}.`;
    dest(`${at}tune`, o.tune, -120, 120); dest(`${at}level`, o.level, 0, 4); dest(`${at}pan`, o.pan, -1, 1);
    if (o.unison > 1) dest(`${at}detune`, o.detune, 0, 400);
    if (o.kind === 'pulse') dest(`${at}width`, o.width, 0.02, 0.98);
    if (o.b) dest(`${at}morph`, o.morph, 0, 1);
    if (o.fm) dest(`${at}fm`, o.fm.amount, 0, 32);
  });
  for (const at of ['filter', 'filter2']) {
    const f = P[at]; if (!f) continue;
    dest(`${at}.cutoff`, f.cutoff, 20, 20000, true); dest(`${at}.res`, f.res, 0, 1); dest(`${at}.drive`, f.drive, 0, 1);
    if (f.type === 'formant') dest(`${at}.morph`, f.morph, 0, 1);
  }
  for (const [k, l] of Object.entries(P.lfo)) { dest(`lfo.${k}.rate`, l.rate, 0, 400); dest(`lfo.${k}.depth`, 1, 0, 16); }

  if (spec.mod !== undefined && !Array.isArray(spec.mod)) bad('mod', spec.mod, 'a list of { from, to, amount }');
  P.mod = new Map(); // destination -> [{ from, via, amount }]
  (spec.mod ?? []).forEach((m, i) => {
    obj(`mod[${i}]`, m, ['from', 'to', 'amount', 'via']);
    for (const k of ['from', 'via']) if ((k === 'from' || m[k] !== undefined) && !names.includes(m[k])) bad(`mod[${i}].${k}`, m[k], `a source: ${names.join(', ')}`);
    if (!D.has(m.to)) bad(`mod[${i}].to`, m.to, `a path in this patch: ${[...D.keys()].join(', ')}`);
    if (!P.mod.has(m.to)) P.mod.set(m.to, []);
    P.mod.get(m.to).push({ from: m.from, via: m.via, amount: num(`mod[${i}].amount`, m.amount, -20000, 20000, 1) });
  });
  const uses = (from, seen) => { // an lfo must not end up moving its own speed
    for (const k of ['rate', 'depth']) for (const m of P.mod.get(`lfo.${from}.${k}`) ?? []) for (const x of [m.from, m.via]) if (x && P.lfo[x]) { if (seen.includes(x)) bad('mod', `${x} -> lfo.${from}.${k}`, 'free of loops between lfos'); uses(x, [...seen, x]); }
  };
  Object.keys(P.lfo).forEach((k) => uses(k, [k]));
  P.spec = spec;
  return P;
}

// ---------- tables ----------
const USER = new Map(), TABLES = new Map();
function userWave(a) {
  const key = a.join(',');
  let w = USER.get(key);
  if (!w) { const full = sum(a, a.length); let top = 0; for (const x of full) top = Math.max(top, Math.abs(x)); USER.set(key, (w = { key, amps: a.map((x) => (x * 0.95) / top) })); }
  return w;
}
function sum(amps, h) {
  const t = new Float32Array(N + 1);
  for (let k = 1; k <= h; k++) { const a = amps[k - 1]; if (a) for (let i = 0, j = 0; i < N; i++, j = (j + k) & MASK) t[i] += a * SINE[j]; }
  t[N] = t[0]; return t;
}
const SHAPE = { saw: (k) => (k & 1 ? 0.6 : -0.6) / k, square: (k) => (k & 1 ? 0.9 / k : 0), triangle: (k) => (k & 1 ? (k & 2 ? -0.8 : 0.8) / (k * k) : 0) };
function table(wave, f) { // wave: 'saw' 'square' 'triangle' or a user wave. Only the harmonics that fit below the hearing limit at f Hz
  let h = Math.min(800, Math.floor(TOP / Math.max(f, 1)));
  if (h < 1) h = 1;
  if (h > 24) h = Math.floor(24 * 1.12 ** Math.floor(Math.log(h / 24) / Math.log(1.12)));
  const user = typeof wave !== 'string';
  if (user && h > wave.amps.length) h = wave.amps.length;
  let set = TABLES.get(user ? wave.key : wave);
  if (!set) TABLES.set(user ? wave.key : wave, (set = []));
  return set[h] ?? (set[h] = user ? sum(wave.amps, h) : sum(Array.from({ length: h }, (_, i) => SHAPE[wave](i + 1)), h));
}

// ---------- 2x up and down: a half-band filter that adds no delay ----------
const HALF = 12;
const HB = (() => {
  const i0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 30; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; };
  const c = Float64Array.from({ length: HALF }, (_, j) => { const n = 2 * j + 1, u = n / (2 * HALF); return (Math.sin((Math.PI * n) / 2) / (Math.PI * n)) * (i0(8 * Math.sqrt(1 - u * u)) / i0(8)); });
  const total = 2 * c.reduce((a, b) => a + b, 0);
  return c.map((x) => (x * 0.5) / total);
})();
function down(x) {
  const n = x.length >> 1, y = new Float32Array(n), edge = HALF;
  for (let m = 0; m < n; m++) {
    const c = 2 * m; let s = 0.5 * x[c];
    if (m >= edge && m < n - edge) for (let j = 0; j < HALF; j++) s += HB[j] * (x[c - 2 * j - 1] + x[c + 2 * j + 1]);
    else for (let j = 0; j < HALF; j++) s += HB[j] * ((x[c - 2 * j - 1] || 0) + (x[c + 2 * j + 1] || 0));
    y[m] = s;
  }
  return y;
}
function up(x) {
  const n = x.length, y = new Float32Array(2 * n);
  for (let m = 0; m < n; m++) {
    let s = 0;
    if (m >= HALF && m < n - HALF) for (let j = 0; j < HALF; j++) s += HB[j] * (x[m - j] + x[m + 1 + j]);
    else for (let j = 0; j < HALF; j++) s += HB[j] * ((x[m - j] || 0) + (x[m + 1 + j] || 0));
    y[2 * m] = x[m]; y[2 * m + 1] = 2 * s;
  }
  return y;
}

// ---------- envelopes and lfos ----------
function envAt(e, t, off) { // level at t seconds, for a note let go at `off`
  const x = (t < off ? t : off) - e.wait;
  let v = 0;
  if (x >= 0) v = x < e.a ? x / e.a : e.d > 0 ? e.s + (1 - e.s) * Math.exp((-5 * (x - e.a)) / e.d) : e.s;
  if (t <= off) return v;
  return e.r > 0 ? v * Math.exp((-6.9 * (t - off)) / e.r) : 0;
}
const chance = (seed, i) => { let a = (seed + Math.imul(i | 0, 0x9e3779b1)) | 0; a = Math.imul(a ^ (a >>> 16), 0x85ebca6b); a = Math.imul(a ^ (a >>> 13), 0xc2b2ae35); return (((a ^ (a >>> 16)) >>> 0) / 4294967296) * 2 - 1; };
function lfoAt(wave, x, seed) { // x in turns; -1..1
  const i = Math.floor(x), p = x - i;
  switch (wave) {
    case 'sine': return Math.sin(TAU * p);
    case 'triangle': return p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4;
    case 'saw': return 2 * p - 1;
    case 'down': return 1 - 2 * p;
    case 'square': return p < 0.5 ? 1 : -1;
    case 'random': return chance(seed, i);
    default: { const a = chance(seed, i), u = p * p * (3 - 2 * p); return a + (chance(seed, i + 1) - a) * u; }
  }
}

// ---------- soft clipping at 2x ----------
function saturate(y, k) { // k: a block curve of drive 0..1
  const hi = up(y), n = hi.length;
  for (let b = 0, i = 0; i < n; b++) {
    const g0 = 1 + 9 * k[b], g1 = 1 + 9 * k[b + 1], step = (g1 - g0) / (2 * B), wet0 = Math.min(1, k[b] * 8);
    let g = g0;
    for (const end = Math.min(n, i + 2 * B); i < end; i++, g += step) { const x = hi[i]; hi[i] = x + wet0 * (Math.tanh(x * g) / Math.tanh(g) - x); }
  }
  y.set(down(hi));
}

// ---------- filters. c: cutoff in Hz, q: resonance 0..1, both as block curves ----------
function svf(y, type, c, q) {
  let a = 0, b = 0;
  const n = y.length;
  const G = (i) => Math.tan((Math.PI * c[i]) / SR), K = (i) => 1 / (0.707 * 42 ** q[i]);
  for (let j = 0, i = 0; i < n; j++) {
    let g = G(j), k = K(j);
    const dg = (G(j + 1) - g) / B, dk = (K(j + 1) - k) / B;
    for (const end = Math.min(n, i + B); i < end; i++, g += dg, k += dk) {
      const x = y[i], hi = (x - b - (g + k) * a) / (1 + g * (g + k)), bp = g * hi + a, lp = g * bp + b;
      a = 2 * bp - a; b = 2 * lp - b;
      y[i] = type === 'low' ? lp : type === 'high' ? hi : type === 'band' ? bp * k : x - k * bp;
    }
  }
}
function ladder(y, c, q, drv) { // four poles with a saturating feedback loop, at twice the rate
  const hi = up(y), n = hi.length, G = (i) => { const g = Math.tan((Math.PI * c[i]) / (2 * SR)); return g / (1 + g); };
  let s1 = 0, s2 = 0, s3 = 0, s4 = 0;
  for (let j = 0, i = 0; i < n; j++) {
    let g = G(j), k = 4.3 * q[j], d = 1 + 7 * drv[j];
    const dg = (G(j + 1) - g) / (2 * B), dk = (4.3 * q[j + 1] - k) / (2 * B), dd = (1 + 7 * drv[j + 1] - d) / (2 * B);
    for (const end = Math.min(n, i + 2 * B); i < end; i++, g += dg, k += dk, d += dd) {
      const g2 = g * g, S = (1 - g) * (g2 * g * s1 + g2 * s2 + g * s3 + s4);
      let u = (hi[i] * 0.6 * d * (1 + 0.25 * k) - k * S) / (1 + k * g2 * g2);
      u = u >= 3 ? 1 : u <= -3 ? -1 : (u * (27 + u * u)) / (27 + 9 * u * u);
      let v = (u - s1) * g; const y1 = v + s1; s1 = y1 + v;
      v = (y1 - s2) * g; const y2 = v + s2; s2 = y2 + v;
      v = (y2 - s3) * g; const y3 = v + s3; s3 = y3 + v;
      v = (y3 - s4) * g; const y4 = v + s4; s4 = y4 + v;
      hi[i] = y4 / (0.6 * Math.sqrt(d));
    }
  }
  y.set(down(hi));
}
function comb(y, c, q) { // a short echo tuned to the cutoff
  const size = Math.ceil(SR / 20) + 4, line = new Float32Array(size), n = y.length;
  for (let j = 0, i = 0, w = 0; i < n; j++) {
    let d = SR / c[j], fb = 0.97 * q[j];
    const dd = (SR / c[j + 1] - d) / B, df = (0.97 * q[j + 1] - fb) / B;
    for (const end = Math.min(n, i + B); i < end; i++, d += dd, fb += df) {
      let r = w - d; if (r < 0) r += size;
      const k = r | 0, a = line[k], old = a + (line[k + 1 === size ? 0 : k + 1] - a) * (r - k), v = y[i] + fb * old;
      line[w] = v; y[i] = v * (1 - 0.6 * fb); if (++w === size) w = 0;
    }
  }
}
function formant(y, f, c, q, morph) { // three resonances that move from one vowel to another; cutoff / 1000 shifts them all
  const src = y.slice(), from = VOWELS[f.vowel], to = VOWELS[f.to], m = c.length;
  y.fill(0);
  for (let band = 0; band < 3; band++) {
    const hz = new Float64Array(m), gain = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const u = morph[i];
      hz[i] = clamp(from[band][0] * (to[band][0] / from[band][0]) ** u * (c[i] / 1000), 20, 20000);
      gain[i] = from[band][1] + (to[band][1] - from[band][1]) * u;
    }
    let a = 0, b = 0;
    for (let j = 0, i = 0; i < src.length; j++) {
      let g = Math.tan((Math.PI * hz[j]) / SR), v = gain[j];
      const dg = (Math.tan((Math.PI * hz[j + 1]) / SR) - g) / B, dv = (gain[j + 1] - v) / B, k = 1 / ((5 + 15 * q[j]) * (1 + 0.5 * band));
      for (const end = Math.min(src.length, i + B); i < end; i++, g += dg, v += dv) {
        const hp = (src[i] - b - (g + k) * a) / (1 + g * (g + k)), bp = g * hp + a, lp = g * bp + b;
        a = 2 * bp - a; b = 2 * lp - b;
        y[i] += 2.5 * v * k * bp;
      }
    }
  }
}

// ---------- one note ----------
function render(P, s, n) {
  const k = s.k, R = s.R;
  const note = n.note ?? (n.hz ? 69 + 12 * Math.log2(n.hz / 440) : 60);
  const hz = n.hz ?? 440 * 2 ** ((note - 69) / 12);
  const secs = Math.max(0.005, n.secs ?? 0.5), vel = clamp(n.vel ?? 0.8, 0, 1);
  const amp = { ...P.env.amp, a: Math.max(0.0015, P.env.amp.a * k.attack), r: Math.max(0.004, P.env.amp.r) };
  const layer = s.new(Math.min(120, secs + amp.r + 0.005));
  const len = layer.y.length, dt = 1 / SR / k.time, m = Math.ceil(len / B) + 2, off = secs;
  const bar0 = n.bar ?? 0, barSecs = n.barSecs ?? 2;
  const knob = typeof n.knob === 'function' ? n.knob : null;
  const random = R() * 2 - 1, seed = (R() * 2 ** 32) >>> 0;

  const curves = new Map(), sources = new Map();
  const fill = (v) => new Float64Array(m).fill(v);
  function control(path) { // the value of a control, once a block
    let c = curves.get(path);
    if (c) return c;
    const [base, lo, hi, oct] = P.dests.get(path);
    c = new Float64Array(m);
    for (let i = 0; i < m; i++) c[i] = (knob ? knob(path, i * B * dt) : undefined) ?? base;
    const mods = P.mod.get(path);
    if (mods) {
      const add = new Float64Array(m);
      for (const { from, via, amount } of mods) {
        const x = source(from), w = via ? source(via) : null;
        for (let i = 0; i < m; i++) add[i] += amount * x[i] * (w ? w[i] : 1);
      }
      for (let i = 0; i < m; i++) c[i] = oct ? c[i] * 2 ** add[i] : c[i] + add[i];
    }
    for (let i = 0; i < m; i++) { const v = c[i]; c[i] = v > hi ? hi : v >= lo ? v : lo; }
    curves.set(path, c);
    return c;
  }
  function source(name) {
    let c = sources.get(name);
    if (c) return c;
    if (name === 'velocity') c = fill(vel);
    else if (name === 'key') c = fill((note - 60) / 12);
    else if (name === 'random') c = fill(random);
    else if (name === 'time') c = Float64Array.from({ length: m }, (_, i) => i * B * dt);
    else if (name in P.macros) { c = new Float64Array(m); for (let i = 0; i < m; i++) c[i] = (knob ? knob(name, i * B * dt) : undefined) ?? P.macros[name]; }
    else if (name in P.env) { const e = P.env[name]; c = Float64Array.from({ length: m }, (_, i) => envAt(e, i * B * dt, off)); }
    else {
      const l = P.lfo[name], rate = control(`lfo.${name}.rate`), depth = control(`lfo.${name}.depth`);
      const own = l.sync ? hash(name) : (seed ^ hash(name)) >>> 0;
      c = new Float64Array(m);
      let x = l.phase + (l.sync ? bar0 * rate[0] : 0);
      for (let i = 0; i < m; i++) {
        const t = i * B * dt, grow = t < l.delay ? 0 : l.fade ? Math.min(1, (t - l.delay) / l.fade) : 1;
        c[i] = grow * depth[i] * lfoAt(l.wave, x + 1e-9, own);
        x += (rate[i] * B * dt) / (l.sync ? barSecs : 1);
      }
    }
    sources.set(name, c);
    return c;
  }

  // the pitch every oscillator shares, in semitones away from the note
  const slide = n.slide || 0, glide = Math.min(P.glide || 0.09, secs), vib = n.vib || 0, bend = control('tune'), shared = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const t = i * B * dt;
    let st = bend[i];
    if (slide) { const u = clamp(t / glide, 0, 1); st += slide * (u * u * (3 - 2 * u) - 1); }
    if (vib) st += 0.35 * vib * clamp((t - Math.min(0.4, secs * 0.35)) / 0.5, 0, 1) * Math.sin(TAU * 5.3 * t);
    shared[i] = st;
  }
  const freqs = [], freq = (i) => {
    if (freqs[i]) return freqs[i];
    const o = P.osc[i], tune = control(`osc.${i}.tune`), f = new Float64Array(m), base = (o.hz || hz) * o.ratio * 2 ** (o.cents / 1200) * k.pitch;
    for (let j = 0; j < m; j++) f[j] = base * 2 ** ((tune[j] + shared[j]) / 12);
    return (freqs[i] = f);
  };

  // one voice of one oscillator into out, at `os` times the sample rate. r: its own detune, phase: where it starts
  function wave(out, i, os, r, phase) {
    const o = P.osc[i], f = freq(i), rate = SR * os, block = B * os, count = out.length;
    const pulse = o.kind === 'pulse', sine = o.kind === 'sine';
    const morph = o.b ? control(`osc.${i}.morph`) : null, width = pulse ? control(`osc.${i}.width`) : null;
    let index = null, mod = null, self = false;
    if (o.fm) { index = control(`osc.${i}.fm`); self = o.fm.from === i; if (!self) mod = modulator(o.fm.from, os); }
    const master = o.sync === null ? null : freq(o.sync);
    const tab = o.kind === 'user' ? o.a : pulse ? 'saw' : o.kind;
    const plain = !pulse && !morph && !index && !master;
    let p = phase - Math.floor(phase), pm = 0, y1 = 0, y2 = 0;
    for (let j = 0, x = 0; x < count; j++) {
      let d = (f[j] * r) / rate;
      const next = (f[j + 1] * r) / rate, dd = (next - d) / block, high = Math.max(d, next) * rate, end = Math.min(count, x + block);
      if (!(high < TOP * 1.05)) { p += (d + next) * 0.5 * block; p -= Math.floor(p); x = end; continue; }
      const A = sine ? SINE : table(tab, high);
      if (plain) {
        for (; x < end; x++) {
          const at = p * N, a = at | 0;
          out[x] = A[a] + (A[a + 1] - A[a]) * (at - a);
          p += d; d += dd; if (p >= 1) p -= 1;
        }
        continue;
      }
      const Bt = morph ? table(o.b, high) : null;
      let mix = morph ? morph[j] : 0, w = width ? width[j] : 0, I = index ? index[j] : 0;
      const dmix = morph ? (morph[j + 1] - mix) / block : 0, dw = width ? (width[j + 1] - w) / block : 0;
      let dI = 0;
      if (index) {
        // hold the depth down where the sidebands would fold back into what can be heard
        const most = self ? Math.max(0.2, 1400 / Math.max(high, 1)) : Math.max(0, 50000 / Math.max(freq(o.fm.from)[j], 1) - 3);
        I = Math.min(I, most); dI = (Math.min(index[j + 1], most) - I) / block;
      }
      const dm = master ? (master[j] * r) / rate : 0;
      for (; x < end; x++) {
        let q = p;
        if (index) { q += (I / TAU) * (self ? (y1 + y2) * 0.5 : mod[x]); q -= Math.floor(q); I += dI; }
        let at = q * N, a = at | 0, v = A[a & MASK] + (A[(a & MASK) + 1] - A[a & MASK]) * (at - a);
        if (Bt) { v += (Bt[a & MASK] + (Bt[(a & MASK) + 1] - Bt[a & MASK]) * (at - a) - v) * mix; mix += dmix; }
        if (pulse) { const at2 = at + w * N, b = at2 | 0, c = b & MASK; v -= A[c] + (A[c + 1] - A[c]) * (at2 - b); w += dw; }
        out[x] += v;
        y2 = y1; y1 = v;
        p += d; d += dd; if (p >= 1) p -= Math.floor(p);
        if (master) {
          pm += dm;
          if (pm >= 1) { // the master has come round: start again, and round the step it makes
            pm -= 1;
            const since = Math.min(0.999999, pm / dm);
            const before = p - since * d, after = since * d;
            const jump = sample(A, Bt, mix, pulse ? w : -1, 0) - sample(A, Bt, mix, pulse ? w : -1, before - Math.floor(before));
            p = after - Math.floor(after);
            out[x] += jump * since * since * 0.5;
            // the sample on the far side of the step is the next one
            if (x + 1 < count) out[x + 1] -= jump * (1 - since) * (1 - since) * 0.5;
          }
        }
      }
    }
  }
  function sample(A, Bt, mix, w, q) {
    const at = q * N, a = at | 0;
    let v = A[a] + (A[a + 1] - A[a]) * (at - a);
    if (Bt) v += (Bt[a] + (Bt[a + 1] - Bt[a]) * (at - a) - v) * mix;
    if (w >= 0) { const at2 = at + w * N, b = at2 | 0, c = b & MASK; v -= A[c] + (A[c + 1] - A[c]) * (at2 - b); }
    return v;
  }
  const rateOf = (i) => (P.osc[i].sync !== null ? 4 : P.osc[i].fm ? 2 : 1);
  const mods = new Map();
  function modulator(i, os) { // the wave of an oscillator as a modulator: one voice, no unison
    const key = `${i} ${os}`;
    let y = mods.get(key);
    if (!y) { y = new Float32Array(len * os); wave(y, i, os, 1, P.osc[i].phase === 'free' ? 0 : P.osc[i].phase); mods.set(key, y); }
    return y;
  }

  const pan = control('pan');
  const panned = (path) => control(path).some((v) => v !== 0);
  const stereo = panned('pan') || P.noise?.spread > 0 || P.osc.some((o, i) => (o.unison > 1 && o.spread > 0) || panned(`osc.${i}.pan`));
  const channels = stereo ? 2 : 1;
  const bus = () => Array.from({ length: channels }, () => new Float32Array(len));
  const main = bus();
  let direct = null;

  P.osc.forEach((o, i) => {
    const level = control(`osc.${i}.level`);
    const at = control(`osc.${i}.pan`);
    const count = o.unison, os = rateOf(i), silent = level.every((v) => v === 0);
    const detune = count > 1 ? control(`osc.${i}.detune`) : null;
    const moving = detune && (P.mod.has(`osc.${i}.detune`) || detune.some((v) => v !== detune[0]));
    const starts = Array.from({ length: count }, () => (o.phase === 'free' ? R() : o.phase));
    if (silent) return;
    const to = o.direct ? (direct ??= bus()) : main;
    const hi = os > 1 ? Array.from({ length: channels }, () => new Float32Array(len * os)) : to;
    const one = new Float32Array(len * os), block = B * os, norm = 0.5 / Math.sqrt(count);
    const base = freq(i);
    for (let u = 0; u < count; u++) {
      const where = count > 1 ? (2 * u) / (count - 1) - 1 : 0;
      // neighbours in pitch go to opposite sides, and each side gets the same amount
      const half = u < count / 2, mine = half ? u : count - 1 - u;
      const side = count > 1 && where !== 0 ? (mine % 2 ? 1 : -1) * (half ? 1 : -1) * o.spread * (0.55 + 0.45 * Math.abs(where)) : 0;
      let ratio = 1;
      if (moving) { // fold the moving detune into this voice's own pitch curve
        const f = new Float64Array(m);
        for (let j = 0; j < m; j++) f[j] = base[j] * 2 ** ((where * detune[j]) / 1200);
        freqs[i] = f;
      } else if (count > 1) ratio = 2 ** ((where * detune[0]) / 1200);
      one.fill(0);
      wave(one, i, os, ratio, starts[u]);
      freqs[i] = base;
      for (let ch = 0; ch < channels; ch++) {
        const y = hi[ch];
        const gain = (j) => {
          if (!stereo) return level[j] * norm;
          const p = clamp(at[j] + side + pan[j], -1, 1);
          return level[j] * norm * Math.SQRT2 * (ch ? Math.sin(((p + 1) * Math.PI) / 4) : Math.cos(((p + 1) * Math.PI) / 4));
        };
        for (let j = 0, x = 0, g = gain(0); x < y.length; j++) {
          const next = gain(j + 1), step = (next - g) / block;
          let v = g;
          for (const end = Math.min(y.length, x + block); x < end; x++, v += step) y[x] += one[x] * v;
          g = next;
        }
      }
    }
    if (os > 1) for (let ch = 0; ch < channels; ch++) {
      let y = down(hi[ch]);
      if (os === 4) y = down(y);
      for (let x = 0; x < len; x++) to[ch][x] += y[x];
    }
  });

  if (P.noise) {
    const level = control('noise.level'), to = P.noise.direct ? (direct ??= bus()) : main;
    const make = () => {
      const dice = rng(R() * 2 ** 32), y = new Float32Array(len), color = P.noise.color;
      let a = 0, b = 0, c = 0;
      for (let i = 0; i < len; i++) {
        const x = dice() * 2 - 1;
        if (color === 'white') y[i] = x * 0.6;
        else if (color === 'pink') { a = 0.99765 * a + x * 0.099046; b = 0.963 * b + x * 0.2965164; c = 0.57 * c + x * 1.0526913; y[i] = (a + b + c + x * 0.1848) * 0.18; }
        else y[i] = (a = 0.985 * a + x * 0.17) * 0.8;
      }
      return y;
    };
    const first = make(), second = stereo && P.noise.spread ? make() : null;
    for (let ch = 0; ch < channels; ch++) {
      const y = to[ch], w = P.noise.spread, other = ch && second ? second : first, norm = second ? 1 / Math.hypot(1 - w, w) : 1;
      for (let j = 0, x = 0; x < len; j++) {
        const g = level[j], step = (level[j + 1] - g) / B;
        const p = stereo ? clamp(pan[j], -1, 1) : 0, side = stereo ? Math.SQRT2 * (ch ? Math.sin(((p + 1) * Math.PI) / 4) : Math.cos(((p + 1) * Math.PI) / 4)) : 1;
        let v = g;
        for (const end = Math.min(len, x + B); x < end; x++, v += step) y[x] += (ch && second ? first[x] * (1 - w) + other[x] * w : first[x]) * norm * v * side;
      }
    }
  }

  const tone = (name, y) => {
    const f = P[name];
    const c = Float64Array.from(control(`${name}.cutoff`), (v) => clamp(v * k.cut * 2 ** (f.key * ((note - 60) / 12) + f.vel * 4 * (vel - 1)), 20, 20000));
    const q = control(`${name}.res`), drv = control(`${name}.drive`);
    if (f.type !== 'ladder' && drv.some((v) => v > 0)) saturate(y, drv);
    if (f.type === 'ladder') ladder(y, c, q, drv);
    else if (f.type === 'comb') comb(y, c, q);
    else if (f.type === 'formant') formant(y, f, c, q, control(`${name}.morph`));
    else svf(y, f.type, c, q);
  };
  const out = main;
  for (let ch = 0; ch < channels; ch++) {
    const y = out[ch];
    if (P.route === 'parallel') {
      const other = y.slice();
      tone('filter', y); tone('filter2', other);
      for (let i = 0; i < len; i++) y[i] += other[i];
    } else {
      if (P.filter) tone('filter', y);
      if (P.filter2) tone('filter2', y);
    }
  }
  if (direct) for (let ch = 0; ch < channels; ch++) for (let i = 0; i < len; i++) out[ch][i] += direct[ch][i];
  const drive = control('drive');
  if (drive.some((v) => v > 0)) for (const y of out) saturate(y, drive);

  // loudness: the amp envelope, force, any movement of 'amp', and a swell if the player asks
  const level = control('amp'), force = (0.35 + 0.65 * vel) * P.gain, swell = n.swell || 0;
  const dc = Math.exp((-TAU * 12) / SR);
  for (const y of out) {
    let x0 = 0, o = 0;
    for (let j = 0, i = 0; i < len; j++) {
      let g = level[j] * force;
      const step = (level[j + 1] * force - g) / B;
      for (const end = Math.min(len, i + B); i < end; i++, g += step) {
        const t = i * dt;
        let e = envAt(amp, t, off);
        if (swell) { const u = Math.min(1, t / (off * 0.85)); e *= swell > 0 ? 1 - 0.8 * swell * (1 - u * u * (3 - 2 * u)) : 1 + 0.8 * swell * u; }
        const x = y[i];
        o = dc * (o + x - x0); x0 = x;
        y[i] = o * e * g;
      }
    }
    for (let i = 0, end = Math.min(len, 240); i < end; i++) y[len - 1 - i] *= i / end;
  }
  if (stereo) centreLows(out[0], out[1]);
  layer.y.set(out[0]);
  if (stereo) layer.y2 = out[1];
}

// What differs between the sides is taken out below 220 Hz (24 dB an octave), so the low end stays in the middle.
function centreLows(L, R) {
  const g = Math.tan((Math.PI * 220) / SR), k = Math.SQRT2, h = 1 / (1 + g * (g + k));
  let a = 0, b = 0, c = 0, d = 0;
  for (let i = 0; i < L.length; i++) {
    const mid = (L[i] + R[i]) * 0.5, side = (L[i] - R[i]) * 0.5;
    const h1 = (side - b - (g + k) * a) * h, p1 = g * h1 + a, l1 = g * p1 + b;
    a = 2 * p1 - a; b = 2 * l1 - b;
    const h2 = (h1 - d - (g + k) * c) * h, p2 = g * h2 + c, l2 = g * p2 + d;
    c = 2 * p2 - c; d = 2 * l2 - d;
    L[i] = mid + h2; R[i] = mid - h2;
  }
}

/** A patch as an instrument: (s, n) => void. See the header for what n may carry. */
export function makePatch(spec) {
  const P = parse(spec);
  const f = (s, n) => render(P, s, n);
  const amp = P.env.amp;
  const usesBar = Object.values(P.lfo).some((l) => l.sync); // such a note sounds different at another place in the bar
  Object.assign(f, { long: true, usesBar, patch: P.spec, level: P.level, mono: P.mono, glide: P.glide, glides: true, holds: amp.s > 0, sings: amp.s > 0 });
  f.knobs = [...Object.keys(P.macros), ...P.dests.keys()]; // every name n.knob() is asked about
  f.macros = { ...P.macros };
  return f;
}
