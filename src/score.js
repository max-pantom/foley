// All ranges are inclusive. Dynamics = 90th minus 10th percentile of active
// one-second levels (dB). Air bands are dB relative to 200–2000 Hz.
// Width is side / total power, correlation is signed. Tail is the drop
// to the final 20 ms (dB), seam the largest section step (dB), peak dBTP.
import { SR, checkOptions, pick } from './dsp.js';
import { spectra, truePeak } from './measure.js';

export const TARGETS = {
  film:    { dynamics: [5, 22], air: [-34, -8], high: [-48, -14], width: [.035, .48], correlation: [0, 1], tail: [18, 120], seam: [0, 6], truePeak: [-12, -1] },
  ambient: { dynamics: [2, 18], air: [-42, -9], high: [-56, -15], width: [.06, .5], correlation: [0, 1], tail: [22, 120], seam: [0, 4], truePeak: [-18, -1] },
  beat:    { dynamics: [0, 10], air: [-27, -3], high: [-42, -7], width: [.005, .4], correlation: [0, 1], tail: [0, 120], seam: [0, 12], truePeak: [-9, -1] },
  sfx:     { dynamics: [0, 60], air: [-120, 120], high: [-120, 120], width: [0, .5], correlation: [0, 1], tail: [10, 120], seam: [0, 30], truePeak: [-24, -1] },
};
const db = x => 10 * Math.log10(Math.max(1e-12, x));
export function measureClip(clip) {
  const { L, R } = clip, n = L.length, read = spectra(2048);
  if (!n || R.length !== n) throw new Error('measureClip needs two equal, non-empty channels');
  let mid = 0, upper = 0, high = 0, left = 0, right = 0, cross = 0;
  const looks = Math.min(160, Math.ceil(n / 2048));
  for (let i = 0; i < looks; i++) {
    const p = read(clip, (i + .5) * n / looks);
    for (let j = 1; j < p.length; j++) {
      const hz = j * read.hz;
      if (hz >= 200 && hz < 2000) mid += p[j];
      else if (hz >= 6000 && hz < 12000) upper += p[j];
      else if (hz >= 12000 && hz < 20000) high += p[j];
    }
  }
  const levels = [];
  for (let a = 0; a < n; a += SR) {
    const b = Math.min(n, a + SR);
    let power = 0;
    for (let i = a; i < b; i++) {
      const x = L[i], y = R[i];
      left += x*x; right += y*y; cross += x*y; power += x*x + y*y;
    }
    if (b-a >= SR/2 || !a) levels.push(db(power / (b-a)));
  }
  levels.sort((a,b) => a-b);
  const top = levels.at(-1), active = levels.filter(x => x >= top-40);
  const level = (a,b) => {
    let sum = 0;
    for (let i = a; i < b; i++) sum += L[i]**2 + R[i]**2;
    return db(sum / (b-a));
  };
  const seams = [];
  for (const { t, name } of clip.sections || []) {
    const i = Math.round(t*SR), w = Math.min(SR, i, n-i);
    if (!(w >= SR/4)) continue;
    const before = level(i-w,i), after = level(i,i+w);
    if (Math.min(before, after) > -65) seams.push({ at: t, name, jump: after-before });
  }
  const total = left+right, last = level(Math.max(0,n-SR/50),n);
  return { seams, dynamics: active[Math.floor(.9*active.length)] - active[Math.floor(.1*active.length)],
    air: { low: db(upper)-db(mid), high: db(high)-db(mid) },
    width: total ? .5-cross/total : 0, correlation: cross/(Math.sqrt(left*right) || 1),
    tail: Math.max(0, top-last), last, truePeak: truePeak(clip), seconds: n/SR, loop: !!clip.loop };
}

// Distance beyond a range costs points gradually. Phase cancellation and
// overload carry more weight than tone. No ending is expected on a loop.
const costs = { dynamics: 2, air: .45, high: .3, width: 200, correlation: 35, tail: .6, seam: 2, truePeak: 4 };
export function grade(m, target = 'film') {
  const ranges = pick('target', target, TARGETS), parts = {}, notes = [];
  const values = { ...m, air: m.air.low, high: m.air.high, seam: m.seams.reduce((v,s) => Math.max(v,Math.abs(s.jump)),0) };
  let total = 100;
  for (const [key,[lo,hi]] of Object.entries(ranges)) {
    if ((key === 'tail' && m.loop) || (key === 'dynamics' && m.seconds < 8)) continue;
    const x = values[key], penalty = Math.min(key === 'correlation' ? 35 : 20, Math.max(0,lo-x,x-hi)*costs[key]);
    parts[key] = { value: x, range: [lo,hi], penalty };
    total -= penalty;
    if (penalty > .001) notes.push(`${key} ${+x.toFixed(3)} outside ${lo} to ${hi}`);
  }
  if (m.truePeak < -70) { total = 0; notes.push('Almost silent'); }
  return { total: +Math.max(0,total).toFixed(4), parts, notes };
}
export function score(clip, options = {}) {
  checkOptions('score', options, ['target']);
  return grade(measureClip(clip), options.target);
}
