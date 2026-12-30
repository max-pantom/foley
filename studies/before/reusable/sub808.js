const sound = (first, second) =>
  synth({ wave: 'sine', env: [0.002, 0.7, 0.58, 0.04] }, first + ' ' + second)
    .length(1).glide('0 0.16').drive(10).gain('0 -4')
