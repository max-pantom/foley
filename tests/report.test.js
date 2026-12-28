import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { sound, music, scene, kit, SR } from '../src/index.js';
import { note } from '../src/music.js';
import { report, fits, clashes } from '../src/report.js';
import { spectrogram } from '../src/spectrogram.js';
import { fft, brightness, onPhone, loudest } from '../src/measure.js';

const click = sound('click', (s) => { s.click(); });
const knock = sound('knock', (s) => { s.ring('wood'); s.click().gain(-6); s.noise(0.1).low(900).fade(); });
const latch = sound('latch', (s) => { s.ring('metal', { pitch: 0.6, long: 0.3 }); s.click(1200, 8000); });
const whoosh = sound('whoosh', (s) => { s.noise(0.7).band([300, 3000]).shape((u) => Math.sin(Math.PI * u) ** 2); });
const sub = sound('sub', (s) => { s.tone([70, 45], 0.8).fade(0.004, 0.25); });
const impact = sound('impact', (s) => { s.tone([110, 40], 0.8).fade(0.002, 0.2).drive(3); s.ring('metal', { pitch: 0.6 }); s.click(); });
const gap = sound('gap', (s) => { s.click(800, 7000, { at: 0.12 }); }, { room: 'none' });
const bed = music({ name: 'bed', bpm: 96, bars: 4 }, (m) => { m.chords('Gm9 | C13'); m.bass('G2 - D3 - | C3 - G2 -'); m.drums({ kick: 'x...x...', hat: '..x...x.' }); }); // 10 s
const thick = music({ name: 'thick', bpm: 96, bars: 4 }, (m) => { m.chords('Gm9 | C13', { rhythm: 'x.x.x.x.' }); m.bass('G2 G2 D3 G2 | C3 C3 G2 C3'); m.drums({ kick: 'x.x.x.x.', snare: '..x...x.', hat: 'xxxxxxxx' }); });
const codes = (clip) => report(clip).notes.map((n) => n.code);
const only = (clip, code) => { const r = report(clip), n = r.notes.find((x) => x.code === code); assert.ok(n, `expected ${code}, got: ${r.text}`); assert.deepEqual([...new Set(r.notes.map((x) => x.code))], [code], r.text); assert.ok(n.message.length > 10 && n.fix.length > 10); assert.match(r.text, new RegExp(`\\[${code}\\]`)); return n; };

test('a clean scene with music and effects has no notes', () => {
  const r = report(scene({ length: 11 }, [[0, bed, { gain: -4 }], [1, whoosh], [1.7, knock], [4, latch], [6.5, click], [8, impact]]));
  assert.deepEqual(r.notes, [], r.text); assert.match(r.text, /No problems found\./); assert.match(r.text, /nobody has listened/);
  assert.equal(r.summary.effects, 5); assert.equal(r.summary.music, 1); assert.equal(r.cues.length, 6);
  for (const c of r.cues) for (const k of ['heard', 'lasts', 'loudness', 'phone', 'brightness']) assert.ok(Number.isFinite(c[k]), `${c.name} ${k}`);
  assert.ok(Math.abs(r.cues[2].heard - 1.7) < 0.005); assert.ok(r.cues[4].brightness > r.cues[5].brightness);
});
test('phone', () => { const n = only(scene({ length: 5 }, [[1, knock], [3, sub]]), 'phone'); assert.equal(n.cue, 1); assert.match(n.fix, /s\.click/); assert.deepEqual(codes(scene({ length: 5 }, [[1, knock], [3, sub], [3.01, knock]])), [], 'a sub layer under a hit is fine'); assert.deepEqual(codes(sub), ['phone']); });
test('masked: same frequencies, or far too quiet', () => { const n = only(scene({ length: 11 }, [[0, thick], [2.5, knock, { gain: -18 }], [6, latch]]), 'masked'); assert.equal(n.cue, 1); assert.match(n.fix, /gain/); only(scene({ length: 11 }, [[0, bed], [4, whoosh, { gain: -26 }]]), 'masked'); assert.deepEqual(codes(scene({ length: 11 }, [[0, bed, { mute: true }], [7, whoosh, { gain: -26 }]])), []); });
test('busy', () => { only(scene({ length: 6 }, Array.from({ length: 12 }, (_, i) => [0.2 + i * 0.45, [knock, latch, click][i % 3]])), 'busy'); assert.deepEqual(codes(scene({ length: 2 }, [[0, knock], [0.5, latch], [1, click]])), [], 'three sounds in two seconds is a small clip, not a busy one'); });
test('double', () => { const n = only(scene({ length: 5 }, [[1, knock], [1.05, knock, { take: 2 }], [3, latch]]), 'double'); assert.equal(n.cue, 1); assert.match(n.message, /50 ms/); assert.deepEqual(codes(scene({ length: 5 }, [[1, knock], [1.05, latch], [2, knock], [2.1, knock]])), []); });
test('squashed: the limiter works hard for longer than a click', () => { const n = only(scene({ length: 11 }, [[0, bed, { gain: -8 }], [5, impact, { gain: 12 }], [8, latch]]), 'squashed'); assert.equal(n.cue, 1); assert.match(n.fix, /gain: \d/); });
test('quiet: one sharp peak holds everything down', () => { const n = only(scene({ length: 11 }, [[0, bed, { gain: -8 }], [5, click, { gain: 9 }]]), 'quiet'); assert.equal(n.cue, 1); assert.match(n.fix, /gain/); });
test('late, and hit fixes it', () => { const n = only(scene({ length: 4 }, [[1, gap], [2.5, knock]]), 'late'), hit = +/hit: ([\d.]+)/.exec(n.fix)[1]; const r = report(scene({ length: 4 }, [[1, gap, { hit }], [2.5, knock]])); assert.deepEqual(r.notes, []); assert.ok(Math.abs(r.cues[0].heard - 1) < 0.004); assert.deepEqual(codes(scene({ length: 4 }, [[1, whoosh], [2.5, knock]])), [], 'a whoosh grows, it is not late'); });
test('cut-off, for effects and music', () => { only(scene({ length: 4 }, [[1, knock], [3.8, sound('long', (s) => { s.noise(2).band(900); })]]), 'cut-off'); const n = only(scene({ length: 6 }, [[0, bed, { gain: -4 }], [2, knock]]), 'cut-off'); assert.match(n.fix, /bars: 2/); const loop = music({ bpm: 96, bars: 4, loop: true }, (m) => { m.chords('Gm9 | C13'); }); assert.deepEqual(codes(scene({ length: 6 }, [[0, loop, { gain: -4 }], [2, knock]])), [], 'a loop is made to be cut'); });
test('outside and dead', () => { const r = report(scene({ length: 4 }, [[1, knock], [5, latch], [2.5, click]])); assert.deepEqual(r.notes.map((n) => n.code), ['outside']); assert.equal(r.cues[1].heard, null); only(scene({ length: 12 }, [[1, knock], [2, latch]]), 'dead'); assert.deepEqual(codes(scene({ length: 12 }, [[9, knock], [11, latch]])), [], 'a silent start is fine'); });
test('muted cues are listed and not judged', () => { const r = report(scene({ length: 4 }, [[1, knock], [1.02, knock, { mute: true }], [3, sub, { mute: true }]])); assert.deepEqual(r.notes, []); assert.equal(r.summary.muted, 2); assert.equal(r.cues[2].muted, true); assert.match(r.text, /muted/); });

const tune = (events, more = {}) => ({ ...bed, bpm: 96, beat: 60 / 96, events: events.map(([b, len, n, chord, inst = 'keys', drum = false]) => ({ t: (b * 60) / 96, secs: (len * 60) / 96, inst, note: note(n), vel: 0.7, bar: Math.floor(b / 4), beat: b % 4, chord, drum })), ...more });
const C = [0, 4, 7, 11], Dm7 = [2, 5, 9, 0], G7 = [7, 11, 2, 5], Dm = [2, 5, 9];
test('clash: a held wrong note is caught, alone and in a scene', () => {
  const bad = tune([[0, 4, 'C3', C, 'bass'], [0, 2, 'F4', C, 'mallet'], [2, 2, 'E4', C, 'mallet']]), n = only(bad, 'clash'); assert.match(n.message, /F4 .*2 beats against Cmaj7/); assert.match(n.fix, /E4|G4/);
  const s = scene({ length: 11 }, [[0.5, bad, { gain: -4 }], [3, knock]]), m = report(s).notes; assert.deepEqual(m.map((x) => x.code), ['clash']); assert.equal(m[0].cue, 0); assert.equal(m[0].at, 0.5);
  assert.equal(clashes(tune([[0, 2, 'F4', C], [4, 2, 'F4', C], [8, 2, 'F4', C]]))[0].count, 3);
});
test('clash: short notes, tensions, early notes, pedals and drums are left alone', () => {
  const ok = (events) => assert.deepEqual(codes(tune(events)), []);
  ok([[0, 1, 'F4', C], [1, 0.5, 'Db4', C]]); ok([[0, 4, 'D5', C], [0, 4, 'F#5', C], [0, 4, 'A4', C]]); ok([[0, 4, 'E5', Dm7], [0, 4, 'G4', Dm7], [0, 4, 'B4', Dm7], [0, 4, 'Bb4', Dm]]);
  ok([[0, 4, 'A4', G7], [0, 4, 'E5', G7], [0, 4, 'Ab4', G7], [0, 4, 'Bb4', G7], [0, 4, 'Eb5', G7]]);
  ok([[0, 4, 'G2', G7, 'bass'], [3.5, 4.5, 'C5', G7], [4, 4, 'C3', C, 'bass']]); // C5 comes in early and belongs to the next chord
  ok([[0, 12, 'F5', Dm], [0, 4, 'D3', Dm], [4, 4, 'C3', C], [8, 4, 'G2', G7]]); ok([[0, 4, 'F4', C, 'tom', true]]); ok([[0, 4, 'F4', null]]);
  assert.equal(fits(note('F4'), G7), true); assert.equal(fits(note('C4'), G7), false); assert.equal(fits(note('Eb4'), C), false); assert.equal(fits(note('F2'), C, { low: true }), true);
});
test('music without events does not crash, and real jazz is not flagged', () => {
  const { events, ...bare } = bed; assert.deepEqual(codes(bare), []); assert.deepEqual(codes(scene({ length: 11 }, [[0, bare]])), []);
  const jazz = music({ name: 'late jazz', bpm: 112, swing: 0.635 }, (m) => { m.chords('Gm9 | C13 | Fmaj9 | Bbmaj9 | Am7b5 | D7alt | Gm9 | Am7b5 D7alt', { rhythm: 'x..x.... | ..x..x..' }); m.bass('G2 Bb2 D3 B2 | C3 E3 G2 Gb2 | F2 A2 C3 A2 | Bb2 D3 F3 Ab2 | A2 C3 Eb3 Eb2 | D2 F#2 A2 F#2 | G2 Bb2 D3 Bb2 | A2 Eb3 D3 F#2'); m.line('mallet', '. Bb4 D5 - - C5 Bb4 A4 | - - . . G4 Bb4 Db5 C5 | - . . E5 D5 C5 . A4 | Bb4 - - A4 F4 - . . | . C5 Eb5 - - G5 Eb5 D5 | C5 - Bb4 - F#4 - . . | . Bb4 D5 - - F5 D5 C5 | A4 - . C5 Bb4 A4 F#4 A4'); });
  assert.deepEqual(codes(jazz), []);
});
test('clash works on real music()', { skip: !bed.events && 'music() has no events yet' }, () => {
  const wrong = music({ bpm: 96, bars: 2 }, (m) => { m.chords('Cmaj7 | Dm7'); m.line('mallet', 'F4 - - - G4 - E4 - | A4 - - - F4 - - -'); }), n = report(wrong).notes; assert.deepEqual(n.map((x) => x.code), ['clash'], report(wrong).text); assert.match(n[0].message, /F4 .*Cmaj7/);
});

test('single sounds, music and kits', () => {
  for (const c of [click, knock, whoosh, bed]) { const r = report(c); assert.deepEqual(r.notes, [], r.text); assert.equal(r.cues.length, 1); }
  assert.deepEqual(codes(gap), ['late']);
  const r = report(kit({ jump: { takes: 3, make: (seed) => sound('jump', (s) => { s.tone([300, 700], 0.15).fade(); s.click(); }, { seed }) }, rumble: sub, theme: bed })); assert.equal(r.summary.sounds, 3); assert.equal(r.summary.takes, 5); assert.deepEqual(r.notes.map((n) => [n.code, n.cue]), [['phone', 1]]); assert.match(r.text, /jump/);
  assert.throws(() => report({}), /needs a clip/);
});
test('a 13 s scene is reported in under 700 ms', () => { const s = scene({ length: 13 }, [[0, bed], ...Array.from({ length: 13 }, (_, i) => [i + 0.3, [knock, latch, whoosh][i % 3], { take: i }])]), t = performance.now(); report(s); assert.ok(performance.now() - t < 700, `${performance.now() - t} ms`); });
test('measuring: fft, brightness and the phone filter', () => {
  const re = Float64Array.from({ length: 64 }, (_, i) => Math.cos((2 * Math.PI * 5 * i) / 64)), im = new Float64Array(64); fft(re, im); assert.ok(Math.abs(re[5] - 32) < 1e-9 && Math.abs(re[59] - 32) < 1e-9 && Math.abs(re[6]) < 1e-9);
  const sine = (f) => { const y = Float32Array.from({ length: SR }, (_, i) => 0.3 * Math.sin((2 * Math.PI * f * i) / SR)); return { L: y, R: y }; };
  assert.ok(Math.abs(brightness(sine(1000)) - 1000) < 5); assert.ok(loudest(sine(80)) - loudest(onPhone(sine(80))) > 30); assert.ok(Math.abs(loudest(sine(1000)) - loudest(onPhone(sine(1000)))) < 0.2);
});
test('the spectrogram is a valid PNG', () => {
  const s = scene({ length: 5 }, [[0, bed], [1, knock, { name: 'gate / locks (é) 漢' }], [1.02, latch], [1.04, click], [4.9, knock]]);
  for (const [clip, o, w, h] of [[s, undefined, 1400, 620], [click, { width: 500, height: 320, title: 'one click' }, 500, 320]]) {
    const b = spectrogram(clip, o), v = new DataView(b.buffer); assert.deepEqual([...b.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]); assert.deepEqual([v.getUint32(16), v.getUint32(20)], [w, h]);
    const seen = [], data = []; for (let i = 8; i < b.length;) { const n = v.getUint32(i), type = String.fromCharCode(...b.slice(i + 4, i + 8)); seen.push(type); let c = ~0; for (const x of b.subarray(i + 4, i + 8 + n)) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; } assert.equal(~c >>> 0, v.getUint32(i + 8 + n), `${type} checksum`); if (type === 'IDAT') data.push(b.slice(i + 8, i + 8 + n)); i += 12 + n; }
    assert.deepEqual(seen, ['IHDR', 'IDAT', 'IEND']); assert.equal(inflateSync(data[0]).length, h * (1 + w * 3));
  }
  assert.throws(() => spectrogram(kit({ a: click })), /one sound at a time/); assert.throws(() => spectrogram(click, { width: 10 }), /400 x 300/);
});
