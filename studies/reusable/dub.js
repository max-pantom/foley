const sound = (phrase) => note(phrase).voice('softpluck').room(0).fx(delay({ time: 3/16, feedback: 0.72, tone: 2400, low: 32, ping: 0.18, mix: 0.48 }));
