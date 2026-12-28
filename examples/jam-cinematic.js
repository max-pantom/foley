import { jam, curve } from 'foley';

export default jam({ name: 'Above the quarry', bpm: 78, key: 'D minor', bars: 12, seed: 97, level: -20, end: true }, (j) => {
  j.section('Below the ridge', { bars: 4 }, (j) => {
    const changes = '<Dm9 Bbmaj9 Fmaj9 A7sus4>';
    j.play('stringsection', changes).attack(0.37).lowpass(curve(420, 3900, 4)).gain(-8).room(0.42);
    j.play('cello', '<1 6 3 5>').octave(3).attack(0.19).gain(-6).pan(-0.18);
    j.play('harp', changes).arp('updown').gain(-8).pan(0.28).room(0.42);
    j.play('shimmerpad', changes).lowpass(curve(420, 2400, 4)).gain(-15).room(0.52);
  });
  j.section('Open sky', { bars: 8 }, (j) => {
    j.key('D major');
    j.bpm(86, { over: 2 });
    const changes = '<Dmaj9 Gmaj9 Bm9 A6 Dmaj9 Gmaj9 A6 Dmaj9>';
    j.play('impact', 'x').bars(0, 1).gain(-11);
    j.play('grand', changes).hits('x ~ ~ x ~ ~ x ~').gain(-6).pan(-0.17).room(0.32);
    j.play('stringsection', changes).attack(0.21).gain(-8).pan(0.1).room(0.42);
    j.play('cello', '<1 4 6 5 1 4 5 1>').octave(3).gain(-8).pan(-0.15);
    j.play('trumpet', '<[~ 3 5 8] [6 - 5 4] [~ 3 7 6] [2 - 7 ~] [~ 3 5 9] [8 - 6 5] [~ 2 7 5] [8 - - ~]>')
      .gain(-7).pan(0.21).room(0.36);
  });
});
