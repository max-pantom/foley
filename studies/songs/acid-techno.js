import { jam, perlin, sine } from 'foley';

export default jam({ name: 'Copper relay', bpm: 132, key: 'E minor', swing: 0.54, swingOn: 16, bars: 12, seed: 86, level: -19 }, (j) => {
  j.play('boomKick', 'x*4').gain(-3).duck(['acid', 'darkpad'], 0.44);
  j.play('boomHat', 'x(9,16,1)').pan(0.25).force(perlin.range(0.33, 0.72));
  j.play('boomSnare', 'x(2,8,2)').gain(-5).pan(-0.14);
  j.play('acid', '<[1 ~ 1 8 ~ 5 ~ 2 1 ~ 7 ~ 5 8 ~ ~] [1 ~ 5 ~ 8 ~ 1 2 ~ 7 5 ~ ~ 1 8 ~]>')
    .octave(2).length(0.72).lowpass(sine.range(300, 2200).slow(7)).q(2.8).gain(-7)
    .every(4, (p) => p.off(1 / 16, (q) => q.add(7).force(0.31)));
  j.section('Charge', { bars: 4 }, (j) => {
    j.play('darkpad', 'Em9').lowpass(1500).gain(-12).room(0.43);
    j.play('riser', 'x').bars(3, 4).gain(-9);
  });
  j.section('Contact', { bars: 8 }, (j) => {
    j.play('monolead', '<[~ 8 ~ 10 ~ 9 5 ~] [~ ~ 7 ~ 5 ~ 2 ~]>').length(0.58)
      .lowpass(sine.range(1300, 3400).slow(6)).echo(2, 3 / 16, 0.32).gain(-10).pan(-0.21);
  });
});
