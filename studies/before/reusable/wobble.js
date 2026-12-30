const sound = (phrase) => stack(...[4, 12].map(turns =>
  synth({ wave: 'saw', cutoff: 9000 }, phrase).length(1)
    .cutoff(sine.fast(turns).range(90, 2400)).q(3)
    .gain(turns === 4 ? square.slow(2).range(0, -60) : square.slow(2).range(-60, 0))))
