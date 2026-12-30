import test from 'node:test';
import assert from 'node:assert/strict';
import * as fx from '../src/fx.js';
import { SR as s, TAU, db, rng } from '../src/dsp.js';
const signal = (f, n = s) => Float32Array.from({ length: n }, (_, i) => f(i / s, i));
const tone = (hz, n = s) => signal((t) => Math.sin(TAU * hz * t), n);
const run = (kind, p, L, ctx) => fx[kind](p).process({ L }, ctx).L;
const rms = (x, a = 0, b = 1) =>
  Math.sqrt(x.subarray(Math.round(a * s), Math.round(b * s)).reduce((u, v) => u + v * v, 0) / ((b - a) * s));
function amp(x, hz, a = 0.5, b = 1) {
  let u = 0,
    v = 0;
  for (let i = Math.round(a * s); i < Math.round(b * s); i++) {
    u += x[i] * Math.sin((TAU * hz * i) / s);
    v += x[i] * Math.cos((TAU * hz * i) / s);
  }
  return (2 * Math.hypot(u, v)) / ((b - a) * s);
}
const near = (x, y, e = 0.001) => assert.ok(Math.abs(x - y) < e, x + ' expected ' + y + ' ± ' + e);
const click = signal((t, i) => +(i === 0)),
  ones = signal(() => 1);
test('echo timing, decay, successive spectral loss and ping', () => {
  const p = { time: 0.1, mix: 1, low: 0, feedback: 0.6, tone: 2000 };
  const y = run('delay', p, click);
  assert.equal(
    y.findIndex((x) => x !== 0),
    9600,
  );
  for (let m = 1; m <= 4; m++) {
    const start = m * 0.2;
    near(amp(y, 100, start, start + 0.1) * 2400, 0.6 ** (m - 1), 0.01);
    near(amp(y, 8000, start, start + 0.1) / amp(y, 100, start, start + 0.1), 0.254 ** m, 0.01);
  }
  const { L, R } = fx.delay({ ...p, ping: 1 }).process({ L: click, R: new Float32Array(s) });
  assert.ok(R[9600] > 0 && L[19200] > 0 && !L[9600]);
});
test('reverb pre-delay, gated hold and >40 dB closure', () => {
  const y = run('reverb', { pre: 0.1, mix: 1 }, click);
  assert.ok(!rms(y, 0, 0.1) && rms(y, 0.12, 0.3) > 0);
  const z = run('gated', { hold: 0.3, release: 0.08, mix: 1, secs: 5 }, click);
  assert.ok(rms(z, 0.24, 0.3) > rms(z, 0.1, 0.16) * 0.3);
  assert.ok(rms(z, 0.38, 0.5) < rms(z, 0.24, 0.3) * 0.01);
});
test('shimmer climbs two octaves with bounded feedback', () => {
  const y = run(
    'shimmer',
    { amount: 1, mix: 1, secs: 30 },
    signal((t) => (t < 0.12 ? Math.sin(TAU * 200 * t) : 0), 6 * s),
  );
  for (const [hz, a, b] of [
    [400, 0.19, 0.33],
    [800, 0.35, 0.5],
  ])
    assert.ok(amp(y, hz, a, b) > 0.005 && amp(y, hz, a, b) > amp(y, hz, 0, 0.12) * 2, hz);
  assert.ok(y.every((x) => Math.abs(x) < 10) && rms(y, 5, 6) < rms(y, 0, 1));
});
test('shelf and bell gains and high pass rejection', () => {
  for (const [k, hz] of [
    ['low', 30],
    ['mid', 1200],
    ['high', 18000],
  ])
    for (const g of [-9, 9]) near(amp(run('eq', { [k]: g, midHz: 1200 }, tone(hz)), hz), db(g), 0.03);
  assert.ok(amp(run('eq', { lowCut: 500 }, tone(50)), 50) < 0.011);
});
test('4:1 ratio, gain time constants and gate hold', () => {
  const y = run(
    'comp',
    { threshold: -24, ratio: 4, attack: 0.02, release: 0.05, key: { L: signal((t) => (t < 0.5 ? 1 : 0)) } },
    ones,
  );
  near(y[24000 - 1], db(-18));
  near(y[960], db(-18) + (1 - db(-18)) / Math.E);
  near(y[26400], 1 - (1 - db(-18)) / Math.E);
  const z = run(
    'gate',
    { hold: 0.1, release: 0.02 },
    signal((t, i) => (i ? 0.01 : 1)),
  );
  near(z[4700], 0.01);
  near(z[5760], 0.01 / Math.E);
});
test('bar clock, off-grid window, stop and slice timing', () => {
  const y = run(
    'pump',
    { depth: 0.85 },
    signal(() => 1, s * 4),
    { t0: 0.125 },
  );
  for (let i = 0.375; i < 4; i += 0.5) {
    near(y[i * s], 0.15);
    near(y[Math.round((i - 0.01) * s)], 1);
  }
  const z = run('stop', { at: 0.25, over: 0.15 }, tone(440));
  assert.ok(rms(z, 0.7, 0.75) > 0.5 && !rms(z, 0.8, 1));
  const ramp = signal((t) => t);
  near(run('freeze', { at: 0.25, size: 0.1 }, ramp)[0.75 * s], 0.55);
  near(run('freeze', { at: 0.1, size: 0.1, hold: 0.2 }, ramp)[0.7 * s], 0.7);
  const w = run('stutter', { at: 0.1, every: 0.05, times: 4 }, ramp);
  near(w[(0.55 * s) | 0], 0.25);
  near(w[0.65 * s], 0.65);
  const tr = run('trance', { pattern: '10101010', depth: 1 }, ones);
  for (let i = 0; i < 4; i++) near(tr[(i * s) / 4], 1 - (i % 2));
  const g = run('grain', { density: 5, size: 0.1, spray: 0, reverse: 1 }, ramp);
  for (let i = 0; i < 5; i++) {
    near(g[i * 9600 + 2400], i * 0.2 + 0.05);
    near(g[i * 9600 + 6000], 0);
  }
});
test('harmonics and rejected aliases', () => {
  const y = run('dist', { amount: 0.65, tone: 22000 }, tone(6000));
  assert.ok(amp(y, 18000) > 0.1);
  const z = run('dist', { amount: 0.65, tone: 22000 }, tone(7000));
  for (const f of [13000, 1000, 15000, 19000]) assert.ok(amp(z, f) / amp(z, 7000) < db(-50), f + ' ' + amp(z, f));
});
test('pitch, single and double sidebands', () => {
  for (const [k, p, f] of [
    ['shift', { semitones: 12 }, 880],
    ['shift', { semitones: -12 }, 220],
    ['freq', { hz: 120 }, 560],
    ['freq', { hz: -120 }, 320],
    ['ring', { hz: 120 }, 560],
  ]) {
    const y = run(k, p, tone(440));
    assert.ok(amp(y, f) > 0.45, k + ' ' + amp(y, f));
    if (k === 'freq') assert.ok(amp(y, 880 - f) < 0.03);
    if (k === 'ring') near(amp(y, 320), 0.5);
  }
});
test('formant peaks, wow excursion and vocoder key selection', () => {
  for (const [amount, fs] of [
    [0, [800, 1150]],
    [1, [300, 2300]],
  ]) {
    const y = run('vowel', { amount }, click);
    for (const f of fs) for (const r of [0.87, 1.13]) assert.ok(amp(y, f, 0, 0.2) > amp(y, f * r, 0, 0.2));
  }
  const y = run('tape', { wow: 1, flutter: 0, age: 0 }, tone(1000));
  let crossings = 0;
  for (let i = 480; i < 5280; i++) if (y[i] > 0 && y[i - 1] <= 0) crossings++;
  near(crossings, 98.5, 0.6);
  const z = run(
    'vocode',
    { key: { L: signal((t) => (t < 0.5 ? Math.sin(TAU * 100 * t) : 0)) } },
    signal((t) => Math.sin(TAU * 100 * t) + Math.sin(TAU * 8000 * t)),
  );
  assert.ok(amp(z, 100, 0.2, 0.5) > 10 * amp(z, 8000, 0.2, 0.5) && rms(z, 0.8, 1) < 0.001);
});
test('linear effects sum across arbitrarily offset windows with moving controls', () => {
  const n = 24000,
    cut = 7963,
    start = 9127,
    random = rng(123);
  const x = signal(() => random() - 0.5, n),
    y = signal(() => random() - 0.5, n);
  for (const [kind, { options }] of Object.entries(fx.FX)) {
    const opts = {};
    for (const [k, [lo, hi, d]] of Object.entries(options))
      if (lo !== null) opts[k] = (t) => d + 0.01 * (hi - d) * (1 + Math.sin(t));
    const effect = fx[kind](opts);
    if (!effect.linear) continue;
    const render = (L, offset) => effect.process({ L }, { t0: (start + offset) / s, at: (f, t) => f(t) }).L;
    const whole = render(
        x.map((v, i) => v + y[i]),
        0,
      ),
      a = render(x, 0),
      b = render(y, 0);
    const left = render(
        x.map((v, i) => (i < cut ? v : 0)),
        0,
      ),
      right = render(x.slice(cut), cut);
    let err = 0;
    for (let i = 0; i < n; i++)
      err = Math.max(err, Math.abs(whole[i] - a[i] - b[i]), Math.abs(a[i] - left[i] - (right[i - cut] ?? 0)));
    assert.ok(err < 1e-4, kind + ' ' + err);
  }
});
test('stereo modulation, comb tuning and mono compatibility', () => {
  const x = tone(300);
  for (const k of ['chorus', 'flanger', 'phaser']) {
    const { L, R } = fx[k]().process({ L: x });
    assert.ok(rms(L.map((v, i) => v - R[i])) > 0.05, k);
    assert.ok(rms(L.map((v, i) => v - x[i])) > 0.05, k);
  }
  const y = run('comb', { hz: 400, mix: 1, feedback: 0.7 }, click);
  near(y[120], 1);
  near(y[240], 0.7);
  const { L, R } = fx.width({ amount: 2 }).process({ L: x, R: ones });
  near(L[0], -0.5);
  near(L[0] + R[0], 1);
});
test('extreme settings, silence, repeatability and option validation', () => {
  const n = 12000,
    x = tone(400, n),
    zero = new Float32Array(n);
  for (const [k, { options }] of Object.entries(fx.FX)) {
    assert.throws(() => fx[k]({ typo: 1 }), /typo.*Use:/);
    for (const side of [0, 1]) {
      const p = {};
      for (const [name, opt] of Object.entries(options)) {
        if (opt[0] !== null) {
          p[name] = opt[side];
          assert.throws(() => fx[k]({ [name]: opt[1] + 1 }), /goes from.*got/);
        } else assert.match(opt[3], /fixed/);
      }
      const f = fx[k](p),
        a = f.process({ L: x }),
        b = f.process({ L: x, R: x }),
        silent = f.process({ L: zero });
      for (const c of ['L', 'R']) {
        assert.deepEqual(a[c], b[c], k);
        assert.ok(
          a[c].every((v) => Math.abs(v) < 100),
          k,
        );
        assert.ok(
          silent[c].every((v) => Math.abs(v) <= (p.hiss ? 0.002 : 0)),
          k,
        );
        assert.ok(Math.abs(a[c].reduce((t, v) => t + v, 0) / n) < 0.05, k);
      }
    }
  }
  assert.throws(() => fx.dist({ type: 'bad' }), /bad.*tube.*fold/);
});
test('all numeric knobs poll on the absolute 64-sample grid', () => {
  for (const [kind, { options }] of Object.entries(fx.FX)) {
    const p = {},
      seen = new Set();
    for (const [k, [lo, hi, d]] of Object.entries(options))
      if (lo !== null)
        p[k] = (t) => {
          seen.add(k + ' ' + Math.round(t * s));
          return d + (hi - d) * t;
        };
    const out = run(kind, p, tone(440, 160), { t0: 17 / s, at: (v, t) => v(t) });
    assert.ok(out.every(Number.isFinite));
    for (const k in p) for (const t of [0, 64, 128]) assert.ok(seen.has(k + ' ' + t), kind + ' ' + k);
  }
});
test('distortion modes have distinct transfer functions', () => {
  const x = tone(700),
    levels = [];
  for (const type of ['tube', 'fold', 'fuzz', 'bit', 'rate']) {
    const y = run('dist', { type, amount: 0.9 }, x);
    assert.ok(y.every(Number.isFinite));
    levels.push(Math.round(rms(y, 0.1, 1) * 10000));
  }
  assert.equal(new Set(levels).size, 5);
});

test('mix never changes what is fed back: wet part is the same at any mix', () => {
  for (const [name, options] of [['delay', { time: 1 / 16, feedback: 0.8 }], ['comb', {}], ['flanger', {}], ['reverb', {}], ['shimmer', {}], ['gated', {}], ['phaser', {}], ['chorus', {}]]) {
    const L = new Float32Array(48000); for (let i = 0; i < 2400; i++) L[i] = Math.sin(i * 0.05) * Math.sin((Math.PI * i) / 2400);
    const ctx = { SR: 48000, seed: 1, t0: 0, barOf: (t) => t / 2, timeOf: (b) => b * 2, at: (v) => v };
    const at = (mix) => fx[name]({ ...options, mix }).process({ L: L.slice(), R: L.slice() }, ctx).L, wet = at(1), some = at(0.3);
    let worst = 0; for (let i = 0; i < L.length; i++) worst = Math.max(worst, Math.abs(some[i] - (L[i] * 0.7 + wet[i] * 0.3)));
    assert.ok(worst < 1e-5, `${name} differs by ${worst}`);
  }
});

test('gated opens once for a held note at any level, and shuts the dry sound with it', () => {
  for (const level of [0.5, 0.01]) {
    const held = signal((t) => level * Math.sin(TAU * 110 * t));
    const y = run('gated', { hold: 0.2, release: 0.05, mix: 0.5 }, held);
    assert.ok(rms(y, 0.02, 0.18) > level * 0.2 && rms(y, 0.3, 1) < level * 1e-6, level);
    assert.ok(rms(run('gated', { hold: 0.2, release: 0.05, mix: 0.5, dry: 0 }, held), 0.3, 1) > level * 0.3);
  }
  const two = signal((t) => 0.1 * Math.sin(TAU * 200 * t) * Math.exp(-(t % 0.5) * 12));
  const z = run('gated', { hold: 0.2, release: 0.05, mix: 0.5 }, two);
  assert.ok(rms(z, 0.5, 0.65) > 0.01 && !rms(z, 0.3, 0.49) && !rms(z, 0.8, 1));
});
test('freeze holds steady without clicks and lets go', () => {
  const y = run('freeze', { at: 0.1, size: 0.083, hold: 0.3 }, tone(440));
  let jump = 0;
  for (let i = 1; i < y.length; i++) jump = Math.max(jump, Math.abs(y[i] - y[i - 1]));
  assert.ok(jump < 0.13, 'largest step ' + jump);
  near(y[0.9 * s], tone(440)[0.9 * s]);
});
test('dist drives a quiet part as hard as a loud one and keeps its level', () => {
  const third = (level, amount, type = 'tube') => {
    const y = run('dist', { type, amount, tone: 22000 }, tone(500).map((x) => x * level));
    return [amp(y, 1500) / amp(y, 500), rms(y, 0.5, 1) / (level * Math.SQRT1_2)];
  };
  for (const type of ['tube', 'fuzz']) {
    const [loud] = third(0.8, 0.8, type), [quiet, kept] = third(0.02, 0.8, type);
    near(quiet, loud, 0.01);
    assert.ok(quiet > 0.2 && kept > 0.9 && kept < 1.6, type + kept);
    assert.ok(third(0.02, 0, type)[0] < 0.02);
  }
});
