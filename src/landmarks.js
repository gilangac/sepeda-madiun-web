import * as THREE from 'three';
import { TAU, canvasTex, rng, noise, GeoBuf, polyFill } from './geo.js';
import { wetRoad, weather } from './surface.js';

/* Bangunan khas sekitar Alun-alun Madiun, dibuat mengikuti foto aslinya:
   Masjid Agung Baitul Hakim, Monas, patung Kolonel Marhadi, simpang selatan,
   tenda makanan Jalan Alun-Alun Timur, dan pendopo.
   Supaya ringan, semua gambar ada di satu tekstur bersama dan tiap tempat digabung menjadi satu-dua mesh. */

const MONAS = [2, -5], STATUE = [7, 67], TV = [-37.8, 91.02];
// jalur setapak melingkar di empat sudut alun-alun: pusat bundaran palem
const CORNER = { bd: [-77.1, 66.7], bl: [-76.4, -77.4], tl: [76.9, -76.2], tg: [77.3, 76.3] };
// pagar jalan masjid sejajar jalan; bangunannya sedikit serong mengikuti peta
const MO = [-97.6, 15], MF = [-.99675, -.0806], MG = [-.0806, .99675];
const M = (u, v) => [MO[0] + MF[0] * u + MG[0] * v, MO[1] + MF[1] * u + MG[1] * v];
const rect = (f, u0, u1, v0, v1) => [...f(u0, v0), ...f(u1, v0), ...f(u1, v1), ...f(u0, v1)];
const PEN = { x: -1, z: -74.7, x0: -37.6, x1: 35.6, z0: -79.4, z1: -70, cx0: -6.6, cx1: 4.6, cz0: -81.4, cz1: -61.6 };
const STALLS = [[-69, -44], [-40, -10], [0, 38], [42, 80]];

/* ---------- penyesuaian peta sebelum dunia dibangun ---------- */
export function prepLandmarks(map) {
  const by = n => map.buildings.find(b => (b.n || '').startsWith(n));
  const mosque = by('Masjid Agung Baitul Hakim'), pendopo = by('Pendopo alun-alun');
  if (!mosque || !pendopo) return null;
  const inX = (b, x0, x1, z0, z1) => { for (let i = 0; i < b.p.length; i += 2) if (b.p[i] < x0 || b.p[i] > x1 || b.p[i + 1] < z0 || b.p[i + 1] > z1) return false; return true; };
  const court = map.buildings.find(b => inX(b, 88, 97, -80, 92) && b.p[5] - b.p[1] > 100);
  // peta mencatat seluruh halaman masjid sebagai bangunan; di sini halaman dibuka dan hanya bangunannya yang padat
  const solid = (p, o = {}) => ({ p, h: 6, k: 'custom', c: .5, skip: 1, ...o });
  map.buildings = map.buildings.filter(b => b !== mosque && b !== pendopo && b !== court);
  map.buildings.push(solid(rect(M, 55, 106, -16, 16)), solid(rect(M, 49, 58.4, -15.2, -5.8)), solid(rect(M, 49, 58.4, 5.8, 15.2)), solid(rect(M, 55, 61, 15.8, 20.4)),
    solid([...pendopo.p], { open: 1 }), ...STALLS.map(([a, b]) => solid([91.3, a, 94.4, a, 94.4, b, 91.3, b], { open: 1 })));
  // jalan kembar di timur: dirampingkan sedikit supaya deretan tenda muat di antaranya
  for (const r of map.roads) if (r.n === 'Jalan Alun-Alun Timur') r.w = 6;
  // median Jalan Kolonel Marhadi diberi ruang; jalur keliling di barat taman digeser ke dalam pagar
  for (const r of map.roads) if (r.n === 'Jalan Kolonel Marhadi' && r.w === 11) r.w = 10;
  const loop = map.roads.find(r => r.t === 'pedestrian' && r.p.length === 10 && Math.abs(r.p[0] + 80.67) < .1 && Math.abs(r.p[1] - 34.85) < .1);
  if (loop) { const p = loop.p; loop.p = [p[0], p[1], -76.2, p[1], ...p.slice(2, 6), -76.2, p[7], -76.2, p[1]]; }
  // jalur melingkar Monas: ujung-ujung jalan setapak berada sekitar 15 m dari pusatnya
  const ends = [], near = (x, z) => Math.hypot(x - MONAS[0], z - MONAS[1]);
  const ring = map.roads.find(r => r.t === 'pedestrian' && r.p.every((_, i) => i % 2 || near(r.p[i], r.p[i + 1]) < 12));
  if (ring) {
    for (const r of map.roads) if (r !== ring && r.t === 'pedestrian') for (const i of [0, r.p.length - 2]) { const d = near(r.p[i], r.p[i + 1]); if (d > 12 && d < 21) ends.push([r.p[i], r.p[i + 1], Math.atan2(r.p[i + 1] - MONAS[1], r.p[i] - MONAS[0])]); }
    const pts = []; for (let k = 0; k < 20; k++) { const a = -Math.PI + (k + .5) / 20 * TAU; if (!ends.some(e => Math.abs(e[2] - a) < .2)) pts.push([MONAS[0] + Math.cos(a) * 15, MONAS[1] + Math.sin(a) * 15, a]); }
    pts.push(...ends); pts.sort((a, b) => a[2] - b[2]); pts.push(pts[0]); ring.p = pts.flatMap(q => [q[0], q[1]]);
  }
  // pohon yang berdiri di dalam bangunan baru disingkirkan, lalu ditambah deretan peneduh
  const zones = [[PEN.x0 - 4, PEN.x1 + 4, -84.5, -68], [-10, 8, -84, -57], [-9.5, 24, 54, 90], [-4, 12, 8, 54], [-97, -90, -6, 36], [-52, 4, 85, 99.5], [-81.5, -79.2, -72, 61], [79, 81.4, -72, 72], ...Object.values(CORNER).map(([x, z]) => [x - 6, x + 6, z - 6, z + 6])];
  const keep = ([x, z]) => near(x, z) > 18 && !zones.some(q => x > q[0] && x < q[1] && z > q[2] && z < q[3]);
  map.trees = map.trees.filter(keep);
  map.lamps = map.lamps.filter(([x, z]) => !(x > -52 && x < -20 && z > 85 && z < 98));   // jangan menutupi videotron
  for (let z = -62; z < 66; z += 11.5) if (Math.abs(z + 5) > 5 && !map.trees.some(t => Math.hypot(t[0] - 78, t[1] - z) < 6)) map.trees.push([78, z, 1]);
  // palem di tepi selatan taman dan di samping pendopo
  for (const [x, z, q] of [[-32, 77, 1], [-24, 77.4, .9], [-18, 72, 1.05], [-44, 71, 1], [-54, 70.4, .95], [-64, 69.4, 1], [38, 74.2, 1.05], [48, 74.4, .95], [56, 74, 1], [66, 74.4, .92],
    ...[-27, -21.5, -16, -10.5, -5].map((x, i) => [x, medZ(x), i % 2 ? .86 : .95]), ...Object.values(CORNER).map(([x, z]) => [x, z, 1.12]), [-46, -74, 1], [-50, -68, .9], [44, -74, 1], [-44, -61, .95], [48, -66, .9]]) map.trees.push([x, z, q, 2]);
  // lantai keras menutup rumput
  const disk = []; for (let k = 0; k < 24; k++) disk.push(MONAS[0] + Math.cos(k / 24 * TAU) * 13.4, MONAS[1] + Math.sin(k / 24 * TAU) * 13.4);
  const R = (x0, x1, z0, z1) => [x0, z0, x1, z0, x1, z1, x0, z1];
  for (const p of [disk, R(-2, 9.2, 17, 52.4), R(-5.2, 19.2, 51.6, 87), R(PEN.x0 - 1.4, PEN.x1 + 1.4, -83.6, PEN.z1 + 1.2), R(80.6, 85, -76.4, 81.4)]) map.areas.push({ t: 'paved', p });
  return { yellow: (x, z) => x > -110 && x < 112 && z > -98 && z < 130, rainbow: (x, z) => z > -86 && z < -81 && x > -44 && x < 42 };
}

// garis tengah median, di antara dua arah Jalan Kolonel Marhadi
const medZ = x => 90.98 + (x + 38) * .1755;

/* ---------- gambar bersama ---------- */
export const C = {
  W: [4, 4, 24, 24], FRIZ: [48, 0, 256, 40], BFRZ: [312, 0, 256, 40], MARB: [576, 0, 256, 40], FASC: [840, 0, 176, 40],
  DOME: [0, 48, 256, 256], TAN: [264, 48, 128, 256], BLUE: [400, 48, 128, 256], DOOR: [536, 48, 128, 256], ARCH: [672, 48, 128, 256], ZIG: [808, 48, 128, 256],
  SIGN: [0, 312, 320, 128], GATE: [328, 312, 448, 72], BANN: [328, 392, 448, 72], TOWR: [784, 312, 128, 256], PLAQ: [920, 312, 96, 96], WARN: [920, 416, 96, 96], GPAN: [920, 520, 96, 160],
  LED: [0, 448, 320, 160], FOOD: [328, 472, 448, 56], FOOD2: [328, 536, 448, 56], BILL: [0, 616, 384, 192], BILL2: [392, 616, 384, 192], FLOW: [0, 816, 256, 200], LEAF: [264, 816, 256, 200],
  CROSS: [528, 816, 96, 96], CREST: [632, 816, 96, 120], BATU: [736, 816, 256, 64],
};
const GOLD = '#c9992f', NAVY = '#12408c', CREAM = '#ece3cb';
function atlas(lite) {
  const N = lite ? 1024 : 2048, r = rng(404);
  const t = canvasTex(N, N, g => {
    g.scale(N / 1024, N / 1024); g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 1024);
    const cell = (k, f) => { const [x, y, w, h] = C[k]; g.save(); g.beginPath(); g.rect(x - 3, y - 3, w + 6, h + 6); g.clip(); g.translate(x, y); f(w, h); g.restore(); };
    const fill = (c, w, h) => { g.fillStyle = c; g.fillRect(-4, -4, w + 8, h + 8); };
    const text = (s, x, y, max, size, color, font = '"Arial Black", Impact, sans-serif') => { let z = size; do { g.font = `900 ${z}px ${font}`; z--; } while (g.measureText(s).width > max && z > 6); g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y); };
    const line = (c, lw, ...p) => { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); p.forEach((q, i) => g[i % 2 ? 'lineTo' : 'moveTo'](q[0], q[1])); g.stroke(); };
    // kubah: ubin biru muda dengan pita biru tua kembar yang saling menyilang
    cell('DOME', (w, h) => {
      fill('#a9dcf0', w, h);
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { g.fillStyle = `rgba(${r() > .5 ? '255,255,255' : '40,140,190'},${r() * .22})`; g.fillRect(x * 16, y * 16, 16, 16); }
      g.strokeStyle = 'rgba(40,100,140,.35)'; g.lineWidth = 1; for (let k = 0; k <= 16; k++) { g.beginPath(); g.moveTo(k * 16, 0); g.lineTo(k * 16, h); g.moveTo(0, k * 16); g.lineTo(w, k * 16); g.stroke(); }
      for (const s of [1, -1]) for (let k = -4; k < 5; k++) for (const [o, lw] of [[0, 13], [22, 6]]) { const x = k * w / 2 + o; line(NAVY, lw, [x, s > 0 ? 0 : h], [x + w, s > 0 ? h : 0]); }
    });
    const lattice = (w, h, base, ink, ink2) => {
      fill(base, w, h); const s = 32;
      for (let y = 0; y < h; y += s) for (let x = 0; x < w; x += s) {
        g.strokeStyle = ink; g.lineWidth = 3; g.strokeRect(x + 7, y + 7, 18, 18);
        g.save(); g.translate(x + 16, y + 16); g.rotate(Math.PI / 4); g.strokeRect(-9, -9, 18, 18); g.restore();
        line(ink, 2, [x, y + 16], [x + 7, y + 16], [x + 25, y + 16], [x + s, y + 16], [x + 16, y], [x + 16, y + 7], [x + 16, y + 25], [x + 16, y + s]);
        g.fillStyle = ink2; g.fillRect(x + 13, y + 13, 6, 6);
      }
    };
    cell('TAN', (w, h) => { lattice(w, h, '#8d8c93', '#d5c193', '#5a6f9e'); g.strokeStyle = '#e8dcbb'; g.lineWidth = 7; g.strokeRect(5, 5, w - 10, h - 10); });
    cell('BLUE', (w, h) => { lattice(w, h, '#3f67ad', '#b9c6dd', '#e6d7a8'); g.strokeStyle = '#f0e8d2'; g.lineWidth = 8; g.strokeRect(5, 5, w - 10, h - 10); });
    const onion = (cx, y0, y1, hw) => { const c = y1 + hw * 1.5; g.beginPath(); g.moveTo(cx - hw * .8, y0); g.lineTo(cx - hw * .8, c); g.bezierCurveTo(cx - hw * 1.35, c - hw * .7, cx - hw * .5, y1 + hw * .35, cx, y1); g.bezierCurveTo(cx + hw * .5, y1 + hw * .35, cx + hw * 1.35, c - hw * .7, cx + hw * .8, c); g.lineTo(cx + hw * .8, y0); g.closePath(); };
    const arch = (w, h, top) => {
      lattice(w, h, '#3f67ad', '#b9c6dd', '#e6d7a8');
      onion(w / 2, h + 5, top, w * .42); g.fillStyle = '#f3ecd8'; g.fill(); g.strokeStyle = GOLD; g.lineWidth = 3; g.stroke();
      onion(w / 2, h + 5, top + 16, w * .32); g.fillStyle = '#1b1f26'; g.fill();
      g.strokeStyle = '#b89a55'; g.lineWidth = 2.5; const cy = top + 58; for (const q of [23, 15, 7]) { g.beginPath(); g.arc(w / 2, cy, q, 0, TAU); g.stroke(); } for (let k = 0; k < 8; k++) line('#b89a55', 2, [w / 2, cy], [w / 2 + Math.cos(k * TAU / 8) * 23, cy + Math.sin(k * TAU / 8) * 23]);
      line('#b89a55', 4, [w * .24, top + 92], [w * .76, top + 92]);
      const gr = g.createLinearGradient(0, h * .5, 0, h); gr.addColorStop(0, 'rgba(70,82,95,.55)'); gr.addColorStop(1, 'rgba(10,10,12,.2)'); g.fillStyle = gr; g.fillRect(w * .27, top + 95, w * .46, h);
      line('#0d0f12', 3, [w / 2, top + 95], [w / 2, h]);
    };
    cell('DOOR', (w, h) => arch(w, h, 40)); cell('ARCH', (w, h) => arch(w, h, 14));
    const frieze = (w, h, a, b) => { fill(a, w, h); g.strokeStyle = b; g.lineWidth = 4; for (let x = 0; x < w; x += 32) { g.strokeRect(x + 5, 11, 22, 18); g.beginPath(); g.arc(x, 20, 9, 0, TAU); g.arc(x + 32, 20, 9, 0, TAU); g.stroke(); } g.fillStyle = b; g.fillRect(-4, 0, w + 8, 4); g.fillRect(-4, h - 4, w + 8, 4); };
    cell('FRIZ', (w, h) => frieze(w, h, '#7a5c22', '#e8cf92')); cell('BFRZ', (w, h) => frieze(w, h, '#17171a', '#d0a43c'));
    cell('MARB', (w, h) => { fill('#3f7fa6', w, h); for (let i = 0; i < 46; i++) { g.strokeStyle = r() > .4 ? `rgba(240,248,252,${.35 + r() * .6})` : 'rgba(20,60,95,.6)'; g.lineWidth = 1 + r() * 5; const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 20, y - 14 + r() * 28, x + 30, y - 14 + r() * 28, x + 30 + r() * 40, y); g.stroke(); } });
    cell('FASC', (w, h) => { fill('#4a2316', w, h); for (let x = 0; x < w; x += 22) { g.fillStyle = '#7a3d24'; g.beginPath(); g.moveTo(x + 2, 4); g.lineTo(x + 20, 4); g.lineTo(x + 11, 34); g.fill(); g.fillStyle = '#c58a4a'; g.beginPath(); g.arc(x + 11, 12, 4, 0, TAU); g.fill(); } });
    cell('ZIG', (w, h) => { fill('#f1ecd9', w, h); const cs = ['#3f9d9a', '#f1ecd9', '#d9c25a', '#f1ecd9']; for (let k = -1; k < 17; k++) { g.strokeStyle = cs[(k + 4) % 4]; g.lineWidth = 12; g.beginPath(); for (let x = 0; x <= 8; x++) g.lineTo(x * 16, k * 16 + (x % 2) * 14 + 6); g.stroke(); } });
    cell('SIGN', (w, h) => { fill('#23262b', w, h); g.strokeStyle = '#d9d2bd'; g.lineWidth = 4; g.strokeRect(5, 5, w - 10, h - 10); text('مسجد بيت الحكيم', w / 2, 44, w - 40, 46, '#f6f3ea', 'serif'); text('MASJID AGUNG BAITUL HAKIM', w / 2, 84, w - 28, 22, '#f6f3ea', 'Arial, sans-serif'); text('KOTA MADIUN', w / 2, 107, w - 60, 20, '#f6f3ea', 'Arial, sans-serif'); });
    cell('GATE', (w, h) => { fill('#17171a', w, h); g.fillStyle = GOLD; g.fillRect(0, 2, w, 5); g.fillRect(0, h - 7, w, 5); text('مسجد بيت الحكيم', w / 2, h / 2, w * .62, 48, '#e2b84e', 'serif'); for (const x of [26, w - 26]) { g.strokeStyle = GOLD; g.lineWidth = 4; for (let k = -1; k < 2; k++) { g.beginPath(); g.arc(x + k * 13, h / 2, 14, 0, TAU); g.stroke(); } } });
    cell('BANN', (w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#6a2a86'); gr.addColorStop(.5, '#a8458f'); gr.addColorStop(1, '#4b2a86'); g.fillStyle = gr; g.fillRect(-4, -4, w + 8, h + 8); text('Selamat Datang', w / 2, 21, w - 60, 25, '#ffe9a8', 'Georgia, serif'); text('MASJID AGUNG BAITUL HAKIM KOTA MADIUN', w / 2, 50, w - 30, 20, '#fff', 'Arial, sans-serif'); });
    cell('TOWR', (w, h) => { fill('#f4f3ee', w, h); for (let y = 0; y < h; y += 32) { g.fillStyle = r() > .5 ? '#2f7fc4' : '#3b8ccf'; g.fillRect(34, y + 1, 60, 29); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(34, y + 1, 60, 3); } g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, 0, 5, h); g.fillRect(w - 5, 0, 5, h); });
    cell('PLAQ', (w, h) => { fill('#e9e6df', w, h); g.strokeStyle = '#8a7a5a'; g.lineWidth = 4; g.strokeRect(4, 4, w - 8, h - 8); text('KOLONEL', w / 2, 28, w - 20, 16, '#2b2622', 'Arial, sans-serif'); text('MARHADI', w / 2, 48, w - 20, 18, '#2b2622', 'Arial, sans-serif'); g.fillStyle = '#6d655b'; for (let k = 0; k < 3; k++) g.fillRect(20, 64 + k * 8, w - 40, 2); });
    cell('WARN', (w, h) => { fill('#f5c518', w, h); g.strokeStyle = '#161616'; g.lineWidth = 5; g.strokeRect(6, 6, w - 12, h - 12); g.save(); g.translate(w / 2, h / 2); g.rotate(Math.PI / 4); g.fillStyle = '#161616'; g.beginPath(); g.moveTo(-8, -31); g.lineTo(8, -31); g.lineTo(4, 10); g.lineTo(-4, 10); g.fill(); g.beginPath(); g.arc(0, 23, 6, 0, TAU); g.fill(); g.restore(); });
    cell('GPAN', (w, h) => { fill(GOLD, w, h); g.fillStyle = '#121214'; g.fillRect(8, 8, w - 16, h - 16); g.strokeStyle = GOLD; g.lineWidth = 3; g.strokeRect(18, 18, w - 36, h - 36); g.beginPath(); g.ellipse(w / 2, h / 2, 16, 42, 0, 0, TAU); g.stroke(); });
    cell('LED', (w, h) => { const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#0d2f63'); gr.addColorStop(.6, '#1c6aa8'); gr.addColorStop(1, '#0c2850'); g.fillStyle = gr; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = 'rgba(255,255,255,.07)'; for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(60, 150, 40 + k * 34, 0, TAU); g.fill(); } text('MADIUN', w / 2, 50, w - 50, 58, '#fff'); text('KOTA PENDEKAR', w / 2, 98, w - 50, 32, '#ffd447'); text('Tertib di jalan, selamat sampai tujuan', w / 2, 134, w - 30, 16, '#e6f3ff', 'Arial, sans-serif'); });
    const food = (a, b, s) => (w, h) => { fill(a, w, h); g.fillStyle = b; g.fillRect(-4, 0, w + 8, 5); g.fillRect(-4, h - 5, w + 8, 5); text(s, w / 2, h / 2 + 1, w - 22, 30, b); };
    cell('FOOD', food('#f4df62', '#c3202b', 'AYAM KAMPUNG GORENG · BURUNG DARA')); cell('FOOD2', food('#f3efe2', '#1d4fa0', 'NASI PECEL · SOTO · ES DEGAN'));
    cell('BILL', (w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#0e8d8a'); gr.addColorStop(1, '#0a5f76'); g.fillStyle = gr; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = 'rgba(255,255,255,.12)'; for (let k = 0; k < 12; k++) g.fillRect(k * 34, h - 20 - ((k * 37) % 50), 26, 90); text('SELAMAT DATANG', w / 2, 40, w - 40, 30, '#eafff5'); text('ALUN-ALUN MADIUN', w / 2, 88, w - 30, 40, '#fff'); text('Jaga kebersihan taman kita', w / 2, 136, w - 60, 22, '#ffe37a', 'Arial, sans-serif'); });
    cell('BILL2', (w, h) => { const gr = g.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, '#e8722a'); gr.addColorStop(1, '#f0a531'); g.fillStyle = gr; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.arc(w - 50, 40, 90, 0, TAU); g.fill(); text('MADIUN BERSEPEDA', w / 2, 60, w - 40, 44, '#fff'); text('Minggu pagi · Alun-alun', w / 2, 112, w - 60, 26, '#3a1a08', 'Arial, sans-serif'); g.strokeStyle = '#fff'; g.lineWidth = 5; for (const x of [w / 2 - 30, w / 2 + 30]) { g.beginPath(); g.arc(x, 158, 17, 0, TAU); g.stroke(); } line('#fff', 5, [w / 2 - 30, 158], [w / 2 - 8, 138], [w / 2 - 8, 138], [w / 2 + 22, 138], [w / 2 + 22, 138], [w / 2 + 30, 158]); });
    const leaves = (w, h, cols) => { fill('#1f3312', w, h); for (let i = 0; i < 2600; i++) { g.fillStyle = cols[Math.floor(r() ** 1.5 * cols.length)]; g.beginPath(); g.ellipse(r() * w, r() * h, 2 + r() * 4, 1.4 + r() * 2.4, r() * 3, 0, TAU); g.fill(); } };
    cell('LEAF', (w, h) => leaves(w, h, ['#4d7a24', '#6b9a31', '#345a1b', '#86ad43', '#a5c25a']));
    cell('CROSS', (w, h) => { fill('#1a62b8', w, h); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(w / 2, 10); g.lineTo(w - 12, h - 14); g.lineTo(12, h - 14); g.fill(); g.fillStyle = g.strokeStyle = '#111'; g.beginPath(); g.arc(49, 36, 5, 0, TAU); g.fill(); line('#111', 5, [48, 42], [46, 58], [46, 58], [38, 74], [46, 58], [55, 74], [48, 46], [38, 55], [48, 46], [58, 54]); });
    cell('CREST', (w, h) => { fill('#e4e5e6', w, h); const sh = (k, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(w / 2 - 38 * k, h / 2 - 48 * k); g.lineTo(w / 2 + 38 * k, h / 2 - 48 * k); g.lineTo(w / 2 + 38 * k, h / 2 + 12 * k); g.quadraticCurveTo(w / 2 + 34 * k, h / 2 + 38 * k, w / 2, h / 2 + 54 * k); g.quadraticCurveTo(w / 2 - 34 * k, h / 2 + 38 * k, w / 2 - 38 * k, h / 2 + 12 * k); g.fill(); }; sh(1, '#d8ab35'); sh(.88, '#1f7a4a'); text('KOTA', w / 2, 34, 56, 15, '#fff', 'Arial, sans-serif'); text('MADIUN', w / 2, 52, 60, 16, '#ffe07a', 'Arial, sans-serif'); g.strokeStyle = '#ffe07a'; g.lineWidth = 3; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(26, 72 + k * 9); g.quadraticCurveTo(w / 2, 62 + k * 9, w - 26, 72 + k * 9); g.stroke(); } });
    cell('BATU', (w, h) => { fill('#3c3735', w, h); for (let i = 0; i < 150; i++) { const v = 62 + r() * 48; g.fillStyle = `rgb(${v + 8},${v},${v - 4})`; g.beginPath(); g.ellipse(r() * w, r() * h, 6 + r() * 7, 4 + r() * 5, r() * 3, 0, TAU); g.fill(); } });
    cell('FLOW', (w, h) => leaves(w, h, ['#4d7a24', '#6b9a31', '#86ad43', '#e8c72e', '#d9449a', '#f3e9d2', '#8b3fa8']));
  }, false);
  return t;
}

/* ---------- alat bentuk ---------- */
const col = new THREE.Color(), cache = {};
export const rgb = (hex, k = 1) => cache[hex + k] || (cache[hex + k] = (col.set(hex), { r: col.r * k, g: col.g * k, b: col.b * k }));
const uvOf = k => { const [x, y, w, h] = C[k]; return [x / 1024, 1 - (y + h) / 1024, (x + w) / 1024, 1 - y / 1024]; };
const UW = [16 / 1024, 1 - 16 / 1024];

export class Shape extends GeoBuf {
  constructor() { super(true); }
  flat(pts, n, c) { this.face(pts, n, pts.map(() => UW), c); }
  // panel bergambar tegak: dari a ke b (dilihat dari luar: kiri ke kanan)
  panel(a, b, y0, y1, n, k, c = rgb('#ffffff'), rep = 1) {
    const [u0, v0, u1, v1] = uvOf(k);
    for (let i = 0; i < rep; i++) {
      const p = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], A = p(i / rep), B = p((i + 1) / rep);
      this.face([[A[0], y0, A[1]], [B[0], y0, B[1]], [B[0], y1, B[1]], [A[0], y1, A[1]]], [n[0], 0, n[1]], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], c);
    }
  }
  bx(f, u0, u1, v0, v1, y0, y1, c, bottom = false) {
    const P = [f(u0, v0), f(u1, v0), f(u1, v1), f(u0, v1)], cx = (P[0][0] + P[2][0]) / 2, cz = (P[0][1] + P[2][1]) / 2;
    for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4], mx = (a[0] + b[0]) / 2 - cx, mz = (a[1] + b[1]) / 2 - cz, l = Math.hypot(mx, mz) || 1; this.flat([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [mx / l, 0, mz / l], c); }
    this.flat(P.map(q => [q[0], y1, q[1]]), [0, 1, 0], c); if (bottom) this.flat(P.map(q => [q[0], y0, q[1]]), [0, -1, 0], c);
  }
  // badan putar; prof = [jari-jari, tinggi][]; k = gambar yang diulang rep kali keliling
  turn(x, z, prof, seg, c, k = null, rep = 1, y = 0, rot = 0, vRep = 0) {
    const [u0, v0, u1, v1] = k ? uvOf(k) : [UW[0], UW[1], UW[0], UW[1]], per = seg / rep, n = prof.length, y0 = prof[0][1], H = prof[n - 1][1] - y0 || 1, cf = typeof c === 'function' ? c : () => c;
    const N = prof.map((_, i) => { const a = prof[Math.max(0, i - 1)], b = prof[Math.min(n - 1, i + 1)], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy) || 1; return [dy / l, -dr / l]; });
    for (let s = 0; s < seg; s++) {
      const uu = [u0 + (u1 - u0) * ((s % per) / per), u0 + (u1 - u0) * ((s % per + 1) / per)], A = [s, s + 1].map(q => rot + q / seg * TAU), cc = cf(s);
      const ids = A.map((a, q) => prof.map(([r, h], i) => { const v = (h - y0) / H; return this.vert(x + Math.cos(a) * r, y + h, z + Math.sin(a) * r, Math.cos(a) * N[i][0], N[i][1], Math.sin(a) * N[i][0], uu[q], v0 + (v1 - v0) * v, cc); }));
      for (let i = 0; i < n - 1; i++) { if (prof[i][0] > 1e-3) this.tri(ids[0][i], ids[1][i + 1], ids[1][i]); if (prof[i + 1][0] > 1e-3) this.tri(ids[0][i], ids[0][i + 1], ids[1][i + 1]); }
    }
  }
  // tabung meruncing antara dua titik
  limb(a, b, ra, rb, seg, c, cap = false) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A).normalize(), e = new THREE.Vector3(Math.abs(d.y) > .9 ? 1 : 0, Math.abs(d.y) > .9 ? 0 : 1, 0).cross(d).normalize(), f = d.clone().cross(e);
    const ring = (P, r) => { const o = []; for (let s = 0; s <= seg; s++) { const t = s / seg * TAU, n = e.clone().multiplyScalar(Math.cos(t)).addScaledVector(f, Math.sin(t)); o.push(this.vert(P.x + n.x * r, P.y + n.y * r, P.z + n.z * r, n.x, n.y, n.z, ...UW, c)); } return o; };
    const p = ring(A, ra), q = ring(B, rb); for (let s = 0; s < seg; s++) { this.tri(p[s], p[s + 1], q[s + 1]); this.tri(p[s], q[s + 1], q[s]); }
    if (cap) { this.ball(a, ra, seg, 4, c); this.ball(b, rb, seg, 4, c); }
  }
  ball([x, y, z], r, seg, rows, c, k = null, sy = 1) { const p = []; for (let i = 0; i <= rows; i++) { const a = -Math.PI / 2 + i / rows * Math.PI; p.push([Math.max(0, Math.cos(a) * r), Math.sin(a) * r * sy]); } this.turn(x, z, p, seg, c, k, 1, y); }
  prism(flat, y0, y1, c, top = c, k = null) {
    const n = flat.length / 2; let ar = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; ar += flat[i * 2] * flat[j * 2 + 1] - flat[j * 2] * flat[i * 2 + 1]; }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = [flat[i * 2], flat[i * 2 + 1]], b = [flat[j * 2], flat[j * 2 + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, s = Math.sign(ar); this.flat([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [(b[1] - a[1]) / l * s, 0, -(b[0] - a[0]) / l * s], c); }
    const pts = []; for (let i = 0; i < n; i++) pts.push(new THREE.Vector2(flat[i * 2], flat[i * 2 + 1])); if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
    const xs = pts.map(p => p.x), zs = pts.map(p => p.y), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, d = Math.max(...zs) - z0, [u0, v0, u1, v1] = k ? uvOf(k) : [UW[0], UW[1], UW[0], UW[1]];
    const id = pts.map(p => this.vert(p.x, y1, p.y, 0, 1, 0, u0 + (u1 - u0) * (p.x - x0) / w, v0 + (v1 - v0) * (p.y - z0) / d, top));
    for (const t of THREE.ShapeUtils.triangulateShape(pts, [])) this.tri(id[t[0]], id[t[2]], id[t[1]]);
  }
}
// atap limas: dari persegi luar di y0 ke persegi dalam di y1; genteng mengikuti arah miringnya
function hip(b, o, i, y0, y1, c) {
  const O = [[o[0], o[2]], [o[1], o[2]], [o[1], o[3]], [o[0], o[3]]], I = [[i[0], i[2]], [i[1], i[2]], [i[1], i[3]], [i[0], i[3]]], N = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  for (let k = 0; k < 4; k++) {
    const a = O[k], d = O[(k + 1) % 4], e = I[(k + 1) % 4], f = I[k], n = N[k], run = Math.abs((f[0] - a[0]) * n[0] + (f[1] - a[1]) * n[1]), H = y1 - y0, sl = Math.hypot(run, H), al = q => (k % 2 ? q[1] : q[0]) / 1.2;
    if (Math.hypot(d[0] - a[0], d[1] - a[1]) < .01) continue;
    b.face([[a[0], y0, a[1]], [d[0], y0, d[1]], [e[0], y1, e[1]], [f[0], y1, f[1]]], [n[0] * H / sl, run / sl, n[1] * H / sl], [[al(a), 0], [al(d), 0], [al(e), sl / 1.2], [al(f), sl / 1.2]], c);
  }
}

/* ---------- pembangunan ---------- */
export function buildLandmarks(map, group, opt = {}) {
  const lite = !!opt.lite, Q = lite ? .6 : 1, seg = n => Math.max(6, Math.round(n * Q / 4) * 4), extra = [];
  const tex = atlas(lite), W = rgb('#f3f1ea'), WW = rgb('#ffffff'), gold = rgb('#d2a03a'), dark = rgb('#1b1c1f'), navy = rgb('#16489a'), id = (x, z) => [x, z];
  const matte = weather(new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .72 }));
  const gloss = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .26, metalness: .12 });
  const roofT = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let x = 0; x < 8; x++) { const gr = g.createLinearGradient(x * 16, 0, x * 16 + 16, 0); gr.addColorStop(0, 'rgba(0,0,0,.45)'); gr.addColorStop(.45, 'rgba(255,255,255,.1)'); gr.addColorStop(1, 'rgba(0,0,0,.4)'); g.fillStyle = gr; g.fillRect(x * 16, 0, 16, h); } g.fillStyle = 'rgba(0,0,0,.28)'; for (let y = 0; y < 4; y++) g.fillRect(0, y * 32, w, 5); });
  const roofM = new THREE.MeshStandardMaterial({ map: roofT, vertexColors: true, roughness: .62, side: THREE.DoubleSide });
  const pr = rng(9);
  const tile = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#e8e8e8'; g.fillRect(0, 0, w, h); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = 205 + pr() * 40; g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x * 64 + 2, y * 64 + 2, 60, 60); } noise(g, w, h, 3000, 120, 255, pr); });
  const cube = canvasTex(256, 444, (g, w, h) => { const a = h / 3; for (const [cx, cy] of [[0, 0], [w, 0], [0, h], [w, h], [w / 2, h / 2]]) { const V = [0, 1, 2, 3, 4, 5].map(k => [cx + Math.cos(Math.PI / 6 + k * TAU / 6) * a, cy + Math.sin(Math.PI / 6 + k * TAU / 6) * a]); [['#a8452f', [3, 4, 5]], ['#d6cbb0', [5, 0, 1]], ['#3b3a3b', [1, 2, 3]]].forEach(([c, ix]) => { g.fillStyle = c; g.strokeStyle = 'rgba(30,25,20,.6)'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy); ix.forEach(i => g.lineTo(...V[i])); g.closePath(); g.fill(); g.stroke(); }); } noise(g, w, h, 5000, 40, 200, pr); });
  const motif = canvasTex(256, 256, (g, w, h) => { const s = 16; for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const d = Math.abs(x - 7.5) + Math.abs(y - 7.5), v = pr() * 14; g.fillStyle = d < 2 ? `rgb(${226 + v},${208 + v},${170 + v})` : d < 4 ? `rgb(${150 + v},${74 + v},${52 + v})` : d < 6 ? `rgb(${56 + v},${54 + v},${56 + v})` : `rgb(${222 + v},${206 + v},${172 + v})`; g.fillRect(x * s + 1, y * s + 1, s - 1.5, s - 1.5); } });
  const floor = (map, o = {}) => wetRoad(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: .8, ...o }), { puddle: .5, detail: 0, mask: !lite });
  const F = { tile: new GeoBuf(true), cube: new GeoBuf(true), motif: new GeoBuf(true) };
  const slab = (b, x0, x1, z0, z1, y, su, sv, c) => b.face([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, 1, 0], [[x0 * su, z0 * sv], [x1 * su, z0 * sv], [x1 * su, z1 * sv], [x0 * su, z1 * sv]], c);
  const add = (b, m, cast = true) => { if (!b.i.length) return; const o = new THREE.Mesh(b.build(), m); o.castShadow = cast; o.receiveShadow = true; group.add(o); };
  const circle = (x, z, r) => extra.push({ circle: [x, z, r] }), poly = p => extra.push({ poly: p });

  /* bagian yang dipakai berulang */
  const DOME = [[.93, 0], [.985, .1], [1, .22], [.965, .36], [.87, .5], [.71, .64], [.5, .78], [.3, .89], [.13, .96], [.03, 1]];
  const dome = (s, x, y, z, r, S = 32) => {
    const h = r * 1.75;
    s.turn(x, z, [[r * 1.04, 0], [r * 1.04, r * .26], [r * .95, r * .3]], seg(S), WW, 'FRIZ', 4, y);
    s.turn(x, z, DOME.map(([a, b]) => [a * r, b * h]), seg(S), WW, 'DOME', 4, y + r * .28);
    const t = y + r * .28 + h; s.turn(x, z, [[r * .04, -.05 * r], [r * .035, r * .1], [r * .1, r * .17], [r * .03, r * .24], [r * .06, r * .32], [.012, r * .62]], 6, rgb('#cfd6dc'), null, 1, t);
  };
  const bush = (s, x, z, r, h, y = 0, k = 'LEAF') => s.turn(x, z, [[r * .75, 0], [r, h * .3], [r * .92, h * .6], [r * .5, h * .9], [0, h]], seg(10), WW, k, 1, y);
  const pot = (s, x, z, r, h, c) => s.turn(x, z, [[r * .6, 0], [r, h * .55], [r * .72, h * .88], [r * .95, h]], seg(12), c);

  const cart = (s, q, x, z) => { const w = rgb(q); s.bx((a, b) => [x + a, z + b], -.8, .8, -.4, .4, .5, 1, w, true); s.bx((a, b) => [x + a, z + b], -.75, .75, -.36, .36, 1, 1.5, rgb('#cfe0e6')); for (const e of [-.55, .55]) s.turn(x + e, z, [[.05, 0], [.05, .5]], 5, dark); s.limb([x, 1, z], [x, 2.7, z], .025, .025, 5, dark); s.turn(x, z, [[1.25, 2.3], [1.22, 2.36], [.6, 2.68], [0, 2.82]], 10, k => k % 2 ? w : WW); s.turn(x, z, [[0, 2.78], [1.22, 2.3]], 10, w); circle(x, z, .85); };

  /* ===== Masjid Agung Baitul Hakim ===== */
  {
    const s = new Shape(), g = new Shape(), fr = [-MF[0], -MF[1]], bk = MF, so = MG, no = [-MG[0], -MG[1]];
    slab(F.tile, -147, -95.6, -8, 31, .021, .5, .5, rgb('#8b8e90'));
    polyFill(F.tile, [...M(3, -6.5), ...M(48, -6.5), ...M(48, 6.5), ...M(3, 6.5)], .036, .5, rgb('#b9a894'));
    // aula belakang beratap datar
    s.bx(M, 55, 106, -16, 16, 0, 7, rgb('#c9cdd2')); s.bx(M, 54.6, 106.4, -16.4, 16.4, 7, 7.5, W);
    for (const [v, n] of [[-16.03, no], [16.03, so]]) for (let u = 60; u < 104; u += 5) { const a = M(u, v), b = M(u + 4, v); s.panel(n === so ? a : b, n === so ? b : a, .6, 6.4, n, 'ARCH'); }
    // dua menara depan berpilar putih
    const pav = (u0, u1, v0, v1, H, door) => {
      const wu = u1 - u0, wv = v1 - v0, ey = H * .1; s.bx(M, u0, u1, v0, v1, 0, H, rgb('#dcd8cc'));
      const sides = [[M(u0, v1), M(u0, v0), fr, wv, 1], [M(u0, v0), M(u1, v0), no, wu, 0], [M(u1, v1), M(u0, v1), so, wu, 0]];
      for (const [a, b, n, L, front] of sides) {
        const A = t => [a[0] + (b[0] - a[0]) * t + n[0] * .06, a[1] + (b[1] - a[1]) * t + n[1] * .06], y0 = .5, y1 = H - ey * 1.3;
        s.panel(A(.1), A(.27), y0, y1, n, 'TAN'); s.panel(A(.73), A(.9), y0, y1, n, 'TAN');
        s.panel(A(.32), A(.68), front && door ? H * .52 : y0, y1, n, 'BLUE'); if (front && door) s.panel(A(.32), A(.68), y0, H * .52, n, 'DOOR');
        s.panel(A(0), A(1), y1 + .05, H, n, 'FRIZ', WW, 3);
        for (const [t0, t1] of [[-.02, .09], [.275, .315], [.685, .725], [.91, 1.02]]) { const p = A(t0), q = A(t1), e = .22; s.prism([p[0], p[1], q[0], q[1], q[0] + n[0] * e, q[1] + n[1] * e, p[0] + n[0] * e, p[1] + n[1] * e], 0, y1, t0 < .1 && t0 > 0 ? navy : W); }
      }
      // cucuran lebar: melebar ke atas
      const o = 1.15, P = (d, y) => [M(u0 - d, v0 - d), M(u1 + d, v0 - d), M(u1 + d, v1 + d), M(u0 - d, v1 + d)].map(q => [q[0], y, q[1]]), lo = P(.1, H), hi = P(o, H + .55), nn = [no, bk, so, fr];
      for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; s.flat([lo[k], lo[j], hi[j], hi[k]], [nn[k][0] * .5, -.85, nn[k][1] * .5], rgb('#d9d2bf')); }
      s.bx(M, u0 - o, u1 + o, v0 - o, v1 + o, H + .55, H + .9, W);
      s.bx(M, u0 - 1.6, u0, v0 - .5, v1 + .5, 0, .16, dark); s.bx(M, u0 - .9, u0, v0 - .3, v1 + .3, .16, .34, dark);
    };
    const cen = (u, v) => M(u, v);
    for (const v of [-10.5, 10.5]) { pav(49, 58.4, v - 4.7, v + 4.7, 11.5, true); const [x, z] = cen(53.7, v); dome(g, x, 12.4, z, 3.7); }
    pav(55, 61, 15.8, 20.4, 7, true); { const [x, z] = cen(58, 18.1); dome(g, x, 7.9, z, 2); }
    // pintu utama dan serambi melengkung
    s.bx(M, 53.5, 56, -5.8, 5.8, 0, 7.2, rgb('#dcd8cc'));
    { const A = v => { const q = M(53.45, v); return q; }; for (const v of [-4.2, 4.2]) s.panel(A(v + 1.55), A(v - 1.55), .3, 6, fr, 'ARCH', WW, 2); s.panel(A(5.8), A(-5.8), 6, 7.2, fr, 'FRIZ', WW, 4); }
    s.bx(M, 50.6, 54, -2.7, 2.7, 4, 8.3, W, true); { const q = v => M(50.55, v); s.panel(q(2.1), q(-2.1), 6.1, 8, fr, 'SIGN'); s.panel(q(1.7), q(-1.7), 4.05, 5.9, fr, 'BLUE'); }
    s.panel(M(53.4, 1.6), M(53.4, -1.6), .3, 4, fr, 'DOOR'); s.bx(M, 49.9, 55, -3.3, 3.3, 8.3, 8.7, W, true); s.bx(M, 50, 54, -5.6, 5.6, 0, .3, dark);
    for (const v of [-5.2, -2.4, -1.2, 1.2, 2.4, 5.2]) { const [x, z] = M(51, v); g.turn(x, z, [[.26, .3], [.2, .6], [.2, 3.6], [.3, 4.05]], seg(10), rgb('#23262d')); }
    s.bx(M, 50.4, 53.6, -5.8, 5.8, 4.02, 4.3, W, true);
    { const [x, z] = M(52.6, 0); dome(g, x, 8.7, z, 2.3); }
    for (const [u, r, y] of [[66, 4.3, 8.6], [80, 5.4, 9.4]]) { const [x, z] = M(u, 0); s.turn(x, z, [[r * 1.25, 7.4], [r * 1.25, y - .3], [r * 1.1, y]], 8, W, null, 1, 0, TAU / 16); dome(g, x, y, z, r, 40); }
    // empat menara ramping bermotif zigzag
    for (const [u, v] of [[60.6, -14.2], [60.6, 14.2], [101, -14], [101, 14]]) {
      const [x, z] = M(u, v), S = seg(12);
      s.turn(x, z, [[1.1, 7], [1.1, 9.5], [1.3, 9.8], [.85, 10.2]], 8, W); g.turn(x, z, [[.82, 10.2], [.72, 18]], S, WW, 'ZIG', 2);
      s.turn(x, z, [[.72, 18], [1.08, 18.6], [1.08, 19], [.8, 19.1], [.8, 19.7], [1, 20], [.6, 20.2]], S, rgb('#e6d9b8')); g.turn(x, z, [[.62, 20.2], [.4, 24], [.06, 28.6]], S, WW, 'ZIG', 2); s.turn(x, z, [[.05, 28.5], [.02, 30.4]], 4, rgb('#cfd6dc'));
    }
    // menara azan di sisi utara gerbang
    {
      const [x, z] = M(9.5, -15.6), S = 8;
      s.turn(x, z, [[3, 0], [3, .3], [2.75, .35], [2.6, 3.2]], S, rgb('#8f8f92')); s.turn(x, z, [[2.9, 3.2], [2.9, 3.9]], S, WW, 'FRIZ', 8); s.turn(x, z, [[2.9, 3.9], [2, 4]], S, W);
      s.turn(x, z, [[2, 4], [1.75, 21]], S, WW, 'TOWR', 8); s.turn(x, z, [[1.75, 21], [3, 22.4], [3, 23], [1.4, 23.05]], seg(20), W); s.turn(x, z, [[1.85, 20.2], [1.82, 21]], S, WW, 'FRIZ', 8);
      for (let k = 0; k < 16; k++) { const a = k / 16 * TAU; s.limb([x + Math.cos(a) * 2.85, 23, z + Math.sin(a) * 2.85], [x + Math.cos(a) * 2.85, 24, z + Math.sin(a) * 2.85], .03, .03, 4, W); } s.turn(x, z, [[2.9, 23.95], [2.9, 24.05], [2.8, 24.05], [2.8, 23.95]], 16, W);
      s.turn(x, z, [[1.15, 23], [1.05, 27.6], [1.5, 28], [1.5, 28.3], [1, 28.35]], S, W); g.turn(x, z, [[1.05, 28.3], [.75, 30.5], [.08, 34]], S, rgb('#2f7fc4')); s.turn(x, z, [[.06, 33.9], [.02, 35.6]], 4, rgb('#cfd6dc')); circle(x, z, 3);
    }
    // gerbang utama ke Jalan Aloon-Aloon Barat
    for (const v of [-5, 5]) {
      const [x, z] = M(1.6, v), oct = [[1.62, 0], [1.62, .7]], q = TAU / 16;
      s.turn(x, z, oct, 8, WW, 'BFRZ', 8, 0, q); s.turn(x, z, [[1.62, .7], [1.42, .8], [1.35, 4.6]], 8, W, null, 1, 0, q); s.turn(x, z, [[1.5, 4.6], [1.5, 5.4]], 8, WW, 'BFRZ', 8, 0, q);
      for (let k = 0; k < 4; k++) { const a = k * TAU / 4 + Math.atan2(fr[1], fr[0]), n = [Math.cos(a), Math.sin(a)], t = [-n[1], n[0]], R = 1.36; const p = e => [x + n[0] * R - t[0] * e, z + n[1] * R - t[1] * e]; s.panel(p(-.36), p(.36), 1.2, 3.9, n, 'GPAN'); }
      const F2 = (a, b) => M(1.6 + a, v + b); s.bx(F2, -1.9, 1.9, -1.9, 1.9, 5.4, 5.62, W, true); s.bx(F2, -2.5, 2.5, -2.4, 2.4, 5.62, 6.05, W, true);
      dome(g, x, 6.05, z, 1.35, 20); circle(x, z, 1.6);
    }
    s.bx(M, .9, 2.3, -3.8, 3.8, 4.35, 5.5, W, true); s.panel(M(.86, 3.7), M(.86, -3.7), 4.4, 5.45, fr, 'GATE'); s.panel(M(2.34, -3.7), M(2.34, 3.7), 4.4, 5.45, bk, 'GATE'); s.bx(M, .5, 2.7, -3.3, 3.3, 5.5, 5.75, W, true);
    s.panel(M(.95, 2.9), M(.95, -2.9), 3.35, 4.3, fr, 'BANN'); s.panel(M(1, -2.9), M(1, 2.9), 3.35, 4.3, bk, 'BANN');
    // pagar besi hitam-emas di atas tembok putih, pilar, dan pergola bugenvil
    const X = -96.2, fence = (z0, z1) => {
      const n = Math.max(1, Math.round((z1 - z0) / 3)), d = (z1 - z0) / n; s.bx(id, X - .14, X + .14, z0, z1, 0, .75, W); s.bx(id, X - .03, X + .03, z0, z1, 1.72, 1.78, dark); s.bx(id, X - .03, X + .03, z0, z1, .92, .97, dark);
      for (let k = 0; k <= n; k++) { const z = z0 + k * d; s.bx(id, X - .24, X + .24, z - .24, z + .24, 0, 2.05, W); s.bx(id, X - .31, X + .31, z - .31, z + .31, 2.05, 2.16, W); s.panel([X + .25, z + .13], [X + .25, z - .13], .8, 1.85, [1, 0], 'GPAN'); }
      const st = lite ? .42 : .24; for (let z = z0 + st; z < z1; z += st) { const p = [X, z]; s.flat([[p[0], .75, z - .014], [p[0], .75, z + .014], [p[0], 1.76, z + .014], [p[0], 1.76, z - .014]], [1, 0, 0], dark); s.flat([[p[0], .75, z - .014], [p[0], .75, z + .014], [p[0], 1.76, z + .014], [p[0], 1.76, z - .014]], [-1, 0, 0], dark); }
      poly([X - .3, z0 - .3, X + .3, z0 - .3, X + .3, z1 + .3, X - .3, z1 + .3]);
    };
    fence(-4.2, 7.4); fence(22.4, 23.6); fence(30.6, 34.4);
    // pintu dorong parkir, terbuka
    s.bx(id, X - .9, X - .82, 30.8, 35.6, .1, 1.6, rgb('#202124'));
    const perg = (z0, z1) => { const n = Math.round((z1 - z0) / 2.2); for (let k = 0; k <= n; k++) { const z = z0 + (z1 - z0) * k / n; for (const x of [-99.4, -97.5]) { s.bx(id, x - .16, x + .16, z - .16, z + .16, 0, 2.9, W); circle(x, z, .2); } s.bx(id, -99.9, -97, z - .07, z + .07, 3.12, 3.3, W, true); } for (const x of [-99.4, -97.5]) s.bx(id, x - .1, x + .1, z0 - .5, z1 + .5, 2.9, 3.12, W, true); for (let k = 0; k < n * 2; k++) bush(s, -98.4 + (k % 2 ? .7 : -.6), z0 + (k + .5) * (z1 - z0) / n / 2, .75, .7, 3.05, k % 3 ? 'LEAF' : 'FLOW'); };
    perg(-2.5, 6.4);
    // tembok samping halaman
    for (const [a, b] of [[[-96.2, -4.4], [-146.5, -8.6]], [[-97, 34.9], [-145.5, 31.6]]]) { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / l, uz = (b[1] - a[1]) / l, f = (u, v) => [a[0] + ux * u - uz * v, a[1] + uz * u + ux * v]; s.bx(f, 0, l, -.12, .12, 0, 2, W); poly(rect(f, 0, l, -.2, .2)); }
    // taman tengah: kolam air mancur bintang, pot tanaman, perdu berbentuk
    s.bx(M, 8, 14.5, -2.6, 2.6, 0, .7, dark); s.bx(M, 7.85, 14.65, -2.75, 2.75, .7, .82, W); poly(rect(M, 7.8, 14.7, -2.8, 2.8));
    { const [x, z] = M(11.25, 0), star = (r, y0, y1) => { const p = []; for (let k = 0; k < 16; k++) { const a = k / 16 * TAU, q = k % 2 ? r * .78 : r; p.push(x + Math.cos(a) * q, z + Math.sin(a) * q); } s.prism(p, y0, y1, W); }; star(2, .82, 1.35); star(1.2, 1.35, 2); star(.6, 2, 2.3); }
    for (const v of [-5.3, 5.3]) for (let u = 7, k = 0; u < 47; u += 5, k++) {
      s.bx(M, u, u + 3.4, v - .75, v + .75, 0, .62, dark); s.bx(M, u - .06, u + 3.46, v - .81, v + .81, .62, .74, W); poly(rect(M, u, u + 3.4, v - .8, v + .8));
      for (const [d, r, h] of k % 2 ? [[.9, .6, 1.5], [2.5, .55, .8]] : [[.9, .55, .8], [2.4, .72, 1.1]]) { const [x, z] = M(u + d, v); bush(s, x, z, r, h, .72, h < 1 ? 'FLOW' : 'LEAF'); }
    }
    for (let u = 19; u < 47; u += 4.6) { s.bx(M, u, u + 3.2, -1, 1, 0, .4, dark); s.bx(M, u - .06, u + 3.26, -1.06, 1.06, .4, .5, W); const [x, z] = M(u + 1.6, 0); bush(s, x, z, .9, 1, .48, 'FLOW'); poly(rect(M, u, u + 3.2, -1, 1)); }
    // trotoar jalan masjid: bola warna-warni, tiang emas, lampion melintang
    const BC = [['#d8232f', '#1d4fa8'], ['#1d4fa8', '#7cc13a'], ['#7cc13a', '#d8232f']];
    [-14, -11, -3, 0, 3, 6, 31.5, 34, 36.5, 41].forEach((z, i) => { const [a, b] = BC[i % 3].map(c => rgb(c)); g.ball([-93.05, .4, z], .36, 12, seg(8), k => Math.floor(k / 2) % 2 ? a : b); circle(-93.05, z, .37); });
    for (const z of [8.6, 38.8]) { const x = -93.3; s.turn(x, z, [[.42, 0], [.42, .5], [.3, .6], [.28, 3], [.5, 3.2], [.5, 3.35]], 6, W); g.turn(x, z, [[.5, 3.35], [.34, 3.5], [.42, 4.1], [.52, 4.2], [.16, 4.5], [.03, 5.6]], 6, gold); circle(x, z, .42); }
    for (const z of [-8, 2, 29, 44]) {
      const a = [-93.2, 6.4], b = [-83.1, 6.4]; for (const [x] of [a, b]) { s.limb([x, 0, z], [x, 6.5, z], .06, .05, 6, rgb('#3a3d42')); circle(x, z, .1); }
      const at = t => [a[0] + (b[0] - a[0]) * t, 6.4 - 4 * .7 * t * (1 - t), z]; for (let k = 0; k < 6; k++) s.limb(at(k / 6), at((k + 1) / 6), .012, .012, 3, dark);
      for (let k = 1; k < 7; k++) { const [x, y] = at(k / 7), L = [[0, -.86], [.1, -.82], [.13, -.62], [.05, -.56], [.24, -.42], [.27, -.22], [.12, -.04], [0, 0]]; s.turn(x, z, L, 6, k % 2 ? rgb('#8fcf5e') : rgb('#b9d977'), null, 1, y); }
    }
    add(s, matte); add(g, gloss);
  }

  /* ===== Monas ===== */
  const c = new Shape(), cg = new Shape();
  {
    const [x, z] = MONAS, sq = (r, y0, y1, k = W) => c.bx((a, b) => [x + a, z + b], -r, r, -r, r, y0, y1, k), S = seg(48), q = TAU / 8;
    const disk = []; for (let k = 0; k < 32; k++) disk.push(x + Math.cos(k / 32 * TAU) * 13, z + Math.sin(k / 32 * TAU) * 13); polyFill(F.tile, disk, .034, .5, rgb('#c9c6bf'));
    // kolam bertepi marmer biru-putih
    cg.turn(x, z, [[10.6, 0], [10.6, .62]], S, WW, 'MARB', 12); cg.turn(x, z, [[10.6, .62], [9.9, .62]], S, rgb('#d7e6ee')); cg.turn(x, z, [[9.9, .62], [9.9, .4]], S, rgb('#4d86a8')); cg.turn(x, z, [[9.9, .42], [0, .421]], S, rgb('#2c6a8a'));
    cg.turn(x, z, [[8.2, .4], [8.2, .95]], S, WW, 'MARB', 10); cg.turn(x, z, [[8.2, .95], [7.2, .96]], S, rgb('#d7e6ee'));
    sq(5.6, .4, 1.15); sq(4.9, 1.15, 1.45); sq(4.2, 1.45, 1.75); sq(3.4, 1.75, 2.05);
    // cawan: limas terbalik; tugu meruncing
    const R2 = Math.SQRT2, fr4 = (r0, y0, r1, y1, k = W) => { const n = Math.hypot(r1 - r0, y1 - y0), P = (r, y) => [[x - r, y, z - r], [x + r, y, z - r], [x + r, y, z + r], [x - r, y, z + r]], A = P(r0, y0), B = P(r1, y1), N = [[0, -1], [1, 0], [0, 1], [-1, 0]]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; c.flat([A[i], A[j], B[j], B[i]], [N[i][0] * (y1 - y0) / n, (r0 - r1) / n, N[i][1] * (y1 - y0) / n], k); } };
    fr4(1.5, 2.05, 4.3, 4.1); sq(4.55, 4.1, 4.55); sq(1.75, 4.55, 4.9);
    fr4(1.25, 4.9, .72, 24.4); fr4(.72, 24.4, 1.25, 25.4); sq(1.25, 25.4, 25.8); sq(1.3, 25.8, 26.05, rgb('#f0b813'));
    cg.turn(x, z, [[.7, 26], [.95, 26.5], [.85, 27.2], [.46, 28.1], [.18, 29], [0, 29.8]], seg(10), rgb('#d08a1c')); for (let k = 0; k < 5; k++) { const a = k / 5 * TAU; cg.turn(x + Math.cos(a) * .45, z + Math.sin(a) * .45, [[.22, 0], [.3, .5], [.12, 1.2], [0, 1.8]], 6, gold, null, 1, 26); }
    circle(x, z, 10.7);
    slab(F.cube, -1.4, 8.6, 17.2, 52, .046, 1 / 1.1, 1 / 1.9, WW);
    // pot bunga di tepi jalur
    for (let zz = 20; zz < 50; zz += 7.5) for (const xx of [-2.3, 9.5]) { pot(c, xx, zz, .42, .7, rgb('#a4552f')); bush(c, xx, zz, .5, .75, .62, 'FLOW'); circle(xx, zz, .42); }
  }

  /* ===== patung Kolonel Marhadi dan pelataran selatan ===== */
  {
    const [x, z] = STATUE, br = rgb('#6f3422'), br2 = rgb('#7d3e29'), wood = rgb('#3a2018');
    slab(F.tile, -4.8, 18.8, 52, 79.2, .047, .5, .5, rgb('#8f979c'));
    for (let k = 0; k < 5; k++) slab(F.tile, -4.8, 18.8, 79.2 + k * .95, 80.15 + k * .95, .046 - k * .003, .5, .5, rgb(k % 2 ? '#45494d' : '#1d1f22'));
    slab(F.tile, -4.8, 18.8, 83.95, 86.2, .03, .5, .5, rgb('#8f979c'));
    const dia = (cx, cz, r, k, y) => F.tile.face([[cx - r * 1.7, y, cz], [cx, y, cz - r], [cx + r * 1.7, y, cz], [cx, y, cz + r]], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], k);
    for (const dx of [-5.2, 0, 5.2]) { dia(x + dx, 74.6, 1.45, rgb('#d8cdb8'), .052); dia(x + dx, 74.6, .95, rgb('#a4664a'), .056); dia(x + dx, 74.6, .5, rgb('#d8cdb8'), .06); }
    // alas berukir
    const f = (a, b) => [x + a, z + b], B = (r, y0, y1, k) => c.bx(f, -r, r, -r, r, y0, y1, k, true);
    B(1.5, 0, .25, wood); B(1.25, .25, .5, wood); B(1.02, .5, 2.2, rgb('#4a2a1e')); B(1.2, 2.2, 2.36, gold); B(1.35, 2.36, 2.62, wood); B(1.1, 2.62, 2.8, wood);
    for (const [n, a, b] of [[[0, 1], [x - .62, z + 1.05], [x + .62, z + 1.05]], [[0, -1], [x + .62, z - 1.05], [x - .62, z - 1.05]]]) { c.panel(a, b, 1.35, 2.1, n, 'PLAQ'); c.panel([a[0] * .75 + b[0] * .25, a[1]], [a[0] * .25 + b[0] * .75, b[1]], .65, 1.2, n, 'PLAQ'); }
    poly([x - 1.5, z - 1.5, x + 1.5, z - 1.5, x + 1.5, z + 1.5, x - 1.5, z + 1.5]);
    // sosok prajurit perunggu, menghadap selatan (z+)
    const S = seg(12), y = 2.8, k = 1.75, p = (a, b, d) => [x + a * k, y + b * k, z + d * k], L = (a, b, ra, rb, q = br) => c.limb(p(...a), p(...b), ra * k, rb * k, S, q), O = (a, r, q = br, sy = 1) => c.ball(p(...a), r * k, S, 6, q, null, sy);
    for (const e of [-1, 1]) {
      const fx = e * .15; L([fx, .04, .02], [fx, .1, .02], .075, .07); L([fx, .05, .02], [fx + e * .02, .05, .17], .06, .05); O([fx + e * .02, .05, .17], .052);
      L([fx, .08, .0], [e * .13, .48, .01], .058, .078); O([e * .13, .49, .01], .08); L([e * .13, .48, .01], [e * .125, .7, .0], .08, .135, br2); L([e * .125, .7, 0], [e * .08, .93, 0], .135, .11, br2); O([e * .125, .7, 0], .135, br2);
    }
    L([0, .88, 0], [0, 1.02, 0], .165, .15, br2); L([0, 1.0, 0], [0, 1.06, 0], .168, .168, wood); L([0, 1.05, 0], [0, 1.3, .01], .15, .19); L([0, 1.3, .01], [0, 1.45, 0], .19, .1); O([.12, 1.37, 0], .11); O([-.12, 1.37, 0], .11); O([0, 1.36, .01], .165, br, .72); O([0, .93, 0], .16, br2, .7); L([0, 1.42, 0], [0, 1.54, .01], .06, .055);
    O([0, 1.63, .02], .1, br, 1.22); L([0, 1.67, .02], [0, 1.72, .01], .112, .115, br2); L([0, 1.72, .01], [.02, 1.82, -.01], .115, .05, br2);
    // tangan kanan terangkat ke arah dahi, tangan kiri di pinggang
    L([-.2, 1.4, 0], [-.4, 1.56, .08], .07, .056); O([-.4, 1.56, .08], .058); L([-.4, 1.56, .08], [-.17, 1.74, .16], .055, .04); O([-.15, 1.75, .17], .05);
    L([.2, 1.4, 0], [.35, 1.16, -.03], .07, .056); O([.35, 1.16, -.03], .058); L([.35, 1.16, -.03], [.2, 1.0, .1], .052, .04); O([.19, .99, .11], .05);
    // bak bunga lengkung hitam di kiri-kanan tangga
    for (const pts of [[-16, 79.8, -5.8, 79.8, -5.8, 83.4, -6.6, 84, -8.4, 83.7, -12, 82.3, -16, 81.4], [20.2, 79.6, 29, 79.6, 29.4, 84, 27.5, 86, 24, 86.6, 21.2, 85.6, 20.2, 84]]) {
      c.prism(pts, 0, .78, dark, WW, 'FLOW'); poly(pts); let mx = 0, mz = 0; for (let i = 0; i < pts.length; i += 2) { mx += pts[i] / (pts.length / 2); mz += pts[i + 1] / (pts.length / 2); }
      const rr = rng(Math.round(mx * 9) + 500); for (let i = 0; i < (lite ? 12 : 24); i++) { const j = Math.floor(rr() * pts.length / 2) * 2, t = .1 + rr() * .72; bush(c, mx + (pts[j] - mx) * t, mz + (pts[j + 1] - mz) * t, .35 + rr() * .4, .35 + rr() * .5, .72, rr() < .6 ? 'FLOW' : 'LEAF'); }
    }
    // pot besar emas-hitam dan bangku ukir
    for (const [a, b] of [[-3.6, 71], [17.6, 71], [-3.6, 60], [17.6, 60], [-3.6, 55], [17.6, 55]]) { cg.turn(a, b, [[.3, 0], [.2, .25], [.5, .75], [.4, 1.05], [.52, 1.15]], seg(12), i => i % 2 ? gold : dark); bush(c, a, b, .6, .85, 1.05); circle(a, b, .5); }
    for (const [a, b] of [[-3.7, 66], [17.7, 66], [-3.7, 76.5], [17.7, 76.5]]) { c.bx((u, v) => [a + u, b + v], -.25, .25, -.8, .8, .42, .5, wood, true); c.bx((u, v) => [a + u, b + v], -.2, .2, -.75, -.6, 0, .42, wood); c.bx((u, v) => [a + u, b + v], -.2, .2, .6, .75, 0, .42, wood); const e = a < 7 ? -.25 : .2; c.bx((u, v) => [a + u, b + v], e, e + .06, -.8, .8, .5, .95, wood); poly([a - .3, b - .8, a + .3, b - .8, a + .3, b + .8, a - .3, b + .8]); }
  }

  /* ===== simpang selatan ===== */
  {
    const [x, z] = TV, ux = .985, uz = .1729, f = (a, b) => [x + ux * a - uz * b, z + uz * a + ux * b], steel = rgb('#dfe2e4'), terra = rgb('#b65f41'), back = [-ux, -uz];
    const disc = (a, b, y, r, k, o = -.0) => { for (const e of [1, -1]) { const P = []; for (let i = 0; i < 14; i++) { const t = i / 14 * TAU, q = f(a - e * .03 + o, b + Math.cos(t) * r); P.push([q[0], y + Math.sin(t) * r, q[1]]); } c.flat(P, [back[0] * e, 0, back[1] * e], k); } };
    // median panjang: tembok rendah, tanaman pagar, palem; ujung baratnya tempat videotron
    const L0 = [], L1 = []; for (const q of [-36.8, -26, -14, -2, 0]) { L0.push(q, medZ(q) - .72); L1.unshift(q, medZ(q) + .72); }
    const rev = l => { const o = []; for (let i = 0; i < l.length; i += 2) o.push([l[i], l[i + 1]]); return o.sort((m, n) => n[0] - m[0]).flat(); };
    const med = [...L0, ...rev(L1)]; c.prism(med, 0, .5, rgb('#8d7a70'), terra); poly(med);
    for (let q = -36.4, k = 0; q < -.6; q += 2.95, k++) { const e = Math.min(q + 2.95, -.4), A = [q, medZ(q)], B = [e, medZ(e)], g0 = [-uz, ux], P = (o, w) => [o[0] + g0[0] * w, o[1] + g0[1] * w], y1 = k % 3 === 2 ? .8 : 1, t = k % 3 === 2 ? 'FLOW' : 'LEAF'; c.panel(P(B, -.5), P(A, -.5), .5, y1, [-g0[0], -g0[1]], t); c.panel(P(A, .5), P(B, .5), .5, y1, g0, t); c.prism([...P(A, -.49), ...P(B, -.49), ...P(B, .49), ...P(A, .49)], .5, y1 - .001, rgb('#3b5a20'), WW, t); }
    const base = (() => { const o = []; for (const [a, b] of [[-2.3, -.35], [-2, -.75], [1.6, -.78], [1.6, .78], [-2, .75], [-2.3, .35]]) o.push(...f(a, b)); return o; })(); poly(base); c.prism(base, 0, .55, terra, rgb('#c9b7a0'));
    for (let k = 0; k < 6; k++) { const t = -1.9 + k * .58; for (const e of [-1, 1]) c.flat([[...f(t, e * .8)], [...f(t + .5, e * .8)], [...f(t + .5, e * .8)], [...f(t, e * .8)]].map((q, i) => [q[0], i < 2 ? .1 : .45, q[1]]), [-uz * e, 0, ux * e], rgb(['#2b6fc2', '#e8b92c', '#3f9a52', '#d8322f'][k % 4])); }
    // tiang lebar berlambang kota, lalu layar berbingkai putih
    c.bx(f, -.5, .5, -.78, .78, .55, 1.5, rgb('#6c6660')); c.bx(f, -.42, .42, -.7, .7, 1.5, 5.1, steel); c.panel(f(-.44, -.45), f(-.44, .45), 3.5, 4.65, back, 'CREST');
    for (const e of [-1, 1]) c.flat([[...f(-.43, e * .7)], [...f(-.43, e * 2)], [...f(-.43, e * .7)]].map((q, i) => [q[0], [4.4, 5.1, 5.1][i], q[1]]), [back[0], 0, back[1]], steel);
    c.bx(f, -.55, .55, -4.9, 4.9, 5.1, 10.5, W, true); c.bx(f, -.62, .62, -4.98, 4.98, 5.05, 5.6, steel, true); c.bx(f, -.3, .3, -.3, .3, 10.5, 10.75, steel);
    c.panel(f(-.58, -4.55), f(-.58, 4.55), 5.75, 10.2, back, 'LED', rgb('#ffffff', 1.9)); c.panel(f(.58, 4.55), f(.58, -4.55), 5.75, 10.2, [ux, uz], 'LED', rgb('#ffffff', 1.9));
    for (const b of [-3.9, .8]) { const q = f(0, b); c.limb([q[0], 10.5, q[1]], [q[0], 12, q[1]], .03, .02, 4, dark); }
    // lampu kuning berkedip dan rambu di depannya
    { const q = f(-1.6, .1); c.limb([q[0], .5, q[1]], [q[0], 3.3, q[1]], .05, .05, 6, steel); for (const e of [-.3, .3]) { const w = f(-1.75, e); for (let k = 0; k < 4; k++) c.limb([w[0], .55 + k * .2, w[1]], [w[0], .75 + k * .2, w[1]], .06, .06, 6, k % 2 ? dark : rgb('#e8b92c')); }
      c.bx(f, -1.72, -1.5, -.06, .26, 2.65, 3.6, dark); [['#4a1010', 3.42], ['#ffb01e', 3.13], ['#0f3a1c', 2.84]].forEach(([k, y]) => disc(-1.73, .1, y, .11, rgb(k, k === '#ffb01e' ? 2.4 : 1), -.02));
      disc(-1.62, -.42, 2.45, .3, rgb('#1a62b8')); disc(-1.62, .55, 2.45, .3, rgb('#c8202a')); c.bx(f, -1.72, -1.68, .36, .74, 2.4, 2.5, WW); c.bx(f, -1.72, -1.68, -.62, -.22, 2.4, 2.48, WW); c.bx(f, -1.64, -1.58, -.42, .55, 2.43, 2.47, steel); }
    // pulau segitiga di pertemuan jalan sebelah timur
    const isl = [6.7, 101.3, 9, 100.7, 12, 101.6, 13.4, 102.9, 11.6, 105.4, 9.5, 107.2, 8.6, 104.8]; c.prism(isl, 0, .26, rgb('#d8b22a'), WW, 'FLOW'); poly(isl);
    for (const [a, b, r] of [[8.3, 102, .5], [11.3, 102.5, .55], [10.4, 104.6, .5], [9.4, 105.6, .4]]) bush(c, a, b, r, .8, .2, r > .5 ? 'LEAF' : 'FLOW');
    // zebra dan garis henti sebelum videotron
    { const [cx, cz, hx, hz, w] = [-56.5, 87.7, .989, .1476, 7.7], q = (a, b) => [cx + hx * a - hz * b, cz + hz * a + hx * b], wh = rgb('#f2f2ee'), qd = (a0, a1, b0, b1) => c.flat([[...q(a0, b0)], [...q(a1, b0)], [...q(a1, b1)], [...q(a0, b1)]].map(e => [e[0], .055, e[1]]), [0, 1, 0], wh);
      for (let b = -w / 2 + .4; b < w / 2 - .4; b += 1) qd(-1.6, 1.6, b, b + .5); qd(-3.1, -2.75, -w / 2 + .3, w / 2 - .3); }
    // lampu taman antik bercabang dua
    for (const [a, b] of [[-62, 81.9], [-45, 79.6], [-29, 80.1], [-18, 82.2], [-82.95, 70], [-82.95, 52], [-82.95, 18], [-82.95, -14]]) { const k = rgb('#5a3024'); c.turn(a, b, [[.17, 0], [.17, .5], [.09, .65], [.07, 4.6], [.02, 5.1]], 6, k); circle(a, b, .17); for (const e of [-1, 1]) { c.limb([a, 4.1, b], [a + e * .75, 4.55, b], .03, .03, 4, k); c.limb([a + e * .75, 4.55, b], [a + e * .8, 4.2, b], .03, .03, 4, k); c.ball([a + e * .8, 4.02, b], .19, 8, 5, rgb('#fff6dc', 1.3)); } }
    // rambu peringatan dan papan reklame taman
    const sign = (sx, sz, n, w, h, y0, k) => { const t = [-n[1], n[0]], P = (e, o) => [sx + t[0] * e + n[0] * o, sz + t[1] * e + n[1] * o]; for (const e of w > 3 ? [-w / 2 + .3, w / 2 - .3] : [0]) { const [a, b] = P(e, 0); c.limb([a, 0, b], [a, y0 + h, b], .07, .07, 6, rgb('#5d6166')); circle(a, b, .1); } c.bx((a, b) => P(b, a), -.06, .06, -w / 2, w / 2, y0, y0 + h, steel, true); c.panel(P(w / 2, .09), P(-w / 2, .09), y0 + .08, y0 + h - .08, n, k); c.panel(P(-w / 2, -.09), P(w / 2, -.09), y0 + .08, y0 + h - .08, [-n[0], -n[1]], k); };
    const nS = [-.24, .97]; sign(33, 83, nS, 6, 3.2, 2.6, 'BILL'); sign(-34, 79.6, [-.5, .866], 4.6, 2.5, 2.2, 'BILL2'); sign(-41.5, 78.7, [-.5, .866], 4.2, 2.5, 1.6, 'BILL'); sign(-50, 78.6, [-.5, .866], 4.2, 2.5, 1.6, 'BILL2'); sign(-64.5, 81.7, [-.97, -.2], .8, .8, 2.1, 'CROSS'); sign(46, 85, nS, 1.6, 2.6, .6, 'BILL2'); sign(52, 85.4, nS, 1.6, 2.6, .6, 'BILL'); sign(58, 85.8, nS, 1.6, 2.6, .6, 'BILL2');
    { const px = -22.4, pz = 81.6, n = [-.97, -.24], t = [-n[1], n[0]]; c.limb([px, 0, pz], [px, 3.3, pz], .05, .05, 6, steel); circle(px, pz, .1); const v = uvOf('WARN'), P = (a, b) => [px + t[0] * a + n[0] * .07, 3 + b, pz + t[1] * a + n[1] * .07]; for (const o of [1, -1]) c.face([P(0, -.55), P(.55 * o, 0), P(0, .55), P(-.55 * o, 0)], [n[0] * o, 0, n[1] * o], [[v[0], v[1]], [v[2], v[1]], [v[2], v[3]], [v[0], v[3]]], WW); }
  }
  add(c, matte); add(cg, gloss);

  /* ===== pendopo alun-alun ===== */
  const roof = new GeoBuf(true);
  {
    const s = new Shape(), P = PEN, tl = rgb('#9c4432'), tl2 = rgb('#8a3a2b'), cream = rgb('#e6c98c'), br = rgb('#4a2517'), br2 = rgb('#6b3823');
    slab(F.tile, P.x0 - .8, P.x1 + .8, P.z0 - .6, P.z1 + .6, .045, .5, .5, rgb('#c9b9a0')); slab(F.tile, P.cx0 - .6, P.cx1 + .6, P.cz0 - .3, P.cz1 + .6, .049, .5, .5, rgb('#d8c9ae'));
    const eave = (o, y, h = .42) => { s.flat([[o[0], y, o[2]], [o[1], y, o[2]], [o[1], y, o[3]], [o[0], y, o[3]]], [0, -1, 0], cream); const L = [[[o[0], o[2]], [o[1], o[2]], [0, -1]], [[o[1], o[2]], [o[1], o[3]], [1, 0]], [[o[1], o[3]], [o[0], o[3]], [0, 1]], [[o[0], o[3]], [o[0], o[2]], [-1, 0]]]; for (const [a, b, n] of L) { const rep = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.4)); s.panel(b, a, y - h * .55, y + h * .45, n, 'FASC', WW, rep); s.panel(a, b, y - h * .55, y + h * .45, [-n[0], -n[1]], 'FASC', WW, rep); } };
    const ins = (o, d) => [o[0] + d, o[1] - d, o[2] + d, o[3] - d], bnd = (o, y0, y1, k) => s.bx(id, ...o, y0, y1, k);
    const two = (o, y, a, b, top) => { eave(o, y); const i1 = ins(o, a), hw = Math.min(i1[1] - i1[0], i1[3] - i1[2]) / 2; hip(roof, o, i1, y, y + a * .42, tl); bnd(ins(o, a - .02), y + a * .42 - .5, y + a * .42 + b, cream); bnd(ins(o, a - .06), y + a * .42 + b * .1, y + a * .42 + b * .25, br2); const o2 = ins(o, a - 1), y2 = y + a * .42 + b, h2 = hw + 1; eave(o2, y2, .34); const wx = i1[1] - i1[0] > i1[3] - i1[2], mid = wx ? [o2[0] + h2, o2[1] - h2, (o2[2] + o2[3]) / 2, (o2[2] + o2[3]) / 2] : [(o2[0] + o2[1]) / 2, (o2[0] + o2[1]) / 2, o2[2] + h2, o2[3] - h2]; hip(roof, o2, mid, y2, y2 + top, tl2); s.bx(id, mid[0] - .12, mid[1] + .12, mid[2] - .12, mid[3] + .12, y2 + top - .06, y2 + top + .12, br2); return [mid, y2 + top]; };
    const pillar = (x, z, h, r) => { s.bx((a, b) => [x + a, z + b], -r * 1.5, r * 1.5, -r * 1.5, r * 1.5, 0, .4, rgb('#8d8377')); s.turn(x, z, [[r, .4], [r * .85, h * .5], [r * .85, h - .8], [r * 1.35, h - .5], [r * 1.9, h - .05]], 8, k => k % 2 ? br : br2); circle(x, z, r * 1.6); };
    // sayap kiri dan kanan, lalu balai tengah yang lebih tinggi
    for (const [a, b] of [[P.x0, P.cx0 + 1], [P.cx1 - 1, P.x1]]) {
      two([a - 1.2, b + 1.2, P.z0 - 1.2, P.z1 + 1.2], 3.3, 2.5, .6, 2.1); bnd([a, b, P.z0, P.z0 + .14], 2.75, 3.3, cream); bnd([a, b, P.z1 - .14, P.z1], 2.75, 3.3, cream);
      const n = Math.round((b - a) / 4.4); for (let k = 0; k <= n; k++) for (const z of [P.z0 + .1, P.z1 - .1]) { const x = a + (b - a) * k / n; if (x > P.cx0 - .5 && x < P.cx1 + .5) continue; pillar(x, z, 3.3, .17); }
    }
    { const o = [P.cx0 - 1.6, P.cx1 + 1.6, P.cz0 - .9, P.cz1 + 1.4], [m, y] = two(o, 5.9, 2.8, .9, 3); for (const z of [P.cz0, P.cz1]) bnd([P.cx0, P.cx1, z - .1, z + .1], 5.1, 5.9, cream); for (const x of [P.cx0, P.cx1]) bnd([x - .1, x + .1, P.cz0, P.cz1], 5.1, 5.9, cream); for (const x of [P.cx0, P.cx1]) for (const z of [P.cz0, P.z0 + 3.4, P.z1 - 2, P.cz1]) pillar(x, z, 5.9, .24); for (const z of [P.cz0, P.cz1]) pillar(P.x, z, 5.9, .2); s.turn(P.x, (m[2] + m[3]) / 2, [[.22, 0], [.3, .25], [.12, .45], [.02, .9]], 6, br2, null, 1, y); }
    // trotoar bermotif, gentong tanah liat, tanaman berbentuk, gerobak berpayung
    slab(F.motif, -44, 42, -83.35, -81.2, .044, 1 / 2.15, 1 / 2.15, WW);
    for (let x = -35, k = 0; x < 35; x += 5, k++) { if (x > P.cx0 - 1 && x < P.cx1 + 1) continue; pot(s, x, -81.6, .44, .95, rgb('#a9532f')); if (k % 2) { s.limb([x, .9, -81.6], [x, 1.7, -81.6], .05, .05, 5, br2); s.ball([x, 2, -81.6], .62, seg(10), 5, WW, 'LEAF', .7); } else bush(s, x, -81.6, .55, .9, .85, 'FLOW'); circle(x, -81.6, .45); }
    cart(s, '#c9252c', -24, -81); cart(s, '#2f8f4e', 13, -81); cart(s, '#2a62b0', 23, -81);
    add(s, matte);
  }

  /* ===== tenda makanan Jalan Alun-Alun Timur ===== */
  {
    const s = new Shape(), CC = ['#d8322f', '#f2f0ea', '#2b6fc2', '#e8b92c', '#3f9a52', '#e07a2c', '#8b4aa0'].map(q => rgb(q)), gr = rgb('#4f9f6a'), x0 = 91.55, east = map.roads.find(r => r.n === 'Jalan Alun-Alun Timur' && r.p.some((v, i) => i % 2 === 0 && v > 95 && Math.abs(r.p[i + 1]) < 20));
    const xe = z => { const p = east?.p; if (p) for (let i = 0; i < p.length - 2; i += 2) { const a = p[i + 1], b = p[i + 3]; if ((z - a) * (z - b) <= 0 && a !== b) return Math.min(94.6, p[i] + (p[i + 2] - p[i]) * (z - a) / (b - a) - east.w / 2 - .45); } return 94; };
    slab(F.motif, 81, 84.75, -76, 81, .044, 1 / 3.75, 1 / 3.75, rgb('#d8b6a0'));
    let kk = 0;
    for (const [z0, z1] of STALLS) {
      const n = Math.round((z1 - z0) / 4), d = (z1 - z0) / n;
      for (let k = 0; k < n; k++) {
        const a = z0 + k * d, b = a + d, xa = xe(a), xb = xe(b), m = (x0 + xa) / 2, mb = (x0 + xb) / 2, yE = 2.75, yR = 3.55, ov = .3;
        F.tile.face([[x0 - .2, .05, a], [xa + .1, .05, a], [xb + .1, .05, b], [x0 - .2, .05, b]], [0, 1, 0], [[0, a / 2], [1.4, a / 2], [1.4, b / 2], [0, b / 2]], rgb('#9a8f88'));
        for (const [e0, e1, nx] of [[x0 - ov, x0 - ov, -1], [xa + ov, xb + ov, 1]]) {
          roof.face([[e0, yE, a], [e1, yE, b], [mb, yR, b], [m, yR, a]], [nx * .4, .9, 0], [[a / 1.2, 0], [b / 1.2, 0], [b / 1.2, 1.4], [a / 1.2, 1.4]], gr);
          const nb = lite ? 4 : 6; for (let q = 0; q < nb; q++) { const t0 = q / nb, t1 = (q + 1) / nb, X = t => e0 + (e1 - e0) * t, Z = t => a + d * t, cc = CC[(kk * 3 + q * (nx > 0 ? 5 : 1)) % 7]; for (const o of [1, -1]) s.flat([[X(t0) + nx * .02 * o, yE - .42, Z(t0)], [X(t1) + nx * .02 * o, yE - .42, Z(t1)], [X(t1) + nx * .02 * o, yE + .04, Z(t1)], [X(t0) + nx * .02 * o, yE + .04, Z(t0)]], [nx * o, 0, 0], cc); }
        }
        for (const [px, w] of [[x0, 0], [xa, 1]]) { s.bx((u, v) => [px + u, a + v], -.05, .05, -.05, .05, 0, yE, CC[(kk + w * 3) % 7]); circle(px, a, .09); if (k === n - 1) { const q = w ? xb : x0; s.bx((u, v) => [q + u, b + v], -.05, .05, -.05, .05, 0, yE, CC[(kk + 4) % 7]); circle(q, b, .09); } }
        if (kk % 3 !== 2) { s.panel([x0 - .02, a + .2], [x0 - .02, b - .2], 1.72, 2.28, [-1, 0], kk % 2 ? 'FOOD' : 'FOOD2'); s.panel([x0 + .02, b - .2], [x0 + .02, a + .2], 1.72, 2.28, [1, 0], kk % 2 ? 'FOOD' : 'FOOD2'); }
        // meja saji dan bangku plastik
        const mx = (m + mb) / 2; s.bx((u, v) => [mx + u, (a + b) / 2 + v], -.4, .4, -1.25, 1.25, 0, .82, CC[(kk * 2 + 1) % 7]); s.bx((u, v) => [mx + u, (a + b) / 2 + v], -.5, .5, -1.35, 1.35, .82, .88, W); s.bx((u, v) => [mx + u, (a + b) / 2 + v], -.25, .25, -.9, .5, .88, 1.35, rgb('#b9cdd4')); poly([mx - .5, (a + b) / 2 - 1.35, mx + .5, (a + b) / 2 - 1.35, mx + .5, (a + b) / 2 + 1.35, mx - .5, (a + b) / 2 + 1.35]);
        kk++;
      }
      for (const [z, n] of [[z0, -1], [z1, 1]]) { const xa = xe(z); s.flat([[x0 - .3, 2.75, z], [xa + .3, 2.75, z], [(x0 + xa) / 2, 3.55, z]], [0, 0, n], CC[3]); }
    }
    add(s, matte);
  }

  /* ===== pagar alun-alun dan bundaran palem di sudut ===== */
  {
    const s = new Shape(), ungu = rgb('#7c6064'), terra = rgb('#b5593f'), rail = rgb('#8f6f2c'), rd = opt.roadDist || (() => 9), D = Math.PI / 180;
    const arc = (k, r, a0, a1) => { const n = 5, o = []; for (let i = 0; i <= n; i++) { const a = (a0 + (a1 - a0) * i / n) * D; o.push([CORNER[k][0] + Math.cos(a) * r, CORNER[k][1] + Math.sin(a) * r]); } return o; };
    const lines = [
      [[-43, -80], ...arc('bl', 7, -22, 122), ...arc('bd', 7.1, -115, 36), [-43, 73.6], [-34.8, 73.1], [-18, 74.6], [-6.4, 75.4]],
      [[20.4, 76.2], ...arc('tg', 7, -181, -64), ...arc('tl', 7, 60, 213), [42.5, -80]],
    ];
    const tiang = (x, z, ux, uz) => { const f = (u, v) => [x + ux * u - uz * v, z + uz * u + ux * v]; s.bx(f, -.27, .27, -.27, .27, 0, .86, ungu); s.bx(f, -.33, .33, -.33, .33, .86, .96, terra); };
    for (const L of lines) {
      const had = new Set(), P = (x, z, ux, uz) => { const k = Math.round(x * 4) + ',' + Math.round(z * 4); if (!had.has(k)) { had.add(k); tiang(x, z, ux, uz); } };
      for (let i = 0; i < L.length - 1; i++) {
        const [ax, az] = L[i], len = Math.hypot(L[i + 1][0] - ax, L[i + 1][1] - az), ux = (L[i + 1][0] - ax) / len, uz = (L[i + 1][1] - az) / len, n = Math.max(1, Math.round(len / 3.6)), d = len / n;
        for (let k = 0; k < n; k++) {
          const x = ax + ux * d * k, z = az + uz * d * k, f = (u, v) => [x + ux * u - uz * v, z + uz * u + ux * v]; let ok = true;
          for (let q = 0; q <= 6; q++) { const [a, b] = f(d * q / 6, 0); if (rd(a, b) < .3) ok = false; }       // ada jalan setapak: dibiarkan terbuka sebagai pintu
          if (!ok) continue;
          P(x, z, ux, uz); P(...f(d, 0), ux, uz); poly(rect(f, -.25, d + .25, -.27, .27));
          const nl = [uz, -ux], nr = [-uz, ux]; s.panel(f(0, -.14), f(d, -.14), 0, .36, nl, 'BATU'); s.panel(f(d, .14), f(0, .14), 0, .36, nr, 'BATU'); s.bx(f, .2, d - .2, -.18, .18, .36, .43, terra);
          // tanaman pagar di sisi dalam (dalam = kanan arah garis pertama, kiri garis kedua)
          const e = (MONAS[0] - x) * -uz + (MONAS[1] - z) * ux > 0 ? 1 : -1, a = e * .3, b = e * .72, y = .8; s.panel(e < 0 ? f(0, b) : f(0, a), e < 0 ? f(d, b) : f(d, a), 0, y, nl, 'LEAF'); s.panel(e < 0 ? f(d, a) : f(d, b), e < 0 ? f(0, a) : f(0, b), 0, y, nr, 'LEAF');
          { const [u0, v0, u1, v1] = uvOf('LEAF'), q = [f(0, a), f(d, a), f(d, b), f(0, b)]; s.face(q.map(t => [t[0], y, t[1]]), [0, 1, 0], [[u0, v0], [u1, v0], [u1, v0 + (v1 - v0) * .3], [u0, v0 + (v1 - v0) * .3]], WW); }
          for (const yy of [.56, .74]) s.bx(f, .2, d - .2, -.014, .014, yy, yy + .03, rail);
          if (!lite) for (let u = .5; u < d - .3; u += .45) s.bx(f, u - .012, u + .012, -.012, .012, .43, .76, rail);
        }
      }
    }
    // bak besar berpohon bonsai di kedua ujung lengkung
    for (const [k, r, a] of [['bd', 7.1, -115], ['bd', 7.1, 36], ['bl', 7, -22], ['bl', 7, 122], ['tl', 7, 60], ['tl', 7, 213], ['tg', 7, -64], ['tg', 7, -181]]) {
      const x = CORNER[k][0] + Math.cos(a * D) * r, z = CORNER[k][1] + Math.sin(a * D) * r, f = (u, v) => [x + u, z + v]; if (rd(x, z) < .2) continue;
      s.bx(f, -.55, .55, -.55, .55, 0, .95, ungu); s.bx(f, -.62, .62, -.62, .62, .95, 1.06, terra); s.limb([x, 1, z], [x + .12, 2.3, z], .07, .05, 6, rgb('#5a4030')); s.ball([x + .12, 2.75, z], .85, seg(12), 6, WW, 'LEAF', .68); circle(x, z, .62);
    }
    for (const [x, z] of Object.values(CORNER)) {
      const S = seg(28), R = 3.5; s.turn(x, z, [[R + .2, 0], [R + .2, .14], [R, .14]], S, rgb('#b9b0a2')); s.turn(x, z, [[R - .15, .05], [R - .1, .55], [R - .6, .62]], S, WW, 'LEAF', 4); s.turn(x, z, [[R - .6, .5], [2, .72], [.3, .8], [0, .8]], S, WW, 'FLOW', 4);
      const n = lite ? 24 : 44, q = R + .06; for (let i = 0; i < n; i++) { const a = i / n * TAU, b = (i + .5) / n * TAU, p = [x + Math.cos(a) * q, z + Math.sin(a) * q], m = [x + Math.cos(b) * q, z + Math.sin(b) * q]; s.limb([p[0], .1, p[1]], [p[0], .44, p[1]], .013, .013, 3, rail); s.limb([p[0], .44, p[1]], [m[0], .54, m[1]], .013, .013, 3, rail); const e = (i + 1) / n * TAU; s.limb([m[0], .54, m[1]], [x + Math.cos(e) * q, .44, z + Math.sin(e) * q], .013, .013, 3, rail); }
      circle(x, z, R + .15);
    }
    cart(s, '#e9e9e4', -26.5, 80.6); cart(s, '#3f9a52', -20, 81.7);
    add(s, matte);
  }
  add(roof, roofM);
  add(F.tile, floor(tile), false); add(F.cube, floor(cube), false); add(F.motif, floor(motif), false);
  return extra;
}
