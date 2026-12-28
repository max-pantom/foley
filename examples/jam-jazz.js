import { jam, sine, perlin } from 'foley';

export default jam({ name: 'Window seat', bpm: 114, key: 'C major', swing: 0.62, bars: 12, seed: 31, level: -19 }, (j) => {
  const changes = '<Dm9 G13 Cmaj9 Am9>';
  j.play('grand', changes).hits('x ~ ~ x ~ ~ x ~').length(0.65).gain(-4).pan(-0.18).room(0.24);
  j.play('doublebass', '<[2 4 6 8] [5 7 9 7] [1 3 5 7] [6 8 10 7]>').octave(2).length(0.78).gain(-4);
  j.play('brushstir', 'o').gain(-6).pan(-0.24);
  j.play('brushhit', '~ o ~ x').force(perlin.range(0.36, 0.76)).pan(-0.12);
  j.play('realride', 'x ~ x x x ~ x x').force('<0.52 0.66>').pan(0.26);
  j.section('Settle in', { bars: 4 }, (j) => {
    j.play('vibraphone', '<[~ 6 4 3] [2 ~ 5 ~] [7 ~ 5 3] [~]>').room(0.32).pan(0.25);
  });
  j.section('Across the table', { bars: 8 }, (j) => {
    j.play('vibraphone', '<[~ 6 4 3] [~] [7 ~ 5 3] [~]>').room(0.28).pan(0.28);
    j.play('tenorsax', '<[~] [~ 2 4 6] [~] [5 ~ 3 1]>').length(0.83).gain(-4).pan(-0.26)
      .lowpass(sine.range(2100, 4300).slow(8)).room(0.28);
  });
});
