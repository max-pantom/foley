// "Water Tank Road": an original afro house groove with an amapiano log drum. Intro, groove, a break, groove again, out.
//
// How it is put together:
//  - Everything leans on sixteenth notes, a little swung (swingOn: 16). The shaker says them all, soft and loud.
//  - The log drum is the tune at the bottom: it answers the kick instead of landing on it, and slides (/) into some notes.
//  - The hook is four notes (E D C, down to A). The second time it turns upwards, after the break it sits a step higher.
//  - The break takes the kick and log drum away, so their return is the loudest thing that happens.
import { music } from 'foley';

const loop = 'Am9 | Fmaj9 | Dm9 | E7sus4';
const hook = 'E5 - D5 . C5 . A4 - | . . . . C5 D5 E5 . | F5 - E5 . D5 . A4 - | . . . . B4 - A4 .';
const rises = 'E5 - D5 . C5 . A4 - | . . . . E5 G5 A5 . | A5 - F5 . E5 . D5 - | . . B4 - D5 - B4 .';
const log = 'A1 . . A2 . . /G1 . . A1 . . C2 . E2 . | F1 . . F2 . . E2 . . F1 . . A1 . C2 . | D2 . . D2 . . /C2 . . D2 . . A1 . F1 . | E1 . . E2 . . D2 . . E1 . . /A1 . B1 .';
const shake = 'o g x g o g x g o g x g o g x x';

export default music({ name: 'water tank road', bpm: 112, swing: 0.56, swingOn: 16, room: 0.13, seed: 7, human: 0.35 }, (m) => {
  const stabs = '...x-.....x.....|......x-...x....';
  const groove = () => {
    m.drums({ kick: 'X...x...x...x...', shaker: shake });
    m.drums({ clap: '....x.......x...' }, { gain: -4 });
    m.drums({ conga: '...o..x....o.x.g|..g...x..x.o..g.', rim: '..........o.....|......o.......o.' }, { pan: 0.3, gain: -3 });
    m.drums({ hatOpen: '..o...o...o...o.' }, { gain: -8 });
  };

  m.section('intro', { bars: 4, force: [0.7, 1] }, () => {
    m.drums({ shaker: shake }, { gain: [-8, 0] });
    m.drums({ kick: 'x...x...x...x...|x...x...x...x...|x...x...x...x...|x...x...x.......' }, { gain: -3 });
    m.chords(loop, { inst: 'pad', gain: [-8, -3], voices: 4 });
    m.line('mallet', '.|. . . . . . . . . . . . E5 - D5 -|.|. . . . . . . . . . C5 - D5 - E5 -', { pan: 0.25, gain: -4 });
  });

  m.section('A', { bars: 8 }, () => {
    groove();
    m.line('logdrum', log);
    m.chords(loop, { inst: 'epiano', rhythm: stabs, gain: -5, pan: -0.3 });
    m.line('mallet', `${hook} | ${rises}`, { pan: 0.25, gain: -1, late: 0.008 });
  });

  m.section('break', { bars: 4, force: [0.75, 1.05] }, () => {
    m.drums({ shaker: shake }, { gain: -4 });
    m.drums({ conga: '...o..x....o.x.g', tom: '................|................|................|........o.o.xxxx' }, { gain: -3, pan: 0.2 });
    m.chords(loop, { inst: 'pad', gain: -4, open: true });
    m.line('guitar', 'A4 . C5 . E5 . . . B4 . . . . . . . | A4 . C5 . E5 . . . G5 . . . . . . . | F5 . E5 . D5 . . . A4 . . . . . . . | B4 . . . . . . . . . . . . . . .', { pan: -0.3 });
    m.line('lead', '. | . . E5~<!7 - - - - - | . . F5~> - - - - - | E5~ - - - . . . .', { pan: 0.2, gain: -6 });
  });

  m.section('A2', { bars: 8, force: 1.05 }, () => {
    groove();
    m.line('logdrum', log);
    m.chords(loop, { inst: 'epiano', rhythm: stabs, gain: -5, pan: -0.3 });
    m.line('mallet', m.repeat(hook, 2, { amount: 0.45, last: '. . B4 . D5 . E5 -' }), { pan: 0.25, late: 0.008 });
    m.line('lead', '.|.|.|.| /A5~ - - - G5 - E5 - | /E5~ - - - - - . . | F5~ - - - E5 - D5 - | E5~> - - - - - . .', { pan: -0.15, gain: -7, late: 0.012 });
  });

  m.section('out', { bars: 2 }, () => {
    m.drums({ kick: 'x...x...x...x...|X...............', shaker: `${shake}|................`, crash: '................|o...............' }, { gain: -2 });
    m.line('logdrum', 'A1 . . A2 . . /G1 . . A1 . . C2 . E2 . | A1 - - - - - - - . . . . . . . .');
    m.chords('E7sus4 | Am9', { inst: 'epiano', rhythm: '...x-.....x.....|x---------------', gain: -4, strum: 0.02 });
    m.line('mallet', 'B4 - . . D5 - . . | E5!8 - - - - - . .', { pan: 0.25 });
  });
});
