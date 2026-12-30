// The pattern language: one cycle is one bar. Text becomes a tree; asking the tree for a cycle gives the steps that START in
// that cycle, with exact fractions for times. Signals (slow curves for modulation) live here too. Pure maths, browser safe.
import { rng, hash, checkOptions, pick } from './dsp.js';

// ---------- exact fractions ----------
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a || 1; };
export class Fr {
  constructor(n, d = 1) {
    if (d < 0) { n = -n; d = -d; }
    const g = gcd(Math.abs(n), d); this.n = n / g; this.d = d / g;
  }
  static of(x) { if (x instanceof Fr) return x; if (Number.isInteger(x)) return new Fr(x); let d = 1; while (d < 1e6 && Math.abs(x * d - Math.round(x * d)) > 1e-7) d++; return new Fr(Math.round(x * d), d); }
  add(o) { o = Fr.of(o); return new Fr(this.n * o.d + o.n * this.d, this.d * o.d); }
  sub(o) { o = Fr.of(o); return new Fr(this.n * o.d - o.n * this.d, this.d * o.d); }
  mul(o) { o = Fr.of(o); return new Fr(this.n * o.n, this.d * o.d); }
  div(o) { o = Fr.of(o); return new Fr(this.n * o.d, this.d * o.n); }
  cmp(o) { o = Fr.of(o); return Math.sign(this.n * o.d - o.n * this.d); }
  eq(o) { return this.cmp(o) === 0; }
  floor() { return Math.floor(this.n / this.d); }
  ceil() { return Math.ceil(this.n / this.d); }
  get value() { return this.n / this.d; }
  toString() { return this.d === 1 ? `${this.n}` : `${this.n}/${this.d}`; }
}
/** A number from 0 to 1 that depends only on the words given: the same everywhere, every time. */
export const chance = (...words) => { const R = rng(hash(words.join(' '))); R(); return R(); };

// ---------- errors that point ----------
export function patternError(text, at, why) {
  const from = text.lastIndexOf('\n', at - 1) + 1, to = text.indexOf('\n', at), line = text.slice(from, to < 0 ? text.length : to);
  return Object.assign(new Error(`${why}\n  at character ${at + 1} of the pattern:\n  ${line}\n  ${' '.repeat(Math.max(0, at - from))}^`), { at, pattern: text });
}

// ---------- reading the text ----------
export const FORMS = "steps split by spaces, [a b] group, <a b> one per bar, a*3 faster, a/2 slower, a!3 repeat, a@3 longer, ~ rest, - hold, a,b together, x(3,8) spread, a? sometimes, [a|b] either, | next bar";
const WORD = /[A-Za-z0-9#_+°ø^.\-:]/;

export function parse(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error(`A pattern is a text with something in it, got ${typeof text === 'string' ? 'an empty text' : typeof text}. Forms: ${FORMS}`);
  let i = 0;
  const fail = (why, at = i) => { throw patternError(text, at, why); };
  const space = () => { while (/\s/.test(text[i] ?? '')) i++; };
  const number = (what) => { space(); const m = /^-?\d*\.?\d+/.exec(text.slice(i)); if (!m) fail(`${what} needs a number`); i += m[0].length; return +m[0]; };
  const positive = (what) => { const at = i, v = number(what); if (!(v > 0 && v <= 256)) fail(`${what} needs a number above 0, up to 256`, at); return v; };
  let ids = 0;

  function word() {
    const s = i;
    while (i < text.length) {
      const c = text[i];
      if (WORD.test(c)) i++;
      else if (c === '/' && (/[A-G]/.test(text[i + 1] ?? '') || (/^[A-G][#b]?m?6$/.test(text.slice(s, i)) && text[i + 1] === '9'))) i++; // a slash chord, not "slower"
      else break;
    }
    if (i === s) fail(`"${text[i]}" does not belong here. Forms: ${FORMS}`);
    return { t: 'atom', value: text.slice(s, i), s, e: i };
  }
  function choice() { // inside [ ]: a | b is one of them, chosen by the seed
    const at = i; i++;
    const list = [stack()];
    while (text[i] === '|') { i++; list.push(stack()); }
    if (text[i] !== ']') fail(i >= text.length ? 'this [ is never closed' : `expected ] here`, i >= text.length ? at : i);
    i++;
    return list.length > 1 ? { t: 'choice', list, id: ++ids } : list[0];
  }
  function angle() {
    const at = i; i++;
    const lanes = [];
    do {
      const items = seq();
      if (!items.length) fail('< > needs something in it, like <C4 G4>');
      lanes.push({ t: 'alt', items });
    } while (text[i] === ',' && ++i);
    if (text[i] !== '>') fail(i >= text.length ? 'this < is never closed' : text[i] === '|' ? 'no | inside < >. Put a space between choices, or write [a|b] for a random one' : 'expected > here', i >= text.length ? at : i);
    i++;
    return lanes.length > 1 ? { t: 'stack', list: lanes } : lanes[0];
  }
  function term() {
    const c = text[i], s = i;
    if (c === '[') return choice();
    if (c === '<') return angle();
    if (c === '~' || (c === '.' && !/\d/.test(text[i + 1] ?? ''))) { i++; return { t: 'rest' }; }
    if (c === '-' && !/\d/.test(text[i + 1] ?? '')) { i++; return { t: 'atom', hold: true, value: '-', s, e: i }; }
    return word();
  }
  function item(items) {
    let node = term(), weight = 1, copies = 1;
    for (;;) {
      const c = text[i];
      if (c === '*') { i++; node = { t: 'fast', node, k: Fr.of(positive('*')) }; }
      else if (c === '/') { i++; node = { t: 'fast', node, k: new Fr(1).div(Fr.of(positive('/'))) }; }
      else if (c === '!') { i++; const at = i, n = /\d/.test(text[i] ?? '') ? number('!') : 2; if (!(Number.isInteger(n) && n >= 1 && n <= 64)) fail('! repeats a whole number of times, 1 to 64', at); copies *= n; }
      else if (c === '@') { i++; weight = positive('@'); }
      else if (c === '?') { i++; const at = i, p = /[\d.]/.test(text[i] ?? '') ? number('?') : 0.5; if (!(p >= 0 && p <= 1)) fail('? takes a chance from 0 to 1 of leaving the step out, like a?0.3', at); node = { t: 'degrade', node, p, id: ++ids }; }
      else if (c === '(') {
        const at = i; i++;
        const k = number('x(3,8)'); space(); if (text[i] !== ',') fail('x(hits,steps) needs a comma between the two numbers'); i++;
        const n = number('x(3,8)'); space(); let r = 0; if (text[i] === ',') { i++; r = number('x(3,8,turn)'); space(); }
        if (text[i] !== ')') fail('expected ) to close the spread'); i++;
        if (!(Number.isInteger(k) && Number.isInteger(n) && Number.isInteger(r) && n >= 1 && n <= 128 && k >= 0 && k <= n)) fail('x(hits,steps,turn) takes whole numbers with hits from 0 to steps, and steps up to 128', at);
        node = euclidNode(node, k, n, r);
      } else break;
    }
    for (let n = 0; n < copies; n++) items.push({ n: node, w: weight });
  }
  function seq() {
    const items = [];
    for (space(); i < text.length && !',|]>)'.includes(text[i]); space()) item(items);
    return items;
  }
  function stack() {
    const list = [];
    do {
      const at = i, items = seq();
      if (!items.length) fail('there is nothing here. Write ~ for silence', Math.min(at, text.length - 1));
      list.push({ t: 'seq', items });
    } while (text[i] === ',' && ++i);
    return list.length > 1 ? { t: 'stack', list } : list[0];
  }

  const bars = [];
  space(); if (text[i] === '|') i++;
  for (;;) {
    bars.push({ n: stack(), w: 1 });
    if (i >= text.length) break;
    if (text[i] !== '|') fail(`"${text[i]}" closes something that was never opened`);
    i++; space(); if (i >= text.length) break;
  }
  return bars.length > 1 ? { t: 'alt', items: bars } : bars[0].n;
}

/** Spread k hits as evenly as possible over n steps (Euclid's method), starting `turn` steps in. */
export function euclid(k, n, turn = 0) {
  if (k <= 0) return Array(n).fill(false);
  let a = Array.from({ length: k }, () => [true]), b = Array.from({ length: n - k }, () => [false]);
  while (b.length > 1) {
    const m = Math.min(a.length, b.length), joined = a.slice(0, m).map((x, i) => [...x, ...b[i]]);
    b = a.length > m ? a.slice(m) : b.slice(m); a = joined;
  }
  const flat = [...a, ...b].flat();
  return flat.map((_, i) => flat[(((i + turn) % n) + n) % n]);
}
const euclidNode = (node, k, n, r) => ({ t: 'seq', items: euclid(k, n, r).map((on) => ({ n: on ? node : { t: 'rest' }, w: 1 })) });

/** Every word in the tree, in the order written. */
export function atoms(node, out = [], seen = new Set()) {
  if (node.t === 'atom') { if (!node.hold && !seen.has(node)) { seen.add(node); out.push(node); } }
  else if (node.node) atoms(node.node, out, seen);
  else for (const x of node.items || node.list || []) atoms(x.n || x, out, seen);
  return out;
}
/** How many bars until the written pattern comes round again (< > and | only). */
export function period(node) {
  const lcm = (a, b) => Math.min(960, (a * b) / gcd(a, b));
  if (node.t === 'alt') { const w = node.items.reduce((s, x) => s + x.w, 0); return Math.max(1, Math.ceil(w)) * node.items.reduce((m, x) => lcm(m, period(x.n)), 1); }
  if (node.t === 'fast') return Math.max(1, Math.ceil(period(node.node) / node.k.value));
  if (node.node) return period(node.node);
  return (node.items || node.list || []).reduce((m, x) => lcm(m, period(x.n || x)), 1);
}

// ---------- asking a tree for one cycle ----------
// A step is { b, e: Fr, w: the atom it came from }. Only steps that START in cycle c are returned.
export function cycleOf(node, c, seed = 0) {
  switch (node.t) {
    case 'atom': return [{ b: new Fr(c), e: new Fr(c + 1), w: node }];
    case 'rest': return [];
    case 'stack': return node.list.flatMap((x) => cycleOf(x, c, seed));
    case 'choice': return cycleOf(node.list[Math.floor(chance(seed, 'either', node.id, c) * node.list.length)], c, seed);
    case 'degrade': return cycleOf(node.node, c, seed).filter((h) => chance(seed, 'maybe', node.id, h.b) >= node.p);
    case 'fast': return fastCycle((n) => cycleOf(node.node, n, seed), node.k, c);
    case 'seq': {
      const total = node.items.reduce((s, x) => s.add(x.w), new Fr(0)), out = [];
      let at = new Fr(c);
      for (const { n, w } of node.items) {
        const size = Fr.of(w).div(total);
        for (const h of cycleOf(n, c, seed)) out.push({ ...h, b: at.add(h.b.sub(c).mul(size)), e: at.add(h.e.sub(c).mul(size)) });
        at = at.add(size);
      }
      return out;
    }
    case 'alt': { // item i covers w bars of each round, and its own cycle number counts the rounds
      const total = node.items.reduce((s, x) => s.add(x.w), new Fr(0)), out = [];
      for (let round = new Fr(c).div(total).floor(); total.mul(round).cmp(c + 1) < 0; round++) {
        let at = total.mul(round);
        for (const { n, w } of node.items) {
          const size = Fr.of(w), end = at.add(size);
          if (at.cmp(c + 1) < 0 && end.cmp(c) > 0) for (const h of cycleOf(n, round, seed)) {
            const b = at.add(h.b.sub(round).mul(size));
            if (b.cmp(c) >= 0 && b.cmp(c + 1) < 0) out.push({ ...h, b, e: at.add(h.e.sub(round).mul(size)) });
          }
          at = end;
        }
      }
      return out;
    }
    default: throw new Error(`unknown pattern node ${node.t}`);
  }
}
/** get(n) gives the steps of cycle n. The same, k times faster: the steps of bar c. */
export function fastCycle(get, k, c) {
  const from = k.mul(c), to = k.mul(c + 1), out = [];
  for (let n = from.floor(); n < to.ceil(); n++) for (const h of get(n)) if (h.b.cmp(from) >= 0 && h.b.cmp(to) < 0) out.push({ ...h, b: h.b.div(k), e: h.e.div(k) });
  return out;
}

// ---------- holds ----------
/** A function cycle -> steps, with every "-" folded into the step before it, even across a bar line. */
export function held(get) {
  const seen = new Map();
  const raw = (c) => { let v = seen.get(c); if (!v) seen.set(c, (v = get(c))); return v; };
  return (c) => raw(c).filter((h) => !h.w.hold).map((h) => {
    let e = h.e;
    for (let n = 0; n < 256; n++) { const next = raw(e.floor()).find((x) => x.w.hold && x.b.eq(e)); if (!next) break; e = next.e; }
    return e === h.e ? h : { ...h, e };
  });
}

// ---------- signals: slow curves that can steer any number ----------
// at(t, seed) gives the value at t cycles (bars). A wave runs from 0 to 1, once per bar, until range, slow or fast say otherwise.
// `bounds` is the lowest and highest value it can give (null: nobody knows). `real` means the numbers are meant as they are;
// a bare wave is not real, so a knob may stretch it over its own range (pan sweeps -1 to 1).
export class Signal {
  constructor(wave, { lo = null, hi = null, speed = 1, steps = 0 } = {}, { bounds = [0, 1], real = false } = {}) { this.wave = wave; this.o = { lo, hi, speed, steps }; this.meta = { bounds, real }; }
  with(more) { return new Signal(this.wave, { ...this.o, ...more }, this.meta); }
  range(lo, hi) {
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new Error(`signal.range(low, high) needs two numbers, got ${lo}, ${hi}`);
    return this.meta.real && this.o.lo === null ? new Signal((x, seed, clock) => this.at(x, seed, clock), { lo, hi }) : this.with({ lo, hi }); // made signals are stretched from 0..1
  }
  slow(n) { if (!(n > 0)) throw new Error(`signal.slow(bars) needs a number above 0, got ${n}`); return this.with({ speed: this.o.speed / n }); }
  fast(n) { if (!(n > 0)) throw new Error(`signal.fast(times) needs a number above 0, got ${n}`); return this.with({ speed: this.o.speed * n }); }
  /** Holds still n times per turn of the wave instead of gliding. */
  steps(n) { if (!(Number.isInteger(n) && n > 0)) throw new Error(`signal.steps(n) needs a whole number above 0, got ${n}`); return this.with({ steps: n }); }
  get ranged() { return this.o.lo !== null; }
  get real() { return this.ranged || this.meta.real; }
  get bounds() { return this.ranged ? [Math.min(this.o.lo, this.o.hi), Math.max(this.o.lo, this.o.hi)] : this.meta.bounds; }
  /** The value at t bars. clock(t) gives the seconds at bar t, for signals that run in Hz. */
  at(t, seed = 0, clock) {
    const { lo, hi, speed, steps } = this.o;
    let x = t * speed; if (steps) x = Math.floor(x * steps + 1e-9) / steps;
    const v = this.wave(x, seed, clock);
    return lo === null ? v : lo + (hi - lo) * v;
  }
  // ----- arithmetic: with a number or another signal -----
  _with(where, other, op, bound) {
    const b = other instanceof Signal ? other : null;
    if (!b && !Number.isFinite(other)) throw new Error(`signal.${where}() takes a number or a signal, got ${typeof other === 'string' ? `"${other}"` : other}`);
    const x = this.bounds, y = b ? b.bounds : [other, other], both = x && y ? bound(x, y) : null;
    const bounds = both && both.every(Number.isFinite) ? both : null;
    return new Signal(b ? (t, seed, clock) => op(this.at(t, seed, clock), b.at(t, seed, clock)) : (t, seed, clock) => op(this.at(t, seed, clock), other), {}, { bounds, real: true });
  }
  add(v) { return this._with('add', v, (a, b) => a + b, (x, y) => [x[0] + y[0], x[1] + y[1]]); }
  mul(v) { return this._with('mul', v, (a, b) => a * b, (x, y) => { const all = [x[0] * y[0], x[0] * y[1], x[1] * y[0], x[1] * y[1]]; return [Math.min(...all), Math.max(...all)]; }); }
  min(v) { return this._with('min', v, Math.min, (x, y) => [Math.min(x[0], y[0]), Math.min(x[1], y[1])]); }
  max(v) { return this._with('max', v, Math.max, (x, y) => [Math.max(x[0], y[0]), Math.max(x[1], y[1])]); }
  pow(v) { return this._with('pow', v, (a, b) => Math.max(0, a) ** b, (x, y) => (x[0] >= 0 && y[0] === y[1] && y[0] >= 0 ? [x[0] ** y[0], x[1] ** y[0]] : null)); }
  /** The average of the last `bars` bars, which rounds off jumps. */
  smooth(bars = 1 / 16) {
    if (!(bars > 0 && bars <= 64)) throw new Error(`signal.smooth(bars) needs a length above 0, up to 64, got ${bars}`);
    return new Signal((t, seed, clock) => { let sum = 0; for (let i = 0; i < 24; i++) sum += this.at(t - (bars * i) / 24, seed, clock); return sum / 24; }, {}, { bounds: this.bounds, real: this.real });
  }
  /** Rounds to the nearest multiple of `step`. */
  quantize(step) {
    if (!(step > 0 && Number.isFinite(step))) throw new Error(`signal.quantize(step) needs a number above 0, got ${step}`);
    const round = (v) => Math.round(v / step) * step, b = this.bounds;
    return new Signal((t, seed, clock) => round(this.at(t, seed, clock)), {}, { bounds: b && b.map(round), real: true });
  }
}
const part = (x) => x - Math.floor(x), TAU = 2 * Math.PI;
const dice = (seed, n) => chance(seed, 'noise', n);
export const sine = new Signal((t) => 0.5 + 0.5 * Math.sin(TAU * t));
export const cosine = new Signal((t) => 0.5 + 0.5 * Math.cos(TAU * t));
export const saw = new Signal((t) => part(t + 1e-9));              // rises 0 to 1, then drops
export const ramp = new Signal((t) => 1 - part(t + 1e-9));         // falls 1 to 0, then jumps back
export const triangle = new Signal((t) => 1 - Math.abs(2 * part(t) - 1));
export const square = new Signal((t) => (part(t + 1e-9) < 0.5 ? 0 : 1));
export const perlin = new Signal((t, seed) => { const x = t * 2, i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return dice(seed, i) * (1 - u) + dice(seed, i + 1) * u; }); // wanders smoothly
export const random = new Signal((t, seed) => dice(seed, Math.floor(t * 64 + 1e-6))); // a new value every 1/64 bar
/** A straight line from one value to another over some bars, then it stays. Counted from the start of the song, or of the section. */
export function curve(from, to, bars = 1) {
  if (!Number.isFinite(from) || !Number.isFinite(to) || !(bars > 0)) throw new Error(`curve(from, to, bars) needs two numbers and a length in bars above 0, got ${from}, ${to}, ${bars}`);
  return new Signal((t) => Math.min(1, Math.max(0, t / bars))).range(from, to);
}

const SHAPES = ['linear', 'exp', 'smooth', 'hold'];
/** Values at bars: points([[0, 200], [4, 3000, 'exp'], [6, 800]]). The word on a point is how the line gets there. */
export function points(list) {
  const how = "points([[bar, value], [bar, value, 'exp']]) takes points in order of bar";
  if (!Array.isArray(list) || !list.length) throw new Error(`${how}, got ${JSON.stringify(list)}`);
  list.forEach((p, i) => {
    if (!Array.isArray(p) || p.length < 2 || p.length > 3 || !Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error(`${how}, got ${JSON.stringify(p)} as point ${i}`);
    if (i && p[0] < list[i - 1][0]) throw new Error(`${how}: bar ${p[0]} comes after bar ${list[i - 1][0]}`);
    if (p[2] !== undefined && !SHAPES.includes(p[2])) throw new Error(`points(): unknown shape "${p[2]}". Use ${SHAPES.join(', ')}`);
    if (p[2] === 'exp' && !(p[1] > 0 && list[i - 1]?.[1] > 0)) throw new Error(`points(): 'exp' needs values above 0 on both ends, got ${list[i - 1]?.[1]} to ${p[1]}`);
  });
  const all = list.map((p) => [...p]), values = all.map((p) => p[1]);
  return new Signal((t) => {
    let i = 0; while (i < all.length && all[i][0] <= t + 1e-9) i++;
    if (!i) return all[0][1];
    if (i === all.length) return all[i - 1][1];
    const [x0, a] = all[i - 1], [x1, b, shape] = all[i];
    let u = Math.max(0, Math.min(1, (t - x0) / (x1 - x0)));
    if (shape === 'hold') return a;
    if (shape === 'exp') return a * (b / a) ** u;
    if (shape === 'smooth') u = u * u * (3 - 2 * u);
    return a + (b - a) * u;
  }, {}, { bounds: [Math.min(...values), Math.max(...values)], real: true });
}
/** Your own curve: signal((bar) => number). */
export function signal(f) {
  if (typeof f !== 'function') throw new Error(`signal() takes a function of the bar, like signal((bar) => 200 + bar * 100), got ${typeof f}`);
  return new Signal((t) => { const v = f(t); if (!Number.isFinite(v)) throw new Error(`signal((bar) => ...) gave ${v} at bar ${+t.toFixed(3)}; it has to give a number`); return v; }, {}, { bounds: null, real: true });
}
const WAVES = {
  sine: (x) => 0.5 + 0.5 * Math.sin(TAU * x), triangle: (x) => 1 - Math.abs(2 * part(x + 0.25) - 1), saw: (x) => part(x + 1e-9), ramp: (x) => 1 - part(x + 1e-9),
  square: (x) => (part(x + 1e-9) < 0.5 ? 1 : 0), random: (x, seed) => dice(seed, Math.floor(x + 1e-9)), smooth: (x, seed) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return dice(seed, i) * (1 - u) + dice(seed, i + 1) * u; },
};
/** lfo({ wave: 'sine', rate: 2, sync: true, range: [200, 2000] }). rate is in Hz, or turns per bar with sync: true. */
export function lfo(o = {}) {
  checkOptions('lfo()', o, ['wave', 'rate', 'sync', 'range', 'phase']);
  const { wave = 'sine', rate = 1, sync = false, range, phase = 0 } = o, shape = pick('lfo() wave', wave, WAVES);
  if (!(rate > 0 && rate <= 1000)) throw new Error(`lfo() rate goes from above 0 to 1000, got ${rate}`);
  if (!Number.isFinite(phase)) throw new Error(`lfo() phase is a number of turns, got ${phase}`);
  const out = new Signal((x, seed, clock) => shape((sync ? x : clock ? clock(x) : x * 2) * rate + phase, seed));
  if (range === undefined) return out;
  if (!Array.isArray(range) || range.length !== 2) throw new Error(`lfo() range is [low, high], got ${JSON.stringify(range)}`);
  return out.range(range[0], range[1]);
}
