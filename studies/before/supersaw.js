tempo(138)
bars(3)
room(0)
for (const side of [-1, 1]) {
  const bank = { wave: 'saw', unison: 7, detune: 50 + side * 9, cutoff: 15500 }
  track('bank' + side, synth(bank, 'A4 | A4,C5,E5 | ~').length('1 | 2 | 2').highpass(510).pan(side))
}
