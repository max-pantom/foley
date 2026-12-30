// How a written part is performed: the tempo map with its breathing and slowing, how far each player drifts off the grid,
// the shape of the whole song (arc) and the fades at section seams. Pure maths, browser safe.
// Everything here depends only on the seed and the bar, never on which window is being rendered.
import { clamp, checkOptions } from './dsp.js';
import { Signal, chance } from './pattern.js';

const range = (where, v, lo, hi) => { if (!(typeof v === 'number' && v >= lo && v <= hi)) throw new Error(`${where} goes from ${lo} to ${hi}, got ${v}`); return v; };

// ---------- tempo ----------
const STEP = 0.25, PHRASE = 4, RITARD = 0.45; // bars between points of a breathing tempo, bars in a phrase, how much longer the last beat gets
/**
 * timeOf(bar) and barOf(seconds), exact inverses. changes: [{ at, bpm, over }].
 * rubato 0..1 breathes inside each phrase of 4 bars. ritard: the last bars slow down. total: bars in the form.
 * wraps: the form comes round again, so the breathing and the slowing do too.
 */
export function tempoMap(start, changes, meter, { rubato = 0, ritard = 0, total = 0, wraps = false, seed = 1 } = {}) {
  const beatSecs = 60 * meter;
  const inside = (g, x) => (g.k ? (beatSecs / g.k) * Math.log((g.bpm + g.k * (x - g.x)) / g.bpm) : ((x - g.x) * beatSecs) / g.bpm);
  const written = [{ x: 0, s: 0, bpm: start, k: 0 }]; // the tempo as written
  const add = (x, bpm, k) => { const g = written.at(-1), s = g.s + inside(g, x); if (x <= g.x) written.pop(); written.push({ x, s, bpm, k }); };
  let now = start;
  for (const c of [...changes].sort((a, b) => a.at - b.at)) {
    if (c.over > 0) { add(c.at, now, (c.bpm - now) / c.over); add(c.at + c.over, c.bpm, 0); } else add(c.at, c.bpm, 0);
    now = c.bpm;
  }
  let segs = written, extend = () => {};
  if (rubato || ritard) {
    const breath = (p, left) => { // slower at the edges of a phrase, a little faster in its middle
      if (!rubato) return 1;
      const n = Math.max(0, Math.floor(p / PHRASE + (left ? -1e-9 : 1e-9))), from = n * PHRASE, len = total ? Math.min(PHRASE, total - from) || PHRASE : PHRASE, u = clamp((p - from) / len, 0, 1);
      return 1 + rubato * 0.09 * (0.7 + 0.6 * chance(seed, 'breath', n)) * (Math.sin(Math.PI * u) - 0.64);
    };
    const warp = (x, left) => { // the tempo multiplier at bar x, seen from the left or the right
      let p = x;
      if (wraps && total) { p = x % total; if (p < 1e-9 && left && x > 1e-9) p = total; }
      else if (total && p > total) p = total;
      const n = Math.min(ritard, total), slow = n && p > total - n ? (p - total + n) / n : 0;
      return breath(p, left) / (1 + RITARD * slow);
    };
    const bpmAt = (x, left) => { const g = written.findLast((w) => (left ? w.x < x - 1e-9 : w.x <= x + 1e-9)) ?? written[0]; return g.bpm + g.k * (x - g.x); };
    segs = []; let endX = 0, endS = 0;
    extend = (bar, secs) => {
      while (endX <= bar || endS <= secs) {
        let x1 = (Math.floor(endX / STEP + 1e-6) + 1) * STEP;
        for (const w of written) if (w.x > endX + 1e-9 && w.x < x1 - 1e-9) x1 = w.x;
        if (total) { const edge = (Math.floor(endX / total + 1e-9) + 1) * total; if (edge > endX + 1e-9 && edge < x1 - 1e-9) x1 = edge; }
        const b0 = bpmAt(endX, false) * warp(endX, false), b1 = bpmAt(x1, true) * warp(x1, true), k = (b1 - b0) / (x1 - endX);
        const g = { x: endX, s: endS, bpm: b0, k: Math.abs(k) < 1e-9 ? 0 : k };
        segs.push(g); endS += inside(g, x1); endX = x1;
      }
    };
    extend(0, 0);
  }
  const last = (key, v) => { let lo = 0, hi = segs.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (segs[m][key] <= v) lo = m; else hi = m - 1; } return segs[lo]; };
  return {
    timeOf: (bar) => { extend(bar, 0); const g = last('x', bar); return g.s + inside(g, bar); },
    barOf: (secs) => { extend(0, secs); const g = last('s', secs), d = secs - g.s; return g.x + (g.k ? (g.bpm * (Math.exp((d * g.k) / beatSecs) - 1)) / g.k : (d * g.bpm) / beatSecs); },
  };
}

// ---------- drift: players are never exactly on the grid ----------
export const DRIFT = 0.011; // seconds: the furthest a note strays at drift 1. Drums 0.6 of it
const around = (...words) => 2 * chance(...words) - 1;
const wander = (seed, who, x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return around(seed, who, i) * (1 - u) + around(seed, who, i + 1) * u; };
/** Seconds off the grid for a note of one part at one bar: its own slow wander, the whole band's sway, and a little per note. Notes together stay together. */
export function driftAt(seed, partSeed, bar, amount, drum = false) {
  if (!amount) return 0;
  const v = 0.5 * wander(partSeed, 'drift', bar * 2) + 0.3 * wander(seed, 'sway', bar) + 0.2 * around(partSeed, 'touch', Math.round(bar * 960));
  return DRIFT * amount * (drum ? 0.6 : 1) * clamp(v, -1, 1);
}

// ---------- arc: tension, density and brightness across the whole song ----------
export const ARC = ['tension', 'density', 'brightness'];
/** Checks arc({ ... }) and returns { tension, density, brightness }, each x => 0..1 of the song bar. 0.5 is neutral. */
export function readArc(arc = {}, total, seed, clock) {
  checkOptions('arc()', arc, ARC);
  const out = {};
  for (const name of ARC) {
    const v = arc[name], where = `arc ${name}`;
    if (v === undefined) out[name] = () => 0.5;
    else if (typeof v === 'number') { range(where, v, 0, 1); out[name] = () => v; }
    else if (Array.isArray(v)) {
      if (v.length !== 2) throw new Error(`${where} is a number, curve(from, to, bars) or [from, to], got [${v}]`);
      const [a, b] = v.map((x) => range(where, x, 0, 1)); out[name] = (bar) => a + (b - a) * clamp(bar / total, 0, 1);
    } else if (v instanceof Signal) {
      if (v.real && v.bounds) v.bounds.forEach((x) => range(where, Math.round(x * 1e9) / 1e9, 0, 1));
      out[name] = (bar) => clamp(v.at(bar, seed, clock), 0, 1);
    } else throw new Error(`${where} is a number from 0 to 1, points(...), curve(from, to, bars) or [from, to], got ${JSON.stringify(v)}`);
  }
  return out;
}
/** Tension: decibels and how hard it is played. About 10 dB from 0 to 1 together. */
export const tensionGain = (t) => (t - 0.5) * 7;
export const tensionForce = (t) => 1 + (t - 0.5) * 0.3;
/** Brightness: what a part's own low-pass is multiplied by, and the low-pass a part without one gets (null: none). */
export const brightScale = (b) => 2 ** ((b - 0.5) * 4);
export const brightCut = (b) => (b < 0.5 - 1e-9 ? 18000 * 2 ** ((b - 0.5) * 8) : null);
/** Density: below 0.5 a weak off-beat note plays only sometimes; from 0.5 everything written plays. */
export const playsAt = (density, dice) => density >= 0.5 || dice < 2 * density;

// ---------- section seams ----------
/** The gain x bars into a section of `bars`: ramps in from -20 dB, ramps out to -12 dB and stays there, so tails ring across. */
export function seamGain(x, { bars, fade, rise, fall }) {
  let g = 1;
  if (rise) g *= 0.1 + 0.9 * clamp(x / fade, 0, 1) ** 2;
  if (fall) g *= 1 - 0.75 * clamp((x - bars + fade) / fade, 0, 1);
  return g;
}
