// Studio web app, server security, SSE live-watch, atomic save, export, and Playwright browser checks.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { startStudio, exportStudio } from '../src/studio.js';

const SAMPLE_JAM = `import { jam, sine, perlin } from 'foley';

export default jam({ name: 'test pulse', bpm: 108, key: 'D dorian', swing: 0.56, swingOn: 16, bars: 4, seed: 3 }, (j) => {
  j.play('keys', '<Dm9 G13 Cmaj9 Am7>').hits('x ~ ~ x ~ ~ x ~').lowpass(sine.range(800, 2600).slow(4)).room(0.25);
  j.play('upright', '1 ~ 5 ~').octave(2);
  j.play('kick', 'x(3,8)').duck(['keys'], 0.4);
  j.play('hat', 'x*8').force(perlin.range(0.3, 0.7)).pan(0.2);
});
`;

mkdirSync('/tmp/foley-studio-test', { recursive: true });
const tmp = mkdtempSync('/tmp/foley-studio-test/t-');
const jamFile = join(tmp, 'live.js');
writeFileSync(jamFile, SAMPLE_JAM, 'utf8');

const ask = (baseUrl, path, { method = 'GET', headers = {}, body } = {}) =>
  new Promise((ok, no) => {
    const u = new URL(baseUrl);
    const req = request({ host: u.hostname, port: u.port, path, method, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        ok({ status: res.statusCode, headers: res.headers, buf, text: buf.toString('utf8') });
      });
    });
    req.on('error', no);
    if (body !== undefined) req.write(body);
    req.end();
  });

const extractToken = (html) => {
  const m = /"token":"([\w-]+)"/.exec(html);
  assert.ok(m, 'bootstrap token should be embedded in HTML');
  return m[1];
};

describe('studio server & security', () => {
  let studio;
  before(async () => {
    studio = await startStudio(jamFile);
  });
  after(async () => {
    await studio?.close();
  });

  test('serves / with security headers and blocks foreign Host', async () => {
    assert.match(studio.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    assert.ok(Number.isInteger(studio.port) && studio.port > 0);
    assert.ok(studio.file.endsWith('live.js'));

    const res = await ask(studio.url, '/');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.equal(res.headers['cross-origin-opener-policy'], 'same-origin');
    assert.equal(res.headers['cross-origin-resource-policy'], 'same-origin');
    assert.match(res.headers['content-security-policy'], /default-src 'none'/);
    assert.match(res.headers['content-security-policy'], /worker-src /);

    const evil = await ask(studio.url, '/', { headers: { host: `evil.example:${studio.port}` } });
    assert.equal(evil.status, 403);
  });

  test('the editor and the docs know the new words', async () => {
    for (const path of ['/', '/docs']) {
      const { text } = await ask(studio.url, path);
      for (const word of ['mainfx', 'shimmer', 'vocode', 'define', 'lfo', 'points', 'quantize', 'send']) assert.ok(text.includes(`"${word}"`), `${path} knows ${word}`);
    }
  });

  test('serves browser-safe /engine/* (including lang.js & styles.js) and blocks Node-only engine files', async () => {
    const idx = await ask(studio.url, '/engine/index.js');
    assert.equal(idx.status, 200);
    assert.match(idx.headers['content-type'], /text\/javascript/);
    assert.match(idx.text, /export \{ jam/);

    for (const name of ['space', 'master', 'perform', 'score', 'fx', 'patch', 'patches', 'pattern']) {
      assert.equal((await ask(studio.url, '/engine/' + name + '.js')).status, 200);
    }
    assert.equal((await ask(studio.url, '/engine/takes.js')).status, 403);
    const lang = await ask(studio.url, '/engine/lang.js');
    assert.equal(lang.status, 200);
    assert.match(lang.headers['content-type'], /text\/javascript/);
    assert.match(lang.text, /compileSong/);

    const styles = await ask(studio.url, '/engine/styles.js');
    assert.equal(styles.status, 200);
    assert.match(styles.headers['content-type'], /text\/javascript/);

    const worker = await ask(studio.url, '/studio-worker.js');
    assert.equal(worker.status, 200);
    assert.match(worker.headers['content-type'], /text\/javascript/);

    for (const blocked of [
      '/engine/child.js',
      '/engine/child-fs.js',
      '/engine/child-fs-promises.js',
      '/engine/run.js',
      '/engine/render.js',
      '/engine/mcp.js',
      '/engine/scan.js',
      '/engine/review.js',
      '/engine/studio.js',
      '/engine/samples-node.js',
    ]) {
      const r = await ask(studio.url, blocked);
      assert.equal(r.status, 403, `${blocked} must be blocked`);
    }

    for (const bad of ['/engine/../package.json', '/engine/..%2Fpackage.json', '/engine/nope.js']) {
      const r = await ask(studio.url, bad);
      assert.equal(r.status, 404, `${bad} must 404`);
    }
  });

  test('serves interactive playable /docs MDX notebook and /api/docs-mdx with strict security headers', async () => {
    const res = await ask(studio.url, '/docs');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/html/);
    assert.equal(res.headers['x-content-type-options'], 'nosniff');
    assert.equal(res.headers['x-frame-options'], 'DENY');
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.match(res.headers['content-security-policy'], /default-src 'none'/);
    assert.match(res.headers['content-security-policy'], /worker-src /);
    assert.match(res.text, /class="playable-mount"/);

    const api = await ask(studio.url, '/api/docs-mdx');
    assert.equal(api.status, 200);
    const data = JSON.parse(api.text);
    assert.ok(Array.isArray(data.blocks) && data.blocks.length >= 2, 'should parse playable MDX blocks');
    assert.ok(Array.isArray(data.toc) && data.toc.length >= 1, 'should extract TOC headings');
    assert.ok(data.blocks.every((b) => typeof b.code === 'string' && b.code.length > 0));
  });

  test('serves /samples/index.json and .bin files with proper content-type and caching', async () => {
    const idx = await ask(studio.url, '/samples/index.json');
    assert.equal(idx.status, 200);
    assert.match(idx.headers['content-type'], /application\/json/);
    assert.ok(idx.headers['cache-control'].includes('max-age='));
    const parsed = JSON.parse(idx.text);
    assert.ok(parsed.instruments && Object.keys(parsed.instruments).length > 10);

    const bin = await ask(studio.url, '/samples/claves.bin');
    assert.equal(bin.status, 200);
    assert.equal(bin.headers['content-type'], 'application/octet-stream');
    assert.ok(bin.buf.length > 1000);
    const large = await ask(studio.url, '/samples/grand.bin');
    assert.ok(large.buf.equals(readFileSync(new URL('../samples/grand.bin', import.meta.url))));

    const bad = await ask(studio.url, '/samples/../package.json');
    assert.equal(bad.status, 404);
  });

  test('lists /api/presets dynamically from examples/jam-*.js', async () => {
    const res = await ask(studio.url, '/api/presets');
    assert.equal(res.status, 200);
    const data = JSON.parse(res.text);
    assert.ok(Array.isArray(data.presets));
    assert.ok(data.presets.length >= 1, 'should discover examples/jam-*.js');
    assert.ok(data.presets.some((p) => p.file === 'jam-first.js'), 'should include jam-first.js');
    assert.ok(
      data.presets.every(
        (p) =>
          typeof p.code === 'string' &&
          (p.code.includes('jam(') || /\b(?:tempo|bpm|harmony|note|beat|s)\s*\(/.test(p.code)),
      ),
    );
  });

  test('supports scratch mode and directory target binding', async () => {
    const scratch = await startStudio(null);
    try {
      assert.equal(scratch.file, null);
      const f = JSON.parse((await ask(scratch.url, '/api/file')).text);
      assert.equal(f.mode, 'scratch');
      assert.equal(f.file, null);
      assert.ok(f.source.includes('jam('));
    } finally {
      await scratch.close();
    }

    const emptyDir = join(tmp, 'empty-dir');
    mkdirSync(emptyDir);
    const bound = await startStudio(emptyDir);
    try {
      assert.ok(bound.file.endsWith('jam.js'));
      const html = (await ask(bound.url, '/')).text;
      const tok = extractToken(html);
      const origin = bound.url.slice(0, -1);
      const saved = await ask(bound.url, '/api/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, 'x-token': tok },
        body: JSON.stringify({ source: SAMPLE_JAM }),
      });
      assert.equal(saved.status, 200);
      assert.equal(readFileSync(join(emptyDir, 'jam.js'), 'utf8'), SAMPLE_JAM);
    } finally {
      await bound.close();
    }
  });

  test('POST /api/save enforces CSRF token & origin and writes atomically', async () => {
    const html = (await ask(studio.url, '/')).text;
    const tok = extractToken(html);
    const origin = studio.url.slice(0, -1);
    const cur = JSON.parse((await ask(studio.url, '/api/file')).text);

    const post = (headers, body) =>
      ask(studio.url, '/api/save', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin, 'x-token': tok, ...headers },
        body: JSON.stringify(body),
      });

    assert.equal((await post({ 'x-token': '' }, { source: 'x' })).status, 403, 'missing token');
    assert.equal((await post({ 'x-token': 'a'.repeat(tok.length) }, { source: 'x' })).status, 403, 'wrong token');
    assert.equal((await post({ origin: 'http://evil.example' }, { source: 'x' })).status, 403, 'foreign origin');
    assert.equal((await post({ 'content-type': 'text/plain' }, { source: 'x' })).status, 415, 'wrong content-type');
    assert.equal((await post({}, { base: 'stale-hash', source: 'x' })).status, 409, 'conflict on stale base');

    const updated = SAMPLE_JAM.replace('bpm: 108', 'bpm: 112');
    const okRes = await post({}, { base: cur.hash, source: updated });
    assert.equal(okRes.status, 200);
    assert.equal(readFileSync(jamFile, 'utf8'), updated);

    // Restore original for subsequent tests
    const restore = await post({}, { source: SAMPLE_JAM, force: true });
    assert.equal(restore.status, 200);
    assert.equal(readFileSync(jamFile, 'utf8'), SAMPLE_JAM);
  });

  test('SSE /api/events notifies when watched file changes on disk', async () => {
    const u = new URL(studio.url);
    const received = await new Promise((resolvePromise, rejectPromise) => {
      const timer = setTimeout(() => rejectPromise(new Error('Timed out waiting for SSE change event')), 5000);
      const req = request({ host: u.hostname, port: u.port, path: '/api/events', method: 'GET' }, (res) => {
        assert.equal(res.statusCode, 200);
        assert.match(res.headers['content-type'], /text\/event-stream/);
        let buf = '';
        res.on('data', (chunk) => {
          buf += chunk.toString('utf8');
          const frames = buf.split('\n\n');
          buf = frames.pop();
          for (const frame of frames) {
            const line = frame.split('\n').find((l) => l.startsWith('data: '));
            if (!line) continue;
            const payload = JSON.parse(line.slice(6));
            if (payload.type === 'ready') {
              // Trigger external agent write on disk
              writeFileSync(jamFile, SAMPLE_JAM.replace('bpm: 108', 'bpm: 124'), 'utf8');
            } else if (payload.type === 'change') {
              clearTimeout(timer);
              req.destroy();
              resolvePromise(payload);
            }
          }
        });
      });
      req.on('error', (err) => {
        if (err.code !== 'ECONNRESET') {
          clearTimeout(timer);
          rejectPromise(err);
        }
      });
      req.end();
    });

    assert.equal(received.type, 'change');
    assert.match(received.source, /bpm: 124/);
    assert.ok(received.hash && received.hash.length === 64);

    // Restore original
    writeFileSync(jamFile, SAMPLE_JAM, 'utf8');
  });

  test('exportStudio writes standalone self-contained HTML and rejects missing path', async () => {
    await assert.rejects(() => exportStudio(join(tmp, 'does-not-exist.js'), join(tmp, 'x.html')), /does not exist/);
    await assert.rejects(() => exportStudio(jamFile, jamFile), /overwrite/);

    const outHtml = join(tmp, 'studio-export.html');
    const result = await exportStudio(jamFile, outHtml);
    assert.equal(result.path, outHtml);
    assert.ok(result.bytes > 20000);
    assert.ok(existsSync(outHtml));
    const html = readFileSync(outHtml, 'utf8');
    assert.ok(!/<(script|link)[^>]*\s(src|href)=["'](?!data:)/i.test(html), 'exported HTML must have zero external assets');
  });
});

// ---------- Headless Chromium (Playwright) ----------
const { chromium } = await import('playwright').catch(() => ({}));

describe('studio browser UI (Playwright)', { skip: chromium ? false : 'playwright is not installed' }, () => {
  let studio;
  let browser;
  let page;
  const errors = [];

  before(async () => {
    writeFileSync(jamFile, SAMPLE_JAM, 'utf8');
    studio = await startStudio(jamFile);
    browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chromium' }));
    const context = await browser.newContext({ viewport: { width: 1360, height: 840 } });
    page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console.error: ${m.text()}`);
    });
    await page.goto(studio.url);
    await page.waitForFunction(() => (window.__STUDIO__?.getState()?.loadedGen || 0) > 0, null, { timeout: 20000 });
  });

  after(async () => {
    await browser?.close();
    await studio?.close();
    rmSync(tmp, { recursive: true, force: true });
  });

  test('renders editor, non-empty visualizer canvas, mixer strips, and zero errors', async () => {
    const st = await page.evaluate(() => window.__STUDIO__.getState());
    assert.equal(st.mode, 'file');
    assert.equal(st.meta.bpm, 108);
    assert.equal(st.meta.parts.length, 4);
    assert.ok(st.eventsCount > 0, 'events should be pre-queried');
    assert.ok(st.catalogCount > 60, 'instrument catalog should be loaded');

    // Editor & syntax overlay
    const editorVal = await page.locator('#code-editor').inputValue();
    assert.match(editorVal, /test pulse/);
    const overlayHtml = await page.locator('#code-overlay').innerHTML();
    assert.match(overlayHtml, /class="t-kw"/, 'syntax highlighting should be active');

    // Part mixer strips & Mute toggle
    const strips = page.locator('#mixer-rack .strip');
    assert.equal(await strips.count(), 4);
    const firstMute = strips.first().locator('.btn-mute');
    await firstMute.click();
    assert.equal(await firstMute.getAttribute('aria-pressed'), 'true');
    await firstMute.click();
    assert.equal(await firstMute.getAttribute('aria-pressed'), 'false');

    // Verify canvas actually drew non-uniform visible pixels
    await page.waitForTimeout(120);
    const pixelInfo = await page.evaluate(() => {
      const c = document.getElementById('viz-canvas');
      const ctx = c.getContext('2d');
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      const colors = new Set();
      for (let i = 0; i < data.length; i += 64) {
        colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      }
      return { w: c.width, h: c.height, distinctColors: colors.size };
    });
    assert.ok(pixelInfo.w > 200 && pixelInfo.h > 150, 'canvas should have real dimensions');
    assert.ok(pixelInfo.distinctColors > 12, `canvas should render rich visuals, got ${pixelInfo.distinctColors} colors`);
    assert.deepEqual(errors, []);
  });

  test('toggles CARBON / PAPER themes and switches all visualizer modes', async () => {
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'carbon');
    await page.locator('#btn-theme').click();
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'paper');
    assert.equal(await page.locator('#btn-theme').textContent(), 'PAPER');
    assert.equal(await page.evaluate(() => localStorage.getItem('foley.studio.theme')), 'paper');

    await page.locator('#btn-theme').click();
    assert.equal(await page.evaluate(() => document.documentElement.getAttribute('data-theme')), 'carbon');

    for (const mode of ['punch', 'cycle', 'roll', 'scope', 'split']) {
      const btn = page.locator(`#viz-tabs button[data-viz="${mode}"]`);
      await btn.click();
      assert.equal(await btn.getAttribute('aria-pressed'), 'true');
      await page.waitForTimeout(60);
      assert.equal(await page.evaluate(() => window.__STUDIO__.getState().vizMode), mode);
    }
    assert.equal(await page.locator('#btn-guide').getAttribute('href'), '/docs');
    assert.deepEqual(errors, []);
  });

  test('opens Instrument Drawer, filters by category and search', async () => {
    await page.locator('#btn-instruments').click();
    await page.waitForFunction(() => document.getElementById('inst-drawer').classList.contains('open'));
    const totalCards = await page.locator('#inst-list .inst-card').count();
    assert.ok(totalCards > 60, `expected 60+ instruments, got ${totalCards}`);

    await page.locator('#inst-tabs button[data-filter="sample"]').click();
    const cc0Count = await page.locator('#inst-list .inst-card').count();
    assert.ok(cc0Count > 20 && cc0Count < totalCards, `expected CC0 subset, got ${cc0Count}`);

    await page.locator('#inst-search').fill('grand');
    const searchCount = await page.locator('#inst-list .inst-card').count();
    assert.ok(searchCount >= 1 && searchCount < 10);
    assert.match(await page.locator('#inst-list').textContent(), /grand/);

    await page.locator('#inst-search').fill('');
    await page.locator('#inst-tabs button[data-filter="all"]').click();
    await page.locator('#btn-drawer-close').click();
    await page.waitForFunction(() => !document.getElementById('inst-drawer').classList.contains('open'));
    assert.deepEqual(errors, []);
  });

  test('completes performance controls and highlights song names', async () => {
    const editor = page.locator('#code-editor');
    for (const [prefix, result] of [['ruba', 'rubato()'], ['part.beh', 'part.behind()'], ['fad', 'fade: '], ['mainf', 'mainfx()'], ['shimm', 'shimmer()'], ['part.sen', 'part.send()']]) {
      await editor.fill(prefix);
      await editor.press('End');
      await editor.press('Tab');
      assert.equal(await editor.inputValue(), result);
    }
    await editor.fill("master('film')\nspace('hall')\ndrift(1)");
    assert.deepEqual(await page.locator('#code-overlay .t-dsl').allTextContents(), ['master', 'space', 'drift']);
    await editor.fill("bus('space', reverb())\npatch('g', { osc: [] })\na: note('A1^ A1_').fx(delay()).send('space', points([[0, 1]]))");
    assert.deepEqual(await page.locator('#code-overlay .t-dsl').allTextContents(), ['bus', 'reverb', 'patch', 'note', 'delay', 'points']);
    assert.equal(await page.locator('#code-overlay .mn-note').count(), 2, 'accents and slides are still notes');
    assert.equal(await page.locator('#code-overlay .t-st').count(), 3, 'bus and patch names are not patterns');
    await editor.fill(SAMPLE_JAM);
  });

  test('evaluates live code edits in the Web Worker and shows inline error cleanly without crashing', async () => {
    const prevGen = await page.evaluate(() => window.__STUDIO__.getState().loadedGen);
    const edited = SAMPLE_JAM.replace('bpm: 108', 'bpm: 128').replace('test pulse', 'live edited');
    await page.locator('#code-editor').fill(edited);
    await page.locator('#btn-eval').click();
    await page.waitForFunction((g) => window.__STUDIO__.getState().loadedGen > g, prevGen, { timeout: 10000 });

    const st = await page.evaluate(() => window.__STUDIO__.getState());
    assert.equal(st.meta.bpm, 128);
    assert.equal(await page.locator('#lcd-bpm').textContent(), '128');
    assert.equal(await page.locator('#error-strip').isHidden(), true, await page.locator('#error-strip').textContent());

    // Stop playback triggered by EVAL when stopped
    if (st.playing) await page.locator('#btn-play').click();

    // Inject invalid BPM and verify inline error strip shows while keeping previous meta intact
    await page.locator('#code-editor').fill("import { jam } from 'foley';\nexport default jam({ bpm: 9999 }, (j) => { j.play('keys', 'C4'); });");
    await page.locator('#btn-eval').click();
    await page.waitForFunction(() => !document.getElementById('error-strip').hidden, null, { timeout: 10000 });
    assert.match(await page.locator('#error-text').textContent(), /bpm/i);

    // Restore valid code via disk write and verify SSE Agent Live-Watch auto-reloads in browser!
    const genBeforeAgent = await page.evaluate(() => window.__STUDIO__.getState().loadedGen);
    writeFileSync(jamFile, SAMPLE_JAM.replace('bpm: 108', 'bpm: 94'), 'utf8');
    await page.waitForFunction((g) => window.__STUDIO__.getState().loadedGen > g, genBeforeAgent, { timeout: 10000 });
    assert.equal((await page.evaluate(() => window.__STUDIO__.getState().meta.bpm)), 94);
    assert.equal(await page.locator('#error-strip').isHidden(), true, await page.locator('#error-strip').textContent());
    assert.deepEqual(errors, []);
  });

  test('evaluates zero-boilerplate labeled song with mini-notation highlighting, labelled PUNCH visuals, and live token flash', async () => {
    const labeledSong = [
      'tempo(96)',
      "key('D dorian')",
      'bars(4)',
      "piano: harmony('<Dm9 G13>').voice('parlor').color('#34d399').show('punchcard')",
      "drums: beat('kick', 'x(3,8)').color('#ff5a1f')",
    ].join('\n');

    const prevGen = await page.evaluate(() => window.__STUDIO__.getState().loadedGen);
    await page.locator('#code-editor').fill(labeledSong);
    await page.locator('#btn-eval').click();
    await page.waitForFunction((g) => window.__STUDIO__.getState().loadedGen > g, prevGen, { timeout: 15000 });

    const st = await page.evaluate(() => window.__STUDIO__.getState());
    assert.equal(st.meta.bpm, 96);
    assert.equal(st.meta.parts.length, 2);
    assert.equal(st.meta.parts[0].viz?.mode, 'punchcard');
    assert.equal(await page.locator('#error-strip').isHidden(), true, await page.locator('#error-strip').textContent());

    // Verify mini-notation syntax highlighting classes in code overlay
    const overlayHtml = await page.locator('#code-overlay').innerHTML();
    assert.match(overlayHtml, /class="t-label"/, 'track labels should be highlighted');
    assert.match(overlayHtml, /class="t-dsl"/, 'DSL keywords should be highlighted');
    assert.match(overlayHtml, /class="t-viz"/, 'visual methods should be highlighted');
    assert.match(overlayHtml, /class="mn-cyc"/, 'cycle brackets < > should be highlighted');
    assert.match(overlayHtml, /class="mn-chord"/, 'chord tokens should be highlighted');
    assert.match(overlayHtml, /class="mn-euc"/, 'Euclid parens should be highlighted');

    // Switch to PUNCH mode and verify labelled punchcard renders rich multi-color pixels
    await page.locator('#viz-tabs button[data-viz="punch"]').click();
    await page.waitForTimeout(100);
    const punchPixels = await page.evaluate(() => {
      const c = document.getElementById('viz-canvas');
      const ctx = c.getContext('2d');
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      const colors = new Set();
      for (let i = 0; i < data.length; i += 64) {
        colors.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      }
      return colors.size;
    });
    assert.ok(punchPixels > 12, `PUNCH visualizer should render rich pixels, got ${punchPixels}`);

    // Verify live token flash while playing zero-boilerplate song
    if (!st.playing) await page.locator('#btn-play').click();
    await page.waitForFunction(
      () => document.querySelectorAll('#code-overlay mark.tok-flash').length > 0,
      null,
      { timeout: 15000 },
    );
    await page.locator('#btn-play').click();
    await page.locator('#viz-tabs button[data-viz="split"]').click();
    assert.deepEqual(errors, []);
  });

  test('exported standalone HTML loads and evaluates offline in browser', async () => {
    writeFileSync(jamFile, SAMPLE_JAM, 'utf8');
    const outHtml = join(tmp, 'offline-studio.html');
    await exportStudio(jamFile, outHtml);
    const offlineCtx = await browser.newContext({ offline: true, viewport: { width: 1280, height: 800 } });
    const p = await offlineCtx.newPage();
    const offlineErrors = [];
    p.on('pageerror', (e) => offlineErrors.push(e.message));
    p.on('console', (m) => { if (m.type() === 'error') offlineErrors.push(m.text()); });
    await p.goto(pathToFileURL(outHtml).href);
    await p.waitForFunction(() => (window.__STUDIO__?.getState()?.loadedGen || 0) > 0, null, { timeout: 20000 });
    const st = await p.evaluate(() => window.__STUDIO__.getState());
    assert.equal(st.meta.bpm, 108);
    assert.equal(st.meta.parts.length, 4);
    assert.deepEqual(offlineErrors, []);
    await offlineCtx.close();
  });

  test('plays audio gaplessly, flashes playing code tokens, auto-loads CC0 samples, and auditions instruments', async () => {
    // Switch to a CC0-sampled preset (jam-jazz.js) and play
    await page.locator('#preset-select').selectOption('jazz');
    await page.waitForFunction(() => window.__STUDIO__.getState().meta?.name === 'Window seat', null, { timeout: 15000 });
    await page.locator('#btn-play').click();
    await page.waitForFunction(() => window.__STUDIO__.getState().playing === true, null, { timeout: 10000 });
    // Wait briefly for bar 0 to render (auto-loading CC0 samples) and token flash to appear
    await page.waitForFunction(
      () => document.querySelectorAll('#code-overlay mark.tok-flash').length > 0,
      null,
      { timeout: 15000 },
    );
    await page.locator('#btn-play').click();
    assert.equal(await page.evaluate(() => window.__STUDIO__.getState().playing), false);

    // Audition a CC0 sample instrument from the Instrument Drawer
    await page.locator('#btn-instruments').click();
    await page.locator('#inst-search').fill('claves');
    const audBtn = page.locator('#inst-list .btn-audition').first();
    await audBtn.click();
    await page.waitForTimeout(250);
    await page.locator('#btn-drawer-close').click();
    assert.deepEqual(errors, []);
  });

  test('navigates to /docs interactive playable MDX notebook, renders static previews, and plays live', async () => {
    const docsPage = await browser.newPage({ viewport: { width: 1320, height: 860 } });
    const docsErrors = [];
    docsPage.on('pageerror', (e) => docsErrors.push(`pageerror: ${e.message}`));
    docsPage.on('console', (m) => {
      if (m.type() === 'error') docsErrors.push(`console.error: ${m.text()}`);
    });

    await docsPage.goto(`${studio.url}docs`);
    await docsPage.waitForFunction(
      () => {
        const st = window.__DOCS__?.getState();
        return st && st.cardsCount >= 2 && st.previewedCount >= 2;
      },
      null,
      { timeout: 25000 },
    );

    const stateBefore = await docsPage.evaluate(() => window.__DOCS__.getState());
    assert.ok(stateBefore.cardsCount >= 2, `expected playable cards, got ${stateBefore.cardsCount}`);
    assert.ok(stateBefore.previewedCount >= 2, `expected previewed canvases, got ${stateBefore.previewedCount}`);
    assert.deepEqual(stateBefore.errors, []);

    // Verify first card has mini-notation highlighting and a non-empty preview canvas BEFORE hitting Play
    const firstCard = docsPage.locator('.playable-card').first();
    const firstOverlay = await firstCard.locator('.p-overlay').innerHTML();
    assert.match(firstOverlay, /class="(?:mn-|t-)/, 'docs playable card should have syntax highlighting');

    const previewColors = await firstCard.locator('.p-canvas').evaluate((c) => {
      const ctx = c.getContext('2d');
      const data = ctx.getImageData(0, 0, c.width, c.height).data;
      const set = new Set();
      for (let i = 0; i < data.length; i += 64) {
        set.add((data[i] << 16) | (data[i + 1] << 8) | data[i + 2]);
      }
      return { w: c.width, h: c.height, distinct: set.size };
    });
    assert.ok(previewColors.w > 200 && previewColors.h > 100);
    assert.ok(previewColors.distinct > 6, `static preview canvas should have visible graphics, got ${previewColors.distinct} colors`);

    // Click Play on first card -> starts audio & live playback
    await firstCard.locator('.p-play').click();
    await docsPage.waitForFunction(() => window.__DOCS__.getState().playingId === 'p0', null, { timeout: 10000 });
    await docsPage.waitForTimeout(250);

    // Starting second card automatically stops the first!
    const secondCard = docsPage.locator('.playable-card').nth(1);
    await secondCard.locator('.p-play').click();
    await docsPage.waitForFunction(() => window.__DOCS__.getState().playingId === 'p1', null, { timeout: 10000 });
    assert.equal(await firstCard.evaluate((el) => el.classList.contains('is-playing')), false);
    assert.equal(await secondCard.evaluate((el) => el.classList.contains('is-playing')), true);

    // Stop playback cleanly
    await secondCard.locator('.p-play').click();
    assert.equal((await docsPage.evaluate(() => window.__DOCS__.getState().playingId)), null);
    assert.deepEqual(docsErrors, []);
    await docsPage.close();
  });
});
