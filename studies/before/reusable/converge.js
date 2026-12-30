const sound = (root) => stack(...[0, 7, 12, 19, 24, 31, 36].map((goal, i) =>
  synth({ wave: 'triangle', env: [0.05, 0.1, 1, 0.12] }, root + ' ' + root)
    .slow(2).length(1).transpose([3, 10, 18, 14, 21, 27, 35][i] + ' | ' + goal)
    .glide(1.5).vibrato(0.3, 0.7 + i / 9).gain(curve(-22, 0, 1.5)).pan((i - 3) / 4)))
