// Runs inside the locked-down process that run.js starts: shuts every door, loads the agent's file, writes what it made. Do not import this.
import { readFileSync, realpathSync, writeFileSync, writeSync } from 'node:fs';
import { isBuiltin, registerHooks } from 'node:module';
import { basename, extname, isAbsolute, join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { format } from 'node:util';
import { NAME } from './dsp.js';
import './samples-node.js';
import * as api from './index.js';
import './child-fs.js'; // loaded now, because it needs the real process

const real = process, ROOT = process.argv[2], SRC = new URL('.', import.meta.url).href;
const { nonce, file, out, base, videoSeconds, spectrogram: wantPicture } = JSON.parse(readFileSync(0, 'utf8'));
const toJSON = JSON.stringify, exit = real.reallyExit?.bind(real) ?? real.exit.bind(real); // kept before the agent's code can change them
const write = (fd, text) => { const b = Buffer.from(text); for (let i = 0; i < b.length;) try { i += writeSync(fd, b, i); } catch (e) { if (e.code !== 'EAGAIN') throw e; } };
const send = (m) => write(3, toJSON({ nonce, ...m }) + '\n');
let answered = false;
const finish = (result) => { if (answered) return; answered = true; send({ result }); exit(0); };

const isMissing = (e, name) => e.code === 'ERR_MODULE_NOT_FOUND' && String(e.message).includes(name);
const optional = async (name) => { try { return await import(`./${name}`); } catch (e) { if (isMissing(e, name)) return null; throw e; } };
const tools = { report: (await optional('report.js'))?.report, spectrogram: out && wantPicture ? (await optional('spectrogram.js'))?.spectrogram : null, exportKit: out ? (await optional('kit.js'))?.exportKit : null };
send({ phase: 'ready' });

// ---------- what a file may import ----------
const NETWORK = /^(net|http|https|http2|dgram|dns|tls|inspector|quic)(\/|$)/, HARMLESS = ['path', 'path/posix', 'url', 'util', 'assert', 'assert/strict', 'buffer', 'events', 'string_decoder', 'timers', 'timers/promises', 'perf_hooks'];
const refuse = (message, parent, find) => { throw Object.assign(new Error(message), { blocked: true, where: parent?.startsWith('file:') ? { file: fileURLToPath(parent), find } : { file, find } }); };
const inside = (p) => { const r = relative(ROOT, p); return r === '' || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)); };
const how = `A file can import '${NAME}', its own files ('./thunder.js') and these: node:fs (reading only), ${HARMLESS.map((b) => `node:${b}`).join(', ')}`;
registerHooks({
  resolve(name, context, next) {
    const parent = context.parentURL;
    if (parent?.startsWith(SRC) && parent !== import.meta.url) return next(name, context); // the engine's own files
    if (name === NAME) return { url: new URL('index.js', SRC).href, format: 'module', shortCircuit: true };
    const builtin = name.startsWith('node:') ? name.slice(5) : isBuiltin(name) ? name : null;
    if (builtin) {
      if (builtin === 'fs' || builtin === 'fs/promises') return { url: new URL(builtin === 'fs' ? 'child-fs.js' : 'child-fs-promises.js', SRC).href, format: 'module', shortCircuit: true };
      if (HARMLESS.includes(builtin)) return next(name, context);
      if (NETWORK.test(builtin)) refuse(`Importing ${name} is blocked: sound code has no network. ${how}`, parent, name);
      if (builtin === 'child_process' || builtin === 'worker_threads' || builtin === 'cluster') refuse(`Importing ${name} is blocked: sound code may not start other programs or workers. ${how}`, parent, name);
      refuse(`Importing ${name} is blocked. ${how}`, parent, name);
    }
    if (/^https?:/.test(name)) refuse(`Importing ${name} is blocked: sound code has no network. ${how}`, parent, name);
    let url; try { url = /^(\.{0,2}\/|file:)/.test(name) ? new URL(name, parent) : null; } catch { url = null; }
    if (!url) refuse(`Cannot import "${name}". ${how}`, parent, name);
    let path = fileURLToPath(url);
    if (!inside(path)) refuse(`Importing ${name} is blocked: it is outside the project folder (${ROOT})`, parent, name);
    try { path = realpathSync(path); } catch { refuse(`There is no file ${relative(ROOT, path)}, imported as "${name}"${extname(path) ? '' : `. Write the ending too: '${name}.js'`}`, parent, name); }
    if (!inside(path)) refuse(`Importing ${name} is blocked: the link leads outside the project folder (${ROOT})`, parent, name);
    if (!['.js', '.mjs', '.json'].includes(extname(path))) refuse(`Cannot import "${name}": only .js, .mjs and .json files`, parent, name);
    return { url: pathToFileURL(path).href, format: extname(path) === '.json' ? 'json' : 'module', shortCircuit: true, importAttributes: context.importAttributes };
  },
  load(url, context, next) {
    if (!url.startsWith('file:') || url.startsWith(SRC)) return next(url, context);
    return { format: context.format, source: readFileSync(new URL(url)), shortCircuit: true };
  },
});

// ---------- what a file finds around it ----------
const blocked = (what, why) => function () { throw Object.assign(new Error(`${what} is blocked: ${why}`), { blocked: true }); };
const set = (name, value) => Object.defineProperty(globalThis, name, { value, writable: false, configurable: false, enumerable: false });
for (const name of ['fetch', 'WebSocket', 'WebSocketStream', 'EventSource', 'XMLHttpRequest']) set(name, blocked(`${name}()`, 'sound code has no network. Everything must be made from code'));
for (const name of ['BroadcastChannel', 'Worker', 'localStorage', 'sessionStorage', 'navigator']) set(name, undefined);
Object.defineProperty(Math, 'random', { value: blocked('Math.random()', 'it would give a different sound every time. Use s.R() inside sound(), or a seed'), writable: false, configurable: false });
const say = (...a) => { write(1, format(...a) + '\n'); };
set('console', Object.freeze({ log: say, info: say, warn: say, error: say, debug: say, trace: say, table: say, dir: say, group: say, groupEnd() {}, time() {}, timeEnd() {}, assert: (ok, ...a) => { if (!ok) say('Assertion failed', ...a); } }));
const now = real.hrtime.bind(real), hrtime = Object.assign((...a) => now(...a), { bigint: () => real.hrtime.bigint() });
const stop = blocked('process.exit()', 'let the file finish and `export default` the result');
for (const k of ['binding', '_linkedBinding', 'dlopen', 'getBuiltinModule', 'mainModule', 'kill', 'exit', 'abort', 'chdir', '_debugProcess', 'env']) try { Object.defineProperty(real, k, { value: k === 'env' ? {} : k === 'exit' ? stop : blocked(`process.${k}`, 'sound code only makes sound'), writable: false, configurable: false }); } catch { /* not in this version */ }
const nextTick = real.nextTick.bind(real);
real.on('uncaughtException', (e) => fail(e)); real.on('unhandledRejection', (e) => fail(e));
set('process', Object.freeze({ env: Object.freeze({}), argv: Object.freeze([]), platform: real.platform, version: real.version, versions: Object.freeze({ node: real.versions.node }), cwd: () => ROOT, exit: stop, hrtime, nextTick: (f, ...a) => nextTick(f, ...a), stdout: Object.freeze({ write: (x) => { write(1, String(x)); return true; } }), stderr: Object.freeze({ write: (x) => { write(1, String(x)); return true; } }) }));
if (videoSeconds != null) globalThis.__foleyVideoSeconds = videoSeconds;

// ---------- run it ----------
const NAMES = Object.keys(api);
function describe(e) {
  if (!(e instanceof Error) && typeof e?.stack !== 'string') return { type: 'runtime', message: `The code threw ${format(e).slice(0, 500)}. Throw an Error instead`, file, find: 'throw' };
  const stack = String(e.stack), error = { type: e.blocked || e.code === 'ERR_ACCESS_DENIED' ? 'blocked' : e instanceof SyntaxError ? 'syntax' : 'runtime', message: `${e.name && !['Error'].includes(e.name) ? `${e.name}: ` : ''}${e.message}`.slice(0, 4000), ...e.where };
  if (e.code === 'ERR_ACCESS_DENIED') error.message = `Blocked: the code tried to reach ${e.resource || 'something'} (${e.permission || 'no permission'}). It may only read its own project folder`;
  const wrong = /requested module '([^']+)' does not provide an export named '([^']+)'/.exec(e.message);
  if (wrong) error.message = wrong[1] === NAME ? `'${NAME}' has no "${wrong[2]}". It has: ${NAMES.join(', ')}` : `${wrong[1]} has no export called "${wrong[2]}"`;
  const head = /^(file:\/\/.*?):(\d+)\r?\n(.*)\r?\n([ \t]*)\^/.exec(stack);
  if (head) Object.assign(error, { file: fileURLToPath(head[1]), line: +head[2], column: head[4].length + 1 });
  else if (!error.find) for (const line of stack.split('\n')) { // the first step that is in the agent's own files
    const m = /(file:\/\/[^)]*?):(\d+):(\d+)\)?$/.exec(line); if (!m || m[1].startsWith(SRC)) continue;
    let path; try { path = fileURLToPath(m[1].replace(/\?.*$/, '')); } catch { continue; }
    if (inside(path)) { Object.assign(error, { file: path, line: +m[2], column: +m[3] }); break; }
  }
  return error;
}
let parsing = false;
function fail(e) {
  if (answered) return;
  const error = describe(e);
  if (parsing && error.type === 'syntax' && !error.line) { // only Node's own crash message says where a syntax error is, so crash on purpose and let run.js read it
    answered = true; send({ result: { ok: false, error } }); real.removeAllListeners('uncaughtException'); real.removeAllListeners('unhandledRejection'); setImmediate(() => { throw e; }); return;
  }
  finish({ ok: false, error });
}
const wrongExport = (value) => {
  const good = `Export one of these: export default scene({ video: 'clip.mp4' }, [[0.5, sound('tap', s => { s.click() })]]), or a sound(), a music(), or a kit({...}) for a game`;
  const got = value === undefined ? 'The file has no `export default`' : typeof value === 'function' ? '`export default` is a function. Call it, so that the result is exported' : Array.isArray(value) ? '`export default` is a list. Wrap the cues in scene({ ... }, [ ... ])' : typeof value?.then === 'function' ? '`export default` is a promise. Write `export default await ...`' : `\`export default\` is ${value === null ? 'null' : typeof value === 'object' ? 'an object that is not a sound' : `a ${typeof value}`}`;
  return { ok: false, error: { type: 'export', message: `${got}. ${good}`, file, find: value === undefined ? undefined : 'export default', ...(value === undefined ? { line: 1e9 } : {}) } };
};
// What the code of a song says, so that advice about it can name its parts.
function songOf(clip) {
  const events = clip.query ? clip.query(0, clip.bars) : clip.events, parts = new Map();
  for (const e of events ?? []) {
    const name = e.part ?? e.inst;
    if (!parts.has(name)) parts.set(name, { name, inst: e.inst, drum: !!e.drum, chords: false, notes: [], cutoffs: [] });
    const p = parts.get(name);
    if (e.chord && !e.drum) p.chords ||= /^parlor|pad|piano|keys|felt|grand/i.test(e.inst);
    if (Number.isFinite(e.note) && !e.drum) p.notes.push(e.note);
    if (Number.isFinite(e.mods?.cutoff)) p.cutoffs.push(e.mods.cutoff);
  }
  const middle = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  return { bpm: clip.bpm, key: clip.key ?? null, parts: [...parts.values()].slice(0, 24).map(({ notes, cutoffs, ...p }) => ({ ...p, low: notes.length > 0 && middle(notes) < 50, cutoff: cutoffs.length ? middle(cutoffs) : null })) };
}
const plain = (x) => x && JSON.parse(toJSON(x, (k, v) => (ArrayBuffer.isView(v) ? undefined : v)));

try {
  send({ phase: 'code' });
  const rawSource = readFileSync(file, 'utf8');
  const isBareSong = !/^\s*(?:import|export)\b/m.test(rawSource) && api.isSongCode(rawSource) && /\b(?:tempo|key|bars|length|harmony|chord|note|beat|drum|wave|synth|stack|track|section|all|master)\s*\(/.test(rawSource);
  let made;
  if (isBareSong) {
    parsing = true; made = api.compileSong(rawSource, { url: pathToFileURL(file).href, filename: basename(file, extname(file)) }); parsing = false;
    if (made?.ready) await made.ready;
  } else {
    parsing = true; const module = await import(pathToFileURL(file).href); parsing = false;
    made = module.default;
  }
  const isClip = ['sound', 'music', 'scene'].includes(made?.kind) && made.L instanceof Float32Array && made.R instanceof Float32Array, isKit = made?.kind === 'kit' && made.sounds && typeof made.sounds === 'object';
  if (!isClip && !isKit) finish(wrongExport(made));
  const files = [], warnings = [], save = (name, data) => { writeFileSync(join(out, name), data); files.push(name); };
  let report = null;
  if (isKit) {
    if (out) { if (!tools.exportKit) throw new Error('src/kit.js is missing, so kits cannot be written'); files.push(...(await tools.exportKit(made, out)).files); }
    if (tools.report) { const sounds = {}; for (const [name, { make }] of Object.entries(made.sounds)) sounds[name] = plain(tools.report(make(1))); report = { summary: { sounds: Object.keys(sounds).length }, cues: [], notes: Object.entries(sounds).flatMap(([sound, r]) => (r.notes || []).map((n) => ({ sound, ...n }))), sounds, text: Object.entries(sounds).map(([n, r]) => `== ${n} ==\n${r.text}`).join('\n\n') }; }
  } else {
    send({ phase: 'report' });
    if (out) save(`${base}.wav`, api.wav(made));
    if (tools.report) report = plain(tools.report(made)); else warnings.push('src/report.js is missing, so there is no report');
    if (report && made.kind === 'music') report.song = plain(songOf(made));
    if (out && wantPicture && !tools.spectrogram) warnings.push('src/spectrogram.js is missing, so there is no picture');
    if (tools.spectrogram) save('spectrogram.png', tools.spectrogram(made, { title: made.name }));
  }
  if (out && report) save('report.json', toJSON(report, null, 2));
  finish({ ok: true, kind: made.kind, name: isKit ? base : String(made.name), seconds: isKit ? null : made.L.length / api.SR, video: typeof made.video === 'string' ? made.video : null, files, report, warnings });
} catch (e) { fail(e); }
