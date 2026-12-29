// "Quiet glass" — 30-second solemn ballad in D minor. 100% original.
// A soft piano and a glass-like tune in an empty hall; after four bars the floor, the cello and the strings come up under them.
tempo(66)
key('D minor')
bars(8)
seed(5)
level(-18)
end(true)

space('hall')
master('film')
human(0.5)
rubato(0.35) // each four-bar phrase breathes
ritard(2)    // and the last two bars slow down
// The whole song: it swells to its peak at bar 6, then eases.
arc({ tension: triangle.range(0.34, 0.74).slow(12) })

dust: beat('crackle', 'o')
  .highpass(320).cutoff(9000)
  .gain(-21).width(1.6)
  .hide()

section('Empty room', { bars: 4 }, () => {
  let chords = harmony('<Dm9 Bbmaj7 Gm9 A7sus4>')

  piano: chords
    .voice('parlor')
    .rhythm('x ~ ~ ~ ~ ~ o ~').length(1.3)
    .roll(70).pedal()
    .cutoff(curve(4200, 9000, 4)).force(perlin.range(0.42, 0.58))
    .pan(-0.18).width(1.25).room(0.5).gain(0)
    .color('#ff5a1f')
    .show('punchcard')

  glass: note('<[~ ~ A4 F4] [E4 - ~ D4] [~ ~ G4 F4] [E4 - D4 ~]>')
    .voice('felt')
    .length(1.2).force(0.55).behind(14).legato(0.35)
    .pan(0.3).room(0.66).gain(-3)
    .color('#38bdf8')

  snap: beat('fingersnap', '~ ~ x ~')
    .bars(2, 4)
    .echo(2, 3 / 16, 0.3).pan(0.42).room(0.9).gain(-12)
    .color('#fbbf24')
})

// fade: whoever is new here grows in over a bar and a half instead of landing all at once.
section('Under the floor', { bars: 4, fade: 1.5 }, () => {
  let chords = harmony('<Dm9 Bbmaj7 Gm9 A7b9>')

  piano: chords
    .voice('parlor')
    .rhythm('x ~ ~ ~ o ~ ~ ~').length(1.3)
    .roll(55).pedal()
    .cutoff(sine.range(6000, 9500).slow(4)).force(perlin.range(0.48, 0.66))
    .pan(-0.18).width(1.25).room(0.55).gain(-1)
    .color('#ff5a1f')
    .show('punchcard')

  bass: note('<D2 Bb1 G1 A1>')
    .voice('subbass')
    .length(1.05).cutoff(600).glide(0.18).attack(0.12).gain(-12)
    .color('#34d399')
    .show('scope')

  drums: stack(
    beat('boomKick', 'x ~ ~ ~ | x ~ ~ o').cutoff(700).room(0.25).gain(-12).duck(['piano-2', 'cello', 'strings'], 0.22),
    beat('fingersnap', '~ ~ x ~').echo(2, 3 / 16, 0.3).pan(0.42).room(0.9).gain(-11)
  ).color('#fbbf24')

  cello: note('<[A3 - G3 F3] [F3 - ~ ~] [Bb3 - A3 G3] [E3 - - ~]>')
    .voice('cello')
    .length(1.1).attack(0.2).legato(0.7).swell(0.45)
    .pan(-0.38).room(0.72).gain(-5)
    .color('#f472b6')

  strings: chords
    .voice('stringsection')
    .length(1.05).attack(0.5).legato(0.6).swell(0.5).cutoff(curve(3500, 9000, 3))
    .width(1.5).room(0.75).gain(-8)
    .color('#a78bfa')
    .show('spiral')

  glass: note('<[~ ~ D5 C5] [A4 - ~ ~] [~ ~ Bb4 A4] [E4 - ~ ~]>')
    .voice('felt')
    .length(1.2).force(0.5).behind(14).legato(0.35)
    .pan(0.32).room(0.72).gain(-5)
    .color('#38bdf8')
})
