// docs(topic?): the whole API in words and short examples, for an agent that knows nothing else.
// Every list here (options, rooms, materials, instruments, chords, scales, styles, library sounds) is read from the code, so it cannot go stale.
// Every ```js block is a complete file that really runs: tests/cli.test.js runs all of them.
import { fileURLToPath } from 'node:url';
import { CUE, mix, scene, sound } from './core.js';
import { FEEL, MATERIAL, NAME, ROOMS, Sound, rng, roomOf } from './dsp.js';
import { INSTRUMENTS } from './instruments.js';
import { instruments, jam } from './jam.js';
import { libraryInfo } from './library.js';
import { CHORD, music } from './music.js';
import { PATCHES, patchInfo } from './patches.js';
import { LIMITS } from './report.js';
import { VIDEO } from './render.js';
import { SCALES } from './theory.js';

let STYLES = null;
try { ({ STYLES } = await import('./styles.js')); } catch { /* styles.js optional */ }

const PACKAGE = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

// ---------- lists, asked from the code itself: a wrong option makes it answer with the right ones ----------
const answer = (f) => { try { f(); } catch (e) { const m = /Use: ([^\n]*)$/.exec(e.message); if (m) return m[1]; throw e; } throw new Error('docs: expected the code to list its options'); };
const BAD = { '?': 1 };
const layer = () => new Sound(rng(1));
const part = (write) => () => music({}, write);
const lists = () => ({
  sound: answer(() => sound('x', () => {}, BAD)),
  noise: answer(() => layer().noise(1, BAD)), color: answer(() => layer().noise(0.01, { color: '?' })),
  tone: answer(() => layer().tone(440, 1, BAD)), wave: answer(() => layer().tone(440, 1, { wave: '?' })),
  ring: answer(() => layer().ring('wood', BAD)), pluck: answer(() => layer().pluck(220, 1, BAD)), click: answer(() => layer().click(1, 2, BAD)),
  room: answer(() => roomOf(BAD)),
  jam: answer(() => jam(BAD, () => {})),
  play: answer(() => jam({}, (j) => j.play('keys', 'C4', BAD))),
  music: answer(() => music(BAD, () => {})), fit: answer(() => music({ fit: BAD }, () => {})),
  drums: answer(part((m) => m.drums({ kick: 'x' }, BAD))), chords: answer(part((m) => m.chords('C', BAD))), walk: answer(part((m) => m.walk('C', BAD))),
  section: answer(part((m) => m.section('a', BAD, () => {}))),
  scene: answer(() => scene(BAD, [])), mix: 'duck, level, name',
});

const names = (test) => Object.keys(INSTRUMENTS).filter((k) => test(INSTRUMENTS[k]));
const byGroup = (entries) => {
  const groups = {};
  for (const [name, info] of entries) (groups[info.group] ??= []).push(`\`${name}\``);
  return Object.entries(groups).map(([g, list]) => `- **${g}**: ${list.join(', ')}`).join('\n');
};
const catalog = () => {
  const all = Object.entries(instruments());
  const pick = (from) => all.filter(([, info]) => info.from === from);
  const rec = pick('sample'), syn = pick('synth'), built = pick('built'), patches = Object.keys(PATCHES).map((name) => [name, patchInfo(name)]);
  return [
    `### Recorded — CC0 1.0 (${rec.length}, licences in \`samples/SOURCES.md\`)`,
    byGroup(rec),
    '',
    `### Synths (${syn.length}, pure DSP)`,
    byGroup(syn),
    '',
    `### Built-in (${built.length})`,
    byGroup(built),
    '',
    `### Patches (${patches.length}, play as \`patch:name\`)`,
    byGroup(patches),
  ].join('\n');
};
const styleSummary = () => {
  if (!STYLES) return 'Styles data (`src/styles.js`) is not installed in this copy.';
  return Object.values(STYLES).map((s) => {
    const bpm = Array.isArray(s.bpm) ? `${s.bpm[0]}-${s.bpm[1]} (${s.defaultBpm})` : `${s.defaultBpm ?? s.bpm}`;
    const palette = [...new Set(Object.values(s.instruments || {}).flat())].slice(0, 3).join(' ');
    return `- \`${s.id}\` ${bpm} BPM, swing ${s.swing}/${s.swingOn} | ${s.keys[0]} | \`${s.progressions[0]}\` | ${palette}`;
  }).join('\n');
};

const library = () => {
  const groups = {};
  for (const [name, { group, about, options, hit }] of Object.entries(libraryInfo)) {
    const more = options ? ` Options: ${Object.entries(options).map(([k, v]) => `${k} (${v})`).join('; ')}.` : '';
    (groups[group] ??= []).push(`- \`${name}\` ${about}${more}${hit ? ` hit: ${hit}.` : ''}`);
  }
  return Object.entries(groups).map(([g, l]) => `### ${g}\n${l.join('\n')}`).join('\n\n');
};

// ---------- the parts ----------
const PARTS = {
  start: () => {
    const all = Object.values(instruments());
    const nRec = all.filter((i) => i.from === 'sample').length, nSyn = all.filter((i) => i.from === 'synth').length, nBuilt = all.filter((i) => i.from === 'built').length;
    return `# ${NAME}: sound effects and live-coded music as code

${NAME} generates effects and music in JS with ${nRec} CC0 recordings, ${nSyn} synths and ${nBuilt} built-ins. Same seed and code, same audio. Check the report and spectrogram. You cannot hear.
Times are in seconds (or bars inside \`jam()\`), levels in dB, pan -1 (left) to 1 (right).

## The file you write
One JS file (\`sound.js\` or \`beat.js\`) importing from '${NAME}' with one \`export default\`: \`jam()\`, \`scene()\`, \`kit()\`, \`sound()\`, or \`music()\`. Studio & \`compileSong()\` also run labeled songs (\`tempo()\`, \`key()\`, \`piano: harmony(...)\`) without imports/exports — see \`docs/LANGUAGE.mdx\`.

\`\`\`js
import { sound, music, scene } from '${NAME}';

const land = sound('card lands', (s) => {
  s.click(900, 7000).gain(-6);                              // contact: the first instant
  s.ring('wood', { pitch: 0.8 });                           // body: what is struck
  s.noise(0.2).low([3000, 400]).fade(0.002, 0.04).gain(-10); // air
});
const bed = music({ bpm: 92, bars: 2 }, (m) => {
  m.chords('Am9 | Fmaj7', { inst: 'felt' });
  m.drums({ kick: 'x...x...', hat: '..o...o.' });
});

export default scene({ length: 6 }, [   // for a video: scene({ video: 'clip.mp4' }, [...]) and leave length out
  [0, bed, { gain: -8 }],               // [seconds, sound, options]
  [1.25, land],
  [3.5, land, { pan: 0.4, gain: -4, take: 1 }],
]);
\`\`\`

Only these can be imported: '${NAME}', your own files ('./parts.js', .json) and a few harmless node: modules (node:fs reads inside the project folder only). No network, no packages, no writing files. Math.random() is blocked: use \`s.R()\` (0..1, seeded) inside sounds.

\`wav(clip)\` writes 24-bit stereo; \`wav(clip, { bits: 16 })\` dithered 16-bit, as game kits are.

## Commands
- \`${NAME} scan <page.html | video | game-folder>\` moments that may need a sound, and which to leave silent
- \`${NAME} render sound.js [--video clip.mp4] [--keep-audio]\` writes the WAV, report.json, spectrogram.png and the video with sound. \`--code '...'\` or \`-\` (stdin) with \`--dir\` also works
- \`foley takes song.js --count 4 --target film --out best.wav\` ranks seeds 1..count (1..64), writes the winner. Other targets: ambient, beat, sfx.
- \`${NAME} check sound.js\` the report only, writes nothing
- \`foley studio [file.js | dir]\` plays songs live.
- \`${NAME} review sound.js\` a page to hear, move and adjust the cues of a \`scene()\` (\`--export out.html\`: one file to send)
- \`${NAME} kit sound.js\` game sounds as WAV files
- \`${NAME} instruments [group]\` list recorded CC0, synth and built-in instruments
- \`${NAME} styles [name]\` BPM, keys, progressions, groove and starter code
- \`${NAME} docs [topic]\`, \`${NAME} mcp\`
The output goes to \`<name>-out/\` inside the project folder (\`out\` changes it).

For songs see \`jam\`, \`theory\`, \`styles\` and \`instruments\`.

## Adding sound to a video
1. \`scan\` the video, then LOOK at the frame pictures it lists. The picture decides the sound; the list only says when.
2. Put sound.js in the folder of the video (MCP: give that folder as \`dir\`), or in a folder of its own with a copy of the video. Name the video in the code, \`scene({ video: 'clip.mp4' }, ...)\`, so render, check and review all find it. It can be ${Object.keys(VIDEO).join(' ')}.
3. Write a few sounds at the scanned times, plus quiet music (\`music()\` or \`jam()\`) if it suits the piece.
4. \`render\`. The original is never changed: \`<name>-out/<video>-sound.<ext>\` is a new file with the picture copied untouched and the same length. Its own sound goes, unless keepAudio is true (12 dB quieter) or a number of dB.
5. Fix every report note, look at the spectrogram, render again.
6. Give the person the path of the new video, say briefly what you put where and that levels and timing were checked but nobody has listened yet, and offer \`review\`.

## Adding sound to a web animation
1. \`scan\` the .html file or address. Times are when each thing is seen.
2. Write \`scene({ length: seconds of the animation }, [...])\` and render it.
3. Either play the WAV with the animation (\`new Audio('sound-out/sound.wav')\`, started in the same click that starts the animation), or make a video and follow the video steps. If the page has \`seek(seconds)\` and \`DURATION\`: \`node ${PACKAGE}/examples/launch-video/record.mjs page.html page.mp4\`.

## Adding sound to a game
1. \`scan\` the game folder. It lists file and line of likely events.
2. Write a \`kit()\` (topic "game") with several takes for anything that repeats.
3. Play it from the game, or export WAV files with \`kit\`.

Topics for one part only: ${TOPICS.join(', ')}.`;
  },

  sound: (l) => `## sound(name, code, options): one effect
\`sound('name', (s, R) => { layers }, { ${l.sound} })\`
The code builds layers with \`s\`; they are added together, levelled, and put in a room. \`R\` is \`s.R\`, a random number 0..1 from the seed (the seed comes from the name; another seed is another take).
Options: \`level\` is the loudness of the loudest moment in LUFS (default -18; -24 is small, -14 is big), \`room\` (default 'room', topic "rooms"), the feel settings (topic "feel").

### Layers
Stereo layers keep both channels. \`s.sample(name, { at: 0, note: 60, vel: 0.8, secs: 1, start: 0 })\` plays a recording. start skips seconds (0..600), duration 0 < secs <= 600.

| layer | what it is | options |
|---|---|---|
| \`s.noise(secs, o)\` | air, wind, hiss, cloth, breath | ${l.noise}. color: ${l.color} |
| \`s.tone(freq, secs, o)\` | pitch: drops, motors, beeps, lasers | ${l.tone}. wave: ${l.wave}. fm: how rough (number, [from, to] or t => v), ratio: fm pitch over freq |
| \`s.ring(material, o)\` | something struck | ${l.ring}. hz sets the lowest pitch, pitch multiplies, long multiplies ring time, soft 0..1 dulls |
| \`s.pluck(hz, secs, o)\` | a plucked string, a snapped wire | ${l.pluck}. ring: seconds, soft 0..1, damp 0..1, where 0..0.5 |
| \`s.click(lowHz, highHz, o)\` | the first instant of contact | ${l.click} |
| \`s.grains(count, secs, (s, at, R) => ..., { at })\` | many tiny sounds: gravel, rain, sparks | make one layer at time \`at\` |

Materials (base Hz, ring seconds): ${Object.entries(MATERIAL).map(([k, [, hz, d]]) => `\`${k}\` (${hz}, ${d})`).join(', ')}.
\`freq\` and filter frequencies are a number, \`[from, to]\` (a smooth glide over the layer) or \`t => hz\` (t: seconds into the layer).

### Methods of a layer (they chain)
- \`.low(hz, q)\` \`.high(hz, q)\` \`.band(hz, q)\` filters: keep below, above, around. q is 0.7 to 8
- \`.fade(attack, decay)\` rise time, then dies away (default 0.003, a fifth of the length). Without fade, shape or each, a layer starts and stops abruptly
- \`.shape(u => 0..1)\` your own loudness curve, u goes 0..1 across the layer
- \`.each((x, t) => y)\` change every sample
- \`.drive(k)\` grit and weight (2 is mild, 4 is strong)
- \`.gain(dB)\` balance between layers: 0 as is, -6 half
- \`.at(seconds)\` start later inside the sound (or \`{ at }\` in options)
- \`.pan(-1..1)\`

\`\`\`js
import { sound, scene } from '${NAME}';

const door = sound('robot door', (s, R) => {
  s.tone([90, 210], 0.7, { wave: 'saw' }).low([500, 1600]).shape((u) => Math.sin(Math.PI * u) ** 0.6).gain(-9); // motor
  s.noise(0.7, { color: 'pink' }).band([500, 2600], 1.2).shape((u) => u * (1 - u) * 3).gain(-5);                 // air
  s.ring('metal', { at: 0.7, pitch: 0.45, long: 0.5 }).gain(-4);                                                 // it locks
  s.tone([130, 45], 0.4, { at: 0.7 }).fade(0.001, 0.09).drive(2);                                                // weight
  s.click(1200, 8000, { at: 0.7 }).gain(-6);
}, { room: 'hall' });

const sparks = sound('sparks', (s) => {
  s.grains(30, 0.5, (g, at, R) => g.click(2000 + 4000 * R(), 9000, { at }).gain(-18 * R()).pan(R() - 0.5));
  s.pluck(180, 0.6, { ring: 0.4, soft: 0.1 }).gain(-8);
  s.tone((t) => 2000 - 1500 * t, 0.2, { fm: 1.5, ratio: 0.5 }).fade(0.001, 0.05).gain(-12);
  s.noise(0.3).each((x) => (Math.abs(x) > 0.97 ? x : 0)).high(3000).gain(-10);
}, { seed: 7, level: -22 });

export default scene({ length: 3 }, [[0.2, door], [1.6, sparks]]);
\`\`\``,

  rooms: (l) => `## Rooms
The \`room\` option of sound() and music(): a name, a number 0..1 (a normal room, that wet), or \`{ type, ... }\` with: ${l.room}.
${Object.entries(ROOMS).map(([k, r]) => `- \`${k}\`${r.wet ? `: wet ${r.wet}, rings ${r.secs} s` : ': completely dry'}`).join('\n')}
Keep sounds of one place in the same room. Interface sounds: 'small' or 'none'.

\`\`\`js
import { sound, scene } from '${NAME}';

const clap = (room) => sound('clap', (s) => { s.noise(0.1).band(1500, 0.8).fade(0.001, 0.02); }, { room });
export default scene({ length: 4 }, [
  [0.2, clap('none')], [1, clap('hall')], [2, clap(0.3)], [3, clap({ type: 'outdoor', wet: 0.2 })],
]);
\`\`\``,

  feel: () => `## Feel: change any sound without rewriting it
${FEEL.map((k) => `\`${k}\``).join(', ')} work as options of sound(), of every library sound, and of a cue in a scene.
- \`heavy\` -1..1, 0 as written: lower, longer, more weight and level
- \`bright\` -1..1: more or less top
- \`soft\` -1..1: slower attack and duller (negative: harder)
- \`long\` 0.1..10, 1 as written: length
- \`size\` 0.1..10, 1 as written: a bigger object is lower and longer
\`clip.with({ heavy: 0.5, seed: 3 })\` renders a sound again, changed. They work on sounds, not on music.

\`\`\`js
import { library, scene } from '${NAME}';

const tap = library.tap();
export default scene({ length: 4 }, [
  [0.3, tap],
  [1.3, tap, { heavy: 0.6, size: 1.5 }],
  [2.3, tap.with({ bright: 0.5, long: 0.6 })],
  [3.2, tap, { soft: 0.5, take: 2 }],
]);
\`\`\``,

  jam: (l) => `## jam(options, code) & Clean Song Syntax: live-coded pattern music
\`jam({ ${l.jam} }, (j) => { ... })\` — one cycle is one bar. Loops by default (\`end: true\` lets tails ring). Works standalone, in \`scene()\`, \`kit()\`, and Studio.

### Sound design
- \`patch(name, spec)\` builds a synth or extends one with \`from\`. Only patches take \`.set(path, value)\`. Use \`.voice('patch:acid')\` for the patch, \`.voice('acid')\` for the older synth.
- Move macros, knobs and numeric effects with \`points\` (bars), \`lfo\` (Hz or synced cycles/bar) or \`signal\` (function of bar).
- \`.fx()\` chains in order per stack member. Use \`.to()\` for a shared bus, \`.send()\` for a parallel copy, \`mainfx()\` before mastering. Reuse chains with \`define\` and \`.use()\`.
- Run \`foley describe patch:acid\` for controls, \`audition\` for a phrase, \`listen\` for measurements and \`match\` for comparison with local audio.

### Song settings
In Studio or \`compileSong(code)\`, write \`tempo(96)\`, \`meter(3)\` (beats in a bar, 2 to 12, default 4), \`key('D minor')\`, \`bars(8)\` and labeled tracks.
Use these settings as calls, jam options or j methods:
- \`space\` defaults to room. Choose chamber, plate, stage, hall or cathedral (generated impulses, no room recordings), or { type, secs, wet } (0 < secs <= 60, wet 0..1). Override per part with \`.space(name)\`. \`.room(x)\` sends 0..2 (global room 0.12 before instrument scaling).
- \`human\` 0..1 (0.3), \`drift\` 0..1 follows human (up to 11 ms). \`rubato\` 0..1 breathes over four bars, \`ritard\` slows the last 0..64 bars (no loop). Both default 0.
- \`arc({ tension, density, brightness })\` shapes force and gain, weak offbeats and cutoff. Each takes 0..1 (neutral 0.5), a signal or [start,end] across the song.
- \`master\` none, gentle (jam default), film, loud or { preset, glue, warmth, air, low, width } (glue/warmth 0..1, shelves -12..12 dB, width 0..2).
- \`.behind(ms)\` -100..200 (15), \`.roll(ms)\` -500..500 (60, negative rolls down), \`.pedal()\` holds to chord change or bar line, \`.legato()\` overlaps and softens, \`.swell()\` rises then falls (both 0..1, default 0.5 when called). Section \`fade\` ramps entering and leaving instruments over 0..bars (0).

### Builder \`j\`
- \`j.play(inst, pattern, { ${l.play} })\` any recorded (pin take with \`'realsnare:2'\`), synth, wave, built-in, or \`'drums'\`
- \`j.instrument(name, (s, n) => { ... }, { drum, level, send })\` custom instrument inline
- \`j.section(name, { bars, from }, (j) => { ... })\` sequential sections; \`j.key(k, { at })\`; \`j.bpm(n, { at, over })\` / \`j.tempo(...)\`

### Pattern syntax
- Spaces split the bar equally (\`'C4 E4 G4 B4'\`); \`[a b]\` group; \`<a b>\` one per bar; top-level \`|\` splits bars
- \`a*3\` faster; \`a/2\` slower; \`a!3\` repeat 3 slots; \`a@3\` weight 3x; \`~\` / \`.\` rest; \`-\` hold; \`a,b\` parallel sequences, \`[A4,C5] ~\` pair then rest, \`A1^\` accent, \`A1_\` slide
- \`x(3,8)\` / \`x(3,8,2)\` Euclid spread; \`a?\` / \`a?0.3\` seeded drop; \`[a|b]\` seeded choice
- Words: notes (\`C4\`, \`Bb3\`), voice-led chords (\`Gm9\`, \`Fmaj9/A\`), scale degrees (\`1\`..\`15\`, \`b3\`, \`#4\`), roman numerals (\`ii9 V13\`), drum hits (\`X x o g\`, \`1\`-\`9\`), or drum names in \`j.play('drums', ...)\` / \`s(...)\`.

### Signals
\`sine, cosine, saw, ramp, triangle, square, perlin, random, curve\` — waves run 0..1 per bar (\`.range(lo, hi)\`, \`.slow(n)\`, \`.fast(n)\`, \`.steps(n)\`); \`curve(from, to, bars)\` ramps then holds. Any knob accepts a number, signal, or pattern text.

### Chain methods
- **Voice & Visual**: \`.voice(name)\` / \`.sound()\`, \`.synth({ wave, unison, detune, sub, fm, ratio, fold, crush, filter, cutoff, res, env, lfo, lfoRate, lfoDepth, noise, formant })\`, \`.color('#hex')\`, \`.label(text)\`, \`.show('punchcard'|'roll'|'spiral'|'scope'|'spectrum')\`, \`.hide()\`, \`.name()\`
- **Time**: \`.hits()\`, \`.rhythm()\`, \`.struct()\`, \`.mask()\`, \`.euclid(k,n,r)\`, \`.fast()\`, \`.slow()\`, \`.rev()\`, \`.split(fn)\` (stereo mirror, e.g. \`.split(rev)\`), \`.chunk(n,fn)\` (rotating bar slice), \`.every(n,f)\`, \`.sometimes(p,f)\`, \`.off(bars,f)\`, \`.early()\`, \`.late()\`, \`.ply()\`, \`.chop()\`, \`.swing(amt,8|16)\`, \`.bars(from,to)\`
- **Pitch**: \`.add()\`, \`.transpose()\`, \`.octave()\`, \`.root(oct)\`, \`.anchor(note)\`, \`.scale()\`, \`.arp('up'|'down'|'updown'|'random'|'0 2 1 3')\`, \`.invert()\`
- **Sound**: \`.force()\`, \`.gain()\`, \`.pan()\`, \`.width()\`, \`.attack()\`, \`.decay()\`, \`.sustain()\`, \`.release()\`, \`.length()\`, \`.lowpass()\` / \`.cutoff()\`, \`.highpass()\`, \`.bandpass()\`, \`.q()\` / \`.res()\`, \`.drive()\`, \`.crush()\`, \`.fm()\`, \`.detune()\`, \`.vibrato()\`, \`.tremolo()\`, \`.glide()\`, \`.wah()\`, \`.phaser()\`, \`.chorus()\`, \`.stutter()\`, \`.echo(times,bars,fb)\`, \`.room()\`, \`.duck(targets,depth)\`, \`.mute()\`, \`.solo()\`

\`\`\`js
import { jam, sine, perlin, curve } from '${NAME}';

export default jam({ name: 'night walk', level: -18, bpm: 96, key: 'G dorian', swing: 0.56, swingOn: 16, bars: 8, seed: 4 }, (j) => {
  const chords = '<Gm9 C13 Fmaj9 D7sus4>';
  j.section('intro', { bars: 4 }, (j) => {
    j.play('grand', chords).hits('x ~ ~ x ~ ~ x ~').lowpass(curve(700, 2800, 4)).room(0.3).gain(-4);
    j.play('doublebass', '<[1 ~ 5 ~] [4 ~ 1 ~] [b7 ~ 4 ~] [5 ~ 1 ~]>').octave(2).gain(-5);
    j.play('realshaker', 'x*8').force(perlin.range(0.3, 0.7)).pan(0.25);
  });
  j.section('groove', { bars: 4 }, (j) => {
    j.play('tinepiano', chords).hits('x ~ ~ x ~ ~ x ~').lowpass(sine.range(900, 3200).slow(4)).room(0.28).gain(-4);
    j.play('doublebass', '<[1 ~ 5 ~] [4 ~ 1 ~] [b7 ~ 4 ~] [5 ~ 1 ~]>').octave(2).gain(-5);
    j.play('realkick', 'x(3,8)').duck(['tinepiano'], 0.4).gain(-3);
    j.play('rimclick', '~ x ~ x').gain(-6).pan(-0.15);
    j.play('realhat', 'x*8').force(perlin.range(0.3, 0.65)).sometimes(0.15, (p) => p.ply(2)).pan(0.25);
    j.play('vibraphone', '<[1 ~ 3 5] [~ 6 5 ~] [b7 ~ 5 4] [5 ~ 3 1]>').every(4, (p) => p.off(1 / 8, (q) => q.add(2).force(0.4))).echo(2, 3 / 16, 0.35).pan(sine.range(-0.35, 0.35).slow(4)).gain(-8);
  });
});
\`\`\``,

  theory: () => `## Music theory
Import \`SCALES, keyOf, degree, scaleNotes, roman, progression\` from '${NAME}'.
- \`SCALES\`: ${Object.keys(SCALES).join(', ')}.
- \`keyOf('G dorian')\` -> \`{ name, tonic, scale, steps }\`; \`scaleNotes('D dorian')\` -> pitch names; \`degree(key, n, { octave, accidental })\` -> MIDI note (1 = tonic).
- \`roman('ii9', 'C major')\` -> \`'Dm9'\`; \`progression('ii9 V13 Imaj9', 'C major')\` -> chord array. Capitals major, lowercase minor; supports \`b\`/\`#\`, \`°\`/\`ø\`/\`+\`, and extensions.
Inside \`jam()\`, scale degrees (\`1 3 5 b7\`) and roman numerals (\`<ii9 V13>\`) follow \`j.key(k, { at })\`; \`.scale(name)\` overrides one part's scale.

\`\`\`js
import { jam } from '${NAME}';

export default jam({ name: 'key lift', bpm: 100, key: 'C major', bars: 4, seed: 2 }, (j) => {
  j.key('D major', { at: 2 });
  j.play('parlor', '<ii9 V13>').hits('x ~ ~ x ~ ~ x ~').room(0.25).gain(-4);
  j.play('doublebass', '<[2 ~ 6 ~] [5 ~ 2 ~]>').octave(2).gain(-5);
  j.play('flute', '<[2 ~ 4 6] [5 ~ 7 9]>').scale('major pentatonic').room(0.35).gain(-7);
  j.play('brushhit', '~ x ~ x').gain(-6);
});
\`\`\``,

  styles: () => `## Musical styles
Run \`${NAME} styles\` to list all genres, or \`${NAME} styles <name>\` for progressions, groove, tips and starter code.

${styleSummary()}`,

  music: (l) => `## music(options, code): a tune
\`music({ ${l.music} }, (m) => { parts })\`
- \`bpm\` 30..300 (default 100). \`meter\` beats in a bar (4). \`bars\` how many (default: the longest part; shorter parts repeat)
- \`swing\` 0.5 straight .. 0.62 warm swing; \`swingOn\` 8 (jazz) or 16 (hip hop, afro)
- \`human\` 0 machine .. 1 loose (0.4). \`glue\` 0..1 band compression. \`ritard\` bars at the end that slow down
- \`level\` LUFS (-16). \`room\`. \`seed\`
- \`loop: true\` for games: the ringing tail is folded onto the start, so it repeats without a jump
- \`fit: { ${l.fit} }\` for a picture: \`{ length: 13, hits: [2.98, 10.1] }\` moves the tempo up to 10% and the start up to 0.35 s so beats land on the hits and the last chord ends inside the length. \`end\` names that chord

### Parts
- \`m.chords('Gm9 | C13', options)\`. Options: ${l.chords}. inst default 'keys'; rhythm says when to strike ('x..x.... | ..x..x..'), without it each chord is held; voices 2..5; around 'D4' is the register; open spreads; root adds the bass note
- \`m.line(inst, 'G4 - . Bb4', options)\` a tune
- \`m.bass('G2 - D3 - | C2 - - -', { inst: 'bass' })\`
- \`m.walk('Gm9 | C13', options)\` writes a walking bass for you. Options: ${l.walk}. two: two notes a bar; lively 0..1; into: the chord that follows
- \`m.drums({ kick: 'x...x...', hat: 'xoxoxoxo' }, options)\`. Options: ${l.drums}
- \`m.section('name', { ${l.section} }, () => { parts })\` sections follow each other; from and to inside count from its start
- \`m.repeat(phrase, times, change)\` returns the phrase that many times as text, a little different each time (change 0..1, or { amount, last })
- \`m.instrument('name', (s, n) => { layers }, loudness)\` your own instrument, same sound code. n = { hz, note, secs, vel (0..1: should change the tone), slide, vib, swell }. loudness is LUFS, about -20

Part options: \`from\`, \`to\` (bars, from 0); \`gain\` dB or [from, to]; \`force\` how hard, 1 or [0.5, 1] to build; \`pan\`; \`late\` seconds behind the beat (0.015 laid back, -0.008 pushing); \`room\` 0 dry .. 2 far; \`strum\` seconds; \`slide\`, \`vibrato\`, \`swell\` for every long note.

### The text
Bars are split by \`|\`. The steps of a bar share it equally, so 8 steps in 4/4 are eighth notes.
- notes: \`G4\` \`Bb3\` \`F#2\` (middle C is C4). \`.\` rest, \`-\` hold (also across a bar line), \`(C5 D5 Eb5)\` several in one step, \`C4+E4\` together
- marks: \`G4!9\` force 0..9 (7 is normal), \`/G4\` slide in, \`G4~\` late vibrato, \`G4<\` grows, \`G4>\` fades, \`G4'\` short. ~ needs ${names((i) => i.sings).join(', ')}; < needs ${names((i) => i.holds).join(', ')}
- drums and rhythm: \`X\` loud, \`x\` normal, \`o\` quiet, \`g\` ghost, \`1\`-\`9\` exact force, \`.\` rest, \`-\` hold. Spaces are ignored
- chords: root A-G with # or b, then an ending, then maybe /bass: \`Fmaj9/A\`. Each chord gets an equal share of the bar; \`-\` holds, \`%\` plays it again, \`.\` silence
- chord endings: (nothing = major) ${Object.keys(CHORD).filter(Boolean).join(' ')}

\`\`\`js
import { music } from '${NAME}';

export default music({ name: 'late walk', bpm: 112, swing: 0.62, room: 0.17, seed: 3 }, (m) => {
  const tune = '. Bb4 D5 - - C5 Bb4 A4 | - - . . G4 Bb4 D5 -';
  m.section('head', { bars: 4 }, () => {
    m.chords('Gm9 | C13 | Fmaj9 | D7alt', { inst: 'felt', rhythm: 'x--.....|...x-...', gain: -3, pan: -0.25 });
    m.walk('Gm9 | C13 | Fmaj9 | D7alt', { two: true, into: 'Gm9' });
    m.drums({ sweep: 'x.x.x.x.', hat: '..o...o.' });
  });
  m.section('out', { bars: 4, force: [0.8, 1] }, () => {
    m.line('vibes', m.repeat(tune, 2, 0.4), { late: 0.018, pan: 0.2 });
    m.chords('Gm9 | C13 | Fmaj9 | Fmaj9', { inst: 'felt', rhythm: 'x..x....|..x-....', gain: -4 });
    m.walk('Gm9 | C13 | Fmaj9 | Fmaj9');
    m.drums({ ride: 'x.xxx.xx', hat: '..x...x.', kick: 'o...o...' });
  });
});
\`\`\`

A piece that fits a 13 s picture, with two moments on the beat, and an instrument of its own:

\`\`\`js
import { music } from '${NAME}';

export default music({ bpm: 96, fit: { length: 13, hits: [2.98, 10.1] } }, (m) => {
  m.instrument('blip', (s, n) => { s.tone(n.hz, n.secs + 0.2, { wave: 'triangle' }).fade(0.003, 0.15 + 0.1 * n.vel); }, -22);
  m.chords('Cmaj7 | Am7 | Fmaj7 | G13', { inst: 'pad', gain: -4 });
  m.line('blip', 'E5 . G5 . A5 - . . | G5 - - . . . . . | E5 . G5 . A5 - . . | B5 - - . . . . .');
  m.bass('C2 - - G2 | A1 - - E2 | F2 - - C2 | G2 - - D2', { inst: 'synthbass' });
  m.drums({ kick: 'x...x...', clap: '..x...x.', shaker: 'xoxoxoxo' });
});
\`\`\`

A loop for a game:

\`\`\`js
import { music } from '${NAME}';

export default music({ bpm: 100, swing: 0.56, swingOn: 16, loop: true }, (m) => {
  m.chords('Am9 | Am9 | Fmaj7 | E7#9', { inst: 'epiano', rhythm: 'x..x..x.' });
  m.bass('A1 . . A1 . G1 . . | A1 . . A1 . C2 . . | F1 . . F1 . . C2 . | E1 . . E1 . G#1 . .', { inst: 'upright' });
  m.drums({ kick: 'x......x..x.....', snare: '....x.......x...', hat: 'x.o.x.o.x.o.x.o.' });
});
\`\`\``,

  instruments: () => `## Instruments
Load custom WAVs via \`samples({...})\` / \`registerSamples()\`. Run \`${NAME} instruments [group]\` for descriptions.

${catalog()}

Built-in expression flags — slide: ${names((i) => i.glides).join(', ')}; grow (<): ${names((i) => i.holds).join(', ')}; vibrato (~): ${names((i) => i.sings).join(', ')}.`,

  studio: () => `## Studio: real-time live coding & interactive \`/docs\` guide
\`foley studio [file.js | dir]\` or MCP \`studio\`. Edit and play examples at \`/docs\`. Saved edits reload on the next bar boundary. Live playback approximates the exported master. Use \`--export out.html\` for a standalone page.`,

  scene: (l) => `## scene(options, cues): everything on one timeline
\`scene({ ${l.scene} }, [[seconds, clip, cueOptions], ...])\`
- \`room\` shares a generated space across effects only (off by default). \`send\` 0..2 replaces its wet amount. Cue \`room\` 0..2 multiplies it (1). \`master\` defaults to none.
- \`length\` in seconds. Leave it out: the video's length, or else the end of the last cue
- \`video\` a file name next to sound.js
- \`duck\` dB the music dips under each effect (default 5). \`level\` LUFS of the whole (default -16)
\`mix(length, cues, { ${l.mix} })\` is the same without the video.

Cue options: ${CUE.map((k) => `\`${k}\``).join(', ')}
- \`gain\` dB. \`pan\` -1..1: follow where the thing is on screen
- \`hit\` which moment of the clip lands on the time: seconds from its start, or 'peak' for its loudest point. For a whoosh, a riser or a door: \`[2.5, library.whoosh(), { hit: 0.34 }]\` is loudest at 2.5 s
- \`take\` 1, 2, 3...: another performance of the same sound, for repeats
- \`music\` true or false: treat as music (dipped) or as effect. music() clips are music already
- \`mute\` leave it out. \`name\` what the report calls it
- ${FEEL.join(', ')} (topic "feel")

\`\`\`js
import { library, music, scene, sound } from '${NAME}';

const pad = music({ bpm: 90, fit: { length: 6 }, level: -18 }, (m) => { m.chords('Dmaj9 | Gmaj7', { inst: 'pad' }); });
const press = sound('button press', (s) => { s.click(1500, 6000); s.ring('plastic', { pitch: 1.2 }).gain(-6); }, { room: 'small', level: -22 });

export default scene({ video: 'clip.mp4', duck: 6 }, [
  [0, pad, { gain: -8 }],
  [1.5, library.whoosh(), { hit: 0.34, pan: -0.3, name: 'panel slides in' }],
  [3, press],
  [4.5, library.success(), { gain: -2 }],
]);
\`\`\``,

  library: () => `## library: ready-made sounds
\`import { library } from '${NAME}'\`, then \`library.name(options)\` returns a sound. Every one takes seed, room, level and the feel settings. \`hit\` is the moment (seconds) to line up with the picture: put it in the cue as \`{ hit }\`.
They are starting points, not the limit: write your own with sound() when the thing on screen is particular.

${library()}

\`\`\`js
import { library, scene } from '${NAME}';

export default scene({ length: 6 }, [
  [0.3, library.footstep({ surface: 'gravel' })],
  [1.2, library.knock({ times: 3 })],
  [2.8, library.riser(), { hit: 2.4, gain: -6 }],
  [2.8, library.impact({ heavy: 0.4 })],
  [4.5, library.drop({ of: 'metal', seed: 5 })],
]);
\`\`\``,

  game: () => `## Games
\`export default kit({ name: what, ... })\` where what is a clip, or \`{ takes: 4, make: (seed) => sound(...) }\`. make gets seed 1, 2, 3...: pass it on as the \`seed\` option and use R() so the takes differ. Music for loops uses \`loop: true\`. Anything that repeats (steps, shots, coins) needs 3 to 6 takes. Start every game sound at 0 so it answers at once.

\`\`\`js
import { kit, library, music, sound } from '${NAME}';

export default kit({
  jump: { takes: 4, make: (seed) => library.jump({ seed }) },
  coin: { takes: 3, make: (seed) => sound('coin', (s, R) => {
    const p = 0.95 + 0.1 * R();
    s.tone(988 * p, 0.08).fade(0.002, 0.04);
    s.tone(1319 * p, 0.3, { at: 0.07 }).fade(0.002, 0.08);
    s.click(3000, 9000).gain(-14);
  }, { seed, room: 'small', level: -20 }) },
  theme: music({ bpm: 120, loop: true }, (m) => { m.chords('C | Am', { inst: 'mallet', rhythm: 'x.x.x.x.' }); m.drums({ kick: 'x...x...' }); }),
});
\`\`\`

### In a browser game
Copy the folder ${PACKAGE}/src into the game as \`${NAME}/\` (it has no dependencies), and put your sound.js beside the game code. The kit keeps \`import ... from '${NAME}'\`. Serve the game over http, not from a file.

\`\`\`js browser
import { load } from './${NAME}/game.js';

const sfx = await load(new URL('./sound.js', import.meta.url)); // made in a Worker while the game runs
sfx.start('theme', { fade: 1 });                                // waits for the first tap or key, as browsers require
addEventListener('keydown', () => sfx.play('jump', { pan: -0.3, volume: 0.8, rate: 1.05 }));
addEventListener('pointerdown', () => sfx.play('coin', { duck: 6 })); // duck: dB the music makes room
// also: sfx.stop('theme', { fade: 2 }), sfx.volume(0.5, 'music'), sfx.mute(true), sfx.has('jump'), await sfx.ready, sfx.close()
\`\`\`
Takes never play twice in a row. A sound that is not made yet is silent. play() of a name that is not in the kit throws.

### Unity, Godot and others
\`${NAME} kit sound.js\` writes \`<name>_<take>.wav\` for every take, \`sounds.json\`, \`FoleyKit.cs\` (Unity) and \`foley_kit.gd\` (Godot), with the steps written at the top of each. The browser can also \`load('./folder/')\` those files.`,

  report: () => `## Reading the report
\`phase\` opposing channels, \`seam\` sudden jump up in level, \`flat\` little dynamic change, \`air\` weak highs, \`narrow\` near mono, \`tail\` abrupt ending.
\`measureClip(clip)\` measures these and true peak. \`score(clip, { target })\` returns { total, parts, notes }. Scores measure fit (0..100), never taste.
Per cue: \`at\` where you put it, \`heard\` when it is actually heard, \`lasts\`, \`LUFS\` loudness in the finished clip, \`phone\` dB change on a phone speaker, \`brightness\` (Hz and a word), \`notes\`.
Above that: loudness (aim near -16 LUFS for video), true peak (kept at -1 dBTP), how much the limiter takes off, effects per second, longest silence, tone balance.
Each problem comes with a Fix line. The codes:
- \`phone\` more than ${LIMITS.phone} dB quieter without the low end: add a higher layer or .drive(3)
- \`masked\` may be lost under the music: raise it, lower the music, or duck more
- \`busy\` over ${LIMITS.busy} effects a second: mute the least important
- \`double\` the same sound twice within ${LIMITS.double * 1000} ms
- \`clash\` a note outside the chord held longer than a beat
- \`squashed\` the limiter takes off ${LIMITS.squashed} dB or more: turn that cue down
- \`quiet\` the whole clip cannot be turned up because of one peak
- \`late\` heard after where you put it: add { hit } as the fix says
- \`cut-off\` still sounding when the clip ends
- \`outside\` placed outside the clip, never heard
- \`dead\` a long silence
The spectrogram picture: time runs right, pitch up (low at the bottom), brighter is louder, cue names are marked. Check that each mark has sound at it, the hero moment stands out, and nothing is a solid wall.
report.json holds the same as data.`,

  taste: () => `## Taste
1. Sound what the viewer already feels: landing, crossing the screen, being pressed, being finished.
2. Leave fades and slow movement silent.
3. One hero moment gets the biggest sound, with a little quiet before it.
4. Small things get small sounds. The same object keeps the same sound.
5. About one effect per second at most.
6. Layer three things for anything important: contact, body, room.
7. Read the report, fix every note, then render again.
8. Tell the person that levels and timing were checked but nobody has listened yet.`,

  mistakes: () => `## Common mistakes
- No \`export default\`, or exporting a function: export the result of scene(), kit(), jam(), sound() or music()
- \`Math.random()\`: use \`s.R()\` (or seeded pattern syntax \`?\` / \`[a|b]\` in \`jam()\`)
- A layer with no .fade() or .shape(): it starts and stops like a switch
- One lonely sine tone: real things have contact, body and room
- Everything at full gain: balance layers with .gain(), cues with { gain }
- Music as loud as the effects: put the bed at { gain: -6 } to -10
- A whoosh or riser placed by its start: give the cue { hit }
- A sound longer than the clip: shorten it with { long } or move it
- Writing \`length\` for a video: leave it out and the video's length is used
- Handing over without reading the report`,
};

export const TOPICS = Object.keys(PARTS);

/** docs() gives everything; docs('music') one part. */
export function docs(topic) {
  if (topic !== undefined && !Object.hasOwn(PARTS, topic)) throw new Error(`No docs topic "${topic}". Use: ${TOPICS.join(', ')}, or leave it out for everything`);
  const l = lists();
  return (topic === undefined ? TOPICS : [topic]).map((k) => PARTS[k](l)).join('\n\n');
}
