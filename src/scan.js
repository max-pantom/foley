// Finds the moments that may need a sound: in an HTML animation, a video file, or the code of a game.
//   const found = await scan('launch.html'); console.log(found.text)
// Runs in Node only. HTML needs the optional playwright package, video needs ffmpeg.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { deflateSync } from 'node:zlib';

const HTML = ['.html', '.htm'], VIDEO = ['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi', '.gif'];
const CODE = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.html', '.htm', '.vue', '.svelte', '.cs', '.gd', '.lua', '.py', '.rs', '.cpp', '.cc', '.c', '.h', '.hpp', '.java', '.kt', '.swift', '.go', '.rb', '.hx', '.dart'];
const OPTIONS = {
  kind: "'html', 'video' or 'game', when the guess from the name is wrong",
  length: 'seconds to look at (default: DURATION on the page, or until the page goes still)',
  max: 'longest a page of unknown length is followed, in seconds (default 20)',
  width: 'page width (default 1280)', height: 'page height (default 720)', fps: 'steps per second for a page (default 60)',
  perSecond: 'sounds to suggest per second at most (default 1)',
  out: 'folder for pictures of a video (default: a folder in the temp directory)',
};
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), r3 = (x) => Math.round(x * 1000) / 1000, r2 = (x) => Math.round(x * 100) / 100;

export async function scan(target, options = {}) {
  const o = Object.fromEntries(Object.entries(options ?? {}).filter(([, v]) => v !== undefined));
  for (const k of Object.keys(o)) if (!(k in OPTIONS)) throw new Error(`scan has no option "${k}". Use: ${Object.keys(OPTIONS).join(', ')}`);
  for (const k of ['length', 'max', 'width', 'height', 'fps', 'perSecond']) if (k in o && !(Number(o[k]) > 0)) throw new Error(`scan option "${k}" must be a number above 0, got ${JSON.stringify(o[k])}`); else if (k in o) o[k] = Number(o[k]);
  if (!target || !(typeof target === 'string' || target instanceof URL)) throw new Error('scan needs a path: an HTML file or http address, a video file, or the folder of a game');
  let path = String(target); if (path.startsWith('file:')) path = decodeURIComponent(new URL(path).pathname);
  const web = /^https?:/.test(path); let query = ''; if (!web) { path = resolve(path); if (!existsSync(path) && /\.html?[?#]/i.test(path)) { const q = path.search(/(?<=\.html?)[?#]/i); query = path.slice(q); path = path.slice(0, q); } if (!existsSync(path)) throw new Error(`Nothing at ${path}. Give scan an HTML file or http address, a video file, or the folder of a game`); }
  const ext = extname(web ? new URL(path).pathname : path).toLowerCase(), folder = !web && statSync(path).isDirectory();
  const kind = o.kind ?? (folder ? 'game' : VIDEO.includes(ext) ? 'video' : web || HTML.includes(ext) ? 'html' : CODE.includes(ext) ? 'game' : null);
  if (!kind) throw new Error(`scan cannot read "${ext || basename(path)}" files. Use HTML (${HTML.join(' ')}), video (${VIDEO.join(' ')}), a game folder, or one code file (${CODE.join(' ')})`);
  if (kind === 'html') { if (folder) { path = join(path, 'index.html'); if (!existsSync(path)) throw new Error(`No index.html in ${dirname(path)}. Give scan the HTML file itself`); } return scanHtml(path, web, o, query); }
  if (kind === 'video') { if (folder) throw new Error('kind "video" needs a video file, not a folder'); return scanVideo(path, o); }
  if (kind === 'game') { if (web) throw new Error('kind "game" needs a folder on this computer, not a web address'); return scanGame(path, folder); }
  throw new Error(`scan has no kind "${kind}". Use: html, video, game`);
}

// ---------------------------------------------------------------- HTML: a page with its time in our hands

// Runs inside the page before any of its own code. Replaces every clock, then steps them all together.
function pageClock() {
  if (window.__foley) return;
  const real = { raf: window.requestAnimationFrame.bind(window), Date: window.Date, css: window.getComputedStyle.bind(window), Channel: window.MessageChannel };
  const EPOCH = 1767225600000; let now = 0, id = 1, seed = 1; const timers = new Map(), frames = new Map();
  const define = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, configurable: true, writable: true }); } catch { o[k] = v; } };
  define(Performance.prototype, 'now', function () { return now; });
  const Fake = class Date extends real.Date { constructor(...a) { if (a.length) super(...a); else super(EPOCH + now); } static now() { return Math.floor(EPOCH + now); } };
  define(window, 'Date', new Proxy(Fake, { apply: () => new Fake().toString() }));
  define(Math, 'random', () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; });
  const run = (f, a) => { try { typeof f === 'function' ? f(...a) : (0, eval)(String(f)); } catch (e) { setError(e); } };
  const setError = (e) => { if (F.errors.length < 5) F.errors.push(String(e?.message ?? e)); };
  const add = (f, ms, a, every) => { const d = Math.max(1, Number(ms) || 0); timers.set(id, { id, at: now + d, f, a, every: every ? d : 0 }); return id++; };
  define(window, 'setTimeout', (f, ms, ...a) => add(f, ms, a, false)); define(window, 'setInterval', (f, ms, ...a) => add(f, ms, a, true));
  define(window, 'clearTimeout', (i) => { timers.delete(Number(i)); }); define(window, 'clearInterval', (i) => { timers.delete(Number(i)); });
  define(window, 'requestAnimationFrame', (f) => { frames.set(id, f); return id++; }); define(window, 'cancelAnimationFrame', (i) => { frames.delete(i); });
  define(window, 'requestIdleCallback', (f) => add(() => f({ didTimeout: false, timeRemaining: () => 10 }), 1, [], false)); define(window, 'cancelIdleCallback', (i) => { timers.delete(i); });
  // Lets promises and messages settle between steps.
  const settle = () => new Promise((ok) => { const c = new real.Channel(); c.port1.onmessage = () => { c.port1.close(); ok(); }; c.port2.postMessage(0); });
  const frame = () => new Promise((ok) => real.raf(ok));

  // CSS animations, CSS transitions and element.animate(). The document timeline itself is stopped from outside.
  const anims = new Map();
  function stepAnimations(dt) {
    let ended = 0, busy = false, endless = false;
    for (const a of document.getAnimations()) {
      if (a.timeline && a.timeline !== document.timeline) continue; // driven by scrolling
      let m = anims.get(a); const state = a.playState;
      if (!m) anims.set(a, (m = { t: 0, done: false })); else if (state !== 'paused') m.t += dt;
      if (state === 'paused' || state === 'idle') continue; // the page holds this one itself
      if (m.done) { if (state !== 'running') continue; m.done = false; m.t = 0; }
      const end = Number(a.effect?.getComputedTiming().endTime ?? 0), rate = a.playbackRate || 1, at = rate > 0 ? m.t * rate : (Number.isFinite(end) ? end : 0) + m.t * rate;
      const over = rate > 0 ? at >= end - 1e-6 : at <= 0;
      if (Number.isFinite(end)) { if (!over) busy = true; } else endless = true;
      try { a.currentTime = over ? (rate > 0 ? end : 0) : at; } catch (e) { setError(e); }
      if (over) { m.done = true; ended++; }
    }
    return { ended, busy, endless };
  }

  const ids = new WeakMap(), items = []; let truncated = false;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'BR', 'WBR', 'OPTION', 'SOURCE', 'TRACK', 'DEFS', 'CLIPPATH', 'MASK', 'LINEARGRADIENT', 'RADIALGRADIENT', 'FILTER', 'SYMBOL', 'TITLE', 'DESC']);
  const short = (s) => { s = s.replace(/\s+/g, ' ').trim(); return s.length > 28 ? `${s.slice(0, 27)}…` : s; };
  const name = (el) => { const cls = (el.getAttribute('class') ?? '').split(/\s+/).filter((c) => /^[a-z][\w-]*$/i.test(c)).slice(0, 2); return el.id ? `#${el.id}` : cls.length ? `.${cls.join('.')}` : el.tagName.toLowerCase(); };
  const spoken = (el) => { let s = ''; for (const n of el.childNodes) { if (n.nodeType === 3) s += n.data; else if (n.nodeType === 1 && !SKIP.has(n.tagName.toUpperCase())) { const c = spoken(n); s += c.length > 2 ? ` ${c} ` : c; } if (s.length > 60) break; } return s; };
  const hash = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h; };
  const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? (String(v).trim().endsWith('%') ? n / 100 : n) : d; };
  function own(cs) { // the element's own turn and scale, without its parents
    let m = [1, 0, 0, 1]; const mul = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3]];
    if (cs.rotate && cs.rotate !== 'none') { const deg = parseFloat(cs.rotate.split(' ').pop()) * Math.PI / 180, c = Math.cos(deg), s = Math.sin(deg); if (Number.isFinite(deg)) m = mul(m, [c, s, -s, c]); }
    if (cs.scale && cs.scale !== 'none') { const p = cs.scale.split(' ').map((v) => num(v, 1)); m = mul(m, [p[0], 0, 0, p[1] ?? p[0]]); }
    if (cs.transform && cs.transform !== 'none') { const v = cs.transform.slice(cs.transform.indexOf('(') + 1, -1).split(',').map(Number); m = mul(m, v.length === 16 ? [v[0], v[1], v[4], v[5]] : v.slice(0, 4)); }
    return m;
  }
  function look(k) { // one frame: where everything is, seen from its parent
    const walk = (el, parent) => {
      if (SKIP.has(el.tagName.toUpperCase())) return;
      let i = ids.get(el); if (i === undefined) { if (items.length >= 2500) { truncated = true; return; } i = items.length; ids.set(el, i); items.push({ id: i, parent: parent?.id ?? -1, name: name(el), tag: el.tagName.toLowerCase(), button: el.matches('button,a,[role=button],summary,input,label') || /btn|button|key/i.test(`${el.id} ${el.getAttribute('class') ?? ''}`), words: '', first: k, rows: [], last: '' }); }
      const it = items[i], cs = real.css(el), none = cs.display === 'none', svg = el instanceof SVGElement && el.tagName !== 'svg';
      const hidden = none || ((cs.visibility !== 'visible') && !(parent?.hidden)), op = hidden || cs.visibility !== 'visible' ? 0 : Number(cs.opacity);
      const R = el.getBoundingClientRect(), m = own(cs), P = parent?.M ?? [1, 0, 0, 1], M = [P[0] * m[0] + P[2] * m[1], P[1] * m[0] + P[3] * m[1], P[0] * m[2] + P[2] * m[3], P[1] * m[2] + P[3] * m[3]];
      const sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]), wx = R.left + R.width / 2, wy = R.top + R.height / 2;
      const w0 = svg || el.offsetWidth === undefined ? R.width / (Math.hypot(M[0], M[1]) || 1) : el.offsetWidth, h0 = svg || el.offsetHeight === undefined ? R.height / (Math.hypot(M[2], M[3]) || 1) : el.offsetHeight;
      const cx = wx - (M[0] * w0 + M[2] * h0) / 2, cy = wy - (M[1] * w0 + M[3] * h0) / 2; // corner, as the starting point for children
      let lx = wx, ly = wy; if (parent) { const [a, b, c, d] = P, det = a * d - b * c, dx = wx - parent.cx, dy = wy - parent.cy; if (Math.abs(det) > 1e-3) { lx = (d * dx - c * dy) / det; ly = (a * dy - b * dx) / det; it.lx = lx; it.ly = ly; } else { lx = it.lx ?? 0; ly = it.ly ?? 0; } }
      let text = ''; for (const n of el.childNodes) if (n.nodeType === 3) text += n.data; if (el.value !== undefined && typeof el.value === 'string' && /^(INPUT|TEXTAREA)$/.test(el.tagName)) text = el.value; else if (!text.trim()) text = '';
      if (op > 0.02 && (k % 12 === 0 || it.said !== text)) { it.said = text; const all = short(spoken(el)); if (all.length > it.words.length) it.words = all; }
      const row = none ? [k, it.lx ?? 0, it.ly ?? 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] : [k, lx, ly, w0 * sx, h0 * sy, Math.atan2(m[1], m[0]), op, wx, wy, R.width, R.height, text.length, hash(text)];
      const key = row.slice(1).map((v) => Math.round(v * 200)).join(); if (key !== it.last || el === document.body) { it.last = key; it.rows.push(row); }
      it.seen = k; if (none) return;
      const me = { id: i, M, cx, cy, hidden: hidden || parent?.hidden };
      for (const c of (el.shadowRoot ?? el).children) walk(c, me);
    };
    if (document.body) walk(document.body, null);
  }

  const F = (window.__foley = {
    errors: [],
    info() {
      let D, S; try { D = typeof DURATION !== 'undefined' ? DURATION : undefined; } catch { /* not set */ } try { S = typeof seek === 'function'; } catch { /* not set */ }
      const big = [...document.querySelectorAll('canvas,video,iframe')].filter((e) => { const r = e.getBoundingClientRect(); return r.width * r.height > innerWidth * innerHeight * 0.05; }).map((e) => e.tagName.toLowerCase());
      return { duration: Number(D) > 0 ? Number(D) : null, seek: !!S, gsap: !!window.gsap?.globalTimeline, blind: [...new Set(big)], width: innerWidth, height: innerHeight };
    },
    async ready() { try { await document.fonts.ready; } catch { /* no fonts */ } for (let i = 0; i < 3; i++) await frame(); },
    async run(from, to, fps) { // steps frames from..to-1, returns whether something is still going to happen
      let state = {}, lastChange = -1; const before = items.map((i) => i.rows.length); let count = items.length;
      for (let k = from; k < to; k++) {
        const t = (k * 1000) / fps, dt = k ? 1000 / fps : 0; let guard = 0;
        for (;;) { let next = null; for (const x of timers.values()) if (x.at <= t + 1e-6 && (!next || x.at < next.at || (x.at === next.at && x.id < next.id))) next = x; if (!next || ++guard > 2000) break; now = Math.max(now, next.at); if (next.every) next.at += next.every; else timers.delete(next.id); run(next.f, next.a); await null; await null; }
        now = t; await settle();
        const g = window.gsap?.globalTimeline, before2 = g?.time?.();
        const due = [...frames.values()]; frames.clear(); for (const f of due) run(f, [now]);
        await settle();
        // Real GSAP follows the clocks above. Anything GSAP-like without its own ticker is moved by hand.
        if (g && k && !g.paused?.() && g.time?.() === before2) { try { const at = (before2 ?? 0) + dt / 1000; g.time ? g.time(at) : g.seek(at); } catch (e) { setError(e); } }
        state = stepAnimations(dt);
        if (typeof seek === 'function') { try { await seek(t / 1000); } catch (e) { setError(e); } }
        await frame(); if (state.ended) await frame(); // lets finish and transitionend events out
        const more = stepAnimations(0); state.busy ||= more.busy; look(k);
        let changed = items.length !== count; count = items.length; for (let i = 0; i < items.length; i++) { if (items[i].rows.length !== before[i]) { changed = true; before[i] = items[i].rows.length; } if (items[i].tag === 'body') before[i] = items[i].rows.length; } if (changed) lastChange = k;
      }
      return { busy: !!state.busy || [...timers.values()].some((x) => !x.every && x.at < now + 10000), endless: !!state.endless, lastChange };
    },
    tracks() { return { truncated, errors: F.errors, items: items.map(({ last, lx, ly, said, ...i }) => ({ ...i, rows: i.rows.map((r) => r.map((v) => Math.round(v * 1000) / 1000)) })) }; },
  });
}

const INSTALL = 'npm install playwright && npx playwright install chromium-headless-shell';
/** Opens a browser. `use` gets it, and it is always closed again. Also used by the recorder in examples/launch-video. */
export async function withBrowser(use) {
  let pw; try { pw = await import('playwright'); } catch { throw new Error(`Opening an HTML page needs Playwright, which is optional and not installed. Run: ${INSTALL}\nOr record the page to a video and scan that.`); }
  const args = ['--disable-frame-rate-limit', '--disable-gpu-vsync', '--hide-scrollbars', '--force-color-profile=srgb']; let browser, why;
  for (const how of [{}, { channel: 'chrome' }]) { try { browser = await pw.chromium.launch({ args, ...how }); break; } catch (e) { why ??= e; } }
  if (!browser) throw new Error(`Playwright is installed but could not start a browser. Run: npx playwright install chromium-headless-shell\n${String(why?.message ?? why).split('\n')[0]}`);
  try { return await use(browser); } finally { await browser.close().catch(() => {}); }
}

const MIME = { '.html': 'text/html', '.htm': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm' };
async function scanHtml(path, web, o, query = '') {
  const fps = o.fps ?? 60, width = Math.round(o.width ?? 1280), height = Math.round(o.height ?? 720);
  const got = await withBrowser(async (browser) => {
    const context = await browser.newContext({ viewport: { width, height }, reducedMotion: 'no-preference', serviceWorkers: 'block' }), page = await context.newPage();
    const failed = []; page.on('pageerror', (e) => { if (failed.length < 5) failed.push(e.message.split('\n')[0]); }); page.on('dialog', (d) => d.dismiss().catch(() => {}));
    let url = path;
    if (!web) { // Local files are answered by us, so modules and fetch work without a server. Nothing outside the project is readable.
      let root = dirname(path); for (let d = root, i = 0; i < 5 && d !== dirname(d); i++, d = dirname(d)) if (existsSync(join(d, 'package.json')) || existsSync(join(d, '.git'))) { root = d; break; }
      const host = 'http://foley.localhost/', inside = (f) => f === root || f.startsWith(root + sep);
      await context.route(`${host}**`, async (route) => {
        const p = decodeURIComponent(new URL(route.request().url()).pathname).slice(1);
        const file = [join(root, p), join(dirname(path), p)].map((f) => resolve(f)).find((f) => inside(f) && existsSync(f) && statSync(f).isFile());
        if (file) await route.fulfill({ body: readFileSync(file), contentType: MIME[extname(file).toLowerCase()] ?? 'application/octet-stream' }); else await route.fulfill({ status: 404, body: '' });
      });
      url = host + relative(root, path).split(sep).map(encodeURIComponent).join('/') + query;
    }
    await page.addInitScript(pageClock);
    const cdp = await context.newCDPSession(page); await cdp.send('Animation.enable'); await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 }); // stops the browser's own animation time
    try { await page.goto(url, { waitUntil: 'load', timeout: 30000 }); } catch (e) { throw new Error(`Could not open ${path}: ${e.message.split('\n')[0]}`); }
    await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {});
    await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 }); await page.evaluate(() => window.__foley.ready());
    const info = await page.evaluate(() => window.__foley.info()), notes = [];
    if (info.duration > 600) { notes.push(`DURATION is ${info.duration}, read as milliseconds.`); info.duration /= 1000; }
    const known = o.length ?? info.duration, limit = Math.round((known ?? o.max ?? 20) * fps) + 1; let k = 0, last = 0, still = false;
    while (k < limit) { const to = Math.min(limit, k + Math.round(fps / 2)), s = await page.evaluate(([a, b, f]) => window.__foley.run(a, b, f), [k, to, fps]); k = to; if (s.lastChange >= 0) last = s.lastChange; if (!known && !s.busy && k - last > 2 * fps) { still = true; break; } }
    const length = known ?? (still ? Math.max(1, Math.ceil(last / fps * 2 + 1) / 2) : (k - 1) / fps);
    if (!known) notes.push(still ? `Length was guessed from when the page went still. Set DURATION on the page or pass length to be exact.` : `The page never went still, so scan stopped at ${r2(length)} s. Pass length to change that.`);
    if (info.blind.length) notes.push(`Scan cannot see inside ${info.blind.join(', ')}. Record the page to a video and scan that too.`);
    const t = await page.evaluate(() => window.__foley.tracks()); if (t.truncated) notes.push('The page has more than 2500 elements. Only the first 2500 were followed.');
    for (const e of new Set([...failed, ...t.errors])) notes.push(`The page reported an error: ${e}`);
    return { items: t.items, info, notes, length, frames: k };
  });
  const moments = choose(findMoments(got.items, { fps, W: got.info.width, H: got.info.height, frames: got.frames }), got.length, o.perSecond ?? 1);
  if (!moments.length) got.notes.push('Nothing moved. If the animation starts on a click or on scrolling, start it on load for the scan, or record it to a video.');
  return { kind: 'html', length: r3(got.length), fps, moments, text: table('html', basename(path), got.length, moments, got.notes) };
}

// ---------------------------------------------------------------- from tracks to moments

const minBy = (list, f) => list.reduce((a, b) => (f(b) < f(a) ? b : a));
/** Runs of frames where `moving(i)` is true (i = step from i-1 to i). Stops of one frame do not split a run. */
function runs(from, to, moving, gap = 2) { const out = []; let a = -1, last = -1; for (let i = from + 1; i <= to; i++) if (moving(i)) { if (a < 0) a = i - 1; else if (i - last > gap) { out.push([a, last]); a = i - 1; } last = i; } if (a >= 0) out.push([a, last]); return out; }
function heading(dx, dy) { const ax = Math.abs(dx), ay = Math.abs(dy), h = dx > 0 ? 'right' : 'left', v = dy > 0 ? 'down' : 'up'; return ax < 1e-6 && ay < 1e-6 ? 'none' : ax > ay * 2.4 ? h : ay > ax * 2.4 ? v : `${v}-${h}`; }

function findMoments(items, { fps, W, H, frames }) {
  const N = frames, dt = 1 / fps, area = W * H, out = [], byId = new Map(items.map((i) => [i.id, i]));
  // Spread the change-only rows over all frames.
  for (const it of items) {
    const c = (it.c = Array.from({ length: 12 }, () => new Float64Array(N))); let j = 0;
    for (let k = it.first; k < N; k++) { while (j + 1 < it.rows.length && it.rows[j + 1][0] <= k) j++; const r = it.rows[j], gone = k > it.seen; for (let q = 0; q < 12; q++) c[q][k] = gone && q === 5 ? 0 : r[q + 1]; }
    for (let k = 0; k < it.first; k++) { const r = it.rows[0]; for (let q = 0; q < 12; q++) c[q][k] = q === 5 || q === 10 ? 0 : r[q + 1]; }
    // Under a hidden parent an element is not laid out. Keep its place, so coming back is not a jump.
    const up = byId.get(it.parent); it.eff = new Float64Array(N); for (let k = 0; k < N; k++) it.eff[k] = c[5][k] * (up ? up.eff[k] : 1);
    let lastGood = -1; for (let k = 0; k < N; k++) { if (it.eff[k] > 0.004) { if (lastGood < k - 1 && lastGood >= 0) for (let m = lastGood + 1; m < k; m++) if (c[2][m] === 0 && c[3][m] === 0) for (const q of [0, 1, 2, 3, 4, 6, 7, 8, 9]) c[q][m] = c[q][lastGood]; lastGood = k; } }
    const firstGood = it.eff.findIndex((e) => e > 0.004); if (firstGood > 0) for (let m = 0; m < firstGood; m++) if (c[2][m] === 0 && c[3][m] === 0 && c[8][m] === 0) for (const q of [0, 1, 2, 3, 4, 6, 7, 8, 9]) c[q][m] = c[q][firstGood];
  }
  const cuts = new Float64Array(N), appear = [];

  for (const it of items) {
    const [lx, ly, ow, oh, rot, op, wx, wy, ww, wh, len, hash] = it.c, eff = it.eff, mine = [], what = it.words && it.words !== it.name ? `${it.name} "${it.words}"` : it.name;
    const onScreen = (k) => ww[k] >= 0 && wx[k] + ww[k] / 2 > 0 && wx[k] - ww[k] / 2 < W && wy[k] + wh[k] / 2 > 0 && wy[k] - wh[k] / 2 < H, seen = (k) => eff[k] > 0.08 && ww[k] * wh[k] > 1 && onScreen(k);
    if (!eff.some((e, k) => e > 0.08 && ww[k] * wh[k] > 0 && onScreen(k))) continue;
    const pan = (k) => r2(clamp((wx[k] / W) * 2 - 1, -1, 1)), big = (k) => Math.sqrt(clamp((Math.min(ww[k], W) * Math.min(wh[k], H)) / area));
    const push = (k, m) => { const e = { t: r3(k * dt), k, what, pan: pan(k), id: it.id, parent: it.parent, size: big(k), ...m }; mine.push(e); return e; };

    // --- typing: text that gets longer (or shorter) a little at a time
    const keysOf = (jump) => { const list = []; for (let k = 1; k < N; k++) { const d = jump(k); if (d && eff[k] > 0.3 && onScreen(k)) list.push([k, d]); } return list; };
    const typed = (keys, letters) => {
      let run = []; const flush = () => {
        if (run.length >= 3) {
          const ks = run.map((r) => r[0]), secs = (ks.at(-1) - ks[0]) * dt, back = run[0][1] < 0, rate = (run.length - 1) / Math.max(dt, secs), fast = rate > 25;
          const e = push(ks[0], { end: r3(ks.at(-1) * dt), type: 'typing', direction: back ? 'delete' : 'right', strength: 0.3, count: run.length, keys: ks.map((k) => r3(k * dt)), panEnd: pan(ks.at(-1)), hush: null, note: fast ? `${letters} at ${Math.round(rate)} a second, too fast for single keys: use one soft texture` : `${run.length} keys, one small sound each` }); e.kEnd = ks.at(-1);
        } run = []; };
      for (const x of keys) { if (run.length && ((x[0] - run.at(-1)[0]) * dt > 0.6 || Math.sign(x[1]) !== Math.sign(run[0][1]))) flush(); run.push(x); } flush();
    };
    const keys = keysOf((k) => { const d = len[k] - len[k - 1]; return Math.abs(d) >= 1 && Math.abs(d) <= 4 && (len[k - 1] > 0 || len[k] <= 4) ? d : 0; }); typed(keys, 'letters');
    if (!mine.length) { // letters in their own elements that switch on one by one
      const kids = items.filter((c) => c.parent === it.id && c.words.length <= 2 && (c.words.length || c.tag === 'span')); if (kids.length >= 4) { const on = []; for (const c of kids) for (let k = 1; k < N; k++) if (c.c[5][k - 1] < 0.02 && c.c[5][k] > 0.98 && Math.abs(c.c[2][k] - c.c[2][Math.min(N - 1, k + 1)]) < 0.5) { on.push([k, 1]); c.letter = true; break; } const u = [...new Map(on.sort((a, b) => a[0] - b[0]).map((x) => [x[0], x])).values()]; if (u.length >= 4) typed(u, 'letters'); }
    }
    if (!mine.length && it.words.length > 3) { // text uncovered in steps by its width
      const j = keysOf((k) => { const d = ow[k] - ow[k - 1]; return Math.abs(d) > 2 && Math.abs((ow[k + 1] ?? ow[k]) - ow[k]) < 0.2 && Math.abs(ow[k - 1] - (ow[k - 2] ?? ow[k - 1])) < 0.2 ? d : 0; }); if (j.length >= 5) typed(j, 'letters');
    }
    const typing = mine.some((m) => m.type === 'typing');
    // --- numbers that roll
    if (!typing && !it.letter) { const ch = []; for (let k = 1; k < N; k++) if (hash[k] !== hash[k - 1] && len[k] && len[k - 1] && eff[k] > 0.3) ch.push(k); if (ch.length >= 6 && /\d/.test(it.words)) { const e = push(ch[0], { end: r3(ch.at(-1) * dt), type: 'count', direction: 'none', strength: 0.15, hush: 'numbers rolling; add a soft tick only if the viewer should watch them' }); e.kEnd = ch.at(-1); } }

    // --- size
    const mw = Math.max(1, ...ow), mh = Math.max(1, ...oh), dS = (i) => Math.max(Math.abs(ow[i] - ow[i - 1]) / mw, Math.abs(oh[i] - oh[i - 1]) / mh), vis = (a, b) => { for (let k = a; k <= b; k++) if (seen(k)) return true; return false; };
    let sizes = typing || it.tag === 'body' ? [] : runs(0, N - 1, (i) => dS(i) > 0.0006).filter(([a, b]) => b - a > 1 && vis(a, b)); const used = new Set(), fromSize = [];
    for (let q = 0; q < sizes.length; q++) {
      if (used.has(q)) continue; let [a, b] = sizes[q]; while (a < b && !(eff[a] > 0.02 || eff[a + 1] > 0.02)) a++;
      const s = (k) => Math.sqrt(ow[k] * oh[k]), end = Math.max(s(b), 1e-6), wr = ow[a] / Math.max(ow[b], 1e-6), hr = oh[a] / Math.max(oh[b], 1e-6);
      // The first frame that reaches the size, or passes it on the way to a springy overshoot.
      const arrive = (from, to, target) => { const W0 = ow[from] - ow[target], H0 = oh[from] - oh[target], tol = 0.02 * Math.max(Math.abs(W0) / mw, Math.abs(H0) / mh, 1e-9), there = (d, d0, m) => (Math.abs(d0) / m <= tol ? Math.abs(d) / m <= tol : (d * Math.sign(d0)) / m <= tol); for (let k = from; k <= to; k++) if (there(ow[k] - ow[target], W0, mw) && there(oh[k] - oh[target], H0, mh)) return k; return to; };
      let lo = a, hi = a; for (let k = a; k <= b; k++) { if (s(k) < s(lo)) lo = k; if (s(k) > s(hi)) hi = k; }
      const same = Math.abs(s(a) / end - 1) < 0.015 && Math.abs(wr - 1) < 0.03, secs = (b - a) * dt;
      const both = (Math.max(wr, 1 / wr) - 1) > 0.02 && (Math.max(hr, 1 / hr) - 1) > 0.02;
      if (same) { // out and back
        const dip = 1 - s(lo) / end, bump = s(hi) / end - 1;
        if (dip > 0.012 && dip < 0.45 && dip >= bump && secs < 1.2) { const k = arrive(a, lo, lo); fromSize.push([a, b]); let up = lo; while (up < b && s(up + 1) - s(lo) < 0.1 * (end - s(lo))) up++; push(k, { end: r3(up * dt), type: 'press', direction: 'in', strength: clamp(0.3 + big(k) * 0.6 + dip), hush: null, kEnd: b }); }
        else if (bump > 0.015 && secs < 1.5) { fromSize.push([a, b]); push(hi, { type: 'pop', direction: 'out', strength: clamp(bump + big(hi) * 0.3, 0.05, 0.5), hush: bump < 0.12 ? 'a small pulse that returns to where it was' : null }); }
        continue;
      }
      const down = s(b) / Math.max(s(a), 1e-6), next = sizes[q + 1];
      if (down < 0.988 && down > 0.55 && next && (next[0] - b) * dt < 1.2 && Math.abs(s(next[1]) / Math.max(s(a), 1e-6) - 1) < 0.015 && seen(b)) { used.add(q + 1); fromSize.push([a, b], next); const k = arrive(a, b, b); push(k, { end: r3(next[0] * dt), type: 'press', direction: 'in', strength: clamp(0.3 + big(k) * 0.6 + 1 - down), hush: null, kEnd: next[1] }); continue; }
      fromSize.push([a, b]);
      if (!seen(b) || end < 1.5) { if (seen(a)) push(a, { end: r3(b * dt), type: 'shrink', direction: 'in', strength: 0.15, hush: 'leaving; the eye is already on what comes next', kEnd: b }); continue; }
      const k = arrive(a, b, b), took = (k - a) * dt, speed = k > a ? Math.max(Math.abs(s(k) - s(Math.max(a, k - 3))) / Math.min(3, k - a), 0) / dt / end : 0; // sizes per second when it arrives
      if (both && wr > 1.12 && hr > 1.12) {
        if (took < 0.7 && speed > 0.5) push(k, { type: 'slam', direction: 'in', strength: clamp(0.35 + 0.35 * clamp(speed / 5) + big(k) * 0.5), from: a, hush: null, kEnd: b, hard: true });
        else push(a, { end: r3(k * dt), type: 'shrink', direction: 'in', strength: 0.2, hush: 'settles slowly to its size', kEnd: b });
      } else if (both && wr < 0.985 && hr < 0.985 && took <= 0.7) {
        const f = Math.max(wr, hr), gentle = f > 0.8 && s(hi) / end < 1.04; push(k, { type: 'pop', direction: 'out', strength: clamp(0.18 + 0.25 * (1 - f) + big(k) * 0.5), from: a, hush: gentle ? 'only grows a little as it fades in' : null, kEnd: b });
      } else if (Math.max(wr, 1 / wr, hr, 1 / hr) > 1.12) {
        const grows = ow[b] * oh[b] > ow[a] * oh[a] || (ow[b] > ow[a] + 1) || (oh[b] > oh[a] + 1), rate = Math.max(Math.abs(ow[b] - ow[a]), Math.abs(oh[b] - oh[a])) / Math.max(dt, took), dir = both ? (grows ? 'out' : 'in') : Math.abs(ow[b] - ow[a]) > Math.abs(oh[b] - oh[a]) ? (Math.abs(lx[b] - lx[a]) < 1 ? 'out' : heading(wx[b] - wx[a], 0)) : (Math.abs(ly[b] - ly[a]) < 1 ? 'out' : heading(0, wy[b] - wy[a]));
        const slow = rate < 0.05 * W, tiny = Math.max(ww[b], wh[b]) < 0.04 * W; push(a, { end: r3(k * dt), type: grows ? 'grow' : 'shrink', direction: dir, strength: clamp(0.12 + 0.4 * clamp(rate / W) + big(b) * 0.4), panEnd: pan(b), hush: !grows ? 'gets smaller; nothing arrives' : slow ? 'grows slowly' : tiny ? 'very small' : null, kEnd: b });
      }
    }

    // --- place, seen from the parent, so children that ride along stay quiet
    const X = Float64Array.from(lx), Y = Float64Array.from(ly);
    for (const [a, b] of [...fromSize, ...(typing ? [[0, N - 1]] : [])]) for (const [P, L, S] of [[X, lx, ow], [Y, ly, oh]]) { // a bar that grows from its left edge is not moving
      const path = (f) => { let p = 0; for (let k = a + 1; k <= b; k++) p += Math.abs(L[k] - L[k - 1] + f * (S[k] - S[k - 1])); return p; }, mid = path(0), f = minBy([-0.5, 0.5], path);
      if (path(f) < 0.2 * mid) { let shift = P[a] - (L[a] + f * S[a]); for (let k = a; k <= b; k++) P[k] = L[k] + f * S[k] + shift; shift = P[b] - L[b]; for (let k = b + 1; k < N; k++) P[k] += shift; }
    }
    const step = (i) => Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
    for (let [a, b] of runs(0, N - 1, (i) => step(i) > 15 * dt)) {
      if (b - a <= 1) { if (seen(a) && seen(b) && step(b) > 0.05 * W) cuts[b] += ww[b] * wh[b]; continue; } // one single jump: not a move
      { let jumps = 0, moves = 0; for (let i = a + 1; i <= b; i++) if (step(i) > 15 * dt) (step(i - 1) || 0) <= 15 * dt && (i === b || step(i + 1) <= 15 * dt) ? jumps++ : moves++; if (jumps > moves) continue; } // pushed along by layout
      while (a < b && !(eff[a + 1] > 0.02)) a++; while (b > a && !(eff[b - 1] > 0.02)) b--; if (b - a < 2 || !vis(a, b)) continue;
      const v = (i) => step(i) / dt; let peak = a + 1; for (let i = a + 1; i <= b; i++) if (v(i) > v(peak)) peak = i;
      // Fast in, then creeping on for a long time: the arrival is where the creeping starts.
      { let q = b; while (q > a && v(q) < 0.08 * v(peak)) q--; if ((b - q) * dt > 0.4 && v(b) > 0.5 * v(q + 1)) b = q; }
      let path = 0, reach = 0; for (let i = a + 1; i <= b; i++) { path += step(i); reach = Math.max(reach, Math.hypot(X[i] - X[a], Y[i] - Y[a])); }
      if (reach < 1.5) continue; const net = Math.hypot(X[b] - X[a], Y[b] - Y[a]), secs = (b - a) * dt, top = v(peak);
      let swing = 0; for (let i = a; i <= b; i++) swing = Math.max(swing, Math.hypot(X[i] - X[b], Y[i] - Y[b]));
      if (it.button && reach <= 16 && net < 1 && secs < 1) { let k = a; for (let i = a; i <= b; i++) if (Math.hypot(X[i] - X[a], Y[i] - Y[a]) >= reach * 0.98) { k = i; break; } if (!mine.some((m) => m.type === 'press' && Math.abs(m.k - k) < 0.2 * fps)) push(k, { end: r3(b * dt), type: 'press', direction: heading(X[k] - X[a], Y[k] - Y[a]), strength: clamp(0.35 + big(k) * 0.6), hush: null, kEnd: b }); continue; }
      const size = big(b) || big(peak);
      if (path > 2.4 * swing && swing < 0.03 * W && net < 0.5 * swing + 1) { push(a, { end: r3(b * dt), type: 'shake', direction: 'none', strength: clamp(0.1 + swing / W * 6), hush: 'a shake belongs to the hit that causes it', kEnd: b }); continue; }
      if (swing < 0.03 * W && net < 0.03 * W && top < 0.5 * W) { push(a, { end: r3(b * dt), type: 'drift', direction: heading(X[b] - X[a], Y[b] - Y[a]), strength: 0.05, hush: `moves only ${Math.round(Math.max(net, swing))} px`, kEnd: b, little: true }); continue; }
      if (top < 0.1 * W) { push(a, { end: r3(b * dt), type: 'drift', direction: heading(X[b] - X[a], Y[b] - Y[a]), strength: 0.1, hush: 'slow drift; sound would draw the eye to it', kEnd: b }); continue; }
      const vec = (i) => [(X[i] - X[i - 1]) / dt, (Y[i] - Y[i - 1]) / dt], hit = [];
      // Contacts: the direction turns in one frame while still going fast, unlike the top of an arc.
      for (let i = a + 2; i < b - 1; i++) {
        const p = vec(i), n = vec(i + 2), dv = Math.hypot(n[0] - p[0], n[1] - p[1]), p0 = i - 1 > a ? vec(i - 1) : p, n1 = i + 3 <= b ? vec(i + 3) : n, near = Math.max(Math.hypot(p[0] - p0[0], p[1] - p0[1]), Math.hypot(n1[0] - n[0], n1[1] - n[1])), sp = Math.hypot(...p), sn = Math.hypot(...n);
        if (sp < 60 || sn < 40 || dv < 0.12 * W || dv < 3.2 * near) continue;
        const cos = (p[0] * n[0] + p[1] * n[1]) / (sp * sn), turnY = p[1] * n[1] < 0 && Math.abs(n[1] - p[1]) > 0.8 * dv, turnX = p[0] * n[0] < 0 && Math.abs(n[0] - p[0]) > 0.8 * dv; if (cos > 0.3 && !turnY && !turnX) continue;
        const u = turnY && !turnX ? [0, Math.sign(p[1])] : turnX && !turnY ? [Math.sign(p[0]), 0] : [p[0] / sp, p[1] / sp]; let k = i; for (const j of [i + 1, i + 2]) if ((X[j] - X[k]) * u[0] + (Y[j] - Y[k]) * u[1] > 0) k = j;
        if (hit.length && k - hit.at(-1).k < 4) { if (dv > hit.at(-1).dv) hit[hit.length - 1] = { k, dv, sp, u }; } else hit.push({ k, dv, sp, u });
      }
      // Arrival: first time within 2% of where it comes to rest.
      const from = minBy([a, ...hit.map((h) => h.k)], (k) => -Math.hypot(X[k] - X[b], Y[k] - Y[b])), tol = Math.max(0.02 * Math.hypot(X[from] - X[b], Y[from] - Y[b]), 0.3); const fx = X[b] - X[from], fy = Y[b] - Y[from], far = Math.hypot(fx, fy) || 1; let rest = a;
      while (rest < b) { const qx = X[rest] - X[b], qy = Y[rest] - Y[b], along = (qx * fx + qy * fy) / far, aside = Math.abs(qx * fy - qy * fx) / far; if (Math.hypot(qx, qy) <= tol || (rest > from && along >= 0 && along < 0.4 * far && aside <= tol)) break; rest++; }
      const near = hit.find((h) => Math.abs(h.k - rest) <= 2); if (near) rest = near.k;
      const stays = b < N - 1 && seen(b) && eff[b] > 0.3 && eff[Math.min(N - 1, b + 2)] > 0.3, force = (sp, k) => clamp(0.12 + 0.42 * clamp(sp / (1.6 * W)) ** 0.7 + 0.6 * (big(k) || size));
      const lands = [];
      hit.forEach((h, n) => { if (!seen(h.k) || (stays && h.k > rest + 2 && h.sp < 0.05 * top)) return; const first = n === 0 && (h.u[1] > 0.7 || Math.abs(h.k - rest) <= 2); lands.push(push(h.k, { type: first ? 'land' : 'bounce', direction: heading(...h.u), strength: force(h.sp, h.k) * (first ? 1 : 0.8), hush: null, hard: true, from: a, kEnd: b })); });
      if (stays && !lands.some((l) => Math.abs(l.k - rest) <= 2) && !(lands.length && rest - lands.at(-1).k < 0.25 * fps)) {
        const back = Math.max(a, rest - 3), sp = Math.hypot(X[rest] - X[back], Y[rest] - Y[back]) / Math.max(1, rest - back) / dt, hard = sp > 0.3 * top, dist = Math.hypot(X[from] - X[b], Y[from] - Y[b]), st = force(sp, rest) * (hard ? 1 : 0.75);
        if (!(lands.length && !hard)) lands.push(push(rest, { type: hard && sp > 1.1 * W && size > 0.2 ? 'slam' : 'land', direction: heading(X[rest] - X[back], Y[rest] - Y[back]), strength: st, hard, from: a, kEnd: b, hush: hard || dist > 0.12 * W ? null : 'eases in over a short way' }));
      }
      if (stays && hit.length && !lands.some((l) => b - l.k < 4) && Math.max(v(b), v(b - 1)) > 0.08 * W) lands.push(push(b, { type: 'bounce', direction: heading(X[b] - X[b - 2], Y[b] - Y[b - 2]), strength: force(Math.max(v(b), v(b - 1)), b) * 0.8, hush: null, hard: true, from: a, kEnd: b })); // the last small one, where it stays
      if (path > 0.12 * W) { let s = a; while (s < b && !onScreen(s)) s++; let e = b; while (e > s && !onScreen(e)) e--; const m = push(s, { end: r3((lands.length ? lands[0].k : e) * dt), type: 'move', direction: heading(X[lands.length ? lands[0].k : b] - X[a], Y[lands.length ? lands[0].k : b] - Y[a]), strength: clamp(0.1 + 0.4 * clamp(top / (1.6 * W)) ** 0.7 + 0.3 * size), peak: r3(clamp(peak - 0.5, s, e) * dt), panEnd: pan(e), hush: lands.length ? 'leads into its landing; that is the sound' : null, kEnd: e }); m.peakPan = pan(peak); }
    }

    if (!typing && !mine.some((m) => m.type !== 'count')) { // too slow for the search above, but it does travel
      let a = 0, b = N - 1; while (a < b && !seen(a)) a++; while (b > a && !seen(b)) b--; const far = Math.hypot(X[b] - X[a], Y[b] - Y[a]); let one = 0; for (let i = a + 1; i <= b; i++) one = Math.max(one, step(i));
      if (far > 12 && one < 0.3) push(a, { end: r3(b * dt), type: 'drift', direction: heading(X[b] - X[a], Y[b] - Y[a]), strength: 0.05, hush: 'slow drift; sound would draw the eye to it', kEnd: b });
    }

    // --- turning
    if (it.tag !== 'body') { const tr = (i) => { let d = rot[i] - rot[i - 1]; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }; for (const [a, b] of runs(0, N - 1, (i) => Math.abs(tr(i)) > 0.004)) { let sum = 0; for (let i = a + 1; i <= b; i++) sum += tr(i); if (b - a < 3 || !vis(a, b) || Math.abs(sum) < 1.2 || mine.some((m) => m.k <= b + 3 && (m.kEnd ?? m.k) >= a - 3)) continue; const rate = Math.abs(sum) / ((b - a) * dt), long = (b - a) * dt > 2.5; push(a, { end: r3(b * dt), type: 'spin', direction: sum > 0 ? 'clockwise' : 'counterclockwise', strength: clamp(0.1 + rate / 40 + big(a) * 0.4), hush: long ? 'keeps turning; sound would never stop' : rate < 2.5 ? 'turns slowly' : null, kEnd: b }); } }

    // --- opacity
    if (!it.letter && !typing) for (let [a, b] of runs(0, N - 1, (i) => Math.abs(op[i] - op[i - 1]) > 0.002)) {
      const d = op[b] - op[a], covered = mine.some((m) => m.type !== 'count' && !m.little && Math.min(m.k, m.from ?? m.k) <= b + 3 && (m.from ?? m.k) >= a - Math.round(0.4 * fps) && (m.kEnd ?? m.k) >= a - 3);
      if (Math.abs(d) < 0.25 && (b - a) * dt < 1) continue; const show = d > 0 ? b : a; if (!onScreen(show) || ww[show] * wh[show] < 1 || (byId.get(it.parent)?.eff[show] ?? 1) < 0.05) continue;
      if (b - a <= 1) { if (!covered) { cuts[b] += Math.min(ww[show], W) * Math.min(wh[show], H); appear.push({ k: b, d, it, show, pan: pan(show), what, size: big(show) }); } continue; }
      if (covered) continue; for (let i = mine.length - 1; i >= 0; i--) if (mine[i].little && mine[i].k <= b && mine[i].kEnd >= a) mine.splice(i, 1);
      push(a, { end: r3(b * dt), type: 'fade', direction: d > 0.02 ? 'in' : d < -0.02 ? 'out' : 'none', strength: 0.05, hush: 'a fade; leave it silent', kEnd: b });
    }

    // --- one event per instant per element: a card that falls and shrinks at once lands once
    const rank = { slam: 0, press: 1, land: 2, bounce: 3, pop: 4, move: 9 }, keep = [];
    for (const m of mine.sort((a, b) => (rank[a.type] ?? 6) - (rank[b.type] ?? 6) || a.k - b.k)) { const twin = keep.find((x) => rank[x.type] < 5 && rank[m.type] < 5 && Math.abs(x.k - m.k) <= 0.1 * fps); if (twin) { twin.strength = Math.max(twin.strength, m.strength); if (twin.direction === 'in' && m.type === 'land') twin.hard = true; continue; } if (m.type === 'shake' && keep.some((x) => x.type === 'press' && Math.abs(x.k - m.k) < 0.3 * fps)) continue; keep.push(m); }
    out.push(...loops(keep, N, fps));
  }

  // Hard changes of picture, and small things that switch on.
  let lastCut = -99; for (let k = 1; k < N; k++) if (cuts[k] > 0.4 * area) { if (k - lastCut > 0.2 * fps) out.push({ t: r3(k * dt), k, type: 'cut', what: 'the whole picture changes', direction: 'none', strength: 0.4, pan: 0, id: -2, parent: -2, size: 1, hush: null }); lastCut = k; }
  const flips = new Map(); for (const a of appear) { const l = flips.get(a.it.id) ?? []; l.push(a); flips.set(a.it.id, l); }
  for (const l of flips.values()) { if (l.length >= 4) { out.push({ t: r3(l[0].k * dt), end: r3(l.at(-1).k * dt), k: l[0].k, type: 'blink', what: l[0].what, direction: 'none', strength: 0.05, pan: l[0].pan, id: l[0].it.id, parent: l[0].it.parent, size: l[0].size, hush: 'keeps blinking' }); continue; } for (const a of l) if (a.d > 0 && a.size > 0.05 && cuts[a.k] <= 0.4 * area) out.push({ t: r3(a.k * dt), k: a.k, type: 'appear', what: a.what, direction: 'none', strength: 0.15, pan: a.pan, id: a.it.id, parent: a.it.parent, size: a.size, hush: 'switches on without moving; a tiny tick at most' }); }

  // A child that does the same as its parent at the same time says nothing new.
  const above = (id, top) => { for (let i = byId.get(id); i; i = byId.get(i.parent)) if (i.parent === top) return true; return false; };
  return out.filter((m) => !out.some((p) => p !== m && p.type === m.type && Math.abs(p.k - m.k) <= 3 && above(m.id, p.id) && (p.kEnd ?? 0) - (m.kEnd ?? 0) > -6)).sort((a, b) => a.k - b.k || b.strength - a.strength);
}

/** The same thing at an even beat, four times or more, is a loop: one line, left silent. */
function loops(list, N, fps) {
  const out = [], groups = {}; for (const m of list) (groups[m.type] ??= []).push(m);
  for (const g of Object.values(groups)) {
    g.sort((a, b) => a.k - b.k); if (g.length < 4 || g[0].type === 'typing') { out.push(...g); continue; }
    const gaps = g.slice(1).map((m, i) => m.k - g[i].k), mid = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
    if (gaps.filter((x) => Math.abs(x - mid) <= 2).length >= gaps.length - 1) { const l = g.at(-1); out.push({ ...g[0], end: r3((l.kEnd ?? l.k) / fps), kEnd: l.kEnd ?? l.k, times: g.map((m) => m.t), every: r3(mid / fps), hush: `repeats every ${r2(mid / fps)} s; a sound on each would tire the ear` }); } else out.push(...g);
  }
  return out;
}

/** Decides what deserves a sound. Everything stays in the list, the lesser ones silent with a reason. */
function choose(list, length, perSecond) {
  const fades = []; let all = [];
  for (const m of list) { // fades and other quiet things that happen together become one line
    const quiet = ['fade', 'appear', 'drift', 'shrink', 'count', 'blink', 'shake'].includes(m.type) && m.hush, f = quiet && fades.find((x) => x.type === m.type && x.direction === m.direction && Math.abs(x.t - m.t) < 0.35 && Math.abs((x.end ?? x.t) - (m.end ?? m.t)) < 0.6);
    if (f) { f.count = (f.count ?? 1) + 1; f.end = m.end === undefined ? f.end : Math.max(f.end ?? 0, m.end); continue; } if (quiet) fades.push(m); all.push(m);
  }
  for (const m of fades) if (m.count > 1 && m.type !== 'count') m.what += ` and ${m.count - 1} more`; else if (m.type !== 'typing') delete m.count;
  // Neighbours that do the same one after another are one gesture.
  const open = all.filter((m) => !m.hush && !['typing', 'cut'].includes(m.type)), taken = new Set();
  for (const m of open) {
    if (taken.has(m)) continue; const g = [m]; for (const n of open) if (n !== m && !taken.has(n) && n.type === m.type && n.id !== m.id && n.parent === m.parent && n.t >= g.at(-1).t && n.t - g.at(-1).t <= 0.35 && !g.some((x) => x.id === n.id)) g.push(n);
    if (g.length < 2) continue; g.forEach((x) => taken.add(x)); const spread = g.at(-1).t - m.t;
    if (spread < 0.04) { const lead = minBy(g, (x) => -x.strength); for (const x of g) if (x !== lead) x.hush = `same instant as ${lead.what}`; lead.note = `${g.length} together, one sound`; continue; }
    m.times = g.map((x) => x.t); m.pans = g.map((x) => x.pan); m.group = g; m.note = g.length > 5 ? `${g.length} in a row over ${r2(spread)} s: one sound for the whole run` : `${g.length} in a row at ${m.times.map((t) => t.toFixed(3)).join(', ')}: a short run, each small and a little different`;
    for (const x of g.slice(1)) x.hush = `part of the run that starts at ${m.t.toFixed(3)}`; }
  const bonus = { slam: 0.35, press: 0.3, typing: 0.3, cut: 0.1, land: 0.2, pop: 0.1, bounce: 0, grow: 0, spin: 0, move: 0.05 }, score = (m) => m.strength + (bonus[m.type] ?? 0) + (m.group ? 0.1 : 0);
  const budget = Math.max(1, Math.round(length * perSecond)), kept = [];
  for (const m of all.filter((x) => !x.hush).sort((a, b) => score(b) - score(a) || a.t - b.t)) {
    const at = m.type === 'move' ? m.peak : m.t, time = (x) => (x.type === 'move' ? x.peak : x.t), near = kept.find((x) => Math.abs(time(x) - at) < 0.1);
    if (near) m.hush = near.id === m.id ? `the same hit as the ${near.type} at ${near.t.toFixed(3)}` : `same instant as ${near.what}, which is stronger`;
    else if (m.type === 'bounce' && m.strength < 0.2) m.hush = 'a small last bounce';
    else if (m.strength < 0.16) m.hush = 'too small to notice';
    else if (kept.filter((x) => Math.abs(time(x) - at) < 0.5).length >= Math.max(3, 3 * perSecond)) m.hush = 'this second is already full';
    else if (kept.length >= budget) m.hush = `over ${perSecond} a second; others matter more`; else kept.push(m);
  }
  // The hero: strong, with room around it, more likely late.
  kept.sort((a, b) => a.t - b.t); let hero = null, best = -1;
  kept.forEach((m, i) => { const after = (kept[i + 1]?.t ?? length + 1) - m.t, before = m.t - (i ? kept[i - 1].end ?? kept[i - 1].t : 0); const s = m.strength + (bonus[m.type] ?? 0) + 0.15 * clamp(after / 2) + 0.1 * clamp(before) + (m.t > length * 0.5 ? 0.08 : 0) + (/logo|hero|brand|title|wordmark/i.test(m.what) ? 0.15 : 0); if (!['typing', 'move'].includes(m.type) && s > best) { best = s; hero = m; } });
  if (hero && kept.length > 1) hero.hero = true;
  const why = { typing: 'someone types', move: 'crosses the screen', land: 'comes to a stop', bounce: 'hits and comes back', press: 'gets pressed', pop: 'pops up', grow: 'grows quickly', slam: 'hits hard', cut: 'the scene changes', spin: 'spins quickly', change: 'switches at once' };
  return all.map((m) => {
    const e = { t: m.t }; if (m.end !== undefined && m.end > m.t) e.end = m.end; Object.assign(e, { type: m.type, what: m.what, direction: m.direction, strength: r2(m.strength), pan: m.pan ?? 0 });
    for (const k of ['panEnd', 'peak', 'peakPan', 'count', 'keys', 'times', 'pans', 'every']) if (m[k] !== undefined) e[k] = m[k];
    if (m.hero) e.hero = true; e.silent = !!m.hush; const say = `${why[m.type] ?? m.type}${m.type === 'land' && !m.hard ? ' softly' : ''}`; e.why = m.hush ?? `${m.hero ? 'the hero moment, give it the biggest sound and some quiet before it; ' : ''}${m.note ? `${say}; ${m.note}` : say}`; return e;
  });
}

function table(kind, name, length, moments, notes = [], extra = []) {
  const loud = moments.filter((m) => !m.silent), quiet = moments.filter((m) => m.silent), cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s), side = (m) => (m.panEnd !== undefined && m.panEnd !== m.pan ? `${m.pan}>${m.panEnd}` : String(m.pan ?? 0));
  const line = (m) => `${m.t.toFixed(3).padStart(7)} ${(m.end ? m.end.toFixed(3) : '').padStart(7)}  ${m.type.padEnd(7)} ${String(m.direction).padEnd(10)} ${m.strength.toFixed(2)}  ${side(m).padEnd(11)} ${cut(m.what, 44).padEnd(44)} ${m.hero ? 'HERO ' : ''}${m.peak !== undefined && !m.silent ? `fastest at ${m.peak.toFixed(3)}; ` : ''}${m.why}`;
  const head = `${'time'.padStart(7)} ${'end'.padStart(7)}  ${'type'.padEnd(7)} ${'direction'.padEnd(10)} force pan         ${'what'.padEnd(44)} why`, shown = quiet.slice(0, 40);
  return [`${name}: ${kind}, ${r2(length)} s. ${loud.length} moments may want a sound, ${quiet.length} are best left silent.`, ...extra, '', 'SOUND', head, ...loud.map(line), ...(quiet.length ? ['', 'LEAVE SILENT', ...shown.map(line), ...(quiet.length > shown.length ? [`... and ${quiet.length - shown.length} more`] : [])] : []), ...(loud.some((m) => m.keys) ? ['', ...loud.filter((m) => m.keys).map((m) => `Keys at ${m.t.toFixed(3)}: ${m.keys.map((k) => k.toFixed(3)).join(' ')}`)] : []), '', ...notes.map((n) => `Note: ${n}`), 'Times are when it is seen. Put the loudest part of the sound there. pan is -1 left to 1 right. force is 0 to 1.'].join('\n');
}

// ---------------------------------------------------------------- video: how much the picture changes, and where

const NO_FFMPEG = 'needs ffmpeg and ffprobe. Install them (macOS: brew install ffmpeg, Debian: apt install ffmpeg)';
function probe(path) {
  const p = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate,r_frame_rate,duration:stream_side_data=rotation:format=duration', '-of', 'json', path], { encoding: 'utf8' });
  if (p.error?.code === 'ENOENT') throw new Error(`Scanning a video ${NO_FFMPEG}`);
  let j = {}; try { j = JSON.parse(p.stdout); } catch { /* handled below */ } const s = j.streams?.[0]; if (!s?.width) throw new Error(`No picture found in ${path}. ${(p.stderr ?? '').trim().split('\n').at(-1) ?? ''}`.trim());
  const rate = (x) => { const [a, b] = String(x).split('/').map(Number); return a / (b || 1); }, native = rate(s.avg_frame_rate) || rate(s.r_frame_rate) || 30, turn = Math.abs(Number(s.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0)) % 180 === 90;
  return { width: turn ? s.height : s.width, height: turn ? s.width : s.height, fps: Math.min(60, native), seconds: Number(s.duration) || Number(j.format?.duration) || 0 };
}
function ffmpegFrames(args, size, onFrame) {
  return new Promise((ok, no) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-nostdin', ...args, '-f', 'rawvideo', 'pipe:1'], { stdio: ['ignore', 'pipe', 'pipe'] }); let err = '', fill = 0; const buf = Buffer.alloc(size);
    p.on('error', (e) => no(e.code === 'ENOENT' ? new Error(`Scanning a video ${NO_FFMPEG}`) : e)); p.stderr.on('data', (d) => (err += d));
    p.stdout.on('data', (d) => { let i = 0; while (i < d.length) { const n = Math.min(size - fill, d.length - i); d.copy(buf, fill, i, i + n); fill += n; i += n; if (fill === size) { onFrame(buf); fill = 0; } } });
    p.on('close', (c) => (c ? no(new Error(`ffmpeg could not read the video: ${err.trim().split('\n').at(-1)}`)) : ok()));
  });
}

async function scanVideo(path, o) {
  const info = probe(path), fps = Math.min(info.fps, o.fps ?? 60), w = 160, h = Math.max(2, Math.round((160 * info.height) / info.width)), n = w * h, dt = 1 / fps;
  let prev = null; const d = [], cx = [], cy = [], frac = [], small = [], limit = o.length ? ['-t', String(o.length)] : [];
  await ffmpegFrames(['-i', path, ...limit, '-an', '-vf', `fps=${fps},scale=${w}:${h}:flags=area,format=gray`], n, (f) => {
    let sum = 0, sx = 0, sy = 0, count = 0;
    if (prev) for (let i = 0; i < n; i++) { const x = Math.abs(f[i] - prev[i]); if (x > 5) { sum += x; sx += x * (i % w); sy += x * ((i / w) | 0); count++; } }
    d.push(sum / n / 255); cx.push(sum ? sx / sum / w : 0.5); cy.push(sum ? sy / sum / h : 0.5); frac.push(count / n);
    const s = new Uint8Array(Math.ceil(n / 9)); for (let i = 0; i < s.length; i++) s[i] = f[i * 9]; small.push(s); (prev ??= Buffer.alloc(n)).set(f);
  });
  const N = d.length; if (N < 2) throw new Error(`${path} has fewer than two frames, so there is no movement to find`);
  const length = o.length ? Math.min(o.length, N * dt) : info.seconds || N * dt, list = [], used = new Uint8Array(N), sec = (s) => Math.max(1, Math.round(s * fps));
  const where = (k) => { const x = cx[k] < 0.36 ? 'left' : cx[k] > 0.64 ? 'right' : 'centre', y = cy[k] < 0.33 ? 'top ' : cy[k] > 0.67 ? 'bottom ' : ''; return `${y}${x}`; }, pan = (k) => r2(clamp(cx[k] * 2 - 1, -1, 1));
  const push = (k, m) => list.push({ t: r3(k * dt), k, pan: pan(k), id: k, parent: 'video', size: frac[k], ...m });
  // Cuts: one frame unlike its neighbours on both sides.
  for (let k = 1; k < N; k++) if (d[k] > 0.03 && frac[k] > 0.35 && d[k] > 3 * Math.max(d[k - 1], d[k + 1] ?? 0)) { used[k] = 1; push(k, { type: 'cut', what: 'the picture changes', direction: 'none', strength: clamp(0.25 + d[k] * 1.5), pan: 0, hush: null }); }
  // Typing: tiny lone changes, one after another, moving to the right on one line.
  const lone = []; for (let k = 1; k < N - 1; k++) if (!used[k] && d[k] > 0.00008 && frac[k] < 0.012 && d[k] > 2.5 * Math.max(d[k - 1], d[k + 1])) lone.push(k);
  for (let i = 0; i < lone.length;) { let j = i; while (j + 1 < lone.length && lone[j + 1] - lone[j] <= 0.5 * fps && Math.abs(cy[lone[j + 1]] - cy[lone[i]]) < 0.05 && cx[lone[j + 1]] > cx[lone[j]] - 0.01 && cx[lone[j + 1]] < cx[lone[j]] + 0.12) j++; const g = lone.slice(i, j + 1), usual = [...g.slice(1).map((k, q) => k - g[q])].sort((a, b) => a - b)[g.length >> 1], apart = (a, b) => b - a > Math.max(0.2 * fps, 3 * usual); while (g.length > 2 && apart(g.at(-2), g.at(-1))) g.pop(); while (g.length > 2 && apart(g[0], g[1])) g.shift(); // a blinking caret before or after is not a key
    if (g.length >= 5 && cx[g.at(-1)] > cx[g[0]] + 0.03) { for (let k = g[0]; k <= g.at(-1); k++) used[k] = 1; push(g[0], { end: r3(g.at(-1) * dt), type: 'typing', what: `small changes moving right, ${where(g[0])}`, direction: 'right', strength: 0.3, keys: g.map((k) => r3(k * dt)), count: g.length, panEnd: pan(g.at(-1)), hush: null, note: 'looks like typing, check the frames' }); } i = j + 1; }
  // One sudden change in part of the picture, still before and after: something switched or got pressed.
  for (let k = 2; k < N - 1; k++) if (!used[k] && d[k] > 0.002 && frac[k] >= 0.008 && frac[k] <= 0.35 && d[k] > 5 * Math.max(d[k - 1], d[k + 1])) { used[k] = 1; push(k, { type: 'change', what: `part of the picture switches, ${where(k)}`, direction: 'none', strength: clamp(0.25 + d[k] * 8, 0, 0.45), hush: null, note: 'a press or something switching on, check the frames' }); }
  // Bursts of movement over what always moves in the background.
  const base = (k) => { const s = d.slice(Math.max(1, k - sec(1.5)), k + sec(1.5)).sort((a, b) => a - b); return s[Math.floor(s.length * 0.3)] ?? 0; }, floor = d.map((_, k) => (k % 4 ? -1 : base(k))); for (let k = 1; k < N; k++) if (floor[k] < 0) floor[k] = floor[k - 1];
  const step = Math.max(1, Math.round(fps / 30)), live = (k) => !used[k] && d[k] > Math.max(0.0007, 2.2 * floor[k]);
  for (const [a, b] of runs(0, N - 1, live, 2 + step)) {
    if (b - a < 2) continue; let peak = a + 1; for (let k = a + 1; k <= b; k++) if (d[k] > d[peak]) peak = k; const secs = (b - a) * dt, top = d[peak], dx = cx[Math.max(a + 1, b - 1)] - cx[a + 1], dy = cy[Math.max(a + 1, b - 1)] - cy[a + 1];
    // A fade changes the same places all the way, always in the same direction. A move does not.
    let same = 0, total = 0, went = 0; const A = small[a], B = small[b]; for (let i = 0; i < A.length; i++) { let p = 0; for (let k = a + 1; k <= b; k++) p += Math.abs(small[k][i] - small[k - 1][i]); if (p > 8) { total++; went += p; same += Math.abs(B[i] - A[i]); } }
    let shared = 0, any = 0; const m1 = a + ((b - a) >> 2), m3 = b - ((b - a) >> 2); for (let i = 0; i < A.length; i++) { const p = Math.abs(small[m1][i] - A[i]) > 3, q = Math.abs(B[i] - small[m3][i]) > 3; if (p || q) any++; if (p && q) shared++; }
    if (secs > 0.2 && total && same / went > 0.85 && any && shared / any > 0.5) { push(a, { end: r3(b * dt), type: 'fade', what: `light changes, ${where(peak)}`, direction: 'none', strength: 0.05, hush: 'a fade; leave it silent' }); continue; }
    const mean = (x, y) => { let s = 0, c = 0; for (let k = Math.max(a + 1, x); k <= Math.min(N - 1, y); k++) { s += d[k]; c++; } return c ? s / c : 0; }, stops = [];
    for (let k = a + 2; k <= b; k++) { const now = Math.max(mean(k - 3 * step + 1, k), d[k]), next = mean(k + 1, k + 3 * step); if (now > 0.4 * top && d[k] > 0.3 * top && next < 0.4 * now && (d[k + 1] ?? 0) < 0.55 * d[k]) { const s = { k, drop: now - next }; if (stops.length && k - stops.at(-1).k < 0.12 * fps) { if (s.drop >= stops.at(-1).drop) stops[stops.length - 1] = s; } else stops.push(s); } }
    const force = clamp(0.15 + Math.sqrt(top) * 1.6), heading1 = Math.hypot(dx, dy) > 0.06 ? heading(dx, dy) : 'none', slow = top < 0.0025;
    // Something that stops at the edge it was heading for has left the picture. That is no landing.
    for (let i = stops.length - 1; i >= 0; i--) { const x = cx[stops[i].k], y = cy[stops[i].k]; if ((x > 0.9 && dx > 0.06) || (x < 0.1 && dx < -0.06) || (y > 0.9 && dy > 0.06) || (y < 0.1 && dy < -0.06)) stops.splice(i, 1); }
    push(a, { end: r3(b * dt), type: 'move', what: `movement, ${where(peak)}`, direction: heading1, strength: force * 0.8, peak: r3(peak * dt), panEnd: pan(b), hush: slow ? 'very little changes' : stops.length ? 'leads into a stop; that is the sound' : secs > 2.5 ? 'keeps moving; sound its start or end at most' : null });
    for (const s of stops.slice(0, 6)) push(s.k, { type: 'land', what: `movement stops, ${where(s.k)}`, direction: heading1, strength: force, hard: true, hush: slow ? 'very little changes' : null });
  }
  const moments = choose(list.sort((a, b) => a.k - b.k), length, o.perSecond ?? 1);
  const out = resolve(o.out ?? join(tmpdir(), 'foley-scan', basename(path).replace(/[^\w.-]+/g, '_'))); mkdirSync(out, { recursive: true }); const frames = await pictures(path, info, length, moments, out);
  const text = table('video', basename(path), length, moments, ['The times come from how much the picture changes. What is on screen is for you to see.'], ['', `LOOK FIRST: open these pictures before you choose any sound (each cell shows its time in seconds; orange = a moment below):`, ...frames.map((f) => `  ${f}`)]);
  return { kind: 'video', length: r3(length), fps: r2(fps), moments, frames, text };
}

const FONT = { 0: [7, 5, 5, 5, 7], 1: [2, 6, 2, 2, 7], 2: [7, 1, 7, 4, 7], 3: [7, 1, 7, 1, 7], 4: [5, 5, 7, 1, 1], 5: [7, 4, 7, 1, 7], 6: [7, 4, 7, 5, 7], 7: [7, 1, 1, 1, 1], 8: [7, 5, 7, 5, 7], 9: [7, 5, 7, 1, 7], '.': [0, 0, 0, 0, 2] };
/** Contact sheets of 12 frames with the time drawn on each, as PNG files. */
async function pictures(path, info, length, moments, out) {
  const cw = 400, ch = Math.max(2, Math.round((cw * info.height) / info.width)), last = Math.max(0, length - 1.5 / info.fps), times = new Map();
  for (const m of moments.filter((x) => !x.silent)) { times.set(Math.min(last, m.t), true); if (m.type !== 'typing') times.set(Math.max(0, Math.min(last, m.t - 0.12)), times.get(m.t - 0.12) ?? false); }
  const gap = Math.max(0.5, length / 24); for (let t = 0; t <= last; t += gap) if (![...times.keys()].some((x) => Math.abs(x - t) < gap * 0.4)) times.set(t, false);
  let list = [...times].sort((a, b) => a[0] - b[0]); if (list.length > 72) list = list.filter((x, i) => x[1] || i % 2 === 0).slice(0, 72);
  const wanted = new Map(); for (const [t, hot] of list) { const k = Math.round(t * info.fps); wanted.set(k, hot || wanted.get(k) || false); }
  const got = []; let k = 0; const pick = [...wanted.keys()];
  await ffmpegFrames(['-i', path, '-t', String(length + 1), '-an', '-vf', `fps=${info.fps},select='${pick.map((x) => `eq(n\\,${x})`).join('+')}',scale=${cw}:${ch},format=rgb24`, '-fps_mode', 'passthrough'], cw * ch * 3, (f) => got.push({ k: pick[k], hot: wanted.get(pick[k++]), f: Buffer.from(f) }));
  const files = [], cols = ch > cw ? 6 : 3, rows = 12 / cols, pad = 6;
  for (let s = 0; s < got.length; s += 12) {
    const part = got.slice(s, s + 12), used = Math.ceil(part.length / cols), W = cols * (cw + pad) + pad, H = Math.min(rows, used) * (ch + pad) + pad, img = Buffer.alloc(W * H * 3, 24);
    part.forEach((c, i) => {
      const x0 = pad + (i % cols) * (cw + pad), y0 = pad + Math.floor(i / cols) * (ch + pad), z = 4, label = (c.k / info.fps).toFixed(3), ink = c.hot ? [255, 106, 26] : [235, 235, 230];
      for (let y = 0; y < ch; y++) c.f.copy(img, ((y0 + y) * W + x0) * 3, y * cw * 3, (y + 1) * cw * 3);
      const dot = (x, y, col) => { const p = ((y0 + y) * W + x0 + x) * 3; img[p] = col[0]; img[p + 1] = col[1]; img[p + 2] = col[2]; };
      for (let y = 0; y < 5 * z + 8; y++) for (let x = 0; x < label.length * 4 * z + 8; x++) dot(x, y, [0, 0, 0]);
      [...label].forEach((g, q) => FONT[g].forEach((bits, r) => { for (let b = 0; b < 3; b++) if (bits & (4 >> b)) for (let y = 0; y < z; y++) for (let x = 0; x < z; x++) dot(6 + (q * 4 + b) * z + x, 4 + r * z + y, ink); }));
    });
    const file = join(out, `frames-${String(files.length + 1).padStart(2, '0')}-${(part[0].k / info.fps).toFixed(2)}s-to-${(part.at(-1).k / info.fps).toFixed(2)}s.png`); writeFileSync(file, png(W, H, img)); files.push(file);
  }
  return files;
}
function png(w, h, rgb) {
  const table = Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? (i >>> 1) ^ 0xedb88320 : i >>> 1; return i >>> 0; }), crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2; const raw = Buffer.alloc((w * 3 + 1) * h); for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// ---------------------------------------------------------------- game: where in the code things happen

const SKIP_DIR = /^(node_modules|bower_components|dist|build|builds|out|output|target|bin|obj|library|temp|logs|vendor|vendors|third[_-]?party|coverage|__pycache__|venv|env|addons|packages|plugins|tests?|__tests__|specs?|docs?|examples?)$/i, SKIP_FILE = /(\.min\.|\.bundle\.|[.-]bundle\.|\.d\.ts$|\.(test|spec|config|stories)\.|^(webpack|vite|rollup|eslint|jest|gulpfile|tailwind)\b|^foley_kit\.)/i;
// verbs: words that name the event in a function, method or signal. state: words that name it in a state or flag.
const EVENTS = [
  { type: 'jump', sound: 'jump', like: 'jump', strength: 0.4, verbs: ['jump', 'leap', 'flap', 'hop'], direction: 'up' }, { type: 'land', sound: 'land', like: 'land', strength: 0.4, verbs: ['land', 'landed', 'touchdown'], state: ['landed'], direction: 'down' },
  { type: 'dash', sound: 'whoosh', like: 'whoosh', strength: 0.4, verbs: ['dash', 'dodge', 'roll', 'boost', 'sprint'] }, { type: 'step', sound: 'footstep', like: 'footstep', strength: 0.2, verbs: ['footstep', 'footsteps'] },
  { type: 'shoot', sound: 'laser', like: 'laser', strength: 0.5, verbs: ['shoot', 'fire', 'launch', 'throw'], direction: 'away' }, { type: 'swing', sound: 'swish', like: 'swish', strength: 0.4, verbs: ['attack', 'swing', 'slash', 'punch', 'melee'] }, { type: 'reload', sound: 'click', like: 'click', strength: 0.3, verbs: ['reload'] },
  { type: 'hit', sound: 'hit', like: 'hit', strength: 0.6, verbs: ['hit', 'hurt', 'damage', 'damaged', 'collide', 'collision', 'crash', 'crashed', 'bump', 'smash', 'injure'], state: ['hit', 'hurt', 'crashed'] }, { type: 'bounce', sound: 'bounce', like: 'thud', strength: 0.35, verbs: ['bounce', 'rebound'] },
  { type: 'explode', sound: 'explosion', like: 'explosion', strength: 0.9, verbs: ['explode', 'explosion', 'detonate', 'blast'], state: ['exploded'] }, { type: 'break', sound: 'break', like: 'crumble', strength: 0.6, verbs: ['break', 'destroy', 'shatter', 'destroyed'], needs: /brick|block|enem|wall|crate|box|asteroid|rock|glass|tile|ship|monster|barrel|target/i },
  { type: 'pickup', sound: 'pickup', like: 'pickup', strength: 0.4, verbs: ['collect', 'collected', 'pickup', 'pickedup', 'grab', 'eat', 'eaten'], state: ['collected'] }, { type: 'powerup', sound: 'powerUp', like: 'powerUp', strength: 0.6, verbs: ['powerup', 'upgrade', 'heal', 'invincible'] },
  { type: 'match', sound: 'success', like: 'success', strength: 0.4, verbs: ['match', 'matched', 'merge', 'combo', 'clearline', 'clearlines', 'clearrow'], needs: /line|row|tile|combo|gem|cell|piece|cards?|block|merge|matched/i },
  { type: 'die', sound: 'death', like: 'powerDown', strength: 0.8, verbs: ['die', 'died', 'death', 'kill', 'killed', 'respawn'], state: ['dead', 'died', 'dying'], direction: 'down' }, { type: 'lose', sound: 'gameOver', like: 'gameOver', strength: 0.8, verbs: ['gameover', 'lose', 'lost', 'defeat', 'fail', 'failed'], state: ['gameover', 'over', 'lost', 'lose', 'defeat', 'failed'], direction: 'down' },
  { type: 'win', sound: 'win', like: 'success', strength: 0.9, verbs: ['win', 'won', 'victory', 'levelcomplete', 'completelevel', 'finish'], state: ['win', 'won', 'victory', 'levelcomplete', 'complete', 'completed'], direction: 'up' }, { type: 'levelup', sound: 'levelUp', like: 'powerUp', strength: 0.7, verbs: ['levelup', 'nextlevel', 'nextwave', 'rankup'], direction: 'up' },
  { type: 'open', sound: 'door', like: 'doorOpen', strength: 0.4, verbs: ['opendoor', 'opengate', 'openchest', 'unlock', 'unlocked'] }, { type: 'place', sound: 'click', like: 'click', strength: 0.3, verbs: ['place', 'drop', 'placepiece', 'lockpiece', 'harddrop'], needs: /piece|block|tile|tower|card|item|hard|bomb|chip|disc/i }, { type: 'spawn', sound: 'spawn', like: 'pop', strength: 0.25, verbs: ['spawn'], quiet: 'spawning is often off screen; only if the player should notice' },
  { type: 'start', sound: 'start', like: 'notify', strength: 0.5, verbs: ['startgame', 'gamestart', 'newgame', 'begingame', 'restart', 'restartgame', 'resetgame'], state: ['playing', 'play', 'running', 'started'] }, { type: 'pause', sound: 'toggle', like: 'toggle', strength: 0.25, verbs: ['pause', 'resume', 'togglepause', 'pausegame', 'resumegame'], state: ['paused', 'pause'] }, { type: 'countdown', sound: 'tick', like: 'tick', strength: 0.3, verbs: ['countdown'] },
  { type: 'click', sound: 'click', like: 'click', strength: 0.3, verbs: ['click', 'clicked', 'press', 'pressed', 'tap', 'tapped'] },
];
const LEAD = new Set(['on', 'handle', 'do', 'player', 'enemy', 'try', 'trigger', 'perform', 'execute', 'process', 'begin', 'ball', 'bird', 'bullet', 'hero', 'ship', 'boss', 'brick', 'coin', 'item', 'a', 'the', 'take', 'apply', 'got', 'body', 'button', 'hard', 'game', 'double', 'wall', 'and', 'snake', 'food', 'area', 'signal', 'emit', 'card', 'cell', 'tile', 'play', 'dealt', 'character', 'mouse', 'pointer']);
const NEVER = new Set(['get', 'set', 'is', 'has', 'can', 'should', 'will', 'was', 'update', 'draw', 'render', 'create', 'make', 'load', 'init', 'compute', 'calc', 'calculate', 'find', 'check', 'add', 'remove', 'reset', 'count', 'show', 'hide', 'animate', 'test', 'parse', 'format', 'sound', 'sfx', 'audio', 'stop', 'cancel', 'clear', 'prevent', 'schedule', 'log', 'num', 'max', 'min', 'total', 'last', 'next', 'no']);
const NOT_AFTER = new Set(['force', 'height', 'speed', 'power', 'velocity', 'strength', 'time', 'timer', 'cooldown', 'count', 'rate', 'delay', 'duration', 'sound', 'sfx', 'audio', 'box', 'boxes', 'test', 'area', 'zone', 'color', 'text', 'label', 'image', 'sprite', 'anim', 'animation', 'state', 'index', 'id', 'size', 'distance', 'mask', 'layer', 'key', 'listener', 'listeners', 'position', 'pos', 'x', 'y', 'outside', 'config', 'info', 'points', 'radius', 'mode', 'message', 'screen', 'style', 'rect', 'angle', 'frame', 'frames', 'url', 'scape', 'mark', 'chance', 'buffer', 'texture', 'mesh', 'height2']);
const words = (id) => id.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(/[^A-Za-z]+/).filter(Boolean).map((w) => w.toLowerCase());
/** Which event a function or signal name stands for, if any. */
function named(id, context = '') {
  const w = words(id); if (!w.length || w.length > 5 || NEVER.has(w[0]) || NOT_AFTER.has(w.at(-1))) return null; const joined = w.join('');
  for (const e of EVENTS) if (e.verbs.some((v) => v.length > 6 && joined.includes(v)) || (w.length === 2 && e.verbs.includes(joined))) return !e.needs || e.needs.test(`${id} ${context}`) ? e : null;
  let i = 0; while (i < w.length - 1 && LEAD.has(w[i]) && !EVENTS.some((e) => e.verbs.includes(w[i]) && w[i] !== 'play')) i++;
  const e = EVENTS.find((x) => x.verbs.includes(w[i])); return e && (!e.needs || e.needs.test(`${id} ${context}`)) ? e : null;
}
const KEYWORD = /^(if|for|while|switch|catch|return|function|new|else|do|await|typeof|throw|super|match|print|foreach|using|lock|elif|with|and|or|not|in)$/;
function eventsIn(code, raw) { // code: the line without comments and with strings emptied. raw: the same line as written.
  const found = [], add = (e, rank, id, more) => { if (e) found.push({ e, rank, id, ...more }); };
  if (/^\s*(import|export\s+\*|from|using|#include|package|require|extends|class_name|@|\})\s*[^=]*$/.test(code) && !/[({]/.test(code)) return found;
  // Where it is written: the best place to put the sound.
  const def = code.match(/^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(/) ?? code.match(/^\s*(?:(?:static|private|public|protected|async|override|open|internal|final|virtual)\s+)*(?:func|def|fun|fn|sub)\s+(?:\([^)]*\)\s*)?(?:self\.)?([A-Za-z_]\w*)\s*[(<]/) ?? code.match(/^\s*(?:function\s+)(?:\w+[.:])([A-Za-z_]\w*)\s*\(/)
    ?? code.match(/^\s*(?:(?:public|private|protected|internal|static|virtual|override|async|sealed|inline|final|const)\s+)*(?:void|bool|boolean|int|float|IEnumerator|Task|auto)\s+(?:\w+::)?([A-Za-z_]\w*)\s*\([^;]*$/) ?? code.match(/^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?::[^=]+)?=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*(?::\s*\w+\s*)?=>/) ?? code.match(/^\s*(?:const|let|var|this\.|self\.|[\w$]+\.)\s*([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?function\b/)
    ?? code.match(/^\s*(?:(?:static|async|private|public|protected|override)\s+)*([A-Za-z_$][\w$]*)\s*\([^()]*(?:\([^)]*\)[^()]*)*\)\s*(?::\s*[\w<>[\]| ]+)?\s*\{/) ?? code.match(/^\s*([A-Za-z_$][\w$]*)\s*:\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>)/) ?? code.match(/^\s*(?:(?:private|public|protected|static|readonly)\s+)*([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\([^)]*\)\s*=>/);
  if (def && !KEYWORD.test(def[1])) {
    const id = def[1], engine = /^On(Collision|Trigger)Enter(2D)?$|^_on_\w*(body|area)_entered$/.exec(id); add(engine ? EVENTS.find((e) => e.type === 'hit') : /^OnMouseDown$|_pressed$/.test(id) ? EVENTS.find((e) => e.type === 'click') : named(id), 3, id); if (found.length) return found; }
  // Something is told to the rest of the game: emit('coinCollected'), socket.on('hit'), signal.emit()
  for (const m of raw.matchAll(/\b(?:emit|dispatch|trigger|publish|emit_signal|send|fire|SendMessage|Invoke|play|playSound|playSfx)\s*\(\s*(?:new\s+(?:Custom)?Event\(\s*)?["'`]([\w:.\- ]{2,40})["'`]/g)) if (code.includes('(')) add(named(m[1]), 2.5, words(m[1]).join(''));
  for (const m of code.matchAll(/\b([a-z_]\w*)\.emit\s*\(/g)) add(named(m[1]), 2.5, m[1]);
  // Clicks and taps
  const click = raw.match(/(?:addEventListener|\.on|\.once)\(\s*["'`](click|pointerdown|pointerup|mousedown|touchstart|tap)["'`]/) ?? raw.match(/\bon[:]?(click|pointerdown|mousedown|tap)\s*=/i) ?? raw.match(/\.(?:setInteractive|onClick\.AddListener|pressed\.connect)\s*\(/) ?? raw.match(/@click\s*=/);
  if (click && code.trim()) { const id = raw.match(/([A-Za-z_$][\w$]*)\s*(?:\)|\])?\s*\??\.\s*(?:addEventListener|on|once|onclick|onClick|pressed)\b/)?.[1] ?? ''; const target = raw.slice(raw.indexOf(click[0]) + click[0].length).match(/[,{=]\s*(?:\(\)\s*=>\s*)?(?:this\.|self\.)?([A-Za-z_$][\w$]*)\s*[)}(;]/)?.[1]; add((target && named(target)) || EVENTS.find((e) => e.type === 'click'), 2, `click:${id || target || ''}`); return found; }
  // A state or flag that flips
  for (const m of raw.matchAll(/\b(?:\w*[sS]tate|\w*[sS]tatus|phase|mode|scene|screen|result)\s*(?:=|:=)(?!=)\s*(?:["'`]([\w-]+)["'`]|(?:[A-Z]\w*\.)+(\w+))/g)) { if (!/[=]/.test(code) || /\b(let|const|var|int|string)\b/.test(code)) continue; const s = words(m[1] ?? m[2]).join(''); add(EVENTS.find((e) => e.state?.includes(s)), 2, `state:${s}`); }
  for (const m of code.matchAll(/(?:^|[;{(\s.])(?:is|has|game|player)?_?([A-Za-z_]\w*)\s*=\s*(?:true|True)\b/g)) { if (/\b(let|const|var|bool|boolean)\s+[\w.]*\s*=/.test(code)) continue; const s = words(m[1]).filter((x) => !['is', 'has', 'was', 'game', 'player', 'level'].includes(x)).join(''), all = words(m[1]).join(''); add(EVENTS.find((e) => e.state?.includes(all) || e.state?.includes(s)), 2, `flag:${s || all}`); }
  // Numbers that go up or down
  if (/\b(?:\w*[sS]core|coins|points|gems)\b\s*(?:\+=|\+\+)/.test(code)) add({ type: 'score', sound: 'score', like: 'coin', strength: 0.35 }, 1.5, 'score');
  if (/\b(?:lives|health|hp|hearts|life|shield)\b\s*(?:-=|--)/i.test(code)) add(EVENTS.find((e) => e.type === 'hit'), 1.8, 'health');
  if (/\b(?:v|vel|velocity|speed|d)(?:\.|_)?[xy]\s*(?:\*=\s*-|=\s*-\s*(?:\w+\.)*(?:v|vel|velocity|speed|d)(?:\.|_)?[xy]\b)/i.test(code)) add(EVENTS.find((e) => e.type === 'bounce'), 2, 'turn');
  if (/\b(?:v|vel|velocity)(?:\.|_)?y\s*=\s*-?\s*(?:\w+\.)*\w*jump/i.test(code)) add(EVENTS.find((e) => e.type === 'jump'), 2.2, 'jump');
  if (/\.(?:air|airborne|inAir|in_air)\s*=\s*(?:true|True)\b|\b(?:onGround|on_ground|grounded|isGrounded)\s*=\s*(?:false|False)\b/.test(code)) add(EVENTS.find((e) => e.type === 'jump'), 2.2, 'takeoff');
  if (/\.(?:air|airborne|inAir|in_air)\s*=\s*(?:false|False)\b|\b(?:onGround|on_ground|grounded|isGrounded)\s*=\s*(?:true|True)\b/.test(code)) add(EVENTS.find((e) => e.type === 'land'), 2.2, 'touchdown');
  if (/\b(?:v|vel|velocity)(?:\.|_)?y\s*=\s*-\s*(?:[A-Z][A-Z0-9_]{2,}|\w*(?:JUMP|LEAP|Jump|Leap)\w*)\b/.test(code)) add(EVENTS.find((e) => e.type === 'jump'), 2.2, 'jump');
  // Where it is called
  for (const m of code.matchAll(/(?<![\w$])(?:[\w$\])]+\??\.)?([A-Za-z_$][\w$]*)\s*\(/g)) { const id = m[1]; if (KEYWORD.test(id) || /^(match|on|once|connect|click|hit|roll|place|drop|collision)$/.test(id)) continue; add(named(id), 1, id); }
  return found;
}

/** Empties comments and strings but keeps the lines, so words in text do not count. */
function bare(text, ext) {
  const hashy = ['.gd', '.py', '.rb'].includes(ext), lua = ext === '.lua', html = ['.html', '.htm', '.vue', '.svelte'].includes(ext); let s = '', i = 0;
  while (i < text.length) {
    const c = text[i], two = text.slice(i, i + 2); let end = -1;
    if (hashy && (text.startsWith('"""', i) || text.startsWith("'''", i))) { end = text.indexOf(text.slice(i, i + 3), i + 3); end = end < 0 ? text.length : end + 3; }
    else if (html && text.startsWith('<!--', i)) { end = text.indexOf('-->', i); end = end < 0 ? text.length : end + 3; }
    else if (lua && text.startsWith('--[[', i)) { end = text.indexOf(']]', i); end = end < 0 ? text.length : end + 2; }
    else if ((hashy && c === '#') || (lua && two === '--') || (!hashy && !lua && two === '//' && text[i - 1] !== ':')) { end = text.indexOf('\n', i); if (end < 0) end = text.length; }
    else if (!hashy && !lua && two === '/*') { end = text.indexOf('*/', i); end = end < 0 ? text.length : end + 2; }
    else if (c === '"' || c === "'" || (c === '`' && !hashy)) { let j = i + 1; while (j < text.length && text[j] !== c && (c === '`' || text[j] !== '\n')) j += text[j] === '\\' ? 2 : 1; if (text[j] === c) { s += c + text.slice(i + 1, j).replace(/[^\n]/g, ' ') + c; i = j + 1; continue; } }
    if (end >= 0) { s += text.slice(i, end).replace(/[^\n]/g, ' '); i = end; } else { s += c; i++; }
  }
  return s;
}

function scanGame(path, folder) {
  const files = [], notes = []; const walk = (d, depth) => { for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) { if (e.name.startsWith('.') || files.length >= 3000) continue; const f = join(d, e.name); if (e.isDirectory()) { if (depth < 12 && !SKIP_DIR.test(e.name)) walk(f, depth + 1); } else if (e.isFile() && CODE.includes(extname(e.name).toLowerCase()) && !SKIP_FILE.test(e.name)) files.push(f); } };
  if (folder) walk(path, 0); else files.push(path); const root = folder ? path : dirname(path);
  if (!files.length) throw new Error(`No code found in ${path}. Scan reads ${CODE.join(' ')} files, and skips node_modules, build output, tests and minified files`);
  const hits = []; let read = 0;
  for (const f of files) {
    if (statSync(f).size > 800_000) continue; const text = readFileSync(f, 'utf8'), lines = text.split('\n'); if (text.length / lines.length > 220 || (lines.some((l) => l.length > 5000) && lines.length < 60)) continue; read++;
    const ext = extname(f).toLowerCase(), clean = bare(text, ext).split('\n'), html = ['.html', '.htm'].includes(ext); let script = !html;
    for (let i = 0; i < lines.length; i++) {
      if (html) { if (/<script\b/i.test(clean[i])) script = true; if (/<\/script>/i.test(clean[i])) { script = false; } } if (!clean[i].trim() || (!script && !/\son\w+\s*=/.test(lines[i]))) continue;
      for (const h of eventsIn(clean[i], lines[i])) hits.push({ ...h, file: relative(root, f).split(sep).join('/'), line: i + 1, code: lines[i].trim().slice(0, 140) });
    }
  }
  // One entry per event and name: where it is written beats where it is called.
  const best = new Map(); for (const h of hits.sort((a, b) => b.rank - a.rank)) { const key = h.rank >= 3 ? `${h.e.type}|${h.id}|${h.file}` : `${h.e.type}|${h.id}`, defined = h.rank < 3 && [...best.values()].find((x) => x.e.type === h.e.type && (x.id === h.id || h.rank < 2.6 && x.rank >= 3)); const at = defined || best.get(key); if (at) { if (at.file !== h.file || at.line !== h.line) at.also.push(`${h.file}:${h.line}`); } else best.set(key, { ...h, also: [] }); }
  const per = {}, list = [...best.values()].filter((h) => !(h.rank === 1 && best.size > 40)).sort((a, b) => b.rank - a.rank || (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line)).filter((h) => { per[h.e.type] = (per[h.e.type] ?? 0) + 1; return per[h.e.type] <= 6; }).sort((a, b) => (a.file < b.file ? -1 : a.file > b.file ? 1 : a.line - b.line));
  const moments = list.map((h) => ({ t: null, type: h.e.type, what: `${h.file}:${h.line}  ${h.code}`, direction: h.e.direction ?? 'none', strength: h.e.strength, pan: 0, silent: !!h.e.quiet, why: h.e.quiet ?? (h.rank >= 3 ? 'written here, so every use gets the sound' : h.rank >= 2 ? 'the state changes here' : 'called here'), file: h.file, line: h.line, code: h.code, sound: h.e.sound, like: h.e.like, ...(h.also.length ? { also: h.also.slice(0, 6) } : {}) }));
  const names = [...new Set(moments.filter((m) => !m.silent).map((m) => m.sound))], where = Math.min(44, Math.max(8, ...moments.map((m) => `${m.file}:${m.line}`.length)));
  if (!moments.length) notes.push('No likely events found by name. Read the code and look for what the player does and what happens to them.');
  const text = [`${basename(path)}: game code, ${read} files read. ${moments.length} likely places for a sound. Suggested kit: ${names.join(', ') || 'none'}.`, '', `${'sound'.padEnd(10)} ${'event'.padEnd(10)} ${'where'.padEnd(where)} code`, ...moments.map((m) => `${(m.silent ? '(silent)' : m.sound).padEnd(10)} ${m.type.padEnd(10)} ${`${m.file}:${m.line}`.padEnd(where)} ${m.code.slice(0, 80)}${m.also ? `   also ${m.also.slice(0, 3).join(', ')}` : ''}`), '', ...notes.map((n) => `Note: ${n}`), 'Found by name, so open each line before wiring a sound. Things that happen often (steps, shots, coins) need several takes. Not every line needs a sound. `like` on each moment names a library sound to start from.'].join('\n');
  return { kind: 'game', length: 0, fps: 0, moments, text };
}
