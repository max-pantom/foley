// report(clip): the agent cannot hear, so this tells it what it made and what to fix. Pure maths, browser safe.
import { SR, NAME, db, toDb } from './dsp.js';
import { CHORD, chord as readChord } from './music.js';
import { kWeight, onset, onPhone, brightness, spectra, PHONE_HZ } from './measure.js';

/** Where each note starts to apply. A false note makes an agent ruin a good sound, so these lean towards silence. */
export const LIMITS = {
  phone: 13,       // dB quieter above 260 Hz
  masked: 0.11,    // share of the effect's own loudness that still gets through the music
  under: 20,       // or this many LU below the music around it
  busy: 1.6,       // effects per second
  double: 0.08,    // seconds between two of the same sound
  clash: 1.05,     // beats
  squashed: 3,     // dB of limiting...
  squashedFor: 0.04, // ...held this many seconds. Shorter dips on one click cannot be heard
  quiet: 3,        // LU under the target
  late: 0.03,      // seconds
  dead: 6,         // seconds of silence in the middle or at the end
};
const TARGET = -16, BLOCK = SR / 100, FLOOR = -120; // LUFS, and 10 ms of samples
const round = (x, p = 1) => +x.toFixed(p);
const LU = (power) => Math.max(FLOOR, -0.691 + 10 * Math.log10(power + 1e-12));
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const secs = (t) => `${t.toFixed(2)} s`;

const WORDS = [[250, 'deep'], [700, 'dark'], [1800, 'warm'], [4000, 'clear'], [7500, 'bright'], [Infinity, 'sharp']];
const wordFor = (hz) => WORDS.find(([top]) => hz < top)[1];

// ---------- one clip, measured in 10 ms blocks ----------
const slice = ({ L, R }, from, to) => ({ L: L.subarray(from, to), R: R.subarray(from, to) });
const blocks = (y) => { const out = new Float64Array(Math.ceil(y.length / BLOCK)); for (let b = 0, i = 0; b < out.length; b++) { let s = 0; for (const end = Math.min(y.length, i + BLOCK); i < end; i++) s += y[i] * y[i]; out[b] = s / BLOCK; } return out; };
const add = (a, b, ga = 1, gb = 1) => a.map((x, i) => x * ga * ga + b[i] * gb * gb);
const loudestIn = (e, size = 10) => { let sum = 0, top = 0; for (let i = 0; i < e.length; i++) { sum += e[i] - (i >= size ? e[i - size] : 0); if (sum > top) top = sum; } return LU(top / size); };
const gated = (e) => { // the LUFS sum, from blocks
  const w = []; for (let i = 0; i === 0 || i + 40 <= e.length; i += 10) { let s = 0; for (let j = i; j < Math.min(e.length, i + 40); j++) s += e[j]; w.push(s / 40); }
  const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1), on = w.filter((p) => LU(p) > -70), gate = LU(mean(on)) - 10; return LU(mean(on.filter((p) => LU(p) > gate)));
};
const reader = () => { // the same clip placed ten times is measured once
  const seen = new Map();
  return (clip, from, to) => {
    const key = `${from} ${to}`, had = seen.get(clip)?.[key]; if (had) return had;
    const part = slice(clip, from, to), k = { L: kWeight(part.L), R: kWeight(part.R) }, p = onPhone(k), m = { kL: blocks(k.L), kR: blocks(k.R), pL: blocks(p.L), pR: blocks(p.R) };
    m.all = add(m.kL, m.kR); const top = m.all.reduce((a, x) => Math.max(a, x), 0);
    let end = m.all.length; while (end > 1 && m.all[end - 1] < top * 1e-4) end--; // 40 dB down: gone
    m.end = Math.min((end * BLOCK) / SR, part.L.length / SR); m.onset = onset(part); m.first = m.all.findIndex((x) => x >= top * 1e-4) / 100; m.sharp = sharpStart(part, m.onset) && m.end - m.onset < 3; // a bed of crickets has no moment to line up
     m.hz = brightness(part, { from: Math.min(m.onset, Math.max(0, m.end - 0.02)), secs: Math.max(0.02, m.end - m.onset) });
    seen.set(clip, { ...seen.get(clip), [key]: m }); return m;
  };
};
// Does it start with an edge, or swell up? A whoosh that grows is not late, it is growing.
function sharpStart({ L, R }, at) {
  const w = SR / 200, e = []; for (let i = Math.max(0, Math.round((at - 0.01) * SR)); i + w <= L.length; i += w) { let s = 0; for (let j = i; j < i + w; j++) s += L[j] ** 2 + R[j] ** 2; e.push(s); }
  let top = 0; for (const x of e) if (x > top) top = x; return e.findIndex((x) => x > top / 4) <= 6; // within 6 dB of its peak in 30 ms
}

// ---------- lost under the music? ----------
const EDGES = [0, 100, 200, 300, 400, 510, 630, 770, 920, 1080, 1270, 1480, 1720, 2000, 2320, 2700, 3150, 3700, 4400, 5300, 6400, 7700, 9500, 12000, 15500, 20000]; // the ear's own bands
const EAR = EDGES.slice(1).map((hi, i) => { const f = (hi + EDGES[i]) / 2 / 1000, dbs = -3.64 * f ** -0.8 + 6.5 * Math.exp(-0.6 * (f - 3.3) ** 2) - 0.001 * f ** 4; return 10 ** (Math.max(-40, dbs) / 10); }); // how well the ear hears each band
const bandsOf = (p, hz) => { const out = new Float64Array(EAR.length); for (let k = 1, b = 0; k < p.length; k++) { while (b < EAR.length && k * hz >= EDGES[b + 1]) b++; if (b === EAR.length) break; out[b] += p[k] * EAR[b]; } return out; };
/** How much of a cue gets through the music, 0 to 1, given the bands of both at the same moments. */
const throughMusic = (frames, lift = 0) => {
  const g = db(lift) ** 2, share = frames.map(({ c, m }) => { let heard = 0, alone = 0; const haze = m.reduce((s, x) => s + x, 0) / 1000; for (let b = 0; b < c.length; b++) { const x = c[b] * g, y = m[b] + haze; heard += (x + y) ** 0.3 - y ** 0.3; alone += x ** 0.3; } return [heard, alone]; });
  const runs = share.map((_, i) => share.slice(i, i + 5).reduce((s, x) => [s[0] + x[0], s[1] + x[1]], [0, 0])), top = Math.max(...runs.map((x) => x[1])); // 50 ms at a time
  return Math.max(...runs.filter((x) => x[1] >= top * 0.5).map((x) => x[0] / (x[1] + 1e-15))); // the clearest of its louder moments
};
function maskFrames(cue, music) {
  const read = spectra(1024), frames = [], from = Math.max(cue.heard, 0), secs = Math.min(1.2, cue.ends - from), i0 = Math.round(cue.start * SR), gL = db(cue.gain) * Math.min(1, 1 - cue.pan), gR = db(cue.gain) * Math.min(1, 1 + cue.pan);
  const hop = Math.max(512, (secs * SR) / 60), one = { L: cue.clip.L, R: cue.clip.R }, side = (gL * gL + gR * gR) / 2;
  for (let i = from * SR + 256; i < (from + secs) * SR || !frames.length; i += hop) {
    const c = bandsOf(read(one, i - i0), read.hz).map((x) => x * side), q = bandsOf(read(music, i), read.hz), m = q.map((x, b) => Math.max(x, (q[b - 1] || 0) * 0.08, (q[b - 2] || 0) * 0.01, (q[b + 1] || 0) * 0.01) + 1e-12); // loud bands cover their neighbours, mostly upwards
    frames.push({ c, m });
  }
  return frames;
}

// ---------- notes that fight the chord ----------
const FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
const pc = (n) => ((Math.round(n) % 12) + 12) % 12, setOf = (pcs, root) => [...new Set(pcs.map((p) => pc(p - root)))].sort((a, b) => a - b).join();
const endingOf = (pcs) => { const want = setOf(pcs, pcs[0]); return Object.keys(CHORD).find((k) => setOf(CHORD[k], 0) === want || setOf(readChord(`C${k}`).notes || [], 0) === want); };
const chordName = (pcs) => { // back from pitch classes to the name the agent wrote: Gm9, or C/E when the last one is a bass note
  const root = FLAT[pc(pcs[0])], whole = endingOf(pcs), upper = whole === undefined ? endingOf(pcs.slice(0, -1)) : undefined;
  return whole !== undefined ? root + whole : upper !== undefined ? `${root}${upper}/${FLAT[pc(pcs.at(-1))]}` : `the chord ${pcs.map((p) => FLAT[pc(p)]).join(' ')}`;
};
/** Can this pitch rest on this chord? Chord tones and the usual tensions can. chord: pitch classes, root first. */
export function fits(note, chord, { low = false } = {}) {
  const tones = new Set(chord.map((p) => pc(p - chord[0]))), k = pc(note - chord[0]), has = (x) => tones.has(x);
  if (has(k) || k === 0) return true;
  if (low && (k === 5 || k === 7)) return true; // a bass may sit on the fourth or fifth: slash chords and pedals
  const major = has(4), minor = has(3) && !major, seventh = has(10);
  if (minor && has(6) && has(9)) return [2, 5, 8, 11].includes(k);                       // diminished: a step above any chord tone
  if (minor && has(6)) return [2, 5, 8].includes(k);                                      // half diminished: 9, 11, b13
  if (minor) return [2, 5, 7, 9, 10].includes(k) || (k === 8 && !has(9)) || (k === 11 && !seventh); // 9, 11, 13, and the minor sixth of a plain minor key
  if (major && seventh) return [2, 6, 7, 9].includes(k) ? !(k === 2 && has(1)) : k === 3 || (k === 1 && !has(2)) || (k === 8 && !has(9)); // dominant: 9, #11, 13, #9, and b9 or b13 when the natural one is not in the chord
  if (major) return [2, 6, 7, 9, 11].includes(k) || (k === 10 && !has(11));               // major: 9, #11, 6, major 7. The plain fourth, b9 and b3 fight
  return ![1, 6].includes(k);                                                             // sus and open chords take almost anything
}
/** Held notes outside the chord, repeats of the same bar folded together: [{ t, secs, inst, note, chord, count }] */
export function clashes(music, { from = 0, to = Infinity } = {}) {
  const spelled = (e) => (typeof e.chord === 'string' ? { ...e, chord: readChord(e.chord).notes } : e); // jam() names its chords, music() gives the notes
  const events = (music.events || []).filter((e) => Number.isFinite(e.t) && e.secs > 0).map(spelled), beat = music.beat || 60 / (music.bpm || 100), changes = [], found = new Map();
  for (const e of [...events].sort((a, b) => a.t - b.t)) if (e.chord !== undefined && e.chord?.join() !== changes.at(-1)?.chord?.join()) changes.push({ t: e.t, chord: e.chord });
  for (const e of events) {
    if (e.drum || !Number.isFinite(e.note) || !e.chord?.length || e.t < from - 0.02 || e.t >= to || e.secs <= beat * LIMITS.clash) continue;
    const end = Math.min(e.t + e.secs, to), over = [{ t: e.t, chord: e.chord }, ...changes.filter((c) => c.t > e.t + 0.03 && c.t < end - 0.03)], low = e.inst === 'bass' || e.note < 48;
    if (over.length > 2) continue; // one note held through several chords is a pedal, and meant
    let run = 0, worst = null; // the longest stretch that clashes without a break, so an early or a resolving note is fine
    over.forEach((c, i) => { const stop = over[i + 1]?.t ?? end; if (!c.chord?.length || fits(e.note, c.chord, { low })) run = 0; else { run += stop - c.t; if (run > beat * LIMITS.clash && run > (worst?.secs || 0)) worst = { secs: run, chord: c.chord }; } });
    if (!worst) continue;
    const key = `${e.inst} ${e.note} ${worst.chord.join()}`, had = found.get(key); if (had) had.count++; else found.set(key, { t: e.t, inst: e.inst, note: e.note, bar: e.bar, ...worst, count: 1 });
  }
  return [...found.values()].sort((a, b) => a.t - b.t);
}
const noteName = (n) => FLAT[pc(n)] + (Math.floor(Math.round(n) / 12) - 1);
const bothNames = (n) => { const i = pc(n), flat = noteName(n); return FLAT[i].length > 1 ? `${FLAT[i - 1]}#${flat.slice(2)} (${flat})` : flat; }; // the agent may have written either
function clashNotes(clip, { offset = 0, length = Infinity, cue, name } = {}) {
  const all = clashes(clip, { from: -offset, to: length - offset }), beat = clip.beat || 60 / (clip.bpm || 100);
  const out = all.slice(0, 5).map((c) => {
    const near = [-1, 1, -2, 2, 3, -3].filter((d) => c.chord.some((p) => pc(c.note + d - p) === 0)).slice(0, 2).map((d) => noteName(c.note + d));
    return { code: 'clash', ...(cue === undefined ? {} : { cue }), at: round(offset + c.t, 2), message: `${name}: ${bothNames(c.note)} in "${c.inst}" is held ${round(c.secs / beat)} beats against ${chordName(c.chord)}${c.count > 1 ? `, ${c.count} times` : ''}`, fix: `Change it to ${near.join(' or ')}, or let it move on within one beat. If the tune is right, change the chord under it instead` };
  });
  if (all.length > 5) out.push({ ...out[4], at: round(offset + all[5].t, 2), message: `${name}: ${all.length - 5} more held notes are outside their chord`, fix: 'Check that the tune and the chords are in the same key and start in the same bar' });
  return out;
}

// ---------- the whole clip ----------
const PARTS = [['bass', 20, 200, -4], ['middle', 200, 2000, -4], ['upper middle', 2000, 6000, -14], ['top', 6000, 20000, -20]]; // Hz, and the dB share each has in an ordinary mix
function balance(clip) {
  const read = spectra(4096), sum = PARTS.map(() => 1e-15), n = clip.L.length, looks = Math.min(160, Math.max(1, Math.floor(n / 2048)));
  for (let i = 0; i < looks; i++) { const p = read(clip, ((i + 0.5) * n) / looks); PARTS.forEach(([, a, b], j) => { for (let k = Math.ceil(a / read.hz); k < Math.min(p.length, b / read.hz); k++) sum[j] += p[k]; }); }
  const all = sum.reduce((a, b) => a + b, 0), share = sum.map((x) => Math.max(-60, 10 * Math.log10(x / all))), off = share.map((x, j) => x - PARTS[j][3]), said = [];
  off.forEach((d, j) => { const name = PARTS[j][0]; if (d > 8 && j > 1) said.push(`strong ${name}`); else if (d < -18) said.push(`almost no ${name}`); else if (d < -9) said.push(`light ${name}`); });
  const words = said.length ? said.join(', ') : 'even from bass to top';
  return { words, bands: Object.fromEntries(PARTS.map(([name], j) => [name, round(share[j])])) };
}
function silences(clip) { // stretches of 0.2 s or more below -60 dB
  const l = blocks(clip.L), r = blocks(clip.R), n = l.length, out = []; let from = -1;
  for (let i = 0; i <= n; i++) { const off = i < n && l[i] + r[i] < 2e-6; if (off && from < 0) from = i; if (!off && from >= 0) { if (i - from >= 20) out.push({ from: from / 100, secs: (i - from) / 100 }); from = -1; } }
  return out;
}
function limiting(clip) { // compare what went into the limiter with what came out
  if (!clip.stems || !clip.squash) return null;
  const { sound: s, music: m } = clip.stems, g = db(clip.gain), size = SR / 200, n = clip.L.length; let most = 0, at = 0, run = 0, held = 0;
  for (let i = 0; i + size <= n; i += size) {
    let a = 0, b = 0; for (let j = i; j < i + size; j++) { const x = s.L[j] + m.L[j], y = s.R[j] + m.R[j]; a += x * x + y * y; b += clip.L[j] ** 2 + clip.R[j] ** 2; }
    const cut = a * g * g > 1e-4 ? toDb(Math.sqrt((a * g * g) / (b + 1e-15))) : 0;
    if (cut > most) { most = cut; at = i / SR; } run = cut >= LIMITS.squashed ? run + 1 : 0; if (run / 200 > held) held = run / 200;
  }
  return { at, held };
}

// ---------- cues ----------
const peakOf = ({ L, R }, gain) => { let top = 0; for (const y of [L, R]) for (let i = 0; i < y.length; i++) { const a = Math.abs(y[i]); if (a > top) top = a; } return toDb(top) + gain; };
function readCue(q, clip, read) {
  const length = clip.L.length / SR, gain = q.gain || 0, pan = q.pan || 0, base = { index: q.index, name: q.name, kind: q.kind, at: q.at, start: round(q.start, 3) };
  const from = Math.max(0, Math.round(-q.start * SR)), to = Math.min(q.clip.L.length, Math.round((length - q.start) * SR));
  if (q.mute || to - from < 48) return { row: { ...base, heard: null, seconds: q.clip.seconds, lasts: 0, loudness: null, phone: null, brightness: null, word: null, muted: !!q.mute, outside: !q.mute, notes: [] } };
  const m = read(q.clip, from, to), gL = Math.min(1, 1 - pan), gR = Math.min(1, 1 + pan), level = q.kind === 'music' ? gated : loudestIn, trim = gain + (clip.gain || 0);
  const k = add(m.kL, m.kR, gL, gR), full = level(k), phone = level(add(m.pL, m.pR, gL, gR)), t0 = q.start + from / SR;
  const row = { ...base, heard: round(t0 + m.onset, 3), seconds: q.clip.seconds, lasts: round(Math.max(0.01, m.end - m.onset), 2), loudness: round(Math.max(FLOOR, full + trim)), phone: round(phone - full), brightness: Math.round(m.hz), word: wordFor(m.hz), muted: false, notes: [] };
  return { row, m, k, full, clip: q.clip, start: q.start, heard: t0 + m.onset, ends: Math.min(length, t0 + m.end), gain, pan, trim, cut: to < q.clip.L.length, options: q.options || {}, base: q.base || q.clip, peak: q.clip.peak !== undefined ? q.clip.peak + gain : peakOf(q.clip, gain) };
}

const brighter = (c) => ({ bright: round(Math.min(1, (c.options.bright || 0) + 0.4)) });
const show = (o) => `{ ${Object.entries(o).map(([k, v]) => `${k}: ${v}`).join(', ')} }`;

function checkScene(clip, cues, sum) {
  const notes = [], length = sum.duration, note = (code, c, at, message, fix) => { notes.push({ code, ...(c ? { cue: c.row.index } : {}), ...(at === null ? {} : { at: round(at, 2) }), message, fix }); };
  const live = cues.filter((c) => c.m), effects = live.filter((c) => c.row.kind === 'sound'), beds = live.filter((c) => c.row.kind === 'music'), id = (c) => `cue ${c.row.index + 1} "${c.row.name}"`;
  for (const { row } of cues) if (row.outside) note('outside', { row }, row.at, `cue ${row.index + 1} "${row.name}" is ${row.start >= length - 0.01 ? `placed at ${secs(row.at)}, after the clip ends at ${secs(length)}` : 'over before the clip starts'}, so it is never heard`, row.start >= length - 0.01 ? `Move it earlier, or make the scene longer: scene({ length: ${Math.ceil(row.at + Math.min(3, row.seconds))} }, ...)` : 'Give it a later start time');

  for (const c of effects) {
    const { row, m } = c;
    if (row.phone < -LIMITS.phone && !effects.some((o) => o !== c && Math.abs(o.heard - c.heard) < 0.08 && o.row.loudness + o.row.phone > row.loudness - 10)) // a sub layer under a hit that phones do play is fine
      note('phone', c, row.heard, `${id(c)} nearly disappears on a phone: ${round(-row.phone)} dB quieter above ${PHONE_HZ} Hz`, `Add something higher to the sound, such as s.click(800, 6000).gain(-8) or s.noise(0.2).band(1200).fade().gain(-8), or put .drive(3) on the low layer. ${show(brighter(c))} on the cue helps a little`);
    if (c.options.hit === undefined && m.onset > LIMITS.late && m.sharp && row.start >= 0) { const hit = round(m.onset / (c.clip.time || 1), 3); note('late', c, row.at, m.onset - m.first > 0.03 ? `${id(c)} starts softly at ${secs(row.at)} and its main hit only lands at ${secs(row.heard)}` : `${id(c)} is placed at ${secs(row.at)} but first heard at ${secs(row.heard)}`, `Add { hit: ${hit} } to the cue so that moment lands on ${secs(row.at)}${m.onset - m.first > 0.03 ? '. If the soft start is what should line up, write { hit: 0 }' : ', or take the empty start out of the sound'}`); }
  }
  // lost under the music
  const music = clip.stems?.music;
  const bed = music && beds.length && effects.length ? add(blocks(kWeight(music.L)), blocks(kWeight(music.R))) : null;
  if (bed) for (const c of effects) {
    const i = Math.max(0, Math.round(c.heard * 100) - 30), frames = maskFrames(c, music), under = loudestIn(bed.slice(i, i + 100), 40) - (c.full + c.gain), clear = (d, spare = 0) => throughMusic(frames, d) >= LIMITS.masked + spare && under - d <= LIMITS.under - spare * 50;
    c.row.through = round(Math.min(1, throughMusic(frames)), 2);
    if (clear(0)) continue;
    const lift = [2, 3, 4, 5, 6, 8, 10, 12].find((d) => clear(d, 0.04)), drop = Math.max(3, Math.round(lift || 12)), up = c.peak + clip.gain > -3 ? `Turn the music down by ${drop} dB. This cue is already as tall as it can get, so raising it would only squash the clip` : lift && lift <= 6 ? `Raise it: { gain: ${round(c.gain + lift)} }` : `It needs a lot more level: try { gain: ${round(c.gain + 6)} } and turn the music down by ${Math.max(3, (lift || 14) - 6)} dB`;
    note('masked', c, c.row.heard, `${id(c)} may be lost under the music: ${under > LIMITS.under ? `it is ${Math.round(under)} dB quieter than the music there` : 'the music covers the same frequencies at that moment'}`, `${up}. Or move it out of the way with ${show(brighter(c))}, or dip the music more with scene({ duck: 8 })`);
  }
  // too many, or twice
  const starts = effects.map((c) => c.heard).sort((a, b) => a - b), moments = starts.filter((t, i) => !i || t - starts[i - 1] > 0.05).length;
  if (moments > 3 && moments / length > LIMITS.busy) note('busy', null, null, `${plural(effects.length, 'effect')} in ${round(length)} s is ${round(effects.length / length)} per second. More than ${LIMITS.busy} tires the ear and nothing stands out`, `Keep the ${Math.max(1, Math.floor(length))} or so that matter most and add { mute: true } to the rest. Fades and slow movement can stay silent`);
  const groups = [], byStart = [...effects].sort((a, b) => a.start - b.start);
  for (const c of byStart) { const g = groups.findLast((x) => { const o = x.at(-1); return (o.base === c.base || (o.base.name === c.base.name && o.row.name === c.row.name)) && c.start - o.start < LIMITS.double - 1e-6; }); if (g) g.push(c); else groups.push([c]); }
  for (const g of groups) if (g.length > 1) note('double', g[1], g[1].row.at, `${g.length === 2 ? `${id(g[0])} and ${id(g[1])} are` : `cues ${g.map((c) => c.row.index + 1).join(', ')} are ${g.length} of`} the same sound, ${g.length === 2 ? `${Math.round((g[1].start - g[0].start) * 1000)} ms apart` : 'each within 80 ms of the last'}. That sounds like a mistake`, g.length === 2 ? 'Remove one, or move it at least 0.1 s away. For a deliberate double hit, write both hits inside one sound with { at: 0.06 }' : 'Write the run as one sound with s.grains(count, seconds, ...) and place it once');
  // the end
  for (const c of live) if (c.cut) {
    const bar = (c.clip.options?.meter || 4) * (c.clip.beat || 0), last = c.k.slice(Math.max(0, c.k.length - 30), Math.max(1, c.k.length - 10)), still = loudestIn(last, last.length), rest = c.clip.seconds - (length - c.start), tune = c.clip.kind === 'music' && c.clip.bars && c.clip.beat ? c.start + (c.clip.fit ? c.clip.seconds : c.clip.bars * bar) - length : null, quiet = (tune !== null && tune < 0.3) || still < (c.row.kind === 'music' ? gated(c.k) - 12 : loudestIn(c.k) - 20);
    if (quiet || rest < 0.15 || c.clip.loop || still + c.trim < -50) continue; // only a tail is lost
    const bars = c.clip.kind === 'music' && c.clip.beat ? Math.floor((length - c.start - 0.5) / bar) : 0;
    note('cut-off', c, c.row.at, `${id(c)} is still sounding when the clip ends at ${secs(length)}, with ${secs(rest)} left to play`, c.row.kind === 'music' ? `${bars > 0 ? `Let the music finish: music({ bars: ${bars} }) ends in time, or f` : 'F'}it it with music({ fit: { length: ${round(length - c.start, 2)} } }), or end the scene at ${secs(Math.ceil((c.start + c.clip.seconds) * 10) / 10)}` : `Move it earlier, shorten it with { long: ${round(Math.max(0.1, ((length - c.start) / c.clip.seconds) * (c.options.long || 1)), 2)} }, or make the scene ${secs(Math.ceil((c.start + c.clip.seconds) * 10) / 10)} long`);
  }
  // the limiter
  const lim = limiting(clip), capped = clip.squash >= 3.8, short = TARGET - clip.level;
  if (lim) sum.squashAt = round(lim.at, 2);
  if (lim && clip.squash >= LIMITS.squashed) {
    const by = [...live].sort((a, b) => b.peak - a.peak), near = live.filter((c) => c.start <= lim.at + 0.02 && c.ends > lim.at - 0.02).sort((a, b) => b.peak - a.peak)[0] || by[0], next = by.find((c) => c !== near && c.base !== near.base), lead = next ? near.peak - next.peak : 0; // same sound elsewhere needs the same change
    const down = round(near.gain - Math.max(2, Math.min(6, Math.round(Math.max(clip.squash - 1, Math.min(short, lead)))))), low = short > LIMITS.quiet && capped;
    if (lim.held >= LIMITS.squashedFor) note('squashed', near, lim.at, `the loudest moment is being squashed: the limiter takes off ${clip.squash} dB at ${secs(lim.at)}, where ${id(near)} plays${low ? `. It also holds the whole clip down at ${clip.level} LUFS` : ''}`, `Turn that cue down: { gain: ${down} }, or make it less spiky with { soft: 0.4 }`);
    else if (low && (beds.length || lead >= 4)) note('quiet', near, lim.at, `the clip ends up at ${clip.level} LUFS, ${round(short)} below the usual ${TARGET}: the peak of ${id(near)} at ${secs(lim.at)} leaves no room to turn it up`, `Turn that cue down: { gain: ${down} }, or round its peak off with { soft: 0.4 }. Everything else then comes up`);
  }
  for (const c of beds) notes.push(...clashNotes(c.clip, { offset: c.start, length, cue: c.row.index, name: id(c) }));
  const gap = sum.silences.filter((s) => s.from > 0.05).sort((a, b) => b.secs - a.secs)[0];
  if (gap && live.length && gap.secs >= LIMITS.dead && gap.secs > length / 2) { const end = gap.from + gap.secs >= length - 0.05; note('dead', null, gap.from, `nothing is heard for ${round(gap.secs)} s from ${secs(gap.from)}${end ? ' to the end' : ''}`, end ? `If the picture is over by then, set scene({ length: ${Math.ceil(gap.from + 0.5)} }). If not, a quiet bed of music or air fills it` : 'If something moves there, give it a sound, or lay a quiet bed of music or air under the clip'); }
  return notes;
}
function checkOne(clip, c, { cue, inKit } = {}) { // a sound or a tune on its own
  const notes = [], tag = cue === undefined ? {} : { cue }, name = `"${clip.name}"`;
  if (c.m && clip.kind !== 'music') {
    if (c.row.phone < -LIMITS.phone) notes.push({ code: 'phone', ...tag, message: `${name} nearly disappears on a phone: ${round(-c.row.phone)} dB quieter above ${PHONE_HZ} Hz`, fix: 'Add something higher, such as s.click(800, 6000).gain(-8) or s.noise(0.2).band(1200).fade().gain(-8), or put .drive(3) on the low layer' });
    if (c.m.onset > LIMITS.late && c.m.first > LIMITS.late - 0.01 && c.m.sharp) notes.push({ code: 'late', ...tag, at: round(c.m.onset, 3), message: `${name} is first heard ${Math.round(c.m.onset * 1000)} ms after it starts`, fix: inKit ? 'A game sound must answer at once: start the first layer at 0' : `Start the first layer at 0, or place it with { hit: ${round(c.m.onset / (clip.time || 1), 3)} }` });
  }
  if (clip.kind === 'music') {
    if (clip.squash >= 3.8) notes.push({ code: 'squashed', ...tag, message: `${name}: the loudest hits are being squashed by ${clip.squash} dB`, fix: clip.query ? 'Turn the drum parts down with .gain(-3), or lower the whole tune with jam({ level: -19 })' : 'Turn the drums down with { gain: -3 } in m.drums, or lower the whole tune with music({ level: -19 })' });
    notes.push(...clashNotes(clip, { cue, name }));
  }
  return notes;
}

/** report(clip or kit) -> { kind, name, summary, cues, notes, text }. */
export function report(clip) {
  if (clip?.kind === 'kit') return kitReport(clip);
  if (!clip?.L?.length || !clip?.R?.length) throw new Error('report() needs a clip from sound(), music(), scene() or mix(), or a kit from kit()');
  const read = reader(), duration = clip.L.length / SR, quietBits = silences(clip), list = clip.cues || [{ index: 0, name: clip.name, kind: clip.kind === 'music' ? 'music' : 'sound', at: 0, start: 0, clip, base: clip, gain: 0, pan: 0, options: { hit: 0 } }];
  const placed = clip.cues ? clip : { ...clip, gain: 0 }, cues = list.map((q) => readCue(q, placed, read)), rows = cues.map((c) => c.row), longest = quietBits.reduce((a, b) => (b.secs > a.secs ? b : a), { from: 0, secs: 0 }), effects = rows.filter((r) => r.kind === 'sound' && !r.muted && !r.outside).length;
  const summary = { duration: round(duration, 2), lufs: clip.level, truePeak: clip.peak, squash: clip.squash, squashAt: null, effects, music: rows.filter((r) => r.kind === 'music' && !r.muted && !r.outside).length, muted: rows.filter((r) => r.muted).length, effectsPerSecond: clip.cues ? round(effects / duration, 2) : null, longestSilence: { from: round(longest.from, 2), secs: round(longest.secs, 2) }, balance: balance(clip) };
  const notes = clip.cues ? checkScene(clip, cues, Object.defineProperty(summary, 'silences', { value: quietBits })) : checkOne(clip, cues[0]);
  summary.measurements = measureClip(clip);
  notes.push(...mixNotes(clip, summary.measurements));
  for (const n of notes) { const row = n.cue === undefined ? (clip.cues ? null : rows[0]) : rows.find((r) => r.index === n.cue); if (row && !row.notes.includes(n.code)) row.notes.push(n.code); }
  const out = { kind: clip.kind, name: clip.name, summary, cues: rows, notes }; return { ...out, text: write(out) };
}
function kitReport(kit) {
  const read = reader(), cues = [], notes = []; let index = 0;
  for (const [name, { takes, make }] of Object.entries(kit.sounds)) {
    const clip = make(1), c = readCue({ index, name, kind: clip.kind === 'music' ? 'music' : 'sound', at: 0, start: 0, clip, gain: 0, pan: 0 }, { ...clip, gain: 0 }, read), mine = checkOne({ ...clip, name }, c, { cue: index, inKit: true });
    c.row.takes = takes; c.row.loop = !!clip.loop; c.row.notes = [...new Set(mine.map((n) => n.code))]; cues.push(c.row); notes.push(...mine); index++;
  }
  const summary = { sounds: cues.length, takes: cues.reduce((s, c) => s + c.takes, 0), effects: cues.filter((c) => c.kind === 'sound').length, music: cues.filter((c) => c.kind === 'music').length }, out = { kind: 'kit', name: 'kit', summary, cues, notes }; return { ...out, text: write(out) };
}

// ---------- the words ----------
const table = (rows, left) => { const wide = rows[0].map((_, i) => Math.max(...rows.map((r) => r[i].length))); return rows.map((r) => r.map((x, i) => (left.includes(i) ? x.padEnd(wide[i]) : x.padStart(wide[i]))).join('  ').trimEnd()).join('\n'); };
const cutName = (s) => (s.length > 26 ? `${s.slice(0, 25)}…` : s);
function write({ kind, name, summary: s, cues, notes }) {
  const isKit = kind === 'kit', scene = !isKit && s.effectsPerSecond !== null, lines = [];
  if (isKit) lines.push(`${NAME} report: kit with ${plural(s.sounds, 'sound')} (first take of each)`);
  else {
    lines.push(`${NAME} report: ${kind} "${name}", ${secs(s.duration)}${scene ? `, ${plural(s.effects, 'effect')}, ${s.music} music${s.muted ? `, ${s.muted} muted` : ''}` : ''}`);
    lines.push(`${kind === 'sound' ? 'loudest moment' : 'loudness'} ${s.lufs} LUFS | true peak ${s.truePeak} dBTP | limiter ${s.squash ? `takes off up to ${s.squash} dB${s.squashAt === null ? '' : ` (at ${secs(s.squashAt)})`}` : 'not touched'}`);
    if (kind !== 'sound') lines.push(`${scene ? `${s.effectsPerSecond} effects per second | ` : ''}longest silence ${s.longestSilence.secs ? `${secs(s.longestSilence.secs)} from ${secs(s.longestSilence.from)}` : 'none'} | tone: ${s.balance.words}`);
  }
  const num = (x, unit = '') => (x === null ? '-' : `${x}${unit}`), head = ['#', isKit ? 'sound' : 'cue', ...(isKit ? ['takes', 'heard'] : ['at', 'heard']), 'lasts', 'LUFS', 'phone', 'brightness', '', 'notes'];
  lines.push('', table([head, ...cues.map((c) => [`${c.index + 1}`, cutName(c.name) + (c.kind === 'music' ? ' (music)' : ''), isKit ? `${c.takes}` : c.at.toFixed(2), c.heard === null ? '-' : c.heard.toFixed(isKit ? 3 : 2), c.heard === null ? '-' : c.lasts.toFixed(2), num(c.loudness?.toFixed(1) ?? null), c.phone === null ? '-' : `${c.phone > 0 ? '+' : ''}${c.phone.toFixed(1)}`, num(c.brightness, ' Hz'), c.word || '', c.muted ? 'muted' : c.notes.join(', ')])], [1, 8, 9]));
  lines.push(`(times in seconds. LUFS: ${isKit || !scene ? '' : 'in the finished clip, '}loudest 0.1 s for effects, whole length for music. phone: dB change when only sound above ${PHONE_HZ} Hz is left)`, '');
  if (notes.length) { lines.push(`${plural(notes.length, 'problem')} to fix:`); notes.forEach((n, i) => lines.push(`${i + 1}. [${n.code}]${n.at === undefined ? '' : ` ${secs(n.at)}:`} ${n.message}.`, `   Fix: ${n.fix}.`)); } else lines.push('No problems found.');
  lines.push('', 'Levels and timing were checked, but nobody has listened yet. Tell the person that.');
  return lines.join('\n');
}

import { measureClip } from './score.js';
function mixNotes(clip, m) {
  const notes = [];
  if (m.truePeak < -60) return notes;
  if (m.correlation < -.15) notes.push({ code: 'phase', message: 'The stereo channels work against each other and may cancel in mono', fix: 'Check for reversed polarity and reduce master width' });
  if (m.loop || clip.cues || clip.kind === 'sound') return notes;
  // Falling back is a normal way to write a break, and a section called a drop is meant to slam. Only an unannounced slam is worth a note.
  for (const { at, jump, name } of m.seams) if (jump >= 9 && !/drop/i.test(name))
    notes.push({ code: 'seam', at, message: `Level jumps up ${round(jump)} dB at section "${name}"`, fix: 'Try fade: 0.5 in the section options and lower the louder parts with .gain(-3)' });
  if (m.seconds >= 24 && m.dynamics < 2) notes.push({ code: 'flat', message: 'The level barely varies across the piece', fix: 'Try arc({ tension: [0.3, 0.7] }) for a gradual rise' });
  if (m.seconds >= 8 && (clip.query || !clip.events || m.seconds >= 24) && m.air.low < -42 && m.air.high < -55) notes.push({ code: 'air', message: `Very little air above the mids. 6–12 kHz is ${round(-m.air.low)} dB down and 12–20 kHz is ${round(-m.air.high)} dB down`, fix: 'Open a part’s cutoff or try master: { air: 2 }' });
  if (m.seconds >= 8 && m.width < .003) notes.push({ code: 'narrow', message: 'The stereo mix is almost mono', fix: "Try space: 'stage' and .room(0.4) on one part" });
  if (m.seconds >= 1 && m.last > -40 && m.tail < 9) notes.push({ code: 'tail', message: 'The ending cuts off while still loud', fix: "Leave time after the last note for its decay and try space: 'hall' with .room(0.4)" });
  return notes;
}
