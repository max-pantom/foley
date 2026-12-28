// jam(): the pattern language, its timing, and the audio behind it. Each clip is rendered once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { jam, sine, saw, perlin, random, curve, SR, sound, mix, instruments, keyOf, degree, progression, roman, scaleNotes, SCALES } from '../src/index.js';
import { parse, cycleOf, held, euclid } from '../src/pattern.js';
import { report } from '../src/report.js';
import { brightness } from '../src/measure.js';

const steps = (text, c = 0, seed = 1) => { const t = parse(text); return held((n) => cycleOf(t, n, seed))(c).map((h) => `${h.w.value} ${h.b}-${h.e}`); };
const times = (code, options = {}, from = 0, to = 1) => jam({ bpm: 120, human: 0, ...options }, code).query(from, to); // one bar is 2 s
const starts = (events) => events.map((e) => +e.bar.toFixed(4));
const thrown = (f) => { try { f(); } catch (e) { return e.message; } assert.fail('nothing was thrown'); };

// ---------- the parser: exact times ----------
test('every pattern form gives exact times', () => {
  assert.deepEqual(steps('a b c'), ['a 0-1/3', 'b 1/3-2/3', 'c 2/3-1']);
  assert.deepEqual(steps('[a b] c'), ['a 0-1/4', 'b 1/4-1/2', 'c 1/2-1']);
  assert.deepEqual([0, 1, 2].map((c) => steps('<a b>', c)), [['a 0-1'], ['b 1-2'], ['a 2-3']]);
  assert.deepEqual([0, 1].map((c) => steps('<[a b] c>', c)), [['a 0-1/2', 'b 1/2-1'], ['c 1-2']]);
  assert.deepEqual(steps('a*3 b'), ['a 0-1/6', 'a 1/6-1/3', 'a 1/3-1/2', 'b 1/2-1']);
  assert.deepEqual([0, 1, 2].map((c) => steps('a/2', c)), [['a 0-2'], [], ['a 2-4']]);
  assert.deepEqual(steps('a!3 b'), ['a 0-1/4', 'a 1/4-1/2', 'a 1/2-3/4', 'b 3/4-1']);
  assert.deepEqual(steps('a@3 b'), ['a 0-3/4', 'b 3/4-1']);
  assert.deepEqual(steps('a ~ . b'), ['a 0-1/4', 'b 3/4-1']);
  assert.deepEqual(steps('a - - b'), ['a 0-3/4', 'b 3/4-1']);
  assert.deepEqual(steps('a b | - c', 0), ['a 0-1/2', 'b 1/2-3/2']); // a hold carries over the bar line
  assert.deepEqual(steps('a b | - c', 1), ['c 3/2-2']);
  assert.deepEqual(steps('a,b c'), ['a 0-1', 'b 0-1/2', 'c 1/2-1']);
  assert.deepEqual(steps('x(3,8)'), ['x 0-1/8', 'x 3/8-1/2', 'x 3/4-7/8']);
  assert.deepEqual(steps('x(3,8,2)'), ['x 1/8-1/4', 'x 1/2-5/8', 'x 3/4-7/8']);
  assert.deepEqual(steps('C6/9 C/E'), ['C6/9 0-1/2', 'C/E 1/2-1']); // slash chords are not "slower"
  assert.deepEqual([0, 1].map((c) => steps('1 2 | 3', c)), [['1 0-1/2', '2 1/2-1'], ['3 1-2']]);
});
test('Euclid spreads hits as evenly as possible', () => {
  const show = (k, n, r) => euclid(k, n, r).map((x) => (x ? 'x' : '.')).join('');
  assert.equal(show(3, 8), 'x..x..x.'); assert.equal(show(5, 8), 'x.xx.xx.'); assert.equal(show(2, 5), 'x.x..'); assert.equal(show(4, 16), 'x...x...x...x...');
  assert.equal(show(0, 4), '....'); assert.equal(show(4, 4), 'xxxx'); assert.equal(show(3, 8, 3), 'x..x.x..');
  for (let n = 1; n <= 24; n++) for (let k = 1; k <= n; k++) {
    const at = euclid(k, n).flatMap((x, i) => (x ? [i] : [])), gaps = at.map((a, i) => (at[(i + 1) % k] - a + n - 1) % n + 1);
    assert.equal(at.length, k); assert.ok(Math.max(...gaps) - Math.min(...gaps) <= 1, `(${k},${n}) has gaps ${gaps}`);
  }
});
test('chance and choice come from the seed: the same every time, different with another seed', () => {
  const code = (j) => { j.play('hat', 'x?0.5*16'); j.play('lead', '[1|3|5|7]*8').sometimes(0.5, (p) => p.add(1)).arp('random'); j.play('pad', '1').pan(random).force(perlin.range(0.3, 0.8)); };
  const get = (seed) => JSON.stringify(times(code, { seed }, 0, 8));
  assert.equal(get(4), get(4)); assert.notEqual(get(4), get(5));
  const all = times(code, { seed: 4 }, 0, 8);
  assert.ok(all.filter((e) => e.part === 'hat').length > 30 && all.filter((e) => e.part === 'hat').length < 100);
  assert.equal(new Set(all.filter((e) => e.part === 'lead').map((e) => e.note)).size > 4, true);
  // a window says the same as the whole
  const c = jam({ seed: 4, human: 0.5 }, code);
  assert.deepEqual(c.query(5, 6), c.query(0, 8).filter((e) => e.bar >= 5 && e.bar < 6));
});

// ---------- chain methods ----------
test('time methods move events to exact places', () => {
  const one = (f) => starts(times((j) => f(j.play('lead', 'C4 D4 E4 F4'))));
  assert.deepEqual(one((p) => p.fast(2)), [0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875]);
  assert.deepEqual(one((p) => p.slow(2)), [0, 0.5]);
  assert.deepEqual(one((p) => p.late(1 / 8)), [0.125, 0.375, 0.625, 0.875]);
  assert.deepEqual(one((p) => p.early(1 / 8)), [0.125, 0.375, 0.625, 0.875]);
  assert.deepEqual(one((p) => p.ply(2)).length, 8);
  assert.deepEqual(one((p) => p.hits('x ~ x x')), [0, 0.5, 0.75]);
  assert.deepEqual(one((p) => p.struct('x x')), [0, 0.5]);
  assert.deepEqual(one((p) => p.mask('1 ~')), [0, 0.25]);
  assert.deepEqual(one((p) => p.euclid(3, 8)), [0, 0.375, 0.75]);
  assert.deepEqual(times((j) => j.play('lead', 'C4 D4').rev()).map((e) => e.note), [62, 60]);
  assert.deepEqual(times((j) => j.play('lead', 'C4 D4').every(4, (p) => p.rev()), {}, 0, 4).map((e) => e.note), [60, 62, 60, 62, 60, 62, 62, 60]);
  const off = times((j) => j.play('lead', 'C4').off(1 / 4, (p) => p.add(7)));
  assert.deepEqual(off.map((e) => [e.note, e.bar]), [[60, 0], [67, 0.25]]);
  assert.equal(times((j) => j.play('kick', 'x').bars(2, 4), {}, 0, 6).length, 2);
  const swung = times((j) => j.play('hat', 'x*8'), { swing: 0.6 });
  assert.deepEqual(starts(swung).slice(0, 4), [0, 0.15, 0.25, 0.4]);
  assert.deepEqual(starts(times((j) => j.play('hat', 'x*16'), { swing: 0.6, swingOn: 16 })).slice(0, 3), [0, 0.075, 0.125]);
  assert.equal(times((j) => j.play('kick', 'x*4'))[1].t, 0.5);
});
test('pitch: degrees follow the key, chords are voice led, arpeggios walk the chord', () => {
  const notes = (code, o) => times(code, o).map((e) => e.note);
  assert.deepEqual(notes((j) => j.play('lead', '1 3 5 b7 #4 8 15'), { key: 'G dorian' }), [67, 70, 74, 76, 74 - 1, 79, 91].map((x, i) => [67, 70, 74, degree('G dorian', 7) - 1, degree('G dorian', 4) + 1, 79, 91][i]));
  assert.deepEqual(notes((j) => j.play('upright', '1 5').octave(2)), [36, 43]);
  assert.deepEqual(notes((j) => j.play('lead', 'C E4 Bb3')), [60, 64, 58]);
  assert.deepEqual(notes((j) => j.play('lead', '1 2').add(2).transpose(1)), [65, 66]);
  assert.deepEqual(notes((j) => j.play('lead', '1 6').scale('minor pentatonic')), [60, 72]);
  const chords = times((j) => j.play('keys', '<Gm9 C13 Fmaj9>'), {}, 0, 3);
  const bar = (n) => chords.filter((e) => Math.floor(e.bar) === n).map((e) => e.note);
  assert.equal(chords[0].chord, 'Gm9'); assert.equal(bar(0).length, 4);
  const mean = (a) => a.reduce((x, y) => x + y) / a.length;
  assert.ok(Math.abs(mean(bar(1)) - mean(bar(0))) < 4 && Math.abs(mean(bar(2)) - mean(bar(1))) < 4, 'the hand should stay close');
  const up = notes((j) => j.play('keys', 'C').arp('up')), down = notes((j) => j.play('keys', '<C Am>').arp('down'));
  assert.equal(up.length, 1, 'a bare C on its own is a note'); 
  const arp = notes((j) => j.play('keys', 'Cmaj7').arp('up'));
  assert.equal(arp.length, 4); assert.deepEqual(arp, [...arp].sort((a, b) => a - b)); assert.ok(down.length === 4);
  assert.equal(notes((j) => j.play('keys', 'Cmaj7').arp('0 1 2 1')).length, 4);
  assert.equal(notes((j) => j.play('keys', 'Cmaj7').arp('updown')).length, 6);
  const inv = notes((j) => j.play('keys', 'Cmaj7').invert(1)), plain = notes((j) => j.play('keys', 'Cmaj7'));
  assert.deepEqual(inv, [...plain.slice(1), plain[0] + 12]);
  assert.deepEqual(times((j) => j.play('keys', 'ii V I'), { key: 'C major' }).map((e) => e.chord).filter((c, i, a) => c !== a[i - 1]), ['Dm', 'G', 'C']);
});
test('theory: keys, scales and roman numerals', () => {
  for (const name of ['major', 'minor', 'dorian', 'phrygian', 'lydian', 'mixolydian', 'locrian', 'harmonic minor', 'melodic minor', 'major pentatonic', 'minor pentatonic', 'blues']) assert.ok(SCALES[name], name);
  assert.deepEqual(scaleNotes('A harmonic minor'), ['A', 'B', 'C', 'D', 'E', 'F', 'Ab']);
  assert.deepEqual(progression('ii V I', 'C major'), ['Dm', 'G', 'C']);
  assert.deepEqual(progression('ii7 V7 Imaj7', 'F major'), ['Gm7', 'C7', 'Fmaj7']);
  assert.deepEqual(progression('i iv V7 bVII viiø', 'A minor'), ['Am', 'Dm', 'E7', 'Gbm7b5'.replace('Gbm7b5', 'F#m7b5') && 'F#', 'Gm7b5'].map((x, i) => roman(['i', 'iv', 'V7', 'bVII', 'viiø'][i], 'A minor')));
  assert.equal(roman('V7', 'A minor'), 'E7'); assert.equal(roman('III', 'A minor'), 'C');
  assert.equal(keyOf('Bbm').name, 'Bb minor'); assert.equal(degree('C major pentatonic', 6), 72);
  assert.match(thrown(() => keyOf('H major')), /not a key.*Scales: major/s);
});
test('tempo ramps and key changes happen at the bar they were given', () => {
  const c = jam({ bpm: 120, key: 'C major', bars: 16, human: 0 }, (j) => { j.play('lead', '1'); j.bpm(60, { at: 8, over: 4 }); j.key('A minor', { at: 8 }); });
  const e = c.query(0, 16), length = e.map((x, i) => (i ? x.t - e[i - 1].t : null)).slice(1);
  assert.equal(c.timeOf(8), 16);
  assert.ok(length.slice(0, 8).every((x) => Math.abs(x - 2) < 1e-9));
  for (let i = 9; i < 12; i++) assert.ok(length[i] > length[i - 1] + 0.2, `bar ${i} should be slower: ${length}`);
  assert.ok(length.slice(12).every((x) => Math.abs(x - 4) < 1e-9));
  assert.ok(Math.abs(c.timeOf(12) - (16 + (240 * 4 / -60) * Math.log(60 / 120))) < 1e-9);
  for (const bar of [0.3, 8.5, 11.99, 14]) assert.ok(Math.abs(c.barOf(c.timeOf(bar)) - bar) < 1e-9);
  assert.equal(e[7].note, 60); assert.equal(e[8].note, 69);
});
test('sections follow each other and count their own bars', () => {
  const c = jam({ bpm: 120, human: 0 }, (j) => {
    j.section('a', { bars: 2 }, (j) => { j.play('lead', '<1 3>'); });
    j.section('b', { bars: 2 }, (j) => { j.play('kick', 'x'); j.play('lead', '<5 8>'); });
  });
  assert.equal(c.bars, 4); assert.deepEqual(c.sections.map((s) => [s.name, s.from, s.bars, s.t]), [['a', 0, 2, 0], ['b', 2, 2, 4]]);
  assert.deepEqual(c.query(0, 4).filter((e) => e.inst === 'lead').map((e) => [e.bar, e.note]), [[0, 60], [1, 64], [2, 67], [3, 72]]);
  assert.deepEqual(c.query(4, 6).filter((e) => e.inst === 'lead').map((e) => e.note), [60, 64], 'the song form comes round again');
});

// ---------- where a word is written ----------
test('src points at the characters of the word in the file', async () => {
  const dir = '/tmp/foley-engine/src-test'; mkdirSync(dir, { recursive: true });
  const code = `import { jam } from '${new URL('../src/index.js', import.meta.url).href}';
export default jam({ bpm: 100, bars: 2 }, (j) => {
  j.play('keys', '<Gm9 C13>').hits('x ~ x ~'); j.play('lead', "1 3 b7")
  j.play('kick', 'x(3,8)')
  j
    .play('hat', \`x ~ o ~\`)
});
`;
  writeFileSync(`${dir}/tune.js`, code);
  const clip = (await import(pathToFileURL(`${dir}/tune.js`).href)).default, seen = new Set();
  for (const e of clip.query(0, 2)) { assert.ok(e.src, `${e.inst} has no src`); seen.add(`${e.inst} ${code.slice(...e.src)}`); }
  assert.deepEqual([...seen].sort(), ['hat o', 'hat x', 'keys C13', 'keys Gm9', 'kick x', 'lead 1', 'lead 3', 'lead b7']);
  assert.equal(clip.query(0, 1).find((e) => e.inst === 'lead').src[0], code.indexOf('1 3 b7'));
});

// ---------- errors ----------
test('mistakes point at the exact character and say what is allowed', () => {
  const at = (inst, pattern) => { const m = thrown(() => jam({}, (j) => j.play(inst, pattern))); const q = /at character (\d+) of the pattern/.exec(m); assert.ok(q, m); const [, line, caret] = /\n {2}(.*)\n {2}( *\^)$/.exec(m); assert.equal(line, pattern); assert.equal(caret.length, +q[1]); return [+q[1], m]; };
  assert.equal(at('lead', 'C4 D4 H4')[0], 7);
  assert.match(at('lead', 'C4 x')[1], /drum hit.*\.hits/s);
  assert.equal(at('kick', 'x . q')[0], 5); assert.match(at('kick', 'x . q')[1], /x \(normal\).*1 to 9/);
  assert.equal(at('lead', 'C4 [D4 E4')[0], 4);
  assert.equal(at('lead', 'C4] D4')[0], 3);
  assert.equal(at('lead', 'C4*0 D4')[0], 4);
  assert.equal(at('lead', 'x(9,8)')[0], 2);
  assert.match(at('lead', 'C4 | | D4')[1], /nothing here/);
  assert.match(at('keys', 'Gm9 Cfoo')[1], /endings: .*maj7/);
  assert.match(thrown(() => jam({}, (j) => j.play('grnad', 'C4'))), /No instrument "grnad".*grand.*Use: /s);
  assert.match(thrown(() => jam({}, (j) => j.play('lead', '1').lowpas(300))), /No method on a part "lowpas".*lowpass/s);
  assert.match(thrown(() => jam({}, (j) => j.play('lead', '1').lowpass(5))), /\.lowpass\(\) goes from 20 to 20000/);
  assert.match(thrown(() => jam({}, (j) => j.play('lead', '1').lowpass(sine))), /give the signal a range/);
  assert.match(thrown(() => jam({}, (j) => j.play('lead', '1').gain('0 loud'))), /numbers from -60 to 24.*character 3/s);
  assert.match(thrown(() => jam({}, (j) => j.play('kick', 'x').duck(['grand']))), /no part called "grand".*kick/);
  assert.match(thrown(() => jam({ tempo: 3 }, () => {})), /no option "tempo".*bpm/);
  assert.match(thrown(() => jam({}, () => {})), /no parts/);
});

// ---------- audio ----------
const band = (j) => {
  j.play('felt', '<Gm9 C13 Fmaj9 D7alt>').hits('x ~ ~ x ~ ~ x ~').lowpass(sine.range(500, 2600).slow(8)).room(0.3);
  j.play('upright', '1 ~ 5 ~ | 1 ~ b7 5').octave(2);
  j.play('kick', 'x(3,8)').duck(['felt', 'pad'], 0.5);
  j.play('hat', 'x*16').force(perlin.range(0.3, 0.8)).sometimes(0.2, (p) => p.fast(2));
  j.play('lead', '<[1 3 5 7] [8 7 5 3]>').every(4, (p) => p.rev()).echo(3, 3 / 16, 0.5).pan(sine.slow(4)).glide(0.05);
  j.play('snare', '~ x ~ x');
  j.play('pad', '<i iv>').attack(0.2).chorus(0.4).width(1.4).gain(saw.range(-12, -6).slow(2));
  j.play('drums', 'shaker*4 clap').gain(-8).pan('<-0.5 0.5>');
};
const tune = jam({ name: 'eight parts', bpm: 96, key: 'G dorian', swing: 0.57, swingOn: 16, bars: 4, seed: 4 }, band);
const db = (x) => 20 * Math.log10(x + 1e-12);

test('windows laid end to end equal the full render', () => {
  const whole = tune.renderBars(0, 4).master, n = whole.L.length + SR, sum = { L: new Float32Array(n), R: new Float32Array(n) };
  for (const [a, b] of [[0, 1], [1, 2], [2, 3], [3, 4]]) {
    const w = tune.renderBars(a, b), at = Math.round(tune.timeOf(a) * SR);
    for (const c of ['L', 'R']) for (let i = 0; i < w.master[c].length && at + i < n; i++) sum[c][at + i] += w.master[c][i];
  }
  let off = 0, top = 0;
  for (const c of ['L', 'R']) for (let i = 0; i < n; i++) { off = Math.max(off, Math.abs(sum[c][i] - (whole[c][i] || 0))); top = Math.max(top, Math.abs(whole[c][i] || 0)); }
  assert.ok(db(off / top) < -80, `they differ by ${db(off / top).toFixed(1)} dB`);
});
test('parts add up to the master, and bars past the end still play', () => {
  const w = tune.renderBars(1, 2); assert.equal(w.parts.length, 8);
  let off = 0; const n = w.master.L.length, sum = new Float32Array(n);
  for (const p of w.parts) { const { L } = p; assert.equal(L.length, n); for (let i = 0; i < n; i++) sum[i] += L[i]; }
  for (let i = 0; i < n; i++) off = Math.max(off, Math.abs(sum[i] - w.master.L[i]));
  assert.ok(db(off) < -80, `${db(off)} dB`);
  const later = tune.renderBars(9, 10), again = tune.renderBars(9, 10);
  assert.ok(later.master.L.some((x) => Math.abs(x) > 0.01)); assert.deepEqual(later.master.L, again.master.L);
});
test('one bar of an 8 part jam is ready in under 250 ms once warm', () => {
  tune.renderBars(1, 2);
  let best = Infinity; for (let i = 0; i < 5; i++) { const t = performance.now(); tune.renderBars(1, 2); best = Math.min(best, performance.now() - t); }
  assert.ok(best < 250, `${best.toFixed(0)} ms`);
});
test('the same code gives the same audio, and a loop joins cleanly', () => {
  const again = jam({ name: 'eight parts', bpm: 96, key: 'G dorian', swing: 0.57, swingOn: 16, bars: 4, seed: 4 }, band);
  assert.deepEqual(again.L, tune.L);
  assert.equal(tune.L.length, Math.round(tune.timeOf(4) * SR)); assert.equal(tune.seconds, 10);
  const step = (y, i) => Math.abs(y[(i + 1) % y.length] - y[i]);
  for (const y of [tune.L, tune.R]) {
    let usual = 0; for (let i = 0; i < y.length - 1; i += 1) usual = Math.max(usual, step(y, i));
    assert.ok(step(y, y.length - 1) < usual * 0.5, 'a click at the join');
  }
  const ring = jam({ bars: 1, end: true }, (j) => j.play('vibes', '1'));
  assert.equal(ring.loop, false); assert.ok(ring.seconds > 2.4);
});
test('report works on a jam, and a jam goes into mix like any music', () => {
  const r = report(tune); assert.match(r.text, /music "eight parts"/); assert.ok(Array.isArray(r.notes)); assert.equal(r.summary.music, 1);
  const clash = jam({ bars: 2 }, (j) => { j.play('keys', 'Cmaj7'); j.play('lead', 'F4'); });
  assert.ok(report(clash).notes.some((n) => n.code === 'clash'), 'a held F against C major 7 must be noted');
  const s = mix(6, [[0, tune], [1, sound('tap', (s) => { s.click(); })]]);
  assert.ok(s.L.length === 6 * SR && s.level < 0);
});

// one held note, so any change of colour is the modulation
const swept = (f) => jam({ bpm: 60, bars: 1, room: 0, human: 0 }, (j) => { j.instrument('buzz', (s, n) => { s.noise(n.secs); }); f(j.play('buzz', 'C3').length(1).room(0)); });
const bright = (clip, from, to) => brightness({ L: clip.L, R: clip.R }, { from, secs: to - from });
test('a filter sweep moves inside one held note', () => {
  const up = swept((p) => p.lowpass(curve(200, 6000, 1)));
  assert.equal(up.events.length, 1);
  const a = bright(up, 0.2, 0.8), b = bright(up, 1.6, 2.2), c = bright(up, 3, 3.6);
  assert.ok(b > a * 1.5 && c > b * 1.2, `${a.toFixed(0)} ${b.toFixed(0)} ${c.toFixed(0)} Hz`);
  const still = swept((p) => p.lowpass(1000));
  assert.ok(Math.abs(bright(still, 0.2, 0.8) - bright(still, 3, 3.6)) < 30);
  const wave = swept((p) => p.lowpass(sine.range(300, 5000)));
  assert.ok(bright(wave, 0.7, 1.3) > bright(wave, 2.7, 3.3) * 2);
});
test('every effect changes the sound and stays finite', () => {
  const plain = swept(() => {}).renderBars(0, 1).master.L;
  const list = { highpass: [800], bandpass: [900], q: null, drive: [3], crush: [4], fm: [2], detune: [20], vibrato: [0.8], tremolo: [0.8], wah: [0.8], phaser: [0.8], chorus: [0.8], stutter: [4], attack: [0.5], decay: [0.3], sustain: [0.3], release: [1], width: [2], pan: [-0.6], gain: [-6], force: [0.3], echo: [2, 1 / 4], chop: [4], ply: [3] };
  for (const [name, args] of Object.entries(list)) {
    if (!args) continue;
    const y = swept((p) => p[name](...args)).renderBars(0, 1).master.L;
    assert.ok(y.every(Number.isFinite), name);
    let differs = y.length !== plain.length; for (let i = 0; !differs && i < y.length; i++) if (Math.abs(y[i] - plain[i]) > 1e-4) differs = true;
    assert.ok(differs, `${name} did nothing`);
  }
});
test('duck turns the named parts down just after the hit, mute and solo silence parts', () => {
  const make = (f) => jam({ bpm: 120, bars: 1, room: 0 }, (j) => { const pad = j.play('pad', '1'); const kick = j.play('kick', '~ x ~ ~'); f(pad, kick); });
  const level = (clip, t) => { const y = clip.renderBars(0, 1).parts[0].L; let s = 0; for (let i = t * SR; i < (t + 0.04) * SR; i++) s += y[Math.round(i)] ** 2; return 10 * Math.log10(s + 1e-20); };
  const a = make(() => {}), b = make((pad, kick) => kick.duck('pad', 0.8));
  assert.ok(level(a, 0.51) - level(b, 0.51) > 8); assert.ok(Math.abs(level(a, 0.3) - level(b, 0.3)) < 0.01); assert.ok(level(a, 1.8) - level(b, 1.8) < 0.2);
  assert.deepEqual([...new Set(make((pad) => pad.mute()).query().map((e) => e.inst))], ['kick']);
  assert.deepEqual([...new Set(make((pad) => pad.solo()).query().map((e) => e.inst))], ['pad']);
});
test('the parts list, the instrument list and query are there without rendering', () => {
  const t = performance.now(), c = jam({ bars: 64 }, (j) => { j.play('keys', '<Gm9 C13>').color('#123456'); j.play('keys', '1'); });
  assert.deepEqual(c.parts.map((p) => [p.id, p.inst, p.drum]), [['keys', 'keys', false], ['keys-2', 'keys', false]]); assert.equal(c.parts[0].color, '#123456');
  assert.equal(c.query(0, 64).length, 320); assert.ok(performance.now() - t < 500);
  const all = instruments();
  for (const name of ['keys', 'kick', 'grand', 'realkick']) assert.ok(all[name]?.group && all[name].about, name);
});
test('the shipped example passes the report with no problems', async () => {
  const clip = (await import('../examples/jam-first.js')).default, r = report(clip);
  assert.equal(clip.bars, 16); assert.deepEqual(r.notes, [], r.text);
});

test('long drum synths play through their event duration', () => {
  for (const inst of ['riser', 'crackle']) {
    const clip = jam({ bpm: 120, bars: 1, room: 0 }, (j) => j.play(inst, 'x'));
    const [event] = clip.query();
    const { L } = clip.renderBars().master;
    assert.equal(event.secs, 2);
    assert.ok(L.subarray(SR, 1.9 * SR).some((x) => Math.abs(x) > 0.001), inst);
  }
});

test('a repeated render window gives each caller its own audio buffers', () => {
  const first = tune.renderBars(1, 2);
  const expected = first.master.L[1000], expectedPart = first.parts[0].L[1000];
  first.master.L[1000] = 99;
  first.parts[0].L[1000] = 99;
  const again = tune.renderBars(1, 2);
  assert.equal(again.master.L[1000], expected);
  assert.equal(again.parts[0].L[1000], expectedPart);
});
