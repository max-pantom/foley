tempo(130)
bars(4)
room(0)
line: synth({ wave: 'saw', cutoff: 12000, env: [0.002, 0.09, 0.55, 0.018] },
  'E2 E2 B2 G2 E2 D3 B2 E2 G2 A2 E2 B1 D2 E2 G2 B2')
  .force('1 0.5 0.7 0.55').glide('0 0 0.08 0').length(0.93)
  .cutoff('160 220 130 300 | 350 600 280 800 | 950 1600 750 2100 | 3200 5600 2400 7200').q(9)
