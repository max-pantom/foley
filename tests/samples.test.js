import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Sound, bounce, rng } from '../src/dsp.js';
import { SAMPLED, sample, setReader } from '../src/samples.js';
import { jam } from '../src/jam.js';
import { music } from '../src/music.js';
import { render } from '../src/render.js';
import { report } from '../src/report.js';

const folder = new URL('../samples/', import.meta.url);
const file = (name) => new URL(name, folder);
const read = (name) => readFileSync(file(name));
const names = Object.keys(SAMPLED).sort();
const index = JSON.parse(read('index.json')).instruments;

function note(name, vel = 0.75, take = 0) {
  const s = new Sound(rng(9));
  sample(name)(s, { note: 60, hz: 261.625565, secs: 0.4, vel, take });
  return bounce(s.layers);
}

test('unloaded recordings identify the missing bank', async () => {
  setReader(null);
  try {
    assert.throws(() => note('grand'), { name: 'Error', needs: ['grand'] });
  } finally {
    await import('../src/samples-node.js');
  }
});

test('49 recordings fit the size cap and match their manifests', (t) => {
  const bytes = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile()).reduce((sum, f) => sum + statSync(join(f.parentPath, f.name)).size, 0);
  t.diagnostic(`${bytes} bytes`);
  assert.ok(bytes <= 165_000_000);
  assert.equal(names.length, 49);
  assert.deepEqual(Object.keys(index).sort(), names);
  const sources = JSON.parse(read('sources.json')).files;
  assert.deepEqual(sources.map((f) => f.instrument).sort(), names);
  const rows = read('SOURCES.md').toString().split('\n').filter((l) => l.includes('| CC0 1.0 |'));
  const documented = new Set(rows.flatMap((l) => l.split('|')[4].trim().split(/,\s*/)));
  for (const entry of sources) {
    const name = entry.instrument;
    assert.equal(entry.file, `${name}.bin`);
    assert.equal(statSync(file(entry.file)).size, index[name].bytes, name);
    assert.ok(documented.has(name), name);
    assert.equal(entry.license, 'CC0-1.0');
    assert.ok(entry.sources.length, name);
    for (const source of entry.sources) {
      assert.equal(source.license, 'CC0-1.0');
      assert.ok(source.repo && source.path);
      assert.match(source.commit, /^[a-f0-9]{40}$/);
    }
  }
});

function clean({ L, R }, name) {
  for (const channel of [L, R]) {
    let peak = 0, sum = 0;
    for (const x of channel) {
      peak = Math.max(peak, Math.abs(x));
      sum += x;
    }
    assert.ok(peak > 0.001 && peak < 1, `${name} peak ${peak}`);
    assert.ok(Math.abs(sum / channel.length) < 0.005, `${name} DC offset`);
  }
}

test('all recordings render cleanly', () => {
  for (const name of names) clean(note(name), name);
});

test('velocity layers and drum takes change the waveform', () => {
  for (const name of ['grand', 'doublebass', 'vibraphone']) {
    const zones = index[name].zones.filter((z) => z.lo <= 60 && z.hi >= 60);
    assert.ok(zones.some((z) => z.vhi < 0.95) && zones.some((z) => z.vlo >= 0.2), name);
    assert.notDeepEqual(note(name, 0.2).L, note(name, 0.95).L, name);
  }
  for (const name of names.filter((name) => SAMPLED[name].drum)) {
    const zones = index[name].zones.filter((z) => z.vlo < 0.75 && z.vhi >= 0.75);
    assert.ok(new Set(zones.map((z) => z.offset)).size >= 2, name);
    assert.notDeepEqual(note(name).L, note(name, 0.75, 1).L, name);
  }
});

const band = (j) => {
  j.play('grand', 'Gm9 ~ ~ ~');
  j.play('doublebass', 'G2 ~ D3 ~');
  j.play('realkick', 'x ~ x ~');
  j.play('realsnare', '~ x ~ x');
  j.play('realhat', 'x*8').gain(-8);
};

test('recorded jam audio passes report', () => {
  const clip = jam({ bars: 1 }, band);
  clean(clip, 'jam');
  assert.deepEqual(report(clip).notes, []);
});

test('music mixes sampled chords and synthesized notes', () => {
  const clip = music({ bars: 1 }, (m) => {
    m.chords('Gm9', { inst: 'grand' });
    m.line('tinepiano', 'D5 . G5 .');
  });
  clean(clip, 'music');
  assert.deepEqual(new Set(clip.events.map((event) => event.inst)), new Set(['grand', 'tinepiano']));
});

test('sandboxed render loads recorded jam instruments automatically', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'foley-sample-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = await render({ dir, code: `import { jam } from 'foley';\nexport default jam({ bars: 1 }, ${band});` });
  assert.ok(result.ok, result.error?.text);
  assert.ok(statSync(result.wav).size > 44);
  assert.deepEqual(result.report.notes, []);
});
