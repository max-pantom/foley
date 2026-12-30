// render(): code (text or a path) in, finished sound out: a WAV, a report, a picture of the sound, and the video with the sound on it.
import { spawn } from 'node:child_process';
import { mkdtempSync, copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { listen, likeness } from './ear.js';
import { SR, NAME, checkOptions, db } from './dsp.js';
import { inside, runFile } from './run.js';

export const VIDEO = { '.mp4': 'aac', '.mov': 'aac', '.m4v': 'aac', '.mkv': 'aac', '.webm': 'libopus' }; // which sound format each kind of file can hold
const INSTALL = 'Install ffmpeg first (macOS: brew install ffmpeg. Linux: apt install ffmpeg. Windows: winget install ffmpeg). The WAV does not need it';

const tool = (command, args, signal) => new Promise((done, fail) => {
  const p = spawn(command, args, { stdio: ['ignore', 'pipe', 'pipe'], signal, killSignal: 'SIGKILL' }); let out = '', err = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err = (err + d).slice(-4000)));
  p.on('error', (e) => fail(new Error(e.code === 'ENOENT' ? `${command} was not found. ${INSTALL}` : e.name === 'AbortError' ? 'Stopped, because the request was cancelled' : `${command}: ${e.message}`)));
  p.on('close', (code) => (code === 0 ? done(out) : fail(new Error(`${command} could not finish: ${err.trim().split('\n').slice(-3).join(' ') || `code ${code}`}`))));
});
const LOCAL = ['-protocol_whitelist', 'file']; // a video file may not make ffmpeg fetch something else

/** What ffprobe says about a video: { seconds, codec, width, height, fps, hasAudio }. Seconds are those of the picture. */
export async function probe(path, signal) {
  const info = JSON.parse(await tool('ffprobe', ['-v', 'error', ...LOCAL, '-show_streams', '-show_format', '-of', 'json', `file:${path}`], signal));
  const v = info.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic); if (!v) throw new Error(`${path} has no picture in it`);
  const clock = (t) => { const m = /^(\d+):(\d+):([\d.]+)$/.exec(t || ''); return m ? m[1] * 3600 + m[2] * 60 + +m[3] : NaN; };
  const seconds = [+v.duration, clock(v.tags?.DURATION), +info.format?.duration].find((s) => s > 0); if (!seconds) throw new Error(`Cannot tell how long ${path} is`);
  const [a, b] = (v.avg_frame_rate || '0/1').split('/');
  return { seconds, codec: v.codec_name, width: v.width, height: v.height, fps: +(a / b).toFixed(3) || null, hasAudio: info.streams.some((s) => s.codec_type === 'audio') };
}

/** Puts a WAV on a video. The picture is copied bit for bit and the length stays exactly the same. keepAudio: true, or decibels for the original underneath (default -12). */
export async function mux(video, wav, out, { keepAudio = false, info, signal } = {}) {
  info ??= await probe(video, signal);
  const codec = VIDEO[extname(out).toLowerCase()], T = info.seconds.toFixed(6), under = keepAudio === true ? -12 : Number(keepAudio), exact = `apad,atrim=end=${T},asetpts=PTS-STARTPTS`;
  const graph = keepAudio !== false && info.hasAudio
    ? `[0:a:0]aresample=48000,aformat=channel_layouts=stereo,volume=${db(under).toFixed(5)},${exact}[old];[1:a]${exact}[new];[new][old]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.89:level=false:latency=true[a]`
    : `[1:a]${exact}[a]`;
  const half = join(dirname(out), `.half-${process.pid}-${basename(out)}`);
  try {
    await tool('ffmpeg', ['-y', '-v', 'error', '-nostdin', ...LOCAL, '-i', `file:${video}`, '-i', `file:${wav}`, '-filter_complex', graph, '-map', '0:V:0', '-map', '[a]', '-map_metadata', '0', '-c:v', 'copy', '-c:a', codec, '-b:a', '256k', '-ar', '48000', '-ac', '2', '-t', T, ...(extname(out).toLowerCase() === '.webm' || extname(out).toLowerCase() === '.mkv' ? [] : ['-movflags', '+faststart']), `file:${half}`], signal);
    renameSync(half, out);
  } finally { rmSync(half, { force: true }); }
  return out;
}

/** Writes code to <dir>/sound.js. A different file already there is first copied to sound-backups/. */
export function saveCode(dir, code) {
  const file = join(dir, 'sound.js'), old = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (old === code) return { file, backup: null };
  let backup = null;
  if (old !== null) {
    const keep = join(dir, 'sound-backups'); mkdirSync(keep, { recursive: true });
    const kept = readdirSync(keep), same = kept.find((f) => /^sound-\d+\.js$/.test(f) && readFileSync(join(keep, f), 'utf8') === old);
    backup = join(keep, same ?? `sound-${Math.max(0, ...kept.map((f) => +(/^sound-(\d+)\.js$/.exec(f)?.[1] ?? 0))) + 1}.js`); if (!same) copyFileSync(file, backup);
  }
  const half = join(dir, `.sound-${process.pid}.js`); writeFileSync(half, code); renameSync(half, file); // replaces a link instead of writing through it
  return { file, backup };
}

const videosIn = (dir) => { try { return readdirSync(dir).filter((f) => VIDEO[extname(f).toLowerCase()]); } catch { return []; } };
/** A video named by the caller may be anywhere. One named inside the code must really be in the project folder. */
function findVideo(name, project, trusted) {
  const path = resolve(project, name), there = videosIn(project), list = there.length ? ` Videos in ${project}: ${there.join(', ')}` : ` There are no videos in ${project}`;
  if (/^[a-z][a-z0-9+.-]+:/i.test(name) && !isAbsolute(name)) throw new Error(`"${name}" is an address, not a file. Download the video into the project folder first`);
  if (!existsSync(path)) throw new Error(`There is no video at ${path}.${list}`);
  const full = realpathSync(path);
  if (!trusted && !inside(project, full)) throw new Error(`scene({ video: '${name}' }) points outside the project folder ${project}. Copy the video into it, or pass the path as the video option`);
  if (!statSync(full).isFile() || !VIDEO[extname(full).toLowerCase()]) throw new Error(`${full} is not a video I can add sound to. Use: ${Object.keys(VIDEO).join(', ')}`);
  return full;
}

export const RENDER = ['path', 'code', 'dir', 'video', 'out', 'keepAudio', 'timeout', 'memory', 'signal'];
/** Runs the code and gives the report, without writing anything. */
export const check = (options = {}) => { checkOptions('check()', options, ['path', 'dir', 'video', 'timeout', 'memory', 'signal']); return render({ ...options, [ONLY_CHECK]: true }); };
const ONLY_CHECK = Symbol('check');
/** render() for a game: the file must export a kit. */
export const kit = async (options = {}) => {
  checkOptions('kit()', options, ['path', 'code', 'dir', 'out', 'timeout', 'memory', 'signal']);
  const r = await render(options); if (r.kind === 'kit' || (!r.ok && r.error.type !== 'video')) return r; // a scene whose video is missing is still, first of all, not a kit
  const message = `This file exports a ${r.kind}, not a kit. For a game write: export default kit({ jump: { takes: 4, make: seed => sound('jump', s => { ... }, { seed }) } })`;
  return { ...r, ok: false, error: { type: 'export', message, text: message }, text: `FAILED: ${message}` };
};
/**
 * render({ path } or { code, dir }, plus video, out, keepAudio, timeout, memory).
 * Gives { ok, wav, video, spectrogram, report, error, text, code, files, ... }. Only wrong options throw; problems in the code or the video come back in `error`.
 */
export async function render(options = {}) {
  checkOptions('render()', options, RENDER);
  const { path, code, video, out, keepAudio = false, timeout, memory, signal } = options, dry = !!options[ONLY_CHECK];
  if ((path === undefined) === (code === undefined)) throw new Error('render() needs either path (a .js file) or code (the text of one), not both');
  if (typeof (path ?? code) !== 'string' || !(path ?? code).trim()) throw new Error(`render(): ${path === undefined ? 'code' : 'path'} should be text that is not empty`);
  if (typeof keepAudio !== 'boolean' && !(keepAudio >= -60 && keepAudio <= 12)) throw new Error(`keepAudio is true, false or decibels from -60 to 12, got ${keepAudio}`);
  const problem = (message, more = {}) => ({ ok: false, wav: null, video: null, spectrogram: null, report: null, files: [], ...more, error: { type: 'setup', message, text: message }, text: `FAILED: ${message}` });
  let file, backup = null, project;
  try {
    if (path !== undefined) { file = resolve(options.dir ?? '.', path); if (existsSync(file)) file = realpathSync(file); project = options.dir ? realpathSync(resolve(options.dir)) : dirname(file); }
    else {
      const wanted = resolve(options.dir ?? (video ? join(dirname(resolve(video)), `${basename(video, extname(video))}-sound`) : `${NAME}-sound`));
      if (existsSync(wanted) && [realpathSync(homedir()), '/'].includes(realpathSync(wanted))) return problem(`${wanted} is too much to open to the code. Give a folder made for this project as dir`);
      mkdirSync(wanted, { recursive: true }); project = realpathSync(wanted); ({ file, backup } = saveCode(project, code));
    }
  } catch (e) { return problem(e.message); }

  // The code may ask how long the video is, so look at the video before running it
  let film = null, info = null, filmError = null, said = null;
  const look = async (name, trusted) => { try { film = findVideo(name, trusted ? process.cwd() : project, trusted); info = await probe(film, signal); } catch (e) { film = null; filmError = e.message; } };
  if (video) { await look(video, true); if (!film && !/not found/.test(filmError)) return problem(filmError, { code: file, backup }); }
  else if (existsSync(file) && lstatSync(file).isFile()) { said = /\bvideo\s*:\s*(['"`])([^'"`$]+)\1/.exec(readFileSync(file, 'utf8').replace(/^\s*\/\/.*$/gm, ''))?.[2] ?? null; if (said) await look(said, false); }

  const run = (seconds) => runFile(file, { root: project, out, timeout, memory, signal, videoSeconds: seconds, write: !dry });
  let r = await run(info?.seconds);
  if (r.ok && !video && r.videoWanted !== said) { film = info = filmError = null; if (r.videoWanted) await look(r.videoWanted, false); r = await run(info?.seconds); } // the name was worked out by the code, or our reading of it was wrong
  const result = { ...r, code: file, backup, video: null, videoSeconds: info?.seconds ?? null, keptAudio: false };
  if (r.ok && r.kind === 'kit') filmError = null;
  else if (r.ok && film && !dry) {
    const wanted = extname(film).toLowerCase(), target = join(r.out, `${basename(film, extname(film))}-sound${wanted}`);
    try {
      if (existsSync(target) && realpathSync(target) === film) throw new Error(`The video is itself ${target}, made by an earlier render. Give the original video`);
      result.video = await mux(film, r.wav, target, { keepAudio, info, signal }); result.files = [...r.files, target]; result.keptAudio = keepAudio !== false && info.hasAudio;
      if (keepAudio !== false && !info.hasAudio) result.warnings = [...r.warnings, 'keepAudio was on, but the video has no sound of its own'];
      if (Math.abs(r.seconds - info.seconds) > 0.05) result.warnings = [...result.warnings, `The code makes ${r.seconds.toFixed(2)} s of sound but the video is ${info.seconds.toFixed(2)} s, so it was ${r.seconds > info.seconds ? 'cut' : 'filled with silence'}. Leave length out of scene() to use the video's length`];
    } catch (e) { filmError = e.message; }
  }
  if (r.ok && filmError) { result.ok = false; result.error = { type: 'video', message: filmError, text: `The sound was made, but not put on the video: ${filmError}` }; }
  result.text = describe(result);
  return result;
}

/** Everything an agent needs to read after a render or a check, as text. */
export function describe(r) {
  const lines = [], add = (k, v) => v && lines.push(`${k}: ${v}`);
  if (r.error) lines.push(`FAILED: ${r.error.text}`, '');
  add('video with sound', r.video); add('sound', r.wav); add('picture of the sound', r.spectrogram);
  if (r.ok && r.kind === 'kit' && r.out) add('game sounds', `${r.files.filter((f) => f.endsWith('.wav')).length} WAV files in ${r.out}`);
  add('code', r.code); add('your old file was kept as', r.backup);
  if (r.keptAudio) lines.push('The original sound of the video is mixed underneath.');
  for (const w of r.warnings || []) lines.push(`Note: ${w}`);
  if (r.report?.text) lines.push('', r.report.text);
  if (r.logs) lines.push('', 'Printed by the code:', r.logs.trimEnd());
  if (r.boundary) lines.push('', `Ran for ${r.took} s in a closed process. Network: ${r.boundary.network}. Files: ${r.boundary.files}.`);
  return lines.join('\n');
}


export function inlineFile(code) {
  if (!code?.trim()) throw Error('Empty code. Supply a song or a module with export default');
  return saveCode(mkdtempSync(join(tmpdir(), 'foley-song-')), code).file;
}

// Force the demuxer too: a playlist disguised as audio must never open other files.
export async function decodeReference(path, signal) {
  const format = extname(path).slice(1).toLowerCase(),
    info = statSync(path);
  if (!info.isFile() || !['wav', 'mp3'].includes(format) || !info.size || info.size > 64 * 1024 ** 2)
    throw Error(path + ': use a nonempty WAV or MP3 file up to 64 MiB and 120 seconds');
  const bytes = await new Promise((done, fail) => {
    const p = spawn(
      'ffmpeg',
      [
        '-v',
        'error',
        '-xerror',
        '-nostdin',
        '-protocol_whitelist',
        'file,pipe',
        '-f',
        format,
        '-i',
        'file:' + resolve(path),
        '-map',
        '0:a:0',
        '-ac',
        '2',
        '-ar',
        String(SR),
        '-f',
        'f32le',
        'pipe:1',
      ],
      { signal, timeout: 20000, killSignal: 'SIGKILL' },
    );
    const chunks = [];
    let size = 0;
    p.stdout.on('data', (b) => {
      size += b.length;
      if (size > 120 * SR * 8) {
        p.kill('SIGKILL');
        fail(Error(path + ': too long. Trim audio to 120 seconds'));
      } else chunks.push(b);
    });
    p.on('error', (e) => fail(Error(e.code === 'ENOENT' ? INSTALL : e.message)));
    p.on('close', (status) =>
      status === 0 && size ? done(Buffer.concat(chunks)) : fail(Error('Cannot decode ' + path + '. Export a valid WAV or MP3 and retry')),
    );
  });
  const L = new Float32Array(bytes.length / 8),
    R = new Float32Array(L.length);
  for (let j = 0; j < L.length; j++) {
    L[j] = bytes.readFloatLE(j * 8);
    R[j] = bytes.readFloatLE(j * 8 + 4);
    if (!Number.isFinite(L[j] + R[j])) throw Error(path + ': invalid samples. Export PCM WAV');
  }
  return { L, R };
}

async function catalog() {
  const { instruments } = await import('./jam.js');
  const { FX } = await import('./fx.js');
  const patches = await import('./patches.js');
  return { voices: instruments(), FX, ...patches };
}

// Read the trusted Part declarations and their numeric limits without
// evaluating source. Method examples supply concrete arguments for callbacks.
const examples = {
  voice: "'felt'",
  sound: "'felt'",
  synth: "'felt'",
  anchor: "'A3'",
  split: 'p => p.pan(.4)',
  chunk: '4, p => p.rev()',
  label: "'lead'",
  color: "'#ffee55'",
  name: "'lead'",
  fast: '2',
  slow: '2',
  every: '4, p => p.rev()',
  sometimes: '.5, p => p.rev()',
  off: '.25, p => p.rev()',
  late: '.125',
  early: '.125',
  ply: '2',
  chop: '4',
  hits: "'x ~'",
  mask: "'x ~'",
  struct: "'x ~'",
  rhythm: "'x ~'",
  euclid: '3, 8',
  bars: '0, 2',
  add: '7',
  transpose: '7',
  octave: '4',
  scale: "'minor'",
  space: "'room'",
  duck: "'kick'",
  fx: 'delay({})',
  send: "'space', .3",
  to: "'drums'",
  set: "'filter.cutoff', 600",
  use: "'dubstab', .5",
};
const patchRanges = {
  'osc.tune': [-96, 96],
  'osc.cents': [-1200, 1200],
  'osc.unison': [1, 16],
  'osc.detune': [0, 200],
  'osc.spread': [0, 1],
  'filter.cutoff': [20, 20000],
  'filter.res': [0, 1],
  'filter.drive': [0, 1],
  'lfo.rate': [0, 200],
  'env.amp': [
    [0, 60],
    [0, 60],
    [0, 1],
    [0, 60],
  ],
  drive: [0, 1],
  glide: [0, 10],
  level: [-60, 0],
};
export async function describeName(name) {
  const kind = name.startsWith('.') ? 'method' : name.match(/^(voice|patch|effect|method):/)?.[1];
  name = name.replace(/^(?:\.|(?:voice|patch|effect|method):)/, '').replace(/\(\)$/, '');
  const { voices, FX, PATCHES, patchInfo } = await catalog();
  const source = readFileSync(new URL('./jam.js', import.meta.url), 'utf8');
  const options = Object.fromEntries(
    [
      ...(source
        .split('const KNOBS = {')[1]
        ?.split('};')[0]
        .matchAll(/(\w+):\s*\[([\d.-]+),\s*([\d.-]+)\]/g) ?? []),
    ].map(([, k, a, b]) => [k, [+a, +b]]),
  );
  const methods = Object.fromEntries(
    [
      ...source
        .split('class Part {')
        .at(-1)
        .split('\n}')[0]
        .matchAll(/^  ([a-z]\w*)\(([^)]*)\)/gm),
    ].map(([, k, args]) => [k, args]),
  );
  options.cutoff = options.lowpass;
  options.res = options.q;
  if ((!kind || kind === 'effect') && Object.hasOwn(FX, name))
    return { name, kind: 'effect', ...FX[name], example: "wave('felt','A3').fx(" + name + '({}))' };
  if ((!kind || kind === 'patch') && Object.hasOwn(PATCHES, name))
    return {
      name,
      kind: 'patch',
      ...patchInfo(name),
      options: patchRanges,
      example: "patch('preview',{from:'" + name + "'})\ndemo: wave('preview','A3')",
    };
  if ((!kind || kind === 'voice') && Object.hasOwn(voices, name))
    return {
      name,
      kind: 'voice',
      ...voices[name],
      options,
      example: voices[name].drum ? "beat('" + name + "','x ~')" : "wave('" + name + "','A3')",
    };
  if ((!kind || kind === 'method') && (Object.hasOwn(methods, name) || Object.hasOwn(options, name))) {
    const args = methods[name] ?? 'value';
    const range =
      options[name] ??
      {
        fast: [1 / 64, 64],
        slow: [1 / 64, 64],
        ply: [1, 64],
        chop: [1, 64],
        add: [-48, 48],
        transpose: [-48, 48],
        octave: [0, 8],
        invert: [-6, 6],
      }[name];
    return {
      name,
      kind: 'method',
      args,
      range,
      example: "wave('felt','A3')." + name + '(' + (examples[name] ?? (range ? (range[0] + range[1]) / 2 : '')) + ')',
    };
  }
  throw Error('Unknown name "' + name + '". Choose: ' + Object.keys({ ...voices, ...PATCHES, ...FX, ...options, ...methods }).join(', '));
}

export async function agentCommand(command, o) {
  if (command === 'describe') return describeName(o.name);
  let { code, path, patch, fx, phrase = 'A3', timeout, memory, signal, from, to, as, track } = o;
  if (code !== undefined && path !== undefined) throw Error('Give code or path, not both');
  const audition = command === 'audition';
  if (audition && (patch !== undefined || fx !== undefined)) {
    if ((patch !== undefined && fx !== undefined) || path) throw Error('Choose one patch, fx or song path');
    const value = (patch ?? fx).trim(),
      named = /^[\w-]+$/.test(value);
    if (!value) throw Error('Empty audition. Give a patch name or effect call');
    if (fx && !named) {
      const call = /^(\w+)\s*\(/.exec(value)?.[1],
        { FX } = await catalog();
      if (call && !Object.hasOwn(FX, call)) throw Error('Unknown effect "' + call + '". Choose: ' + Object.keys(FX).join(', '));
    }
    // Compile through the normal song path. A local patch declaration may
    // introduce a name absent from the built-in catalog.
    const local = patch && named && code && [...code.matchAll(/\bpatch\s*\(\s*['"]([^'"]+)['"]/g)].some(m => m[1] === value);
    const item = named && !local ? await describeName(value) : null;
    if (item && !(fx ? item.kind === 'effect' : ['voice', 'patch'].includes(item.kind)))
      throw Error(value + ' is a ' + item.kind + '. Choose a ' + (fx ? 'named effect' : 'voice or patch'));
    const custom = patch && !local && item?.kind !== 'voice';
    const voice = custom ? 'preview' : patch ? value : 'felt';
    const spec = named ? JSON.stringify({ from: value }) : value;
    code = [
      'tempo(120)\nbars(1)\nroom(0)\nhuman(0)',
      code ?? '',
      custom ? "patch('preview', " + spec + ')' : '',
      'demo: wave(' + JSON.stringify(voice) + ',' + JSON.stringify(phrase) + ')' + (fx ? '.fx(' + value + (named ? '({})' : '') + ')' : ''),
    ].join('\n');
  }
  if (!path && code === undefined) throw Error('Give a song path or inline code' + (audition ? ', --patch or --fx' : ''));
  const ref = command === 'match' ? await decodeReference(o.ref, signal) : null;
  // Plain data: the text comes with it, the raw track of a sound only when asked for.
  const result = (clip, song) => {
    const heard = ref ? likeness(ref, clip, { as, song }) : listen(clip, { from, to, as });
    const { track: points, ...data } = heard;
    if (data.onsets?.length > 32) data.onsets = data.onsets.slice(0, 32);
    return { ...data, ...(track && points ? { track: points } : {}), ...(heard.sketch ? { sketch: heard.sketch } : {}), text: heard.text };
  };
  if (!audition && path && !/\.m?js$/.test(path)) return result(await decodeReference(path, signal));
  const file = path ? realpathSync(path) : inlineFile(code);
  let out,
    keep = false;
  try {
    out = audition ? o.out : mkdtempSync(join(dirname(file), '.foley-listen-'));
    const r = await runFile(file, { timeout, memory, signal, out, spectrogram: audition });
    if (!r.ok) throw Error(r.error.text);
    if (!r.wav) throw Error('A kit has multiple sounds. Export one sound or song');
    const { song, ...report } = r.report ?? {};
    const measurements = result(await decodeReference(r.wav, signal), song);
    keep = audition;
    if (!audition) return measurements;
    const { text, ...measured } = measurements;
    return { measurements: measured, wav: r.wav, spectrogram: r.spectrogram, report: r.report && report, text: text + '\nwav: ' + r.wav + (r.spectrogram ? '\nspectrogram: ' + r.spectrogram : '') };
  } finally {
    if (!keep && !path) rmSync(dirname(file), { recursive: true, force: true });
    else if (!audition && out) rmSync(out, { recursive: true, force: true });
  }
}
