# Sound design studies

## Reproductions and limitations

- Name resolution in jam.js hides patches. Compile `x: note('D2').voice('acid').set('open', 1)`. The error says “acid” is not a patch although PATCHES contains it. Likewise reese with lfo.slow.rate and supersaw with osc.0.detune. playerOf prefers existing players. Declaring `patch('studyacid', { from: 'acid' })` and playing studyacid works. An explicit patch selector would avoid song-wide aliases. No independent patch.js defect isolated.
- In fx.js try `gated({hold:0.3, release:0.02, mix:1})` on a one-second sustained saw. Every sample above 0.005 resets the countdown. The room stays open past 0.32 s. With a partial mix the dry sound also bypasses the gate. This behaves like a threshold gate, despite the “Triggered room” description. Both studies add an onset envelope.
- Try `x: beat('snare','x').fx(freeze({at:1}))` at 120 BPM for two bars. The loop takes the preceding 100 ms, missing the hit at the boundary. This matches FX metadata but makes a boundary capture difficult. There is no release bar or splice fade. The study supplies its own processor.
- At 80 BPM `stop({at:1, over:0.5})` lasts half a second, while half a bar lasts 1.5 s. Units are documented in FX. signal only receives the bar, so both stop designs use process and ctx.timeOf.
- A stack maps effects onto each member. Nonlinear processing and onset detection therefore act independently. A group effect without a named bus would help.

## Render checks

Imported src/samples-node.js and compileSong from src/index.js in Node. Read clip.L for two bars at 120, 156 and 98 BPM respectively. Treatments used grand playing C4 E4, snare playing x ~ x ~ and a stacked D3 supersaw plus kick. Reusable inputs were D2, A2_ C3^ ~ E2 and G3 F3, with three rhythms, roots or note pairs where appropriate. Also rendered [G3,B3,D4] through reusable dub, pump, shimmer and supersaw. All 60 main renders had finite, nonzero left-channel RMS. Measurements below are left RMS in dBFS at 48 kHz. These are smoke checks, without listening or independent scoring of every trait.

## Treatments

| File | Result and caveat |
| --- | --- |
| shimmer.js | Nine-second room with octave feedback rendered on all sources. Fixed shift lag limits control of the climb. Tonal input makes octave tracking easier than noise. |
| gated.js | A 5 ms peak follower closes the mixed room over the last 20 ms of 335 ms. Hits within 85 ms or weak hits over loud tails can merge. |
| dub.js | Bar delay and 0.72 feedback give four returns before feedback alone loses 9 dB relative to the first. Fixed 2.4 kHz filtering can bury bright hits sooner. |
| tapestop.js | Clock conversion worked at all three tempos. Bars 1.65–1.95 measured below −300 dBFS in all three. Requires the processor wrapper above. |
| talk.js | A modulo signal sweeps the three formants and resets every two bars. Sparse sources lack energy at some resonances. |
| pump.js | Depth 0.98 gives about 34 dB instantaneous attenuation without a key track. Recovery is fixed in seconds so its beat fraction varies. |
| ruin.js | Separate wet and drive ramps preserve the dry start. Stack members saturate separately and the effect depends on input level. |
| freeze.js | Forward 75 ms loop with 12 ms fades. Snare RMS over bars 1.65–1.95 rose from −53 with an 85 ms preceding slice to −17. Transient loops can pulse. Silence at capture stays silent. |

## Reusable sounds

| File | Result and caveat |
| --- | --- |
| supersaw.js | Seven-way unison with 21 cents detune and an octave layer supports chords. The oscillator path depends on preset ordering. |
| reese.js | Opposed detuning and a direct sine keep the bottom centered. The 0.65 Hz sweep barely develops on short notes. |
| acid.js | The open macro rises 3.8 octaves over four bars. Use ^ for accent and _ for slide. Unmarked phrases remain unmarked. Two-bar checks cover only the first half of the sweep. |
| wobble.js | Synced rate switches between 4 and 12 turns per bar via a nested LFO path. Assumes four beats per bar. |
| gated.js | Snare rhythm feeds the same onset gate. A single hit left the late second bar below −490 dBFS. Rapid flams share a room. |
| shimmer.js | Recorded clean guitar and octave room work with chord text. Long fixed effect padding costs render time. |
| dub.js | Short pluck leaves space for filtered returns. Long input notes can still overlap echoes. |
| tapestop.js | Sustained saw slowed and late RMS fell below −350 dBFS. Same seconds conversion as the treatment. |
| sub808.js | The underscore ties two equal steps through the patch glide. Needs octave-qualified names and glide time is fixed in seconds. |
| talk.js | Rich saw input supplies harmonics for the vowel sweep. No automatic level compensation across registers. |
| pump.js | Beat ducking works without another track. Fixed release has less recovery time at fast tempos. |
| converge.js | Six slow voices use independent pitch curves ending at roots and fifths. Late RMS was −16, −18 and −17. Each layer pays for full unison and the preset high-pass thins low roots. |
