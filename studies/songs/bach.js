// J. S. Bach, Prelude in C major, BWV 846 (public domain), bars 1 to 19 and a closing chord, on a synth built here.
// Written from memory. Bars 1 to 11 I am sure of; bars 12 to 19 less so; bar 20 is my own closing chord.
// Each half bar is: the bass (held), the tenor a 16th later (held), then three upper notes played twice.
tempo(72)
key('C major')
bars(20)
seed(8)
level(-18)
end(true)
space('stage')
human(0.25)
ritard(3)

// A plucked, glassy keyboard from scratch: a saw and a narrow pulse an octave apart into a resonant low filter.
patch('quill', {
  osc: [
    { wave: 'saw', unison: 2, detune: 5, spread: 0.5 },
    { wave: 'pulse', width: 0.22, tune: 12, level: 0.3 },
    { wave: 'sine', level: 0.5 },
  ],
  filter: { type: 'ladder', cutoff: 900, res: 0.28, drive: 0.1, key: 0.55, vel: 0.3 },
  env: { amp: [0.003, 1.8, 0.18, 0.35], pluck: [0.001, 0.28, 0, 0.1] },
  lfo: { breathe: { wave: 'sine', rate: 0.23 } },
  mod: [{ from: 'pluck', to: 'filter.cutoff', amount: 1.6 }, { from: 'breathe', to: 'osc.1.width', amount: 0.08 }],
})

// The filter opens up to the climb around bar 9, closes for the middle, opens to the dominant pedal and shuts at the end.
let brightness = points([[0, 500], [8, 2600, 'exp'], [12, 1000, 'exp'], [17, 3600, 'exp'], [20, 450, 'exp']])

// Three voices, written as bar 1 to bar 19 in order (four bars a line).
prelude: stack(
  // bass: struck at the start of each half bar and held
  note(`<
    [C4 C4] [C4 C4] [B3 B3] [C4 C4]
    [C4 C4] [C4 C4] [B3 B3] [B3 B3]
    [A3 A3] [D3 D3] [G3 G3] [G3 G3]
    [F3 F3] [F3 F3] [E3 E3] [E3 E3]
    [D3 D3] [G2 G2] [C3 C3]
    ~
  >`),
  // tenor: a 16th later, held to the end of the half bar
  note(`<
    [[~ E4@7] [~ E4@7]] [[~ D4@7] [~ D4@7]] [[~ D4@7] [~ D4@7]] [[~ E4@7] [~ E4@7]]
    [[~ E4@7] [~ E4@7]] [[~ D4@7] [~ D4@7]] [[~ D4@7] [~ D4@7]] [[~ C4@7] [~ C4@7]]
    [[~ C4@7] [~ C4@7]] [[~ A3@7] [~ A3@7]] [[~ B3@7] [~ B3@7]] [[~ Bb3@7] [~ Bb3@7]]
    [[~ A3@7] [~ A3@7]] [[~ Ab3@7] [~ Ab3@7]] [[~ G3@7] [~ G3@7]] [[~ F3@7] [~ F3@7]]
    [[~ F3@7] [~ F3@7]] [[~ D3@7] [~ D3@7]] [[~ E3@7] [~ E3@7]]
    ~
  >`),
  // upper: the three notes, placed on slots 3 to 8 of each half bar by the arpeggio pattern
  note(`<
    [G4,C5,E5] [A4,D5,F5] [G4,D5,F5] [G4,C5,E5]
    [A4,E5,A5] [F#4,A4,D5] [G4,D5,G5] [E4,G4,C5]
    [E4,G4,C5] [D4,F#4,C5] [D4,G4,B4] [E4,G4,C#5]
    [D4,A4,D5] [D4,F4,B4] [C4,G4,C5] [A3,C4,F4]
    [A3,C4,F4] [G3,B3,F4] [G3,C4,E4]
    ~
  >`).arp('[~ ~ 0 1 2 0 1 2]*2'),
  // bar 20: my closing chord
  note('<~!19 [C3,G3,C4,E4,G4,C5]>')
)
  .voice('quill')
  .set('filter.cutoff', brightness)
  .force(perlin.range(0.55, 0.7))
  .room(0.3)
