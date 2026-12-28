// "Kettle Window": an original lofi loop, 8 bars that join onto themselves with no seam (loop: true).
//
// How it is put together:
//  - Slow, swung sixteenths, everything a little behind the beat.
//  - Soft felt piano, a round bass, a dusty kit. Nothing is played hard, so nothing sounds sharp.
//  - The tune is one falling figure (A G E, then a wait). It comes back lower, then stretched, and the last bar
//    leaves a pickup that leads straight into the first bar again.
//  - A loop must not end: no ritard, no last chord, and bar 8 asks for bar 1 (G13 pulls towards F).
import { music } from 'foley';

const chords = 'Fmaj9 | Em7 Am9 | Dm9 | G13 | Fmaj9 | E7b9 Am9 | Dm9 | G13sus4 G13';

export default music({ name: 'kettle window', bpm: 74, swing: 0.58, swingOn: 16, loop: true, room: 0.2, seed: 5, human: 0.55, level: -18 }, (m) => {
  m.chords(chords, { inst: 'felt', rhythm: 'x------...x-....|x------.x-----..|x--------.x-....|x------.....x-..', strum: 0.018, gain: -2, pan: -0.2, late: 0.012 });
  m.line('upright', 'F2 - - . . F2 C3 . | E2 - - . A1 - - . | D2 - - . . D2 A2 . | G1 - - - . D2 G2 . | F2 - - . . C2 F2 . | E2 - - . A1 - E2 . | D2 - - . . D2 F2 . | G1 - - . G2 - B1 .', { gain: -1 });
  m.line('vibes', '. . A4 - G4 - E4 - | - - . . . . . . | . . F4 - E4 - C4 - | - - . . . D4 E4 G4 | . . A4 - G4 - E4 - | F4 - - . E4 - - . | . . F4 - A4 - C5 - | B4 - - . . . G4 A4', { late: 0.028, pan: 0.22, gain: -4 });
  m.drums({ kick: 'x.........o.....|x.....g...x.....', snare: '....o.......o...|....o.......o..g' }, { late: 0.014, gain: -3 });
  m.drums({ hat: 'o.g.o.g.o.g.o.g.|o.g.o.g.o.g.o.gg' }, { pan: 0.25, gain: -3 });
  m.drums({ sweep: 'x...x...x...x...' }, { gain: -6, pan: -0.15 });
});
