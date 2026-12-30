const sound = (phrase) => {
  const reel = () => synth({ wave: 'triangle', env: [0.004, 0.1, 1, 0.02] }, phrase)
    .length(1).room(0)
  return stack(
    reel().bars(0, 1).gain('0 | -60'),
    reel().struct('x x x x ~ ~ ~ ~').bars(1, 2).transpose('0 -2 -6 -14 0 0 0 0')
      .glide(0.2).gain('0 -2 -5 -12 -60 -60 -60 -60'))
}
