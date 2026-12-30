const sound = (phrase) => stack(
  synth({ wave: 'saw', formant: 'a', cutoff: 7000 }, phrase)
    .length(1).gain(saw.slow(2).range(0, -34)),
  synth({ wave: 'saw', formant: 'i', cutoff: 8000 }, phrase)
    .length(1).bandpass(2450).q(5).gain(saw.slow(2).range(-30, 12)))
