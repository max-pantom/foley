const treat = (part) => {
  const formant = (ah, ee, q, level) =>
    part.bandpass(saw.slow(2).range(ah, ee)).q(q).gain(level).room(0)
  return stack(
    formant(760, 290, 6, 4),
    formant(1150, 2350, 9, 2),
    formant(2550, 3050, 10, -5),
    part.gain(-19).room(0)
  )
}
