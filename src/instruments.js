// Every instrument here is ordinary sound code, told what to play: (s, n) with
//   n = { hz, note, secs, vel, slide, vib, swell }
// vel is how hard it is played (0..1) and must change the TONE, not only the level: the band sets the level for you.
// Things that make an instrument sound real, all used below: several parts of the note dying at different speeds, two strings
// that are not quite in tune, the noise of the finger or hammer, the wood around it, and s.R() so no two takes are the same.
import { SR, TAU, clamp } from './dsp.js';

// ---------- small helpers ----------
const slow = (f) => { let last = -1, v = 0; return (t) => { if (t < last || t - last > 0.0008 || last < 0) { v = f(t); last = t; } return v; }; }; // work out a slow curve about 1000 times a second, not 48000
const ease = (u) => { const x = clamp(u, 0, 1); return x * x * (3 - 2 * x); };
// A finger or a damper stops the string: from the end of the note it dies with its own time constant. (Multiplying as we go is much faster than exp() per sample.)
const damp = (l, n, secs) => {
  const { y } = l, dt = 1 / SR / l.k.time, from = Math.max(0, Math.ceil(n.secs / dt)), d = Math.exp(-dt / secs);
  let g = Math.exp((n.secs - from * dt) / secs);
  for (let i = from; i < y.length; i++) { y[i] *= g; g *= d; }
  return l;
};
// A slow sway in level: the same as x * (1 + depth * sin(2 pi rate t + phase)), without a sin() per sample.
const sway = (l, depth, rate, phase) => {
  const { y } = l, w = (TAU * rate) / SR / l.k.time, c = 2 * Math.cos(w); let s1 = Math.sin(phase - w), s2 = Math.sin(phase - 2 * w);
  for (let i = 0; i < y.length; i++) { const v = c * s1 - s2; s2 = s1; s1 = v; y[i] *= 1 + depth * v; }
  return l;
};
const between = (R, a, b) => a + R() * (b - a);

// The pitch of one sustained player: slides into the note, wavers a little, vibrato arrives late.
const sung = (s, n, cents = 0, scoop = 0) => {
  const { hz, slide = 0, secs } = n, vib = n.vib ?? (secs > 0.8 ? 0.3 : 0), a = s.R() * 6, b = s.R() * 6, rate = between(s.R, 4.9, 5.6), wait = Math.min(0.45, secs * 0.35), glide = Math.min(0.16, secs * 0.4);
  return slow((t) => hz * 2 ** ((cents + 100 * slide * (ease(t / glide) - 1) - scoop * Math.exp(-t / 0.03) + 1.2 * Math.sin(1.9 * t + a) + 0.8 * Math.sin(4.3 * t + b) + 38 * vib * ease((t - wait) / 0.6) * Math.sin(TAU * rate * (t - wait))) / 1200));
};
// How loud a blown or bowed note is over time: 0..1. swell above 0 grows, below 0 falls away.
const breath = (n, attack, release) => slow((t) => {
  const { secs, swell = 0 } = n, u = clamp(t / secs, 0, 1), up = ease(t / attack), life = swell > 0 ? 1 - 0.8 * swell * (1 - ease(u / 0.85)) : swell < 0 ? 1 + 0.8 * swell * ease(u) : 0.88 + 0.12 * Math.exp(-t / 0.25);
  return up * life * (t < secs ? 1 : Math.exp((secs - t) / release));
});
const slidey = (n) => slow((t) => n.hz * 2 ** (((n.slide || 0) * (ease(t / 0.09) - 1)) / 12)); // for plucked basses

// ---------- keyboards ----------
function felt(s, n) { // an upright piano with a strip of felt between hammer and strings
  const { hz, note, vel } = n, up = (note - 60) / 12, ring = 1.5 * 2 ** (-up * 0.55), side = clamp(up * 0.13, -0.35, 0.35), top = 420 + 2300 * vel ** 1.6, stiff = 0.00022 * 2 ** (up * 0.8);
  for (let k = 1; k <= 14; k++) {
    const f = hz * k * Math.sqrt((1 + stiff * k * k) / (1 + stiff)), v = (Math.abs(Math.sin(k * 0.41)) + 0.06) * Math.exp(-(f - hz) / top) / k ** 0.35 * between(s.R, 0.85, 1.15);
    if (f > 9000 || (v < 0.004 && k > 2)) break;
    const die = ring / (1 + 0.28 * (k - 1)), len = Math.min(n.secs + 0.5, die * 5.5), g = 20 * Math.log10(v), hit = 0.0065 - 0.004 * vel;
    damp(s.tone(f, len).fade(hit, die * 0.42), n, 0.09).gain(g).pan(side - 0.18);                                         // the strings right after the hammer
    if (k < 5) damp(s.tone(f + between(s.R, 0.25, 0.75), len).fade(hit * 1.6, die * 1.25), n, 0.09).gain(g - 6.5).pan(side + 0.25); // their neighbours, a hair sharp: slow beating, long tail
  }
  s.noise(0.09, { color: 'pink' }).low(260 + 900 * vel).fade(0.002, 0.016).gain(-13).pan(side);                             // felt and wood
  s.tone(92, 0.14).fade(0.002, 0.03).gain(-19);                                                                             // the case answers
  if (n.secs > 0.3) s.noise(0.05, { at: n.secs, color: 'pink' }).band(700, 0.8).fade(0.006, 0.012).gain(-35);               // the key comes back up
}
function epiano(s, n) { // a tine and a pickup: round when soft, barks when hit
  const { hz, note, vel, secs } = n, ring = 1.7 * 2 ** ((60 - note) / 30), len = Math.min(secs + 0.45, ring * 4), bark = 0.12 + 1.5 * vel ** 1.8, turn = s.R() * 6;
  const body = (side) => sway(damp(s.tone(hz * 2 ** ((side * 1.2) / 1200), len, { fm: slow((t) => bark * (0.28 + 0.72 * Math.exp(-t / 0.22))) }).high(hz * 0.55).fade(0.002, ring), n, 0.07),
    0.16 * side, 4.4, turn).gain(-3).pan(0.45 * side);                      // the sound sways gently between the speakers
  body(-1); body(1);
  const tine = Math.min(hz * 6.27, 7500);
  s.tone(tine, 0.4).fade(0.001, 0.05 + 0.04 * vel).gain(-31 + 14 * vel);
  s.tone(hz * 2, Math.min(len, 1.6)).fade(0.002, ring * 0.3).gain(-24 + 8 * vel);
  s.noise(0.03, { color: 'pink' }).band(900 + 1800 * vel, 0.7).fade(0.001, 0.005).gain(-27);
}

// ---------- basses ----------
function upright(s, n) { // gut strings, a big wooden box, a finger
  const { hz, vel, note } = n, f = slidey(n), ring = 1.15 * 2 ** ((40 - note) / 26), len = Math.min(n.secs + 0.22, ring * 5), off = (k) => (t) => k * f(t) * (1 - 0.006 * Math.exp(-t / 0.03));
  const string = (k, g, rise, die) => damp(s.tone(slow(off(k)), Math.min(len, die * 6)).fade(rise, die), n, 0.045).gain(g);
  const open = 20 * Math.log10(0.35 + 0.9 * vel);                                                                           // a harder pull wakes the upper strings
  string(1, 0, 0.006, ring); string(2, -4 + open, 0.004, ring * 0.62);
  string(3, -8 + 1.6 * open, 0.018, ring * 0.5).pan(-0.12); string(4, -13 + 2 * open, 0.03, ring * 0.42).pan(0.12);          // these bloom a moment later: the "mwah"
  string(5, -17 + 2.4 * open, 0.022, ring * 0.3).pan(0.2); string(6, -21 + 2.8 * open, 0.012, ring * 0.24).pan(-0.2); string(8, -27 + 3 * open, 0.006, ring * 0.16);
  s.noise(0.09).band(between(s.R, 420, 560) + 700 * vel, 0.8).fade(0.003, 0.012).gain(-17 + 6 * vel);                         // skin on string
  s.ring('wood', { hz: between(s.R, 104, 112), long: 0.6 }).low(900).gain(-17 + 3 * vel);                                    // the box
  if (vel > 0.6) s.click(1400, 4200, { secs: 0.002, at: 0.004 }).gain(-44 + 26 * vel);                                       // the string slaps the neck
}
function bass(s, n) { // electric bass, played with fingers
  const { hz, vel, note } = n, f = slidey(n), ring = 1.3 * 2 ** ((36 - note) / 30), len = Math.min(n.secs + 0.2, ring * 5), peak = 350 + 2300 * vel ** 1.5;
  damp(s.tone(f, len, { wave: 'saw' }).low(slow((t) => hz * 1.8 + peak * Math.exp(-t / 0.09)), 0.8).fade(0.003, ring * 0.7), n, 0.04).gain(-10 + 9 * vel);
  damp(s.tone(f, len).fade(0.004, ring), n, 0.04).gain(-3);
  s.noise(0.05).band(700 + 1300 * vel, 0.8).fade(0.001, 0.006).gain(-22 + 7 * vel);
}
function synthbass(s, n) { // two saws through a filter that opens with force, over a clean sine
  const { hz, vel } = n, f = slidey(n), len = n.secs + 0.12, env = breath(n, 0.005, 0.03), open = 180 + 2400 * vel ** 1.5;
  for (const side of [-1, 1]) s.tone(slow((t) => f(t) * 2 ** ((side * 3.5) / 1200)), len, { wave: 'saw', phase: s.R() }).low(slow((t) => hz * 1.6 + open * (0.15 + 0.85 * Math.exp(-t / 0.16))), 1.3).each((x, t) => x * env(t)).drive(1.3).high(70).gain(-12 + 8 * vel).pan(side * 0.35);
  s.tone(f, len).each((x, t) => x * env(t)).gain(-2);
}
function logdrum(s, n) { // the hollow, bending bass of amapiano
  const { hz, vel } = n, f = slidey(n), len = clamp(n.secs + 0.12, 0.35, 1.1), die = 0.2 + 0.12 * Math.min(1, n.secs);
  damp(s.tone(slow((t) => f(t) * (1 + (0.35 + 0.5 * vel) * Math.exp(-t / 0.011))), len, { fm: slow((t) => (0.25 + 2.1 * vel ** 1.4) * Math.exp(-t / 0.055)), ratio: 1 }).high(hz * 0.5).fade(0.0015, die).drive(1.5), n, 0.06);
  s.tone(slow((t) => 2.76 * hz * (1 + 0.1 * Math.exp(-t / 0.01))), 0.2).fade(0.001, 0.028).gain(-19 + 9 * vel).pan(0.15);
  s.ring('wood', { hz: clamp(hz * 5.1, 300, 1400), long: 0.35 }).gain(-25 + 9 * vel).pan(-0.15);
}

// ---------- strings you pluck, things you strike ----------
function guitar(s, n) { // nylon strings, played with the fingertips
  const { hz, vel, note } = n, ring = 2.6 * 2 ** ((52 - note) / 28), len = Math.min(n.secs + 0.25, ring), side = between(s.R, -0.06, 0.06);
  damp(s.pluck(hz, len, { ring, soft: 0.78 - 0.5 * vel, damp: 0.46 - 0.18 * vel, where: between(s.R, 0.16, 0.24) }).low(700 + 4600 * vel, 0.6).high(75), n, 0.05).pan(side - 0.1);
  damp(s.tone(hz, Math.min(len, 1.6)).fade(0.004, ring * 0.24), n, 0.05).gain(-12).pan(side + 0.25);                         // the top of the guitar carries the low part of the note
  s.ring('wood', { hz: 101, long: 0.9 }).low(420).gain(-21).pan(0.2); s.ring('wood', { hz: 204, long: 0.5 }).low(800).gain(-23).pan(-0.2); // air and wood
  s.noise(0.03).band(1500 + 1800 * vel, 0.9).fade(0.0015, 0.004).gain(-27 + 7 * vel);                                       // nail
}
function mallet(s, n) { // marimba: a wooden bar over a tube
  const { hz, vel, note } = n, ring = 0.42 * 2 ** ((60 - note) / 17), side = clamp((note - 64) / 60, -0.4, 0.4);
  s.tone(hz, ring * 5).fade(0.0018, ring).pan(side); s.tone(hz * 2 ** (0.7 / 1200), ring * 5).fade(0.012, ring * 1.2).gain(-9).pan(side + 0.4); // bar, then tube
  const bar = (r, g, die) => { if (hz * r < 11000) s.tone(hz * r * between(s.R, 0.995, 1.005), die * 7).fade(0.0008, die).gain(g).pan(side); };
  bar(3.93, -30 + 22 * vel, ring * 0.22); bar(9.6, -38 + 22 * vel, ring * 0.07);
  s.noise(0.04, { color: 'pink' }).band(500 + 1500 * vel, 0.9).fade(0.0008, 0.007).gain(-22 + 6 * vel).pan(side);
}
function vibes(s, n) { // vibraphone with the motor turning slowly
  const { hz, vel, note } = n, ring = 1.9 * 2 ** ((60 - note) / 26), len = Math.min(n.secs + 0.9, ring * 5), side = clamp((note - 67) / 50, -0.4, 0.4), turn = s.R() * 6;
  const bar = (r, g, die, pan) => { if (hz * r < 12000) sway(damp(s.tone(hz * r, Math.min(len, die * 6)).fade(0.0016, die), n, 0.28), 0.17, 4.1, turn + pan * 2).gain(g).pan(clamp(side + pan, -1, 1)); };
  bar(1, 0, ring, -0.25); bar(1.0004, -3, ring * 0.9, 0.3); bar(4, -34 + 22 * vel, ring * 0.24, 0); bar(10.1, -46 + 26 * vel, 0.05, 0);
  s.noise(0.03, { color: 'pink' }).band(700 + 2200 * vel, 0.8).fade(0.001, 0.005).gain(-27 + 6 * vel).pan(side);
}

// ---------- things you bow and blow ----------
function brass(s, n) { // two soft horns; the tone opens as they push more air
  const { hz, vel } = n, len = n.secs + 0.28, env = breath(n, 0.075 - 0.035 * vel, 0.055), open = 350 + 3300 * vel ** 1.5;
  for (const [cents, side, g] of [[0, -0.22, -5], [3, 0.3, -7.5]]) s.tone(sung(s, n, cents, 45), len, { wave: 'saw', phase: s.R() * 0.2 }).low(slow((t) => hz * 1.1 + open * env(t) ** 1.7), 0.75).low(5200).each((x, t) => x * env(t)).gain(g).pan(side);
  s.noise(len, { color: 'pink' }).band(hz * 2 < 1800 ? 1800 : 2600, 0.7).each((x, t) => x * env(t) * (0.25 + Math.exp(-t / 0.05))).gain(-29); // air
}
function strings(s, n) { // a small section: each player has their own pitch, vibrato and seat
  const { hz, vel } = n, len = n.secs + 0.75, env = breath(n, Math.min(0.3 - 0.2 * vel, n.secs * 0.45), 0.16), open = 500 + 3000 * vel ** 1.3;
  for (const [cents, side, g] of [[0, 0, -7], [-3, -0.7, -11.5], [3, 0.7, -11.5], [2, -0.35, -11], [-2, 0.4, -11]]) s.tone(sung(s, n, cents, 6), len, { wave: 'saw', phase: s.R() }).low(slow((t) => hz * 1.3 + open * (0.35 + 0.65 * env(t))), 0.6).high(Math.min(hz * 0.6, 160)).each((x, t) => x * env(t)).gain(g).pan(side);
  s.noise(len, { color: 'pink' }).band(2300, 0.6).each((x, t) => x * env(t)).gain(-37);                                       // rosin
}
function pad(s, n) { // warm and wide, never quite still
  const { hz, vel } = n, len = n.secs + 1.4, env = breath(n, Math.min(0.7, n.secs * 0.5), 0.35), open = 260 + 1900 * vel ** 1.4;
  for (const side of [-1, 1]) { const a = s.R() * 6, drift = slow((t) => 1 + 0.35 * Math.sin(0.9 * t + a)); s.tone(sung(s, { ...n, vib: n.vib ?? 0 }, side * 1.2), len, { wave: 'saw', phase: s.R() * 0.15 }).low(slow((t) => hz * 2.4 + open * drift(t) * env(t)), 0.7).each((x, t) => x * env(t)).gain(-15 + 9 * vel).pan(side * 0.75); }
  s.tone(sung(s, { ...n, vib: 0 }), len, { wave: 'triangle' }).each((x, t) => x * env(t)).gain(-5);
}
function lead(s, n) { // somewhere between a flute and an old synth
  const { hz, vel } = n, len = n.secs + 0.2, env = breath(n, 0.045 - 0.025 * vel, 0.05), f = sung(s, n, 0, 25);
  s.tone(f, len, { wave: 'triangle' }).each((x, t) => x * env(t)).gain(-3).pan(-0.12);
  s.tone(f, len, { fm: slow((t) => (0.2 + 1.5 * vel ** 1.5) * env(t)), ratio: 2 }).low(1200 + 5000 * vel).each((x, t) => x * env(t)).gain(-15 + 9 * vel).pan(0.25);
  s.noise(len).band(Math.min(hz * 2, 5000), 1.4).each((x, t) => x * env(t) * (0.35 + Math.exp(-t / 0.04))).gain(-29);
}

// ---------- drums. Every hit is played a little differently, because s.R() is different for every take ----------
function kick(s, { vel }) {
  const f = between(s.R, 49, 51.5);
  s.tone(slow((t) => f * (1 + (1.2 + 1.6 * vel) * Math.exp(-t / 0.017))), 0.55).fade(0.0015, 0.12 + 0.04 * vel).drive(1.4);
  s.ring('skin', { hz: between(s.R, 98, 106), long: 0.5 }).gain(-15);
  s.noise(0.04, { color: 'pink' }).band(1300 + 2200 * vel, 0.6).fade(0.0008, 0.0045).gain(-19 + 9 * vel);                    // the beater
}
function snare(s, { vel }) {
  const f = between(s.R, 183, 192), die = 0.045 + 0.055 * vel;
  s.tone(slow((t) => f * (1 + 0.18 * Math.exp(-t / 0.012))), 0.25).fade(0.0008, 0.045).gain(-4); s.tone(f * between(s.R, 1.74, 1.8), 0.16).fade(0.0008, 0.026).gain(-9).pan(0.1);
  for (const side of [-0.3, 0.3]) s.noise(0.45).high(1500).low(3200 + 6300 * vel, 0.6).each((x, t) => x * (0.72 * Math.exp(-t / (die * 0.45)) + 0.28 * Math.exp(-t / (die * 1.7)))).fade(0.001, 1).gain(-9).pan(side); // the wires, wider than the drum
  s.noise(0.02, { color: 'pink' }).band(1800 + 2500 * vel, 0.7).fade(0.0004, 0.003).gain(-8);
}
function rim(s, { vel }) { // the stick laid across the drum
  const f = between(s.R, 0.985, 1.015);
  s.ring('wood', { hz: 485 * f, long: 0.42, soft: 0.6 - 0.6 * vel }).gain(-3); s.ring('wood', { hz: 1720 * f, long: 0.16, soft: 0.5 - 0.5 * vel }).gain(-8).pan(0.1);
  s.click(1200, 3500 + 4000 * vel, { secs: 0.0015 }).gain(-11); s.ring('skin', { hz: 190, long: 0.5 }).gain(-17);
}
const cymbal = (s, { f, vel, die, wash, tick, side = 0 }) => { // many metal modes that do not fit together, over a shimmer
  for (const [r, g] of [[1, 0], [1.37, -2], [1.83, -3], [2.71, -5]]) s.ring('metal', { hz: f * r * between(s.R, 0.99, 1.01), long: die * 1.3, secs: Math.min(3.5, die * 4.5), soft: 0.05 + 0.25 * (1 - vel) }).high(f * 0.8).gain(tick + g).pan(side + between(s.R, -0.2, 0.2));
  for (const d of [-0.35, 0.35]) s.noise(Math.min(3.5, die * 5)).high(f * 1.5).band(slow((t) => 6200 + 3600 * vel * Math.exp(-t / (die * 0.6))), 0.45).fade(0.0012, die).gain(wash).pan(clamp(side + d, -1, 1));
};
const hat = (s, { vel }) => { cymbal(s, { f: between(s.R, 3050, 3300), vel, die: 0.018 + 0.02 * vel, wash: 0, tick: -19, side: 0.25 }); s.noise(0.02).band(4200 + 3500 * vel, 0.8).fade(0.0004, 0.0022).gain(-3).pan(0.25); };
const hatOpen = (s, { vel }) => cymbal(s, { f: between(s.R, 3000, 3200), vel, die: 0.16 + 0.1 * vel, wash: -4, tick: -21, side: 0.25 });
function ride(s, { vel }) {
  cymbal(s, { f: between(s.R, 2380, 2450), vel, die: 0.55, wash: -17 + 5 * vel, tick: -24, side: -0.3 });
  s.ring('metal', { hz: between(s.R, 3950, 4100), long: 0.05, soft: 0.2 - 0.2 * vel }).gain(-13).pan(-0.3);                   // the tip of the stick: "ting"
  s.noise(0.02).band(5200 + 2500 * vel, 0.7).fade(0.0004, 0.0035).gain(-6).pan(-0.3);
}
function crash(s, { vel }) {
  cymbal(s, { f: between(s.R, 1480, 1560), vel, die: 0.9 + 0.4 * vel, wash: -5, tick: -22, side: 0.15 });
  s.noise(0.5, { color: 'pink' }).band(900, 0.5).fade(0.002, 0.07).gain(-14);
}
const drumhead = (f0, die) => (s, { vel }) => {
  const f = f0 * between(s.R, 0.985, 1.015);
  s.tone(slow((t) => f * (1 + (0.12 + 0.3 * vel) * Math.exp(-t / 0.03))), die * 6).fade(0.0012, die); s.tone(f * 1.59, die * 3).fade(0.001, die * 0.45).gain(-10).pan(0.15); s.tone(f * 2.14, die * 2).fade(0.001, die * 0.3).gain(-15).pan(-0.15);
  s.noise(0.05, { color: 'pink' }).band(900 + 2400 * vel, 0.6).fade(0.0006, 0.007).gain(-15 + 7 * vel);
};
function conga(s, { vel }) { // an open tone; a hard one turns into a slap
  const f = between(s.R, 205, 214);
  s.tone(slow((t) => f * (1 + 0.06 * Math.exp(-t / 0.01))), 0.5).fade(0.001, 0.13 - 0.05 * vel); s.tone(f * 1.52, 0.2).fade(0.001, 0.035).gain(-9);
  s.noise(0.05).band(700 + 2200 * vel, 0.8).fade(0.0006, 0.006 + 0.008 * vel).gain(-14 + 11 * vel);
}
function brush(s, { vel }) { // wire brush tapped on the snare
  s.noise(0.2).high(700).low(2600 + 4500 * vel, 0.6).each((x, t) => x * (Math.exp(-t / 0.016) + 0.3 * Math.exp(-Math.abs(t - 0.024) / 0.012))).fade(0.0025, 0.06).pan(-0.1); // the wires do not all land at once
  s.noise(0.2).band(2600, 0.5).fade(0.006, 0.035).gain(-7).pan(0.25);
  s.tone(between(s.R, 186, 194), 0.12).fade(0.002, 0.025).gain(-13 + 3 * vel);
}
function sweep(s, { secs, vel }) { // the brush drawn in a circle, as long as the step it has
  const len = clamp(secs, 0.18, 1.4) * 1.15, turn = between(s.R, 0.35, 0.5), top = 1500 + 2600 * vel;
  for (const side of [-0.4, 0.4]) s.noise(len, { color: 'pink' }).high(500).band(slow((t) => 1100 + top * Math.sin(Math.PI * clamp(t / len, 0, 1)) ** 2), 0.55).shape((u) => (Math.sin(Math.PI * u ** turn) ** 2) * (0.8 + 0.2 * Math.sin(u * 40 + side))).pan(side);
}
function clap(s, { vel }) { // a few people, not quite together
  let t = 0; for (let i = 0; i < 4; i++) { const last = i === 3; s.noise(last ? 0.35 : 0.03).high(650).band(between(s.R, 1050, 1350) + 500 * vel, 0.8).fade(0.0006, last ? 0.05 + 0.03 * vel : 0.004).gain(last ? 0 : -4).at(t).pan(between(s.R, -0.4, 0.4)); t += between(s.R, 0.007, 0.013); }
}
function shaker(s, { vel }) { // seeds leaving one side of the shell and landing on the other
  const len = 0.075 + 0.03 * (1 - vel);
  s.noise(len).high(3800).band(5600 + 2600 * vel, 0.6).shape((u) => u ** 1.6 * (1 - u) ** 0.8 * 3).pan(0.05);
  s.grains(9, len * 0.7, (g, at) => g.noise(0.012, { at: at + len * 0.3 }).band(between(g.R, 5000, 9000), 2).fade(0.0005, 0.002).gain(2).pan(between(g.R, -0.4, 0.1)));
}

export const INSTRUMENTS = {
  felt, epiano, keys: epiano, upright, bass, synthbass, logdrum, guitar, mallet, vibes, brass, strings, pad, lead,
  kick, snare, rim, hat, hatOpen, ride, crash, tom: drumhead(128, 0.15), tomLow: drumhead(82, 0.2), conga, brush, sweep, clap, shaker,
};
for (const k of ['kick', 'snare', 'rim', 'hat', 'hatOpen', 'ride', 'crash', 'tom', 'tomLow', 'conga', 'brush', 'sweep', 'clap', 'shaker']) INSTRUMENTS[k].drum = true;
for (const k of ['upright', 'bass', 'synthbass', 'logdrum', 'brass', 'strings', 'pad', 'lead']) INSTRUMENTS[k].glides = true;  // can slide into a note. The others play a quick grace note instead
for (const k of ['synthbass', 'brass', 'strings', 'pad', 'lead']) INSTRUMENTS[k].holds = true;                                 // keeps sounding, so it can swell. The others only fade
for (const k of ['brass', 'strings', 'pad', 'lead']) INSTRUMENTS[k].sings = true;                                              // can do vibrato

// How loud each one sits in a band: the loudness (LUFS) of one full-force note.
export const LEVEL = {
  felt: -20, epiano: -21, keys: -21, upright: -17, bass: -17, synthbass: -18, logdrum: -16, guitar: -20, mallet: -19, vibes: -18, brass: -19, strings: -23, pad: -25, lead: -19,
  kick: -17, snare: -18, rim: -21, hat: -27, hatOpen: -27, ride: -26, crash: -23, tom: -19, tomLow: -19, conga: -21, brush: -25, sweep: -30, clap: -21, shaker: -30,
};
// How much of each one goes into the room. Low things stay dry so the bottom stays clear.
export const SEND = { kick: 0.15, upright: 0.3, bass: 0.2, synthbass: 0.2, logdrum: 0.3, tomLow: 0.6, strings: 1.5, pad: 1.4, brass: 1.3, vibes: 1.2, felt: 1.1, hat: 0.6, shaker: 0.6, sweep: 0.6 };
