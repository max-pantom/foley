// Satie, Gymnopedie No. 1 (1888, public domain), bars 1 to 21, arranged here for two hands on the recorded grand.
// Written from memory of the score; no score or recording was consulted. Bars 1 to 16 I believe are right;
// bars 17 to 21 are NOT certain (marked below).
// 3/4 time, quarter = 72.
tempo(72)
meter(3)
key('D major')
bars(21)
seed(3)
level(-20)
end(true)
space('hall')
human(0.35)
rubato(0.35)
ritard(2)

// Left hand: a low note on beat 1, a chord on beat 2, both under one pedal per bar.
low: note(`
  G2 - - | D2 - - | G2 - - | D2 - - | G2 - - | D2 - - | G2 - - | D2 - - |
  G2 - - | D2 - - | G2 - - | D2 - - | G2 - - | D2 - - | G2 - - | D2 - - |
  F#2 - - | B1 - - | E2 - - | E2 - - | E2 - -
`) // bars 17-21 (last line): NOT certain
  .voice('grand').pedal().force(0.38).room(0.45).gain(-2)

chords: note(`
  ~ [B3,D4,F#4] - | ~ [A3,C#4,F#4] - | ~ [B3,D4,F#4] - | ~ [A3,C#4,F#4] - |
  ~ [B3,D4,F#4] - | ~ [A3,C#4,F#4] - | ~ [B3,D4,F#4] - | ~ [A3,C#4,F#4] - |
  ~ [B3,D4,F#4] - | ~ [A3,C#4,F#4] - | ~ [B3,D4,F#4] - | ~ [A3,C#4,F#4] - |
  ~ [B3,D4,F#4] - | ~ [A3,C#4,F#4] - | ~ [B3,D4,F#4] - | ~ [A3,C#4,F#4] - |
  ~ [A3,C#4,F#4] - | ~ [B3,D4,F#4] - | ~ [G3,B3,E4] - | ~ [G3,B3,D4] - | ~ [G3,B3,E4] -
`) // bars 17-21 (last line): NOT certain
  .voice('grand').pedal().force(0.28).room(0.45).gain(-5)

// Right hand. The F#4 of bars 9-12 and the E4 of bars 19-21 are tied across barlines with '-'.
melody: note(`
  ~ | ~ | ~ | ~ |
  ~ F#5 A5 | G5 F#5 C#5 | B4 C#5 D5 | A4 - - |
  F#4 - - | - - - | - - - | - - - |
  ~ F#5 A5 | G5 F#5 C#5 | B4 C#5 D5 | A4 - - |
  C#5 - - | F#5 - - | E4 - - | - - - | - - -
`) // bars 17-21 (last line): NOT certain
  .voice('grand')
  .force(points([[4, 0.46], [5, 0.56], [7, 0.5], [8, 0.4], [12, 0.46], [13, 0.56], [15, 0.46], [17, 0.62], [20, 0.36]]))
  .room(0.5).gain(0)
