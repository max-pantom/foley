import test from 'node:test';
import assert from 'node:assert/strict';
import '../src/samples-node.js';
import { compileSong, isSongCode } from '../src/lang.js';
import { registerSamples } from '../src/samples.js';
import { report } from '../src/report.js';

const score = `
// export default inside a comment
tempo(120)
key('D minor')
bars(2)
let chords = harmony('<Dm9 Bbmaj7>')
piano:
  chords.voice('parlor').color('#ff5a1f').label('Keys')
    .show('punchcard', { rows: 4 })
bass: chords.root(1).voice('subbass').cutoff(300)
drums: stack(
  beat('realkick', 'x ~ x ~'),
  beat('realsnare:2', '~ x ~ x')
).gain(0.6)
all(p => p.swing(0.54))
`;

test('labeled tracks reuse patterns independently and expose original token positions', () => {
  assert.equal(isSongCode(score), true);
  assert.equal(isSongCode('/* comment */ export\n default {}'), false);
  const clip = compileSong(score);
  assert.deepEqual(clip.parts.map(({ name, inst }) => [name, inst]), [
    ['piano', 'parlor'], ['bass', 'subbass'], ['drums', 'realkick'], ['drums', 'realsnare'],
  ]);
  assert.deepEqual(clip.visuals, [{ part: 'piano', label: 'Keys', color: '#ff5a1f', mode: 'punchcard', rows: 4 }]);
  const events = clip.query();
  assert.deepEqual(events.filter((e) => e.part === 'bass').map((e) => e.note), [26, 34]);
  assert.ok(events.filter((e) => e.part === 'piano').length > 2);
  const firstChord = score.indexOf('Dm9');
  assert.deepEqual(events.find((e) => e.part === 'piano').src, [firstChord, firstChord + 3]);
  for (const ev of events) {
    assert.equal(score.slice(...ev.src), ev.drum ? 'x' : ev.token);
  }
  assert.equal(events.find((e) => e.inst === 'realsnare').token, 'realsnare:2');
  assert.equal(events.find((e) => e.part === 'piano').label, 'Keys');
});

test('split pans both branches and chunk speeds up the rotating slice', () => {
  const clip = compileSong(`
    bars(4)
    mirror: note('C4 D4').split(rev)
    chunks: wave('sine', 'C4 D4 E4 F4').chunk(4, fast(2))
    kit: s('realkick ~ realsnare ~')
  `);
  for (const [pan, notes] of [[-0.75, [60, 62]], [0.75, [62, 60]]]) {
    assert.deepEqual(clip.query(0, 1).filter((e) => e.part === 'mirror' && e.mods.pan === pan).map((e) => e.note), notes);
  }
  for (let i = 0; i < 4; i++) {
    const events = clip.query(i, i + 1).filter((e) => e.part === 'chunks');
    assert.deepEqual(events.map((e) => e.bar - i), [0, 0.25, 0.5, 0.75, i / 4 + 0.125].sort((a, b) => a - b));
  }
  assert.deepEqual(clip.query(0, 1).filter((e) => e.part === 'kit').map((e) => e.inst), ['realkick', 'realsnare']);
});

test('sections, inline synths, standalone transforms and raw escaped offsets', () => {
  const source = String.raw`
    section('opening', { bars: 1 }, () => {
      track('lead', synth({ wave: 'saw', fold: 0.4 }, 'C4\x20D4'))
    })
    section('closing', { bars: 1 }, () => {
      line: n('C4').show('roll').hide()
    })
    master(add(1))
  `;
  const clip = compileSong(source);
  assert.equal(clip.visuals.length, 0);
  assert.deepEqual(clip.query().map((e) => [e.bar, e.note, source.slice(...e.src)]), [
    [0, 61, 'C4'], [0.5, 63, 'D4'], [1, 61, 'C4'],
  ]);
  assert.ok(clip.renderBars(0, 1).master.L.some((x) => x !== 0));
});

function wav() {
  const frames = 2400, buffer = new ArrayBuffer(44 + frames * 2), v = new DataView(buffer);
  const tag = (at, text) => [...text].forEach((ch, i) => v.setUint8(at + i, ch.charCodeAt(0)));
  const u16 = (at, n) => v.setUint16(at, n, true);
  const u32 = (at, n) => v.setUint32(at, n, true);
  tag(0, 'RIFF'); u32(4, buffer.byteLength - 8); tag(8, 'WAVE');
  tag(12, 'fmt '); u32(16, 16); u16(20, 1); u16(22, 1); u32(24, 48000);
  u32(28, 96000); u16(32, 2); u16(34, 16); tag(36, 'data'); u32(40, frames * 2);
  for (let i = 0; i < frames; i++) v.setInt16(44 + i * 2, 12000 * Math.sin(i * 0.08), true);
  return buffer;
}

test('custom WAV samples work in compiled songs and can load from URLs', async () => {
  const buffer = wav();
  assert.deepEqual(await registerSamples({ testChime: buffer }), ['testChime']);
  const data = `data:audio/wav;base64,${Buffer.from(buffer).toString('base64')}`;
  const clip = compileSong(`
    samples({ urlChime: ${JSON.stringify(data)} })
    bars(1)
    chimes: stack(note('C4').voice('testChime'), beat('urlChime', '~ x'))
  `);
  await clip.ready;
  assert.deepEqual(clip.query().map((e) => e.inst), ['testChime', 'urlChime']);
  assert.ok(clip.L.some((x) => x !== 0));
});

test('a multi-track labeled song renders and can be reported', () => {
  const clip = compileSong(score, { filename: 'labeled score' });
  assert.equal(clip.seconds, 4);
  assert.equal(clip.L.length, clip.R.length);
  assert.ok(clip.L.some((x) => x !== 0));
  const result = report(clip);
  assert.equal(result.summary.music, 1);
  assert.match(result.text, /labeled score/);
});

test('meter sets the beats in a bar, and a wrong one says so', () => {
  const waltz = compileSong(`tempo(90)\nmeter(3)\nbars(2)\npiano: note('C4 E4 G4')`);
  assert.equal(waltz.meter, 3);
  assert.ok(Math.abs(waltz.timeOf(1) - 2) < 1e-9, 'three beats at 90 take two seconds');
  assert.deepEqual(waltz.events.slice(0, 3).map((e) => e.beat), [0, 1, 2]);
  assert.throws(() => compileSong(`meter(1)\npiano: note('C4')`).L, /meter is the beats in a bar, 2 to 12, got 1/);
});
