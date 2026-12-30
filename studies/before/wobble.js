tempo(140)
bars(2)
room(0)
for (const turns of [4, 12]) {
  track('sweep' + turns, synth({ wave: 'saw', cutoff: 9000 }, turns === 4 ? 'F1 | ~' : '~ | F1')
    .length(1).cutoff(sine.fast(turns).range(90, 2400)).q(3))
}
