const treat = (part) => {
  const bloom = (delay, octaves, level, seconds) =>
    part.bars(0).late(delay).transpose(12 * octaves).attack(0.035)
      .chorus(0.45).gain(level).room(1.6)
      .space({ type: 'cathedral', secs: seconds, wet: 0.65 })
  return stack(
    part.room(0.26).space('hall'),
    bloom(1/8, 1, -17, 5),
    bloom(3/8, 2, -20, 7),
    bloom(3/4, 3, -24, 9)
  )
}
