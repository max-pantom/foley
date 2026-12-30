const treat = (part) => {
  const reflection = (ms, secs, pan) =>
    part.behind(ms).decay(0.085).sustain(0).pan(pan)
      .space({ type: 'plate', secs, wet: 0.9 }).room(2).gain(-17)
  return stack(
    part.room(0),
    reflection(0, 0.32, 0),
    reflection(75, 0.27, -0.55),
    reflection(143, 0.22, 0.55),
    reflection(200, 0.18, 0)
  )
}
