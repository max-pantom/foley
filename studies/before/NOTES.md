# Baseline

Frozen engine in /tmp/foley-before, unchanged bench. **30/30 traits, 12 sounds complete.** These are measurements only. No missing feature blocked a scored trait. Several requested processes are approximations, as detailed below.

| Study | Passed measurements | Technique and limits |
| --- | --- | --- |
| supersaw | 13 fourth-harmonic peaks, side/mid +0.58 dB, centroid 1647 Hz | Two hard-panned seven-saw banks with different detunes. No stereo spread inside unison. High-passing cost some fundamental to raise brightness from 1340 Hz. |
| reese | Mid variation 4.04 dB, sub side/mid −181.45 dB, sub variation 0.44 dB | Separate sine and high-passed detuned saws. Beating alone gave 1.11 dB with drive, so a slow cutoff sweep supplies more motion. No blocker. |
| gated | Hold 3.70 dB below hit, then 133.53 dB drop | No gate on a reverb return. A short chorused noise envelope stands in for the room and cuts off independently of the snare. |
| shimmer | Late level −30.18 dB, octave ratio gain 83.59 dB | No pitch shift in reverb feedback. Two upper notes start with the pluck and decay slowly. Losing the fundamental inflates the ratio. |
| acid | Brightness range 7.58×, opening 6.97×, bass +1.08 dB | Separate force and glide patterns, stepped resonant cutoff. A smooth ramp reached only 2.61× range. No tied slide preserving the envelope across notes. |
| pump | Weakest duck 12.63 dB | Kick triggers duck directly on a sustained chord. No blocker or workaround. |
| dub | Six clear repeats, fifth/first brightness 0.49× | No filter in echo feedback. Nine separate chord events with geometric gain and cutoff decay simulate the taps. |
| converge | D/A energy fraction 0.00 to 0.99, growth 17.08 dB | Seven strands with independent vibrato and two-second glides. No continuous pitch curve on one voice. Each strand attacks again at 3 s. |
| wobble | 2.30 then 7.00 Hz | No rate automation on the cutoff LFO within a held note. Two parts restart F1 at the change. |
| tapestop | 440.19 then 250.49 Hz, stop −132.65 dB | No continuous playback-speed curve to zero. Four gliding reattacks and a fade approximate the slowdown. |
| sub808 | 43.95 then 65.19 Hz, third −10.57 dB, side/mid −181.63 dB | Driven sine with glide. No tied slide, so C2 retriggers the decay. |
| talk | Upper/lower band ratio −9.34 then +15.72 dB | No moving formant frequencies in synth. Crossfaded static vowels with a narrow boost on the second. |

## Missing features ranked by studies affected

Count one primary limitation per study where the direct technique was unavailable. Group related controls by what needs to change.

1. Processing a wet return or feedback path — 3 (gated, shimmer, dub).
2. Continuous pitch or playback-speed curves — 2 (converge, tapestop).
2. Tied slides without envelope retrigger — 2 (acid, sub808).
2. Automation of internal synth parameters during a note — 2 (wobble rate, talk formants).
5. Per-voice stereo spread within unison — 1 (supersaw).

## Documentation bug

LANGUAGE section 3 describes commas as stacking notes in one slot. Minimal repro is `lead: wave('saw', 'A4,C5 ~')`. The snapshot parser returns two parallel sequences, one holding A4 for the entire bar and one playing C5 for half a bar then resting. Use `'[A4,C5] ~'` for a half-bar chord. Bracketing the chord in dub took the measured repeat count from zero to six. No engine change made.

## Round two

Compiled and rendered three inputs per function with the frozen engine at 84, 123 and 157 BPM over two, three and four bars. Cases included a two-bar hold, rests and chords, subdivisions, varied drum rhythms, roots and note pairs. All produced finite peak readings. These are smoke tests, not trait scores.

| Sound | General behavior | Limit and missing control |
| --- | --- | --- |
| supersaw | Two detuned banks follow the phrase in stereo. | The fixed high-pass thins low notes. Individual unison voices lack pan. |
| reese | A centered sine follows the moving, detuned saw layer. | The crossover suits bass registers. No missing control for this technique. |
| gated | Each hit triggers a snare and a short chorused noise burst. | Burst duration follows slot length. No gate on the room return. |
| shimmer | Each pluck brings in two slow octave layers with long releases. | Short notes can end before the swell peaks. No pitch shifting in reverb feedback. |
| acid | Accents and slides follow a beat grid under a repeating four-bar filter opening. | Sparse notes can miss the slide slots. Glide retriggers the envelope without a tied slide. |
| pump | Gain drops every beat and recovers even on held chords. No kick is needed. | Recovery is linear in dB. No missing control for this periodic pump. |
| dub | Eight delayed copies follow the entire phrase at 3/16-bar intervals with progressively lower cutoff and level. | Each copy resynthesizes the notes. No filtered feedback for a continuing tail. |
| converge | Seven vibrating strands move toward octaves and fifths of the supplied root at bar 1. | They reattack and glide for 1.5 seconds. A continuous bar-timed pitch control is missing. |
| wobble | Two parallel filters alternate by gain every bar, including during holds. | Switching can click and leaves the other layer at −60 dB. No direct rate automation. |
| tapestop | Bar 1 samples active notes on an eighth-note grid, glides downward and fades by mid-bar. | Off-grid events can disappear and chords can glide between voices. No continuous playback-speed control. |
| sub808 | A driven sine slides between half-bar notes with a quieter second attack. | The second envelope still restarts. No tied slide. |
| talk | A repeating two-bar crossfade moves from ah to ee across note changes and holds. | Static vowels overlap and reset abruptly. No moving formant frequencies. |

## Round three

| Treatment | What works | What is missing |
| --- | --- | --- |
| shimmer | Three delayed octave layers feed progressively longer cathedral tails. | The engine transposes fresh attacks instead of shifting the ringing return. Some drums ignore pitch and high notes can exceed a recording's range. |
| gated | Four staggered short plates keep reflections coming for roughly a third of a second, independent of tempo. | The last reflections decay naturally. There is no hard cutoff or separate wet output, so faint direct taps accompany the room. |
| dub | Six copies arrive 3/16 bar apart with falling level and cutoff. | Copies replay events, so takes and timing can vary. A source with little treble may change colour only on later taps. |
| tapestop | Eight increasingly spaced attacks descend two octaves, darken and fade by mid-bar. Later bars have no new attacks. | This retriggers active slots and can skip short events. There is no audio speed ramp. Pitch-insensitive drums rely on filtering and timing. Gain bottoms out at −60 dB. |
| talk | Three moving bandpasses sweep from ah to ee every two bars, including across holds. | The filters need energy near the formants. Sparse harmonics weaken the vowels and the sweep resets abruptly. |
| pump | Gain drops 15 dB on each quarter note and recovers continuously without a trigger track. | Assumes four beats per bar. The room send is disabled to keep tails from filling the dips. |
| ruin | A crossfade through clean, driven and saturated copies keeps changing during held notes. Full drive continues after bar 1. | The blend updates 128 times per bar. Drive itself is fixed per copy and the perceived level depends on the input. |
| freeze | Two overlapping loops repeat short attack fragments of the voices active at bar 1. Normal playing resumes at bar 2. | This retriggers written slots. It misses ringing tails in rests and cannot capture the actual mix. Loop edges can pulse and the second layer trails by 18 ms. |
