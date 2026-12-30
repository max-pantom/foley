const treat = (part) => {
  const grain = part.struct('x').bars(1, 2).length(1).room(0).release(0.005)
  return stack(
    part.bars(0, 1).room(0).gain('0 | -60'),
    grain.stutter(32).gain(-3),
    grain.stutter(31).behind(18).gain(-8),
    part.bars(2)
  )
}
