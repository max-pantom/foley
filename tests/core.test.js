import test from 'node:test';
import assert from 'node:assert/strict';
import { sound, music, scene, kit, mix, wav, INSTRUMENTS, hz, SR, ROOMS } from '../src/index.js';
import { lufs, onset, pitch, truePeak } from '../src/measure.js';

const click = () => sound('click', (s) => { s.click(); }, { room: 'none' });
const thud = () => sound('thud', (s) => { s.ring('wood'); s.noise(0.2).low(400).fade(); });
const groove = (o) => music({ bpm: 96, bars: 6, ...o }, (m) => { m.chords('Gm9 | C13 | Fmaj9'); m.bass('G2 . D3 . | C3 . G2 . | F2 . C3 .'); m.drums({ kick: 'x..x..x.', hat: 'xxxxxxxx' }); });

test('same code gives identical samples', () => {
  for (const make of [thud, groove, () => scene({ length: 4 }, [[0, groove({ bars: 1 })], [1, thud(), { heavy: 0.4, take: 2 }]])]) { const a = make(), b = make(); assert.deepEqual(a.L, b.L); assert.deepEqual(a.R, b.R); }
});
test('a cue at 1.5 s is heard within 4 ms of 1.5 s', () => { for (const c of [click(), thud()]) assert.ok(Math.abs(onset(scene({ length: 3 }, [[1.5, c]])) - 1.5) <= 0.004); });
test('hit lines up an inner moment', () => { const late = sound('late', (s) => { s.noise(0.5).gain(-60); s.click(800, 7000, { at: 0.5 }); }, { room: 'none' }); assert.ok(Math.abs(onset(scene({ length: 3 }, [[1.5, late, { hit: 0.5 }]])) - 1.5) <= 0.004); assert.ok(Math.abs(onset(scene({ length: 3 }, [[1.5, late, { hit: 0.5, size: 2 }]])) - 1.5) <= 0.004); });
test('every tuned instrument is within 5 cents from C2 to C6', () => {
  const drums = ['kick', 'snare', 'hat', 'ride', 'brush', 'rim', 'shaker', 'crash', 'tom', 'clap', 'hatOpen', 'openhat', 'sweep'];
  for (const name of Object.keys(INSTRUMENTS)) {
    if (drums.includes(name) || INSTRUMENTS[name].drum) continue;
    for (let n = 36; n <= 84; n += 6) { const c = sound('t', (s) => INSTRUMENTS[name](s, { hz: hz(n), note: n, secs: 1, vel: 0.7 }), { room: 'none' }), off = 1200 * Math.log2(pitch(c, hz(n), { from: 0.1, secs: 0.5 }) / hz(n)); assert.ok(Math.abs(off) <= 5, `${name} note ${n} is ${off.toFixed(1)} cents out`); }
  }
});
test('no loop jumps at the join', () => { const c = groove({ bars: 2, loop: true }); assert.equal(c.L.length, Math.round((8 * 60 / 96) * SR)); for (const y of [c.L, c.R]) { let step = 0; for (let i = 1; i < y.length; i++) step = Math.max(step, Math.abs(y[i] - y[i - 1])); assert.ok(Math.abs(y[0] - y[y.length - 1]) < step * 0.5); } });
test('a 13 s scene renders in under 3 s', () => { const t = performance.now(); scene({ length: 13 }, [[0, groove(), { gain: -6 }], ...Array.from({ length: 12 }, (_, i) => [i + 0.5, thud(), { take: i }])]); assert.ok(performance.now() - t < 3000, `${performance.now() - t} ms`); });
test('loudness: a 997 Hz sine at -20 dBFS in both channels reads -20 LUFS', () => { const y = Float32Array.from({ length: SR * 3 }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 997 * i) / SR)); assert.ok(Math.abs(lufs({ L: y, R: y }) + 20) < 0.1); });
test('a scene meets -16 LUFS, or stops at 4 dB of pushed peak, and never passes -1 dBTP', () => { for (const c of [scene({ length: 8 }, [[0, groove()]]), scene({ length: 5 }, [[1, click()], [2, thud(), { gain: 6 }]])]) { assert.ok(truePeak(c) <= -0.95, `${truePeak(c)}`); assert.ok(c.squash <= 4.5); assert.ok(c.level <= -15.9); } assert.ok(Math.abs(scene({ length: 8 }, [[0, groove()]]).level + 16) < 0.6); });
test('all rooms work and really differ', () => { const len = Object.keys(ROOMS).map((room) => sound('r', (s) => { s.ring('wood'); }, { room }).seconds); assert.equal(new Set(len).size, len.length); });
test('kit takes and wav bytes', () => { const k = kit({ jump: { takes: 3, make: (seed) => sound('jump', (s) => { s.noise(0.1).fade(); }, { seed }) }, one: click() }); assert.equal(k.sounds.jump.takes, 3); assert.notDeepEqual(k.sounds.jump.make(1).L, k.sounds.jump.make(2).L); const b = wav(click()); assert.equal(String.fromCharCode(...b.slice(0, 4)), 'RIFF'); });
test('errors say what was wrong and list the options', () => {
  const bad = (f, re) => assert.throws(f, re);
  bad(() => sound('x', (s) => { s.ring('steel'); }), /No material "steel".*metal/); bad(() => sound('x', (s) => { s.tone(200, 1, { wav: 'saw' }); }), /no option "wav".*wave/); bad(() => sound('x', () => {}), /no layers/);
  bad(() => sound('x', (s) => { s.noise(1); }, { room: 'cave' }), /No room "cave".*hall/); bad(() => sound('x', (s) => { s.noise(1); }, { heavy: 4 }), /-1 to 1/); bad(() => sound('x', (s) => { s.noise(0.1).each(() => NaN); }), /broken number/); bad(() => sound('x', (s) => { s.noise(0.1).gain(-400); }), /silent/);
  bad(() => music({}, (m) => { m.line('theremin', 'C4'); }), /No instrument "theremin".*keys/); bad(() => music({}, (m) => { m.line('keys', 'H4'); }), /not a note/); bad(() => mix(2, [[0, 'nope']]), /cue 1/); bad(() => scene({ lenght: 3 }, []), /no option "lenght"/);
});
