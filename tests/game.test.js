// Phase 9, games: the browser player, the export for other engines, and the Night Shift demo. Browser checks use headless Chromium.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { kit, sound, music, SR } from '../src/index.js';
import { spectra } from '../src/measure.js';
import { exportKit, fileNames } from '../src/kit.js';
import { load, nextTake } from '../src/game.js';
import { serve } from '../examples/game/serve.mjs';

const PACKAGE = fileURLToPath(new URL('../', import.meta.url));
const FIXTURE = `import { kit, sound, music } from 'foley';
const blip = (seed) => sound('blip', (s, R) => { s.tone(600 + 300 * R(), 0.3); }, { seed, room: 'none' });
export default kit({ blip: { takes: 4, make: blip }, one: () => sound('one', (s) => { s.click(); }, { room: 'none' }),
  theme: () => music({ bpm: 160, bars: 1, loop: true }, (m) => { m.line('keys', 'C4 E4 G4 E4'); }) });
`;
const WORKER_ONLY = `import { kit, sound } from 'foley';
export default kit({ here: { takes: 2, make: (seed) => { if (typeof WorkerGlobalScope === 'undefined') throw new Error('made on the page'); return sound('here', (s) => { s.click(); }, { seed }); } } });
`;
// Records what the page does with Web Audio, without changing it.
const PROBE = `window.log = { contexts: 0, starts: [], workers: [], edges: new Map(), ids: new Map() };
const AC = window.AudioContext; window.AudioContext = class extends AC { constructor(o) { super(o); log.contexts++; } };
const W = window.Worker; window.Worker = class extends W { constructor(u, o) { super(u, o); log.workers.push(String(u)); } };
const connect = AudioNode.prototype.connect; AudioNode.prototype.connect = function (to, ...a) { log.edges.set(this, to); return connect.call(this, to, ...a); };
const start = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) {
  if (!log.ids.has(this.buffer)) log.ids.set(this.buffer, log.ids.size);
  const gain = log.edges.get(this), next = log.edges.get(gain);
  log.starts.push({ node: this, gain, pan: next instanceof StereoPannerNode ? next.pan.value : 0, loop: this.loop, take: log.ids.get(this.buffer), rate: this.playbackRate.value });
  return start.apply(this, a);
};`;
const PAGE = `<!doctype html><meta charset="utf-8"><script type="importmap">{ "imports": { "foley": "/src/index.js" } }</script><script src="/fix/probe.js"></script><button id="tap">tap</button>
<script type="module">
import * as game from '/src/game.js'; window.game = game;
window.sleep = (ms) => new Promise((go) => setTimeout(go, ms));
if (location.hash === '#early') { // all of this happens before anybody has touched the page
  const sfx = window.sfx = await game.load('/fix/kit.js'); await sfx.ready;
  const played = sfx.play('blip'); sfx.start('theme');
  window.early = { played, unlocked: sfx.unlocked, contexts: log.contexts, starts: log.starts.length, active: navigator.userActivation.hasBeenActive };
  console.log('early');
  document.getElementById('tap').onclick = () => { sfx.play('one'); };
}
window.up = true;
</script>`;

let root, server, browser, cli;
const out = () => join(root, 'demo/sound-out');
before(async () => {
  mkdirSync('/tmp/foley-games', { recursive: true });
  root = mkdtempSync(join(tmpdir(), 'foley-game-'));
  cpSync(join(PACKAGE, 'src'), join(root, 'src'), { recursive: true }); cpSync(join(PACKAGE, 'examples/game'), join(root, 'examples/game'), { recursive: true, filter: (f) => !f.endsWith('-out') });
  mkdirSync(join(root, 'fix')); mkdirSync(join(root, 'demo'));
  for (const [f, text] of [['kit.js', FIXTURE], ['worker-only.js', WORKER_ONLY], ['probe.js', PROBE], ['page.html', PAGE]]) writeFileSync(join(root, 'fix', f), text);
  cpSync(join(PACKAGE, 'examples/game/sound.js'), join(root, 'demo/sound.js'));
  cli = spawnSync(process.execPath, [join(PACKAGE, 'bin/foley.js'), 'kit', join(root, 'demo/sound.js')], { encoding: 'utf8', timeout: 60000 });
  server = await serve({ port: 0, root });
  browser = await chromium.launch({ headless: true });
});
after(async () => { await browser?.close(); await server?.close(); if (root) rmSync(root, { recursive: true, force: true }); });

async function open(t, path = '/fix/page.html', ready = (page) => page.waitForFunction(() => window.up)) {
  const page = await browser.newPage(); t.after(() => page.close());
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); t.after(() => assert.deepEqual(errors, [], 'errors on the page'));
  const done = path.endsWith('#early') ? page.waitForEvent('console', { predicate: (m) => m.text() === 'early', timeout: 20000 }) : null;
  await page.goto(server.origin + path); await ready(page, done);
  return page;
}
/** A loaded player whose output goes into two meters, left and right. The click lets audio run. */
async function metered(t, source = '/fix/kit.js', options = {}) {
  const page = await open(t);
  await page.click('#tap');
  await page.evaluate(async ([source, options]) => {
    const c = new AudioContext(), split = c.createChannelSplitter(2), inlet = c.createGain(); inlet.channelCount = 2; inlet.channelCountMode = 'explicit'; inlet.connect(split);
    const meters = [0, 1].map((i) => { const a = c.createAnalyser(); a.fftSize = 32768; split.connect(a, i); return a; });
    window.peaks = () => meters.map((a) => { const y = new Float32Array(a.fftSize); a.getFloatTimeDomainData(y); return y.reduce((m, x) => Math.max(m, Math.abs(x)), 0); });
    const src = source === 'object' ? (await import('/fix/kit.js')) : source;
    window.sfx = await game.load(src, { context: c, destination: inlet, limiter: false, gap: 0, vary: { pitch: 0, level: 0 }, ...options });
    await c.resume(); await sfx.ready;
  }, [source, options]);
  return page;
}

// ---------- the export ----------
function readWav(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), word = (i) => String.fromCharCode(...bytes.subarray(i, i + 4)), chunks = {};
  assert.equal(word(0), 'RIFF'); assert.equal(word(8), 'WAVE'); assert.equal(v.getUint32(4, true), bytes.length - 8, 'RIFF size');
  for (let i = 12; i < bytes.length; i += 8 + v.getUint32(i + 4, true)) chunks[word(i)] = { at: i + 8, size: v.getUint32(i + 4, true) };
  const f = chunks['fmt '].at; assert.deepEqual([v.getUint16(f, true), v.getUint16(f + 2, true), v.getUint32(f + 4, true), v.getUint16(f + 14, true)], [1, 2, SR, 16], 'PCM, stereo, 48 kHz, 16 bit');
  const frames = chunks.data.size / 4, L = new Float32Array(frames), R = new Float32Array(frames);
  for (let i = 0; i < frames; i++) { L[i] = v.getInt16(chunks.data.at + i * 4, true) / 32768; R[i] = v.getInt16(chunks.data.at + i * 4 + 2, true) / 32768; }
  return { L, R, frames, loop: chunks.smpl ? { start: v.getUint32(chunks.smpl.at + 44, true), end: v.getUint32(chunks.smpl.at + 48, true) } : null };
}
const listed = (dir) => JSON.parse(readFileSync(join(dir, 'sounds.json'), 'utf8'));
const take = (dir, t) => readWav(readFileSync(join(dir, t.file)));

test('exportKit writes WAV takes, sounds.json with loop information, and scripts for Unity and Godot', (t) => {
  const dir = mkdtempSync('/tmp/foley-games/export-'); t.after(() => rmSync(dir, { recursive: true, force: true }));
  const k = kit({ 'door/open': { takes: 3, make: (seed) => sound('d', (s, R) => { s.tone(200 + 100 * R(), 0.1); }, { seed }) }, theme: music({ bpm: 160, bars: 1, loop: true }, (m) => { m.line('keys', 'C4 E4'); }) });
  const { files } = exportKit(k, dir), j = listed(dir);
  assert.equal(files.length, 4 + 3); assert.equal(j.sampleRate, SR);
  assert.deepEqual(j.sounds.map((s) => [s.name, s.loop, s.takes.length]), [['door/open', false, 3], ['theme', true, 1]]);
  for (const s of j.sounds) for (const one of s.takes) { const w = take(dir, one); assert.ok(Math.abs(w.frames / SR - one.seconds) < 1e-3); assert.ok(w.L.some((x) => Math.abs(x) > 0.01), `${one.file} is silent`); assert.deepEqual(w.loop, s.loop ? { start: 0, end: w.frames - 1 } : null); }
  assert.notDeepEqual(take(dir, j.sounds[0].takes[0]).L, take(dir, j.sounds[0].takes[1]).L);
  const gd = readFileSync(join(dir, 'foley_kit.gd'), 'utf8'), cs = readFileSync(join(dir, 'FoleyKit.cs'), 'utf8');
  for (const one of j.sounds.flatMap((s) => s.takes)) assert.ok(gd.includes(`"${one.file}"`), `the Godot script does not list ${one.file}`);
  assert.match(cs, /class FoleyKit : MonoBehaviour/); assert.match(cs, /sounds\.json|"\/sounds"/);
  assert.deepEqual(Object.values(fileNames(['a b', 'a_b', 'A_B', '../x'])), ['a_b', 'a_b-2', 'A_B-3', 'x']);
  assert.throws(() => exportKit({}, dir), /needs a kit/);
});
test('"foley kit" works on the demo sound.js', () => {
  assert.equal(cli.status, 0, cli.stdout + cli.stderr);
  const j = listed(out()), by = Object.fromEntries(j.sounds.map((s) => [s.name, s]));
  assert.equal(j.sounds.length, 17); assert.equal(by.stepMetal.takes.length, 6); assert.equal(by.theme.loop, true); assert.equal(by.jump.loop, false);
  const theme = take(out(), by.theme.takes[0]); assert.equal(theme.frames, Math.round((16 * 4 * 60 / 122) * SR), '16 bars at 122 bpm'); assert.deepEqual(theme.loop, { start: 0, end: theme.frames - 1 });
});
test('footsteps differ on the three floors', (t) => {
  const j = listed(out()), read = spectra(2048), EDGES = [0, 120, 240, 480, 960, 1920, 3840, 7680, 24000];
  const shape = (clip) => { const e = EDGES.slice(1).map(() => 1e-12); for (let at = 0; at < clip.L.length; at += 512) { const p = read(clip, at); for (let k = 1, b = 0; k < p.length; k++) { while (k * read.hz >= EDGES[b + 1]) b++; e[b] += p[k]; } } const all = e.reduce((a, x) => a + x); return e.map((x) => Math.sqrt(x / all)); };
  const far = (a, b) => Math.hypot(...a.map((x, i) => x - b[i])), mean = (list) => list[0].map((_, i) => list.reduce((s, x) => s + x[i], 0) / list.length);
  const floors = ['stepMetal', 'stepGravel', 'stepWood'].map((n) => j.sounds.find((s) => s.name === n).takes.map((q) => shape(take(out(), q)))), centres = floors.map(mean);
  floors.forEach((takes, i) => takes.forEach((x, n) => { const own = far(x, mean(takes.filter((_, m) => m !== n))); centres.forEach((c, o) => { if (o !== i) assert.ok(own < far(x, c), `take ${n + 1} of floor ${i} sounds nearer to floor ${o}`); }); }));
  const apart = [far(centres[0], centres[1]), far(centres[0], centres[2]), far(centres[1], centres[2])];
  t.diagnostic(`spectrum distance metal/gravel, metal/wood, gravel/wood: ${apart.map((x) => x.toFixed(2)).join(', ')}`);
  assert.ok(Math.min(...apart) > 0.3);
});

// ---------- the player ----------
test('a take never plays twice in a row', () => {
  for (const n of [2, 3, 6]) { const takes = Array.from({ length: n }, (_, i) => i), seen = new Set(); let last = -1; for (let i = 0; i < 2000; i++) { const x = nextTake(takes, last); assert.notEqual(x, last); seen.add((last = x)); } assert.equal(seen.size, n); }
  assert.equal(nextTake([0], 0), 0); assert.equal(nextTake([0, 1, 2], 0, () => 0.999999), 2);
});
test('load() in Node refuses what it cannot use, in plain words', async () => {
  await assert.rejects(load(null), /needs a URL to a kit file.*Got null/); await assert.rejects(load('x.js', { volum: 1 }), /no option "volum".*volume/);
});
for (const [how, source] of [['a URL', '/fix/kit.js'], ['a kit object', 'object'], ['an exported folder', 'folder']]) {
  test(`load() works with ${how}: pan, volume, takes and a looping theme`, async (t) => {
    if (source === 'folder') exportKit(kit({ blip: { takes: 4, make: (seed) => sound('b', (s, R) => { s.tone(600 + 300 * R(), 0.3); }, { seed, room: 'none' }) }, one: sound('one', (s) => { s.click(); }), theme: music({ bpm: 160, bars: 1, loop: true }, (m) => { m.line('keys', 'C4 E4 G4 E4'); }) }), join(root, 'fix/exported'));
    const page = await metered(t, source === 'folder' ? '/fix/exported/' : source);
    const r = await page.evaluate(async () => {
      const heard = async (o) => { await sleep(750); sfx.play('blip', o); await sleep(200); return peaks(); };
      const r = { names: sfx.names, workers: log.workers.slice() };
      r.left = await heard({ pan: -1 }); r.right = await heard({ pan: 1 }); r.full = await heard({}); r.quarter = await heard({ volume: 0.25 }); r.rate = (sfx.play('blip', { rate: 1.5 }), log.starts.at(-1).rate);
      const from = log.starts.length; for (let i = 0; i < 300; i++) sfx.play('blip'); r.takes = log.starts.slice(from).map((s) => s.take);
      sfx.stop(); await sleep(100);
      const before = log.starts.length; sfx.start('theme'); sfx.start('theme'); r.loops = log.starts.slice(before).map((s) => s.loop);
      const node = log.starts.at(-1); let ended = false; node.node.addEventListener('ended', () => { ended = true; });
      await sleep(1900); r.looping = peaks(); r.alive = !ended; // longer than one bar: still going
      sfx.stop('theme', { fade: 0.3 }); await sleep(120); r.fading = node.gain.gain.value; await sleep(1000); r.after = peaks(); r.ended = ended;
      sfx.start('theme', { fade: 0.5, volume: 0.6 }); await sleep(100); r.rising = log.starts.at(-1).gain.gain.value; await sleep(600); r.risen = log.starts.at(-1).gain.gain.value;
      r.errors = sfx.errors; sfx.close(); r.closed = sfx.play('blip');
      return r;
    });
    assert.deepEqual(r.names, ['blip', 'one', 'theme']); assert.deepEqual(r.errors, []);
    if (source === '/fix/kit.js') assert.match(r.workers.join(), /game-worker\.js/);
    assert.ok(r.left[0] > 0.01 && r.left[1] < r.left[0] * 0.02, `pan -1 gave ${r.left}`); assert.ok(r.right[1] > 0.01 && r.right[0] < r.right[1] * 0.02, `pan 1 gave ${r.right}`);
    assert.ok(Math.abs(r.quarter[0] / r.full[0] - 0.25) < 0.02, `volume 0.25 gave ${r.quarter[0] / r.full[0]}`); assert.equal(r.rate, 1.5);
    assert.equal(r.takes.length, 300); assert.ok(r.takes.every((x, i) => !i || x !== r.takes[i - 1]), 'the same take twice in a row'); assert.equal(new Set(r.takes).size, 4);
    assert.deepEqual(r.loops, [true], 'starting twice must give one loop'); assert.ok(r.alive && r.looping[0] > 0.005, `the theme stopped by itself (${r.looping})`);
    assert.ok(r.fading > 0 && r.fading < 1, `fade out at ${r.fading}`); assert.ok(r.ended && r.after[0] < 1e-4, `still playing after stop: ${r.after}`);
    assert.ok(r.rising < r.risen && Math.abs(r.risen - 0.6) < 0.01, `fade in went ${r.rising} to ${r.risen}`); assert.equal(r.closed, null);
  });
}
test('no audio before the first tap: early plays are dropped, a started loop begins with the tap', async (t) => {
  // a call from the test would itself count as a tap in Chromium, so wait for the page to say that it has made its notes
  const page = await open(t, '/fix/page.html#early', async (_, done) => assert.ok(await done, 'the page never finished loading'));
  assert.deepEqual(await page.evaluate(() => window.early), { played: null, unlocked: false, contexts: 0, starts: 0, active: false });
  await page.click('#tap'); await page.waitForTimeout(500);
  const r = await page.evaluate(() => ({ unlocked: sfx.unlocked, contexts: log.contexts, loops: log.starts.filter((s) => s.loop).length, shots: log.starts.filter((s) => !s.loop).length }));
  assert.deepEqual(r, { unlocked: true, contexts: 1, loops: 1, shots: 1 }, 'the theme and the sound asked for by the tap, not the earlier one');
});
test('sounds are made in a Worker, not on the page', async (t) => {
  const page = await open(t);
  const r = await page.evaluate(async () => { const a = await game.load('/fix/worker-only.js'); await a.ready; return { errors: a.errors, has: a.has('here'), workers: log.workers }; });
  assert.deepEqual(r.errors, []); assert.ok(r.has); assert.equal(r.workers.length, 1);
});
test('unknown names and broken paths give clear errors', async (t) => {
  const page = await open(t);
  const r = await page.evaluate(async () => {
    const sfx = await game.load('/fix/kit.js'), say = async (f) => { try { await f(); return 'no error'; } catch (e) { return e.message; } };
    return Promise.all([() => sfx.play('jmup'), () => sfx.start('jmup'), () => sfx.stop('jmup'), () => sfx.has('jmup'), () => sfx.play('blip', { pam: 1 }), () => game.load('/fix/kit.js', { sounds: { jmup: {} } }), () => game.load('/fix/missing.js'), () => game.load('/fix/missing/sounds.json')].map(say));
  });
  for (const m of r.slice(0, 4)) assert.match(m, /no sound "jmup" in this kit\. Use: blip, one, theme/);
  assert.match(r[4], /no option "pam".*pan/); assert.match(r[5], /no sound "jmup".*blip/); assert.match(r[6], /missing\.js.*404/); assert.match(r[7], /sounds\.json.*404/);
});

// ---------- the demo ----------
const FRAMES = () => { window.gaps = []; let last = 0; const f = (now) => { if (last) gaps.push(now - last); last = now; requestAnimationFrame(f); }; requestAnimationFrame(f); };
async function demo(t, block) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); t.after(() => page.close());
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); t.after(() => assert.deepEqual(errors, []));
  if (block) await page.route('**/sound.js', () => {}); // never answered: the same game with no sounds being made
  await page.addInitScript(FRAMES); await page.goto(server.origin + '/examples/game/');
  return page;
}
async function smoothness(t, block) {
  const page = await demo(t, block);
  if (block) await page.waitForTimeout(2500); else await page.waitForFunction(() => window.nightShift?.sfx?.progress.ratio === 1, null, { polling: 100, timeout: 45000 });
  const s = await page.evaluate(() => gaps.slice().sort((a, b) => a - b));
  return { frames: s.length, median: s[s.length >> 1], p95: s[Math.floor(s.length * 0.95)], max: s.at(-1) };
}
test('the demo keeps about 60 fps while its sounds load', async (t) => {
  const show = (s) => `${s.frames} frames, median ${s.median.toFixed(1)} ms, 95% under ${s.p95.toFixed(1)} ms, worst ${s.max.toFixed(1)} ms`;
  const good = (s) => s.median < 18 && s.p95 < 34 && s.max < 100;
  t.diagnostic(`without sounds: ${show(await smoothness(t, true))}`);
  let s = await smoothness(t, false); t.diagnostic(`while loading: ${show(s)} (headless, software drawing)`);
  if (!good(s)) { s = await smoothness(t, false); t.diagnostic(`second try: ${show(s)}`); }
  assert.ok(good(s), show(s));
});
test('the demo: each floor has its own step, and jumping, landing and picking up are heard', async (t) => {
  const page = await demo(t);
  await page.waitForFunction(() => window.nightShift?.sfx?.progress.ratio === 1, null, { polling: 100, timeout: 45000 });
  await page.click('#go');
  await page.evaluate(() => {
    const g = nightShift, floor = () => g.floors.find((f) => g.me.x >= f.x && g.me.x <= f.end), real = g.sfx.play.bind(g.sfx), key = (type, code) => dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
    window.heard = []; g.sfx.play = (name, o) => { const v = real(name, o); heard.push({ name, floor: floor()?.kind, played: !!v }); return v; };
    setInterval(() => { // a simple player
      const m = g.me, near = (type) => g.things.some((q) => q.type === type && !q.gone && q.x > m.x && q.x < m.x + m.speed * 0.2); m.charge = 3; if (m.air) return;
      if ((floor() && !g.floors.some((f) => m.x + 16 >= f.x && m.x + 16 <= f.end)) || near('crate')) { key('keydown', 'Space'); setTimeout(() => key('keyup', 'Space'), 300); } else if (near('pipe')) key('keydown', 'ArrowDown');
    }, 16);
  });
  const WANTED = ['stepMetal', 'stepGravel', 'stepWood', 'jump', 'pickup'];
  await page.waitForFunction((w) => w.every((n) => heard.some((h) => h.name === n && h.played)) && heard.some((h) => h.name.startsWith('land') && h.played), WANTED, { polling: 200, timeout: 45000 });
  const heard = await page.evaluate(() => window.heard);
  for (const h of heard) { const m = /^(step|land)(\w+)$/.exec(h.name); if (m) assert.equal(m[2].toLowerCase(), h.floor, `${h.name} on ${h.floor}`); }
});
