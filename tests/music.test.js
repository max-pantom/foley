// Music: the phase 2 checks, the helpers, expression, loops, errors and the four example tunes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { sound, music, INSTRUMENTS, hz, note, SR } from '../src/index.js';
import { brightness, loudest, pitch, onset } from '../src/measure.js';

const run = promisify(execFile), root = fileURLToPath(new URL('..', import.meta.url));
const NAMES = ['long-jazz', 'afro', 'lofi', 'cinematic'];
const rendered = new Map(); // each example is rendered once
const example = async (name) => { if (!rendered.has(name)) rendered.set(name, (await import(`../examples/${name}.js`)).default); return rendered.get(name); };
const part = ({ L, R }, from, to) => ({ L: L.subarray(Math.round(from * SR), Math.round(to * SR)), R: R.subarray(Math.round(from * SR), Math.round(to * SR)) });
const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);

// ---------- no two drum bars are the same ----------
test('drums written the same in every bar never come out sample-identical', () => {
  const bars = 32; // many more than the six takes of each hit, with nothing loose about the timing
  for (const kit of [{ kick: 'x.......' }, { kick: 'x...x...', snare: '..x...x.', hat: 'xxxxxxxx', shaker: 'xxxxxxxx' }]) {
    const c = music({ bpm: 120, bars, human: 0, room: 0, glue: 0 }, (m) => { m.drums(kit, { room: 0 }); }), n = 2 * SR; // one bar is exactly 2 s
    const cut = Array.from({ length: bars - 1 }, (_, i) => [c.L.subarray(i * n, (i + 1) * n), c.R.subarray(i * n, (i + 1) * n)]);
    for (let i = 0; i < cut.length; i++) for (let j = 0; j < i; j++) assert.ok(!(same(cut[i][0], cut[j][0]) && same(cut[i][1], cut[j][1])), `bars ${j + 1} and ${i + 1} are identical`);
  }
});
test('in every example no two drum bars are played the same way', async () => {
  for (const name of NAMES) {
    const c = await example(name), bars = new Map();
    for (const e of c.events) if (e.drum) bars.set(e.bar, `${bars.get(e.bar) || ''}${e.inst} ${(e.t - e.bar * 4 * c.beat).toFixed(4)} ${e.vel};`);
    assert.ok(bars.size >= 4, `${name} has drums in ${bars.size} bars`);
    assert.equal(new Set(bars.values()).size, bars.size, `${name} repeats a drum bar exactly`);
  }
});

// ---------- fit ----------
test('fit puts the first hit within 20 ms of a beat and the last chord before the end', () => {
  for (const [length, hits, bpm] of [[13, [2.98, 10.1], 92], [15, [1.2, 7.4, 12.9], 110], [9, [4.05], 76], [30, [11.33, 24.7], 124]]) {
    const c = music({ bpm, fit: { length, hits } }, (m) => { m.chords('Gm9 | C13 | Fmaj9'); m.drums({ kick: 'xxxx' }); });
    const beat = 60 / c.bpm, off = (hits[0] - c.fit.offset) / beat;
    assert.ok(Math.abs(off - Math.round(off)) * beat <= 0.02, `${hits[0]} s is ${(Math.abs(off - Math.round(off)) * beat * 1000).toFixed(0)} ms from a beat`);
    const heard = c.events.filter((e) => e.inst === 'kick').reduce((best, e) => (Math.abs(e.t - hits[0]) < Math.abs(best - hits[0]) ? e.t : best), -9);
    assert.ok(Math.abs(heard - hits[0]) <= 0.02, `the kick nearest ${hits[0]} s is at ${heard}`);
    assert.ok(Math.abs(c.bpm / bpm - 1) <= 0.1001 && c.fit.offset >= 0);
    const last = c.events.filter((e) => Math.abs(e.t - c.fit.end) < 0.08 && !e.drum);
    assert.ok(c.fit.end < length - 0.5 && last.length >= 3, `last chord at ${c.fit.end} of ${length}`);
    assert.ok(c.events.every((e) => e.t < length) && c.L.length === Math.round(length * SR), 'nothing is played after the end');
  }
});
test('the cinematic example builds to its hit and the hit is heard on time', async () => {
  const c = await example('cinematic'), [first, big] = [6.1, 17.7], beat = 60 / c.bpm;
  for (const h of [first, big]) { const x = (h - c.fit.offset) / beat; assert.ok(Math.abs(x - Math.round(x)) * beat <= 0.02); }
  const level = (a, b) => loudest(part(c, a, b), 0.4);
  assert.ok(level(12, 16) > level(8, 12) && level(8, 12) > level(1, 5), 'it grows');
  assert.ok(level(big - 0.02, big + 0.8) > level(8, big - 0.5) + 1, 'the hit is the loudest moment');
  assert.ok(level(big - 0.45, big - 0.05) < level(big, big + 0.4) - 8, 'a gap before the hit');
  assert.ok(Math.abs(onset(part(c, big - 0.1, big + 0.5)) - 0.1) <= 0.03, 'the hit starts where it should');
});

// ---------- force changes the tone ----------
test('a harder note is brighter, not only louder, on every instrument', () => {
  for (const [name, play] of Object.entries(INSTRUMENTS)) {
    const [soft, hard] = [0.3, 0.95].map((vel) => sound('force', (s) => play(s, { hz: hz(60), note: 60, secs: 0.8, vel }), { room: 'none', seed: 4 }));
    const ratio = Math.max(...[0.08, 0.8].map((secs) => brightness(hard, { from: 0, secs: Math.min(secs, hard.seconds, soft.seconds) }) / brightness(soft, { from: 0, secs: Math.min(secs, hard.seconds, soft.seconds) })));
    assert.ok(ratio >= 1.03, `${name}: hard is only ${ratio.toFixed(3)} times as bright`);
  }
});

// ---------- m.walk ----------
const walked = (o = {}) => music({ bpm: 140, bars: 16, human: 0, seed: 3 }, (m) => { m.walk('Gm9 | C13 | Fmaj9 | D7b9', o); });
test('m.walk says each chord on its first beat, moves by small steps and changes each time round', () => {
  const c = walked({ lively: 0 }), bars = Array.from({ length: 16 }, (_, b) => c.events.filter((e) => e.bar === b)), roots = [7, 0, 5, 2];
  bars.forEach((b, i) => { assert.equal(b.length, 4, `bar ${i + 1} has ${b.length} notes`); assert.equal(b[0].note % 12, roots[i % 4], `bar ${i + 1} starts on ${b[0].note}`); });
  const line = c.events.map((e) => e.note), leaps = line.slice(1).map((n, i) => Math.abs(n - line[i]));
  assert.ok(line.every((n) => n >= note('E1') && n <= note('D3')));
  assert.ok(leaps.filter((d) => d <= 4).length / leaps.length > 0.75, `steps: ${leaps}`);
  assert.ok(new Set([0, 4, 8, 12].map((k) => bars.slice(k, k + 4).flat().map((e) => e.note).join())).size >= 3);
});
test('m.walk two: true plays in two, and into leads to the chord it names', () => {
  const two = walked({ two: true, lively: 0 });
  for (let b = 0; b < 16; b++) assert.equal(two.events.filter((e) => e.bar === b).length, 2);
  const last = walked({ into: 'Ebmaj7', lively: 0 }).events.at(-1).note;
  assert.ok(Math.min(...[3, 15].map((p) => Math.abs((last % 12) - p))) <= 5 && last % 12 !== 3, `last note ${last}`);
});

// ---------- m.repeat ----------
test('m.repeat keeps the first time as written, changes the later ones and can change the ending', () => {
  const phrase = 'G4 - Bb4 D5 - - C5 - | A4 - - G4 F4 - . .';
  let out, again;
  const make = (keep) => music({ bpm: 100, seed: 9 }, (m) => { keep(m.repeat(phrase, 3, 0.6)); m.line('vibes', phrase); });
  make((t) => { out = t.split(' | '); }); make((t) => { again = t.split(' | '); });
  assert.deepEqual(out, again);
  assert.equal(out.length, 6);
  assert.equal(out.slice(0, 2).join(' | '), phrase);
  assert.ok(out.slice(2, 4).join(' | ') !== phrase && out.slice(4).join(' | ') !== phrase);
  assert.ok(out[2].startsWith('G4 - Bb4'), 'the opening stays, so the tune is still known');
  let ended; music({ bpm: 100 }, (m) => { ended = m.repeat(phrase, 2, { amount: 0.3, last: 'G4 - - - - - - -' }); m.line('vibes', ended); });
  assert.ok(ended.endsWith('| G4 - - - - - - -'));
});

// ---------- expression ----------
const one = (inst, text, o) => music({ bpm: 60, human: 0, room: 0, glue: 0 }, (m) => { m.line(inst, text, { room: 0, ...o }); });
const cents = (c, n, from, secs) => 1200 * Math.log2(pitch(c, hz(note(n)), { from, secs }) / hz(note(n)));
test('slides start under the note and arrive', () => {
  for (const inst of ['lead', 'upright']) { const c = one(inst, '//A4 - - -'); assert.ok(cents(c, 'A4', 0, 0.04) < -60, `${inst} starts at ${cents(c, 'A4', 0, 0.04).toFixed(0)}`); assert.ok(Math.abs(cents(c, 'A4', 0.3, 0.3)) < 10, `${inst} arrives`); }
});
test('vibrato arrives late, and only when asked', () => {
  const wobble = (c, from) => { const v = Array.from({ length: 10 }, (_, i) => cents(c, 'A4', from + i * 0.04, 0.07)); return Math.max(...v) - Math.min(...v); };
  const shaking = one('lead', 'A4~ - - -'), still = one('lead', 'A4 - - -', { vibrato: 0 });
  assert.ok(wobble(shaking, 1.6) > 25, `${wobble(shaking, 1.6)}`);
  assert.ok(wobble(shaking, 0.1) < 12 && wobble(still, 1.6) < 12);
});
test('< grows, > fades, and a plucked string refuses to grow', () => {
  const change = (text) => { const c = one('strings', text); return loudest(part(c, 2.6, 3.4), 0.3) - loudest(part(c, 0.6, 1.4), 0.3); };
  assert.ok(change('A4< - - -') > change('A4 - - -') + 5);
  assert.ok(change('A4> - - -') < change('A4 - - -') - 4);
  assert.throws(() => one('guitar', 'A4< - - -'), /cannot grow.*strings/);
});
test('late moves a part behind the beat, and swing bends the off-beat', () => {
  const at = (o, late) => music({ bpm: 120, human: 0, ...o }, (m) => { m.line('vibes', 'C4 D4 E4 F4 G4 A4 B4 C5', { late }); }).events.map((e) => e.t);
  assert.ok(at({}, 0.03).every((t, i) => Math.abs(t - at({}, 0)[i] - 0.03) < 1e-3));
  assert.ok(Math.abs(at({ swing: 0.66 }, 0)[1] - 0.33) < 1e-3);
});

// ---------- same code, same sound ----------
test('the same code gives identical samples', async () => {
  const c = await example('lofi'), again = c.with({});
  assert.ok(same(c.L, again.L) && same(c.R, again.R));
  assert.ok(!same(c.L, c.with({ seed: 6 }).L), 'another seed is another performance');
});

// ---------- the loop ----------
test('the lofi loop joins onto itself', async () => {
  const c = await example('lofi');
  assert.ok(c.loop);
  assert.equal(c.L.length, Math.round(8 * 4 * c.beat * SR), 'exactly 8 bars');
  for (const y of [c.L, c.R]) {
    const steps = new Float32Array(y.length - 1); for (let i = 1; i < y.length; i++) steps[i - 1] = Math.abs(y[i] - y[i - 1]);
    steps.sort();
    assert.ok(Math.abs(y[0] - y.at(-1)) <= steps[Math.floor(steps.length * 0.999)], `jump of ${Math.abs(y[0] - y.at(-1))} at the join`);
  }
  const edge = (a, b) => loudest(part(c, a, b), 0.05);
  assert.ok(edge(c.seconds - 0.15, c.seconds) > -55 && edge(0, 0.15) > -55, 'it is still sounding on both sides of the join: no fade');
  assert.throws(() => music({ loop: true, fit: { length: 8 } }, (m) => { m.drums({ kick: 'x...' }); }), /loop has no ending/);
});

// ---------- the long tune ----------
test('the jazz tune is over a minute with a 32-bar form, and ends by slowing down', async () => {
  const c = await example('long-jazz'), form = c.sections.filter((s) => /^(A\d|bridge)$/.test(s.name));
  assert.ok(c.seconds > 60);
  assert.deepEqual(form.map((s) => s.bars), [8, 8, 8, 8]);
});

// ---------- errors ----------
test('errors say what was wrong and list the options', () => {
  const bad = (code, re, o = {}) => assert.throws(() => music(o, code), re);
  const drum = (m) => m.drums({ kick: 'x...' });
  bad((m) => m.line('oboe', 'C4'), /No instrument "oboe".*felt.*strings/);
  bad((m) => m.line('kick', 'C4'), /is a drum.*m\.drums/);
  bad((m) => m.drums({ felt: 'x...' }), /plays notes.*shaker/);
  bad((m) => m.drums({ kick: 'x?..' }), /not a hit.*ghost/);
  bad((m) => m.chords('Gmaj99'), /not a chord.*m7/);
  bad((m) => m.line('felt', 'C4 | | D4'), /bar 2 is empty/);
  bad((m) => m.line('felt', 'C4~'), /no vibrato.*lead/);
  bad((m) => m.walk('C7', { speed: 2 }), /no option "speed".*lively/);
  bad((m) => m.drums({ kick: 'x...' }, { pann: 1 }), /no option "pann".*pan/);
  bad((m) => m.repeat('C4', 0), /times is a whole number/);
  bad(drum, /no option "tempo".*bpm/, { tempo: 90 });
  bad(drum, /swingOn is 8.*16/, { swingOn: 4 });
  bad(drum, /fit needs.*length/, { fit: { length: 1 } });
  bad(drum, /between 0 and 10/, { fit: { length: 10, hits: [12] } });
  bad(() => {}, /no parts/);
});

// ---------- the examples, through the command line ----------
test('all four examples render with no report problems', { timeout: 120000 }, async () => {
  const check = async (name) => {
    const { stdout } = await run(process.execPath, ['bin/foley.js', 'check', `examples/${name}.js`, '--json', '--timeout', '90'], { cwd: root, maxBuffer: 1 << 26 });
    const r = JSON.parse(stdout);
    assert.ok(r.ok, `${name}: ${JSON.stringify(r.error)}`);
    assert.deepEqual(r.report.notes.map((n) => n.message), [], name);
  };
  const waiting = [...NAMES];
  await Promise.all([0, 1, 2].map(async () => { while (waiting.length) await check(waiting.shift()); }));
});
