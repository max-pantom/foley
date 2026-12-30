const sound = (phrase) => stack(...[-1, 1].map(side =>
  synth({ wave: 'saw', unison: 7, detune: 50 + side * 9, cutoff: 15500 }, phrase)
    .length(1).highpass(510).pan(side)))
