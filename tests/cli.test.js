// The command line, the MCP server and docs, used the way an agent uses them: as separate processes, with real files.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { CUE } from '../src/core.js';
import { MATERIAL, NAME, ROOMS } from '../src/dsp.js';
import { TOPICS, docs } from '../src/docs.js';
import { INSTRUMENTS } from '../src/instruments.js';
import { instruments } from '../src/jam.js';
import { libraryInfo } from '../src/library.js';
import { CHORD } from '../src/music.js';
import { runFile } from '../src/run.js';
import { withBrowser } from '../src/scan.js';
import { SCALES } from '../src/theory.js';

const BIN = fileURLToPath(new URL('../bin/foley.js', import.meta.url)), SRC = fileURLToPath(new URL('../src/', import.meta.url));
const home = realpathSync(mkdtempSync(join(tmpdir(), 'cli-test-'))), video = join(home, 'clip.mp4'), PNG = '89504e470d0a1a0a';
const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
const folder = (name, files = {}) => { const d = join(home, name); mkdirSync(d, { recursive: true }); for (const [f, text] of Object.entries(files)) writeFileSync(join(d, f), text); return d; };
const tool = (command, args) => { const r = spawnSync(command, args, { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout; };
/** The compressed picture itself, without the box it is in: equal hashes mean it was copied, not encoded again. */
const picture = (f) => tool('ffmpeg', ['-v', 'error', '-i', f, '-map', '0:v', '-c', 'copy', '-f', 'streamhash', '-hash', 'sha256', '-']);
const probe = (f) => JSON.parse(tool('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', f]));

const run = (args, { input, cwd = home } = {}) => new Promise((done) => {
  const p = spawn(process.execPath, [BIN, ...args], { cwd }); let out = '', err = '';
  p.stdout.on('data', (d) => (out += d)); p.stderr.on('data', (d) => (err += d));
  p.on('close', (code) => done({ code, out, err })); p.stdin.end(input);
});
const ok = async (args, options) => { const r = await run(args, options); assert.equal(r.code, 0, `${args.join(' ')}\n${r.out}${r.err}`); return r; };

const SOUND = `import { sound, music, scene } from '${NAME}';
const land = sound('card lands', (s) => { s.click(900, 7000).gain(-6); s.ring('wood', { pitch: 0.8 }); s.noise(0.2).low([3000, 400]).fade(0.002, 0.04).gain(-10); });
const bed = music({ bpm: 90, fit: { length: 6 } }, (m) => { m.chords('Am9 | Fmaj7', { inst: 'felt' }); });
console.log('printed by the code');
export default scene({ video: 'clip.mp4' }, [[0, bed, { gain: -8 }], [1.25, land], [3.5, land, { take: 1, gain: -4 }]]);
`;
const KIT = `import { kit, library } from '${NAME}';\nexport default kit({ jump: { takes: 2, make: (seed) => library.jump({ seed }) }, coin: library.coin() });\n`;

before(() => tool('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=30:d=6', '-f', 'lavfi', '-i', 'color=c=white:s=48x48:r=30:d=6', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=6',
  '-filter_complex', "[0][1]overlay=x='if(lt(t,1),20,min(20+(t-1)*500,250))':y=66,format=yuv420p[v]", '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-c:a', 'aac', '-shortest', video]));
after(() => rmSync(home, { recursive: true, force: true }));

// ---------- docs ----------
const ALL = docs(), blocks = (kind) => [...ALL.matchAll(new RegExp('```js' + kind + '\\n([\\s\\S]*?)```', 'g'))].map((m) => m[1]);

test('docs lists everything the code has, and every topic is a part of the whole', () => {
  for (const name of [...Object.keys(INSTRUMENTS), ...Object.keys(instruments()), ...Object.keys(libraryInfo)]) assert.ok(ALL.includes(`\`${name}\``), name);
  for (const name of Object.keys(MATERIAL).concat(Object.keys(ROOMS))) assert.ok(ALL.includes(`\`${name}\``), name);
  for (const ending of Object.keys(CHORD)) assert.ok(ALL.includes(ending), ending);
  for (const scale of Object.keys(SCALES)) assert.ok(docs('theory').includes(scale), `scale ${scale}`);
  for (const option of CUE) assert.ok(ALL.includes(`\`${option}\``), option);
  for (const t of ['jam', 'theory', 'styles', 'instruments', 'studio']) assert.ok(TOPICS.includes(t), `topic ${t}`);
  assert.match(docs('jam'), /Euclid[\s\S]*perlin[\s\S]*\.duck/);
  assert.match(docs('instruments'), /Recorded[\s\S]*Synths[\s\S]*Built-in/);
  assert.match(docs('studio'), /foley studio[\s\S]*bar boundary/);
  const codes = new Set([...readFileSync(join(SRC, 'report.js'), 'utf8').matchAll(/(?:note\(|code: )'([a-z-]+)'/g)].map((m) => m[1]));
  assert.ok(codes.size >= 8); for (const code of codes) assert.ok(ALL.includes(`\`${code}\``), `report code ${code}`);
  const build = new URL('../../BUILD.md', import.meta.url);
  if (existsSync(build)) { const rules = readFileSync(build, 'utf8').split('Put these taste rules in it:')[1].split('## ')[0].match(/^\d\. .*$/gm); assert.equal(rules.length, 8); for (const r of rules) assert.ok(ALL.includes(r), r); }
  for (const t of TOPICS) assert.ok(ALL.includes(docs(t)), t);
  assert.ok(docs('music').length < ALL.length / 2); assert.ok(ALL.length < 40000, `docs are ${ALL.length} characters: too long for one tool answer`);
  assert.throws(() => docs('nope'), /No docs topic "nope". Use: start, sound/);
});

test('every example in docs runs, with no problems in its report', async () => {
  const all = blocks(''); assert.ok(all.length >= 11); let next = 0;
  await Promise.all([0, 1, 2].map(async () => {
    for (let i; (i = next++) < all.length;) {
      const dir = folder(`docs${i}`, { 'sound.js': all[i] }); copyFileSync(video, join(dir, 'clip.mp4'));
      const r = await runFile(join(dir, 'sound.js'), { videoSeconds: 6, spectrogram: false });
      assert.ok(r.ok, `example ${i + 1}: ${r.error?.text}\n${all[i]}`);
      assert.deepEqual(r.report.notes.map((n) => `${n.code}: ${n.message}`), [], `example ${i + 1}`);
    }
  }));
});

test('the browser game example in docs plays in a real browser', async () => {
  const [main] = blocks(' browser'), kitCode = blocks('').find((b) => b.includes('export default kit('));
  const files = { '/': '<!doctype html><title>game</title><script type="module" src="main.js"></script>', '/main.js': `${main}\nwindow.sfx = sfx;`, '/sound.js': kitCode };
  const server = createServer((q, a) => {
    const path = q.url.split('?')[0], engine = path.startsWith(`/${NAME}/`) && join(SRC, path.slice(NAME.length + 2)), body = files[path] ?? (engine && existsSync(engine) ? readFileSync(engine) : null);
    a.writeHead(body === null ? 404 : 200, { 'content-type': path === '/' ? 'text/html' : 'text/javascript' }); a.end(body ?? '');
  });
  await new Promise((go) => server.listen(0, '127.0.0.1', go));
  try {
    await withBrowser(async (browser) => {
      const page = await browser.newPage(), errors = [];
      page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.waitForFunction(() => window.sfx, null, { timeout: 30000 });
      await page.mouse.click(10, 10); await page.keyboard.press('Space');
      const got = await page.evaluate(async () => {
        await window.sfx.ready; await new Promise((go) => setTimeout(go, 300));
        const played = !!window.sfx.play('jump'); window.sfx.stop('theme', { fade: 0.1 }); window.sfx.volume(0.5, 'music'); window.sfx.mute(true);
        return { played, has: window.sfx.has('theme'), errors: window.sfx.errors, names: window.sfx.names };
      });
      assert.deepEqual(got, { played: true, has: true, errors: [], names: ['jump', 'coin', 'theme'] }); assert.deepEqual(errors, []);
    });
  } finally { server.close(); server.closeAllConnections(); }
});

// ---------- command line ----------
test('help, version and wrong commands', async () => {
  const help = (await ok([])).out; assert.equal((await ok(['help'])).out, help); assert.equal((await ok(['--help'])).out, help);
  assert.match((await ok(['--version'])).out, /^\d+\.\d+\.\d+/);
  const flags = { listen: '--from', match: '--code', audition: '--patch', describe: '--json', takes: '--count', scan: '--per-second', render: '--keep-audio', check: '--strict', review: '--export', kit: '--out', docs: '--json', mcp: '--json', studio: '--export', instruments: '--json', styles: '--json' };
  for (const [command, flag] of Object.entries(flags)) {
    assert.ok(help.includes(`${NAME} ${command}`), command);
    const own = (await ok([command, '--help'])).out; assert.ok(own.includes(flag), `${command} ${flag}`); assert.equal((await ok(['help', command])).out, own);
  }
  for (const [args, say] of [[['dance'], /No command "dance". Use: takes, scan, render, check, review, kit, docs, mcp/], [['render'], /render needs a file/], [['render', 'a.js', '--loud'], /render has no flag "--loud". Use: --code/], [['check'], /check needs <sound.js>/], [['scan'], /scan needs/], [['review'], /review needs/], [['kit'], /kit needs/], [['mcp', 'x'], /takes nothing/], [['render', 'a.js', '--timeout', 'soon'], /--timeout needs a number/], [['render', 'a.js', '--code', 'x'], /not both/]]) {
    const r = await run(args); assert.equal(r.code, 2, `${args} ${r.err}`); assert.match(r.err, say); assert.equal(r.out, '');
  }
  const j = await run(['check', '--json']); assert.equal(JSON.parse(j.out).error.type, 'usage');
});

test('docs, instruments and styles commands', async () => {
  assert.equal((await ok(['docs'])).out, `${ALL}\n`); assert.equal((await ok(['docs', 'taste'])).out, `${docs('taste')}\n`);
  assert.equal((await ok(['docs', 'jam'])).out, `${docs('jam')}\n`);
  assert.equal((await ok(['docs', 'theory'])).out, `${docs('theory')}\n`);
  assert.equal((await ok(['docs', 'instruments'])).out, `${docs('instruments')}\n`);
  assert.equal((await ok(['docs', 'studio'])).out, `${docs('studio')}\n`);
  assert.equal(JSON.parse((await ok(['docs', 'music', '--json'])).out).topic, 'music');
  const r = await run(['docs', 'cooking']); assert.equal(r.code, 1); assert.match(r.err, /No docs topic "cooking". Use: start/);

  const instOut = (await ok(['instruments'])).out;
  assert.match(instOut, /Recorded \(CC0 1\.0\)/); assert.match(instOut, /Synths/); assert.match(instOut, /Built-in/);
  const instJson = JSON.parse((await ok(['instruments', '--json'])).out);
  assert.equal(instJson.count, Object.keys(instruments()).length);
  assert.ok(instJson.groups.sample.includes('grand'));
  assert.ok(instJson.groups.synth.includes('tinepiano'));
  assert.ok(instJson.groups.built.includes('felt'));
  assert.ok(instJson.groups.patch.includes('sub808'));
  assert.ok(JSON.parse((await ok(['instruments', 'patches', '--json'])).out).groups.patch.includes('reese'));
  const recJson = JSON.parse((await ok(['instruments', 'recorded', '--json'])).out);
  assert.ok(recJson.count > 0 && recJson.groups.synth.length === 0 && recJson.groups.built.length === 0);
  const noInst = await run(['instruments', 'nope_instrument_xyz']); assert.equal(noInst.code, 1); assert.match(noInst.err, /No instruments matching/);

  if (existsSync(join(SRC, 'styles.js'))) {
    const stOut = (await ok(['styles'])).out;
    for (const s of ['jazz', 'lofi', 'amapiano', 'afrobeats', 'house', 'techno', 'dnb', 'dub', 'ambient', 'cinematic']) assert.ok(stOut.includes(s), s);
    const stList = JSON.parse((await ok(['styles', '--json'])).out);
    assert.ok(Array.isArray(stList.styles) && stList.styles.length >= 10);
    const jazzOut = (await ok(['styles', 'jazz'])).out;
    assert.match(jazzOut, /BPM:/); assert.match(jazzOut, /Progressions:/); assert.match(jazzOut, /Starter code:/);
    const jazzJson = JSON.parse((await ok(['styles', 'jazz', '--json'])).out);
    assert.equal(jazzJson.id, 'jazz'); assert.ok(jazzJson.starter.includes('jam('));
    const noStyle = await run(['styles', 'polka_xyz']); assert.equal(noStyle.code, 1); assert.match(noStyle.err, /style/i);
  }
});

test('render puts sound on a video: picture copied untouched, original never changed', async () => {
  const dir = folder('render', { 'sound.js': SOUND }); copyFileSync(video, join(dir, 'clip.mp4'));
  const before = sha(join(dir, 'clip.mp4')), r = await ok(['render', join(dir, 'sound.js'), '--json']), got = JSON.parse(r.out);
  assert.equal(got.video, join(dir, 'sound-out', 'clip-sound.mp4')); assert.equal(sha(join(dir, 'clip.mp4')), before);
  assert.equal(picture(got.video), picture(join(dir, 'clip.mp4')));
  const info = probe(got.video), audio = info.streams.filter((s) => s.codec_type === 'audio'); assert.equal(audio.length, 1); assert.equal(audio[0].codec_name, 'aac'); assert.ok(Math.abs(+info.format.duration - 6) < 0.05);
  assert.equal(readFileSync(got.spectrogram).subarray(0, 8).toString('hex'), PNG); assert.equal(readFileSync(got.wav).length, 44 + 6 * 48000 * 6);
  assert.equal(got.report.summary.effects, 2); assert.match(got.text, /printed by the code/);
  const kept = JSON.parse((await ok(['render', 'sound.js', '--keep-audio=-18', '--out', 'loud', '--json'], { cwd: dir })).out);
  assert.equal(kept.keptAudio, true); assert.equal(picture(kept.video), picture(video)); assert.notEqual(sha(kept.video), sha(got.video));
  // giving the finished file back in must not overwrite it
  const again = await run(['render', join(dir, 'sound.js'), '--video', got.video]); assert.equal(sha(join(dir, 'clip.mp4')), before);
  assert.equal(again.code, 0, again.out); assert.ok(existsSync(join(dir, 'sound-out', 'clip-sound-sound.mp4')));
});

test('render takes the code as text, from a flag or stdin, and backs up what was there', async () => {
  const dir = folder('text', { 'sound.js': 'export default 1;\n' }), plain = `import { sound } from '${NAME}';\nexport default sound('tap', (s) => { s.click(); s.ring('wood'); });\n`;
  const a = await ok(['render', '--code', plain, '--dir', dir]); assert.match(a.out, /sound: .*sound\.wav/); assert.match(a.out, /No problems found/);
  assert.equal(readFileSync(join(dir, 'sound.js'), 'utf8'), plain); assert.equal(readFileSync(join(dir, 'sound-backups', 'sound-1.js'), 'utf8'), 'export default 1;\n');
  const b = await ok(['render', '-', '--dir', folder('stdin'), '--video', video], { input: SOUND });
  assert.match(b.out, /video with sound: .*stdin\/sound-out\/clip-sound\.mp4/); assert.equal(picture(join(home, 'stdin', 'sound-out', 'clip-sound.mp4')), picture(video));
});

test('render and check say what went wrong, and check writes nothing', async () => {
  const dir = folder('check', { 'sound.js': SOUND, 'bad.js': `import { sound } from '${NAME}';\nexport default sound('x', (s) => { s.ring('wod'); });\n`, 'busy.js': `import { sound, scene } from '${NAME}';\nconst t = sound('t', (s) => { s.click(); });\nexport default scene({ length: 1 }, [[0.1, t], [0.13, t]]);\n` });
  copyFileSync(video, join(dir, 'clip.mp4'));
  const good = await ok(['check', join(dir, 'sound.js')]); assert.match(good.out, /report: scene/); assert.deepEqual(readdirSync(dir).sort(), ['bad.js', 'busy.js', 'clip.mp4', 'sound.js']);
  const bad = await run(['render', join(dir, 'bad.js')]); assert.equal(bad.code, 1); assert.match(bad.out, /FAILED: No material "wod". Use: wood/); assert.match(bad.out, /bad\.js:2/);
  assert.match((await ok(['check', join(dir, 'busy.js')])).out, /\[double\]/); assert.equal((await run(['check', join(dir, 'busy.js'), '--strict'])).code, 1);
  const none = await run(['check', join(dir, 'gone.js')]); assert.equal(none.code, 1); assert.match(none.out, /There is no file/);
});

test('scan, kit and review commands', async () => {
  const seen = JSON.parse((await ok(['scan', video, '--out', join(home, 'frames'), '--json'])).out);
  assert.equal(seen.kind, 'video'); assert.ok(seen.moments.length > 0, seen.text); assert.equal(readFileSync(seen.frames[0]).subarray(0, 8).toString('hex'), PNG);
  const lost = await run(['scan', join(home, 'nothing.mp4')]); assert.equal(lost.code, 1); assert.match(lost.err, /Nothing at/);

  const game = folder('kit', { 'sound.js': KIT }), made = await ok(['kit', join(game, 'sound.js')]);
  assert.match(made.out, /game sounds: 3 WAV files/); for (const f of ['jump_1.wav', 'jump_2.wav', 'coin_1.wav', 'sounds.json']) assert.ok(existsSync(join(game, 'sound-out', f)), f);
  const notKit = folder('notkit', { 'sound.js': SOUND }), wrong = await run(['kit', join(notKit, 'sound.js')]); assert.equal(wrong.code, 1); assert.match(wrong.out, /exports a scene, not a kit/);

  const dir = folder('review', { 'sound.js': SOUND }); copyFileSync(video, join(dir, 'clip.mp4'));
  await ok(['review', join(dir, 'sound.js'), '--export', join(dir, 'page.html')]); assert.match(readFileSync(join(dir, 'page.html'), 'utf8'), /card lands/);
  const p = spawn(process.execPath, [BIN, 'review', join(dir, 'sound.js'), '--no-open']), closed = new Promise((go) => p.on('close', go));
  try {
    const url = await new Promise((yes, no) => { let out = ''; p.stdout.on('data', (d) => { out += d; const m = /(http:\/\/\S+)/.exec(out); if (m) yes(m[1]); }); p.on('close', () => no(new Error(`review stopped: ${out}`))); });
    assert.equal((await fetch(url)).status, 200);
    p.kill('SIGINT'); assert.equal(await closed, 0);
  } finally { p.kill('SIGKILL'); }
});

// ---------- MCP ----------
function connect(cwd) {
  const p = spawn(process.execPath, [BIN, 'mcp'], { cwd }), lines = [], waiting = new Map(); let id = 0, err = '';
  p.stderr.on('data', (d) => (err += d));
  createInterface({ input: p.stdout }).on('line', (line) => { lines.push(line); let m; try { m = JSON.parse(line); } catch { return; } waiting.get(m.id)?.(m); });
  const send = (line) => p.stdin.write(`${line}\n`);
  const request = (method, params, key = ++id) => new Promise((done) => { waiting.set(key, done); send(JSON.stringify({ jsonrpc: '2.0', id: key, method, params })); });
  const call = async (name, args) => { const m = await request('tools/call', { name, arguments: args }); assert.ok(m.result, JSON.stringify(m.error)); const { content, structuredContent: data, isError = false } = m.result; assert.ok(data, name); if (isError) assert.ok(data.next, name); return { data, isError, content, text: content.filter((c) => c.type === 'text').map((c) => c.text).join('\n'), images: content.filter((c) => c.type === 'image') }; };
  const next = (key) => new Promise((done) => waiting.set(key, done));
  const end = () => new Promise((done) => { p.on('close', (code) => done({ code, err })); p.stdin.end(); });
  return { request, call, send, next, end, lines, kill: () => p.kill('SIGKILL') };
}
const isPng = (image) => image.mimeType === 'image/png' && Buffer.from(image.data, 'base64').subarray(0, 8).toString('hex') === PNG;

test('MCP: every tool, bad input, pictures, and nothing but protocol on stdout', async () => {
  const dir = folder('mcp', { 'kit.js': KIT }); copyFileSync(video, join(dir, 'clip.mp4'));
  const m = connect(dir), before = sha(join(dir, 'clip.mp4'));
  try {
    const hello = (await m.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })).result;
    assert.equal(hello.protocolVersion, '2025-06-18'); assert.equal(hello.serverInfo.name, NAME); assert.ok(hello.capabilities.tools); assert.match(hello.instructions, /scan[\s\S]*docs[\s\S]*render[\s\S]*NOBODY HAS LISTENED/);
    assert.ok(!/no recordings/i.test(hello.instructions), 'instructions should not claim no recordings');
    assert.match(hello.instructions, /jam\(\)[\s\S]*studio/i);
    m.send(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }));
    assert.deepEqual((await m.request('ping')).result, {});
    const { tools } = (await m.request('tools/list')).result;
    assert.deepEqual(tools.map((t) => t.name), ['scan', 'render', 'takes', 'check', 'review', 'kit', 'docs', 'studio', 'listen', 'match', 'audition', 'describe']);
    for (const t of tools) { assert.ok(t.description.length > 40, t.name); assert.equal(t.inputSchema.type, 'object'); assert.equal(t.run, undefined); }
    const studioTool = tools.find((t) => t.name === 'studio');
    assert.equal(studioTool.inputSchema.properties.path.type, 'string');
    assert.equal(studioTool.inputSchema.properties.open.type, 'boolean');
    assert.deepEqual(studioTool.inputSchema.required, []);
    assert.match(studioTool.description, /live-reload/i);

    assert.equal((await m.call('docs', {})).text, ALL); assert.equal((await m.call('docs', { topic: 'game' })).text, docs('game'));
    assert.equal((await m.call('docs', { topic: 'jam' })).text, docs('jam'));
    assert.equal((await m.call('docs', { topic: 'studio' })).text, docs('studio'));

    const seen = await m.call('scan', { target: join(dir, 'clip.mp4') });
    assert.equal(seen.isError, false, seen.text); assert.match(seen.text, /LOOK FIRST/); assert.ok(seen.images.length >= 1 && seen.images.every(isPng));

    const made = await m.call('render', { code: SOUND, dir, video: 'clip.mp4' });
    assert.equal(made.isError, false, made.text); assert.match(made.text, /video with sound: .*clip-sound\.mp4/); assert.match(made.text, /report: scene/); assert.match(made.text, /printed by the code/);
    assert.equal(made.images.length, 1); assert.ok(isPng(made.images[0]));
    assert.equal(picture(join(dir, 'sound-out', 'clip-sound.mp4')), picture(video)); assert.equal(sha(join(dir, 'clip.mp4')), before);
    const byPath = await m.call('render', { path: join(dir, 'sound.js'), out: 'two' }); assert.equal(byPath.isError, false, byPath.text); assert.match(byPath.text, /two\/clip-sound\.mp4/);

    const checked = await m.call('check', { path: join(dir, 'sound.js') }); assert.equal(checked.isError, false, checked.text); assert.match(checked.text, /report: scene/); assert.equal(checked.images.length, 0);

    const game = await m.call('kit', { path: join(dir, 'kit.js'), out: 'game' }); assert.equal(game.isError, false, game.text); assert.match(game.text, /3 WAV files/); assert.ok(existsSync(join(dir, 'game', 'sounds.json')));

    const page = await m.call('review', { path: join(dir, 'sound.js'), open: false }); assert.equal(page.isError, false, page.text);
    const url = /(http:\/\/\S+)/.exec(page.text)[1]; assert.equal((await fetch(url)).status, 200);
    assert.ok((await m.call('review', { path: join(dir, 'sound.js'), open: false })).text.includes(url), 'the same page, not a second server');

    let studioUrl = null;
    if (existsSync(join(SRC, 'studio.js'))) {
      const st = await m.call('studio', { path: join(dir, 'sound.js'), open: false }); assert.equal(st.isError, false, st.text);
      studioUrl = /(http:\/\/\S+)/.exec(st.text)[1]; assert.equal((await fetch(studioUrl)).status, 200);
      assert.match(st.text, /next bar boundary/i);
      assert.ok((await m.call('studio', { path: join(dir, 'sound.js'), open: false })).text.includes(studioUrl), 'the same studio, not a second server');
    }

    // bad input comes back as words the agent can act on
    for (const [name, args, say] of [
      ['render', {}, /either path .* or code/], ['render', { code: 'x', path: 'y' }, /not both/], ['render', { code: 5 }, /"code" should be a string/], ['render', { sound: 'x' }, /no argument "sound". Use: code, path/],
      ['render', { code: "import { sound } from 'foley';\nexport default sound('x', (s) => { s.nois(1); });", dir: join(dir, 'broken') }, /FAILED: .*nois is not a function[\s\S]*sound\.js:2/],
      ['check', {}, /"path" is needed/], ['docs', { topic: 'cooking' }, /cannot be "cooking". Use: start/], ['scan', { target: join(dir, 'no.mp4') }, /Nothing at/], ['scan', { target: 'x', kind: 'audio' }, /cannot be "audio"/],
      ['review', { path: join(dir, 'no.js') }, /no\.js/], ['studio', { path: 5 }, /"path" should be a string/], ['studio', { path: join(dir, 'no.js'), open: false }, /no\.js/], ['kit', { path: join(dir, 'sound.js') }, /not a kit/],
    ]) { const r = await m.call(name, args); assert.equal(r.isError, true, `${name} ${JSON.stringify(args)}`); assert.match(r.text, say); }
    assert.equal((await m.request('tools/call', { name: 'sing' })).error.code, -32602);
    assert.equal((await m.request('resources/list')).error.code, -32601);
    const junk = m.next(null); m.send('this is not json'); assert.equal((await junk).error.code, -32700);
    const half = m.next(99); m.send('{"id":99,"method":"ping"}'); assert.equal((await half).error.code, -32600);
    assert.deepEqual((await m.request('ping')).result, {});

    const { code, err } = await m.end(); assert.equal(code, 0, err);
    await assert.rejects(fetch(url), 'the review page closes with the server');
    if (studioUrl) await assert.rejects(fetch(studioUrl), 'the studio closes with the server');
    for (const line of m.lines) assert.equal(JSON.parse(line).jsonrpc, '2.0', line.slice(0, 200));
  } finally { m.kill(); }
});

test('takes ranks explicit song seeds and writes the winning project render', async () => {
  const song = "tempo(120)\nbars(1)\nseed(99)\na: beat('hat', 'x*8').force(perlin.range(0.2,1))\n";
  const cwd = folder('takes', { 'song.js': song, 'project.mjs': "import {sound,scene} from 'foley'; export default scene({}, [[0,sound('noise',s=>s.noise(.2).fade())]])" });
  const r = JSON.parse((await ok(['takes','song.js','--count','6','--target','film','--json'],{cwd})).out);
  assert.equal(r.ranking.length,6);
  assert.ok(new Set(r.ranking.map(x=>x.score.parts.air.value)).size > 1);
  writeFileSync(join(cwd,'winner.js'),song.replace('99',r.ranking[0].seed));
  const winner = await runFile(join(cwd,'winner.js'),{spectrogram:false});
  assert.equal(sha(r.wav),sha(winner.wav));
  const m = connect(cwd);
  try {
    const a = await m.call('takes',{path:join(cwd,'project.mjs'),out:join(cwd,'pick.wav'),count:2,target:'sfx'});
    assert.match(a.text,/Best seed/);
    assert.ok(existsSync(join(cwd,'pick.wav')));
  } finally { await m.end(); }
});


test('stdio: inline songs, analysis, images and sandbox errors', async () => {
  const cwd = folder('analysis', {}), m = connect(cwd);
  const code = "import {sound} from 'foley'; export default sound('tone',s=>s.tone(440,.4))";
  try {
    const checked = await m.call('check', { code });
    assert.ok(checked.data.report, checked.text);
    const info = await m.call('describe', { name: 'delay' });
    assert.equal(info.data.options.time[3], 'bars');
    const made = await m.call('audition', { code });
    assert.equal(made.isError, false, made.text);
    assert.ok(isPng(made.images[0]));
    assert.ok(existsSync(made.data.wav));
    const heard = await m.call('listen', { code });
    assert.ok(Math.abs(heard.data.pitchHz-440)<2, heard.text);
    const match = await m.call('match', { ref: made.data.wav, code });
    assert.equal(match.data.total, 100);
    const nope = await m.call('listen', { code: "import 'node:child_process';" });
    assert.equal(nope.isError, true); assert.match(nope.text, /blocked/);
    const bad = await m.call('describe', {name:'nonexistent'});
    assert.match(bad.text,/nonexistent.*Choose/);
    rmSync(dirname(made.data.wav), {recursive:true,force:true});
  } finally { await m.end(); }
});


test('CLI: audition inline patches and effects, listen, match and describe', async t => {
  const json = async args => JSON.parse((await ok([...args,'--json'])).out);
  const spec = await json(['describe','reese']);
  assert.ok(spec.spec.osc.length);
  assert.deepEqual((await json(['describe','pan'])).range, [-1,1]);
  for (const args of [['--patch',"{osc:[{wave:'sine'}]}"], ['--fx','delay({time:.125})','--phrase','C4 ~ E4 G4']]) {
    const r = await json(['audition',...args,'--track']);
    t.after(()=>rmSync(dirname(r.wav),{recursive:true,force:true}));
    assert.ok(existsSync(r.spectrogram));
    assert.ok(r.measurements.track.length);
    assert.equal((await json(['listen',r.wav])).seconds,r.measurements.seconds);
    assert.equal((await json(['match',r.wav,r.wav])).total,100);
  }
});
