// Seconds, Hz and linear amplitude ratios. All decisions use relative levels.
import { SR, checkOptions } from './dsp.js';
import { spectra } from './measure.js';
import { describeMusic, looksLikeMusic, matchMusic, matchText, musicText, sketch } from './ear-music.js';

const unsure = 'unsure',
  round = (x) => +x.toFixed(4);
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const median = (a) => [...a].sort((a, b) => a - b)[a.length >> 1] ?? 0;
const gaps = (a) => a.slice(1).map((x, i) => x - a[i]);
function regular(a) {
  const typical = median(a);
  return a.length >= 2 && a.every((x) => Math.abs(x - typical) < 0.008 + 0.06 * typical);
}

// Require repeated crossings with consistent spacing. Depth is half the
// peak-to-peak excursion divided by the midpoint.
function motion(values, step, floor) {
  if (values.length < 8) return unsure;
  const sorted = [...values].sort((a, b) => a - b),
    lo = sorted[Math.floor(values.length * 0.05)],
    hi = sorted[Math.floor(values.length * 0.95)];
  const depth = (hi - lo) / (hi + lo),
    mid = (hi + lo) / 2;
  if (!(depth > floor)) return unsure;
  const edges = [];
  let armed = false;
  for (let i = 1; i < values.length; i++) {
    if (values[i - 1] < mid - (hi - lo) * 0.15) armed = true;
    if (armed && values[i] >= mid) {
      edges.push(step * (i - (values[i] - mid) / (values[i] - values[i - 1])));
      armed = false;
    }
  }
  const intervals = gaps(edges),
    rate = 1 / mean(intervals);
  return regular(intervals) && rate <= 16 ? { rateHz: round(rate), depth: round(depth) } : unsure;
}

const names = 'C C# D D# E F F# G G# A A# B'.split(' ');
function harmony(votes, count) {
  const [label, n] = Object.entries(votes).sort((a, b) => b[1] - a[1])[0] ?? [];
  return n >= 3 && n / count > 0.55 ? { name: label, confidence: round(n / count) } : unsure;
}

// A single triad is compatible with several keys. Require a broader
// collection of pitch classes and a clear tonic before naming a key.
function estimateKey(chroma) {
  const total = chroma.reduce((a,b)=>a+b,0);
  if (chroma.filter(x=>x>total*.025).length < 5) return unsure;
  const candidates = [];
  for (let root=0;root<12;root++) {
    const weight = n => chroma[(root+n)%12]/total;
    for (const [mode,scale] of [['major',[0,2,4,5,7,9,11]],['minor',[0,2,3,5,7,8,10]]]) {
      const coverage=scale.reduce((s,n)=>s+weight(n),0);
      const score=coverage+.4*weight(0)+.1*weight(7);
      candidates.push({name:names[root]+' '+mode, coverage, score});
    }
  }
  candidates.sort((a,b)=>b.score-a.score);
  const [best,next]=candidates, margin=best.score-next.score;
  return best.coverage>.9 && margin>.025 ? {name:best.name,confidence:round(Math.min(1,margin*8))}:unsure;
}

const KINDS = ['sound', 'music'];
function readKind(as) {
  if (as !== undefined && !KINDS.includes(as)) throw Error('No kind "' + as + '". Use: ' + KINDS.join(', '));
}
const hidden = (object, key, value) => Object.defineProperty(object, key, { value, enumerable: false, configurable: true, writable: true });

/**
 * What a stretch of audio is: one sound (pitch, shape, motion, space) or music (tempo, key, chords, groove, form, mix).
 * The kind is decided from the audio unless `as` says it. `.text` is the short description, `.sketch` a starting song.
 */
export function listen(clip, options = {}) {
  checkOptions('listen()', options, ['from', 'to', 'as']);
  const { from = 0, to = clip.L.length / SR, as } = options;
  readKind(as);
  if (!(from >= 0 && from < to && to <= clip.L.length / SR + 1e-8))
    throw Error('Invalid window ' + from + '..' + to + '. Use seconds within 0..' + clip.L.length / SR);
  if (!Number.isFinite(from) || !Number.isFinite(to)) throw Error('Use finite seconds for from and to');
  const L = clip.L.subarray(Math.round(from * SR), Math.round(to * SR)),
    R = (clip.R ?? clip.L).subarray(Math.round(from * SR), Math.round(to * SR));
  const window = { L, R };
  if (as === 'music' || (as === undefined && looksLikeMusic(window))) {
    if (L.length < SR * 2) throw Error('Music needs at least 2 seconds, got ' + round(L.length / SR) + '. Use --as sound');
    const heard = describeMusic(window, { from });
    hidden(heard, 'text', musicText(heard));
    hidden(heard, 'sketch', sketch(heard));
    return heard;
  }
  const out = listenSound(L, R, from, to);
  hidden(out, 'text', soundText(out));
  return out;
}

function listenSound(L, R, from, to) {
  const env = [],
    step = 0.005,
    block = SR * step,
    side = new Float32Array(L.length);
  let peak = 0,
    energy = 0,
    spread = 0;
  for (let i = 0; i < L.length; i += block) {
    let level = 0;
    for (let j = i; j < Math.min(i + block, L.length); j++) {
      const a = L[j],
        b = R[j];
      level = Math.max(level, Math.abs(a), Math.abs(b));
      energy += a * a + b * b;
      side[j] = (a - b) / 2;
      spread += 2 * side[j] ** 2;
    }
    env.push(level);
    peak = Math.max(peak, level);
  }
  const first = env.findIndex((x) => x > peak * 0.01),
    end = env.findLastIndex((x) => x > peak * 0.001);
  // Measure to the plateau and down to -60 dB, excluding trailing silence.
  const top = env.findIndex((x) => x >= peak * 0.98),
    last = env.findLastIndex((x) => x >= peak * 0.98);
  const onsets = [],
    hits = [];
  let ready = true;
  for (let i = 0; i < env.length; i++) {
    if (env[i] < peak * 0.003) ready = true;
    if (env[i] > peak * 0.012 && (ready || (env[i] > peak * 0.18 && env[i] > 3 * env[i - 1])) && i * step - (onsets.at(-1) ?? -1) > 0.055) {
      onsets.push(round(i * step));
      ready = false;
    }
    if (onsets.length) hits[onsets.length - 1] = Math.max(hits.at(onsets.length - 1) ?? 0, env[i]);
  }
  const periods = gaps(onsets),
    ratios = hits.slice(1).map((x, i) => x / hits[i]),
    feedback = mean(ratios);
  const echo = regular(periods) && feedback < 0.94 && ratios.every((x) => Math.abs(x - feedback) < 0.08);
  const bpm = 60 / mean(periods);
  // Hann-windowed peak interpolation. The side spectrum divided by
  // stereo energy gives width even for opposite-polarity channels.
  const read = spectra(4096),
    hop = SR * 0.02,
    track = [],
    votes = {},
    chroma = new Float64Array(12),
    bands = [0, 0, 0],
    sides = [0, 0, 0];
  let tonal = 0,
    power = 0,
    harmonics = 0,
    weighted = 0;
  for (let i = Math.min(hop / 2, L.length >> 1); i < L.length; i += hop) {
    const p = read({ L, R }, i);
    let sum = 0,
      moment = 0,
      k = 1;
    for (let j = 1; j < p.length; j++) {
      const hz = j * read.hz;
      sum += p[j];
      moment += p[j] * hz;
      bands[hz < 200 ? 0 : hz < 2000 ? 1 : 2] += p[j];
      if (p[j] > p[k]) k = j;
    }
    if (sum < peak * peak * 0.00001 || !sum) continue;
    const freq = (j) =>
      read.hz *
      (j +
        (0.5 * Math.log((p[j - 1] + 1e-30) / (p[j + 1] + 1e-30))) / Math.log(((p[j - 1] + 1e-30) * (p[j + 1] + 1e-30)) / (p[j] + 1e-30) ** 2));
    const voiced = p[k] > 0.07 * sum && k >= 2 && k < p.length - 1;
    const pitch = voiced ? freq(k) : 0,
      notes = new Set();
    if (voiced) {
      for (let j = 2; j < p.length - 1; j++)
        if (p[j] > p[j - 1] && p[j] > p[j + 1] && p[j] > 0.015 * sum) {
          const hz = freq(j),
            multiple = Math.round(hz / pitch);
          tonal += p[j - 1] + p[j] + p[j + 1];
          if (multiple >= 2 && Math.abs(hz - multiple * pitch) < read.hz) harmonics += p[j - 1] + p[j] + p[j + 1];
          if (p[j] > 0.14 * p[k] && hz > 50 && hz < 2000) notes.add((Math.round(69 + 12 * Math.log2(hz / 440)) + 120) % 12);
        }
      for (const n of notes) chroma[n] += 1 / notes.size;
      if (notes.size === 3)
        for (const root of notes)
          for (const third of [3, 4])
            if (notes.has((root + third) % 12) && notes.has((root + 7) % 12)) {
              const label = names[root] + (third === 3 ? ' minor' : ' major');
              votes[label] = (votes[label] ?? 0) + 1;
            }
    }
    power += sum;
    weighted += moment;
    track.push({
      time: round(from + i / SR),
      pitchHz: pitch ? round(pitch) : unsure,
      brightnessHz: round(moment / sum),
      level: round(Math.sqrt(sum) / peak),
    });
    if (spread) {
      const s = read({ L: side, R: side }, i);
      for (let j = 1; j < s.length; j++) sides[j * read.hz < 200 ? 0 : j * read.hz < 2000 ? 1 : 2] += s[j];
    }
  }
  for (const point of track) if (track.length < 3) point.pitchHz = unsure;
  const pitches = track.map((x) => x.pitchHz).filter(Number.isFinite),
    bright = track.map((x) => x.brightnessHz);
  const chord = harmony(votes, track.length),
    tone = Math.min(1, tonal / power);
  const width = (j) => (bands[j] > power * 0.0001 ? round(Math.sqrt(sides[j] / bands[j])) : unsure);
  const short = track.length < 3,
    sustain = onsets.length === 1 && !short;
  const tremolo = onsets.length > 1 ? unsure : motion(env.slice(first, end + 1), step, 0.06);
  const vibrato = sustain && pitches.length === track.length ? motion(pitches, 0.02, 0.002) : unsure;
  const wobble = sustain ? motion(bright, 0.02, 0.05) : unsure;
  // A sweep is meaningful only if the pitch moves consistently.
  const slope = pitches.length > 4 ? pitches.at(-2) - pitches[1] : 0;
  const glide =
    Math.abs(slope) > median(pitches) * 0.05 && gaps(pitches).filter((x) => x * slope > 0).length > 0.75 * pitches.length
      ? { fromHz: pitches[1], toHz: pitches.at(-2), direction: slope > 0 ? 'up' : 'down' }
      : unsure;
  const repeats = echo
    ? onsets
        .slice(0, 2)
        .map((t, i) => mean(track.filter((x) => x.time >= from + t && x.time < from + (onsets[i + 1] ?? Infinity)).map((x) => x.brightnessHz)))
    : [];
  return {
    kind: 'sound',
    from,
    seconds: round(to - from),
    track,
    summary: short
      ? 'unsure'
      : [
          tone > 0.65 ? 'tonal' : tone < 0.15 ? 'noisy' : 'mixed spectrum',
          spread < energy * 0.001 ? 'mono' : 'stereo',
          echo ? 'fading repeats' : periods.length >= 3 && regular(periods) ? 'regular pulses' : null,
          chord === unsure ? null : chord.name,
        ]
          .filter(Boolean)
          .join(', '),
    rmsDb: energy ? round(10 * Math.log10(energy / (2 * L.length))) : unsure,
    pitchHz: !short && pitches.length > track.length * 0.6 ? round(median(pitches)) : unsure,
    brightnessHz: power ? round(weighted / power) : unsure,
    envelope: peak ? { attack: round((top - first) * step), hold: round((last - top) * step), decay: round((end - last) * step) } : unsure,
    tailSeconds: peak && end > last ? round((end - last) * step) : unsure,
    glide,
    tremolo,
    vibrato,
    wobble,
    character: short ? unsure : tone > 0.65 ? 'tonal' : tone < 0.15 ? 'noisy' : unsure,
    distortion: !short && tone > 0.65 && chord === unsure ? round(Math.sqrt(harmonics / power)) : unsure,
    width: energy ? round(Math.sqrt(spread / energy)) : unsure,
    widthByBand: { low: width(0), mid: width(1), high: width(2) },
    echoes: echo
      ? {
          time: round(mean(periods)),
          feedback: round(feedback),
          darkening: repeats[0] && repeats[1] ? round(1 - repeats[1] / repeats[0]) : unsure,
        }
      : unsure,
    onsets: onsets.map((x) => round(x + from)),
    tempo: !echo && periods.length >= 3 && regular(periods) && bpm >= 40 && bpm <= 240 ? round(bpm) : unsure,
    chord,
    key: estimateKey(chroma),
  };
}

/** A sound described in a few lines. */
function soundText(d) {
  const say = (x, unit = '') => (x === unsure ? unsure : x + unit);
  const moving = (name) => (d[name] === unsure ? null : name + ' ' + d[name].rateHz + ' Hz, depth ' + d[name].depth);
  return [
    'SOUND, ' + d.seconds + ' s' + (d.from ? ' from ' + d.from + ' s' : '') + ': ' + d.summary,
    'level: ' + say(d.rmsDb, ' dB rms') + (d.envelope === unsure ? '' : '; attack ' + d.envelope.attack + ' s, hold ' + d.envelope.hold + ' s, decay ' + d.envelope.decay + ' s'),
    'pitch: ' + say(d.pitchHz, ' Hz') + (d.glide === unsure ? '' : '; glides ' + d.glide.direction + ' ' + d.glide.fromHz + ' to ' + d.glide.toHz + ' Hz') + '; brightness ' + say(d.brightnessHz, ' Hz'),
    'character: ' + d.character + '; harmonics ' + say(d.distortion) + '; width ' + say(d.width),
    'movement: ' + (['tremolo', 'vibrato', 'wobble'].map(moving).filter(Boolean).join('; ') || 'none measured'),
    'echoes: ' + (d.echoes === unsure ? unsure : 'every ' + d.echoes.time + ' s, feedback ' + d.echoes.feedback),
    'onsets: ' + d.onsets.length + (d.tempo === unsure ? '' : ', ' + d.tempo + ' bpm') + '; chord ' + (d.chord === unsure ? unsure : d.chord.name) + '; key ' + (d.key === unsure ? unsure : d.key.name),
  ].join('\n');
}

/** How close a candidate is to a reference, and what to change. The reference decides whether they are sounds or music. */
export function likeness(reference, candidate, options = {}) {
  checkOptions('likeness()', options, ['as', 'song']);
  const { as, song = null } = options;
  readKind(as);
  const kind = as ?? (looksLikeMusic(reference) ? 'music' : 'sound');
  const a = listen(reference, { as: kind }),
    b = listen(candidate, { as: kind });
  if (kind === 'music') {
    const match = matchMusic(a, b, song);
    return hidden(match, 'text', matchText(match));
  }
  const parts = {},
    changes = [];
  function compare(name, x, y, scale, control) {
    if (!Number.isFinite(x) && !Number.isFinite(y)) return;
    const target = Number.isFinite(x) ? x : 0,
      actual = Number.isFinite(y) ? y : 0;
    const distance = scale ? Math.abs(target - actual) / scale : Math.abs(Math.log2((target + 1) / (actual + 1)));
    parts[name] = round(100 * Math.exp(-distance));
    if (distance > 0.025 && (Number.isFinite(x) || /echo|rate|depth/.test(name)))
      changes.push({ distance, text: (target > actual ? 'Increase ' : 'Reduce ') + control + ' (' + name + ', target ' + target + ')' });
  }
  compare('duration', a.seconds, b.seconds, 0, 'bars or note length');
  compare('tempo', a.tempo, b.tempo, 0, 'tempo');
  compare('distortion', a.distortion, b.distortion, 0.25, 'drive');
  compare('brightness', a.brightnessHz, b.brightnessHz, 0, 'filter.cutoff');
  compare('pitch', a.pitchHz, b.pitchHz, 0, 'osc.0.tune');
  compare('glide start', a.glide.fromHz, b.glide.fromHz, 0, 'initial tune');
  compare('glide end', a.glide.toHz, b.glide.toHz, 0, 'pitch envelope amount');
  compare('attack', a.envelope.attack, b.envelope.attack, 0.1, 'env.amp[0] attack');
  compare('decay', a.envelope.decay, b.envelope.decay, 0.3, 'env.amp[1] decay');
  compare('width', a.width, b.width, 0.35, 'width amount or oscillator spread');
  compare('echo time', a.echoes.time, b.echoes.time, 0.2, 'delay time (convert seconds to bars)');
  compare('echo feedback', a.echoes.feedback, b.echoes.feedback, 0.4, 'delay feedback');
  for (const kind of ['wobble', 'tremolo', 'vibrato']) {
    compare(kind + ' rate', a[kind].rateHz, b[kind].rateHz, 3, 'lfo rate');
    compare(kind + ' depth', a[kind].depth, b[kind].depth, 0.4, 'mod amount');
  }
  const match = { kind, total: round(mean(Object.values(parts))), parts, advice: changes.sort((x, y) => y.distance - x.distance).slice(0, 5).map((x) => x.text) };
  return hidden(match, 'text', matchText(match));
}
