const sound = (phrase) => stack(
  wave('sine', phrase).length(1),
  synth({ wave: 'saw', unison: 2, detune: 47, cutoff: 2600 }, phrase)
    .length(1).highpass(190).cutoff(sine.range(155, 2200).slow(2)))
