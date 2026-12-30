const sound = (phrase) => {
  patch('studysupersaw', { from: 'supersaw' })
  return note(phrase).voice('studysupersaw').room(0)
    .set('osc.0.detune', 21)
};
