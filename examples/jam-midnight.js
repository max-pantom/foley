// "Midnight relay" — clean-syntax showcase of labeled tracks, stack(), .split(), .chunk(), crazy synths, CC0 samples & visual functions. 100% original.
tempo(112)
key('D dorian')
bars(8)
seed(27)
level(-17)

let chords = harmony('<Dm9 G13 Cmaj9 A7sus4>')

section('After hours', { bars: 4 }, () => {
  piano: chords
    .voice('parlor')
    .label('parlor')
    .rhythm('x ~ ~ x ~ ~ o ~').length(1.1)
    .cutoff(curve(1100, 2800, 4))
    .room(0.34).pan(-0.16).gain(-4)
    .color('#ff5a1f')
    .show('punchcard')

  mirror: note('<[D4 F4 A4 C5] [G4 B4 D5 F5] [C4 E4 G4 B4] [A3 D4 E4 G4]>')
    .voice('pluckbell')
    .label('mirror')
    .split(rev)
    .room(0.4).gain(-6)
    .color('#00d4ff')
    .show('punchcard')

  cloud: chords
    .voice('grainpad')
    .label('grainpad')
    .attack(0.35).room(0.58).gain(-9)
    .color('#a78bfa')
    .show('spiral')

  bass: chords.root(2)
    .voice('doublebass')
    .label('upright')
    .rhythm('x ~ ~ o ~ x ~ ~')
    .gain(-4)
    .color('#34d399')

  drums: stack(
    beat('realkick', 'x(3,8)').duck(['piano', 'cloud'], 0.34).gain(-4),
    beat('realsnare:2', '~ ~ x ~ ~ ~ x ~').room(0.28).gain(-6),
    beat('realshaker', 'x*8').force(perlin.range(0.3, 0.68)).pan(0.26).gain(-5)
  ).color('#fbbf24')
})

section('Neon bridge', { bars: 4 }, () => {
  piano: chords
    .voice('parlor')
    .label('parlor')
    .rhythm('x ~ o x ~ ~ x ~').length(1.05)
    .cutoff(sine.range(1300, 3200).slow(4))
    .room(0.32).pan(-0.14).gain(-4)
    .color('#ff5a1f')
    .show('punchcard')

  arp: note('D4 F4 A4 C5 E5 D5 A4 G4')
    .voice('vibraphone')
    .label('chunk-vibes')
    .chunk(4, fast(2))
    .room(0.32).pan(0.22).gain(-5)
    .color('#00d4ff')
    .show('roll')

  bass: note('<[D2 ~ D2 F2] [G1 ~ G1 B1] [C2 ~ C2 E2] [A1 ~ E2 G2]>')
    .voice('neurobass')
    .label('neurobass')
    .cutoff(sine.range(420, 1650).slow(4))
    .gain(-4)
    .color('#34d399')
    .show('scope')

  lead: note('<[~ A4 C5 D5] [~ B4 A4 G4] [~ E4 G4 B4] [~ A4 G4 E4]>')
    .synth({
      wave: 'saw',
      unison: 5,
      detune: 18,
      sub: 0.35,
      fm: 2.0,
      ratio: 2,
      fold: 0.3,
      filter: 'lp',
      cutoff: 1600,
      res: 3.5,
    })
    .label('modular-lead')
    .echo(2, 3 / 16, 0.28).pan(-0.22).room(0.36).gain(-6)
    .color('#f472b6')
    .show('spectrum')

  drums: stack(
    beat('realkick', 'x ~ ~ x ~ ~ x ~').duck(['piano-2', 'bass-2'], 0.36).gain(-4),
    beat('realsnare:2', '~ ~ x ~ ~ ~ x ~').room(0.3).gain(-6),
    beat('realhat', 'x*8').force(perlin.range(0.3, 0.7)).pan(0.24).gain(-5),
    beat('metalperc', '~ ~ ~ o ~ x ~ ~').pan(-0.32).gain(-7)
  ).color('#fbbf24')
})

all(p => p.swing(0.55, 16))
