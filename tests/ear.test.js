import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, writeFileSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { SR, TAU, rng } from '../src/dsp.js';
import { listen, likeness } from '../src/ear.js';
import { decodeReference } from '../src/render.js';
import '../src/samples-node.js';
import { compileSong } from '../src/lang.js';
import { jam } from '../src/jam.js';
const sin = (t, hz = 440) => Math.sin(TAU * t * hz);
function clip(f, secs = 2, g = f) {
  const channel = (fn) => Float32Array.from({ length: secs * SR }, (_, i) => fn(i / SR));
  const L = channel(f);
  return { L, R: g === f ? L : channel(g) };
}
const near = (x, y, e) => assert.ok(Math.abs(x - y) <= e, x + ' expected ' + y + ' ±' + e);
const tone = clip((t) => sin(t));
const pulse = (period, gain) => clip((t) => (t % period < 0.04 ? sin(t) * gain ** Math.floor(t / period) : 0));
const am = (hz) => clip((t) => sin(t) * (1 + 0.5 * sin(t, hz)));
const swell = (a) => clip((t) => sin(t) * Math.max(0, Math.min(1, t / a, (1 - t) / 0.4)));
test('pitch, glide, modulation, envelope and tail', () => {
  near(listen(tone).pitchHz, 440, 1);
  const glide = listen(clip((t) => sin(t, 220 + 55 * t)));
  assert.equal(glide.glide.direction, 'up');
  near(glide.track[10].pitchHz, 243, 2);
  near(glide.track.at(-10).pitchHz, 419, 3);
  const v = listen(clip((t) => sin(t + (0.02 * (1 - Math.cos(TAU * 4 * t))) / (TAU * 4))));
  near(v.vibrato.rateHz, 4, 0.15);
  near(v.vibrato.depth, 0.02, 0.004);
  const m = listen(am(5));
  near(m.tremolo.rateHz, 5, 0.1);
  near(m.tremolo.depth, 0.5, 0.03);
  const filter = (hz) => clip((t) => sin(t) + (0.6 + 0.5 * sin(t, hz)) * sin(t, 1320));
  const w = listen(filter(3));
  assert.match(likeness(filter(3), filter(6)).advice.join(), /lfo rate.*wobble rate/);
  near(w.wobble.rateHz, 3, 0.12);
  near(w.wobble.depth, 0.34, 0.06);
  const tail = listen(clip((t) => sin(t) * 10 ** ((-3 * t) / 0.6), 1));
  near(tail.tailSeconds, 0.6, 0.015);
  const r = listen(swell(0.2));
  near(r.envelope.attack, 0.2, 0.015);
  near(r.envelope.hold, 0.4, 0.025);
  near(r.envelope.decay, 0.4, 0.02);
  near(r.tailSeconds, 0.4, 0.02);
});
test('rhythm and echoes', () => {
  near(listen(pulse(0.5, 1)).tempo, 120, 1);
  const r = listen(pulse(0.25, 0.5));
  near(r.echoes.time, 0.25, 0.006);
  near(r.echoes.feedback, 0.5, 0.02);
  assert.equal(r.tempo, 'unsure');
});
test('tonality, harmonic distortion, chord and stereo', () => {
  const random = rng(8),
    noise = listen(clip(() => random() - 0.5));
  assert.equal(noise.character, 'noisy');
  assert.equal(noise.pitchHz, 'unsure');
  assert.equal(noise.chord, 'unsure');
  const r = listen(tone);
  assert.equal(r.character, 'tonal');
  assert.equal(r.tempo, 'unsure');
  assert.equal(r.chord, 'unsure');
  assert.equal(r.echoes, 'unsure');
  assert.equal(r.wobble, 'unsure');
  near(r.distortion, 0, 0.01);
  near(listen(clip((t) => sin(t) + 0.3 * sin(t, 1320))).distortion, 0.287, 0.02);
  const chord = listen(clip((t) => sin(t, 261.63) + sin(t, 329.63) + sin(t, 392)));
  assert.equal(chord.chord.name, 'C major');
  assert.ok(chord.chord.confidence > 0.9);
  assert.equal(chord.key, 'unsure');
  const degrees = [0,2,4,5,7,9,11,12,12,12];
  const scale = clip(t => sin(t,261.63 * 2 ** (degrees[Math.floor(t*5)] / 12)));
  assert.equal(listen(scale).key.name,'C major');
  const wide = listen(
    clip(
      (t) => sin(t),
      1,
      (t) => -sin(t),
    ),
  );
  near(wide.width, 1, 0.001);
  near(wide.widthByBand.mid, 1, 0.001);
  assert.equal(listen(clip(() => 0)).pitchHz, 'unsure');
  assert.equal(listen(clip((t) => sin(t), 0.01)).pitchHz, 'unsure');
});
test('gain invariant and actionable comparisons', () => {
  assert.equal(likeness(tone, tone).total, 100);
  assert.equal(
    likeness(
      tone,
      clip((t) => 0.2 * sin(t)),
    ).total,
    100,
  );
  assert.ok(
    likeness(
      tone,
      clip((t) => sin(t, 450)),
    ).total >
      likeness(
        tone,
        clip((t) => sin(t, 900)),
      ).total,
  );
  for (const [a, b, control] of [
    [tone, clip((t) => sin(t) + 0.45 * sin(t, 2200)), /filter.cutoff/],
    [swell(0.1), swell(0.3), /attack/],
    [pulse(0.25, 0.5), pulse(0.25, 0.75), /delay feedback/],
    [
      tone,
      clip(
        (t) => sin(t),
        2,
        (t) => -sin(t),
      ),
      /width/,
    ],
    [am(3), am(6), /lfo rate/],
  ])
    assert.match(likeness(a, b).advice.join(), control);
});
test('bounded local decoding', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ear-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const ext of ['wav', 'mp3']) {
    const path = join(dir, '-file ;$.' + ext);
    execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.5', path]);
    near(listen(await decodeReference(path)).pitchHz, 440, 1);
  }
  const file = join(dir, 'broken.wav');
  writeFileSync(file, '#EXTM3U\nfile:///etc/passwd');
  await assert.rejects(decodeReference(file), /valid WAV/);
  truncateSync(file, 100e6);
  await assert.rejects(decodeReference(file), /64 MiB/);
  await assert.rejects(decodeReference(import.meta.filename), /WAV or MP3/);
});

// ---------- music ----------
const song = (bpm, more = '') => compileSong(`tempo(${bpm})
key('A minor')
bars(4)
drums: stack(beat('boomKick', 'x ~ ~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~'), beat('boomHat', '~ ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~ x ~'))
piano: harmony('<Am7 Fmaj7 C G>').voice('grand')${more}
`);
const bpmHeard = (t, bpm, share = 0.02) => [t.bpm, t.alternative].some((x) => Number.isFinite(x) && Math.abs(x - bpm) <= bpm * share);
const loop = song(120);

test('a loop: tempo, drum grid, a sketch that compiles, and a short description', () => {
  const d = listen(loop);
  assert.equal(d.kind, 'music');
  near(d.tempo.bpm, 120, 1);
  assert.equal(d.tempo.alternative, 60);
  assert.equal(d.tempo.feel, 'steady');
  assert.equal(d.meter, 4);
  assert.equal(d.drums.low, 'x...x...x...x...');
  assert.equal(d.drums.high, '..x...x...x...x.');
  // The kick is not a bass line.
  assert.ok(d.bass.every((bar) => bar.every((n) => n === '~')), JSON.stringify(d.bass));
  assert.equal(Object.keys(d.balance).length, 8);
  assert.equal(d.loudness.length, 16);
  assert.equal(d.brightness.length, 16);
  assert.ok(d.text.split('\n').length <= 40, d.text);
  assert.ok(d.text.length < 3500);
  assert.ok(JSON.stringify(d).length < 6000);
  const made = compileSong(d.sketch);
  near(made.bpm, 120, 1);
  assert.ok(made.query(0, 4).length > 16);
  assert.equal(listen(loop, { as: 'sound' }).kind, 'sound');
  assert.throws(() => listen(loop, { as: 'song' }), /sound, music/);
});

test('match names the tempo first and the muffled piano second, and never an oscillator', () => {
  const m = likeness(loop, song(96, '.cutoff(700)'), {
    song: { bpm: 96, key: 'A minor', parts: [{ name: 'piano', inst: 'grand', drum: false, cutoff: 700, low: false }] },
  });
  assert.match(m.advice[0], /^tempo\(120\)/);
  assert.match(m.advice[1], /`piano`.*cutoff.*700/);
  assert.ok(m.advice.length <= 5);
  assert.doesNotMatch(m.text, /osc\./);
  assert.match(m.text, /tempo: 96 \/ 120/);
  const same = likeness(loop, loop);
  assert.equal(same.total, 100);
  assert.deepEqual(same.advice, []);
});

test('loose time is said to be loose, and chords without drums are still music', () => {
  const free = jam({ bpm: 66, key: 'D minor', bars: 4, seed: 2, rubato: 0.6, end: true }, (j) => {
    j.play('felt', '<Dm Bb Gm A7>').hits('x x x x');
  });
  const d = listen(free);
  assert.equal(d.kind, 'music');
  assert.ok(d.tempo.bpm === 'unsure' || bpmHeard(d.tempo, 66), JSON.stringify(d.tempo));
});

test('rendered examples: tempo, key and chords against what their code says', async () => {
  for (const [name, leastRight] of [['jam-midnight', 0.7]]) {
    const clip = (await import('../examples/' + name + '.js').catch(() => null))?.default
      ?? compileSong(readFileSync(new URL('../examples/' + name + '.js', import.meta.url), 'utf8'));
    const d = listen(clip);
    assert.ok(bpmHeard(d.tempo, clip.bpm), name + ' ' + JSON.stringify(d.tempo));
    const events = clip.query(0, clip.bars).filter((e) => !e.drum && e.chord);
    let right = 0, clear = 0;
    for (const heard of d.chords) {
      const truth = new Set(events.filter((e) => Math.floor(e.bar + 1e-6) === heard.bar - 1).map((e) => e.chord.match(/^[A-G][#b]?/)[0]));
      if (truth.size) clear++;
      if (heard.name !== 'unsure' && truth.has(heard.name.match(/^[A-G][#b]?/)[0])) right++;
    }
    assert.ok(right / clear >= leastRight, name + ' chords ' + right + '/' + clear);
    compileSong(d.sketch);
  }
});

test('the command line prints a short description, and the track only when asked', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ear-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'tone.wav');
  execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', path]);
  const cli = (...args) => execFileSync(process.execPath, [join(import.meta.dirname, '../bin/foley.js'), 'listen', path, ...args], { encoding: 'utf8' });
  assert.match(cli(), /^SOUND, 1 s/);
  assert.equal(JSON.parse(cli('--json')).track, undefined);
  assert.ok(JSON.parse(cli('--json', '--track')).track.length > 10);
});
