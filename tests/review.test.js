// Review page (phase 8): editCue(), the local server, the page in a headless browser, and the one-file export.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, symlinkSync, existsSync, readdirSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { editCue, countCues } from '../src/edit.js';
import { startReview, exportReview } from '../src/review.js';

// ---------- editCue ----------
const file = (cues) => `import { sound, scene } from 'foley';\nexport default scene({ video: 'clip.mp4' }, [\n${cues}\n]);\n`;

describe('editCue', () => {
  test('adds options to a cue that has none, and changes nothing else', () => {
    const src = file('  [1, a], // first\n  [2, b],');
    assert.equal(editCue(src, 1, { heavy: 0.4, gain: -3, mute: true }), file('  [1, a], // first\n  [2, b, { heavy: 0.4, gain: -3, mute: true }],'));
  });
  test('changes and removes options; neutral values are taken out', () => {
    const src = file('  [1, a, { gain: -6, pan: 0.2, bright: 0.5 }],');
    assert.equal(editCue(src, 0, { gain: -2 }), file('  [1, a, { gain: -2, pan: 0.2, bright: 0.5 }],'));
    assert.equal(editCue(src, 0, { pan: 0 }), file('  [1, a, { gain: -6, bright: 0.5 }],'));
    assert.equal(editCue(src, 0, { bright: null }), file('  [1, a, { gain: -6, pan: 0.2 }],'));
    assert.equal(editCue(src, 0, { gain: 0, pan: 0, bright: 0 }), file('  [1, a],'));
    assert.equal(editCue(file('  [1, a],'), 0, { gain: 0, long: 1, mute: false, take: 0 }), file('  [1, a],'));
    assert.equal(editCue(src, 0, { at: 1.25 }), file('  [1.25, a, { gain: -6, pan: 0.2, bright: 0.5 }],'));
    assert.equal(editCue(src, 0, { long: 1 }, { neutral: { long: 2 } }), file('  [1, a, { gain: -6, pan: 0.2, bright: 0.5, long: 1 }],'), 'a sound made long needs 1 written out');
  });
  test('keeps comments, strings, nested brackets and trailing commas', () => {
    const src = file(`  /* [9, x, { gain: 1 }] */\n  [0.5, sound('a ], [ b, {', (s) => { s.tone([90, 210], 1); }, { room: 0 }), {\n    name: 'x, } ]', // why, [so]\n    gain: -4, // quieter\n  }],\n  [2, make(\`t \${[1, 2].join(',')}\`, { q: /[\\]},]/ })], // last`);
    const out = editCue(src, 0, { gain: -8, soft: 0.3 });
    assert.equal(out, src.replace('gain: -4, // quieter', 'gain: -8, // quieter\n    soft: 0.3,'));
    assert.equal(editCue(src, 1, { take: 2 }), src.replace('/[\\]},]/ })]', '/[\\]},]/ }), { take: 2 }]'));
    const gone = editCue(src, 0, { gain: 0 });
    for (const kept of ['// why, [so]', '// quieter', "name: 'x, } ]'", '// last', '/* [9, x, { gain: 1 }] */']) assert.ok(gone.includes(kept), kept);
    assert.ok(!gone.includes('gain: -4'));
    assert.equal(countCues(gone), 2);
  });
  test('a time written as code keeps its meaning', () => {
    const src = file('  [T.door, a],\n  [T.door + 0.2, a],');
    assert.equal(editCue(src, 0, { at: 1.1 }, { was: 1 }), file('  [T.door + 0.1, a],\n  [T.door + 0.2, a],'));
    assert.equal(editCue(src, 1, { at: 1 }, { was: 1.2 }), file('  [T.door, a],\n  [T.door, a],'));
  });
  test('clear errors for a cue that is not there and for files it cannot read', () => {
    const src = file('  [1, a],\n  [2, b],');
    assert.throws(() => editCue(src, 2, { gain: 1 }), /no cue 3\. This file has 2/);
    assert.throws(() => editCue(src, -1, { gain: 1 }), /0 or more/);
    assert.throws(() => editCue(src, 0, { loud: 1 }), /no "loud".*Use: at, name/);
    assert.throws(() => editCue('export default 5;\n', 0, { gain: 1 }), /no "export default scene/);
    assert.throws(() => editCue("import { scene } from 'foley';\nexport default scene({}, times.map((t) => [t, a]));\n", 0, { gain: 1 }), /not written out as \[\[seconds, clip\]/);
    assert.throws(() => editCue(file('  ...more,\n  [1, a],'), 1, { gain: 1 }), /"\.\.\."/);
    assert.throws(() => editCue(file('  cue(1),'), 0, { gain: 1 }), /Cue 1 is not written out/);
    assert.throws(() => editCue(file("  [1, a, { name: 'open }],"), 0, { gain: 1 }), /line 3: a string is never closed/);
  });
});

// ---------- a small project: a 6 s video, music and four sounds ----------
const SOUND_JS = `import { sound, scene, music } from 'foley';

const door = sound('robot door', (s) => {
  s.tone([90, 210], 0.7, { wave: 'saw' }).low([500, 1600]).shape((u) => Math.sin(Math.PI * u) ** 0.6).gain(-9);
  s.ring('metal', { at: 0.7, pitch: 0.45, long: 0.5 }).gain(-4);
});
const drop = sound('water drop', (s) => { s.tone([700, 1700], 0.12, { at: 0.012 }).fade(0.002, 0.028); s.click(1500, 7000).gain(-14); });
const tap = sound('tap', (s) => { s.ring('wood'); s.click().gain(-6); });
const bed = music({ name: 'late jazz', bpm: 112, swing: 0.62, bars: 3 }, (m) => {
  m.chords('Gm9 | C13 | Fmaj9', { rhythm: 'x..x....' });
  m.bass('G2 Bb2 D3 B2 | C3 E3 G2 Gb2 | F2 - - -');
  m.drums({ ride: 'x.xxx.xx', kick: 'o...o...' });
});

export default scene({ video: 'clip.mp4' }, [
  [0, bed, { gain: -6 }],
  [1.2, door], // the door
  [2.5, drop],
  [2.62, drop, { gain: -4, pan: 0.4 }],
  [4.5, tap],
]);
`;
mkdirSync('/tmp/foley-review', { recursive: true });
const tmp = mkdtempSync('/tmp/foley-review/t-'), dir = join(tmp, 'project'), soundJs = join(dir, 'sound.js');
mkdirSync(dir); writeFileSync(soundJs, SOUND_JS);
execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '30', join(dir, 'clip.mp4')]);
writeFileSync(join(tmp, 'secret.js'), 'export default 1;\n'); writeFileSync(join(tmp, 'secret.mp4'), 'secret');
symlinkSync(join(tmp, 'secret.mp4'), join(dir, 'link.mp4'));
let review;
before(async () => { review = await startReview(dir); });
after(async () => { await review?.close(); rmSync(tmp, { recursive: true, force: true }); });

// ---------- the server ----------
const ask = (path, { method = 'GET', headers = {}, body } = {}) => new Promise((ok, no) => {
  const u = new URL(review.url), req = request({ host: u.hostname, port: u.port, path, method, headers }, (res) => { let text = ''; res.on('data', (c) => { text += c; }); res.on('end', () => ok({ status: res.statusCode, text, headers: res.headers })); });
  req.on('error', no); req.end(body);
});
const token = async () => /"token":"([\w-]+)"/.exec((await ask('/')).text)[1];
const sourceNow = () => readFileSync(soundJs, 'utf8');

describe('review server', () => {
  test('listens on this computer only', async () => {
    assert.match(review.url, /^http:\/\/127\.0\.0\.1:\d+\/$/);
    const port = +new URL(review.url).port, outside = Object.values(networkInterfaces()).flat().filter((a) => a.family === 'IPv4' && !a.internal).map((a) => a.address);
    for (const host of [...outside, '::1']) {
      const reached = await new Promise((ok) => { const s = connect({ host, port }, () => { s.destroy(); ok(true); }); s.on('error', () => ok(false)); s.setTimeout(1500, () => { s.destroy(); ok(false); }); });
      assert.equal(reached, false, `${host} should not reach the server`);
    }
    assert.equal((await ask('/', { headers: { host: `evil.example:${port}` } })).status, 403);
  });
  test('refuses paths outside the project', async () => {
    assert.equal((await ask('/media?f=clip.mp4')).status, 200);
    for (const f of ['../secret.mp4', '..%2Fsecret.mp4', encodeURIComponent(join(tmp, 'secret.mp4')), 'link.mp4']) assert.equal((await ask(`/media?f=${f}`)).status, 403, f);
    for (const p of ['/project/../secret.js', '/project/..%2Fsecret.js', '/project/%2e%2e/secret.js', '/engine/../../package.json', '/engine/..%2F..%2Fpackage.json', '/../secret.js', '/secret.js']) assert.equal((await ask(p)).status, 404, p);
    writeFileSync(soundJs, `import x from '../secret.js';\n${SOUND_JS}`);
    try {
      const state = JSON.parse((await ask('/state')).text);
      assert.match(state.error, /outside the project folder/);
      assert.equal((await ask('/project/sound.js')).status, 404);
    } finally { writeFileSync(soundJs, SOUND_JS); }
  });
  test('writes only with its token, from its own page, over the version it read', async () => {
    const origin = review.url.slice(0, -1), t = await token(), { hash } = JSON.parse((await ask('/state')).text);
    const post = (headers, body = { base: hash, source: '// taken over\n' }) => ask('/save', { method: 'POST', headers: { 'content-type': 'application/json', origin, 'x-token': t, ...headers }, body: JSON.stringify(body) });
    for (const [why, headers, status] of [['no token', { 'x-token': '' }, 403], ['wrong token', { 'x-token': 'x'.repeat(t.length) }, 403], ['another site', { origin: 'http://evil.example' }, 403], ['a form post', { 'content-type': 'text/plain' }, 415]]) assert.equal((await post(headers)).status, status, why);
    assert.equal((await post({}, { base: 'old', source: 'x' })).status, 409);
    assert.equal(sourceNow(), SOUND_JS, 'nothing was written');
    assert.equal((await post({}, { base: hash, source: `${SOUND_JS}// saved\n` })).status, 200);
    assert.equal(sourceNow(), `${SOUND_JS}// saved\n`);
    assert.equal(readFileSync(`${soundJs}.bak`, 'utf8'), SOUND_JS, 'the original is kept');
    writeFileSync(soundJs, SOUND_JS);
  });
});

// ---------- the page, in a browser nobody sees ----------
const { chromium } = await import('playwright').catch(() => ({}));
// Notes every sound the page starts: when the call was made, when it reaches the ear, where in the buffer it starts and what is in it.
const SPY = () => {
  const start = AudioBufferSourceNode.prototype.start; globalThis.plays = [];
  AudioBufferSourceNode.prototype.start = function (when = 0, offset = 0) {
    const y = this.buffer.getChannelData(0), ctx = this.context; let sum = 0, top = 0;
    for (let i = 0; i < y.length; i++) { sum += Math.abs(y[i]) * (1 + (i % 7)); top = Math.max(top, Math.abs(y[i])); }
    const asked = performance.now(), lead = Math.max(0, when - ctx.currentTime);
    globalThis.plays.push({ asked, when: Math.max(when, ctx.currentTime), offset, seconds: this.buffer.duration, print: sum, top, heard: asked + (lead + (ctx.outputLatency || ctx.baseLatency || 0)) * 1000, ctx });
    return start.call(this, when, offset);
  };
};

describe('review page', { skip: chromium ? false : 'playwright is not installed' }, () => {
  let browser, page, context; const errors = [];
  const open = async (url, options) => {
    const c = await browser.newContext(options); await c.addInitScript(SPY);
    const p = await c.newPage(); p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await p.goto(url); await p.locator('.cue').first().waitFor({ timeout: 30000 }); return [c, p];
  };
  before(async () => {
    browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chromium' }));
    [context, page] = await open(review.url, { viewport: { width: 1280, height: 800 } });
    await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: review.url.slice(0, -1) });
  });
  after(async () => { await browser?.close(); });

  const plays = () => page.evaluate(() => globalThis.plays.map(({ ctx, ...p }) => p));
  const cue = (name) => page.locator('.cue', { hasText: name }).first();
  const saved = async (wanted) => { await page.waitForFunction(() => document.getElementById('state').textContent === 'Saved'); for (let i = 0; i < 100 && !wanted(sourceNow()); i++) await page.waitForTimeout(30); assert.ok(wanted(sourceNow()), `not in the file:\n${sourceNow()}`); };
  const doorLine = () => sourceNow().split('\n').find((l) => l.includes('door]') || l.includes('door, {'));
  const quiet = () => page.waitForTimeout(500);

  test('is dark and monospace with an orange accent, and fits a desktop and a phone', async () => {
    const [c, phone] = await open(review.url, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    for (const p of [page, phone]) {
      const look = await p.evaluate(() => ({ bg: getComputedStyle(document.documentElement).backgroundColor, font: getComputedStyle(document.body).fontFamily, play: getComputedStyle(document.getElementById('play')).backgroundColor, wide: document.documentElement.scrollWidth - innerWidth, note: document.getElementById('note').hidden,
        labels: [...document.querySelectorAll('.cue')].map((b) => { const r = document.createRange(); r.selectNodeContents(b); return r.getBoundingClientRect().top - b.getBoundingClientRect().top; }) }));
      assert.equal(look.bg, 'rgb(15, 15, 14)'); assert.match(look.font, /monospace/); assert.equal(look.play, 'rgb(255, 107, 26)');
      assert.ok(look.wide <= 0, 'nothing sticks out sideways');
      assert.ok(look.note, 'no message on a fresh load');
      assert.ok(look.labels.every((top) => top < 10), `names sit above their waveforms: ${look.labels}`);
    }
    // a tap on a phone plays that sound alone
    await phone.locator('.cue', { hasText: 'tap' }).tap();
    await phone.waitForFunction(() => globalThis.plays.length > 0);
    const [first] = await phone.evaluate(() => globalThis.plays.map(({ ctx, ...p }) => p));
    assert.ok(first.top > 0.01 && first.seconds < 3, `one sound, not the whole mix (${first.seconds} s)`);
    assert.equal(await phone.locator('#name').textContent(), 'tap');
    const small = await phone.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => [b.textContent || b.id, b.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44).map(([n]) => n));
    assert.deepEqual(small, [], 'every button is big enough to tap');
    await c.close();
  });

  test('a click on a cue plays it', async () => {
    const n = (await plays()).length;
    await cue('water drop').click();
    await page.waitForFunction((n) => globalThis.plays.length > n, n);
    const p = (await plays()).at(-1);
    assert.ok(p.top > 0.01 && p.seconds < 2);
    assert.equal(await page.locator('#name').textContent(), 'water drop');
  });

  test('every control is written into sound.js, and undo puts the file back exactly', async () => {
    await cue('robot door').click(); await quiet();
    const set = (id, value) => page.locator(`#k-${id}`).fill(String(value));
    const steps = [
      [() => set('heavy', 0.5), /heavy: 0\.5\b/], [() => set('bright', -0.4), /bright: -0\.4\b/], [() => set('soft', 0.3), /soft: 0\.3\b/],
      [() => set('long', 1), /long: 2\b/], [() => set('gain', -6), /gain: -6\b/], [() => page.locator('[data-by="0.01"]').click(), /\[1\.21, door/],
      [() => page.locator('#take').click(), /take: 1\b/], [() => page.locator('#mute').click(), /mute: true/],
    ];
    for (const [act, wanted] of steps) { await act(); await saved(() => wanted.test(doorLine() || '')); }
    assert.match(doorLine(), /\[1\.21, door, \{ heavy: 0\.5, bright: -0\.4, soft: 0\.3, long: 2, gain: -6, take: 1, mute: true \}\], \/\/ the door$/);
    const others = (s) => s.split('\n').filter((l) => !l.includes('door,') && !l.includes('door]'));
    assert.deepEqual(others(sourceNow()), others(SOUND_JS), 'no other line changed');
    for (let i = 0; i < steps.length; i++) await page.locator('#undo').click();
    assert.ok(await page.locator('#undo').isDisabled());
    await saved((s) => s === SOUND_JS);
    await page.locator('#redo').click(); await saved((s) => /heavy: 0\.5/.test(s));
    await page.keyboard.press('Control+z'); await saved((s) => s === SOUND_JS);
  });

  test('dragging a sound moves it in time, also when the pointer leaves it at once', async () => {
    const box = await cue('tap').boundingBox();
    await page.mouse.move(box.x + 3, box.y + 10); await page.mouse.down(); await page.mouse.move(box.x - 140, box.y + 10, { steps: 6 }); await page.mouse.up();
    await saved((s) => /\[[0-3]\.\d+, tap\]/.test(s));
    await page.locator('#undo').click(); await saved((s) => s === SOUND_JS);
  });

  test('copy gives the file as it is now', async () => {
    await cue('tap').click(); await page.locator('#k-gain').fill('-3'); await saved((s) => /\[4\.5, tap, \{ gain: -3 \}\]/.test(s));
    await page.locator('#copy').click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), sourceNow());
    assert.equal(await page.locator('#copy').textContent(), 'Copied');
    await page.locator('#undo').click(); await saved((s) => s === SOUND_JS);
  });

  test('a change is heard in under 0.5 s, paused and playing', async () => {
    await cue('robot door').click(); await quiet();
    const times = [];
    const change = async (act, pick) => {
      const before = await plays(), t = await page.evaluate(() => performance.now()); await act();
      await page.waitForFunction(([n]) => globalThis.plays.length > n, [before.length], { timeout: 3000 });
      const p = (await plays()).slice(before.length).find(pick); assert.ok(p, 'the new sound was started');
      times.push(Math.round(p.heard - t)); await quiet(); return p;
    };
    const solo = (p) => p.seconds < 5.9, mixed = (p) => p.seconds > 5.9;
    const a = await change(() => page.locator('#k-heavy').fill('0.6'), solo), b = await change(() => page.locator('#k-bright').fill('0.8'), solo);
    assert.notEqual(a.print, b.print, 'the sound itself is different');
    await change(() => page.locator('#k-long').fill('0.6'), solo);
    await page.locator('#back').click(); await page.locator('#play').click(); await page.waitForTimeout(400);
    await page.locator('.cue', { hasText: 'robot door' }).focus();
    const whole = (await plays()).filter(mixed).at(-1);
    const c = await change(() => page.keyboard.press('ArrowRight'), mixed);
    assert.notEqual(c.print, whole.print, 'the mix that is playing is different');
    const d = await change(() => page.locator('#k-soft').fill('0.7'), mixed);
    assert.notEqual(d.print, c.print);
    console.log(`  change to heard: ${times.join(', ')} ms`);
    assert.ok(times.every((ms) => ms < 500), `too slow: ${times.join(', ')} ms`);
    await page.evaluate(() => globalThis.review.pause(0));
    while (await page.locator('#undo').isEnabled()) await page.locator('#undo').click();
    await saved((s) => s === SOUND_JS);
  });

  test('sound and picture stay within 50 ms across the clip', async () => {
    await page.evaluate(() => globalThis.review.pause(0)); await quiet();
    // For every frame shown: the frame's time against the place in the sound that reaches the ear at that moment, worked out from the audio clock here, not by the page.
    await page.evaluate(() => {
      const v = document.getElementById('video'); globalThis.frames = []; const first = globalThis.plays.length;
      const frame = (_, m) => {
        const p = globalThis.plays.slice(first).at(-1);
        if (p && !v.paused) { const s = p.ctx.getOutputTimestamp(), ear = s.contextTime + (m.expectedDisplayTime - s.performanceTime) / 1000, sound = ear - p.when + p.offset; if (sound > p.offset) globalThis.frames.push([m.mediaTime, m.mediaTime - sound]); }
        v.requestVideoFrameCallback(frame);
      };
      v.requestVideoFrameCallback(frame);
    });
    await page.locator('#play').click();
    await page.waitForFunction(() => !globalThis.review.T.on, null, { timeout: 15000 });
    const frames = await page.evaluate(() => globalThis.frames), off = frames.map(([, d]) => Math.abs(d)).sort((a, b) => a - b);
    console.log(`  ${frames.length} frames, ${Math.round(frames[0][0] * 1000)} to ${Math.round(frames.at(-1)[0] * 1000)} ms, worst ${Math.round(off.at(-1) * 1000)} ms, middle ${Math.round(off[off.length >> 1] * 1000)} ms apart`);
    assert.ok(frames.length > 120 && frames[0][0] < 0.3 && frames.at(-1)[0] > 5.7, 'frames were seen from start to end');
    const bad = frames.filter(([, d]) => Math.abs(d) > 0.05);
    assert.deepEqual(bad.map(([t, d]) => `${t.toFixed(2)} s: ${Math.round(d * 1000)} ms`), []);
  });

  test('a new version written by the agent is loaded by itself', async () => {
    writeFileSync(soundJs, SOUND_JS.replace('[4.5, tap]', '[5, tap]'));
    await page.waitForFunction(() => globalThis.review.S.cues.some((c) => c.name === 'tap' && c.at === 5), null, { timeout: 15000 });
    writeFileSync(soundJs, SOUND_JS);
    await page.waitForFunction(() => globalThis.review.S.cues.some((c) => c.name === 'tap' && c.at === 4.5), null, { timeout: 15000 });
    assert.deepEqual(errors, []);
  });

  test('exportReview writes one file that works with no server', async () => {
    writeFileSync(soundJs, SOUND_JS);
    const outDir = join(tmp, 'out'), out = join(outDir, 'review.html'); mkdirSync(outDir);
    const made = await exportReview(dir, out);
    assert.deepEqual(readdirSync(outDir), ['review.html']); assert.equal(made.video, 'clip.mp4'); assert.ok(made.bytes > readFileSync(join(dir, 'clip.mp4')).length);
    const html = readFileSync(out, 'utf8');
    assert.ok(!/<(script|link|img|video|source)[^>]*\s(src|href)=["'](?!data:)/i.test(html), 'nothing is loaded from elsewhere');
    await assert.rejects(exportReview(dir, soundJs), /overwrite sound\.js/);
    const c = await browser.newContext({ offline: true }); await c.addInitScript(SPY);
    const p = await c.newPage(), asked = [], broke = []; p.on('request', (r) => asked.push(r.url())); p.on('pageerror', (e) => broke.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') broke.push(m.text()); });
    rmSync(join(tmp, 'moved'), { recursive: true, force: true });
    await p.goto(pathToFileURL(out).href); await p.locator('.cue').first().waitFor({ timeout: 30000 });
    assert.equal(await p.locator('.cue').count(), 5);
    assert.ok(await p.evaluate(() => document.getElementById('video').videoWidth === 640), 'the video is inside');
    await p.locator('.cue', { hasText: 'tap' }).click(); await p.waitForFunction(() => globalThis.plays.length > 0);
    const n = await p.evaluate(() => globalThis.plays.length);
    await p.locator('#k-heavy').fill('0.5'); await p.waitForFunction((n) => globalThis.plays.length > n, n);
    await p.locator('#play').click(); await p.waitForFunction(() => globalThis.review.video.currentTime > 0.5);
    await c.grantPermissions(['clipboard-read', 'clipboard-write']); await p.locator('#copy').click();
    assert.equal(await p.evaluate(() => navigator.clipboard.readText()), SOUND_JS.replace('[4.5, tap]', '[4.5, tap, { heavy: 0.5 }]'));
    assert.deepEqual(asked.filter((u) => !/^(file|blob|data):/.test(u)), []);
    assert.deepEqual(broke, []);
    assert.equal(sourceNow(), SOUND_JS); assert.ok(existsSync(out));
    await c.close();
  });
});
