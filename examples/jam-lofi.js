import { jam, perlin, sine } from 'foley';

export default jam({ name: 'Folded receipt', bpm: 81, key: 'Bb major', swing: 0.59, swingOn: 16, bars: 8, seed: 51, level: -19 }, (j) => {
  const changes = '<Bbmaj9 Gm9 Cm9 F13>';
  j.play('parlor', changes).hits('x ~ ~ x ~ ~ x ~').lowpass(perlin.range(1250, 2800).slow(3))
    .force(perlin.range(0.46, 0.72)).pan(-0.16).room(0.26).gain(-3);
  j.play('crackle', 'o').gain(-15).highpass(250).lowpass(4800);
  j.play('realkick', 'x ~ ~ x ~ ~ o ~').gain(-5).duck('ebass', 0.28);
  j.play('realsnare', '~ ~ x ~ ~ g x ~').lowpass(3100).gain(-6).pan(0.12);
  j.play('realhat', 'x*8').force(perlin.range(0.26, 0.62)).gain(-4).pan(0.27);
  j.play('ebass', '<[1 ~ 5 ~ 8 ~ 5 ~] [6 ~ 3 ~ 6 ~ 8 ~] [2 ~ 6 ~ 9 ~ 6 ~] [5 ~ 2 ~ 5 ~ 7 ~]>')
    .octave(2).gain(-6).length(0.72);
  j.section('Marginalia', { from: 4, bars: 4 }, (j) => {
    j.play('tapechoir', '<[7 ~ 5 ~] [3 ~ 1 ~] [4 ~ 2 ~] [6 ~ 5 ~]>').gain(-11)
      .pan(sine.range(-0.32, 0.32).slow(4)).echo(2, 3 / 16, 0.27).room(0.4);
  });
});
