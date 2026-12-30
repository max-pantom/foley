const sound = (root) => {
  patch('studyconverge', { from: 'supersaw' })
  return stack(...[-12, 0, 7, 12, 19, 24].map((target, i) => {
    const start = [5, 1, 4, 2, 6, 3][i]
    return note(root).slow(2).voice('studyconverge').room(0)
      .set('amp', points([[0, 0.04], [1, 0.16], [1.5, 0.28]]))
      .set('tune', signal(b => {
        const drift = 3 * Math.sin(b * (8 + i) + i)
        const t = Math.min(1, Math.max(0, (b - 1) * 2))
        return start + drift + (target - start - drift) * t * t * (3 - 2 * t)
      }))
  }))
};
