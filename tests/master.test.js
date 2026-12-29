import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { master } from '../src/master.js';
import { SR, finish, scene, wav } from '../src/core.js';
import { truePeak } from '../src/measure.js';

const sine = (f, i) => Math.sin(2*Math.PI*f*i/SR);
const make = (fn, n = SR) => {
  const L = Float32Array.from({ length: n }, (_, i) => fn(i));
  return { L, R: L.slice(), seconds: n/SR };
};
const rms = y => Math.sqrt(y.reduce((s,x) => s+x*x, 0)/y.length);
const dB = x => 20*Math.log10(x);
const circular = (x, o) => master(x, o, { loop: true });
const tone = f => make(i => .3*sine(f,i));

test('bypass and linked glue preserve dynamics', () => {
  const x = make(i => (.6*sine(110,i)+.35*sine(331,i)+.2*sine(440,i))*(i < SR ? 10**(-12/20) : 1), 2*SR);
  const original = x.L.slice();
  assert.deepEqual(master(x,'none').L, original);
  x.R = x.L.map(v => .5*v);
  const g = master(x,{ glue: 1 }), film = master(x,'film');
  for (let i = 0; i < x.L.length; i++) {
    assert.ok(Math.abs(g.L[i]) >= .7079*Math.abs(x.L[i]));
    assert.equal(g.R[i], .5*g.L[i]);
  }
  assert.ok(dB(rms(g.L)/rms(x.L)) < -1);
  assert.ok(dB(rms(film.L.slice(-24000))/rms(film.L.slice(24000,SR))) >= 9);
  assert.deepEqual(x.L, original);
});

test('gentle distortion below 1%, folded third below -90 dBc', () => {
  for (const f of [1000, 13000]) {
    const x = tone(f), y = circular(x,'gentle').L;
    let a = 0, b = 0;
    for (let i = 0; i < SR; i++) {
      a += y[i]*sine(f,i); b += y[i]*Math.cos(2*Math.PI*f*i/SR);
    }
    const residual = y.map((v,i) => v - 2/SR*(a*sine(f,i)+b*Math.cos(2*Math.PI*f*i/SR)));
    assert.ok(dB(rms(residual)/rms(y)) < (f === 1000 ? -40 : -90));
  }
});

test('shelves in dB at the extremes and half gain at the corners', () => {
  for (const [key, f, expected] of [['low',20,4],['low',120,2],['low',2000,0],['air',1000,0],['air',8000,2],['air',20000,4]]) {
    const x = tone(f);
    assert.ok(Math.abs(dB(rms(circular(x,{ [key]: 4 }).L)/rms(x.L))-expected) < .1);
  }
});

test('width rejects bass side, preserves mono sum and widens treble', () => {
  for (const f of [80,149,2000]) {
    const x = tone(f); x.R.fill(0);
    const y = circular(x,{ width: 1.5 });
    const side = y.L.map((v,i) => v-y.R[i]);
    const ratio = rms(side)/rms(x.L);
    assert.ok(f < 150 ? ratio < .01 : Math.abs(ratio-1.5)<.01);
    assert.ok(y.L.every((v,i) => Math.abs(v+y.R[i]-x.L[i]) < 1e-6));
  }
});

test('a loop matches its rotated render and finish limits true peak', () => {
  const x = make(i => sine(443,i)*(.6+.4*sine(5,i)),9600);
  x.R = x.L.map((v,i) => v*.5+.2*sine(850,i));
  const shift = y => y.map((_,i) => y[(i+303)%y.length]);
  const a = circular(x,'film'), b = circular({ L: shift(x.L), R: shift(x.R) },'film');
  for (const k of ['L','R']) assert.ok(shift(a[k]).every((v,i) => Math.abs(v-b[k][i]) < 1e-5));
  const out = finish('hot',x,{ master:'loud', loop:true, level:0 });
  assert.ok(out.squash > 0 && truePeak(out) <= -1);
});

test('stereo PCM round trip and seeded dither', () => {
  const x = tone(440); x.R.fill(0);
  for (const bits of [16,24]) {
    const bytes = wav(x,{ bits }), v = new DataView(bytes.buffer);
    assert.deepEqual(bytes,bits === 24 ? wav(x) : wav(x,{ bits }));
    assert.equal(v.getUint16(34,true),bits);
    assert.equal(v.getUint32(40,true),SR*bits/4);
    let j = 44, noise = 0;
    for (let i = 0; i < SR; i++) for (const y of [x.L,x.R]) {
      const q = bits === 16 ? v.getInt16(j,true) : v.getUint16(j,true)+(v.getInt8(j+2)<<16);
      assert.ok(Math.abs(q-y[i]*2**(bits-1)) <= (bits === 16 ? 1.5 : .5));
      if (y === x.R) noise += q*q;
      j += bits/8;
    }
    assert.ok(bits === 16 ? Math.abs(noise/SR-.25)<.01 : noise === 0);
  }
});

test('dry reference, shared return, cue sends and pre-gain stems', () => {
  const hit = make(i => [.5,-.2,.1][i],3), cues = [[.1,hit,{gain:-3,pan:.2}]];
  const dry = scene({length:1},cues);
  assert.equal(createHash('sha256').update(dry.L).digest('hex'),'4b7c121494f7a4876a646690dc09b6a788e8f850d5d0d505d93ef5dbb7e9dbff');
  const options = {room:'stage',length:1,level:-35};
  const wet = scene(options,[...cues,[0,tone(440),{music:true,gain:-20}]]);
  assert.ok(rms(wet.stems.sound.L.slice(9600)) > 1e-6);
  for (const k of ['L','R']) assert.ok(wet[k].every((v,i) => Math.abs(v-(wet.stems.sound[k][i]+wet.stems.music[k][i])*10**(wet.gain/20)) < .0002));
  for (const o of [{room:0},{music:true}]) assert.deepEqual(scene(options,[[.1,hit,o]]).L,scene({length:1,level:-35},[[.1,hit,o]]).L);
  assert.ok(scene({room:'stage'},cues).seconds > 2);
});
