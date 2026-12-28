import '../src/samples-node.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { instruments } from '../src/index.js';
import { report } from '../src/report.js';
import { STYLES, style, styleList } from '../src/styles.js';

test('style catalogue exposes the ten expected styles and a compact listing', () => {
  const ids = ['jazz', 'lofi', 'amapiano', 'afrobeats', 'house', 'techno', 'dnb', 'dub', 'ambient', 'cinematic'];
  assert.deepEqual(Object.keys(STYLES), ids);
  assert.ok(Object.isFrozen(STYLES));
  assert.equal(style('Jazz'), STYLES.jazz);
  assert.throws(() => style('constructor'), (error) => ids.every((id) => error.message.includes(id)));
  assert.deepEqual(styleList(), Object.values(STYLES).map(({ id, name, about, bpm, defaultBpm, keys, example }) => ({
    id, name, about, bpm, defaultBpm, keys, example,
  })));
  assert.equal(styleList().filter(({ example }) => example).length, 7);
});

const known = new Set(Object.keys(instruments()));
const moduleUrl = new URL('../src/index.js', import.meta.url).href;
for (const spec of Object.values(STYLES)) {
  test(`${spec.id} starter plays four bars with registered instruments`, async () => {
    assert.ok(spec.defaultBpm >= spec.bpm[0] && spec.defaultBpm <= spec.bpm[1]);
    assert.ok(spec.swing >= 0.5 && spec.swing <= 0.66);
    assert.ok([8, 16].includes(spec.swingOn));
    assert.ok(spec.tips.length >= 3 && spec.tips.length <= 5);
    assert.ok(spec.starter.split('\n').length >= 10 && spec.starter.split('\n').length <= 20);
    for (const name of Object.values(spec.instruments).flat()) assert.ok(known.has(name), name);
    const source = spec.starter.replace("from 'foley'", `from '${moduleUrl}'`);
    const { default: clip } = await import(`data:text/javascript,${encodeURIComponent(source)}`);
    const events = clip.query(0, 4);
    for (let bar = 0; bar < 4; bar++) {
      assert.ok(events.some((event) => event.bar >= bar && event.bar < bar + 1 && event.vel > 0 && event.secs > 0));
    }
    assert.ok(clip.L.some((sample) => Math.abs(sample) > 1e-4));
  });

  if (spec.example) test(`${spec.example} renders without report notes`, async (t) => {
    const { default: clip } = await import(new URL(`../${spec.example}`, import.meta.url));
    assert.ok(clip.bars >= 8 && clip.bars <= 16);
    const { summary, notes } = report(clip);
    t.diagnostic(`${summary.lufs} LUFS, ${summary.truePeak} dBTP, ${notes.length} notes`);
    assert.ok(Number.isFinite(summary.lufs) && summary.lufs > -30);
    assert.ok(Number.isFinite(summary.truePeak) && summary.truePeak < 0);
    assert.deepEqual(notes, []);
  });
}
