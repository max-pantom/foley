// "Salt house": original slow piece, 66 BPM, D minor, 24 bars. A clean room that falls apart.
// Bars 0-7 clean; 8-15 the tape starts to drift; 16-21 distortion and a held shard; 22-23 the machine stops.
tempo(66)
key('D minor')
bars(24)
seed(41)
level(-16)
end(true)
space('cathedral')
human(0.3)

patch('deep', {
  osc: [{ wave: 'saw', unison: 3, detune: 9, spread: 0.7 }, { wave: 'sine', tune: -12, level: 0.9, phase: 0, direct: true }],
  noise: { color: 'brown', level: 0.15, spread: 1 },
  filter: { type: 'ladder', cutoff: 240, res: 0.35, drive: 0.2, key: 0.3 },
  env: { amp: [2, 1, 0.9, 2.5] },
  lfo: { swell: { wave: 'sine', rate: 0.25, sync: true, phase: 0.75 } },
  mod: [{ from: 'swell', to: 'filter.cutoff', amount: 0.9 }],
  level: -23,
})
patch('veil', {
  osc: [{ wave: [1, 0, 0.45, 0, 0.2, 0, 0.1], to: [1, 0.6, 0.2, 0.5, 0.1, 0.35, 0, 0.2], unison: 3, detune: 11, spread: 1 }],
  env: { amp: [1.1, 1, 0.8, 1.8] },
  macros: { thin: 0 },
  mod: [{ from: 'thin', to: 'osc.0.morph', amount: 1 }],
  filter: { type: 'low', cutoff: 3200, res: 0.1 },
  level: -24,
})
patch('chime', {
  osc: [{ wave: 'sine', fm: { from: 1, amount: 1.4 } }, { wave: 'sine', ratio: 3.51, level: 0 }],
  env: { amp: [0.004, 1.6, 0, 0.9], glint: [0.001, 0.5, 0, 0.2] },
  mod: [{ from: 'glint', to: 'osc.0.fm', amount: 1.2 }],
  level: -22,
})

bus('halo', shimmer({ secs: 6, pitch: 12, amount: points([[0, 0.35], [16, 0.8]]), mix: 1 }), eq({ lowCut: 300 }))
bus('pit', reverb({ space: 'cathedral', secs: 6, low: 120, high: 5000, mix: 1 }))
bus('low', comp({ threshold: -22, ratio: 3 }), eq({ low: 2 }))

// The ruin: everything, tails of the buses included, goes through these. Bars are counted from the top of the song.
mainfx(
  dist({ type: 'fuzz', amount: points([[0, 0.15], [12, 0.25], [20, 0.75]]), mix: points([[0, 0], [11, 0], [16, 0.25], [21, 0.8]]) }),
  tape({ wow: points([[0, 0], [8, 0], [16, 0.5], [22, 1]]), flutter: points([[0, 0], [10, 0], [22, 0.8]]), hiss: points([[0, 0], [8, 0.1], [22, 1]]), age: points([[0, 0], [8, 0.1], [22, 0.85]]) }),
  eq({ highCut: points([[0, 18000], [16, 14000, 'exp'], [22, 3000, 'exp']]) }),
  freeze({ at: 21, size: 0.22, hold: 1 }),
  stop({ at: 22, over: 1.5 }),
)

floor: wave('deep', '<D2 - Bb1 - G1 - A1 - D2 - Bb1 -> ')
  .to('low').gain(-4).send('pit', 0.2)

veil: wave('veil', '<[D3,A3,F4] - [Bb2,F3,D4] - [G2,D3,Bb3] - [A2,E3,C#4] - [D3,A3,F4] - [Bb2,F3,D4] ->')
  .set('thin', points([[0, 0], [8, 0.1], [24, 1]]))
  .set('filter.cutoff', points([[0, 1400], [12, 4200, 'exp'], [20, 6000], [24, 900, 'exp']]))
  .send('halo', points([[0, 0.15], [16, 0.55]])).send('pit', 0.3).gain(-5)

chimes: wave('chime', `<
  [~ A4 ~ F5] ~ [~ ~ D5 ~] [E5 ~ ~ ~]  [~ Bb4 ~ D5] ~ [~ C#5 ~ E5] ~
  [~ A4 ~ F5] [~ ~ E5 ~] [~ D5 ~ ~] [A5 ~ ~ ~]  [~ Bb4 ~ D5] [F5 ~ ~ ~] [~ C#5 ~ ~] [E5 ~ A4 ~]
  [D5*2 ~ ~] ~ [~ F5 ~ ~] ~ [D4 ~ ~ ~] ~ ~ ~
>`)
  .send('halo', 0.4).send('pit', 0.35).pan(sine.range(-0.5, 0.5).slow(5)).gain(-6)

toll: beat('slitdrum', '<x ~ ~ ~ [~ ~ x ~] ~ ~ ~>').bars(8, 22)
  .send('pit', 0.7).gain(-9)
