---
name: foley
description: Use when someone asks for sound effects, beats, loops, live music, or "add sound to this" for a video, web animation (HTML), game, or standalone music session. Examples - "add sound to this clip", "make me a lo-fi beat", "put a whoosh on this", "make sounds for my game", "open a live jam". Uses 49 CC0 1.0 recorded instruments, 63 synths (including basic waves, complex voices & inline .synth({...})), procedural sound design, and a clean zero-boilerplate live-coding language with a real-time browser Studio and interactive /docs guide. No AI audio model is used.
---

# Foley: sound effects and live-coded music

Foley writes sound effects and music as JavaScript, renders them, checks them, and plays them live in the browser Studio. It includes 49 CC0 1.0 recorded instruments (pianos, basses, guitars, strings, winds, mallets, real drums and percussion — plus custom `samples({...})` loading), 63 synths (6 basic waveforms, electric pianos, organs, pads, leads, basses, drum machines, 10 complex wild voices like `foldlead`, `formantvox`, `neurobass`, `pluckbell`, `grainpad`, `chaosdrone`, `wobblebass`, `metalperc`, and inline `.synth({...})` patches), 28 built-in instruments, procedural sound design (`sound()`, `library`), and a clean zero-boilerplate live-coding language (`docs/LANGUAGE.mdx`, interactive at `/docs` in Studio; classic `jam()` stays 100% supported).

You cannot hear the result. The report and spectrogram are how you check it, so fix every problem they name, then tell the person to listen. The person types nothing technical: ask what they want to feel and which moments matter, never about sample rates or code.

## How to run it

Use the foley MCP tools if connected: `scan`, `render`, `check`, `review`, `kit`, `docs`, `studio`, `describe`, `audition`, `listen`, `match`. Otherwise run the CLI from the foley folder:

    node <foley folder>/bin/foley.js <command>

Useful CLI/MCP commands:
- `docs [topic]` — full API reference, or one topic (`start`, `jam`, `theory`, `styles`, `instruments`, `studio`, `sound`, `music`, `scene`, `library`, `game`, `report`, `taste`, `mistakes`). Read it once before writing code (and consult `docs/LANGUAGE.mdx` for the clean labeled language).
- `instruments [group]` (CLI) — list all recorded CC0, synth and built-in instruments, or filter (`recorded`, `synths`, `waves`, `keys`, `bass`, `drums`, etc.).
- `styles [name]` (CLI) — browse musical styles (`jazz`, `lofi`, `amapiano`, `afrobeats`, `house`, `techno`, `dnb`, `dub`, `ambient`, `cinematic`) with BPM, keys, progressions, groove patterns, tips and starter code.
- `check` — run code and print the report without writing files. `render` — write WAV, report, spectrogram and video with sound.
- `studio` — open the live-coding Studio in the browser with mini-notation highlighting, labeled Punchcard/Spiral/Roll/Scope visualizers, interactive `/docs` MDX guide, and hot-reload on save.
- `review` — open the browser review page for listening to and adjusting cues in a `scene()`.

## Design and check one sound at a time

1. **Describe.** Look up controls with `describe patch:acid` or `describe effect:delay`. Start with an instrument for a fixed voice. Browse `instruments patches` for editable voices. Write a patch for custom oscillator layers, envelopes or modulation. Extend a preset with `from` when only a few settings differ.
2. **Write.** Test a short original phrase first. Use `audition --fx delay --phrase "A3 ~ E4 ~"` for a WAV and measurements. Choose one of a song path, `--fx` or `--patch`. Use `.voice('patch:acid')` for patch controls. The older `.voice('acid')` cannot take `.set()`. Mark accents with `A1^` and slides with `A1_`.
3. **Check.** Run `check song.js` and fix errors and level problems.
4. **Listen.** Run `listen song.js` for measurements. Keep a user's reference on their machine. Use `listen ref.wav --from 2 --to 6` (seconds) and `match ref.wav song.js` to compare broad traits. Never copy a commercial recording or melody.
5. **Fix.** Change one control and repeat check and listen with the same seed. Treat uncertain estimates as unknown. Report measurements and leave listening judgments to the person.

Choose the effect by what needs to change. Use EQ for frequency balance, compression for peaks and delay for discrete repeats. Start with one processor, then append in playback order. Try these on a part.

- **Wobble** on a filtered patch — `.set('filter.cutoff', lfo({ sync: true, rate: 4, range: [180, 1800] }))`. Rate counts cycles per bar.
- **Dub echo** — `.fx(delay({ time: 0.375, feedback: 0.7, tone: 1400 }))`. Leave rests. The filter runs on every repeat, so set tone below the source brightness.
- **Pumping** — `.fx(pump({ every: 0.25, depth: 0.85, release: 0.2 }))`. Apply to the backing and leave the kick out.
- **Tape stop** — `.fx(stop({ at: 1.5, over: 0.5 }))`. Both values count bars.
- **Shimmer** — `.fx(shimmer({ pitch: 12, secs: 4, mix: 0.25 }))`. Leave time for the tail.
- **Gated drums** — `.fx(gated({ hold: 0.2, release: 0.04 }))`. This cuts the dry sound too. Set `dry: 0` to keep it.
- **Gets more destroyed** — `.fx(dist({ type: 'fold', amount: points([[0, 0], [2, 0.9]]) }))`. Distortion follows input level. Move amount instead of raising gain.
- **Freeze** — `.fx(freeze({ at: 0.5, size: 0.08, hold: 0 }))`. Capture starts at a bar position. Size is seconds and hold is bars, with zero lasting to the end.

A stack applies effects separately. For shared compression declare `bus('band', comp())` and route the stack with `.to('band')`. Use a send for parallel effects. Save repeated chains with `define` and `.use()`.

## Live music, beats and loops (Clean Labeled Syntax, `jam()` & Studio)

For live Studio jams, beats, loops, and multi-part arrangements, prefer the clean zero-boilerplate labeled language (zero `import` or `export default` needed in Studio; use `export default jam(...)` whenever rendering via `scene()`, `kit()`, or ES module imports):

1. Read `docs` topics `jam`, `theory`, `styles`, `instruments` (or `docs/LANGUAGE.mdx` / `foley styles <genre>`).
2. Write a clean labeled song (or classic `export default jam(...)` file):
   - Set song globals directly: `tempo(96)`, `meter(3)`, `key('D dorian')`, `bars(8)`, `seed(7)`, `swing(0.56, 16)`, `level(-18)`, `end(true)`.
   - Share chords via `let chords = harmony('<Dm9 G13 Cmaj9 A7sus4>')` and derive basslines with `chords.root(2)`.
   - Name tracks on the left (`piano:`, `bass:`, `drums:`, `lead:`), layer kits with `stack(...)`, organize form with `section(name, { bars }, () => { ... })`, and apply global groove with `all(p => p.swing(0.56, 16))`.
   - Pick from 49 CC0 recorded instruments (`grand`, `parlor`, `doublebass`, `ebass`, `cello`, `vibraphone`, `tenorsax`, `realkick`, `realsnare:2`, `realhat`, `fingersnap`, `realshaker`), 6 basic waveforms (`wave('saw', ...)`), 63 synths including crazy voices (`foldlead`, `formantvox`, `neurobass`, `pluckbell`, `grainpad`, `chaosdrone`, `chordstab`, `wobblebass`, `laserzap`, `metalperc`), or inline modular patches `.synth({ wave: 'saw', unison: 5, detune: 18, sub: 0.4, fm: 2.5, ratio: 2, fold: 0.35, filter: 'lp', cutoff: 1400, res: 4 })`.
   - Attach visual functions directly to parts: `.color('#ff5a1f')`, `.label('parlor')`, `.show('punchcard' | 'roll' | 'spiral' | 'scope' | 'spectrum')`, plus stereo mirror `.split(rev)` and rotating bar slices `.chunk(4, fast(2))`.
   - Patterns run one cycle = one bar (`[a b]` group, `<a b>` one per bar, `a*3` faster, `a/2` slower, `a!3` repeat, `a@3` elongate, `~` rest, `-` hold, `a,b` stack, `x(3,8)` Euclid, `a?0.4` seeded drop, `[a|b]` seeded choice, `|` bars).
3. Check the piece and fix every note in the report.
4. Open `studio` with the file path so the person can press Play in the browser (or click **`GUIDE / MDX`** to explore `/docs`). Saved edits hot-reload cleanly on the next bar boundary. Read the file again before editing if the person tweaks it in the browser.

```js
tempo(96)
key('G dorian')
bars(8)
seed(4)

let chords = harmony('<Gm9 C13 Fmaj9 D7sus4>')

piano: chords
  .voice('parlor')
  .rhythm('x ~ ~ x ~ ~ x ~')
  .cutoff(sine.range(900, 3200).slow(4))
  .room(0.3).gain(-4)
  .color('#ff5a1f')
  .show('punchcard')

bass: chords.root(2)
  .voice('doublebass')
  .rhythm('x ~ ~ o ~ x ~ ~')
  .gain(-4)
  .color('#34d399')

mirror: note('<[G4 Bb4 D5 F5] [C4 E4 G4 A4] [F4 A4 C5 E5] [D4 G4 A4 C5]>')
  .voice('pluckbell')
  .split(rev)
  .room(0.4).gain(-6)
  .color('#00d4ff')

drums: stack(
  beat('realkick', 'x(3,8)').duck(['piano'], 0.38).gain(-3),
  beat('realsnare:2', '~ ~ x ~ ~ ~ x ~').gain(-6),
  beat('realhat', 'x*8').force(perlin.range(0.3, 0.65)).pan(0.25)
).color('#fbbf24')

all(p => p.swing(0.56, 16))
```

## Make it solemn or cinematic

Start with Vigil in `docs/LANGUAGE.mdx`. Choose `space('stage')` for 2.2 seconds of decay or hall for 2.8. Impulses are generated, not recordings of real rooms. Try `.pedal().roll(55)` on grand and `.legato(0.6).swell(0.4)` on cello. Build with `arc({ tension: [0.28, 0.68] })`, use `fade: 0.5` bars at section changes, then `master('film')`.

Run `foley takes vigil.js --count 4`. Check `seam` and `tail` at transitions and endings, `phase` and `narrow` for stereo, `flat` for dynamics and `air` for highs. Scores measure and do not judge taste. Offer the winning 24-bit WAV for listening. Studio live playback approximates the exported master.

## Video

1. `scan` the video. It lists moments with times, and says which moments to leave silent. Look at the pictures it returns before you choose sounds: what is on screen decides the sound.
2. Read `docs` once.
3. Put the video and a `sound.js` in one project folder. Write one sound for each chosen moment, plus music (`music()` or `jam()`) if it suits. Use `scene({ video: 'clip.mp4' })` and leave out the length, so the video's length is used.
4. `check`, then `render`, passing the video.
5. Read the report and the spectrogram. Fix every problem, and render again until there are none.
6. Hand over `sound-out/clip-sound.mp4`. The picture is copied untouched.

## HTML animation

1. `scan` the page (an .html file or a web address). Times are in seconds. If the message says Playwright is missing, run the install line it gives.
2. Read `docs` once.
3. Write `sound.js` with `scene({ length: <the page length from scan> }, [...])`, using the scan times. There is no video.
4. `render`. The output is a WAV that starts at the page's first frame. To put it in the page, use an audio element that starts on the first tap, because browsers block sound before a tap.

## Game

1. `scan` the game folder. It lists the moments that need sounds, such as jumps, landings and footsteps.
2. Read `docs game` for how sounds are wired into the game.
3. Write `sound.js` with `kit({ ... })`. Each sound gets `takes` (how many variations) and `make: seed => sound(...)`. Music (`music()` or `jam()`) goes in the same kit with `loop: true`.
4. `kit` writes a WAV for each take, a `sounds.json`, and scripts for Unity and Godot. Read each report.

## One short scene example

This is a complete `sound.js` for a video called `clip.mp4` in the same folder:

```js
import { sound, music, scene, library } from 'foley'

const bed = music({ bpm: 92 }, m => { m.chords('Am9 | Fmaj7'); m.drums({ kick: 'x...x...' }) })
const land = sound('card lands', s => { s.click(); s.ring('wood', { pitch: 0.8 }); s.noise(0.08).low(700).fade() })
const hit = library.impact()

export default scene({ video: 'clip.mp4' }, [
  [0, bed, { gain: -8 }],     // music under the whole clip
  [1.25, land],               // the card lands at 1.25 s
  [6.0, hit, { gain: -2 }],   // the hero moment
])
```

## Reading the report

- The summary gives the length, loudness (LUFS), the loudest peak (dBTP), effects per second, the longest silence, and the tone.
- The table gives, for each sound, when it is heard, how loud it is, `phone` (how much quieter it is on a phone, above 260 Hz), and its brightness.
- Under `problems to fix`, each item has a code, a time, what is wrong, and a `Fix:` line with the exact option to use. Fix all of them, then render again.
- Codes: `cut-off` (still sounding when the clip ends), `late` (first heard too long after its time), `clash` (a melody note against the chord), `double` (the same sound twice almost at once), `masked` (lost under the music), `busy` (too many effects per second), `dead` (too long a silence), `outside` (placed where it is never heard), `quiet` (the clip is too quiet), `phone` (nearly gone on a phone), `squashed` (the limiter is pushing the loudest hits down).
- "No problems found" means the checks passed. It never means the sound is good.
- `spectrogram.png` shows when each sound sits in time. Check that the marks sit where the picture moves, and that nothing is crowded or empty.

## Taste rules

1. Sound what the viewer already feels: landing, crossing the screen, being pressed, being finished.
2. Leave fades and slow movement silent.
3. One hero moment gets the biggest sound, with a little quiet before it.
4. Small things get small sounds. The same object keeps the same sound.
5. About one effect per second at most.
6. Layer three things for anything important: contact (the first instant), body (what rings or moves), room (the air around it).
7. Read the report, fix every note, then render again.
8. Tell the person that levels and timing were checked but nobody has listened yet.

## What to tell the person at the end

- The full path of the finished file (or the Studio URL for a live jam).
- One or two plain sentences on what went where, for example "a soft click when the card lands, a low bed under the whole clip, and a heavy hit on the logo" or "grand piano chords, upright bass, brushed drums and vibraphone in G dorian".
- That levels and timing were checked, but nobody has listened yet. Ask them to listen, and ask what feels off.
- Offer `studio` for live jams (where saved edits hot-reload on the next bar) or `review` for scenes (where they can tap and adjust cues, saved back into `sound.js`).
- Do not say the sound is good. Do not mention code unless they ask.
