// Round three. node bench/treatments.mjs [folder] [name]    (engine folder: FOLEY, default the one above this file)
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
  const h = 0.012, x = steps(a, b, Math.round((b - a) / h)).map((t) => Math.log(centroid(c, t, t + 0.03))), m = x.reduce((p, q) => p + q, 0) / x.length; let best = 0, at = 0;
  for (let f = 1; f <= 12; f += 0.05) { let r = 0, i = 0; x.forEach((v, k) => { const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / x.length); r += (v - m) * w * Math.cos(2 * Math.PI * f * k * h); i += (v - m) * w * Math.sin(2 * Math.PI * f * k * h); }); if (r * r + i * i > best) { best = r * r + i * i; at = f; } } return at; };
const inKey = (c, a, b) => { const s = spec(c, a, b); let hit = 0, all = 0; for (let k = Math.ceil(60 / s.hz); k < 2500 / s.hz; k++) { const n = 12 * Math.log2((k * s.hz) / 73.416), d = (x) => Math.abs((((n - x + 6) % 12) + 12) % 12 - 6); all += s.p[k]; if (Math.min(d(0), d(7)) < 0.35) hit += s.p[k]; } return hit / all; };



const on = (tempo, bars, part) => `tempo(${tempo})\nbars(${bars})\nend(true)\nseed(5)\nroom(0)\nSOUND\nx: treat(${part})\n`;
const near = (s, f, r = 0.03) => band(s, f * (1 - r), f * (1 + r)), low = (x) => Math.min(...x), high = (x) => Math.max(...x);
const BAND = "stack(harmony('<Em7 Cmaj7>').voice('epiano'), note('E2 E2 G2 B2').voice('ebass'), beat('realkick', 'x*4'), beat('realhat', 'x*8'))";
const T = {
  shimmer: [['flute', "note('E5 ~ ~ ~ | ~ | ~').voice('flute')", 659.26], ['guitar', "note('A3 ~ ~ ~ | ~ | ~').voice('cleanguitar')", 220]].map(([n, p, f]) => [n, on(72, 3, p), (c) => { const r = (a, b) => { const s = spec(c, a, b); return near(s, 2 * f) - near(s, f); }, up = r(5, 8) - r(0.1, 0.8), late = rms(c, 5, 8) - rms(c, 0, 1); return [['octave grows dB', up, up > 5, '> 5'], ['still ringing dB', late, late > -40, '> -40']]; }]),
  gated: [['tambourine', "beat('tambourine', 'x ~ ~ x | ~ ~ x ~')"], ['floor tom', "beat('floortom', 'x ~ ~ x | ~ ~ x ~')"]].map(([n, p]) => [n, on(84, 2, p), (c, d) => { const b = 60 / 84, t = [0, 3 * b, 6 * b], more = low(t.map((x) => (rms(c, x + 0.15, x + 0.27) - rms(c, x, x + 0.05)) - (rms(d, x + 0.15, x + 0.27) - rms(d, x, x + 0.05)))), shut = low(t.map((x) => rms(c, x + 0.12, x + 0.25) - rms(c, x + 0.52, x + 0.68))), tone = centroid(c, 0.12, 0.26) / centroid(d, 0, 0.12); return [['room added dB', more, more > 6, '> 6'], ['shut dead dB', shut, shut > 35, '> 35'], ['same colour as source x', tone, tone > 0.4 && tone < 2, '0.4..2']]; }]),
  dub: [['piano', "harmony('Dm9@1 ~@15 | ~ | ~').voice('grand').length(0.6)"], ['snare', "beat('realsnare', 'x@1 ~@15 | ~ | ~')"]].map(([n, p]) => [n, on(76, 3, p), (c) => { const q = (240 / 76) * 3 / 16, g = (k) => rms(c, q * k, q * k + 0.12), k4 = [1, 2, 3, 4].filter((k) => g(k) > rms(c, q * k - 0.1, q * k - 0.01) + 2 && g(k) > g(0) - 45).length, d = centroid(c, 4 * q, 4 * q + 0.25) / centroid(c, q, q + 0.25); return [['repeats', k4, k4 >= 4, '4'], ['4th re 1st brightness x', d, d < 0.75, '< 0.75']]; }]),
  tapestop: [['whole band', BAND], ['choir of strings', "harmony('<Am7 Fmaj7>').voice('stringsection')"]].map(([n, p]) => [n, on(110, 2, p), (c, d) => { const B = 240 / 110, same = Math.abs(rms(c, 0.3, B - 0.1) - rms(d, 0.3, B - 0.1)), e = centroid(c, B + 0.6, B + 0.85) / centroid(d, B + 0.6, B + 0.85), z = rms(c, B * 1.56, B * 1.95) - rms(c, 0.3, B - 0.1), end = rms(c, B + 0.35, B + 0.6) - rms(c, 0.3, B - 0.1); return [['bar 0 untouched dB', same, same < 1.5, '< 1.5'], ['darkens as it slows x', e, e < 0.7, '< 0.7'], ['still sounding midway dB', end, end > -14, '> -14'], ['stopped dB', z, z < -45, '< -45']]; }]),
  talk: [['strings', "note('A2 | A2').voice('stringsection')"], ['saw', "wave('saw', 'G2 D3 | A2 G2')"]].map(([n, p]) => [n, on(90, 2, p), (c, d) => { const f = (y, a, b) => { const s = spec(y, a, b); return band(s, 1900, 3000) - band(s, 550, 1200); }, B = 240 / 90, a = f(c, 0.1, 0.5) - f(d, 0.1, 0.5), b = f(c, 2 * B - 0.6, 2 * B - 0.1) - f(d, 2 * B - 0.6, 2 * B - 0.1); return [['vowel moves dB', b - a, b - a > 14, '> 14'], ['ah pulls down the top dB', a, a < -2, '< -2']]; }]),
  pump: [['whole band', BAND], ['organ', "harmony('Gm7 | Ebmaj7').voice('chamberorgan')"]].map(([n, p]) => [n, on(121, 2, p), (c, d) => { const b = 60 / 121, h = (y, k, u, v) => band(spec(y, k * b + u, k * b + v), 400, 4000), x = low([1, 2, 3, 5, 6].map((k) => (h(c, k, -0.07, -0.01) - h(c, k, 0.03, 0.09)) - (h(d, k, -0.07, -0.01) - h(d, k, 0.03, 0.09)))); return [['every beat ducks dB', x, x > 8, '> 8']]; }]),
  ruin: [['sine', "wave('sine', 'C4 E4 | G4 C4')"], ['marimba', "note('C4 E4 G4 E4 | C4 E4 G4 C5').voice('marimba')"]].map(([n, p]) => [n, on(100, 2, p), (c, d) => { const e = (y, k) => { const s = spec(y, 1.2 * k + 0.02, 1.2 * k + 0.5); return band(s, 1500, 12000) - band(s, 200, 800); }, x = [0, 1, 2, 3].map((k) => e(c, k) - e(d, k)); return [['clean at first dB', x[0], x[0] < 14, '< 14'], ['ruined at the end dB', x[3] - x[0], x[3] - x[0] > 12, '> 12'], ['gets worse all the way dB', low([x[2] - x[0], x[3] - x[1]]), low([x[2] - x[0], x[3] - x[1]]) > 2, '> 2']]; }]),
  freeze: [['piano', "note('C4 E4 G4 B4 | ~').voice('grand').length(1.4)"], ['whole band', BAND]].map(([n, p]) => [n, on(96, 2, p), (c) => { const B = 2.5, x = steps(B + 0.35, 2 * B - 0.3, 14).map((t) => rms(c, t, t + 0.25)), wob = high(x) - low(x), lvl = rms(c, B + 0.4, 2 * B - 0.3) - rms(c, 0, B); return [['held steady dB', wob, wob < 5, '< 5'], ['still loud dB', lvl, lvl > -18, '> -18']]; }]),
};
let good = 0, all = 0, whole = 0; const dir = resolve(process.argv[2] ?? 'studies/treatments'), only = process.argv[3];
for (const [name, cases] of Object.entries(T)) {
  if (only && only !== name) continue;
  const file = `${dir}/${name}.js`; let rows = [];
  for (const [on, text, traits] of cases) {
    try { if (!existsSync(file)) throw new Error('no file yet'); const code = (src) => text.replace('SOUND', () => src), make = async (src) => { const c = foley.compileSong(code(src), { filename: name }); await c.ready; c.L; return c; };
      rows.push(...traits(await make(readFileSync(file, 'utf8')), await make('const treat = (part) => part')).map(([w, ...r]) => [`${on}: ${w}`, ...r])); } catch (e) { rows.push([`${on}: renders`, String(e.message).slice(0, 110), false, 'a song']); }
  }
  for (const [what, got, ok, want] of rows) { all++; if (ok) good++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(9)} ${what.padEnd(40)} ${(typeof got === 'number' ? got.toFixed(2) : got).padEnd(9)} want ${want}`); }
  if (rows.every((r) => r[2])) whole++;
}
console.log(`${good}/${all} traits, ${whole} of ${Object.keys(T).length} sounds complete`);
