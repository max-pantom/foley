// "Above the quarry": 12 bars that climb from a hushed D minor to a D major peak, then let go.
// The shape comes from one tension curve across the whole song; the players only add swells on top of it.
import { jam, curve, Signal } from 'foley';

// [bar, tension]: quiet, building, the lift at bar 4, the peak around bar 9, then down to almost nothing.
const SHAPE = [[0, 0.1], [3, 0.4], [4, 0.6], [6, 0.65], [8.5, 1], [10, 0.85], [11, 0.4], [12, 0.15]];
const tension = new Signal((bar) => {
  const i = SHAPE.findIndex(([b]) => b > bar);
  if (i < 1) return SHAPE.at(i)[1];
  const [a, x] = SHAPE[i - 1], [b, y] = SHAPE[i];
  return x + ((y - x) * (bar - a)) / (b - a);
});

export default jam({ name: 'Above the quarry', bpm: 78, key: 'D minor', bars: 12, seed: 1, level: -18, end: true,
  space: 'hall', master: 'film', human: 0.45, rubato: 0.25, ritard: 2, arc: { tension } }, (j) => {
  j.section('Below the ridge', { bars: 4 }, (j) => {
    const changes = '<Dm9 Bbmaj9 Fmaj9 A7sus4>';
    j.play('stringsection', changes).attack(0.37).legato(0.7).swell(0.35).lowpass(curve(1800, 9000, 4)).gain(curve(-13, -8, 4)).width(1.3).room(0.6);
    j.play('cello', '<1 6 3 5>').octave(3).attack(0.19).legato(0.6).swell(0.4).gain(-9).pan(-0.3).room(0.55);
    j.play('harp', changes).arp('updown').bars(1).gain(-10).pan(0.4).room(0.6);
    j.play('shimmerpad', changes).attack(0.8).lowpass(curve(1200, 6000, 4)).gain(curve(-21, -15, 4)).width(1.5).room(0.65);
  });
  j.section('Open sky', { bars: 8, fade: 0.75 }, (j) => {
    j.key('D major');
    j.bpm(86, { over: 2 });
    const changes = '<Dmaj9 Gmaj9 Bm9 A6 Dmaj9 Gmaj9 A6 Dmaj9>';
    j.play('impact', 'x').bars(0, 1).gain(-14).room(0.6);
    j.play('grand', changes).hits('x ~ ~ x ~ ~ x ~').bars(0, 7).roll(25).pedal().gain(-6).pan(-0.2).width(1.2).room(0.42);
    j.play('grand', changes).bars(7).roll(120).pedal().gain(-4).pan(-0.2).width(1.2).room(0.55); // the last chord is rolled once and left
    j.play('stringsection', changes).attack(0.21).legato(0.7).swell(0.3).gain(-6).width(1.45).room(0.6);
    j.play('cello', '<1 4 6 5 1 4 5 1>').octave(3).legato(0.65).swell(0.35).gain(-9).pan(-0.3).room(0.5);
    j.play('trumpet', '<[~ 3 5 8] [6 - 5 4] [~ 3 7 6] [2 - 7 ~] [~ 3 5 9] [8 - 6 5] [~ 2 7 5] [8 - - ~]>')
      .legato(0.5).swell(0.3).behind(12).gain(-7).pan(0.3).room(0.55);
  });
});
