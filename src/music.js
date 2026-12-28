// music(options, code): chords, lines, bass and drums written as text, played by instruments made from the same sound code.
//
// NOTES, in m.line and m.bass. The steps of a bar share it equally; bars are split by |
//   G4       play it              .          rest
//   -        keep holding, also across a bar line      (C5 D5 Eb5)   several notes inside one step: triplets, quick runs
//   G4!9     how hard, 0 to 9 (7 or 8 is normal)       C4+E4         two notes together
//   /G4      slide up into it. //G4 slides from further away
//   G4~      vibrato that arrives late                 G4<  grows     G4>  fades      G4'  short
//   They combine: '/Bb4~<!8 - - -'
// DRUMS and RHYTHMS:  X loud   x normal   o quiet   g ghost (felt more than heard)   1 to 9 exact force   . rest
//   In a rhythm, - holds the chord: 'x--.x---'
// CHORDS: 'Gm9 | C13 - - Gb7#11 | Fmaj9/A'. Each chord gets an equal share of the bar, - holds, . is silence.
import { SR, Sound, bounce, reverb, rng, hash, db, clamp, checkOptions } from './dsp.js';
import { SYNTHS, SYNTH_LEVEL } from './synths.js';
import { SAMPLED, SAMPLE_LEVEL, SAMPLE_SEND, sample } from './samples.js';
import { INSTRUMENTS, LEVEL, SEND } from './instruments.js';
import { finish } from './core.js';

// ---------- notes and chords ----------
const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const bend = (x) => (x === '#' ? 1 : x === 'b' ? -1 : 0);
export const CHORD = { // semitones above the root
  '': [0, 4, 7], m: [0, 3, 7], 5: [0, 7], dim: [0, 3, 6], aug: [0, 4, 8], sus2: [0, 2, 7], sus4: [0, 5, 7], 6: [0, 4, 7, 9], m6: [0, 3, 7, 9], '6/9': [0, 4, 9, 14], 'm6/9': [0, 3, 9, 14], add9: [0, 4, 7, 14], madd9: [0, 3, 7, 14],
  7: [0, 4, 7, 10], maj7: [0, 4, 7, 11], m7: [0, 3, 7, 10], mmaj7: [0, 3, 7, 11], 9: [0, 4, 10, 14], maj9: [0, 4, 11, 14], m9: [0, 3, 10, 14], m11: [0, 3, 10, 17], 13: [0, 4, 10, 21], maj13: [0, 4, 11, 21], m13: [0, 3, 10, 21],
  m7b5: [0, 3, 6, 10], dim7: [0, 3, 6, 9], '7sus4': [0, 5, 7, 10], '9sus4': [0, 5, 10, 14], '13sus4': [0, 5, 10, 21], '7b9': [0, 4, 10, 13], '7#9': [0, 4, 10, 15], '7#11': [0, 4, 10, 18], '9#11': [0, 4, 10, 14, 18], '7b13': [0, 4, 10, 20], '7#5': [0, 4, 8, 10], '7b5': [0, 4, 6, 10], '13b9': [0, 4, 10, 13, 21], '7alt': [0, 4, 10, 15, 20],
  'maj7#11': [0, 4, 11, 18], 'maj9#11': [0, 4, 11, 14, 18], 'maj7#5': [0, 4, 8, 11],
};
export const pc = (n) => ((n % 12) + 12) % 12;
export const hz = (n) => 440 * 2 ** ((n - 69) / 12);
export const note = (s) => { const q = /^([A-G])([#b]?)(-?\d)$/.exec(s); if (!q) throw new Error(`"${s}" is not a note. Write notes like G2, Bb4, F#3`); return NOTE[q[1]] + bend(q[2]) + 12 * (+q[3] + 1); };
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'], nameOf = (n) => NAMES[pc(n)] + (Math.floor(n / 12) - 1);
/** 'Fmaj9/A' -> { root, bass, tones, notes }. notes: every pitch class (0 = C) that belongs to it. */
export const chord = (s) => {
  const q = /^([A-G])([#b]?)(.*)$/.exec(s), slash = q && !Object.hasOwn(CHORD, q[3]) ? /^(.*)\/([A-G])([#b]?)$/.exec(q[3]) : null, type = slash ? slash[1] : q?.[3];
  if (!q || !Object.hasOwn(CHORD, type)) throw new Error(`"${s}" is not a chord I know. Write them like Gm9, F#7b9 or C/E. Endings: ${Object.keys(CHORD).join(' ')}`);
  const root = pc(NOTE[q[1]] + bend(q[2])), tones = CHORD[type], bass = slash ? pc(NOTE[slash[2]] + bend(slash[3])) : root, extra = [...(tones.some((t) => [6, 7, 8].includes(t)) || type.includes('alt') ? [] : [7]), ...(type.includes('13') && !type.includes('b') ? [14] : [])]; // notes that belong even when nobody plays them
  return { name: s, root, bass, tones, notes: [...new Set([...tones, ...extra].map((t) => pc(t + root)).concat(bass))] };
};
const scale = (c) => { // the notes a bass player would walk through on this chord
  const has = (x) => c.tones.some((t) => t % 12 === x), minor = has(3) && !has(4), s = minor ? [0, 2, 3, 5, has(6) ? 6 : 7, has(6) ? 8 : 9, 10] : has(11) ? [0, 2, 4, 5, 7, 9, 11] : has(10) ? [0, has(1) ? 1 : 2, 4, 5, 7, has(8) ? 8 : 9, 10] : [0, 2, 4, 5, 7, 9];
  return s.map((x) => pc(x + c.root));
};

// Which notes a pianist would put under their fingers: the notes that name the chord, close to the last chord, not muddy.
export function voicing(c, last, { around = 62, voices = 4, open = false, root = false }) {
  let use = [...c.tones];
  if (use.length > 3) use = use.slice(1); // the bass has the root
  if (use.length < voices && !use.some((t) => [6, 7, 8, 20].includes(t))) use.push(7);
  if (use.length < voices && !use.includes(0)) use.push(0);
  while (use.length > voices) use.splice(use.includes(7) ? use.indexOf(7) : 2, 1);
  const spots = [...new Set(use.map((t) => pc(t + c.root)))].map((p) => { const out = []; for (let n = around - 11; n <= around + 12; n++) if (pc(n) === p) out.push(n); return out; });
  if (spots.length < voices && voices > 3) spots.push([...spots[0], ...spots.at(-1)].filter((n) => n >= around)); // a triad doubles a note on top
  let best = null, least = Infinity;
  const wide = open ? 17 : 12;
  const judge = (raw) => {
    const v = [...new Set(raw)].sort((a, b) => a - b); let cost = Math.abs(v.at(-1) - v[0] - wide) * 0.35 + Math.abs(v.reduce((a, b) => a + b, 0) / v.length - around) * 0.45 + (raw.length - v.length) * 6;
    if (v[0] < 50) cost += (50 - v[0]) * 2;
    for (let i = 1; i < v.length; i++) { const gap = v[i] - v[i - 1]; if (gap === 1) cost += i === 1 || i === v.length - 1 ? 5 : 2.5; if (v[i - 1] < 53 && gap < 3) cost += 6; if (gap > (open ? 10 : 7)) cost += 3; }
    for (const a of v) for (const b of v) if (b - a === 13) cost += 4; // a harsh interval
    if (last) { for (const n of v) cost += Math.min(...last.map((m) => Math.abs(m - n))) * 0.6; cost += Math.abs(v.at(-1) - last.at(-1)) * 0.7; }
    if (cost < least) { least = cost; best = v; }
  };
  const walk = (i, got) => { if (i === spots.length) judge(got); else for (const n of spots[i]) walk(i + 1, [...got, n]); };
  walk(0, []);
  if (root) { let b = c.bass + 36; if (b > 45) b -= 12; return [b, ...best]; }
  return best;
}

// ---------- reading the text ----------
const HIT = { X: 1, x: 0.75, o: 0.42, g: 0.2 };
const split = (where, t) => {
  if (typeof t !== 'string' || !t.trim()) throw new Error(`${where} needs text, with bars split by |, got ${typeof t === 'string' ? 'an empty text' : typeof t}`);
  const bars = t.split('|').map((b) => b.trim()); while (bars.length && !bars[0]) bars.shift(); while (bars.length && !bars.at(-1)) bars.pop();
  const gap = bars.findIndex((b) => !b); if (gap >= 0) throw new Error(`${where}: bar ${gap + 1} is empty. Write a . for a silent bar`);
  return bars;
};
const tokens = (bar) => bar.match(/\([^)]*\)[^\s]*|\S+/g);
const readNote = (where, x) => {
  const q = /^(\/{0,2})([A-G][#b]?-?\d(?:\+[A-G][#b]?-?\d)*)([~<>']*)(?:!(\d))?([~<>']*)$/.exec(x);
  if (!q) throw new Error(`${where}: "${x}" is not a note. Write notes like G2, Bb4, F#3, with . to rest, - to hold, /G4 to slide in, G4~ vibrato, G4< grow, G4> fade, G4' short, G4!9 force, C4+E4 together`);
  const marks = q[3] + q[5], e = { ns: q[2].split('+').map(note), vel: q[4] === undefined ? 0.75 : Math.max(0.05, +q[4] / 10) };
  if (q[1]) e.slide = q[1].length === 2 ? 4 : 1; if (marks.includes('~')) e.vib = 0.8; if (marks.includes('<')) e.swell = 0.8; if (marks.includes('>')) e.swell = -0.8; if (marks.includes("'")) e.short = true;
  return e;
};
const readLine = (where, bs, M) => { let held = null; return bs.map((bar) => { // -> per bar: [{ b, len, ns, vel, ... }] with b in beats
  const t = tokens(bar), size = M / t.length, out = [];
  t.forEach((x, i) => {
    if (x === '-') { if (held) held.len += size; } else if (x === '.') held = null;
    else if (x[0] === '(') { const g = tokens(x.slice(1, x.lastIndexOf(')'))) || []; if (!g.length || !x.endsWith(')')) throw new Error(`${where}: "${x}" should be notes inside ( ), like (C5 D5 Eb5)`); g.forEach((y, j) => { if (y === '-') { if (held) held.len += size / g.length; } else if (y === '.') held = null; else out.push((held = { b: i * size, inside: [size, j / g.length], len: size / g.length, ...readNote(where, y) })); }); }
    else out.push((held = { b: i * size, len: size, ...readNote(where, x) }));
  });
  return out;
}); };
const readHits = (where, bs, M) => bs.map((bar) => {
  const t = [...bar.replace(/\s/g, '')], size = M / t.length, out = [], holds = t.includes('-');
  t.forEach((x, i) => {
    if (x === '-') { if (out.length) out.at(-1).len += size; return; }
    if (x === '.') return;
    const vel = HIT[x] ?? (/[1-9]/.test(x) ? +x / 10 : null); if (vel === null) throw new Error(`${where}: "${x}" is not a hit. Use X loud, x normal, o quiet, g ghost, 1 to 9 for exact force, . rest, - hold`);
    out.push({ b: i * size, len: size, vel, ns: [60], holds });
  });
  return out;
});
const readChords = (where, bs, M) => { let held = null; return bs.map((bar) => { const t = bar.split(/\s+/), size = M / t.length, out = []; t.forEach((x, i) => { if (x === '-' || x === '%') { if (held && x === '-' && out.includes(held)) held.len += size; else if (held) out.push((held = { ...held, b: i * size, len: size, tied: x === '-' })); } else if (x === '.') held = null; else out.push((held = { b: i * size, len: size, c: chord(x) })); }); return out; }); };

// ---------- m.walk: a walking bass ----------
// Beat 1 says the chord. The beats between step through its scale. The last beat leans into the next chord from a step or half step away.
function walkBars(bars, count, M, R, { low, high, two, lively, into }) {
  const at = (i) => bars[((i % count) % bars.length + bars.length) % bars.length], all = [];
  for (let i = 0; i < count; i++) for (const c of at(i)) all.push({ bar: i, ...c });
  let prev = 38 + Math.round(R() * 4), dir = 1; const out = Array.from({ length: count }, () => []);
  const near = (p, from) => { let best = null, d = 99; for (let n = low; n <= high; n++) if (pc(n) === p && Math.abs(n - from) + (n < 31 || n > 46 ? 2 : 0) < d) { d = Math.abs(n - from) + (n < 31 || n > 46 ? 2 : 0); best = n; } return best; };
  let first = near(all[0].c.bass, prev);
  all.forEach((q, i) => {
    const nextC = (all[i + 1] || into || all[0]).c, beats = Math.max(1, Math.round(q.len)), tones = q.c.notes, steps = scale(q.c), pool = [];
    for (let n = low; n <= high; n++) if (tones.includes(pc(n)) || steps.includes(pc(n))) pool.push(n);
    if (first > 43) dir = -1; else if (first < 34) dir = 1; else if (R() < 0.35) dir = -dir;
    let goal = near(nextC.bass, first + dir * (nextC.bass === q.c.bass ? 12 : 5)); if (nextC === q.c && beats > 1 && R() < 0.5) goal = near(pc(q.c.root + (tones.includes(pc(q.c.root + 7)) ? 7 : 3)), first + dir * 6);
    let line = [first];
    if (two || beats < 3) { if (beats > 1) { const five = tones.includes(pc(q.c.root + 7)) ? pc(q.c.root + 7) : tones.find((t) => t !== q.c.root) ?? q.c.root; line.push(two && beats > 2 ? near(five, first + dir * 5) : goal + (goal > first ? -1 : 1) * (R() < 0.7 ? 1 : 2)); } }
    else {
      const lead = [goal - 1, goal + 1, ...(steps.includes(pc(goal - 2)) ? [goal - 2] : []), ...(steps.includes(pc(goal + 2)) ? [goal + 2] : []), ...(tones.includes(pc(goal + 7)) && goal + 7 <= high ? [goal + 7] : [])].filter((n) => n >= low && n <= high), middle = beats - 2;
      let least = Infinity, best = null;
      for (let k = 0; k < 160; k++) { // try many lines, keep the one that moves best
        const l = [first]; for (let j = 0; j < middle; j++) l.push(pool[Math.floor(R() * pool.length)]); l.push(lead[Math.floor(R() * lead.length)]);
        let cost = R() * 2.5; for (let j = 1; j <= l.length; j++) { const a = l[j - 1], b = j === l.length ? goal : l[j], d = Math.abs(b - a); cost += d === 0 ? 7 : d <= 2 ? 0.3 : d <= 4 ? 0.8 : d <= 5 ? 1.6 : d <= 7 ? 2.6 : d === 12 ? 4 : 9; if (j > 1 && j < l.length && Math.sign(b - a) !== Math.sign(a - l[j - 2])) cost += 0.7; }
        for (let j = 1; j < l.length - 1; j++) if (!tones.includes(pc(l[j]))) cost += j % 2 === 0 ? 2.6 : 0.7;
        if (new Set(l).size < l.length) cost += 1.5; if (l.at(-1) === goal) cost += 5;
        if (cost < least) { least = cost; best = l; }
      }
      line = best;
    }
    const size = q.len / line.length;
    line.forEach((n, j) => {
      const e = { b: q.b + j * size, len: size * (two ? 0.95 : 0.97), ns: [n], vel: (j === 0 ? 0.78 : j % 2 ? 0.74 : 0.68) }; if (j && Math.abs(n - line[j - 1]) >= 5 && R() < lively * 0.8) e.slide = 1;
      out[q.bar].push(e);
      if (!two && size === 1 && R() < lively * 0.32 && j < line.length - 1) { e.len = 0.5; out[q.bar].push({ b: e.b + 0.5, len: 0.28, ns: [R() < 0.6 ? n : line[j + 1]], vel: 0.32 }); } // a skip: a half-swallowed note before the next beat
      if (two && j === line.length - 1 && size === 2 && R() < lively * 1.6) { const lean = clamp(goal + (n < goal ? -1 : 1), low, high), quick = R() < 0.35; e.len = quick ? 1.4 : 1; out[q.bar].push({ b: e.b + (quick ? 1.5 : 1), len: quick ? 0.4 : 0.9, ns: [lean], vel: quick ? 0.5 : 0.64 }); } // a last step into the next chord
    });
    prev = line.at(-1); first = goal ?? prev;
    if (nextC.bass !== pc(first)) first = near(nextC.bass, first); // it aimed at a fifth: still say the next chord on its first beat
    if (nextC === q.c && pc(goal) !== nextC.bass) first = goal;
  });
  return out;
}

// ---------- m.repeat: the same tune again, not quite the same ----------
function vary(bars, amount, R) {
  const out = bars.map(tokens), isNote = (x) => x && /^\/{0,2}[A-G]/.test(x) && !x.includes('+'), plain = (x) => note(/[A-G][#b]?-?\d/.exec(x)[0]), pool = new Set(bars.join(' ').match(/[A-G][#b]?-?\d/g)?.map((x) => pc(note(x))));
  const moves = [
    (t, i) => { if (isNote(t[i]) && t[i + 1] === '-' && i > 0 && i % 2 === 0) { t[i + 1] = t[i]; t[i] = t[i - 1] === '.' ? '.' : '-'; return true; } },                    // come in late
    (t, i) => { const j = i + 2; if (!isNote(t[i]) || t[i + 1] !== '-' || !isNote(t[j])) return; const a = plain(t[i]), b = plain(t[j]), up = Math.sign(b - a); if (Math.abs(b - a) < 3 || Math.abs(b - a) > 5) return; for (let n = b - up; n !== a; n -= up) if (pool.has(pc(n)) && Math.abs(n - b) <= 2) { t[i + 1] = nameOf(n) + '!6'; return true; } }, // fill a gap with a passing note
    (t, i) => { if (isNote(t[i]) && t[i][0] !== '/' && t[i + 1] === '-') { t[i] = '/' + t[i]; return true; } },                                                              // lean into it
    (t, i) => { if (isNote(t[i]) && isNote(t[i - 1]) && i % 2 === 1 && t[i + 1] !== '-') { t[i] = '-'; return true; } },                                                       // leave one out
    (t, i) => { if (isNote(t[i]) && !t[i].includes('!') && t[i + 1] === '-') { t[i] += R() < 0.5 ? '!6' : '!9'; return true; } },                                            // say it differently
  ];
  let left = Math.max(1, Math.round(amount * bars.length * 2.2));
  for (let k = 0; k < 60 && left; k++) { const b = Math.floor(R() * out.length), t = out[b], i = Math.floor(R() * t.length); if (b === 0 && i < t.length / 2) continue; if (moves[Math.floor(R() * moves.length)](t, i)) left--; } // the opening stays, so you know the tune
  return out.map((t) => t.join(' '));
}
function varyHits(bars, amount, R) { return bars.map((b) => { const t = [...b.replace(/\s/g, '')]; for (let i = 0; i < t.length; i++) if (t[i] === '.' && (t[i - 1] ?? '.') !== 'g' && R() < amount * 0.18) t[i] = 'g'; else if (t[i] === 'x' && R() < amount * 0.12) t[i] = 'o'; return t.join(''); }); }

// ---------- fit: move the tempo a little so the beats meet the picture ----------
function fitTempo({ length, hits = [] }, bpm0, M) {
  if (!(length >= 2)) throw new Error(`fit needs { length } of at least 2 seconds, got ${length}`);
  if (!Array.isArray(hits) || hits.some((h) => !(h >= 0 && h <= length))) throw new Error(`fit.hits should be a list of times in seconds between 0 and ${length}, got ${JSON.stringify(hits)}`);
  let best = null;
  const near = (h, off, beat) => { let win = null; const x = (h - off) / beat; for (const k of [Math.floor(x), Math.ceil(x)]) if (k >= 0) { const d = Math.abs(h - off - k * beat), weak = k % M === 0 ? 0 : M === 4 && k % 4 === 2 ? 0.006 : 0.014; if (!win || d + weak < win.cost) win = { beat: k, off: h - off - k * beat, cost: d + weak }; } return win; };
  const offsets = []; for (let o = 0; o <= 0.3501; o += 0.005) offsets.push(o);
  for (const extra of [[], hits[0] < 1.5 ? [hits[0]] : []]) { // a very early first hit may be out of reach: then the music starts on it
    for (const start of [...offsets, ...extra]) for (let k = -100; k <= 100; k++) {
      const bpm = bpm0 * (1 + k / 1000), beat = 60 / bpm, got = hits.map((h) => near(h, start, beat)); if (got.includes(null)) continue;
      const off = Math.abs(got[0]?.off ?? 0), cost = got.reduce((s, g, i) => s + (g.cost + (Math.abs(g.off) > 0.03 ? 0.1 : 0)) * (i ? 1 : 2.5), 0) + (off > 0.018 ? 5 : 0) + Math.abs(k) * 0.00012 + start * 0.02;
      if (!best || cost < best.cost) best = { cost, bpm, beat, offset: start, off, hits: got.map((g, i) => ({ t: hits[i], beat: g.beat, off: +g.off.toFixed(4) })) };
    }
    if (best && best.off <= 0.018) break;
  }
  if (!best) throw new Error(`fit: could not place a beat on ${hits[0]} s near ${bpm0} bpm. Try another bpm`);
  // The last chord: on the last hit if that leaves a good ending, otherwise the latest strong beat that leaves room to ring.
  const tail = Math.min(2.4, Math.max(1, length * 0.16)), last = best.hits.at(-1), half = M === 4 ? 2 : M;
  let end = Math.floor((length - tail - best.offset) / best.beat / half + 1e-6) * half;
  if (last && last.t <= length - 0.8 && last.t >= length - 4.5 && last.t > length * 0.5) end = last.beat;
  return { ...best, end: Math.max(M === 4 ? 2 : 1, end) };
}
const homeOf = (list) => { // the chord that sounds like home: the one a dominant seventh falls into
  for (let i = list.length - 1; i >= 0; i--) { const a = list[i], b = list[(i + 1) % list.length]; if (a.tones.includes(4) && a.tones.some((t) => t === 10) && pc(b.root - a.root) === 5 && !(b.tones.includes(4) && b.tones.includes(10))) return b; } return list[0];
};

// ---------- mixing helpers ----------
const K = { a: [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585], b: [1, -2, 1, -1.99004745483398, 0.99007225036621] };
export function loudness({ L, R }) { // power of the loudest 100 ms, weighted the way ears hear it
  const n = Math.min(L.length, 2 * SR), W = 2400, sums = [];
  for (const y of [L, R]) { let a1 = 0, a2 = 0, b1 = 0, b2 = 0, sum = 0; const [p0, p1, p2, q1, q2] = K.a, [, , , r1, r2] = K.b; for (let i = 0; i < n; i++) { const v = y[i], o = p0 * v + a1; a1 = p1 * v - q1 * o + a2; a2 = p2 * v - q2 * o; const z = o + b1; b1 = -2 * o - r1 * z + b2; b2 = o - r2 * z; sum += z * z; if (i % W === W - 1 || i === n - 1) { const k = Math.floor(i / W); sums[k] = (sums[k] || 0) + sum; sum = 0; } } }
  let best = 0; for (let i = 0; i < sums.length; i++) best = Math.max(best, sums[i] + (sums[i + 1] || 0)); return best / (2 * W) + 1e-12;
}
function glue({ L, R }, amount, circular) { // a slow, gentle compressor on the whole band, so it breathes together
  if (!amount) return; const n = L.length, B = 32, m = Math.ceil(n / B), e = new Float32Array(m); let all = 0, count = 0;
  for (let i = 0; i < m; i++) { let s = 0; const z = Math.min(n, (i + 1) * B); for (let j = i * B; j < z; j++) s += L[j] * L[j] + R[j] * R[j]; e[i] = s / B; if (s > 1e-7) { all += e[i]; count++; } }
  const line = (all / Math.max(1, count)) * 1.6, up = 1 - Math.exp(-B / (0.022 * SR)), down = 1 - Math.exp(-B / (0.2 * SR)), slope = 0.45 * amount; let env = 0, g0 = 1;
  if (circular) for (let i = Math.max(0, m - 1500); i < m; i++) env += (e[i] - env) * (e[i] > env ? up : down);
  g0 = env > line ? (line / env) ** (slope / 2) : 1;
  for (let i = 0; i < m; i++) { env += (e[i] - env) * (e[i] > env ? up : down); const g = env > line ? (line / env) ** (slope / 2) : 1, z = Math.min(n, (i + 1) * B); for (let j = i * B; j < z; j++) { const v = g0 + ((g - g0) * (j - i * B)) / B; L[j] *= v; R[j] *= v; } g0 = g; }
}
const range = (where, k, v, lo, hi) => { if (v !== undefined && !(typeof v === 'number' && v >= lo && v <= hi)) throw new Error(`${where}: ${k} goes from ${lo} to ${hi}, got ${v}`); };
const ramp = (where, k, v, lo, hi) => { if (v === undefined) return null; const p = Array.isArray(v) ? v : [v, v]; if (p.length !== 2) throw new Error(`${where}: ${k} is a number or [from, to], got [${v}]`); p.forEach((x) => range(where, k, x, lo, hi)); return p; };

// Options every part takes.
//   from, to   first bar and the bar it stops at (from 0, inside a section counted from its start)     gain   decibels, or [from, to] to fade
//   force      multiplies how hard it is played, or [0.5, 1] to build. Changes the tone too             pan    -1 left to 1 right
//   late       seconds behind the beat (0.015 is laid back) or ahead of it (-0.008 pushes)               room   how much goes to the room: 0 dry, 1 normal, 2 far
//   strum      seconds between the notes of a chord                                                     slide, vibrato, swell   the note marks above, for every long note
const PART = ['from', 'to', 'gain', 'force', 'pan', 'late', 'room', 'strum', 'slide', 'vibrato', 'swell'];
const OPTIONS = ['name', 'bpm', 'swing', 'swingOn', 'bars', 'meter', 'seed', 'room', 'level', 'human', 'glue', 'ritard', 'loop', 'fit'];

export function music(options = {}, code) {
  checkOptions('music()', options, OPTIONS);
  if (typeof code !== 'function') throw new Error("music() is written music({ bpm: 100 }, (m) => { m.chords('Gm9 | C13'); m.drums({ kick: 'x...x...' }); })");
  const { name = 'music', bpm: wanted = 100, swing = 0.5, swingOn = 8, bars: asked, meter: M = 4, seed = 1, room = 0.14, level = -16, human = 0.4, glue: sticky = 0.5, ritard = 0, loop = false, fit = null } = options, where = `music "${name}"`;
  range(where, 'bpm', wanted, 30, 300); range(where, 'swing (0.5 is straight, 0.62 a warm swing)', swing, 0.4, 0.8); range(where, 'human (0 a machine, 0.4 a good player, 1 loose)', human, 0, 1); range(where, 'glue', sticky, 0, 1); range(where, 'ritard (bars at the end that slow down)', ritard, 0, 16);
  if (![8, 16].includes(swingOn)) throw new Error(`${where}: swingOn is 8 (jazz) or 16 (hip hop, afro), got ${swingOn}`);
  if (!Number.isInteger(M) || M < 2 || M > 12) throw new Error(`${where}: meter is the beats in a bar, 2 to 12, got ${M}`);
  if (asked !== undefined && !(Number.isInteger(asked) && asked > 0 && asked <= 1000)) throw new Error(`${where}: bars is a whole number above 0, got ${asked}`);
  if (loop && (fit || ritard)) throw new Error(`${where}: loop cannot be used with ${fit ? 'fit' : 'ritard'}, because a loop has no ending`);
  if (fit && ritard) throw new Error(`${where}: fit needs a steady tempo, so leave ritard out`);
  if (fit) checkOptions(`${where} fit`, fit, ['length', 'hits', 'end']);
  const seedNo = typeof seed === 'number' ? seed : hash(seed), found = fit ? fitTempo(fit, wanted, M) : null, bpm = found ? +found.bpm.toFixed(3) : wanted, beat = 60 / bpm, offset = found?.offset ?? 0;
  const recordings = Object.fromEntries(Object.keys(SAMPLED).map((name) => [name, sample(name)]));
  const built = { ...INSTRUMENTS, ...SYNTHS, ...recordings };
  const parts = [], own = { ...built }, levels = { ...LEVEL, ...SYNTH_LEVEL, ...SAMPLE_LEVEL }, sections = []; let section = null, next = 0, helpers = 0;

  // ---------- what the code can write ----------
  const known = (inst) => { if (!Object.hasOwn(own, inst)) throw new Error(`No instrument "${inst}". Use: ${Object.keys(own).join(', ')}`); return own[inst]; };
  const part = (kind, inst, o, more, extra = []) => {
    known(inst); const w = `part "${inst}"`; checkOptions(w, o, [...PART, ...extra]);
    range(w, 'pan', o.pan, -1, 1); range(w, 'late (seconds)', o.late, -0.1, 0.2); range(w, 'room', o.room, 0, 4); range(w, 'strum (seconds)', o.strum, 0, 0.2); range(w, 'slide (semitones)', o.slide, 0, 12); range(w, 'vibrato', o.vibrato, 0, 1); range(w, 'swell', o.swell, -1, 1); range(w, 'from', o.from, 0, 1000);
    if (o.to !== undefined && !(o.to > (o.from || 0))) throw new Error(`${w}: to (${o.to}) must be after from (${o.from || 0})`);
    const base = section?.from ?? 0, stop = section ? base + section.bars : undefined, from = base + (o.from || 0), to = o.to === undefined ? stop : Math.min(base + o.to, stop ?? Infinity);
    parts.push({ kind, inst, o, from, to, gain: ramp(w, 'gain', o.gain, -60, 24), force: ramp(w, 'force', o.force, 0, 2), section, ...more });
  };
  const m = {
    /** A new instrument: m.instrument('bell', (s, n) => { s.ring('bell', { hz: n.hz }) }, -18). The number is how loud it sits (LUFS). */
    instrument: (n, f, lvl = -20) => { if (typeof f !== 'function') throw new Error(`m.instrument('${n}', (s, n) => { ... }) needs a function that plays one note`); own[n] = f; levels[n] = lvl; },
    /** m.chords('Gm9 | C13', { inst: 'felt', rhythm: 'x..x.... | ..x..x..', voices: 4, around: 'D4', open: true, root: true }) */
    chords: (text, o = {}) => {
      const { inst = 'keys', rhythm, around = 'D4', voices = 4, open, root, push = true, ...rest } = o, w = `m.chords("${inst}")`; checkOptions(w, rest, [...PART, 'inst', 'rhythm', 'around', 'voices', 'open', 'root', 'push']); range(w, 'voices', voices, 2, 5);
      const bars = readChords(w, split(w, text), M), hits = rhythm === undefined ? null : readHits(`${w} rhythm`, split(`${w} rhythm`, rhythm), M);
      part('chords', inst, rest, { bars, hits, push, voice: { around: note(around), voices, open, root }, map: bars });
    },
    /** m.line('vibes', '. Bb4 D5 - | C5~ - - -', { late: 0.015, pan: 0.2 }) */
    line: (inst, text, o = {}) => { known(inst); if (own[inst].drum) throw new Error(`"${inst}" is a drum. Write m.drums({ ${inst}: 'x..x..x.' })`); part('line', inst, o, { bars: readLine(`m.line("${inst}")`, split(`m.line("${inst}")`, text), M) }); },
    /** m.bass('G2 - D3 - | C2 - - -', { inst: 'upright' }) */
    bass: (text, { inst = 'bass', ...o } = {}) => { known(inst); part('bass', inst, o, { bars: readLine('m.bass', split('m.bass', text), M) }); },
    /** m.walk('Gm9 | C13 | Fmaj9'): plays a walking bass over the chords, different every time round. two: true plays two notes a bar. lively: 0..1 skips and slides. into: 'Abmaj9' is the chord it should lead to at the end. */
    walk: (text, { inst = 'upright', two = false, lively = 0.3, low = 'E1', high = 'D3', into, ...o } = {}) => {
      checkOptions('m.walk', o, [...PART, 'inst', 'two', 'lively', 'low', 'high', 'into']); range('m.walk', 'lively', lively, 0, 1); if (note(high) - note(low) < 12) throw new Error('m.walk: high must be at least an octave above low');
      const map = readChords('m.walk', split('m.walk', text), M).map((b) => b.length ? b : [{ b: 0, len: M, c: chord('C') }]), R = rng(seedNo * 31 + 977 * ++helpers);
      part('bass', inst, o, { map, make: (count) => walkBars(map, count, M, R, { low: note(low), high: note(high), two, lively, into: into && { c: chord(into) } }), count: map.length });
    },
    /** m.drums({ kick: 'x...o...', hat: 'xoxoxoxo' }, { late: 0.01 }) */
    drums: (kit, o = {}) => {
      if (!kit || typeof kit !== 'object') throw new Error("m.drums is written m.drums({ kick: 'x...', snare: '....x...' })");
      for (const [k, t] of Object.entries(kit)) { known(k); if (built[k] === own[k] && !own[k].drum) throw new Error(`"${k}" plays notes, not drum hits. Write m.line('${k}', 'A1 . . C2'). Drums: ${Object.keys(own).filter((x) => own[x].drum).join(', ')}`); part('drums', k, o, { bars: readHits(`drums "${k}"`, split(`drums "${k}"`, t), M) }); }
    },
    /** m.section('bridge', { bars: 8, gain: -2, force: [0.6, 1] }, () => { ...parts... }): parts inside count bars from the start of the section and stop at its end. Sections follow each other. */
    section: (title, o, f) => {
      if (typeof title !== 'string' || typeof f !== 'function') throw new Error("m.section is written m.section('bridge', { bars: 8 }, () => { m.chords('...') })");
      checkOptions(`m.section("${title}")`, o, ['bars', 'from', 'gain', 'force']); if (!(Number.isInteger(o.bars) && o.bars > 0)) throw new Error(`m.section("${title}") needs { bars: how many }`); if (section) throw new Error(`m.section("${title}") is inside "${section.name}". Close that one first`);
      const w = `m.section("${title}")`; section = { name: title, from: o.from ?? next, bars: o.bars, gain: ramp(w, 'gain', o.gain, -60, 24), force: ramp(w, 'force', o.force, 0, 2) }; sections.push(section);
      try { f(); } finally { next = section.from + section.bars; section = null; }
    },
    /** m.repeat('G4 - Bb4 - | A4 - - .', 3, 0.4): the phrase 3 times as text, a little different each time. { amount: 0.4, last: 'G4 - - -' } also changes how the last one ends. */
    repeat: (phrase, times = 2, change = 0.35) => {
      const o = typeof change === 'object' ? change : { amount: change }; checkOptions('m.repeat', o, ['amount', 'last']); const { amount = 0.35, last } = o; range('m.repeat', 'change', amount, 0, 1);
      if (!Number.isInteger(times) || times < 1 || times > 200) throw new Error(`m.repeat(phrase, times): times is a whole number from 1, got ${times}`);
      const bs = split('m.repeat', phrase), R = rng(seedNo * 17 + 7919 * ++helpers), hits = /^[Xxog\d.\-\s|]+$/.test(phrase), out = [];
      for (let k = 0; k < times; k++) out.push(...(k && amount ? (hits ? varyHits : vary)(bs, amount * (0.7 + 0.3 * k), R) : bs));
      if (last) { const end = split('m.repeat last', last); out.splice(Math.max(0, out.length - end.length), end.length, ...end); }
      return out.join(' | ');
    },
  };
  code(m);
  if (!parts.length) throw new Error(`${name}: no parts. Write m.chords, m.line, m.bass, m.walk or m.drums`);

  // ---------- time ----------
  const natural = Math.max(...parts.map((p) => p.to ?? p.from + (p.count ?? p.bars.length))), endBeat = found ? found.end : null, total = found ? Math.ceil(endBeat / M) : asked || natural, slowFrom = (total - Math.min(ritard, total)) * M, slowLen = Math.max(1e-6, total * M - slowFrom);
  const unit = swingOn === 16 ? 0.5 : 1, swung = (b) => { const x = b / unit, w = Math.floor(x + 1e-6), f = Math.max(0, x - w); return (w + (f <= 0.5 ? f * 2 * swing : swing + (f - 0.5) * 2 * (1 - swing))) * unit; };
  const when = (b) => { const s = swung(b), x = s - slowFrom; return offset + (ritard && x > 0 ? s + (0.45 * x * x) / (2 * slowLen) : s) * beat; };
  const timeOf = (e, b0) => (e.inside ? when(b0) + (when(b0 + e.inside[0]) - when(b0)) * e.inside[1] : when(b0));

  // ---------- which chord is sounding ----------
  const maps = parts.filter((p) => p.map), chordAt = (b) => { const bar = Math.floor(b / M + 1e-6), x = b - bar * M; for (const p of maps) if (bar >= p.from && bar < (p.to ?? Infinity)) { const q = p.map[(bar - p.from) % p.map.length].findLast((y) => y.b <= x + 1e-6); if (q) return q.c; } return null; };

  // ---------- the players: every part becomes a list of things to play ----------
  const plays = [], sway = []; { const R = rng(seedNo ^ 0x5bd1e995); let v = 0; for (let i = 0; i <= total; i++) sway.push((v = 0.75 * v + (R() + R() - 1) * 0.6)); } // the band leans together
  parts.forEach((p, index) => {
    const R = rng(hash(`${seedNo} ${index} ${p.inst}`)), bell = () => R() + R() + R() - 1.5, f = own[p.inst], { o } = p, stop = Math.min(total, p.to ?? total), count = stop - p.from; let driftT = 0, driftV = 0, lastV = null, lastNotes = null, lastC = null, lastPlay = null;
    if (count <= 0) return;
    const bars = p.make ? p.make(count) : p.bars, mid = p.kind === 'line' ? (() => { const a = bars.flat().flatMap((e) => e.ns); return a.reduce((x, y) => x + y, 0) / (a.length || 1); })() : 60;
    const level = (b) => { const u = clamp((b / M - p.from) / ((p.to ?? total) - p.from), 0, 1), x = p.section, su = x ? clamp((b / M - x.from) / x.bars, 0, 1) : 0, at = (v, t, none) => (v ? v[0] + (v[1] - v[0]) * t : none); return { gain: at(p.gain, u, 0) + at(x?.gain, su, 0), force: at(p.force, u, 1) * at(x?.force, su, 1) }; };
    const add = (b, e, ns, c) => {
      driftT = 0.82 * driftT + bell() * 0.55; driftV = 0.8 * driftV + bell() * 0.5;
      const t0 = timeOf(e, b), lean = human * 0.011 * (0.55 * driftT + 0.6 * bell() + 0.45 * sway[Math.min(total, Math.floor(b / M))]) * (p.kind === 'drums' ? 0.6 : 1), x = b % M, pos = (e.inside ? e.inside[1] * e.inside[0] : 0) + x % 1;
      const accent = p.kind === 'drums' ? (e.vel > 0.6 && pos > 0.01 ? -0.07 : x < 0.01 ? 0.04 : 0) + (pos > 0.01 && Math.abs(pos - 0.5) > 0.01 ? -0.05 : 0) : p.kind === 'line' ? clamp((ns.at(-1) - mid) * 0.009, -0.09, 0.09) + (x < 0.01 ? 0.03 : pos > 0.01 ? -0.02 : 0) : 0;
      const { gain, force } = level(b), hit = found?.hits.some((h) => Math.abs(h.beat - b) < 0.01) ? 1.15 : 1;
      let vel = clamp(e.vel * force * hit * (1 + human * (0.17 * driftV + 0.16 * bell() + 1.3 * accent)), 0.03, 1); if (p.kind === 'drums') vel *= 1 + (R() - 0.5) * 0.02;
      const beats = e.len, t1 = e.inside ? t0 + (when(b + e.inside[0]) - when(b)) * (e.len / e.inside[0]) : when(b + beats), long = beats >= 1 && t1 - t0 > 0.45;
      const secs = Math.max(0.05, (t1 - t0) * (e.short ? 0.4 : p.kind === 'line' && !long ? 0.94 : 1)), slide = e.slide ?? (long ? o.slide : 0) ?? 0;
      const strum = o.strum ?? (p.inst === 'guitar' ? 0.013 : 0.0035 + 0.004 * R() * human);
      const play = { p, inst: p.inst, b, t: t0 + (o.late || 0) + lean, plain: t0, secs, vel, ns, gain, slide, vib: e.vib ?? (long ? o.vibrato : undefined), swell: e.swell ?? (long ? o.swell : undefined), chord: c ?? chordAt(b), strum, drum: p.kind === 'drums', R1: R() };
      if (play.swell > 0 && f && built[p.inst] === f && !f.holds) throw new Error(`"${p.inst}" is struck or plucked, so it cannot grow (<). Use: ${Object.keys(own).filter((k) => own[k].holds).join(', ')}`);
      if (e.vib && f && built[p.inst] === f && !f.sings) throw new Error(`"${p.inst}" has no vibrato (~). Use: ${Object.keys(own).filter((k) => own[k].sings).join(', ')}`);
      plays.push(play); lastPlay = play; return play;
    };
    const voice = (c) => { if (c !== lastC) { lastV = voicing(c, lastV && p.voice.root ? lastV.slice(1) : lastV, p.voice); lastC = c; } return lastV; };
    const limit = endBeat ?? total * M;
    for (let bar = p.from; bar < stop; bar++) {
      const b0 = bar * M, row = bars[(bar - p.from) % bars.length];
      if (p.kind !== 'chords') { for (const e of row) { const b = b0 + e.b; if (b >= limit - 1e-6) continue; const q = b + e.len > limit ? { ...e, len: limit - b } : e; lastNotes = e.ns; add(b, q, e.ns); } continue; }
      const here = row, after = bar + 1 < stop ? bars[(bar + 1 - p.from) % bars.length] : null;
      if (!p.hits) { for (const e of here) { const b = b0 + e.b; if (b >= limit - 1e-6) continue; if (e.tied && lastPlay && lastC === e.c && Math.abs(lastPlay.b + lastPlay.beats - b) < 0.01) { lastPlay.beats += e.len; lastPlay.secs = when(Math.min(limit, b + e.len)) - when(lastPlay.b); continue; } const len = Math.min(e.len, limit - b), play = add(b, { len, vel: 0.62 }, voice(e.c), e.c); play.beats = len; } continue; }
      const hs = p.hits[(bar - p.from) % p.hits.length];
      hs.forEach((h, j) => {
        const b = b0 + h.b; if (b >= limit - 1e-6) return;
        let q = here.findLast((x) => x.b <= h.b + 1e-6 && x.b + x.len > h.b + 1e-6); const coming = here.find((x) => x.b > h.b + 1e-6 && x.b - h.b <= 0.5) ?? (M - h.b <= 0.5 && after?.[0]?.b === 0 ? after[0] : null);
        if (coming && p.push && h.b % 1 > 0.01) q = coming; // a chord just before the bar line already belongs to the next bar
        if (!q) return;
        const upto = hs[j + 1]?.b ?? M, len = Math.min(h.holds ? h.len : Math.min((upto - h.b) * 0.8, 2.5), limit - b); add(b, { len, vel: h.vel * 0.85 }, voice(q.c), q.c);
      });
    }
    // fit: everyone lands on one last chord and lets it ring
    if (found && stop * M >= endBeat - 1e-6 && lastPlay) {
      const chords = parts.find((x) => x.map && x.from * M < endBeat && (x.to ?? Infinity) * M >= endBeat), home = fit.end ? chord(fit.end) : chords ? homeOf(chords.map.flat().map((x) => x.c)) : null, ring = Math.max(0.5, (fit.length - when(endBeat)) / beat);
      if (p.kind === 'drums') { if (['kick', 'crash', 'ride'].includes(p.inst)) add(endBeat, { len: 0.25, vel: 0.7 }, [60], home); }
      else if (home) { const near = (ps, from) => { let best = from, d = 99; for (let n = from - 8; n <= from + 8; n++) if (ps.includes(pc(n)) && Math.abs(n - from) < d) { d = Math.abs(n - from); best = n; } return best; }; add(endBeat, { len: ring, vel: p.kind === 'line' ? 0.62 : 0.7 }, p.kind === 'chords' ? voice(home) : p.kind === 'bass' ? [near([home.bass], lastNotes[0])] : [near(home.tones.slice(0, 3).map((x) => pc(x + home.root)), lastNotes.at(-1))], home); }
    }
  });
  if (!plays.length) throw new Error(`${name}: nothing to play in ${total} bars. Check from, to and bars`);
  plays.sort((a, b) => a.t - b.t);
  const hats = plays.filter((x) => x.inst === 'hat' || x.inst === 'hatOpen'); hats.forEach((h, i) => { if (h.inst === 'hatOpen' && hats[i + 1]) h.cut = hats[i + 1].t - h.t; }); // closing the hat stops the open one

  // ---------- render every different note once, then place it everywhere it is played ----------
  const events = [], jobs = new Map(), turn = {}, bag = rng(seedNo + 4242);
  const place = (q, k, t, vel, secs, extra = {}) => {
    const drum = q.drum, takes = drum ? 6 : 2, last = turn[q.inst] ?? 0, take = (turn[q.inst] = (last + 1 + Math.floor(bag() * (takes - 1))) % takes); // never the same take twice running
    const f = own[q.inst], force = Math.max(1, Math.round(vel * 11)) / 11, size = f.long ? secs : drum && q.inst !== 'sweep' && INSTRUMENTS[q.inst] === own[q.inst] ? 0.1 : 1.16 ** Math.round(Math.log(secs) / Math.log(1.16));
    const key = [q.inst, k, f.long ? size : size.toFixed(4), force.toFixed(3), take, extra.slide || 0, extra.vib ?? '', extra.swell ?? ''].join(' '); let job = jobs.get(key);
    if (!job) jobs.set(key, (job = { key, q, n: { hz: hz(k), note: k, secs: size, vel: force, slide: extra.slide || 0, vib: extra.vib, swell: extra.swell, ...(f.sample ? { take } : {}) }, at: [] }));
    job.at.push({ t: loop ? t : Math.max(0, t), g: vel ** 1.25 * db(q.gain + (extra.gain || 0)) * (q.ns.length > 1 ? q.ns.length ** -0.45 : 1), cut: q.cut });
  };
  for (const q of plays) {
    const f = own[q.inst], glides = f.glides, order = q.ns.length > 1 && q.R1 < 0.12 && q.p.kind === 'chords' ? [...q.ns].reverse() : q.ns; // now and then a chord rolls down
    order.forEach((k, i) => {
      const t = q.t + i * q.strum, vel = clamp(q.vel * (q.ns.length > 1 ? (k === q.ns.at(-1) ? 1.06 : 0.95) : 1), 0.03, 1);
      if (q.slide && !glides && !q.drum) place(q, k - 1, t - 0.055, vel * 0.55, 0.06);
      place(q, k, t, vel, q.secs, { slide: glides ? q.slide : 0, vib: q.vib, swell: q.swell });
      const bar = Math.floor(q.b / M + 1e-6); events.push({ t: +(loop ? t : Math.max(0, t)).toFixed(4), secs: +q.secs.toFixed(4), inst: q.inst, note: k, vel: +vel.toFixed(3), bar, beat: +(q.b - bar * M).toFixed(3), chord: q.chord ? q.chord.notes : null, drum: q.drum });
    });
  }
  events.sort((a, b) => a.t - b.t || a.note - b.note);
  const body = found ? Math.round(fit.length * SR) : Math.round(when(total * M) * SR), size = body + 4 * SR, mixed = () => ({ L: new Float32Array(size), R: new Float32Array(size) }), dry = mixed(), send = mixed(); let used = 0;
  for (const { key, q, n, at } of jobs.values()) {
    const s = new Sound(rng(hash(key))); own[q.inst](s, n); if (!s.layers.length) throw new Error(`Instrument "${q.inst}" made no sound for ${JSON.stringify(n)}`);
    const y = bounce(s.layers), base = db(levels[q.inst]) / Math.sqrt(loudness(y)), first = Math.min(0, ...s.layers.map((l) => l.t0)); if (first < 0) throw new Error(`Instrument "${q.inst}" has a layer that starts before 0`);
    for (const { t, g, cut } of at) {
      const o = q.p.o, a = (((o.pan || 0) + 1) * Math.PI) / 4, gl = base * g * Math.cos(a) * Math.SQRT2, gr = base * g * Math.sin(a) * Math.SQRT2, wet = (o.room ?? 1) * ((own[q.inst].sample ? SAMPLE_SEND[q.inst] : SEND[q.inst]) ?? 1), i0 = Math.round(t * SR), stop = cut ? Math.round(cut * SR) : Infinity;
      const len = Math.min(y.L.length, stop + 2400); let fade = 1;
      const wrap = loop && i0 < 0 ? body : 0, from = wrap ? 0 : Math.max(0, -i0), to = wrap ? len : Math.min(len, size - i0), { L: yl, R: yr } = y, { L: dl, R: dr } = dry, { L: sl, R: sr } = send;
      for (let i = from; i < to; i++) { let j = i0 + i; if (j < 0) j += wrap; if (i > stop) fade *= 0.997; const l = yl[i] * gl * fade, r = yr[i] * gr * fade; dl[j] += l; dr[j] += r; sl[j] += l * wet; sr[j] += r * wet; }
      used = Math.max(used, Math.min(size, i0 + len));
    }
  }
  // ---------- the room, then the whole band together ----------
  const cutLow = 1 - Math.exp((-2 * Math.PI * 170) / SR); for (const y of [send.L, send.R]) { let lo = 0; for (let i = 0; i < used; i++) { lo += cutLow * (y[i] - lo); y[i] -= lo; } } // no rumble in the room
  let y = { L: dry.L.subarray(0, used), R: dry.R.subarray(0, used) }; const src = { L: send.L.subarray(0, used), R: send.R.subarray(0, used) }, wet = reverb(src, room);
  if (wet.L !== src.L) { for (const c of ['L', 'R']) { const out = wet[c], d = y[c], x = src[c]; for (let i = 0; i < used; i++) out[i] += d[i] - x[i]; } y = wet; } else y = { L: y.L.slice(), R: y.R.slice() };
  if (loop) { const L = new Float32Array(body), Q = new Float32Array(body); for (let i = 0; i < y.L.length; i++) { L[i % body] += y.L[i]; Q[i % body] += y.R[i]; } y = { L, R: Q }; } // the ringing tail wraps onto the start
  if (found) { const L = new Float32Array(body), Q = new Float32Array(body), out = Math.min(1.2, (fit.length - when(endBeat)) * 0.6) * SR; for (let i = 0; i < body && i < y.L.length; i++) { const v = Math.min(1, (body - 1 - i) / out) ** 1.5; L[i] = y.L[i] * v; Q[i] = y.R[i] * v; } y = { L, R: Q }; }
  glue(y, sticky, loop);
  const clip = { kind: 'music', ...finish(name, y, { level, meter: 'whole', loop, trim: !loop && !found }), bpm, swing, bars: total, beat, loop, options, events, with: (more) => music({ ...options, ...more }, code) };
  if (sections.length) clip.sections = sections.filter((x) => x.from < total).map((x) => ({ name: x.name, from: x.from, bars: x.bars, t: +when(x.from * M).toFixed(3) }));
  if (found) clip.fit = { bpm, offset: +offset.toFixed(3), end: +when(endBeat).toFixed(3), hits: found.hits };
  return clip;
}
