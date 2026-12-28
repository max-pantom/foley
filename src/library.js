// Ready-made sounds, written only with sound() and the s.* methods. Use one as it is, or copy its code into
// your project and change it. Each takes { heavy, bright, soft, long, size, seed, room, level }, and a few add
// an option of their own, such as footstep({ surface: 'snow' }).
//
// How they are built: contact (the first instant), body (what is ringing or moving) and air (what is left over).
// The random numbers come from R, so every seed is another performance of the same event.
import { sound } from './core.js';
import { FEEL, pick } from './dsp.js';

// ---------- small helpers. Plain functions, so copy them along with a recipe ----------
const between = (R, a, b) => a + (b - a) * R();
// A smooth random path for u = 0..1. Nothing in nature holds still, so use it for level and for filters.
const wander = (R, points, low, high) => {
  const p = Array.from({ length: points + 2 }, () => between(R, low, high));
  return (u) => { const x = Math.min(0.9999, Math.max(0, u)) * points, i = Math.floor(x), f = x - i; return p[i] + (p[i + 1] - p[i]) * f * f * (3 - 2 * f); };
};
// Rises to 1 at `peak`, then falls. Bigger numbers make a steeper hill.
const swell = (peak = 0.5, rise = 2, fall = 2) => (u) => (u < peak ? Math.max(0, u / peak) ** rise : Math.max(0, (1 - u) / (1 - peak)) ** fall);
// Holds level, with gentle ends. For rain, wind and other beds.
const hold = (secs, edge = 0.4) => (u) => Math.max(0, Math.min(1, (u * secs) / edge, ((1 - u) * secs) / edge)) ** 1.5;
// Turns noise into separate specks at random moments: noise(1).each(dust(300)) is about 300 specks a second.
const dust = (perSecond) => { const edge = 1 - perSecond / 48000; return (x) => (Math.abs(x) < edge ? 0 : Math.sign(x) * ((Math.abs(x) - edge) / (1 - edge)) ** 2); };

// The first contact: a few milliseconds of noise around one pitch. secs: 0.002 is a fingernail, 0.02 is a palm.
// Narrow noise is quieter than wide noise and every burst is different, so drive() brings them all to about full level.
const touch = (s, hz, { at = 0, secs = 0.005, q = 1, gain = 0, pan = 0 } = {}) => s.noise(secs * 8 + 0.01, { at }).band(hz, q).fade(0.0005, secs).drive(2.8 * Math.sqrt((2500 * q) / hz)).gain(gain).pan(pan);

// A soft tuned mallet for interface and game notes: felt on contact, a warm body, overtones that die first.
const mallet = (s, hz, { at = 0, ring = 0.2, gain = 0, pan = 0 } = {}) => {
  s.tone(hz, ring * 5, { at, fm: (t) => 0.3 + 1.1 * Math.exp(-t / 0.045), ratio: 2 }).fade(0.003, ring).gain(gain).pan(pan - 0.12);
  s.tone(hz * 1.003, ring * 4, { at }).fade(0.006, ring * 0.8).gain(gain - 6).pan(pan + 0.3);          // a second one, slightly out, gives width
  s.tone(hz * 2.006, ring * 3, { at }).fade(0.002, ring * 0.45).gain(gain - 14).pan(pan);
  s.tone(hz * 3.93, 0.16, { at }).fade(0.001, 0.028).gain(gain - 13).pan(pan);
  touch(s, 1500, { at, secs: 0.007, q: 0.8, gain: gain - 11, pan });
};
// Air trapped under water sings a note that rises as the bubble shrinks. Small bubbles are higher and shorter.
const bubble = (s, hz, { at = 0, gain = 0, pan = 0, rise = 1.25 } = {}) => s.tone([hz, hz * rise], 45 / hz + 0.012, { at }).fade(0.0015, 9 / hz + 0.002).gain(gain).pan(pan);

// Pink noise carries rumble nobody hears but the meter does, so recipes that keep its low end start with .high(70).

// Two numbers and choices that recipes check, so a mistake explains itself.
const number = (what, v, low, high) => { if (!(typeof v === 'number' && v >= low && v <= high)) throw new Error(`${what} goes from ${low} to ${high}, got ${v}`); return v; };
const choice = (what, v, list) => { if (!list.includes(v)) throw new Error(`No ${what} "${v}". Use: ${list.join(', ')}`); return v; };
const shared = ['seed', 'room', 'level', ...FEEL];
const rest = (name, o, ...own) => { for (const k of Object.keys(o)) if (!shared.includes(k)) throw new Error(`${name} has no option "${k}". Use: ${[...own, ...shared].join(', ')}`); return o; };

// ---------- one footstep on each surface: heel, then toe, then the scrape of the sole ----------
const STEP = {
  wood: (s, R, at, side) => {
    const p = between(R, 0.8, 1.08), toe = at + between(R, 0.075, 0.12);
    touch(s, 2300 * p, { at, secs: 0.005, q: 0.7, gain: -8, pan: side });                                  // the hard edge of the heel
    touch(s, 420 * p, { at, secs: 0.016, q: 1.4, gain: -3, pan: side });                                   // the board flexing: noise, so no two steps hum the same note
    s.ring('wood', { at, pitch: p * 0.72, long: 0.9, soft: 0.4 }).gain(-6).pan(side);
    s.tone([125 * p, 72 * p], 0.25, { at }).fade(0.002, 0.04).gain(-8).pan(side);                          // the hollow under it
    touch(s, 1300 * p, { at: toe, secs: 0.007, gain: -13 + between(R, -2, 3), pan: side });
    s.ring('wood', { at: toe, pitch: p, long: 0.6, soft: 0.6 }).gain(-14).pan(side);
    s.noise(0.14, { at: toe, color: 'pink' }).band([3000, 1800], 0.7).shape(swell(0.25)).gain(-13).pan(side); // sole rolling off
  },
  stone: (s, R, at, side) => {
    const p = between(R, 0.85, 1.15), toe = at + between(R, 0.07, 0.11);
    touch(s, 3000 * p, { at, secs: 0.004, q: 0.7, gain: -3, pan: side });
    touch(s, 900 * p, { at, secs: 0.012, q: 1.2, gain: -2, pan: side });
    s.ring('stone', { at, pitch: p * 1.6, long: 0.9 }).gain(-9).pan(side);                                 // hard and short: stone barely rings
    s.tone([115, 70], 0.16, { at }).fade(0.002, 0.025).gain(-13).pan(side);
    touch(s, 2400 * p, { at: toe, secs: 0.006, q: 0.8, gain: -13, pan: side });
    s.noise(0.16, { at: toe }).each(dust(2500)).band([3600, 2400], 0.8).shape(swell(0.3)).gain(3).pan(side); // grit under the sole
  },
  gravel: (s, R, at, side) => {
    const toe = at + between(R, 0.1, 0.15);
    const stones = (n, from, over, gain) => s.grains(n, over, (g, t) => {
      const big = R() ** 2, pan = side + between(R, -0.3, 0.3), level = gain - 12 * R();
      g.ring('stone', { at: t, pitch: 7 - 5 * big, long: 0.3 + 0.5 * big }).gain(level).pan(pan);
      touch(g, between(R, 1800, 5200), { at: t, secs: 0.003, q: 1.5, gain: level - 2, pan });
    }, { at: from });
    s.noise(0.2, { at, color: 'pink' }).high(70).low([900, 260]).fade(0.004, 0.035).gain(4).pan(side);              // the weight arriving
    stones(14, at, 0.06, -8); stones(20, toe, 0.13, -10);                                                // little stones shoved together, twice
    s.noise(0.36, { at }).each(dust(5000)).band([2300, 3800], 0.6).shape((u) => swell(0.12, 1, 2)(u) + 0.8 * swell(0.5, 4, 2)(u)).gain(10).pan(side);
  },
  grass: (s, R, at, side) => {
    const toe = between(R, 0.4, 0.5), blades = wander(R, 30, 0.15, 1), step = (u) => swell(0.1, 1, 3)(u) + 0.7 * swell(toe, 3, 2)(u);
    touch(s, 260, { at, secs: 0.02, q: 0.9, gain: -9, pan: side });                                        // soft ground
    s.tone([95, 58], 0.2, { at }).fade(0.006, 0.035).gain(-16).pan(side);
    s.noise(0.36, { at }).band([2600, 4600], 0.7).shape((u) => blades(u) * step(u)).gain(-3).pan(side);      // blades brushing past
    s.noise(0.36, { at, color: 'pink' }).band([800, 1300], 0.8).shape((u) => blades(u) * step(u)).gain(-3).pan(side);
    s.grains(12, 0.24, (g, t) => touch(g, between(R, 2500, 6000), { at: t, secs: 0.002, q: 2, gain: between(R, -26, -13), pan: side }), { at });   // stalks snapping
  },
  snow: (s, R, at, side) => {
    const crush = wander(R, 34, 0.05, 1), both = (u) => swell(0.18, 1.2, 2)(u) + 0.85 * swell(0.55, 3, 1.6)(u);
    s.noise(0.42, { at }).each(dust(9000)).band([1100, 1900], 0.9).shape((u) => crush(u) * both(u)).gain(6).pan(side); // crystals breaking, thousands of them
    s.noise(0.42, { at, color: 'pink' }).band([420, 620], 1.1).shape((u) => crush(u) ** 2 * both(u)).gain(-1).pan(side); // the squeak of packed snow
    s.noise(0.34, { at: at + 0.03 }).each(dust(1400)).high(3500).shape(swell(0.4, 1.5, 2)).gain(-8).pan(side);
    s.tone([88, 60], 0.2, { at }).fade(0.012, 0.04).gain(-18).pan(side);
  },
  metal: (s, R, at, side) => {
    const p = between(R, 0.88, 1.14), toe = at + between(R, 0.07, 0.11);
    touch(s, 2800 * p, { at, secs: 0.004, q: 0.7, gain: -5, pan: side });
    s.ring('metal', { at, pitch: p * 0.62, long: 0.2, soft: 0.2 }).gain(-8).pan(side);                     // the plate
    s.ring('metal', { at, pitch: p * 1.63, long: 0.12, soft: 0.15 }).gain(-9).pan(side);
    touch(s, 380 * p, { at, secs: 0.014, q: 1.6, gain: -7, pan: side });
    s.tone([140, 82], 0.2, { at }).fade(0.001, 0.035).gain(-13).pan(side);
    s.ring('metal', { at: toe, pitch: p * 0.81, long: 0.12, soft: 0.3 }).gain(-16).pan(side);
    s.grains(6, 0.09, (g, t) => g.ring('metal', { at: t, pitch: between(R, 3, 6), long: 0.03 }).gain(between(R, -24, -14)).pan(side), { at: at + 0.015 }); // loose bolts rattle
  },
  water: (s, R, at, side) => {
    s.noise(0.3, { at }).band([700, 2200], 0.6).shape(swell(0.07, 1, 3)).gain(-3).pan(side);                // the slap
    s.tone([120, 70], 0.18, { at }).fade(0.003, 0.035).gain(-16).pan(side);
    s.grains(18, 0.28, (g, t) => bubble(g, between(R, 420, 1900), { at: t, gain: between(R, -22, -10), pan: side + between(R, -0.3, 0.3) }), { at: at + 0.02 });
    s.noise(0.4, { at: at + 0.05 }).each(dust(900)).band([4500, 3000], 0.7).shape(swell(0.2, 1, 2)).gain(9).pan(side); // drops landing back
  },
};

// ---------- one key of a keyboard: cap hits plate, case answers, spring lets go ----------
const key = (s, R, { at = 0, gain = 0, big = false, pan = 0 } = {}) => {
  const p = between(R, 0.88, 1.12) * (big ? 0.72 : 1), up = at + between(R, 0.055, 0.085);
  touch(s, 3300 * p, { at, secs: 0.003, q: 0.8, gain: gain - 3, pan });
  touch(s, 950 * p, { at: at + 0.002, secs: 0.009, q: 1.8, gain: gain - 6, pan });                          // the case, a small dry "tock"
  s.ring('plastic', { at: at + 0.002, pitch: p, long: 0.5, soft: 0.4 }).gain(gain - 11).pan(pan);
  s.tone([240 * p, 180 * p], 0.08, { at: at + 0.002 }).fade(0.001, 0.011).gain(gain - 15).pan(pan);
  touch(s, 4200 * p, { at: up, secs: 0.0025, gain: gain - 14 + between(R, -3, 2), pan });
  if (big) s.ring('metal', { at: at + 0.004, pitch: 2.1 * p, long: 0.05, soft: 0.4 }).gain(gain - 20).pan(pan); // the wire under a space bar
};

export const library = {
  // ==================== contact ====================
  impact: (o = {}) => sound('impact', (s, R) => {
    const p = between(R, 0.86, 1.16), late = between(R, 0.004, 0.012);
    touch(s, 2600 * p, { secs: 0.006, q: 0.5, gain: -3 });                                                  // contact
    s.noise(0.4, { color: 'pink' }).high(70).low([7000, 320]).fade(0.0008, 0.055).drive(3).gain(1);                   // the surface gives way: bright, then quickly dull
    s.tone((t) => p * (50 + 95 * Math.exp(-t / 0.02)), 0.7).fade(0.001, 0.13).drive(2).gain(-4);            // weight: a note that falls as it lands
    s.ring('wood', { at: late, pitch: p * 0.9, long: 1.7, soft: 0.2 }).gain(-7).pan(-0.15);                 // the part a phone can play
    touch(s, 520 * p, { at: late, secs: 0.035, q: 1.2, gain: -5, pan: 0.2 });
    s.noise(1, { color: 'pink' }).band([700, 260], 0.6).fade(0.02, 0.16).gain(-9);                          // air pushed around the room
    s.grains(9, 0.4, (g, t) => g.ring('stone', { at: t, pitch: between(R, 1.5, 5), long: 0.7 }).gain(between(R, -31, -19)).pan(between(R, -0.6, 0.6)), { at: 0.09 }); // small things settle
  }, { room: 'room', ...o }),

  tap: (o = {}) => sound('tap', (s, R) => {
    const p = between(R, 0.86, 1.16);
    touch(s, 1900 * p, { secs: 0.006, q: 0.7, gain: -6 });                                                  // a fingertip is soft, so no hard click
    touch(s, 520 * p, { secs: 0.013, q: 2.2, gain: -5, pan: 0.1 });                                         // the table, as short noise: drier than a ringing note
    s.ring('wood', { pitch: 2.1 * p, long: 0.4, soft: 0.5 }).gain(-13).pan(-0.1);
  }, { room: 'small', ...o }),

  click: (o = {}) => sound('click', (s, R) => {
    const p = between(R, 0.9, 1.12), back = between(R, 0.07, 0.1);
    for (const [at, gain, tune] of [[0, 0, 1], [back, -7, 1.22]]) {                                         // a button goes down, then comes back lighter
      touch(s, 3600 * p * tune, { at, secs: 0.0025, gain: gain - 3 });
      touch(s, 1250 * p * tune, { at: at + 0.001, secs: 0.005, q: 2.5, gain: gain - 6 });
      s.ring('plastic', { at: at + 0.001, pitch: 1.7 * p * tune, long: 0.3, soft: 0.2 }).gain(gain - 12);
    }
  }, { room: 'small', ...o }),

  thud: (o = {}) => sound('thud', (s, R) => {
    const p = between(R, 0.86, 1.16);
    s.noise(0.25, { color: 'pink' }).high(70).low([2200, 260]).fade(0.003, 0.035).gain(6);                           // something soft and heavy: dull from the start
    touch(s, 380 * p, { secs: 0.028, q: 1.1, gain: -4 });
    s.tone((t) => p * (58 + 45 * Math.exp(-t / 0.03)), 0.5).fade(0.004, 0.08).drive(1.6).gain(-6);
    s.ring('wood', { at: 0.006, pitch: 1.15 * p, long: 0.8, soft: 0.8 }).gain(-12).pan(0.2);                 // the floor answers
    s.noise(0.5, { at: 0.03, color: 'pink' }).band([1300, 600], 0.7).shape(swell(0.12, 1, 3)).gain(-9).pan(-0.3); // cloth and dust settling
  }, { room: 'room', ...o }),

  // times: how many raps
  knock: ({ times = 3, ...o } = {}) => sound('knock', (s, R) => {
    let at = 0; const door = between(R, 0.88, 1.12);                                                       // one door for the whole take
    for (let i = 0; i < number('knock times', times, 1, 12); i++) {
      const p = door * between(R, 0.97, 1.03), gain = between(R, -3, 0) - (i % 3 === 1 ? 2 : 0);             // each rap lands on a slightly different spot
      touch(s, 1900 * p, { at, secs: 0.004, q: 0.7, gain: gain - 5 });                                      // bone
      touch(s, 640 * p, { at, secs: 0.012, q: 1.6, gain: gain - 4 });
      s.ring('wood', { at, pitch: 1.25 * p, long: 0.8, soft: 0.3 }).gain(gain - 8);                         // the panel
      touch(s, 210 * p, { at, secs: 0.03, q: 2, gain: gain - 9, pan: 0.15 });                               // the hollow behind it
      at += between(R, 0.15, 0.19);
    }
  }, { room: 'room', ...rest('knock', o, 'times') }),

  slap: (o = {}) => sound('slap', (s, R) => {
    const p = between(R, 0.85, 1.18);
    for (const at of [0, between(R, 0.003, 0.006), between(R, 0.008, 0.013)]) touch(s, between(R, 1500, 3600) * p, { at, secs: 0.006, q: 0.7, gain: -4 - at * 500, pan: between(R, -0.2, 0.2) }); // fingers do not land together
    touch(s, 850 * p, { secs: 0.016, q: 1.3, gain: -5 });                                                   // the cupped air of a palm
    s.tone([240 * p, 140 * p], 0.12).fade(0.001, 0.05).gain(-17);
  }, { room: 'room', ...o }),

  // creak: 0 for an oiled hinge, 1 for a haunted house
  doorOpen: ({ creak = 0.4, ...o } = {}) => sound('doorOpen', (s, R) => {
    number('doorOpen creak', creak, 0, 1);
    const p = between(R, 0.9, 1.12), go = between(R, 0.16, 0.22), secs = 0.9;
    s.ring('metal', { pitch: 1.6 * p, long: 0.06, soft: 0.4 }).gain(-13);                                   // handle down
    touch(s, 2300 * p, { secs: 0.005, gain: -7 });
    s.ring('metal', { at: go - 0.03, pitch: 1.3 * p, long: 0.05, soft: 0.3 }).gain(-10);                      // the bolt slides clear
    touch(s, 3000 * p, { at: go - 0.03, secs: 0.005, gain: -8 });
    touch(s, 480 * p, { at: go, secs: 0.02, q: 1.3, gain: -7 });                                              // the door leaves its frame
    s.ring('wood', { at: go, pitch: 0.8 * p, long: 0.9, soft: 0.5 }).gain(-13);
    s.noise(secs, { at: go, color: 'pink' }).band([350, 900], 0.8).shape(swell(0.35, 1.2, 1.6)).gain(-9).pan(0.3);
    if (creak > 0) {                                                                                         // a hinge sticks and slips: a slow buzz through narrow wood resonances
      const slip = wander(R, 9, 34, 105), shake = wander(R, 70, 0.75, 1.25), press = wander(R, 12, 0.05, 1), hinge = (t) => slip(t / secs) * shake(t / secs);
      for (const [hz, gain, pan] of [[620, 0, 0.1], [1350, -3, 0.3], [2700, -9, 0.2]]) s.tone(hinge, secs, { at: go + 0.05, wave: 'saw' }).band(hz * p, 7).shape((u) => press(u) * swell(0.4, 0.8, 1)(u)).gain(gain - 3 + 14 * creak).pan(pan);
    }
  }, { room: 'room', ...rest('doorOpen', o, 'creak') }),

  doorClose: (o = {}) => sound('doorClose', (s, R) => {
    const p = between(R, 0.88, 1.12), shut = 0.24, bolt = shut + between(R, 0.02, 0.035);
    s.noise(0.28, { color: 'pink' }).band([260, 900], 0.8).shape(swell(0.85, 2.5, 1)).gain(-9).pan(-0.3);     // air squeezed out just before it shuts
    s.noise(0.3, { at: shut, color: 'pink' }).high(70).low([5200, 280]).fade(0.0008, 0.035).drive(2.5).gain(2);
    s.tone([118 * p, 58 * p], 0.45, { at: shut }).fade(0.001, 0.07).drive(1.6).gain(-6);
    touch(s, 340 * p, { at: shut, secs: 0.035, q: 1.2, gain: -4, pan: 0.15 });                               // the whole panel
    s.ring('wood', { at: shut, pitch: 0.75 * p, long: 1.6, soft: 0.3 }).gain(-9).pan(0.15);
    s.ring('wood', { at: shut + 0.004, pitch: 1.35 * p, long: 0.9, soft: 0.2 }).gain(-10).pan(-0.2);         // the frame
    s.ring('metal', { at: bolt, pitch: 1.6 * p, long: 0.06, soft: 0.1 }).gain(-12);                           // the bolt springs home
    touch(s, 2900 * p, { at: bolt, secs: 0.004, gain: -7 });
    s.grains(4, 0.1, (g, t) => touch(g, between(R, 700, 2200), { at: t, secs: 0.004, q: 2, gain: between(R, -22, -15) }), { at: bolt + 0.03 }); // loose handle
  }, { room: 'room', ...o }),

  latch: (o = {}) => sound('latch', (s, R) => {
    const p = between(R, 0.88, 1.14), second = between(R, 0.045, 0.075);
    for (const [at, gain, tune] of [[0, -6, 1.3], [second, 0, 1]]) {                                         // tick, then the heavier clack
      touch(s, 3400 * p * tune, { at, secs: 0.0035, q: 0.8, gain: gain - 3 });
      s.ring('metal', { at, pitch: 3.1 * p * tune, long: 0.05, soft: 0.1 }).gain(gain - 10).pan(0.12);
      s.ring('metal', { at, pitch: 1.2 * p * tune, long: 0.045, soft: 0.2 }).gain(gain - 11).pan(-0.12);     // the plate it is screwed to
    }
    touch(s, 480 * p, { at: second, secs: 0.012, q: 1.5, gain: -8 });
  }, { room: 'small', ...o }),

  // of: what falls
  drop: ({ of = 'wood', ...o } = {}) => sound('drop', (s, R) => {
    choice('drop material', of, ['wood', 'metal', 'plastic', 'stone', 'glass']);
    const tune = { wood: 1.5, metal: 1.6, plastic: 1, stone: 1.8, glass: 1.1 }[of], ring = { wood: 1, metal: 0.35, plastic: 1.1, stone: 1.2, glass: 0.5 }[of];
    let at = 0, wait = between(R, 0.2, 0.26), gain = 0;
    for (let i = 0; i < 9 && wait > 0.018; i++) {                                                           // each bounce is quieter and comes sooner
      const p = tune * between(R, 0.9, 1.12);                                                               // it lands on another corner, so another note
      touch(s, between(R, 1900, 3600), { at, secs: 0.004, q: 0.7, gain: gain - 6 });
      s.ring(of, { at, pitch: p, long: ring, soft: 0.1 - gain / 60 }).gain(gain - 9).pan(i * 0.06);
      touch(s, 780 * p / tune, { at, secs: 0.01, q: 1.5, gain: gain - 8 });
      touch(s, 330, { at, secs: 0.014, q: 1.3, gain: gain * 1.4 - 9 });                                      // the floor
      at += wait; wait *= between(R, 0.55, 0.68); gain -= between(R, 3, 5);
    }
  }, { room: 'room', ...rest('drop', o, 'of') }),

  // surface: wood, stone, gravel, grass, snow, metal, water
  footstep: ({ surface = 'wood', ...o } = {}) => sound('footstep', (s, R) => {
    pick('surface', surface, STEP)(s, R, 0, between(R, -0.12, 0.12));
  }, { room: ['wood', 'stone', 'metal'].includes(surface) ? 'room' : 'outdoor', ...rest('footstep', o, 'surface') }),

  // steps: how many. pace: steps per second, 1.8 walks and 3 runs
  footsteps: ({ surface = 'wood', steps = 6, pace = 1.8, ...o } = {}) => sound('footsteps', (s, R) => {
    number('footsteps steps', steps, 1, 60); number('footsteps pace', pace, 0.5, 6);
    for (let i = 0; i < steps; i++) pick('surface', surface, STEP)(s, R, i / pace + between(R, 0, 0.045), i % 2 ? 0.2 : -0.2);  // left, right, never quite even
  }, { room: ['wood', 'stone', 'metal'].includes(surface) ? 'room' : 'outdoor', ...rest('footsteps', o, 'surface', 'steps', 'pace') }),

  // ==================== movement ====================
  // to: 'right', 'left' or 'middle'
  whoosh: ({ to = 'right', ...o } = {}) => sound('whoosh', (s, R) => {
    const way = { left: -1, right: 1, middle: 0 }[choice('whoosh direction', to, ['left', 'right', 'middle'])], p = between(R, 0.82, 1.2), secs = 0.8;
    const air = (t) => p * (300 + 2000 * swell(0.42, 1.6, 1.3)(t / secs)), rough = wander(R, 26, 0.7, 1);       // the filter rises and falls with the speed
    s.noise(secs, { color: 'pink' }).band(air, 1.1).shape((u) => rough(u) * swell(0.38, 2.4, 2.6)(u)).pan(-0.7 * way);  // the side it comes from peaks first
    s.noise(secs, { color: 'pink' }).band(air, 1.1).shape((u) => rough(u) * swell(0.46, 2.6, 2.4)(u)).pan(0.7 * way);   // the side it goes to peaks later
    s.noise(secs, { color: 'brown' }).low([180, 420]).shape(swell(0.42, 3, 3)).gain(-13);                     // the push of air behind it
    s.noise(secs).high(3500).shape(swell(0.43, 5, 4)).gain(between(R, -21, -15));                              // edge
  }, { room: 'room', ...rest('whoosh', o, 'to') }),

  swish: (o = {}) => sound('swish', (s, R) => {
    const p = between(R, 0.85, 1.2), secs = 0.26, wire = (t) => p * (1500 + 3200 * swell(0.45, 1.4, 1.2)(t / secs));
    s.noise(secs).band(wire, 2.2).shape(swell(0.42, 2.2, 2.4)).pan(-0.4);                                    // thin and quick: a narrower band, set higher
    s.noise(secs).band((t) => 0.7 * wire(t), 1.6).shape(swell(0.5, 2.6, 2)).gain(-2).pan(0.4);
    s.noise(secs, { color: 'pink' }).band([500, 900], 0.8).shape(swell(0.45, 2, 3)).gain(-6);                 // the arm behind the stick
  }, { room: 'small', ...o }),

  riser: (o = {}) => sound('riser', (s, R) => {
    const secs = 2.4, root = 98 * between(R, 0.94, 1.06), cut = (u) => Math.min(1, (1 - u) * 160);                // stops dead at 2.4 s, so the silence hits too
    const beat = between(R, 5, 7), turns = (u) => beat * (u + 1.6 * u ** 3), pulse = (u) => 0.62 + 0.38 * Math.cos(2 * Math.PI * (turns(1) - turns(u))); // a flutter that speeds up and peaks exactly at the end
    for (const side of [-1, 1]) {
      s.noise(secs, { color: 'pink' }).band([280, 5200 * between(R, 0.9, 1.1)], 1.2).shape((u) => u ** 1.9 * cut(u) * pulse(u)).gain(1).pan(0.6 * side);
      s.tone([root * (1 + 0.004 * side), root * 4.03 * (1 + 0.006 * side)], secs, { wave: 'saw' }).low([260, 3400], 1.1).shape((u) => u ** 1.7 * cut(u)).gain(-10).pan(0.45 * side);
    }
    s.tone([root * 1.5, root * 6], secs, { fm: [0.2, 2.2], ratio: 1.5 }).low(3500).shape((u) => u ** 2.6 * cut(u) * pulse(u)).gain(-13);
    s.noise(secs, { color: 'brown' }).low([90, 320]).shape((u) => u ** 2 * cut(u)).gain(-14);
  }, { room: 'hall', ...o }),

  // to: 'right' or 'left'
  passby: ({ to = 'right', ...o } = {}) => sound('passby', (s, R) => {
    const way = choice('passby direction', to, ['left', 'right']) === 'left' ? -1 : 1, secs = 2.6, hz = between(R, 74, 98), near = 0.22;
    const x = (t) => (t - secs / 2) / near, doppler = (t) => 1 - (0.12 * x(t)) / Math.sqrt(1 + x(t) ** 2);        // the note drops as it goes past
    const close = (u) => (1 / Math.sqrt(1 + x(u * secs) ** 2)) ** 1.25 * hold(secs, 0.35)(u), wobble = wander(R, 40, 0.985, 1.015);
    for (const [side, late] of [[-1, -0.045], [1, 0.045]]) {                                                  // one ear hears it first
      const ear = (u) => close(u - (late * way));
      s.noise(secs, { color: 'pink' }).band((t) => 420 + 1500 * close(t / secs), 0.7).shape(ear).gain(2).pan(0.75 * side); // tyres and air
      s.tone((t) => hz * doppler(t) * wobble(t / secs) * (1 + 0.003 * side), secs, { wave: 'saw' }).low((t) => 260 + 1500 * close(t / secs), 0.9).shape(ear).gain(-7).pan(0.6 * side);
      s.tone((t) => hz * 2.99 * doppler(t) * wobble(t / secs), secs, { fm: 1.6, ratio: 0.5 }).shape(ear).gain(-12).pan(0.5 * side);
    }
  }, { room: 'outdoor', ...rest('passby', o, 'to') }),

  slide: (o = {}) => sound('slide', (s, R) => {
    const secs = 0.62, p = between(R, 0.85, 1.18), drag = wander(R, 34, 0.35, 1), go = (u) => drag(u) * swell(0.3, 0.6, 0.9)(u);
    s.noise(secs, { color: 'pink' }).band([900 * p, 620 * p], 1.1).shape(go).gain(-2).pan(-0.15);               // friction, never perfectly smooth
    s.noise(secs).each(dust(2600)).band([2600 * p, 1700 * p], 0.8).shape(go).gain(10).pan(0.25);                  // grit caught underneath
    s.noise(secs, { color: 'brown' }).band(230 * p, 1.6).shape((u) => go(u) ** 1.5).gain(-9);                    // the object hums as it drags
    touch(s, 520 * p, { at: secs - 0.02, secs: 0.018, q: 1.2, gain: -10, pan: 0.15 });                        // and it stops against something
    touch(s, 2100 * p, { at: secs - 0.02, secs: 0.005, gain: -14, pan: 0.15 });
    s.ring('wood', { at: secs - 0.02, pitch: 1.1 * p, soft: 0.4 }).gain(-17).pan(0.15);
  }, { room: 'room', ...o }),

  cloth: (o = {}) => sound('cloth', (s, R) => {
    let at = 0;
    for (let i = 0; i < 3; i++) {                                                                            // a sleeve moves in a few overlapping folds
      const secs = between(R, 0.16, 0.3), fold = wander(R, 14, 0.2, 1), hz = between(R, 700, 1500);
      s.noise(secs, { at, color: 'pink' }).band([hz, hz * between(R, 1.2, 1.9)], 0.7).shape((u) => fold(u) * swell(0.35, 1.3, 1.6)(u)).gain(between(R, -5, 0)).pan(between(R, -0.4, 0.4));
      s.noise(secs, { at }).each(dust(1800)).high(3000).shape(swell(0.4)).gain(-13);
      at += secs * between(R, 0.45, 0.75);
    }
    s.noise(0.12, { at: at * 0.6, color: 'pink' }).high(70).low([900, 300]).fade(0.008, 0.025).gain(-7);                // a soft flap at the end of the move
  }, { room: 'small', ...o }),

  pageTurn: (o = {}) => sound('pageTurn', (s, R) => {
    const secs = 0.42, bend = wander(R, 22, 0.1, 1), p = between(R, 0.88, 1.15);
    s.noise(secs).band((t) => p * (1600 + 2600 * swell(0.55)(t / secs)), 0.9).shape((u) => bend(u) * swell(0.5, 1.2, 1.4)(u)).gain(-4).pan(0.35);  // the sheet lifts and swings over
    s.noise(secs, { color: 'pink' }).band([500, 1000], 0.9).shape((u) => bend(u) * swell(0.6, 1.5, 1.5)(u)).gain(-2).pan(-0.2);
    s.grains(11, 0.3, (g, t) => touch(g, between(R, 1800, 5200), { at: t, secs: 0.003, q: 2.5, gain: between(R, -20, -8), pan: between(R, -0.3, 0.4) }), { at: 0.02 }); // stiff paper ticks as it bends
    touch(s, 800 * p, { at: secs * 0.88, secs: 0.016, q: 0.8, gain: -11, pan: -0.3 });     // it lands on the other pages
  }, { room: 'small', ...o }),

  // ==================== interface ====================
  // on: true goes up, false goes down
  toggle: ({ on = true, ...o } = {}) => sound('toggle', (s, R) => {
    if (typeof on !== 'boolean') throw new Error(`toggle on is true or false, got ${on}`);
    const p = between(R, 0.94, 1.07), gap = between(R, 0.05, 0.066);
    for (const [at, gain, tune] of [[0, -4, on ? 1 : 1.26], [gap, 0, on ? 1.33 : 0.84]]) {                    // direction tells you the state without looking
      touch(s, 2700 * p * tune, { at, secs: 0.003, gain: gain - 6 });
      touch(s, 900 * p * tune, { at, secs: 0.008, q: 4, gain: gain - 5 });                                    // narrow noise has a pitch but does not beep
      s.ring('plastic', { at, pitch: 0.8 * p * tune, long: 0.7, soft: 0.4 }).gain(gain - 12);
    }
  }, { room: 'small', ...o, ...rest('toggle', o, 'on') }),

  tick: (o = {}) => sound('tick', (s, R) => {
    const p = between(R, 0.9, 1.12);
    touch(s, 3900 * p, { secs: 0.002, q: 1.2, gain: -5 });
    touch(s, 1500 * p, { secs: 0.004, q: 3, gain: -8 });                                                      // a tiny body, so it is not only a spike
    s.ring('wood', { pitch: 5.2 * p, long: 0.12, soft: 0.2 }).gain(-17);
  }, { room: 'small', ...o }),

  pop: (o = {}) => sound('pop', (s, R) => {
    const p = between(R, 0.86, 1.18);
    s.tone((t) => p * (300 + 620 * Math.min(1, t / 0.035) ** 1.5), 0.13, { fm: 0.5, ratio: 2 }).fade(0.0003, 0.02);                     // lips or a bubble: the note jumps up and is gone
    s.tone((t) => p * (610 + 900 * Math.min(1, t / 0.03)), 0.08).fade(0.001, 0.01).gain(-14);
    touch(s, 1700 * p, { secs: 0.004, q: 0.8, gain: -10 });                            // the skin of it breaking
    s.noise(0.09, { at: 0.012, color: 'pink' }).band([900, 1800], 0.8).fade(0.004, 0.016).gain(-7);
  }, { room: 'small', ...o }),

  success: (o = {}) => sound('success', (s, R) => {
    const hz = 523.25 * between(R, 0.985, 1.015), gap = between(R, 0.085, 0.105);
    mallet(s, hz, { ring: 0.11, gain: -5, pan: -0.15 });
    mallet(s, hz * 1.5, { at: gap, ring: 0.2, gain: -1, pan: 0.1 });                                           // up a fifth: finished, not surprised
    mallet(s, hz * 2, { at: gap + 0.012, ring: 0.16, gain: between(R, -15, -11), pan: 0.3 });
    s.tone([hz / 2, hz / 2], 0.4, { at: gap }).fade(0.01, 0.09).gain(-13);                                      // warmth underneath
  }, { room: 'room', ...o }),

  error: (o = {}) => sound('error', (s, R) => {
    const hz = 311 * between(R, 0.97, 1.03), gap = between(R, 0.12, 0.14);
    for (const [at, gain, tune] of [[0, -2, 1], [gap, 0, 0.84]]) {                                            // two dull steps down: no, without scolding
      s.tone(hz * tune, 0.3, { at, wave: 'triangle' }).low([2600, 600]).fade(0.004, 0.05).gain(gain - 3);
      s.tone(hz * tune * 1.06, 0.2, { at }).fade(0.004, 0.035).gain(gain - 9).pan(0.25);                       // a close neighbour rubs against it
      touch(s, 900 * tune, { at, secs: 0.012, q: 1.5, gain: gain - 8 });                                      // a knuckle on wood, so it is an object and not a beep
    }
  }, { room: 'small', ...o }),

  notify: (o = {}) => sound('notify', (s, R) => {
    const hz = 659.25 * between(R, 0.985, 1.015), gap = between(R, 0.13, 0.15);
    mallet(s, hz * 1.335, { ring: 0.17, gain: -1, pan: 0.15 });                                                // a fourth, falling and then left hanging
    mallet(s, hz, { at: gap, ring: 0.3, gain: -2, pan: -0.15 });
    s.ring('bell', { at: gap, hz: hz * 2, long: 0.22, soft: 0.2 }).gain(-22).pan(0.35);                          // a little glint on top
  }, { room: 'room', ...o }),

  typing: (o = {}) => sound('typing', (s, R) => { key(s, R); }, { room: 'small', ...o }),

  // keys: how many. speed: keys per second
  typingRun: ({ keys = 14, speed = 7.5, ...o } = {}) => sound('typingRun', (s, R) => {
    number('typingRun keys', keys, 1, 300); number('typingRun speed', speed, 1, 20);
    let at = 0, word = 3 + Math.floor(R() * 4);
    for (let i = 0; i < keys; i++) {
      const space = word-- === 0; if (space) word = 2 + Math.floor(R() * 6);
      key(s, R, { at, big: space, gain: between(R, -5, 0), pan: space ? 0 : between(R, -0.35, 0.35) });
      at += ((space ? 1.35 : 0.72 + 0.5 * R() ** 2) + (R() < 0.08 ? 1.2 : 0)) / speed;                         // quick inside a word, a breath between words
    }
  }, { room: 'small', ...rest('typingRun', o, 'keys', 'speed') }),

  send: (o = {}) => sound('send', (s, R) => {
    const p = between(R, 0.9, 1.12), secs = 0.34;
    s.noise(secs, { color: 'pink' }).band([600 * p, 3600 * p], 1.3).shape(swell(0.35, 1.2, 2.2)).gain(-3).pan(-0.25);    // a small thing leaving quickly
    s.noise(secs, { color: 'pink' }).band([500 * p, 2900 * p], 1.1).shape(swell(0.5, 1.8, 2)).gain(-4).pan(0.45);
    s.tone([340 * p, 760 * p], 0.2, { fm: 0.6, ratio: 2 }).fade(0.008, 0.04).gain(-15);
    touch(s, 1700, { secs: 0.005, gain: -15 });
  }, { room: 'small', ...o }),

  shutter: (o = {}) => sound('shutter', (s, R) => {
    const p = between(R, 0.9, 1.12), open = between(R, 0.05, 0.075);
    for (const [at, gain, tune] of [[0, -1, 1], [0.011, -6, 1.5], [open, 0, 1.12], [open + 0.014, -7, 1.7]]) {   // mirror up, curtain, curtain, mirror down
      touch(s, 2900 * p * tune, { at, secs: 0.005, q: 0.7, gain: gain - 4 });
      s.ring('metal', { at, pitch: 2.9 * p * tune, long: 0.03, soft: 0.1 }).gain(gain - 13).pan(0.15);
      touch(s, 720 * p * tune, { at, secs: 0.009, q: 1.8, gain: gain - 7, pan: -0.15 });
    }
    s.noise(open, { at: 0.012, color: 'pink' }).band([1800, 2600], 2).shape(swell(0.5, 1, 1)).gain(-6);         // a tiny motor in between
  }, { room: 'small', ...o }),

  // ==================== nature ====================
  // on: what the rain falls on. seconds: more rain, not slower rain
  rain: ({ on = 'ground', seconds = 5, ...o } = {}) => sound('rain', (s, R) => {
    number('rain seconds', seconds, 1, 60);
    const [low, high, body, wet] = pick('rain surface', on, { ground: [1400, 6500, 1500, 6], leaves: [2200, 7500, 2600, 2], roof: [900, 4200, 750, 0] }), ends = hold(seconds, 0.5), sky = wander(R, seconds * 2, 0.75, 1);
    for (const side of [-0.8, 0.8]) {
      s.noise(seconds, { color: 'pink' }).high(500).low(high).shape((u) => ends(u) * sky(u)).gain(-13).pan(side);       // far rain, blurred together
      s.noise(seconds).each(dust(900)).band(low * between(R, 0.9, 1.1), 0.6).shape((u) => ends(u) * sky(u)).gain(3).pan(side); // thousands of small drops
      s.noise(seconds).each(dust(140)).band(high * between(R, 0.8, 1), 0.8).shape(ends).gain(-1).pan(side * 0.7);
    }
    s.grains(seconds * 26, seconds - 0.7, (g, t) => touch(g, body * between(R, 0.6, 2), { at: t, secs: between(R, 0.002, 0.007), q: 1.5, gain: -14 - 16 * R(), pan: between(R, -0.8, 0.8) }), { at: 0.3 }); // near drops, each its own size
    s.grains(seconds * wet, seconds - 0.7, (g, t) => bubble(g, between(R, 900, 3200), { at: t, gain: between(R, -30, -17), pan: between(R, -0.7, 0.7) }), { at: 0.3 }); // plinks where water has gathered
  }, { room: 'outdoor', ...rest('rain', o, 'on', 'seconds') }),

  wind: ({ seconds = 5, ...o } = {}) => sound('wind', (s, R) => {
    number('wind seconds', seconds, 2, 60);
    const ends = hold(seconds, 0.9), gust = wander(R, Math.ceil(seconds * 0.9), 0.12, 1), p = between(R, 0.85, 1.18);
    for (const side of [-1, 1]) {
      const own = wander(R, Math.ceil(seconds * 3), 0.7, 1.1), force = (u) => gust(u - side * 0.012) * own(u);      // both ears share the gusts, not the detail
      s.noise(seconds, { color: 'pink' }).band((t) => p * (230 + 720 * force(t / seconds)), 1.3).shape((u) => ends(u) * force(u) ** 1.4).gain(1).pan(0.7 * side);   // stronger wind is louder and higher
      s.noise(seconds, { color: 'pink' }).band((t) => p * (620 + 520 * force(t / seconds)), 14).shape((u) => ends(u) * force(u) ** 2.4).gain(8).pan(0.5 * side);     // a faint whistle in the gaps
      s.noise(seconds).high(2600).low(7000).shape((u) => ends(u) * force(u) ** 3).gain(-15).pan(0.9 * side);
    }
    s.noise(seconds, { color: 'brown' }).low(150).shape((u) => ends(u) * gust(u)).gain(-19);
  }, { room: 'outdoor', ...rest('wind', o, 'seconds') }),

  fire: ({ seconds = 5, ...o } = {}) => sound('fire', (s, R) => {
    number('fire seconds', seconds, 1, 60);
    const ends = hold(seconds, 0.35), flame = wander(R, Math.ceil(seconds * 9), 0.25, 1), busy = wander(R, Math.ceil(seconds * 3), 0, 1);
    s.noise(seconds, { color: 'brown' }).band(170, 0.7).shape((u) => ends(u) * flame(u)).gain(-16);             // the flame flapping
    s.noise(seconds, { color: 'pink' }).band((t) => 420 + 380 * flame(t / seconds), 0.7).shape((u) => ends(u) * flame(u)).gain(-8).pan(-0.2); // its breath
    for (const side of [-0.5, 0.5]) s.noise(seconds).each(dust(55)).band(between(R, 2200, 3800), 0.8).shape((u) => ends(u) * busy(u) ** 2).gain(8).pan(side); // fine crackle comes in flurries
    s.grains(Math.round(seconds * 5), seconds - 0.5, (g, t) => {                                             // pops: sap bursting inside the wood
      const hz = between(R, 900, 3200), pan = between(R, -0.5, 0.5), gain = -8 - 16 * R() ** 0.7;
      touch(g, hz, { at: t, secs: between(R, 0.002, 0.007), q: 1.6, gain: gain - 2, pan });
      g.ring('wood', { at: t, pitch: hz / 420, long: 0.25, soft: 0.2 }).gain(gain - 13).pan(pan);
    }, { at: 0.1 });
  }, { room: 'small', ...rest('fire', o, 'seconds') }),

  waterDrop: (o = {}) => sound('waterDrop', (s, R) => {
    const hz = between(R, 620, 980), late = between(R, 0.014, 0.024);
    touch(s, 4200, { secs: 0.002, gain: -17 });                                                 // the drop touches the surface
    s.tone((t) => hz * (1 + 1.1 * (t / 0.09) ** 1.4), 0.16, { at: late }).fade(0.0003, 0.024);                    // the bubble it traps, rising as it closes
    s.tone((t) => hz * 1.62 * (1 + 0.8 * (t / 0.09) ** 1.4), 0.1, { at: late + 0.004 }).fade(0.001, 0.011).gain(-11).pan(0.15);
    bubble(s, hz * between(R, 1.3, 1.7), { at: late + between(R, 0.09, 0.15), gain: between(R, -20, -13), pan: between(R, -0.4, 0.4), rise: 1.5 }); // a smaller one follows
  }, { room: { type: 'hall', wet: 0.2, secs: 1.6 }, ...o }),

  stream: ({ seconds = 5, ...o } = {}) => sound('stream', (s, R) => {
    number('stream seconds', seconds, 1, 60);
    const ends = hold(seconds, 0.5);
    for (const side of [-0.7, 0.7]) { const run = wander(R, Math.ceil(seconds * 8), 0.45, 1); s.noise(seconds, { color: 'pink' }).band((t) => 700 + 900 * run(t / seconds), 0.7).shape((u) => ends(u) * run(u)).gain(-7).pan(side); }
    s.grains(seconds * 75, seconds - 0.5, (g, t) => {                                                       // running water is mostly bubbles of every size
      const hz = 330 * 9 ** (R() ** 1.3), edge = Math.min(1, t / 0.5, (seconds - t) / 0.6);
      bubble(g, hz, { at: t, gain: between(R, -22, -5) - hz / 500 - 12 * (1 - Math.max(0, edge)), pan: between(R, -0.75, 0.75), rise: between(R, 1.02, 1.5) });
    }, { at: 0.05 });
    s.noise(seconds).each(dust(350)).band(4200, 0.7).shape(ends).gain(3);                                      // light splashing on top
  }, { room: 'outdoor', ...rest('stream', o, 'seconds') }),

  splash: (o = {}) => sound('splash', (s, R) => {
    const p = between(R, 0.85, 1.15), spray = wander(R, 18, 0.45, 1);
    s.noise(0.3, { color: 'pink' }).high(70).low([6000, 450]).fade(0.001, 0.05).drive(2).gain(3);                             // the slap on the surface
    s.tone([150 * p, 62 * p], 0.3).fade(0.002, 0.05).gain(-13);
    for (const side of [-0.6, 0.6]) s.noise(0.9, { at: 0.03, color: 'pink' }).band([2400 * p, 1000 * p], 0.6).shape((u) => spray(u) * swell(0.1, 1, 2.6)(u)).gain(-3).pan(side);   // water thrown up
    s.grains(26, 0.6, (g, t) => bubble(g, 260 * 7 ** R() * p, { at: t, gain: between(R, -20, -7), pan: between(R, -0.6, 0.6), rise: between(R, 1.1, 1.6) }), { at: 0.05 });  // the hole filling in
    s.grains(34, 0.75, (g, t) => touch(g, between(R, 2000, 6000), { at: t, secs: 0.003, q: 1.5, gain: between(R, -26, -11), pan: between(R, -0.8, 0.8) }), { at: 0.25 }); // spray coming back down
  }, { room: 'outdoor', ...o }),

  // distance: 'near' cracks first, 'far' only rolls
  thunder: ({ distance = 'near', ...o } = {}) => sound('thunder', (s, R) => {
    const near = choice('thunder distance', distance, ['near', 'far']) === 'near', secs = near ? 4.6 : 5.6;
    if (near) s.grains(13, 0.34, (g, t) => g.noise(0.3, { at: t }).low([between(R, 2500, 8000), 500]).fade(0.0006, between(R, 0.01, 0.05)).drive(2).gain(between(R, -7, 3) - t * 8).pan(between(R, -0.7, 0.7))); // the bolt is long, so its crack arrives in pieces
    for (const side of [-0.6, 0.6]) {
      const roll = wander(R, 17, 0.08, 1);                                                                   // echoes from hills and clouds, at uneven times
      s.noise(secs, { at: near ? 0.05 : 0, color: 'brown' }).low(near ? [1300, 130] : [420, 110]).shape((u) => roll(u) * swell(near ? 0.06 : 0.25, 1, 1.8)(u)).drive(1.8).gain(-3).pan(side);
      s.noise(secs, { at: near ? 0.05 : 0, color: 'pink' }).band(near ? [900, 260] : [380, 240], 0.7).shape((u) => roll(u) ** 1.5 * swell(near ? 0.05 : 0.3, 1, 2.6)(u)).gain(near ? 5 : -2).pan(-side);
    }
    s.tone([62, 34], secs * 0.6, { at: 0.04 }).shape(swell(0.08, 1, 2.5)).gain(near ? -12 : -18);
  }, { room: { type: 'hall', wet: 0.2, secs: 3 }, ...rest('thunder', o, 'distance') }),

  waves: (o = {}) => sound('waves', (s, R) => {
    const secs = 6.5, p = between(R, 0.88, 1.14), turn = 0.34, foam = wander(R, 40, 0.6, 1);                          // it builds, breaks at 2.2 s, then drains away
    for (const side of [-0.8, 0.8]) {
      const lean = turn + side * 0.03;
      s.noise(secs, { color: 'pink' }).band((t) => p * (330 + 1500 * swell(lean, 2, 1.4)(t / secs)), 0.6).shape((u) => foam(u) * swell(lean, 2.2, 2.6)(u)).gain(0).pan(side);
      s.noise(secs * 0.62, { at: secs * 0.36 }).each(dust(5000)).band([3200, 5600], 0.6).shape((u) => foam(u) * swell(0.22, 1.3, 1.8)(u)).gain(-2).pan(-side);    // foam hissing back over the sand
    }
    s.noise(secs * 0.6, { at: 0.8, color: 'brown' }).low([140, 260]).shape(swell(0.42, 2, 2)).gain(-15);
    s.grains(34, 2.4, (g, t) => bubble(g, between(R, 500, 2200), { at: t, gain: between(R, -36, -24), pan: between(R, -0.8, 0.8) }), { at: 2.6 });
  }, { room: 'outdoor', ...o }),

  bird: (o = {}) => sound('bird', (s, R) => {
    const home = between(R, 2900, 4100), pan = between(R, -0.4, 0.4), shapes = Array.from({ length: 2 }, () => [between(R, 0.75, 1.55), between(R, 0.75, 1.55), between(R, 0.05, 0.15), between(R, 0, 0.09), between(R, 22, 45)]); // this bird knows two notes
    let at = 0;
    for (const which of [0, 1, 0, 1, 1].slice(0, 3 + Math.floor(R() * 3))) {
      const [from, to, secs, trill, rate] = shapes[which], tune = home * between(R, 0.98, 1.02);
      const throat = (t) => tune * (from * (to / from) ** (t / secs) + trill * Math.sin(2 * Math.PI * rate * t));    // a slide with a flutter in it
      s.tone(throat, secs, { at, fm: 0.25 }).shape(swell(0.35, 0.8, 1)).pan(pan);
      s.noise(secs, { at }).band(throat, 4).shape(swell(0.3, 1, 1)).gain(-3).pan(pan);                          // breath following the note
      at += secs + between(R, 0.03, 0.09);
    }
  }, { room: { type: 'outdoor', wet: 0.22, secs: 0.9 }, ...o }),

  crickets: ({ seconds = 4, ...o } = {}) => sound('crickets', (s, R) => {
    number('crickets seconds', seconds, 1, 60);
    for (const [gain, pan] of [[0, -0.35], [-7, 0.6], [-13, 0.1]]) {                                          // one close, two further off, each with its own clock
      const hz = between(R, 3900, 4900), every = between(R, 0.42, 0.68), pulses = 3 + Math.floor(R() * 2), beat = between(R, 0.021, 0.027);
      for (let at = R() * 0.3; at < seconds - 0.2; at += every * between(R, 0.96, 1.06)) for (let i = 0; i < pulses; i++) {
        s.tone([hz * 1.012, hz * 0.99], beat * 0.8, { at: at + i * beat, fm: 0.35, ratio: 1 }).shape(swell(0.4, 1, 1.2)).gain(gain - 6 + i * 1.5 + between(R, -1, 1)).pan(pan);  // a wing scraped once
      }
    }
    s.noise(seconds, { color: 'pink' }).band(700, 0.5).shape(hold(seconds, 0.5)).gain(-31);                      // night air, barely there
  }, { room: 'outdoor', ...rest('crickets', o, 'seconds') }),

  // ==================== game ====================
  jump: (o = {}) => sound('jump', (s, R) => {
    const p = between(R, 0.9, 1.12), secs = 0.26;
    s.tone((t) => p * (250 + 460 * (t / secs) ** 0.7), secs, { wave: 'triangle', fm: 0.5, ratio: 1 }).low([1600, 4200]).fade(0.004, 0.075).gain(-3);   // the lift
    s.tone((t) => p * 2.01 * (250 + 460 * (t / secs) ** 0.7), secs).fade(0.004, 0.04).gain(-13).pan(0.2);
    s.noise(0.24, { color: 'pink' }).band([500, 1900], 0.9).shape(swell(0.25, 1, 2)).gain(4).pan(-0.2);             // clothes and air
    touch(s, 500 * p, { secs: 0.012, q: 0.8, gain: -8 });                                        // feet pushing off
  }, { room: 'small', ...o }),

  land: (o = {}) => sound('land', (s, R) => {
    const p = between(R, 0.86, 1.14), other = between(R, 0.018, 0.04);
    for (const [at, gain, pan] of [[0, 0, -0.15], [other, -5, 0.25]]) {                                      // two feet, not quite together
      touch(s, 1700 * p, { at, secs: 0.006, q: 0.6, gain: gain - 7, pan });
      touch(s, 400 * p, { at, secs: 0.022, q: 1.1, gain: gain - 3, pan });
    }
    s.tone([135 * p, 58 * p], 0.32).fade(0.002, 0.055).drive(1.5).gain(-6);
    s.noise(0.32, { at: 0.02 }).each(dust(1700)).band([3000, 1800], 0.7).shape(swell(0.15, 1, 2.5)).gain(9).pan(0.3);  // grit kicked out
    s.noise(0.22, { at: 0.03, color: 'pink' }).band([1400, 800], 0.8).shape(swell(0.3)).gain(-3).pan(-0.3);           // gear settling
  }, { room: 'small', ...o }),

  pickup: (o = {}) => sound('pickup', (s, R) => {
    const hz = 587.33 * between(R, 0.97, 1.03), gap = between(R, 0.05, 0.062);
    s.noise(0.09, { color: 'pink' }).band([800, 2400], 1).shape(swell(0.4)).gain(3).pan(-0.2);                     // the grab
    mallet(s, hz, { ring: 0.06, gain: -3, pan: -0.1 });
    mallet(s, hz * 1.335, { at: gap, ring: 0.1, gain: 0, pan: 0.15 });
    s.ring('glass', { at: gap, hz: hz * 4, long: 0.35 }).gain(-17).pan(0.3);                            // a small sparkle
  }, { room: 'small', ...o }),

  coin: (o = {}) => sound('coin', (s, R) => {
    const hz = between(R, 2150, 2550); let at = 0, wait = between(R, 0.085, 0.11);
    for (let i = 0; i < 4; i++) {                                                                           // flicked, then a few light touches
      const gain = [0, -5, -11, -16][i], spot = between(R, 0.992, 1.008);
      touch(s, 5200, { at, secs: 0.002, q: 0.7, gain: gain - 8 });
      for (const [ratio, level, ring] of [[1, 0, 0.2], [2.31, -4, 0.13], [2.36, -7, 0.1], [4.05, -11, 0.06]]) s.tone(hz * ratio * spot, ring * 4, { at }).fade(0.0008, ring * (i ? 0.6 : 1)).gain(gain - 5 + level).pan((ratio - 2) * 0.12); // a thin disc: two overtones so close they shimmer
      touch(s, 1300, { at, secs: 0.006, q: 1.5, gain: gain - 12 });                                             // the hand or table under it
      at += wait; wait *= between(R, 0.6, 0.8);
    }
  }, { room: 'small', ...o }),

  hit: (o = {}) => sound('hit', (s, R) => {
    const p = between(R, 0.86, 1.16);
    s.noise(0.16).band([3400 * p, 700 * p], 0.6).fade(0.0006, 0.022).drive(3).gain(-1);                        // the smack
    touch(s, 480 * p, { secs: 0.026, q: 1.1, gain: -2, pan: 0.15 });                                          // the body it lands on
    s.tone((t) => p * (62 + 130 * Math.exp(-t / 0.016)), 0.35).fade(0.001, 0.065).drive(2.4).gain(-6);        // the weight behind it
    s.grains(9, 0.045, (g, t) => touch(g, between(R, 1200, 4200), { at: t, secs: 0.003, q: 2, gain: between(R, -14, -5), pan: between(R, -0.4, 0.4) }), { at: 0.004 }); // crunch
    s.noise(0.25, { at: 0.02, color: 'pink' }).band([1400, 700], 0.7).shape(swell(0.15, 1, 3)).gain(-2).pan(-0.3);     // cloth reacts
  }, { room: 'small', ...o }),

  explosion: (o = {}) => sound('explosion', (s, R) => {
    const p = between(R, 0.86, 1.14), boil = wander(R, 30, 0.45, 1), roll = wander(R, 16, 0.3, 1);
    s.click(700, 12000, { secs: 0.008 }).drive(3).gain(5);                                                      // crack
    s.noise(1.1).low((t) => 180 + 7000 * Math.exp(-t / 0.09), 0.8).fade(0.001, 0.2).drive(3).gain(-3);             // the blast, bright for an instant, then dull
    s.tone((t) => p * (34 + 95 * Math.exp(-t / 0.05)), 1.3).fade(0.001, 0.3).drive(2).gain(-7);                    // chest
    for (const side of [-0.6, 0.6]) {
      s.noise(1.6, { at: 0.02, color: 'pink' }).band([1100 * p, 300 * p], 0.6).shape((u) => boil(u) * swell(0.04, 1, 3)(u)).drive(3).gain(2).pan(side);  // fireball: the middle that a phone plays
      s.noise(3.2, { at: 0.1, color: 'brown' }).low([600, 110]).shape((u) => roll(u) * swell(0.05, 1, 2.6)(u)).gain(-9).pan(-side);                       // long low tail
    }
    s.grains(42, 1.7, (g, t) => {                                                                           // debris rains down, getting lighter
      g.ring(R() < 0.7 ? 'stone' : 'metal', { at: t, pitch: between(R, 0.8, 4), long: R() < 0.7 ? 0.7 : 0.08 }).gain(between(R, -26, -11) - t * 5).pan(between(R, -0.9, 0.9));
    }, { at: 0.28 });
  }, { room: 'hall', ...o }),

  laser: (o = {}) => sound('laser', (s, R) => {
    const p = between(R, 0.88, 1.14), fall = (t) => p * (170 + 2300 * Math.exp(-t / 0.045)), secs = 0.36;
    s.tone(fall, secs, { fm: [3.5, 0.6], ratio: 0.51 }).low([7000, 900]).fade(0.001, 0.07).gain(-2).pan(-0.15);      // like a struck cable: high notes arrive first
    s.tone((t) => 1.012 * fall(t + 0.004), secs, { wave: 'saw' }).band([3600, 600], 1.2).fade(0.002, 0.07).gain(3).pan(0.3);
    s.noise(0.12).band([6000, 1200], 0.8).fade(0.0005, 0.02).gain(4);                                             // the discharge
    s.tone([190 * p, 70 * p], 0.22).fade(0.001, 0.04).drive(1.5).gain(-12);                                       // recoil
  }, { room: 'room', ...o }),

  powerUp: (o = {}) => sound('powerUp', (s, R) => {
    const hz = 293.66 * between(R, 0.97, 1.03), step = between(R, 0.066, 0.08), secs = 0.75;
    [1, 1.498, 2, 2.52, 2.997, 4].forEach((k, i) => mallet(s, hz * k, { at: i * step, ring: 0.09 + i * 0.03, gain: -9 + i * 1.3, pan: (i % 2 ? 0.3 : -0.3) }));  // open steps climbing two octaves
    for (const side of [-1, 1]) {
      s.tone([hz * 0.5, hz * (1 + 0.004 * side)], secs, { wave: 'saw' }).low([260, 2600], 1.2).shape(swell(0.62, 1.6, 2)).gain(-9).pan(0.5 * side);      // charge filling
      s.noise(secs, { color: 'pink' }).band([500, 5000], 1.4).shape(swell(0.6, 1.8, 2)).gain(1).pan(0.6 * side);
    }
    s.grains(12, 0.45, (g, t) => g.ring('glass', { at: t, hz: hz * [8, 12, 16][Math.floor(R() * 3)], long: 0.3 }).gain(between(R, -30, -20)).pan(between(R, -0.8, 0.8)), { at: 0.36 });
  }, { room: 'room', ...o }),

  gameOver: (o = {}) => sound('gameOver', (s, R) => {
    const hz = 392 * between(R, 0.98, 1.02); let at = 0;
    for (const [k, ring] of [[1, 0.16], [0.8909, 0.17], [0.7492, 0.2], [0.5, 0.45]]) {                          // steps down to the low root, each later than the last
      mallet(s, hz * k, { at, ring, gain: k === 0.5 ? 0 : -3, pan: (k - 0.75) * 0.8 });
      s.tone(hz * k * 0.5, ring * 4, { at, wave: 'triangle' }).low([900, 200]).fade(0.008, ring).gain(-9);
      at += between(R, 0.17, 0.19) + (0.05 * at) / 0.2;
    }
    touch(s, 190, { at: at - 0.24, secs: 0.12, q: 1.5, gain: -14 });                                           // one soft drum under the last note
  }, { room: 'hall', ...o }),

  sword: (o = {}) => sound('sword', (s, R) => {
    const p = between(R, 0.9, 1.12), clash = 0.02, scrape = wander(R, 30, 0.3, 1);
    touch(s, 4200 * p, { secs: 0.006, q: 0.6, gain: -2 });
    for (const [k, gain, ring, pan] of [[3.1, -3, 0.32, -0.25], [4.27, -6, 0.24, 0.3], [6.4, -10, 0.16, 0]]) s.ring('metal', { pitch: k * p, long: ring, soft: 0.05 }).gain(gain).pan(pan);  // two blades, so two sets of notes
    s.noise(0.32, { at: clash }).band([2600 * p, 6200 * p], 5).shape((u) => scrape(u) * swell(0.2, 1, 1.6)(u)).gain(13).pan(0.2);    // edge sliding along edge
    s.ring('metal', { at: clash, pitch: 1.1 * p, long: 0.09, soft: 0.2 }).gain(-7);                                          // the grips
    touch(s, 420, { secs: 0.014, gain: -10 });
  }, { room: 'room', ...o }),

  // ==================== breaking ====================
  glassBreak: (o = {}) => sound('glassBreak', (s, R) => {
    const p = between(R, 0.86, 1.14);
    s.click(1500, 14000, { secs: 0.005 }).gain(5);                                                             // the crack
    s.noise(0.3).high([2500, 5000]).fade(0.0005, 0.045).gain(-4);
    touch(s, 620 * p, { secs: 0.016, gain: -4 });                                                               // what hit it
    s.grains(10, 0.05, (g, t) => g.ring('glass', { at: t, pitch: between(R, 0.7, 2.2) * p, long: between(R, 0.15, 0.4) }).gain(between(R, -20, -11)).pan(between(R, -0.6, 0.6)));     // big pieces letting go
    for (let i = 0; i < 60; i++) s.ring('glass', { at: 0.06 + 1.15 * R() ** 1.7, pitch: between(R, 1.2, 4.6), long: between(R, 0.05, 0.3) }).gain(between(R, -27, -8)).pan(between(R, -0.9, 0.9)); // shards on the floor, thinning out
    s.noise(1.1, { at: 0.05 }).each(dust(420)).high(4000).shape(swell(0.08, 1, 2.4)).gain(4);                     // glass dust
  }, { room: 'room', ...o }),

  woodSnap: (o = {}) => sound('woodSnap', (s, R) => {
    const p = between(R, 0.86, 1.16), snap = 0.16;
    for (let i = 0; i < 6; i++) touch(s, between(R, 1400, 3400), { at: snap * (1 - (1 - i / 6) ** 1.6 * between(R, 0.8, 1)), secs: 0.002, q: 2.5, gain: between(R, -22, -14) + i * 1.5 }); // fibres go one by one, faster and faster
    for (const [late, gain] of [[0, 0], [0.004, -2], [0.011, -5], [0.021, -8]]) touch(s, between(R, 1300, 3600) * p, { at: snap + late * between(R, 0.8, 1.2), secs: 0.006, q: 0.9, gain: gain - 2 }); // the break is several breaks
    s.ring('wood', { at: snap, pitch: 2.9 * p, long: 0.6 }).gain(-11).pan(-0.2);                                    // the two halves ring apart
    s.ring('wood', { at: snap + 0.003, pitch: 1.9 * p, long: 0.7 }).gain(-11).pan(0.25);
    touch(s, 430 * p, { at: snap, secs: 0.02, q: 1.2, gain: -7 });
    s.grains(9, 0.3, (g, t) => g.ring('wood', { at: t, pitch: between(R, 4, 8), long: 0.25 }).gain(between(R, -30, -18)).pan(between(R, -0.6, 0.6)), { at: snap + 0.05 });  // splinters land
  }, { room: 'room', ...o }),

  crumble: (o = {}) => sound('crumble', (s, R) => {
    const secs = 1.9, fallen = wander(R, 22, 0.25, 1), slide = (u) => fallen(u) * swell(0.16, 1, 1.8)(u);
    s.noise(secs, { color: 'brown' }).low([420, 170]).shape(slide).gain(-12);                                     // the mass moving
    s.noise(secs, { color: 'pink' }).band([1000, 600], 0.6).shape(slide).gain(-3).pan(-0.3);
    for (let i = 0; i < 70; i++) {                                                                          // rocks: a few big ones early, small ones to the end
      const t = R(), big = R() ** 3 * (1 - t * 0.6), at = 0.02 + 1.6 * t ** 1.4, pan = between(R, -0.8, 0.8), gain = -21 + 11 * big + between(R, -4, 3) - 5 * t;
      s.ring('stone', { at, pitch: 3.4 - 2.7 * big + R(), long: 0.6 + 1.2 * big, soft: 0.1 }).gain(gain - 2).pan(pan);
      s.noise(0.06 + 0.1 * big, { at, color: 'pink' }).high(70).low(5000 - 3300 * big).fade(0.0008, 0.006 + 0.03 * big).gain(gain + 12).pan(pan);
    }
    s.noise(secs, { at: 0.1 }).each(dust(2200)).band([3000, 4200], 0.6).shape(slide).gain(7).pan(0.3);                // grit and dust
  }, { room: 'outdoor', ...o }),

  iceCrack: (o = {}) => sound('iceCrack', (s, R) => {
    const p = between(R, 0.86, 1.16); let at = 0;
    for (let i = 0; i < 4; i++) {                                                                           // the crack runs, stops, and runs again
      const hz = between(R, 900, 1700) * p, gain = i ? between(R, -11, -4) : 0, pan = between(R, -0.6, 0.6);
      touch(s, hz * 2.6, { at, secs: 0.004, q: 0.8, gain: gain - 3, pan });
      s.tone((t) => hz * (0.45 + 1.6 * Math.exp(-t / 0.012)), 0.2, { at }).fade(0.0006, 0.028).gain(gain - 10).pan(pan);     // ice carries high sounds faster, so each crack chirps down
      s.ring('glass', { at, pitch: between(R, 0.5, 0.9), long: 0.12 }).gain(gain - 17).pan(pan);
      at += between(R, 0.03, 0.17);
    }
    s.noise(0.5, { color: 'pink' }).band(230 * p, 2).fade(0.002, 0.08).gain(-6);                                   // the whole sheet groans
    s.noise(0.5).each(dust(500)).band(5000, 0.8).shape(swell(0.1, 1, 2)).gain(8).pan(0.2);
  }, { room: 'outdoor', ...o }),

  rip: (o = {}) => sound('rip', (s, R) => {
    const secs = 0.48, p = between(R, 0.86, 1.18), jerk = wander(R, 9, 0.35, 1), tear = wander(R, 90, 0, 1), pull = (u) => jerk(u) * tear(u) ** 1.5 * swell(0.6, 0.6, 0.7)(u);
    s.noise(secs).each(dust(9000)).band([1500 * p, 3400 * p], 0.8).shape(pull).gain(8).pan(0.15);                   // threads popping, higher as it speeds up
    s.noise(secs, { color: 'pink' }).band([600 * p, 1200 * p], 1.1).shape(pull).gain(2).pan(-0.2);
    touch(s, 2600 * p, { at: secs - 0.05, secs: 0.01, q: 0.8, gain: -6 });                             // the last bit lets go
    s.noise(0.14, { at: secs - 0.03, color: 'pink' }).band([900, 500], 0.8).fade(0.004, 0.025).gain(-2);
  }, { room: 'small', ...o }),

  // ==================== machine ====================
  robotDoor: (o = {}) => sound('robotDoor', (s, R) => {
    const p = between(R, 0.9, 1.12), shut = 0.72, run = (t) => p * (70 + 85 * Math.min(1, t / 0.3) ** 0.7 - 30 * Math.max(0, (t - 0.55) / 0.17)), shake = wander(R, 40, 0.75, 1), go = (u) => shake(u) * swell(0.5, 0.35, 0.4)(u);
    s.ring('metal', { pitch: 1.4 * p, long: 0.06, soft: 0.1 }).gain(-11);                                         // the clamp lets go
    s.noise(0.16, { color: 'pink' }).band([3800, 1800], 0.8).fade(0.002, 0.04).gain(8).pan(0.3);                  // a breath of pressure
    s.tone(run, shut, { wave: 'saw' }).low([700, 2200], 1).shape(go).gain(-5).pan(-0.15);                          // motor
    s.tone((t) => run(t) * 6.02, shut, { fm: 1.4, ratio: 0.167 }).low(2600).shape(go).gain(-12).pan(0.25);          // gears, locked to the motor
    s.noise(shut, { color: 'pink' }).band([700, 1900], 0.8).shape(go).gain(4);                                     // the panel in its rails
    s.tone([125 * p, 44 * p], 0.5, { at: shut }).fade(0.001, 0.09).drive(2).gain(-4);                               // home
    s.noise(0.14, { at: shut, color: 'pink' }).high(70).low([8000, 500]).fade(0.0006, 0.03).drive(3).gain(4); 
    s.ring('metal', { at: shut, pitch: 0.72 * p, long: 0.35, soft: 0.1 }).gain(-7).pan(0.15);
    s.ring('metal', { at: shut + between(R, 0.07, 0.1), pitch: 1.5 * p, long: 0.06 }).gain(-9);                         // the lock
    touch(s, 3200 * p, { at: shut + 0.085, secs: 0.004, gain: -10 });
  }, { room: 'room', ...o }),

  motor: ({ seconds = 3, ...o } = {}) => sound('motor', (s, R) => {
    number('motor seconds', seconds, 1, 60);
    const ends = hold(seconds, 0.3), hz = between(R, 46, 62), load = wander(R, Math.ceil(seconds * 12), 0.97, 1.03), spin = (t) => hz * load(t / seconds) * Math.min(1, 0.55 + t * 1.4);  // it takes a moment to reach speed
    const uneven = wander(R, Math.ceil(seconds * 26), 0.6, 1);
    s.tone(spin, seconds, { wave: 'saw' }).low(1500, 1).shape((u) => ends(u) * uneven(u)).drive(1.5).gain(-10).pan(-0.15);
    s.tone((t) => spin(t) * 4.02, seconds, { fm: 2.2, ratio: 0.25 }).low(2600).shape((u) => ends(u) * uneven(u)).gain(-9).pan(0.2);
    s.tone((t) => spin(t) * 11.05, seconds, { fm: 0.9, ratio: 0.0905 }).shape(ends).gain(-20).pan(0.35);                // brush whine
    s.noise(seconds, { color: 'pink' }).band(1300, 0.6).shape((u) => ends(u) * uneven(u) ** 2).gain(0).pan(-0.3);      // the fan
    for (const hz2 of [240, 610]) s.noise(seconds, { color: 'pink' }).band(hz2 * between(R, 0.9, 1.1), 9).shape((u) => ends(u) * uneven(u)).gain(4);  // the housing hums at its own notes
  }, { room: 'small', ...rest('motor', o, 'seconds') }),

  servo: (o = {}) => sound('servo', (s, R) => {
    const secs = between(R, 0.26, 0.34), hz = between(R, 260, 340), to = between(R, 1.25, 1.6) ** (R() < 0.5 ? -1 : 1), run = (t) => hz * to ** (t / secs) * Math.min(1, 0.6 + t * 12), grit = wander(R, 36, 0.6, 1), go = (u) => grit(u) * swell(0.35, 0.3, 0.35)(u);
    s.tone(run, secs, { fm: 1.8, ratio: 2.02 }).low(3400).shape(go).gain(-9).pan(-0.1);                            // small gears whirring
    s.tone((t) => run(t) * 0.25, secs, { wave: 'saw' }).band(1300, 1.1).shape(go).gain(4).pan(0.15);                  // teeth, a quarter as fast
    s.noise(secs, { color: 'pink' }).band((t) => run(t) * 8, 1.5).shape(go).gain(7).pan(0.2);
    for (const at of [0, secs - 0.01]) { s.ring('plastic', { at, pitch: 1.2, long: 0.6, soft: 0.2 }).gain(at ? -12 : -17); touch(s, 2300, { at, secs: 0.004, gain: at ? -8 : -13 }); }  // it starts and stops with a knock
  }, { room: 'small', ...o }),

  spark: (o = {}) => sound('spark', (s, R) => {
    let at = 0;
    for (let i = 0, n = 4 + Math.floor(R() * 3); i < n; i++) {                                               // bursts, with gaps you cannot predict
      const secs = between(R, 0.025, 0.11), hz = between(R, 95, 125), pan = between(R, -0.4, 0.4), gain = i ? between(R, -10, -1) : 0;
      touch(s, between(R, 2500, 5000), { at, secs: 0.003, q: 0.8, gain: gain - 5, pan });
      s.noise(secs, { at }).each(dust(7000)).band(between(R, 2600, 5200), 0.8).shape((u) => (u * secs * hz % 1 < 0.45 ? 1 : 0.15) * (1 - u)).drive(4).gain(gain - 5).pan(pan);   // the arc flickers with the mains
      s.tone(hz, secs, { at, wave: 'saw' }).band(1100, 1.2).shape((u) => (1 - u) * Math.min(1, u * 20)).gain(gain - 5).pan(pan);
      at += secs + between(R, 0.01, 0.13);
    }
    s.grains(16, at, (g, t) => touch(g, between(R, 3000, 8000), { at: t, secs: 0.002, q: 2.5, gain: between(R, -24, -12), pan: between(R, -0.8, 0.8) }), { at: 0.03 });    // embers skip away
  }, { room: 'small', ...o }),

  steam: (o = {}) => sound('steam', (s, R) => {
    const secs = 1.1, p = between(R, 0.88, 1.14), flow = wander(R, 24, 0.75, 1);
    s.ring('metal', { pitch: 1.6 * p, long: 0.05, soft: 0.2 }).gain(-10);                                         // the valve
    for (const side of [-0.45, 0.45]) s.noise(secs, { at: 0.01, color: 'pink' }).band([4300 * p, 1500 * p], 0.7).shape((u) => flow(u) * Math.min(1, u * 60) * (1 - u) ** 2.2).pan(side); // pressure drops, so the hiss sinks
    s.noise(secs * 0.7, { at: 0.01, color: 'pink' }).band([620 * p, 340 * p], 1).shape((u) => flow(u) * Math.min(1, u * 40) * (1 - u) ** 2).gain(0);      // the pipe behind it
    s.noise(0.3, { at: secs * 0.55 }).each(dust(260)).band(3000, 1).shape(swell(0.3)).gain(4);                         // last spits
  }, { room: 'room', ...o }),

  powerDown: (o = {}) => sound('powerDown', (s, R) => {
    const secs = 1.3, hz = between(R, 175, 215), slow = (t) => hz * (1 - 0.86 * (t / secs) ** 0.75), tired = wander(R, 26, 0.75, 1);
    s.ring('metal', { pitch: 1.2, long: 0.06, soft: 0.2 }).gain(-11);                                             // the switch
    touch(s, 2200, { secs: 0.006, gain: -7 });
    for (const side of [-1, 1]) s.tone((t) => slow(t) * (1 + 0.004 * side), secs, { wave: 'saw' }).low([3600, 380], 1).shape((u) => tired(u) * Math.min(1, u * 60) * (1 - u) ** 0.9).gain(-8).pan(0.4 * side);
    s.tone((t) => slow(t) * 3.01, secs, { fm: [1.6, 0.3], ratio: 0.5 }).shape((u) => tired(u) * Math.min(1, u * 60) * (1 - u) ** 1.6).gain(-14);              // everything that was spinning winds down with it
    s.noise(secs, { color: 'pink' }).band([1500, 260], 0.9).shape((u) => Math.min(1, u * 60) * (1 - u) ** 1.4).gain(1);
    touch(s, 300, { at: secs - 0.12, secs: 0.03, q: 1.2, gain: -20 });                                           // the last part comes to rest
  }, { room: 'room', ...o }),
};

// ---------- what each one is for. hit: seconds from the start to the moment that should meet the picture ----------
export const libraryInfo = {
  impact: { group: 'contact', about: 'A big landing or slam, for the one moment that matters most.' },
  tap: { group: 'contact', about: 'A fingertip on a surface, for a light touch or a small object being set down.' },
  click: { group: 'contact', about: 'A button going down and coming back, for a mouse click or a pressed control.' },
  thud: { group: 'contact', about: 'Something soft and heavy hitting the floor, for a dull landing with no sharp edge.' },
  knock: { group: 'contact', about: 'Knuckles on a door, for someone arriving or asking for attention.', options: { times: 'how many raps, 1 to 12' } },
  slap: { group: 'contact', about: 'An open hand or flat object striking a surface, for quick and cheeky contact.' },
  doorOpen: { group: 'contact', about: 'A handle, a bolt and a hinge, for a wooden door being opened.', options: { creak: '0 silent hinge to 1 haunted house' } },
  doorClose: { group: 'contact', about: 'A wooden door swinging shut and catching, for leaving a room or ending a scene.', hit: 0.24 },
  latch: { group: 'contact', about: 'A small metal catch closing, for locks, clasps, cases and things snapping into place.' },
  drop: { group: 'contact', about: 'An object falling and bouncing to rest, for anything dropped on the floor.', options: { of: 'wood, metal, plastic, stone or glass' } },
  footstep: { group: 'contact', about: 'One step, for a character you trigger step by step.', options: { surface: Object.keys(STEP).join(', ') } },
  footsteps: { group: 'contact', about: 'Several steps in a row, for someone walking or running through a scene.', options: { surface: Object.keys(STEP).join(', '), steps: 'how many, 1 to 60', pace: 'steps per second, 0.5 to 6' } },
  whoosh: { group: 'movement', about: 'Something large crossing the frame, for slides, swipes and camera moves.', hit: 0.34, options: { to: 'right, left or middle' } },
  swish: { group: 'movement', about: 'Something thin moving fast, for small quick moves, a swung stick or a card flick.', hit: 0.12 },
  riser: { group: 'movement', about: 'Tension that builds and stops dead, for the seconds before a reveal.', hit: 2.4 },
  passby: { group: 'movement', about: 'A vehicle going past with its note dropping, for cars, drones and trains.', hit: 1.3, options: { to: 'right or left' } },
  slide: { group: 'movement', about: 'An object dragged across a surface until it stops, for drawers, boxes and heavy panels.' },
  cloth: { group: 'movement', about: 'A sleeve or a sheet moving, for people, bags and soft things turning over.' },
  pageTurn: { group: 'movement', about: 'A sheet of paper turning over, for books, documents and page changes.' },
  toggle: { group: 'interface', about: 'A switch flicking, up for on and down for off.', options: { on: 'true or false' } },
  tick: { group: 'interface', about: 'The smallest sound here, for steppers, sliders, dials and lists passing by.' },
  pop: { group: 'interface', about: 'A soft bubble, for things that appear, such as menus, badges and messages.' },
  success: { group: 'interface', about: 'Two warm notes going up, for something finished or saved.' },
  error: { group: 'interface', about: 'Two dull notes going down, for something refused, without scolding.' },
  notify: { group: 'interface', about: 'Two gentle bell notes, for a message or reminder arriving.' },
  typing: { group: 'interface', about: 'One key on a keyboard, for typing you place letter by letter.' },
  typingRun: { group: 'interface', about: 'A stretch of natural typing, for text appearing on a screen.', options: { keys: 'how many, 1 to 300', speed: 'keys per second, 1 to 20' } },
  send: { group: 'interface', about: 'A small quick lift, for a message or file leaving.' },
  shutter: { group: 'interface', about: 'A camera shutter, for photos and screenshots.' },
  rain: { group: 'nature', about: 'Steady rain, for a bed under a scene.', options: { on: 'ground, leaves or roof', seconds: 'length, 1 to 60' } },
  wind: { group: 'nature', about: 'Wind that gusts and whistles a little, for open or lonely places.', options: { seconds: 'length, 2 to 60' } },
  fire: { group: 'nature', about: 'A wood fire crackling, for campfires, torches and hearths.', options: { seconds: 'length, 1 to 60' } },
  waterDrop: { group: 'nature', about: 'One drop into still water, for caves, taps and quiet accents.' },
  stream: { group: 'nature', about: 'Water running over stones, for a calm bed outdoors.', options: { seconds: 'length, 1 to 60' } },
  splash: { group: 'nature', about: 'Something falling into water, for jumps, stones and dives.' },
  thunder: { group: 'nature', about: 'A storm overhead or beyond the hills, for drama and bad weather.', options: { distance: 'near or far' } },
  waves: { group: 'nature', about: 'One sea wave that builds, breaks and drains away, for beaches and slow transitions.', hit: 2.3 },
  bird: { group: 'nature', about: 'A short birdsong phrase, for mornings, gardens and fresh air.' },
  crickets: { group: 'nature', about: 'Crickets at night, for warm evenings and awkward silences.', options: { seconds: 'length, 1 to 60' } },
  jump: { group: 'game', about: 'A springy lift, for a character jumping.' },
  land: { group: 'game', about: 'Two feet hitting the ground, for the end of a jump.' },
  pickup: { group: 'game', about: 'A grab and two quick notes, for collecting an item.' },
  coin: { group: 'game', about: 'A real coin flicked and ringing, for money and points.' },
  hit: { group: 'game', about: 'A punch with weight behind it, for damage and body blows.' },
  explosion: { group: 'game', about: 'A crack, a fireball, falling debris and a long low tail, for things blowing up.' },
  laser: { group: 'game', about: 'An energy shot with a little recoil, for blasters and beams.' },
  powerUp: { group: 'game', about: 'Climbing notes over a charge, for a new ability or a level gained.' },
  gameOver: { group: 'game', about: 'Four slow notes falling to a low root, for losing or ending a run.' },
  sword: { group: 'game', about: 'Two blades meeting and sliding, for fights and parries.' },
  glassBreak: { group: 'breaking', about: 'A pane shattering and falling, for windows, bottles and broken trust.' },
  woodSnap: { group: 'breaking', about: 'Fibres giving way and then a clean break, for sticks, planks and bones.', hit: 0.16 },
  crumble: { group: 'breaking', about: 'Rock collapsing and settling, for walls, cliffs and ruins.' },
  iceCrack: { group: 'breaking', about: 'A crack running through ice, for frozen lakes and things about to give way.' },
  rip: { group: 'breaking', about: 'Cloth or paper torn in one pull, for tearing something open or apart.' },
  robotDoor: { group: 'machine', about: 'A powered door driving shut and locking, for science fiction and heavy gates.', hit: 0.72 },
  motor: { group: 'machine', about: 'A small electric motor starting and running, for tools, fans and gadgets.', options: { seconds: 'length, 1 to 60' } },
  servo: { group: 'machine', about: 'One short robotic movement, for arms, cameras and mechanical joints.' },
  spark: { group: 'machine', about: 'Electricity arcing in bursts, for broken wires and faults.' },
  steam: { group: 'machine', about: 'Pressure let out through a valve, for brakes, pipes and machines resting.' },
  powerDown: { group: 'machine', about: 'A machine losing power and winding down, for switching something big off.' },
};
