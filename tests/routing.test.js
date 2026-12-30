// Effects on parts and buses, moving values, patches in songs, accents and slides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { jam, compileSong, points, lfo, signal, sine, curve, delay, reverb, comp, dist, eq, FX, SR } from '../src/index.js';
import * as effects from '../src/fx.js';
import { brightness } from '../src/measure.js';

const RATE = SR;
const diff = (a, b) => { let d = 0; for (let i = 0; i < Math.max(a.length, b.length); i++) d = Math.max(d, Math.abs((a[i] || 0) - (b[i] || 0))); return d; };
const peak = (y) => y.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
function laidEndToEnd(clip, bars, options) { // every bar rendered alone, put where it says it goes
  const windows = Array.from({ length: bars }, (_, b) => clip.renderBars(b, b + 1, options));
  const at = windows.map((w, b) => Math.round((w.fromSeconds ?? clip.timeOf(b)) * RATE));
  const n = Math.max(...windows.map((w, b) => at[b] + w.master.L.length)), L = new Float32Array(n), R = new Float32Array(n);
  windows.forEach((w, b) => { for (let i = 0; i < w.master.L.length; i++) { L[at[b] + i] += w.master.L[i]; R[at[b] + i] += w.master.R[i]; } });
  return { L, R };
}
const addsUp = (clip, bars, options, within = 1e-4) => {
  const whole = clip.renderBars(0, bars).master, sum = laidEndToEnd(clip, bars, options);
  assert.ok(peak(whole.L) > 0.02, 'something sounds');
  // Live windows are followed by the next bar, so what rings past the last one is compared only up to its end.
  const end = options?.nominal ? Math.round(clip.timeOf(bars) * RATE) : Infinity;
  const d = Math.max(diff(whole.L.subarray(0, end), sum.L.subarray(0, end)), diff(whole.R.subarray(0, end), sum.R.subarray(0, end)));
  assert.ok(d < within, `windows differ from the whole by ${d}`);
};

// A song with everything at once: two sections with fades, drift, ducking, pan, fader, room, a part chain that is not
// linear and one that is, a send bus, a compressed group bus keyed by the kick, and effects on the whole mix.
const busy = (more = {}, { mainfx = true, group = true, mute = [], solo = [] } = {}) => jam({ bpm: 132, human: 1, drift: 1, seed: 5, ...more }, (j) => {
  j.bus('space', reverb({ mix: 1, secs: 1.2 }));
  j.bus('drums', ...(group ? [comp({ threshold: -24, ratio: 6 })] : []));
  if (mainfx) j.mainfx(eq({ high: 3 }), comp({ threshold: -14 }));
  const mark = (name, part) => { if (mute.includes(name)) part.mute(); if (solo.includes(name)) part.solo(); };
  j.section('a', { bars: 2, fade: 1 }, (j) => {
    mark('pad', j.play('pad', '<Cm9 Fm7>').fx(dist({ amount: 0.4 }), delay({ time: 3 / 16, feedback: 0.4 })).pan(sine.slow(2)).gain(-6).room(0.6).send('space', 0.3));
    mark('kick', j.play('kick', 'x*4').to('drums').duck(['pad', 'lead'], 0.6));
  });
  j.section('b', { bars: 2, fade: 1 }, (j) => {
    mark('lead', j.play('lead', 'C5 Eb5 G5 ~').fx(delay({ time: 3 / 16, feedback: 0.5 })).send('space', lfo({ rate: 1, sync: true, range: [0.1, 0.5] })).room('<0.2 0.7>'));
    mark('snare', j.play('snare', '~ x ~ x').to('drums'));
    mark('hat', j.play('hat', 'x*8').to('drums').pan(0.4));
  });
});

test('windows laid end to end equal the full render, through chains, buses, sends, sections, ducking and drift', () => {
  const clip = busy({}, { mainfx: false }); // without it, every bus and part is windowed by its own rule
  addsUp(clip, 4);
  addsUp(clip, 4, { nominal: true }); // as the Studio plays it
});
test('a one-bar live window is quick once warm, and the second time round a loop matches too', () => {
  const clip = busy();
  clip.renderBars(0, 1, { nominal: true }); clip.renderBars(4, 5, { nominal: true });
  for (const bar of [1, 3, 5, 9]) { const t = performance.now(); clip.renderBars(bar, bar + 1, { nominal: true }); assert.ok(performance.now() - t < 300, `bar ${bar} took ${performance.now() - t} ms`); }
  const inBar = (bar) => { const w = clip.renderBars(bar, bar + 1, { nominal: true }), from = Math.round((clip.timeOf(bar) - w.fromSeconds) * RATE); return w.master.L.subarray(from, from + Math.round((clip.timeOf(1)) * RATE) - 2); };
  assert.ok(peak(inBar(5)) > 0.02);
  assert.ok(diff(inBar(5), inBar(9)) < 1e-3, `later rounds repeat the second, off by ${diff(inBar(5), inBar(9))}`);
  const pickup = clip.renderBars(1, 2, { nominal: true, pickup: true }).master.L;
  assert.ok(peak(pickup) > 0.02);
});
test('stems add up to the mix before mainfx, and a compressed bus has a stem of its own', () => {
  const plain = busy({}, { mainfx: false }), treated = busy();
  for (const [from, to] of [[2, 4]]) {
    const before = plain.renderBars(from, to), after = treated.renderBars(from, to);
    assert.deepEqual(before.parts.map((p) => p.id), ['pad', 'kick', 'lead', 'snare', 'hat', 'bus:drums']);
    for (const stems of [before.parts, after.parts]) {
      const sum = new Float32Array(before.master.L.length);
      for (const p of stems) p.L.forEach((x, i) => { if (i < sum.length) sum[i] += x; });
      assert.ok(diff(sum, before.master.L) < 1e-4, `stems are off by ${diff(sum, before.master.L)}`);
    }
    assert.ok(diff(after.master.L, before.master.L) > 0.01, 'mainfx is heard in the master');
  }
});
test('mute and solo work with buses, and only: picks the parts the mix is made of', () => {
  const all = busy().renderBars(2, 3).master.L;
  for (const [key, other] of [['solo', 'snare']]) assert.ok(diff(busy({}, { [key]: [other] }).renderBars(2, 3).master.L, all) > 0.01);
  const without = busy({}, { group: false, mainfx: false, mute: ['lead'] }).renderBars(2, 3).master.L;
  const picked = busy({}, { group: false, mainfx: false }).renderBars(2, 3, { only: ['pad', 'kick', 'snare', 'hat'] }).master.L;
  assert.ok(diff(without, picked) < 1e-6);
  const alone = busy({}, { solo: ['lead'], mainfx: false }).renderBars(2, 4);
  assert.ok(peak(alone.master.L) > 0.02);
  assert.equal(peak(alone.parts.find((p) => p.id === 'bus:drums').L), 0, 'nothing reaches the drum bus');
});
test('in a loop a delay tail comes round to the start', () => {
  const make = (fx) => jam({ bpm: 120, bars: 1, human: 0, room: 0, master: 'none' }, (j) => { const p = j.play('rim', '~ ~ ~ x'); if (fx) p.fx(...fx); });
  for (const fx of [[delay({ time: 1 / 4, feedback: 0.6 })], [delay({ time: 1 / 4, feedback: 0.6 }), dist({ amount: 0.2 })]]) {
    const clip = make(fx), head = clip.L.slice(0, RATE / 4);
    assert.ok(peak(head) > 0.01, 'the echo of beat 4 is heard on beat 1');
    assert.equal(peak(make().L.slice(0, RATE / 4)), 0);
  }
});
test('a live edit is never played from an old cache', () => {
  const song = (cutoff, feedback, bite) => compileSong(`tempo(120); bars(1); human(0)
    patch('g', { osc: [{ wave: 'saw' }], filter: { type: 'low', cutoff: ${cutoff} }, macros: { bite: 0 }, mod: [{ from: 'bite', to: 'filter.cutoff', amount: 4 }] })
    x: wave('g', 'A2 A2').set('bite', ${bite}).fx(dist({ amount: 0.2 }), delay({ feedback: ${feedback} }))`).renderBars(0, 1).master.L;
  const first = song(300, 0.3, 0);
  assert.deepEqual(song(300, 0.3, 0), first);
  for (const other of [song(900, 0.3, 0), song(300, 0.6, 0), song(300, 0.3, 1)]) assert.ok(diff(other, first) > 0.01);
});

// ---------- moving values ----------
const moving = (lo, hi) => ({ points: points([[0, lo], [1, hi]]), lfo: lfo({ rate: 2, sync: true, range: [lo, hi] }), signal: signal((bar) => lo + (hi - lo) * (((bar % 1) + 1) % 1)) });
test('points, lfo, signal and arithmetic give the numbers they say', () => {
  const p = points([[0, 200], [4, 3200, 'exp'], [6, 800], [7, 100, 'hold']]);
  assert.deepEqual([p.at(-1), p.at(0), p.at(4), p.at(5), p.at(6.5), p.at(9)], [200, 200, 3200, 2000, 800, 100]);
  assert.ok(Math.abs(p.at(2) - 800) < 1e-9);
  assert.equal(lfo({ rate: 1, sync: true, range: [0, 10] }).at(0.25), 10);
  assert.ok(Math.abs(lfo({ rate: 2, range: [0, 10] }).at(0.5, 0, (bar) => bar * 2) - 5) < 1e-9); // 2 Hz at 2 s a bar
  assert.equal(sine.mul(100).add(50).at(0.25), 150);
  assert.deepEqual(sine.mul(100).add(50).bounds, [50, 150]);
  assert.equal(points([[0, 3]]).pow(2).min(5).max(2).at(0), 5);
  assert.equal(signal((b) => b).quantize(0.5).at(1.3), 1.5);
  assert.ok(Math.abs(signal((b) => b).smooth(1).at(4) - 3.52) < 0.01);
  assert.throws(() => points([[1, 2], [0, 3]]), /bar 0 comes after bar 1/);
  assert.throws(() => lfo({ wave: 'wobbly' }), /No lfo\(\) wave "wobbly". Use: sine/);
  assert.throws(() => jam({}, (j) => j.play('pad', 'C4').lowpass(points([[0, 5]]))), /\.lowpass\(\) goes from 20 to 20000, got 5/);
  assert.throws(() => jam({ human: 0 }, (j) => j.play('pad', 'C4').lowpass(signal(() => 4))).query(0, 1), /got 4 at bar 0/);
});
const KNOBS = { force: [0.3, 0.8], gain: [-12, 0], pan: [-0.5, 0.5], width: [0.5, 1.5], attack: [0.01, 0.1], decay: [0.1, 0.5], sustain: [0.2, 0.8], release: [0.05, 0.2], length: [0.5, 1],
  lowpass: [500, 3000], highpass: [100, 500], bandpass: [300, 900], q: [0.5, 4], drive: [0, 1], crush: [6, 12], fm: [0, 2], detune: [0, 20], vibrato: [0, 0.5], tremolo: [0, 0.5], glide: [0, 0.2],
  wah: [0, 0.5], phaser: [0, 0.5], chorus: [0, 0.5], stutter: [1, 4], room: [0, 0.5], behind: [-10, 20], roll: [-20, 40], legato: [0, 0.5], swell: [0, 0.5], fast: [1, 2], slow: [1, 2], add: [0, 5], octave: [3, 4], ply: [1, 2] };
test('every knob takes points, lfo and signal', () => {
  for (const [knob, [lo, hi]] of Object.entries(KNOBS)) for (const [kind, v] of Object.entries(moving(lo, hi))) { // rendered once each, asked for by every kind
    const clip = jam({ bpm: 200, bars: 1, human: 0 }, (j) => j.play('pad', 'C4 E4')[knob](v));
    assert.ok(clip.query(0, 1).length, `${knob} with ${kind}`);
    if (kind === 'points') assert.ok(clip.renderBars(0, 1).master.L.some(Boolean), knob);
  }
  for (const v of Object.values(moving(0.2, 0.8))) jam({ bars: 2, arc: { tension: v, density: v, brightness: v } }, (j) => j.play('pad', 'C4')).renderBars(0, 1);
});
test('every number of every effect takes points, lfo and signal, and means the same as the number', () => {
  const kinds = [(d) => points([[0, d], [1, d]]), (d) => lfo({ range: [d, d] }), (d) => signal(() => d)];
  const needs = { vocode: { key: 'b' }, comp: { threshold: -30 } };
  for (const [name, { options }] of Object.entries(FX)) {
    const numbers = Object.entries(options).filter(([, [lo]]) => lo !== null);
    const render = (make) => jam({ bpm: 400, bars: 1, human: 0 }, (j) => {
      j.play('rim', 'x x').fx(effects[name]({ ...needs[name], ...Object.fromEntries(numbers.map(([k, [, , d]], i) => [k, make(d, i)])) }));
      j.play('hat', 'x', { id: 'b' });
    }).renderBars(0, 1).master.L;
    const plain = render((d) => d);
    assert.ok(diff(render((d, i) => kinds[i % 3](d)), plain) < 1e-4, `${name} with moving values`);
  }
  assert.throws(() => compileSong(`x: beat('rim', 'x').fx(delay({ feedback: points([[0, 0], [1, 2]]) }))`), /delay\.feedback goes from 0 to 0\.98, got a signal from 0 to 2/);
  assert.throws(() => compileSong(`x: beat('rim', 'x').fx(delay({ tone: sine }))`), /give the signal a range/);
});

const PATCH = { osc: [{ wave: 'saw', phase: 0 }], filter: { type: 'low', cutoff: 200 }, env: { amp: [0.005, 0.1, 1, 0.05] }, macros: { bite: 0 }, mod: [{ from: 'bite', to: 'filter.cutoff', amount: 5 }] };
const held = (f, code = 'A2') => jam({ bpm: 60, bars: 1, human: 0, room: 0, master: 'none' }, (j) => { j.patch('g', PATCH); f(j.play('g', code), j); });
const bright = (clip, at) => brightness(clip.renderBars(0, 1).master, { from: at, secs: 0.4 });
test('.set moves a patch control while a note is held, and macros can move by themselves', () => {
  const still = held(() => {}), opened = held((p) => p.set('bite', points([[0, 0], [1, 1]])));
  assert.ok(bright(opened, 3) > 1.7 * bright(opened, 0.2), `${bright(opened, 0.2)} to ${bright(opened, 3)}`);
  assert.ok(Math.abs(bright(still, 3) / bright(still, 0.2) - 1) < 0.2);
  assert.ok(bright(held((p) => p.set('filter.cutoff', points([[0, 200], [1, 6000, 'exp']]))), 3) > 1.7 * bright(still, 3));
  for (const [kind, v] of Object.entries(moving(0, 1))) {
    assert.ok(diff(held((p) => p.set('bite', v)).renderBars(0, 1).master.L, still.renderBars(0, 1).master.L) > 0.01, `.set with ${kind}`);
    const own = jam({ bpm: 60, bars: 1, human: 0 }, (j) => { j.patch('g', { ...PATCH, macros: { bite: v } }); j.play('g', 'A2'); });
    assert.ok(own.renderBars(0, 1).master.L.some(Boolean), `macro with ${kind}`);
  }
  assert.equal(opened.query(0, 1)[0].mods.bite, 0);
  assert.throws(() => held((p) => p.set('bit', 1)), /no control "bit". Did you mean "bite"\?/);
  assert.throws(() => jam({}, (j) => j.play('pad', 'C4').set('bite', 1)), /"pad" is not a patch/);
});
test('patches: moving controls and bar-synced waves add up in windows, in chains too', () => {
  const clip = jam({ bpm: 128, human: 0.6, bars: 4 }, (j) => {
    j.patch('w', { from: 'wobble' });
    j.play('w', '<F1 - F1 Ab1>*2').set('depth', points([[0, 0], [4, 3]])).fx(dist({ amount: 0.3 }));
    j.patch('line', { from: 'acid' });
    j.play('line', 'A1^ A2_ A1 C2_ | D2 - E2 G1_').set('open', lfo({ rate: 0.5, sync: true, range: [0, 2] })).fx(delay({ time: 3 / 16 }));
    j.play('reese', '<E1 G1>');
  });
  addsUp(clip, 4);
});

// ---------- accents and slides ----------
test('A1^ is an accent and A1_ slides into the next note; old marks keep their meaning', () => {
  const events = (code, inst = 'bass') => jam({ bpm: 60, bars: 1, human: 0 }, (j) => j.play(inst, code)).query(0, 1);
  const [a, b] = events('A1^ A1');
  assert.ok(a.vel > b.vel + 0.15 && a.mods.accent === 1 && !b.mods.accent);
  const [s, t] = events('A1_ C2');
  assert.ok(s.mods.slide === 1 && s.secs > t.t - s.t, 'a slid note is held into the next one');
  assert.equal(events('1^ 5_ 3^_ 1')[2].mods.slide, 1);
  assert.equal(events('A1!').length, 2); // ! still repeats
  assert.equal(events('C7', 'pad')[0].chord, 'C7'); // still a chord, not a note
  assert.throws(() => events('x_'), /"x_" is not a note/);
});
test('a patch slide is one tied voice that glides', () => {
  const sine1 = { osc: [{ wave: 'sine', phase: 0 }], env: { amp: [0.005, 0.1, 1, 0.02] }, glide: 0.1 };
  const get = (code) => jam({ bpm: 60, bars: 1, human: 0, room: 0, master: 'none' }, (j) => { j.patch('s', sine1); j.play('s', code); }).renderBars(0, 1).master.L;
  const y = get('A2_ A3'), hz = (from) => { let n = 0; for (let i = from * RATE; i < (from + 1) * RATE; i++) if (y[i - 1] <= 0 && y[i] > 0) n++; return n; };
  assert.ok(Math.abs(hz(0.5) - 110) <= 1 && Math.abs(hz(2.5) - 220) <= 1, `${hz(0.5)} Hz then ${hz(2.5)} Hz`);
  const jump = (z, at) => { let m = 0; for (let i = at * RATE - 480; i < at * RATE + 480; i++) m = Math.max(m, Math.abs(z[i] - z[i - 1])); return m; };
  const quiet = (z) => { let m = Infinity; for (let i = 1.9 * RATE; i < 2.1 * RATE; i += 480) m = Math.min(m, peak(z.subarray(i, i + 480))); return m; };
  assert.ok(quiet(y) > 0.8 * peak(y.subarray(RATE, RATE * 1.5)), 'no dip at the tie');
  assert.ok(quiet(get('A2 A3')) < 0.5 * peak(y), 'without the mark the second note starts again');
  assert.ok(jump(y, 2) < 0.05);
});

// ---------- treatments and errors ----------
test('define and use make a treatment to reuse', () => {
  const clip = compileSong(`tempo(120); bars(1)
    define('dubstab', (p, x) => p.voice('rim').fx(delay({ feedback: x })).gain(-3))
    a: note('C4').use('dubstab', 0.7)`);
  assert.equal(clip.parts[0].inst, 'rim'); assert.equal(clip.routed, true);
  assert.equal(clip.query(0, 1)[0].mods.gain, -3);
});
test('mistakes in song code point at the line and the word', () => {
  const wrong = (code, message, line, word) => {
    assert.throws(() => compileSong(code), (e) => {
      assert.match(e.message, message); assert.equal(e.line, line, e.message);
      if (word) assert.equal(code.split('\n')[line - 1].slice(e.col - 1, e.col - 1 + word.length), word, e.message);
      return true;
    });
  };
  wrong(`tempo(100)\na: note('C4').send('nowhere')`, /no bus "nowhere"/, 2, 'send');
  wrong(`bus('space', reverb())\na: note('C4').send('spice')`, /Did you mean "space"/, 2, 'send');
  wrong(`tempo(100)\n\na: note('C4')\n  .lowpass(5)`, /got 5/, 4, 'lowpass');
  wrong(`a: note('C4')\n  .fx(delay({ feedback: 2 }))`, /delay\.feedback goes from 0 to 0\.98, got 2/, 2);
  wrong(`a: note('C4').fx(delay)`, /call the effect/, 1, 'fx');
  wrong(`a: note('C4').set('bite', 1)`, /is not a patch/, 1, 'set');
  wrong(`tempo(100)\npatch('x', { osc: [{ wave: 'sawz' }] })\na: wave('x', 'C3')`, /sawz/, 2, 'patch');
  wrong(`a: note('C4').fx(comp({ key: 'kik' }))`, /no part or bus called "kik"/, 1);
  wrong(`define('z', (p) => p.lowpas(100))\na: note('C4').use('z')`, /Did you mean "lowpass"/, 1);
  wrong(`a: note('C4').use('nothing')`, /Nothing is defined as "nothing"/, 1, 'use');
  wrong(`a: note('C4').every(2, (p) => p.fx(reverb()))`, /whole part/, 1, 'every');
  wrong(`tempo(100)\na: note('C4 Q9')`, /Q9[\s\S]*at character 4/, 2);
  assert.throws(() => compileSong(`a: note('C4').fx(comp({ key: 'x' })).to('x')\nbus('x', comp({ key: 'a' }))`).renderBars(0, 1), /in a circle/);
});

test('patch:name plays the patch where an instrument has the same name, and .set says so', () => {
  const song = (voice, more = '') => compileSong(`tempo(120)\nbars(1)\nx: note('C2 E2').voice('${voice}')${more}`);
  assert.ok(song('patch:acid', ".set('filter.cutoff', 900)").L.some((x) => Math.abs(x) > 0.01));
  assert.throws(() => song('acid', ".set('filter.cutoff', 900)").L, /play "patch:acid"/);
  assert.throws(() => song('patch:nothere').L, /No instrument "patch:nothere"/);
});
test('the finished clip, made part by part to save memory, is the same mix as the windows, with keyed compressors too', () => {
  const keyed = (group) => jam({ bpm: 120, bars: 2, seed: 3, end: true, level: -32, master: 'none' }, (j) => {
    j.bus('drums', comp({ threshold: -24, ratio: 4 }));
    j.bus('glue', comp({ threshold: -30, ratio: 8, key: group ? 'drums' : 'kick' }));
    j.play('kick', 'x*4').to('drums');
    j.play('pad', '<Cm9 Fm7>').to('glue').room(0.5);
    j.play('lead', 'C5 Eb5 G5 ~').fx(delay({ time: 1 / 8, feedback: 0.4 })).send('glue', 0.3);
  });
  for (const [what, make] of [['keyed by a part', () => keyed(false)], ['keyed by a bus', () => keyed(true)], ['everything', () => busy({ loop: false, end: true, level: -32, master: 'none' })]]) {
    const whole = make(), clip = make(), y = whole.renderBars(0, whole.bars).master;
    for (const side of ['L', 'R']) {
      const a = clip[side], b = y[side], n = Math.min(a.length, b.length); let ab = 0, bb = 0;
      for (let i = 0; i < n; i++) { ab += a[i] * b[i]; bb += b[i] * b[i]; }
      const g = ab / bb, off = diff(a.subarray(0, n), b.subarray(0, n).map((x) => x * g)) / peak(a); // the finished clip is only turned up or down
      assert.ok(off < 1e-3, `${what}, ${side}: off by ${off}`);
    }
  }
});
