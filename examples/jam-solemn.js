// "Quiet glass" — 30-second solemn dark-intimate ballad in D minor. 100% original.
tempo(66)
key('D minor')
bars(8)
seed(19)
level(-18)
end(true)

dust: beat('crackle', 'o')
  .highpass(320).cutoff(4200)
  .gain(-19)
  .hide()

section('Empty room', { bars: 4 }, () => {
  let chords = harmony('<Dm9 Bbmaj7 Gm9 A7sus4>')

  piano: chords
    .voice('parlor')
    .rhythm('x ~ ~ ~ ~ ~ o ~').length(1.3)
    .cutoff(curve(1250, 2600, 4)).force(perlin.range(0.45, 0.62))
    .pan(-0.14).room(0.52).gain(-3)
    .color('#ff5a1f')
    .show('punchcard')

  glass: note('<[~ ~ A4 F4] [E4 - ~ D4] [~ ~ G4 F4] [E4 - D4 ~]>')
    .voice('felt')
    .length(1.2).force(0.52).cutoff(3100)
    .pan(0.18).room(0.58).gain(-6)
    .color('#38bdf8')

  snap: beat('fingersnap', '~ ~ x ~')
    .bars(2, 4).cutoff(5600)
    .echo(2, 3 / 16, 0.28).pan(0.24).room(0.8).gain(-8)
    .color('#fbbf24')
})

section('Under the floor', { bars: 4 }, () => {
  let chords = harmony('<Dm9 Bbmaj7 Gm9 A7b9>')

  piano: chords
    .voice('parlor')
    .rhythm('x ~ ~ ~ o ~ ~ ~').length(1.3)
    .cutoff(sine.range(1400, 2600).slow(4)).force(perlin.range(0.48, 0.65))
    .pan(-0.14).room(0.54).gain(-3)
    .color('#ff5a1f')
    .show('punchcard')

  bass: note('<D2 Bb1 G1 A1>')
    .voice('subbass')
    .length(1.05).cutoff(240).glide(0.18).attack(0.06).gain(-4)
    .color('#34d399')
    .show('scope')

  drums: stack(
    beat('boomKick', 'x ~ ~ ~ | x ~ ~ o').cutoff(175).gain(-5).duck(['piano-2', 'cello', 'choir'], 0.36),
    beat('fingersnap', '~ ~ x ~').cutoff(5800).echo(2, 3 / 16, 0.28).pan(0.24).room(0.82).gain(-7)
  ).color('#fbbf24')

  cello: note('<[A3 - G3 F3] [F3 - ~ ~] [Bb3 - A3 G3] [E3 - - ~]>')
    .voice('cello')
    .length(1.15).attack(0.3).cutoff(2200)
    .pan(-0.26).room(0.6).gain(-5)
    .color('#f472b6')

  choir: chords
    .voice('tapechoir')
    .length(1.1).attack(0.45).cutoff(curve(900, 2400, 4))
    .split(p => p.late(0.02))
    .room(0.75).gain(-10)
    .color('#a78bfa')
    .show('spiral')

  glass: note('<[~ ~ D5 C5] [A4 - ~ ~] [~ ~ Bb4 A4] [E4 - ~ ~]>')
    .voice('felt')
    .length(1.2).force(0.48).cutoff(3000)
    .pan(0.2).room(0.64).gain(-7)
    .color('#38bdf8')
})
