// Round two. node bench/reusable.mjs [folder] [name]    (engine folder: FOLEY, default the one above this file)
import { existsSync, readFileSync } from 'node:fs'; import { resolve } from 'node:path';
const E = process.env.FOLEY ? 'file://' + resolve(process.env.FOLEY) + '/' : new URL('../', import.meta.url).href;
const foley = await import(E + 'src/index.js'); await import(E + 'src/samples-node.js'); const { fft } = await import(E + 'src/measure.js');
const SR = 48000, dB = (p) => 10 * Math.log10(p + 1e-15);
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
  const h = 0.012, x = steps(a, b, Math.round((b - a) / h)).map((t) => Math.log(centroid(c, t, t + 0.03) || 30)), m = x.reduce((p, q) => p + q, 0) / x.length; let best = 0, at = 0;
  for (let f = 1; f <= 12; f += 0.05) { let r = 0, i = 0; x.forEach((v, k) => { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / x.length); r += (v - m) * w * Math.cos(2 * Math.PI * f * k * h); i += (v - m) * w * Math.sin(2 * Math.PI * f * k * h); }); if (r * r + i * i > best) { best = r * r + i * i; at = f; } } return at; };
const inKey = (c, a, b) => { const s = spec(c, a, b); let hit = 0, all = 0; for (let k = Math.ceil(60 / s.hz); k < 2500 / s.hz; k++) { const n = 12 * Math.log2((k * s.hz) / 73.416), d = (x) => Math.abs((((n - x + 6) % 12) + 12) % 12 - 6); all += s.p[k]; if (Math.min(d(0), d(7)) < 0.35) hit += s.p[k]; } return hit / all; };


const song = (tempo, bars, call, extra = '') => `tempo(${tempo})\nbars(${bars})\nend(true)\nseed(3)\n${extra}SOUND\nx: ${call}\n`;
const dips = (c, a, b) => { const x = steps(a, b, Math.round((b - a) / 0.03)).map((t) => rms(c, t, t + 0.06)); let m = 0; for (let i = 3; i < x.length; i++) m = Math.max(m, Math.abs(x[i] - x[i - 3])); return m; };
const near = (s, f, r = 0.03) => band(s, f * (1 - r), f * (1 + r));
const T = {
  supersaw: [song(120, 2, "sound('E4 | [G3,B3,D4]')"), (c) => { const s = spec(c, 0.15, 1.8), f = 329.63 * 4, n = peaks(s, f * 0.966, f * 1.035, 18), w = band(spec(c, 2.2, 3.8, 1), 300, 8000) - band(spec(c, 2.2, 3.8), 300, 8000), b = centroid(c, 2.2, 3.8), g = band(spec(c, 2.2, 3.8), 185, 207) - band(spec(c, 2.2, 3.8), 230, 260); return [['voices on another note', n, n >= 6, '>= 6'], ['side re mid dB', w, w > -8 && w < 3, '-8..3'], ['brightness Hz', b, b > 1400, '> 1400'], ['fundamental kept dB', g, g > -9, '> -9']]; }],
  reese: [song(168, 2, "sound('G1 | C2 -')"), (c) => { const B = 60 / 168 * 4, v = Math.min(...[0, 1].map((k) => spread(steps(k * B + 0.1, (k + 1) * B - 0.12, 24).map((t) => band(spec(c, t, t + 0.06), 200, 2000))))), side = band(spec(c, 0.1, 2.7, 1), 35, 110) - band(spec(c, 0.1, 2.7), 35, 110); return [['mids move on each note dB', v, v >= 2, '>= 2'], ['sub stays mono dB', side, side < -14, '< -14']]; }],
  gated: [song(90, 2, "sound('x ~ ~ x | ~ x ~ ~')"), (c) => { const b = 60 / 90, hits = [0, 3 * b, 5 * b], hold = Math.max(...hits.map((t) => rms(c, t, t + 0.04) - rms(c, t + 0.1, t + 0.2))), shut = Math.min(...hits.map((t) => rms(c, t + 0.1, t + 0.2) - rms(c, t + 0.48, t + 0.62))); return [['every tail held dB', hold, hold < 14, '< 14'], ['every tail shut dB', shut, shut > 40, '> 40']]; }],
  shimmer: [song(60, 4, "sound('D4 ~ F4 ~ | ~ | ~ | ~')"), (c) => { const r = (a, b, f) => { const s = spec(c, a, b); return near(s, 2 * f) - near(s, f); }, up = Math.min(r(6, 9, 293.66) - r(0.1, 0.9, 293.66), r(6, 9, 349.23) - r(2.1, 2.9, 349.23)), late = rms(c, 6, 9) - rms(c, 0, 3); return [['octave of both notes grows dB', up, up > 6, '> 6'], ['still ringing dB', late, late > -38, '> -38']]; }],
  acid: [song(126, 4, "sound('<[D2 D2 A2 D2 F2 D2 C3 D2 D2 G2 D2 D3 D2 A2 F2 E2] [G2 G2 G1 G2 B2 G2 D3 G2 F2 G2 G1 G2 A2 G2 F3 G2]>')"), (c) => { const b = steps(0, 7.4, 70).map((t) => centroid(c, t, t + 0.1)).sort((x, y) => x - y), r = b[63] / b[6], l = centroid(c, 5.7, 7.5) / centroid(c, 0, 1.8); return [['brightness range x', r, r > 3, '> 3'], ['opens over time x', l, l > 1.6, '> 1.6']]; }],
  pump: [song(118, 2, "sound('[C4,E4,A4] [D4,F4,B4]')"), (c) => { const B = 60 / 118, d = Math.min(...[1, 2, 3, 5, 6, 7].map((k) => band(spec(c, k * B - 0.07, k * B - 0.01), 400, 4000) - band(spec(c, k * B + 0.03, k * B + 0.09), 400, 4000))), kick = band(spec(c, B, 3.5 * B), 25, 90) - band(spec(c, B, 3.5 * B), 200, 4000); return [['every beat ducks dB', d, d > 8, '> 8'], ['no kick heard dB', kick, kick < -15, '< -15']]; }],
  dub: [song(80, 4, "sound('[E3,G3,B3]@1 ~@15 | ~@3 [D3,F#3,A3]@1 ~@12 | ~ | ~')"), (c) => { const q = 3 * 3 / 16, one = (t0) => { const g = (k) => rms(c, t0 + q * k, t0 + q * k + 0.14); return [1, 2, 3, 4].filter((k) => g(k) > rms(c, t0 + q * k - 0.12, t0 + q * k - 0.02) + 2.5 && g(k) > g(0) - 45).length; }, t2 = 3 + 3 * 3 / 16, d = centroid(c, t2 + 4 * q, t2 + 4 * q + 0.3) / centroid(c, t2 + q, t2 + q + 0.3); return [['repeats of 1st stab', one(0), one(0) >= 4, '4'], ['repeats of 2nd stab', one(t2), one(t2) >= 4, '4'], ['4th re 1st brightness x', d, d < 0.7, '< 0.7']]; }],
  converge: [song(66, 2, "sound('G')"), (c) => { const s = spec(c, 5.7, 7.1), f = [98, 146.8, 196, 293.7, 392, 587.3], hit = f.reduce((a, x) => a + 10 ** (near(s, x, 0.02) / 10), 0) / 10 ** (band(s, 60, 700) / 10), up = rms(c, 5.7, 7) - rms(c, 0.3, 1.5), d = dips(c, 1, 5.5); return [['lands on root and fifth', hit, hit > 0.7, '> 0.7'], ['grows dB', up, up > 8, '> 8'], ['one unbroken sound dB', d, d < 5, '< 5']]; }],
  wobble: [song(150, 2, "sound('G1 | -')"), (c) => { const a = turning(c, 0.05, 1.55), b = turning(c, 1.65, 3.15), before = rms(c, 1.45, 1.6), low = (t) => band(spec(c, t, t + 0.09), 40, 60), join = Math.abs(low(1.5) - low(1.61)); return [['bar 0 turns per s', a, Math.abs(a - 2.5) < 0.4, '2.5'], ['bar 1 turns per s', b, Math.abs(b - 7.5) < 0.75, '7.5'], ['held through the bar dB', join, before > -60 && join < 4, '< 4']]; }],
  tapestop: [song(100, 2, "sound('[C4,E4] G4 C5 E4 | [C4,G4] A4 F4 D4')"), (c) => { const lo = centroid(c, 3.15, 3.4) / centroid(c, 2.42, 2.55), z = rms(c, 3.75, 4.4) - rms(c, 1.2, 2.3), p = near(spec(c, 0.65, 1.1), 392) - band(spec(c, 0.65, 1.1), 100, 380); return [['phrase intact before dB', p, p > 3, '> 3'], ['slows x', lo, lo < 0.75, '< 0.75'], ['stopped dB', z, z < -45, '< -45']]; }],
  sub808: [song(120, 1, "sound('A1', 'E2')"), (c) => { const a = top(spec(c, 0.2, 0.9), 40, 70), b = top(spec(c, 1.35, 1.95), 65, 100), re = rms(c, 1.05, 1.2) - rms(c, 0.8, 0.95), h = band(spec(c, 0.2, 0.9), 155, 175) - band(spec(c, 0.2, 0.9), 45, 65); return [['first note Hz', a, Math.abs(a - 55) < 2, '55'], ['second note Hz', b, Math.abs(b - 82.4) < 2.5, '82.4'], ['no new attack dB', re, re < 1.5, '< 1.5'], ['3rd harmonic dB', h, h > -30, '> -30']]; }],
  talk: [song(120, 2, "sound('D3 F3 | G2 D3')"), (c) => { const f = (a, b) => { const s = spec(c, a, b); return band(s, 1900, 3000) - band(s, 550, 1200); }, x = [f(0.1, 0.9), f(1.1, 1.9), f(2.1, 2.9), f(3.1, 3.9)]; return [['starts as ah dB', x[0], x[0] < -6, '< -6'], ['ends as ee dB', x[3], x[3] > 0, '> 0'], ['moves steadily', Math.min(x[1] - x[0], x[2] - x[1], x[3] - x[2]), x[1] > x[0] + 1 && x[2] > x[1] + 1 && x[3] > x[2] + 1, '> 1']]; }],
};
let good = 0, all = 0, whole = 0; const dir = resolve(process.argv[2] ?? 'studies/reusable'), only = process.argv[3];
for (const [name, [text, traits]] of Object.entries(T)) {
  if (only && only !== name) continue;
  const file = `${dir}/${name}.js`; let rows;
  try { if (!existsSync(file)) throw new Error('no file yet'); const c = foley.compileSong(text.replace('SOUND', () => readFileSync(file, 'utf8')), { filename: name }); await c.ready; rows = traits(c); } catch (e) { rows = [['renders', String(e.message).slice(0, 110), false, 'a song']]; }
  for (const [what, got, ok, want] of rows) { all++; if (ok) good++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(10)} ${what.padEnd(30)} ${(typeof got === 'number' ? got.toFixed(2) : got).padEnd(9)} want ${want}`); }
  if (rows.every((r) => r[2])) whole++;
}
console.log(`${good}/${all} traits, ${whole} of ${Object.keys(T).length} sounds complete`);
