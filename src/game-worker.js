// Makes a kit's sounds away from the game's thread. game.js starts this file as a module Worker.
//
// With a bundler that cannot copy a kit file as it is, write your own worker of two lines and hand it to load():
//   import { serve } from 'foley/src/game-worker.js'; import kit from './sound.js'; serve(kit);
//   const sfx = await load(new Worker(new URL('./my-worker.js', import.meta.url), { type: 'module' }));
import * as api from './index.js';
import { NAME } from './dsp.js';

let own = null;
/** Use a kit that was imported in the normal way, instead of fetching one by URL. */
export const serve = (kit) => { own = kit; };

/** The order takes are made in: two of everything first (enough to never repeat), then the rest. `first` names jump the queue. */
export function order(sounds, first = []) {
  const names = [...new Set([...first.filter((n) => Object.hasOwn(sounds, n)), ...Object.keys(sounds)])], early = [], late = [];
  for (const name of names) for (let take = 0; take < sounds[name].takes; take++) (take < 2 ? early : late).push({ name, take });
  return [...early, ...late];
}

/** Take 0, 1, 2... of a kit sound. The game, the worker and exportKit all use the same seeds, so they all make the same takes. */
export function perform(sounds, { name, take }) {
  const clip = sounds[name].make(take + 1);
  if (!clip?.L || !clip?.R) throw new Error(`kit sound "${name}": make(seed) should return a clip from sound() or music(). Did you forget to return it?`);
  return clip;
}

// ---------- loading a kit module without a bundler ----------
// A browser cannot resolve `import ... from 'foley'` inside a Worker (import maps do not reach there), so we fetch the kit,
// point that import at the copy of the API already loaded here, and import the result.

/** Every import path written in a piece of code: [{ start, end, path }]. Skips comments, strings, templates and regular expressions. */
export function importsOf(code) {
  const out = [], word = /[\p{ID_Start}$_][\p{ID_Continue}$]*/uy, depth = [];
  let i = 0, prev = '', before = '', close = null; // the last two things read
  const seen = (x) => { before = prev; prev = x; };
  const template = () => { for (; i < code.length; i++) { if (code[i] === '\\') i++; else if (code[i] === '`') { i++; seen('`'); return; } else if (code[i] === '$' && code[i + 1] === '{') { i += 2; depth.push('$'); seen('{'); return; } } };
  while (i < code.length) {
    const c = code[i];
    if (/\s/.test(c)) i++;
    else if (c === '/' && code[i + 1] === '/') { const n = code.indexOf('\n', i); i = n < 0 ? code.length : n; }
    else if (c === '/' && code[i + 1] === '*') { const n = code.indexOf('*/', i + 2); i = n < 0 ? code.length : n + 2; }
    else if (c === '"' || c === "'") {
      const start = i++; while (i < code.length && code[i] !== c && code[i] !== '\n') i += code[i] === '\\' ? 2 : 1;
      i++; if (prev === 'from' || prev === 'import' || (prev === '(' && before === 'import')) out.push({ start, end: i, path: code.slice(start + 1, i - 1) });
      seen('"');
    } else if (c === '`') { i++; template(); }
    else if (c === '/' && (!prev || /^[({[,;:=!&|?+\-*%<>~^]$|^(return|typeof|case|in|of|delete|void|throw|new|else|do|await|yield)$/.test(prev))) {
      let set = false; for (i++; i < code.length && code[i] !== '\n'; i++) { if (code[i] === '\\') i++; else if (code[i] === '[') set = true; else if (code[i] === ']') set = false; else if (code[i] === '/' && !set) break; }
      i++; seen('"');
    } else {
      word.lastIndex = i; close = word.exec(code);
      if (close) { i += close[0].length; seen(prev === '.' ? '.name' : close[0]); }
      else { i++; if (c === '{') depth.push('{'); if (c === '}' && depth.pop() === '$') { template(); continue; } seen(c); }
    }
  }
  return out;
}

const HERE = new URL('./', import.meta.url).href;
async function source(url, from) {
  const file = url.startsWith('data:') ? 'the kit' : url;
  let r; try { r = await fetch(url); } catch (e) { throw new Error(`Could not load ${file}${from}. ${url.startsWith('file:') ? 'Browsers need a web server for this, a file:// page cannot do it' : e.message}`); }
  if (!r.ok) throw new Error(`Could not load ${file}${from}: the server answered ${r.status}`);
  const code = await r.text();
  if (/^\s*</.test(code)) throw new Error(`Could not load ${file}${from}: the server sent a web page instead of code. Check the path`);
  return code;
}

/** Import a kit by URL. Relative imports work. `foley` is the only package a kit can import. */
export async function loadKit(url) {
  const files = new Map(), blobs = [];
  const visit = async (href, from) => {
    if (files.has(href)) return;
    const f = { href, links: [], dirty: false }; files.set(href, f);
    f.code = await source(href, from);
    for (const q of importsOf(f.code)) {
      const { path } = q;
      if (path === NAME) f.dirty = q.api = true;
      else if (path.startsWith(`${NAME}/src/`)) { f.dirty = true; q.to = new URL(path.slice(NAME.length + 5), HERE).href; }
      else if (/^(\.{0,2}\/|[a-z][a-z\d+.-]*:)/i.test(path)) {
        try { q.to = new URL(path, href).href; } catch { throw new Error(`${href} imports "${path}", which cannot be found from there. The bundler turned the kit into inline text; use your own worker instead, see the top of game-worker.js`); }
        if (!/^(blob|data):/.test(q.to) && !/\.json($|\?)/.test(q.to) && !q.to.startsWith(HERE) && new URL(q.to).origin === new URL(href).origin) { q.file = q.to; await visit(q.to, ` (imported by ${href})`); }
      } else throw new Error(`${href} imports "${path}". A kit can import "${NAME}" and files next to it (./sounds/doors.js). For other packages use your own worker, see the top of game-worker.js`);
      f.links.push(q);
    }
  };
  await visit(url, '');
  for (let again = true; again;) { again = false; for (const f of files.values()) if (!f.dirty && f.links.some((q) => q.file && files.get(q.file).dirty)) f.dirty = again = true; } // needs changing if anything it imports does
  const shim = () => { globalThis[Symbol.for(NAME)] = api; return `const api = globalThis[Symbol.for(${JSON.stringify(NAME)})]; export const { ${Object.keys(api).filter((k) => k !== 'default').join(', ')} } = api;`; };
  const blob = (code) => { const b = URL.createObjectURL(new Blob([code], { type: 'text/javascript' })); blobs.push(b); return b; };
  let core; const open = new Set();
  const address = (f) => {
    if (!f.dirty) return f.href; if (f.blob) return f.blob;
    if (open.has(f.href)) throw new Error(`${[...open, f.href].map((h) => h.split('/').pop()).join(' imports ')}. Files of a kit cannot import each other in a circle`);
    open.add(f.href); let code = '', at = 0;
    for (const q of f.links) { code += f.code.slice(at, q.start) + JSON.stringify(q.api ? (core ??= blob(shim())) : q.file ? address(files.get(q.file)) : q.to); at = q.end; }
    code = (code + f.code.slice(at)).replaceAll('import.meta.url', JSON.stringify(f.href));
    open.delete(f.href); return (f.blob = blob(`${code}\n//# sourceURL=${f.href}`)); // errors still name the real file and line
  };
  try {
    const kit = (await import(/* @vite-ignore */ /* webpackIgnore: true */ address(files.get(url)))).default;
    if (kit?.kind !== 'kit') throw new Error(`${url} should end with: export default kit({ jump: { takes: 4, make: seed => sound(...) } })`);
    return kit;
  } finally { for (const b of blobs) URL.revokeObjectURL(b); }
}

/** An error in one line, with the file and line it came from when the browser tells us. */
export const explain = (e) => { const at = /([\w.-]+\.m?js)(?:\?[^:]*)?:(\d+)/.exec(String(e?.stack || '').split('\n').filter((l) => !l.includes(HERE)).join('\n')); return `${e?.message || e}${at ? ` (${at[1]}, line ${at[2]})` : ''}`; };

// ---------- the worker itself ----------
if (typeof WorkerGlobalScope !== 'undefined' && globalThis instanceof WorkerGlobalScope) {
  addEventListener('message', async ({ data }) => {
    if (data?.type !== 'open') return;
    try {
      const kit = own || (await loadKit(data.url)), jobs = order(kit.sounds, data.first);
      postMessage({ type: 'kit', sounds: Object.entries(kit.sounds).map(([name, s]) => ({ name, takes: s.takes })) });
      for (const job of jobs) {
        try {
          const clip = perform(kit.sounds, job), L = clip.L.slice(), R = clip.R.slice(); // copies: the kit may hand out the same clip twice
          postMessage({ type: 'take', ...job, L, R }, [L.buffer, R.buffer]);
        } catch (e) { postMessage({ type: 'fail', ...job, message: explain(e) }); }
      }
      postMessage({ type: 'done' });
    } catch (e) { postMessage({ type: 'broken', message: explain(e) }); }
  });
}
