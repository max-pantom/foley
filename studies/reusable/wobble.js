const sound = (phrase) => {
  patch('studywobble', { from: 'wobble' })
  return note(phrase).voice('studywobble').room(0)
    .set('lfo.wub.rate', signal(b => Math.floor(b) % 2 ? 12 : 4))
};
