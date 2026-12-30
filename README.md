# Foley

Foley is a code-first sound design and live-coded music engine built for AI agents and humans. You ask your agent for sound or music in plain words; it writes JavaScript, renders or plays it live in the browser Studio, checks the measured report, and hands back finished audio or a live session.

Foley combines:
- **Clean live-coding music language (`docs/LANGUAGE.mdx`)**: zero-boilerplate labeled tracks (`piano:`, `bass:`, `drums:`), `tempo()`, `key()`, shared `harmony()`, `stack()`, `.split(rev)` stereo mirror, `.chunk(4, fast(2))`, built-in visual functions (`.color()`, `.label()`, `.show()`), voice-led chords, scale degrees, signals (`sine`, `perlin`, `curve`, ...), and 10 musical style guides. Classic `import { jam } from 'foley'; export default jam(...)` stays 100% supported.
- **Real CC0 1.0 recordings, basic waves & crazy synths**: 49 public-domain (CC0 1.0) recorded instruments (`samples/SOURCES.md`, with pinned takes like `'realsnare:2'` plus custom `samples({...})` loading), 63 DSP synthesizers (6 basic waveforms, studio keys/pads/basses/drum machines, and 10 complex synths like `foldlead`, `formantvox`, `neurobass`, `pluckbell`, `grainpad`, `chaosdrone`, `wobblebass`, `metalperc`), an inline modular `.synth({...})` builder, and 28 built-in instruments — all sharing one namespace.
- **Real-time browser Studio (`foley studio`) & interactive `/docs` MDX playground**: mini-notation syntax highlighting with real-time glowing active tokens, labeled Punchcard / Spiral / Piano Roll / Scope visualizers, per-part mute/solo, standalone HTML export, seamless hot-reload on the next bar boundary, and an interactive `/docs` notebook rendering `docs/LANGUAGE.mdx` with playable inline visualizers.
- **Procedural sound effects for video, web animations and games**: `sound()`, `library`, `scene()`, `kit()`, `scan`, `report`, spectrogram pictures, and the interactive `review` page.

No AI audio model is used. The same code always produces the same audio. Nobody has listened to the output yet, so the final test is your ears.

## Set up

You need:

- **Node.js 22.15 or newer.** Check with `node --version`.
- **ffmpeg**, to put sound on a video. macOS: `brew install ffmpeg`. Debian or Ubuntu: `sudo apt install ffmpeg`. Windows: `winget install ffmpeg`. Sound files (WAV) and the live Studio do not need it.
- **Playwright**, optional, to scan HTML animations. Install it in this folder with `npm install playwright` and then `npx playwright install chromium-headless-shell`.

Then, in the folder that holds this README:

    npm install
    node bin/foley.js --version

## Connect it to Claude Code

Add Foley as an MCP server (exposes `scan`, `render`, `check`, `review`, `kit`, `docs`, and `studio`). Use the full path to this folder:

    claude mcp add foley -- node /absolute/path/foley/bin/foley.js mcp

Install the skill, so the agent knows when to reach for Foley and how to work with it:

    mkdir -p ~/.claude/skills
    cp -R /absolute/path/foley/skill/foley ~/.claude/skills/

Start a new Claude Code session after this.

## What to say to the agent

You do not need any technical words. For example:

- "Make me a late-night lo-fi beat and open it in the Studio so I can listen while we tweak it."
- "Write an amapiano groove at 112 BPM with a pitched log bass and live percussion."
- "Add sound to this video: /Users/me/Desktop/launch.mp4"
- "This web animation needs sound. It is at /Users/me/site/intro.html"
- "Make the sounds for my game in this folder: a jump, a landing, and footsteps on wood and gravel."

For live music, the agent writes a clean labeled song (or classic `jam()` file), checks it, and opens the Studio — every edit it saves hot-reloads in your browser on the next bar boundary. For videos, animations and games, it scans for moments, renders the audio, fixes every note in the report, and offers the `review` page to listen and adjust.

## Clean Live-Coding Language & Studio

Write readable, zero-boilerplate songs with labeled tracks, visual functions, real CC0 recordings, crazy synths, and inline modular patches (read the full interactive guide in [`docs/LANGUAGE.mdx`](docs/LANGUAGE.mdx) or open **`/docs`** inside Foley Studio):

```js
tempo(96)
key('D dorian')
bars(8)
seed(7)

let chords = harmony('<Dm9 G13 Cmaj9 A7sus4>')

piano: chords
  .voice('parlor')
  .rhythm('x ~ ~ x ~ ~ x ~')
  .cutoff(sine.range(1100, 3000).slow(4))
  .room(0.32)
  .color('#ff5a1f')
  .show('punchcard')

bass: chords.root(2)
  .voice('doublebass')
  .rhythm('x ~ ~ o ~ x ~ ~')
  .color('#34d399')

mirror: note('<[D4 F4 A4 C5] [G4 B4 D5 F5] [C4 E4 G4 B4] [A3 D4 E4 G4]>')
  .voice('pluckbell')
  .split(rev)
  .room(0.4)
  .color('#00d4ff')

drums: stack(
  beat('realkick', 'x(3,8)').duck(['piano'], 0.35),
  beat('realsnare:2', '~ ~ x ~ ~ ~ x ~'),
  beat('realhat', 'x*8').force(perlin.range(0.3, 0.7)).pan(0.24)
).color('#fbbf24')

all(p => p.swing(0.56, 16))
```

Classic `import { jam, sine, perlin } from 'foley'; export default jam(...)` files remain 100% supported everywhere.

Open any song file (or a blank playground) in the live browser Studio, then click **`GUIDE / MDX`** to explore `/docs` interactively:

    node bin/foley.js studio examples/jam-solemn.js
    node bin/foley.js studio examples/jam-midnight.js
    node bin/foley.js studio examples/jam-lofi.js --export lofi-studio.html

Explore available instruments and musical styles:

    node bin/foley.js instruments           # all 49 CC0 recorded, 63 synth, and 28 built-in instruments
    node bin/foley.js instruments recorded  # filter by source (recorded, synths, built-in) or group (waves, keys, bass, drums...)
    node bin/foley.js styles                # list all 10 musical styles
    node bin/foley.js styles amapiano       # BPM, keys, progressions, groove, tips and starter code

Every recorded instrument in `samples/` is CC0 1.0 Universal (public domain), with repository, commit, original file path and licence recorded in [`samples/SOURCES.md`](samples/SOURCES.md) and `samples/sources.json`.

## Design a sound

Start from one of 37 patches or build a synth with `patch()`. Here the filter opens over two bars and the delay repeats every three eighth notes in 4/4.

```js
tempo(120)
bars(2)
bass: note('A1^ ~ A1_ E2').voice('patch:acid')
  .set('open', points([[0, 0], [2, 1]]))
  .fx(delay({ time: 0.375, feedback: 0.45, tone: 1200, mix: 0.25 }))
```

Use `foley describe patch:acid` to inspect the controls. The [language guide](docs/LANGUAGE.mdx#8-building-a-synth) covers moving values, all 25 effects and shared buses.

## Space, performance and export

Try [Vigil](docs/LANGUAGE.mdx#make-it-solemn-or-cinematic) for a complete piano and cello song. Studio live playback approximates the exported master.

- `space(name)` selects the jam space (default `room`). The generated impulses are not recordings of real rooms. `SPACES` lists decay in seconds, pre-delay and wet amount. Defaults (decay / wet) are chamber 1.1 / .16, plate 1.8 / .17, stage 2.2 / .20, hall 2.8 / .23 and cathedral 5.5 / .26. `spaceOf(value)` resolves a name or options and returns null for legacy-only rooms. `sound()` and `music()` retain their original hall.
- `impulse(name, { secs, seed })` returns cached 48 kHz stereo arrays (seed 1). `convolve({ L, R }, ir)` returns just the reflections, including the tail. In a scene, `room: 'stage'` shares one space across effects. Set cue `room: 0` to keep a cue out.
- `master(clip, options, { loop })` runs before loudness adjustment in `finish`. Choose a name from `MASTER_PRESETS` or override a preset’s compression, warmth, shelves and width. Jam defaults to gentle, scene and finish to none. `wav(clip)` writes 24-bit stereo PCM. `wav(clip, { bits: 16 })` adds seeded triangular dither.
- The recordings occupy about 152 MiB. The stereo grand has three force layers and the stereo parlor upright has two. Inside `sound()`, `s.sample('grand', { note: 'D4' })` returns a chainable layer. Stereo layers use `y` and `y2` for left and right through processing and mixing.
- `measureClip(clip)` reports seam jumps, dynamics, air, width, correlation, tail and true peak. `score(clip, { target })` returns a total out of 100, parts and notes. Scores measure fit to a target and do not judge taste. In Node, import `takes` from `foley/src/takes.js`. `takes(make, { count, target })` calls `make(seed)` and ranks `{ seed, score }` highest first.

## Commands

Run any command from this folder with `node bin/foley.js <command>`:

| Command | What it does |
|---|---|
| `studio [file.js \| dir]` | Opens the live-coding browser Studio with mini-notation highlighting, labeled visualizers, interactive `/docs` MDX guide, and hot-reload on save (`--export out.html` for standalone HTML). |
| `instruments [group]` | Lists all recorded CC0, synth and built-in instruments, or filters by source, group, or keyword. |
| `styles [name]` | Lists musical styles, or prints progressions, groove patterns, tips and starter code for one genre. |
| `scan <video, page.html or game folder>` | Finds the moments that may need a sound, and the ones best left silent. |
| `takes <file> --count 4 --target film --out best.wav` | Rank seeds 1 through count (1..64) and write a new WAV. Defaults shown. Also accepts ambient, beat or sfx. |
| `render <sound.js>` | Runs the code, writes the WAV, the report and a spectrogram picture, and puts the sound on the video. |
| `check <sound.js>` | Runs the code and prints the report. Writes nothing. |
| `review <sound.js>` | Opens a page where you can listen to each cue in a scene and adjust it. |
| `kit <sound.js>` | For games: writes each sound as WAV files, plus `sounds.json` and scripts for Unity and Godot. |
| `docs [topic]` | The full API reference, or one topic (`start`, `jam`, `theory`, `styles`, `instruments`, `studio`, `sound`, `music`, `scene`, `library`, `game`, `report`, `taste`, `mistakes`). |
| `mcp` | Runs the MCP server over stdio. Claude Code starts this for you. |

Add `--json` to any command to get the whole result as JSON. Add `--help` to see what a command takes.

## Examples & rendering

The `examples/` folder includes clean-syntax showcase songs (`jam-solemn.js`, `jam-midnight.js`), genre live jams (`jam-first.js`, `jam-jazz.js`, `jam-lofi.js`, `jam-amapiano.js`, `jam-afro.js`, `jam-house.js`, `jam-acid.js`, `jam-cinematic.js`), standalone pieces (`long-jazz.js`, `lofi.js`, `afro.js`, `cinematic.js`), and video/HTML/game projects:

    node bin/foley.js studio examples/jam-midnight.js
    node bin/foley.js check examples/jam-jazz.js

To render a video project, the code and the video go in one folder:

    node bin/foley.js render my-project/sound.js

This writes into `my-project/sound-out/`:

- `sound.wav`: the mixed sound.
- `clip-sound.mp4`: the video with the sound on it (only when the code names a video).
- `report.json`: every number the report measured.
- `spectrogram.png`: a picture of when each sound happens.

A video `sound.js` looks like this:

```js
import { sound, jam, scene, library } from 'foley'

const bed = jam({ bpm: 92, key: 'A minor', bars: 4 }, (j) => {
  j.play('grand', '<Am9 Fmaj7>').hits('x ~ ~ x ~ ~ x ~').room(0.3)
  j.play('realkick', 'x(3,8)')
})
const land = sound('card lands', (s) => { s.click(); s.ring('wood', { pitch: 0.8 }); s.noise(0.08).low(700).fade() })

export default scene({ video: 'clip.mp4' }, [
  [0, bed, { gain: -8 }],
  [1.25, land],
  [6.0, library.impact(), { gain: -2 }],
])
```

Run `node bin/foley.js docs` for the full API reference.

## Tests

Run every check:

    node test.js

Run one area, for example `cli`, `core`, `jam`, or `report`:

    node test.js cli
    node test.js jam

The tests render real sound and check the results. Some tests need ffmpeg (video) and Playwright (HTML pages).

## Limits

- **Nobody has listened yet.** The report measures loudness, timing, brightness and clashes, and catches technical mistakes. It cannot say whether a sound feels right.
- **No AI audio model.** All audio comes from deterministic code plus the bundled CC0 1.0 instrument recordings (`samples/SOURCES.md`). You can supply your own WAV recordings.
- **The agent cannot hear either.** It reads the report and looks at the spectrogram, then fixes what they show — or opens the Studio / review page for you to listen.
- **Video needs ffmpeg.** HTML scans need Playwright and give times, not a finished page. The WAV is not joined to the page for you.
- **Same input, same sound.** Every random choice comes from a seed, so a re-render gives the same result.
