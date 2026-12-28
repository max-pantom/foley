// The look of the plant. Everything that never changes is painted once into tiles, so a frame is only a few dozen copies.
const HOT = '#ff6a13';
export const TILE = 512, DEEP = 330, TOP = 14; // a floor tile: width, depth, and room above the line for stones
const dice = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
export const canvas = (w, h, k, paint) => { const c = document.createElement('canvas'); c.width = Math.ceil(w * k); c.height = Math.ceil(h * k); const g = c.getContext('2d'); g.scale(c.width / w, c.height / h); paint(g); return c; }; // fills every pixel, so tiles meet with no seam
const box = (g, color, x, y, w, h) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
const line = (g, color, w, ...p) => { g.strokeStyle = color; g.lineWidth = w; g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](p[i], p[i + 1]); g.stroke(); };
export const hazard = (g, x, y, w, h, step = 9) => { g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); box(g, HOT, x, y, w, h); g.fillStyle = '#131416'; for (let i = -h; i < w + h; i += step * 2) { g.beginPath(); g.moveTo(x + i, y + h); g.lineTo(x + i + h, y); g.lineTo(x + i + h + step, y); g.lineTo(x + i + step, y + h); g.fill(); } g.restore(); };
const sink = (g, from, to) => { const f = g.createLinearGradient(0, from, 0, to); f.addColorStop(0, '#0c0d0e00'); f.addColorStop(1, '#0c0d0e'); g.fillStyle = f; g.fillRect(0, from, TILE, DEEP - from); };

const FLOOR = {
  metal(g) { // cold steel grating on an I-beam
    box(g, '#0f1113', 0, TOP, TILE, 26);
    for (let x = 0; x < TILE; x += 16) { box(g, '#59646d', x, TOP + 5, 3, 13); box(g, '#2f373d', x + 3, TOP + 5, 5, 13); }
    box(g, '#aebac3', 0, TOP, TILE, 3); box(g, '#6f7c86', 0, TOP + 3, TILE, 3); box(g, '#7b8891', 0, TOP + 18, TILE, 2);
    box(g, '#3a434a', 0, TOP + 24, TILE, 34); box(g, '#59646d', 0, TOP + 24, TILE, 3); box(g, '#20262b', 0, TOP + 51, TILE, 7);
    for (let x = 16; x < TILE; x += 32) { g.fillStyle = '#6f7c86'; g.beginPath(); g.arc(x, TOP + 39, 2.5, 0, 7); g.fill(); g.fillStyle = '#1a1f23'; g.fillRect(x - 2, TOP + 41, 5, 1.5); }
    for (const x of [96, 352]) { box(g, '#242a2f', x, TOP + 58, 26, DEEP); box(g, '#3a434a', x, TOP + 58, 5, DEEP); line(g, '#1d2226', 6, x + 26, TOP + 62, x + 128, TOP + 190); line(g, '#1d2226', 6, x, TOP + 62, x - 102, TOP + 190); }
    sink(g, 90, DEEP - 40);
  },
  gravel(g) { // a bed of pale loose stone held by a rusted wall
    const R = dice(5), tone = ['#a69c8c', '#8b8274', '#c2b7a5', '#756d61', '#978c7b', '#5d574e'];
    box(g, '#38332d', 0, TOP + 4, TILE, 52);
    const stone = (x, y, r, c) => { const n = 6, a0 = R() * 6, rr = Array.from({ length: n }, () => r * (0.75 + R() * 0.4)); for (const dx of [0, x < r * 2 ? TILE : x > TILE - r * 2 ? -TILE : 0]) { g.fillStyle = c; g.beginPath(); rr.forEach((q, i) => g.lineTo(x + dx + Math.cos(a0 + (i / n) * 6.283) * q * 1.2, y + Math.sin(a0 + (i / n) * 6.283) * q * 0.85)); g.fill(); } };
    for (let i = 0; i < 620; i++) { const y = TOP + 50 - (i / 620) * 48; stone(R() * TILE, y, 3 + R() * 4.5, tone[Math.floor(R() * 6)]); }
    for (let i = 0; i < 120; i++) stone((i / 120) * TILE, TOP + 2 - R() * 3, 2 + R() * 3.4, tone[Math.floor(R() * 5)]);
    box(g, '#4a3024', 0, TOP + 44, TILE, DEEP); box(g, '#75462f', 0, TOP + 44, TILE, 3);
    for (let x = 0; x < TILE; x += 64) { box(g, '#33211a', x, TOP + 47, 26, DEEP); box(g, '#5c3a2a', x + 26, TOP + 47, 3, DEEP); }
    sink(g, 74, DEEP - 60);
  },
  wood(g) { // warm planks end to end on a timber trestle
    const R = dice(9), tone = ['#a06a3b', '#8d5a30', '#b27a48', '#7d4f2a', '#965f36'];
    box(g, '#1d130b', 0, TOP, TILE, 24);
    for (let x = 0, i = 0; x < TILE; x += 64, i++) {
      const dy = i % 3 === 1 ? 1 : 0, c = tone[i % 5]; box(g, c, x + 1, TOP + dy, 61, 21); box(g, '#ffffff2e', x + 1, TOP + dy, 61, 2.5); box(g, '#0000003d', x + 1, TOP + 17 + dy, 61, 4);
      for (let j = 0; j < 4; j++) { const y = TOP + 5 + dy + j * 3.4 + R(), a = x + 3 + R() * 18; line(g, '#0000002e', 1, a, y, a + 16 + R() * 22, y + R() - 0.5); }
      for (const nx of [6, 56]) { box(g, '#2a1a0e', x + nx, TOP + 5 + dy, 2.5, 2.5); }
    }
    box(g, '#4b2f1a', 0, TOP + 26, TILE, 16); box(g, '#6d4526', 0, TOP + 26, TILE, 3);
    for (let x = 40; x < TILE; x += 128) { line(g, '#2c1c10', 9, x + 8, TOP + 46, x + 128, TOP + 210); line(g, '#2c1c10', 9, x + 128, TOP + 46, x + 8, TOP + 210); box(g, '#432a18', x, TOP + 42, 18, DEEP); box(g, '#5f3d23', x, TOP + 42, 4, DEEP); }
    sink(g, 80, DEEP - 50);
  },
};

const BACK = 1536; // width of one background tile
const far = (g, H, base) => { // silos and chimneys in the haze, a few lit windows
  const R = dice(3);
  for (let x = -40; x < BACK - 120;) {
    const w = 70 + R() * 130, h = 150 + R() * 260, y = base - h; g.fillStyle = '#17191b';
    if (R() < 0.35) { g.beginPath(); g.roundRect(x, y, w, H, [w / 2, w / 2, 0, 0]); g.fill(); for (let q = y + w * 0.6; q < base + 60; q += 34) line(g, '#1f2225', 2, x, q, x + w, q); }
    else { box(g, '#17191b', x, y, w, H); if (R() < 0.6) { const cx = x + 16 + R() * (w - 50); box(g, '#17191b', cx, y - 150, 20, 160); box(g, '#2a2019', cx, y - 128, 20, 7); box(g, '#2a2019', cx, y - 114, 20, 7); } }
    for (let wy = y + 40; wy < base + 80; wy += 28) for (let wx = x + 14; wx < x + w - 18; wx += 22) { const q = R(); if (q < 0.055) box(g, '#c9581a', wx, wy, 9, 12); else if (q < 0.3) box(g, '#202427', wx, wy, 9, 12); }
    x += w + 6 + R() * 60;
  }
};
const mid = (g, H, base) => { // pipes, a tank and a crane, nearer and darker
  const pipe = (y, w, c, hi) => { box(g, c, 0, y, BACK, w); box(g, hi, 0, y + w * 0.18, BACK, Math.max(1.5, w * 0.12)); for (let x = 60; x < BACK; x += 256) { box(g, c, x, y - 4, 14, w + 8); box(g, hi, x, y - 4, 2, w + 8); } };
  for (let x = 128; x < BACK; x += 384) { box(g, '#101214', x, -20, 34, H + 40); box(g, '#1e2124', x, -20, 4, H + 40); for (let y = base - 640; y < base + 160; y += 64) { line(g, '#191c1e', 4, x + 6, y, x + 30, y + 60); } }
  pipe(base - 250, 26, '#141618', '#2b2f33'); pipe(base - 214, 12, '#17120f', '#3d2a1e'); pipe(base - 60, 18, '#121416', '#24282b'); pipe(base - 520, 34, '#121416', '#25292c'); pipe(base - 760, 20, '#121416', '#222629');
  g.fillStyle = '#111315'; g.beginPath(); g.roundRect(640, base - 176, 210, 340, 20); g.fill(); box(g, '#25292c', 640, base - 150, 210, 3); box(g, '#25292c', 640, base - 66, 210, 3); hazard(g, 640, base - 112, 210, 12, 8);
  g.fillStyle = '#25292c'; g.font = '700 58px ui-monospace, Menlo, monospace'; g.fillText('04', 712, base - 20);
  for (const [x, l] of [[330, 170], [1130, 240], [1400, 130]]) { line(g, '#1e2124', 3, x, base - 520, x, base - 520 + l); g.strokeStyle = '#33383c'; g.lineWidth = 5; g.beginPath(); g.arc(x, base - 508 + l, 10, -1.5, 3); g.stroke(); }
};

export function paint(k, H, base) {
  const soft = Math.min(k, 1.5), glow = (w, h, stops, cone) => canvas(w, h, 1, (g) => { const f = cone ? g.createLinearGradient(0, 0, 0, h) : g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); stops.forEach((c, i) => f.addColorStop(i / (stops.length - 1), c)); g.fillStyle = f; if (cone) { g.filter = 'blur(6px)'; g.beginPath(); g.moveTo(w / 2 - 12, 4); g.lineTo(w / 2 + 12, 4); g.lineTo(w - 24, h); g.lineTo(24, h); g.fill(); } else g.fillRect(0, 0, w, h); });
  return {
    floor: Object.fromEntries(Object.entries(FLOOR).map(([n, f]) => [n, canvas(TILE, DEEP, k, f)])),
    far: canvas(BACK, H, soft, (g) => far(g, H, base)), mid: canvas(BACK, H, soft, (g) => mid(g, H, base)), back: BACK,
    cone: glow(260, 420, ['#ff8a3d40', '#ff8a3d17', '#ff8a3d00'], true), halo: glow(128, 128, ['#ff8a3d8c', '#ff6a132e', '#ff6a1300']), white: glow(128, 128, ['#fff1e0b0', '#ffb27a30', '#ff6a1300']),
    crate: canvas(36, 36, k, (g) => { box(g, '#2c3135', 0, 0, 36, 36); box(g, '#454d53', 3, 3, 30, 30); box(g, '#33393e', 6, 6, 24, 24); line(g, '#59636a', 4, 7, 29, 29, 7); g.strokeStyle = '#8b979f'; g.lineWidth = 2; g.strokeRect(1, 1, 34, 34); for (const [x, y] of [[4, 4], [30, 4], [4, 30], [30, 30]]) box(g, '#aebac3', x, y, 2, 2); box(g, HOT, 12, 1, 12, 4); }),
    cell: canvas(18, 24, k, (g) => { box(g, '#aebac3', 5, 0, 8, 4); g.fillStyle = '#1a1c1e'; g.beginPath(); g.roundRect(0, 3, 18, 21, 3); g.fill(); box(g, HOT, 3, 6, 12, 15); box(g, '#ffd2ae', 3, 6, 12, 3); g.fillStyle = '#1a1c1e'; g.beginPath(); g.moveTo(10, 9); g.lineTo(6, 15); g.lineTo(8.6, 15); g.lineTo(8, 19); g.lineTo(12, 13); g.lineTo(9.4, 13); g.fill(); }),
  };
}

// ---------- the robot. Drawn live, because every pose is different ----------
const limb = (g, x, y, fx, fy, a, b, bend, w, c1, c2) => { // hip to foot through a knee
  const dx = fx - x, dy = fy - y, d = Math.min(a + b - 0.1, Math.hypot(dx, dy)), t = Math.atan2(dy, dx), k = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d)))) * bend, kx = x + Math.cos(t + k) * a, ky = y + Math.sin(t + k) * a;
  g.lineCap = 'round'; line(g, c1, w, x, y, kx, ky); line(g, c2, w - 1, kx, ky, fx, fy); g.fillStyle = '#0c0d0e'; g.beginPath(); g.arc(kx, ky, 1.6, 0, 7); g.fill();
};
/** p: { phase 0..1, air, vy, sliding, squash, lean, over, hot, time } drawn with its feet at 0,0 */
export function robot(g, p) {
  g.save(); g.scale(1 + p.squash * 0.24, 1 - p.squash * 0.24);
  const foot = (ph) => { ph -= Math.floor(ph); if (p.over) return [ph > 0.4 ? 14 : 10, 0]; if (p.sliding) return ph > 0.4 ? [25, -1] : [19, -5]; if (p.air) { const u = Math.max(-1, Math.min(1, p.vy / 700)); return ph > 0.4 ? [11 - u * 3, -9 + u * 7] : [-12 + u * 5, -3 - u * 3]; } return ph < 0.5 ? [16 - ph * 64, 0] : [-16 + (ph - 0.5) * 64, -Math.sin((ph - 0.5) * 6.283) * 14]; }; // on the ground, then through the air
  const bob = p.air || p.sliding || p.over ? 0 : Math.abs(Math.sin(p.phase * 6.283)) * 2.5, hip = p.over ? -9 : p.sliding ? -10 : -19 - bob, [ax, ay] = foot(p.phase + 0.5), [bx, by] = foot(p.phase);
  const shoe = (x, y, c) => { box(g, c, x - 4, y - 4, 11, 4); };
  limb(g, -2, hip, ax, ay - 3, 10.5, 11.5, -1, 5, '#4b545b', '#3b4349'); shoe(ax, ay, '#59646d');
  g.save(); g.translate(0, hip); g.rotate(p.over ? 0.5 : p.sliding ? -0.85 : p.lean);
  box(g, '#59646d', -13, -20, 6, 13); box(g, HOT, -13, -17, 3, 7);                                             // pack
  g.fillStyle = '#c9d1d6'; g.beginPath(); g.roundRect(-9, -27, 20, 29, [7, 9, 4, 4]); g.fill();                  // shell
  g.fillStyle = '#8d989f'; g.beginPath(); g.roundRect(-9, -8, 20, 10, [0, 0, 4, 4]); g.fill(); box(g, '#5b656c', -9, -9, 20, 1.5);
  g.fillStyle = '#121416'; g.beginPath(); g.roundRect(-1, -23, 14, 10, 3); g.fill(); box(g, p.over ? '#5a2c12' : p.hot ? '#fff1e0' : HOT, 3, -20, p.time % 3.1 < 0.09 ? 1 : 8, 4); // face
  line(g, '#8d989f', 1.6, -4, -27, -6, -35); g.fillStyle = HOT; g.beginPath(); g.arc(-6, -36, 2, 0, 7); g.fill();
  const swing = p.air ? -0.9 : p.sliding ? 0.9 : Math.sin(p.phase * 6.283) * 0.9; g.translate(1, -7); g.rotate(-swing); line(g, '#5b656c', 4.5, 0, 0, -1, 7); line(g, '#aebac3', 4, -1, 7, 5, 11);
  g.restore();
  limb(g, 2, hip, bx, by - 3, 10.5, 11.5, -1, 5.5, '#aebac3', '#8d989f'); shoe(bx, by, '#e6eaec');
  g.restore();
}
