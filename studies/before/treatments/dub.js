const treat = (part) => stack(
  part,
  ...[7600, 4900, 3100, 1950, 1250, 800].map((hz, i) =>
    part.bars(0).late((i + 1) * 3/16).lowpass(hz).q(0.7)
      .gain(-4 - 3 * i).room(0)
  )
)
