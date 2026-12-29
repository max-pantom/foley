import test from 'node:test';
import assert from 'node:assert/strict';
import { SR, rng } from '../src/dsp.js';
import { spectra } from '../src/measure.js';
import { SPACES, impulse, spaceOf, convolve } from '../src/space.js';

const power = x => x.reduce((s, v) => s + v*v, 0);
const db = p => 10*Math.log10(p);
const read = spectra(4096);
for (const [name, { secs, pre }] of Object.entries(SPACES)) {
  test(name + ' decay and diffusion', () => {
    const ir = impulse(name), { L, R } = ir;
    // Schroeder integration, extrapolating the -5 to -35 dB interval.
    const total = power(L);
    let e = 0, a, b;
    for (let i = L.length-1; i >= 0; i--) {
      e += L[i] ** 2;
      if (b == null && e >= total*10**-3.5) b = i;
      if (e >= total*10**-.5) { a = i; break; }
    }
    const rt = 2*(b-a)/SR;
    assert.ok(Math.abs(rt/secs-1) < .15, String(rt));
    const spectrum = t => read(ir, (pre+t*secs)*SR).slice(1);
    const ratio = p => p.slice(1400).reduce((s,x)=>s+x) / p.slice(0,200).reduce((s,x)=>s+x);
    const late = spectrum(.55);
    assert.ok(ratio(late) < .6*ratio(spectrum(.1)));
    const flat = Math.exp(late.reduce((s,x)=>s+Math.log(x),0)/late.length) / (late.reduce((s,x)=>s+x)/late.length);
    assert.ok(flat > .35, String(flat));
    const tail = L.subarray((pre+.25*secs)*SR), right = R.subarray(L.length-tail.length);
    const energy = power(tail);
    let cross = 0, peak = 0;
    for (let i = 0; i < tail.length; i++) cross += tail[i]*right[i];
    assert.ok(Math.abs(cross)/Math.sqrt(energy*power(right)) < .3);
    for (let lag = 48; lag <= 4800; lag++) {
      let dot = 0;
      for (let i = 0; i < 8192; i++) dot += tail[i]*tail[i+lag];
      peak = Math.max(peak, Math.abs(dot));
    }
    assert.ok(peak/power(tail.subarray(0,8192)) < .1);
  });
}

const random = rng(44);
const noise = n => Float32Array.from({ length: n }, () => random()*2-1);
const stereo = n => ({ L: noise(n), R: noise(n) });
test('direct convolution and adjoining windows', () => {
  const x = stereo(113), h = stereo(37), y = convolve(x,h);
  const clip = stereo(79013), ir = impulse('hall'), full = convolve(clip,ir);
  const cut = 35417;
  const window = (a,b) => convolve({ L: clip.L.slice(a,b), R: clip.R.slice(a,b) },ir);
  const left = window(0,cut), right = window(cut);
  for (const c of ['L','R']) {
    assert.equal(y[c].length,149);
    for (let i = 0; i < 149; i++) {
      const exact = h[c].reduce((s,v,k)=>s+v*(x[c][i-k] ?? 0),0);
      assert.ok(Math.abs(y[c][i]-exact) < 1e-5);
    }
    for (let i = 0; i < full[c].length; i++)
      assert.ok(Math.abs(full[c][i]-(left[c][i] ?? 0)-(right[c][i-cut] ?? 0)) < 1e-5);
  }
});

test('resolution, errors, cache and seed reproducibility after eviction', () => {
  for (const name of ['none','room','small','outdoor']) assert.equal(spaceOf(name), null);
  assert.deepEqual(spaceOf({ type:'hall', secs:3, wet:0 }), { type:'hall', secs:3, wet:0, pre:SPACES.hall.pre });
  for (const fn of [spaceOf, impulse]) assert.throws(()=>fn('cave'), /cave.*chamber.*cathedral/);
  assert.throws(()=>impulse('hall',{ secs:-1 }), /secs/);
  const make = seed => impulse('stage',{ secs:.2, seed });
  const first = make(42);
  assert.equal(first,make(42));
  assert.notDeepEqual(first.L,make(43).L);
  for (let i = 0; i < 18; i++) make(i);
  assert.deepEqual(first,make(42));
});

test('pink noise wet energy and render times', t => {
  // Voss noise, refreshing one octave at each sample.
  const bands = new Float64Array(11), pink = noise(SR*6);
  let sum = 0;
  for (let i = 1; i < pink.length; i++) {
    const k = Math.min(10,31-Math.clz32(i & -i));
    sum -= bands[k];
    sum += bands[k] = random()*2-1;
    pink[i] += sum;
  }
  const levels = [];
  for (const name of Object.keys(SPACES)) {
    const ir = impulse(name), start = performance.now();
    const y = convolve({ L:pink, R:pink },ir);
    const ms = performance.now()-start;
    if (name === 'hall') { t.diagnostic('hall ms ' + ms); assert.ok(ms < 150); }
    levels.push(db((power(y.L)+power(y.R))/(2*power(pink))));
  }
  t.diagnostic('wet dB ' + levels.join(', '));
  assert.ok(Math.max(...levels)-Math.min(...levels) < 1.5);
  const x = stereo(60*SR), ir = impulse('cathedral'), start = performance.now();
  convolve(x,ir);
  const ms = performance.now()-start;
  t.diagnostic('cathedral ms ' + ms);
  assert.ok(ms < 1500);
});
