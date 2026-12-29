// Recorded instruments (CC0, see samples/SOURCES.md), played by the same kind of function as src/instruments.js: (s, n).
// Browser safe. In Node, src/samples-node.js gives it a way to read the files; in a browser call loadSamples(names) first.
// A recording is read at any speed by a windowed-sinc resampler that also filters out what would fold back when pitching up.
import { SR, clamp, checkOptions, setSamplePlayer } from './dsp.js';

// kind: struck (rings and can be damped), ring (rings on whatever the note length), sustain (held by a loop), hit (a drum)
const one = (group, kind, rel, about, level, send = 1) => ({ group, kind, rel, about, level, send, drum: kind === 'hit' || group === 'drums' });
// a piano damper: long strings take longer to stop, and the top keys have no damper at all
const damper = (note) => (note >= 90 ? null : clamp(0.22 * 2 ** ((60 - note) / 30), 0.09, 0.55));
const TABLE = {
  grand: one('keys', 'struck', damper, 'grand piano, stereo, three force layers', -20),
  parlor: one('keys', 'struck', damper, 'upright piano in a room, stereo, two force layers', -20, 1.1),
  fmpiano: one('keys', 'struck', 0.09, 'electric piano from an FM keyboard, two force layers', -21),
  clavi: one('keys', 'struck', 0.03, 'bright plucked-string keyboard sound from an FM keyboard', -21, 0.6),
  harpsi: one('keys', 'struck', 0.06, 'harpsichord', -22),
  chamberorgan: one('keys', 'sustain', 0.12, 'small pipe organ, held', -22, 1.2),
  doublebass: one('bass', 'struck', 0.06, 'double bass, plucked, two force layers', -17, 0.3),
  ebass: one('bass', 'struck', 0.04, 'electric bass with fingers, two force layers', -17, 0.2),
  cleanguitar: one('plucked', 'struck', 0.06, 'electric guitar, clean', -20),
  acoustic: one('plucked', 'struck', 0.07, 'acoustic guitar, steel strings', -20),
  harp: one('plucked', 'ring', null, 'folk harp: soft plucked strings, the nearest here to a nylon guitar', -20, 1.2),
  kalimba: one('plucked', 'ring', null, 'thumb piano', -20),
  vibraphone: one('mallets', 'struck', 0.28, 'vibraphone, soft mallets when gentle, hard when struck', -18, 1.2),
  marimba: one('mallets', 'ring', null, 'marimba, two force layers', -19),
  glock: one('mallets', 'ring', null, 'glockenspiel', -23, 1.2),
  stringsection: one('strings', 'sustain', 0.22, 'string section, bowed and held: cellos low, violas middle, violins high', -22, 1.5),
  pizzstrings: one('strings', 'ring', null, 'string section, plucked', -21, 1.3),
  cello: one('strings', 'sustain', 0.16, 'solo cello, bowed and held', -20, 1.2),
  cellopizz: one('strings', 'ring', null, 'solo cello, plucked', -19),
  flute: one('wind', 'sustain', 0.1, 'flute, no vibrato of its own', -20, 1.2),
  altosax: one('wind', 'sustain', 0.09, 'alto saxophone', -19, 1.2),
  tenorsax: one('wind', 'sustain', 0.1, 'tenor saxophone', -19, 1.2),
  trumpet: one('wind', 'sustain', 0.09, 'trumpet', -19, 1.2),
  trombone: one('wind', 'sustain', 0.11, 'tenor trombone', -19, 1.2),

  realkick: one('drums', 'hit', null, 'bass drum', -17, 0.15),
  realsnare: one('drums', 'hit', null, 'snare drum, snares on', -18),
  rimclick: one('drums', 'hit', null, 'stick laid across the snare rim', -21),
  realhat: one('drums', 'hit', null, 'hi-hat, closed', -27, 0.6),
  openhat: one('drums', 'hit', null, 'hi-hat, open', -27, 0.6),
  pedalhat: one('drums', 'hit', null, 'hi-hat closed with the foot', -28, 0.6),
  realride: one('drums', 'hit', null, 'ride cymbal', -26),
  ridebell: one('drums', 'hit', null, 'the bell of the ride cymbal', -26),
  realcrash: one('drums', 'hit', null, 'crash cymbal', -23),
  hightom: one('drums', 'hit', null, 'high tom', -19),
  floortom: one('drums', 'hit', null, 'floor tom', -19, 0.6),
  brushhit: one('drums', 'hit', null, 'snare tapped with a brush', -23),
  brushstir: one('drums', 'sustain', 0.08, 'brush stirred on the snare, as long as its step', -29, 0.6),
  handclap: one('percussion', 'hit', null, 'hand claps', -21),
  fingersnap: one('percussion', 'hit', null, 'finger snaps', -23),
  stomp: one('percussion', 'hit', null, 'foot stomp', -19, 0.6),
  realshaker: one('percussion', 'hit', null, 'shaker, down and up', -28, 0.6),
  tambourine: one('percussion', 'hit', null, 'tambourine shake', -26),
  cowbell: one('percussion', 'hit', null, 'cowbell', -23),
  claves: one('percussion', 'hit', null, 'claves', -23),
  woodblock: one('percussion', 'hit', null, 'wood block', -23),
  bongo: one('percussion', 'hit', null, 'high bongo', -22),
  realconga: one('percussion', 'hit', null, 'conga', -21),
  bobobo: one('percussion', 'hit', null, 'tall West African hand drum, bass stroke when soft, high stroke when hit hard', -20),
  slitdrum: one('percussion', 'hit', null, 'wooden slit drum (log drum)', -20),
};
for (const k of Object.keys(TABLE)) if (TABLE[k].group === 'percussion') TABLE[k].drum = true;

/** name -> { group, about, drum, kind } */
export const SAMPLED = Object.assign(Object.create(null), Object.fromEntries(Object.entries(TABLE).map(([k, { group, about, drum, kind }]) => [k, Object.freeze({ group, about, drum, kind })])));
export const SAMPLE_LEVEL = Object.freeze(Object.fromEntries(Object.entries(TABLE).map(([k, v]) => [k, v.level]))); // LUFS of one full-force note, as LEVEL in instruments.js
export const SAMPLE_SEND = Object.freeze(Object.fromEntries(Object.entries(TABLE).map(([k, v]) => [k, v.send]))); // share sent to the room, as SEND in instruments.js

// ---------- loading ----------
const banks = new Map(), pending = new Map();
let index = null, reader = null;
/** A function (fileName) => bytes that reads from the samples folder at once. Node only; see samples-node.js. */
export const setReader = (fn) => { reader = fn; };
const known = (name) => { if (!Object.hasOwn(TABLE, name)) throw new Error(`No sampled instrument "${name}". Use: ${Object.keys(TABLE).join(', ')}`); };
function keep(name, bytes) {
  const entry = index.instruments[name], copy = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  if (copy.byteLength !== entry.bytes) throw new Error(`samples/${name}.bin is ${copy.byteLength} bytes, expected ${entry.bytes}. Rebuild it with tools/build-samples.mjs`);
  banks.set(name, { pcm: new Int16Array(copy), zones: entry.zones, rate: index.rate });
  return banks.get(name);
}
function bank(name) {
  const have = banks.get(name); if (have) return have;
  if (custom.has(name) || !reader) throw Object.assign(new Error(`The recordings of "${name}" are not loaded yet. Call loadSamples(['${name}']) first`), { needs: [name] });
  index ??= JSON.parse(new TextDecoder().decode(reader('index.json')));
  return keep(name, reader(`${name}.bin`));
}
/** Fetches the recordings of these instruments (browsers), or reads them (Node with samples-node). Resolves when all are ready. */
export async function loadSamples(names, { base = new URL('../samples/', import.meta.url).href } = {}) {
  const list = [...new Set([names].flat())]; list.forEach(known);
  await Promise.all(list.map((name) => pending.get(name)));
  if (list.every((name) => banks.has(name))) return;
  if (reader) return void list.forEach(bank);
  const get = async (file) => { const r = await fetch(new URL(file, base)); if (!r.ok) throw new Error(`Could not fetch ${file}: ${r.status}`); return r; };
  if (!index) index = await (await get('index.json')).json();
  await Promise.all(list.filter((n) => !banks.has(n)).map((name) => {
    if (!pending.has(name)) pending.set(name, get(`${name}.bin`).then((r) => r.arrayBuffer()).then((b) => keep(name, b)).finally(() => pending.delete(name)));
    return pending.get(name);
  }));
}

const custom = new Set();
// Two channels stay two (interleaved); one stays one; more than two are mixed to mono.
function decodeWav(buffer) {
  const v = new DataView(buffer);
  const tag = (p) => String.fromCharCode(...new Uint8Array(buffer, p, 4));
  if (v.byteLength < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Expected a RIFF WAV file');
  let format, channels, rate, align, bits, data, size;
  for (let i = 12; i + 8 <= v.byteLength;) {
    const id = tag(i), n = v.getUint32(i + 4, true), p = i + 8;
    if (p + n > v.byteLength) throw new Error('Truncated WAV chunk');
    if (id === 'fmt ' && n >= 16) {
      format = v.getUint16(p, true);
      channels = v.getUint16(p + 2, true);
      rate = v.getUint32(p + 4, true);
      align = v.getUint16(p + 12, true);
      bits = v.getUint16(p + 14, true);
      if (format === 0xfffe && n >= 40) format = v.getUint16(p + 24, true);
    } else if (id === 'data') {
      data = p;
      size = n;
    }
    i = p + n + (n % 2);
  }
  const bytes = bits / 8;
  if (!channels || !rate || align !== channels * bytes || !data ||
      !((format === 1 && [16, 24].includes(bits)) || (format === 3 && [32, 64].includes(bits)))) {
    throw new Error('Expected 16-bit or 24-bit PCM, or floating-point WAV');
  }
  const frames = Math.floor(size / align), out = channels === 2 ? 2 : 1, mix = out === 2 ? 1 : channels, pcm = new Int16Array(frames * out);
  for (let i = 0; i < pcm.length; i++) {
    let sum = 0;
    for (let ch = 0; ch < mix; ch++) {
      const p = data + Math.floor(i / out) * align + ((i % out) + ch) * bytes;
      let x;
      if (format === 3) x = bits === 32 ? v.getFloat32(p, true) : v.getFloat64(p, true);
      else if (bits === 16) x = v.getInt16(p, true) / 32768;
      else x = ((v.getInt8(p + 2) << 16) | v.getUint16(p, true)) / 8388608;
      sum += Number.isFinite(x) ? x : 0;
    }
    pcm[i] = clamp(Math.round(sum * 32768 / mix), -32768, 32767);
  }
  return { pcm, rate, channels: out };
}

async function readWav(input, base) {
  const url = new URL(input, base);
  if (url.protocol === 'file:' && typeof process !== 'undefined' && process.versions?.node) {
    const { readFile } = await import('node:fs/promises');
    const bytes = await readFile(url);
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not fetch ${url}: ${response.status}`);
  return response.arrayBuffer();
}

/** Register CC0 or Unlicense recordings. A stereo WAV stays stereo. Raw PCM is mono at the engine rate. */
export async function registerSamples(map, { base = globalThis.location?.href ?? new URL('../', import.meta.url) } = {}) {
  const entries = Object.entries(map);
  for (const [name] of entries) {
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name) || (Object.hasOwn(TABLE, name) && !custom.has(name))) {
      throw new Error(`Invalid or built-in sample name "${name}"`);
    }
  }
  await Promise.all(entries.map(([name, input]) => {
    const info = one('samples', 'ring', null, 'custom recording', -20);
    const keepCustom = ({ pcm, rate, channels = 1 }) => {
      if (!pcm.length) throw new Error(`Sample "${name}" is empty`);
      banks.set(name, { pcm, rate, zones: [{ root: 60, cents: 0, lo: 0, hi: 127, vlo: 0, vhi: 1, offset: 0, length: pcm.length / channels, channels, gain: 1 }] });
    };
    const bytes = input instanceof Int16Array || input instanceof ArrayBuffer;
    if (bytes) keepCustom(input instanceof Int16Array ? { pcm: input.slice(), rate: SR } : decodeWav(input));
    Object.defineProperty(TABLE, name, { value: info, configurable: true, enumerable: true });
    SAMPLED[name] = Object.freeze({ group: info.group, about: info.about, drum: info.drum, kind: info.kind });
    custom.add(name);
    made.delete(name);
    if (bytes) { pending.delete(name); return; }
    banks.delete(name);
    const work = readWav(input, base).then(decodeWav).then((decoded) => {
      if (pending.get(name) === work) keepCustom(decoded);
    }).finally(() => { if (pending.get(name) === work) pending.delete(name); });
    pending.set(name, work);
    return work;
  }));
  return entries.map(([name]) => name);
}

// ---------- the resampler ----------
const ZEROS = 8, RES = 512, KERNEL = new Float64Array(ZEROS * RES + 2);
{ // a sinc under a Kaiser window, looked up with straight lines between entries
  const bessel = (x) => { let sum = 1, term = 1; for (let k = 1; k < 32; k++) { term *= (x / (2 * k)) ** 2; sum += term; } return sum; };
  const beta = 8, top = bessel(beta);
  for (let i = 0; i <= ZEROS * RES; i++) { const u = i / RES, x = Math.PI * u; KERNEL[i] = (i ? Math.sin(x) / x : 1) * (bessel(beta * Math.sqrt(Math.max(0, 1 - (u / ZEROS) ** 2))) / top); }
}
/**
 * Fills `out` from 16-bit data[offset .. offset+length), starting at its first sample and moving `step` input samples per output sample
 * (times mod(i) when given). loop: [a, b] goes round that stretch for ever. Past the end is silence.
 * right: a second buffer for the right channel of interleaved stereo, read in the same pass.
 * Interleaved stereo: stride 2, offset at the channel's first value; length, loop and start count frames.
 */
export function resample(out, data, { offset = 0, stride = 1, length = Math.ceil((data.length - offset) / stride), step = 1, mod = null, loop = null, gain = 1, start = 0, right = null }) {
  const a = loop ? loop[0] : 0, b = loop ? loop[1] : 0, span = b - a, scale = gain / 32768;
  let pos = start, s = step, fc = 1, reach = 0, table = 0, m = 1;
  for (let i = 0; i < out.length; i++) {
    if (!(i & 31)) { if (mod) m = mod(i); s = step * m; fc = 0.94 * Math.min(1, 1 / s); reach = ZEROS / fc; table = fc * RES; }
    if (loop && pos >= b) pos = a + ((pos - a) % span);
    else if (!loop && pos - reach >= length) break;
    let sum = 0, sum2 = 0;
    for (let j = Math.ceil(pos - reach), last = Math.floor(pos + reach); j <= last; j++) {
      let k = j;
      if (loop) { if (k >= b) k = a + ((k - a) % span); } else if (k >= length) break;
      if (k < 0) continue;
      const u = Math.abs(pos - j) * table, n = u | 0;
      const w = KERNEL[n] + (KERNEL[n + 1] - KERNEL[n]) * (u - n), x = offset + k * stride;
      sum += data[x] * w; if (right) sum2 += data[x + 1] * w;
    }
    out[i] = sum * fc * scale; if (right) right[i] = sum2 * fc * scale;
    pos += s;
  }
  return out;
}

// ---------- playing ----------
const ease = (u) => { const x = clamp(u, 0, 1); return x * x * (3 - 2 * x); };
const concert = (note) => 440 * 2 ** ((note - 69) / 12);
function play(name, s, n) {
  const info = TABLE[name], { pcm, zones, rate } = bank(name), drum = info.drum, vel = clamp(n.vel ?? 0.8, 0, 1);
  const hz = n.hz ?? concert(n.note ?? 60), note = n.note ?? Math.round(69 + 12 * Math.log2(hz / 440));
  const top = Math.max(0.001, vel), fits = zones.filter((z) => (drum || (note >= z.lo && note <= z.hi)) && top > z.vlo && top <= z.vhi);
  const takes = fits.length ? fits : zones, pickTake = s.R(), z = takes[Number.isInteger(n.take) ? ((n.take % takes.length) + takes.length) % takes.length : Math.floor(pickTake * takes.length)];
  const wobble = s.R() - 0.5; // two takes that land on the same recording still differ a little
  const ratio = s.k.pitch * (drum ? 1 + wobble * 0.008 : hz / (concert(z.root) * 2 ** (z.cents / 1200)));
  const step = (ratio * (z.rate ?? rate)) / SR, loop = z.loop ?? null, secs = Math.max(0.01, n.secs ?? 1) * s.k.time, rel = typeof info.rel === 'function' ? info.rel(note) : info.rel;
  const start = Math.min(z.length - 1, (n.start ?? 0) * (z.rate ?? rate)), stereo = z.channels === 2;
  const natural = loop ? Infinity : (z.length - start) / step / SR, held = rel === null ? Infinity : secs + rel * 7, total = Math.min(natural, held, 60);
  const layer = s.new(Math.max(0.01, total) / s.k.time), { y } = layer;

  // pitch that moves: a slide into the note, and vibrato on held notes when asked
  const slide = info.kind === 'sustain' || info.group === 'bass' ? n.slide || 0 : 0, vib = info.kind === 'sustain' && !drum ? n.vib || 0 : 0, wait = Math.min(0.4, secs * 0.35);
  const mod = slide || vib ? (i) => { const t = i / SR, cents = 100 * slide * (ease(t / Math.min(0.12, secs * 0.4)) - 1) + 35 * vib * ease((t - wait) / 0.5) * Math.sin(2 * Math.PI * 5.2 * (t - wait)); return 2 ** (cents / 1200); } : null;
  if (stereo) layer.y2 = new Float32Array(y.length);
  const read = { length: z.length, stride: stereo ? 2 : 1, step, mod, loop, start, gain: z.gain * (drum ? 1 + wobble * 0.05 : 1) };
  resample(y, pcm, { ...read, offset: z.offset, right: layer.y2 ?? null });
  if (start) layer.channels.forEach((out) => { for (let i = 0, end = Math.min(96, out.length); i < end; i++) out[i] *= i / end; }); // joining a recording part way must not click

  const swell = info.kind === 'sustain' && !drum ? n.swell || 0 : 0;
  for (const out of layer.channels) {
    if (rel !== null) { // the note ends: a damper, a finger, the player stops
      const from = Math.max(0, Math.ceil(secs * SR)), d = Math.exp(-1 / (rel * SR));
      let g = 1; for (let i = from; i < out.length; i++) { out[i] *= g; g *= d; }
    }
    if (swell) for (let i = 0; i < out.length; i++) { const u = clamp(i / SR / secs, 0, 1); out[i] *= swell > 0 ? 1 - 0.8 * swell * (1 - ease(u / 0.85)) : 1 + 0.8 * swell * ease(u); }
    for (let i = 0, end = Math.min(240, out.length); i < end; i++) out[out.length - 1 - i] *= i / end;
  }

  // harder is brighter: the recordings differ by layer, and inside a layer a filter opens with force
  const open = drum ? 2200 * 2 ** (3.4 * vel) : stereo && z.vhi < 1 || stereo && z.vlo > 0 ? Math.max(hz * 4, 5200 * 2 ** (2.6 * vel)) // the layers already carry most of the change
    : Math.max(hz * 3, 1100 * 2 ** (4.3 * vel));
  if (open < 17000) layer.low(open, 0.6);
  if (!stereo && (info.group === 'keys' || info.group === 'mallets')) layer.pan(clamp((note - 64) / 90, -0.3, 0.3)); // a stereo recording has its own place
  return layer;
}

const LETTER = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (x) => {
  if (Number.isFinite(x)) return x;
  const q = typeof x === 'string' && /^([A-G])([#b]?)(-?\d)$/.exec(x);
  if (!q) throw new Error(`s.sample(): note is a number like 60 or a name like C4, F#3, Bb2, got ${x}`);
  return LETTER[q[1]] + (q[2] === '#' ? 1 : q[2] === 'b' ? -1 : 0) + 12 * (+q[3] + 1);
};
setSamplePlayer((s, name, o) => { // s.sample() inside sound()
  checkOptions('s.sample()', o, ['at', 'note', 'vel', 'secs', 'start']);
  known(name);
  const { at = 0, note = 60, vel = 0.8, secs = 1, start = 0 } = o;
  if (!(secs > 0 && secs <= 600)) throw new Error(`s.sample() needs secs above 0 (up to 600), got ${secs}`);
  if (!(start >= 0 && start <= 600)) throw new Error(`s.sample() needs start from 0 (seconds into the recording), got ${start}`);
  return play(name, s, { note: midi(note), vel, secs, start }).at(at);
});

const made = new Map();
/** The instrument function for a sampled name, with the same flags as the ones in instruments.js. */
export function sample(name) {
  known(name);
  if (!made.has(name)) {
    const info = TABLE[name], f = (s, n) => play(name, s, n);
    Object.assign(f, { sample: name, drum: info.drum, glides: info.kind === 'sustain' || info.group === 'bass', holds: info.kind === 'sustain' && !info.drum, sings: info.kind === 'sustain' && !info.drum });
    made.set(name, f);
  }
  return made.get(name);
}
