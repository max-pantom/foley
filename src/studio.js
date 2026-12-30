// Live-coding Studio server & standalone HTML exporter.
// Localhost-only with strict Host validation, per-session CSRF token,
// atomic file saves, fs.watch + stat polling SSE agent live-watch, and CC0 sample serving.
import { createServer } from 'node:http';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  watch as fsWatch,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { NAME } from './dsp.js';
import { findImports } from './edit.js';
import { FX } from './fx.js';

const ENGINE = realpathSync(dirname(fileURLToPath(import.meta.url)));
const ROOT = dirname(ENGINE);
const EXAMPLES = join(ROOT, 'examples');
const SAMPLES = join(ROOT, 'samples');
const MAX_SOURCE = 5 * 2 ** 20;

const BLOCKED_ENGINE = new Set([
  'takes.js',
  'run.js',
  'render.js',
  'mcp.js',
  'scan.js',
  'review.js',
  'studio.js',
  'studio-worker.js',
  'samples-node.js',
  'kit.js',
  'report.js',
  'docs.js',
  'spectrogram.js',
  'game.js',
  'game-worker.js',
]);

const FALLBACK_SOURCE = `import { jam, sine, perlin } from 'foley';

export default jam({ name: 'night pulse', bpm: 96, key: 'D dorian', swing: 0.56, swingOn: 16, bars: 8, seed: 7 }, (j) => {
  j.play('keys', '<Dm9 G13 Cmaj9 Am7>').hits('x ~ ~ x ~ ~ x ~').lowpass(sine.range(900, 3200).slow(8)).room(0.32);
  j.play('upright', '<[1 ~ 5 ~] [4 ~ 1 b7] [b7 ~ 5 ~] [5 ~ 3 2]>').octave(2);
  j.play('kick', 'x(3,8)').duck(['keys'], 0.42);
  j.play('rim', '~ x ~ x');
  j.play('hat', 'x*8').force(perlin.range(0.35, 0.72)).pan(0.24);
});
`;

const sha = (x) => createHash('sha256').update(x).digest('hex');
const problem = (status, message) => Object.assign(new Error(message), { status });
const inside = (root, target) => {
  const r = relative(root, target);
  return r !== '' && r !== '..' && !r.startsWith(`..${sep}`) && !isAbsolute(r);
};
const safeJson = (x) =>
  JSON.stringify(x)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

function isValidEngineName(name) {
  return /^[\w-]+\.js$/.test(name);
}

function isBlockedEngineName(name) {
  return name.startsWith('child') || BLOCKED_ENGINE.has(name);
}

function resolveEngineFile(name) {
  if (!isValidEngineName(name)) throw problem(404, 'Nothing here');
  if (isBlockedEngineName(name)) throw problem(403, `${name} is not available in the browser`);
  const full = join(ENGINE, name);
  if (!existsSync(full)) throw problem(404, 'Nothing here');
  const real = realpathSync(full);
  if (dirname(real) !== ENGINE) throw problem(403, 'Forbidden');
  return real;
}

function resolveSampleFile(name) {
  if (!/^(index\.json|[\w-]+\.bin)$/.test(name)) throw problem(404, 'Nothing here');
  if (!existsSync(SAMPLES)) throw problem(404, 'Samples folder not found');
  const samplesRoot = realpathSync(SAMPLES);
  const full = join(samplesRoot, name);
  if (!existsSync(full)) throw problem(404, 'Sample not found');
  const real = realpathSync(full);
  if (!inside(samplesRoot, real)) throw problem(403, 'Forbidden');
  return real;
}

function parsePresetMeta(fileName, code) {
  const stem = fileName.replace(/^jam-/, '').replace(/\.js$/, '');
  const nameMatch =
    /\bname\s*:\s*['"`]([^'"`]+)['"`]/.exec(code) ||
    /^\s*\/\/\s*["']([^"'\n]+)["']/m.exec(code);
  const bpmMatch =
    /\bbpm\s*:\s*(\d+(?:\.\d+)?)/.exec(code) ||
    /\b(?:tempo|bpm)\s*\(\s*(\d+(?:\.\d+)?)/.exec(code);
  const keyMatch =
    /\bkey\s*:\s*['"`]([^'"`]+)['"`]/.exec(code) ||
    /\bkey\s*\(\s*['"`]([^'"`]+)['"`]/.exec(code);
  const barsMatch =
    /\bbars\s*:\s*(\d+)/.exec(code) ||
    /\b(?:bars|length)\s*\(\s*(\d+)/.exec(code);
  return {
    id: stem,
    file: fileName,
    name: nameMatch ? nameMatch[1] : stem,
    bpm: bpmMatch ? Number(bpmMatch[1]) : 100,
    key: keyMatch ? keyMatch[1] : 'C major',
    bars: barsMatch ? Number(barsMatch[1]) : 8,
    code,
  };
}

function discoverPresets() {
  if (!existsSync(EXAMPLES)) return [];
  const files = readdirSync(EXAMPLES)
    .filter((f) => /^jam-[\w-]+\.js$/.test(f))
    .sort((a, b) => {
      if (a === 'jam-first.js') return -1;
      if (b === 'jam-first.js') return 1;
      return a.localeCompare(b);
    });
  const out = [];
  for (const f of files) {
    try {
      const code = readFileSync(join(EXAMPLES, f), 'utf8');
      out.push(parsePresetMeta(f, code));
    } catch {
      // Skip unreadable preset files cleanly.
    }
  }
  return out;
}

function resolveTarget(target) {
  const presets = discoverPresets();
  const defaultCode = presets[0]?.code || FALLBACK_SOURCE;

  if (target === null || target === undefined || target === '') {
    return {
      mode: 'scratch',
      file: null,
      name: 'scratch.js',
      source: defaultCode,
      existsOnDisk: false,
      presets,
    };
  }

  const abs = resolve(String(target));
  if (existsSync(abs)) {
    const real = realpathSync(abs);
    const st = statSync(real);
    if (st.isDirectory()) {
      const jamPath = join(real, 'jam.js');
      const soundPath = join(real, 'sound.js');
      const chosen = existsSync(jamPath) ? jamPath : existsSync(soundPath) ? soundPath : null;
      if (chosen) {
        const chosenReal = realpathSync(chosen);
        const source = readFileSync(chosenReal, 'utf8');
        return {
          mode: 'file',
          file: chosenReal,
          name: basename(chosenReal),
          source,
          existsOnDisk: true,
          presets,
        };
      }
      return {
        mode: 'scratch',
        file: join(real, 'jam.js'),
        name: 'jam.js',
        source: defaultCode,
        existsOnDisk: false,
        presets,
      };
    }
    if (!st.isFile()) throw problem(400, `${target} is not a file or directory`);
    const source = readFileSync(real, 'utf8');
    return {
      mode: 'file',
      file: real,
      name: basename(real),
      source,
      existsOnDisk: true,
      presets,
    };
  }

  // Target path does not exist yet: allow binding to a new .js file if its parent directory exists.
  const parent = dirname(abs);
  if (extname(abs) === '.js' && existsSync(parent) && statSync(parent).isDirectory()) {
    const parentReal = realpathSync(parent);
    const bound = join(parentReal, basename(abs));
    return {
      mode: 'scratch',
      file: bound,
      name: basename(bound),
      source: defaultCode,
      existsOnDisk: false,
      presets,
    };
  }

  throw problem(404, `${target} does not exist`);
}

// Shared by the editor and the notebook. Keep one graph across overlapping bars.
function liveInput(ctx, output, { low, air, glue }) {
  if (!glue) return output;
  const key = [low, air, glue].join('/');
  const cache = liveInput.cache ??= new WeakMap();
  if (!cache.has(output)) cache.set(output, new Map());
  const graphs = cache.get(output);
  if (!graphs.has(key)) {
    const bass = ctx.createBiquadFilter(), treble = ctx.createBiquadFilter();
    bass.type = 'lowshelf';
    bass.frequency.value = 120;
    bass.gain.value = low;
    treble.type = 'highshelf';
    treble.frequency.value = 8000;
    treble.gain.value = air;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 10;
    compressor.ratio.value = 1 + glue;
    compressor.attack.value = .025;
    compressor.release.value = .18;
    bass.connect(treble).connect(compressor).connect(output);
    graphs.set(key, bass);
  }
  return graphs.get(key);
}

// Song words and part methods the editors complete and colour. Effects come from fx.js, so a new one is known at once.
const songNames = ['space', 'master', 'human', 'drift', 'rubato', 'ritard', 'arc', 'fade', 'patch', 'define', 'bus', 'mainfx', 'points', 'lfo', 'signal', ...Object.keys(FX)];
const partNames = ['space', 'behind', 'roll', 'pedal', 'legato', 'swell', 'set', 'use', 'fx', 'send', 'to', 'quantize', 'smooth'];
// Calls whose text is a name, not a pattern.
const nameCalls = ['patch', 'define', 'bus', 'send', 'to', 'set', 'use'];

function completeName(editor, songs, methods) {
  const end = editor.selectionStart;
  if (end !== editor.selectionEnd) return false;
  const match = /(\.?)([a-zA-Z]+)$/.exec(editor.value.slice(0, end));
  if (!match) return false;
  const candidates = (match[1] ? methods : songs).filter(name => name.startsWith(match[2]));
  if (candidates.length !== 1) return false;
  const [name] = candidates;
  const suffix = name === 'fade' ? ': ' : '()';
  editor.setRangeText(name + suffix, end - match[2].length, end, 'end');
  if (suffix === '()') editor.selectionStart = editor.selectionEnd = editor.selectionEnd - 1;
  editor.dispatchEvent(new Event('input'));
  return true;
}

// Extend both the hosted and standalone editor at the same template hooks.
const template = () => readFileSync(join(ENGINE, 'studio.html'), 'utf8')
  .replace('const DSL_KEYWORDS = new Set([', () => `${liveInput}
    ${completeName}
    const DSL_KEYWORDS = new Set([...${JSON.stringify([...songNames, ...partNames])},`)
  .replace('const NON_PATTERN_CALLS = new Set([', `const NON_PATTERN_CALLS = new Set([...${JSON.stringify(['space', 'master', ...nameCalls])},`)
  // A1^ accents and A1_ slides are still notes; a patch is a synth.
  .replace('/^[A-Ga-g][#b]?-?\\d$/.test(word)', () => '/^[A-Ga-g][#b]?-?\\d[\\^_]*$/.test(word)')
  .replace('/^[#b]?[1-9][#b]?$/.test(word)', () => '/^[#b]?[1-9][#b]?[\\^_]*$/.test(word)')
  .replace("p.from === 'synth' ? 'SYN'", "p.from === 'synth' ? 'SYN' : p.from === 'patch' ? 'PAT'")
  .replace("if (e.key === 'Tab') {", `if (e.key === 'Tab') {
      if (completeName(elEditor, ${JSON.stringify(songNames)}, ${JSON.stringify(partNames)})) {
        e.preventDefault();
        return;
      }`)
  .replace('>OUT</span>', '>PREVIEW</span>')
  .replace('title="Master Gain"', 'title="Master Gain · Live preview is approximate. Export for the final sound."')
  .replace('id="editor-wrap"', 'id="editor-wrap" title="Tab completes performance controls. Export for the final sound."')
  .replace("type: 'render',", "type: 'render', nominal: true, pickup: bar === (state.swapBar ?? state.startBar),")
  .replace('src.connect(masterGainNode);', 'src.connect(liveInput(audioCtx, masterGainNode, msg.mastering));')
  .replace('if (when >= now - 0.005)', 'if (msg.pickup || when >= now - 0.005)')
  // Leave enough lead to cancel a downbeat pushed forward by behind() and drift.
  .replace('const prevMeta = state.meta;', 'const prevMeta = state.meta; const boundary = state.playing ? Math.ceil(barOfTime(audioCtx.currentTime - state.anchorTime + 0.15)) : 0;')
  .replace('Math.ceil(state.currentBar + 0.06)', 'boundary');


function renderHtml(bootstrap, nonce, { csp = '' } = {}) {
  const put = {
    '{{NONCE}}': nonce,
    '<!--CSP-->': csp ? `<meta http-equiv="Content-Security-Policy" content="${csp}">` : '',
    '{"bootstrap":true}</script>': `${safeJson({ app: NAME, ...bootstrap })}</script>`,
  };
  return template().replace(
    /\{\{NONCE\}\}|<!--CSP-->|\{"bootstrap":true\}<\/script>/g,
    (k) => put[k],
  );
}

function atomicWriteFile(filePath, content) {
  const dir = dirname(filePath);
  const name = basename(filePath);
  const draft = join(dir, `.${name}.${randomBytes(6).toString('hex')}.tmp`);
  const mode = existsSync(filePath) ? statSync(filePath).mode & 0o777 : 0o644;
  try {
    const fd = openSync(draft, 'wx', mode);
    try {
      writeFileSync(fd, content, 'utf8');
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    renameSync(draft, filePath);
  } catch (err) {
    rmSync(draft, { force: true });
    throw err;
  }
}

/**
 * Starts the Foley Live-Coding Studio HTTP server bound to 127.0.0.1 only.
 * Returns { url, port, file, close }.
 */
export async function startStudio(target = null, { port = 0, open = false } = {}) {
  const init = resolveTarget(target);
  const token = randomBytes(32).toString('base64url');
  const boundFile = init.file;
  const state = {
    mode: init.mode,
    file: boundFile,
    name: init.name,
    source: init.source,
    hash: sha(init.source),
    existsOnDisk: init.existsOnDisk,
  };

  const listeners = new Set();
  let here = [];
  let saving = false;

  const HEADERS = {
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-resource-policy': 'same-origin',
    'cross-origin-opener-policy': 'same-origin',
  };

  const reply = (res, status, type, body, more = {}) => {
    const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    res.writeHead(status, {
      ...HEADERS,
      'content-type': type,
      'content-length': buf.length,
      ...more,
    });
    res.end(res.req.method === 'HEAD' ? undefined : buf);
  };

  const json = (res, status, data, more = {}) =>
    reply(res, status, 'application/json; charset=utf-8', JSON.stringify(data), more);

  const workerScript = (res, text) => {
    const o = `http://${res.req.headers.host}`;
    reply(res, 200, 'text/javascript; charset=utf-8', text, {
      'content-security-policy': `default-src 'none'; script-src ${o}/engine/ ${o}/studio-worker.js blob: 'unsafe-eval'; connect-src ${o}`,
    });
  };

  const bodyOf = (req) =>
    new Promise((ok, no) => {
      const chunks = [];
      let size = 0;
      req
        .on('data', (c) => {
          size += c.length;
          if (size > MAX_SOURCE) {
            no(problem(413, 'That file is too large to save'));
            req.resume();
          } else {
            chunks.push(c);
          }
        })
        .on('end', () => ok(Buffer.concat(chunks).toString('utf8')))
        .on('error', no);
    });

  function broadcast(payload) {
    const line = `data: ${JSON.stringify(payload)}\n\n`;
    for (const res of listeners) {
      try {
        res.write(line);
      } catch {
        listeners.delete(res);
      }
    }
  }

  function checkDiskChange() {
    if (!boundFile || saving) return;
    if (!existsSync(boundFile)) return;
    try {
      const nextSource = readFileSync(boundFile, 'utf8');
      const nextHash = sha(nextSource);
      if (nextHash !== state.hash) {
        state.source = nextSource;
        state.hash = nextHash;
        state.mode = 'file';
        state.existsOnDisk = true;
        broadcast({
          type: 'change',
          source: state.source,
          hash: state.hash,
          name: state.name,
        });
      }
    } catch {
      // Mid-write by external editor or agent; polling will pick it up cleanly.
    }
  }

  function saveToDisk(rawBody) {
    if (!boundFile) throw problem(400, 'Studio is in scratch mode with no bound file to save');
    let data;
    try {
      data = JSON.parse(rawBody);
    } catch {
      throw problem(400, 'The save request is not JSON');
    }
    if (typeof data?.source !== 'string') {
      throw problem(400, 'A save request needs { source }');
    }
    if (typeof data.base === 'string' && existsSync(boundFile) && !data.force) {
      const diskHash = sha(readFileSync(boundFile, 'utf8'));
      if (diskHash !== data.base) {
        throw problem(409, `${state.name} changed on disk since this page loaded it`);
      }
    }

    saving = true;
    try {
      atomicWriteFile(boundFile, data.source);
      state.source = data.source;
      state.hash = sha(data.source);
      state.mode = 'file';
      state.existsOnDisk = true;
    } catch (err) {
      throw err.status ? err : problem(500, `Could not write ${state.name}: ${err.message}`);
    } finally {
      saving = false;
    }

    return {
      ok: true,
      hash: state.hash,
      file: boundFile,
      name: state.name,
      mode: state.mode,
    };
  }

  async function answer(req, res) {
    if (!here.includes(req.headers.host)) {
      throw problem(403, 'This studio only answers on this computer');
    }
    const url = new URL(req.url, `http://${req.headers.host}`);
    const at = url.pathname;

    if (req.method === 'POST' && at === '/api/save') {
      const origin = req.headers.origin;
      if (origin !== `http://${req.headers.host}`) {
        throw problem(403, 'Saving only works from the studio page itself');
      }
      const given = Buffer.from(String(req.headers['x-token'] || ''));
      const wanted = Buffer.from(token);
      if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
        throw problem(403, 'Invalid or missing session token');
      }
      if (!/^application\/json\b/.test(req.headers['content-type'] || '')) {
        throw problem(415, 'Send JSON');
      }
      return json(res, 200, saveToDisk(await bodyOf(req)));
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw problem(405, 'Use GET, or POST /api/save');
    }

    if (at === '/') {
      checkDiskChange();
      const nonce = randomBytes(16).toString('base64');
      const o = `http://${req.headers.host}`;
      const presets = discoverPresets();
      const html = renderHtml(
        {
          mode: state.mode,
          file: state.file,
          name: state.name,
          source: state.source,
          hash: state.hash,
          presets,
          token,
        },
        nonce,
      );
      return reply(res, 200, 'text/html; charset=utf-8', html, {
        'x-frame-options': 'DENY',
        'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; connect-src ${o}; worker-src ${o}/studio-worker.js ${o}/engine/ blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      });
    }

    if (at === '/studio-worker.js') {
      return workerScript(res, readFileSync(join(ENGINE, 'studio-worker.js'), 'utf8'));
    }

    if (at.startsWith('/engine/')) {
      const full = resolveEngineFile(at.slice(8));
      return workerScript(res, readFileSync(full, 'utf8'));
    }

    if (at.startsWith('/samples/')) {
      const name = at.slice(9);
      const full = resolveSampleFile(name);
      const st = statSync(full);
      const etag = `"${st.size.toString(16)}-${Math.floor(st.mtimeMs).toString(16)}"`;
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ...HEADERS, etag, 'cache-control': 'private, max-age=3600' });
        return res.end();
      }
      const type = name.endsWith('.json')
        ? 'application/json; charset=utf-8'
        : 'application/octet-stream';
      return reply(res, 200, type, readFileSync(full), {
        'cache-control': 'private, max-age=3600',
        etag,
      });
    }

    if (at === '/docs' || at === '/docs/') {
      const nonce = randomBytes(16).toString('base64');
      const o = `http://${req.headers.host}`;
      const doc = loadDocsMdx();
      const html = renderDocsHtml(doc, nonce);
      return reply(res, 200, 'text/html; charset=utf-8', html, {
        'x-frame-options': 'DENY',
        'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; img-src data:; connect-src ${o}; worker-src ${o}/studio-worker.js ${o}/engine/ blob:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
      });
    }

    if (at === '/api/docs-mdx') {
      const doc = loadDocsMdx();
      return json(res, 200, {
        exists: doc.exists,
        title: doc.title,
        toc: doc.toc,
        blocks: doc.blocks,
        markdown: doc.markdown,
      });
    }

    if (at === '/api/presets') {
      return json(res, 200, { presets: discoverPresets() });
    }

    if (at === '/api/file') {
      checkDiskChange();
      return json(res, 200, {
        mode: state.mode,
        file: state.file,
        name: state.name,
        source: state.source,
        hash: state.hash,
      });
    }

    if (at === '/api/events') {
      res.writeHead(200, {
        ...HEADERS,
        'content-type': 'text/event-stream; charset=utf-8',
        connection: 'keep-alive',
      });
      res.write(
        `data: ${JSON.stringify({
          type: 'ready',
          mode: state.mode,
          file: state.file,
          name: state.name,
          hash: state.hash,
        })}\n\n`,
      );
      listeners.add(res);
      req.on('close', () => listeners.delete(res));
      return;
    }

    throw problem(404, 'Nothing here');
  }

  const server = createServer((req, res) =>
    answer(req, res).catch((e) => {
      if (res.headersSent) res.destroy();
      else json(res, e.status || 500, { error: e.message });
    }),
  );

  await new Promise((ok, no) =>
    server
      .once('error', (e) =>
        no(
          e.code === 'EADDRINUSE'
            ? new Error(`Port ${port} is in use. Pick another one, or leave it out`)
            : e,
        ),
      )
      .listen(port, '127.0.0.1', ok),
  );

  port = server.address().port;
  here = [`127.0.0.1:${port}`, `localhost:${port}`];

  // Live file watching: fs.watch on parent dir (catches atomic renames) + stat polling fallback.
  let watcher = null;
  let debounceTimer = null;
  let lastStatSig = '';

  const triggerCheck = () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      checkDiskChange();
    }, 50);
    debounceTimer.unref?.();
  };

  if (boundFile && existsSync(dirname(boundFile))) {
    const wantedName = basename(boundFile);
    try {
      watcher = fsWatch(dirname(boundFile), { persistent: false }, (_eventType, fileName) => {
        if (!fileName || fileName === wantedName) triggerCheck();
      });
      watcher.on('error', () => {});
    } catch {
      // Fallback to stat polling only.
    }
  }

  const pollTimer = setInterval(() => {
    if (!boundFile || !listeners.size || saving) return;
    try {
      if (!existsSync(boundFile)) return;
      const st = statSync(boundFile);
      const sig = `${st.mtimeMs}:${st.size}:${st.ino}`;
      if (sig !== lastStatSig) {
        lastStatSig = sig;
        checkDiskChange();
      }
    } catch {
      lastStatSig = '';
    }
  }, 300);
  pollTimer.unref();

  const pingTimer = setInterval(() => {
    for (const res of listeners) {
      try {
        res.write(': ping\n\n');
      } catch {
        listeners.delete(res);
      }
    }
  }, 25000);
  pingTimer.unref();

  const url = `http://127.0.0.1:${port}/`;
  if (open) {
    const [cmd, args] =
      {
        darwin: ['open', [url]],
        win32: ['cmd', ['/c', 'start', '""', url]],
      }[process.platform] || ['xdg-open', [url]];
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  }

  return {
    url,
    port,
    file: boundFile,
    close: async () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(pollTimer);
      clearInterval(pingTimer);
      try {
        watcher?.close();
      } catch {
        // Ignore close errors.
      }
      for (const l of listeners) {
        try {
          l.end();
        } catch {
          // Ignore.
        }
      }
      listeners.clear();
      await new Promise((ok) => {
        server.close(() => ok());
        server.closeAllConnections?.();
      });
    },
  };
}

// ---------- Standalone self-contained HTML export ----------
function lateImport(code, { to, dynamic }, from) {
  const m = !dynamic && /^import\s*\{([^}]*)\}\s*from/.exec(code);
  if (!m) {
    throw new Error(`${from} and ${to} have a circular import that could not be packed`);
  }
  const names = m[1]
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
    .map((x) => x.split(/\s+as\s+/));
  const lines = '\n'.repeat(code.split('\n').length - 1);
  return `let ${names.map((n) => n.at(-1)).join(', ')}; (globalThis.__late ??= []).push((get) => get(${JSON.stringify(to)}).then((m) => { ${names.map(([a, b = a]) => `${b} = m.${a};`).join(' ')} }));${lines}`;
}

function packBrowserEngine() {
  const out = [];
  const done = new Set();
  const open = new Set();
  const read = (id) => {
    const file = resolveEngineFile(id.slice(8));
    const text = readFileSync(file, 'utf8');
    const imports = findImports(text)
      .filter((i) => i.specifier.startsWith('./'))
      .map((i) => ({ ...i, to: `/engine/${i.specifier.slice(2)}` }));
    return { text, imports };
  };
  const visit = (id) => {
    if (done.has(id)) return;
    open.add(id);
    const { text, imports } = read(id);
    const late = [];
    for (const i of imports) {
      if (open.has(i.to)) late.push(i);
      else visit(i.to);
    }
    const cuts = [
      ...imports.filter((i) => !late.includes(i)).map((i) => ({ start: i.start, end: i.end, id: i.to })),
      ...late.map((i) => ({ start: i.statement[0], end: i.statement[1], text: lateImport(text.slice(...i.statement), i, id) })),
    ].sort((a, b) => a.start - b.start);
    let made = '';
    let at = 0;
    const refs = [];
    for (const c of cuts) {
      made += text.slice(at, c.start);
      if (c.id) {
        refs.push([made.length, made.length + 2, c.id]);
        made += '""';
      } else {
        made += c.text;
      }
      at = c.end;
    }
    out.push({ id, text: made + text.slice(at), refs });
    open.delete(id);
    done.add(id);
  };
  visit('/engine/index.js');
  if (existsSync(join(ENGINE, 'lang.js'))) visit('/engine/lang.js');
  return out;
}

/**
 * Writes a standalone self-contained HTML Studio snapshot for a jam file or project folder.
 * Returns { path, bytes }.
 */
export async function exportStudio(path, outHtml) {
  if (!path) throw new Error('exportStudio(path, outHtml): specify a jam .js file or folder');
  if (!outHtml) throw new Error('exportStudio(path, outHtml): specify an output .html path');
  const abs = resolve(String(path));
  if (!existsSync(abs)) throw new Error(`${path} does not exist`);
  let file = realpathSync(abs);
  if (statSync(file).isDirectory()) {
    const jamPath = join(file, 'jam.js');
    const soundPath = join(file, 'sound.js');
    if (existsSync(jamPath)) file = realpathSync(jamPath);
    else if (existsSync(soundPath)) file = realpathSync(soundPath);
    else throw new Error(`No jam.js or sound.js found inside ${path}`);
  }
  const to = resolve(String(outHtml));
  if (existsSync(to) && realpathSync(to) === file) {
    throw new Error(`That would overwrite ${basename(file)}. Give the exported HTML its own filename`);
  }

  const source = readFileSync(file, 'utf8');
  const modules = packBrowserEngine();
  const workerSource = readFileSync(join(ENGINE, 'studio-worker.js'), 'utf8');
  const nonce = randomBytes(16).toString('base64');
  const csp = `default-src 'none'; script-src 'nonce-${nonce}' blob: 'unsafe-eval'; style-src 'nonce-${nonce}'; img-src data:; connect-src 'none'; worker-src blob:; base-uri 'none'; form-action 'none'`;
  const html = renderHtml(
    {
      mode: 'export',
      file: null,
      name: basename(file),
      source,
      hash: sha(source),
      presets: [{ id: 'snapshot', file: basename(file), ...parsePresetMeta(basename(file), source) }],
      token: '',
      modules,
      workerSource,
    },
    nonce,
    { csp },
  );

  atomicWriteFile(to, html);
  return { path: to, bytes: Buffer.byteLength(html) };
}

// ---------- Interactive Playable MDX Language Guide (/docs) ----------
const DOCS_MDX_PATH = join(ROOT, 'docs', 'LANGUAGE.mdx');

const FALLBACK_DOCS_MDX = `# Foley Live-Coding Language

Welcome to the interactive Foley guide. Every code block below is live — edit the pattern, press **Play** (or \`Cmd/Ctrl + Enter\`), and hear it immediately.

## First groove

Use labeled tracks and mini-notation strings to sketch chords, bass, and drums with zero boilerplate.

<Playable title="Warm chords & pulse" viz="punchcard">
\`\`\`js
import { jam, sine } from 'foley';

export default jam({ name: 'warm pulse', bpm: 96, key: 'D dorian', bars: 4, seed: 5 }, (j) => {
  j.play('keys', '<Dm9 G13 Cmaj9 Am7>').hits('x ~ ~ x ~ ~ x ~').lowpass(sine.range(900, 2600).slow(4)).room(0.32).color('#34d399');
  j.play('upright', '<1 4 b7 5>').octave(2).color('#38bdf8');
  j.play('kick', 'x(3,8)').color('#ff5a1f');
  j.play('hat', 'x*8').color('#fbbf24');
});
\`\`\`
</Playable>

## Polar rhythm

Euclidean rhythms map cleanly around a cycle dial.

<Playable title="Euclidean cycle" viz="spiral">
\`\`\`js
import { jam } from 'foley';

export default jam({ name: 'euclid cycle', bpm: 112, key: 'A minor', bars: 4, seed: 2 }, (j) => {
  j.play('kick', 'x(3,8)').color('#ff5a1f');
  j.play('rim', 'x(5,16)').color('#fbbf24');
  j.play('hat', '[x x ~ x]*2').color('#38bdf8');
  j.play('bass', '<1 ~ 5 b7>').octave(2).color('#34d399');
});
\`\`\`
</Playable>
`;

function escDocHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function slugifyHeading(text, seen) {
  const base = String(text)
    .toLowerCase()
    .replace(/`[^`]*`/g, (m) => m.slice(1, -1))
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'section';
  const count = seen.get(base) || 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count + 1}`;
}

function parseTagAttrs(rawAttrs) {
  const attrs = {};
  const re = /([A-Za-z][\w-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([^}]*)\})/g;
  let m;
  while ((m = re.exec(rawAttrs || ''))) {
    attrs[m[1].toLowerCase()] = (m[2] ?? m[3] ?? m[4] ?? '').trim();
  }
  return attrs;
}

function normalizeVizMode(viz) {
  const v = String(viz || '').trim().toLowerCase();
  if (v === 'punch' || v === 'punchcard') return 'punch';
  if (v === 'roll' || v === 'pianoroll' || v === 'piano') return 'roll';
  if (v === 'spiral' || v === 'cycle' || v === 'polar') return 'cycle';
  if (v === 'scope' || v === 'spectrum' || v === 'meters') return 'scope';
  return 'punch';
}

function renderInlineMarkdown(text) {
  // Split out inline code spans first so markdown syntax inside backticks is preserved literally
  const parts = String(text).split(/(`[^`\n]+`)/g);
  return parts
    .map((seg, idx) => {
      if (idx % 2 === 1) {
        return `<code class="mono">${escDocHtml(seg.slice(1, -1))}</code>`;
      }
      let out = escDocHtml(seg);
      // Links [label](href)
      out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
        const clean = href.replace(/&amp;/g, '&');
        if (!/^(?:https?:\/\/|\/|#)/i.test(clean)) return label;
        const ext = /^https?:\/\//i.test(clean) ? ' target="_blank" rel="noopener noreferrer"' : '';
        return `<a href="${escDocHtml(clean)}"${ext}>${label}</a>`;
      });
      // Bold **...** and italic *...*
      out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      out = out.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
      return out;
    })
    .join('');
}

function parseMdx(rawSource) {
  let src = String(rawSource || '').replace(/\r\n?/g, '\n');
  // Strip optional YAML frontmatter
  src = src.replace(/^---\n[\s\S]*?\n---\n?/, '');

  const blocks = [];
  const placeholders = new Map();
  let blockIdx = 0;

  const registerPlayable = (title, viz, code) => {
    const id = `p${blockIdx++}`;
    const trimmed = String(code || '').replace(/^\n+|\n+$/g, '');
    blocks.push({
      id,
      title: title || `Example ${blockIdx}`,
      viz: normalizeVizMode(viz),
      rawViz: String(viz || 'punchcard').toLowerCase(),
      code: trimmed,
    });
    const token = `\n\n@@FOLEY_PLAYABLE_${id}@@\n\n`;
    placeholders.set(`@@FOLEY_PLAYABLE_${id}@@`, `<div class="playable-mount" data-block-id="${id}"></div>`);
    return token;
  };

  // 1. Extract <Playable ...>...</Playable> blocks anchored at line start (never matching inline `<Playable>` prose)
  src = src.replace(
    /^[ \t]*<Playable\b((?:"[^"]*"|'[^']*'|[^>"'])*)>[ \t]*\n([\s\S]*?)^[ \t]*<\/Playable>[ \t]*$/gmi,
    (_m, rawAttrs, inner) => {
      const attrs = parseTagAttrs(rawAttrs);
      const fence = /```(?:js|javascript|mjs)?[^\n]*\n([\s\S]*?)```/.exec(inner);
      const code = fence ? fence[1] : inner;
      return registerPlayable(attrs.title, attrs.viz, code);
    },
  );

  // 2. Extract standalone ```js playable ... ``` fenced blocks
  src = src.replace(/```(?:js|javascript|mjs)\s+playable([^\n]*)\n([\s\S]*?)```/gi, (_m, meta, code) => {
    const attrs = parseTagAttrs(meta);
    return registerPlayable(attrs.title, attrs.viz, code);
  });

  // 3. Parse remaining Markdown lines into semantic HTML + TOC
  const lines = src.split('\n');
  const out = [];
  const toc = [];
  const seenSlugs = new Map();
  let title = 'Foley Language Guide';

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // Skip top-level MDX import/export lines
    if (/^(?:import|export)\s+/.test(trimmed) && !trimmed.startsWith('export default')) {
      i++;
      continue;
    }

    // Playable mount placeholder
    if (placeholders.has(trimmed)) {
      out.push(placeholders.get(trimmed));
      i++;
      continue;
    }

    // Non-playable fenced code block
    const fenceStart = /^```([A-Za-z0-9_-]*)/.exec(trimmed);
    if (fenceStart) {
      const lang = fenceStart[1] || '';
      const codeLines = [];
      i++;
      while (i < lines.length && !/^```/.test(lines[i].trim())) {
        codeLines.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++;
      out.push(
        `<pre class="code-static mono" data-lang="${escDocHtml(lang)}"><code>${escDocHtml(codeLines.join('\n'))}</code></pre>`,
      );
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)$/.test(trimmed)) {
      out.push('<hr>');
      i++;
      continue;
    }

    // Headings (# .. ####)
    const hMatch = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1].length;
      const rawText = hMatch[2].replace(/\s+#+$/, '').trim();
      const slug = slugifyHeading(rawText, seenSlugs);
      if (level === 1 && title === 'Foley Language Guide') {
        title = rawText.replace(/`([^`]+)`/g, '$1');
      }
      if (level === 2 || level === 3) {
        toc.push({ level, text: rawText.replace(/`([^`]+)`/g, '$1'), slug });
      }
      out.push(`<h${level} id="${slug}">${renderInlineMarkdown(rawText)}</h${level}>`);
      i++;
      continue;
    }

    // Blockquotes / GitHub-style callouts
    if (trimmed.startsWith('>')) {
      const quoteLines = [];
      while (i < lines.length && lines[i].trim().startsWith('>')) {
        quoteLines.push(lines[i].trim().replace(/^>\s?/, ''));
        i++;
      }
      const first = quoteLines[0] || '';
      const callout = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(first);
      if (callout) {
        const kind = callout[1].toLowerCase();
        const rest = [callout[2], ...quoteLines.slice(1)].filter(Boolean).join(' ');
        out.push(
          `<div class="callout callout-${kind}"><span class="callout-tag mono">${callout[1].toUpperCase()}</span><p>${renderInlineMarkdown(rest)}</p></div>`,
        );
      } else {
        out.push(`<blockquote><p>${renderInlineMarkdown(quoteLines.join(' '))}</p></blockquote>`);
      }
      continue;
    }

    // Tables (| a | b | followed by | --- | --- |)
    if (
      trimmed.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])
    ) {
      const parseCells = (row) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = parseCells(lines[i]);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
        rows.push(parseCells(lines[i]));
        i++;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${renderInlineMarkdown(h)}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${rows
        .map((r) => `<tr>${r.map((c) => `<td>${renderInlineMarkdown(c)}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      out.push(`<div class="table-wrap"><table>${thead}${tbody}</table></div>`);
      continue;
    }

    // Unordered list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^[-*+]\s+/, ''));
        i++;
      }
      out.push(`<ul>${items.map((it) => `<li>${renderInlineMarkdown(it)}</li>`).join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i++;
      }
      out.push(`<ol>${items.map((it) => `<li>${renderInlineMarkdown(it)}</li>`).join('')}</ol>`);
      continue;
    }

    // Paragraph
    const para = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !placeholders.has(lines[i].trim()) &&
      !/^(?:#{1,4}\s+|```|>|[-*+]\s+|\d+\.\s+|---+$|\*\*\*+$)/.test(lines[i].trim())
    ) {
      para.push(lines[i].trim());
      i++;
    }
    if (para.length) {
      out.push(`<p>${renderInlineMarkdown(para.join(' '))}</p>`);
    }
  }

  return {
    title,
    html: out.join('\n'),
    toc,
    blocks,
  };
}

function loadDocsMdx() {
  const exists = existsSync(DOCS_MDX_PATH);
  const markdown = exists ? readFileSync(DOCS_MDX_PATH, 'utf8') : FALLBACK_DOCS_MDX;
  const parsed = parseMdx(markdown);
  return {
    exists,
    markdown,
    ...parsed,
  };
}

function renderDocsHtml(doc, nonce) {
  const tocHtml = doc.toc
    .map(
      (item) =>
        `<a class="toc-link toc-l${item.level}" href="#${escDocHtml(item.slug)}">${escDocHtml(item.text)}</a>`,
    )
    .join('\n');

  const bootstrapJson = safeJson({
    title: doc.title,
    blocks: doc.blocks,
  });

  return `<!doctype html>
<html lang="en" data-theme="carbon">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<link rel="icon" href="data:,">
<title>FOLEY // ${escDocHtml(doc.title.toUpperCase())}</title>
<style nonce="${nonce}">
:root,
[data-theme="carbon"] {
  --bg: #0d0d0c;
  --chassis: #151513;
  --panel: #1b1a18;
  --panel-hi: #23221f;
  --screen: #090908;
  --line: #282724;
  --line-hi: #3c3a35;
  --text: #e6e2d8;
  --dim: #9d978c;
  --muted: #666157;
  --accent: #ff5a1f;
  --accent-hi: #ff7440;
  --accent-ink: #0d0d0c;
  --mint: #34d399;
  --amber: #fbbf24;
  --danger: #f87171;
  --shadow-inset: inset 0 1px 0 rgba(255, 255, 255, 0.04), inset 0 -1px 0 rgba(0, 0, 0, 0.45);
  --bezel: inset 0 1px 4px rgba(0, 0, 0, 0.72), 0 1px 0 rgba(255, 255, 255, 0.03);
  --tok-comment: #666157;
  --tok-string: #34d399;
  --tok-quote: #567367;
  --tok-keyword: #ff7847;
  --tok-dsl: #ff9c66;
  --tok-viz: #c084fc;
  --tok-label: #38bdf8;
  --tok-number: #fbbf24;
  --tok-method: #7dd3fc;
  --tok-punct: #8a857a;
  --mn-grp: #fbbf24;
  --mn-cyc: #c084fc;
  --mn-op: #ff7847;
  --mn-euc: #38bdf8;
  --mn-num: #fcd34d;
  --mn-rest: #646057;
  --mn-hold: #8f8a7f;
  --mn-chord: #34d399;
  --mn-note: #67e8f9;
  --mn-deg: #6ee7b7;
  --mn-hit: #fda4af;
  --mn-smp: #5eead4;
  --pc0: #ff6b6b; --pc1: #ffa94d; --pc2: #ffd43b; --pc3: #69db7c; --pc4: #38d9a9;
  --pc5: #4dabf7; --pc6: #748ffc; --pc7: #da77f2; --pc8: #f783ac; --pc9: #a9e34b;
}

[data-theme="paper"] {
  --bg: #f2efe8;
  --chassis: #e6e2d8;
  --panel: #ece8df;
  --panel-hi: #dfd9cc;
  --screen: #faf8f3;
  --line: #c9c4b8;
  --line-hi: #b1ab9d;
  --text: #181715;
  --dim: #5c5850;
  --muted: #8a8579;
  --accent: #eb4d12;
  --accent-hi: #d6420b;
  --accent-ink: #faf8f3;
  --mint: #059669;
  --amber: #d97706;
  --danger: #dc2626;
  --shadow-inset: inset 0 1px 0 rgba(255, 255, 255, 0.65), inset 0 -1px 0 rgba(0, 0, 0, 0.07);
  --bezel: inset 0 1px 3px rgba(24, 23, 21, 0.14), 0 1px 0 rgba(255, 255, 255, 0.75);
  --tok-comment: #8b867b;
  --tok-string: #047857;
  --tok-quote: #6f9486;
  --tok-keyword: #c2410c;
  --tok-dsl: #b45309;
  --tok-viz: #7e22ce;
  --tok-label: #0369a1;
  --tok-number: #b45309;
  --tok-method: #0369a1;
  --tok-punct: #6b665c;
  --mn-grp: #b45309;
  --mn-cyc: #7e22ce;
  --mn-op: #c2410c;
  --mn-euc: #0284c7;
  --mn-num: #a16207;
  --mn-rest: #9b9589;
  --mn-hold: #716c62;
  --mn-chord: #047857;
  --mn-note: #0e7490;
  --mn-deg: #059669;
  --mn-hit: #be123c;
  --mn-smp: #0f766e;
  --pc0: #e03131; --pc1: #d9480f; --pc2: #b45309; --pc3: #2b8a3e; --pc4: #087f5b;
  --pc5: #1971c2; --pc6: #3b5bdb; --pc7: #862e9c; --pc8: #c2255c; --pc9: #5c940d;
}

* { box-sizing: border-box; }
[hidden] { display: none !important; }

html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background: var(--bg);
  color: var(--text);
  -webkit-font-smoothing: antialiased;
  font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", "Inter", system-ui, sans-serif;
  font-size: 14px;
  line-height: 1.65;
}

.mono {
  font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  font-variant-numeric: tabular-nums;
}

button, .btn-link {
  appearance: none;
  text-decoration: none;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 3px;
  color: var(--text);
  cursor: pointer;
  padding: 0 10px;
  height: 30px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  box-shadow: var(--shadow-inset);
  transition: background 110ms ease, border-color 110ms ease, color 110ms ease;
  user-select: none;
}
button:hover:not(:disabled), .btn-link:hover {
  background: var(--panel-hi);
  border-color: var(--line-hi);
}
button:disabled { opacity: 0.4; cursor: default; }

/* Sticky Top Bar */
#docs-bar {
  position: sticky;
  top: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 16px;
  background: var(--chassis);
  border-bottom: 1px solid var(--line);
  min-height: 52px;
  flex-wrap: wrap;
}
.brand {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-right: 12px;
  border-right: 1px solid var(--line);
}
.brand-dot {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: var(--accent);
  box-shadow: 0 0 8px rgba(255, 90, 31, 0.55);
}
.brand-title {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.14em;
}
.brand-title span { color: var(--dim); font-weight: 500; }
.pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 8px;
  height: 24px;
  border-radius: 2px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  border: 1px solid var(--line);
  background: var(--screen);
  color: var(--mint);
}
.spacer { margin-left: auto; }

/* Page Grid */
#docs-shell {
  display: grid;
  grid-template-columns: 230px minmax(0, 1fr);
  max-width: 1240px;
  margin: 0 auto;
  min-height: calc(100vh - 52px);
}
@media (max-width: 900px) {
  #docs-shell { grid-template-columns: 1fr; }
  #docs-toc { display: none; }
}

#docs-toc {
  position: sticky;
  top: 52px;
  align-self: start;
  max-height: calc(100vh - 52px);
  overflow-y: auto;
  padding: 20px 14px 32px 16px;
  border-right: 1px solid var(--line);
}
.toc-heading {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--muted);
  margin: 0 0 10px 0;
}
.toc-link {
  display: block;
  text-decoration: none;
  color: var(--dim);
  font-size: 12px;
  padding: 4px 6px;
  border-radius: 2px;
  border-left: 2px solid transparent;
  transition: color 100ms ease, background 100ms ease, border-color 100ms ease;
}
.toc-link:hover {
  color: var(--text);
  background: var(--panel);
  border-left-color: var(--accent);
}
.toc-l3 { padding-left: 16px; font-size: 11.5px; color: var(--muted); }

/* Prose Column */
#docs-content {
  padding: 28px 34px 80px 34px;
  max-width: 900px;
  min-width: 0;
}
@media (max-width: 640px) {
  #docs-content { padding: 18px 14px 60px 14px; }
}
#docs-content h1 {
  font-size: 28px;
  line-height: 1.2;
  letter-spacing: -0.02em;
  margin: 0 0 14px 0;
}
#docs-content h2 {
  font-size: 19px;
  margin: 34px 0 10px 0;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--line);
  scroll-margin-top: 68px;
}
#docs-content h3 {
  font-size: 15px;
  margin: 22px 0 8px 0;
  scroll-margin-top: 68px;
}
#docs-content h4 {
  font-size: 13px;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--dim);
  margin: 18px 0 6px 0;
}
#docs-content p { margin: 0 0 12px 0; color: var(--text); }
#docs-content a { color: var(--accent); text-decoration: none; }
#docs-content a:hover { text-decoration: underline; }
#docs-content ul, #docs-content ol { margin: 0 0 14px 0; padding-left: 22px; }
#docs-content li { margin: 4px 0; }
#docs-content hr { border: 0; border-top: 1px solid var(--line); margin: 26px 0; }
#docs-content code {
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 2px;
  padding: 1px 5px;
  font-size: 12px;
  color: var(--tok-method);
}
#docs-content pre.code-static {
  background: var(--screen);
  border: 1px solid var(--line);
  border-radius: 4px;
  padding: 12px 14px;
  overflow-x: auto;
  margin: 14px 0 18px 0;
  box-shadow: var(--bezel);
}
#docs-content pre.code-static code {
  background: transparent;
  border: 0;
  padding: 0;
  color: var(--text);
}
#docs-content blockquote {
  margin: 14px 0;
  padding: 10px 14px;
  border-left: 3px solid var(--accent);
  background: var(--panel);
  border-radius: 0 3px 3px 0;
}
#docs-content blockquote p:last-child { margin-bottom: 0; }
.callout {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  margin: 14px 0 18px 0;
  padding: 10px 14px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-left: 3px solid var(--mint);
  border-radius: 3px;
}
.callout-tip { border-left-color: var(--mint); }
.callout-note { border-left-color: var(--tok-label); }
.callout-important { border-left-color: var(--tok-viz); }
.callout-warning, .callout-caution { border-left-color: var(--amber); }
.callout-tag {
  font-size: 9.5px;
  font-weight: 800;
  letter-spacing: 0.08em;
  padding: 2px 6px;
  border-radius: 2px;
  background: var(--screen);
  border: 1px solid var(--line);
  flex-shrink: 0;
  margin-top: 2px;
}
.callout p { margin: 0 !important; }

.table-wrap {
  overflow-x: auto;
  margin: 14px 0 18px 0;
  border: 1px solid var(--line);
  border-radius: 4px;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}
th, td {
  text-align: left;
  padding: 8px 12px;
  border-bottom: 1px solid var(--line);
}
th {
  background: var(--chassis);
  font-size: 10.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--dim);
}
tr:last-child td { border-bottom: 0; }

/* Interactive Playable Hardware Cards */
.playable-card {
  margin: 18px 0 24px 0;
  background: var(--chassis);
  border: 1px solid var(--line);
  border-radius: 5px;
  overflow: hidden;
  box-shadow: 0 4px 18px rgba(0, 0, 0, 0.22);
}
.playable-card.is-playing {
  border-color: var(--accent);
  box-shadow: 0 0 0 1px rgba(255, 90, 31, 0.35), 0 8px 26px rgba(0, 0, 0, 0.32);
}
.p-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  background: var(--chassis);
  border-bottom: 1px solid var(--line);
  flex-wrap: wrap;
}
.p-play {
  background: var(--accent);
  border-color: var(--accent);
  color: var(--accent-ink);
  height: 26px;
  min-width: 72px;
  padding: 0 10px;
  font-size: 10.5px;
  font-weight: 800;
}
.p-play:hover:not(:disabled) {
  background: var(--accent-hi);
  border-color: var(--accent-hi);
}
.p-title {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--text);
}
.p-meta {
  font-size: 10px;
  color: var(--dim);
  padding: 2px 6px;
  background: var(--screen);
  border: 1px solid var(--line);
  border-radius: 2px;
}
.p-viz-tabs {
  display: inline-flex;
  background: var(--screen);
  border: 1px solid var(--line);
  border-radius: 3px;
  padding: 2px;
  gap: 2px;
}
.p-viz-tabs button {
  height: 20px;
  border: 0;
  background: transparent;
  box-shadow: none;
  color: var(--dim);
  padding: 0 6px;
  font-size: 9.5px;
  border-radius: 2px;
}
.p-viz-tabs button[aria-pressed="true"] {
  background: var(--panel-hi);
  color: var(--accent);
}
.p-btn-sm {
  height: 24px;
  padding: 0 8px;
  font-size: 10px;
}

.p-deck {
  position: relative;
  display: grid;
  grid-template-columns: 38px minmax(0, 1fr);
  background: var(--screen);
  border-bottom: 1px solid var(--line);
}
.p-lines {
  padding: 10px 7px 10px 0;
  text-align: right;
  font-size: 12px;
  line-height: 1.58;
  color: var(--muted);
  background: var(--chassis);
  border-right: 1px solid var(--line);
  user-select: none;
  white-space: pre;
  overflow: hidden;
}
.p-stage {
  position: relative;
  min-width: 0;
  overflow: hidden;
}
.p-overlay,
.p-editor {
  position: absolute;
  inset: 0;
  margin: 0;
  padding: 10px 12px;
  font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
  font-size: 12px;
  line-height: 1.58;
  letter-spacing: 0;
  tab-size: 2;
  white-space: pre;
  word-wrap: normal;
  overflow-wrap: normal;
  border: 0;
  outline: 0;
  overflow: auto;
}
.p-overlay {
  pointer-events: none;
  color: var(--text);
  z-index: 1;
}
.p-editor {
  background: transparent;
  color: transparent;
  caret-color: var(--accent);
  resize: none;
  z-index: 2;
  -webkit-text-fill-color: transparent;
}
.p-editor::selection { background: rgba(255, 90, 31, 0.28); }

.p-err {
  padding: 6px 12px;
  background: rgba(248, 113, 113, 0.12);
  border-bottom: 1px solid var(--danger);
  color: var(--danger);
  font-size: 11px;
}

.p-viz-wrap {
  position: relative;
  height: 162px;
  background: var(--screen);
  box-shadow: var(--bezel);
}
.p-canvas {
  display: block;
  width: 100%;
  height: 100%;
}

/* Syntax & Mini-Notation Highlight Classes */
.t-cm { color: var(--tok-comment); font-style: italic; }
.t-st { color: var(--tok-string); }
.t-quote { color: var(--tok-quote); }
.t-kw { color: var(--tok-keyword); font-weight: 600; }
.t-dsl { color: var(--tok-dsl); font-weight: 600; }
.t-viz { color: var(--tok-viz); font-weight: 600; }
.t-label { color: var(--tok-label); font-weight: 700; }
.t-nu { color: var(--tok-number); }
.t-fn { color: var(--tok-method); }
.t-pu { color: var(--tok-punct); }
.mn-grp { color: var(--mn-grp); font-weight: 700; }
.mn-cyc { color: var(--mn-cyc); font-weight: 700; }
.mn-op { color: var(--mn-op); font-weight: 700; }
.mn-euc { color: var(--mn-euc); font-weight: 600; }
.mn-num { color: var(--mn-num); }
.mn-rest { color: var(--mn-rest); }
.mn-hold { color: var(--mn-hold); }
.mn-chord { color: var(--mn-chord); font-weight: 600; }
.mn-note { color: var(--mn-note); font-weight: 600; }
.mn-deg { color: var(--mn-deg); }
.mn-hit { color: var(--mn-hit); font-weight: 600; }
.mn-smp { color: var(--mn-smp); }

mark.tok-flash {
  color: var(--bg);
  border-radius: 2px;
  padding: 1px 0;
  font-weight: 700;
}
mark.tok-c0 { background: var(--pc-d0, var(--pc0)); box-shadow: 0 0 10px var(--pc-d0, var(--pc0)); }
mark.tok-c1 { background: var(--pc-d1, var(--pc1)); box-shadow: 0 0 10px var(--pc-d1, var(--pc1)); }
mark.tok-c2 { background: var(--pc-d2, var(--pc2)); box-shadow: 0 0 10px var(--pc-d2, var(--pc2)); }
mark.tok-c3 { background: var(--pc-d3, var(--pc3)); box-shadow: 0 0 10px var(--pc-d3, var(--pc3)); }
mark.tok-c4 { background: var(--pc-d4, var(--pc4)); box-shadow: 0 0 10px var(--pc-d4, var(--pc4)); }
mark.tok-c5 { background: var(--pc-d5, var(--pc5)); box-shadow: 0 0 10px var(--pc-d5, var(--pc5)); }
mark.tok-c6 { background: var(--pc-d6, var(--pc6)); box-shadow: 0 0 10px var(--pc-d6, var(--pc6)); }
mark.tok-c7 { background: var(--pc-d7, var(--pc7)); box-shadow: 0 0 10px var(--pc-d7, var(--pc7)); }
mark.tok-c8 { background: var(--pc-d8, var(--pc8)); box-shadow: 0 0 10px var(--pc-d8, var(--pc8)); }
mark.tok-c9 { background: var(--pc-d9, var(--pc9)); box-shadow: 0 0 10px var(--pc-d9, var(--pc9)); }
mark.tok-c10 { background: var(--pc-d10, var(--pc0)); box-shadow: 0 0 10px var(--pc-d10, var(--pc0)); }
mark.tok-c11 { background: var(--pc-d11, var(--pc1)); box-shadow: 0 0 10px var(--pc-d11, var(--pc1)); }
mark.tok-c12 { background: var(--pc-d12, var(--pc2)); box-shadow: 0 0 10px var(--pc-d12, var(--pc2)); }
mark.tok-c13 { background: var(--pc-d13, var(--pc3)); box-shadow: 0 0 10px var(--pc-d13, var(--pc3)); }
mark.tok-c14 { background: var(--pc-d14, var(--pc4)); box-shadow: 0 0 10px var(--pc-d14, var(--pc4)); }
mark.tok-c15 { background: var(--pc-d15, var(--pc5)); box-shadow: 0 0 10px var(--pc-d15, var(--pc5)); }
</style>
</head>
<body>
<header id="docs-bar">
  <div class="brand">
    <span class="brand-dot" aria-hidden="true"></span>
    <span class="brand-title">FOLEY <span>// GUIDE</span></span>
  </div>
  <a class="btn-link" href="/">← STUDIO</a>
  <span class="pill mono">${doc.blocks.length} PLAYABLE</span>
  <div class="spacer"></div>
  <button id="btn-stop-all" type="button" disabled>STOP</button>
  <button id="btn-theme" type="button">CARBON</button>
</header>

<div id="docs-shell">
  <nav id="docs-toc" aria-label="Guide contents">
    <p class="toc-heading">CONTENTS</p>
    ${tocHtml}
  </nav>
  <main id="docs-content">
    ${doc.html}
  </main>
</div>

<script id="docs-bootstrap" type="application/json">${bootstrapJson}</script>
<script nonce="${nonce}">
(() => {
  'use strict';
  const DATA = JSON.parse(document.getElementById('docs-bootstrap').textContent || '{}');
  const BLOCKS = Array.isArray(DATA.blocks) ? DATA.blocks : [];

  const elTheme = document.getElementById('btn-theme');
  const elStopAll = document.getElementById('btn-stop-all');

  let theme = 'carbon';
  function applyTheme(t) {
    theme = t === 'paper' ? 'paper' : 'carbon';
    document.documentElement.setAttribute('data-theme', theme);
    elTheme.textContent = theme === 'carbon' ? 'CARBON' : 'PAPER';
    try { localStorage.setItem('foley.studio.theme', theme); } catch {}
    for (const c of cards.values()) drawCard(c);
  }
  {
    let saved = 'carbon';
    try { saved = localStorage.getItem('foley.studio.theme') || 'carbon'; } catch {}
    theme = saved === 'paper' ? 'paper' : 'carbon';
    document.documentElement.setAttribute('data-theme', theme);
    elTheme.textContent = theme === 'carbon' ? 'CARBON' : 'PAPER';
  }
  elTheme.addEventListener('click', () => applyTheme(theme === 'carbon' ? 'paper' : 'carbon'));

  // ---------- Mini-Notation Syntax Highlighter ----------
  const KEYWORDS = new Set([
    'import', 'from', 'export', 'default', 'const', 'let', 'var', 'function',
    'return', 'if', 'else', 'for', 'of', 'in', 'new', 'true', 'false', 'null',
  ]);
  const DSL_KEYWORDS = new Set([
    'tempo', 'bpm', 'key', 'swing', 'bars', 'length', 'seed', 'level', 'end',
    'space', 'human', 'drift', 'rubato', 'ritard', 'arc', 'fade', 'behind', 'roll', 'pedal', 'legato', 'swell',
    'room', 'samples', 'note', 'n', 'harmony', 'chord', 'beat', 'drum', 's',
    'wave', 'synth', 'stack', 'track', 'section', 'all', 'master', 'rev',
    'fast', 'slow', 'curve', 'sine', 'cosine', 'saw', 'ramp', 'triangle',
    'tri', 'square', 'perlin', 'random', 'rand', 'jam',
    ...${JSON.stringify([...songNames, ...partNames])},
  ]);
  const VIZ_METHODS = new Set(['show', 'color', 'hide', 'label', 'split', 'chunk']);
  const NON_PATTERN_CALLS = new Set([
    'space', 'master', 'voice', 'sound', 'key', 'color', 'show', 'label', 'anchor', 'name', 'from', 'samples',
    ...${JSON.stringify(nameCalls)},
  ]);
  const DIRECT_PATTERN_CALLS = new Set([
    'note', 'n', 'harmony', 'chord', 's', 'hits', 'rhythm', 'mask', 'struct',
  ]);
  const TWO_ARG_PATTERN_CALLS = new Set(['play', 'beat', 'drum', 'wave', 'synth']);

  function escHtml(str) {
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function looksLikePattern(inner, callName, afterComma) {
    if (!inner || inner === 'foley') return false;
    if (/^#[0-9a-fA-F]{3,8}$/.test(inner) || /^(?:\\/|https?:)/.test(inner)) return false;
    if (NON_PATTERN_CALLS.has(callName)) return false;
    if (DIRECT_PATTERN_CALLS.has(callName)) return true;
    if (TWO_ARG_PATTERN_CALLS.has(callName) && afterComma) return true;
    return /[<>\\[\\]~|]|[*\\/!@?]\\d|\\(\\d+,\\d+/.test(inner);
  }

  function tokenizeMini(src, start, end, out) {
    let k = start;
    while (k < end) {
      const ch = src[k];
      if (/\\s/.test(ch)) {
        let m = k + 1;
        while (m < end && /\\s/.test(src[m])) m++;
        out.push({ s: k, e: m, cls: '' });
        k = m;
        continue;
      }
      if (ch === '[' || ch === ']') { out.push({ s: k, e: k + 1, cls: 'mn-grp' }); k++; continue; }
      if (ch === '<' || ch === '>') { out.push({ s: k, e: k + 1, cls: 'mn-cyc' }); k++; continue; }
      if (ch === '(') {
        const euc = /^\\((\\d+)\\s*,\\s*(\\d+)(?:\\s*,\\s*(-?\\d+))?\\)/.exec(src.slice(k, end));
        if (euc) {
          const eucEnd = k + euc[0].length;
          out.push({ s: k, e: k + 1, cls: 'mn-euc' });
          let p = k + 1;
          while (p < eucEnd - 1) {
            if (/\\s/.test(src[p])) {
              let m = p + 1; while (m < eucEnd - 1 && /\\s/.test(src[m])) m++;
              out.push({ s: p, e: m, cls: '' }); p = m;
            } else if (src[p] === ',') {
              out.push({ s: p, e: p + 1, cls: 'mn-op' }); p++;
            } else {
              let m = p + 1; while (m < eucEnd - 1 && /[0-9-]/.test(src[m])) m++;
              out.push({ s: p, e: m, cls: 'mn-num' }); p = m;
            }
          }
          out.push({ s: eucEnd - 1, e: eucEnd, cls: 'mn-euc' });
          k = eucEnd;
          continue;
        }
        out.push({ s: k, e: k + 1, cls: 'mn-euc' }); k++; continue;
      }
      if (ch === ')') { out.push({ s: k, e: k + 1, cls: 'mn-euc' }); k++; continue; }
      if (ch === '*' || ch === '/' || ch === '!' || ch === '@' || ch === '?' || ch === ',' || ch === '|') {
        out.push({ s: k, e: k + 1, cls: 'mn-op' });
        k++;
        if (k < end && /[0-9.]/.test(src[k])) {
          let m = k + 1; while (m < end && /[0-9.]/.test(src[m])) m++;
          out.push({ s: k, e: m, cls: 'mn-num' }); k = m;
        }
        continue;
      }
      if (ch === '~') { out.push({ s: k, e: k + 1, cls: 'mn-rest' }); k++; continue; }
      const prevSep = k === start || /[\\s[\\]<>(),|]/.test(src[k - 1]);
      const nextSep = k + 1 === end || /[\\s[\\]<>(),|*\\/!@?]/.test(src[k + 1]);
      if (ch === '.' && prevSep && nextSep) { out.push({ s: k, e: k + 1, cls: 'mn-rest' }); k++; continue; }
      if (ch === '-' && prevSep && nextSep) { out.push({ s: k, e: k + 1, cls: 'mn-hold' }); k++; continue; }
      let m = k + 1;
      while (m < end && !/[\\s[\\]<>()*\\/!@?,|~]/.test(src[m])) m++;
      const word = src.slice(k, m);
      const ci = word.indexOf(':');
      if (ci > 0 && ci < word.length - 1) {
        out.push({ s: k, e: k + ci, cls: 'mn-smp' });
        out.push({ s: k + ci, e: k + ci + 1, cls: 'mn-op' });
        out.push({ s: k + ci + 1, e: m, cls: 'mn-num' });
      } else if (/^[xoXO]$/.test(word)) {
        out.push({ s: k, e: m, cls: 'mn-hit' });
      } else if (/^[A-Ga-g][#b]?-?\\d[\\^_]*$/.test(word)) {
        out.push({ s: k, e: m, cls: 'mn-note' });
      } else if (/^[A-G][#b]?(?:maj|min|m|dim|aug|sus|add|M)?\\d*(?:[#b]\\d+)*(?:\\/[A-G][#b]?)?$/.test(word)) {
        out.push({ s: k, e: m, cls: 'mn-chord' });
      } else if (/^[#b]?[1-9][#b]?[\\^_]*$/.test(word)) {
        out.push({ s: k, e: m, cls: 'mn-deg' });
      } else {
        out.push({ s: k, e: m, cls: 'mn-smp' });
      }
      k = m;
    }
  }

  function tokenizeCode(src) {
    const tokens = [];
    const n = src.length;
    let i = 0;
    let braceDepth = 0;
    let lastCallName = '';
    const parenStack = [];
    while (i < n) {
      const c = src[i];
      const next = src[i + 1];
      if (c === '/' && next === '/') {
        let j = i + 2; while (j < n && src[j] !== '\\n') j++;
        tokens.push({ s: i, e: j, cls: 't-cm' }); i = j; continue;
      }
      if (c === '/' && next === '*') {
        let j = i + 2; while (j < n - 1 && !(src[j] === '*' && src[j + 1] === '/')) j++;
        j = Math.min(n, j + 2);
        tokens.push({ s: i, e: j, cls: 't-cm' }); i = j; continue;
      }
      if (c === "'" || c === '"' || c === '\`') {
        const q = c; let j = i + 1;
        while (j < n) { if (src[j] === '\\\\') { j += 2; continue; } if (src[j] === q) { j++; break; } j++; }
        const hasClose = j > i + 1 && src[j - 1] === q;
        const innerStart = i + 1;
        const innerEnd = hasClose ? j - 1 : j;
        const topCall = parenStack.length ? parenStack[parenStack.length - 1] : null;
        if (looksLikePattern(src.slice(innerStart, innerEnd), topCall ? topCall.name : '', topCall ? topCall.argIdx > 0 : false)) {
          tokens.push({ s: i, e: innerStart, cls: 't-quote' });
          tokenizeMini(src, innerStart, innerEnd, tokens);
          if (hasClose) tokens.push({ s: innerEnd, e: j, cls: 't-quote' });
        } else {
          tokens.push({ s: i, e: j, cls: 't-st' });
        }
        i = j; continue;
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(next || ''))) {
        let j = i + 1;
        while (j < n && /[0-9._eE+-]/.test(src[j])) {
          if ((src[j] === '+' || src[j] === '-') && !/[eE]/.test(src[j - 1])) break;
          j++;
        }
        tokens.push({ s: i, e: j, cls: 't-nu' }); i = j; continue;
      }
      if (/[A-Za-z_$]/.test(c)) {
        const prevCh = i > 0 ? src[i - 1] : '';
        let j = i + 1; while (j < n && /[A-Za-z0-9_$]/.test(src[j])) j++;
        const word = src.slice(i, j);
        let kLine = i - 1; while (kLine >= 0 && (src[kLine] === ' ' || src[kLine] === '\\t')) kLine--;
        let kAfter = j; while (kAfter < n && (src[kAfter] === ' ' || src[kAfter] === '\\t')) kAfter++;
        const isLabel = braceDepth === 0 && (kLine < 0 || src[kLine] === '\\n') && src[kAfter] === ':' && src[kAfter + 1] !== ':' && !KEYWORDS.has(word);
        let cls = '';
        if (isLabel) cls = 't-label';
        else if (KEYWORDS.has(word)) cls = 't-kw';
        else if (prevCh === '.') cls = VIZ_METHODS.has(word) ? 't-viz' : 't-fn';
        else if (DSL_KEYWORDS.has(word)) cls = 't-dsl';
        lastCallName = word;
        tokens.push({ s: i, e: j, cls }); i = j; continue;
      }
      if (/[()[\\]{}.,:;=>+\\-*/]/.test(c)) {
        if (c === '{') braceDepth++;
        else if (c === '}') braceDepth = Math.max(0, braceDepth - 1);
        else if (c === '(') parenStack.push({ name: lastCallName, argIdx: 0 });
        else if (c === ')') parenStack.pop();
        else if (c === ',' && parenStack.length) parenStack[parenStack.length - 1].argIdx++;
        if (c !== '(') lastCallName = '';
        tokens.push({ s: i, e: i + 1, cls: 't-pu' }); i++; continue;
      }
      let j = i + 1; while (j < n && /\\s/.test(src[j])) j++;
      tokens.push({ s: i, e: j, cls: '' }); i = j;
    }
    return tokens;
  }

  function renderCardOverlay(card, flashes = []) {
    const src = card.editor.value;
    if (src !== card.cachedSrc) {
      card.cachedSrc = src;
      card.cachedTokens = tokenizeCode(src);
      const lineCount = src.split('\\n').length;
      let nums = '';
      for (let i = 1; i <= lineCount; i++) nums += i + (i < lineCount ? '\\n' : '');
      card.linesEl.textContent = nums;
      const h = Math.max(84, Math.min(390, lineCount * 19 + 22));
      card.deckEl.style.height = h + 'px';
    }
    const clean = flashes
      .filter((f) => f.s >= 0 && f.e > f.s && f.e <= src.length)
      .sort((a, b) => a.s - b.s || b.e - a.e);
    const merged = [];
    for (const f of clean) {
      if (!merged.length || f.s >= merged[merged.length - 1].e) merged.push(f);
    }
    let html = '';
    let fi = 0;
    for (const tok of card.cachedTokens) {
      let pos = tok.s;
      while (fi < merged.length && merged[fi].e <= tok.s) fi++;
      while (pos < tok.e) {
        const fl = merged[fi];
        if (!fl || fl.s >= tok.e) {
          const piece = escHtml(src.slice(pos, tok.e));
          html += tok.cls ? '<span class="' + tok.cls + '">' + piece + '</span>' : piece;
          pos = tok.e;
        } else if (fl.s > pos) {
          const piece = escHtml(src.slice(pos, fl.s));
          html += tok.cls ? '<span class="' + tok.cls + '">' + piece + '</span>' : piece;
          pos = fl.s;
        } else {
          const end = Math.min(tok.e, fl.e);
          const piece = escHtml(src.slice(pos, end));
          html += '<mark class="tok-flash tok-c' + fl.ci + '">' + piece + '</mark>';
          pos = end;
          if (pos >= fl.e) fi++;
        }
      }
    }
    if (src.endsWith('\\n')) html += ' ';
    card.overlay.innerHTML = html;
  }

  // ---------- Shared Worker + Web Audio Engine (only one card plays at a time) ----------
  const worker = new Worker('/studio-worker.js', { type: 'module' });
  const cards = new Map();
  let audioCtx = null;
  ${liveInput}
  let masterGain = null;
  let analyser = null;
  let scopeBuf = new Float32Array(512);
  let fftBuf = new Uint8Array(256);

  let playingCardId = null;
  let playGen = 0;
  let activeLoadedGen = 0;
  let anchorTime = 0;
  let currentBar = 0;
  let scheduledBars = new Set();
  let inflightBars = new Set();
  let activeSources = new Map();
  let schedulerTimer = null;
  let queriedUntil = 0;
  const runtimeErrors = [];

  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      audioCtx = new Ctx({ sampleRate: 48000 });
      masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.85;
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      scopeBuf = new Float32Array(analyser.fftSize);
      fftBuf = new Uint8Array(analyser.frequencyBinCount);
      masterGain.connect(analyser);
      masterGain.connect(audioCtx.destination);
    }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  const PART_VARS = ['--pc0','--pc1','--pc2','--pc3','--pc4','--pc5','--pc6','--pc7','--pc8','--pc9'];
  const NOTE_NAMES = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];
  function midiName(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '';
    const m = Math.round(n);
    return NOTE_NAMES[((m % 12) + 12) % 12] + (Math.floor(m / 12) - 1);
  }
  function contrastInk(hex) {
    const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(hex || '').trim());
    if (!m) return '#0d0d0c';
    let h = m[1];
    if (h.length === 3) h = h[0]+h[0]+h[1]+h[1]+h[2]+h[2];
    const lum = (0.299 * parseInt(h.slice(0,2),16) + 0.587 * parseInt(h.slice(2,4),16) + 0.114 * parseInt(h.slice(4,6),16)) / 255;
    return lum > 0.52 ? '#0d0d0c' : '#f5f2eb';
  }
  function partColor(card, partId) {
    const idx = card.partColorIdx.get(partId) ?? 0;
    const part = card.meta?.parts?.find((p) => p.id === partId);
    if (part?.color) return part.color;
    return cssVar(PART_VARS[idx % PART_VARS.length]) || '#ff5a1f';
  }
  function syncPartColorVars(card) {
    card.partColorIdx.clear();
    (card.meta?.parts || []).forEach((p, idx) => {
      const slot = idx % 16;
      card.partColorIdx.set(p.id, slot);
      const col = p.color || cssVar(PART_VARS[slot % PART_VARS.length]) || '#ff5a1f';
      card.root.style.setProperty('--pc-d' + slot, col);
    });
  }

  function barOfTime(meta, secs) {
    if (secs <= 0) return 0;
    const bt = meta?.barTimes;
    if (!bt || !bt.length) return (secs * (meta?.bpm || 100)) / (60 * (meta?.meter || 4));
    const last = bt.length - 1;
    if (secs >= bt[last]) {
      const tail = meta.tailBarDur || (60 * (meta.meter || 4)) / (meta.bpm || 100);
      return last + (secs - bt[last]) / tail;
    }
    let lo = 0, hi = last;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (bt[mid] <= secs) lo = mid; else hi = mid;
    }
    return lo + (secs - bt[lo]) / (bt[lo + 1] - bt[lo] || 1);
  }

  function stopPlaying() {
    const prevId = playingCardId;
    playingCardId = null;
    clearInterval(schedulerTimer);
    schedulerTimer = null;
    for (const [src] of activeSources) { try { src.stop(); } catch {} }
    activeSources.clear();
    scheduledBars.clear();
    inflightBars.clear();
    currentBar = 0;
    elStopAll.disabled = true;
    if (prevId && cards.has(prevId)) {
      const c = cards.get(prevId);
      c.root.classList.remove('is-playing');
      c.playBtn.textContent = '▶ PLAY';
      c.lastFlashSig = '';
      renderCardOverlay(c, []);
      drawCard(c);
    }
  }
  elStopAll.addEventListener('click', stopPlaying);

  function requestBar(bar) {
    if (!playingCardId || bar < 0) return;
    if (scheduledBars.has(bar) || inflightBars.has(bar)) return;
    inflightBars.add(bar);
    worker.postMessage({ type: 'render', gen: activeLoadedGen, fromBar: bar, toBar: bar + 1 });
  }

  function startCard(card) {
    stopPlaying();
    ensureAudio();
    playingCardId = card.id;
    playGen += 1;
    card.root.classList.add('is-playing');
    card.playBtn.textContent = '■ STOP';
    card.errEl.hidden = true;
    elStopAll.disabled = false;
    worker.postMessage({ type: 'eval', id: card.id, gen: playGen, code: card.editor.value });
  }

  // ---------- Inline Card Canvas Visualizers (Punchcard, Roll, Cycle, Scope) ----------
  function themeColors() {
    return {
      screen: cssVar('--screen') || '#090908',
      panel: cssVar('--panel') || '#1b1a18',
      line: cssVar('--line') || '#282724',
      lineHi: cssVar('--line-hi') || '#3c3a35',
      text: cssVar('--text') || '#e6e2d8',
      dim: cssVar('--dim') || '#928d82',
      muted: cssVar('--muted') || '#5d5951',
      accent: cssVar('--accent') || '#ff5a1f',
      mint: cssVar('--mint') || '#34d399',
      amber: cssVar('--amber') || '#fbbf24',
      isLight: theme === 'paper',
    };
  }

  function drawCard(card) {
    const canvas = card.canvas;
    const rect = card.vizWrap.getBoundingClientRect();
    const w = Math.max(240, Math.floor(rect.width || 600));
    const h = Math.max(120, Math.floor(rect.height || 162));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
    }
    const c = canvas.getContext('2d');
    const tc = themeColors();
    const isPlaying = playingCardId === card.id;
    const barNow = isPlaying ? currentBar : 0;

    c.save();
    c.scale(dpr, dpr);
    c.fillStyle = tc.screen;
    c.fillRect(0, 0, w, h);

    // Subtle precision dot matrix
    c.fillStyle = tc.line;
    c.globalAlpha = tc.isLight ? 0.45 : 0.3;
    for (let gx = 16; gx < w; gx += 24) {
      for (let gy = 16; gy < h; gy += 24) c.fillRect(gx, gy, 1, 1);
    }
    c.globalAlpha = 1;

    const parts = card.meta?.parts || [];
    const events = card.events || [];
    const mode = card.vizMode;

    if (mode === 'cycle') {
      const cx = w * 0.5, cy = h * 0.52;
      const maxR = Math.max(28, Math.min(w, h) * 0.41);
      const hubR = Math.max(16, maxR * 0.34);
      const curBarIdx = Math.floor(barNow);
      const phase = barNow - curBarIdx;
      const displayBar = isPlaying ? curBarIdx : 0;
      const barEvs = events.filter((e) => e.bar >= displayBar - 1e-4 && e.bar < displayBar + 1 - 1e-4);

      c.beginPath(); c.arc(cx, cy, maxR + 2, 0, Math.PI * 2);
      c.strokeStyle = tc.lineHi; c.lineWidth = 1; c.stroke();

      const band = (maxR - hubR - 8) / Math.max(1, parts.length);
      parts.forEach((p, idx) => {
        const r = hubR + 6 + (idx + 0.5) * band;
        const pCol = partColor(card, p.id);
        c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2);
        c.strokeStyle = tc.line; c.lineWidth = 1; c.stroke();
        for (const ev of barEvs.filter((e) => e.part === p.id)) {
          const f0 = Math.max(0, ev.bar - displayBar);
          const f1 = Math.min(1, f0 + Math.max(0.025, Math.min(ev.dur || 0.12, 0.9)));
          const a0 = f0 * Math.PI * 2 - Math.PI / 2;
          const a1 = f1 * Math.PI * 2 - Math.PI / 2;
          const act = isPlaying && barNow >= ev.bar && barNow < ev.bar + Math.max(0.06, ev.dur || 0.12);
          if (!ev.drum) {
            c.beginPath(); c.arc(cx, cy, r, a0, a1);
            c.strokeStyle = pCol; c.lineWidth = act ? 5 : 3; c.lineCap = 'round'; c.stroke();
          }
          c.beginPath(); c.arc(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, act ? 4.5 : 3, 0, Math.PI * 2);
          c.fillStyle = act ? tc.text : pCol; c.fill();
        }
      });
      const headAng = (isPlaying ? phase : 0) * Math.PI * 2 - Math.PI / 2;
      c.beginPath();
      c.moveTo(cx + Math.cos(headAng) * hubR, cy + Math.sin(headAng) * hubR);
      c.lineTo(cx + Math.cos(headAng) * (maxR + 4), cy + Math.sin(headAng) * (maxR + 4));
      c.strokeStyle = tc.accent; c.lineWidth = 1.75; c.stroke();

      c.beginPath(); c.arc(cx, cy, hubR, 0, Math.PI * 2);
      c.fillStyle = tc.screen; c.fill(); c.strokeStyle = tc.lineHi; c.stroke();
      c.font = '700 10px ui-monospace, SFMono-Regular, monospace';
      c.fillStyle = tc.text; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText((card.meta?.bpm ? Math.round(card.meta.bpm) + '' : '--'), cx, cy);
    } else if (mode === 'scope') {
      c.beginPath();
      c.moveTo(10, h * 0.5); c.lineTo(w - 10, h * 0.5);
      c.strokeStyle = tc.line; c.lineWidth = 1; c.stroke();
      if (isPlaying && analyser) {
        analyser.getFloatTimeDomainData(scopeBuf);
        analyser.getByteFrequencyData(fftBuf);
        const bars = 28;
        const bw = (w - 24) / bars;
        for (let b = 0; b < bars; b++) {
          const val = (fftBuf[Math.floor((b / bars) * fftBuf.length * 0.65)] || 0) / 255;
          const bh = val * (h - 24);
          c.fillStyle = tc.mint; c.globalAlpha = 0.2;
          c.fillRect(12 + b * bw, h - 10 - bh, Math.max(2, bw - 3), bh);
        }
        c.globalAlpha = 1;
        c.beginPath();
        for (let i = 0; i < scopeBuf.length; i++) {
          const px = 10 + (i / (scopeBuf.length - 1)) * (w - 20);
          const py = h * 0.5 - scopeBuf[i] * (h * 0.42);
          if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.strokeStyle = tc.accent; c.lineWidth = 1.75; c.stroke();
      } else {
        // Static preview waveform contour based on events density
        c.beginPath();
        const pts = 96;
        for (let i = 0; i <= pts; i++) {
          const u = i / pts;
          const px = 10 + u * (w - 20);
          const amp = 0.14 + 0.12 * Math.sin(u * Math.PI * 4);
          const py = h * 0.5 - Math.sin(u * Math.PI * 16) * (h * amp);
          if (i === 0) c.moveTo(px, py); else c.lineTo(px, py);
        }
        c.strokeStyle = tc.mint; c.globalAlpha = 0.7; c.lineWidth = 1.5; c.stroke();
        c.globalAlpha = 1;
      }
    } else if (mode === 'roll') {
      const spanBars = Math.min(4, Math.max(2, card.meta?.bars || 4));
      const startBar = isPlaying ? barNow - spanBars * 0.22 : 0;
      const endBar = startBar + spanBars;
      const xOf = (b) => 12 + ((b - startBar) / spanBars) * (w - 24);
      const vis = events.filter((e) => e.bar + (e.dur || 0.1) >= startBar && e.bar <= endBar);
      const notes = vis.filter((e) => !e.drum && typeof e.note === 'number').map((e) => e.note);
      const lo = notes.length ? Math.min(...notes) - 3 : 44;
      const hi = notes.length ? Math.max(lo + 14, Math.max(...notes) + 3) : 76;

      for (let b = Math.floor(startBar); b <= Math.ceil(endBar); b++) {
        const bx = xOf(b);
        if (bx >= 12 && bx <= w - 12) {
          c.beginPath(); c.moveTo(bx, 12); c.lineTo(bx, h - 8);
          c.strokeStyle = tc.lineHi; c.lineWidth = 1; c.stroke();
        }
      }
      for (const ev of vis) {
        const pCol = partColor(card, ev.part);
        const ex = xOf(ev.bar);
        const ew = Math.max(6, xOf(ev.bar + (ev.dur || 0.15)) - ex - 1);
        const act = isPlaying && barNow >= ev.bar && barNow < ev.bar + Math.max(0.05, ev.dur || 0.12);
        const ny = ev.drum
          ? h - 22
          : 16 + (1 - ((ev.note - lo) / Math.max(1, hi - lo))) * (h - 44);
        c.fillStyle = act ? tc.text : pCol;
        c.beginPath(); c.roundRect(ex, ny, ew, ev.drum ? 8 : 7, 2); c.fill();
      }
      const hx = xOf(isPlaying ? barNow : 0);
      c.beginPath(); c.moveTo(hx, 10); c.lineTo(hx, h - 6);
      c.strokeStyle = tc.accent; c.lineWidth = 1.6; c.stroke();
    } else {
      // Labelled Punchcard (default!)
      const gutterW = w > 420 ? 82 : 62;
      const gridX = gutterW;
      const gridW = Math.max(80, w - gutterW - 8);
      const gridTop = 20;
      const gridH = Math.max(40, h - 26);
      const spanBars = Math.min(4, Math.max(2, card.meta?.bars || 4));
      const startBar = isPlaying ? barNow - spanBars * 0.22 : 0;
      const endBar = startBar + spanBars;
      const xOf = (b) => gridX + ((b - startBar) / spanBars) * gridW;

      for (let b = Math.floor(startBar); b <= Math.ceil(endBar); b++) {
        const bx = xOf(b);
        if (bx >= gridX && bx <= gridX + gridW) {
          c.beginPath(); c.moveTo(bx, 10); c.lineTo(bx, h - 4);
          c.strokeStyle = tc.lineHi; c.lineWidth = 1; c.stroke();
          if (b >= 0) {
            c.font = '600 8.5px ui-monospace, SFMono-Regular, monospace';
            c.fillStyle = tc.dim; c.textAlign = 'left'; c.textBaseline = 'top';
            c.fillText('B' + (b + 1), bx + 3, 6);
          }
        }
      }
      c.beginPath(); c.moveTo(gridX - 0.5, 10); c.lineTo(gridX - 0.5, h - 4);
      c.strokeStyle = tc.lineHi; c.stroke();

      const vis = events.filter((e) => e.bar + Math.max(e.dur || 0.1, 0.1) >= startBar && e.bar <= endBar);
      const byPart = new Map();
      for (const p of parts) byPart.set(p.id, []);
      const buckets = new Map();
      for (const ev of vis) {
        if (!byPart.has(ev.part)) byPart.set(ev.part, []);
        if (ev.chord) {
          const k = ev.part + '@' + Math.round(ev.bar * 48) + '@' + ev.chord;
          const prev = buckets.get(k);
          if (prev) { prev.dur = Math.max(prev.dur, ev.dur || 0.12); continue; }
          const copy = { ...ev }; buckets.set(k, copy); byPart.get(ev.part).push(copy);
        } else {
          byPart.get(ev.part).push(ev);
        }
      }

      const rowH = gridH / Math.max(1, parts.length);
      parts.forEach((p, idx) => {
        const ry = gridTop + idx * rowH;
        const pCol = partColor(card, p.id);
        const pLabel = p.label || p.name || p.id;

        c.beginPath(); c.moveTo(4, ry + rowH); c.lineTo(gridX + gridW, ry + rowH);
        c.strokeStyle = tc.line; c.stroke();

        c.fillStyle = pCol;
        c.fillRect(6, ry + 4, 3, Math.max(8, rowH - 8));
        c.font = '700 9.5px ui-monospace, SFMono-Regular, monospace';
        c.fillStyle = tc.text; c.textAlign = 'left'; c.textBaseline = 'middle';
        c.fillText(pLabel.length > 8 ? pLabel.slice(0, 7) + '…' : pLabel, 13, ry + rowH * 0.5);

        c.save();
        c.beginPath(); c.rect(gridX, ry + 1, gridW, rowH - 2); c.clip();
        const blockH = Math.max(14, Math.min(24, rowH - 6));
        const by = ry + (rowH - blockH) * 0.5;
        for (const ev of byPart.get(p.id) || []) {
          const ex = xOf(ev.bar);
          const ew = Math.max(18, xOf(ev.bar + Math.max(0.12, ev.dur || 0.16)) - ex - 2);
          const act = isPlaying && barNow >= ev.bar && barNow < ev.bar + Math.max(0.06, ev.dur || 0.14);
          const rawTok = ev.chord || ev.token || (ev.drum ? (ev.inst || pLabel) : midiName(ev.note));
          const fullTag = rawTok && rawTok !== pLabel ? pLabel + ':' + rawTok : (rawTok || pLabel);
          const shortTag = rawTok || pLabel;

          if (act) {
            c.fillStyle = pCol;
            c.beginPath(); c.roundRect(ex, by, ew, blockH, 3); c.fill();
          } else {
            c.fillStyle = pCol; c.globalAlpha = 0.23;
            c.beginPath(); c.roundRect(ex, by, ew, blockH, 3); c.fill();
            c.globalAlpha = 0.88; c.strokeStyle = pCol; c.lineWidth = 1;
            c.beginPath(); c.roundRect(ex + 0.5, by + 0.5, Math.max(4, ew - 1), blockH - 1, 3); c.stroke();
            c.fillStyle = pCol; c.fillRect(ex, by + 1, 3, blockH - 2);
            c.globalAlpha = 1;
          }
          if (ew >= 20) {
            c.save();
            c.beginPath(); c.rect(ex + 4, by, Math.max(0, ew - 7), blockH); c.clip();
            c.font = (act ? '700' : '600') + ' 9px ui-monospace, SFMono-Regular, monospace';
            c.fillStyle = act ? contrastInk(pCol) : tc.text;
            c.textAlign = 'left'; c.textBaseline = 'middle';
            const txt = c.measureText(fullTag).width <= ew - 9 ? fullTag : shortTag;
            c.fillText(txt, ex + 6, by + blockH * 0.5 + 0.5);
            c.restore();
          }
        }
        c.restore();
      });

      const hx = xOf(isPlaying ? barNow : 0);
      if (hx >= gridX && hx <= gridX + gridW) {
        c.beginPath(); c.moveTo(hx, 10); c.lineTo(hx, h - 4);
        c.strokeStyle = tc.accent; c.lineWidth = 1.6; c.stroke();
      }
    }

    c.restore();
  }

  // ---------- Worker Event Handling ----------
  const previewQueue = [];
  let previewInflight = false;
  function pumpPreviewQueue() {
    if (previewInflight || !previewQueue.length) return;
    const next = previewQueue.shift();
    previewInflight = true;
    worker.postMessage({ type: 'preview', id: next.id, code: next.code });
  }
  function queuePreview(card) {
    previewQueue.push({ id: card.id, code: card.editor.value });
    pumpPreviewQueue();
  }

  worker.onmessage = (event) => {
    const msg = event.data || {};
    switch (msg.type) {
      case 'previewed': {
        previewInflight = false;
        const card = cards.get(msg.id);
        if (card) {
          card.meta = msg.meta;
          card.events = msg.events || [];
          card.previewed = true;
          card.errEl.hidden = true;
          if (card.meta?.bpm) {
            card.metaEl.textContent = Math.round(card.meta.bpm) + ' BPM · ' + (card.meta.parts?.length || 0) + ' PARTS';
          }
          syncPartColorVars(card);
          drawCard(card);
        }
        pumpPreviewQueue();
        break;
      }
      case 'preview_error': {
        previewInflight = false;
        const card = cards.get(msg.id);
        if (card) {
          card.errEl.textContent = msg.message || 'Syntax error';
          card.errEl.hidden = false;
        }
        pumpPreviewQueue();
        break;
      }
      case 'loaded': {
        if (msg.id !== playingCardId || msg.gen !== playGen) break;
        const card = cards.get(msg.id);
        if (!card) break;
        activeLoadedGen = msg.gen;
        card.meta = msg.meta;
        card.events = msg.events || [];
        card.previewed = true;
        card.errEl.hidden = true;
        queriedUntil = msg.toBar || 8;
        if (card.meta?.bpm) {
          card.metaEl.textContent = Math.round(card.meta.bpm) + ' BPM · ' + (card.meta.parts?.length || 0) + ' PARTS';
        }
        syncPartColorVars(card);
        const ctx = ensureAudio();
        anchorTime = ctx.currentTime + 0.1;
        currentBar = 0;
        scheduledBars.clear();
        inflightBars.clear();
        requestBar(0);
        requestBar(1);
        clearInterval(schedulerTimer);
        schedulerTimer = setInterval(() => {
          if (!playingCardId || !audioCtx) return;
          const active = cards.get(playingCardId);
          if (!active || !active.meta) return;
          const b = Math.max(0, barOfTime(active.meta, audioCtx.currentTime - anchorTime));
          currentBar = b;
          const base = Math.floor(b);
          if (base + 4 > queriedUntil) {
            const from = queriedUntil;
            queriedUntil = base + 8;
            worker.postMessage({ type: 'query', gen: activeLoadedGen, fromBar: from, toBar: queriedUntil });
          }
          requestBar(base);
          requestBar(base + 1);
          requestBar(base + 2);
        }, 75);
        break;
      }
      case 'events': {
        if (msg.gen !== activeLoadedGen || !playingCardId) break;
        const card = cards.get(playingCardId);
        if (!card) break;
        const byId = new Map();
        for (const ev of card.events) {
          if (ev.bar >= Math.max(0, currentBar - 6)) byId.set(ev.id, ev);
        }
        for (const ev of msg.events || []) byId.set(ev.id, ev);
        card.events = [...byId.values()].sort((a, b) => a.bar - b.bar);
        break;
      }
      case 'rendered': {
        inflightBars.delete(msg.fromBar);
        if (!playingCardId || !audioCtx || msg.gen !== activeLoadedGen) break;
        if (scheduledBars.has(msg.fromBar)) break;
        const buf = audioCtx.createBuffer(2, msg.L.length, msg.sampleRate || 48000);
        buf.copyToChannel(msg.L, 0);
        buf.copyToChannel(msg.R, 1);
        const src = audioCtx.createBufferSource();
        src.buffer = buf;
        src.connect(liveInput(audioCtx, masterGain, msg.mastering));
        if (msg.fromBar === 0 && scheduledBars.size === 0 && anchorTime + msg.fromSeconds < audioCtx.currentTime + 0.015) {
          anchorTime = audioCtx.currentTime + 0.03 - msg.fromSeconds;
        }
        const when = anchorTime + msg.fromSeconds;
        const now = audioCtx.currentTime;
        if (when >= now - 0.005) src.start(Math.max(now, when));
        else if (now - when < buf.duration - 0.01) src.start(now, now - when);
        else break;
        scheduledBars.add(msg.fromBar);
        activeSources.set(src, { fromBar: msg.fromBar });
        src.onended = () => activeSources.delete(src);
        break;
      }
      case 'error': {
        runtimeErrors.push(msg.message || 'Worker error');
        const card = cards.get(msg.id || playingCardId);
        if (card) {
          card.errEl.textContent = msg.message || 'Evaluation error';
          card.errEl.hidden = false;
        }
        if (msg.id === playingCardId) stopPlaying();
        break;
      }
    }
  };

  // ---------- Mount Interactive Playable Cards ----------
  for (const blk of BLOCKS) {
    const mount = document.querySelector('.playable-mount[data-block-id="' + blk.id + '"]');
    if (!mount) continue;

    const root = document.createElement('section');
    root.className = 'playable-card';
    root.dataset.blockId = blk.id;

    const head = document.createElement('div');
    head.className = 'p-head';

    const playBtn = document.createElement('button');
    playBtn.type = 'button';
    playBtn.className = 'p-play';
    playBtn.textContent = '▶ PLAY';

    const titleEl = document.createElement('span');
    titleEl.className = 'p-title mono';
    titleEl.textContent = blk.title;

    const metaEl = document.createElement('span');
    metaEl.className = 'p-meta mono';
    metaEl.textContent = 'LOADING…';

    const sp = document.createElement('div');
    sp.className = 'spacer';

    const vizTabs = document.createElement('div');
    vizTabs.className = 'p-viz-tabs';
    for (const [mKey, mLabel] of [['punch', 'PUNCH'], ['roll', 'ROLL'], ['cycle', 'CYCLE'], ['scope', 'SCOPE']]) {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.viz = mKey;
      b.textContent = mLabel;
      b.setAttribute('aria-pressed', String(mKey === blk.viz));
      vizTabs.appendChild(b);
    }

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'p-btn-sm';
    resetBtn.textContent = 'RESET';

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'p-btn-sm';
    openBtn.textContent = 'STUDIO ↗';

    head.append(playBtn, titleEl, metaEl, sp, vizTabs, resetBtn, openBtn);

    const deckEl = document.createElement('div');
    deckEl.className = 'p-deck';
    const linesEl = document.createElement('div');
    linesEl.className = 'p-lines mono';
    const stage = document.createElement('div');
    stage.className = 'p-stage';
    const overlay = document.createElement('pre');
    overlay.className = 'p-overlay';
    overlay.setAttribute('aria-hidden', 'true');
    const editor = document.createElement('textarea');
    editor.className = 'p-editor';
    editor.spellcheck = false;
    editor.value = blk.code;
    editor.setAttribute('aria-label', blk.title + ' code');
    stage.append(overlay, editor);
    deckEl.append(linesEl, stage);

    const errEl = document.createElement('div');
    errEl.className = 'p-err mono';
    errEl.hidden = true;

    const vizWrap = document.createElement('div');
    vizWrap.className = 'p-viz-wrap';
    const canvas = document.createElement('canvas');
    canvas.className = 'p-canvas';
    vizWrap.appendChild(canvas);

    root.append(head, deckEl, errEl, vizWrap);
    mount.replaceWith(root);

    const card = {
      id: blk.id,
      initialCode: blk.code,
      vizMode: blk.viz,
      root,
      playBtn,
      metaEl,
      deckEl,
      linesEl,
      overlay,
      editor,
      errEl,
      vizWrap,
      canvas,
      meta: null,
      events: [],
      previewed: false,
      partColorIdx: new Map(),
      cachedSrc: '',
      cachedTokens: [],
      lastFlashSig: '',
      debounceTimer: null,
    };
    cards.set(blk.id, card);
    renderCardOverlay(card, []);

    editor.addEventListener('scroll', () => {
      overlay.scrollTop = editor.scrollTop;
      overlay.scrollLeft = editor.scrollLeft;
      linesEl.scrollTop = editor.scrollTop;
    });
    editor.addEventListener('input', () => {
      card.lastFlashSig = '';
      renderCardOverlay(card, []);
      clearTimeout(card.debounceTimer);
      card.debounceTimer = setTimeout(() => queuePreview(card), 320);
    });
    editor.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        startCard(card);
      }
    });

    playBtn.addEventListener('click', () => {
      if (playingCardId === card.id) stopPlaying();
      else startCard(card);
    });
    vizTabs.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-viz]');
      if (!btn) return;
      card.vizMode = btn.dataset.viz;
      for (const b of vizTabs.querySelectorAll('button')) {
        b.setAttribute('aria-pressed', String(b === btn));
      }
      drawCard(card);
    });
    resetBtn.addEventListener('click', () => {
      editor.value = card.initialCode;
      card.lastFlashSig = '';
      renderCardOverlay(card, []);
      queuePreview(card);
      if (playingCardId === card.id) startCard(card);
    });
    openBtn.addEventListener('click', () => {
      try { sessionStorage.setItem('foley.studio.openCode', editor.value); } catch {}
      window.location.href = '/';
    });

    queuePreview(card);
  }

  // ---------- 60fps Animation Loop for Active Playing Card ----------
  function tick() {
    if (playingCardId && cards.has(playingCardId)) {
      const card = cards.get(playingCardId);
      if (audioCtx && card.meta) {
        currentBar = Math.max(0, barOfTime(card.meta, audioCtx.currentTime - anchorTime));
      }
      const flashes = [];
      for (const ev of card.events || []) {
        const win = Math.max(0.05, Math.min(ev.dur || 0.14, 0.28));
        if (currentBar >= ev.bar && currentBar < ev.bar + win && Array.isArray(ev.src) && ev.src.length === 2) {
          flashes.push({ s: ev.src[0], e: ev.src[1], ci: card.partColorIdx.get(ev.part) ?? 0 });
        }
      }
      const sig = flashes.map((f) => f.s + ':' + f.e + ':' + f.ci).join(',');
      if (sig !== card.lastFlashSig) {
        card.lastFlashSig = sig;
        renderCardOverlay(card, flashes);
      }
      drawCard(card);
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);

  window.addEventListener('resize', () => {
    for (const c of cards.values()) drawCard(c);
  });

  window.__DOCS__ = {
    getState: () => {
      let previewedCount = 0;
      for (const c of cards.values()) if (c.previewed) previewedCount++;
      return {
        cardsCount: cards.size,
        previewedCount,
        playingId: playingCardId,
        theme,
        errors: [...runtimeErrors],
      };
    },
    stopAll: stopPlaying,
  };
})();
</script>
</body>
</html>`;
}

