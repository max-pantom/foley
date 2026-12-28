import { jam, perlin } from 'foley';

export default jam({ name: 'Market shade', bpm: 107, key: 'A minor', swing: 0.54, swingOn: 16, bars: 12, seed: 64, level: -18 }, (j) => {
  const changes = '<Am9 Fmaj9 Cmaj9 G6>';
  j.play('realkick', 'x ~ ~ ~ ~ x ~ ~').gain(-3).duck('subbass', 0.42);
  j.play('rimclick', '~ ~ ~ x ~ ~ x ~').gain(-4).pan(-0.21);
  j.play('realshaker', 'x(11,16,1)').force(perlin.range(0.35, 0.75)).pan(0.34);
  j.play('realconga', 'x(5,16,2)').force(perlin.range(0.39, 0.72)).pan(-0.27).gain(-5);
  j.play('cleanguitar', changes).arp('0 ~ 2 ~ ~ 1 ~ 3').gain(-5).pan(-0.26).room(0.22);
  j.play('subbass', '<[1 ~ ~ 5 ~ ~ 1 ~] [6 ~ ~ 3 ~ ~ 6 ~] [3 ~ ~ 7 ~ ~ 3 ~] [7 ~ ~ 4 ~ ~ 7 ~]>').octave(2).gain(-8);
  j.section('Corner stall', { from: 4, bars: 8 }, (j) => {
    j.play('marimba', '<[~ 5 ~ 3 7 ~ 9 ~] [~ 8 ~ 6 3 ~ 5 ~] [~ 7 ~ 5 9 ~ 7 ~] [~ 4 ~ 2 7 ~ 4 ~]>')
      .pan(0.27).gain(-5).echo(1, 3 / 16, 0.29);
    j.play('slitdrum', 'x(3,16,6)').gain(-6).pan(0.15).every(4, (p) => p.ply(2));
  });
});
