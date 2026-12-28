// Sounds for browser games. No dependencies.
//   const sfx = await load(new URL('./sound.js', import.meta.url));   // a file that ends with: export default kit({ ... })
//   sfx.play('jump', { pan: -0.3, volume: 0.8, rate: 1.1 });
//   sfx.start('theme', { fade: 1 });  sfx.stop('theme', { fade: 2 });
// load() returns as soon as the names are known. Takes keep arriving from a Worker while the game runs, and a sound that is
// not ready yet is simply silent. Browsers allow audio only after a tap or a key press: that is handled here too.
import { SR, NAME, clamp, db, checkOptions, pick } from './dsp.js';

const LOAD = ['sounds', 'first', 'voices', 'gap', 'vary', 'volume', 'muted', 'limiter', 'pauseWhenHidden', 'context', 'destination', 'random', 'onProgress'];
const EACH = ['volume', 'voices', 'gap', 'vary', 'duck']; // settings for one sound: load(url, { sounds: { hit: { duck: 6 } } })
const FRESH = 0.25; // seconds. A sound older than this is stale, and is dropped instead of played late

/** Which take to play: any ready one except the last one played. */
export const nextTake = (ready, last, random = Math.random) => { const fresh = ready.length > 1 ? ready.filter((t) => t !== last) : ready; return fresh[Math.min(fresh.length - 1, Math.floor(random() * fresh.length))]; };

/**
 * load(source, options). source is one of
 *   a URL or path to a kit module (best: everything is made in a Worker)
 *   a URL or path to an exported sounds.json, or its folder ending in "/"
 *   a Worker of your own, see game-worker.js
 *   a kit object. Functions cannot be sent to a Worker, so its takes are made on the game's own thread, one per idle moment.
 *   Each take then blocks for as long as it takes to make: fine for short sounds, a visible stall for music. Prefer the URL.
 */
export async function load(source, options = {}) {
  checkOptions('load()', options, LOAD);
  for (const [name, o] of Object.entries(options.sounds || {})) checkOptions(`load() settings for "${name}"`, o, EACH);
  const kit = source?.kind === 'kit' ? source : source?.default?.kind === 'kit' ? source.default : null, sfx = new Player(options);
  try {
    if (kit) await fromKit(kit, sfx, options);
    else if (typeof Worker !== 'undefined' && source instanceof Worker) await fromWorker(source, null, sfx, options);
    else if (typeof source === 'string' || source instanceof URL) {
      const url = new URL(source, globalThis.document?.baseURI ?? globalThis.location?.href);
      if (url.protocol !== 'data:' && /(\.json|\/)$/.test(url.pathname)) await fromFolder(url.pathname.endsWith('/') ? new URL(`sounds.json${url.search}`, url) : url, sfx);
      else await fromWorker(startWorker(), url.href, sfx, options);
    } else throw new Error(`load() needs a URL to a kit file, like load(new URL('./sound.js', import.meta.url)), a path to sounds.json, or a kit() object. Got ${source === null ? 'null' : typeof source}`);
    for (const name of Object.keys(options.sounds || {})) sfx.get(name, 'load() settings');
  } catch (e) { sfx.close(); throw e; }
  return sfx;
}

// ---------- where takes come from ----------
function startWorker() {
  try { return new Worker(new URL('./game-worker.js', import.meta.url), { type: 'module' }); } // written this way so that bundlers find it
  catch (e) { // this file came from another site (a CDN): start the worker through a small local one
    if (e?.name !== 'SecurityError') throw e;
    const u = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL('./game-worker.js', import.meta.url).href)};`], { type: 'text/javascript' }));
    setTimeout(() => URL.revokeObjectURL(u), 10000); return new Worker(u, { type: 'module' });
  }
}
function fromWorker(worker, url, sfx, { first = [] }) {
  sfx.onclose(() => worker.terminate());
  return new Promise((yes, no) => {
    let queue = Promise.resolve();
    worker.onmessage = ({ data: m }) => {
      if (m.type === 'kit') { sfx.expect(m.sounds); yes(); }
      if (m.type === 'broken') { no(new Error(m.message)); worker.terminate(); }
      if (m.type === 'take') queue = queue.then(() => bufferOf(m)).then((b) => sfx.arrive(m.name, m.take, b));
      if (m.type === 'fail') sfx.fail(m.name, m.message);
      if (m.type === 'done') worker.terminate();
    };
    worker.onerror = (e) => { e.preventDefault?.(); const why = `The sound worker stopped: ${e.message || 'its file could not be loaded. Check that game-worker.js is served next to game.js'}`; no(new Error(why)); sfx.giveUp(why); };
    worker.postMessage({ type: 'open', url, first });
  });
}
async function fromKit(kit, sfx, { first }) {
  const { order, perform, explain } = await import('./game-worker.js');
  sfx.expect(Object.entries(kit.sounds).map(([name, s]) => ({ name, takes: s.takes })));
  const idle = () => new Promise((go) => (globalThis.requestIdleCallback ? requestIdleCallback(go, { timeout: 120 }) : setTimeout(go, 16)));
  (async () => { for (const job of order(kit.sounds, first)) { await idle(); if (sfx.closed) return; try { const c = perform(kit.sounds, job); sfx.arrive(job.name, job.take, await bufferOf(c)); } catch (e) { sfx.fail(job.name, explain(e)); } } })();
}
async function fromFolder(url, sfx) {
  const get = async (u) => { const r = await fetch(u).catch((e) => { throw new Error(`Could not load ${u}: ${e.message}`); }); if (!r.ok) throw new Error(`Could not load ${u}: the server answered ${r.status}`); return r; };
  const list = await get(url).then((r) => r.json()).then((j) => j.sounds, (e) => { throw e instanceof SyntaxError ? new Error(`${url} is not JSON. It should be the sounds.json written by "${NAME} kit"`) : e; });
  if (!Array.isArray(list) || !list.length) throw new Error(`${url} has no sounds. It should be the sounds.json written by "${NAME} kit"`);
  sfx.expect(list.map((s) => ({ name: s.name, takes: s.takes.length })));
  const decoder = new OfflineAudioContext(2, 1, SR), jobs = [0, 1].flatMap((late) => list.flatMap((s) => s.takes.map((t, take) => ({ s, t, take })).filter((q) => +(q.take > 1) === late)));
  const lane = async () => { for (let q; (q = jobs.shift()) && !sfx.closed;) try { sfx.arrive(q.s.name, q.take, await decoder.decodeAudioData(await (await get(new URL(q.t.file, url))).arrayBuffer())); } catch (e) { sfx.fail(q.s.name, e.message); } };
  for (let i = 0; i < 4; i++) lane();
}
const breathe = () => new Promise((go) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); go(); }; c.port2.postMessage(0); });
async function bufferOf({ L, R }) { // long music is copied in pieces of 5 s, so that even this never holds up a frame
  const b = new AudioBuffer({ numberOfChannels: 2, length: L.length, sampleRate: SR }), step = 5 * SR;
  for (let i = 0; i < L.length; i += step) { if (i) await breathe(); b.copyToChannel(L.subarray(i, i + step), 0, i); b.copyToChannel(R.subarray(i, i + step), 1, i); }
  return b;
}

// ---------- the player ----------
const TAPS = ['pointerdown', 'pointerup', 'touchend', 'mousedown', 'keydown', 'click'];
const ramp = (param, to, secs, now) => { const from = param.value; param.cancelScheduledValues(now); param.setValueAtTime(from, now); param.linearRampToValueAtTime(to, now + Math.max(0.005, secs)); };

class Player {
  #o; #sounds = new Map(); #wanted = new Map(); #voices = []; #late = []; #cleanup = []; #ctx; #bus; #tapped = -9; #level = { all: 1, sounds: 1, music: 1 }; #muted; #done = 0; #total = 0; #finish; #dip = { depth: 1, until: 0 };
  constructor(o) {
    this.#o = { voices: 24, limiter: true, pauseWhenHidden: true, random: Math.random, ...o }; this.#level.all = o.volume ?? 1; this.#muted = !!o.muted; this.#ctx = o.context;
    /** What went wrong while making sounds: [{ name, message }]. The game keeps running without them. */
    this.errors = []; this.closed = false;
    /** Resolves when every take has been made. Most games never need to wait for it. */
    this.ready = new Promise((go) => { this.#finish = go; });
    const on = (target, type, f) => { target.addEventListener(type, f, { capture: true, passive: true }); this.#cleanup.push(() => target.removeEventListener(type, f, { capture: true })); };
    if (globalThis.window) {
      for (const t of TAPS) on(window, t, () => this.unlock());
      if (this.#o.pauseWhenHidden && !o.context) on(document, 'visibilitychange', () => { if (this.#ctx) document.hidden ? this.#ctx.suspend() : this.#ctx.resume(); });
      if (o.context || navigator.userActivation?.hasBeenActive) this.unlock();
    }
  }

  // ---------- what is loaded ----------
  get names() { return [...this.#sounds.keys()]; }
  /** { done, total, ratio } in takes. load(url, { onProgress }) calls you with the same thing. */
  get progress() { return { done: this.#done, total: this.#total, ratio: this.#total ? this.#done / this.#total : 0 }; }
  /** Can this sound be heard now? Sounds with several takes wait for their second one, so they never repeat. */
  has(name) { const s = this.get(name, 'has()'); return s.takes.size > 0 && s.takes.size >= Math.min(2, s.expected); }
  /** Has the player tapped yet, so that audio is allowed to run? */
  get unlocked() { return this.#ctx?.state === 'running'; }
  get muted() { return this.#muted; }

  get(name, where) { if (!this.#sounds.has(name)) throw new Error(`${where}: no sound "${name}" in this kit. Use: ${this.names.join(', ')}`); return this.#sounds.get(name); }
  expect(list) { for (const { name, takes } of list) { const own = this.#o.sounds?.[name] || {}; this.#sounds.set(name, { name, expected: takes, takes: new Map(), last: -1, at: -9, volume: 1, voices: 4, gap: this.#o.gap ?? 0.04, duck: 0, ...own, vary: { pitch: 0.4, level: 1.5, ...this.#o.vary, ...own.vary } }); this.#total += takes; } }
  arrive(name, take, buffer) { if (this.closed) return; const s = this.#sounds.get(name); s.takes.set(take, buffer); this.#count(); if (this.#wanted.has(name)) this.#begin(name); }
  fail(name, message) { if (this.closed) return; const s = this.#sounds.get(name); s.expected--; this.errors.push({ name, message }); console.error(`${NAME}: "${name}" could not be made. ${message}`); this.#count(); if (this.#wanted.has(name)) this.#begin(name); }
  giveUp(message) { if (this.closed || this.#done === this.#total) return; this.errors.push({ name: '*', message }); console.error(`${NAME}: ${message}`); for (const s of this.#sounds.values()) s.expected = s.takes.size; this.#finish(this); }
  #count() { this.#done++; this.#o.onProgress?.(this.progress); if (this.#done === this.#total) this.#finish(this); }
  onclose(f) { this.#cleanup.push(f); }

  // ---------- waking the audio up ----------
  /** Runs by itself on the first tap or key press. Call it yourself only from inside a click handler that stops events. */
  unlock() {
    if (this.closed || (this.#ctx?.state === 'running' && this.#bus)) return;
    const c = (this.#ctx ??= new AudioContext({ latencyHint: 'interactive', sampleRate: SR })); this.#tapped = performance.now() / 1000;
    if (!this.#bus) { this.#wire(c); const woke = () => { if (c.state === 'running') this.#awake(); }; c.addEventListener('statechange', woke); this.#cleanup.push(() => c.removeEventListener('statechange', woke)); woke(); }
    if (c.state !== 'running' && !globalThis.document?.hidden) c.resume?.()?.catch?.(() => {});
  }
  #wire(c) {
    const gain = (to, v = 1) => { const g = c.createGain(); g.gain.value = v; g.connect(to); return g; };
    let out = this.#o.destination || c.destination;
    if (this.#o.limiter) { const k = c.createDynamicsCompressor(); k.threshold.value = -4; k.knee.value = 3; k.ratio.value = 20; k.attack.value = 0.002; k.release.value = 0.12; k.connect(out); out = gain(k, db(-1.5)); } // catches pile-ups of many loud sounds
    const all = gain(out, this.#muted ? 0 : this.#level.all), music = gain(all, this.#level.music);
    this.#bus = { all, sounds: gain(all, this.#level.sounds), music, dip: gain(music) };
  }
  #awake() {
    const now = performance.now() / 1000, late = this.#late; this.#late = [];
    for (const q of late) if (now - q.at < FRESH) this.#fire(q.s, q.o); // only what was asked for by the tap itself
    for (const name of this.#wanted.keys()) this.#begin(name);
  }

  // ---------- playing ----------
  /** One performance of a sound. Returns { stop(fade) }, or null when nothing was played: not ready, not unlocked yet, or too soon after the last one. */
  play(name, options = {}) {
    const s = this.get(name, 'play()'); checkOptions(`play("${name}")`, options, ['pan', 'volume', 'rate', 'duck']);
    for (const k of ['pan', 'volume', 'rate']) if (options[k] !== undefined && !Number.isFinite(options[k])) throw new Error(`play("${name}"): ${k} should be a number, got ${options[k]}`);
    if (this.closed) return null;
    if (this.unlocked) return this.#fire(s, options);
    const now = performance.now() / 1000; // the audio is waking up on this very tap: keep it for a moment
    if (this.#ctx && now - this.#tapped < FRESH && this.#late.length < 4 && !this.#late.some((q) => q.s === s)) this.#late.push({ at: now, s, o: options });
    return null;
  }
  #fire(s, { pan = 0, volume = 1, rate = 1, duck = s.duck }) {
    const now = this.#ctx.currentTime, r = this.#o.random; if (!this.has(s.name) || now - s.at < s.gap) return null;
    const same = this.#voices.filter((v) => v.s === s && !v.held), shots = this.#voices.filter((v) => !v.held); // too many at once: the oldest makes room
    if (same.length >= s.voices) this.#end(same[0], 0.015); else if (shots.length >= this.#o.voices) this.#end(shots[0], 0.015);
    s.at = now; s.last = nextTake([...s.takes.keys()], s.last, r);
    const v = this.#voice(s, s.takes.get(s.last), this.#bus.sounds, { pan, gain: volume * s.volume * db(s.vary.level * (r() * 2 - 1)), rate: rate * 2 ** ((s.vary.pitch * (r() * 2 - 1)) / 12) });
    if (duck) this.#duck(duck, now, v.node.buffer.duration);
    return { stop: (fade = 0.03) => this.#end(v, fade) };
  }
  #voice(s, buffer, bus, { pan = 0, gain, rate = 1, loop = false }) {
    const c = this.#ctx, node = c.createBufferSource(), g = c.createGain(); node.buffer = buffer; node.loop = loop; node.playbackRate.value = clamp(rate, 0.1, 8); g.gain.value = Math.max(0, gain); node.connect(g);
    if (pan) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); p.connect(bus); } else g.connect(bus);
    const v = { s, node, g, held: loop }; this.#voices.push(v); node.onended = () => { this.#voices = this.#voices.filter((x) => x !== v); node.disconnect(); }; node.start();
    return v;
  }
  #end(v, fade) { if (v.ending) return; v.ending = true; const now = this.#ctx.currentTime; ramp(v.g.gain, 0, fade, now); v.node.stop(now + Math.max(0.005, fade) + 0.01); this.#voices = this.#voices.filter((x) => x !== v); }
  #duck(depth, now, secs) { // music makes room, holds, then comes back
    const d = this.#dip, g = this.#bus.dip.gain, low = Math.min(db(-Math.abs(depth)), now < d.until ? d.depth : 1), until = Math.max(now < d.until ? d.until : 0, now + clamp(secs * 0.35, 0.08, 0.6));
    Object.assign(d, { depth: low, until }); const from = g.value; g.cancelScheduledValues(now); g.setValueAtTime(from, now); g.setTargetAtTime(low, now, 0.012); g.setTargetAtTime(1, until, 0.22);
  }

  /** Play something round and round: music, an engine, rain. Safe to call at any time: it starts when it is ready and audio is allowed. Calling it again only changes the volume. */
  start(name, { fade = 0, volume = 1, ...rest } = {}) {
    this.get(name, 'start()'); checkOptions(`start("${name}")`, rest, ['fade', 'volume']); if (this.closed) return;
    this.#wanted.set(name, { fade, volume }); this.#begin(name);
  }
  #begin(name) {
    const s = this.#sounds.get(name), { fade, volume } = this.#wanted.get(name); if (!this.unlocked || !this.has(name)) return;
    const on = this.#voices.find((v) => v.s === s && v.held), to = volume * s.volume;
    if (on) { if (on.to !== to) ramp(on.g.gain, (on.to = to), Math.max(0.03, fade), this.#ctx.currentTime); return; }
    s.last = nextTake([...s.takes.keys()], s.last, this.#o.random);
    const v = this.#voice(s, s.takes.get(s.last), this.#bus.dip, { gain: fade ? 0 : to, loop: true }); v.to = to; if (fade) ramp(v.g.gain, to, fade, this.#ctx.currentTime);
  }
  /** Stop a loop, or every sound playing under that name. With no name: stop everything. */
  stop(name, { fade = 0.05, ...rest } = {}) {
    checkOptions('stop()', rest, ['fade']); const s = name === undefined ? null : this.get(name, 'stop()'); if (s) this.#wanted.delete(name); else this.#wanted.clear();
    this.#late = s ? this.#late.filter((q) => q.s !== s) : []; for (const v of this.#voices.filter((x) => !s || x.s === s)) this.#end(v, fade);
  }

  // ---------- volume ----------
  /** volume(0.5) for everything, volume(0.5, 'music') or volume(0.5, 'sounds') for a settings screen. Without a number it returns the current value. */
  volume(x, of = 'all') {
    pick('volume', of, this.#level); if (x === undefined) return this.#level[of];
    if (!Number.isFinite(x)) throw new Error(`volume() needs a number from 0 to 1, got ${x}`);
    this.#level[of] = Math.max(0, x); this.#apply(of); return this.#level[of];
  }
  mute(on = true) { this.#muted = !!on; this.#apply('all'); return this.#muted; }
  #apply(of) { if (this.#bus) ramp(this.#bus[of].gain, of === 'all' && this.#muted ? 0 : this.#level[of], 0.03, this.#ctx.currentTime); }

  /** Stop everything and free the memory. play() after this is silent. */
  close() {
    if (this.closed) return; this.closed = true; for (const f of this.#cleanup) f();
    for (const v of this.#voices) { try { v.node.stop(); } catch { /* it never started */ } } this.#voices = []; this.#late = []; this.#wanted.clear(); for (const s of this.#sounds.values()) s.takes.clear();
    if (!this.#o.context) this.#ctx?.close(); else this.#bus?.all.disconnect(); this.#finish(this);
  }
}
