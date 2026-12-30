// Browser module Web Worker for the Foley live-coding studio & interactive /docs notebook.
// Evaluates both zero-boilerplate songs (via compileSong) and classic jam() ES modules safely
// in-memory, auto-loads missing CC0 samples, queries events instantaneously, and streams
// rendered bar buffers zero-copy.
import * as foley from '/engine/index.js';

const { jam, instruments, setSourceReader, loadSamples, SAMPLED, SR, PATCHES, patchInfo } = foley;

// Every name a part can play: recordings, synths, built-ins, then the patches no other instrument has taken the name of.
function catalog() {
  const out = instruments();
  for (const name of Object.keys(PATCHES)) out[name] ??= { group: patchInfo(name).group, about: patchInfo(name).about, drum: patchInfo(name).group === 'drums', from: 'patch' };
  return out;
}

const ORIGIN = self.location?.origin && self.location.origin !== 'null' ? self.location.origin : null;
const ENGINE_INDEX_URL =
  globalThis.__FOLEY_ENGINE_URL ||
  (ORIGIN ? new URL('/engine/index.js', ORIGIN).href : '/engine/index.js');
const ENGINE_LANG_URL =
  globalThis.__FOLEY_LANG_URL ||
  (ORIGIN ? new URL('/engine/lang.js', ORIGIN).href : '/engine/lang.js');
const SAMPLES_BASE =
  globalThis.__FOLEY_SAMPLES_BASE ||
  (ORIGIN ? new URL('/samples/', ORIGIN).href : '/samples/');

const NOTE_NAMES = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

let langModPromise = null;
function getLangMod() {
  if (typeof foley.compileSong === 'function' && typeof foley.isSongCode === 'function') {
    return Promise.resolve(foley);
  }
  if (!langModPromise) {
    langModPromise = import(/* @vite-ignore */ ENGINE_LANG_URL).catch(() => null);
  }
  return langModPromise;
}

let activeJam = null;
let activeSource = '';
let activeUrl = '';
let activeGen = 0;

function midiToName(midi) {
  if (typeof midi !== 'number' || !Number.isFinite(midi)) return '';
  const n = Math.round(midi);
  const oct = Math.floor(n / 12) - 1;
  return `${NOTE_NAMES[((n % 12) + 12) % 12]}${oct}`;
}

function catalogList() {
  const all = catalog();
  return Object.entries(all).map(([name, info]) => ({
    name,
    group: info.group,
    about: info.about,
    drum: !!info.drum,
    from: info.from, // 'built' | 'synth' | 'sample'
  }));
}

function rewriteImports(code) {
  const target = JSON.stringify(ENGINE_INDEX_URL);
  return String(code)
    .replace(/(\bfrom\s*)(['"])foley\2/g, `$1${target}`)
    .replace(/(\bimport\s*\(\s*)(['"])foley\2(\s*\))/g, `$1${target}$3`);
}

function parseErrorLocation(err, blobUrl) {
  const msg = err?.message || String(err);
  let line = typeof err?.line === 'number' ? err.line : null;
  let col = typeof err?.col === 'number' ? err.col : null;
  if (line === null && typeof err?.stack === 'string') {
    for (const row of err.stack.split('\n')) {
      if (blobUrl && row.includes(blobUrl)) {
        const m = /:(\d+):(\d+)\)?\s*$/.exec(row);
        if (m) {
          line = +m[1];
          col = +m[2];
          break;
        }
      }
    }
    if (line === null) {
      const m = /blob:.*?:(\d+):(\d+)/.exec(err.stack);
      if (m) {
        line = +m[1];
        col = +m[2];
      }
    }
  }
  return { message: msg, line, col };
}

async function withSamples(fn) {
  for (let tries = 0; tries < 64; tries++) {
    try {
      return await fn();
    } catch (err) {
      if (err && Array.isArray(err.needs) && err.needs.length) {
        const needs = [...new Set(err.needs)];
        self.postMessage({ type: 'loading', samples: needs });
        await loadSamples(needs, { base: SAMPLES_BASE });
        self.postMessage({ type: 'samples_ready', samples: needs });
        continue;
      }
      throw err;
    }
  }
  throw new Error('Could not finish loading required samples');
}

function collectSampledInstruments(clip, events) {
  const need = new Set();
  for (const p of clip.parts || []) {
    const base = typeof p.inst === 'string' ? p.inst.split(':')[0] : p.inst;
    if (Object.hasOwn(SAMPLED, base)) need.add(base);
  }
  for (const ev of events || []) {
    const base = typeof ev.inst === 'string' ? ev.inst.split(':')[0] : ev.inst;
    if (Object.hasOwn(SAMPLED, base)) need.add(base);
  }
  return [...need];
}

function normalizeEvents(clip, rawEvents) {
  const partMap = new Map();
  for (const p of clip.parts || []) {
    partMap.set(p.id, p);
  }
  return (rawEvents || []).map((ev) => {
    const p = partMap.get(ev.part);
    const label = ev.label || p?.label || p?.name || ev.part || '';
    const color = ev.color || p?.color || null;
    const token =
      ev.token ||
      ev.chord ||
      (ev.drum
        ? ev.inst || p?.name || ev.part || 'x'
        : typeof ev.note === 'number'
          ? midiToName(ev.note)
          : ev.inst || '');
    return {
      ...ev,
      label,
      color,
      token,
    };
  });
}

function buildMeta(clip) {
  const cat = catalog();
  const maxBars = Math.max((clip.bars || 8) + 8, 64);
  const barTimes = [];
  for (let b = 0; b <= maxBars; b++) barTimes.push(clip.timeOf(b));
  const lastDur = clip.timeOf(maxBars + 1) - clip.timeOf(maxBars);
  const parts = (clip.parts || []).map((p) => {
    const baseInst = typeof p.inst === 'string' ? p.inst.split(':')[0] : p.inst;
    return {
      ...p,
      label: p.label || p.name,
      color: p.color || null,
      viz: p.viz || null,
      from: cat[baseInst]?.from || 'custom',
      group: cat[baseInst]?.group || (p.drum ? 'drums' : 'other'),
    };
  });
  const visuals = Array.isArray(clip.visuals)
    ? clip.visuals
    : parts
        .filter((p) => p.viz)
        .map((p) => ({
          part: p.id,
          label: p.label || p.name,
          color: p.color || null,
          ...p.viz,
        }));
  return {
    name: clip.name || 'jam',
    master: clip.master ?? 'none',
    bpm: clip.bpm,
    bars: clip.bars,
    meter: clip.meter ?? 4,
    key: clip.key || 'C major',
    swing: clip.swing ?? 0.5,
    loop: clip.loop !== false,
    sections: clip.sections || [],
    parts,
    visuals,
    barTimes,
    tailBarDur: lastDur,
    sampleRate: SR,
  };
}

async function compileCode(code) {
  const lang = await getLangMod();
  const useSong = !!(lang && typeof lang.isSongCode === 'function' && lang.isSongCode(code));

  if (useSong) {
    setSourceReader(() => code);
    const clip = await withSamples(() =>
      lang.compileSong(code, {
        url: ORIGIN ? `${ORIGIN}/studio.js` : 'foley://studio',
        filename: 'studio.js',
      }),
    );
    if (clip?.ready && typeof clip.ready.then === 'function') {
      await clip.ready;
    }
    if (!clip || typeof clip.query !== 'function' || typeof clip.renderBars !== 'function') {
      throw new Error('Song did not produce a playable clip.');
    }
    return { clip, blobUrl: null };
  }

  const rewritten = rewriteImports(code);
  const blob = new Blob([rewritten], { type: 'text/javascript' });
  const blobUrl = URL.createObjectURL(blob);
  try {
    setSourceReader(() => code);
    const mod = await withSamples(() => import(/* @vite-ignore */ blobUrl));
    const clip = mod?.default;
    if (clip?.ready && typeof clip.ready.then === 'function') {
      await clip.ready;
    }
    if (!clip || typeof clip.query !== 'function' || typeof clip.renderBars !== 'function') {
      throw new Error(
        "This file must export a jam() clip as default, or use Foley's labeled live-coding syntax (e.g. tempo(96); piano: harmony('<Dm9 G13>')).",
      );
    }
    return { clip, blobUrl };
  } catch (err) {
    err._blobUrl = blobUrl;
    URL.revokeObjectURL(blobUrl);
    throw err;
  }
}

async function handleEval({ id, code, gen }) {
  let blobUrl = null;
  try {
    const compiled = await compileCode(code);
    const clip = compiled.clip;
    blobUrl = compiled.blobUrl;

    const querySpan = Math.min(Math.max(clip.bars || 8, 4), 16);
    const events = normalizeEvents(clip, clip.query(0, querySpan));
    activeJam = clip;
    activeSource = code;
    activeUrl = blobUrl || 'foley://studio';
    activeGen = gen ?? activeGen + 1;

    const meta = buildMeta(clip);
    self.postMessage({
      type: 'loaded',
      id,
      gen: activeGen,
      meta,
      events,
      fromBar: 0,
      toBar: querySpan,
    });

    // Proactively warm any CC0 samples referenced in the initial bars so first bar renders swiftly.
    const needed = collectSampledInstruments(clip, events);
    if (needed.length && (ORIGIN || globalThis.__FOLEY_SAMPLES_BASE)) {
      self.postMessage({ type: 'loading', samples: needed });
      await loadSamples(needed, { base: SAMPLES_BASE });
      self.postMessage({ type: 'samples_ready', samples: needed });
    }
  } catch (err) {
    const loc = parseErrorLocation(err, blobUrl || err?._blobUrl);
    self.postMessage({
      type: 'error',
      id,
      gen,
      message: loc.message,
      line: loc.line,
      col: loc.col,
    });
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}

async function handlePreview({ id, code }) {
  let blobUrl = null;
  try {
    const compiled = await compileCode(code);
    const clip = compiled.clip;
    blobUrl = compiled.blobUrl;

    const querySpan = Math.min(Math.max(clip.bars || 4, 2), 4);
    const events = normalizeEvents(clip, clip.query(0, querySpan));
    const meta = buildMeta(clip);
    self.postMessage({
      type: 'previewed',
      id,
      meta,
      events,
      fromBar: 0,
      toBar: querySpan,
    });
  } catch (err) {
    const loc = parseErrorLocation(err, blobUrl || err?._blobUrl);
    self.postMessage({
      type: 'preview_error',
      id,
      message: loc.message,
      line: loc.line,
      col: loc.col,
    });
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}

function handleQuery({ id, fromBar = 0, toBar = 4, gen }) {
  if (!activeJam) {
    self.postMessage({ type: 'events', id, gen, fromBar, toBar, events: [] });
    return;
  }
  try {
    const events = normalizeEvents(activeJam, activeJam.query(fromBar, toBar));
    self.postMessage({ type: 'events', id, gen: activeGen, fromBar, toBar, events });
  } catch (err) {
    self.postMessage({ type: 'error', id, gen, message: err?.message || String(err) });
  }
}

async function handleRender({ id, gen, fromBar, toBar, pickup = false, nominal = false, muted = [], soloed = [] }) {
  if (!activeJam) return;
  if (gen !== undefined && gen !== activeGen) return;
  try {
    const mutedSet = new Set(muted || []);
    const soloedSet = new Set(soloed || []);
    const hasOverride = mutedSet.size > 0 || soloedSet.size > 0;
    const active = (id) => (soloedSet.size > 0 ? soloedSet.has(id) && !mutedSet.has(id) : !mutedSet.has(id));
    // With effects on parts or buses the mix is not a sum of parts, so the engine is told which parts to hear.
    const only = hasOverride && activeJam.routed ? activeJam.parts.map((p) => p.id).filter(active) : undefined;
    const rendered = await withSamples(() => activeJam.renderBars(fromBar, toBar, { pickup, nominal, ...(only && { only }) }));
    if (gen !== undefined && gen !== activeGen) return;

    let L;
    let R;
    const partPeaks = {};

    if (hasOverride && !only) {
      const len = rendered.master.L.length;
      L = new Float32Array(len);
      R = new Float32Array(len);
      for (const p of rendered.parts) {
        if (!active(p.id)) {
          partPeaks[p.id] = 0;
          continue;
        }
        const pL = p.L;
        const pR = p.R;
        let peak = 0;
        for (let i = 0; i < len; i++) {
          const l = pL[i] || 0;
          const r = pR[i] || 0;
          L[i] += l;
          R[i] += r;
          const a = Math.abs(l) > Math.abs(r) ? Math.abs(l) : Math.abs(r);
          if (a > peak) peak = a;
        }
        partPeaks[p.id] = +Math.min(1, peak * 1.4).toFixed(3);
      }
    } else {
      L = rendered.master.L;
      R = rendered.master.R;
      const barEvents = activeJam.query(fromBar, toBar);
      for (const ev of barEvents) {
        const prev = partPeaks[ev.part] || 0;
        if (ev.vel > prev && (!only || only.includes(ev.part))) partPeaks[ev.part] = +ev.vel.toFixed(3);
      }
    }

    const fromSeconds = activeJam.timeOf(fromBar);
    const barDuration = activeJam.timeOf(toBar) - fromSeconds;

    self.postMessage(
      {
        type: 'rendered',
        id,
        gen: activeGen,
        fromBar,
        toBar,
        fromSeconds: rendered.fromSeconds ?? fromSeconds,
        pickup,
        mastering: foley.MASTER_PRESETS[activeJam.master?.preset ?? activeJam.master] ?? {},
        barDuration,
        seconds: rendered.seconds,
        sampleRate: SR,
        partPeaks,
        L,
        R,
      },
      [L.buffer, R.buffer],
    );
  } catch (err) {
    const loc = parseErrorLocation(err, activeUrl);
    self.postMessage({
      type: 'error',
      id,
      gen,
      message: loc.message,
      line: loc.line,
      col: loc.col,
    });
  }
}

async function handleAudition({ id, inst, note }) {
  try {
    const all = catalog();
    const info = all[inst];
    if (!info) throw new Error(`Unknown instrument "${inst}"`);
    const pattern = info.drum
      ? 'x ~ ~ ~'
      : note || (info.group === 'bass' ? 'C2 ~' : 'C4 ~');
    const preview = jam(
      { name: `audition-${inst}`, bpm: 120, bars: 1, room: 0.14, human: 0, level: -16 },
      (j) => {
        j.play(inst, pattern);
      },
    );
    const rendered = await withSamples(() => preview.renderBars(0, 1));
    const maxSamples = Math.min(rendered.master.L.length, Math.round(SR * 1.15));
    const L = rendered.master.L.slice(0, maxSamples);
    const R = rendered.master.R.slice(0, maxSamples);
    const fade = Math.min(480, L.length);
    for (let i = 0; i < fade; i++) {
      const g = i / fade;
      L[L.length - 1 - i] *= g;
      R[R.length - 1 - i] *= g;
    }
    self.postMessage(
      { type: 'auditioned', id, inst, sampleRate: SR, L, R },
      [L.buffer, R.buffer],
    );
  } catch (err) {
    self.postMessage({
      type: 'audition_error',
      id,
      inst,
      message: err?.message || String(err),
    });
  }
}

async function handleRegisterSamples({ id, map, base }) {
  try {
    if (typeof foley.registerSamples !== 'function') {
      throw new Error('Custom sample registration is not available in this build');
    }
    const names = await foley.registerSamples(map, { base: base || SAMPLES_BASE });
    self.postMessage({
      type: 'samples_registered',
      id,
      names,
      instruments: catalogList(),
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      id,
      message: err?.message || String(err),
    });
  }
}

self.onmessage = (event) => {
  const msg = event.data || {};
  switch (msg.type) {
    case 'catalog':
      self.postMessage({ type: 'catalog', instruments: catalogList() });
      break;
    case 'eval':
      handleEval(msg);
      break;
    case 'preview':
      handlePreview(msg);
      break;
    case 'query':
      handleQuery(msg);
      break;
    case 'render':
      handleRender(msg);
      break;
    case 'audition':
      handleAudition(msg);
      break;
    case 'register_samples':
      handleRegisterSamples(msg);
      break;
    default:
      break;
  }
};

// Send initial catalog right away on startup so UI drawer is ready immediately.
self.postMessage({ type: 'ready', instruments: catalogList(), sampleRate: SR });
