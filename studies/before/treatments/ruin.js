const treat = (part) => {
  const fade = (weight, trim) => {
    const bar = start => Array.from({ length: 128 }, (_, i) => {
      const amplitude = weight((start + i) / 255)
      return Math.max(-60, trim + 20 * Math.log10(amplitude)).toFixed(3)
    }).join(' ')
    return [bar(0), bar(128), weight(1) ? trim : -60].join(' | ')
  }
  return stack(
    part.bars(0, 2).gain(fade(t => (1 - t) ** 2, 0)),
    part.bars(0, 2).drive(2).gain(fade(t => 2 * t * (1 - t), 2)),
    part.bars(0, 2).drive(20).gain(fade(t => t ** 2, 9)),
    part.bars(2).drive(20).gain(9)
  )
}
