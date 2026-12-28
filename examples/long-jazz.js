// "Lamp on the Stairs": an original medium swing tune. Intro, 32-bar AABA, a tag, and an ending that slows down.
//
// How it is put together, so you can write your own:
//  - One small idea (three notes climbing, then a long one) opens every A. The answer comes back down. That is the whole tune.
//  - Long notes sit on thirds, sevenths and ninths. The odd notes (Db over C7, B natural over Eb7) are short or resolve by step.
//  - The tune leaves holes, and somebody else talks in them: the guitar in bar 8, the vibes in the bridge.
//  - Each section changes the band: brushes and a bass in two, then walking, then the ride, then everybody.
import { music } from 'foley';

const A = 'Abmaj9 | Db7#11 | Ebmaj9 | C7b9 | Fm9 | Bb13 |';                 // starts away from home and walks back to Eb
const A1 = `${A} Ebmaj9 | Bbm9 Eb7b9`, A2 = `${A} Eb6/9 | Eb6/9`;            // first time it turns round, second time it lands
const B = 'Dm7b5 | G7b9 | Cm9 | Cm9 | Fm9 | Db13 | Bbm9 | Eb7alt';           // the bridge goes to the dark side: C minor

const idea = '. C4 Eb4 G4 Bb4 - - - | - . Ab4 /G4 - - F4 . | . Bb3 Eb4 F4 G4 - - Bb4 | - - Db5 - C5 Bb4 G4 - |';
const climb = 'Ab4 - . C5 Eb5!8 - - - | D5 - C5 Ab4 - - . . |';

export default music({ name: 'lamp on the stairs', bpm: 124, swing: 0.63, ritard: 3, room: 0.17, seed: 12, human: 0.45 }, (m) => {
  // The comping: short and long, never on every beat, a different shape every bar
  const comp = 'x--.....|...x-...|.x-..x..|........|x-.x----|.....x-.|..x--...|...x..x-';

  m.section('intro', { bars: 4, force: 0.85 }, () => {
    m.walk('Fm9 | Bb13 | Gm7 | C7b9', { two: true, into: 'Abmaj9' });
    m.drums({ sweep: 'x.x.x.x.', hat: '..o...o.' });
    m.chords('Fm9 | Bb13 | Gm7 | C7b9', { inst: 'felt', rhythm: '........|........|...x-...|x--..x-.', gain: -2, pan: -0.25, late: 0.008 });
  });

  m.section('A1', { bars: 8, force: 0.9 }, () => {
    m.line('vibes', `${idea} ${climb} G4 - - - - . . . | .`, { late: 0.018, pan: 0.18 });
    m.line('guitar', '.|.|.|.|.|.|.| . F4 Ab4 C5 Db5 - Bb4 G4!6', { late: 0.012, pan: 0.35, gain: -1 });   // the answer
    m.chords(A1, { inst: 'felt', rhythm: comp, gain: -3, pan: -0.25, late: 0.008 });
    m.walk(A1, { two: true });
    m.drums({ sweep: 'x.x.x.x.', brush: '..o..go.', hat: '..o...o.' });
  });

  m.section('A2', { bars: 8 }, () => {
    m.line('vibes', '. C4 Eb4 G4 Bb4 - - C5 | - Bb4 Ab4 /G4 - - F4 . | . Bb3 Eb4 F4 G4 - (Ab4 A4 Bb4) - | - - Db5 - C5 Bb4 G4 - | Ab4 - . C5 Eb5!8 - F5 - | - - D5 C5 - - Bb4 G4 | Bb4 - - G4 F4 - Eb4 - | - - . . . . . .', { late: 0.018, pan: 0.18 });
    m.chords(A2, { inst: 'felt', rhythm: comp, gain: -3, pan: -0.25, late: 0.008 });
    m.walk(A2, { into: 'Dm7b5' });
    m.drums({ sweep: 'x.x.x.x.', brush: '..oo.go.|..o..go.|..oog.o.|..o..goo', hat: '..x...x.', kick: 'g...g...' });
    m.drums({ snare: '.|.|.|.|.|.|.|...g.ogo', tom: '.|.|.|.|.|.|.|......o.' }, { gain: -3 }); // a small fill opens the door to the bridge
  });

  m.section('bridge', { bars: 8, force: [0.9, 1.05] }, () => {
    m.line('brass', '/C5~ - - - Ab4 - F4 - | B4~ - - - - - . D5 | Eb5~ - - - D5 - C5 - | /G4~> - - - - - . . | Ab4 - - - C5 - Eb5 - | /F5~<!8 - - - Eb5 - Db5 - | C5~ - - - Db5 - C5 - | B4~> - - - G4 - . .', { late: 0.022, pan: -0.1 });
    m.line('vibes', '. | . . . . G4 B4 F4 . | . | . . . Eb5 D5 Bb4 G4 . | . | . | . . . . . F4 Ab4 Bb4 | . . . . . . (G4 B4 Db5) .', { late: 0.015, pan: 0.25, gain: -3 });
    m.chords(B, { inst: 'guitar', rhythm: 'x.xgx.xg', voices: 3, gain: -7, pan: 0.35 });                    // four to the bar, felt more than heard
    m.walk(B, { lively: 0.4, into: 'Abmaj9' });
    m.drums({ ride: 'x.xxx.xx|x.xxx.x.|x.xxx.xx|x.x.x.xx', hat: '..x...x.', kick: 'g...g...|g..og...', rim: '......o.|........|...o....|........' });
  });

  m.section('A3', { bars: 8, force: 1.08 }, () => {
    const top = `${idea} ${climb} Bb4 - G4 - Eb4 - D4 Eb4 | . . . . . . . .`;
    m.line('vibes', top, { late: 0.016, pan: 0.18 });
    m.line('guitar', top, { late: 0.026, pan: 0.32, gain: -7 });                               // doubles the tune, a breath behind
    m.line('brass', '.|. . . . . . F4 . | G4> - - - . . . . |.| Ab4+C5 - . . . . . . | Ab4+D5> - - - - . . . |.|.', { gain: -5, pan: -0.15, late: 0.02 });
    m.chords(`${A} Ebmaj9 | C7#9`, { inst: 'felt', rhythm: comp, gain: -2.5, pan: -0.25, late: 0.006 });
    m.walk(`${A} Ebmaj9 | C7b9`, { lively: 0.5, into: 'Fm9' });
    m.drums({ ride: 'X.xxx.xx|x.xxx.xx|x.xxX.x.|x.xxx.xx', hat: '..x...x.', kick: 'g...g...|g..og..o', snare: '......g.|...o..g.|.g....o.|..g..o.g' });
  });

  m.section('tag', { bars: 4, force: [1, 0.75] }, () => { // the last line three times over, each time smaller, like walking up the stairs
    const turn = 'Fm9 Bb13 | Gm7 C7b9 | Fm9 | Bb13sus4';
    m.line('vibes', 'Ab4 - . C5 Eb5 - D5 C5 | Bb4 - . D5 /Db5 - C5 Bb4 | Ab4 - . C5 Eb5!8 - - - | - - - - D5 - C5 -', { late: 0.02, pan: 0.18 });
    m.chords(turn, { inst: 'felt', rhythm: 'x--.x--.|.x-..x-.|x-----..|x------.', gain: -2.5, pan: -0.25 });
    m.walk(turn, { into: 'Eb' });
    m.drums({ ride: 'x.xxx.xx|x.xxx.xx|x.x.x.x.|x...x...', hat: '..x...x.|..x...x.|..o...o.|........', kick: 'g.......' });
  });

  m.section('end', { bars: 2, force: 0.7 }, () => {
    m.line('vibes', '. . Bb4 . /G4 - - - | - - - - - - - -', { late: 0.02, pan: 0.18 });
    m.chords('Ebmaj9#11 | -', { inst: 'felt', root: true, strum: 0.045, gain: -1, pan: -0.2 });
    m.bass('Eb2 - - - - - - - | - - - - - - - -', { inst: 'upright' });
    m.line('brass', '. . . . D4+G4> - - - | - - - - . . . .', { gain: -8 });
    m.drums({ crash: 'o.......|........', kick: 'o.......|........', sweep: '........|x.......' }, { gain: -4 });
  });
});
