// The building blocks. Pure maths: runs the same in Node and in the browser, no dependencies.
export const NAME = 'foley'; // the working name lives here and nowhere else in the code
export const SR = 48000;
export const TAU = 2 * Math.PI;
export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const db = (x) => 10 ** (x / 20);
export const toDb = (x) => 20 * Math.log10(Math.max(x, 1e-9));
export const rng = (seed) => {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
export const hash = (s) => [...String(s)].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

// ---------- helpful errors ----------
export const pick = (what, key, table) => {
  if (Object.hasOwn(table, key)) return table[key];
  throw new Error(`No ${what} "${key}". Use: ${Object.keys(table).join(', ')}`);
};
export const checkOptions = (where, given, allowed) => {
  for (const k of Object.keys(given || {})) if (!allowed.includes(k)) throw new Error(`${where} has no option "${k}". Use: ${allowed.join(', ')}`);
};
const seconds = (where, v) => {
  if (!(typeof v === 'number' && v > 0 && v <= 600)) throw new Error(`${where} needs a length in seconds above 0 (up to 600), got ${v}`);
  return v;
};

// A value that can move: 440, [from, to] or t => value
const curve = (v, secs, where) => {
  if (typeof v === 'function') return v;
  if (Array.isArray(v)) {
    const [a, b] = v;
    if (!Number.isFinite(a) || !Number.isFinite(b)) throw new Error(`${where}: a glide is written [from, to] with two numbers, got [${v}]`);
    if (a > 0 && b > 0) return (t) => a * (b / a) ** clamp(t / secs, 0, 1);
    return (t) => a + (b - a) * clamp(t / secs, 0, 1);
  }
  if (!Number.isFinite(v)) throw new Error(`${where}: expected a number, [from, to] or t => value, got ${v}`);
  return () => v;
};

// ---------- one layer of sound. Every method changes it and returns it, so calls chain ----------
// `feel` is how heavy/bright/soft/long/size reach every layer: see feelOf() below.
// A layer is mono (`y`) or stereo (`y` left, `y2` right, same length). Every method treats both channels alike.
const NEUTRAL = { pitch: 1, time: 1, cut: 1, attack: 1, soft: 0 };
export class Layer {
  constructor(secs, at, R, feel = NEUTRAL) {
    this.secs = secs; this.k = feel; this.R = R;
    this.y = new Float32Array(Math.ceil(secs * feel.time * SR));
    this.t0 = (at || 0) * feel.time; this.g = 1; this.p = 0;
  }
  get channels() { return this.y2 ? [this.y, this.y2] : [this.y]; }
  each(f) { const dt = 1 / SR / this.k.time; for (const y of this.channels) for (let i = 0; i < y.length; i++) y[i] = f(y[i], i * dt); return this; } // stereo: all of the left, then all of the right
  fade(attack = 0.003, decay = this.secs / 5) {
    const { k } = this, a = Math.max(1, attack * k.attack * SR), d = Math.exp(-1 / (Math.max(decay, 1e-4) * k.time * SR)), tail = 0.005 * SR;
    for (const y of this.channels) { const end = y.length; let e = 1; for (let i = 0; i < end; i++) { y[i] *= Math.min(1, i / a) * e * Math.min(1, (end - 1 - i) / tail); e *= d; } }
    return this;
  }
  shape(f) { const { y, y2 } = this, n = y.length; for (let i = 0; i < n; i++) { const g = f(i / n); y[i] *= g; if (y2) y2[i] *= g; } return this; }   // f gets 0..1 across the layer
  svf(fc, q, type) {
    const f = curve(fc, this.secs, `.${type}()`), k = 1 / q, mul = this.k.cut, dt = 1 / SR / this.k.time;
    for (const y of this.channels) {
      let a = 0, b = 0, g = 0, h = 0;
      for (let i = 0; i < y.length; i++) {
        if (!(i & 15)) { g = Math.tan((Math.PI * clamp(f(i * dt) * mul, 15, 21000)) / SR); h = 1 / (1 + g * (g + k)); }
        const v = (y[i] - b - (g + k) * a) * h, bp = g * v + a, lp = g * bp + b;
        a = 2 * bp - a; b = 2 * lp - b;
        y[i] = type === 'low' ? lp : type === 'high' ? v : bp * k;
      }
    }
    return this;
  }
  low(fc, q = 0.7) { return this.svf(fc, q, 'low'); }        // keep what is below fc
  high(fc, q = 0.7) { return this.svf(fc, q, 'high'); }      // keep what is above fc
  band(fc, q = 1) { return this.svf(fc, q, 'band'); }        // keep a band around fc. It can glide: band([300, 4000])
  drive(k = 2) { const n = Math.tanh(k); return this.each((x) => Math.tanh(x * k) / n); }
  gain(x) { this.g *= db(x); return this; }                  // decibels
  at(t) { this.t0 = t * this.k.time; return this; }
  pan(p) { this.p = clamp(p, -1, 1); return this; }          // -1 left, 1 right. Stereo: the far side folds into the near one, nothing is lost
}

export const MATERIAL = { // resonance ratios, base Hz, base ring time
  wood: [[1, 1.58, 2.24, 3.16, 4.3], 230, 0.055],
  metal: [[1, 1.47, 2.09, 2.56, 3.39, 4.08, 5.2], 430, 0.7],
  glass: [[1, 1.52, 2.31, 3.1, 4.4], 1750, 0.28],
  stone: [[1, 1.7, 2.6, 3.9], 420, 0.022],
  plastic: [[1, 1.9, 2.7, 4.1], 640, 0.026],
  bell: [[1, 2, 3.01, 4.17, 5.43], 520, 1.1],
  skin: [[1, 1.59, 2.14, 2.65], 150, 0.09],
};
const blep = (p, d) => (p < d ? ((p /= d), p + p - p * p - 1) : p > 1 - d ? ((p = (p - 1) / d), p * p + p + p + 1) : 0); // rounds a saw's corner so it does not alias
const WAVE = { // each takes a phase in turns and the step size
  sine: (p) => Math.sin(TAU * p),
  triangle: (p) => { p -= Math.floor(p); return p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4; },
  square: (p) => Math.tanh(4 * Math.sin(TAU * p)),
  saw: (p, d) => { p += 0.5; p -= Math.floor(p); return (2 * p - 1 - blep(p, Math.min(0.5, d))) * 0.9; },
};
const COLOR = {
  white: () => (x) => x,
  pink: () => { let a = 0, b = 0, c = 0; return (x) => { a = 0.99765 * a + x * 0.099046; b = 0.963 * b + x * 0.2965164; c = 0.57 * c + x * 1.0526913; return (a + b + c + x * 0.1848) * 0.3; }; },
  brown: () => { let a = 0; return (x) => (a = 0.985 * a + x * 0.17); },
};

let player = null; // samples.js sets this when it loads, so this file needs no import from it
export const setSamplePlayer = (fn) => { player = fn; };

export class Sound {
  constructor(R, feel = NEUTRAL) { this.R = R; this.k = feel; this.layers = []; }
  add(l) { this.layers.push(l); return l; }
  new(secs, at) { return this.add(new Layer(secs, at, this.R, this.k)); }
  noise(secs, o = {}) {
    checkOptions('s.noise()', o, ['at', 'color']);
    const l = this.new(seconds('s.noise()', secs), o.at), c = pick('noise color', o.color ?? 'white', COLOR)(), R = rng(this.R() * 2 ** 32); // its own dice, so a longer or heavier version is still the same take
    for (let i = 0; i < l.y.length; i++) l.y[i] = c(R() * 2 - 1);
    return l;
  }
  tone(freq, secs, o = {}) {
    checkOptions('s.tone()', o, ['at', 'wave', 'fm', 'ratio', 'phase']);
    const { at, wave = 'sine', fm = 0, ratio = 1, phase = 0 } = o;
    seconds('s.tone()', secs);
    const w = pick('wave', wave, WAVE), f = curve(freq, secs, 's.tone()'), m = curve(fm, secs, 's.tone() fm'), l = this.new(secs, at);
    const step = this.k.pitch / SR, dt = 1 / SR / this.k.time, { y } = l, plain = fm === 0;
    if (plain && wave === 'sine' && typeof freq === 'number') { // a steady sine: one multiply per sample, the same wave about eight times faster
      const w0 = TAU * freq * step, c = 2 * Math.cos(w0); let s1 = Math.sin(TAU * phase - w0), s2 = Math.sin(TAU * phase - 2 * w0);
      for (let i = 0; i < y.length; i++) { const v = c * s1 - s2; s2 = s1; s1 = v; y[i] = v; }
      return l;
    }
    let p = phase, q = 0;
    for (let i = 0; i < y.length; i++) {
      const t = i * dt, d = f(t) * step;
      y[i] = w(plain ? p : p + (m(t) * Math.sin(TAU * q)) / TAU, d);
      p += d; q += d * ratio;
    }
    return l;
  }
  ring(what, o = {}) { // a struck object
    checkOptions('s.ring()', o, ['at', 'pitch', 'hz', 'long', 'soft', 'secs']);
    const [ratios, base, d0] = pick('material', what, MATERIAL), { at, pitch = 1, hz, long = 1, soft = 0 } = o;
    const f0 = (hz || base) * pitch * this.k.pitch, d = d0 * long, l = this.new(o.secs || Math.min(6, d * 7), at), { y } = l, muffle = Math.max(0, soft + this.k.soft);
    ratios.forEach((r, i) => {
      const f = f0 * r * (hz ? 1 : 0.985 + this.R() * 0.03), a = ((0.75 + this.R() * 0.25) / (1 + i * 0.4)) * Math.exp((-f * muffle) / 2500);
      if (f > 20000) return;
      const r1 = Math.exp(-(1 + i * 0.45) / (d * this.k.time * SR)), w = (TAU * f) / SR, c = 2 * r1 * Math.cos(w), r2 = r1 * r1, rise = 0.0006 * SR; // a decaying sine, one multiply at a time
      let s1 = -Math.sin(w) / r1, s2 = -Math.sin(2 * w) / r2;
      for (let n = 0; n < y.length; n++) { const s = c * s1 - r2 * s2; s2 = s1; s1 = s; y[n] += a * s * Math.min(1, n / rise); }
    });
    const tail = Math.min(y.length, 480);
    for (let i = 0; i < tail; i++) y[y.length - 1 - i] *= i / tail;
    return l;
  }
  pluck(hz, secs, o = {}) { // a plucked string: guitar, harp, upright bass, a snapped cable
    checkOptions('s.pluck()', o, ['at', 'ring', 'soft', 'damp', 'where']);
    const { at, ring = 2, soft = 0.3, damp = 0.3, where = 0.18 } = o; // ring: seconds to fade. soft: 0 pick .. 1 thumb. damp: how fast the highs die. where: 0..0.5 along the string
    const l = this.new(seconds('s.pluck()', secs), at), { y } = l, f = hz * this.k.pitch;
    if (!(f > 15 && f < 8000)) throw new Error(`s.pluck(): pitch must be between 15 and 8000 Hz, got ${f}`);
    const period = SR / f, w = (TAU * f) / SR, S = clamp(damp, 0, 1) * 0.5;
    const lag = Math.atan2(S * Math.sin(w), 1 - S + S * Math.cos(w)) / w; // delay the damping adds, so the string stays in tune
    let N = Math.floor(period - lag - 0.3), frac = period - lag - N;
    const ap = Math.sin(((1 - frac) * w) / 2) / Math.sin(((1 + frac) * w) / 2), g = 10 ** ((-3 * period) / SR / (ring * this.k.time));
    const dice = rng(this.R() * 2 ** 32), line = new Float32Array(N), cut = 1 - Math.exp((-TAU * (300 + 9000 * (1 - clamp(soft + this.k.soft * 0.4, 0, 1)) ** 2)) / SR), gap = Math.max(1, Math.round(N * where));
    let lp = 0, mean = 0;
    for (let k = 0; k < 2; k++) for (let i = 0; i < N; i++) { lp += cut * ((k ? dice() * 2 - 1 : 0) - lp); line[i] = lp; }
    const src = line.slice(); for (let i = 0; i < N; i++) { line[i] = src[i] - src[(i - gap + N) % N]; mean += line[i] / N; }
    let top = 1e-6; for (let i = 0; i < N; i++) { line[i] -= mean; top = Math.max(top, Math.abs(line[i])); }
    for (let i = 0; i < N; i++) line[i] /= top;
    let p = 0, z = 0, ax = 0, ay = 0;
    for (let i = 0; i < y.length; i++) {
      const x = line[p]; y[i] = x;
      const v = g * ((1 - S) * x + S * z); z = x;
      const out = ap * (v - ay) + ax; ax = v; ay = out;
      line[p] = out; p = p + 1 === N ? 0 : p + 1;
    }
    const tail = Math.min(y.length, 480);
    for (let i = 0; i < tail; i++) y[y.length - 1 - i] *= i / tail;
    return l;
  }
  sample(name, o = {}) { // a recording as a layer: s.sample('harp', { note: 'C4', secs: 2 })
    if (!player) throw new Error("s.sample() needs the recordings module: import 'foley' or src/samples.js");
    return player(this, name, o);
  }
  click(lo = 800, hi = 7000, o = {}) { // the first instant of contact
    checkOptions('s.click()', o, ['at', 'secs']);
    const { at, secs = 0.002 } = o;
    return this.noise(secs * 7, { at }).high(lo).low(hi).fade(0.0003, secs);
  }
  grains(count, over, make, { at = 0 } = {}) { // many tiny sounds: gravel, rain, sparks
    if (typeof make !== 'function') throw new Error('s.grains(count, seconds, (s, at, R) => ...) needs a function that makes one grain');
    for (let i = 0; i < count; i++) make(this, at + this.R() * over, this.R);
    return this;
  }
}

// ---------- heavy, bright, soft, long, size: five knobs that work on any sound ----------
// heavy, bright, soft go from -1 to 1 and 0 means "as written". long and size multiply and 1 means "as written".
export const FEEL = ['heavy', 'bright', 'soft', 'long', 'size'];
export function feelOf({ heavy = 0, bright = 0, soft = 0, long = 1, size = 1 } = {}) {
  for (const [k, v] of Object.entries({ heavy, bright, soft })) if (!(v >= -1 && v <= 1)) throw new Error(`${k} goes from -1 to 1 (0 = as written), got ${v}`);
  for (const [k, v] of Object.entries({ long, size })) if (!(v >= 0.1 && v <= 10)) throw new Error(`${k} is a multiplier from 0.1 to 10 (1 = as written), got ${v}`);
  const pitch = 2 ** (-heavy * 0.55) / size ** 0.7;
  return {
    pitch, time: long * size ** 0.5 * 2 ** (heavy * 0.25), cut: pitch ** 0.5 * 2 ** (bright * 0.8 - soft * 0.6), attack: soft > 0 ? 1 + soft * 9 : 1 / (1 - soft), soft: soft * 0.8,
    heavy, bright, softness: soft,
  };
}
// The last touch after the layers are summed: weight below 160 Hz, brightness above 3 kHz.
export function tilt({ L, R }, { heavy = 0, bright = 0, softness = 0 }) {
  const lowGain = db(heavy * 5) - 1, highGain = db(bright * 7 - softness * 5) - 1;
  if (!lowGain && !highGain) return;
  const a = 1 - Math.exp((-TAU * 160) / SR), b = 1 - Math.exp((-TAU * 3000) / SR);
  for (const y of [L, R]) { let lo = 0, mid = 0; for (let i = 0; i < y.length; i++) { const x = y[i]; lo += a * (x - lo); mid += b * (x - mid); y[i] = x + lo * lowGain + (x - mid) * highGain; } }
}

export function bounce(layers) { // add layers together in stereo
  const n = Math.ceil(Math.max(...layers.map((l) => l.t0 + l.y.length / SR)) * SR) + 1, L = new Float32Array(n), R = new Float32Array(n);
  for (const l of layers) {
    const a = ((l.p + 1) * Math.PI) / 4, i0 = Math.round(l.t0 * SR), gl = l.g * Math.cos(a) * Math.SQRT2, gr = l.g * Math.sin(a) * Math.SQRT2, { y, y2 } = l;
    if (y2) { // stereo balance, as the Web Audio panner does it: in the middle it is left to left, right to right
      const x = (Math.abs(l.p) * Math.PI) / 2, stay = l.g * Math.cos(x), move = l.g * Math.sin(x), right = l.p > 0;
      const ll = right ? stay : l.g, lr = right ? move : 0, rr = right ? l.g : stay, rl = right ? 0 : move;
      for (let i = Math.max(0, -i0); i < y.length && i0 + i < n; i++) { L[i0 + i] += y[i] * ll + y2[i] * rl; R[i0 + i] += y2[i] * rr + y[i] * lr; }
      continue;
    }
    for (let i = Math.max(0, -i0); i < y.length && i0 + i < n; i++) { L[i0 + i] += y[i] * gl; R[i0 + i] += y[i] * gr; }
  }
  return { L, R };
}

// ---------- rooms ----------
export const ROOMS = { // wet: how much. secs: how long it rings. scale: how far the walls are. pre: gap before it. damp: how dull. early: first bounces [seconds, level, side]
  none: { wet: 0 },
  small: { wet: 0.16, secs: 0.32, scale: 0.45, pre: 0.001, damp: 0.5, early: [[0.004, 0.3, -0.6], [0.007, 0.25, 0.7], [0.011, 0.18, -0.2]] },
  room: { wet: 0.15, secs: 0.7, scale: 1, pre: 0.006, damp: 0.45, early: [[0.011, 0.22, -0.7], [0.017, 0.18, 0.6], [0.026, 0.12, 0.1]] },
  hall: { wet: 0.26, secs: 2.4, scale: 1.7, pre: 0.022, damp: 0.33, early: [[0.023, 0.14, 0.7], [0.037, 0.12, -0.7], [0.051, 0.09, 0.2]] },
  outdoor: { wet: 0.12, secs: 0.45, scale: 2.2, pre: 0.05, damp: 0.22, early: [[0.085, 0.07, -0.8], [0.19, 0.045, 0.8]] },
};
export function roomOf(room) { // 'hall', 0.3 (a normal room, that wet) or { type: 'hall', wet: 0.4 }
  if (typeof room === 'number') return { ...ROOMS.room, wet: clamp(room, 0, 1) };
  if (typeof room === 'string') return pick('room', room, ROOMS);
  checkOptions('room', room, ['type', 'wet', 'secs']);
  const { type = 'room', ...rest } = room;
  return { ...pick('room', type, ROOMS), ...rest };
}
export function reverb({ L, R }, room) {
  const o = roomOf(room);
  if (!o.wet) return { L, R };
  const wet = o.wet, n = L.length + Math.ceil((o.secs + o.pre + 0.05) * SR), oL = new Float32Array(n), oR = new Float32Array(n);
  // four short smearing stages, then eight looping echoes that feed each other
  const ap = [142, 107, 379, 277].map((k) => ({ d: new Float32Array(Math.max(8, Math.round(k * Math.min(1.4, o.scale)))), p: 0 }));
  const len = [1123, 1327, 1559, 1801, 2089, 2351, 2657, 2999].map((k) => Math.round(k * o.scale) | 1), d = len.map((k) => new Float32Array(k)), p = new Int32Array(8), lp = new Float64Array(8), g = len.map((k) => 10 ** ((-3 * k) / SR / o.secs));
  const keep = 1 - o.damp, pre = Math.round(o.pre * SR);
  for (let i = 0; i < n; i++) {
    const j = i - pre; let x = j >= 0 && j < L.length ? (L[j] + R[j]) * 0.5 : 0, sum = 0, a = 0, b = 0;
    for (const s of ap) { const z = s.d[s.p], v = x + 0.6 * z; s.d[s.p] = v; x = z - 0.6 * v; if (++s.p === s.d.length) s.p = 0; }
    for (let k = 0; k < 8; k++) { lp[k] += keep * (d[k][p[k]] - lp[k]); sum += lp[k] * g[k]; }
    sum /= 4;
    for (let k = 0; k < 8; k++) { const v = lp[k] * g[k]; d[k][p[k]] = x + v - sum; if (++p[k] === len[k]) p[k] = 0; if (k % 2) b += k % 4 === 1 ? v : -v; else a += k % 4 ? -v : v; }
    oL[i] = (i < L.length ? L[i] : 0) + a * wet; oR[i] = (i < R.length ? R[i] : 0) + b * wet;
  }
  const lift = Math.min(1.5, wet / 0.15);
  for (const [t, v, side] of o.early) { const k = Math.round(t * SR), gl = v * lift * (1 - Math.max(0, side)), gr = v * lift * (1 + Math.min(0, side)); for (let i = 0; i < L.length && i + k < n; i++) { oL[i + k] += R[i] * gl; oR[i + k] += L[i] * gr; } }
  return { L: oL, R: oR };
}
