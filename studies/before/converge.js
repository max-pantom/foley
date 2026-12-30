tempo(60)
bars(2)
room(0.2)
const targets = ['D2', 'A2', 'D3', 'A3', 'D4', 'A4', 'D5']
const starts = ['F2', 'C3', 'G#3', 'E3', 'B3', 'F4', 'C#4']
targets.forEach((goal, i) => {
  const path = starts[i] + ' - - - - - ' + goal + ' - - - - - - - - -'
  track('strand' + i, synth({ wave: 'triangle', env: [0.1, 0.1, 1, 0.18] }, path)
    .slow(2).length(1).glide(2).vibrato(0.3, 0.7 + i / 9).gain(curve(-22, 0, 1.3)).pan((i - 3) / 4))
})
