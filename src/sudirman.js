import * as THREE from 'three';
import { TAU, canvasTex, rng, noise, GeoBuf, pointInPoly } from './geo.js';
import { weather } from './surface.js';
import { C, Shape, rgb } from './landmarks.js';

/* Jl. Kolonel Marhadi - Jl. Panglima Sudirman sampai Tugu 0 km, kereta di Jl. Bogowonto, Whoosh di simpang Jl. Kutai - Agus Salim,
   dan muka Timbul Jaya Plaza. Dipanggil dari pahlawan.js; alat bentuknya dipinjam dari sana lewat `kit`.

   Letak: denah kereta Bogowonto, Whoosh, dan semua gedung dari OSM. Isi median, trotoar, dan bundaran lampu dari foto Street View
   (Nov 2024 dan Sep 2025). Bentuk Timbul Jaya dari foto lama. Rinciannya di docs/jalan-pahlawan.md. */
const LAMP = [20.6, 215.7];                 // FOTO bundaran lampu bunga, di selatan mulut Jl. Kutai
const W1 = 4.5, W2 = 5.5, WALK = 3.2;       // setengah badan jalan sebelum dan sesudah kedua arah bertemu (x sekitar 135)
const half = x => x < 126 ? W1 : x > 138 ? W2 : W1 + (x - 126) / 12 * (W2 - W1);
const LONG = [[27.5, 50.6], [56.2, 74.6]];  // FOTO median bertembok pastel; jedanya untuk dua penyeberangan OSM
const BOX = [80.9, 83.3, 85.7, 93.2, 95.6, 98, 100.4, 102.8], TUB = 89.4, BAR = [105.2, 107, 108.8], ROUND = 111.6;
const SHOPS = { paris: [115, 102], khas: [268, 125], niaga: [257, 156], niaga2: [266, 158], pos: [273, 160], bata: [306, 125], jaya: [299, 163], sinar: [121.5, 139.5], motor: [141, 140], motor2: [133.4, 140] };
const TRAIN = { depan: [89, 131], tengah: [71, 142.2], belakang: [43.6, 167.2], kutai: [32.6, 182.8], teras: [73, 145], teras2: [46.5, 169.5], whoosh: [29, 193.4] };

const along = p => { const o = []; for (let i = 0; i < p.length - 2; i += 2) { const L = Math.hypot(p[i + 2] - p[i], p[i + 3] - p[i + 1]), n = Math.max(1, Math.round(L)); for (let k = 0; k < n; k++) o.push([p[i] + (p[i + 2] - p[i]) * k / n, p[i + 1] + (p[i + 3] - p[i + 1]) * k / n]); } o.push([p.at(-2), p.at(-1)]); return o; };
const zAt = (P, x) => { for (let i = 1; i < P.length; i++) if (P[i][0] >= x) { const a = P[i - 1], b = P[i], t = (x - a[0]) / (b[0] - a[0] || 1); return a[1] + (b[1] - a[1]) * t; } return P.at(-1)[1]; };
const seg2 = (x, z, p) => { let d = 1e9; for (let i = 0; i < p.length - 2; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / L)) : 0; d = Math.min(d, Math.hypot(x - p[i] - t * dx, z - p[i + 1] - t * dz)); } return d; };

/* ---------- peta ---------- */
export function prepSudirman(map) {
  const has = (r, x, z) => r.p.some((_, i) => i % 2 === 0 && Math.hypot(r.p[i] - x, r.p[i + 1] - z) < .1);
  const north = map.roads.find(r => r.n === 'Jalan Panglima Besar Sudirman' && has(r, 27.69, 96.34) && has(r, 137.34, 122.08)), south = map.roads.find(r => has(r, 25.09, 106.83) && has(r, 119.22, 122.79)), last = map.roads.find(r => has(r, 137.34, 122.08) && has(r, 260.81, 141.78));
  if (!north || !south || !last) return null;
  north.w = south.w = W1 * 2; for (const r of map.roads) if (/Sudirman|Kolonel Marhadi|Agus Salim|Kutai/.test(r.n || '')) r.yk = 1;
  // bundaran lampu di simpang Kutai: simpul jalan bergeser sedikit ke barat laut supaya arus memutarinya
  for (const r of map.roads) for (let i = 0; i < r.p.length; i += 2) if (Math.hypot(r.p[i] - 17.53, r.p[i + 1] - 212.13) < .1) { r.p[i] = 15.7; r.p[i + 1] = 211.4; }
  const get = ([x, z]) => map.buildings.find(b => pointInPoly(x, z, b.p)), B = {};
  for (const [k, q] of Object.entries({ ...SHOPS, ...TRAIN })) { const b = get(q); if (b) { B[k] = b; b.skip = 1; b.k = 'custom'; } }
  for (const k of ['whoosh', 'teras', 'teras2']) if (B[k]) B[k].open = 1;          // bisa dilewati di bawahnya; tiangnya tetap padat
  const N = along([...north.p, ...last.p.slice(2)]), S = along([...south.p.slice(10), 137.34, 122.08, ...last.p.slice(2)]);
  const axis = [...north.p, ...last.p.slice(2)], axisS = south.p.slice(10), dist = (x, z) => Math.min(seg2(x, z, axis) - half(x), seg2(x, z, axisS) - half(x));
  // denah OSM di deretan Toko Paris menempel ke aspal: muka gedungnya dimundurkan supaya trotoarnya tidak putus (foto)
  for (const b of map.buildings) { let moved = 0; for (let i = 0; i < b.p.length; i += 2) { if (b.p[i] < 104 || b.p[i] > 152 || b.p[i + 1] < 100 || b.p[i + 1] > 118) continue; const d = seg2(b.p[i], b.p[i + 1], axis) - half(b.p[i]); if (d < 2.7) { b.p[i + 1] -= 2.7 - d; moved = 1; } } if (moved) b.rf = 'flat'; }
  // pagar dan teras toko mundur sampai batas trotoar
  for (const b of map.buildings) {
    if (b.f == null || !b.fd || b.skip) continue; const p = b.p, j = (b.f + 1) % (p.length / 2), x = (p[b.f * 2] + p[j * 2]) / 2, z = (p[b.f * 2 + 1] + p[j * 2 + 1]) / 2;
    if (x < 20 || x > 285 || z < 95 || z > 165) continue; const d = dist(x, z); if (d < 9) b.fd = Math.max(0, Math.min(b.fd, d - WALK - .1));
  }
  const Z = map.crossings ||= [];
  for (const [r, x, z] of [[north, 54.21, 101.92], [south, 52.65, 111.5], [north, 78.2, 106.2], [south, 77.2, 115.66]]) { let u = null, bd = 1e9; for (let i = 0; i < r.p.length - 2; i += 2) { const d = seg2(x, z, r.p.slice(i, i + 4)); if (d < bd) { bd = d; const dx = r.p[i + 2] - r.p[i], dz = r.p[i + 3] - r.p[i + 1], L = Math.hypot(dx, dz); u = [dx / L, dz / L]; } } Z.push({ x, z, ux: u[0], uz: u[1], w: r.w, own: 1 }); }
  Z.push({ x: 306.5, z: 149.5, ux: .985, uz: .17, w: 11, own: 1 }, { x: 285.4, z: 166, ux: -.05, uz: .998, w: 7.7, own: 1 });
  Z.push({ x: 15.9, z: 198.5, ux: .065, uz: .998, w: 7.7, own: 1 });
  // lantai keras: halaman parkir Timbul Jaya, mulut Bogowonto, pelataran di bawah Whoosh
  const paved = p => map.areas.push({ t: 'paved', p }); paved([297, -213, 322, -210, 319, -178, 294, -181]); paved([88, 129, 97, 122.6, 121, 126, 114, 134, 90, 141]); paved([20.3, 186, 23, 177, 29, 180, 38, 205, 39, 208.4, 21, 208.4]);
  for (const [r, sg, x0] of [[axis, -1, 104], [[...axisS, ...axis.slice(axis.length - last.p.length + 2)], 1, 27]]) for (let i = 0; i < r.length - 2; i += 2) { if (r[i + 2] < x0) continue; const a = [Math.max(r[i], x0), r[i + 1] + (r[i + 3] - r[i + 1]) * Math.max(0, (x0 - r[i]) / (r[i + 2] - r[i]))], b = [Math.min(r[i + 2], 281), r[i + 3]]; paved([a[0], a[1] + 3 * sg, b[0], b[1] + 3 * sg, b[0], b[1] + 14 * sg, a[0], a[1] + 14 * sg]); }
  // aspal simpang yang lebih lebar daripada pita jalan di OSM: simpang Tugu, simpang Kutai, mulut Bogowonto
  const apron = (w, ...p) => (map.aprons ||= []).push({ t: 'apron', w, r: 4.5, p, yk: 1, o: 1 }); apron(11.5, 280.5, 145.1, 287.29, 146.28, 303, 148.9); apron(11.5, 289.3, 130, 287.29, 146.28, 285.6, 162); // sudut simpang Tugu membulat lebar (foto: dari zebra sampai Tugu sekitar 20 m)
  apron(8, 274, 139, 285, 129); apron(7, 274, 148, 284, 157); apron(8, 291, 130, 301.5, 143.5); apron(5, 288, 158, 299, 150); map.wide = { x: 291.6, z: 141, arms: [{ ux: -1, uz: 0, ds: 30.4, fwd: 9.6 }, { ux: 0, uz: -1, ds: 11.4, fwd: 7.6 }] }; map.trees = map.trees.filter(t => !map.aprons.some(q => seg2(t[0], t[1], q.p) < q.w / 2 + 1)); map.lamps = map.lamps.filter(t => Math.hypot(t[0] - 287, t[1] - 146) > 24);
  apron(9, 17.5, 212.1, 22.4, 216.2); apron(11, 17.53, 212.13, 19.1, 221.6); apron(12, 104.5, 119.5, 100.2, 127.6);
  const kereta = Object.values(TRAIN).map(get).filter(Boolean);      // dicari sekali, bukan untuk tiap pohon dan lampu
  const bad = (x, z) => dist(x, z) < .5 || kereta.some(b => (pointInPoly(x, z, b.p) || seg2(x, z, [...b.p, b.p[0], b.p[1]]) < 1.6)) || Math.hypot(x - LAMP[0], z - LAMP[1]) < 4 || (x > 296 && x < 318 && z > -212 && z < -180);
  map.trees = map.trees.filter(t => !bad(t[0], t[1]) && !(x => x > 100 && x < 280 && dist(x, t[1]) < 3.6)(t[0])); map.lamps = map.lamps.filter(q => { const x = q[0], d = dist(x, q[1]); return !(x > 27 && x < 282 && d < 5) && !bad(x, q[1]); });
  const mid = x => (zAt(N, x) + zAt(S, x)) / 2;
  // pohon di median: palem di median panjang, dua pohon besar di bak bunga
  for (const [a, b] of LONG) for (let x = a + 2.5; x < b - 1.5; x += 5.6) map.trees.push([x, mid(x), .92, 2]);
  map.trees.push([TUB, mid(TUB), .98, 0], [ROUND, mid(ROUND), .92, 0]);
  for (const [x, z] of [[314, -211.5], [316, -178.5]]) map.trees.push([x, z, 1, 2]);
  (map.noPass ||= []).push(...[32, 48, 64, 80, 96, 110].map(x => [x, mid(x)]), LAMP); (map.islands ||= []).push({ x: LAMP[0], z: LAMP[1], r: 1.9 }, { x: ROUND, z: mid(ROUND), r: .8 });
  return { B, N, S, mid, dist };
}

/* ---------- gambar bersama ---------- */
Object.assign(C, {
  D_BOX: [48, 0, 256, 88], D_WARN: [312, 0, 512, 40], D_PAST: [312, 48, 256, 64], D_LEAF: [832, 0, 96, 128], D_GLAS: [576, 48, 248, 200], D_SHOP: [48, 96, 256, 128], D_WIN: [312, 120, 256, 96], D_GRW: [48, 232, 256, 112],
  D_CURT: [312, 224, 160, 128], D_SCAL: [480, 256, 340, 72], D_FACE: [832, 136, 184, 184], D_RAIL: [0, 360, 1024, 112], D_COACH: [0, 480, 1024, 112], D_WHO: [0, 600, 1024, 112], D_DAUN: [832, 328, 184, 28],
});
const TAGS = [['TOKO PARIS', '', '#1f3f9a', '#f3cf3a'], ['Khas Madiun', '', '#ffffff', '#c3222c'], ['POS POLISI TUGU', 'KOTA MADIUN', '#ffffff', '#7a1c33'], ['NIAGA', '', '#d6a72c', '#ded6c4'], ['TOKO SINAR', '', '#22407f', '#dfe9f2'],
  ['POS POLISI ALON-ALON', '', '#ffffff', '#555b63'], ['SAMUDRA', 'supermarket & dept. store', '#22407f', '#f4f6f8'], ['TIMBUL JAYA PLAZA', '', '#c4242c', '#f6e3c4'], ['TOKO JAYA SENTOSA', '', '#22407f', '#dcecf6'], ['MOTOR LISTRIK', '', '#ffffff', '#c8202a'], ['JL. PANGLIMA SUDIRMAN', '', '#2a1a10', '#c98a2c'], ['OLEH-OLEH MADIUN', '', '#4a3b9a', '#ffffff']];
TAGS.forEach((_, i) => { C['D_S' + i] = [(i % 3) * 340 + 4, 724 + Math.floor(i / 3) * 72, 328, 60]; });

function atlas(lite) {
  const N = lite ? 1024 : 2048, r = rng(311);
  return canvasTex(N, N, g => {
    g.scale(N / 1024, N / 1024); g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 1024);
    const cell = (k, f) => { const [x, y, w, h] = C[k]; g.save(); g.beginPath(); g.rect(x - 3, y - 3, w + 6, h + 6); g.clip(); g.translate(x, y); f(w, h); g.restore(); };
    const fill = (c, w, h) => { g.fillStyle = c; g.fillRect(-4, -4, w + 8, h + 8); }, R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    const text = (s, x, y, max, size, color, al = 'center') => { let z = size; do { g.font = `900 ${z}px "Arial Black", Arial, sans-serif`; z--; } while (g.measureText(s).width > max && z > 6); g.fillStyle = color; g.textAlign = al; g.textBaseline = 'middle'; g.fillText(s, x, y); };
    // bak tanaman kuningan berukir sulur
    cell('D_BOX', (w, h) => { fill('#c08a2e', w, h); g.strokeStyle = '#2b1d0c'; g.lineWidth = 3; for (const e of [0, 1]) { g.save(); if (e) { g.translate(w, 0); g.scale(-1, 1); } for (const [x, y, q] of [[34, 34, 15], [30, 62, 10], [56, 54, 9], [84, 40, 11], [106, 58, 8]]) { g.beginPath(); for (let t = 0; t < 9; t += .4) { const a = q * t / 9; g.lineTo(x + Math.cos(t) * a, y + Math.sin(t) * a); } g.stroke(); } g.restore(); } R('#1c2430', -4, -4, w + 8, 12); for (let x = 0; x < w; x += 32) { g.fillStyle = '#1c2430'; g.beginPath(); g.arc(x + 16, h, 7, Math.PI, 0); g.fill(); g.beginPath(); g.arc(x, 7, 7, 0, Math.PI); g.fill(); } });
    cell('D_WARN', (w, h) => { fill('#e08a22', w, h); for (const x of [0, w / 2]) { text('AWAS LICIN', x + 158, h / 2 + 1, 170, 27, '#1a1410'); g.strokeStyle = '#1a1410'; g.lineWidth = 6; for (let k = 0; k < 3; k++) { g.beginPath(); g.moveTo(x + 28 + k * 16, 8); g.lineTo(x + 16 + k * 16, h / 2); g.lineTo(x + 28 + k * 16, h - 8); g.stroke(); } } });
    cell('D_PAST', (w, h) => { fill('#b9b2ab', w, h); const cs = ['#9db6dd', '#c7a3c9', '#e6d58c', '#93c7a4', '#d9c9de', '#e0a7a7', '#a5c9d8']; for (let y = 0; y < 4; y++) for (let x = -1; x < 8; x++) { g.fillStyle = cs[Math.floor((x * 2 + y + 14) / 2) % cs.length]; g.fillRect(x * 32 + (y % 2) * 16 + 1, y * 16 + 1, 30, 14); } });
    cell('D_LEAF', (w, h) => { fill('#2f9a52', w, h); g.save(); g.beginPath(); g.ellipse(w / 2, h / 2, w * .4, h * .46, 0, 0, TAU); g.clip(); R('#f0b72c', 0, 0, w, h); g.strokeStyle = '#1b1712'; g.lineWidth = 6; for (let y = -10; y < h + 40; y += 17) { g.beginPath(); g.moveTo(6, y - 16); g.quadraticCurveTo(w / 2 - 8, y - 4, w / 2, y + 8); g.quadraticCurveTo(w / 2 + 8, y - 4, w - 6, y - 16); g.stroke(); } g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke(); g.restore(); });
    cell('D_GLAS', (w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#7c6238'); q.addColorStop(.6, '#c79a52'); q.addColorStop(1, '#5a3f22'); g.fillStyle = q; g.fillRect(-4, -4, w + 8, h + 8); for (let k = 0; k < 26; k++) { g.fillStyle = `rgba(255,${190 + r() * 60},${110 + r() * 80},${.12 + r() * .3})`; g.fillRect(r() * w, r() * h, 8 + r() * 26, 6 + r() * 16); } g.fillStyle = '#f0e6d4'; for (let x = 0; x <= w; x += 31) g.fillRect(x - 1.5, -4, 3, h + 8); for (let y = 0; y <= h; y += 40) g.fillRect(-4, y - 1.5, w + 8, 3); });
    cell('D_SHOP', (w, h) => { fill('#2a2320', w, h); for (let k = 0; k < 4; k++) { const x = k * 64; const q = g.createLinearGradient(0, 14, 0, h); q.addColorStop(0, 'rgba(255,214,150,.6)'); q.addColorStop(1, 'rgba(120,80,50,.15)'); g.fillStyle = q; g.fillRect(x + 6, 14, 52, h - 20); for (let y = 0; y < 4; y++) for (let i = 0; i < 6; i++) { const q = 7 + r() * 9; g.fillStyle = `hsl(${r() < .6 ? 20 + r() * 30 : r() * 360},${18 + r() * 22}%,${34 + r() * 30}%)`; g.fillRect(x + 8 + i * 8, 43 + y * 22 - q, 7, q); } R('#8f8a82', x, 0, 5, h); } R('#6b6660', 0, 0, w, 12); });
    cell('D_WIN', (w, h) => { fill('#fff', w, h); for (let k = 0; k < 4; k++) { R('#6b3a28', k * 64 + 5, 14, 54, 66); R('#29343b', k * 64 + 9, 18, 21, 58); R('#334049', k * 64 + 34, 18, 21, 58); } });
    cell('D_GRW', (w, h) => { fill('#f2f3ee', w, h); for (const x of [14, 142]) { R('#4d9a35', x, 20, 100, 78); for (let i = 0; i < 3; i++) { R(i === 1 ? '#2c3a2c' : '#26343a', x + 5 + i * 32, 42, 27, 52); R('#d8e2d8', x + 7 + i * 32, 46, 8, 34); } R('#2d4a26', x + 5, 24, 91, 13); } });
    cell('D_CURT', (w, h) => { fill('#a7d9c0', w, h); R('#d9ecee', 26, 20, 108, 82); g.strokeStyle = '#c9a48a'; g.lineWidth = 4; for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(26 + k * 36, 20); g.lineTo(26 + k * 36, 102); g.moveTo(26, 20 + k * 27); g.lineTo(134, 20 + k * 27); g.stroke(); } g.fillStyle = '#d9786c'; for (const e of [0, 1]) { g.save(); if (e) { g.translate(w, 0); g.scale(-1, 1); } g.beginPath(); g.moveTo(0, 4); g.lineTo(80, 4); g.quadraticCurveTo(52, 40, 34, 62); g.quadraticCurveTo(24, 92, 30, 118); g.lineTo(2, 118); g.fill(); g.restore(); } for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(20 + k * 40, 6, 20, 0, Math.PI); g.fill(); } g.fillStyle = '#3f8f76'; for (let k = 0; k < 16; k++) { g.beginPath(); g.ellipse(k * 11, h - 6, 5, 16, (k % 3 - 1) * .5, 0, TAU); g.fill(); } });
    cell('D_SCAL', (w, h) => { fill('#fbfaf7', w, h); for (const y of [0, h]) for (let x = 0, k = 0; x <= w; x += 34, k++) { g.fillStyle = k % 2 ? '#5b46a8' : '#d8433f'; g.beginPath(); g.arc(x, y, 15, 0, TAU); g.fill(); } text('OLEH-OLEH MADIUN', w / 2, h / 2, w - 30, 30, '#4a3b9a'); });
    // muka kereta: topeng biru, kaca gelap, bawah merah
    cell('D_FACE', (w, h) => { fill('#2468c8', w, h); R('#c42a2c', -4, 128, w + 8, 60); g.fillStyle = '#14181c'; g.beginPath(); g.moveTo(26, 42); g.lineTo(158, 42); g.lineTo(166, 104); g.lineTo(150, 116); g.lineTo(34, 116); g.lineTo(18, 104); g.fill(); g.fillStyle = 'rgba(150,190,210,.22)'; g.beginPath(); g.moveTo(40, 46); g.lineTo(90, 46); g.lineTo(60, 112); g.lineTo(34, 112); g.fill(); R('#1b1e22', 52, 124, 80, 13); for (const [x, y, q] of [[80, 20, 8], [104, 20, 8], [28, 128, 7], [156, 128, 7], [24, 150, 6], [40, 150, 6], [144, 150, 6], [160, 150, 6]]) { g.fillStyle = '#2a2d31'; g.beginPath(); g.arc(x, y, q + 2, 0, TAU); g.fill(); g.fillStyle = '#fff3cf'; g.beginPath(); g.arc(x, y, q - 1, 0, TAU); g.fill(); } });
    cell('D_DAUN', (w, h) => { fill('#8c8c8c', w, h); for (let i = 0; i < 900; i++) { const v = 90 + r() * 165; g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath(); g.ellipse(r() * w, r() * h, 3.2, 1.3, r() * 3, 0, TAU); g.fill(); } });
    const side = (k, body) => cell(k, body), win = (x, y, w, h, c = '#1d252b') => { R('#dfe3e4', x - 3, y - 3, w + 6, h + 6); R(c, x, y, w, h); R('#9aa7ac', x, y + h * .3, w, 2); };
    // badan kereta: atas = atap, bawah = lantai
    side('D_RAIL', (w, h) => { fill('#d9dcdd', w, h); R('#eef0f0', -4, -4, w + 8, 20); const red = '#c62a2d'; R(red, 0, 18, 250, h); g.fillStyle = red; g.beginPath(); g.moveTo(250, 18); g.lineTo(300, 18); g.lineTo(250, 70); g.fill(); g.beginPath(); g.moveTo(560, h); g.lineTo(700, 18); g.lineTo(w + 4, 18); g.lineTo(w + 4, h + 4); g.fill(); R('#2468c8', 0, 0, 20, h); g.fillStyle = 'rgba(0,0,0,.12)'; for (let y = 74; y < h; y += 6) g.fillRect(240, y, 480, 1.5); const door = x => { R('#a81f24', x, 24, 62, h - 24); R('#1b2126', x + 7, 32, 19, 40); R('#1b2126', x + 36, 32, 19, 40); R('#6d1216', x + 30, 24, 2, h); }; R('#1b2126', 36, 30, 30, 44); door(150); door(520); door(880); for (const x of [300, 380, 640, 720, 800]) win(x, 34, 60, 32); });
    side('D_COACH', (w, h) => { fill('#a9a7a1', w, h); R('#c9cac7', -4, -4, w + 8, 18); R('#a65a3c', 0, 14, 120, h); for (let y = 72; y < h; y += 6) R('rgba(70,60,50,.35)', 0, y, w, 1.5); for (let k = 0; k < 9; k++) win(150 + k * 86, 32, 58, 30); R('#8b8a84', 940, 22, 50, h); R('#1b2126', 950, 32, 30, 36); for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(130,80,50,${r() * .25})`; g.fillRect(r() * w, 18 + r() * 70, 3 + r() * 8, 10 + r() * 34); } });
    side('D_WHO', (w, h) => { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#f1f3f4'); q.addColorStop(.3, '#d9dddf'); q.addColorStop(1, '#8f979c'); g.fillStyle = q; g.fillRect(-4, -4, w + 8, h + 8); const red = '#cf2a30'; R(red, -4, 4, w + 8, 4); R('#1a1d21', 120, 32, w, 26); R(red, 60, 59, w, 4); for (let x = 190; x < w - 30; x += 52) { R('#3b444b', x, 36, 34, 18); } R('#26292d', -4, h - 18, w + 8, 24); R(red, 0, h - 24, 330, 6); for (let x = 330; x < w; x += 26) R(red, x, h - 24, 15, 6); for (const x of [340, 680]) R('#55595d', x, 0, 3, h); R(red, w - 12, 0, 16, h); });
    TAGS.forEach(([a, b, ink, bg], i) => cell('D_S' + i, (w, h) => { fill(bg, w, h); if (i === 2) { R('#f1efec', -4, 36, w + 8, 30); text(a, w / 2, 19, w - 20, 30, ink); text(b, w / 2, 50, w - 90, 20, '#1d1d22'); } else if (b) { text(a, w / 2, 24, w - 30, 36, ink); text(b, w / 2, 50, w - 40, 13, '#c4242c'); } else text(a, w / 2, h / 2 + 1, w - 22, 40, ink); }));
  }, false);
}

/* ---------- pembangunan ---------- */
export function buildSudirman(map, plan, kit) {
  const { sector, facade, frame, word, circle, poly, floor, roadDist, lite, zebras, put, tubs, clear, huruf, first } = kit, { B, N, S, mid } = plan, Q = lite ? .6 : 1, seg = n => Math.max(6, Math.round(n * Q));
  const tex = atlas(lite), matte = weather(new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .74 })), gloss = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .28, metalness: .15 });
  const paint = new THREE.MeshStandardMaterial({ map: huruf.m.map, vertexColors: true, roughness: .6, alphaTest: .35, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), flat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  const WW = rgb('#ffffff'), dark = rgb('#1b1c1f'), gold = rgb('#cf9d35'), iron = rgb('#24262a'), green = [rgb('#6fa548'), rgb('#86bd57'), rgb('#588f3c'), rgb('#a0cc68')], bloom = [rgb('#e08ae8'), rgb('#ff7c9c'), rgb('#c08cf0')], r = rng(47), up = [0, 1, 0];
  const P3 = (f, u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; }, leafy = (s, x, y, z, q, k, col = green) => { for (let i = 0; i < (lite ? 2 : 3); i++) { const a = k * 1.7 + i * 2.1; s.ball([x + Math.cos(a) * q * .5, y + (i - 1) * q * .45, z + Math.sin(a) * q * .5], q * .72, 6, 4, col[(k + (col === green ? i : 0)) % col.length], 'D_DAUN', .8); } };
  // tulisan di aspal, dibaca pengendara yang melaju ke arah (dx, dz)
  const road = (b, i, x, z, d, h, stretch = 1) => { const [u0, v0, u1, v1, k] = huruf.at[i], w = k * h / 2 * stretch, rx = -d[1], rz = d[0], p = (a, e) => [x + rx * a + d[0] * e, .06, z + rz * a + d[1] * e]; b.face([p(-w, 0), p(w, 0), p(w, h), p(-w, h)], up, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], WW); };
  const tan = (P, i) => { const a = P[Math.max(0, i - 2)], b = P[Math.min(P.length - 1, i + 2)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; };
  const mf = x => { const a = mid(x - 1.5), b = mid(x + 1.5); return frame(x, mid(x), Math.atan2(b - a, 3)); };         // kerangka median: u ke timur, v ke selatan

  /* ===== trotoar gelap berjalur pemandu ===== */
  const walkT = canvasTex(256, 256, (g, w, h) => { for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = 52 + r() * 22; g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(x * 32 + 1, y * 32 + 1, 30, 30); } g.fillStyle = '#c98a3a'; g.fillRect(120, 0, 26, h); g.fillStyle = 'rgba(60,30,0,.4)'; for (let y = 0; y < 8; y++) g.fillRect(120, y * 32, 26, 2); noise(g, w, h, 2500, 30, 150, r); });
  const cross = map.roads.filter(q => q.w >= 5 && !/Sudirman/.test(q.n || '') && q.t !== 'pedestrian' && q.p.some((_, i) => i % 2 === 0 && q.p[i] > -20 && q.p[i] < 330 && q.p[i + 1] > 70 && q.p[i + 1] < 190)), clash = (x, z) => [...cross, ...map.aprons].some(q => seg2(x, z, q.p) < q.w / 2 + .2);
  const walkM = floor(walkT), lines = [[N, -1, 104.5, 271], [S, 1, 27, 271]];
  for (const [P, sg, x0, x1] of lines) for (let c0 = 0; c0 < P.length - 1; c0 += 90) {
    const b = new GeoBuf(true), end = Math.min(P.length - 1, c0 + 90), m = P[(c0 + end) >> 1];
    const at = (i, d) => { const t = tan(P, i), o = (half(P[i][0]) + d) * sg; return [P[i][0] - t[1] * o, .037, P[i][1] + t[0] * o]; };
    for (let i = c0; i < end; i++) { if (P[i][0] < x0 || P[i + 1][0] > x1) continue; const q = at(i, 1.4), e = at(i + 1, 1.4); if (clash(q[0], q[2]) || clash(e[0], e[2])) continue; b.face([at(i, 0), at(i + 1, 0), at(i + 1, WALK), at(i, WALK)], up, [[0, i / WALK], [0, (i + 1) / WALK], [1, (i + 1) / WALK], [1, i / WALK]], WW); }
    sector(m[0], m[1], 60).add(b, walkM, false);
  }

  /* ===== sudut simpang Tugu: ubin gelap, lampu lengkung tinggi, tanaman di tepi selatan ===== */
  {
    const [tx, tz] = kit.zero, b = new GeoBuf(true), s = new Shape(), q = .5, near = map.buildings.filter(o => Math.hypot(o.p[0] - tx, o.p[1] - tz) < 60);
    for (let x = tx - 21; x < tx + 21; x += q) for (let z = tz - 21; z < tz + 21; z += q) { const d = roadDist(x + q / 2, z + q / 2); if (d < -.3 || d > 4.5 || near.some(o => pointInPoly(x + q / 2, z + q / 2, o.p))) continue; const u = ((x * 2 | 0) % 6) / 14, v = ((z * 2 | 0) % 8) / 8; b.face([[x, .0345, z], [x + q, .0345, z], [x + q, .0345, z + q], [x, .0345, z + q]], up, [[u, v], [u + 1 / 14, v], [u + 1 / 14, v + 1 / 8], [u, v + 1 / 8]], WW); }
    for (const a of [-2.3, 2.45, -.72, .72]) {      // barat laut, barat daya, timur laut, timur
      let d = 8; const at = o => [tx + Math.cos(a) * o, tz + Math.sin(a) * o]; while (d < 30 && (roadDist(...at(d)) < .7 || !clear(...at(d), 1))) d += .3; const [x, z] = at(d); if (d > 29 || near.some(o => pointInPoly(x, z, o.p))) continue;
      const f = frame(x, z, a + Math.PI), g8 = seg(10), p3 = (u, y) => P3(f, u, y, 0); s.turn(x, z, [[.34, 0], [.34, .4], [.24, .55], [.3, .9], [.17, 1.05], [.15, 2.6], [.3, 2.75], [.32, 3.05], [.14, 3.2], [.12, 7.9], [.18, 8], [.18, 8.3], [.03, 9]], g8, k => k % 2 ? gold : iron); s.turn(x, z, [[.165, 1.1], [.16, 2.55]], g8, iron); s.turn(x, z, [[.15, 3.25], [.13, 7.85]], g8, iron);
      let c = null, e = null; for (let k = 0; k <= 14; k++) { const t = Math.PI * (1 - k / 14), m = [1.55 + Math.cos(t) * 1.3, 7.6 + Math.sin(t) * 1.35], n = [1.55 + Math.cos(t) * 1.08, 7.6 + Math.sin(t) * 1.1]; if (c) { s.limb(p3(...c), p3(...m), .04, .04, 4, iron); s.limb(p3(...e), p3(...n), .02, .02, 3, gold); } if (k % 2) s.limb(p3(...m), p3(...n), .035, .02, 3, gold); c = m; e = n; } s.limb(p3(.25, 4.2), p3(.25, 7.6), .035, .035, 4, gold); for (const y of [4.4, 5.6, 6.8]) s.limb(p3(0, y), p3(.25, y), .025, .025, 3, iron); s.bx(f, 2.7, 3.7, -.17, .17, 7.5, 7.62, iron, true); s.bx(f, 2.78, 3.62, -.13, .13, 7.47, 7.5, rgb('#fff0c8', 1.25), true); circle(x, z, .34);
    }
    // tanaman rendah di belakang kanstin depan toko Niaga
    for (let i = 4; i < S.length - 4; i += 1) { const x = S[i][0]; if (x < 247 || x > 266 || (x > 256 && x < 259)) continue; const t = tan(S, i), o = half(x) + .8, p = [S[i][0] - t[1] * o, S[i][1] + t[0] * o]; if (roadDist(...p) < .4) continue; for (let k = 0; k < 2; k++) leafy(s, p[0] + (k - .5) * .5, .28 + r() * .14, p[1] + (r() - .5) * .3, .3, i + k); circle(p[0], p[1], .42); }
    const Q0 = sector(tx, tz, 30); Q0.add(b, walkM, false); Q0.add(s, matte);
  }

  /* ===== perabot trotoar: lampu, bola warna-warni, pot, gazebo bermeja ===== */
  {
    const solid = kit.solid, zeb = (x, z) => zebras.some(q => Math.abs((x - q.x) * q.ux + (z - q.z) * q.uz) < 2.8 && Math.hypot(x - q.x, z - q.z) < 12), inB = (x, z, d) => map.buildings.some(b => !b.open && Math.abs(b.p[0] - x) < 60 && Math.abs(b.p[1] - z) < 60 && (pointInPoly(x, z, b.p) || seg2(x, z, [...b.p, b.p[0], b.p[1]]) < d));
    const ok = (x, z, d) => roadDist(x, z) > d + .1 && !inB(x, z, d + .1) && !solid(x, z, d + .3) && clear(x, z, 1.8) && !zeb(x, z) && !map.trees.some(t => Math.hypot(t[0] - x, t[1] - z) < d + .8);
    const tone = ['#c8323a', '#e3b62c', '#2f62b8', '#3a9a5a'], hut = [], tb = new Shape(), hutS = [];
    for (const [P, sg, x0, x1] of lines) { let nth = 0; for (let i = 6; i < P.length - 4; i += 11, nth++) {
      const x = P[i][0]; if (x < x0 + 1 || x > x1 - 2 || (sg > 0 && x > 91 && x < 113)) continue; const t = tan(P, i), at = (d, s = 0) => [P[i][0] - t[1] * (half(x) + d) * sg + t[0] * s, P[i][1] + t[0] * (half(x) + d) * sg + t[1] * s], yaw = Math.atan2(-t[0] * sg, t[1] * sg);
      let p = at(.75); const k = nth % 4;
      if (k === 0 || k === 2) { if (ok(...p, .25)) { put[k ? 'arch' : 'lamp'].push([...p, yaw, 'S']); circle(...p, .17); for (const s of [-1.1, 1.1]) { const q = at(.65, s); if (ok(...q, .28)) { put.ball.push([...q, 0, 'S', tone[(nth + (s > 0)) % 4]]); circle(...q, .27); } } p = at(.85, 3.4); if (ok(...p, .45)) { put.pot.push([...p, r() * 6, 'S']); circle(...p, .42); } } }
      else if (k === 1 && sg < 0) { p = at(1.55); if (ok(...p, .95)) { hut.push([...p, Math.atan2(t[1], t[0])]); circle(...p, .5); for (const e of [-1, 1]) { const q = [p[0] + t[0] * e * 1.15, p[1] + t[1] * e * 1.15]; put.bench.push([...q, Math.atan2(t[1], t[0]) + (e > 0 ? Math.PI : 0), 'S']); circle(...q, .35); } } }
      else { p = at(1.05); if (ok(...p, .4)) map.trees.push([...p, .62 + .14 * r(), nth % 3 === 1 ? 2 : 0]); }
    } }
    // payung sirap cokelat di atas meja kayu
    const s = new Shape(), wood = rgb('#5b3423'), roof = [rgb('#9a5434'), rgb('#86462b')]; s.limb([0, 0, 0], [0, 2.75, 0], .06, .05, 6, wood); s.turn(0, 0, [[.48, .68], [.5, .72], [.48, .78], [0, .78]], 8, wood);
    for (let k = 0; k < 5; k++) s.turn(0, 0, [[1.75 - k * .34, 2.2 + k * .15], [1.75 - k * .34 - .36, 2.2 + k * .15 + .17]], 8, roof[k % 2]); s.turn(0, 0, [[1.75, 2.18], [.05, 2.7]], 8, wood);
    if (hut.length) { const geo = s.build(), m4 = new THREE.Matrix4(), mt = matte.clone(); mt.side = THREE.DoubleSide; for (let q = 0; q < hut.length; q += 6) { const l = hut.slice(q, q + 6), im = new THREE.InstancedMesh(geo, mt, l.length); l.forEach(([x, z, a], i) => { m4.makeRotationY(-a); m4.setPosition(x, .04, z); im.setMatrixAt(i, m4); }); im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); sector(l[0][0], l[0][1], 60).g.add(im); } }
    // pot bata di pulau pemisah jalur lambat utara
    for (let x = 34; x < 82; x += 5.5) { const z = zAt(N, x) - W1 - 1.15; if (roadDist(x, z) < .45 || zeb(x, z) || solid(x, z, .5) || map.trees.some(t => Math.hypot(t[0] - x, t[1] - z) < 1.2)) continue; const f = frame(x, z, .18); for (let k = 0; k < 4; k++) tb.bx(f, -.36, .36, -.36, .36, .04 + k * .17, .18 + k * .17, rgb('#6d3527')); for (let k = 0; k < 7; k++) { const a = k * 2.4, q = .12 + k * .05; leafy(tb, x + Math.cos(a) * q, .95 + (k % 3) * .22, z + Math.sin(a) * q, .24, k, k % 3 ? green : bloom); } circle(x, z, .42); }
    sector(58, 96, 30).add(tb, matte);
    plan.count = { gazebo: hut.length };
  }

  /* ===== median: tembok bata pastel, bak kuningan, pembatas jingga, dua pohon dalam bak bundar ===== */
  {
    const cap = rgb('#d9743a'), s = new Shape(), soil = rgb('#5a4030'), w = .6;
    const wall = (a, b, f, h, half0) => { const n = Math.max(1, Math.round((b - a) / 3.2)); for (const e of [-1, 1]) { const p = f(a, e * (half0 + .01)), q = f(b, e * (half0 + .01)), o = f(0, 0), m = f(0, e), nn = [m[0] - o[0], m[1] - o[1]]; e > 0 ? s.panel(p, q, 0, h, nn, 'D_PAST', WW, n) : s.panel(q, p, 0, h, nn, 'D_PAST', WW, n); } };
    for (const [a, b] of LONG) { const o = (a + b) / 2, f = mf(o), A = a - o, D = b - o; s.bx(f, A, D, -w, w, 0, .5, soil); wall(A, D, f, .5, w); for (const e of [-1, 1]) s.bx(f, A, D, e > 0 ? w - .16 : -w - .05, e > 0 ? w + .05 : -w + .16, .5, .6, cap); for (const e of [A, D]) s.bx(f, e - .1, e + .1, -w - .05, w + .05, 0, .6, cap);
      for (let u = A + .5, k = 0; u < D - .4; u += .62, k++) { const p = f(u, (r() - .5) * .6); leafy(s, p[0], .68 + r() * .18, p[1], .26 + r() * .1, k, k % 4 === 1 ? bloom : green); }
      // cemara bonsai yang dipangkas bertingkat
      for (let u = A + 5.2; u < D - 1.5; u += 5.6) { const p = f(u, 0); s.limb([p[0], .5, p[1]], [p[0] + .1, 1.9, p[1]], .06, .05, 5, rgb('#5b4030')); for (const [dx, y, q] of [[-.3, 1.25, .38], [.35, 1.55, .36], [.05, 2, .52]]) { const c = f(u + dx, 0); s.ball([c[0], y, c[1]], q, 8, 5, green[2], 'D_DAUN', .5); } }
      poly([...f(A, -w), ...f(D, -w), ...f(D, w), ...f(A, w)]); }
    // tembok median lama di depan videotron ikut bermotif pastel
    { const z = x => 90.98 + (x + 38) * .1755, f = frame(-18, z(-18), Math.atan(.1755)), L = 17.6; for (const e of [-1, 1]) { const q = .72 / Math.hypot(1, .1755) + .035, a = f(-L, e * q), b = f(L, e * q), o = f(0, 0), m = f(0, e), nn = [m[0] - o[0], m[1] - o[1]]; e > 0 ? s.panel(a, b, 0, .42, nn, 'D_PAST', WW, 11) : s.panel(b, a, 0, .42, nn, 'D_PAST', WW, 11); } }
    BOX.forEach((x, i) => { const f = mf(x), o = f(0, 0); for (const [a, b, n] of [[[-.95, .55], [.95, .55], [0, 1]], [[.95, .55], [.95, -.55], [1, 0]], [[.95, -.55], [-.95, -.55], [0, -1]], [[-.95, -.55], [-.95, .55], [-1, 0]]]) { const q = f(...n); s.panel(f(...a), f(...b), .04, .68, [q[0] - o[0], q[1] - o[1]], 'D_BOX'); } for (const e of [-1, 1]) { s.bx(f, -.97, .97, e > 0 ? .45 : -.57, e > 0 ? .57 : -.45, .66, .72, iron); s.bx(f, e > 0 ? .85 : -.97, e > 0 ? .97 : -.85, -.57, .57, .66, .72, iron); } s.bx(f, -.86, .86, -.46, .46, .5, .56, i > 5 ? dark : soil);
      if (i < 6) for (const u of [-.5, .1, .55]) { const p = f(u, (r() - .5) * .3), h = 1.1 + r() * .7; s.limb([p[0], .5, p[1]], [p[0] + .08, h, p[1]], .035, .02, 4, rgb('#5b4532')); for (let k = 0; k < 3; k++) leafy(s, p[0] + (r() - .5) * .5, h + (r() - .4) * .5, p[1] + (r() - .5) * .5, .2 + r() * .08, k, k === 1 && r() < .6 ? bloom : green); }
      poly([...f(-.97, -.57), ...f(.97, -.57), ...f(.97, .57), ...f(-.97, .57)]); });
    const bak = (x, a, b, h) => { const f = mf(x), P = k => { const o = []; for (let i = 0; i < 14; i++) o.push(...f(Math.cos(i / 14 * TAU) * a * k, Math.sin(i / 14 * TAU) * b * k)); return o; }; s.prism(P(1), 0, h, rgb('#7d3526'), rgb('#93402e')); s.prism(P(.84), h, h + .02, soil); for (let i = 0; i < 14; i++) { const t = i * 2.4, q = f(Math.cos(t) * a * .62, Math.sin(t) * b * .62); leafy(s, q[0], h + .14, q[1], .24, i, i % 3 ? green : bloom); } poly(P(1)); };
    bak(TUB, 1.7, .72, .62); bak(ROUND, .95, .8, .55);
    { const f = mf(ROUND - 1.3), p = f(0, 0); s.limb([p[0], 0, p[1]], [p[0], 2.3, p[1]], .035, .035, 5, rgb('#dfe2e4')); const O = [], q = f(-1, 0), n = [q[0] - p[0], q[1] - p[1]]; for (let i = 0; i < 14; i++) { const c = f(-.05, Math.cos(i / 14 * TAU) * .32); O.push([c[0], 2.3 + Math.sin(i / 14 * TAU) * .32, c[1]]); } s.flat(O, [n[0], 0, n[1]], rgb('#1a62b8')); s.bx(f, -.07, -.06, -.05, .05, 2.12, 2.46, WW); }
    // pembatas plastik jingga
    const bar = (s, f) => { const o = rgb('#e2502c'); s.bx(f, -.85, .85, -.28, .28, .06, .3, o); s.bx(f, -.82, .82, -.17, .17, .3, .98, o); s.bx(f, -.85, .85, -.12, .12, .98, 1.06, o); for (const e of [-1, 1]) for (let k = 0; k < 5; k++) s.bx(f, -.42 + k * .17, -.33 + k * .17, e > 0 ? .17 : -.19, e > 0 ? .19 : -.17, .66, .88, k % 2 ? dark : rgb('#f0d43a')); poly([...f(-.85, -.28), ...f(.85, -.28), ...f(.85, .28), ...f(-.85, .28)]); };
    for (const x of BAR) bar(s, mf(x)); plan.bar = bar; const S1 = sector(65, 107, 60); S1.add(s, matte);
  }

  /* ===== kereta ===== */
  // selubung kereta: penampang tetap yang diperbesar-kecilkan di tiap stasiun [u, setengah lebar, bawah, atas]
  const hull = (s, f, st, sec, k, u0 = st[0][0], u1 = st.at(-1)[0]) => {
    const [cx, cy, cw, ch] = C[k], U = u => (cx + 1 + (cw - 2) * (u - u0) / (u1 - u0)) / 1024, V = b => 1 - (cy + 1 + (ch - 2) * (1 - b)) / 1024, pt = (q, [a, b]) => P3(f, q[0], q[2] + (q[3] - q[2]) * b, a * q[1]), A = new THREE.Vector3(), D = new THREE.Vector3(), M = new THREE.Vector3();
    for (let i = 0; i < st.length - 1; i++) for (let j = 0; j < sec.length - 1; j++) { const p = pt(st[i], sec[j]), q = pt(st[i + 1], sec[j]), e = pt(st[i + 1], sec[j + 1]), g = pt(st[i], sec[j + 1]); A.set(e[0] - p[0], e[1] - p[1], e[2] - p[2]); D.set(g[0] - q[0], g[1] - q[1], g[2] - q[2]); M.crossVectors(A, D).normalize(); const c = P3(f, st[i][0], (st[i][2] + st[i][3]) / 2, 0); if (M.x * (p[0] - c[0]) + M.y * (p[1] - c[1]) + M.z * (p[2] - c[2]) < 0) M.negate(); s.face([p, q, e, g], [M.x, M.y, M.z], [[U(st[i][0]), V(sec[j][1])], [U(st[i + 1][0]), V(sec[j][1])], [U(st[i + 1][0]), V(sec[j + 1][1])], [U(st[i][0]), V(sec[j + 1][1])]], WW); }
  };
  const lid = (s, f, q, sec, e, k, c = WW) => { const o = f(0, 0), n = f(e, 0), pts = sec.map(([a, b]) => P3(f, q[0], q[2] + (q[3] - q[2]) * b, a * q[1])), t = C[k]; s.face(pts, [n[0] - o[0], 0, n[1] - o[1]], sec.map(([a, b]) => [(t[0] + t[2] * (.5 + a * .49 * e)) / 1024, 1 - (t[1] + t[3] * (1 - b * .98 - .01)) / 1024]), c); };
  const BOXY = [[-1, 0], [-1, .72], [-.86, .88], [-.5, .98], [0, 1], [.5, .98], [.86, .88], [1, .72], [1, 0]];
  // gerbong di denah b; arah e = ujung depan. k = gambar sisi, nose = bertopeng biru
  const car = (b, tx, tz, k, nose) => {
    const [x, z, L0, W0, a0] = b.ob, a = Math.cos(a0) * (tx - x) + Math.sin(a0) * (tz - z) > 0 ? a0 + Math.PI : a0, f = frame(x, z, a), L = Math.max(L0, W0) / 2 - .15, w = Math.min(1.45, Math.min(L0, W0) / 2 - .05), s = new Shape();
    const S = sector(x, z, 14); s.bx(f, -L + .3, L - .1, -w + .15, w - .15, .55, 1, rgb('#33302e')); hull(s, f, [[-L + (nose ? .35 : 0), w, .95, 3.95], [L, w, .95, 3.95]], BOXY, k); lid(s, f, [L, w, .95, 3.95], BOXY, 1, 'W', rgb('#8f9294'));
    if (nose) { hull(s, f, [[-L, w * .93, .8, 3.75], [-L + .36, w + .02, .8, 4]], BOXY, 'D_FACE', -L, -L + 400); lid(s, f, [-L, w * .93, .8, 3.75], BOXY, -1, 'D_FACE'); s.bx(f, -L - .35, -L + .3, -.18, .18, .75, 1, dark); s.bx(f, -L - .05, -L + .8, -1.1, 1.1, .3, .75, rgb('#a3262a')); for (let u = -L + 2.5; u < L - 2; u += 4.4) s.bx(f, u, u + 1.8, -.55, .55, 3.93, 4.12, rgb('#c9cccd')); } else lid(s, f, [-L, w, .95, 3.95], BOXY, -1, 'W', rgb('#8f9294'));
    for (const e of [-1, 1]) for (const d of [-1, 1]) for (const v of [-.72, .72]) { const p = P3(f, e * (L - 3) + d * 1.05, .46, v - .06), q = P3(f, e * (L - 3) + d * 1.05, .46, v + .06); s.limb(p, q, .42, .42, 10, rgb('#4a4643'), true); } for (const v of [-.72, .72]) s.bx(f, -L - .4, L + .4, v - .04, v + .04, .02, .1, rgb('#6b5f56'));
    return { f, L, w, S, s };
  };
  if (B.depan) { const c = car(B.depan, 104, 122, 'D_RAIL', 1), { f, L } = c; for (const [u, v, q] of [[-L - 1.05, -1, Math.PI / 2], [-L - 1.05, .8, Math.PI / 2], [-L + .4, -2.05, 0], [-L + 2.3, -2.05, .1], [-L + .4, 2.05, 0]]) { const o = f(u, v), g = f(u + Math.cos(q), v + Math.sin(q)); plan.bar(c.s, frame(o[0], o[1], Math.atan2(g[1] - o[1], g[0] - o[0]))); } c.S.add(c.s, matte); }
  if (B.tengah) { const c = car(B.tengah, 89, 131, 'D_COACH'); c.S.add(c.s, matte); } if (B.belakang) { const c = car(B.belakang, 71, 142, 'D_COACH'); c.S.add(c.s, matte); }
  if (B.kutai) { const c = car(B.kutai, 27, 193, 'D_RAIL', 1); c.S.add(c.s, matte); }
  // teras di samping gerbong (denah OSM; belum ada fotonya, jadi dibuat polos): lantai kayu dan atap tipis bertiang
  for (const k of ['teras', 'teras2']) if (B[k]) { const [x, z, L0, W0, a] = B[k].ob, f = frame(x, z, a), l = L0 / 2 - .3, w = W0 / 2 - .5, s = new Shape(); s.bx(f, -l, l, -w, w, 0, .06, rgb('#8a6242')); s.bx(f, -l, l, -w, w, 2.75, 2.87, rgb('#d8d4ca'), true); for (let i = 0; i <= 4; i++) for (const v of [-w + .1, w - .1]) { const p = f(-l + .1 + (l * 2 - .2) * i / 4, v); s.limb([p[0], 0, p[1]], [p[0], 2.75, p[1]], .06, .06, 5, iron); circle(p[0], p[1], .09); } sector(x, z, 14).add(s, matte); }

  /* ===== Whoosh di atas tiang, simpang Kutai - Agus Salim ===== */
  if (B.whoosh) {
    const a = Math.atan2(206.75 - 180.13, 34.4 - 23.8), f = frame(23.8, 180.13, a), L = 28.6, y = 5.3, s = new Shape(), g = new Shape(), ink = new GeoBuf(true), white = rgb('#eceff0'), steel = rgb('#b9bec2'), SEC = [[0, 0], [-.55, .01], [-.9, .1], [-1, .3], [-1, .62], [-.86, .84], [-.5, .97], [0, 1], [.5, .97], [.86, .84], [1, .62], [1, .3], [.9, .1], [.55, .01], [0, 0]];
    const st = [[0, .1, .5, .75], [.5, .42, .3, 1.15], [1.4, .8, .14, 1.7], [2.8, 1.12, .04, 2.35], [4.4, 1.32, 0, 2.9], [6.2, 1.42, 0, 3.3], [8, 1.45, 0, 3.45], [18, 1.45, 0, 3.45], [L, 1.45, 0, 3.45]].map(([u, w, b, t]) => [u, w, y + b, y + t]);
    hull(g, f, st, SEC, 'D_WHO'); lid(g, f, st.at(-1), SEC, 1, 'W', rgb('#c9ced0')); s.bx(f, L - .1, L + .06, -1.5, 1.5, y + .1, y + .4, rgb('#cf2a30'));
    for (const u of [5.2, 14.6, 25.4]) { const p = f(u, 0); s.turn(p[0], p[1], [[.62, 0], [.62, 3.9], [.95, 4.4], [.95, 4.75]], seg(18), white); s.bx(f, u - 1, u + 1, -1.3, 1.3, 4.7, 5.32, white, true); circle(p[0], p[1], .64); }
    { const o = f(0, 0); for (const e of [-1, 1]) { const q = f(0, e), n = [q[0] - o[0], q[1] - o[1]], p = f(15.6, e * 1.52), w = f(22.8, e * 1.52), c = f(6.6, e * 1.47); word(ink, first + 2, p[0], y + .5, p[1], n, .95); word(ink, first + 3, w[0], y + 1, w[1], n, .62); word(ink, first + 3, c[0], y + 1.02, c[1], n, .38); } }
    // tangga baja dua lintasan di ujung belakang
    { const h = frame(...f(L - 1.1, -1.5), a - Math.PI / 2), rail = (p, q) => { for (const y0 of [.5, 1]) s.limb([p[0], p[1] + y0, p[2]], [q[0], q[1] + y0, q[2]], .03, .03, 4, steel); }, G = [[.2, -.95, y - .1], [4, -.95, 2.6], [4, .3, 2.6], [.2, .3, 0]];
      s.bx(h, -.2, 1, -1.5, -.4, y - .14, y - .06, steel, true); s.bx(h, 3.9, 5, -1.5, .9, 2.52, 2.6, steel, true); const run = (u0, u1, v, y0, y1) => { const n = 13; for (let k = 0; k < n; k++) { const t = k / n, u = u0 + (u1 - u0) * t, d = (u1 - u0) / n; s.bx(h, Math.min(u, u + d), Math.max(u, u + d), v - .5, v + .5, y0 + (y1 - y0) * (t + .5 / n) - .05, y0 + (y1 - y0) * (t + .5 / n), steel, true); } for (const e of [-.5, .5]) rail(P3(h, u0, y0, v + e), P3(h, u1, y1, v + e)); };
      run(1, 3.9, -.95, y - .1, 2.6); run(3.9, .8, .35, 2.6, .1); rail(P3(h, 5, 2.6, -1.5), P3(h, 5, 2.6, .9)); for (const [u, v] of [[4.9, -1.4], [4.9, .8], [4, -1.4]]) { const p = h(u, v); s.limb([p[0], 0, p[1]], [p[0], 2.55, p[1]], .06, .06, 5, steel); } poly([...h(.7, -1.5), ...h(5, -1.5), ...h(5, .9), ...h(.7, .9)]); }
    const S = sector(29, 193, 18); S.add(s, matte); S.add(g, gloss); S.add(ink, huruf.m, false);
  }
  // bundaran lampu berbentuk bunga
  {
    const [x, z] = LAMP, s = new Shape(), g = new Shape(), b = new Shape(), brass = rgb('#c79a3c'), P = (a, q, y) => [x + Math.cos(a) * q, y, z + Math.sin(a) * q];
    for (let k = 0; k < 24; k++) { const a = k / 24 * TAU, e = (k + 1) / 24 * TAU, c = k % 2 ? dark : rgb('#e8e4d2'), m = (a + e) / 2; s.flat([P(a, 1.85, 0), P(e, 1.85, 0), P(e, 1.8, .24), P(a, 1.8, .24)], [Math.cos(m), .1, Math.sin(m)], c); s.flat([P(a, 1.8, .24), P(e, 1.8, .24), P(e, 1.6, .24), P(a, 1.6, .24)], up, c); }
    s.turn(x, z, [[1.68, .2], [1.72, .5], [1.5, .68], [1.1, .62], [0, .6]], seg(22), k => green[k % 2 ? 0 : 2]); for (let k = 0; k < 11; k++) { const a = k / 11 * TAU; s.limb(P(a, 1.05, .62), P(a, 1.42, .72), .16, .2, 5, rgb('#2fa676'), true); }
    // daun loreng kuning-hitam
    for (let k = 0; k < 9; k++) { const a = k / 9 * TAU, o = k % 2 ? .95 : 1.12, w = .36, t = C.D_LEAF, q = (e, y, d) => [x + Math.cos(a) * d - Math.sin(a) * e, y, z + Math.sin(a) * d + Math.cos(a) * e], pts = [[0, 0], [.75, .22], [1, .5], [.72, .8], [0, 1], [-.72, .8], [-1, .5], [-.75, .22]], h = k % 2 ? 1.5 : 1.15; for (const n of [1, -1]) g.face(pts.map(([e, v]) => q(e * w, .7 + v * h, o + Math.sin(v * 2.2) * .22 + n * .012)), [Math.cos(a) * n, 0, Math.sin(a) * n], pts.map(([e, v]) => [(t[0] + t[2] * (.5 + e * .46)) / 1024, 1 - (t[1] + t[3] * (.98 - v * .96)) / 1024]), WW); }
    s.turn(x, z, [[.5, .6], [.5, 1.5]], 10, rgb('#a9573a')); g.turn(x, z, [[.42, 1.5], [.82, 1.95], [.95, 2.45], [.8, 3], [.42, 3.6], [.3, 4.1]], seg(18), rgb('#5f6a3a')); for (let k = 0; k < 12; k++) { const a = k / 12 * TAU, R = [[.44, 1.5], [.85, 1.95], [.98, 2.45], [.83, 3], [.45, 3.6], [.3, 4.1]]; for (let i = 0; i < 5; i++) s.limb(P(a, ...R[i]), P(a, ...R[i + 1]), .022, .022, 3, brass); }
    const stem = (a, r1, h, q) => { let p = P(a, .24, 4); for (let i = 1; i <= 7; i++) { const t = i / 7, c = P(a, .24 + (r1 - .24) * t * t * t, 4 + (h - 4) * t); s.limb(p, c, q, q * .9, 4, brass); p = c; } return p; };
    for (let k = 0; k < 7; k++) { const a = k / 7 * TAU + .3, h = [10.6, 8.4, 10, 7.4, 9.4, 8, 11][k], q = stem(a, 2 + (k % 3) * .35, h, .045), c = [q[0] + Math.cos(a) * .55, q[1] + .1, q[2] + Math.sin(a) * .55]; s.ball(c, .52, 9, 4, rgb(k % 2 ? '#e0562c' : '#3f9a48'), null, .2); s.ball([c[0], c[1] - .05, c[2]], .42, 9, 4, rgb('#fff6dc', 1.2), null, .16); }
    for (let k = 0; k < 10; k++) { const a = k / 10 * TAU, q = stem(a, .7 + (k % 3) * .4, 8 + (k * 7 % 5) * .55, .02); s.ball(q, .07, 5, 4, rgb('#c8323a')); }
    for (let k = 0; k < 40; k++) { const a = k / 40 * TAU, e = (k + 1) / 40 * TAU; b.flat([P(a, 2.25, .055), P(e, 2.25, .055), P(e, 2.4, .055), P(a, 2.4, .055)], up, WW); } const S = sector(x, z, 6); S.add(s, matte); S.add(g, gloss); S.add(b, flat, false); circle(x, z, 1.85);
  }

  /* ===== gedung di sepanjang jalan ===== */
  const edge = (b, tx, tz) => { const p = b.p, n = p.length / 2; let best = 0, bd = 1e9; for (let i = 0; i < n; i++) { const j = (i + 1) % n, d = seg2(tx, tz, [p[i * 2], p[i * 2 + 1], p[j * 2], p[j * 2 + 1]]) - Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]) * .1; if (d < bd) { bd = d; best = i; } } return best; };
  const cen = b => { const n = b.p.length / 2; let x = 0, z = 0; for (let i = 0; i < n; i++) { x += b.p[i * 2] / n; z += b.p[i * 2 + 1] / n; } return [x, z]; };
  // badan gedung polos + muka toko di tiap sisi yang menghadap jalan
  const shop = (b, H, wall, sides, fn, top) => { if (!b) return; const c = cen(b), S = sector(c[0], c[1], 14), s = new Shape(), n = b.p.length / 2; s.prism(b.p, 0, H, rgb(wall), rgb('#8f8d88')); for (const e of sides) { const i = typeof e === 'number' ? e : edge(b, ...e), j = (i + 1) % n, F = facade([b.p[i * 2], b.p[i * 2 + 1]], [b.p[j * 2], b.p[j * 2 + 1]], c); fn(s, F, i); } top?.(s, c); S.add(s, matte); };
  const band = (s, F, y0, y1, c, out = .3) => s.bx(F.f, -.05, F.L + .05, 0, out, y0, y1, rgb(c), true), rows = (F, w) => Math.max(1, Math.round(F.L / w));
  shop(B.paris, 8.2, '#f2f3ee', [2, 3, 4, 5], (s, F, i) => { F.face(s, .1, F.L - .1, .06, 0, 3.3, i === 3 ? 'D_SHOP' : 'D_CURT', WW, rows(F, i === 3 ? 8 : 5)); band(s, F, 3.3, 4.3, '#a9d977', .9); F.face(s, .1, F.L - .1, .08, 4.4, 7, 'D_GRW', WW, rows(F, 6)); band(s, F, 7, 7.5, '#a9d977', .7); if (i === 3) { s.bx(F.f, 1, 6.2, .9, 1, 3.2, 4.6, rgb('#8a1c22'), true); F.face(s, 1.1, 6.1, 1.02, 3.3, 4.5, 'D_S0'); F.face(s, F.L - 6.1, F.L - 1.1, 1.02, 3.3, 4.5, 'D_S0'); } },
    (s, c) => { for (const k of [0, 1, 2, 3]) { const x = 104.6 + k * 1.1, z = 101.5 + k * 2; for (const y of [4.6, 8.4]) s.limb([x, y, z], [x + 1.1, y, z + 2], .04, .04, 4, iron); s.limb([x, 4.6, z], [x, 11, z], .05, .05, 4, iron); s.limb([x, 4.6, z], [x + 1.1, 8.4, z + 2], .03, .03, 4, iron); s.limb([x, 11, z], [x + 1.1, 11, z + 2], .04, .04, 4, iron); } });
  shop(B.khas, 8.6, '#f3f1ec', [[268, 129], [272, 126.5]], (s, F) => { F.face(s, .1, F.L - .1, .06, 0, 3, 'D_SHOP', WW, rows(F, 4)); s.bx(F.f, -.05, F.L + .05, 0, .8, 3, 4.7, WW, true); F.face(s, 0, F.L, .82, 3, 4.7, 'D_SCAL', WW, rows(F, 8)); F.face(s, .2, F.L - .2, .05, 4.9, 6.2, 'D_WIN', WW, rows(F, 4)); band(s, F, 6.4, 7.9, '#c3222c', 1); if (F.L > 5) F.face(s, F.L / 2 - 3.6, F.L / 2 + 3.6, 1.03, 6.5, 7.8, 'D_S1'); band(s, F, 8.4, 9, '#c3222c', .1); });
  for (const k of ['niaga', 'niaga2']) shop(B[k], 9.6, '#cbbfa6', [[260, 151]], (s, F) => { F.face(s, .1, F.L - .1, .06, 0, 3, 'D_SHOP', WW, rows(F, 4)); band(s, F, 3.1, 4.6, '#ded6c4', .7); if (k === 'niaga2') F.face(s, .4, F.L - .4, .73, 3.2, 4.5, 'D_S3'); F.face(s, .2, F.L - .2, .05, 4.8, 7.2, 'D_WIN', WW, rows(F, 5)); s.bx(F.f, 0, F.L, .6, .66, 5.5, 5.56, iron); for (let u = .1; u < F.L; u += .25) s.bx(F.f, u, u + .03, .61, .64, 4.6, 5.5, iron); s.bx(F.f, .4, F.L - .4, .1, .25, 7.4, 10.6, rgb(k === 'niaga' ? '#4f8fc0' : '#e2e6e8'), true); band(s, F, 9.2, 9.7, '#8a6a52', .08); });
  shop(B.pos, 7.6, '#e2c176', [[276, 160], [273, 157]], (s, F) => { F.face(s, .3, F.L - .3, .06, .3, 2.5, 'D_WIN', rgb('#d9b0a0'), rows(F, 5)); s.bx(F.f, -.05, F.L + .05, 0, 1.2, 2.75, 2.85, rgb('#c9cccd'), true); s.bx(F.f, 0, F.L, 0, .25, 2.9, 4.6, WW, true); F.face(s, .05, F.L - .05, .27, 2.95, 4.55, 'D_S2'); F.face(s, .8, F.L - .8, .06, 4.9, 6.7, 'D_WIN', rgb('#f0d8a0'), 1); });
  shop(B.bata, 8.8, '#e6e6e2', [5, [310, 130.5]], (s, F) => { F.face(s, .1, F.L - .1, .06, 0, 3, 'D_SHOP', WW, rows(F, 5)); band(s, F, 3.1, 4.7, '#d3222c', .6); F.face(s, .2, F.L - .2, .05, 5, 7, 'D_WIN', WW, rows(F, 5)); }, s => { const f = frame(311, 123, .1); s.bx(f, -2.6, 2.6, -.5, .5, 8.8, 17, rgb('#f0efeb')); });
  shop(B.jaya, 5.4, '#efeeea', [3, [298, 159]], (s, F) => { F.face(s, .1, F.L - .1, .06, 0, 2.7, 'D_SHOP', WW, rows(F, 4)); s.bx(F.f, 0, F.L, 0, .3, 2.8, 3.9, rgb('#dcecf6'), true); F.face(s, .3, F.L - .3, .33, 2.85, 3.85, 'D_S8'); band(s, F, 3.9, 6.4, '#d3222c', .5); });
  shop(B.sinar, 11.5, '#5f7a5c', [[121.5, 135.8]], (s, F) => { F.face(s, .1, F.L - .1, .06, 0, 2.9, 'D_SHOP', WW, 1); s.bx(F.f, 0, F.L, 0, .4, 3, 4, rgb('#dfe9f2'), true); F.face(s, .3, F.L - .3, .43, 3.05, 3.95, 'D_S4'); s.bx(F.f, 1.4, 2.9, 0, .18, 4.6, 10.8, rgb('#566f54')); for (const u of [1.7, 2.35]) s.bx(F.f, u, u + .22, .18, .22, 5.2, 10.2, rgb('#e6dfc2')); band(s, F, 10.8, 11.6, '#7f8f90', .06); });
  for (const k of ['motor', 'motor2']) shop(B[k], 6.2, '#e9e8e2', [[138, 134]], (s, F) => { F.face(s, .1, F.L - .1, .06, 0, 2.9, 'D_SHOP', rgb('#e8b0a8'), rows(F, 5)); band(s, F, 3, 4.4, '#c8202a', .5); if (k === 'motor') F.face(s, F.L / 2 - 3.6, F.L / 2 + 3.6, .53, 3.08, 4.32, 'D_S9'); F.face(s, .2, F.L - .2, .05, 4.6, 5.8, 'D_WIN', WW, rows(F, 6)); });
  // Pos Polisi Alon-Alon: letak dari foto (tidak ada di OSM)
  { const f = frame(66, 84.2, .06), s = new Shape(), g0 = f(0, 0), n = f(0, 1), nn = [n[0] - g0[0], n[1] - g0[1]]; s.bx(f, -5, 5, -2.2, 2.2, 0, 2.7, rgb('#efe7d0')); s.bx(f, -5.5, 5.5, -2.5, 2.9, 2.7, 3.6, rgb('#555b63'), true); s.panel(f(-4.8, 2.22), f(4.8, 2.22), .5, 2.5, nn, 'D_WIN', rgb('#e6d8b8'), 2); s.panel(f(-2.6, 2.93), f(2.6, 2.93), 2.72, 3.58, nn, 'D_S5'); for (const e of [-1, 1]) s.bx(f, e * 3.2 - 1.2, e * 3.2 + 1.2, 2.3, 2.8, 0, .4, rgb('#c8505a')); poly([...f(-5, -2.2), ...f(5, -2.2), ...f(5, 2.8), ...f(-5, 2.8)]); sector(66, 84, 10).add(s, matte); map.trees = map.trees.filter(t => Math.abs(t[0] - 66) > 8 || Math.abs(t[1] - 85) > 5); }
  // papan nama jalan di sudut Toko Paris
  { const x = 101.6, z = 103.6; if (roadDist(x, z) > .2) { const s = new Shape(); s.turn(x, z, [[.2, 0], [.2, .15], [.07, .3], [.06, 2.7], [.14, 2.8], [.02, 3.1]], 8, k => k % 2 ? gold : iron); const f = frame(x, z, -.6), o = f(0, 0); for (const e of [-1, 1]) { const q = f(0, e), n = [q[0] - o[0], q[1] - o[1]]; e > 0 ? s.panel(f(-.65, .05), f(.65, .05), 2.25, 2.55, n, 'D_S10') : s.panel(f(.65, -.05), f(-.65, -.05), 2.25, 2.55, n, 'D_S10'); } circle(x, z, .2); sector(x, z, 3).add(s, matte); } }

  /* ===== marka: kotak merah RODA 2 dan AWAS LICIN menjelang Tugu ===== */
  {
    const q = zebras.find(e => e.sig && Math.hypot(e.x - 265, e.z - 142) < 12 && e.ux > .8), b = new Shape(), ink = new GeoBuf(true);
    if (q) {
      const d = [q.ux, q.uz], f = (u, v) => [q.x + d[0] * u - d[1] * v, q.z + d[1] * u + d[0] * v], at = (u, v) => { const p = f(u, v); return [p[0], .057, p[1]]; }, h = q.w / 2 - .5;
      b.flat([at(-9.4, -h), at(-3.5, -h), at(-3.5, h), at(-9.4, h)], up, rgb('#a5463c')); for (const v of [-h / 2, h / 2]) { road(ink, first, ...f(-7.6, v), d, 1.7, .72); road(ink, first + 1, ...f(2.3, v), d, 1.5, .44); }
      for (const v of [-3.6, 0, 3.6]) { b.flat([at(-17, v - .08), at(-15.2, v - .08), at(-15.2, v + .08), at(-17, v + .08)], up, WW); b.flat([at(-15.2, v - .34), at(-14, v), at(-15.2, v + .34)], up, WW); }
      const S = sector(q.x, q.z, 14); S.add(b, flat, false); S.add(ink, paint, false); plan.zebra = q;
    }
  }
  return { tex, matte, gloss };
}

/* ===== Timbul Jaya Plaza: tiga lantai jingga, atap segitiga, busur kaca besar, dua menara berkubah (foto lama) ===== */
export function buildTimbul(b, { sector, facade, frame, circle, poly, lite }, { matte, gloss }) {
  const p = b.p, seg = n => Math.max(6, Math.round(n * (lite ? .6 : 1))), F = facade([p[4], p[5]], [p[2], p[3]], [267, -198]), L = F.L, s = new Shape(), g = new Shape(), S = sector(267, -198, 40), O = rgb('#dd8a35'), O2 = rgb('#c8742a'), cream = rgb('#f5e6c8'), W = rgb('#fbf6ea'), brown = rgb('#7a4a2c'), H = 15.4, c = L / 2, n = [F.out[0], 0, F.out[1]], P = (u, y, v) => { const q = F.f(u, v); return [q[0], y, q[1]]; };
  s.prism(p, 0, H, rgb('#e6b27a'), rgb('#8f8d88'));
  const T = 5.6, x0 = T, x1 = L - T; s.bx(F.f, x0, x1, -1, .1, 0, H, O); s.bx(F.f, 0, L, .1, .3, 0, .7, rgb('#5b2f22'));
  // busur kaca dengan bingkai putih; pusat di (c, yc)
  const R = 7, yc = 4.4, N = 24, A = k => Math.PI * k / N, tx = [[.5, 0]], arc = []; for (let k = 0; k <= N; k++) arc.push([c + Math.cos(A(k)) * R, yc + Math.sin(A(k)) * R]);
  { const t = [576, 48, 248, 200], uv = ([u, y]) => [(t[0] + t[2] * (u - c + R) / (R * 2)) / 1024, 1 - (t[1] + t[3] * (1 - y / (yc + R))) / 1024], gp = [[c - R, 0], [c + R, 0], ...arc]; g.face(gp.map(([u, y]) => P(u, y, .14)), n, gp.map(uv), W); void tx; }
  for (let k = 0; k < N; k++) { const q = (a, r) => P(c + Math.cos(a) * r, yc + Math.sin(a) * r, .34), a = A(k), e = A(k + 1), m = (a + e) / 2; s.flat([q(a, R - .1), q(e, R - .1), q(e, R + .7), q(a, R + .7)], n, W); const i = (z, r, v) => P(c + Math.cos(z) * r, yc + Math.sin(z) * r, v); s.flat([i(a, R - .1, .1), i(e, R - .1, .1), i(e, R - .1, .34), i(a, R - .1, .34)], [-Math.cos(m) * 0, -Math.sin(m), 0], cream); }
  // garis hias di kiri-kanan busur, pilaster bata putih
  for (const e of [-1, 1]) { s.bx(F.f, c + e * 8.55 - .55, c + e * 8.55 + .55, .1, .42, 0, 13.2, W); for (let y = .6; y < 13; y += .55) s.bx(F.f, c + e * 8.55 - .56, c + e * 8.55 + .56, .42, .43, y, y + .05, rgb('#cfc4ae')); const q = u => c + e * u; s.flat([P(q(4.6), 11.4, .13), P(q(7.6), 11.4, .13), P(q(7.6), 11.5, .13), P(q(4.6), 11.5, .13)], n, W); s.flat([P(q(7.5), 8.2, .13), P(q(7.6), 8.2, .13), P(q(7.6), 11.5, .13), P(q(7.5), 11.5, .13)], n, W); }
  F.face(s, c - 7.2, c + 7.2, .32, 11.75, 13.05, 'D_S7'); s.bx(F.f, c - 7.3, c + 7.3, .1, .3, 11.68, 13.12, W);
  for (let k = 0; k < 4; k++) { const u = c + (k - 1.5) * 3.5; s.bx(F.f, u - .75, u + .75, .1, .2, 13.35, 14.75, W); s.bx(F.f, u - .6, u + .6, .2, .22, 13.5, 14.6, rgb('#5b5a4c')); }
  // dinding segitiga bergerigi dan medali
  s.bx(F.f, x0 - .1, x1 + .1, -.6, .6, 15, 15.5, O2, true); for (let u = x0 + .2; u < x1 - .2; u += .62) s.bx(F.f, u, u + .3, .6, .72, 15.05, 15.3, cream); const ap = 19.6; for (const [v, q] of [[.1, 1], [-1.6, -1]]) s.flat([P(x0, 15.5, v), P(x1, 15.5, v), P(c, ap, v)], [n[0] * q, 0, n[2] * q], O);
  for (const e of [-1, 1]) { const q = (u, y, v) => P(c + e * u, y, v), w = c - x0, nn = [n[0], 0, n[2]]; s.flat([q(w + .5, 15.45, .75), q(0, ap + .25, .75), q(0, ap - .25, .75), q(w - .4, 15.45, .75)], nn, O2); s.flat([q(w + .5, 15.5, -1.7), q(0, ap + .28, -1.7), q(0, ap + .28, .76), q(w + .5, 15.5, .76)], [0, 1, 0], rgb('#b8652a')); s.flat([q(w - 1.7, 15.75, .12), q(0, ap - .75, .12), q(0, ap - .95, .12), q(w - 2.4, 15.75, .12)], nn, W); }
  { const m = (r, v, y = 15.9) => { const o = []; for (let k = 0; k < 18; k++) o.push(P(c + Math.cos(k / 18 * TAU) * r, y + Math.sin(k / 18 * TAU) * r, v)); return o; }; s.flat(m(1.05, .76), n, brown); s.flat(m(.88, .78), n, cream); s.flat(m(.4, .8), n, O2); for (let k = 0; k < 10; k++) { const a = k / 10 * TAU, q = P(c + Math.cos(a) * .66, 15.9 + Math.sin(a) * .66, .8); s.ball(q, .09, 5, 3, brown); } }
  // menara: kiri berkaca teluk, kanan berjendela lengkung dan persegi
  for (const [u0, u1, left] of [[0, T, 1], [L - T, L, 0]]) {
    const m = (u0 + u1) / 2; s.bx(F.f, u0 - .1, u1 + .1, -5, .7, 0, 16.4, O); for (const e of [-1, 1]) s.bx(F.f, m + e * 2.35 - .06, m + e * 2.35 + .06, .7, .73, 1, 15.6, W); s.bx(F.f, u0 - .35, u1 + .35, -5.2, .95, 16.2, 16.5, cream, true); s.bx(F.f, u0 - .2, u1 + .2, -5.1, .85, 16.5, 17.2, O2); for (let u = u0; u < u1 - .2; u += .62) s.bx(F.f, u, u + .32, .85, .95, 16.65, 17, cream); s.bx(F.f, u0 - .35, u1 + .35, -5.2, .95, 17.2, 17.4, cream, true);
    const glas = rgb('#4b4a3c'), box = (a, b2, y0, y1, v) => { s.bx(F.f, a - .12, b2 + .12, .7, v, y0 - .12, y1 + .12, brown); s.bx(F.f, a, b2, v, v + .02, y0, y1, glas); s.bx(F.f, (a + b2) / 2 - .04, (a + b2) / 2 + .04, v + .02, v + .05, y0, y1, brown); };
    if (left) for (let k = 0; k < 4; k++) { const y = 5.2 + k * 2.6; s.bx(F.f, m - 1.5, m + 1.5, .7, 1.5, y - .25, y, W, true); s.bx(F.f, m - 1.35, m + 1.35, .7, 1.4, y, y + 2.25, glas); for (const e of [-1.35, -.45, .45, 1.35]) s.bx(F.f, m + e - .05, m + e + .05, 1.4, 1.46, y, y + 2.25, brown); }
    else { for (const y of [1, 5, 8.6]) box(m - 1.15, m + 1.15, y, y + (y < 2 ? 3 : 2.3), .8); const o = [P(m - 1.15, 12.2, .8), P(m + 1.15, 12.2, .8)]; for (let k = 0; k <= 10; k++) o.push(P(m + Math.cos(k / 10 * Math.PI) * 1.15, 13.6 + Math.sin(k / 10 * Math.PI) * 1.15, .8)); s.flat(o, n, glas); for (let k = 0; k < 10; k++) { const q = (k0, r) => P(m + Math.cos(k0 / 10 * Math.PI) * r, 13.6 + Math.sin(k0 / 10 * Math.PI) * r, .82); s.flat([q(k, 1.15), q(k + 1, 1.15), q(k + 1, 1.5), q(k, 1.5)], n, W); } }
    const d = F.f(m, -2.1), k8 = seg(20); s.turn(d[0], d[1], [[2.35, 17.4], [2.35, 18.5], [2.55, 18.6], [2.55, 18.8], [2.2, 18.85]], k8, k => k % 3 ? O : W); const dm = []; for (let i = 0; i <= 7; i++) { const a = i / 7 * Math.PI / 2; dm.push([Math.max(.12, Math.cos(a) * 2.2), 18.85 + Math.sin(a) * 2.3]); } s.turn(d[0], d[1], dm, k8, k => k % 2 ? rgb('#e9d3a4') : rgb('#c98a4c')); s.turn(d[0], d[1], [[.3, 21.1], [.34, 21.5], [.12, 21.6], [.2, 21.9], [.03, 22.7]], 8, cream);
  }
  // kanopi setengah lingkaran bertiang
  { const r = 5.4, o = [], q = (R0, k) => F.f(c + Math.cos(Math.PI * k / 14) * R0, .2 + Math.sin(Math.PI * k / 14) * R0 * .82); for (let k = 0; k <= 14; k++) o.push(...q(r, k)); s.prism(o, 4.3, 5.1, O, rgb('#b8652a')); const o2 = []; for (let k = 0; k <= 14; k++) o2.push(...q(r + .22, k)); s.prism(o2, 5.1, 5.35, cream); s.prism(o2, 4.18, 4.3, cream); const und = []; for (let k = 0; k <= 14; k++) { const e = q(r + .2, k); und.push([e[0], 4.17, e[1]]); } s.flat(und, [0, -1, 0], cream); for (const k of [1, 4.7, 9.3, 13]) { const e = q(r - .55, k); s.turn(e[0], e[1], [[.42, 0], [.42, .5], [.3, .6], [.28, 3.6], [.42, 3.9], [.42, 4.2]], seg(12), O); circle(e[0], e[1], .43); } }
  // marka parkir, cemara lancip, papan Samudra di sisi kiri
  for (const u of [2.5, 9.6, 20.6, 27.8]) { const q = F.f(u, 9.5); s.limb([q[0], 0, q[1]], [q[0], 1, q[1]], .07, .07, 5, brown); s.turn(q[0], q[1], [[.3, .6], [.72, 1.3], [.62, 2.6], [.34, 4], [.02, 5]], 8, rgb('#2f5a2c')); circle(q[0], q[1], .3); }
  { const q = F.f(-2.5, 11.5), h = frame(q[0], q[1], Math.atan2(F.out[1], F.out[0]) + .35); s.limb([q[0], 0, q[1]], [q[0], 5.5, q[1]], .28, .26, 10, W); s.bx(h, -.35, .35, -3, 3, 5.4, 6.3, rgb('#5b3a2a'), true); s.bx(h, -.25, .25, -2.9, 2.9, 6.3, 9.6, rgb('#f4f6f8'), true); const o = h(0, 0), e = h(1, 0), nn = [e[0] - o[0], e[1] - o[1]]; for (const d of [1, -1]) s.panel(h(.27 * d, 2.8 * d), h(.27 * d, -2.8 * d), 6.9, 8.9, [nn[0] * d, nn[1] * d], 'D_S6'); circle(q[0], q[1], .32); }
  S.add(s, matte); S.add(g, gloss);
}

/* ===== Tugu 0 km: tiang perunggu berkepala lampu lalu lintas di atas alas lonjong berundak ===== */
export function buildTugu([x, z], { sector, frame, poly, floor, roadDist, zebras, lite }, { matte }) {
  const seg = n => Math.max(8, Math.round(n * (lite ? .65 : 1))), S = sector(x, z, 30), s = new Shape(), fl = new GeoBuf(true), bronze = rgb('#5a4b43'), deep = rgb('#352b2a'), copper = rgb('#c07848'), f = frame(x, z, Math.PI / 2 - .1);      // u ke selatan; alas memanjang utara-selatan
  const oval = (a, b, n = seg(28)) => { const o = []; for (let k = 0; k < n; k++) { const t = k / n * TAU, c = Math.cos(t), q = Math.sin(t); o.push(...f(Math.sign(c) * Math.abs(c) ** .75 * a, Math.sign(q) * Math.abs(q) ** .85 * b)); } return o; };
  const tier = (a, b, y0, y1, c, top) => s.prism(oval(a, b), y0, y1, c, top); tier(2.6, 1.42, 0, .1, deep, deep); tier(2.6, 1.42, .32, .4, copper, copper); tier(2.42, 1.26, .4, .5, deep, deep); tier(2.3, 1.14, .72, .82, copper, copper); tier(2.2, 1.05, .82, 1.25, bronze, bronze); tier(2.28, 1.12, 1.25, 1.36, deep, bronze);
  // pita jingga AWAS LICIN dan dua undak berukir
  { const n = lite ? 18 : 27, o = oval(2.6, 1.42, n), t = C.D_WARN, rep = 3; for (let k = 0; k < n; k++) { const a = [o[k * 2], o[k * 2 + 1]], b = [o[(k + 1) % n * 2], o[(k + 1) % n * 2 + 1]], m = [(a[0] + b[0]) / 2 - x, (a[1] + b[1]) / 2 - z], l = Math.hypot(...m); const u0 = k * rep / n % 1, u1 = u0 + rep / n; const U = u => (t[0] + t[2] * (1 - u)) / 1024, v0 = 1 - (t[1] + t[3]) / 1024, v1 = 1 - t[1] / 1024; s.face([[a[0], .1, a[1]], [b[0], .1, b[1]], [b[0], .32, b[1]], [a[0], .32, a[1]]], [m[0] / l, 0, m[1] / l], [[U(u0), v0], [U(u1), v0], [U(u1), v1], [U(u0), v1]], rgb('#ffffff')); }
    const m = lite ? 26 : 44; for (let k = 0; k < m; k++) { const t2 = k / m * TAU, c = Math.cos(t2), q = Math.sin(t2), e = f(Math.sign(c) * Math.abs(c) ** .75 * 2.34, Math.sign(q) * Math.abs(q) ** .85 * 1.18); s.ball([e[0], .6, e[1]], .15, 5, 4, k % 2 ? copper : bronze); } }
  // tiang di ujung selatan alas
  const [cx, cz] = f(1.05, 0); s.turn(cx, cz, [[1.02, 1.3], [1, 1.5], [.72, 1.72], [.5, 2.1], [.4, 2.7], [.36, 3.2]], 8, bronze); s.turn(cx, cz, [[.4, 3.2], [.44, 3.28], [.4, 3.36]], 8, copper); s.turn(cx, cz, [[.35, 3.36], [.26, 5.9], [.34, 6], [.46, 6.12], [.46, 6.2]], 8, bronze); for (let k = 0; k < 8; k++) { const a = k * TAU / 8; s.limb([cx + Math.cos(a) * .36, 3.4, cz + Math.sin(a) * .36], [cx + Math.cos(a) * .27, 5.85, cz + Math.sin(a) * .27], .018, .015, 3, copper); }
  // kepala berbentuk lampu lalu lintas, tiga lampu di tiap sisi (tidak menyala: hiasan)
  s.turn(cx, cz, [[.42, 6.2], [.42, 7.75]], 8, deep, null, 1, 0, TAU / 16); for (let i = 0; i < 4; i++) { const a = i * TAU / 4 - .1, d = [Math.cos(a), Math.sin(a)], q = (e, y, o) => [cx + d[0] * o - d[1] * e, y, cz + d[1] * o + d[0] * e]; for (const [y, c] of [[7.42, '#7c2a24'], [6.98, '#8a6a24'], [6.54, '#2f8a55']]) { const o = []; for (let k = 0; k < 12; k++) o.push(q(Math.cos(k / 12 * TAU) * .15, y + Math.sin(k / 12 * TAU) * .15, .425)); s.flat(o, [d[0], 0, d[1]], rgb(c)); let p = null; for (let k = 0; k <= 6; k++) { const t = Math.PI * k / 6, w = q(Math.cos(t) * .19, y + Math.sin(t) * .19, .42), e = q(Math.cos(t) * .19, y + Math.sin(t) * .19 - .02, .66); if (p) { const nn = [0, 1, 0]; s.flat([p[0], w, e, p[1]], nn, bronze); s.flat([p[0], w, e, p[1]], [0, -1, 0], deep); } p = [w, e]; } } }
  s.turn(cx, cz, [[.7, 7.72], [.72, 7.8], [.6, 8.02], [.4, 8.26], [.16, 8.42], [.1, 8.5], [.14, 8.6], [.07, 8.72], [.02, 8.95]], seg(14), copper); s.turn(cx, cz, [[.7, 7.72], [0, 7.74]], 8, deep);
  // cincin tembaga di ujung utara, bentuk bergerigi di tengah
  { const ring = (u, y, r, q) => { let a = null; for (let k = 0; k <= 16; k++) { const t = k / 16 * TAU, e = f(u, Math.cos(t) * r), p = [e[0], y + Math.sin(t) * r, e[1]]; if (a) s.limb(a, p, q, q, 5, copper); a = p; } }; ring(-1.95, 1.62, .3, .06); const c = f(-.75, 0); s.turn(c[0], c[1], [[.42, 1.36], [.42, 1.6], [.3, 1.66]], 10, deep); for (let k = 0; k < 7; k++) { const u = -1.05 + k * .1; s.bx(f, u, u + .07, -.12, .12, 1.66 + (k % 2) * .06, 2.1 + Math.sin(k / 6 * Math.PI) * .75, copper); } ring(-.75, 2.35, .34, .05); }
  // rambu biru "lurus atau kanan" menghadap barat
  { const q = f(1.35, 1.5), n = [-1, .1], P = (a, y, o = .04) => [q[0] + n[0] * o, y, q[1] - a]; s.flat([P(-.3, .55), P(.3, .55), P(.3, 1.15), P(-.3, 1.15)], [n[0], 0, n[1]], rgb('#1a5fc0')); s.flat([P(.03, .65, .05), P(-.05, .65, .05), P(-.05, 1.08, .05), P(.03, 1.08, .05)], [n[0], 0, n[1]], rgb('#ffffff')); s.flat([P(-.05, .82, .05), P(-.2, .82, .05), P(-.2, .9, .05), P(-.05, .9, .05)], [n[0], 0, n[1]], rgb('#ffffff')); }
  poly(oval(2.6, 1.42, 16)); 
  // lantai: bintang krem besar di atas bata cokelat; jari-jari berhenti di kanstin dan zebra
  const starT = canvasTex(1024, 1024, (g, w) => { const c = w / 2, R = rng(9), tri = (a, r0, r1, h) => { g.beginPath(); g.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); g.lineTo(c + Math.cos(a - h) * r1, c + Math.sin(a - h) * r1); g.lineTo(c + Math.cos(a + h) * r1, c + Math.sin(a + h) * r1); g.fill(); }; g.fillStyle = '#876358'; g.fillRect(0, 0, w, w); g.fillStyle = '#dcc79a'; g.beginPath(); for (let k = 0; k < 16; k++) { const a = k * TAU / 16 + .2, r = k % 2 ? 165 : k % 4 ? 400 : 640; g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); } g.fill(); for (let k = 0; k < 8; k++) tri((k + .5) * TAU / 8 + .2, 215, 900, .17); g.strokeStyle = 'rgba(50,40,30,.22)'; g.lineWidth = 1; for (let k = 0; k < w; k += 18) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, w); g.moveTo(0, k); g.lineTo(w, k); g.stroke(); } noise(g, w, w, 26000, 60, 220, R); });
  const zeb = zebras.filter(q => Math.hypot(q.x - x, q.z - z) < 30), stop = (X, Z) => roadDist(X, Z) > -.03 || zeb.some(q => { const a = (X - q.x) * q.ux + (Z - q.z) * q.uz; return a < (q.sig ? 4.7 : 1.6) && a > (q.sig ? -4 : -1.6) && Math.hypot(X - q.x, Z - q.z) < q.w / 2 + 4; }), n = 240, ray = k => { const a = k / n * TAU, c = Math.cos(a), q = Math.sin(a); let d = 1; while (d < 21 && !stop(x + c * d, z + q * d)) d += .08; return [x + c * d, z + q * d]; }, uv = p => [.5 + (p[0] - x) / 40, .5 - (p[1] - z) / 40];
  let a = ray(0); for (let k = 1; k <= n; k++) { const b = ray(k); fl.face([[x, .055, z], [a[0], .055, a[1]], [b[0], .055, b[1]]], [0, 1, 0], [uv([x, z]), uv(a), uv(b)], rgb('#ffffff')); a = b; }
  const fm = floor(starT); fm.polygonOffset = true; fm.polygonOffsetFactor = -2; fm.polygonOffsetUnits = -2; S.add(fl, fm, false); S.add(s, matte);
}
