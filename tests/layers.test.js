// Stereo layers and s.sample().
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Layer, Sound, bounce, rng, SR } from '../src/dsp.js';
import { sound } from '../src/core.js';
import { registerSamples, sample } from '../src/samples.js';
import '../src/samples-node.js';

const noise = (seed, n) => { const R = rng(seed); return Float32Array.from({ length: n }, () => R() * 1.6 - 0.8); };
const mono = (data) => { const l = new Layer(data.length / SR, 0, rng(1)); l.y.set(data); return l; };
const stereo = (a, b) => { const l = mono(a); l.y2 = new Float32Array(l.y.length); l.y2.set(b); return l; };
const N = 4800, A = noise(2, N), B = noise(3, N);

test('every layer method treats both channels of a stereo layer like a mono layer', () => {
  const methods = {
    low: (l) => l.low([6000, 300]), high: (l) => l.high(500, 2), band: (l) => l.band(900), svf: (l) => l.svf(700, 1, 'low'),
    fade: (l) => l.fade(0.01, 0.03), drive: (l) => l.drive(3), shape: (l) => l.shape((u) => 1 - u), each: (l) => l.each((x, t) => x * Math.cos(40 * t)),
  };
  for (const [name, f] of Object.entries(methods)) {
    const both = f(stereo(A, B));
    assert.ok(both instanceof Layer, name);
    assert.deepEqual(both.y, f(mono(A)).y, `${name} left`);
    assert.deepEqual(both.y2, f(mono(B)).y, `${name} right`);
  }
  const R = rng(4), grain = stereo(A, A).shape(() => R());
  assert.deepEqual(grain.y, grain.y2, 'shape() asks its function once for both channels');
});

test('stereo pan, gain and start time in bounce()', () => {
  const at = (l) => bounce([l]), i = 1234, near = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, `${x} ${y}`);
  const middle = at(stereo(A, B).gain(-6));
  near(middle.L[i], A[i] * 10 ** (-6 / 20)); near(middle.R[i], B[i] * 10 ** (-6 / 20));
  const right = at(stereo(A, B).pan(1)), left = at(stereo(A, B).pan(-1));
  near(right.L[i], 0); near(right.R[i], A[i] + B[i]);
  near(left.L[i], A[i] + B[i]); near(left.R[i], 0);
  const half = at(stereo(A, B).pan(0.5)), c = Math.SQRT1_2;
  near(half.L[i], A[i] * c); near(half.R[i], B[i] + A[i] * c);
  near(at(stereo(A, B).at(0.01)).L[480 + i], A[i]);
});

test('a mono layer comes out bit for bit as before', () => {
  const s = new Sound(rng(5));
  s.noise(0.3, { color: 'pink' }).low([4000, 500]).fade(0.01, 0.1).drive(3).gain(-6).pan(-0.4);
  s.tone([300, 200], 0.2, { wave: 'saw' }).high(100).shape((u) => 1 - u).at(0.1).pan(0.7);
  s.ring('metal').band(900).each((x, t) => x * Math.cos(t));
  const { L, R } = bounce(s.layers);
  assert.equal(createHash('sha256').update(new Uint8Array(L.buffer)).update(new Uint8Array(R.buffer)).digest('hex').slice(0, 12), 'b6b7e8b40f67');
  assert.ok(s.layers.every((l) => l.y2 === undefined));
});

test('s.sample() plays a recording inside sound() and chains', () => {
  let layer;
  const make = (extra = (l) => l) => sound('cue', (s) => { layer = s.sample('harp', { note: 'C4', secs: 1, at: 0.1, vel: 0.7 }); extra(layer); }, { room: 'none' });
  const plain = make();
  assert.ok(layer instanceof Layer && layer.y2, 'harp is stereo');
  assert.equal(layer.t0, 0.1);
  assert.ok(plain.L.slice(0, 4800).every((x) => x === 0));
  const chained = make((l) => assert.equal(l.low(800).high(100).band(500).fade(0.01, 0.4).drive(2).shape(() => 0.5).each((x) => x).gain(-3).pan(0.4).at(0.2), l));
  assert.notDeepEqual(chained.L, plain.L);
  sound('two', (s) => { s.sample('realkick'); s.click(); });
  assert.deepEqual(make().L, plain.L, 'the same every time');
});

test('s.sample() takes a name or number for the note, and a start point', () => {
  const play = (o) => { const s = new Sound(rng(7)); return s.sample('cello', { secs: 0.5, ...o }); };
  assert.deepEqual(play({ note: 'A3' }).y, play({ note: 57 }).y);
  assert.notDeepEqual(play({ note: 57 }).y, play({ note: 57, start: 0.5 }).y);
  assert.equal(play({ start: 0.5 }).y[0], 0, 'a start part way in fades in');
  assert.throws(() => play({ pitch: 2 }), /no option "pitch"\. Use: at, note, vel, secs, start/);
  assert.throws(() => play({ note: 'H2' }), /note is a number/);
  assert.throws(() => play({ secs: 0 }), /secs above 0/);
  assert.throws(() => new Sound(rng(1)).sample('kazoo'), /No sampled instrument "kazoo"/);
});

function wavFile(channels, frames, f) {
  const bytes = new ArrayBuffer(44 + frames * channels * 2), v = new DataView(bytes), tag = (p, s) => [...s].forEach((c, i) => v.setUint8(p + i, c.charCodeAt(0)));
  tag(0, 'RIFF'); v.setUint32(4, bytes.byteLength - 8, true); tag(8, 'WAVE'); tag(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, channels, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, 16, true); tag(36, 'data'); v.setUint32(40, frames * channels * 2, true);
  for (let i = 0; i < frames; i++) for (let c = 0; c < channels; c++) v.setInt16(44 + (i * channels + c) * 2, Math.round(16000 * f(i / SR, c)), true);
  return bytes;
}

test('registerSamples keeps a stereo WAV stereo and a mono one mono', async () => {
  const tone = (t, c) => Math.sin(2 * Math.PI * (c ? 660 : 440) * t);
  await registerSamples({ twoSides: wavFile(2, SR, tone), oneSide: wavFile(1, SR, tone), raw: Int16Array.from({ length: 4800 }, (_, i) => (i % 100) * 100) });
  const play = (name, note = 60) => { const s = new Sound(rng(1)); sample(name)(s, { note, secs: 0.5, vel: 1 }); return s.layers[0]; };
  const both = play('twoSides'), one = play('oneSide');
  assert.ok(both.y2 && !one.y2 && !play('raw').y2);
  const crossings = (y) => y.slice(1000, 25000).reduce((n, x, i, a) => n + (i && a[i - 1] < 0 && x >= 0 ? 1 : 0), 0);
  assert.ok(Math.abs(crossings(both.y) - 220) <= 2 && Math.abs(crossings(both.y2) - 330) <= 2, `${crossings(both.y)} ${crossings(both.y2)}`);
  assert.deepEqual(both.y, one.y);
  const up = play('twoSides', 72);
  for (const [y, hz] of [[up.y, 880], [up.y2, 1320]]) assert.ok(Math.abs(crossings(y) - (hz * (Math.min(25000, y.length) - 1000)) / SR) <= 3, 'both channels are resampled alike');
});

// ---------- the rebuilt recordings ----------
const HQ = ['grand', 'parlor', 'harp', 'cello', 'stringsection', 'flute', 'chamberorgan'];
const zonesOf = (name) => JSON.parse(readFileSync(new URL('../samples/index.json', import.meta.url))).instruments[name].zones;
const noteOf = (name, note, vel, secs) => { const s = new Sound(rng(3)); sample(name)(s, { note, hz: 440 * 2 ** ((note - 69) / 12), vel, secs, take: 0 }); return bounce(s.layers); };
const levelDb = ({ L, R }, from, to) => { let p = 0; const a = Math.round(from * SR), b = Math.min(L.length, Math.round(to * SR)); for (let i = a; i < b; i++) p += L[i] ** 2 + R[i] ** 2; return 10 * Math.log10(p / Math.max(1, b - a) + 1e-15); };
test('rebuilt recordings keep their highs: 32 kHz or more from C3 up', () => {
  for (const name of HQ) for (const z of zonesOf(name)) assert.ok((z.rate ?? 44100) >= (z.root >= 48 ? 32000 : 22050), `${name} ${z.root}: ${z.rate}`);
});
test('pianos ring past 6 s when held and stop gently', () => {
  for (const name of ['grand', 'parlor']) {
    const held = noteOf(name, 60, 0.8, 8), short = noteOf(name, 60, 0.8, 0.5);
    assert.ok(held.L.length / SR > 5.5, `${name} ${held.L.length / SR}`);
    const drop = levelDb(short, 0.4, 0.5) - levelDb(short, 0.6, 0.7); assert.ok(drop > 2 && drop < 14, `${name} damper ${drop}`);
  }
});
test('held notes loop without a step in level', () => {
  for (const name of ['cello', 'stringsection', 'flute', 'chamberorgan']) for (const z of zonesOf(name)) {
    assert.ok(z.loop, name); const rate = z.rate ?? 44100, seam = z.loop[1] / rate; assert.ok((z.loop[1] - z.loop[0]) / rate > 2.5, `${name} ${z.root}`);
    const y = noteOf(name, z.root, z.vhi, seam + 1.5), step = Math.abs(levelDb(y, seam - 0.4, seam) - levelDb(y, seam, seam + 0.4)); assert.ok(step < 2, `${name} ${z.root}: ${step.toFixed(2)} dB`);
  }
});
test('crossing from the soft layer to the loud one is not a jump', () => {
  for (const name of HQ) for (const edge of new Set(zonesOf(name).map((z) => z.vhi).filter((v) => v < 1))) for (const note of [48, 60, 72]) {
    const step = Math.abs(levelDb(noteOf(name, note, edge + 0.01, 1), 0, 1) - levelDb(noteOf(name, note, edge - 0.01, 1), 0, 1)); assert.ok(step < 6, `${name} ${note} at ${edge}: ${step.toFixed(2)} dB`);
  }
});
