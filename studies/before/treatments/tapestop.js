const treat = (part) => stack(
  part.bars(0, 1).room(0).gain('0 | -60'),
  part.struct('x x x x x@2 x@2 x@3 x@5 ~@16').bars(1, 2)
    .transpose('0 -1 -2 -4 -6@2 -9@2 -14@3 -24@5 0@16')
    .length(1).release(0.015).room(0)
    .lowpass('16000 12000 9000 6500 4200@2 2500@2 1200@3 450@5 100@16')
    .gain('0@8 -1 -2 -3 -4 -6 -9 -14 -24 -60@16')
)
