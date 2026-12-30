#!/usr/bin/env node
// The command line. Every command loads only what it needs. `help` lists them all.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NAME } from '../src/dsp.js';

const NUMBER = 'number', TEXT = 'text', YES = 'yes', MAYBE = 'decibels', LIMITS = { timeout: [NUMBER, 'seconds the code may run (default 60)'], memory: [NUMBER, 'MB the code may use (default 2048)'] };
const COMMANDS = {
  takes: { takes: '<file>', about: 'rank seeded renders and write the best WAV', flags: { count: [NUMBER, 'number of seeds (default 4)'], target: [TEXT, 'film (default), ambient, beat or sfx'], out: [TEXT, 'new WAV file (default best.wav)'], ...LIMITS },
    async run([path], o) { const { takeFile } = await part('takes.js'), data = await takeFile({ path, ...o }); return { data, text: data.text }; } },
  scan: { takes: '<page.html | video.mp4 | game-folder>', about: 'find the moments that may need a sound', flags: { kind: [TEXT, 'html, video or game, when the guess is wrong'], length: [NUMBER, 'seconds to look at'], max: [NUMBER, 'longest a page of unknown length is followed (default 20)'], width: [NUMBER, 'page width (default 1280)'], height: [NUMBER, 'page height (default 720)'], fps: [NUMBER, 'steps per second for a page (default 60)'], 'per-second': [NUMBER, 'sounds to suggest per second at most (default 1)'], out: [TEXT, 'folder for pictures of a video'] },
    async run([target], o) { const { scan } = await part('scan.js'), { 'per-second': perSecond, ...rest } = o, r = await scan(target, { ...rest, perSecond }); return { data: r, text: r.text }; } },
  render: { takes: '<sound.js | ->', optional: true, about: 'run the code, write the WAV, report and picture, and put the sound on the video', flags: { code: [TEXT, 'the code itself instead of a file ("-" as the file reads it from stdin)'], dir: [TEXT, 'project folder. Code given as text is saved there as sound.js'], video: [TEXT, 'the video (default: the one named in scene())'], out: [TEXT, 'output folder inside the project (default <name>-out)'], 'keep-audio': [MAYBE, "keep the video's own sound underneath, for example --keep-audio=-18 (default -12)"], strict: [YES, 'exit with 1 when the report has notes'], ...LIMITS },
    async run([path], { strict, 'keep-audio': keepAudio, code, ...o }) { const { render } = await part('render.js'); if (path && code) throw new Usage('Give a file or --code, not both'); if (!path && !code) throw new Usage('render needs a file, "-" or --code'); const r = await render({ ...o, ...(path && path !== '-' ? { path: o.dir ? resolve(path) : path } : { code: code ?? readFileSync(0, 'utf8') }), ...(keepAudio === undefined ? {} : { keepAudio }) }); return judged(r, strict); } },
  check: { takes: '<sound.js>', about: 'run the code and print the report, without writing files', flags: { video: [TEXT, 'the video, for its length (default: the one named in scene())'], dir: [TEXT, 'project folder (default: the folder of the file)'], strict: [YES, 'exit with 1 when the report has notes'], ...LIMITS },
    async run([path], { strict, ...o }) { const { check } = await part('render.js'); return judged(await check({ path: o.dir ? resolve(path) : path, ...o }), strict); } },
  review: { takes: '<sound.js>', about: 'open the page where a person listens and adjusts', flags: { port: [NUMBER, 'port of the page (default: any free one)'], 'no-open': [YES, 'do not open the browser'], export: [TEXT, 'write one HTML file to send to somebody, instead of opening the page'] },
    async run([path], o) {
      const { startReview, exportReview } = await part('review.js');
      if (o.export) { const made = await exportReview(path, resolve(o.export)); return { data: { ok: true, html: resolve(o.export), ...(made && typeof made === 'object' ? made : {}) }, text: `Review page: ${resolve(o.export)}` }; }
      const page = await startReview(path, { ...(o.port === undefined ? {} : { port: o.port }), open: !o['no-open'] });
      return { data: { ok: true, url: page.url }, text: `Review page: ${page.url}\nPress Ctrl+C to stop.`, wait: () => new Promise((done) => { for (const s of ['SIGINT', 'SIGTERM']) process.once(s, async () => { await page.close(); done(); }); }) };
    } },
  kit: { takes: '<sound.js>', about: 'write the sounds of a game kit as WAV files with sounds.json, for Unity and Godot', flags: { out: [TEXT, 'output folder inside the project (default <name>-out)'], dir: [TEXT, 'project folder (default: the folder of the file)'], strict: [YES, 'exit with 1 when the report has notes'], ...LIMITS },
    async run([path], { strict, ...o }) { const { kit } = await part('render.js'); return judged(await kit({ path: o.dir ? resolve(path) : path, ...o }), strict); } },
  docs: { takes: '[topic]', optional: true, about: 'everything an agent needs to write sound, or one topic', flags: {}, async run([topic]) { const { docs } = await part('docs.js'), text = docs(topic); return { data: { topic: topic ?? 'all', text }, text }; } },
  mcp: { takes: '', about: 'talk to an agent over stdio (Model Context Protocol)', flags: {}, async run() { const { serve } = await part('mcp.js'); await serve(); return {}; } },
  studio: { takes: '[file.js | dir]', optional: true, about: 'open the live-coding studio for jam() and sound files', flags: { port: [NUMBER, 'port of the studio (default: any free one)'], 'no-open': [YES, 'do not open the browser'], export: [TEXT, 'write one standalone HTML file instead of opening the studio'] },
    async run([target], o) {
      const { startStudio, exportStudio } = await part('studio.js');
      if (o.export) {
        if (!target) throw new Usage('studio --export needs a file');
        const made = await exportStudio(resolve(target), resolve(o.export));
        return { data: { ok: true, html: resolve(o.export), ...(made && typeof made === 'object' ? made : {}) }, text: `Studio page: ${resolve(o.export)}` };
      }
      const page = await startStudio(target ? resolve(target) : null, { ...(o.port === undefined ? {} : { port: o.port }), open: !o['no-open'] });
      return { data: { ok: true, url: page.url, port: page.port, file: page.file ?? null }, text: `Studio: ${page.url}${page.file ? ` (${page.file})` : ''}\nPress Ctrl+C to stop.`, wait: () => new Promise((done) => { for (const s of ['SIGINT', 'SIGTERM']) process.once(s, async () => { await page.close(); done(); }); }) };
    } },
  instruments: { takes: '[group]', optional: true, about: 'list all instruments (recorded CC0, synths, built-in), or filter by group/search', flags: {},
    async run([filter]) {
      const { instruments } = await part('jam.js');
      const all = instruments(), q = filter?.trim().toLowerCase() ?? '';
      const alias = { recorded: 'sample', samples: 'sample', cc0: 'sample', synths: 'synth', patches: 'patch', builtin: 'built', 'built-in': 'built' }[q] ?? q;
      if (alias === 'patch' || q === 'patch') {
        const { PATCHES, patchInfo } = await part('patches.js');
        for (const name of Object.keys(PATCHES)) all[name] = { ...patchInfo(name), from: 'patch' };
      }
      const entries = Object.entries(all).filter(([name, info]) => !q || info.from === alias || info.group.toLowerCase() === q || (q === 'drums' && info.drum) || name.toLowerCase().includes(q) || info.about.toLowerCase().includes(q));
      if (!entries.length) {
        const groups = [...new Set(Object.values(all).map((x) => x.group))].sort();
        throw new Error(`No instruments matching "${filter}". Try: recorded, synths, built-in, ${groups.join(', ')}`);
      }
      const SOURCES = [['sample', 'Recorded (CC0 1.0)'], ['synth', 'Synths'], ['built', 'Built-in'], ['patch', 'Patches']];
      const bySource = Object.fromEntries(SOURCES.map(([k]) => [k, entries.filter(([, x]) => x.from === k)]));
      const lines = [];
      for (const [key, title] of SOURCES) {
        const list = bySource[key]; if (!list.length) continue;
        lines.push(`${title} (${list.length}):`);
        const pad = Math.max(...list.map(([n]) => n.length)) + 2;
        for (const [name, info] of list) lines.push(`  ${name.padEnd(pad)} [${info.group}] ${info.about}`);
        lines.push('');
      }
      const data = { filter: filter ?? null, count: entries.length, instruments: Object.fromEntries(entries), groups: Object.fromEntries(SOURCES.map(([k]) => [k, bySource[k].map(([n]) => n)])) };
      return { data, text: lines.join('\n').trimEnd() };
    } },
  listen: analysis('<audio | song>', 'describe a sound, or the tempo, key, chords, groove and mix of music', {from:[NUMBER,'start in seconds'],to:[NUMBER,'end in seconds'],as:[TEXT,'sound or music, when the guess is wrong'],track:[YES,'with --json: the raw point-by-point track of a sound']}),
  match: analysis('<reference.wav | reference.mp3> <song>', 'compare a song with a reference and suggest controls', {as:[TEXT,'sound or music, when the guess is wrong']}),
  audition: analysis('[song]', 'render and measure a voice, patch or effect', {track:[YES,'with --json: the raw point-by-point track'],patch:[TEXT,'voice name or patch object expression'],fx:[TEXT,'effect name or factory call'],phrase:[TEXT,'note pattern, default A3'],out:[TEXT,'output folder within the project']}),
  describe: analysis('<name>', 'show options, ranges and an example', {}),
  styles: { takes: '[name]', optional: true, about: 'list musical styles, or print a full guide for one style', flags: {},
    async run([name]) {
      const { STYLES, style, styleList } = await part('styles.js');
      const fmt = (v) => (Array.isArray(v) ? v.filter((x) => x != null).map(fmt).join(', ') : typeof v === 'object' && v ? Object.entries(v).filter(([, x]) => x != null).map(([k, x]) => `${k}: ${fmt(x)}`).join(' | ') : String(v ?? ''));
      if (!name) {
        const list = styleList ? styleList() : Object.values(STYLES);
        const pad = Math.max(...list.map((s) => s.id.length)) + 2;
        const lines = [`Musical styles (run \`${NAME} styles <name>\` for progressions, groove, tips and starter code):`, ''];
        for (const s of list) {
          const bpm = Array.isArray(s.bpm) ? `${s.bpm[0]}-${s.bpm[1]} BPM (default ${s.defaultBpm})` : `${s.defaultBpm ?? s.bpm} BPM`;
          lines.push(`  ${s.id.padEnd(pad)} ${s.name} — ${bpm} — ${s.about}`);
        }
        return { data: { styles: list }, text: lines.join('\n') };
      }
      const s = style(name);
      if (!s) throw new Error(`No style "${name}". Use: ${Object.keys(STYLES).join(', ')}`);
      const bpm = Array.isArray(s.bpm) ? `${s.bpm[0]}-${s.bpm[1]} BPM (default ${s.defaultBpm})` : `${s.defaultBpm ?? s.bpm} BPM`;
      const swing = s.swing !== undefined ? `${s.swing}${s.swingOn ? ` (on ${s.swingOn}ths)` : ''}` : null;
      const lines = [
        `# ${s.name} (${s.id})`,
        s.about,
        '',
        `BPM: ${bpm}${swing ? ` | Swing: ${swing}` : ''}`,
        s.keys ? `Keys: ${fmt(s.keys)}` : '',
        s.progressions ? `Progressions:\n${(Array.isArray(s.progressions) ? s.progressions : [s.progressions]).map((p) => `  - ${fmt(p)}`).join('\n')}` : '',
        s.instruments ? `Instruments: ${fmt(s.instruments)}` : '',
        s.groove ? `Groove: ${fmt(s.groove)}` : '',
        s.tips ? `Tips:\n${(Array.isArray(s.tips) ? s.tips : [s.tips]).map((t) => `  - ${t}`).join('\n')}` : '',
        s.example ? `Example file: ${s.example}` : '',
        s.starter ? `\nStarter code:\n\`\`\`js\n${s.starter.trim()}\n\`\`\`` : '',
      ].filter((x) => x !== '');
      return { data: s, text: lines.join('\n') };
    } },
};
class Usage extends Error {}
const part = async (name) => { try { return await import(`../src/${name}`); } catch (e) { if (e.code === 'ERR_MODULE_NOT_FOUND' && String(e.message).includes(`/src/${name}'`)) throw new Error(`src/${name} is missing from this copy of ${NAME}`); throw e; } };
const judged = (r, strict) => ({ data: r, text: r.text, code: !r.ok || (strict && r.report?.notes?.length) ? 1 : 0 });

function help(name) {
  if (!name) return [`${NAME}: sound effects and music written as code`, '', ...Object.entries(COMMANDS).map(([k, c]) => `  ${NAME} ${`${k} ${c.takes}`.padEnd(46)} ${c.about}`), '', `  --json      print the whole result as JSON`, `  --help      what a command takes: ${NAME} render --help`, '', `Start with: ${NAME} docs`].join('\n');
  const c = COMMANDS[name], flags = Object.entries({ ...c.flags, json: [YES, 'print the whole result as JSON'] });
  return [`${NAME} ${name} ${c.takes}`.trim(), c.about, '', ...flags.map(([k, [type, about]]) => `  ${`--${k}${{ [NUMBER]: ' <number>', [TEXT]: ' <text>', [MAYBE]: '[=dB]' }[type] ?? ''}`.padEnd(24)} ${about}`)].join('\n');
}
function read(name, args) {
  const command = COMMANDS[name], flags = { ...command.flags, json: [YES] }, words = [], o = {};
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { words.push(...args.slice(i + 1)); break; }
    if (!a.startsWith('-') || a === '-') { words.push(a); continue; }
    const [, key, given] = /^--?([^=]*)(?:=([\s\S]*))?$/.exec(a);
    if (!Object.hasOwn(flags, key)) throw new Usage(`${name} has no flag "${a.split('=')[0]}". Use: ${Object.keys(flags).map((k) => `--${k}`).join(', ')}`);
    if (Object.hasOwn(o, key)) throw new Usage(`--${key} is given twice`);
    const [type] = flags[key];
    if (type === YES) { if (given !== undefined) throw new Usage(`--${key} takes no value`); o[key] = true; continue; }
    if (type === MAYBE && given === undefined) { o[key] = true; continue; }
    const value = given ?? args[++i]; if (value === undefined || value === '' || (given === undefined && /^--[a-z]/.test(value))) throw new Usage(`--${key} needs a ${type === MAYBE ? 'number of decibels' : type === NUMBER ? 'number' : 'value'}`);
    if (type !== TEXT && !Number.isFinite(Number(value))) throw new Usage(`--${key} needs a number, got "${value}"`);
    o[key] = type === TEXT ? value : Number(value);
  }
  const most = name === "match" ? 2 : command.takes ? 1 : 0;
  if (words.length > most) throw new Usage(`${name} takes ${most ? 'one thing' : 'nothing'}, got ${words.length}: ${words.join(' ')}`);
  if (most && !words.length && !command.optional) throw new Usage(`${name} needs ${command.takes}`);
  return { words, o };
}
const print = (text) => new Promise((done) => { process.stdout.write(`${text}\n`, done); });

const [name, ...rest] = process.argv.slice(2), json = rest.includes('--json');
try {
  if (name === '--version' || name === 'version') await print(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  else if (!name || name === 'help' || name === '--help' || name === '-h') { if (rest[0] && !COMMANDS[rest[0]]) throw new Usage(`No command "${rest[0]}". Use: ${Object.keys(COMMANDS).join(', ')}`); await print(help(rest[0])); }
  else if (!Object.hasOwn(COMMANDS, name)) throw new Usage(`No command "${name}". Use: ${Object.keys(COMMANDS).join(', ')}, help`);
  else if (rest.includes('--help') || rest.includes('-h')) await print(help(name));
  else {
    const { words, o: { json: _, ...o } } = read(name, rest), r = await COMMANDS[name].run(words, o);
    if (r.text !== undefined) await print(json ? JSON.stringify(r.data, null, 2) : r.text);
    process.exitCode = r.code ?? 0; if (r.wait) await r.wait();
  }
} catch (e) { // 2: the command was written wrong. 1: it did not work out
  if (json) await print(JSON.stringify({ ok: false, error: { type: e instanceof Usage ? 'usage' : 'error', message: e.message } }, null, 2)); else process.stderr.write(`${e.message}\n${e instanceof Usage && COMMANDS[name] ? `See: ${NAME} ${name} --help\n` : ''}`);
  process.exitCode = e instanceof Usage ? 2 : 1;
}

function analysis(takes, about, flags) {
  return { takes, about, optional: !takes.includes('reference') && takes !== '<name>', flags: takes === '<name>' ? {} : { ...flags, code: [TEXT, 'inline song code'], ...LIMITS },
    async run([first, second], o) {
      const { agentCommand } = await part('render.js');
      const { text, ...data } = await agentCommand(name, { ...o, name: first, ref: first, path: name === 'match' ? second : first });
      return { data, text: text ?? JSON.stringify(data, null, 2) };
    } };
}
