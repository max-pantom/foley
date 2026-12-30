const sound = (first, second) => {
  patch('studysub808', { from: 'sub808' })
  return note(first + '_ ' + second).voice('studysub808').room(0)
};
