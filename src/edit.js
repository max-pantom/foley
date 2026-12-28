// editCue(): changes one cue inside the text of sound.js and leaves every other character alone. Runs in Node and in the browser.

// ---------- a small JavaScript tokenizer: enough to know what is code and what is a string, comment or regex ----------
const REGEX_AFTER = new Set('return typeof instanceof in of new delete void throw case do else yield await'.split(' '));
const PUNCT = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '>>', '**'];
const WORD = /[\p{ID_Start}$_#\\][\p{ID_Continue}$\u200c\u200d\\]*/uy, NUMBER = /0[xXbBoO][\da-fA-F_]+n?|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:[eE][+-]?\d+)?n?/y;
const lineOf = (s, i) => s.slice(0, i).split('\n').length;

/** [{ type: 'word'|'number'|'string'|'template'|'regex'|'punct', text, start, end, comment }]. comment: true when a comment sits just before the token. */
export function tokenize(src, from = 0, inTemplate = false) {
  const out = [], braces = [], parens = []; let i = from, comment = false;
  const fail = (what, at) => { throw new Error(`sound.js line ${lineOf(src, at)}: ${what} is never closed`); };
  const push = (type, end, extra) => { out.push({ type, text: src.slice(i, end), start: i, end, comment, ...extra }); comment = false; i = end; };
  const valueBefore = () => { // true when a "/" here means divide
    const p = out.at(-1); if (!p) return false;
    if (p.type === 'word') return !REGEX_AFTER.has(p.text) || out.at(-2)?.text === '.';
    if (p.type !== 'punct') return true;
    if (p.text === ')') return !p.control;
    if (p.text === '}') return !p.block;
    if (p.text === '++' || p.text === '--') { const q = out.at(-2); return !!q && (q.type === 'word' || q.text === ')' || q.text === ']'); }
    return p.text === ']';
  };
  if (from === 0 && src.startsWith('#!')) i = (src.indexOf('\n') + 1 || src.length + 1) - 1;
  while (i < src.length) {
    const c = src[i];
    if (/\s|\uFEFF/.test(c)) { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? src.length : e; comment = true; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) fail('a comment', i); i = e + 2; comment = true; continue; }
    if (c === '"' || c === "'") { let j = i + 1; while (src[j] !== c) { if (src[j] === '\\') j++; if (j >= src.length || src[j] === '\n' && src[j - 1] !== '\\') fail('a string', i); j++; } push('string', j + 1); continue; }
    if (c === '`') { let j = i + 1; while (src[j] !== '`') { if (j >= src.length) fail('a template string', i); if (src[j] === '\\') j += 2; else if (src[j] === '$' && src[j + 1] === '{') j = tokenize(src, j + 2, true).stop; else j++; } push('template', j + 1); continue; }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] || ''))) { NUMBER.lastIndex = i; NUMBER.exec(src); push('number', NUMBER.lastIndex); continue; }
    WORD.lastIndex = i; if (WORD.exec(src)) { push('word', WORD.lastIndex); continue; }
    if (c === '/' && !valueBefore()) { let j = i + 1, set = false; while (src[j] !== '/' || set) { if (j >= src.length || src[j] === '\n') fail('a regular expression', i); if (src[j] === '\\') j++; else if (src[j] === '[') set = true; else if (src[j] === ']') set = false; j++; } j++; while (/[a-z]/.test(src[j] || '')) j++; push('regex', j); continue; }
    if (c === '{') { const p = out.at(-1), block = !p || (p.type === 'punct' ? [')', ';', '{', '}', '=>'].includes(p.text) && !(p.text === '{' && !p.block) : p.type === 'word' ? ['else', 'do', 'try', 'finally'].includes(p.text) || /^(class|extends)$/.test(out.at(-2)?.text) : false); braces.push(block); push('punct', i + 1, { block }); continue; }
    if (c === '}') { if (!braces.length && inTemplate) { out.stop = i + 1; return out; } push('punct', i + 1, { block: braces.pop() ?? true }); continue; }
    if (c === '(') { const p = out.at(-1); parens.push(p?.type === 'word' && ['if', 'while', 'for', 'with'].includes(p.text) && out.at(-2)?.text !== '.'); push('punct', i + 1); continue; }
    if (c === ')') { push('punct', i + 1, { control: parens.pop() }); continue; }
    const p = PUNCT.find((x) => src.startsWith(x, i)); push('punct', i + (p === '?.' && /\d/.test(src[i + 2] || '') ? 1 : p?.length || 1));
  }
  if (inTemplate) fail('a template string', from);
  return out;
}

const OPEN = { '(': ')', '[': ']', '{': '}' }, isP = (t, x) => t?.type === 'punct' && t.text === x;
const closeOf = (T, i) => { let d = 0; for (let j = i; j < T.length; j++) if (T[j].type === 'punct') { if (OPEN[T[j].text]) d++; else if (')]}'.includes(T[j].text) && !--d) return j; } throw new Error(`a ${T[i].text} is never closed`); };
/** Splits what is between two brackets at its top-level commas: [[first token, last token], ...]. An empty slot is null. */
const listOf = (T, open) => {
  const end = closeOf(T, open), out = []; let a = open + 1;
  for (let j = a; j <= end; j++) { if (j < end && T[j].type === 'punct' && OPEN[T[j].text]) j = closeOf(T, j); else if (j === end || isP(T[j], ',')) { if (j > a) out.push([a, j - 1]); else if (j < end) out.push(null); a = j + 1; } }
  return out;
};
const wordOf = (T, [a, b]) => (a === b && T[a].type === 'word' ? T[a].text : null);
const unquote = (t) => t.slice(1, -1).replace(/\\(.)/g, '$1');

/** Every import in a file: [{ start, end, specifier, dynamic, statement: [start, end] }]. start..end covers the quoted path. */
export function findImports(src) {
  const T = tokenize(src), out = [], add = (t, dynamic, a, b) => out.push({ start: t.start, end: t.end, specifier: unquote(t.text), dynamic, statement: [T[a].start, isP(T[b + 1], ';') ? T[b + 1].end : T[b].end] });
  for (let i = 0; i < T.length; i++) {
    const t = T[i]; if (t.type !== 'word' || isP(T[i - 1], '.') || isP(T[i + 1], ':')) continue;
    if (t.text === 'import' && T[i + 1]?.type === 'string') add(T[i + 1], false, i, i + 1);
    else if (t.text === 'import' && isP(T[i + 1], '(')) { if (T[i + 2]?.type === 'string') add(T[i + 2], true, i, i + 3); }
    else if ((t.text === 'import' && !isP(T[i + 1], '.')) || (t.text === 'export' && (isP(T[i + 1], '{') || isP(T[i + 1], '*')))) {
      let j = i + 1; while (T[j] && !(T[j].text === 'from' && T[j + 1]?.type === 'string') && !isP(T[j], ';')) { if (isP(T[j], '{')) { j = closeOf(T, j); if (t.text === 'export' && T[j + 1]?.text !== 'from') break; } j++; }
      if (T[j]?.text === 'from' && T[j + 1]?.type === 'string') { add(T[j + 1], false, i, j + 1); i = j + 1; }
    }
  }
  return out;
}

// ---------- finding the cues ----------
const BY_CODE = 'Its cues are made by code, so they cannot be changed as text';
function sceneCall(T) { // the scene( that the file exports
  const names = new Set(['scene', 'mix']);
  T.forEach((t, i) => { if (t.text === 'as' && names.has(T[i - 1]?.text) && T[i + 1]?.type === 'word' && !isP(T[i - 2], '*')) names.add(T[i + 1].text); });
  const isCall = (i) => names.has(T[i]?.text) && T[i].type === 'word' && isP(T[i + 1], '(') && T[i - 1]?.text !== 'function';
  const skipName = (i) => (T[i]?.type === 'word' && isP(T[i + 1], '.') ? i + 2 : i); // foley.scene(...)
  const d = T.findIndex((t, i) => t.text === 'export' && T[i + 1]?.text === 'default');
  if (d >= 0) {
    const a = skipName(d + 2); if (isCall(a)) return a;
    if (T[d + 2]?.type === 'word') { const v = T.findIndex((t, i) => i < d && ['const', 'let', 'var'].includes(t.text) && T[i + 1]?.text === T[d + 2].text && isP(T[i + 2], '=')); if (v >= 0 && isCall(skipName(v + 3))) return skipName(v + 3); }
  }
  throw new Error(`There is no "export default scene({ ... }, [ ... ])" in this file. ${BY_CODE}`);
}
function cuesArray(T) { // the [ that opens the list of cues
  const at = sceneCall(T), args = listOf(T, at + 1);
  if (!args[1]) throw new Error(`scene() has no list of cues. ${BY_CODE}`);
  const [a, b] = args[1];
  if (isP(T[a], '[') && closeOf(T, a) === b) return a;
  const name = wordOf(T, args[1]); // const cues = [ ... ], used once, reads the same as writing it in place
  if (name && T.filter((t) => t.type === 'word' && t.text === name).length === 2) {
    const v = T.findIndex((t, i) => t.text === 'const' && T[i + 1]?.text === name && isP(T[i + 2], '=') && isP(T[i + 3], '['));
    if (v >= 0) { const next = T[closeOf(T, v + 3) + 1]; if (!next || !(next.type === 'template' || next.type === 'punct' && next.text !== ';')) return v + 3; }
  }
  throw new Error(`The list of cues in scene() is not written out as [[seconds, clip], ...]. ${BY_CODE}`);
}

/** How many cues are written out in the file, or an error that says why they cannot be read. */
export function countCues(src) {
  const T = tokenize(src), list = listOf(T, cuesArray(T));
  if (list.some((e) => !e || isP(T[e[0]], '...'))) throw new Error(`The list of cues has a "..." in it. ${BY_CODE}`);
  return list.length;
}
/** The video named in scene({ video: '...' }), or null. */
export function findVideo(src) {
  try {
    const T = tokenize(src), first = listOf(T, sceneCall(T) + 1)[0]; if (!first || !isP(T[first[0]], '{')) return null;
    for (const p of listOf(T, first[0])) if (p && keyOf(T, p) === 'video' && T[p[0] + 2]?.type === 'string' && p[1] === p[0] + 2) return unquote(T[p[0] + 2].text);
  } catch { /* no scene to read */ } return null;
}
const keyOf = (T, [a, b]) => { const t = T[a]; if (t.type === 'string') return unquote(t.text); return t.type === 'word' && (a === b || isP(T[a + 1], ':')) ? t.text : null; };

// ---------- the edit ----------
/** The value each option has when it is left out. */
export const NEUTRAL = { gain: 0, pan: 0, hit: 0, mute: false, take: 0, heavy: 0, bright: 0, soft: 0, long: 1, size: 1 };
const KEYS = ['at', 'name', 'music', ...Object.keys(NEUTRAL)], tidy = (x) => String(+x.toFixed(3));
const write = (k, v) => { if (typeof v === 'number' && Number.isFinite(v)) return tidy(v); if (typeof v === 'boolean') return String(v); if (typeof v === 'string') return `'${v.replace(/[\\']/g, '\\$&').replace(/\n/g, '\\n').replace(/[\r\u2028\u2029]/g, '')}'`; throw new Error(`${k} cannot be ${JSON.stringify(v)}. Use a number, true, false or text`); };

/**
 * Returns the source with one cue changed: editCue(source, 2, { at: 3.1, heavy: 0.4, gain: -3, mute: true }).
 * An option set to its neutral value, null or undefined is taken out. `neutral` replaces those values when the sound itself was made with others.
 * `was` is the time the cue has now: with it, a time written as code (T.door) becomes T.door + 0.1 and keeps its meaning.
 */
export function editCue(src, cueIndex, change, { neutral = {}, was } = {}) {
  for (const k of Object.keys(change || {})) if (!KEYS.includes(k)) throw new Error(`A cue has no "${k}" to change. Use: ${KEYS.join(', ')}`);
  const T = tokenize(src), list = listOf(T, cuesArray(T)), plain = { ...NEUTRAL, ...neutral }, edits = [];
  if (!Number.isInteger(cueIndex) || cueIndex < 0) throw new Error(`The cue number should be 0 or more, got ${cueIndex}`);
  if (list.slice(0, cueIndex + 1).some((e) => !e || isP(T[e[0]], '...'))) throw new Error(`The list of cues has a "..." in it. ${BY_CODE}`);
  if (cueIndex >= list.length) throw new Error(`There is no cue ${cueIndex + 1}. This file has ${list.length}`);
  const [a, b] = list[cueIndex];
  if (!isP(T[a], '[') || closeOf(T, a) !== b) throw new Error(`Cue ${cueIndex + 1} is not written out as [seconds, clip, { options }]. ${BY_CODE}`);
  const parts = listOf(T, a);
  if (parts.length < 2 || parts.length > 3 || parts.some((p) => !p || isP(T[p[0]], '...'))) throw new Error(`Cue ${cueIndex + 1} is not written out as [seconds, clip, { options }]. ${BY_CODE}`);
  const [time, clip, opts] = parts, put = (from, to, text) => edits.push({ from, to, text });

  if (change.at !== undefined && change.at !== null) {
    if (typeof change.at !== 'number' || !Number.isFinite(change.at)) throw new Error(`at should be a time in seconds, got ${change.at}`);
    const [p, q] = time, literal = T[q].type === 'number' && (p === q || (q === p + 1 && ['-', '+'].includes(T[p].text)));
    if (literal || was === undefined) { if (!literal || +src.slice(T[p].start, T[q].end).replace(/[\s_]/g, '') !== +tidy(change.at)) put(T[p].start, T[q].end, tidy(change.at)); }
    else {
      const by = +tidy(change.at - was), sign = T[q - 1], before = T[q - 2];
      let top = true; for (let j = p; j <= q; j++) { if (OPEN[T[j].text] && T[j].type === 'punct') j = closeOf(T, j); else if (['?', '=>', ',', '||', '&&', '??', '<<', '>>', '>>>', '&', '|', '^', '=', '<', '>', '<=', '>=', '==', '===', '!=', '!=='].includes(T[j].text)) top = false; }
      const tail = top && T[q].type === 'number' && (isP(sign, '+') || isP(sign, '-')) && before && (before.type !== 'punct' || ')]'.includes(before.text)); // already "T.door + 0.1"
      if (by && tail) { const sum = +tidy((sign.text === '-' ? -1 : 1) * +T[q].text.replace(/_/g, '') + by); if (sum) put(sign.start, T[q].end, `${sum < 0 ? '-' : '+'} ${tidy(Math.abs(sum))}`); else put(before.end, T[q].end, ''); }
      else if (by) { if (!top) { put(T[p].start, T[p].start, '('); } put(T[q].end, T[q].end, `${top ? '' : ')'} ${by < 0 ? '-' : '+'} ${tidy(Math.abs(by))}`); }
    }
  }

  const want = Object.entries(change).filter(([k]) => k !== 'at').map(([k, v]) => [k, v === null || v === undefined || v === plain[k] || (typeof v === 'number' && typeof plain[k] === 'number' && tidy(v) === tidy(plain[k])) ? null : write(k, v)]);
  if (want.length) {
    const add = want.filter(([, v]) => v !== null), joined = (l) => l.map(([k, v]) => `${k}: ${v}`).join(', ');
    if (!opts) { if (add.length) put(T[clip[1]].end, T[clip[1]].end, `, { ${joined(add)} }`); }
    else if (!isP(T[opts[0]], '{') || closeOf(T, opts[0]) !== opts[1]) { // the options are a variable or a call
      const all = want.map(([k, v]) => [k, v ?? (plain[k] === undefined ? 'undefined' : write(k, plain[k]))]), one = opts[0] === opts[1];
      put(T[opts[0]].start, T[opts[0]].start, one ? '{ ...' : '{ ...('); put(T[opts[1]].end, T[opts[1]].end, `${one ? '' : ')'}, ${joined(all)} }`);
    } else editOptions(src, T, clip, opts, want, plain, put, joined);
  }
  return edits.sort((x, y) => y.from - x.from || y.to - x.to).reduce((s, e) => s.slice(0, e.from) + e.text + s.slice(e.to), src);
}

function editOptions(src, T, clip, [open, close], want, plain, put, joined) {
  const props = listOf(T, open).filter(Boolean), spread = props.findLastIndex((p) => isP(T[p[0]], '...') || keyOf(T, p) === null), gone = new Set(), fresh = [];
  for (const [k, v] of want) {
    const i = props.findLastIndex((p) => keyOf(T, p) === k), hidden = spread > i; // something after it, or a spread, could still set this option
    const text = v ?? (spread >= 0 ? (plain[k] === undefined ? 'undefined' : write(k, plain[k])) : null);
    if (text === null) props.forEach((p, j) => { if (keyOf(T, p) === k) gone.add(j); });
    else if (i < 0 || hidden) { if (v !== null || spread >= 0) fresh.push([k, text]); if (i >= 0) gone.add(i); }
    else { const [p, q] = props[i]; if (p === q) put(T[p].end, T[p].end, `: ${text}`); else if (src.slice(T[p + 2].start, T[q].end) !== text) put(T[p + 2].start, T[q].end, text); }
  }
  const left = props.filter((_, j) => !gone.has(j)), commented = T.slice(clip[1] + 1, close + 1).some((t) => t.comment);
  if (!left.length && !fresh.length) { // nothing left: take the whole object out, unless a comment lives in it
    if (!gone.size) return;
    if (!commented) return void put(T[clip[1]].end, T[close].end, '');
  }
  if (!left.length && fresh.length && !commented) return void put(T[open].start, T[close].end, `{ ${joined(fresh)} }`);
  for (let j = 0; j < props.length; j++) if (gone.has(j)) { // take a run of neighbours together, with the commas they leave behind
    let e = j; while (gone.has(e + 1)) e++;
    const after = T[props[e][1] + 1], last = e === props.length - 1, first = T[props[j][0]], tight = first.comment ? first.start : T[props[j][0] - 1].end;
    if (!last) { const next = T[props[e + 1][0]]; if (next.comment) put(tight, after.end, ''); else put(first.start, next.start, ''); } // a comment before the next option stays
    else if (j > 0) { const c = T[props[j - 1][1] + 1]; if (c.comment || first.comment) put(tight, isP(after, ',') ? after.end : T[props[e][1]].end, ''); else put(c.start, T[props[e][1]].end, ''); }
    else put(tight, isP(after, ',') ? after.end : T[props[e][1]].end, '');
    j = e;
  }
  if (fresh.length) {
    if (!left.length) return void put(T[open].end, T[open].end, ` ${joined(fresh)}${props.length ? '' : ' '}`);
    const last = left.at(-1), end = T[last[1]].end, before = src.slice(0, T[last[0]].start), indent = /(?:^|\n)([ \t]*)$/.exec(before);
    if (!indent || !src.slice(T[open].end, T[last[0]].start).includes('\n')) return void put(end, end, `, ${joined(fresh)}`);
    const line = `${src.includes('\r\n') ? '\r\n' : '\n'}${indent[1]}${joined(fresh)}`, rest = /^(,?)[ \t]*(\/\/[^\r\n]*|\/\*(?:(?!\*\/)[^\r\n])*\*\/)?[ \t]*(?=\r?\n)/.exec(src.slice(end)); // one option per line: write a new line below, after any comment
    if (!rest || gone.has(props.length - 1)) return void put(end, end, `,${line}`);
    if (!rest[1]) put(end, end, ',');
    put(end + rest[0].length, end + rest[0].length, line + rest[1]);
  }
}
