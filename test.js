// node test.js            runs every check
// node test.js core music runs only those
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const dir = fileURLToPath(new URL('./tests/', import.meta.url)), only = process.argv.slice(2);
const all = readdirSync(dir).filter((f) => f.endsWith('.test.js')), files = only.length ? all.filter((f) => only.includes(f.replace('.test.js', ''))) : all;
if (!files.length) { console.error(`No tests called ${only.join(', ')}. Use: ${all.map((f) => f.replace('.test.js', '')).join(', ')}`); process.exit(1); }
// Three files at a time, then the ones that measure live timing, each alone so a busy machine cannot spoil the numbers.
const TIMED = ['routing.test.js', 'review.test.js', 'game.test.js', 'studio.test.js'], run = (list, together) => list.length ? spawnSync(process.execPath, ['--test', `--test-concurrency=${together}`, ...list.map((f) => dir + f)], { stdio: 'inherit' }).status ?? 1 : 0;
const first = run(files.filter((f) => !TIMED.includes(f)), 3), second = run(files.filter((f) => TIMED.includes(f)), 1);
process.exit(first || second);
