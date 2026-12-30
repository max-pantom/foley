// Original patches, written only in the format of patch.js. Data and nothing else: extend any of them with { from: 'name', ... }.
const list = {};
const add = (name, group, about, spec) => { list[name] = { group, about, spec }; };

// ---------- bass ----------
add('sub808', 'bass', 'A long sine bass with a falling knock and warm distortion; slides between notes.', {
  osc: [{ wave: 'sine', phase: 0 }],
  env: { amp: [0.002, 2.5, 0.55, 0.08], knock: [0, 0.07, 0, 0] },
  mod: [{ from: 'knock', to: 'tune', amount: 14 }, { from: 'velocity', to: 'drive', amount: 0.1 }],
  drive: 0.33, glide: 0.12, mono: true, level: -16,
});
add('reese', 'bass', 'Two beating saws through a moving low filter over a steady mono sine.', {
  osc: [
    { wave: 'saw', cents: -14, pan: -0.45, level: 0.8 },
    { wave: 'saw', cents: 14, pan: 0.45, level: 0.8 },
    { wave: 'sine', level: 0.9, phase: 0, direct: true },
  ],
  filter: { type: 'ladder', cutoff: 900, res: 0.25, drive: 0.3, vel: 0.3 },
  filter2: { type: 'high', cutoff: 130, res: 0.2 },
  env: { amp: [0.008, 0.4, 0.9, 0.06] },
  lfo: { slow: { wave: 'sine', rate: 0.9 } },
  mod: [{ from: 'slow', to: 'filter.cutoff', amount: 1.4 }],
  mono: true, glide: 0.08, level: -18,
});
add('wobble', 'bass', 'A dubstep bass whose resonant filter turns in time; set speed in turns per bar.', {
  osc: [
    { wave: 'saw', unison: 3, detune: 14, spread: 0.5 },
    { wave: 'square', tune: -12, level: 0.5, phase: 0 },
    { wave: 'sine', level: 0.8, phase: 0, direct: true },
  ],
  filter: { type: 'ladder', cutoff: 420, res: 0.55, drive: 0.35 },
  lfo: { wub: { wave: 'sine', rate: 4, sync: true, phase: 0.75 } },
  macros: { depth: 2.6 },
  mod: [{ from: 'wub', via: 'depth', to: 'filter.cutoff', amount: 1 }],
  env: { amp: [0.004, 0.1, 1, 0.05] }, mono: true, level: -17,
});
add('acid', 'bass', 'A squelching one-voice line; play accents hard, and turn open and squelch over time.', {
  osc: [{ wave: 'saw', phase: 0 }],
  filter: { type: 'ladder', cutoff: 160, res: 0.74, drive: 0.08, key: 0.4 },
  env: { amp: [0.003, 0.4, 0.6, 0.02], snap: [0.001, 0.22, 0, 0.05] },
  macros: { open: 0, squelch: 1.8 },
  mod: [
    { from: 'snap', via: 'squelch', to: 'filter.cutoff', amount: 1 },
    { from: 'snap', via: 'velocity', to: 'filter.cutoff', amount: 1.2 },
    { from: 'open', to: 'filter.cutoff', amount: 1 },
  ],
  drive: 0.1, glide: 0.06, mono: true, level: -19,
});
add('fmgrowl', 'bass', 'A snarling FM bass with a vowel-like bite that falls as the note holds.', {
  osc: [
    { wave: 'sine', fm: { from: 1, amount: 4 } },
    { wave: 'sine', ratio: 1.5, level: 0 },
    { wave: 'sine', tune: -12, level: 0.5, phase: 0 },
  ],
  env: { amp: [0.004, 0.5, 0.7, 0.06], bite: [0.01, 0.35, 0.25, 0.05] },
  mod: [{ from: 'bite', to: 'osc.0.fm', amount: 3 }, { from: 'velocity', to: 'osc.0.fm', amount: 1.5 }],
  drive: 0.2, level: -17,
});
add('rubberbass', 'bass', 'A short, round square bass that pops and closes, for funk and house.', {
  osc: [{ wave: 'pulse', width: 0.35, phase: 0 }, { wave: 'triangle', tune: -12, level: 0.9, phase: 0 }],
  filter: { type: 'ladder', cutoff: 180, res: 0.35, drive: 0.15, key: 0.3 },
  env: { amp: [0.002, 0.45, 0.25, 0.04], pop: [0, 0.12, 0, 0.04] },
  mod: [{ from: 'pop', to: 'filter.cutoff', amount: 3.5 }, { from: 'pop', to: 'osc.0.width', amount: 0.15 }],
  level: -17,
});

// ---------- lead ----------
add('supersaw', 'lead', 'Seven detuned saws spread wide with an octave sparkle, for huge trance chords.', {
  osc: [
    { wave: 'saw', unison: 7, detune: 24, spread: 1 },
    { wave: 'saw', tune: 12, unison: 5, detune: 18, spread: 0.9, level: 1 },
    { wave: 'saw', tune: 24, unison: 3, detune: 14, spread: 0.8, level: 0.45 },
  ],
  filter: { type: 'low', cutoff: 14000, res: 0.1, key: 0.3, vel: 0.35 },
  filter2: { type: 'high', cutoff: 220 },
  env: { amp: [0.01, 0.6, 0.85, 0.25] }, level: -20,
});
add('talk', 'choir', 'A talk-box voice whose mouth moves from one vowel to another; turn mouth from 0 to 1.', {
  osc: [{ wave: 'pulse', width: 0.1, phase: 0 }, { wave: 'saw', level: 0.4, phase: 0 }, { wave: 'square', tune: -12, level: 0.25, phase: 0 }],
  filter: { type: 'formant', vowel: 'ah', to: 'ee', res: 0.7 },
  env: { amp: [0.008, 0.3, 0.7, 0.07], glance: [0.01, 0.3, 0, 0.1] },
  macros: { mouth: 0 },
  mod: [{ from: 'mouth', to: 'filter.morph', amount: 1 }, { from: 'glance', to: 'filter.cutoff', amount: 0.15 }],
  drive: 0.4, mono: true, glide: 0.06, level: -20,
});
add('synclead', 'lead', 'A hard-synced lead that tears from a high overtone down to the note.', {
  osc: [{ wave: 'sine', level: 0, phase: 0 }, { wave: 'saw', sync: 0, tune: 7, phase: 0 }, { wave: 'square', tune: -12, level: 0.25, phase: 0 }],
  filter: { type: 'low', cutoff: 6500, res: 0.2, vel: 0.3 },
  env: { amp: [0.006, 0.3, 0.8, 0.08], tear: [0.002, 0.45, 0.2, 0.1] },
  mod: [{ from: 'tear', to: 'osc.1.tune', amount: 19 }],
  glide: 0.07, mono: true, level: -19,
});
add('pwmlead', 'lead', 'A hollow pulse lead with a slowly breathing width and a late vibrato.', {
  osc: [{ wave: 'pulse', width: 0.4, phase: 0 }, { wave: 'pulse', width: 0.6, cents: 5, level: 0.5, phase: 0 }],
  filter: { type: 'low', cutoff: 3600, res: 0.25, key: 0.5, vel: 0.4 },
  env: { amp: [0.008, 0.25, 0.8, 0.06] },
  lfo: { breath: { wave: 'triangle', rate: 0.7 }, vib: { rate: 5.4, delay: 0.3, fade: 0.4 } },
  mod: [{ from: 'breath', to: 'osc.0.width', amount: 0.14 }, { from: 'vib', to: 'tune', amount: 0.22 }],
  mono: true, glide: 0.05, level: -20,
});
add('screamlead', 'lead', 'A feedback FM lead that bites harder the more force it is played with.', {
  osc: [{ wave: 'sine', fm: { from: 0, amount: 0.8 }, phase: 0 }, { wave: 'sine', tune: 12, fm: { from: 1, amount: 0.5 }, level: 0.4, phase: 0 }],
  filter: { type: 'band', cutoff: 1800, res: 0.15, key: 0.8 },
  filter2: { type: 'low', cutoff: 7000 },
  env: { amp: [0.01, 0.2, 0.85, 0.07] },
  lfo: { vib: { rate: 6, delay: 0.25, fade: 0.3 } },
  mod: [{ from: 'velocity', to: 'osc.0.fm', amount: 0.9 }, { from: 'vib', to: 'tune', amount: 0.3 }],
  drive: 0.35, mono: true, glide: 0.09, level: -20,
});

// ---------- pad ----------
add('warmstrings', 'pad', 'A soft wide string pad that opens gently and fills the middle.', {
  osc: [{ wave: 'saw', unison: 5, detune: 12, spread: 0.9 }, { wave: 'triangle', tune: -12, level: 0.6 }],
  filter: { type: 'low', cutoff: 1500, res: 0.05, key: 0.5, vel: 0.3 },
  env: { amp: [0.5, 0.8, 0.85, 0.8], bloom: [1.2, 1, 0.8, 0.8] },
  mod: [{ from: 'bloom', to: 'filter.cutoff', amount: 0.9 }], level: -24,
});
add('glassmorph', 'pad', 'A drifting pad that morphs between a hollow and a glassy set of harmonics.', {
  osc: [
    { wave: [1, 0, 0.4, 0, 0.15], to: [0.6, 0.1, 0, 0.5, 0, 0, 0.45, 0, 0, 0.3], unison: 3, detune: 9, spread: 1 },
    { wave: 'sine', ratio: 2, level: 0.2, cents: 4, pan: 0.4 },
  ],
  env: { amp: [0.8, 1, 0.8, 1.2] },
  lfo: { drift: { wave: 'sine', rate: 0.17, phase: 0.75 } },
  mod: [{ from: 'drift', to: 'osc.0.morph', amount: 0.5 }, { from: 'time', to: 'osc.0.morph', amount: 0.12 }],
  level: -24,
});
add('darkdrone', 'pad', 'A low, muffled drone with a slow resonant swell, for tension.', {
  osc: [{ wave: 'saw', tune: -12, unison: 3, detune: 9, spread: 0.7 }, { wave: 'square', tune: -5, cents: 6, level: 0.4, pan: -0.3 }],
  noise: { color: 'brown', level: 0.25, spread: 0.8 },
  filter: { type: 'ladder', cutoff: 260, res: 0.45, drive: 0.2, key: 0.3 },
  env: { amp: [1.2, 1, 0.9, 1.5] },
  lfo: { swell: { wave: 'sine', rate: 0.25, sync: true, phase: 0.75 } },
  mod: [{ from: 'swell', to: 'filter.cutoff', amount: 1.1 }], level: -23,
});
add('converge', 'pad', 'A wandering cluster that glides into the played chord after the third second.', {
  osc: [
    { wave: 'saw', unison: 5, detune: 9, spread: 1 },
    { wave: 'saw', tune: 12, unison: 3, detune: 8, spread: 0.8, level: 0.6 },
    { wave: 'saw', tune: -12, unison: 2, detune: 5, spread: 0.3, level: 0.8 },
  ],
  filter: { type: 'low', cutoff: 900, res: 0.1 },
  env: { amp: [1.2, 1, 1, 1.5], land: [2, 0, 1, 1, 3], bloom: [2.5, 1, 1, 1, 3] },
  macros: { wander: 5 },
  lfo: { stray: { wave: 'smooth', rate: 0.9 } },
  mod: [
    { from: 'random', via: 'wander', to: 'tune', amount: 1 },
    { from: 'stray', via: 'wander', to: 'tune', amount: 0.3 },
    { from: 'random', via: 'land', to: 'tune', amount: -5 },
    { from: 'stray', via: 'land', to: 'tune', amount: -1.5 },
    { from: 'bloom', to: 'filter.cutoff', amount: 2.8 },
    { from: 'bloom', to: 'amp', amount: 2.2 },
  ],
  level: -22,
});
add('choppad', 'pad', 'A bright pad chopped into eighth notes in time with the bar.', {
  osc: [{ wave: 'saw', unison: 4, detune: 17, spread: 1 }, { wave: 'pulse', width: 0.2, tune: 12, level: 0.3 }],
  filter: { type: 'low', cutoff: 3200, res: 0.3, key: 0.3 },
  env: { amp: [0.05, 0.3, 0.9, 0.2] },
  lfo: { chop: { wave: 'square', rate: 8, sync: true }, sweep: { wave: 'triangle', rate: 0.5, sync: true, phase: 0.75 } },
  mod: [{ from: 'chop', to: 'amp', amount: 0.85 }, { from: 'sweep', to: 'filter.cutoff', amount: 1 }],
  level: -23,
});

// ---------- pluck ----------
add('softpluck', 'pluck', 'A rounded pluck whose filter closes faster than the note dies.', {
  osc: [{ wave: 'saw', level: 0.6, phase: 0 }, { wave: 'triangle', cents: 4, phase: 0 }],
  filter: { type: 'low', cutoff: 500, res: 0.2, key: 0.8, vel: 0.5 },
  env: { amp: [0.002, 0.9, 0, 0.3], shut: [0, 0.18, 0, 0.1] },
  mod: [{ from: 'shut', to: 'filter.cutoff', amount: 3.2 }], level: -20,
});
add('combpluck', 'pluck', 'A burst of noise ringing in a tuned comb, like a stiff wire.', {
  osc: [{ wave: 'triangle', level: 0.12, phase: 0 }],
  noise: { color: 'white', level: 1 },
  filter: { type: 'comb', cutoff: 261.63, res: 0.96, key: 1 },
  filter2: { type: 'low', cutoff: 5200 },
  env: { amp: [0.001, 1.1, 0, 0.5], hit: [0, 0.012, 0, 0.01] },
  mod: [{ from: 'hit', to: 'noise.level', amount: 1 }, { from: 'time', to: 'noise.level', amount: -40 }],
  level: -20,
});
add('fmbell', 'pluck', 'A struck FM bell with inharmonic shimmer and a long ring.', {
  osc: [{ wave: 'sine', fm: { from: 1, amount: 1 }, phase: 0 }, { wave: 'sine', ratio: 3.53, level: 0, phase: 0 }, { wave: 'sine', ratio: 2.01, level: 0.25, pan: 0.5 }],
  env: { amp: [0.001, 2.2, 0, 1.6], strike: [0, 0.5, 0.1, 0.2] },
  mod: [{ from: 'strike', to: 'osc.0.fm', amount: 1.8 }, { from: 'velocity', to: 'osc.0.fm', amount: 0.6 }],
  level: -21,
});
add('woodpluck', 'pluck', 'A dry wooden mallet tap with a short hollow body.', {
  osc: [{ wave: 'sine', phase: 0 }, { wave: 'sine', ratio: 3.93, level: 0.35, phase: 0 }],
  noise: { color: 'pink', level: 0.5 },
  filter: { type: 'band', cutoff: 1100, res: 0.05, key: 0.7 },
  filter2: { type: 'low', cutoff: 3000 }, route: 'parallel',
  env: { amp: [0.001, 0.22, 0, 0.12], tick: [0, 0.008, 0, 0] },
  mod: [{ from: 'tick', to: 'noise.level', amount: 1 }, { from: 'time', to: 'noise.level', amount: -20 }, { from: 'time', to: 'osc.1.level', amount: -6 }],
  level: -20,
});

// ---------- keys ----------
add('tinekeys', 'keys', 'A mellow FM electric piano that barks when hit hard.', {
  osc: [
    { wave: 'sine', fm: { from: 1, amount: 0.2 }, phase: 0, pan: -0.35 },
    { wave: 'sine', level: 0, phase: 0 },
    { wave: 'sine', fm: { from: 3, amount: 0.25 }, cents: 3, pan: 0.35, phase: 0 },
    { wave: 'sine', ratio: 14, level: 0, phase: 0 },
  ],
  env: { amp: [0.003, 3, 0, 0.2], bark: [0, 0.6, 0.25, 0.1], ping: [0, 0.07, 0, 0] },
  mod: [{ from: 'bark', via: 'velocity', to: 'osc.0.fm', amount: 1.8 }, { from: 'ping', via: 'velocity', to: 'osc.2.fm', amount: 0.9 }],
  level: -21,
});
add('organ', 'keys', 'A drawbar style organ with a key click and a turning-speaker shimmer.', {
  osc: [
    { wave: [1, 0.7, 0.5, 0.45, 0, 0.3, 0, 0.35], cents: -3, pan: -0.6, phase: 0 },
    { wave: [1, 0.7, 0.5, 0.45, 0, 0.3, 0, 0.35], cents: 3, pan: 0.6, phase: 0 },
    { wave: 'sine', tune: -12, level: 0.5, phase: 0 },
  ],
  noise: { color: 'white', level: 0 },
  env: { amp: [0.006, 0.1, 1, 0.04], click: [0, 0.006, 0, 0] },
  lfo: { horn: { rate: 6.3 } },
  mod: [{ from: 'horn', to: 'tune', amount: 0.07 }, { from: 'horn', to: 'amp', amount: 0.14 }, { from: 'click', to: 'noise.level', amount: 0.5 }],
  drive: 0.15, level: -22,
});
add('squarekeys', 'keys', 'A hollow retro keyboard with a chirping attack, for game tunes.', {
  osc: [{ wave: 'square', phase: 0 }, { wave: 'pulse', width: 0.125, tune: 12, level: 0.3, phase: 0 }],
  env: { amp: [0.001, 0.5, 0.45, 0.03], chirp: [0, 0.03, 0, 0] },
  mod: [{ from: 'chirp', to: 'tune', amount: 12 }], level: -23,
});
add('clavkeys', 'keys', 'A nasal, snappy string key that stops dead, for funk rhythms.', {
  osc: [{ wave: 'pulse', width: 0.13, phase: 0 }, { wave: 'pulse', width: 0.31, cents: 3, level: 0.5, phase: 0 }],
  filter: { type: 'notch', cutoff: 1400, res: 0.1, key: 0.4 },
  filter2: { type: 'low', cutoff: 900, res: 0.35, key: 0.6, vel: 0.6 },
  env: { amp: [0.001, 0.7, 0, 0.02], zap: [0, 0.14, 0.1, 0.02] },
  mod: [{ from: 'zap', to: 'filter2.cutoff', amount: 3 }], level: -21,
});

// ---------- choir and talk ----------
add('aahchoir', 'choir', 'A wide breathy choir singing "ah" with a gentle vibrato.', {
  osc: [{ wave: 'saw', unison: 6, detune: 16, spread: 1 }],
  noise: { color: 'pink', level: 0.12, spread: 1 },
  filter: { type: 'formant', vowel: 'ah', res: 0.25 },
  env: { amp: [0.5, 0.4, 0.9, 0.7] },
  lfo: { vib: { rate: 5.2, delay: 0.3, fade: 0.6 } },
  mod: [{ from: 'vib', to: 'tune', amount: 0.18 }], level: -23,
});
add('oohchoir', 'choir', 'A dark, close "oo" choir that opens a little toward "oh".', {
  osc: [{ wave: 'triangle', unison: 4, detune: 11, spread: 0.8 }, { wave: 'saw', level: 0.35, unison: 2, detune: 7, spread: 0.6 }],
  filter: { type: 'formant', vowel: 'oo', to: 'oh', res: 0.2 },
  env: { amp: [0.45, 0.5, 0.85, 0.6], open: [1.5, 1, 1, 0.6] },
  mod: [{ from: 'open', to: 'filter.morph', amount: 0.8 }], level: -24,
});
add('robotvox', 'choir', 'A robot chatter whose vowel jumps in sixteenth notes.', {
  osc: [{ wave: 'pulse', width: 0.08 }, { wave: 'saw', tune: -12, level: 0.5 }],
  filter: { type: 'formant', vowel: 'oh', to: 'ee', res: 0.75 },
  env: { amp: [0.005, 0.1, 1, 0.04] },
  lfo: { jump: { wave: 'random', rate: 16, sync: true } },
  mod: [{ from: 'jump', to: 'filter.morph', amount: 0.5 }, { from: 'jump', to: 'filter.cutoff', amount: 0.2 }, { from: 'mouth', to: 'filter.morph', amount: 1 }],
  macros: { mouth: 0.5 },
  level: -22,
});

// ---------- drums ----------
add('kick', 'drums', 'A deep round kick: a sine that drops fast, with a little clip.', {
  osc: [{ wave: 'sine', hz: 48, phase: 0 }],
  noise: { color: 'white', level: 0, direct: true },
  env: { amp: [0.001, 0.45, 0, 0.45], drop: [0, 0.11, 0, 0], tick: [0, 0.006, 0, 0] },
  mod: [{ from: 'drop', to: 'tune', amount: 28 }, { from: 'tick', to: 'noise.level', amount: 0.25 }],
  drive: 0.25, level: -16,
});
add('snare', 'drums', 'A snare built from two short tones and a bright band of noise.', {
  osc: [{ wave: 'triangle', hz: 182, level: 0.8, phase: 0 }, { wave: 'sine', hz: 327, level: 0.5, phase: 0 }],
  noise: { color: 'white', level: 1, spread: 0.6 },
  filter: { type: 'high', cutoff: 150 },
  filter2: { type: 'low', cutoff: 9500, vel: 0.5 },
  env: { amp: [0.001, 0.26, 0, 0.26], head: [0, 0.03, 0, 0] },
  mod: [{ from: 'head', to: 'tune', amount: 5 }, { from: 'time', to: 'osc.0.level', amount: -8 }, { from: 'time', to: 'osc.1.level', amount: -7 }],
  level: -18,
});
add('clap', 'drums', 'A handclap: four quick bursts of band noise and a tail.', {
  osc: [],
  noise: { color: 'white', level: 1, spread: 0.8 },
  filter: { type: 'band', cutoff: 1400, res: 0.15, vel: 0.2 },
  filter2: { type: 'high', cutoff: 500 },
  env: { amp: [0.001, 0.28, 0, 0.28], early: [0, 0, 1, 0, 0.032] },
  lfo: { flam: { wave: 'down', rate: 95 } },
  mod: [{ from: 'flam', to: 'amp', amount: 0.9 }, { from: 'flam', via: 'early', to: 'amp', amount: -0.9 }],
  level: -20,
});
add('hat', 'drums', 'A short closed hi-hat of clashing square waves and noise.', {
  osc: [{ wave: 'square', hz: 3140, level: 0.5, fm: { from: 1, amount: 3 } }, { wave: 'square', hz: 4735, level: 0.3 }],
  noise: { color: 'white', level: 0.8, spread: 0.5 },
  filter: { type: 'high', cutoff: 7000, res: 0.15, vel: 0.15 },
  env: { amp: [0.001, 0.07, 0, 0.07] }, level: -27,
});
add('ride', 'drums', 'A long metallic ride ping with a soft wash behind it.', {
  osc: [{ wave: 'sine', hz: 523, fm: { from: 1, amount: 5 } }, { wave: 'sine', hz: 1486, level: 0.2 }],
  noise: { color: 'white', level: 0.15, spread: 1 },
  filter: { type: 'high', cutoff: 2500 },
  env: { amp: [0.001, 1.6, 0, 1.6] }, level: -27,
});
add('tom', 'drums', 'A tuned tom that bends down as it rings; follows the note.', {
  osc: [{ wave: 'sine', phase: 0 }, { wave: 'sine', ratio: 1.59, level: 0.3, phase: 0 }],
  noise: { color: 'pink', level: 0 },
  env: { amp: [0.001, 0.5, 0, 0.5], bend: [0, 0.18, 0, 0], tap: [0, 0.02, 0, 0] },
  mod: [{ from: 'bend', to: 'tune', amount: 7 }, { from: 'tap', to: 'noise.level', amount: 0.8 }, { from: 'time', to: 'osc.1.level', amount: -2 }],
  drive: 0.1, level: -19,
});

// ---------- texture ----------
add('wind', 'texture', 'Wind: noise through a resonant band that wanders.', {
  osc: [],
  noise: { color: 'pink', level: 1, spread: 1 },
  filter: { type: 'band', cutoff: 700, res: 0.55, key: 1 },
  env: { amp: [1.2, 1, 1, 1.5] },
  lfo: { gust: { wave: 'smooth', rate: 0.6 }, lull: { wave: 'smooth', rate: 0.35 } },
  mod: [{ from: 'gust', to: 'filter.cutoff', amount: 1.2 }, { from: 'lull', to: 'amp', amount: 0.55 }],
  level: -28,
});
add('riser', 'texture', 'Noise and a saw climbing for four seconds, to lead into a drop.', {
  osc: [{ wave: 'saw', tune: -12, unison: 5, detune: 30, spread: 1, level: 0.35 }],
  noise: { color: 'white', level: 0.6, spread: 1 },
  filter: { type: 'band', cutoff: 250, res: 0.35 },
  env: { amp: [1.5, 0.1, 1, 0.08], climb: [4, 0.1, 1, 0.1] },
  mod: [{ from: 'climb', to: 'filter.cutoff', amount: 5 }, { from: 'climb', to: 'tune', amount: 24 }],
  level: -24,
});
add('rain', 'texture', 'A bed of rain: bright hiss with random drops ringing through it.', {
  osc: [{ wave: 'sine', hz: 2300, level: 0, pan: 0.6, phase: 0 }],
  noise: { color: 'white', level: 0.5, spread: 1 },
  filter: { type: 'high', cutoff: 2500 },
  filter2: { type: 'low', cutoff: 9000 },
  env: { amp: [0.8, 1, 1, 1] },
  lfo: { drip: { wave: 'random', rate: 19 }, plink: { wave: 'down', rate: 19 }, spot: { wave: 'random', rate: 19, phase: 0 } },
  mod: [
    { from: 'drip', to: 'noise.level', amount: 0.2 },
    { from: 'plink', via: 'drip', to: 'osc.0.level', amount: 0.35 },
    { from: 'spot', to: 'osc.0.tune', amount: 9 },
  ],
  level: -30,
});
add('spacehum', 'texture', 'A machine-room hum with slow beating and a faint whistle.', {
  osc: [
    { wave: [1, 0.2, 0.5, 0, 0.2], tune: -24, unison: 2, detune: 11, spread: 0.6 },
    { wave: 'sine', ratio: 6.02, level: 0.05, pan: 0.7, fm: { from: 2, amount: 0.4 } },
    { wave: 'sine', ratio: 0.013, level: 0 },
  ],
  noise: { color: 'brown', level: 0.2, spread: 1 },
  filter: { type: 'low', cutoff: 900 },
  env: { amp: [1.5, 1, 1, 1.5] },
  lfo: { pulse: { wave: 'sine', rate: 0.4 } },
  mod: [{ from: 'pulse', to: 'amp', amount: 0.2 }],
  level: -28,
});

export const PATCHES = Object.fromEntries(Object.entries(list).map(([k, x]) => [k, x.spec]));
/** { group, about, spec } of one patch. */
export function patchInfo(name) {
  if (!Object.hasOwn(list, name)) throw new Error(`No patch "${name}". Use: ${Object.keys(list).join(', ')}`);
  return { ...list[name] };
}
