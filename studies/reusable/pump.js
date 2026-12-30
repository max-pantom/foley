const sound = (phrase) => note(phrase).voice('supersaw').room(0).fx(pump({ every: 1/4, depth: 0.98, release: 0.32, shape: 1.25 }));
