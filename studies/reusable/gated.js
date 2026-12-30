const sound = (rhythm) => beat('snare', rhythm).room(0).fx(gated({ hold: 0.33, release: 0.02, secs: 2.8, mix: 0.74 }));
