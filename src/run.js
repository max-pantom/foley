// runFile(path): runs an agent's sound.js in a separate, locked-down process and returns what it made. The other half is child.js.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readFileSync, readSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAME } from './dsp.js';

const SRC = realpathSync(dirname(fileURLToPath(import.meta.url))), PACKAGE = dirname(SRC), NODE = realpathSync(process.execPath);
const LOG_LIMIT = 64 * 1024, RESULT_LIMIT = 16 * 1024 * 1024;
export const inside = (root, p) => { const r = relative(root, p); return r === '' || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r)); };

// ---------- the wall around the child: what the operating system enforces, on top of Node's own permission flag ----------
const quote = (s) => `"${s.replace(/[\\"]/g, '\\$&')}"`; // a string inside a sandbox-exec profile
export const profile = ({ read, write }) => ['(version 1)', '(allow default)', '(deny network*)', '(deny process-fork)', '(deny process-exec*)', '(deny appleevent-send)', '(deny file-write*)',
  `(allow process-exec* (literal ${quote(NODE)}))`, '(allow file-write* (literal "/dev/null"))',
  // Files that belong to people are unreadable, whatever path or link leads to them, except the ones named here
  ...['/Users', '/Volumes', '/private/tmp', '/private/var/folders', '/private/var/root'].map((p) => `(deny file-read-data (subpath ${quote(p)}))`),
  ...[...read, dirname(dirname(NODE))].map((p) => `(allow file-read-data (${statSync(p).isDirectory() ? 'subpath' : 'literal'} ${quote(p)}))`),
  ...write.map((p) => `(allow file-write* (subpath ${quote(p)}))`)].join('\n');

const WALLS = {
  darwin: [{ name: 'sandbox-exec', network: 'blocked by macOS (sandbox-exec)', files: 'limited by macOS and by Node', command: '/usr/bin/sandbox-exec', args: (o) => ['-p', profile(o)], probe: ['-p', '(version 1)(allow default)(deny network*)', '/usr/bin/true'] }],
  linux: [
    { name: 'bwrap', network: 'blocked by Linux (bwrap, a network namespace of its own)', files: 'limited by Linux and by Node', command: 'bwrap', probe: ['--ro-bind', '/', '/', '--unshare-net', '--die-with-parent', 'true'],
      args: ({ read, write }) => ['--ro-bind', '/', '/', '--dev', '/dev', '--proc', '/proc', ...['/home', '/root', '/tmp', '/mnt', '/media'].filter(existsSync).flatMap((p) => ['--tmpfs', p]), ...[dirname(dirname(NODE)), ...read].flatMap((p) => ['--ro-bind', p, p]), ...write.flatMap((p) => ['--bind', p, p]), '--unshare-net', '--unshare-pid', '--unshare-ipc', '--die-with-parent', '--'] },
    { name: 'unshare', network: 'blocked by Linux (unshare, a network namespace of its own)', files: 'limited by Node', command: 'unshare', args: () => ['-rn'], probe: ['-rn', 'true'] },
  ],
};
const flags = process.allowedNodeEnvironmentFlags, nodeBlocksNetwork = flags.has('--allow-net');
const NO_WALL = nodeBlocksNetwork
  ? { name: 'node', network: 'blocked by Node (--permission without --allow-net)', files: 'limited by Node', args: () => [] }
  : { name: 'javascript', network: 'blocked in JavaScript only: this stops ordinary code, not a determined attack. On Linux install bubblewrap (bwrap) for a real wall', files: 'limited by Node', args: () => [] };
let found;
/** Which wall this computer can put around the code. The answer is worked out once, by trying. */
export function boundary() {
  return (found ??= (WALLS[process.platform] || []).find((w) => { const r = spawnSync(w.command, w.probe, { stdio: 'ignore', timeout: 5000 }); return !r.error && r.status === 0; }) || NO_WALL);
}
const permission = ['--permission', '--experimental-permission'].find((f) => flags.has(f));

// ---------- folders ----------
const setup = (message, more) => ({ type: 'setup', message, ...more });
class SetupError extends Error { constructor(m, more) { super(m); this.info = setup(m, more); } }
const real = (path, what) => { try { return realpathSync(resolve(path)); } catch { throw new SetupError(`There is no ${what} at ${resolve(path)}`); } };
/** The real path of a folder inside `project`, made if needed. Links that lead out of the project are refused. */
export function outputFolder(project, out) {
  const wanted = resolve(project, out); let up = wanted;
  while (!existsSync(up)) up = dirname(up);
  const full = join(realpathSync(up), relative(up, wanted));
  if (!inside(project, full) || full === project) throw new SetupError(`The output folder must be a folder inside the project folder ${project}, got ${full}`);
  if (inside(full, SRC) || inside(SRC, full)) throw new SetupError(`The output folder cannot hold ${NAME} itself: ${full}`);
  mkdirSync(full, { recursive: true });
  return full;
}

// ---------- errors an agent can act on ----------
const MEMORY = /heap out of memory|allocation failed|Array buffer allocation|Zone Allocation|OOM/i;
/** Adds the lines around the problem, and one `text` with everything in it. */
function explain(error, project) {
  const e = { ...error }, file = e.file && existsSync(e.file) ? realpathSync(e.file) : null;
  if (file && inside(project, file)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    if (!e.line && e.find) { const i = lines.findIndex((l) => l.includes(e.find)); if (i >= 0) { e.line = i + 1; e.column = lines[i].indexOf(e.find) + 1; } }
    if (e.line) {
      e.line = Math.min(e.line, lines.length); e.column ||= 1;
      const from = Math.max(1, e.line - 2), to = Math.min(lines.length, e.line + 2), pad = String(to).length;
      e.excerpt = Array.from({ length: to - from + 1 }, (_, k) => from + k).flatMap((n) => [`${n === e.line ? '>' : ' '} ${String(n).padStart(pad)} | ${lines[n - 1].slice(0, 200)}`, ...(n === e.line && e.column <= 200 ? [`  ${' '.repeat(pad)} | ${lines[n - 1].slice(0, e.column - 1).replace(/[^\t]/g, ' ')}^`] : [])]).join('\n');
    }
    e.file = file;
  } else if (!file) delete e.file;
  delete e.find;
  e.text = [e.message, e.line ? `at ${relative(project, e.file) || basename(e.file)}:${e.line}:${e.column}` : '', e.excerpt || ''].filter(Boolean).join('\n');
  return e;
}
const loopLine = (file) => { const i = readFileSync(file, 'utf8').split('\n').findIndex((l) => !/^\s*(\/\/|\*)/.test(l) && /while\s*\(\s*(true|1)\s*\)|for\s*\(\s*;\s*;\s*\)/.test(l)); return i < 0 ? {} : { line: i + 1, column: readFileSync(file, 'utf8').split('\n')[i].search(/while|for/) + 1 }; };

/** Every process under `pid` added up, in MB. Typed arrays live outside V8's heap, so the heap flag alone cannot cap memory. */
const memoryOf = (pid) => new Promise((done) => {
  const ps = spawn('ps', ['-A', '-o', 'pid=,ppid=,rss='], { stdio: ['ignore', 'pipe', 'ignore'] }); let text = '';
  ps.on('error', () => done(0)); ps.stdout.on('data', (d) => (text += d));
  ps.on('close', () => { const rows = text.trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number)), family = new Set([pid]); let total = 0, size; do { size = family.size; for (const [p, up] of rows) if (family.has(up)) family.add(p); } while (family.size > size); for (const [p, , kb] of rows) if (family.has(p)) total += kb / 1024; done(total); });
});

function launch(wall, { read, write, config, timeout, memory, signal, cwd }) {
  return new Promise((done) => {
    const nonce = randomUUID(), node = [NODE, permission, ...read.map((p) => `--allow-fs-read=${p}${statSync(p).isDirectory() ? sep + '*' : ''}`), ...write.map((p) => `--allow-fs-write=${p}${sep}*`), '--no-warnings', '--no-addons', `--max-old-space-size=${Math.round(memory / 2)}`, join(SRC, 'child.js'), cwd];
    const command = wall.command ? [wall.command, ...wall.args({ read, write }), ...node] : node;
    // The shell only sets limits the kernel keeps, so a runaway child ends even if this process is killed. Seconds of processor time, then file size.
    const full = process.platform === 'win32' ? command : ['/bin/sh', '-c', `ulimit -t ${Math.ceil(timeout * 3 + 5)}; ulimit -f 4194304; exec "$@"`, 'sh', ...command];
    const child = spawn(full[0], full.slice(1), { cwd, env: { TZ: 'UTC', LANG: 'C.UTF-8' }, stdio: ['pipe', 'pipe', 'pipe', 'pipe'], windowsHide: true });
    const out = { phase: 'start', result: null, logs: '', errors: '', killed: null }; let logBytes = 0, channel = '', ended = false;
    const kill = (why) => { if (!ended) { out.killed ??= why; child.kill('SIGKILL'); } };
    const timer = setTimeout(() => kill('timeout'), timeout * 1000), stop = () => kill('cancelled');
    const watch = async () => { while (!ended) { if ((await memoryOf(child.pid)) > memory) kill('memory'); await new Promise((r) => { setTimeout(r, 150).unref(); }); } };
    signal?.addEventListener('abort', stop, { once: true }); if (signal?.aborted) stop();
    child.stdout.on('data', (d) => { if (logBytes < LOG_LIMIT) out.logs += d.toString('utf8').slice(0, LOG_LIMIT - logBytes); logBytes += d.length; });
    child.stderr.on('data', (d) => { if (out.errors.length < LOG_LIMIT) out.errors += d; });
    // Only lines on this private pipe that carry the secret count. Nothing printed by the agent's code is ever read as a result.
    child.stdio[3].on('data', (d) => {
      channel += d; if (channel.length > RESULT_LIMIT) return kill('result');
      for (let i; (i = channel.indexOf('\n')) >= 0; channel = channel.slice(i + 1)) { let m; try { m = JSON.parse(channel.slice(0, i)); } catch { continue; } if (m?.nonce !== nonce) continue; if (m.phase) out.phase = m.phase; if (m.result) out.result ??= m.result; }
    });
    child.stdin.on('error', () => {}); child.stdio[3].on('error', () => {});
    child.on('error', (e) => { out.errors += e.message; });
    child.on('close', (code, sig) => { ended = true; clearTimeout(timer); signal?.removeEventListener('abort', stop); if (logBytes > LOG_LIMIT) out.logs += `\n... (cut: the code printed ${Math.round(logBytes / 1024)} KB)`; done({ ...out, code, sig }); });
    child.stdin.end(JSON.stringify({ ...config, nonce })); if (child.pid && process.platform !== 'win32') watch();
  });
}

const OPTIONS = ['out', 'root', 'timeout', 'memory', 'videoSeconds', 'write', 'spectrogram', 'signal'];
/**
 * Runs sound.js and writes <name>.wav, report.json and spectrogram.png (or the kit's files) to `out`.
 * out: a folder inside the project (default <name>-out). timeout: seconds. memory: MB. write: false gives only the report.
 * Never throws for something wrong in the agent's file: look at `ok` and `error` { type, message, file, line, column, excerpt, text }.
 */
export async function runFile(path, options = {}) {
  const { timeout = 60, memory = 2048, videoSeconds, write = true, spectrogram = true, signal } = options, started = performance.now();
  let project = process.cwd(), wall = boundary();
  const answer = (more) => ({ ok: false, kind: null, files: [], report: null, logs: '', project, boundary: { name: wall.name, network: wall.network, files: wall.files }, took: +((performance.now() - started) / 1000).toFixed(2), ...more });
  try {
    for (const k of Object.keys(options)) if (!OPTIONS.includes(k)) throw new SetupError(`runFile() has no option "${k}". Use: ${OPTIONS.join(', ')}`);
    for (const [k, v, lo, hi] of [['timeout', timeout, 0.1, 600], ['memory', memory, 128, 16384], ...(videoSeconds == null ? [] : [['videoSeconds', videoSeconds, 0.01, 3600]])]) if (!(v >= lo && v <= hi)) throw new SetupError(`${k} goes from ${lo} to ${hi}, got ${v}`);
    if (!permission) throw new SetupError(`This Node (${process.version}) cannot limit what code may touch. Use Node 22.15 or newer`);
    if (typeof path !== 'string' || !path) throw new SetupError('runFile() needs the path of a .js file');
    const file = real(path, 'file'); if (!statSync(file).isFile()) throw new SetupError(`${file} is a folder. Give the path of the .js file in it`);
    if (!['.js', '.mjs'].includes(extname(file))) throw new SetupError(`${basename(file)} is not JavaScript. The file should end in .js or .mjs`);
    project = options.root ? real(options.root, 'folder') : dirname(file);
    if (!inside(project, file)) throw new SetupError(`${file} is outside the project folder ${project}`);
    if (project === parse(project).root || project === realpathSync(homedir())) throw new SetupError(`${project} is too much to open to the code. Put ${basename(file)} in a folder of its own`);
    const base = basename(file, extname(file)), out = write ? outputFolder(project, options.out ?? join(dirname(file), `${base}-out`)) : null;
    const samplesDir = join(PACKAGE, 'samples');
    const job = { read: [...new Set([project, SRC, ...(existsSync(samplesDir) ? [samplesDir] : []), join(PACKAGE, 'package.json')])], write: out ? [out] : [], config: { file, out, base, videoSeconds, spectrogram }, timeout, memory, signal, cwd: project };
    let r = await launch(wall, job);
    if (r.phase === 'start' && !r.killed && wall.command) { // the wall itself would not start here (for example inside another sandbox)
      wall = found = NO_WALL; r = await launch(wall, job);
    }
    const seen = { kind: r.result?.kind ?? null, logs: r.logs }, fail = (error) => answer({ ...seen, error: explain(error, project) });
    if (r.killed === 'cancelled') return fail({ type: 'cancelled', message: 'Stopped, because the request was cancelled' });
    if (r.killed === 'timeout' || r.sig === 'SIGXCPU') return fail(r.phase === 'code'
      ? { type: 'timeout', message: `Stopped after ${timeout} s: the code never finished. This is almost always an endless loop: while (true), or a for loop whose counter never reaches its end. If the piece is simply long, raise the time limit`, file, ...loopLine(file) }
      : { type: 'timeout', message: `Stopped after ${timeout} s while measuring and writing the result. The code itself finished. Make the piece shorter or raise the time limit` });
    if (r.killed === 'memory' || (!r.result && (MEMORY.test(r.errors) || r.sig === 'SIGABRT'))) return fail({ type: 'memory', message: `Out of memory: the code used more than ${memory} MB and was stopped. Look for a list that grows without end, or a sound that is far too long`, file, ...loopLine(file) });
    if (r.killed === 'result') return fail({ type: 'runtime', message: 'The report was too big to send back. Use fewer cues' });
    if (!r.result) {
      if (/unsettled top-level await/i.test(r.errors) || r.code === 13) return fail({ type: 'runtime', message: 'The file waits (await) for something that never happens', file, find: 'await' });
      return fail({ type: 'crash', message: `The process stopped without an answer (${r.sig || `code ${r.code}`}). ${r.errors.trim().split('\n').slice(-3).join(' ').slice(0, 600)}`.trim() });
    }
    if (!r.result.ok) {
      const e = { ...r.result.error };
      if (!e.line) { const m = /^(file:\/\/.*?):(\d+)\r?\n(.*)\r?\n([ \t]*)\^/m.exec(r.errors); if (m) try { e.file = fileURLToPath(m[1]); e.line = +m[2]; e.column = m[4].length + 1; delete e.find; } catch { /* keep what we have */ } }
      if (e.type === 'runtime' && MEMORY.test(e.message)) { e.type = 'memory'; e.message = `Out of memory: ${e.message}. One list or sound is far too long`; }
      return fail(e);
    }
    const { result } = r, files = out ? (result.files || []).map((f) => resolve(out, String(f))).filter((f) => { try { return inside(out, f) && lstatSync(f).isFile(); } catch { return false; } }) : [];
    const named = (end) => files.find((f) => basename(f) === end) ?? null, sound = result.kind === 'kit' ? null : named(`${base}.wav`);
    if (out && result.kind !== 'kit' && !(sound && isWav(sound))) return fail({ type: 'crash', message: 'The code ran but no WAV was written' });
    return answer({ ...seen, ok: true, kind: result.kind, name: result.name, seconds: result.seconds, videoWanted: result.video ?? null, files, out, wav: sound, spectrogram: named('spectrogram.png'), report: result.report, warnings: result.warnings || [] });
  } catch (e) {
    if (!e.info) throw e;
    return answer({ error: explain(e.info, project) });
  }
}
const isWav = (f) => { const b = Buffer.alloc(12), fd = openSync(f, 'r'); try { readSync(fd, b, 0, 12, 0); } finally { closeSync(fd); } return b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8) === 'WAVE'; };
