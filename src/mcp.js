// The MCP server, by hand: JSON-RPC 2.0, one message per line, over stdin and stdout. Nothing else may ever be printed on stdout.
import { spawn } from 'node:child_process';
import { readFileSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { NAME } from './dsp.js';
import { agentCommand, inlineFile, check, kit, render } from './render.js';
import { TOPICS, docs } from './docs.js';

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const PACKAGE = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')), COMMAND = fileURLToPath(new URL('../bin/foley.js', import.meta.url));

export const INSTRUCTIONS = `${NAME} makes sound effects and live-coded music as JavaScript for videos, web animations, games, and standalone music sessions. It includes 49 CC0 1.0 recorded instruments, 47 synths, 28 built-in instruments, procedural sound design, and the jam() pattern language with signals, music theory, styles, and a live browser Studio. No AI audio model is used; the same code always gives the same audio. You cannot hear, so read the numbers and look at the pictures that come back.

Choose the right tool for the request:
- Sound design: describe a voice, patch, effect or .method, audition a phrase, listen to measure it, and match against a local WAV or MP3. Times are seconds and frequencies are Hz. Treat unsure as missing evidence.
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
  scan: tool('Find sound cues in video, HTML or game files and show representative frames.', {
    target: S('Absolute path of a video (.mp4 .mov .webm .mkv .m4v), an .html file or a game folder, or an http address of a page'), kind: S('Only when the guess from the name is wrong', { enum: ['html', 'video', 'game'] }), length: N('Seconds to look at'), perSecond: N('Sounds to suggest per second at most. Default 1'),
  }, ['target'], async ({ target, kind, length, perSecond }, { signal }) => {
    const flags = Object.entries({ kind, length, 'per-second': perSecond }).filter(([, v]) => v !== undefined).map(([k, v]) => `--${k}=${v}`), r = await apart(['scan', '--json', ...flags, '--', target], signal);
    const frames = Array.isArray(r.frames) ? r.frames.filter((f) => typeof f === 'string') : [], shown = images(frames.slice(0, 8));
    return { structuredContent: r, content: [text([r.text, frames.length > shown.length ? `Only ${shown.length} of ${frames.length} pictures are shown here. Open the others from their paths.` : '', `Next: ${frames.length ? 'look at the pictures, then ' : ''}read docs (once), then write the code and call render.`].filter(Boolean).join('\n\n')), ...shown] };
  }, { title: 'Find the moments', readOnlyHint: true, openWorldHint: true }),

  render: tool('Render code or a project to WAV, report, spectrogram and optional video.', {
    code: S('The whole sound.js as text. Use this or path'), path: S('Absolute path of a sound.js. Use this or code'), dir: S('Absolute path of the project folder, where sound.js and the results go. Default: a folder "<video>-sound" next to the video'), video: S('Absolute path of the video to put the sound on. Default: the one named in scene({ video }), looked up in the project folder'),
    keepAudio: { type: ['boolean', 'number'], description: "Keep the video's own sound underneath: true (12 dB quieter) or decibels such as -18. Default false: it is replaced" }, out: S('Output folder inside the project folder. Default "sound-out"'), ...LIMITS,
  }, [], async (o, { signal }) => rendered(await render(places(o, signal, 'project'))), { title: 'Make the sound', readOnlyHint: false, destructiveHint: false }),

  takes: tool('Rank seeded renders of a song or project and write the highest scoring WAV.', {
    path: S('Path of a song or project'), count: N('Number of seeds, default 4', { minimum: 1, maximum: 64 }), target: S('Default film', { enum: ['film','ambient','beat','sfx'] }), out: S('New WAV path, default best.wav'), ...LIMITS,
  }, ['path'], async (o, { signal }) => {
    const { takeFile } = await import('./takes.js');
    const r = await takeFile(places(o, signal)); return { structuredContent: r, content: [text(r.text)] };
  }, { title: 'Rank takes', readOnlyHint: false, destructiveHint: false }),

  check: tool('Measure a song or scene without exporting media.', {
    path: S('Absolute path of a sound.js'), video: S('Absolute path of the video, for its length. Default: the one named in scene()'), ...LIMITS,
  }, ['path'], async (o, { signal }) => rendered(await check(places(o, signal))), { title: 'Check without writing', readOnlyHint: true }),

  review: tool('Open an editable local timeline for a scene and return its URL.', {
    path: S('Absolute path of a sound.js that exports a scene'), open: { type: 'boolean', description: 'Open the browser. Default true' },
  }, ['path'], async ({ path, open = true }, { reviews }) => {
    const file = realpathSync(resolve(path)); let page = reviews.get(file);
    if (!page) { const { startReview } = await import('./review.js'); page = await startReview(file, { open }); reviews.set(file, page); }
    return { structuredContent: { url: page.url, path: file }, content: [text(`The review page is open at ${page.url}\nIt stays up while this server runs. Tell the person: tap a sound to hear it, change it, and the change is saved in ${file}. Read that file again before you edit it.`)] };
  }, { title: 'Let a person listen', readOnlyHint: false, destructiveHint: false }),

  kit: tool('Export a game kit as WAV takes, manifest and engine scripts.', {
    code: S('The whole sound.js as text. Use this or path'), path: S('Absolute path of a sound.js. Use this or code'), dir: S('Absolute path of the project folder'), out: S('Output folder inside the project folder. Default "sound-out"'), ...LIMITS,
  }, [], async (o, { signal }) => rendered(await kit(places(o, signal, 'kit'))), { title: 'Sounds for a game', readOnlyHint: false, destructiveHint: false }),

  docs: tool('Read the API and examples, optionally restricted to a topic.', { topic: S('Leave out for everything', { enum: TOPICS }) }, [], async ({ topic }) => ({ content: [text(docs(topic))] }), { title: 'How to write sound', readOnlyHint: true }),

  studio: tool('Open a local Studio with live-reload for song edits and return its URL.', {
    path: S('Optional absolute path of a jam() or sound.js file, or a folder. Omit to open a blank playground'),
    open: { type: 'boolean', description: 'Open the browser. Default true' },
  }, [], async ({ path, open = true }, { studios }) => {
    const target = path !== undefined ? realpathSync(resolve(path)) : null, key = target ?? '';
    let page = studios.get(key);
    if (!page) { const { startStudio } = await import('./studio.js'); page = await startStudio(target, { open }); studios.set(key, page); }
    const msg = target
      ? `The Studio is open at ${page.url}\nIt stays up while this server runs. Tell the person to press Play in the browser. Any edits you save to ${target} live-reload in the user's Studio on the next bar boundary. Read the file again before editing if the person changes it in the browser.`
      : `The Studio playground is open at ${page.url}\nIt stays up while this server runs. Pass a file path to connect live-reload on the next bar boundary whenever you save edits.`;
    return { structuredContent: { url: page.url, path: target }, content: [text(msg)] };
  }, { title: 'Open live-coding Studio', readOnlyHint: false, destructiveHint: false }),
};

const source = { code: S('Inline song or module, instead of path'), path: S('Song file or local WAV/MP3'), ...LIMITS };
for (const name of ['check','takes','review','studio']) {
  const schema = TOOLS[name].inputSchema;
  schema.properties.code = source.code;
  schema.required = [];
}
function analysisTool(name, description, properties, required = []) {
  TOOLS[name] = tool(description, properties, required, async (args, { signal }) => {
    const { text: said, ...data } = await agentCommand(name, { ...args, signal });
    return { structuredContent: data, content: [text(said ?? JSON.stringify(data)), ...(data.spectrogram ? images([data.spectrogram]) : [])] };
  }, { readOnlyHint: name !== 'audition' });
}
const kind = S('Only when the guess from the audio is wrong', { enum: ['sound', 'music'] });
analysisTool('listen', 'Describe a sound, or the tempo, key, chords, groove, form and mix of music.', { ...source, from: N('Start in seconds'), to: N('End in seconds'), as: kind });
analysisTool('match', 'Compare a song to local audio and suggest control changes.', { ...source, ref: S('Local WAV or MP3 reference'), as: kind }, ['ref']);
analysisTool('audition', 'Render a phrase to WAV with measurements and a spectrogram.', { ...source, patch: S('Name or patch object expression'), fx: S('Name or factory call'), phrase: S('Note pattern, default A3'), out: S('Folder inside song project') });
analysisTool('describe', 'Look up a voice, patch, effect or part method and its controls.', { name: S('Name, .method, voice:name, patch:name or effect:name') }, ['name']);

const text = (t) => ({ type: 'text', text: t });
const images = (paths) => { let room = 12e6; return paths.flatMap((p) => { try { const b = readFileSync(p); if ((room -= b.length) < 0) return []; return [{ type: 'image', data: b.toString('base64'), mimeType: /\.jpe?g$/i.test(p) ? 'image/jpeg' : 'image/png' }]; } catch { return []; } }); };
const rendered = (r) => ({ structuredContent: r, content: [text(r.text), ...(r.spectrogram ? images([r.spectrogram]) : [])], ...(r.ok ? {} : { isError: true }) });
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
      const go = async () => {
        let temporary;
        try {
          checkArguments(name, args);
          if (['check','takes','review','studio'].includes(name)) {
            if (args.code !== undefined) {
              if (args.path !== undefined) throw Error('Give code or path, not both');
              const { code, ...rest } = args;
              args = { ...rest, path: inlineFile(code) };
              if (name === 'check' || name === 'takes') temporary = dirname(args.path);
            } else if (!args.path && name !== 'studio') throw Error('"path" is needed unless you supply inline code');
          }
          const r = await TOOLS[name].run(args, { signal: stop.signal, reviews, studios });
          r.structuredContent ??= { text: r.content[0].text };
          if (r.isError) {
            r.structuredContent.next = 'Fix the reported line or input, then retry ' + name;
            r.content[0].text += '\nNext: ' + r.structuredContent.next;
          }
          return r;
        } catch (e) {
          const next = 'Check ' + name + ' arguments with tools/list, correct the input and retry';
          return { structuredContent: { error: e.message, next }, content: [text(e.message + '\nNext: ' + next)], isError: true };
        } finally { if (temporary) rmSync(temporary, { recursive: true, force: true }); }
      };
      try {
        const answer = ['render', 'check', 'kit', 'takes', 'listen', 'match', 'audition'].includes(name) ? (line = line.then(go)) : go(), result = await answer;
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
