// Synths: tuning, force, clean audio, no aliasing, same take twice, loudness table, speed, two different drum kits.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHS, SYNTH_LEVEL, synthInfo, makeSynth } from '../src/synths.js';
import { INSTRUMENTS, LEVEL } from '../src/instruments.js';
import { Sound, bounce, feelOf, rng, hash, SR } from '../src/dsp.js';
import { brightness, pitch, spectra, loudest } from '../src/measure.js';

const hz = (m) => 440 * 2 ** ((m - 69) / 12);
const names = Object.keys(SYNTHS), group = (n) => synthInfo[n].group;
const tonal = names.filter((n) => n !== 'noise' && !['drums', 'fx'].includes(group(n)));
const KEPT = new Map(); // each voice is rendered once
function render(name, { note = 60, secs = 0.8, vel = 0.8, take = 0, vib, slide, feel } = {}) {
  const key = JSON.stringify([name, note, secs, vel, take, vib, slide, feel]);
  if (!KEPT.has(key)) {
    const s = new Sound(rng(hash(name + take)), feel);
    SYNTHS[name](s, { hz: hz(note), note, secs, vel, vib, slide });
    KEPT.set(key, { ...bounce(s.layers), layers: s.layers });
  }
  return KEPT.get(key);
}
const peakOf = ({ L, R }, from = 0) => { let p = 0; for (const y of [L, R]) for (let i = from; i < y.length; i++) p = Math.max(p, Math.abs(y[i])); return p; };

test('the list: at least 32 generic names, every one described, grouped and levelled like the other instruments', () => {
  assert.ok(names.length >= 32, `${names.length} synths`);
  assert.deepEqual(Object.keys(synthInfo), names);
  assert.deepEqual(Object.keys(SYNTH_LEVEL), names);
  for (const n of names) {
    assert.ok(!(n in INSTRUMENTS), `${n} is already an instrument`);
    assert.ok(['keys', 'pad', 'lead', 'pluck', 'bass', 'drums', 'fx', 'waves', 'pads', 'leads', 'plucks', 'basses'].includes(group(n)), n);
    assert.match(synthInfo[n].about, /^[A-Z].{10,}\.$/);
    const [lo, hi] = [Math.min(...Object.values(LEVEL)) - 3, Math.max(...Object.values(LEVEL))];
    assert.ok(SYNTH_LEVEL[n] >= lo && SYNTH_LEVEL[n] <= hi, `${n} level ${SYNTH_LEVEL[n]}`);
  }
  for (const g of ['keys', 'pad', 'lead', 'pluck', 'bass', 'drums', 'fx']) assert.ok(names.some((n) => group(n) === g), g);
});

test('a full-force note can be brought to its level without clipping', () => {
  for (const n of names) {
    const c = render(n, { vel: 1 }), gain = 10 ** ((SYNTH_LEVEL[n] - loudest(c)) / 20), peak = peakOf(c) * gain;
    assert.ok(Number.isFinite(loudest(c)) && loudest(c) > -45, `${n} is nearly silent: ${loudest(c)}`);
    assert.ok(peak < 1.1, `${n} would peak at ${peak.toFixed(2)}`);
  }
});

test('finite, no steady offset, starts and ends on silence', () => {
  for (const n of names) for (const [note, secs, vel] of [[36, 0.05, 1], [60, 0.8, 0.8], [96, 0.5, 1]]) {
    const c = render(n, { note, secs, vel }), peak = peakOf(c);
    assert.ok(peak > 0.01, `${n} ${note} silent`);
    for (const y of [c.L, c.R]) {
      let sum = 0; for (const x of y) { assert.ok(Number.isFinite(x), n); sum += x; }
      assert.ok(Math.abs(sum / y.length) < 0.002 * peak, `${n} ${note}: offset ${sum / y.length}`);
      assert.ok(Math.abs(y[0]) < 0.02 * peak, `${n} ${note}: starts at ${y[0]}`);
    }
    assert.ok(peakOf(c, c.L.length - 96) < 0.003 * peak, `${n} ${note} ends at ${peakOf(c, c.L.length - 96) / peak}`);
    for (const l of c.layers) assert.ok(l.y.at(-2) === 0 || Math.abs(l.y.at(-2)) < 0.01 * peak, `${n}: a layer is cut off`);
  }
});

test('tuned within 5 cents from C2 to C6 (basses C1 to C4)', () => {
  const off = [];
  for (const n of tonal) {
    const bass = ['bass', 'basses'].includes(group(n));
    for (const note of bass ? [24, 36, 48, 60] : [36, 48, 60, 72, 84]) {
      const c = render(n, { note, secs: 1.5, vib: 0 }), cents = 1200 * Math.log2(pitch(c, hz(note), { secs: note < 36 ? 1 : 0.8 }) / hz(note));
      if (!(Math.abs(cents) <= 5)) off.push(`${n} note ${note}: ${cents.toFixed(1)} cents`);
    }
  }
  assert.deepEqual(off, []);
});

test('force changes the tone: a hard note is brighter, not only louder', () => {
  for (const n of names) {
    const [soft, hard] = [0.3, 0.95].map((vel) => render(n, { vel }));
    const ratio = Math.max(...[0.08, 0.8].map((q) => { const secs = Math.min(q, soft.L.length / SR, hard.L.length / SR); return brightness(hard, { secs }) / brightness(soft, { secs }); }));
    assert.ok(ratio >= 1.03, `${n}: hard is only ${ratio.toFixed(3)} times as bright`);
  }
});

// Anything that folds back from above the hearing limit lands away from the harmonics, mostly below the note.
test('no aliasing on high notes: almost nothing below a note of 2 kHz or between its harmonics', () => {
  const size = 16384;
  const share = (c, wrong) => {
    const read = spectra(size), p = read(c, Math.round(0.08 * SR) + size / 2); let bad = 0, all = 0;
    for (let k = 3; k < p.length; k++) { all += p[k]; if (wrong(k * read.hz)) bad += p[k]; }
    return 10 * Math.log10(bad / all + 1e-12);
  };
  const f0 = hz(96);
  for (const n of tonal) {
    // airpad is made of noise
    if (n === 'airpad') continue;
    const low = ['drawbar', 'monolead', 'darkpad', 'foldlead', 'wobblebass'].includes(n) ? 0.45 : 0.85; // these three carry a voice an octave down
    const db = share(render(n, { note: 96, secs: 0.8, vel: 1, vib: 0 }), (f) => f < f0 * low);
    assert.ok(db < -38, `${n}: ${db.toFixed(1)} dB below the note`);
  }
  // steady single-pitch waves: everything must sit on a harmonic
  for (const n of ['chipkeys', 'supersaw', 'squarelead', 'acid', 'fmbass', 'subbass']) {
    const db = share(render(n, { note: 96, secs: 0.8, vel: 1, vib: 0 }), (f) => Math.abs(f / f0 - Math.round(f / f0)) * f0 > Math.max(12, 0.025 * f));
    assert.ok(db < -38, `${n}: ${db.toFixed(1)} dB between the harmonics`);
  }
});

test('the same take is the same audio; another take differs', () => {
  for (const n of names) {
    const once = () => { const s = new Sound(rng(7)); SYNTHS[n](s, { hz: 220, note: 57, secs: 0.3, vel: 0.7 }); return bounce(s.layers); };
    const a = once(), b = once();
    assert.deepEqual(a.L, b.L, n); assert.deepEqual(a.R, b.R, n);
  }
  for (const n of names.filter((x) => group(x) === 'drums')) assert.notDeepEqual(render(n, { take: 1 }).L, render(n, { take: 2 }).L, n);
});

test('slides, vibrato, note length and the knobs of sound() reach the synths', () => {
  for (const n of tonal.filter((x) => SYNTHS[x].glides)) assert.notDeepEqual(render(n, { slide: -5, vib: 0 }).L, render(n, { slide: 0, vib: 0 }).L, `${n} glides`);
  for (const n of tonal.filter((x) => SYNTHS[x].sings)) assert.notDeepEqual(render(n, { secs: 1.5, vib: 1 }).L, render(n, { secs: 1.5, vib: 0 }).L, `${n} sings`);
  for (const n of names.filter((x) => SYNTHS[x].long)) assert.ok(render(n, { secs: 4 }).L.length >= 4 * SR, `${n} lasts as long as asked`);
  const up = render('subbass', { note: 48, secs: 1.2, vib: 0, feel: feelOf({ heavy: -1 }) }), cents = 1200 * Math.log2(pitch(up, hz(48) * 2 ** 0.55) / hz(48));
  assert.ok(Math.abs(cents - 660) < 8, `heavy -1 moved ${cents.toFixed(0)} cents`);
});

test('a 0.5 s note takes under 25 ms warm on average', () => {
  const notes = (n) => (['bass', 'basses'].includes(group(n)) ? [31, 36, 41, 43] : [55, 60, 64, 72]);
  const once = (n, note) => { const s = new Sound(rng(note)); SYNTHS[n](s, { hz: hz(note), note, secs: 0.5, vel: 0.8 }); bounce(s.layers); };
  const slow = [];
  for (const n of names) {
    for (const note of notes(n)) once(n, note); // warm
    let best = Infinity;
    for (let go = 0; go < 3 && best >= 25; go++) { const t = performance.now(); for (const note of notes(n)) once(n, note); best = Math.min(best, (performance.now() - t) / 4); }
    if (best >= 25) slow.push(`${n} ${best.toFixed(1)} ms`);
  }
  assert.deepEqual(slow, []);
});

test('the two drum kits really differ', () => {
  const parts = ['Kick', 'Snare', 'Clap', 'Hat', 'HatOpen', 'Rim', 'Cowbell', 'Tom'];
  const last = ({ L }) => { let p = 0; for (const x of L) p = Math.max(p, Math.abs(x)); let i = L.length - 1; while (i && Math.abs(L[i]) < p * 0.03) i--; return i / SR; };
  for (const part of parts) {
    const a = render(`boom${part}`), b = render(`punch${part}`);
    assert.ok(SYNTHS[`boom${part}`].drum && SYNTHS[`punch${part}`].drum);
    const length = last(a) / last(b), tone = brightness(b) / brightness(a);
    assert.ok(length > 1.25 || length < 0.8 || tone > 1.25 || tone < 0.8, `${part}: length ${length.toFixed(2)}, brightness ${tone.toFixed(2)}`);
  }
  assert.ok(last(render('boomKick')) > 2 * last(render('punchKick')), 'the booming kick rings far longer');
});

test('basic waves are distinct and pitched noise tracks the note', () => {
  const waves = ['sine', 'triangle', 'saw', 'square', 'pulse', 'noise'];
  for (const name of waves) assert.equal(group(name), 'waves');
  for (let i = 0; i < waves.length; i++) {
    for (const other of waves.slice(i + 1)) assert.notDeepEqual(render(waves[i]).L, render(other).L);
  }
  const low = brightness(render('noise', { note: 36 }));
  const high = brightness(render('noise', { note: 72 }));
  assert.ok(high > low * 2, `pitched noise brightness ${low} to ${high}`);
});

test('complex voices are registered with their groups, stereo voices and drum flags', () => {
  const groups = {
    foldlead: 'leads', formantvox: 'pads', neurobass: 'basses', pluckbell: 'plucks',
    grainpad: 'pads', chaosdrone: 'pads', chordstab: 'keys', wobblebass: 'basses',
    laserzap: 'fx', metalperc: 'drums',
  };
  for (const [name, expected] of Object.entries(groups)) {
    assert.equal(group(name), expected);
    assert.equal(Boolean(SYNTHS[name].drum), ['laserzap', 'metalperc'].includes(name));
  }
  for (const name of ['grainpad', 'chordstab']) {
    const { L, R } = render(name);
    assert.notDeepEqual(L, R, name);
  }
});

function renderInline(spec, note = 60) {
  const s = new Sound(rng(17));
  assert.equal(makeSynth(spec)(s, { hz: hz(note), note, secs: 0.35, vel: 0.85 }), undefined);
  return bounce(s.layers);
}

test('makeSynth renders all six waves and applies modulation and shaping deterministically', () => {
  const base = { wave: 'sine' };
  const dry = renderInline(base);
  for (const wave of ['triangle', 'saw', 'square', 'pulse', 'noise']) {
    assert.notDeepEqual(renderInline({ wave }).L, dry.L);
  }
  for (const options of [
    { unison: 5, detune: 36 }, { fm: 2, ratio: 2.7 }, { fold: 0.7 }, { formant: 'e' },
    { lfo: 'pitch', lfoRate: 3, lfoDepth: 0.6 }, { lfo: 'amp', lfoRate: 3, lfoDepth: 0.6 },
    { lfo: 'cutoff', lfoRate: 3, lfoDepth: 0.6 }, { sub: 0.7 }, { crush: 0.8 }, { noise: 0.7 },
    { filter: 'hp' }, { filter: 'bp' }, { env: [0, 0, 0.5, 0] },
  ]) {
    const a = renderInline({ ...base, ...options });
    assert.ok(a.L.every(Number.isFinite));
    assert.notDeepEqual(a.L, dry.L, JSON.stringify(options));
    assert.deepEqual(a, renderInline({ ...base, ...options }));
    assert.equal(a.L[0], 0);
    assert.equal(a.L.at(-1), 0);
  }
  assert.notDeepEqual(renderInline({ unison: 5, detune: 0 }).L, renderInline({ unison: 5, detune: 36 }).L);
});

test('makeSynth rejects invalid options with the option name', () => {
  for (const [spec, message] of [
    [null, /options object/], [[], /options object/], [{ mod: 1 }, /no option "mod"/],
    [{ wave: 'other' }, /wave/], [{ unison: 2.5 }, /unison.*integer/], [{ detune: -1 }, /detune/],
    [{ fm: Infinity }, /fm/], [{ ratio: 0 }, /ratio/], [{ fold: 2 }, /fold/], [{ cutoff: 12 }, /cutoff/],
    [{ res: 15 }, /res/], [{ env: [0, 0, 2, 0] }, /env/], [{ env: [0, , 1, 0] }, /env/],
    [{ lfo: 'pan' }, /lfo/], [{ lfoRate: 25 }, /lfoRate/], [{ lfoDepth: -1 }, /lfoDepth/],
    [{ formant: 'y' }, /formant/], [{ filter: '__proto__' }, /filter/],
  ]) assert.throws(() => makeSynth(spec), message);
});
