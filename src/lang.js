import { jam } from './jam.js';
import { registerSamples } from './samples.js';
import { sine, cosine, saw, ramp, triangle, square, perlin, random, curve } from './pattern.js';

// Track assignments leave expression boundaries to JavaScript, including automatic semicolon insertion.
const lexical = /\s+|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|`(?:\\[\s\S]|[^`\\])*`|[\p{ID_Start}$_][\p{ID_Continue}$\u200c\u200d]*|=>|./gu;
const identifier = /^[\p{ID_Start}$_]/u;
const patternArg = new Map(Object.entries({
  note: 0, n: 0, harmony: 0, chord: 0, s: 0,
  beat: 1, drum: 1, wave: 1, synth: 1,
}));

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
      return (...args) => descriptor(items.map((item) => ({ ...item, ops: [...item.ops, [name, args]] })));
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
  return descriptor([{ inst, text, source, patternKind, ops }]);
}
const beat = (inst, pat) => pattern(inst, pat, 'drum');
const note = (pat) => pattern('felt', pat, 'note');
const harmony = (pat) => pattern('parlor', pat, 'chord');
const wave = (inst, pat) => pattern(inst, pat, 'note');
const synth = (spec, pat) => typeof spec === 'string' ? wave(spec, pat) : pattern('felt', pat, 'note', [['synth', [spec]]]);
const stack = (...handles) => descriptor(handles.flatMap(itemsOf));
const transform = (method) => (...args) => (part) => part[method](...args);

export function compileSong(source, { url, filename } = {}) {
  const options = filename ? { name: filename } : {};
  const commands = [], transforms = [], loading = [];
  let destination = commands;
  const setting = (name) => (value) => { options[name] = value; };
  const timeSetting = (name) => (value, opts) => {
    if (opts === undefined && destination === commands) options[name] = value;
    else destination.push((j) => j[name](value, opts));
  };
  const track = (name, handle) => {
    const items = itemsOf(handle);
    destination.push((j, context) => items.forEach(({ inst, text, source, patternKind, ops }, i) => {
      const base = i ? `${name}-${i + 1}` : name;
      let id = base;
      for (let suffix = 2; context.ids.has(id); suffix++) id = `${base}-${suffix}`;
      context.ids.add(id);
      const part = j.play(inst, text, { id, source, patternKind }).name(name);
      for (const [method, args] of ops) part[method](...args);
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
    seed: setting('seed'), level: setting('level'), end: setting('end'), room: setting('room'),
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
    sine, cosine, saw, ramp, triangle, tri: triangle, square, perlin, random, rand: random, curve,
    rev: (part) => part.rev(), fast: transform('fast'), slow: transform('slow'),
    add: transform('add'), octave: transform('octave'), pan: transform('pan'),
    __named: (name) => ({ set part(handle) { track(name, handle); } }),
    __literal: (text, start) => literal(source, text, start),
  };
  new Function(...Object.keys(prelude), `"use strict";\n{\n${rewrite(source)}\n}`)(...Object.values(prelude));
  const clip = jam(options, (j) => {
    const context = { ids: new Set(), parts: [] };
    commands.forEach((run) => run(j, context));
    for (const fn of transforms) for (const part of context.parts) fn(part);
  });
  if (loading.length) {
    clip.ready = Promise.all(loading).then(() => clip);
    clip.ready.catch(() => {});
  }
  return clip;
}
