// The review page: a small server for this computer only, and an export to one file that works without it.
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync, statSync, writeFileSync, renameSync, existsSync, copyFileSync, rmSync, openSync, fsyncSync, closeSync, constants } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from 'node:child_process';
import { NAME } from './dsp.js';
import { findImports, findVideo } from './edit.js';

const ENGINE = realpathSync(dirname(fileURLToPath(import.meta.url))), VIDEO = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.ogv': 'video/ogg' };
const MAX_VIDEO = 60 * 2 ** 20, MAX_SOURCE = 5 * 2 ** 20;
const sha = (x) => createHash('sha256').update(x).digest('hex'), inside = (root, path) => { const r = relative(root, path); return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r); };
const problem = (status, message) => Object.assign(new Error(message), { status });
const real = (path, what) => { try { return realpathSync(path); } catch { throw problem(404, `${what} does not exist`); } };

/** Where the project lives. Links are followed first, so a link cannot point the page at another folder. */
function projectOf(path) {
  let file = real(resolve(path), path); if (statSync(file).isDirectory()) file = real(join(file, 'sound.js'), join(path, 'sound.js'));
  return { file, root: dirname(file), entry: `/project/${encodeURIComponent(basename(file))}` };
}
/** Every file sound.js needs, with its imports resolved: Map of address -> { text, path, imports: [{ start, end, to, dynamic, statement }] } */
function readProject({ file, root }) {
  const files = new Map(), nameOf = (p) => `/project/${relative(root, p).split(sep).map(encodeURIComponent).join('/')}`;
  const add = (path) => {
    const id = nameOf(path); if (files.has(id)) return id; const text = readFileSync(path, 'utf8'), entry = { path, text, imports: [] }, here = relative(root, path); files.set(id, entry);
    if (extname(path) !== '.json') for (const i of findImports(text)) entry.imports.push({ ...i, to: target(i.specifier, path, here) }); return id;
  };
  const target = (spec, from, here) => {
    if (spec === NAME) return '/engine/index.js'; if (spec.startsWith(`${NAME}/`)) { const f = `${spec.slice(NAME.length + 1).replace(/^src\//, '').replace(/\.js$/, '')}.js`; if (engineFile(f)) return `/engine/${f}`; }
    if (!/^(\.{1,2}\/|\/|file:)/.test(spec)) throw problem(400, `${here} imports "${spec}". Use: '${NAME}' or a file in the project folder, like './sounds.js'`);
    const path = real(spec.startsWith('file:') ? fileURLToPath(spec) : resolve(dirname(from), decodeURIComponent(spec.replace(/[?#].*$/, ''))), `${here} imports "${spec}", which`);
    if (dirname(path) === ENGINE && engineFile(basename(path))) return `/engine/${basename(path)}`;
    if (!inside(root, path)) throw problem(403, `${here} imports "${spec}", which is outside the project folder. Move it into ${root}`);
    if (!['.js', '.mjs', '.json'].includes(extname(path))) throw problem(400, `${here} imports "${spec}". Use a .js, .mjs or .json file`);
    return add(path);
  };
  add(file); return files;
}
const engineFile = (name) => /^[\w-]+\.js$/.test(name) && existsSync(join(ENGINE, name));
const swapImports = (text, imports) => [...imports].sort((a, b) => b.start - a.start).reduce((s, i) => s.slice(0, i.start) + JSON.stringify(i.to) + s.slice(i.end), text);
function findFilm({ root }, name) {
  if (typeof name !== 'string' || !name || name.includes('\0')) throw problem(400, 'Which video? Use /media?f=name.mp4');
  if (!VIDEO[extname(name).toLowerCase()]) throw problem(400, `${name} is not a video this page can show. Use: ${Object.keys(VIDEO).join(', ')}`);
  const path = real(resolve(root, name), name); if (!inside(root, path)) throw problem(403, `${name} is outside the project folder. Copy it into ${root}`);
  if (!statSync(path).isFile() || !VIDEO[extname(path).toLowerCase()]) throw problem(400, `${name} is not a video file`); return path;
}
const fpsOf = (path) => new Promise((ok) => execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', path], { timeout: 5000 }, (e, out) => { const [a, b] = String(out).trim().split('/').map(Number), f = a / (b || 1); ok(!e && f >= 1 && f <= 240 ? f : 30); }));
const filmInfo = async (project, source) => { try { return { fps: await fpsOf(findFilm(project, findVideo(source) || '')) }; } catch { return { fps: null }; } };

// ---------- the page ----------
const template = () => readFileSync(join(ENGINE, 'review.html'), 'utf8');
const workerCode = () => /<script type="text\/plain" id="worker">([\s\S]*?)<\/script>/.exec(template())[1];
const safeJson = (x) => JSON.stringify(x).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
function pageHtml(data, nonce, { csp = '', film = '' } = {}) {
  const code = readFileSync(join(ENGINE, 'edit.js'), 'utf8').replace(/^export /gm, '').replace(/<\/script/gi, '<\\/script'); // wrapped, so its helpers cannot clash with names in the page
  const edit = `const { editCue, countCues, findVideo, NEUTRAL } = (() => {\n${code}\nreturn { editCue, countCues, findVideo, NEUTRAL };\n})();`, put = { '{{NONCE}}': nonce, '/*EDIT*/': edit, '<!--CSP-->': csp ? `<meta http-equiv="Content-Security-Policy" content="${csp}">` : '', '<!--VIDEO-->': film, '{}</script>': `${safeJson({ app: NAME, ...data })}</script>` };
  return template().replace(/\{\{NONCE\}\}|\/\*EDIT\*\/|<!--CSP-->|<!--VIDEO-->|\{\}<\/script>/g, (k) => put[k]);
}

/** Opens a project for a person to listen to and adjust. Only this computer can reach it. */
export async function startReview(path, { port = 0, open = false } = {}) {
  const project = projectOf(path), token = randomBytes(32).toString('base64url'), file = basename(project.file), listeners = new Set(); let here = [];
  const snapshot = () => { const source = readFileSync(project.file, 'utf8'), hash = sha(source); let files = null, error = null; try { files = readProject(project); } catch (e) { error = e.message; } return { source, hash, files, error, version: sha([hash, error || '', ...[...(files || [])].map(([id, f]) => id + sha(f.text))].join('\n')) }; };
  let last = snapshot();

  const headers = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cross-origin-resource-policy': 'same-origin', 'cross-origin-opener-policy': 'same-origin' };
  const reply = (res, status, type, text, more = {}) => { res.writeHead(status, { ...headers, 'content-type': type, 'content-length': Buffer.byteLength(text), ...more }); res.end(res.req.method === 'HEAD' ? undefined : text); };
  const json = (res, status, data) => reply(res, status, 'application/json; charset=utf-8', JSON.stringify(data));
  const script = (res, text, type = 'text/javascript') => { const o = `http://${res.req.headers.host}`; reply(res, 200, `${type}; charset=utf-8`, text, { 'content-security-policy': `default-src 'none'; script-src ${o}/engine/ ${o}/project/ ${o}/worker.js` }); }; // the worker's own rules: it may load code from here and reach nothing at all

  function save(body) {
    let data; try { data = JSON.parse(body); } catch { throw problem(400, 'The save request is not JSON'); }
    if (typeof data?.source !== 'string' || typeof data.base !== 'string') throw problem(400, 'A save needs { base, source }');
    const current = () => sha(readFileSync(project.file, 'utf8')), stop = () => { throw problem(409, `${file} changed on disk since this page loaded it`); };
    if (current() !== data.base) stop();
    if (sha(data.source) !== data.base) {
      const backup = `${project.file}.bak`, draft = join(project.root, `.${file}.${randomBytes(6).toString('hex')}.tmp`);
      try { copyFileSync(project.file, backup, constants.COPYFILE_EXCL); } catch (e) { if (e.code !== 'EEXIST') throw problem(500, `Could not keep a copy of the original: ${e.message}`); }
      try {
        const fd = openSync(draft, 'wx', statSync(project.file).mode & 0o777); try { writeFileSync(fd, data.source); fsyncSync(fd); } finally { closeSync(fd); }
        if (current() !== data.base) stop(); renameSync(draft, project.file);
      } catch (e) { rmSync(draft, { force: true }); throw e.status ? e : problem(500, `Could not write ${file}: ${e.message}`); }
    }
    last = snapshot(); return { hash: last.hash, version: last.version };
  }
  const bodyOf = (req) => new Promise((ok, no) => { const parts = []; let size = 0; req.on('data', (c) => { size += c.length; if (size > MAX_SOURCE) { no(problem(413, 'That file is too large to save')); req.resume(); } else parts.push(c); }).on('end', () => ok(Buffer.concat(parts).toString('utf8'))).on('error', no); });

  function film(req, res, name) {
    const p = findFilm(project, name), size = statSync(p).size, type = VIDEO[extname(p).toLowerCase()], range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''); let a = 0, b = size - 1;
    if (range && (range[1] || range[2])) { if (range[1]) { a = +range[1]; if (range[2]) b = Math.min(b, +range[2]); } else a = Math.max(0, size - +range[2]); if (a > b || a >= size) { res.writeHead(416, { ...headers, 'content-range': `bytes */${size}` }); return res.end(); } }
    const part = range && (range[1] || range[2]);
    res.writeHead(part ? 206 : 200, { ...headers, 'content-type': type, 'accept-ranges': 'bytes', 'content-length': b - a + 1, ...(part ? { 'content-range': `bytes ${a}-${b}/${size}` } : {}) });
    if (req.method === 'HEAD' || !size) return res.end(); const s = createReadStream(p, { start: a, end: b }); s.on('error', () => res.destroy()); res.on('close', () => s.destroy()); s.pipe(res);
  }

  async function answer(req, res) {
    if (!here.includes(req.headers.host)) throw problem(403, 'This page only answers on this computer'); // another site pointing its name at 127.0.0.1 stops here
    const url = new URL(req.url, `http://${req.headers.host}`), at = url.pathname;
    if (req.method === 'POST' && at === '/save') {
      const given = Buffer.from(String(req.headers['x-token'] || '')), wanted = Buffer.from(token);
      if (req.headers.origin !== `http://${req.headers.host}`) throw problem(403, 'Saving only works from the review page itself');
      if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) throw problem(403, 'This page is from an older session. Reload it');
      if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw problem(415, 'Send JSON');
      return json(res, 200, save(await bodyOf(req)));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') throw problem(405, 'Use GET, or POST /save');
    if (at === '/') {
      const nonce = randomBytes(16).toString('base64'), o = `http://${req.headers.host}`;
      return reply(res, 200, 'text/html; charset=utf-8', pageHtml({ token, file, entry: project.entry }, nonce), { 'x-frame-options': 'DENY', 'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; media-src ${o}/media; connect-src ${o}; worker-src ${o}/worker.js; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` });
    }
    if (at === '/worker.js') return script(res, workerCode());
    if (at === '/state') { last = snapshot(); const { source, hash, version, error } = last; return json(res, 200, { source, hash, version, error, ...(await filmInfo(project, source)) }); }
    if (at === '/media') return film(req, res, url.searchParams.get('f'));
    if (at.startsWith('/engine/') && engineFile(at.slice(8))) return script(res, readFileSync(join(ENGINE, at.slice(8)), 'utf8'));
    if (at.startsWith('/project/')) { const f = snapshot().files?.get(at); if (f) return at.endsWith('.json') ? script(res, f.text, 'application/json') : script(res, swapImports(f.text, f.imports)); }
    if (at === '/events') { res.writeHead(200, { ...headers, 'content-type': 'text/event-stream' }); res.write(`data: ${last.version}\n\n`); listeners.add(res); res.on('close', () => listeners.delete(res)); return; }
    throw problem(404, 'Nothing here');
  }

  const server = createServer((req, res) => answer(req, res).catch((e) => { if (res.headersSent) res.destroy(); else json(res, e.status || 500, { error: e.message }); }));
  await new Promise((ok, no) => server.once('error', (e) => no(e.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use. Pick another one, or leave it out`) : e)).listen(port, '127.0.0.1', ok));
  port = server.address().port; here = [`127.0.0.1:${port}`, `localhost:${port}`];
  let mark = ''; const watch = setInterval(() => { // looks at the clock on each file; works however the agent's editor writes them
    if (!listeners.size) return;
    try {
      const m = [project.file, ...[...(last.files?.values() || [])].map((f) => f.path)].map((p) => { try { const s = statSync(p); return `${s.mtimeMs} ${s.size} ${s.ino}`; } catch { return '-'; } }).join('|');
      if (m === mark && !last.error) return; mark = m; const v = snapshot(); if (v.version !== last.version) { last = v; for (const l of listeners) l.write(`data: ${v.version}\n\n`); }
    } catch { mark = ''; /* mid-write: look again next time */ }
  }, 400); watch.unref();

  const url = `http://127.0.0.1:${port}/`;
  if (open) { const [cmd, args] = { darwin: ['open', [url]], win32: ['cmd', ['/c', 'start', '""', url]] }[process.platform] || ['xdg-open', [url]]; const c = spawn(cmd, args, { stdio: 'ignore', detached: true }); c.on('error', () => {}); c.unref(); }
  return { url, close: () => new Promise((ok) => { clearInterval(watch); for (const l of listeners) l.end(); server.close(() => ok()); server.closeAllConnections(); }) };
}

// ---------- one file that works on its own ----------
/** Files in the order they must be made: each after the ones it imports. A loop (music and core import each other) is cut, and the missing names are filled in once all are loaded. */
function pack(project) {
  const files = readProject(project), out = [], done = new Set(), open = new Set();
  const read = (id) => files.get(id) || (() => { const text = readFileSync(join(ENGINE, id.slice(8)), 'utf8'), imports = findImports(text).filter((i) => i.specifier.startsWith('./')).map((i) => ({ ...i, to: `/engine/${i.specifier.slice(2)}` })); return { text, imports }; })();
  const visit = (id) => {
    if (done.has(id)) return; open.add(id); let { text, imports } = read(id); const late = [];
    for (const i of imports) if (open.has(i.to)) late.push(i); else visit(i.to);
    const cuts = [...imports.filter((i) => !late.includes(i)).map((i) => ({ start: i.start, end: i.end, id: i.to })), ...late.map((i) => ({ start: i.statement[0], end: i.statement[1], text: lateImport(text.slice(...i.statement), i, id) }))].sort((a, b) => a.start - b.start);
    let made = '', at = 0; const refs = []; for (const c of cuts) { made += text.slice(at, c.start); if (c.id) { refs.push([made.length, made.length + 2, c.id]); made += '""'; } else made += c.text; at = c.end; }
    out.push({ id, text: made + text.slice(at), refs }); open.delete(id); done.add(id);
  };
  ['/engine/index.js', '/engine/measure.js', project.entry].forEach(visit); return out;
}
function lateImport(code, { to, dynamic }, from) {
  const m = !dynamic && /^import\s*\{([^}]*)\}\s*from/.exec(code); if (!m) throw new Error(`${from.replace(/^\/\w+\//, '')} and ${to.replace(/^\/\w+\//, '')} import each other. Put what they share in a third file, then export again`);
  const names = m[1].split(',').map((x) => x.trim()).filter(Boolean).map((x) => x.split(/\s+as\s+/)), lines = '\n'.repeat(code.split('\n').length - 1);
  return `let ${names.map((n) => n.at(-1)).join(', ')}; (globalThis.__late ??= []).push((get) => get(${JSON.stringify(to)}).then((m) => { ${names.map(([a, b = a]) => `${b} = m.${a};`).join(' ')} }));${lines}`;
}

/** Writes one HTML file with the engine, the sounds and the video inside. Returns { path, bytes, video }. */
export async function exportReview(path, outHtml) {
  const project = projectOf(path), modules = pack(project), source = readFileSync(project.file, 'utf8'), name = findVideo(source); let film = '', type = null;
  if (name) {
    const p = findFilm(project, name), size = statSync(p).size, mb = (x) => Math.round(x / 2 ** 20);
    if (size > MAX_VIDEO) throw new Error(`${name} is ${mb(size)} MB. One page holds a video of up to ${mb(MAX_VIDEO)} MB. Make a smaller copy with: ffmpeg -i ${name} -vf scale=-2:720 -crf 28 small.mp4`);
    type = VIDEO[extname(p).toLowerCase()]; film = `<script type="text/plain" id="film">${readFileSync(p).toString('base64')}</script>`;
  }
  const nonce = randomBytes(16).toString('base64'), csp = `default-src 'none'; script-src 'nonce-${nonce}' blob:; style-src 'nonce-${nonce}'; img-src data:; media-src blob:; worker-src blob:; connect-src 'none'; base-uri 'none'; form-action 'none'`;
  const html = pageHtml({ file: basename(project.file), entry: project.entry, source, modules, video: name, type, ...(await filmInfo(project, source)) }, nonce, { csp, film }), to = resolve(outHtml);
  if (existsSync(to) && realpathSync(to) === project.file) throw new Error('That would overwrite sound.js. Give the page its own name, like review.html');
  writeFileSync(to, html); return { path: to, bytes: Buffer.byteLength(html), video: name };
}
