// spectrogram(clip) -> PNG bytes. A picture of the sound for an agent that can look but not listen. Node only (node:zlib).
import { deflateSync } from 'node:zlib';
import { SR, clamp } from './dsp.js';
import { spectra } from './measure.js';

// ---------- a small 5 x 7 font. Each letter is seven rows of five dots, nine if it hangs below the line, written as base-32 digits ----------
const FONT = { // row by row from the top: 1 is the right-hand dot, g (16) the left-hand one
  A: 'ehhvhhh', B: 'uhhuhhu', C: 'ehggghe', D: 'uhhhhhu', E: 'vgguggv', F: 'vgguggg', G: 'ehgnhhf', H: 'hhhvhhh', I: 'e44444e', J: '72222ic', K: 'hikokih', L: 'ggggggv', M: 'hrllhhh', N: 'hhpljhh', O: 'ehhhhhe', P: 'uhhuggg', Q: 'ehhhlid', R: 'uhhukih', S: 'fgge11u', T: 'v444444', U: 'hhhhhhe', V: 'hhhhha4', W: 'hhhllla', X: 'hha4ahh', Y: 'hha4444', Z: 'v1248gv',
  a: '00e1fhf', b: 'ggmphhu', c: '00eggge', d: '11djhhf', e: '00ehvge', f: '698s888', g: '00fhhhf1e', h: 'ggmphhh', i: '40c444e', j: '20622222c', k: 'ggikoki', l: 'c44444e', m: '00qllhh', n: '00mphhh', o: '00ehhhe', p: '00uhhhugg', q: '00fhhhf11', r: '00mpggg', s: '00ege1u', t: '88s8896', u: '00hhhjd', v: '00hhha4', w: '00hhlla', x: '00ha4ah', y: '00hhhhf1e', z: '00v248v',
  0: 'ehjlphe', 1: '4c4444e', 2: 'eh1248v', 3: 'v2421he', 4: '26aiv22', 5: 'vgu11he', 6: '68guhhe', 7: 'v124888', 8: 'ehhehhe', 9: 'ehhf12c',
  '.': '00000cc', ',': '0000c48', '-': '000v000', '+': '044v440', ':': '0cc0cc0', "'": 'c480000', '"': 'aaa0000', '/': '01248g0', '(': '2488842', ')': '8422248', '#': 'aavavaa', '%': 'op248j3', '!': '4444404', '?': 'eh12404', '&': 'cik8lid', '_': '000000v', '=': '00v0v00', '*': '04lel40', '|': '4444444', '<': '248g842', '>': '8421248', '[': 'e88888e', ']': 'e22222e', '\u2026': '00000ll', ' ': '0000000',
};
const plain = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2013\u2014]/g, '-').replace(/[\u2018\u2019]/g, "'");
const widthOf = (s, size = 2) => plain(s).length * 6 * size - size;

// ---------- colours: near black, through deep red and orange, to pale yellow. Lightness only ever goes up ----------
const STOPS = [[0, 12, 13, 15], [0.18, 38, 22, 34], [0.38, 98, 28, 44], [0.58, 178, 52, 30], [0.76, 240, 112, 22], [0.9, 255, 184, 74], [1, 255, 246, 214]];
const HEAT = Array.from({ length: 256 }, (_, i) => { const x = i / 255, k = Math.max(1, STOPS.findIndex((s) => s[0] >= x)), a = STOPS[k - 1], b = STOPS[k], u = (x - a[0]) / (b[0] - a[0]); return [1, 2, 3].map((c) => Math.round(a[c] + (b[c] - a[c]) * u)); });
const BACK = [18, 19, 22], PANEL = [12, 13, 15], LINE = [58, 61, 68], DIM = [150, 154, 163], TEXT = [226, 228, 232], ORANGE = [255, 122, 26], BLUE = [104, 170, 214];

// ---------- PNG ----------
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c; });
const chunk = (type, data) => { const out = new Uint8Array(12 + data.length), v = new DataView(out.buffer); v.setUint32(0, data.length); for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i); out.set(data, 8); let c = ~0; for (let i = 4; i < 8 + data.length; i++) c = CRC[(c ^ out[i]) & 255] ^ (c >>> 8); v.setUint32(8 + data.length, ~c >>> 0); return out; };
function png(rgb, w, h) {
  const raw = new Uint8Array(h * (1 + w * 3)); for (let y = 0; y < h; y++) raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  const head = new Uint8Array(13), v = new DataView(head.buffer); v.setUint32(0, w); v.setUint32(4, h); head[8] = 8; head[9] = 2; // 8 bits, RGB
  const parts = [Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('IDAT', deflateSync(raw, { level: 7 })), chunk('IEND', new Uint8Array(0))];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out;
}
function canvas(w, h) {
  const rgb = new Uint8Array(w * h * 3), dot = (x, y, [r, g, b], a = 1) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const i = (y * w + x) * 3; rgb[i] += (r - rgb[i]) * a; rgb[i + 1] += (g - rgb[i + 1]) * a; rgb[i + 2] += (b - rgb[i + 2]) * a; };
  const box = (x, y, bw, bh, c, a = 1) => { x = Math.round(x); y = Math.round(y); for (let j = 0; j < Math.round(bh); j++) for (let i = 0; i < Math.round(bw); i++) dot(x + i, y + j, c, a); };
  const text = (s, x, y, c = TEXT, size = 2) => { x = Math.round(x); y = Math.round(y); for (const ch of plain(s)) { const rows = FONT[ch] || FONT['?']; for (let j = 0; j < rows.length; j++) { const bits = parseInt(rows[j], 32); for (let i = 0; i < 5; i++) if (bits & (16 >> i)) box(x + i * size, y + j * size, size, size, c); } x += 6 * size; } };
  return { rgb, dot, box, text };
}

const LOW = 30, HIGH = 20000, RANGE = 72; // Hz, Hz, and the decibels between black and white
const TICKS = [[50, '50'], [100, '100'], [200, '200'], [500, '500'], [1000, '1k'], [2000, '2k'], [5000, '5k'], [10000, '10k'], [20000, '20k']];

/** Draw a clip: names on top, the wave under them, then every frequency over time. */
export function spectrogram(clip, { width = 1400, height = 620, title } = {}) {
  if (!clip?.L?.length || !clip?.R?.length) throw new Error('spectrogram() needs a clip from sound(), music(), scene() or mix(). For a kit, draw one sound at a time');
  if (!(width >= 400 && width <= 8000 && height >= 300 && height <= 4000)) throw new Error(`spectrogram() is drawn from 400 x 300 up to 8000 x 4000 pixels, got ${width} x ${height}`);
  width = Math.round(width); height = Math.round(height);
  const { L, R } = clip, length = L.length / SR, x0 = 66, x1 = width - 74, w = x1 - x0, xOf = (t) => x0 + (t / length) * w, c = canvas(width, height), fits = (s, room) => { const n = Math.floor((room + 2) / 12); return plain(s).length <= n ? s : n >= 3 ? `${plain(s).slice(0, n - 1)}\u2026` : ''; };
  c.box(0, 0, width, height, BACK);

  const facts = `${length.toFixed(2)} s   ${clip.level ?? '-'} LUFS   peak ${clip.peak ?? '-'} dB`;
  c.box(14, 15, 6, 14, ORANGE); c.text(fits(title ?? clip.name ?? 'sound', width - 60 - widthOf(facts)), 28, 15); c.text(facts, width - 14 - widthOf(facts), 15, DIM);

  // names: as many rows as it takes for no two to touch, up to a limit. Then the number alone
  const all = (clip.cues || []).filter((q) => !q.mute && q.start < length && q.start + q.clip.seconds > 0), beds = all.filter((q) => q.kind === 'music'), effects = all.filter((q) => q.kind !== 'music').sort((a, b) => a.start - b.start);
  const waveH = clamp(Math.round(height * 0.12), 40, 90), maxRows = clamp(Math.floor((height - 248 - waveH - Math.min(3, beds.length) * 22) / 21), 2, 7), rows = [], tags = effects.map((q) => {
    const x = Math.max(x0, Math.round(xOf(q.at))), place = (s) => { const wide = widthOf(s) + 10, left = x + wide > width - 6 ? Math.max(x0, x - wide) : x; let r = rows.findIndex((ends) => ends.every(([a, b]) => left > b + 6 || left + wide < a - 6)); if (r < 0) { if (rows.length >= maxRows) return null; r = rows.push([]) - 1; } rows[r].push([left, left + wide]); return { x, left, wide, r, s }; };
    const name = `${q.index + 1} ${q.name}`; return place(fits(name, 250)) || place(`${q.index + 1}`) || { x, r: -1 };
  });
  let y = 42;
  beds.slice(0, 3).forEach((q) => { // music as a bar
    const a = Math.max(x0, xOf(q.start)), b = Math.min(x1, xOf(q.start + q.clip.seconds)); c.box(a, y, b - a, 20, BLUE, 0.28); c.box(a, y, 3, 20, BLUE); c.text(fits(`${q.index + 1} ${q.name} (music)`, b - a - 14), a + 9, y + 1, TEXT); y += 22;
  });
  if (beds.length > 3) { c.text(`+${beds.length - 3}`, x1 + 8, y - 19, DIM); }
  const nameTop = y + (all.length ? 3 : 0), waveTop = nameTop + rows.length * 21 + 4, top = waveTop + waveH + 8, bottom = height - 44, h = bottom - top;

  // the wave
  c.box(x0, waveTop, w, waveH, PANEL); const mid = waveTop + waveH / 2;
  for (let i = 0; i < w; i++) { let lo = 0, hi = 0; for (let j = Math.floor((i * L.length) / w), end = Math.min(L.length, Math.max(j + 1, Math.floor(((i + 1) * L.length) / w))); j < end; j++) { const v = (L[j] + R[j]) / 2; if (v < lo) lo = v; if (v > hi) hi = v; } const a = Math.round(mid - Math.min(1, hi) * (waveH / 2 - 1)), b = Math.round(mid - Math.max(-1, lo) * (waveH / 2 - 1)); c.box(x0 + i, a, 1, Math.max(1, b - a), ORANGE); }
  c.text('wave', x0 - 8 - widthOf('wave'), mid - 7, DIM);

  // the spectrogram: long looks for low notes, short ones for high clicks, so both stay sharp
  const long = spectra(4096), short = spectra(1024), power = new Float32Array(w * h), edge = (j) => LOW * (HIGH / LOW) ** (1 - j / h); let loud = 1e-9;
  const bins = Array.from({ length: h }, (_, j) => { const hi = edge(j), lo = edge(j + 1), f = Math.sqrt(hi * lo); return { f, lo, hi, mix: clamp(Math.log2(f / 500) / 2, 0, 1) }; }); // under 500 Hz the long look, above 2 kHz the short one
  const level = (p, step, { lo, hi, f }) => { const a = lo / step, b = hi / step; if (b - a < 1) { const k = f / step, i = Math.min(p.length - 2, Math.floor(k)), u = k - i; return p[i] * (1 - u) + p[i + 1] * u; } let m = 0; for (let k = Math.floor(a); k <= b && k < p.length; k++) if (p[k] > m) m = p[k]; return m; };
  for (let i = 0; i < w; i++) {
    const at = ((i + 0.5) * L.length) / w, p = long(clip, at), looks = Math.min(4, Math.max(1, Math.round(L.length / w / 512))), q = new Float64Array(512); // enough short looks per column to never step over a click
    for (let k = 0; k < looks; k++) { const s = short(clip, at + (((k + 0.5) / looks - 0.5) * L.length) / w); for (let b = 0; b < 512; b++) if (s[b] > q[b]) q[b] = s[b]; }
    for (let j = 0; j < h; j++) { const b = bins[j], v = (b.mix < 1 ? level(p, long.hz, b) * (1 - b.mix) : 0) + (b.mix > 0 ? level(q, short.hz, b) * b.mix : 0), lift = v * (b.f / 1000) ** 0.6; power[j * w + i] = lift; if (lift > loud) loud = lift; } // highs carry less energy, so they are lifted a little to be seen
  }
  const ceiling = 10 * Math.log10(loud);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { const v = clamp((10 * Math.log10(power[j * w + i] + 1e-15) - ceiling) / RANGE + 1, 0, 1), i3 = ((top + j) * width + x0 + i) * 3, col = HEAT[Math.round(v * 255)]; c.rgb[i3] = col[0]; c.rgb[i3 + 1] = col[1]; c.rgb[i3 + 2] = col[2]; }

  // frequency axis
  let above = Infinity;
  for (const [f, s] of TICKS) { const yy = Math.round(top + h * (1 - Math.log(f / LOW) / Math.log(HIGH / LOW))); if (f < HIGH) for (let x = x0; x < x1; x += 4) c.dot(x, yy, TEXT, 0.22); c.box(x0 - 5, yy, 5, 1, DIM); const ty = clamp(yy - 7, top, bottom - 14); if (above - ty >= 16) { c.text(s, x0 - 9 - widthOf(s), ty, DIM); above = ty; } }
  c.text('Hz', 12, bottom + 10, DIM);
  // time axis
  const step = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 30, 60, 120, 300, 600].find((s) => (s / length) * w >= 74) || 1200, digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  for (let k = 0; k * step <= length + 1e-6; k++) { const x = Math.round(xOf(k * step)), s = `${(k * step).toFixed(digits)}${k ? '' : ' s'}`; c.box(x, bottom, 1, 6, DIM); c.text(s, clamp(x - widthOf(s) / 2, x0 - 6, width - widthOf(s) - 4), bottom + 10, DIM); }
  // decibel key
  const kx = x1 + 14, kh = Math.min(h - 24, 180); for (let j = 0; j < kh; j++) c.box(kx, top + 20 + j, 10, 1, HEAT[Math.round(255 * (1 - j / (kh - 1)))]);
  c.text('dB', kx - 1, top, DIM); [0, -20, -40, -60].forEach((d) => { const yy = top + 20 + (-d / RANGE) * (kh - 1); c.box(kx + 10, yy, 3, 1, DIM); c.text(`${d}`, kx + 16, clamp(yy - 7, top + 18, bottom - 14), DIM); });

  // cue lines go over the picture, names over the lines
  for (const t of tags) { const from = t.r < 0 ? waveTop : nameTop + t.r * 21; for (let yy = from; yy < bottom; yy++) if (yy < top || (yy >> 2) % 2) c.dot(t.x, yy, [255, 255, 255], yy < top ? 0.7 : 0.6); }
  for (const t of tags) if (t.r >= 0) { const yy = nameTop + t.r * 21; c.box(t.left, yy, t.wide, 20, [52, 34, 22]); c.box(t.x === t.left ? t.left : t.left + t.wide - 2, yy, 2, 20, ORANGE); c.text(t.s, t.left + 6, yy + 1, [255, 196, 148]); }
  c.box(x0 - 1, top, 1, h, LINE); c.box(x0 - 1, bottom, w + 1, 1, LINE);
  return png(c.rgb, width, height);
}
