// The experiment's yardstick. Workers may not edit this file.   node bench/studies.mjs [folder = studies] [name]
import * as foley from '../src/index.js';
import '../src/samples-node.js';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fft } from '../src/measure.js';
const SR = 48000, dir = resolve(process.argv[2] ?? 'studies'), only = process.argv[3], dB = (p) => 10 * Math.log10(p + 1e-15);
const cut = (y, a, b) => y.subarray(Math.max(0, Math.round(a * SR)), Math.min(y.length, Math.round(b * SR)));
const rms = (c, a, b) => { let s = 0, n = 0; for (const y of [cut(c.L, a, b), cut(c.R, a, b)]) { for (const x of y) s += x * x; n += Math.max(1, Math.round((b - a) * SR)); } return dB(s / n); };
function spec(c, a, b, side = 0) { // power spectrum of [a, b), zero padded
  const l = cut(c.L, a, b), r = cut(c.R, a, b), n = l.length; let N = 4096; while (N < n * 2) N *= 2;
  const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < n; i++) re[i] = (side ? l[i] - r[i] : l[i] + r[i]) * 0.5 * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
  fft(re, im); const p = new Float64Array(N / 2); for (let k = 0; k < p.length; k++) p[k] = (re[k] ** 2 + im[k] ** 2) / n; return { p, hz: SR / N };
}
const band = (s, lo, hi) => { let e = 0; for (let k = Math.max(1, Math.ceil(lo / s.hz)); k <= hi / s.hz && k < s.p.length; k++) e += s.p[k]; return dB(e); };
const centroid = (c, a, b) => { const s = spec(c, a, b); let x = 0, w = 0; for (let k = Math.ceil(30 / s.hz); k < 16000 / s.hz; k++) { x += s.p[k] * k * s.hz; w += s.p[k]; } return x / (w + 1e-20); };
const top = (s, lo, hi) => { let best = 0, at = 0; for (let k = Math.ceil(lo / s.hz); k <= hi / s.hz; k++) if (s.p[k] > best) { best = s.p[k]; at = k; } return at * s.hz; };
const peaks = (s, lo, hi, under) => { let m = 0; const a = Math.ceil(lo / s.hz), b = Math.floor(hi / s.hz); for (let k = a; k <= b; k++) m = Math.max(m, s.p[k]); let n = 0; for (let k = a + 1; k < b; k++) if (s.p[k] > m * 10 ** (-under / 10) && s.p[k] >= s.p[k - 1] && s.p[k] > s.p[k + 1]) n++; return n; };
const spread = (x) => { const m = x.reduce((a, b) => a + b, 0) / x.length; return Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / x.length); };
const steps = (a, b, n) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / n);
const turning = (c, a, b) => { // strongest rate, 1 to 12 Hz, of the brightness going round
  const h = 0.012, x = steps(a, b, Math.round((b - a) / h)).map((t) => Math.log(centroid(c, t, t + 0.03))), m = x.reduce((p, q) => p + q, 0) / x.length; let best = 0, at = 0;
  for (let f = 1; f <= 12; f += 0.05) { let r = 0, i = 0; x.forEach((v, k) => { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / x.length); r += (v - m) * w * Math.cos(2 * Math.PI * f * k * h); i += (v - m) * w * Math.sin(2 * Math.PI * f * k * h); }); if (r * r + i * i > best) { best = r * r + i * i; at = f; } } return at; };
const inKey = (c, a, b) => { const s = spec(c, a, b); let hit = 0, all = 0; for (let k = Math.ceil(60 / s.hz); k < 2500 / s.hz; k++) { const n = 12 * Math.log2((k * s.hz) / 73.416), d = (x) => Math.abs((((n - x + 6) % 12) + 12) % 12 - 6); all += s.p[k]; if (Math.min(d(0), d(7)) < 0.35) hit += s.p[k]; } return hit / all; };

const T = { // name -> list of [trait, value, passes, wanted]
  supersaw: (c) => { const s = spec(c, 0.15, 1.6), chord = spec(c, 2, 4), w = band(spec(c, 2, 4, 1), 300, 8000) - band(chord, 300, 8000), n = peaks(s, 1760 * 2 ** (-60 / 1200), 1760 * 2 ** (60 / 1200), 18), b = centroid(c, 2, 4); return [['voices heard at harmonic 4', n, n >= 6, '>= 6'], ['side re mid dB', w, w > -8, '> -8'], ['brightness Hz', b, b > 1500, '> 1500']]; },
  reese: (c) => { const m = steps(0.2, 2.4, 40).map((t) => band(spec(c, t, t + 0.06), 200, 2000)), side = band(spec(c, 0.3, 2.5, 1), 35, 110) - band(spec(c, 0.3, 2.5), 35, 110), v = spread(m), low = spread(steps(0.2, 2.4, 20).map((t) => band(spec(c, t, t + 0.15), 35, 110))); return [['mids move dB', v, v >= 2.5, '>= 2.5'], ['sub stays mono dB', side, side < -14, '< -14'], ['sub stays steady dB', low, low < 2.5, '< 2.5']]; },
  gated: (c) => { const hit = rms(c, 0.6, 0.64), hold = rms(c, 0.7, 0.8), after = rms(c, 1.05, 1.25); return [['tail held under hit dB', hit - hold, hit - hold < 14, '< 14'], ['shut after dB', hold - after, hold - after > 40, '> 40']]; },
  shimmer: (c) => { const r = (a, b) => { const s = spec(c, a, b); return band(s, 420, 1900) - band(s, 200, 240); }, late = rms(c, 4, 6) - rms(c, 0, 1), up = r(4, 6) - r(0.1, 0.9); return [['still ringing at 4-6 s dB', late, late > -36, '> -36'], ['octaves grow dB', up, up > 8, '> 8']]; },
  acid: (c) => { const b = steps(0, 7.2, 60).map((t) => centroid(c, t, t + 0.1)).sort((x, y) => x - y), r = b[54] / b[5], s = spec(c, 5.5, 7.2), l = centroid(c, 5.5, 7.3) / centroid(c, 0, 1.8); return [['brightness range x', r, r > 3, '> 3'], ['opens over time x', l, l > 1.8, '> 1.8'], ['bass is there dB', band(s, 40, 200) - band(s, 200, 8000), band(s, 40, 200) - band(s, 200, 8000) > -14, '> -14']]; },
  pump: (c) => { const B = 0.48, x = [1, 2, 3, 4, 5, 6].map((k) => { const f = (a, b) => band(spec(c, k * B + a, k * B + b), 800, 4000); return f(-0.07, -0.01) - f(0.04, 0.1); }), m = Math.min(...x); return [['every beat ducks dB', m, m > 8, '> 8']]; },
  dub: (c) => { const g = (k) => rms(c, 0.6 * k, 0.6 * k + 0.15), n = [1, 2, 3, 4, 5, 6].filter((k) => g(k) > rms(c, 0.6 * k - 0.12, 0.6 * k - 0.02) + 3 && g(k) > g(0) - 45).length, d = centroid(c, 3, 3.3) / centroid(c, 0.6, 0.9); return [['clear repeats', n, n >= 5, '>= 5'], ['5th re 1st brightness x', d, d < 0.6, '< 0.6']]; },
  converge: (c) => { const a = inKey(c, 0.5, 2.5), b = inKey(c, 5.5, 7.5), up = rms(c, 5.5, 7.5) - rms(c, 0.3, 1.5); return [['in tune at start', a, a < 0.5, '< 0.5'], ['in tune at end', b, b > 0.75, '> 0.75'], ['grows dB', up, up > 8, '> 8']]; },
  wobble: (c) => { const a = turning(c, 0.05, 1.66), b = turning(c, 1.76, 3.38); return [['bar 0 turns per s', a, Math.abs(a - 2.333) < 0.35, '2.33'], ['bar 1 turns per s', b, Math.abs(b - 7) < 0.7, '7']]; },
  tapestop: (c) => { const a = top(spec(c, 0.4, 0.9), 200, 600), b = top(spec(c, 1.5, 1.7), 60, 600), z = rms(c, 2.25, 2.6) - rms(c, 0.4, 0.9); return [['pitch before Hz', a, Math.abs(a - 440) < 9, '440'], ['pitch at 1.6 s Hz', b, b < 330, '< 330'], ['stopped dB', z, z < -45, '< -45']]; },
  sub808: (c) => { const s = spec(c, 0.2, 0.75), a = top(s, 30, 58), b = top(spec(c, 1.15, 1.65), 55, 80), h = band(s, 120, 145) - band(s, 38, 50), side = band(spec(c, 0.1, 1.6, 1), 30, 200) - band(spec(c, 0.1, 1.6), 30, 200); return [['first note Hz', a, Math.abs(a - 43.65) < 1.6, '43.7'], ['after the slide Hz', b, Math.abs(b - 65.4) < 2, '65.4'], ['3rd harmonic dB', h, h > -30 && h < -3, '-30..-3'], ['mono dB', side, side < -20, '< -20']]; },
  talk: (c) => { const f = (a, b) => { const s = spec(c, a, b); return band(s, 1900, 3000) - band(s, 550, 1200); }, a = f(0.2, 0.9), b = f(3, 3.8); return [['starts as ah dB', a, a < -6, '< -6'], ['ends as ee dB', b, b > 0, '> 0']]; },
};
let good = 0, all = 0, whole = 0;
for (const [name, traits] of Object.entries(T)) {
  if (only && only !== name) continue;
  const file = `${dir}/${name}.js`; let rows;
  try { if (!existsSync(file)) throw new Error('no file yet'); const c = foley.compileSong(readFileSync(file, 'utf8'), { filename: name }); await c.ready; rows = traits(c); } catch (e) { rows = [['renders', String(e.message).slice(0, 90), false, 'a song']]; }
  for (const [what, got, ok, want] of rows) { all++; if (ok) good++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(10)} ${what.padEnd(27)} ${(typeof got === 'number' ? got.toFixed(2) : got).padEnd(9)} want ${want}`); }
  if (rows.every((r) => r[2])) whole++;
}
console.log(`${good}/${all} traits, ${whole} sounds complete`);
