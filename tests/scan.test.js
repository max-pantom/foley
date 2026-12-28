import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scan, withBrowser } from '../src/scan.js';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
const motion = here('../examples/motion-test/index.html'), launch = here('../examples/launch-video/index.html'), film = here('../examples/launch-video/launch.mp4');
const FRAMES = 2 / 60 + 0.001; // two frames at 60 fps, plus rounding to the millisecond
const dir = mkdtempSync(join(tmpdir(), 'foley-scan-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const near = (a, b, slack = FRAMES) => Math.abs(a - b) <= slack;

// ---------------------------------------------------------------- HTML

const DRIVES = ['css', 'waapi', 'seek', 'js', 'gsap']; // gsap is a small stand-in for GSAP's global timeline, not the real library
const found = {}; let expected, quiet;
before(async () => {
  await withBrowser(async (browser) => {
    const page = await browser.newPage(); await page.goto(pathToFileURL(motion).href);
    [expected, quiet] = await page.evaluate(() => [window.EXPECTED, window.QUIET]);
  });
  for (const d of DRIVES) found[d] = await scan(`${motion}?drive=${d}`);
});

const of = (r, id) => r.moments.filter((m) => new RegExp(`^#${id}(?![\\w-])`).test(m.what));
// A big hard landing is called a slam, so either name counts as a landing.
const TYPES = { land: ['land', 'slam'] };
function hit(r, e) {
  const types = TYPES[e.type] ?? [e.type], at = e.t ?? e.peak, when = (m) => (e.peak !== undefined ? m.peak : m.t);
  // Things in a run are listed one by one, the later ones marked silent as part of the run.
  return of(r, e.id).find((m) => types.includes(m.type) && near(when(m), at));
}

test('the known times in the page are the ones this test was written for', () => {
  const times = (type) => expected.filter((e) => e.type === type).map((e) => e.t);
  assert.deepEqual(times('bounce'), [3.96, 4.16]);
  assert.deepEqual(expected.filter((e) => e.type === 'land' && e.id !== 'panel').map((e) => e.t), [2, 3.6]);
  assert.equal(expected.length, 13);
});

for (const d of DRIVES) {
  test(`${d}: every landing, bounce and other known moment is found within 2 frames`, () => {
    const r = found[d];
    assert.equal(r.kind, 'html'); assert.equal(r.fps, 60); assert.equal(r.length, 9.5);
    const missing = expected.filter((e) => !hit(r, e)).map((e) => `${e.type} of #${e.id} at ${e.t ?? e.peak}`);
    assert.deepEqual(missing, [], r.text);
  });
  test(`${d}: nothing lands that should not`, () => {
    const lands = found[d].moments.filter((m) => ['land', 'bounce', 'slam'].includes(m.type));
    for (const m of lands) assert.ok(expected.some((e) => ['land', 'bounce', 'slam'].includes(e.type) && m.what.startsWith(`#${e.id}`) && near(m.t, e.t)), `unexpected ${m.type} at ${m.t}: ${m.what}`);
  });
}

test('directions and strengths are right', () => {
  const r = found.css;
  for (const e of expected) if (e.direction) assert.equal(hit(r, e).direction, e.direction, `${e.type} of #${e.id}`);
  for (const m of r.moments) { assert.ok(m.strength >= 0 && m.strength <= 1, `${m.what} ${m.strength}`); assert.ok(m.pan >= -1 && m.pan <= 1); assert.ok(m.why); }
  const ball = expected.filter((e) => e.id === 'ball').map((e) => hit(r, e).strength);
  assert.ok(ball[0] > ball[1] && ball[1] > ball[2], `each bounce is weaker: ${ball}`);
  const slam = of(r, 'logo').find((m) => m.type === 'slam');
  assert.ok(slam.hero && !slam.silent && slam.strength === Math.max(...r.moments.map((m) => m.strength)), 'the logo slam is the strongest and the hero');
  assert.ok(hit(r, { type: 'land', id: 'panel', t: expected[2].t }).strength < ball[0], 'the soft landing is weaker than the hard one');
  const [typing] = of(r, 'command'), keys = expected[0].keys;
  assert.equal(typing.keys.length, keys.length);
  typing.keys.forEach((k, i) => assert.ok(near(k, keys[i]), `key ${i} at ${k}, wanted ${keys[i]}`));
  const train = of(r, 'train').find((m) => m.type === 'move');
  assert.ok(!train.silent && train.pan === -1 && train.panEnd === 1, 'the crossing bar goes from left to right');
});

test('fades and slow drift are marked silent, and not everything gets a sound', () => {
  for (const d of DRIVES) {
    const r = found[d];
    for (const id of quiet) { const list = of(r, id); assert.ok(list.length, `${d}: #${id} is listed`); for (const m of list) assert.ok(m.silent, `${d}: #${id} ${m.type} should be silent`); }
    assert.ok(of(r, 'glow').some((m) => m.type === 'drift' && /drift/.test(m.why)));
    assert.ok(of(r, 'tagline').some((m) => m.type === 'fade' && /silent/.test(m.why)));
    for (const m of r.moments.filter((x) => x.type === 'fade' || x.type === 'drift')) assert.ok(m.silent);
    assert.ok(r.moments.filter((m) => !m.silent).length <= Math.ceil(r.length * 1.2), 'about one sound a second');
  }
});

test('the text lists sounds and silences apart', () => {
  const [sounds, silent] = found.css.text.split('LEAVE SILENT');
  assert.match(sounds, /slam/); assert.match(sounds, /typing/); assert.match(silent, /drift/); assert.match(silent, /fade/);
});

test('the launch page: seek() and DURATION give the 13 s film its moments', async () => {
  const r = await scan(launch);
  assert.equal(r.length, 13);
  const loud = r.moments.filter((m) => !m.silent);
  for (const [type, t] of [['typing', 0.5], ['slam', 3], ['move', 4.7], ['press', 6], ['pop', 7], ['slam', 10.1]]) assert.ok(loud.some((m) => m.type === type && near(m.peak ?? m.t, t)), `${type} at ${t}\n${r.text}`);
  assert.equal(loud.find((m) => m.type === 'typing').keys.length, 22);
});

// ---------------------------------------------------------------- video

const run = (cmd, args) => { const p = spawnSync(cmd, args, { encoding: 'utf8' }); assert.equal(p.status, 0, p.stderr); return p.stdout; };

test('video: cuts and a stop made with ffmpeg are found where they are', async () => {
  // Cut to a white frame at 1.0, cut back at 2.5, then a square slides in from the left and stops at 3.5.
  const clip = join(dir, 'cuts.mp4');
  run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x101010:s=320x180:r=30:d=4.5', '-f', 'lavfi', '-i', 'color=c=0xff6a1a:s=50x50:r=30:d=4.5',
    '-filter_complex', "[0]drawbox=c=0xdddddd:t=fill:enable='between(n,30,74)'[bg];[bg][1]overlay=x='-50+190*min(1,max(0,t-2.9)/0.6)':y=60:enable='gte(t,2.9)'", '-pix_fmt', 'yuv420p', clip]);
  const r = await scan(clip, { out: join(dir, 'pictures') });
  assert.equal(r.kind, 'video'); assert.equal(r.fps, 30); assert.ok(near(r.length, 4.5, 0.05));
  assert.deepEqual(r.moments.filter((m) => m.type === 'cut').map((m) => m.t), [1, 2.5], r.text);
  const land = r.moments.find((m) => m.type === 'land');
  assert.ok(land && near(land.t, 3.5, 2 / 30 + 0.001) && !land.silent, r.text);
  assert.equal(land.direction, 'right');
  assert.match(r.text, /LOOK FIRST/);
  assert.ok(r.frames.length);
  for (const f of r.frames) { assert.ok(r.text.includes(f)); assert.equal(readFileSync(f).subarray(1, 4).toString(), 'PNG'); }
});

test('video: the launch film is silent, 13 s long, and its hits are found', async () => {
  const { streams, format } = JSON.parse(run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', film]));
  assert.deepEqual(streams.map((s) => s.codec_type), ['video']);
  assert.ok(near(Number(format.duration), 13, 0.05));
  const r = await scan(film, { out: join(dir, 'film') }), loud = r.moments.filter((m) => !m.silent);
  for (const [type, t] of [['land', 3], ['change', 6], ['land', 7], ['land', 10.1]]) assert.ok(loud.some((m) => m.type === type && near(m.t, t, 0.05)), `${type} at ${t}\n${r.text}`);
  const typing = loud.filter((m) => m.type === 'typing');
  assert.equal(typing.length, 1, r.text); assert.ok(near(typing[0].t, 0.5) && near(typing[0].end, 1.9), r.text);
  assert.ok(loud.some((m) => m.type === 'move' && near(m.peak, 4.7, 0.2)), 'the scanner crossing is a move');
  assert.ok(!loud.some((m) => m.type === 'land' && m.t > 4.5 && m.t < 5.5), 'leaving the picture is not a landing');
});

// ---------------------------------------------------------------- game

test('game folder: likely events are listed with file and line', async () => {
  const game = join(dir, 'game');
  for (const d of ['src', 'node_modules/lib']) mkdirSync(join(game, d), { recursive: true });
  writeFileSync(join(game, 'src', 'player.js'), [
    'export function jump(p) {', // 1
    '  p.vy = -JUMP_SPEED;',
    '}',
    'export function update(p) {', // 4
    '  if (p.y > floor) { p.air = false; }',
    '  if (touching(p, coin)) { score += 10; }',
    '  // explode() in a comment does not count',
    '  const note = "you die here";',
    '}',
    'button.addEventListener("click", () => startGame());', // 10
  ].join('\n'));
  writeFileSync(join(game, 'src', 'enemy.gd'), 'extends Node\n\nfunc explode():\n\tqueue_free()\n');
  writeFileSync(join(game, 'node_modules/lib', 'x.js'), 'function shoot() {}\n');
  const r = await scan(game);
  assert.equal(r.kind, 'game');
  const at = (type) => r.moments.filter((m) => m.type === type).map((m) => `${m.file}:${m.line}`);
  assert.deepEqual(at('jump'), ['src/player.js:1']);
  assert.deepEqual(at('land'), ['src/player.js:5']);
  assert.deepEqual(at('score'), ['src/player.js:6']);
  assert.deepEqual(at('explode'), ['src/enemy.gd:3']);
  assert.equal(at('start').length, 1);
  assert.deepEqual(at('die'), []); assert.deepEqual(at('shoot'), []);
  for (const m of r.moments) { assert.ok(r.text.includes(`${m.file}:${m.line}`)); assert.ok(m.sound && m.like && m.code); }
});

test('the example game: its events are found', async () => {
  const r = await scan(here('../examples/game'));
  for (const type of ['jump', 'land', 'pickup', 'hit']) assert.ok(r.moments.some((m) => m.type === type && m.file && m.line > 0), `${type}\n${r.text}`);
});

// ---------------------------------------------------------------- mistakes

test('a bad target or option gets a clear error', async () => {
  await assert.rejects(scan(join(dir, 'nothing.mp4')), /Nothing at .*nothing\.mp4.*HTML file.*video file.*folder of a game/);
  await assert.rejects(scan(), /scan needs a path/);
  writeFileSync(join(dir, 'notes.pdf'), 'x');
  await assert.rejects(scan(join(dir, 'notes.pdf')), /cannot read "\.pdf" files\. Use HTML .*video .*game folder/);
  writeFileSync(join(dir, 'broken.mp4'), 'not a video');
  await assert.rejects(scan(join(dir, 'broken.mp4')), /No picture found in .*broken\.mp4/);
  mkdirSync(join(dir, 'empty'));
  await assert.rejects(scan(join(dir, 'empty')), /No code found/);
  await assert.rejects(scan(motion, { lenght: 3 }), /no option "lenght"\. Use: kind, length/);
  await assert.rejects(scan(motion, { fps: -1 }), /"fps" must be a number above 0/);
  await assert.rejects(scan(motion, { kind: 'movie' }), /no kind "movie"\. Use: html, video, game/);
});

test('without Playwright, an HTML page gets an error that says how to install it', () => {
  // A copy of scan.js in a folder with no node_modules cannot import playwright.
  const alone = join(dir, 'alone'); mkdirSync(alone);
  copyFileSync(here('../src/scan.js'), join(alone, 'scan.mjs'));
  writeFileSync(join(alone, 'page.html'), '<p>hi</p>');
  const out = run(process.execPath, ['--input-type=module', '-e', `const { scan } = await import(${JSON.stringify(pathToFileURL(join(alone, 'scan.mjs')).href)}); await scan(${JSON.stringify(join(alone, 'page.html'))}).then(() => console.log('no error'), (e) => console.log(e.message))`]);
  assert.match(out, /needs Playwright, which is optional and not installed\. Run: npm install playwright && npx playwright install/);
});
