import { sound, scene } from 'foley';

// An old brass orrery waking up. Everything is built from layers here; no library sounds.

// One tooth of a small brass gear: contact, then a short inharmonic ping.
function tooth(s, at, hz, db, pan = 0) {
  s.click(1800, 8000, { at }).gain(db - 8).pan(pan);
  [[1, 0], [2.32, -5], [3.87, -10]].forEach(([r, g]) =>
    s.tone(hz * r, 0.09, { at }).fade(0.001, 0.018).gain(db + g - 6).pan(pan));
  s.noise(0.03, { at }).band(hz * 1.5, 3).fade(0.001, 0.006).gain(db - 4).pan(pan);
}

// Tiny gears that catch, slip, and catch again.
const catching = sound('gears catching', (s, R) => {
  [0, 0.09, 0.34, 0.41, 0.47, 0.86, 0.95, 1.02, 1.08].forEach((t, i) =>
    tooth(s, t, 1500 + 700 * R(), -10 + 8 * R() + (i > 5 ? 2 : 0), R() * 0.5 - 0.25));
  // dry scrape of a stiff axle
  s.noise(0.22, { at: 0.12, color: 'pink' }).band([700, 1300], 4).shape((u) => Math.sin(Math.PI * u) * (0.5 + 0.5 * Math.sin(u * 70))).gain(-8);
  s.noise(0.2, { at: 0.6, color: 'pink' }).band([900, 1600], 4).shape((u) => Math.sin(Math.PI * u) * (0.5 + 0.5 * Math.sin(u * 90))).gain(-10);
}, { room: 'small', level: -23, seed: 11 });

// The key turns: two strokes of ratchet, the spring tightening under them.
const windup = sound('slow wind-up', (s, R) => {
  let t = 0;
  for (const [n, gap, base] of [[8, 0.135, 820], [9, 0.15, 960]]) {
    const start = t;
    for (let i = 0; i < n; i++) {
      tooth(s, t, base * (1 + 0.025 * i) * (0.97 + 0.06 * R()), -7 + i * 0.6);
      s.tone(230 + 8 * i, 0.08, { at: t }).fade(0.001, 0.02).gain(-9); // weight of the key
      t += gap * (1 + 0.5 * (i / n) ** 2); // gets harder to turn
    }
    s.tone([150, 290], t - start, { at: start, wave: 'saw' }).low([500, 1100])
      .shape((u) => u * (1 - u ** 8) * (0.75 + 0.25 * Math.sin(u * 45))).gain(-17); // spring groan
    t += 0.3;
  }
}, { room: 'small', level: -20, seed: 5 });

// Released: the train of gears runs, planets swing past, and it all slows down.
const turning = sound('orrery turning', (s, R) => {
  tooth(s, 0, 520, 0);
  s.tone([190, 120], 0.3).fade(0.001, 0.07).gain(-6); // catch lets go
  let t = 0.1, gap = 0.07, i = 0;
  while (t < 2.9) {
    tooth(s, t, (i % 2 ? 2100 : 1650) * (0.97 + 0.06 * R()), -9 - 4 * (t / 2.9) - (i % 2) * 3, i % 2 ? 0.2 : -0.2);
    t += gap; gap *= 1.062; i++;
  }
  // flywheel hum, falling as it slows
  const swell = (u) => Math.min(1, u * 8) * (1 - u) ** 0.8;
  s.tone([330, 196], 3, { wave: 'triangle' }).shape(swell).gain(-16);
  s.tone([497, 294], 3).shape(swell).gain(-20);
  // three planets going round, each a soft rush of air from one side to the other
  [[0.25, 1000, -0.6], [0.95, 750, 0.55], [1.8, 560, -0.35]].forEach(([at, hz, pan]) =>
    s.noise(0.9, { at, color: 'pink' }).band([hz, hz * 0.7], 1.6).shape((u) => Math.sin(Math.PI * u) ** 2).gain(-12).pan(pan));
}, { room: 'room', level: -20, seed: 3 });

// A soft struck chime: pure partials, a felt mallet, a slow shimmer.
function chime(s, at, hz, db, pan) {
  [[1, 0, 0.75], [1.003, -6, 0.75], [2.76, -13, 0.22], [5.4, -22, 0.07]].forEach(([r, g, d]) =>
    s.tone(hz * r, d * 4, { at }).fade(0.008, d).gain(db + g).pan(pan));
  s.noise(0.025, { at }).band(hz * 3, 1.5).fade(0.002, 0.006).gain(db - 14).pan(pan);
}

// Each planet drops into its detent, lower and calmer, then the last chord.
const settle = sound('planets settle', (s) => {
  [[0, 1318.5, -0.5], [0.42, 987.8, 0.45], [0.92, 784, -0.2]].forEach(([at, hz, pan]) => {
    tooth(s, at, hz * 0.8, -11, pan);
    chime(s, at + 0.03, hz, -8, pan);
  });
  tooth(s, 1.6, 420, -5);
  s.tone([140, 90], 0.25, { at: 1.6 }).fade(0.001, 0.06).gain(-10); // the frame takes the weight
  chime(s, 1.65, 392, -3, 0);
  chime(s, 1.69, 587.3, -7, 0.3);
  chime(s, 1.74, 987.8, -11, -0.3);
}, { room: 'hall', level: -19, seed: 2 });

export default scene({ length: 13.4, level: -18, name: 'orrery waking' }, [
  [0.15, catching],
  [1.6, windup],
  [4.55, turning],
  [7.3, settle],
]);
