const sound = (phrase) => {
  patch('studyreese', { from: 'reese' })
  return note(phrase).voice('studyreese').room(0)
    .set('lfo.slow.rate', 0.65)
};
