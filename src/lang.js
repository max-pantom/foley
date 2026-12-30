import { jam } from './jam.js';
import { registerSamples } from './samples.js';
import { sine, cosine, saw, ramp, triangle, square, perlin, random, curve, points, lfo, signal, Signal } from './pattern.js';
import * as effects from './fx.js';

// Track assignments leave expression boundaries to JavaScript, including automatic semicolon insertion.
const lexical = /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*|=>|./gu;
const identifier = /^[\p{ID_Start}$_]/u;
const patternArg = new Map(Object.entries({
  note: 0, n: 0, harmony: 0, chord: 0, s: 0,
  beat: 1, drum: 1, wave: 1, synth: 1,
}));

// ---------- errors that point at the song's own line ----------
const FRAME = /<anonymous>:(\d+):(\d+)|> Function:(\d+):(\d+)/;
const frameLine = (stack) => { const m = FRAME.exec(String(stack)); return m ? +(m[1] ?? m[3]) : null; };
const script = (names, body) => new Function(...names, `"use strict";\n{\n${body}\n}`);
let firstLine; // the line number a stack gives to the first line of a song
const offset = () => { if (firstLine === undefined) { try { script([], 'throw new Error()')(); } catch (e) { firstLine = frameLine(e.stack); } } return firstLine; };
const lineOf = (stack) => { const at = frameLine(stack), first = offset(); return at === null || first === null ? null : at - first + 1; };
/** Adds "at line N" with the line and a mark under `word`, to an error raised by what the song says there. */
function pointAt(error, source, line, word) {
  const lines = source.split('\n');
  if (!(error instanceof Error) || error.located || !(line >= 1 && line <= lines.length)) return error;
  const text = lines[line - 1].replace(/\r$/, ''), found = word ? text.search(new RegExp(`(?<![\\w$])${word.replace(/[^\w]/g, '\\$&')}\\s*\\(`)) : -1, col = found >= 0 ? found : text.search(/\S/);
  error.located = true; error.line = line; error.col = col + 1;
  error.message += `\n  at line ${line} of the song:\n  ${text}\n  ${' '.repeat(Math.max(0, col))}^`;
  return error;
}

// An effect option that moves has to stay inside the option's own range: say so when it is written, not while rendering.
function effect(name) {
  return (options = {}) => {
    for (const [key, v] of Object.entries(options ?? {})) {
      const limits = effects.FX[name]?.options[key]; if (!(v instanceof Signal) || !limits || limits[0] === null) continue;
      const [lo, hi] = limits;
      if (v.real) { if (v.bounds && !(v.bounds[0] >= lo - 1e-6 && v.bounds[1] <= hi + 1e-6)) throw new Error(`${name}.${key} goes from ${lo} to ${hi}, got a signal from ${v.bounds[0]} to ${v.bounds[1]}`); }
      else if (!(lo === 0 && hi <= 3)) throw new Error(`${name}.${key}: give the signal a range, like sine.range(${lo > 0 ? lo : 1}, ${Math.min(hi, 2000)})`);
    }
    return effects[name](options);
  };
}
const EFFECTS = Object.keys(effects.FX).filter((name) => typeof effects[name] === 'function');

function tokens(source) {
  return [...source.matchAll(lexical)]
    .filter(([word]) => !/^(?:\s|\/\/|\/\*)/u.test(word))
    .map(([word], i, items) => ({
      word, start: items[i].index, end: items[i].index + word.length,
    }));
}

export function isSongCode(source) {
  const words = tokens(source);
  let depth = 0;
  return !words.some(({ word }, i) => {
    if (word === 'export' && depth === 0 && words[i - 1]?.word !== '.' && words[i + 1]?.word === 'default') return true;
    if (['(', '[', '{'].includes(word)) depth++;
    if ([')', ']', '}'].includes(word)) depth--;
    return false;
  });
}

function rewrite(source) {
  const words = tokens(source), frames = [], edits = [];
  for (let i = 0; i < words.length; i++) {
    const { word, start, end } = words[i];
    const previous = words[i - 1], next = words[i + 1], frame = frames.at(-1);
    if ((!frame || frame.block) && identifier.test(word) && next?.word === ':' &&
        (!previous || [';', '{', '}'].includes(previous.word) ||
         (/[\r\n]/.test(source.slice(previous.end, start)) && !['?', ':', '=', '.', ',', 'return'].includes(previous.word)))) {
      edits.push([start, next.end, `__named(${JSON.stringify(word)}).part =${source.slice(end, next.start).replace(/[^\r\n]/g, '')}`]);
      i++;
    } else if (word === '(') {
      const arg = words[i - 2]?.word === '.' ? undefined : patternArg.get(previous?.word);
      frames.push({ word, arg, index: 0 });
    } else if (word === '{' || word === '[') {
      frames.push({ word, block: word === '{' && ['=>', ')'].includes(previous?.word) });
    } else if ([')', '}', ']'].includes(word)) {
      frames.pop();
    } else if (word === ',' && frame?.word === '(') {
      frame.index++;
    } else if (frame?.arg !== undefined && frame.arg === frame.index &&
        (/^['"]/.test(word) || (word.startsWith('`') && !word.includes('${'))) &&
        ['(', ','].includes(previous?.word) && [')', ','].includes(next?.word)) {
      edits.push([start, end, `__literal(${word}, ${start})`]);
    }
  }
  let result = '', from = 0;
  for (const [start, end, text] of edits) {
    result += source.slice(from, start) + text;
    from = end;
  }
  return result + source.slice(from);
}

function literal(source, text, start) {
  const raw = source.slice(start + 1);
  const units = /\\(?:u\{[\da-f]+\}|u[\da-f]{4}|x[\da-f]{2}|\r\n|[\s\S])|\r\n|[\s\S]/iy;
  const begins = [], ends = [];
  while (begins.length < text.length) {
    const unit = units.exec(raw);
    if (!unit) break;
    const value = unit[0];
    const size = /^\\[\r\n]/.test(value) ? 0 : /^\\u\{/i.test(value) && parseInt(value.slice(3), 16) > 0xffff ? 2 : 1;
    for (let i = 0; i < size; i++) {
      begins.push(start + 1 + unit.index);
      ends.push(start + 1 + units.lastIndex);
    }
  }
  return { text, source: (a, b) => [begins[a], ends[b - 1]] };
}

// Each descriptor is immutable. Materializing it for a track creates independent parts.
const descriptors = new WeakMap();
function descriptor(items) {
  const handle = new Proxy({}, {
    get(_, name) {
      if (typeof name !== 'string' || name === 'then') return undefined;
      return (...args) => { const site = new Error().stack; return descriptor(items.map((item) => ({ ...item, ops: [...item.ops, [name, args, site]] }))); };
    },
  });
  descriptors.set(handle, items);
  return handle;
}
function itemsOf(handle) {
  const items = descriptors.get(handle);
  if (!items) throw new Error('A track needs a pattern or a stack of patterns');
  return items;
}
function pattern(inst, pat, patternKind, ops = []) {
  const { text, source } = typeof pat === 'string' ? { text: pat, source: null } : pat;
  return descriptor([{ inst, text, source, patternKind, ops, site: new Error().stack }]);
}
const beat = (inst, pat) => pattern(inst, pat, 'drum');
const note = (pat) => pattern('felt', pat, 'note');
const harmony = (pat) => pattern('parlor', pat, 'chord');
const wave = (inst, pat) => pattern(inst, pat, 'note');
const synth = (spec, pat) => typeof spec === 'string' ? wave(spec, pat) : pattern('felt', pat, 'note', [['synth', [spec], new Error().stack]]);
const stack = (...handles) => descriptor(handles.flatMap(itemsOf));
const transform = (method) => (...args) => (part) => part[method](...args);

export function compileSong(source, { url, filename } = {}) {
  const options = filename ? { name: filename } : {};
  const commands = [], transforms = [], loading = [], declared = [], written = [];
  const located = (site, word, run) => { try { return run(); } catch (error) { throw pointAt(error, source, lineOf(error.stack) ?? lineOf(site), word); } };
  // patch(), define(), bus() and mainfx() are set up before any part, so they may be written anywhere in the song
  const declare = (method) => (...args) => { const site = new Error().stack; declared.push((j) => located(site, method, () => j[method](...args))); };
  let destination = commands;
  const setting = (name) => (value) => { options[name] = value; };
  const timeSetting = (name) => (value, opts) => {
    if (opts === undefined && destination === commands) options[name] = value;
    else destination.push((j) => j[name](value, opts));
  };
  const track = (name, handle) => {
    const items = itemsOf(handle);
    destination.push((j, context) => items.forEach(({ inst, text, source: spot, patternKind, ops, site }, i) => {
      const base = i ? `${name}-${i + 1}` : name;
      let id = base;
      for (let suffix = 2; context.ids.has(id); suffix++) id = `${base}-${suffix}`;
      context.ids.add(id);
      const part = located(site, null, () => j.play(inst, text, { id, source: spot, patternKind })).name(name);
      for (const [method, args, at] of ops) { written.push({ method, args, at }); located(at, method, () => part[method](...args)); }
      context.parts.push(part);
    }));
    return handle;
  };
  const section = (name, opts, fn) => {
    const previous = destination, children = [];
    destination = children;
    try { fn(); } finally { destination = previous; }
    destination.push((j, context) => j.section(name, opts, () => children.forEach((run) => run(j, context))));
  };
  const bpm = timeSetting('bpm'), bars = setting('bars'), all = (fn) => transforms.push(fn);
  const prelude = {
    tempo: bpm, bpm, key: timeSetting('key'), bars, length: bars,
    seed: setting('seed'), meter: setting('meter'), level: setting('level'), end: setting('end'), room: setting('room'),
    space: setting('space'), human: setting('human'), drift: setting('drift'), rubato: setting('rubato'), ritard: setting('ritard'),
    arc: (value) => { options.arc = { ...options.arc, ...value }; },
    swing: (amount, on = 8) => Object.assign(options, { swing: amount, swingOn: on }),
    samples: (spec) => {
      const pending = registerSamples(spec, { base: url?.startsWith?.('foley:') ? undefined : url });
      pending.catch(() => {});
      loading.push(pending);
      return pending;
    },
    note, n: note, harmony, chord: harmony, beat, drum: beat, s: (pat) => beat('drums', pat),
    wave, synth, stack, track, section, all,
    master: (value) => (typeof value === 'function' ? all(value) : setting('master')(value)), // a mastering preset, or a change to every track
    patch: declare('patch'), define: declare('define'), bus: declare('bus'), mainfx: declare('mainfx'),
    ...Object.fromEntries(EFFECTS.map((name) => [name, effect(name)])),
    points, lfo, signal,
    sine, cosine, saw, ramp, triangle, tri: triangle, square, perlin, random, rand: random, curve,
    rev: (part) => part.rev(), fast: transform('fast'), slow: transform('slow'),
    add: transform('add'), octave: transform('octave'), pan: transform('pan'),
    __named: (name) => ({ set part(handle) { track(name, handle); } }),
    __literal: (text, start) => literal(source, text, start),
  };
  const run = script(Object.keys(prelude), rewrite(source));
  located(null, null, () => run(...Object.values(prelude)));
  let clip;
  try {
    clip = jam(options, (j) => {
      const context = { ids: new Set(), parts: [] };
      declared.forEach((run) => run(j));
      commands.forEach((run) => run(j, context));
      for (const fn of transforms) for (const part of context.parts) located(null, null, () => fn(part));
    });
  } catch (error) { // checks made once the whole song is known: find the word they are about
    const about = /^\.(send|to)\(\): no bus "([^"]*)"|^\.(set)\('([^']*)'\)/.exec(error?.message);
    const op = about && written.find((x) => x.method === (about[1] ?? about[3]) && x.args[0] === (about[2] ?? about[4]));
    const key = !about && /key: '([^']*)' \}\): no part/.exec(error?.message);
    if (key) throw pointAt(error, source, source.split('\n').findIndex((line) => new RegExp(`key\\s*:\\s*['"\`]${key[1].replace(/[^\w]/g, '\\$&')}['"\`]`).test(line)) + 1, null);
    throw op ? pointAt(error, source, lineOf(op.at), op.method) : error;
  }
  if (loading.length) {
    clip.ready = Promise.all(loading).then(() => clip);
    clip.ready.catch(() => {});
  }
  return clip;
}
