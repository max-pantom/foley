// Tests for the ready-made sound library (src/library.js). Each sound gets its own group of checks.
// Renders are not cached across checks (they are big), so each check renders what it needs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { library, libraryInfo } from '../src/index.js';
import { brightness, loudest, truePeak } from '../src/measure.js';

const NAMES = Object.keys(library);
const GROUPS = ['contact', 'movement', 'interface', 'nature', 'game', 'breaking', 'machine'];
const SURFACES = ['wood', 'stone', 'gravel', 'grass', 'snow', 'metal'];
const SEEDS = [1, 2, 3, 4, 5];

// Thresholds. A setting must move brightness by at least 1 % or length by at least 3 %, so that a change
// too small to hear is not counted as a change.
const BRIGHT_STEP = 1.01, LENGTH_STEP = 1.03;

const finite = (y) => { for (let i = 0; i < y.length; i++) if (!Number.isFinite(y[i])) return false; return true; };
const sameSamples = (a, b) => a.L.length === b.L.length && a.R.length === b.R.length && a.L.every((x, i) => x === b.L[i]) && a.R.every((x, i) => x === b.R[i]);
// How far apart two takes are, as a share of the first one's level: 0 is identical, about 1.4 is unrelated noise.
const apart = (a, b) => {
  if (a.L.length !== b.L.length || a.R.length !== b.R.length) return Infinity;
  let d = 0, e = 0;
  for (const [x, y] of [[a.L, b.L], [a.R, b.R]]) for (let i = 0; i < x.length; i++) { d += (x[i] - y[i]) ** 2; e += x[i] ** 2; }
  return Math.sqrt(d / (e || 1e-12));
};
const listed = (message, words) => { for (const w of words) assert.ok(message.includes(w), `the error should list "${w}": ${message}`); };

// ---------- the list itself ----------

test('the library has at least 40 sounds', () => {
  assert.ok(NAMES.length >= 40, `only ${NAMES.length} sounds`);
});

test('every group asked for in BUILD.md phase 3 is present', () => {
  const asked = {
    contact: ['impact', 'tap', 'click', 'doorOpen', 'doorClose', 'footstep', 'footsteps'],
    movement: ['whoosh', 'swish', 'riser'],
    interface: ['toggle', 'success', 'error', 'typing'],
    nature: ['rain', 'wind', 'fire', 'waterDrop', 'stream', 'splash', 'thunder'],
    game: ['jump', 'pickup', 'hit', 'explosion', 'laser', 'powerUp'],
    breaking: ['glassBreak', 'woodSnap', 'crumble', 'iceCrack', 'rip'],
  };
  for (const [group, names] of Object.entries(asked)) for (const name of names) assert.equal(typeof library[name], 'function', `${group}: library.${name} is missing`);
  for (const group of Object.keys(asked)) assert.ok(Object.values(libraryInfo).some((i) => i.group === group), `no sound in group "${group}"`);
});

test('footsteps are there on six surfaces, and each surface sounds different', () => {
  for (const make of [library.footstep, library.footsteps]) {
    const takes = SURFACES.map((surface) => make({ surface }));
    for (const c of takes) { assert.equal(c.kind, 'sound'); assert.ok(finite(c.L) && finite(c.R)); assert.ok(truePeak(c) <= -1); assert.ok(loudest(c) > -60, `${c.name} is silent`); }
    for (let i = 0; i < takes.length; i++) for (let j = i + 1; j < takes.length; j++) assert.ok(apart(takes[i], takes[j]) > 0.1, `${make.name} on ${SURFACES[i]} and ${SURFACES[j]} sound the same`);
  }
});

test('libraryInfo has a group and an about for exactly the sounds in library', () => {
  assert.deepEqual(Object.keys(libraryInfo).sort(), [...NAMES].sort());
  for (const [name, info] of Object.entries(libraryInfo)) {
    assert.ok(GROUPS.includes(info.group), `${name} has group "${info.group}". Use: ${GROUPS.join(', ')}`);
    assert.equal(typeof info.about, 'string', `${name} has no about`);
    assert.ok(info.about.trim().length > 10, `${name} about is too short`);
  }
});

// ---------- wrong names and options ----------

test('a wrong option or name gives an error that lists the valid ones', () => {
  const surfaces = [...SURFACES, 'water'];
  const cases = [
    [() => library.footstep({ surface: 'mud' }), /No surface "mud"/, surfaces],
    [() => library.footsteps({ surface: 'mud' }), /No surface "mud"/, surfaces],
    [() => library.drop({ of: 'paper' }), /No drop material "paper"/, ['wood', 'metal', 'plastic', 'stone', 'glass']],
    [() => library.rain({ on: 'sand' }), /No rain surface "sand"/, ['ground', 'leaves', 'roof']],
    [() => library.whoosh({ to: 'up' }), /No whoosh direction "up"/, ['left', 'right', 'middle']],
    [() => library.passby({ to: 'up' }), /No passby direction "up"/, ['left', 'right']],
    [() => library.thunder({ distance: 'miles' }), /No thunder distance "miles"/, ['near', 'far']],
    [() => library.tap({ volume: 1 }), /sound "tap" has no option "volume"/, ['heavy', 'bright', 'soft', 'long', 'size', 'seed', 'room', 'level']],
    [() => library.footstep({ volume: 1 }), /footstep has no option "volume"/, ['surface', 'heavy', 'bright', 'soft', 'long', 'size']],
    [() => library.knock({ times: 0 }), /knock times goes from 1 to 12/, []],
    [() => library.toggle({ on: 'yes' }), /toggle on is true or false/, []],
    [() => library.tap({ heavy: 2 }), /heavy goes from -1 to 1/, []],
  ];
  for (const [call, message, words] of cases) {
    assert.throws(call, (err) => { assert.ok(err instanceof Error); assert.match(err.message, message); listed(err.message, words); return true; });
  }
});

// ---------- the sounds themselves ----------

// Every sound is one test with its checks inside. A failure names the sound and the check.
for (const name of NAMES) {
  test(name, async (t) => {
    await t.test('renders finite, audible audio with true peak at or under -1 dBTP', () => {
      const c = library[name]();
      assert.equal(c.kind, 'sound');
      assert.equal(c.name, name);
      assert.ok(c.L.length > 0 && c.L.length === c.R.length, 'left and right lengths differ');
      assert.ok(finite(c.L) && finite(c.R), 'a sample is NaN or infinite');
      assert.ok(loudest(c) > -60, `too quiet: ${loudest(c).toFixed(1)} LUFS in its loudest 100 ms`);
      assert.ok(truePeak(c) <= -1, `true peak is ${truePeak(c).toFixed(2)} dBTP`);
    });

    await t.test('the same seed gives identical samples, and five seeds give five different takes', () => {
      const a = library[name]({ seed: SEEDS[0] }), b = library[name]({ seed: SEEDS[0] });
      assert.ok(sameSamples(a, b), 'seed 1 gave two different renders');
      const takes = [a, ...SEEDS.slice(1).map((seed) => library[name]({ seed }))];
      for (let i = 0; i < takes.length; i++) for (let j = i + 1; j < takes.length; j++) {
        assert.ok(apart(takes[i], takes[j]) > 0.1, `seeds ${SEEDS[i]} and ${SEEDS[j]} give the same take`);
      }
    });

    // heavy: lower, longer and darker. The brightness (spectral centroid) must fall.
    await t.test('heavy 1 is darker than heavy -1, and not the same samples', () => {
      const up = library[name]({ heavy: 1 }), down = library[name]({ heavy: -1 });
      assert.ok(!sameSamples(up, down), 'heavy 1 and heavy -1 are the same samples');
      const bUp = brightness(up), bDown = brightness(down);
      assert.ok(bUp * BRIGHT_STEP < bDown, `heavy 1 is ${bUp.toFixed(0)} Hz, heavy -1 is ${bDown.toFixed(0)} Hz: heavy should be darker`);
    });

    // bright: the top end opens up, so the brightness must rise.
    await t.test('bright 1 is brighter than bright -1, and not the same samples', () => {
      const up = library[name]({ bright: 1 }), down = library[name]({ bright: -1 });
      assert.ok(!sameSamples(up, down), 'bright 1 and bright -1 are the same samples');
      const bUp = brightness(up), bDown = brightness(down);
      assert.ok(bUp > bDown * BRIGHT_STEP, `bright 1 is ${bUp.toFixed(0)} Hz, bright -1 is ${bDown.toFixed(0)} Hz: bright should be brighter`);
    });

    // soft: a gentler onset and less top end, so the brightness must fall.
    await t.test('soft 1 is darker than soft -1, and not the same samples', () => {
      const up = library[name]({ soft: 1 }), down = library[name]({ soft: -1 });
      assert.ok(!sameSamples(up, down), 'soft 1 and soft -1 are the same samples');
      const bUp = brightness(up), bDown = brightness(down);
      assert.ok(bUp * BRIGHT_STEP < bDown, `soft 1 is ${bUp.toFixed(0)} Hz, soft -1 is ${bDown.toFixed(0)} Hz: soft should be darker`);
    });

    // long: a multiplier on how long everything rings, so the clip gets longer.
    await t.test('long 2 lasts longer than long 0.5, and not the same samples', () => {
      const up = library[name]({ long: 2 }), down = library[name]({ long: 0.5 });
      assert.ok(!sameSamples(up, down), 'long 2 and long 0.5 are the same samples');
      assert.ok(up.seconds >= down.seconds * LENGTH_STEP, `long 2 is ${up.seconds} s, long 0.5 is ${down.seconds} s: long should be longer`);
    });

    // size: a bigger object rings lower and longer, so the clip gets longer and darker.
    await t.test('size 2 is longer and darker than size 0.5, and not the same samples', () => {
      const big = library[name]({ size: 2 }), small = library[name]({ size: 0.5 });
      assert.ok(!sameSamples(big, small), 'size 2 and size 0.5 are the same samples');
      assert.ok(big.seconds > small.seconds, `size 2 is ${big.seconds} s, size 0.5 is ${small.seconds} s: bigger should be longer`);
      const bBig = brightness(big), bSmall = brightness(small);
      assert.ok(bBig * BRIGHT_STEP < bSmall, `size 2 is ${bBig.toFixed(0)} Hz, size 0.5 is ${bSmall.toFixed(0)} Hz: bigger should be darker`);
    });
  });
}

// ---------- the code is a fair example: it makes sound only through the public API ----------

test('library.js makes sound only through sound() and the s.* methods', () => {
  const src = readFileSync(fileURLToPath(new URL('../src/library.js', import.meta.url)), 'utf8');
  const code = src.replace(/\/\/.*$/gm, ''); // comments may say anything, so they do not count
  // only two import lines: sound() from core.js, and FEEL and pick from dsp.js (a list of option names and a lookup helper)
  const imports = [...code.matchAll(/^import\s+\{([^}]*)\}\s+from\s+'([^']+)';/gm)].map(([, names, from]) => `${from}: ${names.split(',').map((x) => x.trim()).filter(Boolean).sort().join(', ')}`);
  assert.deepEqual(imports, ['./core.js: sound', './dsp.js: FEEL, pick']);
  assert.equal([...code.matchAll(/^import\b/gm)].length, 2, 'library.js has an import that is not one of the two above');
  // the methods called on the sound (s) and on a grain (g) are the public ones
  const SOUND_METHODS = ['noise', 'tone', 'ring', 'pluck', 'click', 'grains'];
  const LAYER_METHODS = ['each', 'fade', 'shape', 'low', 'high', 'band', 'drive', 'gain', 'at', 'pan'];
  const called = [...code.matchAll(/(?<![\w.])(?:s|g)\.(\w+)\(/g)].map((m) => m[1]);
  assert.ok(called.length > 100, 'expected to find many s.* calls');
  for (const m of new Set(called)) assert.ok(SOUND_METHODS.includes(m), `s.${m}() is not a public method. Use: ${SOUND_METHODS.join(', ')}`);
  // after a call, .name() is either a layer method or a plain JavaScript array method such as .join()
  const JS_LIST = ['join', 'includes', 'keys', 'from'];
  const chained = [...code.matchAll(/\)\.(\w+)\(/g)].map((m) => m[1]);
  for (const m of new Set(chained)) assert.ok([...LAYER_METHODS, ...JS_LIST].includes(m), `.${m}() after a call is not a public sound method`);
  // no insides of the engine, no raw buffers, no randomness and no clock
  for (const bad of [/\.layers\b/, /\.k\./, /\bnew (Layer|Sound)\b/, /\b(bounce|reverb|tilt|finish|limit|svf)\(/, /\bFloat32Array\b/, /\bMath\.random\b/, /\bDate\b/, /\bnode:/]) {
    assert.doesNotMatch(code, bad, `library.js uses something outside the public API: ${bad}`);
  }
});
