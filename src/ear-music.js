// The music ear: tempo, harmony, groove, form and mix of a whole track, from the audio alone.
// Pure maths, browser safe. Every firm answer has to pass its own evidence test; otherwise it says "unsure".
import { SR, TAU } from './dsp.js';
import { fft, lufs, kWeight } from './measure.js';

const unsure = 'unsure';
const HOP = 480, SIZE = 2048, FPS = SR / HOP; // rhythm and spectrum frames, 10 ms apart
const LAG = 0.004; // seconds between a hit and the peak of its flux, found with clicks
const round = (x, d = 2) => (Number.isFinite(x) ? +x.toFixed(d) : unsure);
const sum = (a) => { let s = 0; for (const x of a) s += x; return s; };
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const quantile = (a, q) => { if (!a.length) return 0; const s = Float64Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const median = (a) => quantile(a, 0.5);
const dB = (p) => 10 * Math.log10(p + 1e-12);
const pc = (n) => ((n % 12) + 12) % 12;
const NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
const noteName = (midi) => NAMES[pc(midi)] + (Math.floor(midi / 12) - 1);

export const BANDS = [['sub', 20, 60], ['bass', 60, 150], ['lowmid', 150, 400], ['mid', 400, 1000], ['highmid', 1000, 2500], ['presence', 2500, 6000], ['brilliance', 6000, 12000], ['air', 12000, 24000]];
const ONSET_BANDS = [[30, 130], [700, 5000], [6000, 16000]]; // kick, snare and melody, hats

// ---------- one pass over the audio: band energies and onset strength ----------
function frames(L, R) {
  const count = Math.max(1, Math.floor(L.length / HOP) + 1), hz = SR / SIZE, half = SIZE / 2;
  const re = new Float64Array(SIZE), im = new Float64Array(SIZE), win = new Float64Array(SIZE);
  for (let i = 0; i < SIZE; i++) win[i] = 0.5 - 0.5 * Math.cos((TAU * i) / SIZE);
  let peak = 1e-9; for (let i = 0; i < L.length; i += 3) { const a = Math.abs(L[i] + R[i]) / 2; if (a > peak) peak = a; }
  const norm = 4 / SIZE / peak, bandOf = new Int8Array(half);
  for (let k = 1; k < half; k++) bandOf[k] = BANDS.findIndex(([, a, b]) => k * hz >= a && k * hz < b);
  const mid = BANDS.map(() => new Float64Array(count)), side = BANDS.map(() => new Float64Array(count));
  const flux = ONSET_BANDS.map(() => new Float64Array(count)), centroid = new Float64Array(count), power = new Float64Array(count);
  const history = [new Float64Array(half), new Float64Array(half), new Float64Array(half)];
  const ranges = ONSET_BANDS.map(([a, b]) => [Math.max(1, Math.round(a / hz)), Math.min(half - 1, Math.round(b / hz))]);
  for (let f = 0; f < count; f++) {
    const start = f * HOP - half;
    for (let i = 0; i < SIZE; i++) { const j = start + i; if (j >= 0 && j < L.length) { re[i] = L[j] * win[i]; im[i] = R[j] * win[i]; } else { re[i] = 0; im[i] = 0; } }
    fft(re, im);
    const now = history[f % 3], before = history[(f + 1) % 3]; // two frames back
    let total = 0, moment = 0;
    for (let k = 1; k < half; k++) {
      const n = SIZE - k, lr = (re[k] + re[n]) / 2, li = (im[k] - im[n]) / 2, rr = (im[k] + im[n]) / 2, ri = (re[n] - re[k]) / 2;
      const mr = (lr + rr) / 2, mi = (li + ri) / 2, sr = (lr - rr) / 2, si = (li - ri) / 2, m = mr * mr + mi * mi, s = sr * sr + si * si, b = bandOf[k];
      if (b >= 0) { mid[b][f] += m; side[b][f] += s; }
      total += m + s; moment += (m + s) * k * hz;
      now[k] = Math.log1p(200 * Math.sqrt(m) * norm);
    }
    power[f] = total; centroid[f] = total ? moment / total : 0;
    ranges.forEach(([a, b], j) => { let up = 0; for (let k = a; k <= b; k++) { const d = now[k] - before[k]; if (d > 0) up += d; } flux[j][f] = up / (b - a + 1); });
  }
  return { count, mid, side, flux, centroid, power, peak };
}

/** Flux above its own surroundings. */
function detrend(x, radius = 10) {
  const out = new Float64Array(x.length);
  let s = 0;
  for (let i = 0; i < Math.min(radius, x.length); i++) s += x[i];
  for (let i = 0; i < x.length; i++) {
    if (i + radius < x.length) s += x[i + radius];
    if (i - radius - 1 >= 0) s -= x[i - radius - 1];
    out[i] = Math.max(0, x[i] - s / (Math.min(x.length - 1, i + radius) - Math.max(0, i - radius) + 1));
  }
  return out;
}
function peaksOf(o, floor, gap = 5) {
  const out = [];
  for (let i = 0; i < o.length; i++) {
    const v = o[i]; if (v <= floor) continue;
    let top = true; for (let j = Math.max(0, i - gap); j <= Math.min(o.length - 1, i + gap); j++) if (o[j] > v || (o[j] === v && j < i)) { top = false; break; }
    if (!top) continue;
    const a = o[i - 1] ?? 0, c = o[i + 1] ?? 0, d = a - 2 * v + c, shift = d < 0 ? (0.5 * (a - c)) / d : 0;
    out.push({ t: Math.max(0, (i + shift) / FPS - LAG), v, i });
  }
  return out;
}

// ---------- tempo ----------
const comb = (o, hz, from = 0, to = o.length) => { // strength and angle of the onset envelope at one frequency
  let a = 0, b = 0; const w = (TAU * hz) / FPS, c = Math.cos(w), s = Math.sin(w);
  let x = Math.cos(w * from), y = Math.sin(w * from);
  for (let i = from; i < to; i++) { a += o[i] * x; b += o[i] * y; const nx = x * c - y * s; y = x * s + y * c; x = nx; }
  return [Math.hypot(a, b), Math.atan2(b, a)];
};

function tempoOf(o, low, peaks, seconds) {
  const n = o.length, avg = mean(o), x = Float64Array.from(o, (v) => v - avg);
  const top = Math.min(n - 1, Math.ceil(FPS * 5)), acf = new Float64Array(top + 1);
  for (let lag = 0; lag <= top; lag++) { let s = 0; for (let i = lag; i < n; i++) s += x[i] * x[i - lag]; acf[lag] = s / (n - lag); }
  if (!(acf[0] > 1e-9) || peaks.length < 6 || seconds < 3) return null;
  const at = (lag) => { const i = Math.floor(lag); if (i + 1 > top) return 0; return (acf[i] + (acf[i + 1] - acf[i]) * (lag - i)) / acf[0]; };
  const salience = (bpm) => {
    const lag = (60 * FPS) / bpm; let s = 0, w = 0;
    for (const [m, k] of [[1, 1], [2, 0.8], [3, 0.4], [4, 0.6]]) { if (m * lag > Math.min(top, n * 0.7)) continue; let best = 0; for (let d = -2; d <= 2; d++) best = Math.max(best, at(m * lag + d)); s += k * best; w += k; }
    return w ? s / w : 0;
  };
  const prior = (bpm) => Math.exp(-0.5 * (Math.log2(bpm / 108) / 0.65) ** 2);
  const list = [];
  for (let bpm = 50; bpm <= 210; bpm += 0.5) {
    // A beat repeats, and its own frequency and the doublings above it are in the onsets.
    const hz = bpm / 60, line = comb(o, hz)[0] + 0.6 * comb(o, 2 * hz)[0] + 0.3 * comb(o, 4 * hz)[0];
    list.push({ bpm, s: salience(bpm), line, p: prior(bpm) });
  }
  const most = Math.max(...list.map((c) => c.line)) || 1;
  for (const c of list) c.score = (Math.max(0, c.s) * 0.65 + (c.line / most) * 0.35) * c.p;
  let best = list.reduce((a, b) => (b.score > a.score ? b : a));
  // Sharpen to a few hundredths of a bpm over the whole clip.
  const fine = (around) => {
    let top1 = { bpm: around, v: -1 };
    for (let bpm = around * 0.985; bpm <= around * 1.015; bpm += around * 0.0004) { const hz = bpm / 60, v = comb(o, hz)[0] + comb(o, 2 * hz)[0] + comb(o, 4 * hz)[0]; if (v > top1.v) top1 = { bpm, v }; }
    return top1.bpm;
  };
  const bpm = fine(best.bpm);
  const others = [2, 0.5, 1.5, 2 / 3, 4 / 3, 0.75].map((r) => ({ r, bpm: bpm * r })).filter((c) => c.bpm >= 50 && c.bpm <= 210)
    .map((c) => ({ ...c, score: (list.reduce((a, b) => (Math.abs(b.bpm - c.bpm) < Math.abs(a.bpm - c.bpm) ? b : a)).score) * (c.r === 2 || c.r === 0.5 ? 1.25 : 1) }))
    .sort((a, b) => b.score - a.score);
  const alternative = others.find((c) => c.r === 2 || c.r === 0.5);
  const second = others[0];

  // Beat phase: where the low hits and the accents sit.
  const period = 60 / bpm, step = period * FPS;
  const weighted = Float64Array.from(o, (v, i) => v + 1.5 * low[i]);
  let phase = 0, high = -1;
  for (let p = 0; p < step; p += 0.5) {
    let s = 0;
    for (let t = p + LAG * FPS; t < n - 1; t += step) { const i = Math.floor(t), f = t - i; let v = 0; for (let d = -1; d <= 1; d++) v = Math.max(v, (weighted[Math.max(0, i + d)] ?? 0) * (1 - f) + (weighted[i + d + 1] ?? 0) * f); s += v; }
    if (s > high) { high = s; phase = p / FPS; }
  }

  // Is it steady? The share of onset weight close to a grid, and how far the grid wanders from window to window.
  const tol = 0.022, fits = (slots) => {
    let near = 0, all = 0;
    for (const p of peaks) { const u = (((p.t - phase) / period) % 1 + 1) % 1; let d = 1; for (const s of slots) d = Math.min(d, Math.abs(u - s), Math.abs(u - s - 1), Math.abs(u - s + 1)); all += p.v; if (d * period <= tol) near += p.v; }
    let covered = 0; for (let u = 0; u < 1; u += 0.002) if (slots.some((s) => Math.min(Math.abs(u - s), Math.abs(u - s - 1), Math.abs(u - s + 1)) * period <= tol)) covered += 0.002;
    return (near / (all || 1) - covered) / Math.max(0.05, 1 - covered); // 0 = chance, 1 = every onset on the grid
  };
  const grids = [[0, 0.5], [0, 0.25, 0.5, 0.75], [0, 1 / 3, 2 / 3]];
  for (let s = 0.52; s <= 0.69; s += 0.02) grids.push([0, s], [0, s / 2, 0.5, 0.5 + s / 2]);
  const fit = Math.max(...grids.map(fits));
  // Phase drift: the angle of the beat (and its halves) in half-overlapping windows.
  const width = Math.round(Math.max(6, seconds / 5) * FPS), drifts = [];
  let which = 1; { let v = -1; for (const m of [1, 2, 4]) { const c = comb(o, (m * bpm) / 60)[0]; if (c > v) { v = c; which = m; } } }
  const [, whole] = comb(o, (which * bpm) / 60);
  for (let from = 0; from + width / 2 < n; from += width >> 1) {
    const [mag, angle] = comb(o, (which * bpm) / 60, from, Math.min(n, from + width));
    const total = sum(o.subarray(from, Math.min(n, from + width)));
    if (total <= 0) continue;
    drifts.push({ w: total, d: (Math.atan2(Math.sin(angle - whole), Math.cos(angle - whole)) / TAU) * (period / which), focus: mag / total });
  }
  const weight = sum(drifts.map((d) => d.w)) || 1;
  const drift = Math.sqrt(sum(drifts.map((d) => d.w * d.d * d.d)) / weight), focus = sum(drifts.map((d) => d.w * d.focus)) / weight;
  const repeat = salience(bpm);

  const steady = seconds / period >= 8 && ((fit > 0.5 && drift < 0.028 && repeat > 0.14) || (fit > 0.3 && drift < 0.012 && repeat > 0.22));
  const loose = !steady && (drift >= 0.028 || fit < 0.35);
  const confidence = Math.max(0, Math.min(1, fit * 0.6 + Math.min(0.4, repeat) - drift * 3));
  return { bpm, period, phase, steady, loose, confidence, fit, drift, repeat, focus, alternative: alternative?.bpm ?? null, second: second?.bpm ?? null };
}

// ---------- swing ----------
// How late the off steps are, measured from the hits themselves against the on-beat ones.
function swingOf(lists, tempo) {
  // Hats say it most exactly. Everything together is the fallback.
  const fromHats = swingFrom(lists[2], tempo);
  return fromHats.amount !== unsure ? fromHats : swingFrom(lists.flat(), tempo);
}
function swingFrom(list, tempo) {
  const { period, phase } = tempo;
  const hits = list.map((p) => ({ u: (((p.t - phase) / period + 0.12) % 1 + 1) % 1 - 0.12, v: p.v }));
  const around = (lo, hi) => hits.filter((h) => h.u >= lo && h.u < hi);
  const middle = (list, slot) => {
    const sorted = list.map((h) => ({ d: h.u - slot, v: Math.sqrt(h.v) })).sort((a, b) => a.d - b.d);
    let half = sum(sorted.map((h) => h.v)) / 2;
    for (const h of sorted) if ((half -= h.v) <= 0) return h.d;
    return 0;
  };
  const on = around(-0.08, 0.08), base = on.length ? middle(on, 0) : 0, beats = Math.max(1, new Set(list.map((p) => Math.floor((p.t - phase) / period))).size);
  const off16 = [around(0.21, 0.4), around(0.71, 0.9)], count16 = off16[0].length + off16[1].length;
  if (count16 >= Math.max(6, beats * 0.35)) {
    const late = middle([...off16[0], ...off16[1].map((h) => ({ u: h.u - 0.5, v: h.v }))], 0.25) - base;
    const amount = 0.5 + late * 2;
    if (amount > 0.68) return { amount: unsure, on: unsure };
    return { amount: amount > 0.525 ? round(amount) : 0.5, on: 16 };
  }
  const off8 = around(0.42, 0.74);
  if (off8.length >= Math.max(5, beats * 0.25)) {
    const amount = middle(off8, 0) - base;
    return { amount: amount > 0.53 ? round(Math.min(0.72, amount)) : 0.5, on: 8 };
  }
  return { amount: unsure, on: unsure };
}

// ---------- pitch classes ----------
function decimate(x, by) { // windowed-sinc low pass, then every `by`th sample
  const taps = 8 * by + 1, half = (taps - 1) / 2, h = new Float64Array(taps);
  let s = 0;
  for (let i = 0; i < taps; i++) { const t = (i - half) / by, w = 0.54 - 0.46 * Math.cos((TAU * i) / (taps - 1)); h[i] = (t ? Math.sin(Math.PI * t * 0.9) / (Math.PI * t) : 0.9) * w; s += h[i]; }
  for (let i = 0; i < taps; i++) h[i] /= s;
  const y = new Float32Array(Math.floor(x.length / by));
  for (let i = 0; i < y.length; i++) { let v = 0; const a = i * by - half; for (let k = 0; k < taps; k++) { const j = a + k; if (j >= 0 && j < x.length) v += h[k] * x[j]; } y[i] = v; }
  return y;
}
const LOW = SR / 4; // 12 kHz is enough for notes
function spectrum(y, from, length, size) {
  const re = new Float64Array(size), im = new Float64Array(size), n = Math.min(length, size);
  for (let i = 0; i < n; i++) { const j = from + i; if (j >= 0 && j < y.length) re[i] = y[j] * (0.5 - 0.5 * Math.cos((TAU * i) / n)); }
  fft(re, im);
  const out = new Float64Array(size / 2);
  for (let k = 0; k < out.length; k++) out[k] = (Math.hypot(re[k], im[k]) * 4) / n;
  return out;
}
function spectralPeaks(mag, size, lo, hi, floor) {
  const hz = LOW / size, out = [];
  for (let k = Math.max(2, Math.floor(lo / hz)); k < Math.min(mag.length - 2, Math.ceil(hi / hz)); k++) {
    if (!(mag[k] > floor && mag[k] > mag[k - 1] && mag[k] >= mag[k + 1])) continue;
    const a = Math.log(mag[k - 1] + 1e-12), b = Math.log(mag[k] + 1e-12), c = Math.log(mag[k + 1] + 1e-12), d = a - 2 * b + c;
    out.push({ hz: (k + (d < 0 ? (0.5 * (a - c)) / d : 0)) * hz, a: mag[k] });
  }
  return out;
}

function chromaFrames(y) {
  const size = 4096, step = 1024, raw = [];
  for (let at = -size / 2; at < y.length - size / 4; at += step) raw.push(spectrum(y, at, size, size));
  let biggest = 1e-9; for (const m of raw) for (let k = 0; k < m.length; k++) if (m[k] > biggest) biggest = m[k];
  const list = [], tune = [0, 0];
  for (let f = 0; f < raw.length; f++) {
    // Keep what lasts: a drum hit is in one frame, a note is in its neighbours too.
    const a = raw[Math.max(0, f - 1)], b = raw[f], c = raw[Math.min(raw.length - 1, f + 1)], held = new Float64Array(b.length);
    for (let k = 0; k < b.length; k++) held[k] = Math.max(Math.min(a[k], b[k]), Math.min(b[k], c[k]), Math.min(a[k], c[k]));
    let top = 0; for (const v of held) if (v > top) top = v;
    const peaks = spectralPeaks(held, size, 55, 2100, Math.max(top * 0.04, biggest * 0.002));
    for (const p of peaks) if (p.hz > 180) { const m = 12 * Math.log2(p.hz / 440), w = Math.sqrt(p.a); tune[0] += w * Math.cos(TAU * m); tune[1] += w * Math.sin(TAU * m); }
    list.push({ t: (f * step) / LOW, peaks });
  }
  const offset = Math.atan2(tune[1], tune[0]) / TAU; // semitones
  for (const frame of list) {
    const chroma = new Float64Array(12);
    for (const p of frame.peaks) {
      const midi = 69 + 12 * Math.log2(p.hz / 440) - offset, n = Math.round(midi);
      if (Math.abs(midi - n) > 0.4) continue;
      let w = Math.sqrt(p.a) * (p.hz < 100 ? 0.6 : p.hz > 1000 ? 0.6 : 1);
      // A third or fifth harmonic of a lower, stronger note says little about the chord.
      for (const r of [3, 5, 6]) if (frame.peaks.some((q) => Math.abs(q.hz * r - p.hz) < p.hz * 0.012 && q.a > p.a * 1.2)) { w *= 0.35; break; }
      chroma[pc(n)] += w;
    }
    frame.chroma = chroma;
    delete frame.peaks;
  }
  return { list, cents: round(offset * 100, 0) };
}

/**
 * The bass, one note a beat. A kick is the low sound that stays the same while the bass moves: what is there on
 * nearly every kick is taken away first, and what dies at once counts for less. Bass often plays between the
 * kicks, so both halves of the beat are read.
 */
function bassLine(y, beats, beat, kicked, floor) {
  const size = 8192, hz = LOW / size, length = Math.min(size, Math.round(Math.max(0.2, beat * 0.5) * LOW)), top = Math.round(130 / hz);
  const windows = (at) => beats.map((t) => spectrum(y, Math.max(0, Math.round((t + at) * LOW)), length, size));
  const halves = [0.015, beat * 0.5].map((at) => ({ now: windows(at), later: windows(at + beat * 0.2) }));
  const hits = beats.map((_, i) => i).filter((i) => kicked[i]);
  if (hits.length >= 8) for (const list of [halves[0].now, halves[0].later]) {
    const template = Float64Array.from({ length: top }, (_, k) => quantile(hits.map((i) => list[i][k]), 0.3));
    for (const i of hits) for (let k = 0; k < top; k++) list[i][k] = Math.max(0, list[i][k] - 0.9 * template[k]);
  }
  const at = (m, f) => { const k = Math.round(f / hz); return Math.max(m[k - 1] ?? 0, m[k], m[k + 1] ?? 0); };
  const read = ({ now, later }, i) => {
    const peaks = spectralPeaks(now[i], size, 31, 260, floor);
    if (!peaks.length) return null;
    const loudest = Math.max(...peaks.map((p) => p.a));
    const scored = peaks.filter((p) => p.a > loudest * 0.15).map((p) => {
      const over = 0.6 * Math.min(3 * p.a, at(now[i], 2 * p.hz)) + 0.4 * Math.min(2 * p.a, at(now[i], 3 * p.hz));
      const held = p.hz < 100 ? 0.25 + Math.min(1, (1.5 * at(later[i], p.hz)) / p.a) : 1.2;
      return { ...p, s: (p.a + over) * held };
    });
    // The lowest of the strong ones: what is above it is mostly its harmonics or the chord.
    const strongest = Math.max(...scored.map((p) => p.s)), best = scored.find((p) => p.s > strongest * 0.6);
    const bare = at(now[i], 2 * best.hz) < 0.12 * best.a && at(now[i], 3 * best.hz) < 0.6 * best.a;
    return { midi: Math.round(69 + 12 * Math.log2(best.hz / 440)), a: best.a, s: best.s, bare, clear: best.a / (sum(peaks.map((p) => p.a)) || 1) };
  };
  const line = beats.map((_, i) => {
    const a = read(halves[0], i), b = read(halves[1], i);
    const best = !a ? b : !b ? a : b.s > a.s * 0.9 ? b : a;
    return best && { ...best, halves: [a, b].filter(Boolean) };
  });
  // One bare low tone on kick after kick is the kick itself, not a bass.
  const onKicks = line.filter((x, i) => x && kicked[i] && x.bare && x.midi < 40), seen = {};
  for (const x of onKicks) seen[x.midi] = (seen[x.midi] ?? 0) + 1;
  const drum = +(Object.entries(seen).sort((p, q) => q[1] - p[1])[0]?.[0] ?? NaN);
  if (!(seen[drum] > hits.length * 0.55 && hits.length >= 6)) return line;
  const isKick = (x) => x.bare && Math.abs(x.midi - drum) <= 1;
  return line.map((x) => {
    const halves = x?.halves.filter((h) => !isKick(h)) ?? [];
    return halves.length ? { ...halves[0], halves } : null;
  });
}

// ---------- chords and key ----------
const QUALITIES = [['', [0, 4, 7], 0], ['m', [0, 3, 7], 0], ['7', [0, 4, 7, 10], -0.015], ['maj7', [0, 4, 7, 11], -0.015], ['m7', [0, 3, 7, 10], -0.01], ['9', [0, 4, 7, 10, 14], -0.035], ['maj9', [0, 4, 7, 11, 14], -0.035], ['m9', [0, 3, 7, 10, 14], -0.03], ['sus4', [0, 5, 7], -0.05], ['dim', [0, 3, 6], -0.06]];
const WEIGHTS = [1, 0.85, 0.6, 0.55, 0.45];
function chordOf(chroma, bass, scale, trust = 1) {
  const total = sum(chroma);
  if (!(total > 0)) return { name: unsure, confidence: 0 };
  const v = Array.from(chroma, (x) => Math.sqrt(x / total)), length = Math.hypot(...v) || 1, bassTotal = sum(bass) || 1;
  const found = [];
  for (let root = 0; root < 12; root++) for (const [suffix, tones, bias] of QUALITIES) {
    let dot = 0, norm = 0, weakest = 1;
    tones.forEach((t, i) => { const x = v[pc(root + t)]; dot += x * WEIGHTS[i]; norm += WEIGHTS[i] ** 2; if (i) weakest = Math.min(weakest, x); });
    let score = dot / (Math.sqrt(norm) * length) + bias + (0.32 * trust * bass[root]) / bassTotal;
    for (const t of tones.slice(3)) if (v[pc(root + t)] < 0.18) score -= 0.08;
    if (weakest < 0.1) score -= 0.06;
    if (scale && tones.slice(0, 3).every((t) => scale.has(pc(root + t)))) score += 0.035;
    found.push({ root, suffix, score, tones });
  }
  found.sort((a, b) => b.score - a.score);
  const best = found[0], rival = found.find((c) => c.root !== best.root), margin = best.score - rival.score;
  const covered = sum(best.tones.map((t) => chroma[pc(best.root + t)])) / total;
  const firm = covered > 0.5 && margin > 0.022 && best.score > 0.6 && (v[best.root] > 0.12 || bass[best.root] > 0.4 * bassTotal);
  return { name: firm ? NAMES[best.root] + best.suffix : unsure, guess: NAMES[best.root] + best.suffix, root: best.root, confidence: round(Math.max(0, Math.min(1, margin * 6 + (covered - 0.5)))) };
}

const PROFILES = { major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17] };
const correlation = (a, b) => { const x = mean(a), y = mean(b); let s = 0, p = 0, q = 0; for (let i = 0; i < a.length; i++) { s += (a[i] - x) * (b[i] - y); p += (a[i] - x) ** 2; q += (b[i] - y) ** 2; } return s / Math.sqrt(p * q || 1); };
const MODES = { major: ['major', 0], minor: ['minor', 0], dorian: ['minor', -0.05], mixolydian: ['major', -0.09] };
function keyOfChroma(chroma, bass, chords) {
  const total = sum(chroma);
  if (!(total > 0) || Array.from(chroma).filter((x) => x > total * 0.04).length < 5) return { name: unsure, confidence: 0 };
  const bassTotal = sum(bass) || 1, roots = chords.filter((c) => c.root !== undefined), list = [];
  for (let tonic = 0; tonic < 12; tonic++) for (const [mode, [third, prior]] of Object.entries(MODES)) {
    const profile = [...PROFILES[third]];
    // The church modes are the plain ones with one degree moved.
    if (mode === 'dorian') [profile[8], profile[9]] = [profile[9], profile[8]];
    if (mode === 'mixolydian') [profile[10], profile[11]] = [profile[11], profile[10]];
    const scale = SCALE[mode].map((n) => pc(n + tonic));
    let score = prior + correlation(Array.from({ length: 12 }, (_, i) => chroma[pc(tonic + i)]), profile) + (0.3 * bass[tonic]) / bassTotal;
    const home = (c) => c && c.root === tonic && !/sus|dim/.test(c.guess) && (third === 'minor') === /^m(?!aj)/.test(c.guess.slice(NAMES[c.root].length));
    const sure = (c) => (c.name === unsure ? 0.3 : 1);
    if (home(roots[0])) score += 0.18 * sure(roots[0]);
    if (home(roots.at(-1))) score += 0.04 * sure(roots.at(-1));
    if (roots.length) {
      const all = sum(roots.map(sure));
      score += (0.1 * sum(roots.filter(home).map(sure))) / all;
      // Chords that belong to the key.
      const belongs = roots.filter((c) => QUALITIES.find(([q]) => q === c.guess.slice(NAMES[c.root].length))[1].every((t) => scale.includes(pc(c.root + t))));
      score += (0.25 * sum(belongs.map(sure))) / all;
    }
    list.push({ tonic, mode, third, score });
  }
  list.sort((a, b) => b.score - a.score);
  const best = list[0], margin = best.score - list.find((x) => x.tonic !== best.tonic || x.third !== best.third).score;
  const relative = best.third === 'major' ? { tonic: pc(best.tonic + 9), mode: 'minor' } : { tonic: pc(best.tonic + 3), mode: 'major' };
  const firm = best.score > 0.9 && margin > 0.05;
  return {
    name: firm ? NAMES[best.tonic] + ' ' + best.mode : unsure, guess: NAMES[best.tonic] + ' ' + best.mode, tonic: best.tonic, mode: best.mode,
    relative: NAMES[relative.tonic] + ' ' + relative.mode, confidence: round(Math.max(0, Math.min(1, margin * 4))), score: best.score, margin,
  };
}
const SCALE = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], mixolydian: [0, 2, 4, 5, 7, 9, 10] };

// ---------- level, form, space ----------
function loudnessBlocks(clip, secs, hop) {
  const a = kWeight(clip.L), b = clip.R === clip.L ? a : kWeight(clip.R), e = new Float64Array(a.length + 1);
  for (let i = 0; i < a.length; i++) e[i + 1] = e[i] + a[i] * a[i] + b[i] * b[i];
  const between = (from, to) => { const i = Math.max(0, Math.min(a.length, Math.round(from * SR))), j = Math.max(i, Math.min(a.length, Math.round(to * SR))); return j > i ? -0.691 + dB((e[j] - e[i]) / (j - i)) : -120; };
  const list = [];
  for (let t = 0; t === 0 || t + secs <= a.length / SR + 1e-9; t += hop) list.push(between(t, t + secs));
  return { between, list };
}

const meanOver = (x, a, b) => { let s = 0; a = Math.max(0, a); b = Math.min(x.length, b); for (let i = a; i < b; i++) s += x[i]; return b > a ? s / (b - a) : 0; };

function balanceOf(f, a = 0, b = f.count) {
  const energies = BANDS.map((_, i) => meanOver(f.mid[i], a, b) + meanOver(f.side[i], a, b)), total = sum(energies) || 1;
  return Object.fromEntries(BANDS.map(([name], i) => [name, round(Math.max(-60, dB(energies[i] / total)), 1)]));
}
function widthOf(f) {
  return Object.fromEntries(BANDS.map(([name], i) => {
    const m = sum(f.mid[i]), s = sum(f.side[i]), all = sum(f.power) || 1;
    return [name, (m + s) / all > 0.0005 ? round(Math.sqrt(s / (m + s))) : unsure];
  }));
}

function pumpOf(f, tempo) {
  if (!tempo || !tempo.steady) return { depthDb: unsure };
  const bins = 16, values = Array.from({ length: bins }, () => []);
  const env = new Float64Array(f.count); for (let b = 2; b <= 5; b++) for (let i = 0; i < f.count; i++) env[i] += f.mid[b][i] + f.side[b][i];
  const floor = quantile(env, 0.5) * 0.05;
  for (let i = 0; i < f.count; i++) if (env[i] > floor) values[Math.min(bins - 1, Math.floor(((((i / FPS - tempo.phase) / tempo.period) % 1) + 1) % 1 * bins))].push(dB(env[i]));
  const curve = values.map(median);
  if (values.some((v) => v.length < 4)) return { depthDb: unsure };
  const low = curve.indexOf(Math.min(...curve)), after = Math.max(...curve.slice(bins / 2));
  const depth = after - curve[low];
  // A duck is quietest just after the beat and climbs back.
  return { depthDb: low <= 4 && depth > 1.5 && curve[low] < curve[8] && curve[8] <= after + 0.01 ? round(depth, 1) : 0 };
}

// ---------- the whole description ----------
/** True when a stretch of audio is a piece of music rather than one sound. */
export function looksLikeMusic(clip) {
  const seconds = clip.L.length / SR;
  if (seconds < 4) return false;
  const f = frames(clip.L, clip.R), o = detrend(Float64Array.from(f.flux[0], (v, i) => v + f.flux[1][i] + f.flux[2][i]));
  const strong = peaksOf(o, Math.max(0.03, quantile(o, 0.999) * 0.12), 8);
  if (strong.length < 3) return false;
  const tempo = strong.length >= 12 ? tempoOf(o, detrend(f.flux[0]), strong, seconds) : null;
  if (tempo?.steady) return true;
  // Few hits, but the notes change: a slow piece.
  const { list } = chromaFrames(decimate(Float32Array.from(clip.L, (v, i) => (v + clip.R[i]) / 2), 4));
  const chords = [];
  for (let i = 0; i < list.length; i += 12) { const chroma = new Float64Array(12); for (const x of list.slice(i, i + 12)) x.chroma.forEach((v, k) => (chroma[k] += v)); const top = chroma.indexOf(Math.max(...chroma)); if (chroma[top] > 0) chords.push(top); }
  const noteful = list.filter((x) => sum(x.chroma) > 0).length / (list.length || 1);
  return seconds >= 6 && noteful > 0.75 && new Set(chords).size >= 3;
}

/** Where the piece begins, in seconds, when it rises out of silence. null for a clip that starts in the middle of a sound. */
function openingOf(y) {
  let top = 0; for (const v of y) top = Math.max(top, Math.abs(v));
  const start = y.findIndex((v) => Math.abs(v) > top * 0.02), n = Math.round(0.002 * SR);
  if (start < 0 || start > 2 * SR) return null;
  let before = 0, after = 0;
  for (let i = 0; i < n; i++) before = Math.max(before, Math.abs(y[i] ?? 0));
  for (let i = start; i < start + 25 * n; i++) after = Math.max(after, Math.abs(y[i] ?? 0));
  return start > n || before < after * 0.25 ? start / SR : null;
}

export function describeMusic(clip, { from = 0 } = {}) {
  const L = clip.L, R = clip.R, seconds = L.length / SR;
  const f = frames(L, R);
  const flux = f.flux.map((x) => detrend(x));
  const combined = Float64Array.from(flux[0], (_, i) => flux[0][i] + flux[1][i] + flux[2][i]);
  const reference = quantile(combined, 0.995);
  const peaks = peaksOf(combined, Math.max(0.02, reference * 0.08), 4);
  const tempo = reference > 0.03 ? tempoOf(combined, flux[0], peaks, seconds) : null;
  const swing = tempo?.steady ? swingOf(flux.map((x) => peaksOf(x, Math.max(0.02, quantile(x, 0.995) * 0.15), 4)), tempo) : { amount: unsure, on: unsure };

  const mono = Float32Array.from(L, (v, i) => (v + R[i]) / 2), y = decimate(mono, 4);
  const { list: chromaList, cents } = chromaFrames(y);
  const chromaBetween = (a, b) => {
    const chroma = new Float64Array(12);
    for (const x of chromaList) if (x.t >= a && x.t < b) for (let k = 0; k < 12; k++) chroma[k] += x.chroma[k];
    return chroma;
  };

  // Bars. Without a steady beat, fixed stretches of three seconds stand in for them.
  const beat = tempo ? tempo.period : 0.75;
  let meter = 4, first = 0;
  const beats = [];
  let opening = openingOf(mono);
  if (tempo) {
    let t = tempo.phase;
    // A loop or a trimmed file may start at full level. Starting on the beat grid to a few milliseconds is no accident.
    if (opening === null && tempo.steady) { const u = ((t % (beat / 2)) + beat / 2) % (beat / 2); if (Math.min(u, beat / 2 - u) < 0.015) opening = 0; }
    // A beat heard half a beat from where the piece begins is the off-beat.
    if (opening !== null && tempo.steady) { const off = (((t - opening) % beat) + beat) % beat; if (Math.abs(off - beat / 2) < beat * 0.2) t += beat / 2; }
    while (t - beat > -0.12) t -= beat; while (t < -0.12) t += beat;
    for (; t + beat * 0.5 < seconds; t += beat) beats.push(t);
  } else for (let t = 0; t + 0.4 < seconds; t += beat) beats.push(t);
  const beatChroma = beats.map((t) => chromaBetween(t, t + beat));
  const lowAt = (t) => { let v = 0; const i = Math.round((t + LAG) * FPS); for (let d = -4; d <= 4; d++) v = Math.max(v, flux[0][i + d] ?? 0); return v; };
  const cosine = (a, b) => { let s = 0, p = 0, q = 0; for (let k = 0; k < a.length; k++) { s += a[k] * b[k]; p += a[k] ** 2; q += b[k] ** 2; } return s / Math.sqrt(p * q || 1); };
  if (tempo?.steady && beats.length >= 12) {
    // Beats one bar apart look alike; the metre is the distance at which they do.
    const feature = beats.map((t, i) => [...beatChroma[i].map((v) => v / (Math.hypot(...beatChroma[i]) || 1)), lowAt(t) / (quantile(flux[0], 0.99) || 1), ...[0.5].map((u) => lowAt(t + u * beat) / (quantile(flux[0], 0.99) || 1))]);
    const alike = (m) => mean(feature.slice(m).map((v, i) => cosine(v, feature[i])));
    meter = alike(3) > alike(4) + 0.04 && alike(3) > alike(2) + 0.02 ? 3 : 4;
    const change = beats.map((_, i) => (i ? 1 - cosine(beatChroma[i], beatChroma[i - 1]) : 0));
    const scores = Array.from({ length: meter }, (_, d) => mean(beats.map((t, i) => (i % meter === d ? change[i] + 0.15 * (lowAt(t) / (quantile(flux[0], 0.99) || 1)) : null)).filter((v) => v !== null)));
    // A piece that rises out of silence usually starts on a bar line; one cut from the middle of something may not.
    scores[opening === null ? 0 : (((Math.round((opening - beats[0]) / beat) % meter) + meter) % meter)] += opening === null ? 0.06 : 0.3;
    first = scores.indexOf(Math.max(...scores));
  }
  const barStarts = tempo ? beats.filter((_, i) => i >= first && (i - first) % meter === 0) : Array.from({ length: Math.ceil(seconds / 3) }, (_, i) => i * 3);
  const barLength = tempo ? beat * meter : 3;
  const bars = barStarts.filter((t) => Math.min(seconds, t + barLength) - t > barLength * 0.6);

  // Bass, one note a beat.
  let bassFloor = 0;
  const lowRef = quantile(flux[0], 0.99) || 1;
  const rawBass = bassLine(y, beats, beat, beats.map((t) => lowAt(t) > 0.4 * lowRef), 0.0005 * f.peak);
  bassFloor = quantile(rawBass.filter(Boolean).map((b) => b.a), 0.8) * 0.12;
  let bassBeats = rawBass.map((b) => (b && b.a > bassFloor && b.clear > 0.2 ? b.midi : null));
  // A few stray low notes are not a bass part.
  const bassShare = bassBeats.filter((x) => x !== null).length / (beats.length || 1);
  if (bassShare < 0.4) bassBeats = bassBeats.map(() => null);
  const bassTrust = bassShare < 0.4 ? 0.3 : 1;
  const bassBetween = (a, b) => { const out = new Float64Array(12); beats.forEach((t, i) => { if (t >= a - 0.05 && t < b - 0.05 && rawBass[i]) for (const h of rawBass[i].halves) if (h.a > bassFloor) out[pc(h.midi)] += Math.sqrt(h.s) * (Math.abs(t - a) < 0.1 && h === rawBass[i].halves[0] ? 2.5 : 1); }); return out; };

  // Chords, then the key, then the chords again knowing the key.
  const barChroma = bars.map((t) => chromaBetween(t + 0.02, t + barLength - 0.04)), barBass = bars.map((t) => bassBetween(t, t + barLength));
  // Bars that sound alike are the same bar of a loop: hear them together.
  const unit = (v) => { const s = sum(v) || 1; return Float64Array.from(v, (x) => x / s); };
  const pool = (list, i, likeness) => { const out = new Float64Array(12); list.forEach((v, j) => { const w = i === j ? 1 : 0.6 * likeness[j]; if (w) unit(v).forEach((x, k) => (out[k] += w * x)); }); return out; };
  const alikeBars = barChroma.map((c, i) => barChroma.map((d, j) => (cosine(c, d) > 0.94 && cosine(barBass[i], barBass[j]) > 0.6 ? 1 : 0)));
  const pooledChroma = barChroma.map((_, i) => pool(barChroma, i, alikeBars[i])), pooledBass = barBass.map((_, i) => pool(barBass, i, alikeBars[i]));
  const total = new Float64Array(12), bassTotal = new Float64Array(12);
  barChroma.forEach((c, i) => { const s = sum(c) || 1; for (let k = 0; k < 12; k++) { total[k] += c[k] / s; bassTotal[k] += barBass[i][k]; } });
  const firstPass = bars.map((_, i) => chordOf(pooledChroma[i], pooledBass[i], null, bassTrust));
  const key = keyOfChroma(total, bassTotal, firstPass.filter((c) => c.root !== undefined));
  const scale = key.confidence > 0.15 && key.tonic !== undefined ? new Set(SCALE[key.mode].map((n) => pc(n + key.tonic))) : null;
  const barLevel = loudnessBlocks({ L, R }, Math.min(0.4, seconds), 0.1);
  const loud = lufs({ L, R });
  const chords = bars.map((t, i) => {
    const whole = chordOf(pooledChroma[i], pooledBass[i], scale, bassTrust);
    let halves = null;
    if (tempo?.steady && meter === 4) {
      const two = [0, 2].map((k) => chordOf(chromaBetween(t + k * beat + 0.02, t + (k + 2) * beat - 0.04), bassBetween(t + k * beat, t + (k + 2) * beat), scale, bassTrust));
      if (two.every((c) => c.name !== unsure && c.confidence > 0.3) && two[0].root !== two[1].root && whole.confidence < 0.3) halves = two;
    }
    const silent = barLevel.between(t, t + barLength) < loud - 30;
    return { bar: i + 1, at: round(from + Math.max(0, t)), name: silent ? unsure : halves ? halves.map((c) => c.name).join(' ') : whole.name, root: whole.root, confidence: silent ? 0 : halves ? mean(halves.map((c) => c.confidence)) : whole.confidence };
  });

  // Drums: what usually lands on each sixteenth.
  const drums = {};
  const steps = meter * 4;
  if (tempo?.steady && bars.length) {
    const sw = swing.amount === unsure ? 0.5 : swing.amount;
    const offset = (s) => {
      const b = Math.floor(s / 4), u = (s % 4) / 4;
      if (swing.on === 16) { const half = Math.floor(u * 2), rest = u * 2 - half; return (b + (half + (rest ? sw : 0)) / 2) * beat; }
      return (b + (u < 0.5 ? u * 2 * sw : sw + (u - 0.5) * 2 * (1 - sw))) * beat;
    };
    const whole = [0, 1, 2].map((j) => quantile(flux[j], 0.995));
    const reach = Math.max(1, Math.round(Math.min(0.03, beat / 10) * FPS));
    ['low', 'mid', 'high'].forEach((band, j) => {
      const hits = Array.from({ length: steps }, () => []);
      for (const t of bars) for (let s = 0; s < steps; s++) {
        const at = t + offset(s); if (at > seconds - 0.05 || at < -0.05) continue;
        const i = Math.round((at + LAG) * FPS); let v = 0; for (let d = -reach; d <= reach; d++) v = Math.max(v, flux[j][i + d] ?? 0);
        hits[s].push(v);
      }
      // The strength of a hit that is really there: the loud end of everything in this band.
      const level = Math.max(whole[j] * 0.75, [0.12, 0.05, 0.05][j]);
      const usual = hits.map((h) => quantile(h, 0.55));
      drums[band] = usual.map((v) => (v > level * 0.6 ? 'x' : v > level * 0.3 ? 'o' : '.')).join('');
    });
  }

  // Sections: where the level or the colour changes and stays changed.
  const per = bars.map((t) => { const a = Math.round(t * FPS), b = Math.round((t + barLength) * FPS); return { t, lufs: barLevel.between(t, t + barLength), balance: balanceOf(f, a, b) }; });
  const distance = (a, b) => Math.abs(a.lufs - b.lufs) / 2 + Math.sqrt(mean(BANDS.map(([n]) => (Math.max(-36, a.balance[n]) - Math.max(-36, b.balance[n])) ** 2))) / 5;
  const join = (list) => ({ lufs: mean(list.map((x) => x.lufs)), balance: Object.fromEntries(BANDS.map(([n]) => [n, mean(list.map((x) => x.balance[n]))])) });
  const cuts = [0];
  const novelty = per.map((_, i) => (i >= 2 && i <= per.length - 2 ? distance(join(per.slice(Math.max(0, i - 4), i)), join(per.slice(i, i + 4))) : 0));
  for (const i of novelty.map((_, i) => i).sort((a, b) => novelty[b] - novelty[a])) if (novelty[i] > 1.1 && cuts.length < 7 && cuts.every((c) => Math.abs(c - i) >= 3) && per.length - i >= 2) cuts.push(i);
  cuts.sort((a, b) => a - b);
  const sections = cuts.map((c, i) => {
    const end = cuts[i + 1] ?? per.length, level = mean(per.slice(c, end).map((x) => x.lufs));
    return { from: round(from + Math.max(0, per[c]?.t ?? 0)), to: round(from + (end < per.length ? per[end].t : seconds)), bar: c + 1, bars: end - c, lufs: round(level, 1) };
  });
  sections.forEach((s, i) => (s.change = i ? round(s.lufs - sections[i - 1].lufs, 1) : 0));

  // Curves and range.
  const points = 16, part = seconds / points;
  const loudness = Array.from({ length: points }, (_, i) => round(barLevel.between(i * part, (i + 1) * part), 1));
  const brightness = Array.from({ length: points }, (_, i) => { const a = Math.floor(i * part * FPS), b = Math.floor((i + 1) * part * FPS); let s = 0, w = 0; for (let k = a; k < b && k < f.count; k++) { s += f.centroid[k] * f.power[k]; w += f.power[k]; } return w ? Math.round(s / w) : 0; });
  const short = loudnessBlocks({ L, R }, Math.min(3, seconds), 0.5).list.filter((x) => x > -70);
  const gate = dB(mean(short.map((x) => 10 ** (x / 10)))) - 20, inside = short.filter((x) => x > gate);
  const range = inside.length > 3 ? round(quantile(inside, 0.95) - quantile(inside, 0.1), 1) : 0;
  const balance = balanceOf(f), width = widthOf(f);
  let weight = 0; for (let i = 0; i < f.count; i++) weight += f.centroid[i] * f.power[i];

  // Rough layers, from where the energy is and how it behaves.
  const hitRate = peaks.length / seconds;
  const layers = [];
  if (balance.sub > -16) layers.push('sub');
  if (bassBeats.filter((x) => x !== null).length > beats.length * 0.3 && balance.bass > -20) layers.push('bass');
  const noteful = chromaList.filter((c) => sum(c.chroma) > 0).length / (chromaList.length || 1);
  if (noteful > 0.4 && Math.max(balance.lowmid, balance.mid) > -20) layers.push('mid harmony');
  // A lead keeps moving to new notes above the chords.
  if (noteful > 0.4 && Math.max(balance.mid, balance.highmid) > -16 && new Set(beatChroma.map((c) => c.indexOf(Math.max(...c)))).size >= 5) layers.push('lead or melody');
  if (hitRate > 1 && drums.low !== undefined && /[xo]/.test(drums.low + drums.mid + drums.high)) layers.push('percussion');
  if (Math.max(balance.brilliance, balance.air) > -28) layers.push('air');

  const bass = bars.map((t) => Array.from({ length: meter }, (_, k) => { const i = beats.findIndex((b) => Math.abs(b - (t + k * beat)) < beat * 0.3); return i < 0 || bassBeats[i] === null ? '~' : noteName(bassBeats[i]); }));

  const steady = tempo?.steady;
  return {
    kind: 'music', from: round(from), seconds: round(seconds),
    tempo: !tempo ? { bpm: unsure, feel: unsure, confidence: 0 } : steady
      ? { bpm: round(tempo.bpm, 1), feel: 'steady', confidence: round(tempo.confidence), ...(tempo.alternative ? { alternative: round(tempo.alternative, 1) } : {}), firstBeat: round(from + beats[0]) }
      : { bpm: unsure, feel: tempo.loose ? 'loose' : unsure, guess: round(tempo.bpm, 1), confidence: round(Math.min(0.3, tempo.confidence)) },
    swing, meter: steady ? meter : unsure,
    key: { name: key.name, ...(key.guess ? { guess: key.guess, relative: key.relative } : {}), confidence: key.confidence, tuningCents: cents },
    chords, bass, drums, sections,
    lufs: round(loud, 1), peakDb: round(20 * Math.log10(f.peak + 1e-12), 1), loudnessRange: range,
    loudness, brightness, brightnessHz: Math.round(weight / (sum(f.power) || 1)),
    balance, width, pump: pumpOf(f, tempo), layers,
    hitsPerSecond: round(hitRate),
  };
}

// ---------- words ----------
function commonProgression(chords) {
  // The shortest loop that explains the firm chords.
  const names = chords.map((c) => c.name);
  for (const n of [1, 2, 4, 8, 12, 16]) {
    if (n >= names.length) break;
    let same = 0, seen = 0; const slots = Array.from({ length: n }, () => ({}));
    names.forEach((x, i) => { if (x !== unsure) slots[i % n][x] = (slots[i % n][x] ?? 0) + 1; });
    for (const s of slots) { const counts = Object.values(s); if (counts.length) { same += Math.max(...counts); seen += sum(counts); } }
    if (seen >= names.length * 0.5 && same / seen > 0.8 && names.length >= n * 2) return slots.map((s) => Object.entries(s).sort((a, b) => b[1] - a[1])[0]?.[0] ?? unsure);
  }
  return null;
}
const BEAT_NAMES = { low: 'kick', mid: 'snare', high: 'hat' };

/** A starting song in the language's own words, from what was firmly heard. */
export function sketch(d) {
  const lines = [];
  const bpm = d.tempo.bpm !== unsure ? d.tempo.bpm : d.tempo.guess;
  if (d.tempo.bpm === unsure) lines.push('// tempo is ' + (d.tempo.feel === 'loose' ? 'loose' : 'not certain') + ': this number is only a start');
  lines.push('tempo(' + Math.round(bpm ?? 90) + ')');
  const key = d.key.name !== unsure ? d.key.name : null;
  if (key) lines.push('key(' + JSON.stringify(key) + ')');
  const loop = commonProgression(d.chords);
  let start = 0;
  if (!loop && d.sections.length > 1) start = d.sections.reduce((a, b) => (b.lufs > a.lufs ? b : a)).bar - 1;
  const names = loop ?? d.chords.slice(start, start + 8).map((c) => c.name);
  const count = Math.max(1, Math.min(8, names.length || 4));
  lines.push('bars(' + count + ')');
  if (d.swing.amount !== unsure && d.swing.amount > 0.5) lines.push('swing(' + d.swing.amount + ', ' + d.swing.on + ')');
  const spaced = (grid) => [...grid].map((c) => (c === '.' ? '~' : c)).join(' ');
  const hits = Object.entries(d.drums).filter(([, grid]) => /[xo]/.test(grid));
  if (hits.length) lines.push('drums: stack(', ...hits.map(([band, grid]) => "  beat('" + BEAT_NAMES[band] + "', '" + spaced(grid) + "'),"), ')');
  const word = (name) => (name === unsure ? '~' : name.includes(' ') ? '[' + name + ']' : name);
  if (names.some((n) => n !== unsure)) lines.push('// chords and bass are estimates from the mix: check them', "chords: harmony('<" + names.slice(0, 8).map(word).join(' ') + ">')");
  const bass = d.bass.slice(start, start + count);
  if (bass.some((bar) => bar.some((n) => n !== '~'))) lines.push("bass: wave('subbass', '<" + bass.map((bar) => (bar.every((n) => n === bar[0]) ? bar[0] : '[' + bar.join(' ') + ']')).join(' ') + ">')");
  // A song needs one part: with nothing firm to write, hold the likeliest home chord and say so.
  if (!lines.some((l) => /^(drums|chords|bass):/.test(l))) {
    const [tonic, mode] = (d.key.guess ?? 'C major').split(' ');
    lines.push('// nothing was heard clearly enough to write down; this holds the likeliest home chord', "chords: harmony('" + tonic + (mode === 'major' || mode === 'mixolydian' ? '' : 'm') + "')");
  }
  return lines.join('\n');
}

export function musicText(d, { code = true } = {}) {
  const t = d.tempo, lines = [];
  const at = (s) => s.toFixed(s < 10 ? 1 : 0);
  lines.push('MUSIC, ' + d.seconds + ' s' + (d.from ? ' from ' + d.from + ' s' : '') + '. ' + d.lufs + ' LUFS, peak ' + d.peakDb + ' dB, loudness range ' + d.loudnessRange + ' LU');
  lines.push('tempo: ' + (t.bpm !== unsure ? t.bpm + ' bpm' + (t.alternative ? ' (could be felt as ' + t.alternative + ')' : '') + ', ' + d.meter + ' beats a bar' : t.feel === 'loose' ? 'loose, not on a steady grid (around ' + t.guess + ' bpm at most)' : 'unsure' + (t.guess ? ' (perhaps ' + t.guess + ')' : ''))
    + (d.swing.amount === unsure ? '' : d.swing.amount > 0.5 ? '; swing ' + d.swing.amount + ' on ' + d.swing.on + 'ths' : '; straight'));
  lines.push('key: ' + (d.key.name !== unsure ? d.key.name + ' (or its relative ' + d.key.relative + '), an estimate: check it by ear' : 'unsure' + (d.key.guess ? ' (perhaps ' + d.key.guess + ')' : '')));
  const loop = commonProgression(d.chords);
  const chords = loop ? loop.join(' | ') + '  (repeats)' : d.chords.slice(0, 24).map((c) => (c.name === unsure ? '?' : c.name)).join(' | ') + (d.chords.length > 24 ? ' | ...' : '');
  lines.push('chords by ' + (t.bpm !== unsure ? 'bar' : '3 s') + ' (estimates, often wrong under rich or rootless voicings): ' + (d.chords.some((c) => c.name !== unsure) ? chords : 'unsure'));
  const bass = d.bass.slice(0, 4).map((b) => b.join(' ')).join(' | ');
  lines.push('bass by beat: ' + (/[A-G]/.test(bass) ? bass + (d.bass.length > 4 ? ' | ...' : '') : 'none heard'));
  if (d.drums.low !== undefined) lines.push('drum grid (16ths of a bar): low ' + d.drums.low + '  mid ' + d.drums.mid + '  high ' + d.drums.high);
  else lines.push('drum grid: unsure without a steady beat');
  lines.push('layers: ' + (d.layers.join(', ') || 'unsure'));
  lines.push('balance (dB of total): ' + Object.entries(d.balance).map(([k, v]) => k + ' ' + Math.round(v)).join(', '));
  lines.push('width 0..1: ' + Object.entries(d.width).filter(([, v]) => v !== unsure).map(([k, v]) => k + ' ' + v).join(', '));
  lines.push('pump against the beat: ' + (d.pump.depthDb === unsure ? 'unsure' : d.pump.depthDb ? d.pump.depthDb + ' dB duck' : 'none seen'));
  if (d.sections.length > 1) lines.push('sections: ' + d.sections.map((s) => at(s.from) + 's ' + s.bars + (t.bpm !== unsure ? ' bars ' : ' blocks ') + s.lufs + (s.change ? ' (' + (s.change > 0 ? '+' : '') + s.change + ')' : '')).join('; '));
  else lines.push('sections: one, no clear change');
  lines.push('loudness curve (LUFS, 16 steps): ' + d.loudness.map((x) => Math.round(x)).join(' '));
  lines.push('brightness curve (Hz): ' + d.brightness.join(' '));
  if (code) lines.push('', 'starting sketch (check it against the numbers above):', sketch(d));
  return lines.join('\n');
}

// ---------- comparing a song with a reference ----------
const within = (a, b, share = 0.02) => Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) <= b * share;
const rootName = (chord) => (chord === unsure ? null : /^[A-G][#b]?/.exec(chord)[0]);
const signed = (x) => (x > 0 ? '+' : '') + x;
const keyParts = (name) => { const [tonic, mode] = name.split(' '); return { tonic: NAMES.indexOf(tonic), minor: mode === 'minor' || mode === 'dorian' }; };
const sameKey = (a, b) => {
  const x = keyParts(a), y = keyParts(b), major = (k) => (k.minor ? pc(k.tonic + 3) : k.tonic);
  return major(x) === major(y);
};
const overall = (balance, names) => dB(sum(names.map((n) => 10 ** (balance[n] / 10))));
const call = (part, code) => (part ? '`' + part.name + '` ' + code : code);

/**
 * a: the reference, b: yours, both from describeMusic. song, when known, is what your code says:
 * { bpm, key, parts: [{ name, inst, drum, cutoff, low }] }. Advice is in order of audible importance, five at most.
 */
export function matchMusic(a, b, song = null) {
  const parts = {}, rows = [], advice = [];
  const row = (name, yours, reference) => rows.push({ name, yours: String(yours), reference: String(reference) });
  const say = (severity, text) => severity > 0.6 && advice.push({ severity, text });
  const score = (name, distance) => (parts[name] = Math.round(100 * Math.exp(-distance)));
  const tuned = (song?.parts ?? []).filter((p) => !p.drum), bassPart = tuned.find((p) => p.low), upper = tuned.filter((p) => !p.low);

  // Tempo. What the code says is exact; what was heard stands in when there is no code.
  const bpmOf = (d) => (d.tempo.bpm !== unsure ? d.tempo.bpm : null);
  const mine = song?.bpm && b.tempo.feel !== 'loose' ? +(+song.bpm).toFixed(1) : bpmOf(b), theirs = bpmOf(a);
  const word = (bpm, d) => bpm ?? (d.tempo.feel === 'loose' ? 'loose' : unsure);
  row('tempo', word(mine, b), word(theirs, a));
  if (mine && theirs) {
    const same = within(mine, theirs, 0.025), twice = !same && (within(mine * 2, theirs, 0.025) || within(mine / 2, theirs, 0.025));
    score('tempo', same ? 0 : twice ? 0.15 : Math.abs(Math.log2(mine / theirs)) * 4);
    if (!same && !twice) say(10, 'tempo(' + Math.round(theirs) + ') (yours is ' + Math.round(mine) + ' bpm)');
  } else if (a.tempo.feel === 'loose' && mine) say(3, 'the reference has loose time: try rubato(0.3)');

  // Key.
  row('key', b.key.name, a.key.name);
  if (a.key.name !== unsure && b.key.name !== unsure) {
    const same = sameKey(a.key.name, b.key.name);
    score('key', same ? 0 : 1.2);
    if (!same) say(6, "key('" + a.key.name + "') (yours sounds like " + b.key.name + ')');
  }

  // Chords, bar against bar; the shorter piece goes round.
  const listed = (d) => (commonProgression(d.chords) ?? d.chords.slice(0, 8).map((c) => c.name));
  const written = (d) => listed(d).map((n) => (n === unsure ? '?' : n.includes(' ') ? '[' + n + ']' : n)).join(' ');
  row('chords', written(b), written(a));
  let compared = 0, agree = 0;
  for (let i = 0; i < Math.max(a.chords.length, b.chords.length) && a.chords.length && b.chords.length; i++) {
    const x = rootName(a.chords[i % a.chords.length].name), y = rootName(b.chords[i % b.chords.length].name);
    if (x && y) { compared++; if (x === y) agree++; }
  }
  if (compared >= 2) {
    score('chords', 1 - agree / compared);
    const wanted = listed(a).map((n) => (n === unsure ? '~' : n.includes(' ') ? '[' + n + ']' : n));
    if (agree / compared < 0.65) say(2 + 4 * (1 - agree / compared), call(upper.find((p) => p.chords), "harmony('<" + wanted.join(' ') + ">')") + ' (roots agree in ' + agree + ' of ' + compared + ' bars)');
  }

  // Balance and brightness.
  const bands = Object.keys(a.balance), shown = (d) => bands.map((n) => Math.round(d.balance[n])).join(' ');
  row('balance (dB of total: ' + bands.join(' ') + ')', shown(b), shown(a));
  row('brightness Hz', b.brightnessHz, a.brightnessHz);
  score('balance', sum(bands.map((n) => Math.min(20, Math.abs(Math.max(-40, a.balance[n]) - Math.max(-40, b.balance[n]))))) / bands.length / 8);
  const group = (names) => Math.round(overall(a.balance, names) - overall(b.balance, names));
  const low = group(['sub', 'bass']), mids = group(['lowmid', 'mid']), highs = group(['highmid', 'presence', 'brilliance', 'air']);
  const brighter = Math.log2((a.brightnessHz + 20) / (b.brightnessHz + 20));
  score('brightness', Math.abs(brighter));
  // A filter takes the top away first. The kick carries most of the energy, so the upper bands tell more than one average.
  const heardIn = (n) => Math.max(a.balance[n], b.balance[n]) > -36;
  const upperBands = ['highmid', 'presence', 'brilliance'].filter(heardIn).map((n) => Math.max(-40, a.balance[n]) - Math.max(-40, b.balance[n]));
  const tilt = upperBands.length ? upperBands.reduce((x, y) => (Math.abs(y) > Math.abs(x) ? y : x)) - (low + mids) / 2 : 0;
  if (Math.abs(tilt) >= 4 || Math.abs(brighter) > 0.3) {
    const up = Math.abs(tilt) >= 4 ? tilt > 0 : brighter > 0;
    const severity = Math.min(9, Math.max(Math.abs(brighter) * 8, Math.abs(tilt) * 0.8));
    const heard = ' (the top is ' + Math.round(Math.abs(tilt)) + ' dB ' + (up ? 'duller' : 'brighter') + ' than the reference)';
    // A part that is filtered now is the clearest thing to open; the darkest one first.
    const filtered = tuned.filter((p) => p.cutoff && p.cutoff < (up ? 5000 : 16000)).sort((x, y) => x.cutoff - y.cutoff)[0];
    if (up && filtered) say(severity, call(filtered, 'open .cutoff, now ' + Math.round(filtered.cutoff) + ' Hz') + heard);
    else if (up) say(severity, 'raise .cutoff on the darkest parts, or mainfx(eq({ high: ' + signed(Math.min(9, Math.max(2, Math.round(tilt)))) + ' }))' + heard);
    else say(severity, call(upper[0], 'add .cutoff(' + Math.round(Math.max(1200, a.brightnessHz * 6)) + ') to the brightest parts, or mainfx(eq({ high: ' + Math.max(-9, Math.min(-2, Math.round(tilt))) + ' }))') + heard);
  }
  if (Math.abs(low) >= 3) {
    const step = Math.max(-9, Math.min(9, low));
    say(Math.min(7, Math.abs(low) / 2), (bassPart ? call(bassPart, '.gain(' + signed(step) + ')') : 'mainfx(eq({ low: ' + signed(step) + ' }))') + ': the low end is ' + Math.abs(low) + ' dB ' + (low > 0 ? 'short' : 'too strong'));
  }
  if (Math.abs(mids - (low + highs) / 2) >= 4) say(Math.min(5, Math.abs(mids) / 2), 'mainfx(eq({ mid: ' + signed(Math.max(-9, Math.min(9, mids))) + ' })): the middle (150 Hz to 1 kHz) is ' + (mids > 0 ? 'thin' : 'crowded'));

  // Dynamics.
  const duck = (d) => (d.pump.depthDb === unsure ? '?' : d.pump.depthDb);
  row('loudness LUFS / range / duck dB', b.lufs + ' / ' + b.loudnessRange + ' / ' + duck(b), a.lufs + ' / ' + a.loudnessRange + ' / ' + duck(a));
  const louder = +(a.lufs - b.lufs).toFixed(1), wider = a.loudnessRange - b.loudnessRange;
  score('dynamics', Math.abs(louder) / 12 + Math.abs(wider) / 12);
  if (Math.abs(louder) > 2) say(Math.abs(louder) / 3, 'level(' + Math.round(a.lufs) + ') (yours is ' + b.lufs + ' LUFS)');
  if (Math.abs(wider) > 3) say(Math.abs(wider) / 3, wider > 0 ? 'give sections more contrast: fewer parts or lower .gain in the quiet ones' : 'even the sections out, for example comp() in mainfx');
  if (a.pump.depthDb !== unsure && b.pump.depthDb !== unsure && Math.abs(a.pump.depthDb - b.pump.depthDb) > 2) {
    const more = a.pump.depthDb > b.pump.depthDb, kick = song?.parts.find((p) => p.drum && /kick/i.test(p.name + p.inst));
    say(Math.abs(a.pump.depthDb - b.pump.depthDb) / 3, call(kick, more ? ".duck(['chords', 'bass'], 0.5), naming your own parts" : 'less .duck()') + ' (duck: yours ' + b.pump.depthDb + ' dB, reference ' + a.pump.depthDb + ' dB)');
  }

  // Groove.
  const swung = (d) => (d.swing.amount === unsure ? '?' : d.swing.amount);
  const grid = (d) => (d.drums.low === undefined ? unsure : d.drums.low + ' ' + d.drums.mid + ' ' + d.drums.high);
  row('swing', swung(b), swung(a));
  row('drums (low mid high)', grid(b), grid(a));
  if (a.swing.amount !== unsure && b.swing.amount !== unsure) {
    const off = Math.abs(a.swing.amount - b.swing.amount);
    score('swing', off * 8);
    if (off > 0.035) say(1 + off * 15, a.swing.amount > 0.5 ? 'swing(' + a.swing.amount + ', ' + a.swing.on + ')' : 'take the swing out: swing(0.5)');
  }
  if (a.drums.low !== undefined && b.drums.low !== undefined && a.drums.low.length === b.drums.low.length) {
    let worst = null, total = 0;
    for (const band of ['low', 'mid', 'high']) {
      const x = [...a.drums[band]].map((c) => c !== '.'), y = [...b.drums[band]].map((c) => c !== '.'), union = x.filter((v, i) => v || y[i]).length;
      const miss = union ? x.filter((v, i) => v !== y[i]).length / union : 0;
      total += miss / 3;
      if (!worst || miss > worst.miss) worst = { band, miss };
    }
    score('groove', total);
    if (worst.miss > 0.34) say(1 + worst.miss * 2.5, "beat('" + BEAT_NAMES[worst.band] + "', '" + [...a.drums[worst.band]].map((c) => (c === '.' ? '~' : c)).join(' ') + "') (the " + worst.band + ' hits fall differently)');
  }

  // Width.
  const spread = (d) => { const v = ['lowmid', 'mid', 'highmid', 'presence', 'brilliance'].map((n) => d.width[n]).filter((x) => x !== unsure); return v.length ? +mean(v).toFixed(2) : 0; };
  const wide = spread(a) - spread(b);
  row('width 0..1', spread(b), spread(a));
  score('width', Math.abs(wide) * 2);
  if (Math.abs(wide) > 0.12) say(Math.abs(wide) * 7, wide > 0 ? call(upper[0], '.width(1.5), or spread parts with .pan() and chorus()') : call(upper[0], '.width(0.6): yours is wider than the reference'));

  const weights = { tempo: 3, key: 2, chords: 2, balance: 2, brightness: 1.5, dynamics: 1, swing: 0.5, groove: 1, width: 1 };
  const total = sum(Object.entries(parts).map(([k, v]) => v * weights[k])) / sum(Object.keys(parts).map((k) => weights[k]));
  return { kind: 'music', total: Math.round(total), parts, compared: rows, advice: advice.sort((x, y) => y.severity - x.severity).slice(0, 5).map((x) => x.text) };
}

export function matchText(m) {
  const lines = ['likeness ' + m.total + '/100 (' + m.kind + ')'];
  if (m.compared) lines.push('yours / reference:', ...m.compared.map((r) => '  ' + r.name + ': ' + r.yours + ' / ' + r.reference));
  lines.push(m.advice.length ? 'advice, most audible first:' : 'advice: nothing measured differs enough to matter', ...m.advice.map((x, i) => '  ' + (i + 1) + '. ' + x));
  return lines.join('\n');
}
