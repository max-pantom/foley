import { SR, TAU, checkOptions, pick, db } from './dsp.js';

export const presets = {
  none: {},
  gentle: { glue: .35, warmth: .35, air: .6, low: .4, width: 1.04 },
  film: { glue: .65, warmth: .5, air: 1, low: 1.2, width: 1.12 },
  loud: { glue: 1, warmth: .8, air: 1.5, low: .8, width: 1.05 },
};
export function range(where, v, lo, hi) {
  if (!(typeof v === 'number' && v >= lo && v <= hi)) throw new Error(`${where} goes from ${lo} to ${hi}, got ${v}`);
  return v;
}

// Pre-roll the end of a loop before writing the first sample.
function filter(y, loop, b0, b1, b2, a0, a1, a2) {
  let u = 0, v = 0;
  for (let i = loop ? -4800 : 0; i < y.length; i++) {
    const x = y[i < 0 ? (i % y.length + y.length) % y.length : i], z = (b0 * x + u) / a0;
    u = b1 * x - a1 * z + v; v = b2 * x - a2 * z;
    if (i >= 0) y[i] = z;
  }
}

// RBJ shelves, halfway to the requested dB at the corner.
function shelf(y, loop, hz, gain, high) {
  const a = db(gain / 2), w = TAU * hz / SR, sign = high ? 1 : -1;
  const c = sign * Math.cos(w), s = Math.sqrt(2 * a) * Math.sin(w), p = a + 1, m = a - 1;
  filter(y, loop, a * (p + m*c + s), -2*a*sign*(m + p*c), a * (p + m*c - s),
    p - m*c + s, 2*sign*(m - p*c), p - m*c - s);
}

// 2x oversampling. Only the distortion passes through the decimation filter.
const taps = Float64Array.from({ length: 32 }, (_, i) => {
  const x = i - 15.5, w = Math.PI * x / 16;
  return Math.sin(Math.PI*x) / (Math.PI*x) * (.42 + .5*Math.cos(w) + .08*Math.cos(2*w));
});
function saturate(y, loop, amount) {
  const n = y.length, half = new Float32Array(n + 31);
  const at = i => loop ? y[(i % n + n) % n] : y[i] ?? 0;
  const residual = x => x / Math.sqrt(1 + amount * .22 * x*x) - x;
  for (let i = -16; i < n + 15; i++) {
    let x = 0;
    for (let k = 0; k < 32; k++) {
      const j = i + k - 15;
      x += taps[k] * (j >= 0 && j < n ? y[j] : at(j));
    }
    half[i + 16] = residual(x);
  }
  for (let i = 0; i < n; i++) {
    let x = residual(y[i]);
    for (let k = 0; k < 32; k++) x += taps[k] * half[i+k];
    y[i] += .5*x;
  }
}

function widen(L, R, width, loop) {
  const side = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) side[i] = (L[i] - R[i]) * .5;
  // Forward and backward Butterworth keeps the side in phase with the mid.
  const w = TAU * 235 / SR, c = Math.cos(w), b = (1+c)/2;
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < 3; k++) {
      const a = Math.sin(w) * Math.cos((2*k+1)*Math.PI/12);
      filter(side, loop, b, -2*b, b, 1+a, -2*c, 1-a);
    }
    side.reverse();
  }
  for (let i = 0; i < L.length; i++) {
    const mid = (L[i]+R[i])*.5, s = width*side[i];
    L[i] = mid+s; R[i] = mid-s;
  }
}

export function master(clip, options = 'none', { loop = false } = {}) {
  const o = typeof options === 'string' ? { preset: options } : options;
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('master needs none, gentle, film, loud or an options object');
  checkOptions('master', o, ['preset', 'glue', 'warmth', 'air', 'low', 'width']);
  const { glue = 0, warmth = 0, air = 0, low = 0, width } = { ...pick('master preset', o.preset ?? 'none', presets), ...o };
  range('glue', glue, 0, 1); range('warmth', warmth, 0, 1);
  range('air', air, -12, 12); range('low', low, -12, 12);
  if (width !== undefined) range('width', width, 0, 2);
  if (!glue && !warmth && !air && !low && width === undefined) return clip;
  const L = clip.L.slice(), R = clip.R.slice(), n = L.length;
  if (glue && n) {
    let power = 0;
    for (let i = loop ? -2*SR : 0; i < n; i++) {
      const j = i < 0 ? (i % n + n) % n : i, x = .5*(L[j]**2 + R[j]**2);
      power += (x-power) / (SR * (x > power ? .035 : .15));
      if (i >= 0) {
        const g = 1 - (1-db(-3*glue)) * power / (power + .04);
        L[i] *= g; R[i] *= g;
      }
    }
  }
  for (const y of [L, R]) {
    if (warmth && n) saturate(y, loop, warmth);
    if (low) shelf(y, loop, 120, low, false);
    if (air) shelf(y, loop, 8000, air, true);
  }
  if (width !== undefined && n) widen(L, R, width, loop);
  return { L, R };
}
