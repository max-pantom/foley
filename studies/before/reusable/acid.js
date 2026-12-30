const sound = (phrase) =>
  synth({ wave: 'saw', cutoff: 12000, env: [0.002, 0.09, 0.55, 0.018] },
    phrase)
  .force('1 0.5 0.7 0.55').glide('0 0 0.08 0').length(0.93)
  .cutoff('160 220 130 300 | 350 600 280 800 | 950 1600 750 2100 | 3200 5600 2400 7200').q(9)
