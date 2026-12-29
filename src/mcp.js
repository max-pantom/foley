// The MCP server, by hand: JSON-RPC 2.0, one message per line, over stdin and stdout. Nothing else may ever be printed on stdout.
import { spawn } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { NAME } from './dsp.js';
import { check, kit, render } from './render.js';
import { TOPICS, docs } from './docs.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const PACKAGE = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')), COMMAND = fileURLToPath(new URL('../bin/foley.js', import.meta.url));

export const INSTRUCTIONS = `${NAME} makes sound effects and live-coded music as JavaScript for videos, web animations, games, and standalone music sessions. It includes 49 CC0 1.0 recorded instruments, 47 synths, 28 built-in instruments, procedural sound design, and the jam() pattern language with signals, music theory, styles, and a live browser Studio. No AI audio model is used; the same code always gives the same audio. You cannot hear, so read the numbers and look at the pictures that come back.

Choose the right tool for the request:
- Beats, loops, live music, or rich multi-part arrangements: write a jam() file (read docs topics "jam", "theory", "styles", "instruments"), check/render it, and open studio so the person can listen in real time. Edits you save to the file live-reload in their Studio on the next bar boundary.
- Videos, HTML animations, or games ("add sound to this"): use sound(), scene(), music()/jam(), or kit(), and do all of this without asking technical questions:
1. scan the video, HTML animation or game folder. It lists the moments that may need a sound, and which ones to leave silent.
2. For a video, LOOK at the pictures scan returns before choosing anything: what is on screen decides the sound. The list only says when something moves.
3. docs. Read it once in full before writing code. It is short and has the whole API.
4. Write the code and render it, passing the video. Give dir as the folder the video is in (or a folder of its own with a copy of it) and name the file in the code, scene({ video: 'clip.mp4' }, ...), so that check and the review page find it too. Put sounds on the moments from step 1, a few, not all. Add quiet music (music() or jam()) when it suits the piece.
5. Read the report. Fix every note, then render again until there are none (or you can say why one is right to keep). Look at the spectrogram: are the marked sounds where they belong, is anything crowded or empty?
6. For a game, export a kit() and use the kit tool; docs topic "game" shows how to wire it in.
7. Hand over: give the path of the finished file, say in one or two plain sentences what you put where, say that levels and timing were checked but NOBODY HAS LISTENED YET, and offer the review page (for scenes) or studio (for jams), where the person can listen and adjust.
If ffmpeg or playwright is missing, the message says how to install it.`;

const S = (description, more) => ({ type: 'string', description, ...more }), N = (description, more) => ({ type: 'number', description, ...more });
const LIMITS = { timeout: N('Seconds the code may run. Default 60', { exclusiveMinimum: 0, maximum: 600 }) };
const tool = (description, properties, required, run, annotations) => ({ description, inputSchema: { type: 'object', properties, required, additionalProperties: false }, annotations: { openWorldHint: false, ...annotations }, run });
const absolute = (path) => resolve(path);

const TOOLS = {
  scan: tool('Start here. Finds the moments that may need a sound in a video file, an HTML animation (path or http address) or a folder of game code. Returns a list with time, kind, direction and strength, which moments to leave silent, and for a video pictures of its frames: look at them before choosing sounds.', {
    target: S('Absolute path of a video (.mp4 .mov .webm .mkv .m4v), an .html file or a game folder, or an http address of a page'), kind: S('Only when the guess from the name is wrong', { enum: ['html', 'video', 'game'] }), length: N('Seconds to look at'), perSecond: N('Sounds to suggest per second at most. Default 1'),
  }, ['target'], async ({ target, kind, length, perSecond }, { signal }) => {
    const flags = Object.entries({ kind, length, 'per-second': perSecond }).filter(([, v]) => v !== undefined).map(([k, v]) => `--${k}=${v}`), r = await apart(['scan', '--json', ...flags, '--', target], signal);
    const frames = Array.isArray(r.frames) ? r.frames.filter((f) => typeof f === 'string') : [], shown = images(frames.slice(0, 8));
    return { content: [text([r.text, frames.length > shown.length ? `Only ${shown.length} of ${frames.length} pictures are shown here. Open the others from their paths.` : '', `Next: ${frames.length ? 'look at the pictures, then ' : ''}read docs (once), then write the code and call render.`].filter(Boolean).join('\n\n')), ...shown] };
  }, { title: 'Find the moments', readOnlyHint: true, openWorldHint: true }),

  render: tool(`Runs your sound, music, jam or scene code and gives back the finished files, a report of how it measures, and a spectrogram picture. Give the code as text (saved as <dir>/sound.js; an older version is backed up) or the path of a file. With a video, the sound is put on it: the picture is copied untouched and the length stays the same.
The code is an ES module, for example:
import { sound, jam, scene, library } from '${NAME}'
const land = sound('card lands', s => { s.click(); s.ring('wood', { pitch: 0.8 }); s.noise(0.08).low(700).fade() })
const bed = jam({ bpm: 92, key: 'A minor', bars: 4 }, j => { j.play('grand', '<Am9 Fmaj7>'); j.play('realkick', 'x(3,8)') })
export default scene({ video: 'clip.mp4' }, [[0, bed, { gain: -8 }], [1.25, land]])   // [seconds, sound, options]
Call docs first for everything it can do. Fix every note in the report and render again.`, {
    code: S('The whole sound.js as text. Use this or path'), path: S('Absolute path of a sound.js. Use this or code'), dir: S('Absolute path of the project folder, where sound.js and the results go. Default: a folder "<video>-sound" next to the video'), video: S('Absolute path of the video to put the sound on. Default: the one named in scene({ video }), looked up in the project folder'),
    keepAudio: { type: ['boolean', 'number'], description: "Keep the video's own sound underneath: true (12 dB quieter) or decibels such as -18. Default false: it is replaced" }, out: S('Output folder inside the project folder. Default "sound-out"'), ...LIMITS,
  }, [], async (o, { signal }) => rendered(await render(places(o, signal, 'project'))), { title: 'Make the sound', readOnlyHint: false, destructiveHint: false }),

  takes: tool('Rank seeded renders of a song or project and write the highest scoring WAV.', {
    path: S('Path of a song or project'), count: N('Number of seeds, default 4', { minimum: 1, maximum: 64 }), target: S('Default film', { enum: ['film','ambient','beat','sfx'] }), out: S('New WAV path, default best.wav'), ...LIMITS,
  }, ['path'], async (o, { signal }) => {
    const { takeFile } = await import('./takes.js');
    return { content: [text((await takeFile(places(o, signal))).text)] };
  }, { title: 'Rank takes', readOnlyHint: false, destructiveHint: false }),

  check: tool('Runs a sound.js and returns only the report: when each sound is heard, loudness, brightness, phone check and the problems to fix. Writes nothing. Use render to get files and the picture.', {
    path: S('Absolute path of a sound.js'), video: S('Absolute path of the video, for its length. Default: the one named in scene()'), ...LIMITS,
  }, ['path'], async (o, { signal }) => rendered(await check(places(o, signal))), { title: 'Check without writing', readOnlyHint: true }),

  review: tool('Opens a page in the browser of the person where they can listen, move and adjust every sound; changes are written back into sound.js. Offer it when you hand over. Returns the address.', {
    path: S('Absolute path of a sound.js that exports a scene'), open: { type: 'boolean', description: 'Open the browser. Default true' },
  }, ['path'], async ({ path, open = true }, { reviews }) => {
    const file = realpathSync(resolve(path)); let page = reviews.get(file);
    if (!page) { const { startReview } = await import('./review.js'); page = await startReview(file, { open }); reviews.set(file, page); }
    return { content: [text(`The review page is open at ${page.url}\nIt stays up while this server runs. Tell the person: tap a sound to hear it, change it, and the change is saved in ${file}. Read that file again before you edit it.`)] };
  }, { title: 'Let a person listen', readOnlyHint: false, destructiveHint: false }),

  kit: tool('For games: runs a sound.js that exports kit({ ... }) and writes every take as a WAV plus sounds.json, with ready scripts for Unity and Godot. Returns a report for each sound. Browser games can load the kit directly; see docs topic "game".', {
    code: S('The whole sound.js as text. Use this or path'), path: S('Absolute path of a sound.js. Use this or code'), dir: S('Absolute path of the project folder'), out: S('Output folder inside the project folder. Default "sound-out"'), ...LIMITS,
  }, [], async (o, { signal }) => rendered(await kit(places(o, signal, 'kit'))), { title: 'Sounds for a game', readOnlyHint: false, destructiveHint: false }),

  docs: tool('The whole API with short examples, the taste rules and common mistakes, in one call. Read it in full once before writing code. A topic returns only that part.', { topic: S('Leave out for everything', { enum: TOPICS }) }, [], async ({ topic }) => ({ content: [text(docs(topic))] }), { title: 'How to write sound', readOnlyHint: true }),

  studio: tool('Opens the live-coding Studio in the browser for real-time jam() playback, visualizers, pattern highlighting and mixing. Pass path to open a jam() or sound.js file (or folder), or omit path for a blank playground. Edits saved to the file live-reload in the user\'s Studio on the next bar boundary.', {
    path: S('Optional absolute path of a jam() or sound.js file, or a folder. Omit to open a blank playground'),
    open: { type: 'boolean', description: 'Open the browser. Default true' },
  }, [], async ({ path, open = true }, { studios }) => {
    const target = path !== undefined ? realpathSync(resolve(path)) : null, key = target ?? '';
    let page = studios.get(key);
    if (!page) { const { startStudio } = await import('./studio.js'); page = await startStudio(target, { open }); studios.set(key, page); }
    const msg = target
      ? `The Studio is open at ${page.url}\nIt stays up while this server runs. Tell the person to press Play in the browser. Any edits you save to ${target} live-reload in the user's Studio on the next bar boundary. Read the file again before editing if the person changes it in the browser.`
      : `The Studio playground is open at ${page.url}\nIt stays up while this server runs. Pass a file path to connect live-reload on the next bar boundary whenever you save edits.`;
    return { content: [text(msg)] };
  }, { title: 'Open live-coding Studio', readOnlyHint: false, destructiveHint: false }),
};

const text = (t) => ({ type: 'text', text: t });
const images = (paths) => { let room = 12e6; return paths.flatMap((p) => { try { const b = readFileSync(p); if ((room -= b.length) < 0) return []; return [{ type: 'image', data: b.toString('base64'), mimeType: /\.jpe?g$/i.test(p) ? 'image/jpeg' : 'image/png' }]; } catch { return []; } }); };
const rendered = (r) => ({ content: [text(r.text), ...(r.spectrogram ? images([r.spectrogram]) : [])], ...(r.ok ? {} : { isError: true }) });
function places({ ...o }, signal, wantsFolder) { // paths are read from the folder the server was started in
  for (const k of ['path', 'dir', 'video']) if (o[k] !== undefined) o[k] = absolute(o[k]);
  if (wantsFolder && o.code !== undefined && !o.dir && !o.video && process.cwd() === '/') throw new Error('Say where to put the files: give dir, the absolute path of a project folder');
  return { ...o, signal };
}
/** Runs a command in a process of its own, so a heavy scan never holds up the conversation. */
const apart = (args, signal) => new Promise((done, fail) => {
  const p = spawn(process.execPath, [COMMAND, ...args], { stdio: ['ignore', 'pipe', 'pipe'], signal }), out = []; let err = '';
  p.stdout.on('data', (d) => out.push(d)); p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
  p.on('error', (e) => fail(new Error(e.name === 'AbortError' ? 'Stopped, because the request was cancelled' : e.message)));
  p.on('close', () => { let r; try { r = JSON.parse(Buffer.concat(out).toString('utf8')); } catch { return fail(new Error(err.trim() || 'The scan stopped without an answer')); } if (r.error) fail(new Error(r.error.message ?? String(r.error))); else done(r); });
});

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);
function checkArguments(name, args) {
  const { properties, required } = TOOLS[name].inputSchema, say = (m) => { throw new Error(`${name}: ${m}`); };
  if (typeOf(args) !== 'object') say('arguments should be an object');
  for (const k of required) if (args[k] === undefined) say(`"${k}" is needed. ${properties[k].description}`);
  for (const [k, v] of Object.entries(args)) {
    const p = Object.hasOwn(properties, k) ? properties[k] : say(`no argument "${k}". Use: ${Object.keys(properties).join(', ')}`);
    if (![p.type].flat().includes(typeOf(v))) say(`"${k}" should be a ${[p.type].flat().join(' or ')}, got ${JSON.stringify(v)?.slice(0, 80)}`);
    if (p.enum && !p.enum.includes(v)) say(`"${k}" cannot be "${v}". Use: ${p.enum.join(', ')}`);
  }
}

class RpcError extends Error { constructor(code, message) { super(message); this.code = code; } }
/** Talks until stdin ends. */
export async function serve({ input = process.stdin, output = process.stdout } = {}) {
  for (const k of ['log', 'info', 'debug', 'warn', 'dir', 'table']) console[k] = (...a) => console.error(...a); // stdout belongs to the protocol
  const running = new Map(), reviews = new Map(), studios = new Map(), pending = new Set(); let line = Promise.resolve(); // one render at a time: they may share a folder
  const send = (m) => { output.write(`${JSON.stringify(m)}\n`); };
  output.on('error', () => process.exit(0));

  const METHODS = {
    initialize: ({ protocolVersion } = {}) => ({ protocolVersion: VERSIONS.includes(protocolVersion) ? protocolVersion : VERSIONS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: NAME, title: NAME, version: PACKAGE.version }, instructions: INSTRUCTIONS }),
    ping: () => ({}),
    'tools/list': () => ({ tools: Object.entries(TOOLS).map(([name, { run, ...t }]) => ({ name, ...t })) }),
    'tools/call': async ({ name, arguments: args = {} } = {}, id) => {
      if (typeof name !== 'string' || !Object.hasOwn(TOOLS, name)) throw new RpcError(-32602, `No tool "${name}". Use: ${Object.keys(TOOLS).join(', ')}`);
      const stop = new AbortController(); running.set(id, stop);
      const go = async () => { try { checkArguments(name, args); return await TOOLS[name].run(args, { signal: stop.signal, reviews, studios }); } catch (e) { return { content: [text(e.message)], isError: true }; } };
      try {
        const answer = ['render', 'check', 'kit', 'takes'].includes(name) ? (line = line.then(go)) : go(), result = await answer;
        return stop.signal.aborted ? undefined : result; // a cancelled request gets no answer
      } finally { running.delete(id); }
    },
  };
  const NOTES = { 'notifications/cancelled': ({ requestId } = {}) => running.get(requestId)?.abort() };

  const answer = async (m) => {
    if (typeOf(m) !== 'object' || m.jsonrpc !== '2.0' || (m.method !== undefined && typeof m.method !== 'string')) return { jsonrpc: '2.0', id: m?.id ?? null, error: { code: -32600, message: 'Not a JSON-RPC 2.0 message' } };
    if (m.method === undefined) return 'result' in m || 'error' in m ? undefined : { jsonrpc: '2.0', id: m.id ?? null, error: { code: -32600, message: 'A message needs a method' } }; // answers to us: we never ask anything
    if (m.id === undefined) { if (Object.hasOwn(NOTES, m.method)) NOTES[m.method](m.params ?? {}); return undefined; }
    try {
      if (!Object.hasOwn(METHODS, m.method)) throw new RpcError(-32601, `No method "${m.method}"`);
      const result = await METHODS[m.method](m.params ?? {}, m.id); return result === undefined ? undefined : { jsonrpc: '2.0', id: m.id, result };
    } catch (e) { return { jsonrpc: '2.0', id: m.id, error: { code: e.code ?? -32603, message: e.message } }; }
  };
  const take = async (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'That line is not JSON' } }); }
    if (Array.isArray(m) && m.length) { const all = (await Promise.all(m.map(answer))).filter(Boolean); if (all.length) send(all); return undefined; }
    const a = await answer(m); if (a) send(a); return undefined;
  };
  for await (const raw of createInterface({ input, crlfDelay: Infinity })) { if (!raw.trim()) continue; const job = take(raw); pending.add(job); job.finally(() => pending.delete(job)); }
  await Promise.all(pending);
  for (const page of [...reviews.values(), ...studios.values()]) await page.close?.();
}
