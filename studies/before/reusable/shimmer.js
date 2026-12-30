const sound = (phrase) => stack(
  note(phrase).voice('parlor').length(1),
  ...[12, 24].map(interval =>
    synth({ wave: 'triangle', unison: 5, env: [0.55, 0.1, 1, 10] }, phrase)
      .transpose(interval).length(1).chorus(0.7).gain(-10).room(1)))
