// Renders index.html to launch.mp4, one screenshot per frame, so every run gives the same picture.
//   node examples/launch-video/record.mjs [page.html] [out.mp4]
// Works for any page that has seek(seconds) and DURATION. Needs playwright and ffmpeg.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withBrowser } from '../../src/scan.js';

const here = (f) => fileURLToPath(new URL(f, import.meta.url)), page = resolve(process.argv[2] ?? here('index.html')), out = resolve(process.argv[3] ?? here('launch.mp4')), FPS = 60;
await withBrowser(async (browser) => {
  const tab = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 }); await tab.goto(pathToFileURL(page).href);
  const seconds = await tab.evaluate(() => (typeof seek === 'function' && typeof DURATION === 'number' ? DURATION : 0)); if (!seconds) throw new Error('The page needs seek(seconds) and DURATION');
  await tab.evaluate(() => document.fonts.ready); const frames = Math.round(seconds * FPS);
  const ff = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-', '-an', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '14', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-movflags', '+faststart', out], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = once(ff, 'close'); done.catch(() => {}); ff.stdin.on('error', () => {});
  for (let f = 0; f < frames; f++) {
    if (ff.exitCode !== null) break;
    await tab.evaluate((t) => seek(t), f / FPS); const shot = await tab.screenshot({ type: 'png' });
    if (!ff.stdin.write(shot)) await Promise.race([once(ff.stdin, 'drain'), done]);
    if (f % 120 === 0) console.log(`${(f / FPS).toFixed(0)} of ${seconds} s`);
  }
  ff.stdin.end(); const [code] = await done; if (code) throw new Error(`ffmpeg stopped with code ${code}`);
});
console.log(`Wrote ${out}`);
