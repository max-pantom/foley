// Night Shift: a small runner that shows how a game uses Foley. Look for sfx to find every sound.
import { load } from 'foley/game';
import { paint, robot, hazard, canvas, TILE, DEEP, TOP } from './art.js';

// ---------- sound ----------
// Not awaited: the game starts at once, and sounds join in as they are made in a Worker.
let sfx = null;
const $ = (id) => document.getElementById(id), step = { gap: 0.09, voices: 4, vary: { pitch: 0.7, level: 2.5 } };
load(new URL('./sound.js', import.meta.url), {
  first: ['press', 'stepMetal', 'jump', 'landMetal', 'pickup'],
  sounds: { stepMetal: step, stepGravel: step, stepWood: step, hit: { duck: 8 }, power: { duck: 6 }, over: { duck: 9 }, door: { duck: 3 }, pickup: { vary: { pitch: 0, level: 1 } } }, // the pickup is a tune, so it stays in tune
  onProgress: ({ done, total, ratio }) => { $('bar').style.transform = `scaleX(${ratio})`; $('count').textContent = `${done}/${total}`; $('load').classList.toggle('done', done === total); },
}).then((s) => { sfx = s; if (muted) s.mute(); if (state === 'run') s.start('theme', { fade: 1 }); }, (e) => { console.error(e); $('load').firstElementChild.textContent = 'No sound'; });
const play = (name, options) => sfx?.play(name, options);
const FLOORS = { metal: { step: 'stepMetal', land: 'landMetal', dust: '#aebac3' }, gravel: { step: 'stepGravel', land: 'landGravel', dust: '#a69c8c' }, wood: { step: 'stepWood', land: 'landWood', dust: '#b27a48' } };
const TUNE = [0, 2, 4, 7, 9, 12, 14, 16].map((n) => 2 ** (n / 12)); // cells taken in a row climb a scale

// ---------- view ----------
const view = $('view'), g = view.getContext('2d', { alpha: false }), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let W = 960, H = 540, k = 1, base = 380, art = null, sky = null;
function resize() {
  const w = innerWidth, h = innerHeight, dpr = Math.min(2, devicePixelRatio || 1), scale = Math.min(h / 520, w / 460);
  k = scale * dpr; W = w / scale; H = h / scale; base = Math.round(H * (H > W ? 0.6 : 0.71));
  view.width = Math.round(w * dpr); view.height = Math.round(h * dpr); art = paint(k, H, base);
  sky = canvas(8, H, 1, (c) => { const f = c.createLinearGradient(0, 0, 0, H); f.addColorStop(0, '#0c0d0e'); f.addColorStop(base / H * 0.75, '#1b1b1c'); f.addColorStop(Math.min(1, base / H), '#33261d'); f.addColorStop(1, '#0c0d0e'); c.fillStyle = f; c.fillRect(0, 0, 8, H); });
}

// ---------- the line: floors, crates, pipes, cells, doors ----------
const pickOne = (a) => a[Math.floor(Math.random() * a.length)], range = (a, b) => a + Math.random() * (b - a), GRAVITY = 2300, LEAP = 770;
let floors, things, bits, bot, me, cam, state = 'title', muted = false, paused = false, sector, sinceDoor, sinceSpark, best = 0;
try { best = +localStorage.getItem('night-shift-best') || 0; muted = localStorage.getItem('night-shift-mute') === '1'; } catch { /* private window */ }

function reset() {
  floors = [{ x: -1400, end: 900, y: 0, kind: 'metal' }]; things = []; bits = []; sector = 1; sinceDoor = 0; sinceSpark = 0;
  me = { x: 0, y: 0, vy: 0, air: false, slide: 0, phase: 0, squash: 0, speed: 300, slow: 0, safe: 0, hot: 0, charge: 3, cells: 0, metres: 0, combo: 0, lastCell: -9, coyote: 0, want: 0, held: false, time: 0, tail: Array.from({ length: 9 }, (_, i) => ({ x: -i * 5, y: -30 })) };
  cam = { x: -W * 0.24, y: 0, shake: 0, stop: 0 };
  for (let i = 0; i < 5; i++) things.push({ type: 'cell', x: 420 + i * 44, y: -34 });
  while (floors.at(-1).end < 2600) extend();
}
const arc = (from, y, width, n = 5) => { for (let i = 0; i < n; i++) { const u = i / (n - 1); things.push({ type: 'cell', x: from + u * width, y: y - 40 - Math.sin(Math.PI * u) * 78 }); } };
function extend() {
  const last = floors.at(-1), speed = 300 + Math.min(170, sector * 16), leap = speed * (2 * LEAP / GRAVITY), kind = pickOne(Object.keys(FLOORS).filter((n) => n !== last.kind));
  if (sinceDoor > 3400) { // a door closes every sector
    const x = last.end, f = { x, end: x + 760, y: last.y, kind: last.kind === 'metal' ? 'wood' : 'metal' }; floors.push(f); sinceDoor = 0; sector++;
    things.push({ type: 'door', x: x + 480, y: f.y, open: 0, sector }); for (let i = 0; i < 4; i++) things.push({ type: 'cell', x: x + 560 + i * 42, y: f.y - 30 }); return;
  }
  const joined = Math.random() < 0.38, gap = joined ? 0 : leap * range(0.36, 0.6), y = joined ? last.y : Math.max(-80, Math.min(50, last.y + range(-46, 52))), x = last.end + gap, length = speed * range(1.9, 3.3);
  if (gap && Math.random() < 0.6) arc(last.end - 24, Math.min(y, last.y), gap + 48);
  floors.push({ x, end: x + length, y, kind }); sinceDoor += gap + length; sinceSpark += gap + length;
  for (let at = x + speed * 0.62; at < x + length - speed * 0.5; at += speed * range(1.05, 1.5)) {
    const roll = Math.random();
    if (roll < 0.34) { things.push({ type: 'pipe', x: at, y, w: 58 }); for (let i = 0; i < 3; i++) things.push({ type: 'cell', x: at + i * 34 - 6, y: y - 13 }); }
    else if (roll < 0.84) { const tall = Math.random() < 0.3 && sector > 1 ? 2 : 1, wide = tall === 1 && Math.random() < 0.35 ? 2 : 1; for (let i = 0; i < Math.max(tall, wide); i++) things.push({ type: 'crate', x: at + (wide > 1 ? i * 37 : 0), y: y - (tall > 1 ? i * 36 : 0) }); if (Math.random() < 0.65) arc(at + 18 - leap * 0.36, y - 24, leap * 0.72 + (wide - 1) * 36); }
    else if (sinceSpark > 5200) { things.push({ type: 'spark', x: at, y: y - 78 }); sinceSpark = 0; }
    else for (let i = 0; i < 4; i++) things.push({ type: 'cell', x: at + i * 40, y: y - 34 });
  }
}
const floorAt = (x) => floors.find((f) => x >= f.x && x <= f.end);

// ---------- what the player does ----------
const pan = (x) => Math.max(-0.7, Math.min(0.7, ((x - cam.x) / W) * 2 - 1)) * 0.8;
function begin() { reset(); state = 'run'; paused = false; bot = false; document.body.dataset.state = 'run'; me.safe = 1; play('press'); sfx?.start('theme', { fade: 0.8 }); document.activeElement?.blur(); }
const wantJump = () => { if (state === 'run' && !paused) { me.want = 0.13; me.held = true; } };
const letGo = () => { me.held = false; };
function wantSlide() { if (state !== 'run' || paused) return; if (me.air) { me.vy = Math.max(me.vy, 900); me.after = true; } else slide(); }
function slide() { if (me.slide > 0.12) return; me.slide = 0.58; me.after = false; if (state === 'run') play('slide', { pan: -0.2 }); }
function pause(on) { if (state !== 'run') return; paused = on; $('pause').textContent = on ? 'Resume' : 'Pause'; if (sfx) on ? sfx.stop('theme', { fade: 0.2 }) : sfx.start('theme', { fade: 0.4 }); }
function mute() { muted = !muted; sfx?.mute(muted); try { localStorage.setItem('night-shift-mute', muted ? '1' : '0'); } catch { /* private window */ } showMute(); }
const showMute = () => { $('mute').textContent = muted ? 'Sound off' : 'Sound on'; $('mute').setAttribute('aria-pressed', muted); };

function puff(x, y, color, n, push = 1) { for (let i = 0; i < n && bits.length < 160; i++) bits.push({ x, y, vx: range(-130, 60) * push, vy: range(-190, -20) * push, size: range(1.5, 4), life: range(0.25, 0.6), age: 0, color }); }
const jolt = (amount, stop = 0) => { if (!calm) cam.shake = Math.max(cam.shake, amount); cam.stop = stop; };
function hurt(why) {
  if (me.safe > 0 && why !== 'fall') return; me.charge--; me.safe = 1.6; me.slow = 1; me.combo = 0; jolt(why === 'fall' ? 6 : 13, 0.07);
  if (state === 'run') { if (why !== 'fall') play('hit', { pan: pan(me.x) }); if (me.charge <= 0) finish(); }
  if (state === 'title') me.charge = 3;
}
function finish() {
  state = 'over'; me.slide = 0; const far = Math.floor(me.metres), record = far > best; if (record) { best = far; try { localStorage.setItem('night-shift-best', best); } catch { /* private window */ } }
  play('over'); sfx?.start('theme', { fade: 1.2, volume: 0.3 });
  setTimeout(() => { if (state !== 'over') return; $('kicker').textContent = record ? 'New longest shift' : `Longest shift ${best} m`; $('title').innerHTML = 'Shift<br>over'; $('text').textContent = `${far} metres, ${me.cells} cells, sector ${sector}.`; $('go').textContent = 'Clock in again'; document.body.dataset.state = 'over'; }, 900);
}

function drive() { // the robot plays by itself behind the title
  const ahead = me.speed * 0.2, f = floorAt(me.x); if (me.air) { me.held = true; return; }
  if ((f && !floorAt(me.x + 16)) || things.some((t) => t.type === 'crate' && !t.gone && t.x > me.x && t.x < me.x + ahead)) { me.want = 0.1; me.held = true; }
  else if (things.some((t) => t.type === 'pipe' && !t.gone && t.x > me.x && t.x < me.x + ahead)) slide();
}
function update(dt) {
  me.time += dt; for (const n of ['slide', 'safe', 'hot', 'want', 'coyote']) me[n] = Math.max(0, me[n] - dt); me.slow = Math.max(0, me.slow - dt * 1.3); me.squash *= Math.exp(-dt * 13);
  if (state === 'over') { me.speed *= Math.exp(-dt * 3.2); } else me.speed += ((300 + Math.min(170, (sector - 1) * 16)) * (me.hot ? 1.16 : 1) * (1 - me.slow * 0.45) - me.speed) * Math.min(1, dt * 5);
  if (state === 'title') drive();
  const y0 = me.y; me.x += me.speed * dt; if (state !== 'over') me.metres += (me.speed * dt) / 32;
  const f = floorAt(me.x), kind = FLOORS[(f || floors[0]).kind];
  if (!me.air) {
    if (f && Math.abs(f.y - me.y) < 3) {
      me.y = f.y; me.coyote = 0.09;
      const before = me.phase; if (!me.slide) me.phase += (me.speed * dt) / (96 + me.speed * 0.13);
      if (state !== 'title' && !me.slide && me.speed > 40 && Math.floor(before * 2) !== Math.floor(me.phase * 2)) { play(kind.step, { pan: (Math.floor(me.phase * 2) % 2 ? 0.12 : -0.12) - 0.2, volume: 0.75 + me.speed / 1500 }); puff(me.x - 4, me.y, kind.dust, f.kind === 'gravel' ? 4 : 1, 0.6); } // the sound is tied to the foot, not to a timer
      if (me.slide && Math.random() < dt * 60) puff(me.x + 16, me.y - 2, f.kind === 'metal' ? '#ffb27a' : kind.dust, 1, 1.3);
    } else me.air = true;
  }
  if (me.want > 0 && (!me.air || me.coyote > 0) && state !== 'over') { me.want = me.coyote = 0; me.air = true; me.slide = 0; me.vy = -LEAP; me.squash = -0.8; if (state === 'run') play('jump', { pan: -0.2 }); puff(me.x, me.y, kind.dust, 5); }
  if (me.air) {
    if (!me.held && me.vy < -300) me.vy = -300; me.vy += GRAVITY * dt; me.y += me.vy * dt;
    if (f && me.vy >= 0 && y0 <= f.y + 10 && me.y >= f.y && me.y < f.y + 60) { const force = Math.min(1, me.vy / 900); me.y = f.y; me.air = false; me.vy = 0; me.squash = 0.5 + force * 0.8; me.phase = Math.ceil(me.phase * 2) / 2 + 0.06; if (state !== 'title') play(kind.land, { volume: 0.45 + force * 0.6, pan: -0.2 }); puff(me.x, f.y, kind.dust, f.kind === 'gravel' ? 14 : 8); if (me.after) slide(); }
    else if (me.y > 340 && state !== 'over') { hurt('fall'); if (state === 'run') play('fall'); const next = floors.find((q) => q.end > me.x + 260 && q.end - q.x > 200) || floors.at(-1); me.x = Math.max(next.x + 30, me.x); me.y = next.y - 190; me.vy = 0; me.after = false; for (const t of things) if (t.type !== 'cell' && t.type !== 'door' && t.x > me.x - 40 && t.x < me.x + me.speed * 1.1) t.gone = true; }
  }
  const low = me.slide > 0, top = me.y - (low ? 22 : 44);
  for (const t of things) {
    const dx = t.x - me.x; if (t.gone || dx > W || dx < -200) continue;
    if (t.type === 'cell' || t.type === 'spark') {
      const r = t.type === 'spark' ? 34 : 27, cy = me.y - (low ? 12 : 24), d = Math.hypot(dx, t.y - cy); if (me.hot && d < 150 && t.type === 'cell') { t.x -= (dx / d) * 620 * dt; t.y -= ((t.y - cy) / d) * 620 * dt; }
      if (d < r && state !== 'over') {
        t.gone = true; puff(t.x, t.y, '#ff6a13', 7, 0.8);
        if (t.type === 'spark') { me.hot = 7; jolt(7, 0.05); if (state === 'run') play('power'); } else { me.cells++; me.combo = me.time - me.lastCell < 0.9 ? Math.min(7, me.combo + 1) : 0; me.lastCell = me.time; if (state === 'run') { play('pickup', { rate: TUNE[me.combo], pan: pan(t.x) }); if (me.cells % 25 === 0 && me.charge < 3) me.charge++; } }
      }
    } else if (t.type === 'crate' || t.type === 'pipe') {
      const w = t.w || 36, inX = me.x + 9 > t.x && me.x - 9 < t.x + w, inY = t.type === 'crate' ? me.y > t.y - 32 && top < t.y : top < t.y - 27;
      if (inX && inY && state !== 'over') {
        if (me.hot) { t.gone = true; jolt(5); if (state === 'run') play('shield', { pan: pan(t.x) }); puff(t.x + 18, t.y - 18, '#8b979f', 16, 1.6); }
        else if (!me.safe) { t.gone = true; puff(t.x + 18, t.y - 18, '#8b979f', 14, 1.4); hurt('crash'); }
      }
    } else if (t.type === 'door') {
      if (!t.moving && dx < me.speed * 1.12) { t.moving = true; if (state === 'run') play('door', { pan: 0.35 }); }
      if (t.moving && t.open < 1) { t.wait = (t.wait || 0) + dt; t.open = Math.min(1, Math.max(0, (t.wait - 0.08) / 0.85)); if (t.open === 1) jolt(3); } // moves with the motor in the sound
    }
  }
  for (const b of bits) { b.age += dt; b.vy += 620 * dt; b.x += b.vx * dt; b.y += b.vy * dt; } bits = bits.filter((b) => b.age < b.life);
  while (floors.at(-1).end < me.x + W + 900) extend(); const gone = cam.x - 200; if (floors[0].end < gone) floors.shift(); if (things[0]?.x < gone) things = things.filter((t) => t.x > gone);
  const hipX = me.x - 12, hipY = me.y - (low ? 14 : 34), tail = me.tail; tail[0].x = hipX; tail[0].y = hipY; for (let i = 1; i < tail.length; i++) { const a = tail[i - 1], b = tail[i]; b.y += (18 + Math.sin(me.time * 17 - i) * 46) * dt; const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1; b.x = a.x + (dx / d) * 5.5; b.y = a.y + (dy / d) * 5.5; }
  const stand = state === 'run' ? (W < 600 ? 0.2 : 0.27) : W < 600 ? 0.7 : W > 760 ? 0.62 : 0.27; // beside the title card, not behind it
  cam.x += (me.x - W * stand - cam.x) * (state === 'title' ? 1 : Math.min(1, dt * 14)); cam.y += (Math.max(-90, Math.min(60, me.y)) * 0.55 - cam.y) * Math.min(1, dt * 4); cam.shake *= Math.exp(-dt * 9);
}

// ---------- drawing ----------
const tiled = (img, speed) => { const w = art.back; let x = -((cam.x * speed) % w); if (x > 0) x -= w; for (; x < W; x += w) g.drawImage(img, x, -cam.y * speed, w, H); };
function draw(now) {
  g.setTransform(k, 0, 0, k, 0, 0); g.drawImage(sky, 0, 0, W, H); tiled(art.far, 0.1); tiled(art.mid, 0.32);
  const sx = cam.shake ? Math.sin(now * 91) * cam.shake * 0.6 : 0, sy = cam.shake ? Math.sin(now * 113) * cam.shake * 0.5 : 0; g.translate(sx - cam.x, base - cam.y + sy);
  const lamp = 560; for (let i = Math.floor((cam.x - 200) / lamp); i * lamp < cam.x + W + 200; i++) { const x = i * lamp + 180, y = -330 - (i & 1) * 34; g.fillStyle = '#1e2124'; g.fillRect(x - 1, y - 900, 2, 900); g.globalCompositeOperation = 'lighter'; if (i % 5 || Math.sin(now * 23) + Math.sin(now * 7.3) > -0.9) g.drawImage(art.cone, x - 130, y + 8); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#2f3438'; g.beginPath(); g.moveTo(x - 7, y - 6); g.lineTo(x + 7, y - 6); g.lineTo(x + 21, y + 9); g.lineTo(x - 21, y + 9); g.fill(); g.fillStyle = '#ffc89a'; g.fillRect(x - 13, y + 9, 26, 3); }
  for (const t of things) if (t.type === 'door' && t.x < cam.x + W + 60) door(t);
  const px = art.floor.metal.width / TILE;
  for (const f of floors) {
    const a = Math.max(f.x, cam.x - 40), b = Math.min(f.end, cam.x + W + 40); if (a >= b) continue; const img = art.floor[f.kind];
    for (let x = a; x < b - 0.01;) { const u = ((x % TILE) + TILE) % TILE, w = Math.min(TILE - u, b - x); if (w * px < 0.5) break; g.drawImage(img, u * px, 0, w * px, img.height, x, f.y - TOP, w + 0.4, DEEP); x += w; }
    g.fillStyle = '#0c0d0e'; g.fillRect(a, f.y - TOP + DEEP - 1, b - a, H); // tall screens see below the painted tile
    if (f.kind === 'metal') { hazard(g, f.x, f.y + 3, 16, 17, 6); hazard(g, f.end - 16, f.y + 3, 16, 17, 6); }
  }
  for (const t of things) {
    if (t.gone || t.x > cam.x + W + 60 || t.x < cam.x - 120) continue;
    if (t.type === 'cell') { const y = t.y + Math.sin(now * 4 + t.x * 0.02) * 3; g.drawImage(art.halo, t.x - 26, y - 26, 52, 52); g.drawImage(art.cell, t.x - 9, y - 12, 18, 24); }
    if (t.type === 'crate') g.drawImage(art.crate, t.x, t.y - 36, 36, 36);
    if (t.type === 'pipe') { g.fillStyle = '#24282b'; g.fillRect(t.x + 8, t.y - 900, 5, 800); g.fillRect(t.x + t.w - 13, t.y - 900, 5, 800); g.fillStyle = '#4b545b'; g.fillRect(t.x, t.y - 118, t.w, 88); g.fillStyle = '#7b8891'; g.fillRect(t.x, t.y - 118, 5, 88); g.fillStyle = '#2b3135'; g.fillRect(t.x + t.w - 12, t.y - 118, 12, 88); g.fillStyle = '#5f6b73'; g.fillRect(t.x - 5, t.y - 122, t.w + 10, 9); hazard(g, t.x - 5, t.y - 42, t.w + 10, 13, 7); }
    if (t.type === 'spark') { const s = 1 + Math.sin(now * 9) * 0.12; g.drawImage(art.white, t.x - 60 * s, t.y - 60 * s, 120 * s, 120 * s); g.save(); g.translate(t.x, t.y); g.rotate(now * 2); g.strokeStyle = '#ff6a13'; g.lineWidth = 4; g.strokeRect(-12, -12, 24, 24); g.rotate(-now * 4.4); g.strokeStyle = '#fff1e0'; g.lineWidth = 2; g.strokeRect(-7, -7, 14, 14); g.restore(); }
  }
  if (me.hot) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, me.hot) * (me.hot < 1.5 && Math.sin(now * 40) > 0 ? 0.4 : 1); g.drawImage(art.white, me.x - 75, me.y - 100, 150, 150); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
  g.strokeStyle = '#ff6a13'; g.lineWidth = 3.5; g.lineJoin = 'round'; g.beginPath(); for (const p of me.tail) g.lineTo(p.x, p.y); g.stroke();
  if (!(me.safe > 0 && state === 'run' && me.metres > 12 && Math.sin(now * 42) > 0.2)) { g.save(); g.translate(me.x, me.y); robot(g, { phase: me.phase, air: me.air, vy: me.vy, sliding: me.slide > 0, squash: me.squash, lean: me.air ? me.vy / 5200 : 0.16, over: state === 'over' && !me.air, hot: me.hot > 0, time: me.time }); g.restore(); }
  for (const b of bits) { g.globalAlpha = 1 - b.age / b.life; g.fillStyle = b.color; g.fillRect(b.x, b.y, b.size, b.size); } g.globalAlpha = 1;
  g.setTransform(k, 0, 0, k, 0, 0); g.fillStyle = '#ffcfa8'; for (let i = 0; i < 22; i++) { const p = 0.3 + (i % 5) * 0.16, x = (((i * 197.3 - cam.x * p + Math.sin(now * 0.4 + i) * 20) % W) + W) % W, y = (((i * 131.7 + now * (6 + (i % 4) * 5)) % H) + H) % H; g.globalAlpha = 0.1 + (i % 3) * 0.09; g.fillRect(x, y, 1.6, 1.6); } g.globalAlpha = 1;
}
function door(t) {
  const { x, y } = t, up = 168 * (1 - (1 - t.open) ** 1.4); g.fillStyle = '#1a1d20'; g.fillRect(x - 24, y - 420, 86, 252); g.fillStyle = '#33393e'; g.fillRect(x - 24, y - 176, 86, 14); hazard(g, x - 24, y - 162, 86, 9, 7);
  g.save(); g.beginPath(); g.rect(x - 4, y - 153, 46, 153); g.clip(); g.fillStyle = '#4b545b'; g.fillRect(x, y - 160 - up, 38, 160); g.fillStyle = '#2b3135'; for (let i = 0; i < 6; i++) g.fillRect(x, y - 154 - up + i * 27, 38, 4); hazard(g, x, y - 12 - up, 38, 12, 7); g.restore();
  g.fillStyle = '#25292d'; g.fillRect(x - 24, y - 153, 20, 153); g.fillRect(x + 42, y - 153, 20, 153); g.fillStyle = '#59646d'; g.fillRect(x - 24, y - 153, 3, 153); g.fillRect(x + 42, y - 153, 3, 153);
  g.fillStyle = t.open === 1 ? '#fff1e0' : '#ff6a13'; g.fillRect(x + 12, y - 192, 14, 6); g.fillStyle = '#c9c2b8'; g.font = '700 30px ui-monospace, Menlo, monospace'; g.textAlign = 'center'; g.fillText(String(t.sector).padStart(2, '0'), x + 19, y - 206); g.textAlign = 'start';
}
const shown = {}; // the page is only touched when a number changes
const show = (id, v, f) => { if (shown[id] !== v) { shown[id] = v; f($(id), v); } };
function hud() {
  show('metres', Math.floor(me.metres), (e, v) => { e.textContent = String(v).padStart(4, '0'); }); show('cells', me.cells, (e, v) => { e.textContent = String(v).padStart(2, '0'); });
  const f = floorAt(me.x); if (f) show('floor', f.kind, (e, v) => { e.textContent = v[0].toUpperCase() + v.slice(1); });
  show('charge', `${me.charge}${me.hot > 0}`, (e) => { [...e.children].forEach((c, i) => c.classList.toggle('off', i >= me.charge)); e.classList.toggle('over', me.hot > 0); e.setAttribute('aria-label', `${Math.max(0, me.charge)} of 3`); });
}
let last = 0;
function frame(ms) {
  requestAnimationFrame(frame); let dt = Math.min(0.04, (ms - last) / 1000); last = ms;
  if (!paused) { if (cam.stop > 0) { cam.stop -= dt; dt *= 0.08; } update(dt / 2); update(dt / 2); hud(); draw(ms / 1000); }
}

// ---------- controls ----------
const DOWN = { Space: wantJump, ArrowUp: wantJump, KeyW: wantJump, ArrowDown: wantSlide, KeyS: wantSlide };
addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.code === 'KeyM' && !e.repeat) return mute(); if ((e.code === 'KeyP' || e.code === 'Escape') && !e.repeat) return pause(!paused);
  if (e.target.closest?.('button')) return; // space on a focused button presses the button
  if (e.code === 'Space' && !e.repeat && state !== 'run' && document.body.dataset.state !== 'run') { e.preventDefault(); return begin(); }
  if (DOWN[e.code]) { e.preventDefault(); if (!e.repeat) DOWN[e.code](); }
});
addEventListener('keyup', (e) => { if (['Space', 'ArrowUp', 'KeyW'].includes(e.code)) letGo(); });
let touch = null; // tap anywhere to jump, swipe down to slide
view.addEventListener('pointerdown', (e) => { touch = { y: e.clientY }; if (paused) pause(false); else wantJump(); });
addEventListener('pointermove', (e) => { if (touch && e.clientY - touch.y > 42) { touch = null; wantSlide(); } });
for (const t of ['pointerup', 'pointercancel']) addEventListener(t, () => { touch = null; letGo(); for (const b of ['jump', 'slide']) $(b).classList.remove('on'); });
for (const [id, f] of [['jump', wantJump], ['slide', wantSlide]]) $(id).addEventListener('pointerdown', (e) => { e.preventDefault(); $(id).classList.add('on'); f(); });
$('go').onclick = begin; $('mute').onclick = () => { mute(); $('mute').blur(); }; $('pause').onclick = () => { pause(!paused); $('pause').blur(); };
addEventListener('contextmenu', (e) => { if (e.target === view || e.target.closest('.pads')) e.preventDefault(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(true); });
let later; addEventListener('resize', () => { clearTimeout(later); later = setTimeout(resize, 80); });

resize(); reset(); showMute(); requestAnimationFrame((t) => { last = t; frame(t); });
globalThis.nightShift = { get sfx() { return sfx; }, get me() { return me; }, get state() { return state; }, get things() { return things; }, get floors() { return floors; } }; // for tests and curious people
