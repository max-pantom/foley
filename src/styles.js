function entry(id, name, about, bpm, defaultBpm, swing, swingOn, keys, progressions, instruments, groove, tips, example = null) {
  const { kick, snare, hat, bass, comp } = groove;
  const hits = (group, index, pattern, chain) => instruments[group]?.[index] && pattern
    ? `  j.play('${instruments[group][index]}', '${pattern}')${chain};`
    : null;
  const starter = [
    "import { jam, perlin } from 'foley';",
    '',
    'export default jam({',
    `  name: '${name}', bpm: ${defaultBpm}, key: '${keys[0]}',`,
    `  swing: ${swing}, swingOn: ${swingOn}, bars: 4, level: -19,`,
    '}, (j) => {',
    `  const chords = '${progressions[0]}';`,
    `  j.play('${instruments.keys[0]}', chords).hits('${comp}').gain(-5).room(0.24);`,
    hits('bass', 0, bass, '.octave(2).gain(-6).length(0.75)'),
    hits('drums', 0, kick, '.gain(-4)'),
    hits('drums', 1, snare, '.gain(-6).pan(-0.15)'),
    hits('drums', 2, hat, '.force(perlin.range(0.35, 0.7)).pan(0.24)'),
    hits('lead', 0, groove.lead, '.gain(-9).pan(0.2).room(0.35)'),
    '});',
  ].filter((line) => line !== null).join('\n');
  return Object.freeze({
    id, name, about, bpm: Object.freeze(bpm), defaultBpm, swing, swingOn,
    keys: Object.freeze(keys), progressions: Object.freeze(progressions),
    instruments: Object.freeze(Object.fromEntries(Object.entries(instruments).map(([role, names]) => [role, Object.freeze(names)]))),
    groove: Object.freeze(groove), tips: Object.freeze(tips), example, starter,
  });
}

export const STYLES = Object.freeze({
  jazz: entry('jazz', 'Late-Night Jazz', 'Walking bass and brushed time support syncopated extended chords. Leave full bars for the melody to answer itself.',
    [90, 150], 114, 0.62, 8, ['C major', 'D dorian', 'F major', 'G minor'],
    ['<Dm9 G13 Cmaj9 Am9>', '<ii9 V13 Imaj9 vi9>'],
    { keys: ['grand', 'tinepiano'], bass: ['doublebass'], drums: ['brushstir', 'brushhit', 'realride'], lead: ['vibraphone', 'tenorsax'] },
    { kick: 'o', snare: '~ o ~ x', hat: 'x ~ x x x ~ x x', bass: '<[2 4 6 8] [5 7 9 7] [1 3 5 7] [6 8 10 7]>', comp: 'x ~ ~ x ~ ~ x ~' },
    ['Keep thirds and sevenths close as the roots move.', 'Walk in quarters and save approach notes for beat four.', 'Put the ride to one side and keep the bass centered.'], 'examples/jam-jazz.js'),
  lofi: entry('lofi', 'Dusty Lo-Fi', 'Swung drums and soft upright chords make a small, close pocket. A low layer of crackle connects the gaps.',
    [70, 90], 81, 0.59, 16, ['Bb major', 'A minor', 'Eb major'],
    ['<Bbmaj9 Gm9 Cm9 F13>', '<Imaj9 vi9 ii9 V13>'],
    { keys: ['parlor', 'felt'], bass: ['ebass'], drums: ['realkick', 'realsnare', 'realhat', 'crackle'], pad: ['tapechoir'] },
    { kick: 'x ~ ~ x ~ ~ o ~', snare: '~ ~ x ~ ~ g x ~', hat: 'x*8', bass: '<1 6 2 5>', comp: 'x ~ ~ x ~ ~ x ~' },
    ['Drift the piano cutoff slowly with perlin.', 'Play the snare pickup quieter than the backbeat.', 'Run crackle beneath the quietest chord.'], 'examples/jam-lofi.js'),
  amapiano: entry('amapiano', 'After-Hours Amapiano', 'A swung shaker glides over clipped chords and a syncopated pitched log bass. Hand drums answer the bass in its gaps.',
    [108, 116], 112, 0.58, 16, ['F dorian', 'G minor', 'D dorian'],
    ['<Fm9 Fm9 Bb13 Ebmaj9>', '<i9 IV13 bVIImaj9 i9>'],
    { keys: ['fmpiano'], bass: ['logbass'], drums: ['realkick', 'rimclick', 'realshaker', 'bobobo'], pad: ['warmpad'] },
    { kick: 'x ~ ~ ~ x ~ ~ x', snare: '~ ~ x ~ ~ ~ x ~', hat: 'x*16', bass: '<[~ 1 ~ 5 ~ 1 8 ~] [~ 1 ~ ~ 5 ~ 1 ~] [~ 4 ~ 8 ~ 4 11 ~] [~ 7 ~ 4 ~ 7 9 ~]>', comp: '~ ~ x ~ ~ x ~ ~' },
    ['Shorten the log bass so its pitch and attack read clearly.', 'Accent a few shaker strokes across the swung sixteenths.', 'Introduce the log bass after the keys have set the pulse.'], 'examples/jam-amapiano.js'),
  afrobeats: entry('afrobeats', 'Interlocking Afrobeats', 'Syncopated guitar and mallets fit between staggered percussion patterns. A short bass answer makes space for the kick.',
    [96, 116], 107, 0.54, 16, ['A minor', 'D dorian', 'C major'],
    ['<Am9 Fmaj9 Cmaj9 G6>', '<i9 bVImaj9 bIIImaj9 bVII6>'],
    { keys: ['cleanguitar', 'fmpiano'], bass: ['subbass'], drums: ['realkick', 'rimclick', 'realshaker', 'realconga', 'slitdrum'], lead: ['marimba'] },
    { kick: 'x ~ ~ ~ ~ x ~ ~', snare: '~ ~ ~ x ~ ~ x ~', hat: 'x(11,16,1)', bass: '<1 6 3 7>', comp: 'x ~ x ~ ~ x ~ x', lead: '<[~ 5 ~ 3] [~ 8 ~ 6] [~ 7 ~ 5] [~ 4 ~ 2]>' },
    ['Offset the conga pattern against the shaker.', 'Give guitar and mallets separate stereo positions.', 'Alternate busy answers with bars that leave the percussion exposed.'], 'examples/jam-afro.js'),
  house: entry('house', 'Tine-Key House', 'Quarter-note kick anchors bright offbeat keys and hats. A cutoff sweep opens into the full bass groove.',
    [118, 128], 124, 0.53, 16, ['D minor', 'F major', 'A minor'],
    ['<Dm9 Bbmaj9 Fmaj9 C6>', '<i9 bVImaj9 bIIImaj9 bVII6>'],
    { keys: ['tinepiano'], bass: ['fmbass'], drums: ['punchKick', 'punchClap', 'punchHatOpen', 'punchHat'], pad: ['supersaw'] },
    { kick: 'x*4', snare: '~ x ~ x', hat: '~ x ~ x ~ x ~ x', bass: '<[~ 1 ~ 5] [~ 6 ~ 3] [~ 3 ~ 7] [~ 7 ~ 4]>', comp: '~ x ~ ~ x ~ ~ x' },
    ['Duck keys and bass from the kick.', 'Open the cutoff across four bars before adding the full bass part.', 'Shorten offbeat hats where claps need space.'], 'examples/jam-house.js'),
  techno: entry('techno', 'Acid Techno', 'A repeating bass cell changes character under a resonant filter. Percussion rotations and short breaks give the loop its form.',
    [126, 140], 132, 0.54, 16, ['E minor', 'F minor', 'D dorian'],
    ['<Em9 Em9 Gmaj9 Em9>', '<i9 i9 bIIImaj9 i9>'],
    { keys: ['darkpad'], bass: ['acid'], drums: ['boomKick', 'boomSnare', 'boomHat', 'riser'], lead: ['monolead'] },
    { kick: 'x*4', snare: 'x(2,8,2)', hat: 'x(9,16,1)', bass: '1 ~ 1 8 ~ 5 ~ 2 1 ~ 7 ~ 5 8 ~ ~', comp: 'x ~ ~ ~' },
    ['Sweep cutoff across several bars and set resonance by ear.', 'Keep the kick steady while the upper rhythm rotates.', 'Use a short riser leading into a stripped-down bar.'], 'examples/jam-acid.js'),
  dnb: entry('dnb', 'Rolling Drum and Bass', 'Fast displaced kicks push a firm backbeat over a half-time bass phrase. A short stab leaves the drum transients room.',
    [160, 180], 172, 0.51, 16, ['G minor', 'D minor', 'F dorian'],
    ['<Gm9 Ebmaj9 Bbmaj9 F6>', '<i9 bVImaj9 bIIImaj9 bVII6>'],
    { keys: ['fmpiano'], bass: ['subbass'], drums: ['punchKick', 'realsnare', 'realhat'], pad: ['darkpad'] },
    { kick: '<[x ~ ~ ~ ~ x ~ ~] [x ~ ~ x ~ ~ ~ o]>', snare: '~ ~ x ~ ~ ~ x ~', hat: 'x(11,16,1)', bass: '<[1 ~ ~ 5] [6 ~ ~ 3] [3 ~ ~ 7] [7 ~ ~ 4]>', comp: 'x ~ ~ ~ ~ ~ x ~' },
    ['Use ghost hits to lead into the backbeat.', 'Keep the sine-heavy sub centered and duck it from the kick.', 'Drop the upper percussion for one bar before the drums return.']),
  dub: entry('dub', 'Spacious Dub', 'Short offbeat chords frame a sustained melodic bass. Rim hits answer through spaced echoes.',
    [65, 90], 76, 0.55, 8, ['C minor', 'G minor', 'D dorian'],
    ['<Cm9 Cm9 Fm9 Gm9>', '<i9 i9 iv9 v9>'],
    { keys: ['chamberorgan', 'cleanguitar'], bass: ['ebass'], drums: ['realkick', 'rimclick', 'pedalhat'], lead: ['flute'] },
    { kick: '~ ~ x ~', snare: '~ ~ x ~', hat: 'x o x o x o x o', bass: '<[1 - ~ 5] [1 ~ 3 5] [4 - ~ 1] [5 ~ 7 2]>', comp: '~ x ~ x ~ x ~ x' },
    ['Keep the offbeat chords clipped.', 'Send selected rim hits to a dotted-eighth echo.', 'Pull the bass out for a bar before bringing the full mix back.']),
  ambient: entry('ambient', 'Slow-Drift Ambient', 'Sustained chords move under a few high, slow plucks. Gradual filter motion gives the layers depth.',
    [45, 75], 58, 0.5, 8, ['E major', 'A major', 'D dorian'],
    ['<Emaj9 Amaj9 C#m9 Bsus4>', '<Imaj9 IVmaj9 vi9 Vsus4>'],
    { keys: ['warmpad'], bass: ['cello'], drums: ['brushstir'], lead: ['harp'], pad: ['shimmerpad'] },
    { kick: null, snare: null, hat: null, bass: '<1 4 6 5>', comp: 'x', lead: '<[~ 5 ~ ~] [~ 6 ~ 8] [~ ~ 3 ~] [9 ~ ~ ~]>' },
    ['Use slow attacks to soften chord boundaries.', 'Hold shared tones through changes with close voicings.', 'High-pass the reverb-heavy plucks to clear space for the cello.']),
  cinematic: entry('cinematic', 'Orchestral Cinematic', 'Harp and low strings establish a quiet pulse. A wider register and trumpet answer mark the lift.',
    [68, 96], 82, 0.5, 8, ['D minor', 'D major', 'E minor'],
    ['<Dm9 Bbmaj9 Fmaj9 A7sus4>', '<i9 bVImaj9 bIIImaj9 Vsus4>'],
    { keys: ['grand'], bass: ['cello'], drums: ['impact'], lead: ['harp', 'trumpet'], pad: ['stringsection', 'shimmerpad'] },
    { kick: '<x ~ ~ ~>', snare: null, hat: null, bass: '<1 6 3 5>', comp: 'x ~ ~ x ~ ~ x ~', lead: '<[~ 3 5 8] [6 ~ 3 ~] [~ 5 7 9] [2 ~ 5 ~]>' },
    ['Let a slow cutoff sweep bring the strings forward.', 'Reserve the impact for the first downbeat of the lift.', 'Move the melody up a register while cello roots stay low.'], 'examples/jam-cinematic.js'),
});

export function style(name) {
  const id = String(name).trim().toLowerCase();
  if (Object.hasOwn(STYLES, id)) return STYLES[id];
  throw new Error(`Unknown style "${name}". Available styles: ${Object.keys(STYLES).join(', ')}`);
}

export function styleList() {
  return Object.values(STYLES).map(({ id, name, about, bpm, defaultBpm, keys, example }) => ({ id, name, about, bpm, defaultBpm, keys, example }));
}
