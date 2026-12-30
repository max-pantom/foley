const sound = (phrase) => {
  patch('studyacid', { from: 'acid' })
  return note(phrase).voice('studyacid').room(0)
    .set('open', points([[0, -0.6], [4, 3.2]]))
};
