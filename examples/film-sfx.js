// Twelve seconds of effects for a film, a game and an interface, all heard in the same room.
//  - Each sound() is made dry (room: 'none'). The scene's one room is the only acoustic, so they belong together.
//  - A recording gives each sound its body (s.sample), synthesized layers give it what no recording has: weight, air, movement.
//  - A cue's `room` says how far away it is: 0 is in your ear (the interface), 2 is deep in the space.
import { scene, sound } from 'foley';

const dry = (name, level, code) => sound(name, code, { room: 'none', level, seed: 1 });

// ---------- film ----------
const whoosh = dry('whoosh', -19, (s) => {
  const swell = (t) => Math.sin(Math.PI * t) ** 2;
  s.noise(1.3, { color: 'pink' }).band([250, 3200], 1.4).shape(swell).pan(-0.5);
  s.noise(1.3).band([600, 7000], 2).shape((t) => swell(t) * t).gain(-9).pan(0.5);
  s.sample('realcrash', { vel: 0.3, secs: 1 }).shape((t) => t ** 3).gain(-12);
});

const impact = dry('impact', -13, (s) => {
  s.sample('floortom', { vel: 1 }).gain(-2);
  s.sample('realkick', { vel: 0.9 });
  s.tone([90, 36], 1.8).fade(0.004, 0.5).drive(1.6).gain(-4);                 // the falling sub
  s.noise(1.4, { color: 'brown' }).low([1800, 120]).fade(0.003, 0.35).gain(-8); // debris settling
  s.sample('realcrash', { vel: 0.45, secs: 2.5 }).gain(-16);
  s.click(700, 6000, { secs: 0.006 }).gain(-5);                               // the crack and body a small speaker can play
  s.noise(0.45).band(1100, 0.8).fade(0.002, 0.07).drive(3).gain(-7);
});

const steps = dry('footstep', -25, (s, R) => {
  s.sample('stomp', { vel: 0.35 }).low(2200);
  s.grains(18, 0.09, (s, at) => s.click(1200, 7500, { at }).gain(-7 - R() * 8)); // grit under the sole
});

// ---------- game ----------
const coin = dry('coin', -21, (s) => {
  s.sample('glock', { note: 'B5', secs: 0.1, vel: 0.7 });
  s.sample('glock', { note: 'E6', secs: 0.5, vel: 0.8, at: 0.085 });
  s.tone(2637, 0.4, { at: 0.085 }).fade(0.002, 0.09).gain(-16);
});

const jump = dry('jump', -22, (s) => {
  s.tone([220, 660], 0.22, { wave: 'triangle' }).fade(0.004, 0.12);
  s.sample('kalimba', { note: 'A4', secs: 0.3, vel: 0.7 }).gain(-5);
  s.noise(0.12).high(3000).fade(0.01, 0.04).gain(-18);
});

const levelUp = dry('level up', -19, (s) => {
  ['D5', 'F#5', 'A5', 'D6'].forEach((note, i) => s.sample('vibraphone', { note, secs: 0.9, vel: 0.75, at: i * 0.11 }));
  s.sample('harp', { note: 'D4', secs: 1.4, vel: 0.6 }).gain(-4);
  s.noise(1.1, { at: 0.2 }).high(7000).fade(0.25, 0.3).gain(-20);             // sparkle
});

// ---------- interface: short, soft and close ----------
const tap = dry('ui tap', -27, (s) => {
  s.sample('woodblock', { vel: 0.3 }).high(600).gain(-4);
  s.click(2000, 8000).gain(-8);
});

const confirm = dry('ui confirm', -25, (s) => {
  s.sample('marimba', { note: 'D5', secs: 0.15, vel: 0.5 });
  s.sample('marimba', { note: 'A5', secs: 0.4, vel: 0.55, at: 0.09 });
  s.tone(880, 0.3, { at: 0.09 }).fade(0.006, 0.07).gain(-14);
});

export default scene({ name: 'film, game and interface', length: 12.5, room: 'stage', master: 'film', level: -20 }, [
  [1.6, whoosh, { hit: 'peak', room: 1.2 }],
  [1.75, impact, { room: 1.1 }],
  [4.1, steps, { pan: -0.45, room: 1.6 }],
  [4.65, steps, { pan: -0.2, room: 1.5, take: 1 }],
  [5.2, steps, { pan: 0.05, room: 1.4, take: 2 }],
  [6.2, jump, { pan: -0.25, room: 0.6 }],
  [7.0, coin, { pan: 0.3, room: 0.8 }],
  [7.9, levelUp, { room: 1.2 }],
  [9.8, tap, { room: 0.25 }],
  [10.4, confirm, { pan: 0.1, room: 0.35 }],
]);
