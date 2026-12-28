import { jam, curve, perlin } from 'foley';

export default jam({ name: 'Freight elevator', bpm: 124, key: 'D minor', swing: 0.53, swingOn: 16, bars: 12, seed: 75, level: -18 }, (j) => {
  const changes = '<Dm9 Bbmaj9 Fmaj9 C6>';
  j.play('punchKick', 'x*4').gain(-2).duck(['tinepiano', 'supersaw', 'fmbass'], 0.58);
  j.play('punchHat', '~ x ~ x ~ x ~ x').force(perlin.range(0.42, 0.76)).pan(0.23);
  j.play('punchClap', '~ x ~ x').gain(-5).pan(-0.1).room(0.25);
  j.section('Ascent', { bars: 4 }, (j) => {
    j.play('tinepiano', changes).hits('~ x ~ ~ x ~ ~ x').lowpass(curve(380, 3900, 4)).gain(-5).pan(-0.22);
  });
  j.section('Doors open', { bars: 8 }, (j) => {
    j.play('tinepiano', changes).hits('~ x ~ ~ x ~ ~ x').gain(-5).pan(-0.22);
    j.play('fmbass', '<[~ 1 ~ 5 ~ 1 ~ 8] [~ 6 ~ 3 ~ 6 ~ 8] [~ 3 ~ 7 ~ 3 ~ 5] [~ 7 ~ 4 ~ 7 ~ 9]>')
      .octave(2).gain(-6).length(0.54);
    j.play('punchHatOpen', '~ ~ ~ o ~ ~ ~ x').gain(-6).pan(-0.27);
    j.play('supersaw', changes).arp('2 ~ 3 1 ~ 4 ~ 2').lowpass(2400).gain(-13).pan(0.21).room(0.33);
  });
});
