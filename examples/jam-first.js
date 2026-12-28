// "lantern tide": 16 bars in D dorian, written for jam(). Nothing here is quoted from another tune.
import { jam, sine, perlin, curve } from 'foley';

export default jam({ name: 'lantern tide', bpm: 96, key: 'D dorian', swing: 0.56, swingOn: 16, bars: 16, seed: 11 }, (j) => {
  const chords = '<Dm9 G13 Cmaj9 Am7 Dm9 G13 Bbmaj7 A7sus4>';

  j.section('tide in', { bars: 4 }, (j) => {
    j.play('pad', chords).lowpass(curve(350, 3200, 4)).attack(0.4).room(0.5).gain(-2);
    j.play('keys', chords).arp('updown').lowpass(sine.range(900, 2800).slow(4)).pan(sine.slow(2)).echo(2, 3 / 16, 0.4).gain(-6);
    j.play('shaker', 'x*8').force(perlin.range(0.3, 0.7)).bars(2, 4);
  });

  j.section('lanterns', { bars: 12 }, (j) => {
    j.play('keys', chords).hits('x ~ ~ x ~ ~ x ~').lowpass(sine.range(1200, 4200).slow(8)).room(0.3);
    j.play('upright', '<[1 ~ 5 ~] [4 ~ 1 b7] [b7 ~ 5 ~] [5 ~ 3 2]>').octave(2);
    j.play('kick', 'x(3,8)').duck(['pad', 'keys-2'], 0.4);
    j.play('rim', '~ x ~ x');
    j.play('hat', 'x*8').force(perlin.range(0.35, 0.7)).sometimes(0.15, (p) => p.ply(2)).pan(0.25);
    j.play('vibes', '<[1 ~ 3 5] [~ 6 5 ~] [2 - 3 1] [~] [5 ~ 7 8] [~ 9 8 ~] [7 - 5 3] [1 - - ~]>')
      .every(4, (p) => p.off(1 / 8, (q) => q.add(2).force(0.4)))
      .echo(2, 3 / 16, 0.35).pan(sine.range(-0.4, 0.4).slow(4)).bars(2, 12);
    j.play('pad', chords).lowpass(1800).room(0.6).gain(-7);
  });
});
