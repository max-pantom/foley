import { jam, perlin, sine } from 'foley';

export default jam({ name: 'Courtyard after rain', bpm: 112, key: 'F dorian', swing: 0.58, swingOn: 16, bars: 12, seed: 42, level: -18 }, (j) => {
  const changes = '<Fm9 Fm9 Bb13 Ebmaj9>';
  j.play('fmpiano', changes).hits('~ ~ x ~ ~ x ~ ~').gain(-5).pan(-0.2).room(0.25);
  j.play('realkick', 'x ~ ~ ~ x ~ ~ x').gain(-2).duck(['fmpiano', 'warmpad', 'logbass'], 0.35);
  j.play('realshaker', 'x*16').force(perlin.range(0.29, 0.75)).pan(0.28)
    .sometimes(0.18, (p) => p.off(1 / 32, (q) => q.force(0.22)));
  j.play('rimclick', '~ ~ x ~ ~ ~ x ~').pan(-0.28).gain(-3);
  j.section('Pavers', { bars: 4 }, (j) => {
    j.play('warmpad', changes).gain(-13).lowpass(sine.range(650, 1750).slow(4)).room(0.5);
  });
  j.section('Puddles', { bars: 8 }, (j) => {
    j.play('logbass', '<[~ 1 ~ 5 ~ 1 8 ~] [~ 1 ~ ~ 5 ~ 1 ~] [~ 4 ~ 8 ~ 4 11 ~] [~ 7 ~ 4 ~ 7 9 ~]>')
      .octave(2).length(0.75).gain(-5);
    j.play('bobobo', 'x(5,16,3)').force(perlin.range(0.35, 0.67)).pan(-0.18).gain(-4);
  });
});
