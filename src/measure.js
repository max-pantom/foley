// Measuring sound: loudness, true peak, and the limiter that depends on them. Pure maths, browser safe.
import { SR, TAU, db, toDb } from './dsp.js';

// ---------- loudness, ITU-R BS.1770 ----------
const SHELF = [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]; // the standard's own 48 kHz numbers
const HIPASS = [1, -2, 1, -1.99004745483398, 0.99007225036621];
const biquad = (x, [b0, b1, b2, a1, a2]) => { const y = new Float32Array(x.length); let s1 = 0, s2 = 0; for (let i = 0; i < x.length; i++) { const v = x[i], o = b0 * v + s1; s1 = b1 * v - a1 * o + s2; s2 = b2 * v - a2 * o; y[i] = o; } return y; };
export const kWeight = (x) => biquad(biquad(x, SHELF), HIPASS);
const LU = (power) => -0.691 + 10 * Math.log10(power + 1e-12);

const energy = ({ L, R }) => { const a = kWeight(L), b = kWeight(R), e = new Float64Array(L.length + 1); for (let i = 0; i < L.length; i++) e[i + 1] = e[i] + a[i] * a[i] + b[i] * b[i]; return e; }; // running total
const windows = (e, size, hop) => { const n = e.length - 1, out = []; for (let i = 0; i === 0 || i + size <= n; i += hop) out.push((e[Math.min(n, i + size)] - e[i]) / size); return out; };

/** Integrated loudness of a clip in LUFS, with the standard's two gates. */
export function lufs(clip) {
  const w = windows(energy(clip), 0.4 * SR, 0.1 * SR), mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
  const loudEnough = w.filter((p) => LU(p) > -70);
  if (!loudEnough.length) return -120;
  const gate = LU(mean(loudEnough)) - 10;
  return LU(mean(loudEnough.filter((p) => LU(p) > gate)));
}
/** The loudest short moment (100 ms by default) in LUFS. Right for effects that are shorter than a LUFS window. */
export const loudest = (clip, secs = 0.1) => LU(Math.max(...windows(energy(clip), Math.round(secs * SR), Math.round((secs * SR) / 2))));

// ---------- true peak: the height of the wave between the samples ----------
const PHASES = [1, 2, 3].map((ph) => Array.from({ length: 12 }, (_, k) => { const x = k - 5 - ph / 4, w = 0.5 + 0.5 * Math.cos((Math.PI * x) / 6.5); return (Math.sin(Math.PI * x) / (Math.PI * x)) * w; }));
const between = (y, i) => { let top = Math.abs(y[i]); if (i < 5 || i + 7 > y.length) return top; for (const h of PHASES) { let s = 0; for (let k = 0; k < 12; k++) s += h[k] * y[i - 5 + k]; s = Math.abs(s); if (s > top) top = s; } return top; };
/** True peak in dBTP. */
export function truePeak({ L, R }) {
  let top = 0; for (const y of [L, R]) for (let i = 0; i < y.length; i++) { const a = Math.abs(y[i]); if (a > top) top = a; }
  const near = top * 0.6; for (const y of [L, R]) for (let i = 0; i < y.length; i++) if (Math.abs(y[i]) >= near) { const v = between(y, i); if (v > top) top = v; }
  return toDb(top);
}

/** Look-ahead limiter. Changes the clip in place and returns the most it had to turn down, in dB. */
export function limit({ L, R }, ceiling = -1, { circular = false } = {}) {
  const n = L.length, c = db(ceiling - 0.15), W = 192, need = new Float32Array(n).fill(1); // 4 ms of warning
  let hit = false;
  for (const y of [L, R]) for (let i = 0; i < n; i++) if (Math.abs(y[i]) > c * 0.6) { const v = between(y, i); if (v > c) { hit = true; const g = c / v; if (g < need[i]) need[i] = g; } }
  if (!hit) return 0;
  const pad = circular ? Math.min(n, SR >> 1) : W, N = n + 2 * pad, src = (i) => (i < 0 || i >= n ? (circular ? need[((i % n) + n) % n] : 1) : need[i]);
  const hold = new Float32Array(N), q = new Int32Array(N); let head = 0, tail = 0; // lowest gain needed in the next 2W samples, always ready early
  for (let e = -pad, i = -pad - W; i < n + pad; i++) {
    for (; e <= i + W && e < n + pad; e++) { while (tail > head && src(q[tail - 1]) >= src(e)) tail--; q[tail++] = e; }
    while (tail > head && q[head] < i - W) head++;
    if (i >= -pad) hold[i + pad] = tail > head ? src(q[head]) : 1;
  }
  const up = 1 - Math.exp(-1 / (0.06 * SR)); let env = 1; for (let i = 0; i < N; i++) { env = hold[i] < env ? hold[i] : env + up * (hold[i] - env); hold[i] = env; } // slow release
  let sum = 0, least = 1; const size = 2 * (W >> 1) + 1, half = W >> 1, at = (i) => hold[i < 0 ? 0 : i >= N ? N - 1 : i];
  for (let k = -half; k <= half; k++) sum += at(k);
  for (let i = 0; i < N; i++) { const g = sum / size, j = i - pad; if (j >= 0 && j < n) { L[j] *= g; R[j] *= g; if (g < least) least = g; } sum += at(i + half + 1) - at(i - half); }
  return -toDb(least);
}

/** When a sound is first heard, in seconds: the first 1 ms window within 20 dB of its loudest one. */
export function onset({ L, R }, from = 0) {
  const w = SR / 1000, a = Math.round(from * SR), e = []; let top = 0;
  for (let i = a; i + w <= L.length; i += w) { let s = 0; for (let j = i; j < i + w; j++) s += L[j] * L[j] + R[j] * R[j]; e.push(s); if (s > top) top = s; }
  const k = e.findIndex((s) => s > top / 100); return from + Math.max(0, k) / 1000;
}
/** Pitch of a steady note in Hz, searched near a guess. Accurate to about a cent. */
export function pitch({ L }, near, { from = 0.08, secs = 0.4 } = {}) {
  const i0 = Math.round(from * SR), n = Math.min(L.length - i0, Math.round(secs * SR));
  const power = (f) => { let a = 0, b = 0; const w = (TAU * f) / SR; for (let i = 0; i < n; i++) { const x = L[i0 + i] * (0.5 - 0.5 * Math.cos((TAU * i) / n)); a += x * Math.cos(w * i); b += x * Math.sin(w * i); } return a * a + b * b; };
  let f = near; for (const step of [20, 5, 1, 0.25]) { let best = -1, bf = f; for (let k = -4; k <= 4; k++) { const g = f * 2 ** ((k * step) / 1200), p = power(g); if (p > best) { best = p; bf = g; } } f = bf; } return f;
}

// ---------- spectrum ----------
const TABLES = new Map();
const tables = (n) => { // twiddles, bit reversal and a Hann window, made once per size
  if (!TABLES.has(n)) {
    const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2), rev = new Uint32Array(n), win = new Float64Array(n), bits = Math.log2(n);
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((TAU * i) / n); sin[i] = Math.sin((TAU * i) / n); }
    for (let i = 0; i < n; i++) { rev[i] = (rev[i >> 1] >> 1) | (i & 1 ? 1 << (bits - 1) : 0); win[i] = 0.5 - 0.5 * Math.cos((TAU * i) / n); }
    TABLES.set(n, { cos, sin, rev, win });
  }
  return TABLES.get(n);
};
/** In-place FFT. The length must be a power of two. */
export function fft(re, im) {
  const n = re.length, { cos, sin, rev } = tables(n);
  for (let i = 0; i < n; i++) { const j = rev[i]; if (j > i) { const a = re[i], b = im[i]; re[i] = re[j]; im[i] = im[j]; re[j] = a; im[j] = b; } }
  for (let size = 2; size <= n; size *= 2) {
    const half = size / 2, step = n / size;
    for (let i = 0; i < n; i += size) for (let j = 0, k = 0; j < half; j++, k += step) {
      const p = i + j, q = p + half, c = cos[k], s = sin[k], x = re[q] * c + im[q] * s, y = im[q] * c - re[q] * s;
      re[q] = re[p] - x; im[q] = im[p] - y; re[p] += x; im[p] += y;
    }
  }
}
/** A reader of short spectra: read(clip, sample) gives power per bin (left plus right) around that sample. The array is reused.
 *  A full-scale sine in both channels reads 1 (0 dB) at its bin. One FFT does both channels: left is the real part, right the imaginary part. */
export function spectra(size = 2048) {
  const re = new Float64Array(size), im = new Float64Array(size), out = new Float64Array(size / 2), { win } = tables(size), k = 4 / (size * size);
  const read = ({ L, R }, centre) => {
    const a = Math.round(centre) - size / 2;
    for (let i = 0; i < size; i++) { const j = a + i, w = j >= 0 && j < L.length ? win[i] : 0; re[i] = w && L[j] * w; im[i] = w && R[j] * w; }
    fft(re, im);
    for (let i = 1; i < size / 2; i++) { const j = size - i; out[i] = (re[i] * re[i] + im[i] * im[i] + re[j] * re[j] + im[j] * im[j]) * k; }
    return out;
  };
  return Object.assign(read, { size, hz: SR / size });
}
/** Spectral centroid in Hz: the balance point of the energy. Higher is brighter. */
export function brightness(clip, { from = 0, secs = clip.L.length / SR - from } = {}) {
  const read = spectra(2048), hop = Math.max(1024, (secs * SR) / 200); let up = 0, down = 0; // 200 looks are plenty for a long clip
  for (let i = from * SR + Math.min(512, (secs * SR) / 2), end = (from + secs) * SR; i < end; i += hop) { const p = read(clip, i); for (let k = 1; k < p.length; k++) { up += p[k] * k; down += p[k]; } }
  return down > 1e-15 ? (up / down) * read.hz : 0;
}

// ---------- the phone check ----------
export const PHONE_HZ = 260; // a phone speaker gives almost nothing below this
const highpass = (hz, q) => { const w = (TAU * hz) / SR, a = Math.sin(w) / (2 * q), c = Math.cos(w), n = 1 + a; return [(1 + c) / 2 / n, -(1 + c) / n, (1 + c) / 2 / n, (-2 * c) / n, (1 - a) / n]; };
const PHONE = [highpass(PHONE_HZ, 0.5412), highpass(PHONE_HZ, 1.3066)]; // two in a row: 24 dB per octave
/** What is left of a clip on a phone speaker. */
export const onPhone = ({ L, R }) => ({ L: biquad(biquad(L, PHONE[0]), PHONE[1]), R: biquad(biquad(R, PHONE[0]), PHONE[1]) });
