// sound(), mix(), scene(), kit(), wav(). Music lives in music.js. Everything here runs in Node and in the browser.
import { SR, Sound, FEEL, feelOf, tilt, bounce, reverb, rng, hash, db, clamp, checkOptions } from './dsp.js';
import { lufs, loudest, limit, truePeak } from './measure.js';
import { music } from './music.js';
export { SR, NAME, ROOMS, MATERIAL } from './dsp.js';
export { music, hz, note, CHORD } from './music.js';
export { INSTRUMENTS } from './instruments.js';

const CEILING = -1, PUSH = 4; // dBTP, and the most decibels of peak we ever push into the limiter
const HIT_PEAK = -4; // a single effect stays under this, so one sharp click cannot turn a whole scene down
const round = (x, p = 1) => +x.toFixed(p);

/** Loudness, limiting and checks that every clip goes through. meter: 'hit' for effects, 'whole' for music and scenes. */
export function finish(name, { L, R }, { level, meter, loop = false, trim = true }) {
  let peak = 0; for (const y of [L, R]) for (let i = 0; i < y.length; i++) { const a = Math.abs(y[i]); if (!Number.isFinite(a)) throw new Error(`${name}: broken number at ${(i / SR).toFixed(3)}s. Check your own functions for a divide by zero or a power of a negative number`); if (a > peak) peak = a; }
  if (peak < 1e-7) throw new Error(`${name}: this is silent. Check the gains, fades and filters`);
  const measure = meter === 'hit' ? loudest : lufs, want = level - measure({ L, R }), most = (meter === 'hit' ? HIT_PEAK : CEILING + PUSH) - truePeak({ L, R }), g = db(Math.min(want, most));
  for (const y of [L, R]) for (let i = 0; i < y.length; i++) y[i] *= g;
  const squash = limit({ L, R }, CEILING, { circular: loop });
  if (trim) { let n = L.length; while (n > 480 && Math.abs(L[n - 1]) < 5e-5 && Math.abs(R[n - 1]) < 5e-5) n--; if (n < L.length) { L = L.slice(0, n); R = R.slice(0, n); } const f = Math.min(240, n); for (let i = 0; i < f; i++) { L[n - 1 - i] *= i / f; R[n - 1 - i] *= i / f; } }
  return { name, L, R, seconds: round(L.length / SR, 3), peak: round(truePeak({ L, R })), level: round(measure({ L, R })), squash: round(squash), gain: round(Math.min(want, most), 2) };
}

// ---------- sound(name, code, options) ----------
const SOUND = ['seed', 'room', 'level', ...FEEL];
export function sound(name, code, options = {}) {
  if (typeof name !== 'string' || typeof code !== 'function') throw new Error("sound() is written sound('name', s => { ... }, { options })");
  checkOptions(`sound "${name}"`, options, SOUND);
  const { seed = hash(name), room = 'room', level = -18 } = options, feel = feelOf(options), s = new Sound(rng(seed), feel);
  code(s, s.R, options);
  if (!s.layers.length) throw new Error(`${name}: no layers. Start with s.noise, s.tone, s.ring, s.pluck or s.click`);
  const y = bounce(s.layers); tilt(y, feel);
  const clip = finish(name, reverb(y, room), { level: level + feel.heavy * 2, meter: 'hit' });
  return { kind: 'sound', ...clip, options, time: feel.time, with: (more) => sound(name, code, { ...options, ...more }) }; // .with({ heavy: 0.5 }) renders it again, changed
}

// ---------- everything on one timeline, music dipping under effects ----------
export const CUE = ['gain', 'pan', 'hit', 'music', 'mute', 'take', 'name', ...FEEL];
function readCues(where, cues) {
  if (!Array.isArray(cues) || !cues.length) throw new Error(`${where} needs a list of cues: [[seconds, clip, { gain, pan }], ...]`);
  return cues.map((q, index) => {
    if (!Array.isArray(q) || typeof q[0] !== 'number' || !Number.isFinite(q[0]) || !q[1]?.L) throw new Error(`${where}: cue ${index + 1} should be [seconds, clip, { options }]. The clip comes from sound() or music()`);
    const [at, base, o = {}] = q; checkOptions(`cue ${index + 1} (${base.name})`, o, CUE);
    const feel = Object.fromEntries(FEEL.filter((k) => o[k] !== undefined).map((k) => [k, o[k]]));
    let clip = base;
    if (Object.keys(feel).length || o.take) {
      if (!base.with || base.kind !== 'sound') throw new Error(`cue ${index + 1} (${base.name}): ${[...FEEL, 'take'].join(', ')} work on sounds, not on ${base.kind || 'this'}`);
      clip = base.with({ ...feel, ...(o.take ? { seed: ((base.options.seed ?? hash(base.name)) + o.take * 7919) >>> 0 } : {}) }); // take: 1, 2, 3... another performance of the same sound
    }
    const isMusic = o.music ?? base.kind === 'music', hit = o.hit === 'peak' ? peakTime(clip) : (o.hit || 0) * (clip.time ?? 1);
    return { index, name: o.name || base.name, at, start: at - hit, clip, base, gain: o.gain || 0, pan: clamp(o.pan || 0, -1, 1), kind: isMusic ? 'music' : 'sound', mute: !!o.mute, options: o };
  });
}
const peakTime = ({ L, R }) => { let best = 0, at = 0; for (let i = 0; i + 240 <= L.length; i += 120) { let s = 0; for (let j = i; j < i + 240; j++) s += L[j] ** 2 + R[j] ** 2; if (s > best) { best = s; at = i + 120; } } return at / SR; };

export function mix(length, cues, { duck = 5, level = -16, name = 'mix' } = {}) {
  if (!(length > 0 && length <= 3600)) throw new Error(`mix() needs a length in seconds, got ${length}`);
  const list = readCues(name, cues), n = Math.round(length * SR), pair = () => [new Float32Array(n), new Float32Array(n)], fx = pair(), mu = pair(), dip = db(-duck);
  for (const c of list) {
    if (c.mute) continue;
    const to = c.kind === 'music' ? mu : fx, i0 = Math.round(c.start * SR);
    [c.clip.L, c.clip.R].forEach((y, k) => { const g = db(c.gain) * Math.min(1, 1 + (k ? c.pan : -c.pan)); for (let i = Math.max(0, -i0); i < y.length && i0 + i < n; i++) to[k][i0 + i] += y[i] * g; });
  }
  const L = new Float32Array(n), R = new Float32Array(n), ahead = 480, fade = Math.min(n, 0.2 * SR); let e = 0; // music starts dipping 10 ms before the effect
  for (let i = 0; i < n; i++) {
    const j = Math.min(n - 1, i + ahead), x = Math.max(Math.abs(fx[0][j]), Math.abs(fx[1][j])); e += (x - e) * (x > e ? 0.0035 : 0.0001);
    const k = 1 - (1 - dip) * Math.min(1, e / 0.12), end = Math.min(1, (n - 1 - i) / fade);
    fx[0][i] *= end; fx[1][i] *= end; mu[0][i] *= k * end; mu[1][i] *= k * end;
    L[i] = fx[0][i] + mu[0][i]; R[i] = fx[1][i] + mu[1][i];
  }
  const out = list.every((c) => c.mute) ? { name, L, R, seconds: round(n / SR, 3), peak: -180, level: -120, squash: 0, gain: 0 } : finish(name, { L, R }, { level, meter: 'whole', trim: false }); // everything silenced on purpose is not a mistake
  return { kind: 'scene', ...out, length, settings: { duck, level }, cues: list, stems: { sound: { L: fx[0], R: fx[1] }, music: { L: mu[0], R: mu[1] } } }; // stems are before the final `gain`
}

/** scene({ video, length }, cues): what a project file exports. Leave length out and it is the video's length, or the last effect's end. */
export function scene(options, cues) {
  checkOptions('scene()', options, ['video', 'length', 'duck', 'level', 'name']);
  const { video = null, name = 'scene', duck, level } = options, list = cues || [];
  const length = options.length ?? globalThis.__foleyVideoSeconds ?? Math.max(1, ...list.filter((c) => c?.[1]?.L).map(([t, c]) => t + c.seconds));
  return { ...mix(length, list, { duck, level, name }), video };
}

/** kit({ jump: { takes: 4, make: seed => sound(...) }, theme: music(...) }): named sounds for a game. */
export function kit(sounds) {
  const out = {};
  for (const [name, v] of Object.entries(sounds || {})) {
    if (v?.L) out[name] = { takes: 1, make: () => v };
    else if (typeof v === 'function') out[name] = { takes: 1, make: v };
    else if (typeof v?.make === 'function') { checkOptions(`kit sound "${name}"`, v, ['takes', 'make']); out[name] = { takes: Math.max(1, v.takes || 1), make: v.make }; }
    else throw new Error(`kit sound "${name}" should be a clip, a function, or { takes: 4, make: seed => sound(...) }`);
  }
  if (!Object.keys(out).length) throw new Error('kit() needs at least one sound: kit({ jump: { takes: 4, make: seed => sound(...) } })');
  return { kind: 'kit', sounds: out };
}

/** 16-bit stereo WAV as bytes. */
export function wav({ L, R }) {
  const n = L.length, bytes = new Uint8Array(44 + n * 4), v = new DataView(bytes.buffer), word = (s, i) => { for (let k = 0; k < 4; k++) bytes[i + k] = s.charCodeAt(k); };
  word('RIFF', 0); v.setUint32(4, 36 + n * 4, true); word('WAVE', 8); word('fmt ', 12); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); word('data', 36); v.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { v.setInt16(44 + i * 4, Math.round(clamp(L[i], -1, 1) * 32767), true); v.setInt16(46 + i * 4, Math.round(clamp(R[i], -1, 1) * 32767), true); }
  return bytes;
}
