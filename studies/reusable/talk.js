const sound = (phrase) => note(phrase).voice('supersaw').room(0).fx(vowel({ from: 'ah', to: 'ee', amount: signal(b => (b % 2) / 2) }));
