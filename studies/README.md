# Studies: can the language make the sounds people know?

Twelve well-known sounds, each written as one short song file. They copy a *technique*, never a melody or a recording. `bench/studies.mjs` measures
the traits that make each sound what it is. `before/` holds the best attempt in the language as it was; this folder holds the attempt after it grew.

| file | sound | what the file must play |
| --- | --- | --- |
| `supersaw.js` | trance lead | `tempo(138)`. A4 alone, held for bar 0, then an A minor chord held for bars 1 to 2 |
| `reese.js` | drum and bass "Reese" bass | `tempo(174)`. F1 held for bars 0 to 1 |
| `gated.js` | 1980s gated snare | `tempo(100)`. One snare on beat 2 of bar 0 (0.6 s), nothing else, 1 bar |
| `shimmer.js` | shimmer reverb, ambient guitar | `tempo(60)`. A3 for one beat at 0 s, then only its tail, 3 bars |
| `acid.js` | acid bass line | `tempo(130)`. 16th-note line with accents and slides, filter opening over 4 bars |
| `pump.js` | French house pump | `tempo(125)`. Held chord ducked by a kick on every beat, 2 bars |
| `dub.js` | dub chord delay | `tempo(75)`. One chord stab at 0 s, repeats every 0.6 s, each darker, 3 bars |
| `converge.js` | cinema logo swell | `tempo(60)`. A wandering cluster for 0 to 3 s that glides into a huge open D chord from 5 s, 2 bars |
| `wobble.js` | dubstep wobble | `tempo(140)`. F1 held; filter turns once a beat in bar 0, three times a beat in bar 1 |
| `tapestop.js` | tape stop | `tempo(120)`. A4 held from 0 s; from 1 s the tape slows down and stops by 2.1 s, 2 bars |
| `sub808.js` | distorted 808 with a glide | `tempo(140)`. F1 for beats 1 to 2, sliding to C2 for beats 3 to 4, 1 bar |
| `talk.js` | talk box, vowel morph | `tempo(60)`. A2 held for 4 s, the vowel going from "ah" to "ee" |

## Round two: the sound must be reusable

Round one turned out too easy. The old language passed all 30 traits, because a fixed phrase can be faked: nine chords scheduled by hand are not a delay.
In round two every file in `reusable/` (new language) and `before/reusable/` (old language) holds only one function, and an unseen test plays unseen notes, tempos and lengths through it.
The function must not assume which notes, how many, or when. The file sets no tempo, bars or key.

| file | must define |
| --- | --- |
| `supersaw.js` `reese.js` `acid.js` `wobble.js` | `const sound = (phrase) => ...` for note text of any length. The wobble turns once a beat in even bars, three times a beat in odd bars, also inside one held note |
| `gated.js` | `const sound = (rhythm) => ...` a snare whose room is gated on every hit |
| `shimmer.js` `dub.js` | `const sound = (phrase) => ...` any notes or chords in, the effect answers them. Dub repeats every 3/16 bar, each darker |
| `tapestop.js` | `const sound = (phrase) => ...` whatever is playing slows to a stop during bar 1 (from its start to its middle) |
| `sub808.js` | `const sound = (first, second) => ...` two note names, half a bar each, sliding without a new attack |
| `talk.js` | `const sound = (phrase) => ...` the vowel goes from "ah" to "ee" over every two bars, whatever the notes do |
| `pump.js` | `const sound = (phrase) => ...` ducks on every beat with no audible kick |
| `converge.js` | `const sound = (root) => ...` wanders for a bar, glides to root and fifth over the next half bar, one unbroken sound |

## Round three: the effect must work on anything

Round two still let a fixed synth stand in for an effect: the old language passed 31 of 33. Real sound design is treating what is already there.
Each file in `treatments/` (new language) and `before/treatments/` (old language) defines only `const treat = (part) => ...`. The unseen test hands it recordings, drums, synths and whole
stacks, playing unknown phrases at unknown tempos. The function may not assume the instrument, and may not replace it with another one: the source must be what is heard being treated.

| file | the treatment |
| --- | --- |
| `shimmer.js` | a reverb whose tail climbs in octaves, long after the source stops |
| `gated.js` | the source's own room, held loud, then cut dead about a third of a second after each hit |
| `dub.js` | repeats of the source every 3/16 bar, each darker than the last, at least four audible |
| `tapestop.js` | everything slows to a stop from the start of bar 1 to its middle, then silence |
| `talk.js` | the source speaks: "ah" at the start of every two bars, "ee" at their end |
| `pump.js` | ducks at least 8 dB on every beat, with no audible kick |
| `ruin.js` | clean at the start of bar 0, heavily distorted by the end of bar 1, rising smoothly |
| `freeze.js` | at the start of bar 1 the sound of that moment is held, steady, to the end of bar 1 |
