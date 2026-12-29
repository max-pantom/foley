// Rebuilds samples/ from the source repositories. All of them are CC0 1.0 (see samples/SOURCES.md).
// node tools/build-samples.mjs [--cache /tmp/foley-samples] [--only grand,flute]
// Files are fetched one by one from raw.githubusercontent.com at a fixed commit into the cache (outside the project),
// then only ever decoded by ffmpeg. Nothing downloaded is run.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fft, pitch } from '../src/measure.js';
import { SAMPLED, resample } from '../src/samples.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const CACHE = arg('cache', join(tmpdir(), 'foley-samples')), ONLY = arg('only', '')?.split(',').filter(Boolean);
const OUT = fileURLToPath(new URL('../samples/', import.meta.url));
const RATE = 44100, BUDGET = 165e6, FILE_LIMIT = 45e6, run = promisify(execFile);

const REPOS = {
  vcsl: ['sgossner/VCSL', '2a79b53be5a3b8d273bdc9491a6dc3e129cf3dd1'],
  vsco: ['sgossner/VSCO-2-CE', '440300901dfe9275fd84e0b7763af1f8443ae62e'],
  drums: ['sfzinstruments/virtuosity_drums', '9f04cf9a734527edfbb0a4eee1f674e45bbf71bc'],
  meat: ['sfzinstruments/karoryfer.meatbass', 'ac9e859564bda286ab5ec672d00ff1aa2fef2895'],
  swag: ['sfzinstruments/karoryfer.swagbass', '9d10fcae71af1975988ddecd5af1c95d372c7355'],
  shiny: ['sfzinstruments/karoryfer.shinyguitar', '57243cca85277dbcc120ce17c6178032f93c80f3'],
  sax: ['sfzinstruments/karoryfer.weresax', 'a4d756b21d2a573aca0d840cce7e71ba5effd4c6'],
  cello: ['sfzinstruments/karoryfer-bigcat.cello', '6fd75fbfc1dbb3109bf26220ba1adea46188a18b'],
  gogo: ['sfzinstruments/karoryfer.gogodze-phu-vol-i', '7452f62060cd3a468c78bc361d96a4dfb30879c9'],
  franken: ['sfzinstruments/karoryfer.frankensnare', '9151c2d79fcbb73c65d63f78918d4ba7abc91a81'],
  body: ['sfzinstruments/body_percussion', '4ac9d8966679c648b62fa10a188179e186b97f24'],
};

// ---------- what goes in ----------
const words = (s) => s.trim().split(/\s+/);
const STEP = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };
const midiOf = (name) => { const m = /^([a-gA-G])(#|b)?(-?\d)$/.exec(name); if (!m) throw new Error(`Bad note name ${name}`); return 12 * (+m[3] + 1) + STEP[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0); };
// one layer of a tuned instrument: force up to `to`, a file for each note name
const notes = (to, repo, list, path) => ({ to, files: words(list).map((n) => ({ repo, paths: [path(n)], name: n })) });
const hits = (to, repo, paths) => ({ to, files: paths.map((p) => ({ repo, paths: [p].flat() })) });
const seq = (from, count, f) => Array.from({ length: count }, (_, i) => f(from + i));

const Z = 'Chordophones/Zithers', I = 'Idiophones/Struck Idiophones', VS = 'Strings';
const stein = (v) => (n) => `${Z}/Grand Piano, Steinway B/Sus/JHPiano_Sus_Close_${n}_vl${v}_rr1.wav`;
const knight = (v) => (n) => `${Z}/Upright Piano, Knight/Sustains/Player_vl${v}_rr1_${n}.wav`;
const fm = (v) => (n) => `Electrophones/TX81Z/FM Piano/FMPiano_${n}_vl${v}.wav`;
const oh = (kind, name) => `Samples/oh/${kind}/oh_${kind}_${name}.flac`;
const kickMix = (name) => [`Samples/kickmic/kick/kickmic_kick_${name}.flac`, `Samples/oh/kick/oh_kick_${name}.flac`];
const perc = (dir, name) => `Samples/perc/close/${dir}/${name}_Close.wav`;
const rr = (to, kind, name, v, n = 4) => hits(to, 'drums', seq(1, n, (i) => oh(kind, `${name}_vl${v}_rr${i}`)));
const vels = (to, kind, name, list) => hits(to, 'drums', list.map((v) => oh(kind, `${name}_vl${v}`)));
const body = (name) => `Samples/body/${name}.wav`;

const PIANO = 'C1 E1 G#1 C2 E2 G#2 C3 E3 G#3 C4 E4 G#4 C5 E5 G#5 C6 G#6';
const UPRIGHT = 'C#1 F1 A1 C#2 F2 A2 C#3 F3 A3 C#4 F4 A4 C#5 F5 A5 C#6';
const harp = (v) => (n) => `Chordophones/Composite Chordophones/Folk Harp/EWHarp_Normal_${n}_v${v}_RR1.wav`;
const celli = (v) => (n) => `${VS}/Cello Section/susvib/susvib_${n}_v${v}_1.wav`;
const violas = (v) => (n) => `${VS}/Viola Section/susvib/ViolaEns_susvib_${n}_v${v}_1.wav`;
const violins = (v) => (n) => `${VS}/Violin Section/susVib/VlnEns_susVib_${n}_v${v}.wav`;
const section = (to, low, mid, high) => ({ to, files: [...notes(to, 'vsco', 'C1 E1 G1 B1 F2 A2 C3', celli(low)).files, ...notes(to, 'vsco', 'D3 F3 A3 C4', violas(mid)).files, ...notes(to, 'vsco', 'E4 G4 B4 D5', violins(high)).files] });
const fluteAt = (v) => (n) => `Woodwinds/Flute/susNV/LDFlute_susNV_${n}_v${v}_1.wav`;
// a bowed note was recorded down bow and up bow: the one that holds longer is used
const bowed = (to, dyn, list) => ({ to, files: words(list).map((n) => ({ repo: 'cello', name: n, either: ['d', 'g'].map((bow) => `Samples/sus/${n}_${dyn}_${bow}.wav`) })) });
const CELLO = 'C1 Eb1 Gb1 A1 C2 Eb2 Gb2 A2 C3 Eb3 Gb3 A3 C4 Eb4 Gb4 A4';
// secs: how much is kept at middle C. Low notes keep more, high ones less.
// hq: keeps both channels, stores each recording at the lowest rate that holds its highs, and (sustain) makes a long loop.
const SPEC = {
  grand: { hq: true, secs: 6.1, layers: [notes(0.45, 'vcsl', PIANO, stein(2)), notes(0.75, 'vcsl', PIANO, stein(3)), notes(1, 'vcsl', PIANO, stein(4))] },
  parlor: { hq: true, secs: 6.1, layers: [notes(0.6, 'vcsl', UPRIGHT, knight(1)), notes(1, 'vcsl', UPRIGHT, knight(2))] },
  fmpiano: { secs: 1.5, layers: [notes(0.55, 'vcsl', 'E1 C2 E2 G#2 C3 E3 G#3 C4 E4 G#4 C5 E5 C6', fm(1)), notes(1, 'vcsl', 'E1 C2 E2 G#2 C3 E3 G#3 C4 E4 G#4 C5 E5 C6', fm(3))] },
  clavi: { secs: 1.1, layers: [notes(1, 'vcsl', 'E1 C2 G#2 E3 C4 G#4 E5 C6', (n) => `Electrophones/TX81Z/Clavisynth/Clavisynth_${n}_vl2.wav`)] },
  harpsi: { secs: 1.4, layers: [notes(1, 'vcsl', 'C1 E1 G#1 C2 E2 G#2 C3 E3 G#3 C4 E4 G#4 C5', (n) => `${Z}/Harpsichord, English/Sustains/Normal/ZuckermannKitHarpsi_Normal_Sus_${n}_rr1.wav`)] },
  chamberorgan: { hq: true, sustain: true, loop: 3.4, layers: [notes(1, 'vcsl', 'C1 E1 G#1 C2 E2 G#2 C3 E3 G#3 C4 E4 G#4 C5', (n) => `Aerophones/Edge-blown Aerophones/Renaissance Organ/8'/RenOrgan_8foot_Room_${n}_rr1.wav`)] },

  doublebass: { secs: 1.55, layers: [notes(0.6, 'meat', 'c1 eb1 gb1 a1 c2 eb2 gb2 a2 c3 eb3 gb3 a3', (n) => `Samples/pizz/${n}_vl2_rr1.wav`), notes(1, 'meat', 'c1 eb1 gb1 a1 c2 eb2 gb2 a2 c3 eb3 gb3 a3', (n) => `Samples/pizz/${n}_vl4_rr1.wav`)] },
  ebass: { secs: 1.5, layers: [notes(0.55, 'swag', 'a1 c2 eb2 gb2 a2 c3 eb3 gb3 a3 c4', (n) => `notes/${n}_p_rr1.wav`), notes(1, 'swag', 'a1 c2 eb2 gb2 a2 c3 eb3 gb3 a3 c4', (n) => `notes/${n}_fff_rr1.wav`)] },
  cleanguitar: { secs: 1.9, layers: [notes(1, 'shiny', 'e2 gb2 a2 c3 eb3 gb3 a3 c4 eb4 gb4 a4 c5 eb5 gb5', (n) => `Samples/electric/${n}_vl3_rr1_2.wav`)] },
  acoustic: { secs: 1.9, layers: [notes(1, 'shiny', 'e2 gb2 a2 c3 eb3 gb3 a3 c4 eb4 gb4 a4 c5 eb5 gb5', (n) => `Samples/acoustic/${n}_vl3_rr1_1.wav`)] },
  harp: { hq: true, secs: 3.2, layers: [notes(0.6, 'vcsl', 'C1 E1 G#1 C2 E2 G#2 C3 E3 G#3 C4 E4 G#4 C5 E5 G#5', harp(2)), notes(1, 'vcsl', 'C1 E1 G#1 C2 E2 G#2 C3 E3 G#3 C4 E4 G#4 C5 E5 G#5', harp(3))] },
  kalimba: { secs: 1.3, layers: [{ to: 1, files: words('B2_k8 C#3_k7 D#3_k6 F#3_k5 G#3_k4 B3_k3 C#4_k2 D#4_k13 F#4_k14 B4_k15 A4_k1').map((x) => ({ repo: 'vcsl', name: x.split('_')[0], paths: [`Idiophones/Plucked Idiophones/Kalimba, Kenya/Mbira6_Normal_MainSpirit_${x}_vl3_rr2.wav`] })) }] },

  vibraphone: { secs: 2.2, layers: [notes(0.55, 'vcsl', 'F2 A2 E3 G3 B3 D4 F4 A4 C5 E5', (n) => `${I}/Vibraphone/Soft Mallets/Vibes_soft_${n}_v2_rr1_Main.wav`), notes(1, 'vcsl', 'F2 A2 C3 E3 G3 B3 D4 F4 A4 C5 E5', (n) => `${I}/Vibraphone/Hard Mallets/Vibes_hard_${n}_v3_rr1_Main.wav`)] },
  marimba: { secs: 1.4, layers: ['soft', 'loud'].map((v, i) => notes(i ? 1 : 0.55, 'vcsl', 'F1 C2 G2 B2 F3 C4 G4 B4 F5 C6', (n) => `${I}/Marimba/Marimba_hit_Outrigger_${n}_${v}_01.wav`)) },
  glock: { secs: 1.5, layers: [notes(1, 'vcsl', 'G4 C5 G5 C6 G6 C7', (n) => `${I}/Glockenspiel/glock_medium_${n}_01.wav`)] },

  stringsection: { hq: true, sustain: true, loop: 3.3, layers: [section(0.55, 1, 1, 1), section(1, 3, 2, 2)] },
  pizzstrings: { secs: 1.1, layers: [{ to: 1, files: [
    ...notes(1, 'vsco', 'C1 E1 G1 B1 D2 F2 A2 C3 E3', (n) => `${VS}/Cello Section/pizzT/pizzT_${n}_v2_RR1.wav`).files,
    ...notes(1, 'vsco', 'F#3 A3 C4 E4 G4 B4 D5', (n) => `${VS}/Violin Section/Pizz/VlnEns_Pizz_${n}_v2_rr1.wav`).files] }] },
  cello: { hq: true, sustain: true, loop: 3.2, layers: [bowed(0.55, 'p', CELLO), bowed(1, 'f', CELLO)] },
  cellopizz: { secs: 1.1, layers: [notes(1, 'cello', 'C1 Eb1 Gb1 A1 C2 Eb2 Gb2 A2 C3 Eb3 Gb3 A3 C4', (n) => `Samples/pizzcato/${n}_1.wav`)] },

  flute: { hq: true, sustain: true, loop: 3.3, layers: [notes(0.55, 'vsco', 'C3 E3 A3 C4 E4 A4 C5 E5 A5 C6', fluteAt(1)),
    { to: 1, files: [...notes(1, 'vsco', 'C3 E3 A3 C4 E4 A4 A5', fluteAt(3)).files, ...notes(1, 'vsco', 'C5 E5', fluteAt(2)).files] }] },
  altosax: { secs: 2, sustain: true, layers: [notes(1, 'sax', 'db2 e2 g2 bb2 db3 e3 g3 bb3 db4 e4', (n) => `Samples/alto/${n}_f_rr1_cnd.wav`)] },
  tenorsax: { secs: 2, sustain: true, layers: [notes(1, 'vcsl', 'G#1 C2 E2 G#2 C3 E3 G#3 C4 E4 G#4 C5', (n) => `Aerophones/Reed Aerophones/Tenor Saxophone/Non-Vibrato/BrettTenor_NV_Main_${n}_vl2_rr1.wav`)] },
  trumpet: { secs: 1.9, sustain: true, layers: [notes(1, 'vsco', 'F2 A2 C3 D#3 G3 A#3 D4 F4 A4 C5', (n) => `Brass/Trumpet/sus/Sum_SHTrumpet_sus_${n}_v3_rr1.wav`)] },
  trombone: { secs: 2, sustain: true, layers: [notes(1, 'vsco', 'A#0 C#1 D#1 F1 A#1 D2 F2 C3 D#3 F3', (n) => `Brass/Tenor Trombone/sus/tenortbn_sus_${n}_v2_1.wav`)] },

  realkick: { secs: 0.6, layers: [1, 2, 3, 4].map((v) => hits(v / 4, 'drums', seq(1, 4, (i) => kickMix(`snoff_vl${v}_rr${i}`)))) },
  realsnare: { secs: 0.55, layers: [vels(0.3, 'snare', 'center', [6, 7, 8, 9]), vels(0.65, 'snare', 'center', [17, 18, 19, 20]), vels(1, 'snare', 'center', [31, 32, 33, 34])] },
  rimclick: { secs: 0.3, layers: [vels(0.55, 'snare', 'crossstick', [3, 4, 5, 6]), vels(1, 'snare', 'crossstick', [11, 12, 13, 14])] },
  realhat: { secs: 0.25, layers: [rr(0.4, 'hh', 'closed', 1), rr(0.7, 'hh', 'closed', 3), rr(1, 'hh', 'closed', 4)] },
  openhat: { secs: 1.1, layers: [rr(0.6, 'hh', 'open', 2, 3), rr(1, 'hh', 'open', 4, 3), rr(1, 'hh', 'open', 3, 1)] },
  pedalhat: { secs: 0.3, layers: [rr(1, 'hh', 'pedal', 2)] },
  realride: { secs: 1.5, layers: [rr(0.6, 'ride', 'ride', 1), rr(1, 'ride', 'ride', 3)] },
  ridebell: { secs: 1.4, layers: [rr(1, 'ride', 'bell', 2, 3)] },
  realcrash: { secs: 2.2, layers: [rr(1, 'crash', 'crash', 2)] },
  hightom: { secs: 0.7, layers: [vels(0.5, 'htom', 'center', [4, 5, 6, 7]), vels(1, 'htom', 'center', [12, 13, 14, 15])] },
  floortom: { secs: 0.9, layers: [vels(0.5, 'ltom', 'center', [4, 5, 6, 7]), vels(1, 'ltom', 'center', [12, 13, 14, 15])] },
  brushhit: { secs: 0.45, layers: [hits(0.55, 'franken', seq(1, 4, (i) => `Samples/14d_brush/top/sb_vl2_rr${i}.flac`)), hits(1, 'franken', seq(1, 4, (i) => `Samples/14d_brush/top/sb_vl4_rr${i}.flac`))] },
  brushstir: { secs: 1.6, sustain: true, layers: [hits(1, 'franken', seq(1, 4, (i) => `Samples/14d_brush/top/stir_dl2_rr${i}.wav`))] },

  handclap: { secs: 0.5, layers: [hits(1, 'vcsl', seq(1, 6, (i) => `${I}/Claps/Clap_rr${i}.wav`))] },
  fingersnap: { secs: 0.35, layers: [hits(1, 'body', [body('snap_l_rr1'), body('snap_r_rr1'), body('snap_l_rr2'), body('snap_r_rr2')])] },
  stomp: { secs: 0.45, layers: [1, 2].map((v) => hits(v / 2, 'body', [`stomp_l_vl${v}_rr1`, `stomp_r_vl${v}_rr1`, `stomp_l_vl${v}_rr2`, `stomp_r_vl${v}_rr2`].map(body))) },
  realshaker: { secs: 0.3, layers: [hits(1, 'drums', ['LShaker_Shake1D_rr1', 'LShaker_Shake1U_rr1', 'LShaker_Shake1D_rr2', 'LShaker_Shake1U_rr2'].map((n) => perc('shaker', n)))] },
  tambourine: { secs: 0.6, layers: [hits(1, 'drums', seq(1, 4, (i) => perc('tambourine', `Tamb1_Shake_rr${i}`)))] },
  cowbell: { secs: 0.6, layers: [1, 3].map((v, i) => hits(i ? 1 : 0.55, 'drums', seq(1, 4, (k) => perc('cowbell', `Cowbell1_Normal_v${v}_rr${k}`)))) },
  claves: { secs: 0.3, layers: [hits(1, 'drums', seq(1, 4, (k) => perc('claves', `Claves1_Hit_v2_rr${k}`)))] },
  woodblock: { secs: 0.3, layers: [hits(1, 'drums', seq(1, 4, (i) => `Samples/perc/oh/woodblock/woodblock_hi_vl1_rr${i}.wav`))] },
  bongo: { secs: 0.4, layers: [1, 3].map((v, i) => hits(i ? 1 : 0.55, 'drums', seq(1, 4, (k) => perc('bongoh', `BongoH_Hit1_v${v}_rr${k}`)))) },
  realconga: { secs: 0.6, layers: ['1_50', '51_100', '101_127'].map((v, i) => hits([0.4, 0.75, 1][i], 'drums', seq(1, 4, (k) => perc('conga', `Conga_22_HitN_${v}_rr${k}`)))) },
  bobobo: { secs: 0.8, layers: [hits(0.55, 'gogo', seq(1, 4, (i) => `Samples/bobobo/bobobo_bass_vl3_rr${i}.wav`)), hits(1, 'gogo', seq(1, 4, (i) => `Samples/bobobo/bobobo_treble_s_vl3_rr${i}.wav`))] },
  slitdrum: { secs: 0.8, layers: [['mp', 0.55], ['ff', 1]].map(([v, to]) => hits(to, 'vsco', seq(1, 4, (i) => `VSCO 1 Percussion/varWood/log_drum/slitdrum1_${v}_${i}.wav`))) },
};

// ---------- fetching and decoding ----------
const rawUrl = (repo, path) => `https://raw.githubusercontent.com/${REPOS[repo][0]}/${REPOS[repo][1]}/${path.split('/').map(encodeURIComponent).join('/')}`;
const cached = (repo, path) => join(CACHE, REPOS[repo][0].split('/')[1], path);
async function fetchFile(repo, path) {
  const to = cached(repo, path);
  if (existsSync(to) && statSync(to).size > 200) return;
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(rawUrl(repo, path));
      if (!r.ok) throw Object.assign(new Error(`${r.status}`), { fatal: r.status === 404 });
      mkdirSync(dirname(to), { recursive: true }); writeFileSync(`${to}.part`, Buffer.from(await r.arrayBuffer())); renameSync(`${to}.part`, to);
      return;
    } catch (e) { if (e.fatal || attempt > 3) throw new Error(`Could not fetch ${REPOS[repo][0]}/${path}: ${e.message}`); }
  }
}
const pool = async (list, size, f) => { let i = 0; const errors = []; await Promise.all(Array.from({ length: size }, async () => { while (i < list.length) { const item = list[i++]; try { await f(item); } catch (e) { errors.push(e.message); } } })); if (errors.length) throw new Error(errors.join('\n')); };
/** One file as mono floats at RATE. Two channels are averaged, unless they disagree so much that averaging would hollow the sound out. */
async function decode(file) {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', `file:${file}`, '-t', '12', '-ac', '2', '-af', `aresample=${RATE}:filter_size=64`, '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  const f = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength)), n = f.length >> 1, y = new Float32Array(n);
  let ll = 0, rr_ = 0, lr = 0; for (let i = 0; i < n; i++) { ll += f[2 * i] ** 2; rr_ += f[2 * i + 1] ** 2; lr += f[2 * i] * f[2 * i + 1]; }
  const together = lr / (Math.sqrt(ll * rr_) || 1) > 0.35;
  for (let i = 0; i < n; i++) y[i] = together ? (f[2 * i] + f[2 * i + 1]) / 2 : f[2 * i + (rr_ > ll ? 1 : 0)];
  return y;
}

// ---------- shaping one recording ----------
const MS = Math.round(RATE / 1000);
const energies = (y, size, hop = size) => { const out = []; for (let i = 0; i + size <= y.length; i += hop) { let s = 0; for (let j = i; j < i + size; j++) s += y[j] * y[j]; out.push(s / size); } return out; };
const loudness = (y) => Math.sqrt(Math.max(1e-12, ...energies(y, Math.min(y.length, RATE * 0.4 | 0), RATE * 0.05 | 0)));
function highpass(y) { const c = Math.exp((-2 * Math.PI * 18) / RATE); let last = 0, out = 0; for (let i = 0; i < y.length; i++) { out = c * (out + y[i] - last); last = y[i]; y[i] = out; } return y; }
/** Cuts what comes before the sound, so it is heard within a couple of milliseconds. */
function trimStart(y) {
  const e = energies(y.subarray(0, RATE * 4), MS), top = Math.max(...e), first = e.findIndex((x) => x > top * 10 ** -1.7);
  const out = y.slice(Math.max(0, first * MS - MS));
  for (let i = 0; i < MS && first > 0; i++) out[i] *= i / MS;
  return out;
}
function oneShot(y, secs, fadeShare) {
  const e = energies(y, MS * 10), top = Math.max(...e); let last = e.length - 1; while (last > 0 && e[last] < top * 10 ** -5.2) last--;
  const out = y.slice(0, Math.min(y.length, Math.round(secs * RATE), (last + 2) * MS * 10)), fade = Math.max(MS * 8, Math.round(out.length * fadeShare));
  for (let i = 0; i < fade && i < out.length; i++) out[out.length - 1 - i] *= Math.sin((Math.PI / 2) * (i / fade)) ** 2;
  return out;
}
/** Picks two places that look alike, evens out the level between them and blends the run-up to the end into the run-up to the start. */
function makeLoop(y, secs, noisy) {
  const end = Math.min(y.length - 1, Math.round(secs * RATE)), x = y.slice(0, end);
  const aMin = Math.min(Math.round(0.55 * RATE), end >> 1), shortest = Math.min(Math.round(0.9 * RATE), end - aMin - 1);
  // level out slow swells and fades across the part that goes round
  const hop = MS * 50, size = MS * 160, rms = [];
  for (let i = 0; i <= Math.ceil(end / hop); i++) { let s = 0, n = 0; for (let j = Math.max(0, i * hop - size / 2); j < Math.min(end, i * hop + size / 2); j++) { s += x[j] * x[j]; n++; } rms.push(Math.sqrt(s / (n || 1))); }
  const sorted = rms.slice(Math.floor(aMin / hop)).sort((a, b) => a - b), goal = sorted[sorted.length >> 1], rampFrom = aMin - Math.round(0.3 * RATE);
  for (let i = Math.max(0, rampFrom); i < end; i++) {
    const p = i / hop, k = p | 0, level = rms[k] + (rms[Math.min(k + 1, rms.length - 1)] - rms[k]) * (p - k), gain = Math.min(1.8, Math.max(0.55, goal / (level || goal))), w = Math.min(1, (i - rampFrom) / (aMin - rampFrom));
    x[i] *= 1 + (gain - 1) * w;
  }
  const W = 1500, power = (i) => { let s = 0; for (let j = i - W; j < i; j++) s += x[j] * x[j]; return s; };
  const like = (a, b) => { let ab = 0, aa = 0, bb = 0; for (let j = 1; j <= W; j++) { const p = x[a - j], q = x[b - j]; ab += p * q; aa += p * p; bb += q * q; } return ab / (Math.sqrt(aa * bb) || 1); };
  let best = -9, from = aMin;
  const pb = power(end);
  for (let a = aMin; a <= end - shortest; a++) { const c = like(a, end); if (c > best - 0.05) { const score = c - 0.15 * Math.abs(Math.log((power(a) || 1e-12) / (pb || 1e-12))); if (score > best) { best = score; from = a; } } }
  const fade = Math.min(Math.round((noisy ? 0.4 : 0.3) * RATE), from, (end - from) >> 1), rho = Math.max(0, Math.min(1, like(from, end)));
  const src = x.slice();
  for (let i = 0; i < fade; i++) {
    const t = (i + 1) / fade, a = 1 - t, norm = Math.sqrt(a * a + t * t + 2 * a * t * rho);
    x[end - fade + i] = (src[end - fade + i] * a + src[from - fade + i] * t) / norm;
  }
  return { y: x, loop: [from, end] };
}

// ---------- what note is it ----------
/** A first guess over a wide range (difference method), so that a wrong octave cannot slip through. */
function roughPitch(y, at) {
  const from = Math.min(at, Math.max(0, y.length - 6000)), W = Math.min(6000, y.length - from - 1800), top = Math.min(1800, y.length - from - W - 1), d = new Float64Array(top + 1);
  let sum = 0; const n = new Float64Array(top + 1); n[0] = 1;
  for (let lag = 1; lag <= top; lag++) { let s = 0; for (let i = from; i < from + W; i++) { const q = y[i] - y[i + lag]; s += q * q; } d[lag] = s; sum += s; n[lag] = (s * lag) / (sum || 1); }
  let lag = 9; while (lag < top && n[lag] > 0.15) lag++;
  if (lag >= top) { lag = 9; for (let k = 10; k < top; k++) if (n[k] < n[lag]) lag = k; } else while (lag + 1 < top && n[lag + 1] < n[lag]) lag++;
  const a = d[lag - 1], b = d[lag], c = d[lag + 1] ?? b;
  return RATE / (lag + (a - c) / (2 * (a - 2 * b + c) || 1));
}
const power = (y, f, from, len) => { let a = 0, b = 0; const w = (2 * Math.PI * f) / RATE; for (let i = 0; i < len; i++) { const x = y[from + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / len)); a += x * Math.cos(w * i); b += x * Math.sin(w * i); } return a * a + b * b; };
const scale = 48000 / RATE; // measure.pitch() counts in 48 kHz samples; this tells it about ours
/** Fine pitch near a guess, using whichever of the first three partials is strong, as the median of several looks. */
export function finePitch(y, near) {
  const from = Math.min(Math.round(0.08 * RATE), y.length >> 3), len = Math.min(Math.round(0.45 * RATE), y.length - from - 1);
  const strength = [1, 2, 3].map((k) => power(y, pitch({ L: y }, near * k * scale, { from: from / 48000, secs: len / 48000 }) / scale, from, len)), top = Math.max(...strength);
  const k = strength[0] > top * 0.08 ? 1 : strength.indexOf(top) + 1, found = [];
  for (let i = from; i === from || (i + len < Math.min(y.length, 2 * RATE) && found.length < 7); i += Math.round(0.2 * RATE)) found.push(pitch({ L: y }, near * k * scale, { from: i / 48000, secs: len / 48000 }) / scale / k);
  found.sort((a, b) => a - b);
  return { hz: (found[(found.length - 1) >> 1] + found[found.length >> 1]) / 2, partial: k };
}

// ---------- the stereo path, for hq recipes. A recording is a list of channels of equal length ----------
/** The file as it is: one or two channels of floats at RATE. */
async function decodeAll(file) {
  const probe = await run('ffprobe', ['-v', 'error', '-protocol_whitelist', 'file,pipe', '-show_entries', 'stream=channels', '-of', 'csv=p=0', `file:${file}`]);
  const count = Math.min(2, parseInt(probe.stdout, 10) || 1);
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-nostdin', '-protocol_whitelist', 'file,pipe', '-i', `file:${file}`, '-t', '14', '-ac', String(count), '-af', `aresample=${RATE}:filter_size=64`, '-f', 'f32le', '-'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
  const f = new Float32Array(stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.byteLength)), n = Math.floor(f.length / count);
  return Array.from({ length: count }, (_, c) => { const y = new Float32Array(n); for (let i = 0; i < n; i++) y[i] = f[count * i + c]; return y; });
}
/** Power of all channels together, in windows of `size` every `hop` samples. */
const envelope = (ch, size, hop) => { const out = []; for (let i = 0; i + size <= ch[0].length; i += hop) { let s = 0; for (const y of ch) for (let j = i; j < i + size; j++) s += y[j] * y[j]; out.push(s / size / ch.length); } return out; };
const loudestChannel = (ch) => ch.reduce((a, b) => (b.reduce((s, x) => s + x * x, 0) > a.reduce((s, x) => s + x * x, 0) ? b : a));
/** trimStart for several channels: all lose the same amount. */
function trimBoth(ch) {
  const e = envelope(ch.map((y) => y.subarray(0, RATE * 4)), MS, MS), top = Math.max(...e), first = e.findIndex((x) => x > top * 10 ** -1.7), cut = Math.max(0, first * MS - MS);
  return ch.map((y) => { const out = y.slice(cut); for (let i = 0; i < MS && first > 0; i++) out[i] *= i / MS; return out; });
}
/** The lowest of these rates that loses less than -62 dB of the energy (give it the brightest part: the attack of a struck note).
 * From C3 up never under 32000: energy is mostly the fundamental, and what looks like nothing next to it is the air of the instrument. */
function pickRate(ch, root) {
  const N = 4096, power = new Float64Array(N / 2);
  for (const y of ch) for (let i = 0; i + N <= y.length; i += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N); for (let k = 0; k < N; k++) re[k] = y[i + k] * (0.5 - 0.5 * Math.cos((2 * Math.PI * k) / N));
    fft(re, im); for (let k = 1; k < N / 2; k++) power[k] += re[k] ** 2 + im[k] ** 2;
  }
  const all = power.reduce((s, x) => s + x, 0);
  for (const rate of root < 48 ? [22050, 32000] : [32000]) { let over = 0; for (let k = Math.ceil((0.45 * rate * N) / RATE); k < N / 2; k++) over += power[k]; if (over < all * 10 ** -6.2) return rate; }
  return RATE;
}
const atRate = (ch, rate) => (rate === RATE ? ch : ch.map((y) => resample(new Float32Array(Math.floor((y.length * rate) / RATE)), Int16Array.from(y, (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)), { step: RATE / rate, gain: 32768 / 32767 })));
/** A struck or plucked note: kept until it has died away or `secs` pass, with a soft end. */
function ringOut(ch, secs, rate) {
  const hop = Math.round(rate / 100), e = envelope(ch, hop, hop), top = Math.max(...e); let last = e.length - 1; while (last > 0 && e[last] < top * 10 ** -5.4) last--;
  const n = Math.min(ch[0].length, Math.round(secs * rate), (last + 2) * hop), fade = Math.round(Math.min(n * 0.25, 1.4 * rate));
  return { ch: ch.map((y) => { const out = y.slice(0, n); for (let i = 0; i < fade; i++) out[n - 1 - i] *= Math.sin((Math.PI / 2) * (i / fade)) ** 2; return out; }), loop: null };
}
/** Where a held note has settled and where the player starts to let go, in samples. */
function steadyPart(ch, rate) {
  const hop = Math.round(rate / 20), e = envelope(ch, hop * 4, hop), body = e.slice(Math.floor(e.length * 0.15), Math.ceil(e.length * 0.75)).sort((a, b) => a - b), mid = body[body.length >> 1];
  let first = e.findIndex((x) => x > mid * 10 ** -0.25), last = e.length - 1; while (last > 0 && e[last] < mid * 10 ** -0.4) last--;
  return { from: Math.max(Math.round(0.45 * rate), first * hop + Math.round(0.25 * rate)), to: Math.min(ch[0].length - 1, last * hop + hop * 2), mid };
}
/** Level of the sound around each point, smoothed. circle: [a, b] reads that stretch as going round. */
function levels(ch, rate, a, b, circular) {
  const hop = Math.round(rate / 50), size = Math.round(rate * 0.2), out = [];
  for (let c = a; c < b + hop; c += hop) {
    let s = 0, n = 0;
    for (let j = c - size / 2; j < c + size / 2; j++) {
      let k = Math.floor(j); if (circular) k = a + ((((k - a) % (b - a)) + (b - a)) % (b - a)); else if (k < 0 || k >= ch[0].length) continue;
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (j - c + size / 2)) / size); for (const y of ch) s += w * y[k] * y[k]; n += w;
    }
    out.push(Math.sqrt(s / (n || 1) / ch.length));
  }
  return { at: (i) => { const p = (i - a) / hop, k = Math.max(0, Math.min(out.length - 2, p | 0)); return out[k] + (out[k + 1] - out[k]) * Math.max(0, Math.min(1, p - k)); }, all: out };
}
/** A long loop: level evened out, the two ends chosen to look alike, blended, and evened out again going round. */
function longLoop(ch, target, rate) {
  const { from: settled, to } = steadyPart(ch, rate), shortest = Math.min(Math.round(Math.min(3, target) * rate), to - settled - Math.round(0.3 * rate));
  if (shortest < 1.2 * rate) throw new Error(`only ${((to - settled) / rate).toFixed(2)} s of steady sound`);
  const stop = Math.min(to, settled + Math.round((target + 0.35) * rate)), x = ch.map((y) => y.slice(0, to));
  const before = levels(x, rate, settled, stop, false), sorted = [...before.all].sort((p, q) => p - q), goal = sorted[sorted.length >> 1], ramp = Math.min(settled, Math.round(0.3 * rate));
  const gains = new Float32Array(to).fill(1);
  for (let i = settled - ramp; i < to; i++) { const g = Math.min(1.7, Math.max(0.6, goal / (before.at(Math.min(stop, Math.max(settled, i))) || goal))), w = Math.min(1, (i - (settled - ramp)) / (ramp || 1)); gains[i] = 1 + (g - 1) * w; }
  for (const y of x) for (let i = 0; i < to; i++) y[i] *= gains[i];
  const W = Math.round(0.045 * rate), like = (a, b) => { let ab = 0, aa = 0, bb = 0; for (const y of x) for (let j = 1; j <= W; j++) { const p = y[a - j], q = y[b - j]; ab += p * q; aa += p * p; bb += q * q; } return ab / (Math.sqrt(aa * bb) || 1); };
  let best = -9, from = settled, end = stop;
  for (let b = stop; b > stop - 0.25 * rate && b - shortest >= settled; b -= Math.round(rate / 90)) for (let a = settled; a <= b - shortest; a++) {
    let quick = 0, na = 0, nb = 0; for (let j = 1; j <= W; j += 7) { const p = x[0][a - j], q = x[0][b - j]; quick += p * q; na += p * p; nb += q * q; }
    if (quick / (Math.sqrt(na * nb) || 1) < best - 0.15) continue;
    const score = like(a, b) + 0.04 * ((b - a) / rate / target); if (score > best) { best = score; from = a; end = b; }
  }
  const fade = Math.min(Math.round(0.45 * rate), from, (end - from) >> 1), rho = Math.max(0, Math.min(1, like(from, end))), src = x.map((y) => y.slice());
  x.forEach((y, c) => { for (let i = 0; i < fade; i++) { const t = (i + 1) / fade, a = 1 - t, norm = Math.sqrt(a * a + t * t + 2 * a * t * rho); y[end - fade + i] = (src[c][end - fade + i] * a + src[c][from - fade + i] * t) / norm; } });
  // what is left of any swell, measured as the loop will be heard: going round
  const round = levels(x, rate, from, end, true), level = round.all.reduce((s, v) => s + v, 0) / round.all.length, fix = (i) => Math.min(1.3, Math.max(0.77, level / (round.at(i) || level)));
  const lead = Math.min(from, Math.round(0.25 * rate)), out = x.map((y) => y.slice(0, end));
  for (const y of out) { for (let i = from - lead; i < from; i++) y[i] *= 1 + (fix(from) - 1) * ((i - from + lead) / lead); for (let i = from; i < end; i++) y[i] *= fix(i); }
  return { ch: out, loop: [from, end], alike: rho };
}
/** Pitch of a recording: for a loop, the middle of many looks across it. */
function pitchOf(shaped, near, rate) {
  const y = loudestChannel(shaped.ch), up = 48000 / rate, [a, b] = shaped.loop ?? [Math.round(0.08 * rate), Math.min(y.length - 1, 2 * rate)];
  const len = Math.min(Math.round(0.5 * rate), b - a - 1), hz = (f, i, k) => pitch({ L: y }, f * k * up, { from: i / 48000, secs: len / 48000 }) / up / k;
  const strength = [1, 2, 3].map((k) => { const f = hz(near, a, k) * k; let p = 0, q = 0; const w = (2 * Math.PI * f) / rate; for (let i = 0; i < len; i++) { const v = y[a + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / len)); p += v * Math.cos(w * i); q += v * Math.sin(w * i); } return p * p + q * q; });
  const top = Math.max(...strength), k = strength[0] > top * 0.08 ? 1 : strength.indexOf(top) + 1, found = [];
  for (let i = a; i === a || (i + len <= b && found.length < 9); i += Math.max(Math.round(0.2 * rate), Math.floor((b - a - len) / 8))) found.push(hz(near, i, k));
  found.sort((p, q) => p - q);
  return { hz: (found[(found.length - 1) >> 1] + found[found.length >> 1]) / 2, partial: k };
}
async function buildStereo(name) {
  const spec = SPEC[name], layers = [];
  for (const layer of spec.layers) {
    const list = [];
    for (const file of layer.files) {
      let best = null;
      for (const path of file.either ?? [file.paths[0]]) {
        const ch = trimBoth((await decodeAll(cached(file.repo, path))).map(highpass)), holds = spec.sustain ? (({ from, to }) => to - from)(steadyPart(ch, RATE)) : 0;
        if (!best || holds > best.holds) best = { file, path, ch, holds };
      }
      best.rough = roughPitch(loudestChannel(best.ch), Math.round(0.15 * RATE));
      list.push(best);
    }
    layers.push({ to: layer.to, list });
  }
  const votes = {};
  for (const { list } of layers) for (const x of list) { const k = Math.round((69 + 12 * Math.log2(x.rough / 440) - midiOf(x.file.name)) / 12); votes[k] = (votes[k] || 0) + 1; }
  const octave = +Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0];
  const zones = [], chunks = [], doubts = [], notesOut = []; let offset = 0, vlo = 0;
  for (const [li, { to, list }] of layers.entries()) {
    for (const x of list) {
      const root = midiOf(x.file.name) + 12 * octave, rate = pickRate(spec.sustain ? x.ch : x.ch.map((y) => y.subarray(0, RATE * 0.6)), root), ch = atRate(x.ch, rate);
      const reg = Math.min(1.12, Math.max(0.35, 2 ** ((60 - root) / 32)));
      let shaped;
      try { shaped = spec.sustain ? longLoop(ch, spec.loop, rate) : ringOut(ch, spec.secs * reg, rate); } catch (e) { throw new Error(`${name} ${x.path}: ${e.message}`); }
      const off = 12 * Math.log2(x.rough / concert(root)), found = pitchOf(shaped, Math.abs(off) < 0.8 ? x.rough : concert(root), rate), cents = 1200 * Math.log2(found.hz / concert(root));
      if (Math.abs(off) > 0.8 || Math.abs(cents) > 60) doubts.push(`${x.path}: name says ${root}, rough ${(root + off).toFixed(2)}, fine ${cents.toFixed(1)} cents (partial ${found.partial})`);
      let peak = 0; for (const y of shaped.ch) for (const v of y) peak = Math.max(peak, Math.abs(v));
      const frames = shaped.ch[0].length, count = shaped.ch.length, pcm = new Int16Array(frames * count);
      shaped.ch.forEach((y, c) => { for (let i = 0; i < frames; i++) pcm[i * count + c] = Math.round((y[i] / peak) * 32000); });
      const level = Math.sqrt(Math.max(1e-12, ...envelope(shaped.ch, Math.min(frames, rate * 0.4 | 0), rate * 0.05 | 0))) / peak;
      zones.push({ root, vlo, vhi: to, take: 0, offset, length: frames, ...(count === 2 ? { channels: 2 } : {}), ...(rate === RATE ? {} : { rate }), loop: shaped.loop, cents: +cents.toFixed(2), partial: found.partial, level, under: (layers.length - 1 - li) * 2.5 });
      if (shaped.loop) notesOut.push({ loop: (shaped.loop[1] - shaped.loop[0]) / rate, alike: shaped.alike });
      chunks.push(pcm); offset += pcm.length;
    }
    vlo = to;
  }
  // every root plays equally loud in a layer, and each softer layer 2.5 dB under the one above
  const wants = zones.map((z) => z.level * 0.95 * 10 ** (z.under / 20)).sort((a, b) => a - b), target = Math.min(TARGET, wants[Math.floor(wants.length * 0.1)]);
  for (const z of zones) { z.gain = +((target * 10 ** (-z.under / 20) / z.level) * (32767 / 32000)).toFixed(4); delete z.level; delete z.under; }
  for (const v of new Set(zones.map((z) => z.vhi))) {
    const row = zones.filter((z) => z.vhi === v), roots = row.map((z) => z.root).sort((a, b) => a - b);
    for (const z of row) { const i = roots.indexOf(z.root); z.lo = i ? Math.floor((roots[i - 1] + z.root) / 2) + 1 : 0; z.hi = i < roots.length - 1 ? Math.floor((z.root + roots[i + 1]) / 2) : 127; }
  }
  const bytes = new Uint8Array(offset * 2); let at = 0; for (const c of chunks) { bytes.set(new Uint8Array(c.buffer), at); at += c.byteLength; }
  writeFileSync(join(OUT, `${name}.bin`), bytes);
  const sources = layers.flatMap(({ list }) => list.map(({ file, path }) => ({ repo: `github.com/${REPOS[file.repo][0]}`, commit: REPOS[file.repo][1], path, license: 'CC0-1.0' })));
  if (notesOut.length) console.log(`   ${name}: loops ${Math.min(...notesOut.map((x) => x.loop)).toFixed(2)} to ${Math.max(...notesOut.map((x) => x.loop)).toFixed(2)} s, ends alike ${Math.min(...notesOut.map((x) => x.alike)).toFixed(2)} at worst`);
  return { entry: { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), zones }, sources: { file: `${name}.bin`, instrument: name, license: 'CC0-1.0', sources }, doubts, octave };
}

// ---------- building ----------
const concert = (n) => 440 * 2 ** ((n - 69) / 12), PERCUSSIVE = (name) => SAMPLED[name].drum;
const TARGET = 10 ** (-17 / 20);
async function build(name) {
  const spec = SPEC[name], tuned = !PERCUSSIVE(name), layers = [];
  for (const layer of spec.layers) {
    const list = [];
    for (const file of layer.files) {
      const parts = [];
      for (const p of file.paths) parts.push(await decode(cached(file.repo, p)));
      let y = parts[0];
      if (parts.length > 1) { y = new Float32Array(Math.max(...parts.map((p) => p.length))); parts.forEach((p, k) => p.forEach((v, i) => { y[i] += v * (k ? 0.6 : 1); })); }
      list.push({ file, y: trimStart(highpass(y)) });
    }
    layers.push({ to: layer.to, list });
  }
  // note names are written an octave apart by different people: the recordings say which way this set counts
  let octave = 0;
  if (tuned) {
    const votes = {};
    for (const { list } of layers) for (const x of list) { x.rough = roughPitch(x.y, Math.round(0.15 * RATE)); const k = Math.round((69 + 12 * Math.log2(x.rough / 440) - midiOf(x.file.name)) / 12); votes[k] = (votes[k] || 0) + 1; }
    octave = +Object.entries(votes).sort((a, b) => b[1] - a[1])[0][0];
  }
  const zones = [], chunks = [], doubts = []; let offset = 0, floor = 0;
  const sameRange = new Map(); // layers that share a force range pool their takes
  for (let li = 0; li < layers.length; li++) {
    const layer = layers[li], { to, list } = layer, vlo = li && layers[li - 1].to === to ? sameRange.get(to) : floor;
    sameRange.set(to, vlo); floor = to;
    for (let take = 0; take < list.length; take++) {
      const x = list[take];
      let root = 60, cents = 0, partial = 1;
      if (tuned) {
        root = midiOf(x.file.name) + 12 * octave;
        const off = 12 * Math.log2(x.rough / concert(root)), found = finePitch(x.y, Math.abs(off) < 0.8 ? x.rough : concert(root));
        cents = 1200 * Math.log2(found.hz / concert(root)); partial = found.partial;
        if (Math.abs(off - Math.round(off / 12) * 12) > 0.8 || Math.abs(off) > 0.8 || Math.abs(cents) > 60) doubts.push(`${x.file.paths[0]}: name says ${root}, rough ${(root + off).toFixed(2)}, fine ${cents.toFixed(1)} cents (partial ${partial})`);
      }
      const reg = Math.min(1.9, Math.max(0.5, 2 ** ((60 - root) / 32))), soft = tuned && li < layers.length - 1 && layer.to < 1 ? 0.75 : 1, secs = spec.secs * soft * (tuned && !spec.sustain ? reg : 1);
      const shaped = spec.sustain ? makeLoop(x.y, secs, !tuned) : { y: oneShot(x.y, secs, tuned ? 0.45 : 0.3), loop: null };
      const { y, loop } = shaped;
      let peak = 0; for (const v of y) peak = Math.max(peak, Math.abs(v));
      const pcm = new Int16Array(y.length); for (let i = 0; i < y.length; i++) pcm[i] = Math.round((y[i] / peak) * 32000);
      zones.push({ root, vlo, vhi: to, take, offset, length: pcm.length, loop, cents: +cents.toFixed(2), partial, level: loudness(y) / peak, octaveOfName: octave });
      chunks.push(pcm); offset += pcm.length;
    }
  }
  // loudness: every recording of the top layer comes out equally loud, softer layers a little under
  const tops = [...new Set(zones.map((z) => z.vhi))].sort((a, b) => b - a);
  for (const z of zones) { const under = tops.indexOf(z.vhi) * 3.5, want = TARGET * 10 ** (-under / 20); z.gain = +Math.min(want / z.level, 0.89) * (32767 / 32000); z.gain = +z.gain.toFixed(4); delete z.level; delete z.octaveOfName; }
  // which keys each recording plays: halfway to its neighbours
  for (const v of new Set(zones.map((z) => z.vhi))) {
    const row = zones.filter((z) => z.vhi === v), roots = [...new Set(row.map((z) => z.root))].sort((a, b) => a - b);
    for (const z of row) { if (!tuned) { z.lo = 0; z.hi = 127; continue; } const i = roots.indexOf(z.root); z.lo = i ? Math.floor((roots[i - 1] + z.root) / 2) + 1 : 0; z.hi = i < roots.length - 1 ? Math.floor((z.root + roots[i + 1]) / 2) : 127; }
  }
  if (!tuned) { const count = new Map(); for (const z of zones) { z.take = count.get(z.vhi) ?? 0; count.set(z.vhi, z.take + 1); } } else for (const z of zones) z.take = 0;
  zones.forEach((z) => { z.vlo = +z.vlo; });

  const bytes = new Uint8Array(offset * 2); let at = 0; for (const c of chunks) { bytes.set(new Uint8Array(c.buffer), at); at += c.byteLength; }
  writeFileSync(join(OUT, `${name}.bin`), bytes);
  const sources = layers.flatMap(({ list }) => list.flatMap(({ file }) => file.paths.map((path) => ({ repo: `github.com/${REPOS[file.repo][0]}`, commit: REPOS[file.repo][1], path, license: 'CC0-1.0' }))));
  return { entry: { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), zones }, sources: { file: `${name}.bin`, instrument: name, license: 'CC0-1.0', sources }, doubts, octave };
}

const names = Object.keys(SAMPLED).filter((n) => !ONLY.length || ONLY.includes(n));
for (const n of Object.keys(SAMPLED)) if (!SPEC[n]) throw new Error(`No recipe for ${n}`);
for (const n of Object.keys(SPEC)) if (!SAMPLED[n]) throw new Error(`${n} is not in src/samples.js`);
mkdirSync(OUT, { recursive: true });
const wanted = new Map(); for (const n of names) for (const l of SPEC[n].layers) for (const f of l.files) for (const p of f.either ?? f.paths) wanted.set(`${f.repo}\n${p}`, [f.repo, p]);
await pool([...wanted.values()], 6, ([repo, path]) => fetchFile(repo, path));
let downloaded = 0; for (const [repo, path] of wanted.values()) downloaded += statSync(cached(repo, path)).size;
console.log(`${wanted.size} source files, ${(downloaded / 1e6).toFixed(0)} MB, in ${CACHE}`);

const indexFile = join(OUT, 'index.json'), sourceFile = join(OUT, 'sources.json');
const index = ONLY.length && existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : { version: 1, rate: RATE, instruments: {} };
const listed = ONLY.length && existsSync(sourceFile) ? JSON.parse(readFileSync(sourceFile, 'utf8')).files : [];
const results = new Map();
await pool(names, 2, async (n) => { results.set(n, await (SPEC[n].hq ? buildStereo : build)(n)); });
for (const n of names) {
  const r = results.get(n); index.instruments[n] = r.entry;
  const i = listed.findIndex((s) => s.instrument === n); if (i >= 0) listed[i] = r.sources; else listed.push(r.sources);
  console.log(`${n.padEnd(14)} ${(r.entry.bytes / 1e6).toFixed(2)} MB  ${r.entry.zones.length} zones${PERCUSSIVE(n) ? '' : `  octave ${r.octave}`}${r.doubts.map((d) => `\n   ? ${d}`).join('')}`);
}
writeFileSync(indexFile, JSON.stringify(index));
writeFileSync(sourceFile, JSON.stringify({ note: 'Every file in this folder comes from the sources below. All are CC0 1.0 Universal.', files: listed }, null, 1));
const repos = Object.values(REPOS).map(([repo, commit]) => `| github.com/${repo} | ${commit} | CC0 1.0 | ${listed.filter((f) => f.sources.some((s) => s.repo === `github.com/${repo}`)).map((f) => f.instrument).join(', ')} |`);
writeFileSync(join(OUT, 'SOURCES.md'), `# Where the recordings come from

Every recording in this folder is CC0 1.0 Universal (public domain dedication), checked in the LICENSE file of each repository at the commit below.
The exact original path of every file used is in sources.json. The recordings were trimmed, resampled, faded or looped and levelled by tools/build-samples.mjs.
${Object.keys(SPEC).filter((n) => SPEC[n].hq).join(', ')} keep the channels of the source (stereo where it is stereo) at 16000 to ${RATE} Hz, chosen for each recording. The others are mixed to mono at ${RATE} Hz.

| repository | commit | licence | used for |
| --- | --- | --- | --- |
${repos.join('\n')}
`);
const total = Object.values(index.instruments).reduce((s, e) => s + e.bytes, 0);
console.log(`pack: ${(total / 1e6).toFixed(1)} MB, ${Object.keys(index.instruments).length} instruments`);
if (total > BUDGET - 1e6) { console.log(`over the ${BUDGET / 1e6} MB budget`); process.exitCode = 1; }
for (const [n, e] of Object.entries(index.instruments)) if (e.bytes > FILE_LIMIT) { console.log(`${n} is over ${FILE_LIMIT / 1e6} MB`); process.exitCode = 1; }
