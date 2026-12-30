const sound = (phrase) => stack(...Array.from({ length: 9 }, (_, k) =>
  synth({ wave: 'saw', cutoff: 11000, env: [0.003, 0.1, 0.3, 0.08] }, phrase)
    .bars(0).late(k * 3 / 16).length(0.8).cutoff(9000 * 0.53 ** k).gain(-4 * k).room(0)))
