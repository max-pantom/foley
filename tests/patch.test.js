// Patches: tuning, aliasing, stereo, filters, modulation in its own units, routing, errors, and the library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePatch, mergeSpec } from '../src/patch.js';
import { PATCHES, patchInfo } from '../src/patches.js';
import { Sound, bounce, rng, hash, SR } from '../src/dsp.js';
import { fft, pitch, loudest } from '../src/measure.js';

const hz = (m) => 440 * 2 ** ((m - 69) / 12);
function render(spec, { note = 69, secs = 1, vel = 1, seed = 'x', ...n } = {}) {
  const s = new Sound(rng(hash(seed)));
  makePatch(spec)(s, { note, hz: hz(note), secs, vel, ...n });
  return { ...bounce(s.layers), layer: s.layers[0] };
}
// power spectrum of [from, from + size) with a Blackman-Harris window
function spectrum(y, from = 0.1, size = 32768) {
  const re = new Float64Array(size), im = new Float64Array(size), i0 = Math.round(from * SR);
  for (let i = 0; i < size; i++) {
    const a = (2 * Math.PI * i) / size;
    re[i] = (y[i0 + i] || 0) * (0.35875 - 0.48829 * Math.cos(a) + 0.14128 * Math.cos(2 * a) - 0.01168 * Math.cos(3 * a));
  }
  fft(re, im);
  return Float64Array.from({ length: size / 2 }, (_, k) => re[k] ** 2 + im[k] ** 2);
}
const bin = SR / 32768;
const energy = (p, lo, hi) => { let e = 0; for (let k = Math.max(1, Math.ceil(lo / bin)); k <= hi / bin && k < p.length; k++) e += p[k]; return e; };
const db = (x) => 10 * Math.log10(x + 1e-20);
const band = (y, lo, hi, from, size) => db(energy(spectrum(y, from, size), lo, hi));
const rms = ({ L }, a, b) => { let s = 0; const i0 = Math.round(a * SR), i1 = Math.round(b * SR); for (let i = i0; i < i1; i++) s += L[i] ** 2; return Math.sqrt(s / (i1 - i0)); };
const centroid = (y, from = 0.1, size = 4096) => { const p = spectrum(y, from, size), w = SR / size; let a = 0, b = 0; for (let k = 1; k < p.length; k++) { a += p[k] * k * w; b += p[k]; } return a / (b + 1e-20); };
// the loudest thing that is not a harmonic of f, against the loudest thing that is
function spur(y, f) {
  const p = spectrum(y, 0.1); let good = 0, bad = 0;
  for (let k = Math.ceil(40 / bin); k < 20000 / bin; k++) {
    const h = Math.round((k * bin) / f), near = h >= 1 && Math.abs(k * bin - h * f) < 7 * bin;
    if (near) good = Math.max(good, p[k]); else bad = Math.max(bad, p[k]);
  }
  return db(bad / good);
}
const cents = (a, b) => 1200 * Math.log2(a / b);
const sine = { wave: 'sine', phase: 0 };
const flat = { amp: [0.002, 0, 1, 0.01] };

const VOICES = {
  sine: [sine], triangle: [{ wave: 'triangle', phase: 0 }], saw: [{ wave: 'saw', phase: 0 }], square: [{ wave: 'square', phase: 0 }], pulse: [{ wave: 'pulse', width: 0.2, phase: 0 }],
  harmonics: [{ wave: [1, 0.5, 0.33, 0.2], phase: 0 }], morph: [{ wave: [1, 0.5], to: [1, 0, 0.8, 0, 0.5], morph: 0.5, phase: 0 }],
  fm: [{ wave: 'sine', fm: { from: 1, amount: 3 }, phase: 0 }, { wave: 'sine', ratio: 2, level: 0 }],
  fmDeep: [{ wave: 'sine', fm: { from: 1, amount: 12 }, phase: 0 }, { wave: 'sine', ratio: 1, level: 0 }],
  fmSaw: [{ wave: 'saw', fm: { from: 1, amount: 2 }, phase: 0 }, { wave: 'sine', ratio: 1, level: 0 }],
  feedback: [{ wave: 'sine', fm: { amount: 1.5 }, phase: 0 }],
  feedbackHard: [{ wave: 'sine', fm: { amount: 8 }, phase: 0 }],
  sync: [{ wave: 'sine', level: 0, phase: 0 }, { wave: 'saw', sync: 0, tune: 7, phase: 0 }],
  syncSquare: [{ wave: 'sine', level: 0, phase: 0 }, { wave: 'square', sync: 0, tune: 17, phase: 0 }],
};

test('every oscillator kind is in tune within 3 cents, low and high', () => {
  for (const [name, osc] of Object.entries(VOICES)) for (const note of [45, 69, 93]) {
    const c = render({ osc, env: flat }, { note }), found = pitch(c, hz(note), { from: 0.1, secs: 0.7 });
    assert.ok(Math.abs(cents(found, hz(note))) < 3, `${name} ${note}: ${found} for ${hz(note)}`);
  }
});

test('aliasing is below -50 dB at A5 for every oscillator kind', () => {
  for (const [name, osc] of Object.entries(VOICES)) {
    const worst = spur(render({ osc, env: flat }, { note: 81 }).L, 880);
    assert.ok(worst < -50, `${name}: ${worst.toFixed(1)} dB`);
  }
  const driven = spur(render({ osc: [{ wave: 'sine', phase: 0 }], drive: 0.6, env: flat }, { note: 81 }).L, 880);
  assert.ok(driven < -50, `drive: ${driven}`);
  const ladder = spur(render({ osc: VOICES.saw, filter: { type: 'ladder', cutoff: 4000, res: 0.5, drive: 0.7 }, env: flat }, { note: 81 }).L, 880);
  assert.ok(ladder < -45, `ladder: ${ladder}`);
});

test('unison up to 16 stays in tune and grows wide, with the lows in the middle', () => {
  for (const unison of [2, 7, 16]) {
    const spec = { osc: [{ wave: 'saw', unison, detune: 8, spread: 1 }], env: flat };
    const c = render(spec, { note: 69, secs: 1.5 }), p = spectrum(c.L);
    let a = 0, b = 0; for (let k = Math.floor(425 / bin); k < 455 / bin; k++) { a += p[k] * k * bin; b += p[k]; }
    assert.ok(Math.abs(cents(a / b, 440)) < 3, `${unison}: centre ${a / b}`);
    const M = c.L.map((x, i) => x + c.R[i]), S = c.L.map((x, i) => x - c.R[i]);
    assert.ok(band(S, 1000, 8000) - band(M, 1000, 8000) > -9, `${unison}: narrow`);
  }
  const low = render({ osc: [{ wave: 'saw', unison: 7, detune: 30, spread: 1 }], env: flat }, { note: 31, secs: 1.5 });
  const M = low.L.map((x, i) => x + low.R[i]), S = low.L.map((x, i) => x - low.R[i]);
  assert.ok(band(S, 30, 120) - band(M, 30, 120) < -18, `lows wide: ${band(S, 30, 120) - band(M, 30, 120)}`);
  assert.ok(band(S, 600, 4000) - band(M, 600, 4000) > -10, 'highs not wide');
  const mono = render({ osc: [{ wave: 'saw', unison: 7, spread: 0 }] });
  assert.equal(mono.layer.y2, undefined);
  assert.throws(() => makePatch({ osc: [{ unison: 17 }] }), /unison.*16.*17/);
});

test('ladder: cutoff, resonance and stability at the extremes', () => {
  const noise = (filter) => render({ osc: [], noise: { level: 0.4 }, filter: { type: 'ladder', ...filter }, env: flat }, { secs: 1 }).L;
  const dark = noise({ cutoff: 500, res: 0 }), open = noise({ cutoff: 8000, res: 0 });
  assert.ok(band(open, 4000, 6000) - band(dark, 4000, 6000) > 40, 'cutoff');
  const roll = band(dark, 1900, 2100) - band(dark, 3900, 4100);
  assert.ok(roll > 18 && roll < 30, `four poles: ${roll} dB per octave`);
  const peak = (res) => { const y = noise({ cutoff: 1000, res }); return band(y, 900, 1100) - band(y, 200, 400); };
  assert.ok(peak(0.8) - peak(0) > 12, `resonance ${peak(0.8) - peak(0)}`);
  for (const [cutoff, res, drive] of [[20, 1, 1], [20000, 1, 1], [20000, 0, 0], [20, 0, 0]]) {
    const c = render({ osc: [{ wave: 'square', unison: 5 }], noise: { level: 4 }, filter: { type: 'ladder', cutoff, res, drive }, lfo: { j: { wave: 'square', rate: 40 } }, mod: [{ from: 'j', to: 'filter.cutoff', amount: 9 }] }, { note: 40 });
    assert.ok(c.L.every((x) => Number.isFinite(x) && Math.abs(x) < 8), `${cutoff} ${res} ${drive}`);
  }
});

test('the other filters do what their names say', () => {
  const noise = (filter) => render({ osc: [], noise: { level: 0.5 }, filter, env: flat }).L;
  const ratio = (y) => band(y, 100, 400) - band(y, 4000, 8000);
  assert.ok(ratio(noise({ type: 'low', cutoff: 800 })) > 15);
  assert.ok(ratio(noise({ type: 'high', cutoff: 3000 })) < -25);
  const bp = noise({ type: 'band', cutoff: 1000, res: 0.6 });
  assert.ok(band(bp, 900, 1100) - band(bp, 100, 300) > 10 && band(bp, 900, 1100) - band(bp, 5000, 5200) > 10);
  const nt = noise({ type: 'notch', cutoff: 1000, res: 0 });
  assert.ok(band(nt, 3000, 3100) - band(nt, 985, 1015) > 15);
  const cb = noise({ type: 'comb', cutoff: 500, res: 0.9 });
  assert.ok(band(cb, 985, 1015) - band(cb, 735, 765) > 10, 'comb teeth');
  const vowel = (morph) => { const y = noise({ type: 'formant', vowel: 'ah', to: 'ee', morph }); return band(y, 2100, 2500) - band(y, 650, 800); };
  assert.ok(vowel(1) - vowel(0) > 15, `formant ${vowel(0)} ${vowel(1)}`);
});

test('envelopes: attack, decay, sustain, release and delay are seconds and levels', () => {
  const c = render({ osc: [sine], env: { amp: [0.1, 0.2, 0.5, 0.2] } }, { secs: 0.8 });
  const full = rms(c, 0.095, 0.105);
  assert.ok(Math.abs(rms(c, 0.045, 0.055) / full - 0.5) < 0.08, 'halfway up the attack');
  assert.ok(Math.abs(rms(c, 0.5, 0.7) / full - 0.5) < 0.03, 'sustain');
  assert.ok(rms(c, 0.99, 1) / rms(c, 0.7, 0.8) < 0.003, 'released');
  assert.ok(c.L.length / SR > 0.99 && c.L.length / SR < 1.05, 'as long as note plus release');
  const late = render({ osc: [sine], env: { amp: [0.001, 0.1, 1, 0.01, 0.3] } }, { secs: 0.6 });
  assert.ok(rms(late, 0.05, 0.28) < 1e-4 && rms(late, 0.35, 0.55) > 0.1, 'delay');
  const short = render({ osc: [sine], env: { amp: [0.4, 0.1, 1, 0.05] } }, { secs: 0.2 });
  assert.ok(rms(short, 0.23, 0.25) < 0.01 && rms(short, 0.19, 0.2) > 0.1, 'let go during the attack');
});

test('lfos: rate in Hz, or turns per bar with sync, and phase', () => {
  const trem = (lfo, n) => {
    const c = render({ osc: [sine], env: flat, lfo: { t: lfo }, mod: [{ from: 't', to: 'amp', amount: 0.9 }] }, { note: 81, secs: 2, ...n });
    const env = []; for (let t = 0; t < 1.9; t += 0.01) env.push(rms(c, t, t + 0.01));
    const mean = env.reduce((a, b) => a + b) / env.length;
    let n2 = 0; for (let i = 1; i < env.length; i++) if (env[i - 1] < mean && env[i] >= mean) n2++;
    return { turns: n2, env };
  };
  assert.ok(Math.abs(trem({ rate: 5 }).turns - 10) <= 1, '5 Hz');
  assert.ok(Math.abs(trem({ rate: 6, sync: true }, { barSecs: 1.5, bar: 0 }).turns - 7.6) <= 1, '6 a bar of 1.5 s');
  assert.ok(Math.abs(trem({ rate: 6, sync: true }, { barSecs: 3, bar: 0 }).turns - 3.8) <= 1, '6 a bar of 3 s');
  const a = trem({ rate: 1, sync: true, wave: 'square' }, { bar: 0, barSecs: 2 }).env, b = trem({ rate: 1, sync: true, wave: 'square' }, { bar: 0.5, barSecs: 2 }).env;
  assert.ok(a[20] > b[20] * 3, 'sync follows the bar position');
  const p = trem({ rate: 1, wave: 'square', phase: 0.5 }).env;
  assert.ok(p[20] * 3 < p[70], 'phase');
  for (const wave of ['triangle', 'saw', 'down', 'random', 'smooth']) assert.ok(trem({ wave, rate: 7 }).env.every(Number.isFinite), wave);
});

test('every mod destination does what its units say', () => {
  const same = (a, b, what, opts) => { const x = render(a, opts), y = render(b, opts); assert.equal(x.L.length, y.L.length, what); let d = 0; for (let i = 0; i < x.L.length; i++) d = Math.max(d, Math.abs(x.L[i] - y.L[i]), Math.abs(x.R[i] - y.R[i])); assert.ok(d < 2e-5, `${what}: ${d}`); };
  const base = { osc: [{ wave: 'pulse', width: 0.3, unison: 3, detune: 10, phase: 0 }, { wave: 'sine', ratio: 2, fm: { from: 0, amount: 1 }, level: 0.5 }], noise: { level: 0.1 }, filter: { type: 'ladder', cutoff: 700, res: 0.3, drive: 0.2 }, drive: 0.1 };
  const by = (to, amount) => ({ ...base, mod: [{ from: 'velocity', to, amount }] });
  const set = (path, value) => { const out = structuredClone(base); const parts = path.split('.'), key = parts.pop(); let at = out; for (const p of parts) at = at[p]; at[key] = value; return out; };
  same(by('filter.cutoff', 1), set('filter.cutoff', 1400), 'cutoff is octaves');
  same(by('filter.res', 0.4), set('filter.res', 0.7), 'res');
  same(by('filter.drive', 0.4), set('filter.drive', 0.6), 'filter drive');
  same(by('tune', 12), { ...base, osc: base.osc.map((o) => ({ ...o, tune: 12 })) }, 'tune is semitones');
  same(by('osc.0.tune', 7), set('osc.0.tune', 7), 'osc tune');
  same(by('osc.0.level', -0.5), set('osc.0.level', 0.5), 'level');
  same(by('osc.0.pan', 0.5), set('osc.0.pan', 0.5), 'pan');
  same(by('osc.0.width', 0.2), set('osc.0.width', 0.5), 'width');
  same(by('osc.0.detune', 15), set('osc.0.detune', 25), 'detune is cents');
  same(by('osc.1.fm', 2), set('osc.1.fm.amount', 3), 'fm');
  same(by('noise.level', 0.3), set('noise.level', 0.4), 'noise');
  same(by('drive', 0.5), set('drive', 0.6), 'drive');
  same(by('amp', 1), { ...base, gain: 2 }, 'amp adds to 1');
  same(by('pan', -0.4), { ...base, pan: -0.4 }, 'whole pan');
  const morph = { osc: [{ wave: [1], to: [0, 0, 1], morph: 0, phase: 0 }] };
  same({ ...morph, mod: [{ from: 'velocity', to: 'osc.0.morph', amount: 1 }] }, { osc: [{ wave: [1], to: [0, 0, 1], morph: 1, phase: 0 }] }, 'morph');
  assert.ok(Math.abs(cents(pitch(render({ osc: [{ wave: [1], to: [0, 0, 1], morph: 1 }] }), 1320), 1320)) < 3, 'morphed to the third harmonic');
  // sources: key in octaves from C4, random per note, time in seconds, `via` multiplies
  same({ ...base, mod: [{ from: 'key', to: 'filter.cutoff', amount: 1 }] }, set('filter.cutoff', 1400), 'key', { note: 72 });
  same({ ...base, filter: { ...base.filter, key: 1 } }, set('filter.cutoff', 1400), 'filter.key tracks the note', { note: 72 });
  same({ ...base, macros: { a: 2, b: 0.5 }, mod: [{ from: 'a', via: 'b', to: 'filter.cutoff', amount: 1 }] }, { ...set('filter.cutoff', 1400), macros: { a: 2, b: 0.5 } }, 'via');
  const rise = render({ osc: [sine], env: flat, mod: [{ from: 'time', to: 'tune', amount: 12 }] }, { note: 57, secs: 1.2 });
  assert.ok(Math.abs(cents(pitch(rise, hz(69), { from: 0.95, secs: 0.1 }), 440)) < 60, 'time');
  const r = (seed) => render({ osc: [sine], env: flat, mod: [{ from: 'random', to: 'tune', amount: 6 }] }, { seed });
  assert.notEqual(r('a').L[5000], r('b').L[5000]);
  // lfo rate and depth
  const wob = (amount) => render({ osc: [{ wave: 'saw', phase: 0 }], filter: { cutoff: 500 }, lfo: { w: { rate: 3 } }, mod: [{ from: 'w', to: 'filter.cutoff', amount: 2 }, { from: 'velocity', to: 'lfo.w.depth', amount }] });
  const still = render({ osc: [{ wave: 'saw', phase: 0 }], filter: { cutoff: 500 } });
  assert.deepEqual(wob(-1).L, still.L);
  const faster = { osc: [{ wave: 'saw', phase: 0 }], filter: { cutoff: 500 }, lfo: { w: { rate: 3 } }, mod: [{ from: 'w', to: 'filter.cutoff', amount: 2 }, { from: 'velocity', to: 'lfo.w.rate', amount: 3 }] };
  same(faster, { ...faster, lfo: { w: { rate: 6 } }, mod: faster.mod.slice(0, 1) }, 'lfo rate');
});

test('macros and knob move a held note; paths take absolute values', () => {
  const spec = { osc: [{ wave: 'saw', phase: 0 }], filter: { type: 'ladder', cutoff: 300 }, macros: { bite: 0 }, mod: [{ from: 'bite', to: 'filter.cutoff', amount: 4 }], env: flat };
  const still = render(spec, { note: 45, secs: 2 });
  for (const knob of [(name, t) => (name === 'bite' ? Math.min(1, t) : undefined), (name, t) => (name === 'filter.cutoff' ? (t < 1 ? 300 : 4800) : undefined)]) {
    const c = render(spec, { note: 45, secs: 2, knob });
    assert.ok(centroid(c.L, 1.5) > 2 * centroid(c.L, 0.02), 'opens while held');
    assert.ok(centroid(c.L, 1.5) > 2 * centroid(still.L, 1.5), 'brighter than without');
  }
  assert.deepEqual(render(spec, { knob: () => undefined }).L, render(spec).L);
  const f = makePatch(spec);
  assert.ok(f.knobs.includes('bite') && f.knobs.includes('filter.cutoff') && f.long);
});

test('glide slides into the note; mono is flagged for the player', () => {
  const spec = { osc: [sine], env: flat, glide: 0.3, mono: true };
  // n.slide is this note minus the one before, as the player passes it: +12 comes up from an octave below
  const c = render(spec, { note: 69, secs: 1, slide: 12 });
  const early = (y) => { let n = 0; for (let i = 1; i < 0.06 * SR; i++) if (y[i - 1] < 0 && y[i] >= 0) n++; return n / 0.06; };
  assert.ok(early(c.L) > 190 && early(c.L) < 270, `starts near 220: ${early(c.L)}`);
  assert.ok(early(render(spec, { note: 69, secs: 1, slide: -12 }).L) > 700, 'and down from above');
  assert.ok(Math.abs(cents(pitch(c, 440, { from: 0.45, secs: 0.4 }), 440)) < 3, 'arrives');
  const f = makePatch(spec);
  assert.equal(f.mono, true); assert.equal(f.glide, 0.3); assert.equal(f.level, -20);
  assert.equal(makePatch({ osc: [sine] }).mono, false);
});

test('series and parallel routing, and oscillators that skip the filters', () => {
  const two = (route) => render({ osc: [], noise: { level: 0.5 }, filter: { type: 'low', cutoff: 300 }, filter2: { type: 'high', cutoff: 5000 }, route, env: flat }).L;
  const s = two('series'), p = two('parallel');
  for (const [lo, hi] of [[50, 200], [8000, 12000]]) assert.ok(band(p, lo, hi) - band(s, lo, hi) > 15, `${lo}`);
  const through = (direct) => render({ osc: [{ wave: 'sine', phase: 0, direct }], filter: { type: 'high', cutoff: 8000 }, env: flat }).L;
  assert.ok(band(through(true), 400, 480) - band(through(false), 400, 480) > 40);
});

test('every bad option is named, with what may be used', () => {
  const cases = [
    [null, /object/], [{ osc: [] }, /osc/], [{ osc: [{}], nope: 1 }, /nope.*osc/], [{ osc: Array(7).fill({}) }, /1 to 6/],
    [{ osc: [{ wave: 'sow' }] }, /sine, triangle, saw.*"sow"/], [{ osc: [{ wave: [] }] }, /harmonic/], [{ osc: [{ to: [1] }] }, /to/], [{ osc: [{ morph: 1 }] }, /morph/], [{ osc: [{ width: 0.2 }] }, /pulse/],
    [{ osc: [{ tune: 200 }] }, /tune.*-96 to 96.*200/], [{ osc: [{ level: -1 }] }, /level.*-1/], [{ osc: [{ unison: 2.5 }] }, /whole/], [{ osc: [{ phase: 'no' }] }, /phase/],
    [{ osc: [{ fm: { from: 3 } }] }, /fm\.from.*3/], [{ osc: [{ fm: { from: 1 } }, { fm: { from: 0 } }] }, /loops/], [{ osc: [{ sync: 0 }] }, /sync/], [{ osc: [{ detun: 3 }] }, /detun.*detune/],
    [{ noise: { color: 'blue' } }, /white, pink, brown.*blue/], [{ osc: [{}], filter: { type: 'laddr' } }, /ladder.*laddr/], [{ osc: [{}], filter: { res: 7 } }, /res.*7/],
    [{ osc: [{}], filter: { vowel: 'ah' } }, /formant/], [{ osc: [{}], filter: { type: 'formant', vowel: 'uh' } }, /ah, eh, ee.*uh/], [{ osc: [{}], route: 'parallel' }, /filter2/], [{ osc: [{}], route: 'x' }, /series, parallel/],
    [{ osc: [{}], env: { amp: [1, 2, 3] } }, /attack, decay/], [{ osc: [{}], env: { amp: [0, 0, 2, 0] } }, /sustain.*2/], [{ osc: [{}], lfo: { a: { wave: 'saww' } } }, /smooth.*saww/], [{ osc: [{}], lfo: { a: { rat: 1 } } }, /rat.*rate/],
    [{ osc: [{}], macros: { velocity: 1 } }, /velocity/], [{ osc: [{}], env: { x: [0, 0, 1, 0] }, lfo: { x: {} } }, /"x"/],
    [{ osc: [{}], mod: {} }, /list/], [{ osc: [{}], mod: [{ from: 'wub', to: 'tune' }] }, /mod\[0\]\.from.*velocity.*"wub"/],
    [{ osc: [{}], mod: [{ from: 'velocity', to: 'filter.cutoff' }] }, /mod\[0\]\.to.*osc\.0\.tune.*"filter\.cutoff"/],
    [{ osc: [{}], mod: [{ from: 'velocity', to: 'osc.1.tune' }] }, /osc\.1\.tune/], [{ osc: [{}], mod: [{ from: 'velocity', to: 'osc.0.width' }] }, /width/],
    [{ osc: [{}], mod: [{ from: 'velocity', to: 'tune', amount: 'lots' }] }, /amount.*lots/], [{ osc: [{}], lfo: { a: {}, b: {} }, mod: [{ from: 'a', to: 'lfo.b.rate' }, { from: 'b', to: 'lfo.a.rate' }] }, /loops/],
    [{ from: 'reeze' }, /reese.*reeze/], [{ osc: [{}], glide: -1 }, /glide/], [{ osc: [{}], mono: 'yes' }, /mono.*yes/], [{ osc: [{}], level: 3 }, /level/], [{ osc: [{}], drive: 2 }, /drive/],
  ];
  for (const [spec, want] of cases) assert.throws(() => makePatch(spec), want, JSON.stringify(spec));
});

test('from: a patch is extended by a deep merge', () => {
  const f = makePatch({ from: 'reese', filter: { res: 0.9 }, osc: { 2: { level: 0.2 } } });
  assert.equal(f.patch.filter.res, 0.9); assert.equal(f.patch.filter.cutoff, PATCHES.reese.filter.cutoff);
  assert.equal(f.patch.osc[2].level, 0.2); assert.equal(f.patch.osc[2].wave, 'sine'); assert.equal(f.patch.from, undefined);
  assert.notEqual(PATCHES.reese.osc[2].level, 0.2, 'the original is untouched');
  assert.equal(makePatch({ from: 'talk', filter: { type: 'low' } }).patch.filter.vowel, undefined);
  assert.deepEqual(mergeSpec({ a: { b: 1, c: [1, 2] } }, { a: { c: [3] } }), { a: { b: 1, c: [3] } });
});

test('the same seed gives the same note', () => {
  for (const name of Object.keys(PATCHES)) {
    const a = render(PATCHES[name], { note: 57, secs: 0.3 }), b = render(PATCHES[name], { note: 57, secs: 0.3 });
    assert.deepEqual(a.L, b.L, name); assert.deepEqual(a.R, b.R, name);
  }
});

const names = Object.keys(PATCHES), GROUPS = ['bass', 'lead', 'pad', 'pluck', 'keys', 'choir', 'drums', 'texture'];

test('the library: 24 or more, every group, one honest line each', () => {
  assert.ok(names.length >= 24, `${names.length}`);
  for (const g of GROUPS) assert.ok(names.some((n) => patchInfo(n).group === g), g);
  const lines = names.map((n) => patchInfo(n).about);
  assert.equal(new Set(lines).size, names.length);
  for (const [i, line] of lines.entries()) assert.match(line, /^[A-Z][^\n]{15,120}\.$/, names[i]);
  for (const n of names) assert.ok(GROUPS.includes(patchInfo(n).group) && patchInfo(n).spec === PATCHES[n]);
  assert.throws(() => patchInfo('nothing'), /reese/);
});

test('every patch renders cleanly at three pitches and two forces', () => {
  for (const name of names) for (const note of [36, 60, 84]) for (const vel of [0.3, 1]) {
    const c = render(PATCHES[name], { note, secs: 0.7, vel, bar: 0, barSecs: 2 });
    let peak = 0, sum = 0;
    for (const y of [c.L, c.R]) for (const x of y) { assert.ok(Number.isFinite(x), name); peak = Math.max(peak, Math.abs(x)); }
    for (const x of c.L) sum += x;
    const what = `${name} ${note} ${vel}`;
    assert.ok(peak > 0.003 && peak < 4, `${what}: peak ${peak}`);
    assert.ok(loudest(c) > -50, `${what}: ${loudest(c)} LUFS`);
    assert.ok(Math.abs(sum / c.L.length) < 0.01 * peak, `${what}: offset`);
    assert.ok(Math.abs(c.L[0]) < 0.05 * peak && Math.abs(c.L[c.L.length - 2]) < 0.02 * peak, `${what}: clicks`);
  }
});

test('no patch is a near copy of another', () => {
  const features = (name) => {
    const c = render(PATCHES[name], { note: 48, secs: 1.5, vel: 0.9, bar: 0, barSecs: 2 });
    const mono = c.L.map((x, i) => (x + c.R[i]) / 2), side = c.L.map((x, i) => (x - c.R[i]) / 2);
    const parts = [0.01, 0.4, 0.9].map((t) => { const p = spectrum(mono, t, 16384), all = []; for (let f = 40; f < 14000; f *= 1.6) { let e = 0; for (let k = Math.ceil((f * 16384) / SR); k < (f * 1.6 * 16384) / SR; k++) e += p[k]; all.push(e); } const top = Math.max(...all); return all.map((e) => Math.max(-40, db(e / top))); }).flat();
    const level = []; for (let i = 0; i < 12; i++) level.push(rms({ L: mono }, i * 0.125, (i + 1) * 0.125));
    const top = Math.max(...level);
    const width = db((side.reduce((a, x) => a + x * x, 0) + 1e-9) / mono.reduce((a, x) => a + x * x, 0));
    return [...parts, ...level.map((x) => Math.max(-40, 20 * Math.log10(x / top + 1e-6))), Math.max(-40, width)];
  };
  const all = names.map(features);
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    const d = Math.sqrt(all[i].reduce((a, x, k) => a + (x - all[j][k]) ** 2, 0) / all[i].length);
    assert.ok(d > 4, `${names[i]} and ${names[j]} are too alike (${d.toFixed(1)} dB)`);
  }
});

test('a 2 s note with three oscillators of 7-voice unison renders under 120 ms warm', () => {
  const f = makePatch({ osc: [0, -12, 7].map((tune) => ({ wave: 'saw', tune, unison: 7 })), filter: { type: 'ladder', cutoff: 2000, res: 0.4 }, lfo: { a: { rate: 2 } }, mod: [{ from: 'a', to: 'filter.cutoff', amount: 1 }] });
  const once = () => { const s = new Sound(rng(1)), t = performance.now(); f(s, { note: 48, secs: 2, vel: 0.8 }); return performance.now() - t; };
  once(); once();
  const best = Math.min(once(), once(), once());
  assert.ok(best < 120, `${best.toFixed(0)} ms`);
});
