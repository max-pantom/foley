// render(): code (text or a path) in, finished sound out: a WAV, a report, a picture of the sound, and the video with the sound on it.
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { NAME, checkOptions, db } from './dsp.js';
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
