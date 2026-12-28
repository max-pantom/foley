// Every sound in Night Shift. Nothing here is a recording.
// Three layers for anything that matters: contact (the first instant), body (what the thing is made of), room (where it is).
// Each take is another performance: R() moves the pitch, the timing and the strength a little, the way a real foot would.
import { kit, sound, music } from 'foley';

const near = (R, x, by = 0.1) => x * (1 + (R() * 2 - 1) * by); // x, give or take 10%
const HALL = { type: 'hall', wet: 0.1, secs: 1.1 }; // a factory floor at night, heard from close by

// ---------- three floors ----------
// A step is two contacts, heel then toe, and a little weight.
const stepMetal = (seed) => sound('step on steel grating', (s, R) => {
  const toe = near(R, 0.062, 0.2), pitch = near(R, 0.62, 0.12);
  s.click(1800, 9000).gain(-1);
  s.ring('metal', { pitch, long: 0.16, soft: 0.3 }).gain(-7).pan(-0.1);                       // the plate
  s.ring('metal', { pitch: pitch * 2.7, long: 0.1, soft: 0.1, at: 0.004 }).gain(-10).pan(0.2); // bars rattling in the frame
  s.tone([near(R, 150), 70], 0.09).fade(0.001, 0.022).gain(-7);                               // weight
  s.click(2500, 10000, { at: toe }).gain(-8);
  s.ring('metal', { pitch: pitch * 1.31, long: 0.1, soft: 0.6, at: toe }).gain(-13);
}, { seed, room: HALL, level: -25 });

const stepGravel = (seed) => sound('step on gravel', (s, R) => {
  s.noise(0.14, { color: 'pink' }).band([near(R, 1500), 700], 0.6).fade(0.008, 0.032).gain(-4); // the whole bed moves
  s.grains(26, 0.13, (g, t) => { const f = 1100 + 5200 * R() ** 1.7, u = t / 0.13; g.noise(0.02, { at: t }).band(f, 2.5).fade(0.0005, 0.0025 + R() * 0.004).gain(-9 - 12 * R() - 9 * u).pan(R() * 0.8 - 0.4); });
  s.grains(5, 0.09, (g, t) => { g.ring('stone', { at: t, pitch: 1.6 + R() * 2.4 }).gain(-17 - 6 * R()).pan(R() - 0.5); });  // single stones knocking
  s.tone([near(R, 120), 60], 0.08).fade(0.002, 0.02).gain(-11);
}, { seed, room: { type: 'outdoor', wet: 0.05 }, level: -24.5 });

const stepWood = (seed) => sound('step on planks', (s, R) => {
  const toe = near(R, 0.07, 0.2), pitch = near(R, 0.72, 0.12);
  s.click(500, 5200).gain(-3);
  s.ring('wood', { pitch, long: 1.1, soft: 0.6 }).gain(-1);
  s.tone([near(R, 128), 82], 0.14).fade(0.001, 0.04).gain(-3);                                 // hollow air under the boards
  s.ring('wood', { pitch: pitch * 1.42, long: 0.7, soft: 0.9, at: toe }).gain(-10);
  if (R() < 0.5) s.tone((t) => 310 + 90 * Math.sin(t * 34) + 400 * t, 0.11, { at: 0.03, wave: 'saw', fm: 2, ratio: 0.51 }).band(1300, 3).shape((u) => Math.sin(Math.PI * u) ** 2).gain(-25); // now and then a board creaks
}, { seed, room: { type: 'small', wet: 0.13 }, level: -24.5 });

// Landing is the same floor with the whole body on it.
const land = (floor) => (seed) => sound(`land on ${floor}`, (s, R) => {
  s.tone([near(R, 118), 38], 0.26).fade(0.001, 0.055).drive(1.8).gain(-1);
  s.noise(0.12).low([1800, 260]).fade(0.001, 0.028).gain(-4);
  if (floor === 'metal') {
    s.click(1500, 8000).gain(3); s.ring('metal', { pitch: near(R, 0.34), long: 0.5, soft: 0.45 }).gain(-3); s.ring('metal', { pitch: near(R, 0.91), long: 0.2, soft: 0.1, at: 0.012 }).gain(-8);
    s.grains(4, 0.12, (g, t) => { g.ring('metal', { at: t, pitch: 1.8 + R(), long: 0.05 }).gain(-22 - 60 * (t - 0.05)); }, { at: 0.05 }); // it settles
  } else if (floor === 'gravel') {
    s.grains(60, 0.26, (g, t) => { g.noise(0.02, { at: t }).band(900 + 4800 * R() ** 1.6, 2).fade(0.0005, 0.003 + R() * 0.005).gain(-8 - 10 * R() - 50 * t).pan(R() * 1.4 - 0.7); });
    s.noise(0.25, { color: 'pink' }).band([1700, 600], 0.6).fade(0.004, 0.06).gain(-4);
  } else {
    s.click(500, 5000).gain(2); s.ring('wood', { pitch: near(R, 0.5), long: 1.7, soft: 0.5 }).gain(1); s.ring('wood', { pitch: near(R, 0.8), long: 0.8, soft: 0.6, at: 0.02 }).gain(-8);
  }
}, { seed, room: floor === 'metal' ? { ...HALL, wet: 0.16 } : 'small', level: -20 });

// ---------- the robot ----------
const jump = (seed) => sound('piston jump', (s, R) => {
  s.click(900, 7000).gain(-2);                                                                   // the valve opens
  s.noise(0.24).band([near(R, 700), 3600], 0.9).shape((u) => Math.min(1, u * 14) * (1 - u) ** 2.4).gain(-3); // air
  s.tone([near(R, 95), near(R, 240)], 0.16, { wave: 'triangle' }).fade(0.003, 0.05).gain(-5);    // the leg extends
  s.ring('metal', { pitch: near(R, 0.8), long: 0.07, soft: 0.7 }).gain(-9);
}, { seed, room: { ...HALL, wet: 0.07 }, level: -22 });

const slide = (seed) => sound('slide', (s, R) => {
  s.noise(0.5, { color: 'pink' }).band([near(R, 2600), 900], 0.8).shape((u) => Math.min(1, u * 12) * (1 - u) ** 1.3).gain(-2);
  const rough = near(R, 47, 0.15); s.noise(0.45).band([4200, 2100], 2).each((x, t) => x * (0.45 + 0.55 * Math.sin(2 * Math.PI * rough * t) ** 2)).shape((u) => (1 - u) ** 1.6 * Math.min(1, u * 9)).gain(-9); // chatter
  s.ring('metal', { pitch: near(R, 0.5), long: 0.12, soft: 0.6 }).gain(-10);
  s.grains(9, 0.35, (g, t) => { g.click(3000, 12000, { at: t, secs: 0.001 }).gain(-15 - 8 * R()).pan(-R() * 0.7); }); // sparks
}, { seed, room: { ...HALL, wet: 0.08 }, level: -23 });

const pickup = (seed) => sound('power cell', (s, R) => { // a cell clicks into its socket and lights up. D, then A
  s.click(1500, 7000).gain(-10); s.ring('plastic', { pitch: near(R, 1.3), long: 0.8 }).gain(-10);
  for (const [f, at, g] of [[587.33, 0.012, -5], [880, 0.07, -3], [1174.66, 0.07, -13]]) s.tone(f * near(R, 1, 0.002), 0.42, { at, fm: (t) => 1.6 * Math.exp(-t / 0.035), ratio: 2 }).fade(0.002, 0.085).gain(g).pan(R() * 0.4 - 0.2);
  s.noise(0.2, { at: 0.06 }).band([5200, 8200], 1.4).fade(0.02, 0.04).gain(-23);
}, { seed, room: { ...HALL, wet: 0.13 }, level: -23 });

const hit = (seed) => sound('crash', (s, R) => {
  s.click(700, 9000, { secs: 0.004 }).gain(-1);
  s.tone([near(R, 170), 36], 0.42).fade(0.001, 0.09).drive(3).gain(1);
  s.noise(0.3).low([5200, 320]).fade(0.001, 0.05).drive(2).gain(-4);
  s.ring('metal', { pitch: near(R, 0.41), long: 0.42, soft: 0.3 }).gain(-2).pan(-0.15);
  s.ring('metal', { pitch: near(R, 0.63), long: 0.25, soft: 0.2, at: 0.018 }).gain(-7).pan(0.3);
  for (let i = 0, t = 0.13; i < 5; i++) { s.ring('metal', { at: t, pitch: near(R, 1.7, 0.4), long: 0.07 }).gain(-14 - i * 3).pan(R() * 1.6 - 0.8); t += near(R, 0.11 * 0.78 ** i, 0.25); } // a loose part bounces away
  s.tone((t) => 1900 - 2600 * t + 500 * Math.sin(t * 190), 0.24, { at: 0.03, wave: 'square', fm: 3, ratio: 0.37 }).band([2600, 900], 1.5).fade(0.002, 0.06).gain(-21); // its circuits complain
}, { seed, room: { ...HALL, wet: 0.2 }, level: -16 });

const fall = () => sound('lost down the shaft', (s, R) => {
  s.noise(0.9).band([1500, 180], 1).shape((u) => Math.sin(Math.PI * u ** 0.6) ** 1.5).gain(-4);
  s.tone([420, 70], 0.8, { wave: 'triangle', fm: 0.8, ratio: 1.5 }).shape((u) => Math.min(1, u * 20) * (1 - u) ** 1.2).gain(-11);
  s.ring('metal', { at: 0.86, pitch: 0.3, long: 0.8, soft: 0.8 }).gain(-7); s.tone([80, 34], 0.5, { at: 0.86 }).fade(0.001, 0.12).gain(-3);
}, { room: { type: 'hall', wet: 0.5, secs: 2.2 }, level: -20 });

// ---------- the building ----------
const door = (seed) => sound('blast door', (s, R) => {
  s.ring('metal', { pitch: near(R, 0.5), long: 0.15, soft: 0.5 }).gain(-5); s.click(900, 6000).gain(-6);                            // the latch lets go
  s.noise(0.5, { at: 0.03 }).band([5200, 2200], 0.8).fade(0.01, 0.12).gain(-7).pan(-0.4);                                           // pressure escapes
  s.tone((t) => 58 + 40 * Math.min(1, t / 0.35), 0.85, { at: 0.08, wave: 'saw', fm: 0.7, ratio: 2.01 }).low([260, 950]).shape((u) => Math.min(1, u * 7) * Math.min(1, (1 - u) * 9)).gain(-5); // motor
  for (let t = 0.12; t < 0.88; t += near(R, 0.056, 0.08)) s.ring('metal', { at: t, pitch: near(R, 1.05, 0.05), long: 0.025, soft: 0.5 }).gain(-17).pan(0.25);  // chain over the sprocket
  s.ring('metal', { at: 0.93, pitch: 0.27, long: 0.75, soft: 0.45 }).gain(-1); s.tone([92, 36], 0.5, { at: 0.93 }).fade(0.001, 0.11).drive(2).gain(1); s.click(500, 5000, { at: 0.93 }).gain(-6); // it hits the top
}, { seed, room: { type: 'hall', wet: 0.26, secs: 1.9 }, level: -18 });

const power = () => sound('overcharge', (s, R) => {
  s.tone([55, 220], 0.62, { wave: 'saw', fm: [0.2, 2.4], ratio: 1.005 }).low([200, 4200], 1.6).shape((u) => u ** 1.4 * Math.min(1, (1 - u) * 24)).gain(-5); // coils charge
  s.noise(0.62).band([400, 6500], 1.6).shape((u) => u ** 2.4 * Math.min(1, (1 - u) * 24)).gain(-9);
  s.click(900, 9000, { at: 0.62 }).gain(-3); s.tone([210, 46], 0.6, { at: 0.62 }).fade(0.001, 0.14).drive(2.2).gain(0);
  for (const [i, f] of [293.66, 440, 587.33, 880].entries()) s.tone(f, 1.1, { at: 0.62 + i * 0.012, fm: (t) => 2.2 * Math.exp(-t / 0.12), ratio: 2.003 }).fade(0.002, 0.26).gain(-9 - i * 2).pan([-0.4, 0.4, -0.2, 0.2][i]);
  s.grains(14, 0.5, (g, t) => { g.click(3500, 13000, { at: t, secs: 0.0012 }).gain(-16 - 8 * R()).pan(R() * 1.6 - 0.8); }, { at: 0.62 });
}, { room: { type: 'hall', wet: 0.24, secs: 1.8 }, level: -17 });

const shield = (seed) => sound('shield breaks something', (s, R) => { // running through a crate while overcharged
  s.click(700, 9000).gain(-2); s.tone([210, 48], 0.25).fade(0.001, 0.06).drive(2.4).gain(-1);
  s.grains(13, 0.2, (g, t) => { g.ring('wood', { at: t, pitch: 0.8 + 2.4 * R(), long: 0.5 }).gain(-6 - 10 * R() - 20 * t).pan(R() * 1.6 - 0.8); });
  s.noise(0.3).band([3800, 700], 0.7).fade(0.001, 0.06).gain(-6);
}, { seed, room: { ...HALL, wet: 0.14 }, level: -18 });

const press = () => sound('start switch', (s) => { // a big industrial switch: down, spring, relay
  s.click(700, 5000).gain(-4); s.ring('plastic', { pitch: 0.55, long: 1.3 }).gain(-4); s.tone([170, 85], 0.08).fade(0.001, 0.02).gain(-4);
  s.ring('metal', { at: 0.075, pitch: 1.1, long: 0.05, soft: 0.4 }).gain(-10); s.click(1800, 8000, { at: 0.075 }).gain(-9);
  s.tone(100, 0.4, { at: 0.09, wave: 'saw' }).low([500, 160]).fade(0.01, 0.11).gain(-15);
}, { room: { ...HALL, wet: 0.14 }, level: -20 });

const over = () => sound('power down', (s) => {
  s.tone((t) => 196 * 2 ** (-2.2 * t * t), 1.5, { wave: 'saw', fm: 0.5, ratio: 0.5 }).low([2400, 90], 1.1).shape((u) => Math.min(1, u * 40) * (1 - u) ** 1.1).gain(-5);
  s.tone((t) => 293.66 * 2 ** (-2.2 * t * t), 1.4, { wave: 'triangle' }).shape((u) => (1 - u) ** 1.6).gain(-13);
  s.ring('metal', { at: 1.35, pitch: 0.36, long: 0.5, soft: 0.7 }).gain(-9); s.click(600, 3000, { at: 1.35 }).gain(-12);
}, { room: { type: 'hall', wet: 0.3, secs: 2 }, level: -19 });

// ---------- music: 16 bars, D minor, a machine that has been running all night ----------
// Written as a function, so that the short sounds are ready first.
const theme = () => music({ name: 'night shift', bpm: 122, bars: 16, loop: true, room: 0.14, level: -21, human: 0.003, seed: 7 }, (m) => {
  m.instrument('engine', (s, n) => { // bass: a filter that snaps shut, harder notes open it more
    s.tone(n.hz, n.secs + 0.05, { wave: 'saw' }).low((t) => 130 + (350 + 1900 * n.vel ** 2) * Math.exp(-t / 0.07), 1.7).fade(0.003, 0.3).drive(1.6);
    s.tone(n.hz, n.secs + 0.05).fade(0.004, 0.35).gain(-3);
  }, -13);
  m.instrument('haze', (s, n) => { // pad: three saws that do not quite agree
    for (const [d, p] of [[0.9965, -0.7], [1, 0], [1.0035, 0.7]]) s.tone(n.hz * d, n.secs + 0.5, { wave: 'saw' }).low((t) => 380 + 420 * Math.sin((Math.PI * t) / (n.secs + 0.5)), 0.8).shape((u) => Math.min(1, u * 5) * Math.min(1, (1 - u) * 5)).pan(p).gain(-6);
  }, -25);
  m.instrument('wire', (s, n) => { // lead: a struck cable with a slightly sour overtone
    s.pluck(n.hz, n.secs + 0.5, { ring: 1.3, soft: 0.35 - 0.25 * n.vel, damp: 0.25 }).drive(1.8).gain(-3);
    s.tone(n.hz, n.secs + 0.5, { fm: (t) => 0.4 + 2 * n.vel * Math.exp(-t / 0.09), ratio: 3.01 }).fade(0.002, 0.24).gain(-9);
  }, -17);
  m.instrument('anvil', (s, n) => { s.ring('metal', { pitch: 1.7, long: 0.16, soft: 0.25 }).gain(-3); s.ring('metal', { pitch: 0.66, long: 0.12 }).gain(-7); s.click(1500, 9000).gain(-6 + n.vel * 3); }, -24);
  m.instrument('thump', (s, n) => { s.tone((t) => 47 * (1 + 3.4 * Math.exp(-t / 0.017)), 0.42).fade(0.001, 0.12).drive(1.7 + n.vel); s.click(700, 5000).gain(-13); }, -10);
  m.instrument('crack', (s) => { s.noise(0.32).band(1900, 0.6).fade(0.001, 0.07); s.ring('skin', { pitch: 1.35 }).gain(-6); s.noise(0.05).high(4000).fade(0.0005, 0.01).gain(-5); }, -15);
  m.instrument('steam', (s, n) => { s.noise(0.12).high(6500 + 1500 * n.vel).fade(0.0008, 0.012 + 0.03 * n.vel ** 2); }, -26);

  const roots = ['D2', 'D2', 'F2', 'C2', 'A#1', 'A#1', 'G1', 'A1'], up = (r) => r.replace(/\d/, (d) => +d + 1);
  m.line('engine', roots.map((r) => `${r}!9 . ${r}!5 ${r}!4 ${r}!7 . ${up(r)}!6 ${r}!4 ${r}!8 . ${r}!5 ${r}!4 ${up(r)}!7 ${r}!4 ${r}!6 ${up(r)}!4`).join(' | '));
  m.chords('Dm9 | Dm9 | Fmaj9 | C | Bbmaj9 | Bbmaj9 | Gm9 | Asus4 A7', { inst: 'haze' });
  m.drums({ thump: 'X...x...X...x..o | X...x...X..ox...', crack: '....x.......x... | ....x.......x..o', steam: '..x.o.x.o.x.o.xo | ..x.o.x.o.x.oxoo' });
  m.drums({ anvil: '...o..o....o..x. | ......o...x..o..' }, { pan: 0.45 });
  // the tune waits eight bars, then answers itself
  m.line('wire', 'D4!7 . . F4!5 - . A4!7 - . G4!5 - . F4!6 . E4!5 . | D4!7 - - . . . . . A3!5 . C4!5 . D4!6 . . . | C5!8 . . A4!6 - . F4!7 - . G4!5 - . A4!6 . C5!6 . | G4!7 - - - . . E4!5 . . . G4!5 . . . E4!4 . | F4!8 . . D4!6 - . F4!7 - . A4!6 - . D5!8 . C5!6 . | A4!7 - - . . . F4!5 . . . D4!5 . . . . . | A#4!8 . . A4!6 - . G4!7 - . D4!5 - . G4!6 . A4!6 . | E4!7 - - . . . D4!6 - - . C#4!7 - - . E4!5 .', { from: 8, pan: -0.25 });
  m.line('wire', '. . . . . . . . D5!4 . . . A4!3 . . . | . . . . . . . . . . . . . . . .', { from: 0, to: 8, pan: 0.35, gain: -4 });
});

export default kit({
  stepMetal: { takes: 6, make: stepMetal }, stepGravel: { takes: 6, make: stepGravel }, stepWood: { takes: 6, make: stepWood },
  jump: { takes: 4, make: jump }, landMetal: { takes: 3, make: land('metal') }, landGravel: { takes: 3, make: land('gravel') }, landWood: { takes: 3, make: land('wood') },
  pickup: { takes: 4, make: pickup }, hit: { takes: 3, make: hit }, slide: { takes: 3, make: slide }, door: { takes: 2, make: door }, shield: { takes: 3, make: shield },
  press, power, fall, over, theme,
});
