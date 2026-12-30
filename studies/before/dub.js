tempo(75)
bars(3)
room(0)
for (let k = 0; k <= 8; k++) {
  const slots = Array(48).fill('~')
  slots[k * 3] = '[D3,F3,A3,C4]'
  track('tap' + k, synth({ wave: 'saw', cutoff: 11000, env: [0.003, 0.1, 0.3, 0.08] },
    slots.join(' ')).slow(3).length(0.8).cutoff(9000 * 0.53 ** k).gain(-4 * k))
}
