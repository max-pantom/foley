const treat = (part) => part.room(0).fx(dist({
  type: 'fuzz', amount: points([[0, 0], [2, 1]]),
  mix: points([[0, 0], [1, 0.38], [2, 1]]), tone: 11000
}));
