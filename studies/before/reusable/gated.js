const sound = (rhythm) => stack(
  beat('snare', rhythm).length(0.55).release(0.03).room(0),
  synth({ wave: 'noise', cutoff: 8000, env: [0.015, 0.2, 0.8, 0.025] }, 'D4')
    .rhythm(rhythm).length(0.55).highpass(400).chorus(0.6).gain(6).room(0))
