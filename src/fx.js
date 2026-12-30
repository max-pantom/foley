import { SR, TAU, db, clamp, rng, checkOptions, pick } from './dsp.js';
import { range } from './master.js';
import { SPACES } from './space.js';

export const FX = {};
const unit = (d = 1) => [0, 1, d, 'fraction'],
  sec = (d, h = 2) => [0, h, d, 'seconds'],
  bars = (d) => [1 / 256, 8, d, 'bars'],
  hz = (d) => [0, 22000, d, 'Hz'],
  gain = [-24, 24, 0, 'dB'],
  mix = unit(0.5),
  threshold = [-90, 0, -18, 'dB'],
  release = sec(0.12),
  hold = sec(0.2),
  key = [null, null, null, 'fixed stereo clip or bus name'],
  secs = [0.1, 30, 2, 'seconds'],
  low = hz(60),
  high = hz(12000);
const choice = (d, list) => [null, null, d, 'fixed: ' + list.join('|')];
const read = (x, t) => {
  if (t <= -1 || t >= x.length) return 0;
  const j = Math.floor(t),
    f = t - j;
  return (x[j] ?? 0) * (1 - f) + (x[j + 1] ?? 0) * f;
};
const pole = (f, s) => 1 - Math.exp((-TAU * f) / s);
// Process exactly the supplied window. Caller supplies zero padding for tails (seconds).
function define(kind, about, options, linear, tail, kernel) {
  FX[kind] = { about, options };
  return (opts = {}) => {
    checkOptions(kind, opts, Object.keys(options));
    const values = {},
      moving = [];
    for (const [k, [lo, hi, d, u]] of Object.entries(options)) {
      let v = opts[k] ?? d;
      if (kind === 'reverb' && ['pre', 'secs'].includes(k)) v = opts[k] ?? SPACES[values.space][k];
      if (lo === null) {
        if (u.startsWith('fixed:'))
          pick(
            kind + '.' + k,
            v,
            Object.fromEntries(
              u
                .slice(7)
                .split('|')
                .map((x) => [x, true]),
            ),
          );
        else if (k === 'pattern') {
          if (Array.isArray(v)) v = v.join('');
          if (typeof v !== 'string' || !v.length || /[^01xX.-]/.test(v))
            throw Error('pattern ' + v + ' needs 0, 1, x or -');
        } else if (v != null && typeof v !== 'string' && !v.L)
          throw Error('key ' + v + ' needs stereo clip or bus name');
      } else if (typeof v === 'function' || typeof v === 'object') moving.push(k);
      else {
        if (typeof v === 'boolean') v = +v;
        range(kind + '.' + k, v, lo, hi);
      }
      values[k] = v;
    }
    return {
      kind,
      linear,
      tail: typeof tail === 'function' ? tail(values, moving) : tail,
      // A delay counts in bars, so only the song knows its seconds: bars until the repeats are 80 dB down. `tail` stays the ceiling.
      ...(kind === 'delay' && !moving.includes('time') && !moving.includes('feedback')
        ? { tailBars: values.time * (1 + (values.feedback > 0 ? Math.ceil(Math.log(1e-4) / Math.log(values.feedback)) : 0)) }
        : {}),
      key: values.key,
      process({ L, R = L }, ctx = {}) {
        const { SR: s = SR, t0 = 0, barOf = (t) => t / 2, timeOf = (b) => b * 2, seed = 1 } = ctx,
          n = L.length,
          start = Math.round(t0 * s),
          p = { ...values };
        const a = new Float32Array(n),
          b = new Float32Array(n),
          state = {
            kind,
            L,
            R,
            a,
            b,
            s,
            start,
            barOf,
            timeOf,
            random: rng(seed),
            z: new Float64Array(512),
            buf: () => new Float32Array(n),
          };
        if (p.key != null) {
          p.key =
            typeof p.key === 'string'
              ? typeof ctx.key === 'function'
                ? ctx.key(p.key)
                : (ctx.keys?.[p.key] ?? ctx.key)
              : p.key;
          if (!p.key?.L) throw Error(kind + ' needs key clip for ' + values.key);
        }
        for (let i = 0, j; i < n; i = j) {
          const block = Math.floor((start + i) / 64) * 64;
          j = Math.min(n, block + 64 - start);
          for (const k of moving) {
            const [lo, hi] = options[k];
            p[k] = range(kind + '.' + k, ctx.at(values[k], block / s), lo, hi);
          }
          kernel(state, p, i, j);
          // Dry and wet meet only when the whole window is done: feedback effects read their own output from a and b.
          if (p.mix !== undefined) (state.blend ??= state.buf()).fill(p.mix, i, j);
        }
        if (state.blend)
          for (let m = 0; m < n; m++) {
            a[m] = L[m] + state.blend[m] * (a[m] - L[m]);
            b[m] = R[m] + state.blend[m] * (b[m] - R[m]);
          }
        state.after?.();
        return { L: a, R: b };
      },
    };
  };
}
export const delay = define(
  'delay',
  'Filtered bar echoes with stereo crossfeed',
  { time: bars(0.25), feedback: [0, 0.98, 0.45, 'gain'], tone: hz(4500), low, ping: unit(0), drift: unit(0), mix },
  true,
  60,
  ({ L, R, a, b, s, start, barOf, timeOf, z }, p, i, j) => {
    const t = (Math.floor((start + i) / 64) * 64) / s,
      d = Math.max(1, Math.round(s * (t - timeOf(barOf(t) - p.time) + 0.002 * p.drift * Math.sin(2 * t)))),
      h = pole(p.tone, s),
      l = pole(p.low, s);
    for (; i < j; i++) {
      let k = i - d;
      if (k < 0) continue;
      let x = L[k] + p.feedback * a[k],
        y = R[k] + p.feedback * b[k];
      z[0] += h * (x - z[0]);
      z[1] += h * (y - z[1]);
      z[2] += l * (z[0] - z[2]);
      z[3] += l * (z[1] - z[3]);
      x = z[0] - z[2];
      y = z[1] - z[3];
      a[i] = x + p.ping * (y - x);
      b[i] = y + p.ping * (x - y);
    }
  },
);
// Orthogonal four-line feedback network. Space controls path lengths and pre-delay.
function room(q, p, i, j) {
  const { L, R, a, b, s, z, buf } = q;
  for (let c = 0; c < 2; c++) {
    const x = c ? R : L,
      y = c ? b : a,
      k = c * 8;
    const lines = (q[c] ??= Array.from({ length: 4 }, () => buf()));
    const scale = s * (0.8 + 8 * (SPACES[p.space]?.pre ?? 0.015)) * (1 + c * 0.032);
    const A = Math.round(0.0231 * scale),
      B = Math.round(0.0297 * scale),
      C = Math.round(0.0371 * scale),
      D = Math.round(0.0413 * scale),
      pre = Math.round((p.pre ?? 0) * s),
      g = Math.exp(-0.23 / p.secs),
      h = pole(p.high ?? 14000, s),
      l = pole(p.low ?? 40, s);
    for (let m = i; m < j; m++) {
      let u = m >= pre ? x[m - pre] : 0;
      z[k] += h * (u - z[k]);
      z[k + 1] += l * (z[k] - z[k + 1]);
      u = 0.25 * (z[k] - z[k + 1]);
      const r = m >= A ? lines[0][m - A] : 0,
        v = m >= B ? lines[1][m - B] : 0,
        w = m >= C ? lines[2][m - C] : 0,
        t = m >= D ? lines[3][m - D] : 0,
        f = (r + v + w + t) * 0.5;
      lines[0][m] = u + g * (r - f);
      lines[1][m] = u + g * (v - f);
      lines[2][m] = -u + g * (w - f);
      lines[3][m] = u + g * (t - f);
      y[m] = r - v + w + t;
    }
  }
}
export const reverb = define(
  'reverb',
  'Diffuse room with adjustable decay',
  { space: choice('hall', Object.keys(SPACES)), secs, pre: sec(0.027), low, high, mix },
  true,
  (p, m) => (m.length ? 32 : p.secs + p.pre),
  room,
);
function dynamics({ L, R, a, b, s, z }, p, i, j) {
  const x = p.key?.L ?? L,
    y = p.key?.R ?? p.key?.L ?? R,
    th = db(p.threshold),
    up = 1 - Math.exp(-1 / (s * p.attack)),
    down = 1 - Math.exp(-1 / (s * p.release)),
    make = db(p.makeup);
  for (; i < j; i++) {
    const peak = Math.max(Math.abs(x[i] ?? 0), Math.abs(y[i] ?? 0));
    let g;
    if (p.ratio) {
      const target = peak > th ? 1 - (th / peak) ** (1 - 1 / p.ratio) : 0;
      z[0] += (target - z[0]) * (target > z[0] ? up : down);
      g = (1 - z[0]) * make;
    } else {
      if (peak >= th) z[1] = 1 + s * p.hold;
      if (z[1]-- > 0) z[0] = 1;
      else z[0] *= 1 - down;
      g = z[0];
    }
    a[i] = L[i] * g;
    b[i] = R[i] * g;
  }
}
export const comp = define(
  'comp',
  'Stereo linked peak compression',
  { threshold, ratio: [1, 100, 4, 'ratio'], attack: sec(0.01), release, makeup: gain, key },
  false,
  0,
  dynamics,
);
export const gate = define('gate', 'Linked noise gate', { threshold, hold, release }, false, 0, dynamics);
function biquad(x, y, z, k, i, j, f, s, type, g = 0, Q = 1, add = 0) {
  const w = TAU * Math.min(0.48, f / s),
    c = Math.cos(w),
    alpha = Math.sin(w) / (2 * Q),
    A = db(g / 2);
  let a = 1 + alpha,
    b = -2 * c,
    d = 1 - alpha,
    e = alpha,
    h = 0,
    r = -alpha;
  if (type === 'mid') {
    a = 1 + alpha / A;
    d = 1 - alpha / A;
    e = 1 + alpha * A;
    h = b;
    r = 1 - alpha * A;
  }
  if (type === 'lowCut' || type === 'highCut') {
    let sign = type === 'lowCut' ? 1 : -1;
    e = r = (1 + sign * c) / 2;
    h = -2 * sign * e;
  }
  if (type === 'low' || type === 'high') {
    const sign = type === 'high' ? 1 : -1,
      C = c * sign,
      S = Math.sqrt(2 * A) * Math.sin(w),
      P = A + 1,
      M = A - 1;
    e = A * (P + M * C + S);
    h = -2 * A * sign * (M + P * C);
    r = A * (P + M * C - S);
    a = P - M * C + S;
    b = 2 * sign * (M - P * C);
    d = P - M * C - S;
  }
  let u = z[k],
    v = z[k + 1];
  for (; i < j; i++) {
    const t = x[i],
      o = (t * e + u) / a;
    u = h * t - b * o + v;
    v = r * t - d * o;
    y[i] = add ? y[i] + add * o : o;
  }
  z[k] = u;
  z[k + 1] = v;
}
export const eq = define(
  'eq',
  '180 Hz and 5 kHz shelves, Q=1 bell and cuts',
  { low: gain, mid: gain, midHz: hz(1000), high: gain, lowCut: hz(0), highCut: hz(0) },
  true,
  0.5,
  ({ L, R, a, b, z, s }, p, i, j) => {
    for (let c = 0; c < 2; c++) {
      const x = c ? R : L,
        y = c ? b : a;
      for (let m = i; m < j; m++) y[m] = x[m];
      let k = 10 * c;
      for (const t of ['low', 'mid', 'high', 'lowCut', 'highCut']) {
        if (p[t])
          biquad(
            y,
            y,
            z,
            k,
            i,
            j,
            t === 'low' ? 180 : t === 'high' ? 5000 : t === 'mid' ? p.midHz : p[t],
            s,
            t,
            p[t],
            t === 'mid' ? 1 : 0.707,
          );
        k += 2;
      }
    }
  },
);
// Two cascaded half-band stages, symmetric odd taps only.
const taps = Float64Array.from({ length: 12 }, (_, i) => {
  let n = 2 * i + 1,
    w = (Math.PI * n) / 24;
  return ((Math.sin((Math.PI * n) / 2) * 2) / (Math.PI * n)) * (0.42 + 0.5 * Math.cos(w) + 0.08 * Math.cos(2 * w));
});
// Pad once so the inner interpolation and decimation sums need no bounds checks.
function expand(input) {
  const x = new Float32Array(input.length + 24),
    y = new Float32Array(2 * input.length);
  x.set(input, 12);
  for (let i = 12, j = 0; j < y.length; i++, j += 2) {
    y[j] = x[i];
    y[j + 1] =
      taps[0] * (x[i - 0] + x[i + 1]) +
      taps[1] * (x[i - 1] + x[i + 2]) +
      taps[2] * (x[i - 2] + x[i + 3]) +
      taps[3] * (x[i - 3] + x[i + 4]) +
      taps[4] * (x[i - 4] + x[i + 5]) +
      taps[5] * (x[i - 5] + x[i + 6]) +
      taps[6] * (x[i - 6] + x[i + 7]) +
      taps[7] * (x[i - 7] + x[i + 8]) +
      taps[8] * (x[i - 8] + x[i + 9]) +
      taps[9] * (x[i - 9] + x[i + 10]) +
      taps[10] * (x[i - 10] + x[i + 11]) +
      taps[11] * (x[i - 11] + x[i + 12]);
  }
  return y;
}
function reduce(input) {
  const x = new Float32Array(input.length + 48),
    y = new Float32Array(input.length / 2);
  x.set(input, 24);
  for (let i = 24, j = 0; j < y.length; i += 2, j++)
    y[j] =
      0.5 *
      (x[i] +
        taps[0] * (x[i - 1] + x[i + 1]) +
        taps[1] * (x[i - 3] + x[i + 3]) +
        taps[2] * (x[i - 5] + x[i + 5]) +
        taps[3] * (x[i - 7] + x[i + 7]) +
        taps[4] * (x[i - 9] + x[i + 9]) +
        taps[5] * (x[i - 11] + x[i + 11]) +
        taps[6] * (x[i - 13] + x[i + 13]) +
        taps[7] * (x[i - 15] + x[i + 15]) +
        taps[8] * (x[i - 17] + x[i + 17]) +
        taps[9] * (x[i - 19] + x[i + 19]) +
        taps[10] * (x[i - 21] + x[i + 21]) +
        taps[11] * (x[i - 23] + x[i + 23]));
  return y;
}
// At the inner 2x stage the useful band occupies only half the passband.
function innerExpand(x) {
  const odd = new Float32Array(x.length + 8);
  for (let i = 3; i < x.length - 4; i++)
    odd[i + 4] =
      0.59814453125 * (x[i] + x[i + 1]) -
      0.11962890625 * (x[i - 1] + x[i + 2]) +
      0.02392578125 * (x[i - 2] + x[i + 3]) -
      0.00244140625 * (x[i - 3] + x[i + 4]);
  for (const i of [0, 1, 2, x.length - 4, x.length - 3, x.length - 2, x.length - 1])
    if (i >= 0 && i < x.length)
      odd[i + 4] =
        0.59814453125 * (x[i] + (x[i + 1] ?? 0)) -
        0.11962890625 * ((x[i - 1] ?? 0) + (x[i + 2] ?? 0)) +
        0.02392578125 * ((x[i - 2] ?? 0) + (x[i + 3] ?? 0)) -
        0.00244140625 * ((x[i - 3] ?? 0) + (x[i + 4] ?? 0));
  return { even: x, odd };
}
function innerReduce({ even, odd: x }) {
  for (let i = 4; i < even.length + 4; i++)
    even[i - 4] =
      0.5 *
      (even[i - 4] +
        0.59814453125 * (x[i - 1] + x[i]) -
        0.11962890625 * (x[i - 2] + x[i + 1]) +
        0.02392578125 * (x[i - 3] + x[i + 2]) -
        0.00244140625 * (x[i - 4] + x[i + 3]));
  return even;
}
export const dist = define(
  'dist',
  '4x waveshaping or deliberate digital degradation; follows the level, so quiet parts distort as much as loud ones',
  {
    type: choice('tube', ['tube', 'fuzz', 'fold', 'bit', 'rate']),
    amount: unit(0.5),
    tone: hz(16000),
    mix: unit(),
  },
  false,
  0,
  (q, p, i, j) => {
    const { L, R, a, b, s, z } = q,
      env = (q.env ??= q.buf()),
      up = 1 - Math.exp(-1 / (0.0005 * s)),
      down = 1 - Math.exp(-1 / (0.5 * s));
    if (!i) z[8] = 0.003;
    for (let m = i; m < j; m++) {
      const peak = Math.max(Math.abs(L[m]), Math.abs(R[m]), 0.003);
      env[m] = z[8] += (peak - z[8]) * (peak > z[8] ? up : down);
    }
    for (let c = 0; c < 2; c++) {
      const x = c ? R : L,
        y = c ? b : a,
        u = (q[c] ??= innerExpand(expand(x))),
        g = 0.18 * 140 ** (p.amount ** 0.8), // times the running peak: nearly clean at 0, crushed at 1
        slope = g * (p.type === 'fuzz' ? 2 : 1),
        make = Math.sqrt(1 + slope * slope) / slope, // the peak comes out as loud as it went in
        h = pole(p.tone, s * 4),
        step = 2 ** (14 * p.amount - 16),
        period = 1 + Math.round(95 * p.amount);
      const { even, odd } = u;
      let last = z[c];
      if (p.type === 'tube') {
        for (let m = i * 2; m < j * 2; m++) {
          const e = env[m >> 1],
            v = (even[m] * g) / e,
            w = (odd[m + 4] * g) / e,
            o = e * make;
          last += h * ((o * v) / Math.sqrt(1 + v * v) - last);
          even[m] = last;
          last += h * ((o * w) / Math.sqrt(1 + w * w) - last);
          odd[m + 4] = last;
        }
      } else
        for (let m = i * 4; m < j * 4; m++) {
          const arr = m & 1 ? odd : even,
            k = (m >> 1) + (m & 1 ? 4 : 0),
            e = env[m >> 2],
            v = (arr[k] * g) / e;
          const t =
            p.type === 'fuzz'
              ? e * make * Math.tanh(v * 2)
              : p.type === 'fold'
                ? e * make * Math.sin(v)
                : p.type === 'bit'
                  ? Math.round(arr[k] / e / step) * step * e
                  : m % period
                    ? z[c + 2]
                    : arr[k];
          z[c + 2] = t;
          last += h * (t - last);
          arr[k] = last;
        }
      z[c] = last;
      if (j === x.length) {
        y.set(reduce(innerReduce(u)));
        let dc = 0;
        for (let m = 0; m < y.length; m++) {
          dc += 0.001 * (y[m] - dc);
          y[m] -= dc;
        }
      }
    }
  },
);
const depth = unit(0.8),
  every = bars(0.25),
  at = [0, 10000, 0, 'bars'],
  size = [0.005, 2, 0.1, 'seconds'],
  pitch = [-24, 24, 0, 'semitones'],
  rate = [0, 30, 0.6, 'Hz'];
export const pump = define(
  'pump',
  'Beat ducking, release in seconds',
  { depth, every, shape: [0.1, 8, 2, 'power'], release: sec(0.3) },
  true,
  0,
  clock,
);
export const trance = define(
  'trance',
  'One binary pattern per bar',
  { pattern: [null, null, '1011', 'fixed binary string'], depth },
  true,
  0,
  clock,
);
export const stop = define(
  'stop',
  'Tape stop: slows to silence from a bar position, over a length in bars',
  { at, over: bars(0.5) },
  true,
  0,
  clock,
);
export const freeze = define(
  'freeze',
  'Hold the slice that starts at a bar position, for some bars (0: to the end)',
  { at, size, hold: [0, 10000, 0, 'bars'] },
  false,
  0,
  ({ L, R, a, b, s, start, timeOf }, p, i, j) => {
    const pos = Math.round(timeOf(p.at) * s) - start,
      n = Math.max(2, Math.round(p.size * s)),
      fade = Math.max(1, Math.min(Math.round(0.012 * s), n >> 2)),
      end = p.hold ? Math.round(timeOf(p.at + p.hold) * s) - start : Infinity;
    for (; i < j; i++) {
      const d = i - pos,
        k = d % n,
        // each turn of the loop fades in over what followed the slice, so the splice does not click
        splice = Math.min(1, k / fade),
        live = d < n ? 1 : clamp((i - end) / fade, 0, 1);
      for (const [x, y] of [
        [L, a],
        [R, b],
      ])
        y[i] =
          live === 1 ? x[i] : live * x[i] + (1 - live) * (splice * read(x, pos + k) + (1 - splice) * read(x, pos + n + k));
    }
  },
);
export const stutter = define(
  'stutter',
  'Repeat a bar subdivision',
  { at, every: bars(0.0625), times: [1, 128, 4, 'repeats'] },
  true,
  16,
  clock,
);
function clock({ L, R, a, b, s, start, barOf, timeOf }, p, i, j) {
  const pos = Math.round(timeOf(p.at ?? 0) * s) - start,
    n = p.over ? Math.max(1, Math.round(timeOf(p.at + p.over) * s) - start - pos) : 0,
    len = p.times ? Math.max(1, Math.round(timeOf(p.at + p.every) * s) - start - pos) : 0;
  for (; i < j; i++) {
    let g = 1,
      k = i,
      t = (start + i) / s,
      d = i - pos;
    if (p.pattern) {
      const bar = barOf(t);
      g = '1xX'.includes(p.pattern[Math.floor((bar - Math.floor(bar)) * p.pattern.length)]) ? 1 : 1 - p.depth;
    } else if (p.shape) {
      const beat = Math.floor(barOf(t) / p.every + 1e-10) * p.every;
      g = p.release ? 1 - p.depth * clamp(1 - (t - timeOf(beat)) / p.release, 0, 1) ** p.shape : 1;
    } else if (d >= 0) {
      if (p.times) {
        if (d < len * Math.round(p.times)) k = pos + (d % len);
      } else if (d >= n) g = 0;
      else {
        k -= (d * d) / (2 * n);
        g = Math.min(1, 10 * (1 - d / n));
      }
    }
    a[i] = g * read(L, k);
    b[i] = g * read(R, k);
  }
}
export const width = define(
  'width',
  'Mid-side spread',
  { amount: [0, 3, 1.4, 'side gain'] },
  true,
  0,
  ({ L, R, a, b }, p, i, j) => {
    for (; i < j; i++) {
      const d = (L[i] - R[i]) * (p.amount - 1) * 0.5;
      a[i] = L[i] + d;
      b[i] = R[i] - d;
    }
  },
);
export const chorus = define('chorus', 'Stereo modulated delay', { rate, depth, mix }, true, 0.04, modulate);
export const flanger = define(
  'flanger',
  'Swept short feedback delay',
  { rate, depth, feedback: [-0.95, 0.95, 0.6, 'gain'], mix },
  true,
  2,
  modulate,
);
export const comb = define(
  'comb',
  'Tuned feedback resonator',
  { hz: [20, 10000, 220, 'Hz'], feedback: [-0.98, 0.98, 0.7, 'gain'], mix },
  true,
  18,
  modulate,
);
export const phaser = define('phaser', 'Four swept all-pass stages', { rate, depth, mix }, true, 0.1, modulate);
export const tape = define(
  'tape',
  '0.6 Hz wow, 7 Hz flutter and saturation',
  { wow: unit(0.3), flutter: unit(0.15), hiss: unit(0), age: unit(0.3) },
  false,
  0,
  modulate,
);
function modulate(q, p, i, j) {
  if (q.kind === 'tape') {
    const { L, R, a, b, s, start, z, random } = q,
      h = pole(18000 - 15500 * p.age, s);
    for (; i < j; i++) {
      const t = (TAU * (start + i)) / s,
        k = i - s * (0.005 + 0.004 * p.wow * Math.sin(0.6 * t) + 0.0002 * p.flutter * Math.sin(7 * t));
      z[0] += h * (read(L, k) - z[0]);
      z[1] += h * (read(R, k) - z[1]);
      a[i] = Math.tanh(z[0] * (1 + p.age)) + 0.003 * p.hiss * (random() - 0.5);
      b[i] = Math.tanh(z[1] * (1 + p.age)) + 0.003 * p.hiss * (random() - 0.5);
    }
    return;
  }
  const { L, R, a, b, z, start, s, random } = q;
  for (let c = 0; c < 2; c++) {
    const x = c ? R : L,
      y = c ? b : a,
      f = p.feedback ?? 0,
      buf = f ? (q[c] ??= q.buf()) : x,
      h = pole(18000 - 15500 * p.age, s);
    const phase = (TAU * p.rate * Math.floor((start + i) / 64) * 64) / s + c * 1.2;
    const w = Math.tan((Math.PI * 300 * 10 ** (0.5 + 0.5 * p.depth * Math.sin(phase))) / s),
      coef = (w - 1) / (w + 1);
    for (let m = i; m < j; m++) {
      const t = (TAU * (start + m)) / s;
      if (q.kind === 'phaser') {
        let u = x[m];
        for (let k = 4 * c; k < 4 * c + 4; k++) {
          const v = coef * u + z[k];
          z[k] = u - coef * v;
          u = v;
        }
        y[m] = u;
      } else {
        let d = p.hz
          ? 1 / p.hz
          : (p.feedback === undefined ? 0.015 : 0.003) * (1 + 0.85 * p.depth * Math.sin(t * p.rate + 1.2 * c));
        y[m] = read(buf, m - s * d);
        if (f) buf[m] = x[m] + f * y[m];
        if (p.hz) {
          y[m] -= z[c];
          z[c] += 0.0008 * y[m];
        }
      }
    }
  }
}
// Crossfade two moving read heads half a cycle apart.
function transpose(x, i, time, s, ratio) {
  if (ratio === 1) return x[i];
  const span = 0.1 * s,
    u = (time * (1 - ratio)) / span,
    f = u - Math.floor(u),
    g = 0.5 - 0.5 * Math.cos(TAU * f);
  return g * read(x, i - span * f) + (1 - g) * read(x, i - span * (f < 0.5 ? f + 0.5 : f - 0.5));
}
export const shift = define(
  'shift',
  'Dual-head pitch shift',
  { semitones: pitch, mix: unit() },
  true,
  0.11,
  ({ L, R, a, b, start, s }, p, i, j) => {
    const r = 2 ** (p.semitones / 12);
    for (; i < j; i++) {
      a[i] = transpose(L, i, start + i, s, r);
      b[i] = transpose(R, i, start + i, s, r);
    }
  },
);
export const gated = define(
  'gated',
  'Big room cut dead a moment after each hit; dry is how much of the dry sound is cut too',
  { hold, release, secs, dry: unit(1), mix },
  false,
  4,
  (q, p, i, j) => {
    room(q, p, i, j);
    const { a, b, L, R, s, z } = q,
      gain = (q.gain ??= q.buf()),
      cut = (q.cut ??= q.buf()).fill(p.dry, i, j),
      fall = Math.exp(-1 / (0.055 * s));
    // A hit is a sound that jumps well above what was just ringing, so a held note opens the gate once, at any loudness.
    for (; i < j; i++) {
      const x = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (x > 1e-4 && x > 2.2 * z[31]) z[30] = 1 + s * p.hold;
      z[31] = Math.max(x, z[31] * fall);
      gain[i] = z[30]-- > 0 ? 1 : p.release ? Math.max(0, 1 + z[30] / (s * p.release)) ** 2 : 0;
      a[i] *= gain[i];
      b[i] *= gain[i];
    }
    q.after ??= () => {
      for (let m = 0; m < gain.length; m++) {
        const lose = (1 - (q.blend?.[m] ?? 1)) * cut[m] * (1 - gain[m]);
        a[m] -= lose * L[m];
        b[m] -= lose * R[m];
      }
    };
  },
);
export const shimmer = define(
  'shimmer',
  'Diffuse decay with cascading pitch shifts',
  { secs: [0.1, 30, 6, 'seconds'], pitch: [-24, 24, 12, 'semitones'], amount: unit(0.65), mix },
  true,
  32,
  (q, p, i, j) => {
    room(q, p, i, j);
    const { a, b, start, s } = q,
      r = 2 ** (p.pitch / 12),
      lag = Math.round(0.12 * s);
    for (const x of [a, b])
      for (let m = Math.max(i, lag); m < j; m++) x[m] += 0.76 * p.amount * transpose(x, m - lag, start + m, s, r);
  },
);
const bipolar = [-12000, 12000, 100, 'Hz'];
export const ring = define('ring', 'Balanced modulation', { hz: bipolar, mix: unit() }, true, 0, translate);
export const freq = define(
  'freq',
  'Single sideband translation',
  { hz: bipolar, mix: unit() },
  true,
  0.2,
  translate,
);
// Parallel quadrature all-pass ladders, one branch delayed by a sample.
const poles = [0.6923878, 0.9360654, 0.9882295, 0.9987488, 0.4021921, 0.8561711, 0.972291, 0.9952885].map(
  (x) => x * x,
);
function translate({ kind, L, R, a, b, s, start, z }, p, i, j) {
  for (; i < j; i++) {
    const w = (TAU * p.hz * (start + i)) / s,
      h = Math.cos(w),
      l = Math.sin(w);
    if (kind === 'ring') {
      a[i] = L[i] * h;
      b[i] = R[i] * h;
      continue;
    }
    for (let c = 0; c < 2; c++) {
      const k = c * 20,
        parity = i & 1;
      let u = c ? R[i] : L[i],
        v = u;
      for (let m = 0; m < 8; m++) {
        let t = m < 4 ? u : v,
          index = k + 2 * m + parity,
          o = poles[m] * t + z[index];
        z[index] = poles[m] * o - t;
        if (m < 4) u = o;
        else v = o;
      }
      (c ? b : a)[i] = z[k + 16] * h + v * l;
      z[k + 16] = u;
    }
  }
}
const vowels = {
  ah: [800, 1150, 2900],
  ee: [300, 2300, 3000],
  oo: [350, 800, 2200],
  oh: [500, 900, 2600],
  eh: [530, 1850, 2500],
  ih: [400, 2000, 2550],
  uh: [600, 1200, 2400],
};
export const vowel = define(
  'vowel',
  'Three resonant vowel formants',
  { from: choice('ah', Object.keys(vowels)), to: choice('ee', Object.keys(vowels)), amount: unit(0), mix: unit() },
  true,
  0.2,
  ({ L, R, a, b, z, s }, p, i, j) => {
    for (let m = 0; m < 3; m++) {
      const f = vowels[p.from][m] * (1 - p.amount) + vowels[p.to][m] * p.amount;
      biquad(L, a, z, m * 4, i, j, f, s, 'band', 0, 9, 1.6 - 0.3 * m);
      biquad(R, b, z, m * 4 + 2, i, j, f, s, 'band', 0, 9, 1.6 - 0.3 * m);
    }
  },
);
export const grain = define(
  'grain',
  'Seeded Hann grains, density in starts per second',
  { size, density: [1, 100, 16, 'Hz'], pitch, spray: sec(0.06), reverse: unit(0), mix: unit() },
  false,
  10,
  qgrain,
);
function qgrain(q, p, i, j) {
  const { L, R, a, b, s, random } = q;
  q.next ??= 0;
  q.active ??= [];
  while (q.next < j) {
    const n = Math.round(s * p.size),
      r = 2 ** (p.pitch / 12),
      rev = random() < p.reverse;
    q.active.push({
      at: Math.round(q.next),
      n,
      step: rev ? -r : r,
      pos: Math.round(q.next - s * p.spray * random()) + (rev ? (n - 1) * r : 0),
      gain: Math.min(1, 2 / (p.size * p.density)),
    });
    q.next += s / p.density;
  }
  for (let k = q.active.length - 1; k >= 0; k--) {
    const { at, n, step, pos, gain } = q.active[k],
      end = Math.min(at + n, j);
    for (let m = Math.max(at, i); m < end; m++) {
      const d = m - at,
        h = gain * (0.5 - 0.5 * Math.cos((TAU * d) / n)),
        t = pos + d * step;
      a[m] += h * read(L, t);
      b[m] += h * read(R, t);
    }
    if (end === at + n) q.active.splice(k, 1);
  }
}
export const vocode = define(
  'vocode',
  'Key band envelopes applied to carrier',
  { key, bands: [4, 32, 12, 'bands'], mix: unit() },
  false,
  0.2,
  ({ L, R, a, b, z, s }, p, i, j) => {
    const n = Math.round(p.bands),
      x = p.key?.L ?? L,
      y = p.key?.R ?? x;
    for (let m = 0; m < n; m++) {
      const k = m * 8,
        w = (TAU * 100 * 80 ** (m / (n - 1))) / s,
        alpha = (Math.sin(w) * 2) / n,
        h = alpha / (1 + alpha),
        f = (2 * Math.cos(w)) / (1 + alpha),
        g = 2 * h - 1;
      let u = z[k],
        v = z[k + 1],
        l = z[k + 2],
        r = z[k + 3],
        t = z[k + 4],
        d = z[k + 5],
        env = z[k + 6];
      for (let o = i; o < j; o++) {
        const input = ((x[o] ?? 0) + (y[o] ?? 0)) * 0.5 * h,
          out = input + u;
        u = v + f * out;
        v = g * out - input;
        const amp = Math.abs(out);
        env += (amp - env) * (amp > env ? 0.009 : 0.001);
        const left = L[o] * h,
          right = R[o] * h,
          A = left + l,
          B = right + t;
        l = r + f * A;
        r = g * A - left;
        t = d + f * B;
        d = g * B - right;
        a[o] += A * env * 5;
        b[o] += B * env * 5;
      }
      z[k] = u;
      z[k + 1] = v;
      z[k + 2] = l;
      z[k + 3] = r;
      z[k + 4] = t;
      z[k + 5] = d;
      z[k + 6] = env;
    }
  },
);
