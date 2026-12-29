// Acceptance gate for the cinematic upgrade. Workers may not edit this file. It measures on its own and imports only the engine's public API.
// node bench/gates.mjs [solemn|heldout|sfx]
import * as foley from '../src/index.js';
import '../src/samples-node.js';
import { readFileSync } from 'node:fs';
const SR = 48000, only = process.argv[2], dB = (p) => 10 * Math.log10(p + 1e-15), rows = [];
const check = (piece, what, got, ok, want) => { rows.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${piece.padEnd(16)} ${what.padEnd(26)} ${String(got).padEnd(10)} want ${want}`); };
const rms = (c, a, b) => { let s = 0; const i0 = Math.max(0, Math.round(a * SR)), i1 = Math.min(c.L.length, Math.round(b * SR)); for (let i = i0; i < i1; i++) s += c.L[i] ** 2 + c.R[i] ** 2; return dB(s / 2 / Math.max(1, i1 - i0)); };
const corr = (c) => { let a = 0, b = 0, x = 0; for (let i = 0; i < c.L.length; i++) { a += c.L[i] ** 2; b += c.R[i] ** 2; x += c.L[i] * c.R[i]; } return x / Math.sqrt(a * b + 1e-20); };
function fft(re, im) { const n = re.length; for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } } for (let len = 2; len <= n; len <<= 1) for (let k = 0; k < len / 2; k++) { const w = -2 * Math.PI * k / len, wr = Math.cos(w), wi = Math.sin(w); for (let i = k; i < n; i += len) { const j = i + len / 2, r = re[j] * wr - im[j] * wi, m = re[j] * wi + im[j] * wr; re[j] = re[i] - r; im[j] = im[i] - m; re[i] += r; im[i] += m; } } }
function bands(c) { // power in 200-2000, 6-12k, 12-20k
  const N = 4096, out = [0, 0, 0], lim = [[200, 2000], [6000, 12000], [12000, 20000]];
  for (let i = 0; i + N <= c.L.length; i += N * 2) { const re = new Float64Array(N), im = new Float64Array(N); for (let k = 0; k < N; k++) re[k] = (c.L[i + k] + c.R[i + k]) * (0.5 - 0.5 * Math.cos(2 * Math.PI * k / N)); fft(re, im); lim.forEach(([a, b], z) => { for (let k = Math.ceil(a * N / SR); k < b * N / SR; k++) out[z] += re[k] ** 2 + im[k] ** 2; }); }
  return out.map(dB);
}
const peak4 = (c) => { // 4x oversampled peak, windowed sinc
  let top = 0; const T = 12; for (const y of [c.L, c.R]) for (let i = T; i < y.length - T; i++) { if (Math.abs(y[i]) < top * 0.6 && Math.abs(y[i + 1]) < top * 0.6) continue; for (let f = 0; f < 4; f++) { let s = 0; const u = f / 4; for (let k = -T + 1; k <= T; k++) { const x = k - u; s += y[i + k] * (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x) * (0.5 + 0.5 * Math.cos(Math.PI * x / T))); } top = Math.max(top, Math.abs(s)); } } return 20 * Math.log10(top); };
// A slow solo piano strikes and dies away in every bar, so its seam is judged against its own ordinary bar lines, and its highs against
// the untouched Steinway recordings the instrument is made of (6-12k: -61..-33 dB, 12-20k: -71..-58 dB). Everything else keeps the strict limits.
const STRICT = { a: -36, z: -54 }, SOLO_PIANO = { a: -42, z: -60, ownBars: true };
function piece(name, c, want = STRICT) {
  const secs = c.L.length / SR, lv = []; for (let t = 0; t + 3 <= secs - 1; t += 0.5) lv.push(rms(c, t, t + 3));
  const loud = Math.max(...lv), mid = lv.filter((x) => x > loud - 35).sort((a, b) => a - b), spread = mid.at(-1) - mid[Math.floor(mid.length * 0.05)];
  let jump = 0; for (const s of (c.sections ?? []).slice(1)) jump = Math.max(jump, Math.abs(rms(c, s.t, s.t + 2) - rms(c, s.t - 2, s.t)));
  const [m, a, z] = bands(c), at = (b) => { const t = c.timeOf(b); return rms(c, t, t + 2) - rms(c, t - 2, t); };
  const seams = (c.sections ?? []).map((s) => s.from), usual = Array.from({ length: c.bars - 1 }, (_, i) => i + 1).filter((b) => !seams.includes(b)).map(at).sort((x, y) => x - y), most = want.ownBars ? Math.max(6, usual[usual.length >> 1]) : 6;
  check(name, 'section jump dB', jump.toFixed(1), jump <= most, `<= ${most.toFixed(1)}`);
  check(name, 'dynamic arc dB', spread.toFixed(1), spread >= 8 && spread <= 26, '8..26');
  check(name, 'air 6-12k re mids dB', (a - m).toFixed(1), a - m > want.a && a - m < -8, `${want.a}..-8`);
  check(name, 'air 12-20k re mids dB', (z - m).toFixed(1), z - m > want.z, `> ${want.z}`);
  check(name, 'L/R correlation', corr(c).toFixed(2), corr(c) < 0.72 && corr(c) > 0.05, '0.05..0.72');
  check(name, 'true peak dBTP', peak4(c).toFixed(2), peak4(c) <= -0.95, '<= -1');
}
const song = (code) => foley.compileSong(code);
const HELD = { // held-out songs: written before the work, touched by no worker
  'held-strings': `tempo(58)\nkey('C minor')\nseed(4)\nspace('cathedral')\nmaster('film')\nend(true)\narc({ tension: [0.25, 0.9], brightness: [0.4, 0.8] })\nsection('one', { bars: 4, fade: 1 }, () => {\n  low: harmony('<Cm9 Abmaj7 Fm9 G7sus4>').voice('stringsection').legato(0.6).room(0.5)\n  top: note('<[G4 - Eb4 -] [C4 - - -] [Ab4 - G4 -] [F4 - - D4]>').voice('cello').room(0.5).pan(-0.3)\n})\nsection('two', { bars: 4, fade: 1 }, () => {\n  low: harmony('<Cm9 Abmaj7 Fm9 G7>').voice('stringsection').legato(0.6).room(0.5)\n  top: note('<[C5 - Bb4 -] [Ab4 - - -] [C5 - Bb4 -] [G4 - - -]>').voice('flute').room(0.6).pan(0.3)\n  floor: note('<C2 Ab1 F1 G1>').voice('doublebass').room(0.3)\n})`,
  'held-piano': `tempo(72)\nkey('F major')\nseed(8)\nspace('stage')\nmaster('film')\nend(true)\narc({ tension: curve(0.2, 0.85, 8) })\nsection('alone', { bars: 4, fade: 1 }, () => {\n  piano: harmony('<Fmaj9 Dm9 Bbmaj7 C7sus4>').voice('grand').roll(60).pedal().room(0.4)\n})\nsection('answered', { bars: 4, fade: 1 }, () => {\n  piano: harmony('<Fmaj9 Dm9 Gm9 C7>').voice('grand').roll(60).pedal().room(0.4)\n  harp: note('<[C5 A4 F4 C4] [D5 A4 F4 D4]>').voice('harp').room(0.5).pan(0.4)\n})`,
};
if (!only || only === 'solemn') piece('jam-solemn', song(readFileSync(new URL('../examples/jam-solemn.js', import.meta.url), 'utf8')));
if (!only || only === 'heldout') for (const [n, code] of Object.entries(HELD)) piece(n, song(code), n === 'held-piano' ? SOLO_PIANO : STRICT);
if (!only || only === 'sfx') {
  const hit = (s) => { s.sample('realkick', { vel: 0.9 }).gain(-2); s.ring('wood', { hz: 90, long: 1.5 }).gain(-12); s.noise(0.4).band([3000, 300]).fade(0.002, 0.1).gain(-10); };
  const click = (s) => { s.click(1500, 9000); s.ring('wood', { hz: 900 }).gain(-8); }, laser = (s) => s.tone([1800, 200], 0.3, { wave: 'saw' }).fade(0.002, 0.1);
  const cues = [[0.5, foley.sound('film hit', hit)], [2, foley.sound('ui click', click)], [3, foley.sound('game laser', laser)]];
  const dry = foley.scene({ length: 8 }, cues), wet = foley.scene({ length: 8, room: 'cathedral' }, cues);
  check('sfx', 'dry tail 5-6 s dB', rms(dry, 5, 6).toFixed(0), rms(dry, 5, 6) < -80, '< -80');
  check('sfx', 'cathedral tail 5-6 s dB', rms(wet, 5, 6).toFixed(0), rms(wet, 5, 6) > -75, '> -75');
  check('sfx', 'true peak dBTP', peak4(wet).toFixed(2), peak4(wet) <= -0.95, '<= -1');
  check('sfx', '24-bit header', new DataView(foley.wav(wet).buffer).getUint16(34, true), new DataView(foley.wav(wet).buffer).getUint16(34, true) === 24, '24');
}
console.log(`${rows.filter(Boolean).length}/${rows.length} gates passed`); process.exit(rows.every(Boolean) ? 0 : 1);
