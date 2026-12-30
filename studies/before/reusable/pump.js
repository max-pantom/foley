const sound = (phrase) => synth({ wave: 'saw', cutoff: 6000 }, phrase)
  .length(1).gain(saw.fast(4).range(-18, 0)).room(0)
