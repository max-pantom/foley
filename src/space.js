import { SR, ROOMS, rng, hash, checkOptions, pick } from './dsp.js';
import { fft } from './measure.js';

export const SPACES = {
  chamber: { about: 'Close stone chamber', secs: 1.1, pre: .008, wet: .16 },
  plate: { about: 'Bright diffuse plate', secs: 1.8, pre: .002, wet: .17 },
  stage: { about: 'Wide scoring stage', secs: 2.2, pre: .018, wet: .2 },
  hall: { about: 'Concert hall', secs: 2.8, pre: .027, wet: .23 },
  cathedral: { about: 'High vaulted nave', secs: 5.5, pre: .045, wet: .26 },
};

export function spaceOf(value) {
  const opts = typeof value === 'string' ? { type: value } : value;
  checkOptions('space', opts, ['type', 'secs', 'wet']);
  const type = opts?.type;
  if (!Object.hasOwn(SPACES, type) && Object.hasOwn(ROOMS, type)) return null;
  const defaults = pick('space', type, { ...ROOMS, ...SPACES });
  const { secs = defaults.secs, wet = defaults.wet } = opts;
  if (!Number.isFinite(secs) || secs <= 0 || secs > 60) throw new Error('space secs must be above 0 and at most 60');
  if (!Number.isFinite(wet) || wet < 0 || wet > 1) throw new Error('space wet must be 0..1');
  return { type, secs, wet, pre: defaults.pre };
}

const cache = new Map();
export function impulse(name, options = {}) {
  checkOptions('impulse', options, ['secs', 'seed']);
  pick('space', name, SPACES);
  const { pre, secs } = spaceOf({ type: name, secs: options.secs });
  const key = [name, secs, options.seed ?? 1].join('/');
  if (cache.has(key)) return cache.get(key);
  const random = rng(hash(key)), start = Math.round(pre * SR), n = Math.ceil(secs * SR);
  const decay = Math.exp(-6.908 / n), air = decay ** (name === 'plate' ? 1.25 : 1.55);
  function channel() {
    const y = new Float32Array(start + n);
    let low = 0, bass = 1, treble = 1;
    for (let i = 0; i < n; i++) {
      const x = random() * 2 - 1;
      low += .55 * (x - low);
      y[start+i] = (low * bass + (x - low) * treble) * Math.min(1, i / (120 + start));
      bass *= decay;
      treble *= air;
    }
    for (let i = 0; i < 12; i++) {
      const delay = Math.floor((i + random()) * Math.min(n / 14, 45 + start / 5));
      y[start + delay] += Math.sqrt(n / 5000) * (1 - i / 14) * (random() < .5 ? -1 : 1);
    }
    let energy = 0;
    for (let i = start; i < y.length; i++) energy += y[i] ** 2;
    const gain = 1 / Math.sqrt(energy);
    for (let i = start; i < y.length; i++) y[i] *= gain;
    return y;
  }
  const ir = { L: channel(), R: channel() };
  if (cache.size >= 16) cache.delete(cache.keys().next().value);
  cache.set(key, ir);
  return ir;
}

// Pack both real channels into one FFT. Store their positive frequencies side by side.
export function convolve(input, ir) {
  const length = input.L.length + ir.L.length - 1;
  const L = new Float32Array(length), R = new Float32Array(length);
  let b = 32;
  while (b < Math.min(ir.L.length > 200000 ? 32768 : 16384, Math.max(input.L.length, ir.L.length))) b *= 2;
  const n = 2*b, re = new Float64Array(n), im = new Float64Array(n);
  function transform(clip, offset, out) {
    re.fill(0); im.fill(0);
    re.set(clip.L.subarray(offset, offset+b));
    im.set(clip.R.subarray(offset, offset+b));
    fft(re, im);
    for (let i = 0, k = 0; i <= b; i++, k += 4) {
      const j = i ? n-i : 0;
      out[k] = (re[i]+re[j])*.5;
      out[k+1] = (im[i]-im[j])*.5;
      out[k+2] = (im[i]+im[j])*.5;
      out[k+3] = (re[j]-re[i])*.5;
    }
    return out;
  }
  const buffer = () => new Float64Array(4*(b+1));
  const count = Math.ceil(ir.L.length/b), blocks = Math.ceil(input.L.length/b);
  const filters = Array.from({ length: count }, (_, i) => transform(ir, i*b, buffer()));
  const history = [], sum = buffer();
  for (let t = 0; t < blocks+count-1; t++) {
    if (t < blocks) history[t%count] = transform(input, t*b, history[t%count] || buffer());
    sum.fill(0);
    for (let p = Math.max(0, t-blocks+1); p <= Math.min(t, count-1); p++) {
      const x = history[(t-p)%count], h = filters[p];
      for (let k = 0; k < sum.length; k += 2) {
        sum[k] += x[k]*h[k] - x[k+1]*h[k+1];
        sum[k+1] += x[k]*h[k+1] + x[k+1]*h[k];
      }
    }
    // Swap real and imaginary parts on both sides of the FFT for the inverse.
    for (let i = 0, k = 0; i <= b; i++, k += 4) {
      const j = i ? n-i : 0;
      re[i] = sum[k+1]+sum[k+2]; im[i] = sum[k]-sum[k+3];
      re[j] = sum[k+2]-sum[k+1]; im[j] = sum[k]+sum[k+3];
    }
    fft(re, im);
    const offset = t*b;
    for (let i = 0; i < Math.min(n, length-offset); i++) {
      L[offset+i] += im[i]/n;
      R[offset+i] += re[i]/n;
    }
  }
  return { L, R };
}
