// "Before the Doors": a 22 second build for a picture. Something small is noticed at 6.1 s, everything arrives at 17.7 s.
//
// How it is put together:
//  - fit moves the tempo a little so that those two moments fall on beats, and lands the last chord on the second one.
//  - The build adds one thing at a time: low drone, a two-note clock, strings, horns, then toms getting faster.
//  - The tune is three rising notes (D E F). Each time it starts higher and takes less time.
//  - Everything grows (<, and force: [soft, loud]) until a short gap, so that the hit has room.
//  - fit.end names the last chord: D major after all that D minor.
import { music } from 'foley';

const chords = 'Dm | Dm | Bbmaj7 | Gm7 | Bbmaj9 | Gm7 - A7sus4 .'; // the last beat is left empty: the breath before the hit
export const fit = { length: 22, hits: [6.1, 17.7], end: 'Dadd9' };

export default music({ name: 'before the doors', bpm: 82, room: 'hall', seed: 3, human: 0.25, level: -16, fit }, (m) => {
  // A new instrument, only for the two moments: a falling sub, a skin, and a burst of air. fit gives every tune line one note
  // on the last chord, so playing it once at 6.1 s is enough for it to come back on the big hit.
  m.instrument('boom', (s, n) => {
    s.tone((t) => n.hz * (1 + 1.5 * Math.exp(-t / 0.05)), 2.5).fade(0.002, 0.6).drive(1 + 2 * n.vel);
    s.ring('skin', { hz: n.hz * 2, long: 4 }).gain(-7);
    s.noise(1.2, { color: 'pink' }).low(400 + 3000 * n.vel).fade(0.002, 0.2).gain(-9);
  }, -8);
  m.line('boom', '. | . | D2!3 . . . | . | . | .');

  m.chords(chords, { inst: 'pad', force: [0.45, 1], gain: [-8, 0], open: true, voices: 4 });
  m.line('synthbass', 'D2 - - - | - - - - | Bb1 - - - | G1 - - - | Bb1<!6 - - - | G1<!8 - A1<!9 .', { gain: [-11, -3] });
  m.line('mallet', 'D5 . A4 . D5 . A4 . | D5 . A4 . D5 . A4 A4 | D5 . A4 . D5 . A4 . | D5 . Bb4 . D5 . Bb4 Bb4 | (D5 A4) D5 A4 D5 (A4 D5) A4 D5 A4 | D5 D5 D5 D5 (D5 D5) . . .', { gain: [-8, -3], force: [0.6, 1], pan: 0.3 });
  m.line('strings', '. | . | D4<!7 - E4 F4 | G4<!8 - - - | F4<!8 G4 A4<!9 - | Bb4<!9 - C#5 .', { force: [0.6, 1.1], gain: [-3, 0], pan: -0.2 });
  m.line('brass', '. | . | . | . . D4<!7 E4 | F4<!8 - G4 A4 | D4+Bb4<!9 - E4+C#5<!9 .', { force: [0.7, 1.1], gain: [-5, -1], pan: 0.15 });
  m.drums({ kick: 'x.......|x.......|x...o...|x...o...|x...x...|x.x.x...' }, { gain: [-9, 2] });
  m.drums({ tomLow: '........|........|x.......|x.....o.|x..ox.o.|xoxox...', tom: '........|........|........|......oo|..o...oo|..oox...' }, { force: [0.5, 1], gain: -3 });
  m.drums({ crash: '........|........|o.......|........|........|........' }, { gain: [-10, 2] });
});
