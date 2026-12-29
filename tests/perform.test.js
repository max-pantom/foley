// Performance feel: tempo, drift, arc, part methods, section fades and spaces. Numbers are measured, not listened to.
import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/samples-node.js';
import { loadSamples } from '../src/samples.js';
import { jam } from '../src/jam.js';
await loadSamples(['stringsection']);
import { compileSong } from '../src/lang.js';
import { curve } from '../src/pattern.js';
import { tempoMap, driftAt, DRIFT } from '../src/perform.js';
import { brightness } from '../src/measure.js';
import { SR } from '../src/dsp.js';

const db = (x) => 20 * Math.log10(x + 1e-12);
const rms = ({ L, R }, from = 0, to = L.length / SR) => { let s = 0, n = 0; for (let i = Math.round(from * SR); i < Math.min(L.length, Math.round(to * SR)); i++, n++) s += L[i] ** 2 + R[i] ** 2; return db(Math.sqrt(s / (2 * n))); };
const thrown = (f) => { try { f(); } catch (e) { return e.message; } assert.fail('nothing was thrown'); };
const one = (code, options = {}, from = 0, to = 1) => jam({ bpm: 120, human: 0, ...options }, code).query(from, to); // one bar is 2 s

/** The worst difference, in dB under the peak, between one-bar windows laid end to end and the whole render. */
function seams(clip, bars = clip.bars) {
  const whole = clip.renderBars(0, bars).master, n = whole.L.length + SR, sum = [new Float32Array(n), new Float32Array(n)];
  for (let b = 0; b < bars; b++) {
    const w = clip.renderBars(b, b + 1).master, at = Math.round(clip.timeOf(b) * SR);
    for (const [k, c] of [[0, 'L'], [1, 'R']]) for (let i = 0; i < w[c].length; i++) { if (at + i < n) sum[k][at + i] += w[c][i]; else assert.ok(Math.abs(w[c][i]) < 1e-4, 'a window rings past the whole'); }
  }
  let off = 0, top = 0;
  for (const [k, c] of [[0, 'L'], [1, 'R']]) for (let i = 0; i < n; i++) { off = Math.max(off, Math.abs(sum[k][i] - (whole[c][i] || 0))); top = Math.max(top, Math.abs(whole[c][i] || 0)); }
  return db(off / top);
}

const everything = (j) => {
  j.section('a', { bars: 2, fade: 1 }, (j) => {
    j.play('pad', '<Cm9 [Abmaj7 G7]>').legato(0.7).swell(0.6);
    j.play('felt', '<Cm9 [Abmaj7 G7]>').roll(80).behind(12).space('cathedral');
    j.play('lead', '1 3 5 8').pedal().glide(0.05).echo(2, 3 / 16);
  });
  j.section('b', { bars: 2, fade: 1 }, (j) => {
    j.play('pad', '<Fm9 G7>').legato(0.7);
    j.play('kick', 'x*4').duck('pad', 0.4);
    j.play('hat', 'x*16').behind(-8).space('plate');
    j.play('upright', '1 ~ 5 ~').space({ type: 'room', wet: 0.2 }).roll(-30);
  });
};
const all = { bpm: 200, key: 'C minor', seed: 9, space: 'stage', drift: 1, rubato: 1, arc: { tension: [0.2, 0.9], density: curve(0.3, 0.8, 4), brightness: [0.3, 0.7] } };

test('windows laid end to end equal the full render with every feature on, ending or looping', () => {
  for (const options of [{ ...all, ritard: 2 }, all]) {
    const clip = jam(options, everything);
    assert.equal(clip.loop, !options.ritard);
    assert.ok(clip.query(0, 4).some((e) => e.t < clip.timeOf(e.bar) - 0.004), 'some notes should come in early');
    const off = seams(clip);
    assert.ok(off < -80, `they differ by ${off.toFixed(1)} dB`);
    if (options.ritard) assert.ok(clip.peak <= -1);
  }
});

test('the same seed gives the same performance, another seed another', () => {
  const get = (seed) => { const c = jam({ ...all, seed }, everything); return { events: JSON.stringify(c.query(0, 4)), audio: c.renderBars(1, 2).master.L }; };
  const a = get(3), b = get(3), c = get(4);
  assert.equal(a.events, b.events); assert.deepEqual(a.audio, b.audio); assert.notEqual(a.events, c.events);
});

test('drift 0 is exactly the grid, drift 1 stays within its range, and it follows human', () => {
  const code = (j) => { j.play('lead', '1*8'); j.play('kick', 'x*8'); };
  const strays = (options) => { const c = jam({ bpm: 120, bars: 32, ...options }, code); return c.query(0, 32).map((e) => ({ drum: e.drum, by: e.t - c.timeOf(e.bar) })); };
  assert.ok(strays({ drift: 0, human: 1 }).every((x) => x.by === 0));
  assert.ok(strays({ human: 0 }).every((x) => x.by === 0));
  const full = strays({ drift: 1 }), worst = (drum) => Math.max(...full.filter((x) => x.drum === drum && x.by !== 0).map((x) => Math.abs(x.by)));
  assert.ok(worst(false) <= DRIFT + 1e-9 && worst(false) > 0.005, `${worst(false)}`);
  assert.ok(worst(true) <= 0.6 * DRIFT + 1e-9 && worst(true) > 0.003, `${worst(true)}`);
  assert.ok(full.some((x) => x.by < -0.002) && full.some((x) => x.by > 0.002));
  assert.deepEqual(strays({ human: 0.5 }), strays({ human: 0, drift: 0.5 }).map((x) => x));
  for (let i = 0; i < 500; i++) assert.ok(Math.abs(driftAt(i, i * 7, i / 16, 1)) <= DRIFT);
});

test('roll spreads a chord low to high, or high to low, over the time given', () => {
  const chord = (ms) => one((j) => j.play('keys', 'Cmaj7').roll(ms)).sort((a, b) => a.t - b.t);
  for (const [ms, sign] of [[90, 1], [-90, -1]]) {
    const notes = chord(ms);
    notes.slice(1).forEach((e, i) => assert.ok((e.note - notes[i].note) * sign > 0));
    assert.ok(Math.abs(notes.at(-1).t - notes[0].t - 0.09) < 1e-9);
  }
  assert.equal(Math.min(...one((j) => j.play('keys', 'Cmaj7').behind(40)).map((e) => e.t)), 0.04);
});

test('pedal holds notes to the next chord change or the bar line', () => {
  const lead = (pedal) => one((j) => { j.play('pad', '[Cmaj7 G7]'); j.play('lead', '1 3 5 3').pedal(pedal); }).filter((e) => e.part === 'lead');
  assert.deepEqual(lead(true).map((e) => +(e.t + e.secs).toFixed(3)), [1, 1, 2, 2]);
  assert.ok(lead(false).every((e) => e.secs < 0.5));
});

test('legato overlaps consecutive notes, also across the bar line', () => {
  const get = (x) => one((j) => j.play('lead', '1 3 5 8').legato(x), {}, 0, 2);
  const a = get(0), b = get(1), over = (list, i) => list[i].t + list[i].secs - list[i + 1].t;
  for (let i = 0; i < 7; i++) { assert.ok(over(a, i) < 0); assert.ok(Math.abs(over(b, i) - 0.2) < 1e-6, `note ${i}: ${over(b, i)}`); }
});

test('rubato and ritard bend the tempo, and timeOf and barOf stay exact inverses', () => {
  const changes = [{ at: 4, bpm: 70, over: 2 }, { at: 10, bpm: 130, over: 0 }];
  for (const more of [{ rubato: 1 }, { ritard: 4 }, { rubato: 0.6, ritard: 3, wraps: true }]) {
    const m = tempoMap(100, changes, 4, { total: 16, seed: 5, ...more });
    for (let bar = 0; bar <= 40; bar += 0.137) assert.ok(Math.abs(m.barOf(m.timeOf(bar)) - bar) < 1e-9, `bar ${bar}`);
    for (let s = 0; s < 80; s += 0.77) assert.ok(Math.abs(m.timeOf(m.barOf(s)) - s) < 1e-9);
    for (let bar = 0, was = 0; bar < 40; bar += 0.25) { const t = m.timeOf(bar + 0.25); assert.ok(t > was); was = t; }
  }
  const c = jam({ bpm: 120, bars: 8, human: 0, ritard: 2 }, (j) => j.play('lead', '1*4'));
  const len = (b) => c.timeOf(b + 1) - c.timeOf(b);
  assert.equal(c.loop, false); assert.ok(Math.abs(len(2) - 2) < 1e-9); assert.ok(len(6) > 2.1 && len(7) > len(6) + 0.2, `${len(6)} ${len(7)}`);
  const r = jam({ bpm: 120, bars: 8, human: 0, rubato: 1 }, (j) => j.play('lead', '1*4'));
  const lengths = [0, 0.5, 1, 1.5, 2].map((b) => r.timeOf(b + 0.5) - r.timeOf(b));
  assert.ok(Math.max(...lengths) - Math.min(...lengths) > 0.02, `${lengths}`); assert.ok(Math.abs(r.timeOf(8) - 16) < 0.3, `${r.timeOf(8)}`);
  assert.match(thrown(() => jam({ loop: true, ritard: 2 }, (j) => j.play('lead', '1'))), /ritard/);
});

test('arc: tension is about 10 dB, density 0.5 changes nothing, brightness moves the colour', () => {
  const pad = (arc) => jam({ bpm: 120, bars: 1, human: 0, arc }, (j) => j.play('pad', '<Cm9>')).renderBars(0, 1).master;
  const range = rms(pad({ tension: 1 })) - rms(pad({ tension: 0 }));
  assert.ok(range > 8.5 && range < 12, `${range.toFixed(1)} dB`);
  assert.deepEqual(pad({ tension: 0.5, density: 0.5, brightness: 0.5 }).L, pad(undefined).L);
  const hats = (density) => one((j) => j.play('hat', 'x*16'), { arc: density === undefined ? {} : { density } }, 0, 8).length;
  assert.equal(hats(0.5), hats(undefined)); assert.equal(hats(1), 128); assert.equal(hats(0), 32); // the beats always play
  assert.ok(hats(0.25) > 55 && hats(0.25) < 105, `${hats(0.25)}`);
  const lit = (b, f = (p) => p) => { const y = jam({ bpm: 120, bars: 1, human: 0, arc: { brightness: b } }, (j) => f(j.play('supersaw', 'C4'))).renderBars(0, 1).master; return brightness(y, { from: 0.1, secs: 1.5 }); };
  assert.ok(lit(0) < lit(0.5) * 0.7); assert.ok(lit(0.8, (p) => p.lowpass(900)) > lit(0.5, (p) => p.lowpass(900)) * 1.3);
  const swell = one((j) => j.play('lead', '1*4'), { bars: 4, arc: { tension: [0, 1] } }, 0, 4);
  assert.ok(swell.at(-1).vel > swell[0].vel * 1.2);
});

test('swell grows to the middle of a note', () => {
  const y = jam({ bpm: 60, bars: 1, human: 0, room: 0 }, (j) => j.play('pad', 'C4').swell(1)).renderBars(0, 1).master;
  assert.ok(rms(y, 1.6, 2.2) - rms(y, 0.1, 0.4) > 6);
});

test('a section fade softens a jump of more than 10 dB to under 6 at the seam', () => {
  const two = (fade) => jam({ bpm: 120, human: 0, end: true }, (j) => {
    j.section('quiet', { bars: 4 }, (j) => j.play('pad', 'C3').gain(-14));
    j.section('loud', { bars: 4, fade }, (j) => { j.play('pad', 'C3').gain(-14); j.play('supersaw', '<Cm9>').gain(4); });
  }).renderBars(0, 8).master;
  const jump = (y) => rms(y, 8, 9) - rms(y, 7, 8);
  assert.ok(jump(two(0)) > 10, `${jump(two(0)).toFixed(1)} dB without`);
  assert.ok(jump(two(2)) < 6, `${jump(two(2)).toFixed(1)} dB with`);
  assert.ok(rms(two(2), 12, 14) - rms(two(0), 12, 14) > -0.5, 'after the fade it is all there');
});

test('spaces: a longer space rings longer, sustained parts get more of it unasked, and a hall window is quick', () => {
  const note = (options, f = (p) => p) => jam({ bpm: 120, bars: 1, human: 0, ...options }, (j) => f(j.play('stringsection', 'C4'))).renderBars(0, 1).master;
  const tail = (y) => rms(y, 3.5, 4.5);
  assert.ok(tail(note({ space: 'cathedral' })) > tail(note({ space: 'stage' })) + 6);
  assert.ok(tail(note({ space: 'stage' }, (p) => p.space('cathedral'))) > tail(note({ space: 'stage' })) + 6);
  const pad = (options) => jam({ bpm: 120, bars: 1, human: 0, ...options }, (j) => j.play('pad', 'C4')).renderBars(0, 1).master;
  assert.ok(tail(pad({ space: 'stage' })) > tail(pad({ space: 'stage', room: 0.12 })) + 4);
  const clip = jam({ ...all, space: 'hall' }, everything);
  clip.renderBars(1, 2);
  let best = Infinity; for (let i = 0; i < 2; i++) { clip.renderBars(2, 3); const t = performance.now(); clip.renderBars(1, 2); best = Math.min(best, performance.now() - t); }
  assert.ok(best < 600, `${best.toFixed(0)} ms`); // the aim is 300 on a quiet machine
});

test('master: gentle unless asked, and the windows are never mastered', () => {
  const make = (master) => jam({ bpm: 120, bars: 1, human: 0, master }, (j) => j.play('pad', '<Cm9>'));
  assert.deepEqual(make(undefined).L, make('gentle').L); assert.notDeepEqual(make('none').L, make('film').L);
  assert.deepEqual(make('film').renderBars(0, 1).master.L, make('none').renderBars(0, 1).master.L);
});

test('song code reaches every feature', () => {
  const clip = compileSong(`
    tempo(150)
    key('C minor')
    space('stage')
    master('film')
    human(0.5)
    drift(1)
    rubato(0.5)
    ritard(2)
    arc({ tension: [0.2, 0.9], density: 0.4, brightness: curve(0.3, 0.7, 4) })
    let space2 = note('<C4 G4>')
    section('a', { bars: 4, fade: 1 }, () => {
      lead: space2.voice('pad').space('cathedral').behind(10).roll(40).pedal().legato(0.5).swell(0.4)
    })
  `);
  assert.equal(clip.options.space, 'stage'); assert.equal(clip.options.master, 'film'); assert.equal(clip.options.ritard, 2);
  assert.equal(clip.loop, false);
  const [e] = clip.query();
  assert.deepEqual(['behind', 'roll', 'legato', 'swell'].map((k) => e.mods[k]), [10, 40, 0.5, 0.4]);
  assert.ok(clip.timeOf(4) - clip.timeOf(3) > clip.timeOf(1) + 0.2);
  assert.ok(clip.L.some((x) => x !== 0));
  const j = jam({ bars: 4, human: 0 }, (j) => { j.space('hall'); j.master('none'); j.human(1); j.drift(1); j.rubato(1); j.ritard(1); j.arc({ tension: 1 }); j.play('lead', '1*4'); });
  assert.equal(j.loop, false); assert.ok(j.query().some((x) => x.t !== j.timeOf(x.bar)));
  assert.ok(compileSong("bars(1)\nmaster(add(12))\nlead: note('C4')").query()[0].note === 72, 'master(fn) still changes every track');
});

test('unknown names say what the choices are', () => {
  const lead = (j) => j.play('lead', '1');
  for (const [f, list] of [
    [() => jam({ space: 'barn' }, lead), /barn.*(?=.*chamber)(?=.*cathedral)(?=.*room)/s],
    [() => jam({}, (j) => j.play('lead', '1').space('barn')), /barn.*cathedral/s],
    [() => jam({ master: 'huge' }, lead), /huge.*(?=.*gentle)(?=.*film)/s],
    [() => jam({}, (j) => { j.master('huge'); lead(j); }), /huge.*gentle/s],
    [() => jam({ arc: { mood: 1 } }, lead), /mood.*(?=.*tension)(?=.*density)/s],
    [() => compileSong("arc({ tension: 3 })\nlead: note('C4')"), /tension goes from 0 to 1/],
    [() => jam({}, (j) => j.section('a', { bars: 1, fde: 1 }, lead)), /fde.*fade/s],
    [() => jam({}, (j) => j.play('lead', '1').behnd(3)), /behnd.*behind/s],
    [() => jam({}, (j) => j.play('lead', '1').roll(9999)), /\.roll\(\) goes from -500 to 500/],
  ]) assert.match(thrown(f), list);
});

test('Studio can cancel a pre-roll and restart its attack exactly once at the seam', () => {
  const clip = jam({ bars: 3, bpm: 120, human: 0, room: 0 }, j => {
    j.master('film');
    j.play('kick', '<~ x ~>').behind(-40);
  });
  assert.equal(clip.master, 'film');
  const old = clip.renderBars(0, 1, { nominal: true });
  assert.ok(!old.master.L.some(Boolean));
  assert.ok(clip.renderBars(0, 1).master.L.some(Boolean));
  const ahead = clip.renderBars(1, 2, { nominal: true });
  assert.equal(ahead.fromSeconds, 1.96);
  const entry = clip.renderBars(1, 2, { pickup: true, nominal: true });
  assert.equal(entry.fromSeconds, 2);
  assert.ok(entry.master.L.slice(0, 480).some(Boolean));
  assert.deepEqual(entry.master.L, clip.renderBars(1, 2, { pickup: true }).master.L);
  assert.ok(!clip.renderBars(1, 2).master.L.some(Boolean));
});
