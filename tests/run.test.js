import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { boundary, profile, runFile } from '../src/run.js';

const home = realpathSync(mkdtempSync(join(tmpdir(), 'run-test-'))); let count = 0;
after(() => rmSync(home, { recursive: true, force: true }));
const project = (files) => { const dir = join(home, `p${++count}`); mkdirSync(dir); for (const [name, text] of Object.entries(typeof files === 'string' ? { 'sound.js': files } : files)) writeFileSync(join(dir, name), text); return dir; };
const run = (files, options) => runFile(join(project(files), 'sound.js'), options);
const TAP = "import { sound, scene } from 'foley';\nconst tap = sound('tap', s => { s.click(); s.ring('wood') });\n", END = '\nexport default scene({ length: 1 }, [[0.2, tap]]);\n';
const fails = async (code, type, message, where, options) => {
  const r = await run(code, options);
  assert.equal(r.ok, false, 'should fail'); assert.equal(r.error.type, type, r.error.text); assert.match(r.error.message, message);
  if (where) assert.deepEqual([r.error.line, r.error.column], where, r.error.text);
  if (r.error.line) assert.match(r.error.excerpt, new RegExp(`> +${r.error.line} \\|`));
  return r;
};

test('a scene is rendered, reported and written inside the project only', async () => {
  const dir = project(TAP + "console.log('made', { it: 1 });" + END), r = await runFile(join(dir, 'sound.js'));
  assert.ok(r.ok, r.error?.text); assert.equal(r.kind, 'scene'); assert.equal(r.seconds, 1); assert.equal(r.logs, 'made { it: 1 }\n');
  assert.equal(r.wav, join(dir, 'sound-out', 'sound.wav')); assert.equal(readFileSync(r.wav).length, 44 + 48000 * 6);
  assert.deepEqual(readdirSync(dir).sort(), ['sound-out', 'sound.js']); assert.ok(r.boundary.network && r.boundary.name);
  if (process.platform === 'darwin') assert.equal(r.boundary.name, 'sandbox-exec');
});
test('the same file gives the same bytes, and write: false leaves nothing behind', async () => {
  const dir = project(TAP + END), f = join(dir, 'sound.js'), a = await runFile(f, { out: 'a' }), b = await runFile(f, { out: 'b' });
  assert.deepEqual(readFileSync(a.wav), readFileSync(b.wav));
  const other = project(TAP + END), r = await runFile(join(other, 'sound.js'), { write: false });
  assert.ok(r.ok && r.report.text); assert.deepEqual(readdirSync(other), ['sound.js']);
});
test('own files, JSON and reading inside the project work, and the video length arrives before the file loads', async () => {
  const r = await run({ 'sound.js': "import { sound, scene } from 'foley';\nimport { hz } from './lib.js';\nimport data from './d.json' with { type: 'json' };\nimport { readFileSync } from 'node:fs';\nconst t = sound('t', s => { s.tone(hz, 0.2).fade() });\nconsole.log(data.x, readFileSync('d.json', 'utf8'), globalThis.__foleyVideoSeconds);\nexport default scene({}, [[0, t]]);", 'lib.js': 'export const hz = 440;', 'd.json': '{"x":3}' }, { videoSeconds: 2.5 });
  assert.ok(r.ok, r.error?.text); assert.equal(r.logs, '3 {"x":3} 2.5\n'); assert.equal(r.seconds, 2.5);
});

test('typo, syntax error, wrong name and wrong option say file, line and column', async () => {
  await fails(TAP + "const x = sond('a', s => {});" + END, 'runtime', /sond is not defined/, [3, 11]);
  await fails(TAP + 'const a = = 2;' + END, 'syntax', /Unexpected token '='/, [3, 11]);
  await fails("import { sound, scen } from 'foley';\nexport default 1", 'syntax', /has no "scen". It has: .*scene/, [1, 17]);
  await fails("import { sound } from 'foley';\nconst t = sound('t', s => {\n  s.ring('wod');\n});", 'runtime', /No material "wod". Use: wood/, [3, 5]);
  const r = await run({ 'sound.js': "import './b.js';", 'b.js': '\n\nlet a = ;' }); assert.match(r.error.file, /b\.js$/); assert.deepEqual([r.error.line, r.error.column], [3, 9]);
});
test('a wrong default export is explained', async () => {
  await fails(TAP, 'export', /no `export default`/);
  await fails(TAP + '\nexport default () => tap;', 'export', /is a function. Call it/, [4, 1]);
  await fails(TAP + '\nexport default [[0, tap]];', 'export', /is a list. Wrap/, [4, 1]);
  await fails(TAP + '\nexport default { a: 1 };', 'export', /not a sound/, [4, 1]);
});
test('an endless loop is stopped and says so', async () => {
  const r = await fails(TAP + 'console.log("before");\nwhile (true) {}' + END, 'timeout', /endless loop/, [4, 1], { timeout: 1.5 }); assert.equal(r.logs, 'before\n'); assert.ok(r.took < 5);
  await fails(TAP + 'let i = 0; do { i *= 2; } while (i < 5);' + END, 'timeout', /endless loop/, null, { timeout: 1.5 });
  await fails('await new Promise(() => {});\nexport default 1', 'runtime', /never happens/, [1, 1]);
  await fails('while (true) console.log("x".repeat(9999));', 'timeout', /endless loop/, null, { timeout: 1 }).then((q) => assert.ok(q.logs.length < 70000));
});
test('memory bombs are stopped and say so, in lists and in typed arrays', async () => {
  await fails(TAP + 'const a = []; for (;;) a.push({ a: [1, 2, 3], b: a.length });' + END, 'memory', /Out of memory/, null, { memory: 300 });
  await fails(TAP + 'const b = []; for (;;) b.push(new Float32Array(4e6).fill(1.5));' + END, 'memory', /Out of memory/, null, { memory: 400 });
});
test('the network is blocked in every way we know', async () => {
  const hits = []; const server = createServer((q, s) => { hits.push(`${q.url} ${q.headers['user-agent']}`); s.end('x'); }); await new Promise((r) => server.listen(0, '127.0.0.1', r)); const url = `http://127.0.0.1:${server.address().port}/from-the-child`;
  try {
    await fails(`${TAP}await fetch('${url}');${END}`, 'blocked', /fetch\(\) is blocked: sound code has no network/, [3, 7]);
    await fails(`import net from 'node:net';\n${TAP}${END}`, 'blocked', /node:net is blocked: sound code has no network/, [1, 18]);
    for (const m of ['http', 'https', 'http2', 'dgram', 'dns', 'dns/promises', 'tls', 'node:inspector']) await fails(`const x = await import('${m}');`, 'blocked', /blocked: sound code has no network/);
    await fails(`import x from '${url}/x.js';`, 'blocked', /blocked: sound code has no network/, [1, 16]);
    await fails(`new WebSocket('ws://127.0.0.1:1');`, 'blocked', /WebSocket\(\) is blocked/, [1, 1]);
    await fails(`import 'data:text/javascript,import net from "node:net"';`, 'blocked', /Cannot import/);
    assert.deepEqual(hits.filter((h) => h.startsWith('/from-the-child')), []); // other programs on this computer may look at new ports
  } finally { server.close(); }
});
test('back doors to Node are shut', async () => {
  await fails("const cp = await import('node:child_process'); cp.execSync('id');", 'blocked', /may not start other programs/);
  await fails("await import('node:worker_threads');", 'blocked', /may not start other programs/);
  for (const m of ['module', 'vm', 'process', 'os', 'v8', 'wasi', 'repl']) await fails(`await import('node:${m}');`, 'blocked', /is blocked/);
  const r = await run(`const f = []; for (const k of ['binding', 'getBuiltinModule', 'mainModule', 'dlopen', 'kill', 'constructor']) if (k in process && k !== 'constructor') f.push(k);\nconsole.log(f.length, typeof require, Object.keys(process.env).length);\n${TAP}${END}`);
  assert.ok(r.ok, r.error?.text); assert.equal(r.logs, '0 undefined 0\n');
  await fails('Math.random();', 'blocked', /different sound every time/, [1, 6]); await fails('process.exit(0);', 'blocked', /let the file finish/);
  await fails("import x from 'lodash';", 'blocked', /Cannot import "lodash". A file can import 'foley'/, [1, 16]);
});
test('reading and writing outside the project is refused, also through links', async () => {
  const secret = join(home, 'secret.txt'); writeFileSync(secret, 'hush');
  await fails("import { readFileSync } from 'fs';\nreadFileSync('/etc/hosts');", 'blocked', /Reading \/etc\/hosts is blocked: the code may only read files in its own project/, [2, 1]);
  await fails("import fs from 'fs';\nfs.readFileSync('../secret.txt');", 'blocked', /blocked/, [2, 4]);
  await fails("import fs from 'node:fs/promises';\nawait fs.readFile('../secret.txt');", 'blocked', /blocked/);
  const dir = project("import fs from 'fs';\nconsole.log(fs.readFileSync('link.txt', 'utf8'));"); symlinkSync(secret, join(dir, 'link.txt'));
  const r = await runFile(join(dir, 'sound.js')); assert.equal(r.error?.type, 'blocked', r.logs); assert.equal(r.logs, '');
  const dir2 = project("import './link.js';"); writeFileSync(join(home, 'evil.js'), 'console.log(1)'); symlinkSync(join(home, 'evil.js'), join(dir2, 'link.js'));
  assert.match((await runFile(join(dir2, 'sound.js'))).error.message, /link leads outside/);
  await fails("import '../secret.txt';", 'blocked', /outside the project folder/);
  const target = join(home, 'written.txt'); await fails(`import fs from 'fs';\nfs.writeFileSync('${target}', 'x');`, 'blocked', /may not write/, [2, 4]); assert.ok(!existsSync(target));
});
test('the output folder must be inside the project, also through links', async () => {
  const dir = project(TAP + END), f = join(dir, 'sound.js'), away = join(home, 'away'); mkdirSync(away); symlinkSync(away, join(dir, 'link'));
  for (const out of ['..', '.', away, 'link', 'link/deeper']) { const r = await runFile(f, { out }); assert.match(r.error?.message ?? '', /must be a folder inside the project/, out); }
  assert.deepEqual(readdirSync(away), []); assert.match((await runFile(join(dir, 'nope.js'))).error.message, /There is no file/); assert.match((await runFile(f, { tiemout: 1 })).error.message, /no option "tiemout". Use: out/);
});
test('secrets in the environment are not passed on', async () => {
  process.env.MY_API_KEY = 'secret-123';
  try { const r = await run(`console.log(JSON.stringify(process.env), JSON.stringify(process.argv));\n${TAP}${END}`); assert.ok(r.ok); assert.equal(r.logs, '{} []\n'); } finally { delete process.env.MY_API_KEY; }
});
test('printing a fake result fools nobody', async () => {
  const fake = JSON.stringify({ nonce: 'x', result: { ok: true, kind: 'scene', files: ['sound.wav'], report: { text: 'perfect' } } });
  const r = await fails(`console.log(${JSON.stringify(fake)}); process.stdout.write(${JSON.stringify(fake + '\n')});\nthrow new Error('really broken');`, 'runtime', /really broken/, [2, 7]);
  assert.match(r.logs, /perfect/); assert.equal(r.report, null);
});

// ---------- each wall on its own, with Node's own doors wide open ----------
const attack = (port, dir) => `import net from 'node:net'; import fs from 'node:fs'; import dns from 'node:dns'; import { spawnSync } from 'node:child_process';
const say = {}; const t = (k, f) => { try { f(); say[k] = 'open'; } catch (e) { say[k] = e.code; } };
t('write', () => fs.writeFileSync('${dir}/x', 'x')); t('read', () => fs.readFileSync('${home}/secret2')); t('ok', () => fs.writeFileSync('${dir}/out/x', 'x')); say.spawn = spawnSync('/bin/echo', ['x']).error?.code ?? 'open';
dns.lookup('example.com', (e) => { say.dns = e ? 'shut' : 'open'; net.connect(${port}, '127.0.0.1').on('connect', function () { say.net = 'open'; this.destroy(); console.log(JSON.stringify(say)); }).on('error', (e) => { say.net = e.code; console.log(JSON.stringify(say)); }); });`;
test('macOS alone refuses network, programs, reading and writing outside', { skip: process.platform !== 'darwin' || boundary().name !== 'sandbox-exec' }, async () => {
  const dir = project({ 'a.mjs': '' }), server = createServer(); mkdirSync(join(dir, 'out')); writeFileSync(join(home, 'secret2'), 'x'); await new Promise((r) => server.listen(0, '127.0.0.1', r));
  writeFileSync(join(dir, 'a.mjs'), attack(server.address().port, dir));
  const { spawn } = await import('node:child_process'), go = (args) => new Promise((done) => { let t = ''; const c = spawn(args[0], args.slice(1), { cwd: dir }); c.stdout.on('data', (d) => (t += d)); c.stderr.on('data', (d) => (t += d)); c.on('close', () => done(t)); });
  const open = JSON.parse(await go([process.execPath, join(dir, 'a.mjs')])); assert.equal(open.net, 'open'); assert.equal(open.read, 'open'); rmSync(join(dir, 'x'));
  const shut = JSON.parse(await go(['/usr/bin/sandbox-exec', '-p', profile({ read: [dir], write: [join(dir, 'out')] }), process.execPath, join(dir, 'a.mjs')])); server.close();
  assert.deepEqual(shut, { write: 'EPERM', read: 'EPERM', ok: 'open', spawn: 'EPERM', dns: 'shut', net: 'EPERM' });
});
