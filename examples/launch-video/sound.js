import { sound, music, scene, library } from 'foley';

// 101.41 bpm: the card lands (3.0) and the logo lands (10.1) are both downbeats.
const bed = music({ name: 'bed', bpm: 101.41, bars: 5, level: -18, room: 0.2, seed: 4 }, (m) => {
  m.chords('Bm9 | Gmaj9 | Em9 | A13sus4 | Dmaj9', { inst: 'pad', gain: [-7, -4], to: 4 });
  m.chords('. | . | . | . | Dmaj9', { inst: 'felt', strum: 0.015, gain: -2 });
  m.chords('. | . | . | . | Dmaj9', { inst: 'pad', gain: -5 });
  m.bass('. | G1 - - - | E2 - - - | . | D2 - - -', { inst: 'bass', gain: -6 });
  m.drums({ kick: 'x...x...', shaker: '..o...o.' }, { from: 1, to: 3, gain: -10 });
});

// the command being typed, one key at each moment the text changes
const keys = [0.5, 0.583, 0.65, 0.7, 0.767, 0.883, 0.95, 1.0, 1.05, 1.117, 1.167, 1.233, 1.367, 1.417, 1.483, 1.533, 1.583, 1.65, 1.7, 1.783, 1.85, 1.9];
const typing = sound('typing', (s, R) => {
  keys.forEach((t, i) => {
    const at = t - keys[0];
    const pan = -0.35 + 0.5 * (i / keys.length);
    const g = -5 * R();
    s.click(1800 + 900 * R(), 7500, { at }).gain(g - 2).pan(pan);
    s.ring('plastic', { at, pitch: 0.9 + 0.35 * R(), long: 0.7 }).gain(g - 4).pan(pan);
  });
}, { room: 'small', level: -23 });

const drop = sound('card drops', (s) => {
  s.noise(0.34, { color: 'pink' }).band([2600, 700], 1).shape((u) => u ** 2 * (1 - u) * 6.7).gain(-6);
}, { room: 'small', level: -24 });

const land = sound('card lands', (s) => {
  s.click(900, 6000).gain(-7);
  s.ring('wood', { pitch: 0.75 });
  s.tone([150, 70], 0.18).fade(0.002, 0.05).drive(2).gain(-6);
  s.noise(0.15).low([3000, 500]).fade(0.002, 0.04).gain(-12);
}, { room: 'small', level: -20 });

const scan = sound('scan sweep', (s) => {
  s.noise(0.75, { color: 'pink' }).band([900, 4200], 2).shape((u) => Math.sin(Math.PI * u)).gain(-4);
  s.tone([440, 1175], 0.75, { wave: 'triangle' }).shape((u) => Math.sin(Math.PI * u) ** 1.5).gain(-13);
}, { room: 'small', level: -25 });

const press = sound('render press', (s) => {
  s.click(1400, 7000).gain(-4);
  s.ring('plastic', { pitch: 1.1 });
  s.tone([220, 110], 0.1).fade(0.001, 0.03).drive(2).gain(-7);
  s.click(2000, 8000, { at: 0.09 }).gain(-13);
}, { room: 'small', level: -20 });

// one tag per note of the D chord
const tag = (name, hz) => sound(name, (s) => {
  s.click(2000, 8000).gain(-10);
  s.tone([hz * 0.8, hz], 0.16).fade(0.002, 0.04);
  s.ring('wood', { hz: hz / 2 }).gain(-9);
}, { room: 'small', level: -23 });

const hero = sound('logo lands', (s) => {
  s.click(800, 9000).gain(-5);
  s.tone([120, 42], 0.8).fade(0.001, 0.22).drive(3);
  s.ring('skin', { pitch: 0.7 }).gain(-5);
  s.noise(0.6).low([6000, 400]).fade(0.002, 0.14).gain(-9);
  s.ring('bell', { hz: 587.33, long: 1.2, soft: 0.3 }).gain(-12);
}, { room: 'hall', level: -15 });

export default scene({ video: 'launch.mp4', duck: 5 }, [
  [0.633, bed, { gain: -7 }],
  [0.5, typing],
  [2.9, drop, { hit: 0.23 }],
  [3.0, land, { gain: -2.5 }],
  [4.65, scan, { hit: 0.375, pan: 0.2 }],
  [6.0, press, { gain: -1 }],
  [6.967, tag('impact tag', 587.33), { pan: -0.34 }],
  [7.117, tag('whoosh tag', 739.99), { pan: 0 }],
  [7.267, tag('click tag', 880), { pan: 0.32 }],
  [10.1, library.whoosh({ to: 'middle', level: -24 }), { hit: 0.34, name: 'logo rushes in' }],
  [10.1, hero, { gain: -1.5 }],
]);
