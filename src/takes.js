import { checkOptions, pick, NAME } from './dsp.js';
import { grade, score, TARGETS } from './score.js';

function seeds(count, target) {
  pick('target', target, TARGETS);
  if (!Number.isInteger(count) || count < 1 || count > 64) throw new Error('count must be a whole number from 1 to 64');
  return Array.from({ length: count }, (_, i) => i+1);
}
const order = (a,b) => b.score.total-a.score.total || a.seed-b.seed;
export function takes(make, options = {}) {
  checkOptions('takes', options, ['count','target']);
  const { count = 4, target = 'film' } = options;
  return seeds(count,target).map(seed => ({ seed, score: score(make(seed), { target }) })).sort(order);
}

// The temporary module runs only in runFile. Keep the actual winning bytes,
// even when a project has its own source of randomness.
export async function takeFile({ path, count = 4, target = 'film', out = 'best.wav', timeout, memory, signal }) {
  const list = seeds(count,target);
  const { runFile } = await import('./run.js');
  const { writeFileSync, realpathSync, mkdtempSync, rmSync, copyFileSync, constants } = await import('node:fs');
  const { basename, dirname, join, resolve, extname } = await import('node:path');
  const { pathToFileURL } = await import('node:url');
  const file = realpathSync(path), root = dirname(file), url = JSON.stringify(pathToFileURL(file).href);
  if (!/\.m?js$/.test(file) || !/\.wav$/i.test(out)) throw new Error('Give a .js or .mjs file and a .wav output');
  const load = `import { compileSong, isSongCode, scene } from '${NAME}';
import { readFileSync } from 'node:fs';
const url = ${url}, source = readFileSync(new URL(url), 'utf8');
const clip = !/^\\s*(?:import|export)\\b/m.test(source) && isSongCode(source)
  ? compileSong(source, { url, filename: ${JSON.stringify(basename(file,extname(file)))} })
  : (await import(url)).default;
await clip?.ready;
function seeded(clip, seed) {
  if (clip?.with) return clip.with({ seed });
  if (clip?.kind === 'scene') {
    const { name, length, settings, cues } = clip;
    return scene({ name, length, ...settings }, cues.map(({ at, base, options }) => [at, seeded(base, seed), options]));
  }
  throw new Error('Takes need a seedable jam(), music(), sound() or scene() clip');
}`;
  const dir = mkdtempSync(join(root,'.takes-')), ranking = [], wav = resolve(out);
  try {
    for (const seed of list) {
      const entry = join(dir,`take-${seed}.mjs`);
      writeFileSync(entry, `${load}
export default seeded(clip, ${seed});`);
      const r = await runFile(entry, { root, out: join(dir,"audio"), spectrogram: false, timeout, memory, signal });
      if (!r.ok) throw new Error(r.error.message);
      ranking.push({ seed, score: grade(r.report.summary.measurements,target) });
    }
    ranking.sort(order);
    copyFileSync(join(dir,"audio",`take-${ranking[0].seed}.wav`),wav,constants.COPYFILE_EXCL);
    const lines = ranking.map(({seed,score:s}) => `Seed ${seed}  ${s.total}/100  ${s.notes.join(', ') || 'within all ranges'}`);
    return { target, ranking, wav, text: [`Target ${target}`, ...lines, `Best seed ${ranking[0].seed} written to ${wav}`].join('\n') };
  } finally { rmSync(dir,{ recursive:true, force:true }); }
}
