// Synthesised instruments, all made by code, with the same shape as src/instruments.js: (s, n) with
//   n = { hz, note, secs, vel, slide, vib, swell }
// vel is how hard it is played (0..1) and changes the tone, not only the level.
// For speed the sample loops are written here instead of going through s.tone(). Every waveform is read from a table that
// only holds the harmonics that fit below the hearing limit, so high notes do not alias.
// The knobs of sound() (heavy, bright, long, size) still work: they arrive as s.k.pitch, s.k.cut and s.k.time.
import { SR, TAU, clamp, checkOptions } from './dsp.js';

// ---------- band-limited wave tables ----------
const N = 2048, MASK = N - 1, TOP = 19000;
const SINE = Float32Array.from({ length: N + 1 }, (_, i) => Math.sin((TAU * i) / N));
const SHAPE = { saw: (k) => (k & 1 ? 0.6 : -0.6) / k, square: (k) => (k & 1 ? 0.9 / k : 0), tri: (k) => (k & 1 ? (k & 2 ? -0.8 : 0.8) / (k * k) : 0) };
const TABLES = new Map();
function table(kind, f) { // f: the highest frequency this voice will reach
  let h = Math.max(1, Math.floor(TOP / Math.max(f, 20)));
  if (kind === 'sine' || (h === 1 && kind !== 'square')) return SINE;
  if (h > 24) h = Math.floor(24 * 1.15 ** Math.floor(Math.log(h / 24) / Math.log(1.15))); // neighbours share a table
  const key = kind + h; let t = TABLES.get(key);
  if (!t) {
    t = new Float32Array(N + 1);
    for (let k = 1; k <= h; k++) { const a = SHAPE[kind](k); if (a) for (let i = 0, j = 0; i < N; i++, j = (j + k) & MASK) t[i] += a * SINE[j]; }
    t[N] = t[0]; TABLES.set(key, t);
  }
  return t;
}

// ---------- one voice: a layer plus its clock ----------
const B = 32; // pitch curves are worked out once every 32 samples
function voice(s, secs, at = 0) {
  const l = s.new(secs, at), k = s.k;
  return { l, y: l.y, n: l.y.length, dt: 1 / SR / k.time, k, R: s.R };
}
// A frequency over time as phase steps. fn is Hz as a number or t => Hz.
function steps(v, fn) {
  const m = Math.ceil(v.n / B) + 2, c = new Float64Array(m), mul = v.k.pitch / SR; let top = 0;
  for (let i = 0; i < m; i++) { c[i] = (typeof fn === 'function' ? fn(i * B * v.dt) : fn) * mul; if (c[i] > top) top = c[i]; }
  c.top = top * SR; return c;
}
// Add an oscillator into the voice. kind: sine saw square tri. ratio multiplies the pitch, width (0..1) makes a pulse out of two saws.
function osc(v, kind, c, { amp = 1, ratio = 1, phase = v.R(), width = 0, out = v.y } = {}) {
  const top = c.top * ratio; if (top > TOP * 1.05 || !amp) return out;
  const t = table(width ? 'saw' : kind, top), n = v.n; let p = (phase - Math.floor(phase)) * N;
  const off = width ? (typeof width === 'function' ? width : () => width) : null;
  for (let b = 0, i = 0; i < n; b++) {
    let d = c[b] * ratio * N; const dd = ((c[b + 1] - c[b]) * ratio * N) / B, end = Math.min(n, i + B), w = off ? off(i * v.dt) * N : 0;
    if (off) for (; i < end; i++) {
      const j = p | 0, q = p + w, m = (q | 0) & MASK, a = t[j] + (t[j + 1] - t[j]) * (p - j), z = t[m] + (t[m + 1] - t[m]) * (q - (q | 0));
      out[i] += amp * (a - z); p += d; d += dd; if (p >= N) p -= N;
    } else for (; i < end; i++) { const j = p | 0; out[i] += amp * (t[j] + (t[j + 1] - t[j]) * (p - j)); p += d; d += dd; if (p >= N) p -= N; }
  }
  return out;
}
// One dying sine (two multiplies a sample). die: time constant in seconds. rise: attack in seconds.
function partial(v, hz, amp, die, rise = 0.002, out = v.y) {
  const f = hz * v.k.pitch; if (!(f < TOP && f > 0) || Math.abs(amp) < 1e-4) return;
  const w = (TAU * f) / SR, r = Math.exp(-v.dt / die), c = 2 * r * Math.cos(w), r2 = r * r, a = Math.max(1, rise / v.dt), end = Math.min(v.n, Math.ceil((die * 9) / v.dt));
  let s1 = -Math.sin(w) / r, s2 = -Math.sin(2 * w) / r2;
  for (let i = 0; i < end; i++) { const x = c * s1 - r2 * s2; s2 = s1; s1 = x; out[i] += i < a ? (amp * x * i) / a : amp * x; }
}
// Two-operator FM. index is t => amount; it is held down on high notes so the sidebands stay below the hearing limit.
function fm(v, c, ratio, index, amp = 1, out = v.y) {
  const f = c.top; if (f >= TOP) return;
  const most = Math.max(0, (TOP - f) / (f * ratio) - 1); let p = 0, q = 0, I = Math.min(most, index(0));
  for (let b = 0, i = 0; i < v.n; b++) {
    const end = Math.min(v.n, i + B), next = Math.min(most, index(end * v.dt)), di = (next - I) / B; let d = c[b]; const dd = (c[b + 1] - c[b]) / B;
    for (; i < end; i++) { out[i] += amp * Math.sin(TAU * p + I * Math.sin(TAU * q)); p += d; q += d * ratio; d += dd; I += di; }
    p -= Math.floor(p); q -= Math.floor(q);
  }
}
const noise = (v, amp = 1, out = v.y) => { let a = (v.R() * 2 ** 31) | 1; for (let i = 0; i < v.n; i++) { a ^= a << 13; a ^= a >>> 17; a ^= a << 5; out[i] += amp * (a / 2147483648); } return out; };

// A filter that can move: cut is Hz or t => Hz, type low | band | high. Band has a peak of 1.
function filter(v, y, cut, q = 0.7, type = 'low') {
  const k = 1 / q, mul = v.k.cut, fn = typeof cut === 'function' ? cut : null; let a = 0, b = 0, g = 0, h = 0;
  for (let i = 0; i < y.length;) {
    if (fn || !i) { g = Math.tan((Math.PI * clamp((fn ? fn(i * v.dt) : cut) * mul, 15, 20000)) / SR); h = 1 / (1 + g * (g + k)); }
    for (const end = fn ? Math.min(y.length, i + 16) : y.length; i < end; i++) {
      const x = y[i], hi = (x - b - (g + k) * a) * h, bp = g * hi + a, lp = g * bp + b;
      a = 2 * bp - a; b = 2 * lp - b;
      y[i] = type === 'low' ? lp : type === 'high' ? hi : bp * k;
    }
  }
  return y;
}
// Mix a fixed band into another buffer without copying the input for each resonance.
function mixBand(v, input, cut, q, gain, divisor = 1) {
  const k = 1 / q, g = Math.tan((Math.PI * clamp(cut * v.k.cut, 15, 20000)) / SR);
  const h = 1 / (1 + g * (g + k)), feedback = g + k, out = v.y;
  let a = 0, b = 0;
  for (let i = 0; i < input.length; i++) {
    const hi = (input[i] - b - feedback * a) * h, bp = g * hi + a, lp = g * bp + b;
    a = 2 * bp - a;
    b = 2 * lp - b;
    out[i] += gain * Math.fround(bp * k) / divisor;
  }
}

// Soft clipping that stays clean: each output is the average of the curve between two neighbouring samples.
function drive(y, k) {
  if (k < 0.05) return y;
  const F = (x) => { const z = Math.abs(x * k); return (z + Math.log1p(Math.exp(-2 * z)) - Math.LN2) / k; }, norm = 1 / Math.tanh(k);
  let x0 = 0, F0 = 0;
  for (let i = 0; i < y.length; i++) { const x = y[i], F1 = F(x), d = x - x0; y[i] = (Math.abs(d) > 1e-5 ? (F1 - F0) / d : Math.tanh(k * (x + x0) * 0.5)) * norm; x0 = x; F0 = F1; }
  return y;
}
// Level over time: rise, fall towards `hold` with time constant `die`, then from the end of the note let go.
function env(v, { a = 0.005, die = 1, hold = 0, rel = 0.1, off = Infinity, swell = 0 }, y = v.y) {
  const na = Math.max(1, a / v.dt), no = off === Infinity ? Infinity : Math.round(off / v.dt), dm = Math.exp(-v.dt / die), rm = Math.exp(-v.dt / rel);
  let d = 1, r = 1, last = 0;
  for (let i = 0; i < y.length; i++) {
    let e;
    if (i < na) { const u = i / na; e = u * u * (3 - 2 * u); } else { e = hold + (1 - hold) * d; d *= dm; }
    if (swell) { const u = Math.min(1, (i * v.dt) / (off * 0.85)); e *= swell > 0 ? 1 - 0.8 * swell * (1 - u * u * (3 - 2 * u)) : 1 + 0.8 * swell * u; }
    if (i < no) last = e; else { e = last * r; r *= rm; }
    y[i] *= e;
  }
  return y;
}
// The last step of every layer: take out any steady offset and end on exactly zero.
function done(v, { pan = 0, gain = 0 } = {}) {
  const { y, n } = v, a = Math.exp((-TAU * 18) / SR); let x0 = 0, o = 0;
  for (let i = 0; i < n; i++) { const x = y[i]; o = a * (o + x - x0); x0 = x; y[i] = o; }
  const tail = Math.min(n, 480); for (let i = 0; i < tail; i++) y[n - 1 - i] *= i / tail;
  const head = Math.min(n, 24); for (let i = 0; i < head; i++) y[i] *= i / head;
  v.l.pan(pan).gain(gain); return v.l;
}

const smooth = (x) => { const u = clamp(x, 0, 1); return u * u * (3 - 2 * u); };
const between = (R, a, b) => a + R() * (b - a);
const cents = (c) => 2 ** (c / 1200);
// The pitch of a held note: it can slide in from n.slide semitones away, scoop, drift a little and take a late vibrato.
function line(s, n, { detune = 0, glide = 0.09, scoop = 0, drift = 1, vib = 0, rate = 5.3, wow = 0 } = {}) {
  const { hz, slide = 0, secs } = n, depth = n.vib ?? (secs > 0.8 ? vib : 0), a = s.R() * 6, b = s.R() * 6, wait = Math.min(0.45, secs * 0.35), g = Math.min(glide, secs * 0.5) || 0.01;
  return (t) => hz * cents(detune + 100 * slide * (smooth(t / g) - 1) - scoop * Math.exp(-t / 0.02) + drift * (1.3 * Math.sin(1.9 * t + a) + 0.7 * Math.sin(4.3 * t + b))
    + wow * (4 * Math.sin(TAU * 0.7 * t + a) + 2.2 * Math.sin(TAU * 6.1 * t + b)) + 36 * depth * smooth((t - wait) / 0.5) * Math.sin(TAU * rate * (t - wait)));
}
// A slow sway of the level.
const sway = (v, depth, rate, phase, y = v.y) => { let g = 1, step = 0; for (let i = 0; i < y.length; i++) { if (!(i % B)) { const next = 1 + depth * Math.sin(TAU * rate * (i + B) * v.dt + phase); if (!i) g = 1 + depth * Math.sin(phase); step = (next - g) / B; } y[i] *= g; g += step; } return y; };
// A short burst of filtered noise: hammers, fingers, sticks.
function burst(s, { at = 0, len = 0.04, die = 0.006, cut = 1500, q = 0.8, type = 'band', gain = -20, pan = 0, rise = 0.0006 }) {
  const v = voice(s, len, at); noise(v); filter(v, v.y, cut, q, type); env(v, { a: rise, die }); done(v, { pan, gain });
}

// ---------- keys ----------
function tinepiano(s, n) { // a struck tine beside a pickup: round when soft, barks when hit
  const { hz, note, vel, secs } = n, ring = 1.7 * 2 ** ((60 - note) / 30), len = Math.min(secs + 0.5, ring * 5), bark = 0.15 + 2 * vel ** 1.8, turn = s.R() * 6;
  for (const side of [-1, 1]) {
    const v = voice(s, len), c = steps(v, hz * cents(side * 1.1));
    fm(v, c, 1, (t) => bark * (0.25 + 0.75 * Math.exp(-t / 0.2)));
    env(v, { a: 0.0025, die: ring, rel: 0.06, off: secs }); sway(v, 0.2 * side, 4.3, turn); done(v, { pan: 0.45 * side, gain: -4 });
  }
  const t = voice(s, Math.min(len, 1.5));
  partial(t, hz * 6.27, 0.03 + 0.16 * vel ** 2, 0.04 + 0.05 * vel, 0.001); partial(t, hz * 2.001, 0.05 + 0.12 * vel, ring * 0.3); env(t, { a: 0.001, die: 9, rel: 0.05, off: secs }); done(t);
  burst(s, { cut: 900 + 2000 * vel, die: 0.005, gain: -28 + 6 * vel });
}
function reedpiano(s, n) { // a steel reed: hollow and nasal, growls when pushed, shivers in mono
  const { hz, note, vel, secs } = n, ring = 1.2 * 2 ** ((60 - note) / 28), len = Math.min(secs + 0.4, ring * 5), v = voice(s, len), bite = 0.25 + 0.75 * vel ** 1.5;
  [1, 0.3, 0.42, 0.14, 0.2, 0.07, 0.09, 0.03, 0.04].forEach((a, i) => partial(v, hz * (i + 1), a * (i ? bite ** (0.4 + i * 0.22) : 1), ring / (1 + i * 0.45), 0.003));
  for (let i = 0; i < v.n; i++) { const x = v.y[i] * 0.75; v.y[i] = x + 0.22 * vel * x * x; } // the pickup is off centre: even harmonics
  drive(v.y, (0.6 + 1.6 * vel) * Math.min(1, 700 / hz));
  env(v, { a: 0.001, die: 30, rel: 0.05, off: secs }); sway(v, 0.16, 5.6, s.R() * 6); done(v);
  burst(s, { cut: 500 + 1400 * vel, die: 0.008, gain: -24 + 7 * vel, pan: -0.1 });
}
function fmkeys(s, n) { // the glassy digital keyboard: a bright strike that mellows into a bell-like body
  const { hz, note, vel, secs } = n, ring = 1.6 * 2 ** ((60 - note) / 32), len = Math.min(secs + 0.6, ring * 5);
  for (const side of [-1, 1]) {
    const v = voice(s, len);
    fm(v, steps(v, hz * cents(side * 2.5)), 1, (t) => (0.35 + 1.3 * vel ** 1.3) * (0.3 + 0.7 * Math.exp(-t / 0.45)), 0.8);
    fm(v, steps(v, hz * cents(-side * 0.8)), 14, (t) => 0.75 * vel ** 2 * Math.exp(-t / 0.07), 0.3);
    partial(v, hz * 2 * cents(side * 4), 0.08 + 0.1 * vel, ring * 0.5);
    env(v, { a: 0.0015, die: ring * 0.9, rel: 0.11, off: secs }); sway(v, 0.1, 0.9, side * 1.5); done(v, { pan: 0.4 * side, gain: -6 });
  }
}
function clav(s, n) { // a short string hit from under the key: snappy, nasal, stops dead
  const { hz, note, vel, secs } = n, ring = 0.75 * 2 ** ((55 - note) / 30), len = Math.min(secs + 0.1, ring * 5), v = voice(s, len), c = steps(v, (t) => hz * cents(5 * vel * Math.exp(-t / 0.015)));
  osc(v, 'saw', c, { width: 0.13, amp: 0.7, phase: 0 }); osc(v, 'saw', c, { width: 0.31, amp: 0.3, ratio: 1.0012, phase: 0 });
  filter(v, v.y, (t) => hz * 1.5 + (500 + 6500 * vel ** 1.5) * Math.exp(-t / 0.11), 1.1 + 1.6 * vel);
  filter(v, v.y, Math.min(hz * 0.7, 900), 0.7, 'high');
  env(v, { a: 0.0008, die: ring, rel: 0.012, off: secs }); done(v);
  burst(s, { cut: 2600 + 2500 * vel, die: 0.0025, gain: -19 + 9 * vel, len: 0.02 });
  if (secs > 0.08) burst(s, { at: secs, cut: 1200, die: 0.004, gain: -31, len: 0.025 });
}
const BARS = [[0.5, 0.7, 0], [1.5, 0.35, 0.1], [1, 1, 0], [2, 0.55, 0.2], [3, 0.2, 0.35], [4, 0.12, 0.4], [5, 0.03, 0.3], [6, 0.02, 0.35], [8, 0.02, 0.45]]; // ratio, level, how much force adds
function drawbar(s, n) { // tone-wheel style organ into a turning speaker
  const { hz, vel, secs } = n, len = secs + 0.09, fast = 6.4 + s.R() * 0.3, turn = s.R() * 6, low = 0.8 + s.R() * 0.1;
  for (const side of [-1, 1]) {
    const v = voice(s, len), ph = turn + side * 1.3;
    const horn = steps(v, (t) => hz * cents(6.5 * Math.sin(TAU * fast * t + ph))), bass = steps(v, (t) => hz * cents(2 * Math.sin(TAU * low * t + ph)));
    for (const [r, a, more] of BARS) osc(v, 'sine', r < 2 ? bass : horn, { ratio: r, amp: 0.34 * (a + more * vel * vel), phase: 0 });
    drive(v.y, 0.3 + 1.4 * vel * vel * Math.min(1, 600 / hz));
    sway(v, 0.2, fast, ph + 1.6); sway(v, 0.08, low, ph);
    env(v, { a: 0.006, die: 1, hold: 1, rel: 0.012, off: secs, swell: n.swell }); done(v, { pan: 0.6 * side, gain: -6 });
  }
  const p = voice(s, 0.5); partial(p, hz * 4, 0.45 * vel * vel, 0.09, 0.001); done(p, { gain: -8 }); // the percussive tab
  burst(s, { cut: 3200, q: 0.6, die: 0.002, len: 0.015, gain: -34 + 14 * vel });                // key click
}
function toypiano(s, n) { // little steel rods hit by plastic hammers
  const { hz, note, vel } = n, ring = 0.55 * 2 ** ((72 - note) / 30), len = Math.min(n.secs + 0.9, ring * 6), v = voice(s, len), off = () => between(s.R, 0.996, 1.004);
  partial(v, hz, 1, ring, 0.001); partial(v, hz * 1.0035, 0.25, ring * 1.3, 0.004);
  partial(v, hz * 2.76 * off(), 0.12 + 0.4 * vel, ring * 0.45, 0.0007); partial(v, hz * 5.4 * off(), 0.03 + 0.34 * vel * vel, ring * 0.18, 0.0005); partial(v, hz * 8.93 * off(), 0.2 * vel * vel, ring * 0.07, 0.0004);
  env(v, { a: 0.001, die: 30, rel: 0.25, off: n.secs }); done(v, { pan: clamp((note - 72) / 60, -0.3, 0.3) });
  burst(s, { cut: 1800 + 2600 * vel, q: 1.5, die: 0.004, len: 0.025, gain: -23 + 8 * vel });
  const box = voice(s, 0.12); partial(box, between(s.R, 560, 620), 0.5, 0.018); done(box, { gain: -22 });
}
function chipkeys(s, n) { // an old game console: pulse waves whose duty follows force
  const { hz, vel, secs } = n, v = voice(s, secs + 0.06), width = 0.5 - 0.375 * vel;
  const base = line(s, n, { drift: 0, vib: 0.35, rate: 6.5 }), c = steps(v, (t) => base(t) * (t < 0.016 && vel > 0.5 ? 2 : 1)); // a hard hit chirps an octave up first
  osc(v, 'saw', c, { width: (t) => width + (t < 0.09 ? 0 : 0.035 * Math.sin(TAU * 2.2 * t)), amp: 0.55 });
  osc(v, 'tri', c, { amp: 0.35 * (1 - vel * 0.5) });
  if (v.k.cut !== 1) filter(v, v.y, 12000);
  for (let i = 0; i < v.n; i++) { const t = i * v.dt, step = Math.max(6, 15 - Math.floor(t / 0.07)); v.y[i] *= step / 15; } // volume falls in steps
  env(v, { a: 0.001, die: 1, hold: 1, rel: 0.008, off: secs }); done(v);
}
function glasskeys(s, n) { // rubbed and tapped glass: pure, slowly beating, long
  const { hz, note, vel, secs } = n, ring = 2.2 * 2 ** ((64 - note) / 30), len = Math.min(secs + 1.4, ring * 5);
  for (const side of [-1, 1]) {
    const v = voice(s, len), d = cents(side * 2.2);
    partial(v, hz * d, 1, ring, 0.004 - 0.003 * vel); partial(v, hz * 2.003 * d, 0.14 + 0.2 * vel, ring * 0.6, 0.006);
    partial(v, hz * 3.01 / d, 0.04 + 0.2 * vel * vel, ring * 0.4, 0.003); partial(v, hz * 4.18 * d, 0.02 + 0.22 * vel * vel, ring * 0.22, 0.001); partial(v, hz * 6.79 * d, 0.16 * vel * vel, ring * 0.1, 0.0007);
    sway(v, 0.12, between(s.R, 0.7, 1.3), s.R() * 6); env(v, { a: 0.001, die: 30, rel: 0.4, off: secs }); done(v, { pan: 0.55 * side, gain: -5 });
  }
  burst(s, { cut: 5000 + 3000 * vel, q: 2, die: 0.003, len: 0.02, gain: -38 + 12 * vel });
}
// Tape playback: pitch wow and flutter, a narrow band, a little saturation and hiss.
function tape(s, n, make, { a, rel, top }) {
  const { secs, vel } = n, len = secs + rel * 5;
  for (const side of [-1, 1]) {
    const v = voice(s, len);
    make(v, side, line(s, n, { detune: side * 0.8, wow: 0.45, vib: 0.3, drift: 0.6 }));
    filter(v, v.y, top, 0.7); drive(v.y, 0.8 * Math.min(1, 700 / n.hz));
    env(v, { a: Math.min(a * (1.35 - 0.7 * vel), secs * 0.5), die: 0.6, hold: 0.85, rel, off: secs, swell: n.swell }); done(v, { pan: 0.55 * side, gain: -6 });
  }
  const h = voice(s, len); noise(h); filter(h, h.y, 5000, 0.5, 'band'); env(h, { a: 0.02, die: 1, hold: 1, rel: rel * 0.7, off: secs }); done(h, { gain: -52 });
}
const tapechoir = (s, n) => tape(s, n, (v, side, f) => { // voices singing "aah": three mouth resonances
  const { hz, vel } = n, c = steps(v, f), src = new Float32Array(v.n);
  osc(v, 'saw', c, { out: src, amp: 0.8, phase: 0 }); osc(v, 'saw', c, { out: src, amp: 0.25, ratio: cents(9) }); osc(v, 'saw', c, { out: src, amp: 0.25, ratio: cents(-9) });
  for (const [f0, q, g] of [[730, 6, 1], [1150, 8, 0.25 + 0.45 * vel], [2700, 9, 0.04 + 0.55 * vel * vel]]) {
    mixBand(v, src, Math.max(f0 * (side < 0 ? 0.97 : 1.03), hz), q, g);
  }
  osc(v, 'sine', c, { amp: 0.35, phase: 0 }); // the chest
}, { a: 0.22, rel: 0.16, top: 1500 + 5500 * n.vel });
const tapestrings = (s, n) => tape(s, n, (v, side, f) => { // a string section as played back from a strip of tape
  const c = steps(v, f);
  osc(v, 'saw', c, { amp: 0.75, phase: 0 }); osc(v, 'saw', c, { amp: 0.2, ratio: cents(11 * side) }); osc(v, 'saw', c, { amp: 0.2, ratio: cents(-11 * side) });
  filter(v, v.y, Math.min(n.hz * 0.7, 250), 0.7, 'high');
}, { a: 0.14, rel: 0.13, top: 900 + 4800 * n.vel ** 1.3 });

// ---------- pads ----------
// Several slightly detuned waves on each side, one in the middle of each so the pitch stays put.
function choirOf(s, n, { kind = 'saw', spread = [-9, 0, 9], a = 0.5, rel = 0.45, hold = 0.85, cut, q = 0.7, gain = -8, width = 0.75, extra }) {
  const { secs } = n, len = secs + rel * 5;
  for (const side of [-1, 1]) {
    const v = voice(s, len);
    const c = steps(v, line(s, n, { detune: side * 0.6, drift: 0.7 }));
    for (const d of spread) osc(v, kind, c, { ratio: cents(d * (side < 0 ? 1 : 0.82)), amp: (d ? 0.35 : 1.2) / Math.sqrt(spread.length), phase: d ? s.R() : 0 });
    extra?.(v, c, side);
    filter(v, v.y, cut(side, s.R() * 6), q);
    env(v, { a: Math.min(a, secs * 0.5), die: 0.8, hold, rel, off: secs, swell: n.swell }); done(v, { pan: width * side, gain });
  }
}
const warmpad = (s, n) => choirOf(s, n, {
  spread: [-8, 0, 7], a: 0.5 - 0.25 * n.vel,
  cut: (side, ph) => (t) => n.hz * 1.6 + (250 + 2600 * n.vel ** 1.4) * (1 + 0.3 * Math.sin(0.8 * t + ph)) * smooth(0.35 + t),
  extra: (v, c) => osc(v, 'tri', c, { amp: 0.5, phase: 0 }),
});
const sweeppad = (s, n) => choirOf(s, n, { // the filter opens and closes like slow breathing
  spread: [-12, 0, 12], a: 0.15, q: 2.5 + 2 * n.vel, gain: -10,
  cut: (side) => (t) => n.hz * 1.2 + 180 + (500 + 3800 * n.vel) * (0.5 - 0.5 * Math.cos(TAU * 0.16 * t + side * 0.5 + 0.6)),
});
const darkpad = (s, n) => choirOf(s, n, {
  spread: [-6, 0, 6], a: 0.8, rel: 0.7, width: 0.6,
  cut: (side, ph) => (t) => n.hz * 1.3 + 90 + 800 * n.vel ** 1.6 * (1 + 0.25 * Math.sin(0.5 * t + ph)),
  extra: (v, c) => { osc(v, 'square', c, { amp: 0.25, ratio: 1.002, phase: 0 }); if (n.hz > 90) osc(v, 'sine', c, { ratio: 0.5, amp: 0.35 }); },
});
function airpad(s, n) { // breath through a tube tuned to the note, over a soft core
  const { hz, vel, secs } = n;
  choirOf(s, n, { kind: 'tri', spread: [-7, 0, 7], a: 0.45, rel: 0.26, gain: -7, cut: () => hz * 2 + 1500 * vel + 600 });
  for (const side of [-1, 1]) {
    const v = voice(s, secs + 1.3), air = noise(v, 1, new Float32Array(v.n)), ph = s.R() * 6;
    for (const [r, g, q] of [[1, 0.7, 30], [2, 0.8 * (0.3 + vel), 35], [3, 1.2 * vel * vel, 30]]) if (hz * r < 12000) mixBand(v, air, hz * r / v.k.cut, q, g, Math.sqrt(q / 8));
    mixBand(v, air, 3500 + 3500 * vel + 900 * Math.sin(ph), 0.8, 0.03 + 0.12 * vel);
    sway(v, 0.25, between(s.R, 0.25, 0.45), ph);
    env(v, { a: Math.min(0.4, secs * 0.5), die: 1, hold: 1, rel: 0.24, off: secs, swell: n.swell }); done(v, { pan: 0.8 * side, gain: -11 });
  }
}
function shimmerpad(s, n) { // a soft bed with high octaves that twinkle one after another
  const { hz, vel, secs } = n;
  choirOf(s, n, { spread: [-7, 0, 7], a: 0.4, rel: 0.42, gain: -10, cut: () => () => hz * 2 + 400 + 1800 * vel });
  for (const side of [-1, 1]) {
    const v = voice(s, secs + 2.1);
    for (const [r, g] of [[2, 0.3], [3, 0.1 + 0.15 * vel], [4, 0.05 + 0.35 * vel * vel], [8, 0.18 * vel * vel]]) {
      if (hz * r * v.k.pitch > 12000) continue;
      const y = osc(v, 'sine', steps(v, hz * r * cents(side * between(s.R, 2, 6))), { out: new Float32Array(v.n), amp: g });
      sway(v, 0.85, between(s.R, 0.8, 3.2), s.R() * 6, y); for (let i = 0; i < v.n; i++) v.y[i] += y[i];
    }
    env(v, { a: Math.min(0.9, secs * 0.6), die: 1, hold: 1, rel: 0.42, off: secs, swell: n.swell }); done(v, { pan: 0.9 * side, gain: -12 });
  }
}

// ---------- leads ----------
function monolead(s, n) { // one fat voice that slides between notes
  const { hz, vel, secs } = n, v = voice(s, secs + 0.25), c = steps(v, line(s, n, { glide: 0.14, vib: 0.4, scoop: 10 }));
  osc(v, 'saw', c, { amp: 0.6, phase: 0 }); osc(v, 'square', c, { ratio: cents(3), amp: 0.25, phase: 0 }); osc(v, 'sine', c, { ratio: 0.5, amp: hz > 120 ? 0.25 : 0 });
  filter(v, v.y, (t) => hz * 1.5 + (600 + 6000 * vel ** 1.5) * (0.4 + 0.6 * Math.exp(-t / 0.22)), 1.4 + vel);
  drive(v.y, (0.5 + 1.2 * vel) * Math.min(1, 700 / hz));
  env(v, { a: 0.012 - 0.008 * vel, die: 0.3, hold: 0.8, rel: 0.045, off: secs, swell: n.swell }); done(v);
}
function supersaw(s, n) { // seven saws spread wide
  const { hz, vel, secs } = n, spread = (14 + 14 * vel) * Math.min(1, Math.sqrt(hz / 260)), base = line(s, n, { drift: 0.5, vib: 0.25 });
  for (const side of [-1, 1]) {
    const v = voice(s, secs + 0.55), c = steps(v, base);
    osc(v, 'saw', c, { amp: 0.75, phase: 0 });
    for (const d of side < 0 ? [-1, 1, -0.3, 0.3] : [-0.65, 0.65]) osc(v, 'saw', c, { ratio: cents(d * spread), amp: (0.2 + 0.08 * vel) * (side < 0 ? 0.8 : 1.1) });
    filter(v, v.y, (t) => hz * 2 + (900 + 9000 * vel ** 1.6) * (0.6 + 0.4 * Math.exp(-t / 0.35)), 0.75);
    filter(v, v.y, Math.min(hz * 0.6, 300), 0.7, 'high');
    env(v, { a: 0.008, die: 0.5, hold: 0.8, rel: 0.09, off: secs, swell: n.swell }); done(v, { pan: 0.7 * side, gain: -5 });
  }
}
function squarelead(s, n) { // hollow and clear, with the pulse width slowly moving
  const { hz, vel, secs } = n, v = voice(s, secs + 0.2), c = steps(v, line(s, n, { glide: 0.07, vib: 0.45 })), ph = s.R() * 6;
  osc(v, 'saw', c, { width: (t) => 0.5 - 0.12 * vel + 0.09 * Math.sin(TAU * 0.7 * t + ph), amp: 0.55, phase: 0 }); osc(v, 'sine', c, { amp: 0.4, phase: 0 });
  filter(v, v.y, (t) => hz * 2 + 500 + 6500 * vel ** 1.4 * (0.5 + 0.5 * Math.exp(-t / 0.3)), 0.9);
  env(v, { a: 0.006, die: 0.25, hold: 0.82, rel: 0.035, off: secs, swell: n.swell }); done(v);
}
function acid(s, n) { // a saw through a squelchy four-pole filter; force opens it, sharpens it and adds bite
  const { hz, vel, secs } = n, v = voice(s, secs + 0.12), c = steps(v, line(s, n, { glide: 0.07, drift: 0.3 }));
  osc(v, 'saw', c, { amp: 0.8 });
  const fall = 0.07 + 0.22 * (1 - vel), cut = (t) => hz * 1.15 + 120 + (250 + 4800 * vel ** 2) * Math.exp(-t / fall);
  filter(v, v.y, cut, 2 + 9 * vel); filter(v, v.y, (t) => cut(t) * 1.04, 0.8);
  drive(v.y, (0.8 + 2.4 * vel) * Math.min(1, 500 / hz));
  env(v, { a: 0.003, die: 0.5, hold: 0.55, rel: 0.02, off: secs, swell: n.swell }); done(v);
}

// ---------- plucks ----------
function softpluck(s, n) { // a rounded synth pluck: the filter closes faster than the note dies
  const { hz, note, vel, secs } = n, ring = 0.55 * 2 ** ((60 - note) / 36), len = Math.min(secs + 0.35, ring * 6);
  for (const side of [-1, 1]) {
    const v = voice(s, len), c = steps(v, hz * cents(side * 2));
    osc(v, 'saw', c, { amp: 0.45, phase: 0 }); osc(v, 'tri', c, { amp: 0.6, phase: 0 });
    filter(v, v.y, (t) => hz * 2.6 + (200 + 4500 * vel ** 1.4) * Math.exp(-t / (0.04 + 0.06 * vel)), 1.2);
    env(v, { a: 0.002, die: ring, rel: 0.07, off: secs }); done(v, { pan: 0.35 * side, gain: -5 });
  }
}
function synthharp(s, n) { // a plucked string: each harmonic has its own strength and life
  const { hz, note, vel, secs } = n, ring = 1.6 * 2 ** ((55 - note) / 30), len = Math.min(secs + 0.9, ring * 5), v = voice(s, len), where = between(s.R, 0.2, 0.26), bright = 0.9 + 1.5 * (1 - vel);
  for (let k = 1; k <= 18; k++) {
    const f = hz * k * (1 + 0.00004 * (k * k - 1)); if (f > 12000) break;
    partial(v, f, (Math.abs(Math.sin(Math.PI * k * where)) + 0.05) / k ** bright, ring / (1 + 0.35 * (k - 1)), 0.0012);
  }
  partial(v, hz * 1.0012, 0.2, ring * 1.3, 0.02);
  env(v, { a: 0.001, die: 30, rel: 0.25, off: secs }); done(v, { pan: clamp((note - 64) / 70, -0.35, 0.35) });
  burst(s, { cut: 1200 + 2500 * vel, die: 0.004, len: 0.025, gain: -28 + 8 * vel });
  const body = voice(s, 0.3); partial(body, between(s.R, 170, 190), 0.6, 0.05); done(body, { gain: -24, pan: 0.2 });
}
function synthkalimba(s, n) { // a thumbed metal tongue over a small wooden box
  const { hz, note, vel, secs } = n, ring = 0.8 * 2 ** ((62 - note) / 30), len = Math.min(secs + 0.7, ring * 6), v = voice(s, len);
  partial(v, hz, 1, ring, 0.003 - 0.002 * vel); partial(v, hz * 1.002, 0.2, ring * 1.4, 0.01); partial(v, hz * 2.02, 0.04 + 0.08 * vel, ring * 0.4);
  partial(v, hz * 5.92 * between(s.R, 0.99, 1.01), 0.03 + 0.34 * vel * vel, ring * 0.12, 0.0007); partial(v, hz * 14.3, 0.14 * vel * vel, ring * 0.035, 0.0005);
  env(v, { a: 0.001, die: 30, rel: 0.2, off: secs }); sway(v, 0.1, 5.2, s.R() * 6); done(v);
  burst(s, { cut: 800 + 2000 * vel, die: 0.005, len: 0.03, gain: -22 + 7 * vel, pan: 0.1 });
  const box = voice(s, 0.25); partial(box, between(s.R, 185, 200), 0.5, 0.04); partial(box, between(s.R, 405, 430), 0.25, 0.025); done(box, { gain: -21, pan: -0.15 });
}

// ---------- basses ----------
function subbass(s, n) { // a round sine with just enough colour to be found on small speakers
  const { hz, vel, secs } = n, v = voice(s, secs + 0.15), c = steps(v, line(s, n, { drift: 0.2 }));
  osc(v, 'sine', c, { phase: 0 }); osc(v, 'sine', c, { phase: 0, ratio: 2, amp: 0.04 + 0.2 * vel * vel }); osc(v, 'sine', c, { phase: 0, ratio: 3, amp: 0.12 * vel * vel });
  drive(v.y, 0.3 + 1.3 * vel);
  env(v, { a: 0.008, die: 0.9, hold: 0.7, rel: 0.025, off: secs, swell: n.swell }); done(v);
}
function glidesub(s, n) { // a sub that slides between notes and lands with a thump
  const { hz, vel, secs } = n, v = voice(s, secs + 0.2), base = line(s, n, { glide: 0.16, drift: 0 });
  const c = steps(v, (t) => base(t) * (1 + (0.6 + 1.6 * vel) * Math.exp(-t / 0.012)));
  osc(v, 'sine', c, { phase: 0 }); osc(v, 'tri', c, { phase: 0, amp: 0.12 + 0.3 * vel * vel });
  drive(v.y, 0.5 + 2 * vel);
  env(v, { a: 0.002, die: 0.35, hold: 0.6, rel: 0.035, off: secs, swell: n.swell }); done(v);
  burst(s, { cut: 1200 + 2500 * vel, die: 0.003, len: 0.02, gain: -28 + 14 * vel });
}
function reese(s, n) { // two saws beating against each other over a steady sine
  const { hz, vel, secs } = n, base = line(s, n, { glide: 0.1, drift: 0 }), ph = s.R() * 6, wide = 13 + 9 * vel;
  for (const side of [-1, 1]) {
    const v = voice(s, secs + 0.15), c = steps(v, base);
    osc(v, 'saw', c, { ratio: cents(side * wide), amp: 0.55 }); osc(v, 'saw', c, { ratio: cents(-side * wide * 0.6), amp: 0.3 });
    filter(v, v.y, (t) => hz * 1.7 + (150 + 1900 * vel ** 1.5) * (1 + 0.35 * Math.sin(1.7 * t + ph + side * 0.4)), 1.1 + vel);
    drive(v.y, (0.7 + 1.5 * vel) * Math.min(1, 500 / hz));
    filter(v, v.y, hz * 0.8, 0.7, 'high');
    env(v, { a: 0.008, die: 0.6, hold: 0.85, rel: 0.025, off: secs, swell: n.swell }); done(v, { pan: 0.35 * side, gain: -10 });
  }
  const v = voice(s, secs + 0.15); osc(v, 'sine', steps(v, base), { phase: 0 }); env(v, { a: 0.008, die: 1, hold: 1, rel: 0.025, off: secs, swell: n.swell }); done(v, { gain: 0 });
}
function fmbass(s, n) { // a punchy digital bass: a hard knock that turns round
  const { hz, vel, secs } = n, v = voice(s, secs + 0.15), c = steps(v, line(s, n, { glide: 0.08, drift: 0 }));
  fm(v, c, 1, (t) => 0.3 + (0.5 + 3.4 * vel ** 1.5) * Math.exp(-t / 0.1), 0.8);
  fm(v, c, 3, (t) => 1.6 * vel * vel * Math.exp(-t / 0.025), 0.25);
  osc(v, 'sine', c, { phase: 0, amp: 0.6 });
  env(v, { a: 0.0015, die: 0.5, hold: 0.45, rel: 0.022, off: secs }); done(v);
}
function slapbass(s, n) { // thumb and pop: a bright snap, then a dry string
  const { hz, vel, secs } = n, ring = 1.1 * 2 ** ((36 - n.note) / 34), v = voice(s, Math.min(secs + 0.2, ring * 5)), c = steps(v, line(s, n, { glide: 0.07, drift: 0, scoop: -25 * vel }));
  osc(v, 'saw', c, { width: 0.28, amp: 0.55 }); osc(v, 'saw', c, { amp: 0.3 });
  filter(v, v.y, (t) => hz * 1.6 + 150 + (900 + 5200 * vel ** 1.6) * Math.exp(-t / 0.06), 1.4 + 1.2 * vel);
  osc(v, 'sine', c, { amp: 0.5 });
  drive(v.y, 0.4 + 1.2 * vel);
  env(v, { a: 0.0012, die: ring * 0.6, hold: 0.15, rel: 0.02, off: secs }); done(v);
  burst(s, { cut: 1800 + 2800 * vel, q: 1.2, die: 0.006, len: 0.04, gain: -21 + 11 * vel });
}
function logbass(s, n) { // the hollow log-drum bass: the pitch falls into the note and the body hangs on
  const { hz, vel, secs } = n, len = clamp(secs + 0.3, 0.6, 1.8), v = voice(s, len), base = line(s, n, { glide: 0.1, drift: 0 });
  const c = steps(v, (t) => base(t) * (1 + (0.6 + 0.9 * vel) * Math.exp(-t / 0.013)));
  fm(v, c, 1, (t) => (0.3 + 2.4 * vel ** 1.4) * Math.exp(-t / 0.06) + 0.12);
  drive(v.y, 1 + vel);
  env(v, { a: 0.0015, die: 0.45 + 0.25 * Math.min(1, secs), rel: 0.09, off: Math.max(secs, 0.3) }); done(v);
  const w = voice(s, 0.2); partial(w, clamp(hz * 5.1, 300, 1400), 0.5 + 0.5 * vel, 0.03, 0.0008); partial(w, clamp(hz * 2.76, 150, 900), 0.5, 0.025, 0.001); done(w, { gain: -20 + 8 * vel, pan: 0.1 });
}

// ---------- drum machines, two flavours. Every take is a little different ----------
const BOOM = { kick: 43, drop: 2.2, kdie: 0.42, snare: 165, sdie: 0.17, noise: 5200, clap: 0.16, hat: 0.035, open: 0.5, metal: 302, tone: 7600, rim: 410, bell: 520, bdie: 0.28, tom: 92, tdie: 0.4 };
const PUNCH = { kick: 56, drop: 3.6, kdie: 0.11, snare: 218, sdie: 0.075, noise: 9500, clap: 0.07, hat: 0.018, open: 0.22, metal: 418, tone: 10500, rim: 620, bell: 590, bdie: 0.11, tom: 138, tdie: 0.15 };
const hit = (s, len, make, pan = 0, gain = 0) => { const v = voice(s, len); make(v); done(v, { pan, gain }); };
const kickOf = (k) => (s, { vel }) => {
  const f = k.kick * between(s.R, 0.985, 1.015), deep = k.kdie > 0.2;
  hit(s, Math.min(2, k.kdie * 5.5), (v) => {
    osc(v, 'sine', steps(v, (t) => f * (1 + k.drop * (0.5 + 0.7 * vel) * Math.exp(-t / (deep ? 0.02 : 0.012)) + (deep ? 0.25 * Math.exp(-t / 0.12) : 0))), { phase: 0 });
    drive(v.y, deep ? 0.5 + 1.2 * vel : 1.2 + 2.2 * vel); env(v, { a: deep ? 0.002 : 0.0006, die: k.kdie * (0.8 + 0.3 * vel) });
  });
  burst(s, { type: 'low', cut: (deep ? 900 : 2200) + 5500 * vel * vel, die: deep ? 0.004 : 0.003, len: 0.03, gain: (deep ? -22 : -13) + 10 * vel });
};
const snareOf = (k) => (s, { vel }) => {
  const f = k.snare * between(s.R, 0.98, 1.02);
  hit(s, k.sdie * 3, (v) => { osc(v, 'sine', steps(v, (t) => f * (1 + 0.35 * Math.exp(-t / 0.012))), { phase: 0 }); env(v, { a: 0.0008, die: k.sdie * 0.35 }); }, 0, -3);
  hit(s, k.sdie * 2, (v) => { osc(v, 'sine', steps(v, f * between(s.R, 1.76, 1.82)), { phase: 0 }); env(v, { a: 0.0008, die: k.sdie * 0.2 }); }, 0.1, -10);
  for (const side of [-0.3, 0.3]) hit(s, k.sdie * 7, (v) => {
    noise(v); filter(v, v.y, k.sdie > 0.1 ? 900 : 2000, 0.7, 'high'); filter(v, v.y, k.noise * (0.35 + 0.75 * vel), 0.6);
    env(v, { a: 0.0006, die: k.sdie * (0.55 + 0.6 * vel) });
  }, side, -9 + 2 * vel);
};
const clapOf = (k) => (s, { vel }) => {
  let at = 0;
  for (let i = 0; i < 4; i++) {
    const last = i === 3;
    hit(s, last ? k.clap * 6 : 0.025, (v) => {
      v.l.at(at); noise(v); filter(v, v.y, between(s.R, 950, 1250) * (k.clap > 0.1 ? 1 : 1.35) + 1100 * vel, 0.9 + (k.clap > 0.1 ? 0 : 0.5), 'band'); filter(v, v.y, 500, 0.7, 'high');
      env(v, { a: 0.0006, die: last ? k.clap * (0.7 + 0.5 * vel) : 0.004 });
    }, between(s.R, -0.45, 0.45), last ? 0 : -3);
    at += between(s.R, 0.007, 0.012) * (k.clap > 0.1 ? 1.25 : 0.85);
  }
};
const RATIOS = [1, 1.483, 1.801, 2.555, 2.634, 3.903];
const hatOf = (k, open) => (s, { vel }) => {
  const die = (open ? k.open : k.hat) * (0.7 + 0.5 * vel), f = k.metal * between(s.R, 0.99, 1.01);
  hit(s, die * 6, (v) => {
    for (const r of RATIOS) osc(v, 'square', steps(v, f * r), { amp: 0.16 });
    noise(v, 0.5);
    filter(v, v.y, k.tone * (0.55 + 0.6 * vel), 0.8, 'band'); filter(v, v.y, k.tone > 9000 ? 7000 : 4500, 0.7, 'high');
    if (open) { env(v, { a: 0.001, die: die * 1.4 }); sway(v, 0.12, between(s.R, 11, 15), s.R() * 6); } else env(v, { a: 0.0004, die });
  }, 0.25);
};
const rimOf = (k) => (s, { vel }) => {
  const f = k.rim * between(s.R, 0.985, 1.015);
  hit(s, 0.18, (v) => { partial(v, f, 1, 0.022, 0.0004); partial(v, f * 3.52, 0.25 + 0.7 * vel * vel, 0.01, 0.0003); partial(v, f * 0.45, 0.4, 0.02, 0.001); drive(v.y, 1 + 2 * vel); });
  burst(s, { type: 'high', cut: 1500 + 3500 * vel, die: 0.0015, len: 0.012, gain: -15 + 8 * vel });
};
const cowbellOf = (k) => (s, { vel }) => {
  const f = k.bell * between(s.R, 0.995, 1.005);
  hit(s, k.bdie * 6, (v) => {
    osc(v, 'square', steps(v, f), { amp: 0.6 }); osc(v, 'square', steps(v, f * 1.482), { amp: 0.5 });
    filter(v, v.y, f * (1.6 + 1.8 * vel), 1.6, 'band'); drive(v.y, 0.5 + vel);
    for (let i = 0; i < v.n; i++) { const t = i * v.dt; v.y[i] *= Math.min(1, t / 0.0008) * (0.55 * Math.exp(-t / 0.018) + 0.45 * Math.exp(-t / k.bdie)); }
  }, -0.15);
};
const tomOf = (k) => (s, { vel }) => {
  const f = k.tom * between(s.R, 0.98, 1.02), deep = k.tdie > 0.2;
  hit(s, k.tdie * 5.5, (v) => {
    osc(v, 'sine', steps(v, (t) => f * (1 + (0.25 + 0.6 * vel) * Math.exp(-t / (deep ? 0.07 : 0.025)))), { phase: 0 });
    partial(v, f * 1.59, 0.15 + 0.25 * vel, k.tdie * 0.25); drive(v.y, deep ? 0.6 : 1.5); env(v, { a: 0.001, die: k.tdie });
  });
  burst(s, { cut: (deep ? 700 : 1500) + 2500 * vel, die: 0.006, len: 0.04, gain: -19 + 9 * vel });
};

// ---------- effects. riser and crackle last as long as the note they are given ----------
function riser(s, { secs, vel }) { // noise and a tone climbing to the end of the note
  const len = clamp(secs, 0.25, 30), turn = s.R() * 6;
  for (const side of [-1, 1]) hit(s, len + 0.06, (v) => {
    noise(v); filter(v, v.y, (t) => 250 * (20 + 40 * vel) ** clamp(t / len, 0, 1), 1.6 + vel, 'band');
    for (let i = 0; i < v.n; i++) { const u = Math.min(1, (i * v.dt) / len); v.y[i] *= (0.06 + 0.94 * u * u) * Math.min(1, Math.max(0, (len + 0.05 - i * v.dt) / 0.05)); }
    sway(v, 0.15, 3.1, turn + side);
  }, 0.7 * side);
  hit(s, len + 0.06, (v) => {
    osc(v, 'saw', steps(v, (t) => 110 * (4 + 4 * vel) ** clamp(t / len, 0, 1)), { amp: 0.2 });
    filter(v, v.y, (t) => 300 + 5000 * vel * clamp(t / len, 0, 1), 0.9);
    for (let i = 0; i < v.n; i++) { const u = Math.min(1, (i * v.dt) / len); v.y[i] *= u * u * Math.min(1, Math.max(0, (len + 0.05 - i * v.dt) / 0.05)); }
  }, 0, -6);
}
function impact(s, { vel }) { // a low hit with a wide wash that dies away
  hit(s, 2.6, (v) => { osc(v, 'sine', steps(v, (t) => 38 * (1 + 2.5 * Math.exp(-t / 0.06))), { phase: 0 }); drive(v.y, 1 + 1.5 * vel); env(v, { a: 0.002, die: 0.55 }); });
  for (const side of [-1, 1]) hit(s, 3, (v) => {
    noise(v); filter(v, v.y, (t) => 200 + (1500 + 8000 * vel * vel) * Math.exp(-t / 0.25), 0.7);
    env(v, { a: 0.001, die: 0.5 });
  }, 0.8 * side, -8);
  hit(s, 1.6, (v) => { for (const [f, a] of [[173, 1], [262, 0.6], [397, 0.4], [611, 0.3 * vel], [1017, 0.3 * vel * vel]]) partial(v, f * between(s.R, 0.98, 1.02), a * 0.4, 0.3, 0.002); }, 0.2, -12);
  burst(s, { type: 'low', cut: 2000 + 7000 * vel, die: 0.008, len: 0.06, gain: -10 });
}
function crackle(s, { secs, vel }) { // the bed under an old record: hiss, ticks and a few pops
  const len = clamp(secs, 0.25, 60);
  for (const side of [-1, 1]) hit(s, len, (v) => {
    noise(v, 0.012); filter(v, v.y, 3500 + 4000 * vel, 0.5);
    const rate = 9 + 16 * vel;
    for (let t = v.R() / rate; t < len; t += -Math.log(1 - v.R() * 0.999) / rate) {
      const big = v.R() < 0.04, i0 = Math.round(t / v.dt), a = (big ? 0.7 : 0.06 + 0.3 * v.R() ** 3) * (v.R() < 0.5 ? -1 : 1), die = (big ? 0.0012 : 0.00012 + 0.0003 * (1 - vel)) * SR;
      for (let i = 0; i < die * 6 && i0 + i < v.n; i++) v.y[i0 + i] += a * Math.exp(-i / die) * (i < 2 ? 0.5 : 1) * (big ? Math.sin(i * 0.21) + 0.3 : 1);
    }
    filter(v, v.y, 250, 0.7, 'high');
    const edge = Math.min(0.02, len / 4); for (let i = 0; i < v.n; i++) v.y[i] *= Math.min(1, (i * v.dt) / edge, Math.max(0, len - i * v.dt) / edge);
  }, 0.6 * side);
}

// ---------- inline instruments ----------
const WAVES = ['sine', 'triangle', 'saw', 'square', 'pulse', 'noise'];
const VOWELS = { a: [800, 1150, 2900], e: [500, 1750, 2500], i: [300, 2250, 3000], o: [500, 900, 2450], u: [325, 700, 2400] };
const FILTERS = { lp: 'low', hp: 'high', bp: 'band' };
const SYNTH_DEFAULTS = {
  wave: 'saw', unison: 1, detune: 12, sub: 0, fm: 0, ratio: 2, fold: 0, crush: 0,
  filter: 'lp', cutoff: 2400, res: 1.2, env: [0.008, 0.18, 0.65, 0.18],
  lfo: 'cutoff', lfoRate: 0, lfoDepth: 0, noise: 0, formant: null,
};

export function makeSynth(spec = {}) {
  if (!spec || ![null, Object.prototype].includes(Object.getPrototypeOf(spec))) {
    throw new TypeError('makeSynth() expects an options object');
  }
  checkOptions('makeSynth()', spec, Object.keys(SYNTH_DEFAULTS));
  const o = { ...SYNTH_DEFAULTS, ...spec };
  for (const [key, choices] of Object.entries({
    wave: WAVES, filter: Object.keys(FILTERS), lfo: ['cutoff', 'pitch', 'amp'], formant: [...Object.keys(VOWELS), null],
  })) {
    if (!choices.includes(o[key])) throw new RangeError(`makeSynth() ${key} must be one of ${choices.map(String).join(', ')}`);
  }
  for (const [key, min, max] of [
    ['unison', 1, 7], ['detune', 0, 80], ['sub', 0, 1], ['fm', 0, 12], ['ratio', 0.25, 16],
    ['fold', 0, 1], ['crush', 0, 1], ['cutoff', 60, 16000], ['res', 0.5, 14],
    ['lfoRate', 0.1, 24], ['lfoDepth', 0, 1], ['noise', 0, 1],
  ]) {
    const value = o[key];
    if (key === 'lfoRate' && value === 0 && !Object.hasOwn(spec, key)) continue;
    if (!Number.isFinite(value) || value < min || value > max || (key === 'unison' && !Number.isInteger(value))) {
      throw new RangeError(`makeSynth() ${key} must be ${key === 'unison' ? 'an integer' : 'a number'} from ${min} to ${max}`);
    }
  }
  if (!Array.isArray(o.env) || o.env.length !== 4 || [...o.env].some((x, i) => !Number.isFinite(x) || x < 0 || (i === 2 && x > 1))) {
    throw new RangeError('makeSynth() env needs [attack, decay, sustain, release] with nonnegative seconds and sustain from 0 to 1');
  }
  o.env = [...o.env];
  return inlineVoice(o);
}

function foldSample(x) {
  const p = x + 1 - 4 * Math.floor((x + 1) / 4);
  return 1 - Math.abs(p - 2);
}

const blep = (p, d) => {
  if (p < d) { const u = p / d; return 2 * u - u * u - 1; }
  if (p > 1 - d) { const u = (p - 1) / d; return 2 * u + u * u + 1; }
  return 0;
};

function synthOsc(v, c, o, ratio, amp, phase) {
  const top = c.top * ratio;
  if (top >= TOP) return;
  const { wave, fm: index, ratio: modRatio, fold } = o;
  const kind = wave === 'triangle' ? 'tri' : wave === 'pulse' ? 'saw' : wave;
  // Leave room for modulation and nonlinear harmonics before reading the source.
  const modulation = Math.min(index, Math.max(0, (TOP / top - 1) / modRatio - 2));
  const folded = fold && top < 2200;
  const lookup = table(kind, top * (folded ? 4 : 1) * (1 + modulation * modRatio));
  const polySaw = wave === 'saw' && !modulation && !folded && top < 1100;
  let p = phase, q = 0;
  for (let b = 0, i = 0; i < v.n; b++) {
    let d = c[b] * ratio;
    const dd = (c[b + 1] - c[b]) * ratio / B;
    const width = 0.24 + 0.025 * Math.sin(TAU * 0.8 * i * v.dt);
    for (const end = Math.min(v.n, i + B); i < end; i++) {
      const mod = p + (modulation ? modulation * Math.sin(TAU * q) / TAU : 0);
      const turn = mod - Math.floor(mod);
      const pos = turn * N, j = pos | 0;
      let x = polySaw ? 1 - 2 * turn + blep(turn, d) : lookup[j] + (lookup[j + 1] - lookup[j]) * (pos - j);
      if (wave === 'pulse') {
        const offset = pos + width * N, k = (offset | 0) & MASK;
        x -= lookup[k] + (lookup[k + 1] - lookup[k]) * (offset - (offset | 0));
      }
      if (folded) x = foldSample(x * (1 + 3.4 * fold));
      v.y[i] += x * amp;
      p += d; q += d * modRatio; d += dd;
    }
    p -= Math.floor(p); q -= Math.floor(q);
  }
}

function resonators(v, center) {
  const source = v.y.slice();
  for (let band = 0; band < 3; band++) {
    const peak = source.slice();
    filter(v, peak, (t) => center(t, band), 5 + band * 2, 'band');
    for (let i = 0; i < v.n; i++) v.y[i] += peak[i] * (1.4 - 0.3 * band);
  }
}

function finishSynth(v, n, shape, pan = 0) {
  const [attack, decay, sustain, release] = shape;
  env(v, { a: Math.min(n.secs * 0.6, Math.max(0.002, attack * v.k.attack)), die: Math.max(0.0001, decay),
    hold: sustain, rel: Math.max(0.0005, release / 9), off: n.secs, swell: n.swell });
  done(v, { pan });
}

function inlineVoice(o, color) {
  const [ , , , release] = o.env;
  return (s, n) => {
    const v = voice(s, n.secs + Math.max(0.04, release));
    const vel = clamp(n.vel, 0, 1), pitch = line(s, n, { drift: 0 });
    const lfo = (t) => o.lfoRate ? o.lfoDepth * Math.sin(TAU * o.lfoRate * t) : 0;
    const hz = o.lfo === 'pitch' ? (t) => pitch(t) * cents(45 * lfo(t)) : pitch;
    const c = steps(v, hz);
    if (o.wave === 'noise') {
      noise(v, 3.4);
      filter(v, v.y, (t) => hz(t) * v.k.pitch / v.k.cut, 2.4 - vel * 1.6, 'band');
    } else {
      for (let i = 0; i < o.unison; i++) {
        const offset = o.unison === 1 ? 0 : (2 * i / (o.unison - 1) - 1) * o.detune / 2;
        synthOsc(v, c, o, cents(offset), 1 / o.unison, i ? s.R() * 0.2 : 0);
      }
    }
    osc(v, 'sine', c, { amp: o.sub * 0.65, ratio: 0.5, phase: 0 });
    if (o.noise) {
      const breath = noise(v, o.noise * 0.32, new Float32Array(v.n));
      filter(v, breath, (t) => hz(t) * 2, 0.8, 'band');
      for (let i = 0; i < v.n; i++) v.y[i] += breath[i] * (0.25 + 0.75 * Math.exp(-i * v.dt / 0.035));
    }
    if (color) color(v, c, vel, n);
    if (o.crush) {
      const levels = 2 ** (13 - 8 * o.crush), step = 1 + Math.floor(4 * o.crush);
      let held = 0;
      for (let i = 0; i < v.n; i++) {
        if (i % step === 0) held = Math.round(v.y[i] * levels) / levels;
        v.y[i] += (held - v.y[i]) * o.crush * 0.55;
      }
    }
    if (o.formant) resonators(v, (_, band) => VOWELS[o.formant][band]);
    const cutoff = o.cutoff * (o.filter === 'hp' ? 0.7 + 0.3 * vel : 0.27 + 0.73 * vel);
    filter(v, v.y, o.lfo === 'cutoff' && o.lfoRate ? (t) => cutoff * 2 ** (2 * lfo(t)) : cutoff, o.res, FILTERS[o.filter]);
    if (o.lfo === 'amp' && o.lfoRate) sway(v, 0.65 * o.lfoDepth, o.lfoRate, 0);
    finishSynth(v, n, o.env);
  };
}

const basicVoice = (wave, color) => inlineVoice({ ...SYNTH_DEFAULTS, wave, cutoff: wave === 'noise' ? 14500 : wave === 'saw' ? 6500 : 14500, res: 0.72 }, color);
const sineVoice = basicVoice('sine', (v, c, vel) => {
  osc(v, 'sine', c, { ratio: 3, amp: 0.15 * vel ** 2, phase: 0 });
});
const triangleVoice = basicVoice('triangle', (v, c, vel) => {
  // The first saturation overtone, synthesized below the frequency limit.
  osc(v, 'sine', c, { ratio: 3, amp: 0.16 * vel ** 2, phase: 0.5 });
});

const foldlead = inlineVoice({ ...SYNTH_DEFAULTS, wave: 'sine', cutoff: 10500 }, (v, c, vel) => {
  const folded = new Float32Array(v.n);
  synthOsc({ ...v, y: folded }, c, { wave: 'sine', fm: 0, fold: 0.12 + 0.52 * vel }, 1, 0.55, 0);
  for (let i = 0; i < v.n; i++) v.y[i] += folded[i];
  osc(v, 'sine', c, { ratio: 0.5, amp: 0.18, phase: 0 });
});
const formantvox = inlineVoice({ ...SYNTH_DEFAULTS, cutoff: 12000, env: [0.055, 0.3, 0.76, 0.25] }, (v, c, vel, n) => {
  resonators(v, (t, band) => {
    const u = smooth(t / (n.secs * 0.8));
    return (1 - u) * VOWELS.u[band] + u * VOWELS.a[band];
  });
});
const neurobass = inlineVoice({ ...SYNTH_DEFAULTS, unison: 3, detune: 14, cutoff: 6800 }, (v, c, vel) => {
  osc(v, 'sine', c, { amp: 0.65, phase: 0 });
  const notch = filter(v, v.y.slice(), (t) => 650 + 470 * Math.sin(TAU * 1.35 * t), 2.2, 'band');
  for (let i = 0; i < v.n; i++) {
    const x = v.y[i] - notch[i] * 0.85;
    v.y[i] = c.top < 900 ? Math.tanh(x * (1 + vel) + 0.18) - Math.tanh(0.18) : x;
  }
});
function pluckbell(s, n) {
  const v = voice(s, n.secs + 0.24), c = steps(v, line(s, n, { drift: 0 }));
  fm(v, c, 2.37, (t) => (0.04 + n.vel * 0.42) * Math.exp(-t / 0.16), 0.8);
  partial(v, n.hz * 5.41, 0.36 * n.vel ** 2, 0.13);
  partial(v, n.hz * 7.13, 0.19 * n.vel ** 2, 0.09);
  finishSynth(v, n, [0.004, 0.4, 0.12, 0.24]);
}
function grainpad(s, n) {
  const shape = [0.09, 0.3, 0.75, 0.28];
  const core = voice(s, n.secs + shape[3]), c = steps(core, line(s, n, { drift: 0 }));
  osc(core, 'sine', c, { amp: 0.65, phase: 0 });
  finishSynth(core, n, shape);
  for (const side of [-1, 1]) {
    const v = voice(s, n.secs + shape[3]);
    const length = Math.round(0.095 / v.dt), hop = Math.round(length / 3);
    for (let start = -hop * 2; start < v.n; start += hop) {
      const ratio = s.R() < n.vel * 0.48 ? 3 : 2;
      const step = n.hz * v.k.pitch * ratio * cents((s.R() - 0.5) * 14) / SR;
      const phase = s.R();
      if (step * SR >= TOP) continue;
      for (let j = Math.max(0, -start); j < length && start + j < v.n; j++) {
        const window = Math.sin(Math.PI * j / length);
        v.y[start + j] += 0.22 * window ** 2 * Math.sin(TAU * (phase + step * j));
      }
    }
    finishSynth(v, n, shape, side * 0.68);
  }
}
function chaosdrone(s, n) {
  const shape = [0.09, 0.35, 0.8, 0.3], v = voice(s, n.secs + shape[3]);
  const c = steps(v, line(s, n, { drift: 0 }));
  let phase = 0;
  for (let b = 0, i = 0; i < v.n; b++) {
    const index = (0.16 + n.vel * 0.48) * (0.8 + 0.2 * Math.sin(i * v.dt * 2.9));
    for (const end = Math.min(v.n, i + B); i < end; i++) {
      const p = TAU * phase, q = p * 2, beat = i * v.dt * 3.5;
      const cross = Math.sin(q + beat + 0.35 * Math.sin(p));
      v.y[i] = Math.sin(p + index * cross) + 0.35 * Math.sin(q + index * Math.sin(p + cross * 0.3));
      phase += c[b];
    }
    phase -= Math.floor(phase);
  }
  finishSynth(v, n, shape);
}
function chordstab(s, n) {
  const shape = [0.004, 0.07, 0.35, 0.16];
  for (const side of [-1, 1]) {
    const v = voice(s, n.secs + shape[3]), c = steps(v, line(s, n, { drift: 0 }));
    osc(v, 'saw', c, { amp: 0.75, phase: 0 });
    osc(v, 'saw', c, { ratio: cents((side < 0 ? 300 : 700) + side * 5), amp: 0.38, phase: 0 });
    filter(v, v.y, (t) => 600 + 4600 * n.vel * Math.exp(-t / 0.09), 1.6);
    finishSynth(v, n, shape, side * 0.7);
  }
}
const wobblebass = inlineVoice({ ...SYNTH_DEFAULTS, sub: 0.32, cutoff: 1750, res: 2.3, lfoRate: 4, lfoDepth: 0.65 });
function laserzap(s, n) {
  const v = voice(s, 0.38);
  const c = steps(v, (t) => (160 + Math.min(n.hz, 1200) * 0.2) * (1 + (4 + n.vel * 11) * Math.exp(-t / 0.033)));
  fm(v, c, 1.43, (t) => (0.65 + n.vel * 1.7) * Math.exp(-t / 0.075));
  env(v, { a: 0.002, die: 0.073 });
  done(v);
}
function metalperc(s, n) {
  const v = voice(s, 0.4), base = 340 + Math.min(n.hz, 1500) * 0.25;
  for (const [i, ratio] of [1, 1.43, 2.17, 2.89, 4.13, 5.67].entries()) {
    partial(v, base * ratio * between(s.R, 0.97, 1.03), (0.43 + n.vel * i * 0.12) / (1 + i * 0.45), 0.075 / (1 + i * 0.23), 0.002);
  }
  done(v);
}

// ---------- the list ----------
const LIST = {}; // name: [function, group, level, flags, what it suits]
const add = (name, fn, group, level, about, flags = '') => { LIST[name] = { fn, group, level, about }; for (const f of flags.split(' ').filter(Boolean)) fn[f] = true; };
const HELD = 'glides holds sings';
add('tinepiano', tinepiano, 'keys', -21, 'A mellow tine electric piano that barks when hit hard, for soul, lo-fi and late-night chords.');
add('reedpiano', reedpiano, 'keys', -21, 'A nasal reed electric piano with a shivering level, for funk chords and bluesy lines.');
add('fmkeys', fmkeys, 'keys', -21, 'Glassy digital keys with a bright strike, for ballads, city pop and clean chords.');
add('clav', clav, 'keys', -21, 'A short, snappy keyed string for funk rhythms and riffs that need bite.');
add('drawbar', drawbar, 'keys', -22, 'A drawbar organ through a turning speaker, for held chords, gospel swells and stabs.', 'holds');
add('toypiano', toypiano, 'keys', -21, 'A small tinny toy piano for childlike, quirky or eerie tunes.');
add('chipkeys', chipkeys, 'keys', -23, 'Old game console pulse waves, for retro game tunes and fast arpeggios.', 'glides sings');
add('glasskeys', glasskeys, 'keys', -21, 'Pure ringing glass tones for dreamy figures, bells and quiet sparkle.');
add('tapechoir', tapechoir, 'keys', -23, 'A wavering choir as if played from tape, for nostalgic held chords.', HELD);
add('tapestrings', tapestrings, 'keys', -23, 'A wobbly, band-limited string section from tape, for melancholy chords and lines.', HELD);
add('warmpad', warmpad, 'pad', -25, 'A soft wide pad that fills the middle behind almost anything.', HELD);
add('sweeppad', sweeppad, 'pad', -25, 'A pad whose filter slowly opens and closes, for builds and long transitions.', HELD);
add('darkpad', darkpad, 'pad', -25, 'A low, muffled pad for tension, night scenes and drones.', HELD);
add('airpad', airpad, 'pad', -26, 'A breathy pad made of tuned noise, for space, weather and calm.', 'glides holds');
add('shimmerpad', shimmerpad, 'pad', -25, 'A pad with twinkling high octaves, for wonder, reveals and endings.', HELD);
add('monolead', monolead, 'lead', -19, 'A fat single-voice lead that slides between notes, for hooks and solos.', HELD);
add('supersaw', supersaw, 'lead', -20, 'A huge wide stack of saws for big chords and euphoric leads.', HELD);
add('squarelead', squarelead, 'lead', -20, 'A clear hollow lead for melodies that must cut through without harshness.', HELD);
add('acid', acid, 'lead', -19, 'A resonant squelching line for acid and techno; play hard notes for the accents.', 'glides holds');
add('softpluck', softpluck, 'pluck', -20, 'A rounded synth pluck for arpeggios and light rhythmic chords.');
add('synthharp', synthharp, 'pluck', -20, 'A clear plucked string for rolled chords and flowing arpeggios.');
add('synthkalimba', synthkalimba, 'pluck', -19, 'A thumb piano with a woody box, for gentle repeating patterns.');
add('subbass', subbass, 'bass', -17, 'A round clean sub that sits under everything without crowding it.', 'glides holds');
add('glidesub', glidesub, 'bass', -16, 'A sliding sub with a punchy front, for trap and drill style low ends.', 'glides holds');
add('reese', reese, 'bass', -18, 'A thick beating detuned bass for drum and bass, garage and dark grooves.', 'glides holds');
add('fmbass', fmbass, 'bass', -17, 'A punchy digital bass with a hard knock, for pop, house and electro.', 'glides');
add('slapbass', slapbass, 'bass', -18, 'A snapping thumb-and-pop bass for funk and disco lines.', 'glides');
add('logbass', logbass, 'bass', -16, 'A log-drum bass that drops into the note and hangs on, for amapiano grooves.', 'glides');
for (const [p, k, what] of [['boom', BOOM, 'Deep booming'], ['punch', PUNCH, 'Tight punchy']]) {
  add(`${p}Kick`, kickOf(k), 'drums', -16, `${what} machine kick.`, 'drum');
  add(`${p}Snare`, snareOf(k), 'drums', -18, `${what} machine snare for the backbeat.`, 'drum');
  add(`${p}Clap`, clapOf(k), 'drums', -20, `${what} machine handclap.`, 'drum');
  add(`${p}Hat`, hatOf(k, false), 'drums', -27, `${what} closed hi-hat for steady time.`, 'drum');
  add(`${p}HatOpen`, hatOf(k, true), 'drums', -27, `${what} open hi-hat for off-beat lift.`, 'drum');
  add(`${p}Rim`, rimOf(k), 'drums', -21, `${what} rim click for quiet backbeats.`, 'drum');
  add(`${p}Cowbell`, cowbellOf(k), 'drums', -23, `${what} machine cowbell for accents and patterns.`, 'drum');
  add(`${p}Tom`, tomOf(k), 'drums', -19, `${what} machine tom for fills.`, 'drum');
}
// drum: played with x hits. long: give it the whole length it should last.
add('riser', riser, 'fx', -22, 'Noise and tone climbing for the length of the note, to lead into a drop or a cut.', 'drum long');
add('impact', impact, 'fx', -18, 'A big low hit with a long wash, for drops, titles and scene changes.', 'drum');
add('crackle', crackle, 'fx', -32, 'A vinyl crackle and hiss bed lasting as long as the note, for lo-fi texture.', 'drum long');

add('sine', sineVoice, 'waves', -23, 'A smooth sine tone with a gentle harmonic glow under pressure.');
add('triangle', triangleVoice, 'waves', -23, 'A clean triangle tone that softens at the peaks when played hard.');
add('saw', basicVoice('saw'), 'waves', -23, 'A bright sawtooth with a lowpass that opens under pressure.');
add('square', basicVoice('square'), 'waves', -23, 'A hollow square tone with a punchy harmonic body.');
add('pulse', basicVoice('pulse'), 'waves', -23, 'A narrow pulse with a gently shifting width.');
add('noise', basicVoice('noise'), 'waves', -23, 'A breathy noise tone whose resonant band follows the note.');
add('foldlead', foldlead, 'leads', -23, 'A folded lead with a rounded octave below the note.');
add('formantvox', formantvox, 'pads', -23, 'A sustained voice that opens from a rounded to a broad vowel.');
add('neurobass', neurobass, 'basses', -23, 'A beating saw bass with a moving notch and a gritty edge.');
add('pluckbell', pluckbell, 'plucks', -23, 'A struck FM bell with a clear pitch and inharmonic shimmer.');
add('grainpad', grainpad, 'pads', -23, 'A wide cloud of overlapping grains around a steady center tone.');
add('chaosdrone', chaosdrone, 'pads', -23, 'A dark sustained tone shaped by two cross-modulated oscillators.');
add('chordstab', chordstab, 'keys', -23, 'A wide resonant stab with a detuned minor third and fifth.');
add('wobblebass', wobblebass, 'basses', -23, 'A deep bass with a resonant filter sweeping in rhythm.');
add('laserzap', laserzap, 'fx', -23, 'A fast descending FM sweep with a sharp percussive edge.', 'drum');
add('metalperc', metalperc, 'drums', -23, 'A short metallic strike with six inharmonic ringing frequencies.', 'drum');

export const SYNTHS = Object.fromEntries(Object.entries(LIST).map(([k, x]) => [k, x.fn]));
// How loud each one sits in a band: the loudness (LUFS) of one full-force note, as LEVEL in instruments.js.
export const SYNTH_LEVEL = Object.fromEntries(Object.entries(LIST).map(([k, x]) => [k, x.level]));
export const synthInfo = Object.fromEntries(Object.entries(LIST).map(([k, x]) => [k, { group: x.group, about: x.about }]));
