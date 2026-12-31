import { buildBalaikota, YARD } from './balaikota.js';
import { prepBarat, buildBarat } from './barat.js';
import { PLAT, planPelataran, plateAt, buildPelataran } from './pelataran.js';
import * as THREE from 'three';
import { TAU, canvasTex, rng, noise, GeoBuf, polyFill, pointInPoly } from './geo.js';
import { wetRoad, weather } from './surface.js';
import { C, Shape, rgb } from './landmarks.js';
import { prepSudirman, buildSudirman, buildTimbul, buildTugu } from './sudirman.js';

/* Jalan Pahlawan, Madiun: trotoar lebar, perabot jalan, Pahlawan Street Center, Pahlawan Religi Center, Taman Sumber Umis,
   Balai Kota, dan pusat belanja di sepanjang jalan. Menumpang di peta alun-alun: titik nol, skala, dan arah sama.

   Asal letak tiap tempat (x = timur, z = selatan, meter dari titik nol peta):
     OSM   = titik atau denah di OpenStreetMap
     FOTO  = letak dibaca dari foto Street View (Jun-Sep 2025); tidak ada di OSM
     KIRA  = letak perkiraan dari berita; tidak ada di OSM
   Rinciannya, termasuk rujukan bentuk, ada di docs/jalan-pahlawan.md. */
const AT = {
  merlion: [428, -443],       // OSM  -7.625140, 111.520713
  eiffel: [245, -479.2],      // OSM  -7.624812, 111.519046; digeser 0,8 m supaya tepat di atas kali
  kabah: [308.7, -463.2],     // OSM  denah way 1038191863
  liberty: [381, -447.4],     // FOTO sudut Jl. Pahlawan dan Jl. Perintis Kemerdekaan, menghadap jalan
  bigben: [205.5, -480.6],    // KIRA sebelah barat Eiffel
  windmill: [237, -466.5],    // KIRA sebelah barat Eiffel
  train: [449, -433.6],       // KIRA dekat Merlion (foto)
  tv: [387, -611],            // OSM  videotron; tiangnya digeser ke tepi jalan
  zero: [287.2, 146.4],       // OSM  Tugu 0 km, di tengah persimpangan (foto)
  gate: -592, jpo: -258,      // FOTO gapura ujung utara dan jembatan penyeberangan: z di as jalan
  pots: [-398, -301, -207],   // FOTO pulau tanaman bata di tengah jalan
  tower: [364, -210],         // FOTO menara telekomunikasi di belakang kios
};
const HALF = 6, WALK = 4.5;   // setengah badan jalan (4 lajur @3 m) dan lebar trotoar (berita: 4,5-5 m)
const FAR = { hi: 420, lo: 300 };          // jarak (m) mulai digambar

/* ---------- peta ---------- */
// gabungkan peta tambahan (ujung utara jalan) ke peta alun-alun; urutan yang lama tidak berubah
export function joinMap(map, add) {
  if (!add) return map;
  const axis = map.roads.find(r => r.n === 'Jalan Pahlawan' && r.t === 'trunk');
  if (axis) {   // cabang pendek ke barat di gerbang utara: Jl. A. Yani menyambung ke lingkaran kawasan, tanpa celah yang menahan pesepeda
    const q = axis.p, k = q.findIndex((v, i) => i % 2 === 0 && Math.hypot(v - 386.9, q[i + 1] + 611) < 4);
    map.area.ext = { p: k < 0 ? q : [...q.slice(0, k + 2), 345, -609, ...q.slice(k)], w: 42 };
  }
  for (const k of ['buildings', 'roads', 'trees', 'lamps', 'signals', 'pois']) map[k].push(...add[k]);
  return map;
}
const segD = (x, z, p) => { let d = 1e9; for (let i = 0; i < p.length - 2; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / L)) : 0; d = Math.min(d, Math.hypot(x - p[i] - t * dx, z - p[i + 1] - t * dz)); } return d; };
const canalOf = map => map.water.find(w => w.t === 'drain' && Math.hypot(w.p[0] - 296, w.p[1] + 467) < 4)?.p;      // Kali Sumber Umis
const named = (map, n) => map.buildings.find(b => (b.n || '').startsWith(n));
const PLAZA = [246, -454, 246.6, -444.8, 356.5, -429.3, 362.3, -470.7, 296, -484.6, 296, -470, 280, -468.4, 262, -472, 250, -466];

export function prepPahlawan(map) {
  const main = map.roads.filter(r => r.n === 'Jalan Pahlawan' && r.t === 'primary');
  if (main.length < 3) return null;
  for (const r of main) { r.w = HALF * 2; r.lanes = 4; r.yk = 1; }                // OSM: 4 lajur searah
  // satu garis as jalan dari utara ke selatan
  main.sort((a, b) => a.p[1] - b.p[1]);
  // Tugu 0 km berdiri di tengah persimpangan: simpul jalannya digeser 7 m ke timur laut supaya semua arus memutarinya
  for (const r of map.roads) for (let i = 0; i < r.p.length; i += 2) if (Math.hypot(r.p[i] - 287.29, r.p[i + 1] - 146.28) < .1) { r.p[i] = 291.6; r.p[i + 1] = 141; if (i === 0 && r.p[3] > 160) r.p.splice(2, 0, 292.8, 147.2, 290, 157); }
  const axis = []; for (const r of main) for (let i = 0; i < r.p.length; i += 2) if (axis.length < 2 || Math.hypot(r.p[i] - axis.at(-2), r.p[i + 1] - axis.at(-1)) > .5) axis.push(r.p[i], r.p[i + 1]);
  const B = { plaza: named(map, 'Plaza Madiun'), lawu: named(map, 'Lawu Plaza'), timbul: named(map, 'Timbul Jaya'), hall: named(map, 'Balai Kota Madiun'), church: named(map, 'Gereja Katolik Santo Cornelius'), kabah: named(map, "Ka'bah"), telkom: named(map, 'Telkom Madiun') };
  // denah Lawu Plaza di OSM menjorok ke badan jalan: sisi baratnya dipotong sampai batas trotoar
  if (B.lawu) { const p = B.lawu.p; p[0] = 348.6; p[1] = -237.1; p[2] = 355.8; p[3] = -291.9; B.lawu.h = 15.2; }
  if (B.telkom) { const p = B.telkom.p; p[12] = 343.5; p[13] = -170.3; p[14] = 347.5; p[15] = -202.1; }       // foto: gedungnya mundur dari trotoar
  for (const b of Object.values(B)) if (b) { b.skip = 1; b.k = 'custom'; }     // digambar di sini; urutan bangunan tetap
  // halaman dan pagar rumah di tepi jalan mundur sampai batas trotoar
  for (const b of map.buildings) {
    if (b.f == null || b.fd == null || b.skip) continue; const p = b.p, j = (b.f + 1) % (p.length / 2), d = segD((p[b.f * 2] + p[j * 2]) / 2, (p[b.f * 2 + 1] + p[j * 2 + 1]) / 2, axis);
    if (Math.abs(d - 7.1 - b.fd) < 1.5) b.fd = Math.max(0, d - HALF - WALK - .1);
  }
  // pelataran
  for (const a of map.areas) if (a.n === 'Pahlawan Street Center') a.t = 'paved';
  map.areas.push({ t: 'paved', p: PLAZA });
  if (B.hall) for (const p of YARD) map.areas.push({ t: 'asphalt', p });
  // rumput tidak tumbuh di kali
  const canal = canalOf(map); if (canal) for (let i = 0; i < canal.length - 2; i += 2) { const L = Math.hypot(canal[i + 2] - canal[i], canal[i + 3] - canal[i + 1]) || 1, x = (canal[i + 3] - canal[i + 1]) / L * 1.9, z = -(canal[i + 2] - canal[i]) / L * 1.9; map.areas.push({ t: 'paved', p: [canal[i] + x, canal[i + 1] + z, canal[i + 2] + x, canal[i + 3] + z, canal[i + 2] - x, canal[i + 3] - z, canal[i] - x, canal[i + 1] - z] }); }
  const psc = map.areas.find(a => a.n === 'Pahlawan Street Center')?.p;
  const spots = [[...AT.merlion, 9], [...AT.eiffel, 8], [...AT.liberty, 7], [...AT.bigben, 5], [...AT.windmill, 7], [...AT.train, 10], [...AT.kabah, 26], [413, -481, 8], [353, -455, 19], [380.6, -439, 5], [379, -592, 11], [391, -592, 11], [328, -217, 5], [343, -216, 8], [364, -210, 6]];
  const keep = (x, z) => !spots.some(s => Math.hypot(x - s[0], z - s[1]) < s[2]) && !(psc && pointInPoly(x, z, psc)) && !(segD(x, z, axis) < HALF + .6) && !Object.values(B).some(b => b && pointInPoly(x, z, b.p));
  // pohon di trotoar dirapatkan ke tepi jalan supaya jalur pejalan kaki lega
  for (const t of map.trees) for (let i = 0; i < axis.length - 2; i += 2) {
    const dx = axis[i + 2] - axis[i], dz = axis[i + 3] - axis[i + 1], L = Math.hypot(dx, dz), k = ((t[0] - axis[i]) * dx + (t[1] - axis[i + 1]) * dz) / L, o = ((t[1] - axis[i + 1]) * dx - (t[0] - axis[i]) * dz) / L;
    if (k < 0 || k > L || Math.abs(o) < HALF + .5 || Math.abs(o) > HALF + 5) continue;
    const q = Math.sign(o) * (HALF + 1.05); t[0] = axis[i] + dx * k / L - dz / L * q; t[1] = axis[i + 1] + dz * k / L + dx / L * q; break;
  }
  map.trees = map.trees.filter(t => keep(t[0], t[1]));
  map.lamps = map.lamps.filter(([x, z]) => segD(x, z, axis) > 12);       // diganti lampu hias
  // penyeberangan di OSM (yang di persimpangan berlampu sudah digambar bersama lampunya)
  map.crossings = [[375, -517], [357, -382], [372, -497], [366, -453]].map(([x, z]) => {
    let best = null; for (let i = 0; i < axis.length - 2; i += 2) { const d = segD(x, z, axis.slice(i, i + 4)); if (!best || d < best[0]) best = [d, i]; }
    const i = best[1], dx = axis[i + 2] - axis[i], dz = axis[i + 3] - axis[i + 1], L = Math.hypot(dx, dz); return { x, z, ux: dx / L, uz: dz / L, w: HALF * 2, gold: 1 };
  });
  // FOTO: polisi tidur karet kuning-hitam di sisi datang zebra depan Liberty/Ka'bah dan di mulut Jl. Perintis Kemerdekaan
  // (dengan zebra putih di belakangnya); zebra depan Plaza Madiun ditinggikan, putih polos, berpanah kuning
  const mall = map.crossings[1], kab = map.crossings[3], yOf = r => .02 + r.r * .004, hump = (c, s, w, y, o) => ({ x: c.x + c.ux * s, z: c.z + c.uz * s, ux: c.ux, uz: c.uz, hw: w / 2 - .15, y, ...o });
  mall.gold = 0; mall.table = 1; map.humps = [hump(kab, -1.6, HALF * 2, yOf(main[0]), { rubber: 1 }), hump(mall, 0, HALF * 2, yOf(main[0]), { table: 1 })];
  const side = map.roads.find(r => r.n === 'Jalan Perintis Kemerdekaan' && Math.hypot(r.p[0] - 367.82, r.p[1] + 466.03) < 1);
  if (side) {
    const dx = side.p[2] - side.p[0], dz = side.p[3] - side.p[1], L = Math.hypot(dx, dz), c = { x: side.p[0] + dx / L * 13, z: side.p[1] + dz / L * 13, ux: dx / L, uz: dz / L, w: side.w, bare: 1 };
    map.crossings.push(c); map.humps.push(hump(c, -3.5, side.w, yOf(side), { rubber: 1 }));
  }
  const barat = prepBarat(map);
  const plate = planPelataran(map); if (plate) map.plates = [plate];
  map.noPole = [...(plate ? [plate.p] : []), ...(B.hall ? YARD : []), ...(barat ? barat.yards : [])];      // menurut foto tidak ada tiang listrik di pelataran dan halaman Balai Kota
  return { axis, B, psc, plate, barat, sud: prepSudirman(map) };
}

/* ---------- gambar bersama ---------- */
Object.assign(C, {
  P_BAND: [48, 0, 256, 40], P_BRICK: [312, 0, 256, 40], P_RAIL: [576, 0, 256, 40], P_FRZ: [840, 0, 176, 40],
  P_KDOOR: [0, 48, 96, 160], P_CLOCK: [104, 48, 128, 128], P_BBEN: [240, 48, 96, 256], P_EROPA: [344, 48, 120, 160], P_SUN: [552, 48, 200, 160], P_GRID: [760, 48, 200, 160],
  P_SCALE: [0, 216, 112, 112], P_RAIN: [120, 216, 48, 96], P_PED: [344, 216, 160, 128], P_GLASS: [512, 216, 200, 128], P_SHOP: [720, 216, 256, 96],
  P_REDW: [4, 850, 128, 160], P_LATG: [140, 850, 128, 160], P_HEDGE: [276, 850, 200, 160], P_RING: [484, 850, 128, 160], P_KIOS: [620, 850, 256, 160],
  P_MALL: [0, 352, 256, 128], P_ROSE: [264, 352, 96, 160], P_CWALL: [368, 352, 128, 160], P_OFFW: [504, 352, 256, 128], P_LED: [768, 352, 248, 140],
});
const SIGNS = [
  ['PLAZA MADIUN', '#ffffff', '#b3202a'], ['LAWU PLAZA', '#ffffff', '#1b3f8f'], ['TIMBUL JAYA PLAZA', '#fff3c4', '#9a1f1f'],
  ['MATAHARI', '#ffffff', '#c4242c'], ['HYPERMART', '#ffffff', '#c8102e'], ['BALAI KOTA MADIUN', '#2a2420', '#efe6d2'],
  ['BANK MANDIRI', '#ffcf3a', '#143a78'], ['TELKOM', '#c4242c', '#f4f4f2'], ['RAMAYANA PRIME', '#ffffff', '#c8102e'],
  ['PAHLAWAN STREET CENTER', '#ffffff', '#a81c28'], ['PAHLAWAN RELIGI CENTER', '#ffe08a', '#17171a'], ['TAMAN SUMBER UMIS', '#ffffff', '#1f6a3f'],
  ['KFC · HOKBEN · YOSHINOYA · CHATIME', '#ffffff', '#2b2b2e'], ['GEREJA SANTO CORNELIUS', '#2a2420', '#ece7da'], ['0 KM MADIUN', '#1b1c1f', '#f2efe6'],
];
SIGNS.forEach((_, i) => { C['P_S' + i] = [(i % 3) * 340 + 4, 524 + Math.floor(i / 3) * 64, 328, 52]; });

function atlas(lite) {
  const N = lite ? 1024 : 2048, r = rng(77);
  return canvasTex(N, N, g => {
    g.scale(N / 1024, N / 1024); g.fillStyle = '#fff'; g.fillRect(0, 0, 1024, 1024);
    const cell = (k, f) => { const [x, y, w, h] = C[k]; g.save(); g.beginPath(); g.rect(x - 3, y - 3, w + 6, h + 6); g.clip(); g.translate(x, y); f(w, h); g.restore(); };
    const fill = (c, w, h) => { g.fillStyle = c; g.fillRect(-4, -4, w + 8, h + 8); };
    const text = (s, x, y, max, size, color) => { let z = size; do { g.font = `900 ${z}px "Arial Black", Arial, sans-serif`; z--; } while (g.measureText(s).width > max && z > 6); g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s, x, y); };
    const line = (c, lw, ...p) => { g.strokeStyle = c; g.lineWidth = lw; g.beginPath(); p.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](q[0], q[1])); g.stroke(); };
    const GOLD = '#d3a63c';
    // pita emas kain penutup: hiasan sulur, sengaja bukan tulisan
    cell('P_BAND', (w, h) => { fill('#0e0e10', w, h); g.fillStyle = GOLD; g.fillRect(-4, 2, w + 8, 3); g.fillRect(-4, h - 5, w + 8, 3); g.strokeStyle = GOLD; g.lineWidth = 2.4; for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x + 2, 26); g.bezierCurveTo(x + 8, 6, x + 18, 34, x + 30, 14); g.stroke(); g.beginPath(); g.arc(x + 9, 16, 4, 0, TAU); g.arc(x + 23, 24, 4, 0, TAU); g.stroke(); } });
    cell('P_BRICK', (w, h) => { fill('#c9b8a4', w, h); for (let y = 0; y < 5; y++) for (let x = -1; x < 17; x++) { const v = r() * 26; g.fillStyle = `rgb(${150 + v},${78 + v * .7},${56 + v * .6})`; g.fillRect(x * 16 + (y % 2) * 8 + .7, y * 8 + .7, 14.6, 6.6); } });
    cell('P_RAIL', (w, h) => fill('#26282c', w, h));
    cell('P_FRZ', (w, h) => { fill('#cdb287', w, h); for (let x = 0; x < w; x += 16) { g.fillStyle = '#8c6b43'; g.fillRect(x + 3, 10, 10, 22); g.fillStyle = '#e6d2aa'; g.fillRect(x + 3, 10, 10, 3); } });
    cell('P_KDOOR', (w, h) => { fill(GOLD, w, h); g.strokeStyle = '#6d4a10'; g.lineWidth = 3; g.strokeRect(6, 6, w - 12, h - 12); line('#6d4a10', 3, [w / 2, 6], [w / 2, h - 6]); for (const x of [27, 69]) for (const y of [36, 82, 126]) { g.beginPath(); g.arc(x, y, 13, 0, TAU); g.stroke(); g.beginPath(); g.arc(x, y, 6, 0, TAU); g.stroke(); } });
    cell('P_CLOCK', (w, h) => { fill('#c9a86a', w, h); g.fillStyle = '#6b522a'; g.beginPath(); g.arc(64, 64, 58, 0, TAU); g.fill(); g.fillStyle = '#f7f5ec'; g.beginPath(); g.arc(64, 64, 50, 0, TAU); g.fill(); for (let k = 0; k < 12; k++) { const a = k * TAU / 12; line('#23211d', k % 3 ? 3 : 6, [64 + Math.cos(a) * 38, 64 + Math.sin(a) * 38], [64 + Math.cos(a) * 47, 64 + Math.sin(a) * 47]); } line('#23211d', 6, [64, 64], [44, 46]); line('#23211d', 4, [64, 64], [78, 28]); });
    cell('P_BBEN', (w, h) => { fill('#cfae72', w, h); for (let x = 0; x < 4; x++) { g.fillStyle = '#e8cf9a'; g.fillRect(x * 24 + 1, -4, 5, h + 8); g.fillStyle = '#7f6236'; g.fillRect(x * 24 + 9, -4, 12, h + 8); } for (let y = 0; y < h; y += 32) { g.fillStyle = '#e8cf9a'; g.fillRect(-4, y, w + 8, 6); g.fillStyle = '#a98a54'; g.fillRect(-4, y + 6, w + 8, 3); } });
    // muka rumah Kampung Eropa: putih, diberi warna per rumah
    cell('P_EROPA', (w, h) => { fill('#fff', w, h); const win = (x, y, a, b) => { g.fillStyle = '#fff'; g.fillRect(x - 4, y - 4, a + 8, b + 8); g.fillStyle = '#26323a'; g.fillRect(x, y, a, b); line('#fff', 3, [x + a / 2, y], [x + a / 2, y + b]); line('#fff', 3, [x, y + b / 2], [x + a, y + b / 2]); }; g.fillStyle = 'rgba(0,0,0,.12)'; for (let y = 0; y < h; y += 10) g.fillRect(-4, y, w + 8, 1.6); win(18, 16, 30, 36); win(72, 16, 30, 36); win(14, 92, 26, 34); g.fillStyle = '#3b2a20'; g.fillRect(58, 84, 40, 80); g.fillStyle = '#6b4a30'; g.fillRect(63, 89, 30, 75); });
    cell('P_SUN', (w, h) => { fill('#16241a', w, h); for (let row = 0; row < 4; row++) for (let k = 0; k < 5; k++) { const x = k * 40 + (row % 2 ? 40 : 18) + r() * 6 - 3, y = 22 + row * 38 + r() * 8, R = 17 + r() * 4; for (const X of [x, x - w]) { g.fillStyle = '#4f7a35'; g.fillRect(X - 1.5, y, 3, 44); g.beginPath(); g.ellipse(X + 9, y + 28, 9, 4, .5, 0, TAU); g.fill(); g.fillStyle = (row + k) % 3 ? '#efe3a4' : '#e9cf62'; for (let q = 0; q < 12; q++) { g.save(); g.translate(X, y); g.rotate(q * TAU / 12); g.beginPath(); g.ellipse(R * .64, 0, R * .4, R * .15, 0, 0, TAU); g.fill(); g.restore(); } g.fillStyle = '#5a3a1c'; g.beginPath(); g.arc(X, y, R * .36, 0, TAU); g.fill(); } } });
    cell('P_GRID', (w, h) => { fill('#f3f1ec', w, h); for (let y = 0; y < 5; y++) for (let x = 0; x < 8; x++) { g.fillStyle = '#c23a37'; g.fillRect(x * 25 + 2, y * 32 + 3, 21, 26); g.fillStyle = '#f3f1ec'; g.fillRect(x * 25 + 5, y * 32 + 6, 15, 20); g.fillStyle = '#5b7380'; g.fillRect(x * 25 + 7, y * 32 + 8, 11, 16); } });
    // panel gapura utara: motif bunga merah di atas putih
    cell('P_REDW', (w, h) => { fill('#f3ecea', w, h); g.strokeStyle = '#b5202c'; g.fillStyle = '#b5202c'; for (let y = 0; y < 5; y++) for (let x = 0; x < 4; x++) { const X = x * 32 + 16, Y = y * 32 + 16; for (let k = 0; k < 6; k++) { g.save(); g.translate(X, Y); g.rotate(k * TAU / 6); g.beginPath(); g.ellipse(8, 0, 6.4, 3.4, 0, 0, TAU); g.fill(); g.restore(); } g.lineWidth = 3; g.strokeRect(x * 32, y * 32, 32, 32); } });
    // kisi emas gapura Religi Center
    cell('P_LATG', (w, h) => { fill('#e9dcc0', w, h); g.strokeStyle = '#b98f45'; g.lineWidth = 1.8; for (let y = 0; y <= 10; y++) for (let x = 0; x <= 8; x++) { const X = x * 16, Y = y * 16; g.beginPath(); g.moveTo(X, Y - 8); g.lineTo(X + 8, Y); g.lineTo(X, Y + 8); g.lineTo(X - 8, Y); g.closePath(); g.stroke(); g.beginPath(); g.arc(X + 8, Y + 8, 3.4, 0, TAU); g.stroke(); } });
    cell('P_HEDGE', (w, h) => { fill('#3f6a2c', w, h); for (let i = 0; i < 2600; i++) { const v = r(); g.fillStyle = `rgb(${50 + v * 70},${88 + v * 80},${30 + v * 36})`; g.beginPath(); g.ellipse(r() * w, r() * h, 3.4, 1.9, r() * 3, 0, TAU); g.fill(); } });
    // hiasan menara gereja: cincin di atas, tiga jendela sempit bertumpuk
    cell('P_RING', (w, h) => { fill('#f1ead9', w, h); g.strokeStyle = '#7a5a40'; g.lineWidth = 3; g.beginPath(); g.arc(64, 26, 13, 0, TAU); g.stroke(); for (let k = 0; k < 10; k++) { const a = k * TAU / 10; g.fillStyle = '#7a5a40'; g.beginPath(); g.arc(64 + Math.cos(a) * 17, 26 + Math.sin(a) * 17, 2.6, 0, TAU); g.fill(); } for (const y of [58, 94, 130]) { g.fillStyle = '#5b4a3c'; g.fillRect(61, y, 6, 20); g.fillRect(56, y, 16, 4); } });
    cell('P_KIOS', (w, h) => { fill('#2f86c9', w, h); g.fillStyle = '#e8eef2'; g.fillRect(-4, 0, w + 8, 34); g.fillStyle = '#d8403a'; for (let x = 0; x < w; x += 32) g.fillRect(x, 34, 16, 16); g.fillStyle = '#fff'; for (let x = 16; x < w; x += 32) g.fillRect(x, 34, 16, 16); g.fillStyle = '#1f2a31'; g.fillRect(18, 58, w - 36, 54); g.fillStyle = 'rgba(255,220,150,.55)'; g.fillRect(24, 64, w - 48, 42); g.fillStyle = '#dfe6ea'; g.fillRect(10, 112, w - 20, 8); });
    cell('P_SCALE', (w, h) => { fill('#e6e8e7', w, h); for (let y = 8; y >= 0; y--) for (let x = -1; x < 9; x++) { g.beginPath(); g.arc(x * 14 + (y % 2) * 7 + 7, y * 14, 8.4, 0, Math.PI); g.fillStyle = '#f7f8f6'; g.fill(); g.strokeStyle = '#a9b0b1'; g.lineWidth = 1.6; g.stroke(); } });
    cell('P_RAIN', (w, h) => { const q = g.createLinearGradient(0, 0, 0, h); ['#d13fd0', '#ff3b3b', '#ffb52e', '#4fdc4a', '#3bb6ff', '#5a55ff'].forEach((c, i, a) => q.addColorStop(i / (a.length - 1), c)); g.fillStyle = q; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = 'rgba(0,0,0,.35)'; for (let x = 0; x < w; x += 8) g.fillRect(x + 5, -4, 3, h + 8); });
    cell('P_PED', (w, h) => { fill('#8a4a2e', w, h); for (let y = 0; y < 8; y++) for (let x = -1; x < 6; x++) { const v = r() * 24 - 12; g.fillStyle = `rgb(${163 + v},${92 + v},${58 + v})`; g.fillRect(x * 32 + (y % 2) * 16 + 1, y * 16 + 1, 30, 14); } for (const x of [22, 62, 102]) { g.fillStyle = '#b4663f'; g.fillRect(x - 5, 24, 46, 92); g.fillStyle = '#4a2415'; g.fillRect(x + 3, 34, 30, 82); g.beginPath(); g.arc(x + 18, 36, 15, Math.PI, 0); g.fill(); } g.fillStyle = '#b4663f'; g.fillRect(-4, 0, w + 8, 12); g.fillRect(-4, h - 8, w + 8, 12); });
    cell('P_GLASS', (w, h) => { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, '#4d9488'); q.addColorStop(.5, '#1f5f58'); q.addColorStop(1, '#5fa79a'); g.fillStyle = q; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = '#e4e8ea'; for (let x = 0; x <= w; x += 25) g.fillRect(x - 1.2, -4, 2.4, h + 8); for (let y = 0; y <= h; y += 32) g.fillRect(-4, y - 1.2, w + 8, 2.4); });
    cell('P_SHOP', (w, h) => { fill('#d9dadb', w, h); for (let i = 0; i < 4; i++) { const x = i * 64; g.fillStyle = ['#1d5fa8', '#c23a2a', '#2f8a52', '#d08a1e'][i]; g.fillRect(x + 3, 5, 58, 18); g.fillStyle = '#26343c'; g.fillRect(x + 4, 28, 56, 70); const q = g.createLinearGradient(x, 28, x + 60, 96); q.addColorStop(0, 'rgba(255,236,190,.55)'); q.addColorStop(1, 'rgba(140,180,200,.15)'); g.fillStyle = q; g.fillRect(x + 6, 30, 52, 66); line('#c9ced2', 2, [x + 32, 28], [x + 32, 98]); } });
    cell('P_MALL', (w, h) => { fill('#e2e2de', w, h); for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { const v = 214 + r() * 18; g.fillStyle = `rgb(${v},${v},${v - 3})`; g.fillRect(x * 32 + 1, y * 32 + 1, 30, 30); } });
    cell('P_ROSE', (w, h) => { fill('#efe8d8', w, h); g.fillStyle = '#6a5a44'; g.beginPath(); g.moveTo(14, h + 4); g.lineTo(14, 74); g.quadraticCurveTo(16, 24, 48, 8); g.quadraticCurveTo(80, 24, 82, 74); g.lineTo(82, h + 4); g.fill(); const cs = ['#a5342e', '#2f5fa8', '#d9a52e', '#3a8a55']; for (let y = 0; y < 8; y++) for (let x = 0; x < 3; x++) { g.fillStyle = cs[(x + y * 2) % 4]; g.fillRect(23 + x * 17, 34 + y * 16, 14, 13); } });
    cell('P_CWALL', (w, h) => { fill('#efe8d8', w, h); g.fillStyle = 'rgba(120,100,70,.28)'; g.fillRect(-4, h - 14, w + 8, 18); g.fillStyle = '#d6ccb4'; g.fillRect(0, 0, 10, h); g.fillStyle = '#7d6b52'; g.beginPath(); g.moveTo(44, 124); g.lineTo(44, 58); g.quadraticCurveTo(48, 30, 68, 20); g.quadraticCurveTo(88, 30, 92, 58); g.lineTo(92, 124); g.fill(); g.fillStyle = '#4b6f86'; g.fillRect(50, 58, 16, 62); g.fillRect(70, 58, 16, 62); });
    cell('P_OFFW', (w, h) => { fill('#f5f3ec', w, h); g.fillStyle = '#8f8b82'; g.fillRect(-4, h - 14, w + 8, 18); for (let i = 0; i < 4; i++) { const x = i * 64 + 12; g.fillStyle = '#6d4a2c'; g.fillRect(x, 32, 40, 62); g.fillStyle = '#364750'; g.fillRect(x + 4, 36, 14, 54); g.fillRect(x + 22, 36, 14, 54); g.fillStyle = '#e3ddcb'; g.fillRect(x - 4, 24, 48, 6); } });
    cell('P_LED', (w, h) => { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, '#0b2b57'); q.addColorStop(1, '#1f7fb4'); g.fillStyle = q; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = 'rgba(255,255,255,.08)'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(40, 130, 40 + k * 36, 0, TAU); g.fill(); } text('JALAN PAHLAWAN', w / 2, 42, w - 24, 30, '#fff'); text('KOTA MADIUN', w / 2, 80, w - 60, 24, '#ffd447'); text('Hormati pejalan kaki', w / 2, 114, w - 40, 15, '#e6f3ff'); });
    SIGNS.forEach(([s, ink, bg], i) => cell('P_S' + i, (w, h) => { fill(bg, w, h); text(s, w / 2, h / 2 + 1, w - 20, 34, ink); }));
  }, false);
}

// huruf lepas tanpa papan: [teks, warna, miring]
const WORDS = [['hypermart', '#1f55a5'], ['PLAZA LAWU', '#ffffff'], ['MADIUN', '#d0202a'], ['Plaza', '#d0202a', 1], ['MADIUN', '#2348b8'], ['I ♥ MADIUN', '#ffffff'], ['CGV CINEMAS', '#d0202a'], ['AZKO', '#d0202a'], ['PAHLAWAN RELIGI CENTER', '#ffffff'], ['MAJU HARDWARE', '#efe3b4'], ['0 KM', '#e08a3c'],
  ['RODA 2', '#ffffff'], ['AWAS LICIN', '#ffffff'], ['KERETA CEPAT INDONESIA', '#f2b52c'], ['WHOOSH', '#cf2a30', 1]];
const SUD = 11;      // kata pertama untuk Jl. Panglima Sudirman
function letters(lite) {
  const at = [], rowH = 64, tex = canvasTex(1024, 1024, (g, w, h) => {
    g.clearRect(0, 0, w, h); let x = 0, y = 0;
    for (const [t, c, it] of WORDS) {
      g.font = `${it ? 'italic ' : ''}900 52px "Arial Black", Arial, sans-serif`; const L = Math.min(1016, Math.ceil(g.measureText(t).width) + 12); if (x + L > w) { x = 0; y += rowH; }
      g.textBaseline = 'middle'; g.textAlign = 'left'; g.fillStyle = c; let u = x + 6; for (const k of t) { g.fillStyle = k === '♥' ? '#e0202c' : c; g.fillText(k, u, y + 33); u += g.measureText(k).width; }
      at.push([x / w, 1 - (y + rowH) / h, (x + L) / w, 1 - y / h, L / rowH]); x += L + 6;
    }
  }, false);
  return { at, m: new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .5, side: THREE.DoubleSide, alphaTest: .35 }) };
}

/* ---------- alat bentuk tambahan ---------- */
const frame = (x, z, a) => { const c = Math.cos(a), s = Math.sin(a); return (u, v) => [x + c * u - s * v, z + s * u + c * v]; };
// selubung melalui cincin-cincin lonjong [u, y, v, ru, rv] di kerangka f; c = warna atau fungsi(cincin, sisi); mod = lipatan
function loft(s, f, rings, seg, c, { mod, k, rep = 1, vRep = 1 } = {}) {
  const n = rings.length, P = (i, j) => { const [u, y, v, a, b] = rings[i], t = j / seg * TAU, m = mod ? mod(t, i) : 1, q = f(u + Math.cos(t) * a * m, v + Math.sin(t) * b * m); return new THREE.Vector3(q[0], y, q[1]); };
  const [u0, v0, u1, v1] = k ? [C[k][0] / 1024, 1 - (C[k][1] + C[k][3]) / 1024, (C[k][0] + C[k][2]) / 1024, 1 - C[k][1] / 1024] : [16 / 1024, 1 - 16 / 1024, 16 / 1024, 1 - 16 / 1024];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), nn = new THREE.Vector3(), out = new THREE.Vector3(), cf = typeof c === 'function' ? c : () => c;
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) {
    const col = cf(i, j), id = [], fu = j * rep / seg % 1, fv = i * vRep / (n - 1) % 1, su = rep / seg, sv = vRep / (n - 1);
    for (const [a, b] of [[i, j], [i, j + 1], [i + 1, j + 1], [i + 1, j]]) {
      const p = P(a, b); e1.subVectors(P(a, b + .5), P(a, b - .5)); e2.subVectors(P(Math.min(n - 1, a + 1), b), P(Math.max(0, a - 1), b)); nn.crossVectors(e1, e2);
      const o = f(rings[a][0], rings[a][2]); out.set(p.x - o[0], 0, p.z - o[1]); if (nn.dot(out) < 0) nn.negate(); if (nn.lengthSq() < 1e-12) nn.set(0, a > n / 2 ? 1 : -1, 0); nn.normalize();
      id.push(s.vert(p.x, p.y, p.z, nn.x, nn.y, nn.z, u0 + (u1 - u0) * Math.min(1, fu + (b - j) * su), v0 + (v1 - v0) * Math.min(1, fv + (a - i) * sv), col));
    }
    tri(s, id[0], id[1], id[2]); tri(s, id[0], id[2], id[3]);
  }
}
// segitiga yang arahnya mengikuti normal titiknya
function tri(s, a, b, c) {
  const p = s.p, n = s.n, v = i => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]], A = v(a), B = v(b), D = v(c), x = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], y = [D[0] - A[0], D[1] - A[1], D[2] - A[2]];
  const q = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]]; let d = 0; for (const i of [a, b, c]) for (let k = 0; k < 3; k++) d += q[k] * n[i * 3 + k];
  d >= 0 ? s.tri(a, b, c) : s.tri(a, c, b);
}
// atap limas di kerangka f: persegi u0..u1 x v0..v1, bubungan di tengah
function hipOn(b, f, u0, u1, v0, v1, y0, y1, c) {
  const w = Math.min(u1 - u0, v1 - v0) / 2, long = u1 - u0 > v1 - v0, um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  const R = long ? [[u0 + w, vm], [u1 - w, vm]] : [[um, v0 + w], [um, v1 - w]], O = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], I = long ? [R[0], R[1], R[1], R[0]] : [R[0], R[0], R[1], R[1]], N = [[0, -1], [1, 0], [0, 1], [-1, 0]], H = y1 - y0, sl = Math.hypot(w, H), z = f(0, 0);
  for (let k = 0; k < 4; k++) {
    const a = O[k], d = O[(k + 1) % 4], e = I[(k + 1) % 4], q = I[k], n = f(...N[k]), al = p => (k % 2 ? p[1] : p[0]) / 1.2, P = (p, y) => { const o = f(...p); return [o[0], y, o[1]]; };
    const pts = [P(a, y0), P(d, y0), P(e, y1)], uv = [[al(a), 0], [al(d), 0], [al(e), sl / 1.2]]; if (Math.hypot(e[0] - q[0], e[1] - q[1]) > .01) { pts.push(P(q, y1)); uv.push([al(q), sl / 1.2]); }
    b.face(pts, [(n[0] - z[0]) * H / sl, w / sl, (n[1] - z[1]) * H / sl], uv, c);
  }
}

/* ---------- pembangunan ---------- */
export function buildPahlawan(map, group, plan, { lite, roadDist, extra: have = [], clear = () => true, zebras = [] }) {
  const { axis, B, psc } = plan, extra = [], sectors = [], Q = lite ? .6 : 1, seg = n => Math.max(6, Math.round(n * Q));
  const WW = rgb('#ffffff'), W = rgb('#f1efe8'), dark = rgb('#1b1c1f'), gold = rgb('#cf9d35'), iron = rgb('#24262a'), stone = rgb('#b9b6af');
  const tex = atlas(lite);
  const matte = weather(new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .74 }));
  const gloss = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .24, metalness: .15 });
  const cloth = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .8, side: THREE.DoubleSide, emissive: 0x8f8a7c, emissiveIntensity: .8 });   // kain tembus cahaya
  const roofT = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let x = 0; x < 8; x++) { const q = g.createLinearGradient(x * 16, 0, x * 16 + 16, 0); q.addColorStop(0, 'rgba(0,0,0,.42)'); q.addColorStop(.45, 'rgba(255,255,255,.1)'); q.addColorStop(1, 'rgba(0,0,0,.36)'); g.fillStyle = q; g.fillRect(x * 16, 0, 16, h); } g.fillStyle = 'rgba(0,0,0,.26)'; for (let y = 0; y < 4; y++) g.fillRect(0, y * 32, w, 5); });
  const cloth2 = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .6, side: THREE.DoubleSide });
  const roofM = new THREE.MeshStandardMaterial({ map: roofT, vertexColors: true, roughness: .66, side: THREE.DoubleSide });
  // rangka baja: silang dengan lubang tembus
  const latT = canvasTex(128, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 13; g.strokeRect(0, 0, w, h); g.lineWidth = 9; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); });
  const lattice = new THREE.MeshStandardMaterial({ map: latT, vertexColors: true, roughness: .55, metalness: .35, side: THREE.DoubleSide, alphaTest: .4 });
  const r = rng(31), huruf = letters(lite);
  // tulis kata ke-i setinggi h, tengah bawah di (x, y, z), dibaca dari arah n
  const word = (b, i, x, y, z, n, h, c = WW) => { const [u0, v0, u1, v1, k] = huruf.at[i], w = k * h / 2, l = Math.hypot(n[0], n[1]), rx = n[1] / l, rz = -n[0] / l; b.face([[x - rx * w, y, z - rz * w], [x + rx * w, y, z + rz * w], [x + rx * w, y + h, z + rz * w], [x - rx * w, y + h, z - rz * w]], [n[0] / l, 0, n[1] / l], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], c); };
  // trotoar: melintang 4,5 m (tepi jalan di kiri), jalur pemandu kuning
  const walkT = canvasTex(512, 512, (g, w, h) => {
    const s = w / 8; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const v = (x === 0 ? 92 : x === 7 ? 104 : 150 + ((x + y) % 2) * 20) + r() * 14; g.fillStyle = `rgb(${v},${v - 1},${v - 4})`; g.fillRect(x * s + 1, y * s + 1, s - 2, s - 2); }
    const x0 = 4 * s, gw = s * .62; g.fillStyle = '#c99b22'; g.fillRect(x0, 0, gw, h); g.fillStyle = 'rgba(90,60,0,.45)'; for (let y = 0; y < 16; y++) { g.fillRect(x0, y * 32, gw, 2); } g.fillStyle = 'rgba(255,240,180,.5)'; for (let k = 0; k < 4; k++) g.fillRect(x0 + 4 + k * gw / 4.2, 0, 3, h);
    noise(g, w, h, 9000, 40, 220, r);
  });
  // pelataran Merlion: segitiga putih, abu, gelap dengan garis kuning
  const triT = canvasTex(512, 512, (g, w, h) => {
    const s = w / 4, cs = ['#e4e2dc', '#a5a5a3', '#55565a', '#cfcdc6']; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) for (const k of [0, 1]) { g.fillStyle = cs[(x + 2 * y + k * ((x + y) % 2 ? 1 : 2)) % 4]; g.beginPath(); const X = x * s, Y = y * s; if ((x + y) % 2) { g.moveTo(X, Y); g.lineTo(X + s, Y + (k ? s : 0)); g.lineTo(X + (k ? 0 : s), Y + s); } else { g.moveTo(X + s, Y); g.lineTo(X + (k ? s : 0), Y + (k ? s : 0)); g.lineTo(X, Y + s); } g.closePath(); g.fill(); }
    g.strokeStyle = 'rgba(60,60,60,.35)'; g.lineWidth = 1.5; for (let k = 0; k < 8; k++) { g.beginPath(); g.moveTo(k * 64, 0); g.lineTo(k * 64, h); g.moveTo(0, k * 64); g.lineTo(w, k * 64); g.stroke(); } g.strokeStyle = '#c99a2b'; g.lineWidth = 9; g.beginPath(); g.moveTo(0, 4); g.lineTo(w, 4); g.stroke(); noise(g, w, h, 6000, 60, 230, r);
  });
  const marT = canvasTex(256, 256, (g, w, h) => { for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = 214 + r() * 22; g.fillStyle = `rgb(${v},${v - 5},${v - 14})`; g.fillRect(x * 64, y * 64, 64, 64); g.strokeStyle = 'rgba(120,110,95,.5)'; g.lineWidth = 1.5; g.strokeRect(x * 64, y * 64, 64, 64); } noise(g, w, h, 2500, 150, 255, r); });
  const floor = map => wetRoad(new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: .8 }), { puddle: .5, detail: 0, mask: !lite });
  // tiap bagian punya lingkaran sendiri; yang jauh tidak digambar sama sekali
  const sector = (x, z, rad) => { const g = new THREE.Group(); group.add(g); sectors.push({ g, x, z, rad }); return { g, add(b, m, cast = true) { if (!b.i.length) return; const o = new THREE.Mesh(b.build(), m); o.castShadow = cast; o.receiveShadow = true; g.add(o); } }; };
  const circle = (x, z, q) => extra.push({ circle: [x, z, q] }), poly = p => extra.push({ poly: p });
  const quad = (f, u0, u1, v0, v1) => [...f(u0, v0), ...f(u1, v0), ...f(u1, v1), ...f(u0, v1)];
  const nrm = (f, u, v) => { const a = f(0, 0), b = f(u, v); return [b[0] - a[0], b[1] - a[1]]; };
  const beam = (s, a, b, y0, y1, t, c) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * t, nz = (b[0] - a[0]) / L * t; s.prism([a[0] - nx, a[1] - nz, b[0] - nx, b[1] - nz, b[0] + nx, b[1] + nz, a[0] + nx, a[1] + nz], y0, y1, c); };
  const strip = (a, b, t) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * t, nz = (b[0] - a[0]) / L * t; return [a[0] - nx, a[1] - nz, b[0] - nx, b[1] - nz, b[0] + nx, b[1] + nz, a[0] + nx, a[1] + nz]; };
  // pagar besi hitam berhias emas
  const fence = (s, a, b, h = 1.05) => {
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 2)), P = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    for (const [y, t] of [[.16, .025], [h - .28, .02], [h, .035]]) beam(s, a, b, y, y + .05, t, iron);
    for (let i = 0; i <= n; i++) { const p = P(i / n); s.turn(p[0], p[1], [[.055, 0], [.055, h + .1], [.08, h + .14], [0, h + .26]], 6, k => iron); }
    const m = Math.round(L / (lite ? .4 : .22)); for (let i = 0; i < m; i++) { const p = P((i + .5) / m); s.limb([p[0], .18, p[1]], [p[0], h, p[1]], .012, .012, 3, i % 5 === 2 ? gold : iron); }
    poly(strip(a, b, .06));
  };

  /* ===== trotoar ===== */
  const side = buildRoadSides(map, axis);
  {
    const pts = []; let acc = 0;
    for (let i = 0; i < axis.length - 2; i += 2) { const L = Math.hypot(axis[i + 2] - axis[i], axis[i + 3] - axis[i + 1]), n = Math.max(1, Math.round(L / 2)); for (let k = 0; k < n; k++) pts.push([axis[i] + (axis[i + 2] - axis[i]) * k / n, axis[i + 1] + (axis[i + 3] - axis[i + 1]) * k / n]); }
    pts.push([axis.at(-2), axis.at(-1)]);
    const N = pts.map((p, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; });
    const D = pts.map((p, i) => i ? acc += Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0);
    plan.pts = pts; plan.N = N; plan.D = D;
    for (let c0 = 0; c0 < pts.length - 1; c0 += 90) {
      const b = new GeoBuf(true), end = Math.min(pts.length - 1, c0 + 90), mid = pts[Math.floor((c0 + end) / 2)];
      for (const sg of [1, -1]) for (let i = c0; i < end; i++) {
        const P = (k, d) => [pts[k][0] + N[k][0] * sg * d, .036, pts[k][1] + N[k][1] * sg * d], m = P(i, HALF + 1.5), e = P(i + 1, HALF + 1.5);
        if (side(m[0], m[2]) < 1.2 || side(e[0], e[2]) < 1.2) continue;
        b.face([P(i, HALF), P(i + 1, HALF), P(i + 1, HALF + WALK), P(i, HALF + WALK)], [0, 1, 0], [[0, D[i] / WALK], [0, D[i + 1] / WALK], [1, D[i + 1] / WALK], [1, D[i] / WALK]], WW);
      }
      const S = sector(mid[0], mid[1], 100); S.add(b, plan.walkM ||= floor(walkT), false);
    }
  }

  // kerangka menurut jalan di z tertentu: s ke selatan sepanjang jalan, d ke samping (+ barat, - timur)
  const st = z => { const { pts, N } = plan; let k = 0; pts.forEach((p, i) => { if (Math.abs(p[1] - z) < Math.abs(pts[k][1] - z)) k = i; }); const [x, y] = pts[k], [nx, nz] = N[k], q = Math.sign(-nx) || 1, w = [nx * q, nz * q]; return (s, d) => [x + w[1] * s + w[0] * d, y + (-w[0]) * s + w[1] * d]; };
  const FG = st(AT.gate), FJ = st(AT.jpo);
  // tempat yang dipakai bangunan di bagian bawah; perabot jalan tidak diletakkan di sini
  const used = [[...AT.liberty, 6], [380.6, -439, 4.5], [380.4, -455.4, 3], [353, -455.5, 20], [...AT.tower, 6]]; for (const e of [-1, 1]) { used.push([...FG(-1.5, e * 9), 6], [...FJ(0, e * 7), 3], [...FJ(5, e * 9.4), 6.5], [...st(-198)(0, e * 11), 5]); }

  // muka gedung dari titik A ke D; u sepanjang muka, v ke luar menjauhi titik mid
  const facade = (A, D, mid) => {
    const L = Math.hypot(D[0] - A[0], D[1] - A[1]), a = Math.atan2(D[1] - A[1], D[0] - A[0]), sg = (mid[0] - A[0]) * -Math.sin(a) + (mid[1] - A[1]) * Math.cos(a) > 0 ? -1 : 1, base = frame(A[0], A[1], a), f = (u, v) => base(u, v * sg), out = nrm(f, 0, 1);
    return { L, f, out, face(sh, u0, u1, v, y0, y1, k, c = WW, rep = 1) { const q = [f(u0, v), f(u1, v)]; if (sg < 0) q.reverse(); sh.panel(...q, y0, y1, out, k, c, rep); }, say(b, i, u, y, h, v, back) { const p = f(u, v); word(b, i, p[0], y, p[1], out, h); if (back) { const q = f(u + h * .05, v - .12); word(b, i, q[0], y - h * .05, q[1], out, h, rgb('#4a4f57')); } },
      slash(sh, u0, u1, w, y0, y1, v, c) { const P = (u, y) => { const p = f(u, v); return [p[0], y, p[1]]; }; sh.flat([P(u0, y0), P(u0 + w, y0), P(u1 + w, y1), P(u1, y1)], [out[0], 0, out[1]], c); } };
  };

  /* ===== perabot jalan ===== */
  let sud = null; const kit = { sector, facade, frame, word, circle, poly, floor, roadDist, lite, zebras, clear, huruf, first: SUD, zero: AT.zero };
  {
    const inB = (x, z, d) => map.buildings.some(b => Math.abs(b.p[0] - x) < 120 && Math.abs(b.p[1] - z) < 120 && (pointInPoly(x, z, b.p) || segD(x, z, [...b.p, b.p[0], b.p[1]]) < d));
    const hits = (x, z, d) => [...have, ...extra].some(e => e.circle ? Math.hypot(e.circle[0] - x, e.circle[1] - z) < d + e.circle[2] : Math.abs(e.poly[0] - x) < 60 && Math.abs(e.poly[1] - z) < 60 && (pointInPoly(x, z, e.poly) || segD(x, z, [...e.poly, e.poly[0], e.poly[1]]) < d));
    const tree = (x, z, d) => map.trees.some(t => Math.hypot(t[0] - x, t[1] - z) < d);
    const zeb = (x, z) => map.crossings.some(c => Math.abs((x - c.x) * c.ux + (z - c.z) * c.uz) < 2.6 && Math.hypot(x - c.x, z - c.z) < 14);
    const ok = (x, z, d) => roadDist(x, z) > d + .1 && !inB(x, z, d + .15) && !hits(x, z, d + .2) && clear(x, z, 1.6) && !zeb(x, z) && !used.some(q => Math.hypot(x - q[0], z - q[1]) < d + q[2]);
    const put = { lamp: [], arch: [], ball: [], bench: [], bin: [], pot: [], guard: [] }, { pts, N, D } = plan, step = lite ? 28 : 22;
    for (const sg of [1, -1]) {
      let next = sg > 0 ? 8 : 8 + step / 2, nth = 0;
      for (let i = 1; i < pts.length - 2; i++) {
        if (D[i] < next) continue; next += step;
        const ux = -N[i][1] * -1, uz = N[i][0] * -1, P = (d, s = 0) => [pts[i][0] + N[i][0] * sg * d + ux * s, pts[i][1] + N[i][1] * sg * d + uz * s], yaw = Math.atan2(-N[i][1] * -sg, N[i][0] * -sg);
        let p = P(HALF + .75); if (ok(...p, .25) && !tree(...p, 1.4)) { put[nth++ % 3 === 1 ? 'arch' : 'lamp'].push([...p, yaw]); circle(...p, .17); for (const s of [-1.1, 1.1]) { p = P(HALF + .62, s); if (ok(...p, .28) && !tree(...p, 1)) { put.ball.push([...p, 0]); circle(...p, .27); } } }
        p = P(HALF + 3.75, step * .3); if (ok(...p, .75) && !tree(...p, 1.5)) { put.bench.push([...p, yaw]); poly(quad(frame(p[0], p[1], Math.atan2(uz, ux)), -.8, .8, -.28, .28)); const q = P(HALF + 3.75, step * .3 + 1.5); if (ok(...q, .3) && !tree(...q, 1)) { put.bin.push([...q, yaw]); circle(...q, .25); } }
        p = P(HALF + 3.85, step * .3 - 1.6); if (ok(...p, .45) && !tree(...p, 1)) { put.pot.push([...p, r() * 6]); circle(...p, .42); }
        p = P(HALF + 1.05, step * .5); const open = [[...AT.liberty, 16], [353, -455, 20], [354, -376, 9], [347, -292, 9]].some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < q[2]);
        if (!open && ok(...p, .4) && !tree(...p, 6.5)) map.trees.push(nth % 2 ? [p[0], p[1], .8 + .18 * r(), 2] : [p[0], p[1], .62 + .15 * r(), 0]);     // palem dan pohon peneduh berselang, seperti di foto
      }
    }
    if (plan.sud) sud = buildSudirman(map, plan.sud, { ...kit, put, solid: hits });
    // pelindung batang pohon di trotoar
    for (const t of map.trees) { const d = segD(t[0], t[1], axis); if (d > HALF + .7 && d < HALF + 1.4 && t[3] !== 2) put.guard.push([t[0], t[1], 0]); }
    // lampu hias di pelataran Ka'bah dan Merlion
    { const f = frame(...AT.kabah, .173); for (const u of [10, 19, 28, 37]) for (const v of [-13.5, 13.5]) { const p = f(u, v); if (ok(...p, .25)) { put.lamp.push([...p, 0]); circle(...p, .17); } } }
    for (const p of [[416, -436.5], [421, -449.5], [437, -434.4], [440, -449], [409, -450.5], [390, -452.6], [470, -445.2]]) if (ok(...p, .25)) { put.lamp.push([...p, 0]); circle(...p, .17); }

    const g8 = seg(8), lamp = new Shape(), green = rgb('#164a34'), red = rgb('#9e2119'), glow = rgb('#fff0c8', 1.25);
    lamp.turn(0, 0, [[.17, 0], [.17, .22], [.11, .3], [.1, .75], [.13, .8], [.06, .9]], g8, green); lamp.turn(0, 0, [[.055, .9], [.05, 3.5]], g8, green);
    for (const y of [1.25, 2.1, 2.95]) lamp.turn(0, 0, [[.056, y], [.085, y + .04], [.085, y + .12], [.056, y + .16]], g8, y === 2.1 ? red : gold);
    const lan = (x, y, z) => { lamp.turn(x, z, [[.03, 0], [.1, .06], [.15, .32], [.13, .34]], 6, glow, null, 1, y); lamp.turn(x, z, [[.18, .34], [.1, .44], [0, .56]], 6, green, null, 1, y); };
    lan(0, 3.62, 0); for (let k = 0; k < 4; k++) { const a = k * TAU / 4, c = Math.cos(a), s = Math.sin(a); lamp.limb([0, 3.05, 0], [c * .32, 2.92, s * .32], .022, .022, 4, gold); lamp.limb([c * .32, 2.92, s * .32], [c * .55, 3.16, s * .55], .022, .022, 4, gold); lan(c * .55, 3.16, s * .55); }
    const ball = new Shape(); ball.turn(0, 0, [[.14, 0], [.14, .08]], g8, stone); ball.ball([0, .33, 0], .26, seg(10), seg(7), k => k % 5 ? WW : rgb('#d8d8d8'));
    // bola hias berganti warna per bagian jalan, seperti di foto
    const tone = z => rgb(z < -470 ? '#d3262b' : z < -425 ? '#f0a58c' : z < -330 ? '#e0683c' : z < -120 ? '#3454b4' : '#cf9d35');
    const bench = new Shape(), id = (u, v) => [u, v], wood = rgb('#8a5430'); // menghadap +x setelah diputar
    for (const s of [-.62, .62]) { bench.bx(id, -.22, .24, s - .03, s + .03, 0, .42, iron); bench.limb([-.2, .42, s], [-.32, .86, s], .03, .03, 4, iron); bench.limb([.2, .42, s], [.2, .64, s], .025, .025, 4, iron); bench.limb([.22, .64, s], [-.24, .64, s], .025, .025, 4, iron); }
    for (let k = 0; k < 4; k++) bench.bx(id, -.2 + k * .115, -.1 + k * .115, -.75, .75, .42, .46, wood, true); for (let k = 0; k < 3; k++) bench.bx(id, -.27 - k * .035, -.235 - k * .035, -.75, .75, .53 + k * .13, .63 + k * .13, wood, true);
    const bin = new Shape(); bin.turn(0, 0, [[.2, 0], [.23, .7], [.25, .72], [.25, .78], [.1, .9], [0, .92]], g8, rgb('#2f6d46'));
    // lampu lengkung emas dengan kepala LED di atas jalan (menghadap +x setelah diputar)
    const arch = new Shape(), ink = rgb('#2a2622'), bronze = rgb('#b8742c'); arch.turn(0, 0, [[.24, 0], [.24, .3], [.17, .4], [.2, .9], [.13, 1]], g8, bronze); arch.turn(0, 0, [[.1, 1], [.085, 5.2], [.12, 5.3], [.03, 5.6]], g8, k => k % 2 ? bronze : ink); for (const y of [1.7, 2.9, 4.1]) arch.turn(0, 0, [[.1, y], [.15, y + .05], [.15, y + .2], [.1, y + .25]], g8, gold);
    { let a = null, b = null; for (let k = 0; k <= 12; k++) { const t = Math.PI * (1.08 - k / 12 * 1.12), p = [.78 + Math.cos(t) * .78, 5 + Math.sin(t) * .95, 0], q = [.78 + Math.cos(t) * .58, 5 + Math.sin(t) * .72, 0]; if (a) { arch.limb(a, p, .035, .035, 4, bronze); arch.limb(b, q, .018, .018, 3, gold); } if (k % 2) arch.limb(p, q, .014, .014, 3, gold); a = p; b = q; } arch.bx(id, 1.45, 2.15, -.13, .13, 5.02, 5.12, ink, true); arch.bx(id, 1.5, 2.1, -.1, .1, 5, 5.02, glow, true); }
    // gentong tanah liat berisi bugenvil
    const pot = new Shape(), clay = rgb('#a5562f'), bloom = [rgb('#4d7a30'), rgb('#5f8c3a'), rgb('#d9478a'), rgb('#4a7430'), rgb('#e9e4ea')]; pot.turn(0, 0, [[.2, 0], [.25, .06], [.38, .38], [.36, .62], [.28, .74], [.36, .8], [.3, .8], [0, .76]], seg(10), clay); pot.turn(0, 0, [[.375, .36], [.39, .4], [.385, .48], [.37, .52]], seg(10), gold); { const q = rng(5); for (let k = 0; k < 9; k++) { const a = q() * TAU, d = .1 + q() * .24; pot.ball([Math.cos(a) * d, .98 + q() * .42, Math.sin(a) * d], .15 + q() * .07, 5, 4, bloom[k % 5]); } }
    const guard = new Shape(); for (let k = 0; k < 8; k++) { const a = k * TAU / 8, c = Math.cos(a), q = Math.sin(a); guard.limb([c * .34, 0, q * .34], [c * .34, 1.15, q * .34], .014, .014, 3, iron); guard.limb([c * .34, 1.15, q * .34], [c * .46, 1.3, q * .46], .014, .014, 3, iron); } for (const y of [.3, 1.05]) guard.turn(0, 0, [[.33, y], [.355, y + .02], [.33, y + .04]], 8, iron);
    const m4 = new THREE.Matrix4(), hue = new THREE.Color();
    for (const [k, sh, mat, cast] of [['arch', arch, matte, true], ['pot', pot, matte, false], ['guard', guard, matte, false], ['lamp', lamp, matte, true], ['ball', ball, gloss, false], ['bench', bench, matte, true], ['bin', bin, matte, false]]) {
      const geo = sh.build(), sets = new Map(); for (const q of put[k]) { const c = q[3] ? 'S' + Math.floor(q[0] / 130) : Math.floor((q[1] + 640) / 200); if (!sets.has(c)) sets.set(c, []); sets.get(c).push(q); }
      for (const list of sets.values()) { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach(([x, z, a, , own], i) => { m4.makeRotationY(-a); m4.setPosition(x, .03 + plateAt(map.plates, x, z), z); im.setMatrixAt(i, m4); if (k === 'ball') { const c = own ? rgb(own) : tone(z); im.setColorAt(i, hue.setRGB(c.r, c.g, c.b)); } }); im.castShadow = cast; im.receiveShadow = true; im.computeBoundingSphere(); const c = im.boundingSphere, g = new THREE.Group(); g.add(im); group.add(g); sectors.push({ g, x: c.center.x, z: c.center.z, rad: 100, near: lite ? 110 : 230 }); }
    }
    plan.count = Object.fromEntries(Object.entries(put).map(([k, v]) => [k, v.length]));
  }

  /* ===== Pahlawan Street Center: Merlion, Liberty, kereta cepat ===== */
  {
    const S = sector(425, -440, 60), s = new Shape(), g = new Shape(), fl = new GeoBuf(true);
    const triM = floor(triT);
    if (psc) polyFill(fl, plan.plate ? [420, -424.3, 421.7, -417.2, 418.7, -407.9, 413.3, -391.7, 384.7, -309, 393.9, -305.9, 424.4, -388.4, 435.4, -424.3] : psc, .02, 1 / 9);
    if (!plan.plate) S.add(fl, triM, false); else { sector(405, -365, 70).add(fl, triM, false); S.g.position.y = PLAT; buildPelataran(map, { ...kit, matte, st, walkM: plan.walkM, triM }, plan.plate, sector(425, -440, 60)); }
    // Merlion, 7 m, menyemburkan air ke kolam
    const [mx, mz] = AT.merlion, A = Math.PI * .86, f = frame(mx, mz, A), F = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; }, white = rgb('#f4f5f3'), shade = rgb('#dfe3e3');
    s.turn(mx, mz, [[3.5, 0], [3.5, .75], [3.65, .78], [3.65, .9], [3.3, .9], [3.3, .6]], seg(28), rgb('#1f2023'));
    g.turn(mx, mz, [[3.32, .72], [0, .73]], seg(24), rgb('#4d8a94'));
    // alas bergelombang biru-putih dan motif ombak di dinding kolam (foto)
    { const B1 = rgb('#1f5fb4'), B2 = rgb('#eef4f7'), n = seg(40), H = t => .95 + 1.15 * Math.cos(t * Math.PI / 2) ** 1.2; for (let k = 0; k < 14; k++) { const a = k / 14, b = (k + 1) / 14; s.turn(mx, mz, [[3.05 * (1 - a), H(1 - a)], [3.05 * (1 - b), H(1 - b)]], n, k % 2 ? B2 : B1); }
      for (const [c, y, q] of [['#2f7fd0', .3, 0], ['#d9a52e', .45, 1.3], ['#3a9a5c', .58, 2.6]]) { const col = rgb(c), W2 = t => y + .09 * Math.sin(t * 7 + q); for (let k = 0; k < 56; k++) { const a = k * TAU / 56, b = (k + 1) * TAU / 56, P = (t, y) => [mx + Math.cos(t) * 3.515, y, mz + Math.sin(t) * 3.515]; s.flat([P(a, W2(a)), P(b, W2(b)), P(b, W2(b) + .07), P(a, W2(a) + .07)], [Math.cos(a + .05), 0, Math.sin(a + .05)], col); } } }
    loft(s, f, [[-.5, 1.4, 0, .5, .62], [-.35, 1.9, 0, .74, .8], [-.05, 2.6, 0, .84, .88], [.12, 3.3, 0, .82, .86], [.12, 4, 0, .76, .82], [.05, 4.7, 0, .74, .82], [0, 5.2, 0, .72, .8]], seg(18), white, { k: 'P_SCALE', rep: 3, vRep: 3 });
    loft(s, f, [[0, 4.7, 0, .84, .92], [.02, 5.3, 0, 1, 1.06], [0, 5.9, 0, .98, 1.02], [-.06, 6.5, 0, .78, .82], [-.1, 6.9, 0, .4, .44], [-.1, 7, 0, .02, .02]], seg(20), (i, j) => j % 2 ? white : shade, { mod: (t, i) => 1 + .07 * Math.cos(t * 9 + i * 1.6) });     // surai
    loft(s, f, [[.62, 5.15, 0, .3, .42], [.8, 5.45, 0, .46, .52], [.82, 5.85, 0, .5, .56], [.72, 6.25, 0, .44, .52], [.55, 6.6, 0, .24, .36], [.5, 6.7, 0, .02, .02]], seg(14), white);           // wajah
    s.ball(F(1.2, 5.55, 0), .3, seg(10), 6, white, null, .72); s.ball(F(1.44, 5.68, 0), .1, 6, 5, shade); s.ball(F(1.14, 5.24, 0), .2, seg(8), 5, white, null, .6); s.ball(F(1.32, 5.38, 0), .13, 6, 4, rgb('#3a3230'), null, .6);
    for (const q of [-1, 1]) { s.ball(F(1.17, 5.98, q * .24), .085, 6, 5, rgb('#40464a')); s.limb(F(1.12, 6.12, q * .08), F(1.02, 6.2, q * .42), .07, .05, 5, white, true); s.ball(F(.25, 6.68, q * .62), .2, 6, 5, white); s.limb(F(.1, 3.7, q * .8), F(-.35, 3, q * 1.05), .2, .04, 6, shade, true); }
    let prev = F(1.4, 5.38, 0); for (let k = 1; k <= 8; k++) { const t = k / 8, p = F(1.4 + t * 1.55, 5.38 + t * .55 - t * t * 5.2, 0); g.limb(prev, p, .07 + t * .05, .08 + t * .06, 5, rgb('#e3f1f7')); prev = p; }
    circle(mx, mz, 3.6);
    for (let k = 0; k < 12; k++) { const a = k * TAU / 12 + TAU / 24, b = a + TAU / 12, R = 5.4; fence(s, [mx + Math.cos(a) * R, mz + Math.sin(a) * R], [mx + Math.cos(b) * R, mz + Math.sin(b) * R]);
      if (!lite) for (const [t, q] of [[.3, 1], [.7, -1]]) { let o = null; const x = mx + (Math.cos(a) * (1 - t) + Math.cos(b) * t) * R, z = mz + (Math.sin(a) * (1 - t) + Math.sin(b) * t) * R, e = [-Math.sin(a + TAU / 24) * q, Math.cos(a + TAU / 24) * q]; for (let i = 0; i <= 12; i++) { const w = i * .62, d = .3 * (1 - i / 15), c = [x + e[0] * Math.cos(w) * d, 1.38 + Math.sin(w) * d, z + e[1] * Math.cos(w) * d]; if (o) s.limb(o, c, .022, .022, 4, gold); o = c; } } }
    // patung Liberty, 16,75 m bersama alasnya
    {
      const [x, z] = AT.liberty, L0 = frame(x, z, Math.PI + .13), f = (u, v) => L0(u, -v), F = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; }, mint = rgb('#7fbfa9'), mintD = rgb('#69a893'), tan = rgb('#a35a38'), n4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      for (let k = 0; k < 4; k++) s.bx(f, -3.6 + k * .3, 3.6 - k * .3, -3.6 + k * .3, 3.6 - k * .3, k * .17, k * .17 + .17, rgb(k % 2 ? '#e9e5dc' : '#dcd7cc')); s.bx(f, -2.4, 2.4, -2.4, 2.4, .68, 1.1, rgb('#7d4128')); s.bx(f, -1.85, 1.85, -1.85, 1.85, 1.1, 4.7, tan);
      n4.forEach(n => { const a = f(n[0] * 1.88 - n[1] * 1.85, n[1] * 1.88 + n[0] * 1.85), b = f(n[0] * 1.88 + n[1] * 1.85, n[1] * 1.88 - n[0] * 1.85), m = nrm(f, ...n); s.panel(a, b, 1.1, 4.7, m, 'P_PED'); });
      s.bx(f, -2.15, 2.15, -2.15, 2.15, 4.7, 5.15, rgb('#7d4128'), true); s.bx(f, -1.55, 1.55, -1.55, 1.55, 5.15, 6.1, tan); s.bx(f, -1.7, 1.7, -1.7, 1.7, 6.1, 6.35, rgb('#7d4128'), true);
      loft(s, f, [[0, 6.35, 0, 1.12, 1.2], [0, 7.4, 0, 1, 1.08], [.02, 8.8, 0, .88, .96], [.04, 10, 0, .82, .9], [.03, 11, 0, .7, .84], [0, 11.8, 0, .56, .82], [0, 12.25, 0, .34, .56], [0, 12.4, 0, .16, .2]], seg(28), (i, j) => j % 4 === 1 ? mintD : mint, { mod: (t, i) => 1 + .075 * Math.max(0, 1 - i / 6) * Math.cos(t * 9) + .03 * Math.cos(t * 5 + 1) });
      loft(s, f, [[.3, 8.2, -.35, .5, .3], [.22, 10, .1, .62, .62], [.05, 11.7, .42, .5, .42]], seg(12), mintD, { mod: t => 1 + .07 * Math.cos(t * 7) });          // selempang
      s.limb(F(0, 12.3, 0), F(.04, 12.75, 0), .15, .14, 8, mint); s.ball(F(.08, 13.02, 0), .33, seg(12), 8, mint, null, 1.2); s.ball(F(.4, 13, 0), .06, 5, 4, mint); s.ball(F(-.12, 12.98, 0), .34, seg(10), 7, mintD, null, 1.05);
      const crown = F(.06, 0, 0); s.turn(crown[0], crown[2], [[.37, 13.2], [.4, 13.24], [.4, 13.4], [.34, 13.42]], seg(14), mint); for (let k = 0; k < 7; k++) { const t = -1.35 + k * .45, y = 13.42 + Math.cos(t) * .1; s.limb(F(.06 + Math.cos(t) * .3, 13.36, Math.sin(t) * .34), F(.1 + Math.cos(t) * .62, y + .42, Math.sin(t) * .84), .05, .008, 4, mint); }
      // lengan kanan mengangkat obor
      s.limb(F(0, 12, -.62), F(.1, 13.1, -1), .24, .2, 8, mint, true); s.limb(F(.1, 13.1, -1), F(.18, 14.6, -.96), .19, .11, 8, mint, true); s.ball(F(.18, 14.7, -.96), .13, 6, 5, mint);
      const T = F(.18, 0, -.96); s.turn(T[0], T[2], [[.06, 14.55], [.08, 15.15], [.3, 15.35], [.32, 15.5], [.2, 15.52], [.16, 15.75]], seg(10), mint); s.turn(T[0], T[2], [[.12, 15.72], [.2, 15.98], [.13, 16.3], [.02, 16.75]], 8, rgb('#e8b23a'));
      // lengan kiri memegang papan
      s.limb(F(0, 11.9, .64), F(.18, 10.9, .98), .23, .2, 8, mint, true); s.limb(F(.18, 10.9, .98), F(.62, 11, .92), .17, .12, 8, mint, true); const t0 = f(.62, .98); s.bx(frame(t0[0], t0[1], Math.PI + .13 - .25), -.34, .34, -.08, .08, 10.55, 11.95, mintD, true);
      poly(quad(f, -3.6, 3.6, -3.6, 3.6));
      // layar LED di selatannya dan batu besar di utaranya
      const q = frame(380.6, -439, Math.PI + .13); s.bx(q, -.9, .9, -2.9, 2.9, 2.5, 6, dark, true); g.panel(q(.92, 2.8), q(.92, -2.8), 2.6, 5.9, nrm(q, 1, 0), 'W', rgb('#17191c')); for (const v of [-2.3, 0, 2.3]) s.bx(q, -.2, .2, v - .2, v + .2, 0, 2.5, iron); s.bx(q, -.75, -.55, -2.9, 2.9, 0, 2.1, rgb('#a8512f')); poly(quad(q, -.8, .4, -2.9, 2.9)); { const n = nrm(q, 1, 0); for (const [c, y, h] of [['#1c3f8f', .25, 0], ['#d9a52e', .55, 1.4], ['#2f8fc4', .85, 2.6], ['#d9a52e', 1.2, .6], ['#1c3f8f', 1.5, 2]]) for (let k = 0; k < 20; k++) { const v0 = 2.5 - k * .25, W2 = v => y + .16 * Math.sin(v * 2.1 + h), P = (v, y) => { const p = q(-.53, v); return [p[0], y, p[1]]; }; s.flat([P(v0, W2(v0)), P(v0 - .25, W2(v0 - .25)), P(v0 - .25, W2(v0 - .25) + .17), P(v0, W2(v0) + .17)], [n[0], 0, n[1]], rgb(c)); } }
      s.turn(380.4, -455.4, [[1.7, 0], [1.6, .4], [0, .45]], seg(12), rgb('#6d5440')); s.ball([380.4, 1.1, -455.4], .95, seg(9), 6, rgb('#a39a8b'), null, 1.15); circle(380.4, -455.4, 1.7);
    }
    // kereta cepat tiruan: badan putih, garis biru, moncong panjang
    {
      const f = frame(...AT.train, -.1), L0 = -7, L1 = 7, H = 3, hw = 1.35, blue = rgb('#1f59ab'), glass = rgb('#1d2830'), body = rgb('#f3f5f6');
      const cs = [[-.92, .35], [-1, .7], [-1, 1.35], [-1, 1.55], [-1, 1.75], [-.97, 2.35], [-.86, 2.8], [-.5, 3], [.5, 3], [.86, 2.8], [.97, 2.35], [1, 1.75], [1, 1.55], [1, 1.35], [1, .7], [.92, .35]], ci = [body, body, blue, body, glass, body, body, body, body, body, glass, body, blue, body, body];
      const at = [[L0, 1, 1], [L0 + 9, 1, 1], [L0 + 10.5, .98, .95], [L0 + 11.8, .9, .8], [L0 + 13, .72, .58], [L0 + 13.7, .5, .42], [L1, .28, .3]], P = (i, j) => { const [u, w, h] = at[i], [a, y] = cs[j], p = f(u, a * hw * w); return [p[0], .35 + (y - .35) * h, p[1]]; };
      for (let i = 0; i < at.length - 1; i++) for (let j = 0; j < cs.length - 1; j++) {
        const q = [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)], a = new THREE.Vector3(...q[0]), n = new THREE.Vector3(...q[2]).sub(a).cross(new THREE.Vector3(...q[3]).sub(new THREE.Vector3(...q[1]))).normalize(), c0 = f((at[i][0] + at[i + 1][0]) / 2, 0), o = new THREE.Vector3((q[0][0] + q[2][0]) / 2 - c0[0], (q[0][1] + q[2][1]) / 2 - 1.5, (q[0][2] + q[2][2]) / 2 - c0[1]); if (n.dot(o) < 0) n.negate();
        g.flat(q, [n.x, n.y, n.z], ci[j] === glass && (i > 1 && i < 4 || i === 0) ? glass : ci[j] === glass ? body : ci[j]);
      }
      g.flat(cs.map((_, j) => P(0, j)), [...nrm(f, -1, 0), 0].map((v, i, a) => i === 1 ? 0 : i === 2 ? a[1] : v), body); g.flat(cs.map((_, j) => P(at.length - 1, j)), [...nrm(f, 1, 0), 0].map((v, i, a) => i === 1 ? 0 : i === 2 ? a[1] : v), body);
      for (const v of [-1.36, 1.36]) for (let k = 0; k < 6; k++) { const a = f(L0 + 1.4 * k + 1.3, v), b = f(L0 + 1.4 * k + 1.5, v), n = nrm(f, 0, Math.sign(v)); g.panel(v < 0 ? b : a, v < 0 ? a : b, 1.76, 2.34, n, 'W', body); }
      s.bx(f, L0 + .4, L1 - 2.5, -.9, .9, 0, .4, iron); for (const v of [-.75, .75]) beam(s, f(L0 - 1, v), f(L1 + 1, v), .02, .1, .05, rgb('#5b5f63')); poly(quad(f, L0, L1, -1.35, 1.35));
    }
    // videotron dan papan nama
    { const x = 461, z = -445.6, f = frame(x, z, .1); s.limb([x, 0, z], [x, 4.4, z], .16, .16, 8, iron); s.bx(f, -.18, .18, -2.6, 2.6, 4.2, 7.3, dark, true); g.panel(f(-.2, -2.5), f(-.2, 2.5), 4.3, 7.2, nrm(f, -1, 0), 'P_LED'); circle(x, z, .3); }
    S.add(s, matte); S.add(g, gloss);
  }
  function board(s, i, f, w, y0, h = w * .158, two = true) {             // papan nama berkaki; f(0,0) tengah, v = arah lebar, -u = depan
    for (const v of [-w / 2 + .3, w / 2 - .3]) s.bx(f, -.09, .09, v - .09, v + .09, 0, y0, iron);
    s.bx(f, -.1, .1, -w / 2 - .08, w / 2 + .08, y0 - .08, y0 + h + .08, iron, true);
    s.panel(f(-.11, -w / 2), f(-.11, w / 2), y0, y0 + h, nrm(f, -1, 0), 'P_S' + i); if (two) s.panel(f(.11, w / 2), f(.11, -w / 2), y0, y0 + h, nrm(f, 1, 0), 'P_S' + i);
    poly(quad(f, -.12, .12, -w / 2, w / 2));
  }

  /* ===== Pahlawan Religi Center dan Taman Sumber Umis ===== */
  {
    const S = sector(255, -465, 110), s = new Shape(), g = new Shape(), c = new Shape(), lat = new GeoBuf(true), fl = new GeoBuf(true);
    polyFill(fl, PLAZA, .02, 1 / 4); S.add(fl, floor(marT), false);
    // Ka'bah: denah OSM 7,8 x 7,1 m; tinggi 5 m perkiraan dari foto
    if (B.kabah) {
      const p = B.kabah.p, H = 5.2, y0 = .35, cx = AT.kabah[0], cz = AT.kabah[1], grow = k => { const o = []; for (let i = 0; i < p.length; i += 2) o.push(cx + (p[i] - cx) * k, cz + (p[i + 1] - cz) * k); return o; };
      s.prism(grow(1.12), 0, .18, rgb('#e4dfd4')); s.prism(grow(1.06), .18, y0, rgb('#d8d2c4')); s.prism(p, y0, H, rgb('#0d0d0f'), rgb('#cfcac0'));
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4, a = [p[i * 2], p[i * 2 + 1]], b = [p[j * 2], p[j * 2 + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), o = [(a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cz], l = Math.hypot(...o); let n = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; if (n[0] * o[0] + n[1] * o[1] < 0) n = [-n[0], -n[1]];
        const P = t => [a[0] + (b[0] - a[0]) * t + n[0] * .02, a[1] + (b[1] - a[1]) * t + n[1] * .02]; s.panel(P(0), P(1), 3.55, 4.15, n, 'P_BAND', WW, 2); for (const t of [.2, .8]) s.panel(P(t - .1), P(t + .1), 3.05, 3.35, n, 'P_BAND');
        if (n[0] > .7) { const D = t => { const q = P(t); return [q[0] + n[0] * .03, q[1] + n[1] * .03]; }; s.panel(D(.62), D(.84), .75, 3.05, n, 'P_KDOOR'); }
      }
      poly(p);
    }
    // payung raksasa seperti di Masjid Nabawi: tiang putih bercincin emas, kain putih melebar ke atas
    const kf = frame(...AT.kabah, .173);
    for (const [u, v] of [[15.5, -8], [15.5, 8]]) {
      const [x, z] = kf(u, v), R = 6.4, cl = rgb('#f3efe4'), a0 = .173;
      s.turn(x, z, [[.42, 0], [.42, .8], [.3, .95], [.24, 1.1], [.22, 4.9], [.34, 5.1], [.34, 5.35], [.14, 5.5], [.12, 6.4]], seg(12), W); for (const y of [.95, 4.7]) s.turn(x, z, [[.3, y], [.36, y + .06], [.36, y + .2], [.26, y + .26]], seg(12), gold); s.turn(x, z, [[.12, 6.3], [.2, 6.5], [.05, 6.8], [.01, 7.3]], 8, gold);
      const n = 16, ring = [[.25, 5.3, 0], [.45, 5.62, .1], [.75, 6.05, .35], [1, 6.35, .75]], V = (i, j) => { const t = a0 + j / n * TAU, k = Math.pow(Math.abs(Math.cos(2 * (t - a0 - Math.PI / 4))), 1.5), q = ring[i][0] * R * (.78 + .32 * k); return [x + Math.cos(t) * q, ring[i][1] + ring[i][2] * k, z + Math.sin(t) * q]; };
      for (let j = 0; j < n; j++) { c.flat([[x, 5.2, z], V(0, j), V(0, j + 1)], [0, 1, 0], cl); for (let i = 0; i < 3; i++) c.flat([V(i, j), V(i, j + 1), V(i + 1, j + 1), V(i + 1, j)], [0, 1, 0], cl); if (j % 2 === 0) c.limb([x, 5, z], V(2, j), .035, .025, 4, gold); }
      circle(x, z, .45);
    }
    // muka jalan: dua gapura, dua cungkup berkubah, unta di atas panggung bata, barisan tiang emas menuju Ka'bah
    const ink = new GeoBuf(true), cream = rgb('#efe6d3'), brick = rgb('#9c4f33'), brown = rgb('#7b5a35');
    for (const e of [-1, 1]) {
      const [ox, oz] = kf(46, e * 10.6), q = frame(ox, oz, .173), half = 1.75, open = v => Math.abs(v) > half ? 0 : 2.6 + 2.2 * Math.pow(1 - Math.abs(v) / half, .62), n1 = nrm(q, 1, 0);      // q: u ke jalan, v sepanjang muka
      for (const w of [-1, 1]) { const V = [w * half, w * 3.15].sort((a, b) => a - b); s.bx(q, -.55, .55, ...V, 0, 5.4, cream); poly(quad(q, -.55, .55, ...V)); }
      s.bx(q, -.55, .55, -3.15, 3.15, 5.4, 6.7, cream); s.bx(q, -.72, .72, -3.4, 3.4, 6.7, 7, cream, true); s.bx(q, -.62, .62, -3.25, 3.25, 6.55, 6.7, gold, true);
      const m = 14; for (const o of [-1, 1]) { const nn = [n1[0] * o, 0, n1[1] * o], U = o * .57, uv = C.P_LATG, tx = (v, y) => [(uv[0] + 4 + (v + 3) / 6 * (uv[2] - 8)) / 1024, 1 - (uv[1] + uv[3] - 4 - (y - .3) / 5.2 * (uv[3] - 8)) / 1024];
        for (let k = 0; k < 20; k++) { const a = -2.8 + k * .28, b = a + .28, A = Math.max(.3, open(a)), B2 = Math.max(.3, open(b)), P = (v, y) => { const t = q(U, v); return [t[0], y, t[1]]; }; s.face([P(a, A), P(b, B2), P(b, 5.4), P(a, 5.4)], nn, [tx(a, A), tx(b, B2), tx(b, 5.4), tx(a, 5.4)], WW); }
        s.panel(q(U * 1.02, -o * -2.9), q(U * 1.02, -o * 2.9), 5.5, 6.45, [nn[0], nn[2]], 'W', brown); { const t = q(U * 1.06, 0); word(ink, 8, t[0], 5.72, t[1], [nn[0], nn[2]], .46); }
        for (let k = 0; k < m; k++) { const T = i => { const v = -half + i / m * half * 2; return [v, Math.max(1.9, open(v))]; }, [a, y0] = T(k), [b, y1] = T(k + 1), P = (v, y) => { const t = q(U * 1.05, v); return [t[0], y, t[1]]; }, c = k < m / 2 ? -1 : 1; s.flat([P(a, y0), P(b, y1), P(b + c * .42, y1 + .42), P(a + c * .42, y0 + .42)], nn, k % 2 ? dark : cream); } }
      for (let k = 0; k < m; k++) { const T = i => { const v = -half + i / m * half * 2; return [v, Math.max(1.9, open(v))]; }, [a, y0] = T(k), [b, y1] = T(k + 1), P = (u, v, y) => { const t = q(u, v); return [t[0], y, t[1]]; }; c.flat([P(-.55, a, y0), P(.55, a, y0), P(.55, b, y1), P(-.55, b, y1)], [0, -1, 0], k % 2 ? dark : cream); }
      // cungkup: enam tiang, kubah putih berusuk emas
      const [dx, dz] = kf(46, e * 16.2); s.turn(dx, dz, [[2.1, 0], [2.1, .35], [0, .36]], 8, brick); for (let k = 0; k < 6; k++) { const a = k * TAU / 6 + .2, X = dx + Math.cos(a) * 1.5, Z = dz + Math.sin(a) * 1.5; s.turn(X, Z, [[.24, .35], [.2, .6], [.17, 2.6], [.27, 2.85]], 6, cream); s.turn(X, Z, [[.2, 2.45], [.26, 2.52], [.26, 2.62]], 6, gold); }
      s.turn(dx, dz, [[1.75, 2.8], [1.9, 2.95], [1.9, 3.3], [1.7, 3.4]], seg(16), cream); s.turn(dx, dz, [[1.68, 3.35], [1.78, 3.9], [1.5, 4.6], [.95, 5.15], [.3, 5.5], [.3, 5.8], [.42, 5.95], [.1, 6.2], [.02, 6.9]], seg(16), k => k % 2 ? W : rgb('#e3e0d6')); for (let k = 0; k < 8; k++) { const a = k * TAU / 8, R = [[1.72, 3.4], [1.82, 3.9], [1.54, 4.62], [.98, 5.18], [.33, 5.52]]; for (let i = 0; i < 4; i++) s.limb([dx + Math.cos(a) * R[i][0], R[i][1], dz + Math.sin(a) * R[i][0]], [dx + Math.cos(a) * R[i + 1][0], R[i + 1][1], dz + Math.sin(a) * R[i + 1][0]], .035, .035, 3, gold); } circle(dx, dz, 2.1);
      // unta berpenunggang, menghadap ke tengah
      const [cx, cz] = kf(46.4, e * 5.2), h = frame(cx, cz, .173 - e * Math.PI / 2), F = (u, y, v) => { const p = h(u, v); return [p[0], y + .5, p[1]]; }, fur = rgb('#9a7048'), furD = rgb('#7d5836'), rug = rgb('#8e2430');
      s.bx(h, -1.7, 1.7, -.8, .8, 0, .5, brick); poly(quad(h, -1.7, 1.7, -.8, .8)); for (const u of [-.75, .7]) for (const v of [-.25, .25]) { s.limb(F(u, 1.35, v), F(u + .06, .7, v), .13, .08, 6, fur); s.limb(F(u + .06, .7, v), F(u, 0, v), .08, .07, 6, furD); }
      loft(s, h, [[-1.1, 1.85, 0, .02, .02], [-.05, 1.72, 0, 1.02, .4], [0, 2, 0, 1.08, .44], [0, 2.3, 0, .85, .36], [-.05, 2.62, 0, .34, .2], [-.05, 2.75, 0, .02, .02]], seg(12), fur); s.limb(F(.9, 1.55, 0), F(1.45, 1.6, 0), .24, .17, 7, fur, true); s.limb(F(1.45, 1.6, 0), F(1.7, 2.35, 0), .17, .12, 7, fur, true); s.limb(F(1.66, 2.42, 0), F(2.12, 2.3, 0), .15, .09, 7, fur, true); s.limb(F(-1.02, 1.75, 0), F(-1.2, 1.1, 0), .05, .03, 4, furD);
      s.bx(h, -.42, .38, -.47, .47, 2.2, 2.78, rug); s.limb(F(-.03, 2.35, 0), F(0, 2.95, 0), .2, .17, 7, rgb('#39506e'), true); s.ball(F(.02, 3.17, 0), .15, 7, 5, rgb('#c23b56')); for (const v of [-.4, .4]) s.limb(F(0, 2.4, v * .5), F(.18, 1.85, v * 1.2), .09, .06, 5, rgb('#39506e'));
      // tujuh tiang putih bermahkota lentera emas di tiap sisi
      for (let k = 0; k < 7; k++) { const [X, Z] = kf(20 + k * 3.3, e * 6.3); s.turn(X, Z, [[.42, 0], [.42, .3], [.3, .36], [.3, 2.5]], 8, W); s.turn(X, Z, [[.3, 2.5], [.34, 2.55], [.5, 3.2], [.46, 3.26]], 8, gold); s.turn(X, Z, [[.5, 3.24], [.5, 3.55], [.3, 3.56]], 8, W); s.turn(X, Z, [[.32, 3.55], [.32, 4.2], [.42, 4.24], [.3, 4.36], [.1, 4.5], [.1, 4.65], [.2, 4.82], [.1, 4.98], [.07, 5.05], [.17, 5.3], [.1, 5.6], [.01, 6]], 8, gold); for (let i = 0; i < 4; i++) { const a = .173 + i * TAU / 4; s.limb([X + Math.cos(a) * .44, 3.7, Z + Math.sin(a) * .44], [X + Math.cos(a) * .5, 4.15, Z + Math.sin(a) * .5], .06, .1, 4, i % 2 ? W : gold); } circle(X, Z, .45);
        if (k < 6) { const [bx, bz] = kf(21.65 + k * 3.3, e * 6.1); g.ball([bx, .4, bz], .38, seg(10), 7, gold); circle(bx, bz, .4); if (k % 2) { const [px, pz] = kf(21.65 + k * 3.3, e * 7.9); s.turn(px, pz, [[.32, 0], [.5, .3], [.52, .6], [.42, .74], [0, .7]], seg(10), W); map.trees.push([px, pz, .42, 2]); circle(px, pz, .55); } } }
      for (const v of [2.9, 7.4]) { const [px, pz] = kf(48.2, e * v); s.turn(px, pz, [[.25, 0], [.42, .3], [.4, .55], [.3, .68], [0, .64]], seg(10), i => i % 5 ? W : rgb('#b8433a')); for (let i = 0; i < 6; i++) s.ball([px + Math.cos(i * 1.1) * .2, .85 + (i % 3) * .16, pz + Math.sin(i * 1.1) * .2], .19, 5, 4, [rgb('#4d7a30'), rgb('#d9478a'), rgb('#5f8c3a')][i % 3]); circle(px, pz, .42); }
    }
    { const q = frame(...kf(41, 0), .173); s.bx(q, -.2, .2, -.45, .45, 0, .8, W); const P = (u, y, v) => { const t = q(u, v); return [t[0], y, t[1]]; }; s.bx(q, -.45, .45, -.85, .85, .8, .92, gold, true); s.flat([P(.45, .92, -.85), P(.45, .92, .85), P(-.35, 1.45, .85), P(-.35, 1.45, -.85)], [.5, .8, .1], rgb('#5a5f66')); poly(quad(q, -.45, .45, -.85, .85)); const [mx, mz] = kf(8.4, 2.2); s.turn(mx, mz, [[.6, 0], [.6, .3], [.5, .32], [.5, 1.7], [.58, 1.75], [.45, 2.05], [.12, 2.35], [.02, 2.8]], 8, gold); circle(mx, mz, .6); }
    // tenda jualan di tepi selatan pelataran
    for (let k = 0; k < 6; k++) { const x = 326 + k * 4.6, z = -436.2 + k * .72, f = frame(x, z, .145); for (const [u, v] of [[-1.6, -1.4], [1.6, -1.4], [1.6, 1.4], [-1.6, 1.4]]) { const p = f(u, v); s.limb([p[0], 0, p[1]], [p[0], 2.3, p[1]], .035, .035, 5, iron); } s.turn(x, z, [[2.35, 2.25], [2.35, 2.45], [1.1, 2.9], [.35, 3.6], [0, 3.9]], 4, W, null, 1, 0, .145 + Math.PI / 4); s.bx(f, -1.4, 1.4, -1.2, -.7, 0, .9, rgb(['#b5432f', '#2f6fa8', '#3d8a4f'][k % 3])); poly(quad(f, -1.65, 1.65, -1.45, 1.45)); }
    // Kali Sumber Umis: tembok bata dan pagar di kedua sisi, putus di dua jembatan setapak
    const canal = canalOf(map), bridge = [[281.7, -472.2, 1.7], [217.6, -480.2, 2.1]];
    if (canal) {
      const q = []; for (let i = 0; i < canal.length - 2 && canal[i] > 92; i += 2) { const L = Math.hypot(canal[i + 2] - canal[i], canal[i + 3] - canal[i + 1]), n = Math.max(1, Math.round(L / 3)); for (let k = 0; k < n; k++) q.push([canal[i] + (canal[i + 2] - canal[i]) * k / n, canal[i + 1] + (canal[i + 3] - canal[i + 1]) * k / n]); }
      const N = q.map((_, i) => { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / L, (b[0] - a[0]) / L]; });
      for (const sg of [-1, 1]) for (let i = 0; i < q.length - 1; i++) {
        const P = k => [q[k][0] + N[k][0] * sg * 1.45, q[k][1] + N[k][1] * sg * 1.45]; let a = P(i), b = P(i + 1);
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / .75)); let run = null;       // potong halus di dekat jembatan
        const emit = (A, D) => { beam(s, A, D, 0, .5, .1, rgb('#d8c9b2')); const m = [N[i][0] * sg, N[i][1] * sg], o = p => [p[0] + m[0] * .11, p[1] + m[1] * .11]; s.panel(o(A), o(D), 0, .46, m, 'P_BRICK'); beam(s, A, D, .95, 1, .03, iron); for (const p of [A, D]) s.limb([p[0], .5, p[1]], [p[0], .97, p[1]], .025, .025, 4, iron); poly(strip(A, D, .1)); };
        for (let k = 0; k <= n; k++) { const p = [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], hole = bridge.some(h => Math.hypot(p[0] - h[0], p[1] - h[1]) < h[2] + .35) || roadDist(p[0], p[1]) < .05; if (hole) { if (run && Math.hypot(run[1][0] - run[0][0], run[1][1] - run[0][1]) > .3) emit(...run); run = null; } else run ? run[1] = p : run = [p, p]; }
        if (run && Math.hypot(run[1][0] - run[0][0], run[1][1] - run[0][1]) > .3) emit(...run);
      }
      for (const [x, z, w] of bridge) { const f = frame(x, z, Math.PI / 2 + (x > 250 ? .15 : -.5)); s.bx(f, -1.9, 1.9, -w + .35, w - .35, .02, .06, rgb('#b7a58c')); }
    }
    // Menara Eiffel di atas kali, 24 m (realita.co); kaki di empat sudut
    {
      const [x, z] = AT.eiffel, f = frame(x, z, .17), steel = rgb('#5b3a24'), steelD = rgb('#432a1b'), P = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; };
      const hw = y => 3.12 * Math.exp(-y * .148) + .12, th = y => .98 - y * .052;
      const wall = (A, b2, n, len) => { const h = Math.hypot(A[3][0] - A[0][0], A[3][1] - A[0][1], A[3][2] - A[0][2]); lat.face(A, n, [[0, 0], [Math.max(1, Math.round(len / b2)), 0], [Math.max(1, Math.round(len / b2)), Math.max(1, Math.round(h / b2))], [0, Math.max(1, Math.round(h / b2))]], steel); };
      const ys = [0, 1.5, 3, 4.6, 6, 7.5, 9.2], N4 = [[0, -1], [1, 0], [0, 1], [-1, 0]];
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) for (let i = 0; i < ys.length - 1; i++) {
        const box = y => { const o = hw(y), t = o - th(y); return [[t * a, t * b], [o * a, t * b], [o * a, o * b], [t * a, o * b]]; }, L = box(ys[i]), U = box(ys[i + 1]);
        for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4, m = nrm(f, (L[k][0] + L[k2][0]) / 2 - (L[0][0] + L[2][0]) / 2, (L[k][1] + L[k2][1]) / 2 - (L[0][1] + L[2][1]) / 2), l = Math.hypot(...m) || 1; wall([P(L[k][0], ys[i], L[k][1]), P(L[k2][0], ys[i], L[k2][1]), P(U[k2][0], ys[i + 1], U[k2][1]), P(U[k][0], ys[i + 1], U[k][1])], .75, [m[0] / l, 0, m[1] / l], .9); s.limb(P(L[k][0], ys[i], L[k][1]), P(U[k][0], ys[i + 1], U[k][1]), .055, .05, 4, steelD); }
      }
      const up = [9.2, 11, 13, 15.2, 17.6, 20, 21.6]; for (let i = 0; i < up.length - 1; i++) { const a = hw(up[i]), b = hw(up[i + 1]); N4.forEach(n => { const m = nrm(f, ...n), q = (h, y, e) => P(n[0] * h - n[1] * h * e, y, n[1] * h + n[0] * h * e); wall([q(a, up[i], -1), q(a, up[i], 1), q(b, up[i + 1], 1), q(b, up[i + 1], -1)], a * 1.6, [m[0], 0, m[1]], a * 1.6); s.limb(q(a, up[i], 1), q(b, up[i + 1], 1), .05, .045, 4, steelD); }); }
      for (const [y, e, h] of [[4.45, .42, .3], [9.05, .3, .24]]) { const o = hw(y) + e; s.bx(f, -o, o, -o, o, y, y + h, steel, true); for (const [q, w] of [[[-o, -o], [o, -o]], [[o, -o], [o, o]], [[o, o], [-o, o]], [[-o, o], [-o, -o]]]) { const A = f(...q), D = f(...w); beam(s, A, D, y + h + .55, y + h + .6, .025, steelD); for (let k = 0; k <= 6; k++) { const p = [A[0] + (D[0] - A[0]) * k / 6, A[1] + (D[1] - A[1]) * k / 6]; s.limb([p[0], y + h, p[1]], [p[0], y + h + .57, p[1]], .018, .018, 3, steelD); } } }
      // lengkung di antara kaki
      N4.forEach(n => { let a = null; const o = 3; for (let k = 0; k <= 10; k++) { const t = Math.PI * k / 10, y = 1.5 + Math.sin(t) * 2.75, h = hw(y) - .05, e = -Math.cos(t) * (hw(1.5) - th(1.5)), p = P(n[0] * h - n[1] * e, y, n[1] * h + n[0] * e); if (a) s.limb(a, p, .07, .07, 4, steel); a = p; } });
      // lampu hias pelangi di kaki antara dua lantai
      N4.forEach(n => { const m = nrm(f, ...n); for (const e of [-1, 1]) { const q = (y, w) => { const h = hw(y) + .05, o = e * (hw(y) - th(y) * w); return P(n[0] * h - n[1] * o, y, n[1] * h + n[0] * o); }, A = [q(5.2, .85), q(5.2, .2), q(8.6, .2), q(8.6, .85)], K = C.P_RAIN, u0 = K[0] / 1024, u1 = (K[0] + K[2]) / 1024, v0 = 1 - (K[1] + K[3]) / 1024, v1 = 1 - K[1] / 1024; g.face(A, [m[0], 0, m[1]], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], WW); } });
      s.turn(x, z, [[.3, 21.4], [.62, 21.7], [.62, 22.3], [.4, 22.5], [.22, 22.9], [.05, 23]], seg(10), steel); s.limb([x, 22.9, z], [x, 24, z], .04, .015, 5, steelD);
      for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const o = hw(0), t = o - th(0) - .1, u = [t * a, (o + .1) * a].sort((p, q) => p - q), v = [t * b, (o + .1) * b].sort((p, q) => p - q); s.bx(f, ...u, ...v, 0, .3, stone); poly(quad(f, ...u, ...v)); }
    }
    // Big Ben, 12 m, alas 1,8 m
    {
      const [x, z] = AT.bigben, f = frame(x, z, .55), n4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], tan = rgb('#d8bb82');
      s.bx(f, -1.35, 1.35, -1.35, 1.35, 0, .3, rgb('#d5d0c4')); s.bx(f, -1.15, 1.15, -1.15, 1.15, .3, 1.9, rgb('#eeebe2')); s.bx(f, -1.05, 1.05, -1.05, 1.05, 1.9, 2.1, tan);
      s.bx(f, -.9, .9, -.9, .9, 2.1, 8.9, tan); s.bx(f, -1.02, 1.02, -1.02, 1.02, 8.9, 9.1, tan, true); s.bx(f, -.96, .96, -.96, .96, 9.1, 10.9, tan); s.bx(f, -1.08, 1.08, -1.08, 1.08, 10.9, 11.05, tan, true);
      n4.forEach(n => { const m = nrm(f, ...n), q = (h, e) => f(n[0] * h + n[1] * e, n[1] * h - n[0] * e); s.panel(q(.915, .9), q(.915, -.9), 2.1, 8.9, m, 'P_BBEN'); g.panel(q(.98, .84), q(.98, -.84), 9.16, 10.84, m, 'P_CLOCK'); });
      s.turn(x, z, [[1.25, 11.05], [.7, 11.4], [.28, 11.75], [.02, 12]], 4, rgb('#6a4a35'), null, 1, 0, .55 + Math.PI / 4); poly(quad(f, -1.35, 1.35, -1.35, 1.35));
    }
    // kincir angin, 12,5 m, alas segi enam 5 m; rupanya umum, belum ada foto rujukan
    {
      const [x, z] = AT.windmill, a = -.55, f = frame(x, z, a), P = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; }, brown = rgb('#6b4630'), cream = rgb('#efe7d3');
      s.turn(x, z, [[2.5, 0], [2.5, 1.3], [2.42, 1.35]], 6, WW, 'P_BRICK', 6); s.turn(x, z, [[2.95, 2.7], [2.95, 2.85], [0, 2.86]], 6, brown); s.turn(x, z, [[2.4, 1.3], [1.45, 7.3]], 6, k => k % 2 ? cream : rgb('#e3d9c1')); s.turn(x, z, [[1.75, 7.3], [1.8, 7.5], [1.5, 8.3], [.75, 9.1], [0, 9.3]], seg(12), brown);
      for (let k = 0; k < 6; k++) { const t = k * TAU / 6, q = [x + Math.cos(t) * 2.85, z + Math.sin(t) * 2.85], w = [x + Math.cos(t + TAU / 6) * 2.85, z + Math.sin(t + TAU / 6) * 2.85]; s.limb([q[0], 2.85, q[1]], [q[0], 3.7, q[1]], .035, .035, 4, brown); s.limb([q[0], 3.68, q[1]], [w[0], 3.68, w[1]], .03, .03, 4, brown); }
      s.limb(P(1.2, 8.2, 0), P(2.25, 8.2, 0), .16, .16, 8, dark, true); for (let k = 0; k < 4; k++) { const t = k * TAU / 4 + .5, c0 = Math.cos(t), s0 = Math.sin(t), q = (d, e) => P(2.15, 8.2 + s0 * d + c0 * e, c0 * d - s0 * e); s.limb(q(0, 0), q(4.3, 0), .06, .04, 5, brown); const m = nrm(f, 1, 0); lat.face([q(.9, 0), q(4.25, 0), q(4.25, .95), q(.9, .95)], [m[0], 0, m[1]], [[0, 0], [5, 0], [5, 1], [0, 1]], rgb('#e9e1cf')); }
      const d = nrm(f, 1, 0), t = f(2.2, 0); s.bx(f, 1.6, 2.24, -.45, .45, 0, 2, brown); const h = []; for (let k = 0; k < 6; k++) h.push(x + Math.cos(k * TAU / 6) * 2.5, z + Math.sin(k * TAU / 6) * 2.5); poly(h);
    }
    // Kampung Eropa: enam muka rumah tinggi berujung runcing, warna-warni (foto malam 2023)
    ['#d9387c', '#e8b52c', '#d8486a', '#3f9a5c', '#3c62b8', '#c4302e'].forEach((k, i) => { const f = frame(256.5 + i * 4.3, -449.3 + i * .7, .16), c0 = rgb(k), P = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; }, H = 4.6, top = 10.6; for (const e of [-1, 1]) { const n = nrm(f, 0, e), a = f(-1.5 * -e, e * .35), b = f(1.5 * -e, e * .35); s.panel(e < 0 ? b : a, e < 0 ? a : b, .3, H, n, 'P_EROPA', c0); s.flat([P(-1.5, H, e * .35), P(1.5, H, e * .35), P(0, top, e * .35)], [n[0], 0, n[1]], c0); } for (const e of [-1, 1]) { const n = nrm(f, e, 0); s.flat([P(e * 1.5, 0, -.35), P(e * 1.5, 0, .35), P(e * 1.5, H, .35), P(e * 1.5, H, -.35)], [n[0], 0, n[1]], c0); s.flat([P(e * 1.55, H - .1, -.42), P(e * 1.55, H - .1, .42), P(0, top + .15, .42), P(0, top + .15, -.42)], [n[0] * .97, .24, n[1] * .97], W); } s.bx(f, -1.6, 1.6, -.4, .4, 0, .3, stone); poly(quad(f, -1.6, 1.6, -.4, .4)); });
    board(s, 11, frame(300.5, -441.8, Math.PI / 2 + .15), 5, 1);
    S.add(s, matte); S.add(g, gloss, false); S.add(c, cloth); S.add(lat, lattice); S.add(ink, huruf.m, false);
  }

  /* ===== Balai Kota: gedung, menara, halaman dan pagar ada di balaikota.js ===== */
  if (B.hall) buildBalaikota(map, { ...kit, walls, hipOn, matte, roofM }, B.hall.p);
  if (plan.barat) buildBarat(map, { ...kit, walls, hipOn, matte, roofM }, plan.barat);
  // dinding bergambar mengelilingi denah
  function walls(s, p, y0, y1, k, w, c) {
    const n = p.length / 2; let ar = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; ar += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = [p[i * 2], p[i * 2 + 1]], b = [p[j * 2], p[j * 2 + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .05) continue; const g = Math.sign(ar), m = [(b[1] - a[1]) / L * g, -(b[0] - a[0]) / L * g]; s.panel(g > 0 ? b : a, g > 0 ? a : b, y0, y1, m, k, c, Math.max(1, Math.round(L / w))); }
  }

  /* ===== pusat belanja; denah dari OSM, muka gedung mengikuti foto Street View Sep 2025; Timbul Jaya Plaza ada di sudirman.js ===== */
  const mall = (b, e, sign, tint, parts) => {
    const p = b.p, H = b.h, n = p.length / 2, S = sector(p.reduce((q, v, i) => i % 2 ? q : q + v, 0) / n, p.reduce((q, v, i) => i % 2 ? q + v : q, 0) / n, 65), s = new Shape(), g = new Shape();
    for (let y = 0; y < H - .1; y += 5.1) walls(s, p, y, Math.min(H, y + 5.1), 'P_MALL', 10, rgb(tint[0])); s.prism(p, H, H + .9, rgb(tint[1]), rgb('#8f8d88'));
    const A = [p[e * 2], p[e * 2 + 1]], D = [p[(e + 1) % n * 2], p[(e + 1) % n * 2 + 1]], L = Math.hypot(D[0] - A[0], D[1] - A[1]), a = Math.atan2(D[1] - A[1], D[0] - A[0]), mid = [p.reduce((q, v, i) => i % 2 ? q : q + v, 0) / n, p.reduce((q, v, i) => i % 2 ? q + v : q, 0) / n];
    const sg = (mid[0] - A[0]) * -Math.sin(a) + (mid[1] - A[1]) * Math.cos(a) > 0 ? -1 : 1, base = frame(A[0], A[1], a), f = (u, v) => base(u, v * sg), out = nrm(f, 0, 1);      // u sepanjang muka, v ke luar
    const face = (sh, u0, u1, v, y0, y1, k, c = WW, rep = 1) => { const q = [f(u0, v), f(u1, v)]; if (sg < 0) q.reverse(); sh.panel(...q, y0, y1, out, k, c, rep); };
    parts({ s, g, f, face, L, H, out }); S.add(s, matte); S.add(g, gloss); poly(p);
  };
  if (B.plaza) {
    const p = B.plaza.p, H = 17, n = p.length / 2, S = sector(305, -385, 70), s = new Shape(), g = new Shape(), ink = new GeoBuf(true), P = i => [p[i * 2], p[i * 2 + 1]], mid = [300, -385], pale = rgb('#e6e9ea'), orange = rgb('#e0602c');
    for (let y = 0; y < H - .1; y += 5.7) walls(s, p, y, Math.min(H, y + 5.7), 'P_MALL', 10, pale); s.prism(p, H, H + .8, rgb('#f4f4f2'), rgb('#8f8d88'));
    // muka jalan: dinding kaca hijau 3 tingkat dari sudut utara, pintu masuk berkanopi, lalu panel putih
    const F = facade(P(n - 1), P(0), mid), L = F.L, G = L * .54; F.face(g, 1, L - 1, .05, 0, 3.9, 'P_SHOP', WW, 9);
    for (let k = 0; k < 3; k++) F.face(g, 2, G, .3, 4.3 + k * 4.2, 8.5 + k * 4.2, 'P_GLASS', WW, 7); s.bx(F.f, 2, G + .3, 0, .28, 4.1, H + .3, rgb('#2c5a55')); s.bx(F.f, 0, L, 0, 1.6, 3.9, 4.2, W, true);
    s.bx(F.f, G - 13, G + 3, 0, 4.4, 3.9, 4.8, W, true); for (const y of [4.05, 4.4]) s.bx(F.f, G - 13.05, G + 3.05, 0, 4.45, y, y + .16, orange); for (const u of [G - 12.4, G - 5, G + 2.4]) { const q = F.f(u, 4); s.limb([q[0], 0, q[1]], [q[0], 3.9, q[1]], .2, .2, 8, W); circle(q[0], q[1], .24); }
    F.say(ink, 3, G - 7.5, 6.7, 1.5, 3.9); F.say(ink, 4, G - 6, 4.95, 1.7, 4.1);
    s.bx(F.f, G + .3, G + 14, 0, .9, 4.8, H + 1.6, rgb('#f2f2ef')); for (let u = G + 2.6; u < G + 14; u += 2.6) s.bx(F.f, u, u + .07, .9, .93, 5, H + 1.4, rgb('#b9bcbc')); s.bx(F.f, G + 14, G + 20, 0, 1.3, 4.8, H + 2.6, rgb('#2c7f66')); s.bx(F.f, G + 20.5, L - .5, 0, .5, 4.8, H + .8, rgb('#e9e9e6')); for (let u = G + 23; u < L - 1; u += 3.4) s.bx(F.f, u, u + .08, .5, .54, 5, H + .6, rgb('#aeb2b3'));
    s.bx(F.f, G - 3, G + 5, -9, -1, H, H + 4.2, W); 
    // jalur tanaman di depan toko
    for (const [a, b] of [[5, G - 14.5], [G + 5, L - 4]]) { s.bx(F.f, a, b, 2.1, 2.7, 0, .75, rgb('#cfcac0')); F.face(s, a, b, 2.72, .05, .95, 'P_HEDGE', WW, 8); s.bx(F.f, a, b, 2.1, 2.7, .75, .98, rgb('#4f7d36')); poly([...F.f(a, 2.05), ...F.f(b, 2.05), ...F.f(b, 2.75), ...F.f(a, 2.75)]); }
    // tabung kaca di sudut, kakinya bergambar bunga matahari
    const c = F.f(2.4, -1.4), T = facade(P(n - 2), P(n - 1), mid), M = T.L; s.turn(c[0], c[1], [[4.3, 0], [4.3, 3.3]], seg(24), WW, 'P_SUN', 6); s.turn(c[0], c[1], [[4.36, 3.3], [4.36, 4.4]], seg(24), dark); g.turn(c[0], c[1], [[4.3, 4.4], [4.3, 18.6]], seg(24), WW, 'P_GLASS', 4); for (let y = 6.4; y < 18; y += 2) s.turn(c[0], c[1], [[4.3, y], [4.36, y + .04], [4.3, y + .08]], seg(24), W); s.turn(c[0], c[1], [[4.3, 18.6], [4.6, 18.7], [4.6, 19.1], [0, 19.2]], seg(24), rgb('#d9dcdc')); circle(c[0], c[1], 4.4);
    { const l = Math.hypot(.72, -.7), o = [.72 / l, -.7 / l]; word(ink, 9, c[0] + o[0] * 4.72, 3.5, c[1] + o[1] * 4.72, o, .62); }
    // sisi utara: kaca di dekat sudut, sisanya panel kelabu; tulisan di atap
    for (let k = 0; k < 3; k++) T.face(g, M - 17, M - 1, .3, 4.3 + k * 4.2, 8.5 + k * 4.2, 'P_GLASS', WW, 3); s.bx(T.f, M - 17.2, M - 1, 0, .28, 4.1, H + .3, rgb('#2c5a55')); for (let u = 3; u < M - 18; u += 5) s.bx(T.f, u, u + .12, 0, .1, .5, H, rgb('#a9b4ba'));
    T.say(ink, 0, M - 17, H + 2.2, 3, -.6); s.bx(T.f, M - 29.4, M - 26, -.8, -.6, H + 1.7, H + 5.6, rgb('#f0d23c')); for (let u = M - 28; u < M - 5; u += 4) { const q = T.f(u, -.9), w = T.f(u, -2.4); s.limb([q[0], H, q[1]], [q[0], H + 5, q[1]], .06, .06, 4, iron); s.limb([w[0], H, w[1]], [q[0], H + 4, q[1]], .05, .05, 4, iron); } for (const y of [2, 5]) { const a = T.f(M - 28, -.85), b = T.f(M - 5, -.85); beam(s, a, b, H + y, H + y + .1, .04, iron); }
    S.add(s, matte); S.add(g, gloss); S.add(ink, huruf.m, false); poly(p);
  }
  if (B.lawu) {
    // massa gedung mundur 10 m dari trotoar; di depannya teras beratap baja hitam dan dinding tanaman
    const p = B.lawu.p, H = 18, M = [361, -231.7, 366.8, -283.5, 451.6, -258.6, 447, -220.35], mid = [405, -250], S = sector(402, -255, 62), s = new Shape(), g = new Shape(), c = new Shape(), ink = new GeoBuf(true), red = rgb('#cf2233'), blue = rgb('#2c62ae'), pt = (a, i) => [a[i * 2], a[i * 2 + 1]];
    for (let y = 0; y < H - .1; y += 6) walls(s, M, y, y + 6, 'P_MALL', 12, rgb('#fbfaf7')); s.prism(M, H, H + .7, W, rgb('#8f8d88'));
    const w = facade(pt(M, 1), pt(M, 0), mid), n = facade(pt(M, 2), pt(M, 1), mid);                   // muka barat (jalan) dan muka utara
    for (const [F, blk] of [[w, [w.L - 15, w.L - .4]], [n, [n.L - 15, n.L - .6]]]) { F.face(g, 1, F.L - 1, .06, 0, 4.4, 'P_SHOP', WW, 5); s.bx(F.f, F === w ? 0 : F.L - 24, F === w ? w.L - 16 : F.L, 0, .14, 9, 11.4, blue); F.face(g, F === w ? .5 : F.L - 23.5, F === w ? w.L - 16.5 : F.L - .5, .16, 9.2, 11.2, 'P_GLASS', rgb('#9fc0ff'), 5); }
    for (const [u, k] of [[5, 2.2], [15, -2], [23, 2.6], [31, 2.2]]) w.slash(s, u, u + k, .9, 11.4, H, .08, red); for (const [u, k, q] of [[8, 4, 1], [20, -3, 1], [27, 5, 1], [38, -4, 3.4], [50, 4, 1], [60, -4, 1.4], [70, 4, 1]]) n.slash(s, u, u + k, q, u > 60 ? 11.5 : 8, H, .08, red);
    w.say(ink, 1, 17, 11.7, 2.4, .3, 1); s.bx(w.f, w.L - 15, w.L - .6, 0, .3, 14.9, 17.3, red); w.face(g, w.L - 14.8, w.L - .8, .33, 15, 17.2, 'P_S8'); w.say(ink, 6, w.L - 7.8, 12.6, 1.7, .3); w.say(ink, 7, w.L - 7.8, 10.2, 2, .3); s.bx(w.f, w.L - 13, w.L - 2, 0, .1, 7.6, 9.6, red);
    s.bx(n.f, n.L - 16, n.L - 1.6, 0, .3, 14.9, 17.3, red); n.face(g, n.L - 15.8, n.L - 1.8, .33, 15, 17.2, 'P_S8');
    // atap teras
    const O = [pt(p, 0), pt(p, 1), pt(p, 2), [p[4] + (p[6] - p[4]) * .97, p[5] + (p[7] - p[5]) * .97]], I = [pt(M, 0), pt(M, 1), pt(M, 1), pt(M, 2)], blk = rgb('#2b2d31'), up = [0, 1, 0];
    for (let i = 0; i < 3; i++) { const a = O[i], b = O[i + 1], e = I[i + 1], q = I[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]); c.flat([[a[0], 5.7, a[1]], [b[0], 5.7, b[1]], [e[0], 8.4, e[1]], [q[0], 8.4, q[1]]], up, blk); beam(s, a, b, 5.45, 5.75, .1, dark); const m = Math.max(1, Math.round(L / 7)); for (let k = 0; k <= m; k++) { const x = a[0] + (b[0] - a[0]) * k / m, z = a[1] + (b[1] - a[1]) * k / m, X = q[0] + (e[0] - q[0]) * k / m, Z = q[1] + (e[1] - q[1]) * k / m; s.limb([x, 0, z], [x, 5.6, z], .11, .11, 6, dark); s.limb([x, 5.35, z], [X, 8.1, Z], .07, .07, 4, dark); s.limb([x, 3.6, z], [x + (X - x) * .3, 6.2, z + (Z - z) * .3], .05, .05, 4, dark); }
      // dinding tanaman mengelilingi teras
      const D = facade(a, b, mid); s.bx(D.f, 0, D.L, -.35, .12, 0, 2.1, rgb('#4a6b38')); D.face(s, 0, D.L, .14, .5, 2.1, 'P_HEDGE', WW, Math.max(1, Math.round(D.L / 3))); s.bx(D.f, 0, D.L, .12, .3, 0, .55, rgb('#8d8a82')); s.bx(D.f, 0, D.L, -.1, -.04, 2.7, 2.76, iron);
      if (i === 0) D.say(ink, 1, D.L - 11, 2.2, 1.5, .15, 1); if (i === 2) { D.say(ink, 1, 11, 2.2, 1.7, .15, 1); D.say(ink, 2, 11, .5, 1.5, .4); } }
    S.add(s, matte); S.add(g, gloss); S.add(c, cloth2); S.add(ink, huruf.m, false); poly(p);
  }
  // gedung Telkom: putih, muka berkisi merah, atap datar menjorok bergaris merah
  if (B.telkom) mall(B.telkom, 6, 7, ['#f6f4ef', '#c23a37'], ({ s, g, f, face, L, H }) => { { const q = B.telkom.p, cx = 378, cz = -173, o = []; for (let i = 0; i < q.length; i += 2) { const l = Math.hypot(q[i] - cx, q[i + 1] - cz); o.push(q[i] + (q[i] - cx) / l * 1.6, q[i + 1] + (q[i + 1] - cz) / l * 1.6); } s.prism(o, H + .85, H + 1.25, rgb('#f1efe8')); const u = []; for (let i = 0; i < o.length; i += 2) u.push([o[i], H + .85, o[i + 1]]); const t = THREE.ShapeUtils.triangulateShape(u.map(p => new THREE.Vector2(p[0], p[2])), []); for (const k of t) s.flat(k.map(i => u[i]), [0, -1, 0], rgb('#d9d5cb')); } face(s, 3, L - 3, .06, 3.9, H - .6, 'P_GRID', WW, 3); face(g, 1, L - 1, .05, 0, 3.4, 'P_SHOP', WW, 3); s.bx(f, .5, L - .5, 0, 1.4, 3.4, 3.7, rgb('#c23a37'), true); s.bx(f, L / 2 - 4.7, L / 2 + 4.7, 0, .3, H - 2.6, H - .9, W, true); face(g, L / 2 - 4.6, L / 2 + 4.6, .32, H - 2.5, H - 1, 'P_S7'); });
  if (B.timbul && sud) buildTimbul(B.timbul, kit, sud);

  /* ===== Gereja Santo Cornelius: denah OSM; menara dan atap mengikuti foto Street View Jun 2025 ===== */
  if (B.church) {
    const S = sector(350, -583, 32), s = new Shape(), rf = new GeoBuf(true), a = Math.atan2(-573.5 + 575.7, 362 - 325.9), f = frame(349, -583, a), cream = rgb('#f3ecdc'), slate = rgb('#8a4a34'), P = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; };
    walls(s, B.church.p, 0, 6, 'P_CWALL', 4.4, WW); s.prism(B.church.p, 5.98, 6, cream, rgb('#a59f92'));
    const gable = (u0, u1, v0, v1, y0, y1, along) => { const n = (x, y, z) => { const q = nrm(f, x, z); return [q[0], y, q[1]]; }, k = v => v / 1.2, um = (u0 + u1) / 2, vm = (v0 + v1) / 2, w = along ? (v1 - v0) / 2 : (u1 - u0) / 2, h = y1 - y0, sl = Math.hypot(w, h), c = h / sl, d = w / sl;
      if (along) { for (const [v, e] of [[v0, -1], [v1, 1]]) rf.face([P(u0, y0, v), P(u1, y0, v), P(u1, y1, vm), P(u0, y1, vm)], n(0, d, e * c), [[k(u0), 0], [k(u1), 0], [k(u1), k(sl)], [k(u0), k(sl)]], slate); for (const [u, e] of [[u0, -1], [u1, 1]]) s.flat([P(u - e * .4, y0, v0 + .5), P(u - e * .4, y0, v1 - .5), P(u - e * .4, y1 - .3, vm)], n(e, 0, 0), cream); }
      else { for (const [u, e] of [[u0, -1], [u1, 1]]) rf.face([P(u, y0, v0), P(u, y0, v1), P(um, y1, v1), P(um, y1, v0)], n(e * c, d, 0), [[k(v0), 0], [k(v1), 0], [k(v1), k(sl)], [k(v0), k(sl)]], slate); for (const [v, e] of [[v0, -1], [v1, 1]]) s.flat([P(u0 + .5, y0, v - e * .4), P(u1 - .5, y0, v - e * .4), P(um, y1 - .3, v - e * .4)], n(0, 0, e), cream); } };
    gable(-22, 14.5, -10, 10, 6, 12.5, true); gable(8, 15.5, -12.2, 14.4, 6, 10.6, false); gable(-22.4, -12.2, -14.5, 10.5, 6, 10.4, false);
    // menara di sisi jalan
    const tf = (u, v) => f(u + 18.6, v + 1.5), y1 = 19, w0 = 2.45, w1 = 2.05, white = rgb('#f1ead9'), top = tf(0, 0), wood = rgb('#5a3b28');
    for (const [a, b] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const n = nrm(tf, a, b), Q = (w, y, e) => { const t = tf(a * w - b * e, b * w + a * e); return [t[0], y, t[1]]; }, at = y => w0 + (w1 - w0) * y / y1, q = [Q(w0, 0, w0), Q(w0, 0, -w0), Q(w1, y1, -w1), Q(w1, y1, w1)]; s.flat(q, [n[0], .02, n[1]], white); const K = C.P_RING, u0 = K[0] / 1024, u1 = (K[0] + K[2]) / 1024, v0 = 1 - (K[1] + K[3]) / 1024, v1 = 1 - K[1] / 1024, d = .02; s.face([Q(at(6) + d, 6, 1.9), Q(at(6) + d, 6, -1.9), Q(at(18.4) + d, 18.4, -1.9), Q(at(18.4) + d, 18.4, 1.9)], [n[0], 0, n[1]], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], WW); }
    s.bx(tf, -3.1, 3.1, -3.1, 3.1, y1, y1 + .16, wood, true); hipOn(rf, tf, -3.35, 3.35, -3.35, 3.35, y1 + .14, y1 + 2, slate);
    { const n = nrm(f, 1, 0), k = nrm(f, 0, 1), X = k; s.limb([top[0], y1 + 1.8, top[1]], [top[0], y1 + 5, top[1]], .09, .09, 5, wood); s.limb([top[0] - X[0] * .9, y1 + 3.9, top[1] - X[1] * .9], [top[0] + X[0] * .9, y1 + 3.9, top[1] + X[1] * .9], .09, .09, 5, wood); }
    const n = nrm(f, 1, 0);
    s.panel(f(22.9, 1.2), f(22.9, -1.2), 0, 3.4, n, 'W', rgb('#5a3a24')); board(s, 13, frame(...f(25.4, -9), Math.PI + a), 4.4, .9, undefined, false); S.add(s, matte); S.add(rf, roofM); poly(B.church.p);
  }

  /* ===== papan nama gedung lain, videotron simpang utara, penanda 0 km ===== */
  {
    const S = sector(345, -330, 330), s = new Shape(), g = new Shape();
    const tag = (n, i, w, y) => { const b = named(map, n); if (!b || b.f == null) return; const p = b.p, m = p.length / 2, j = (b.f + 1) % m, A = [p[b.f * 2], p[b.f * 2 + 1]], D = [p[j * 2], p[j * 2 + 1]], L = Math.hypot(D[0] - A[0], D[1] - A[1]), out = [(D[1] - A[1]) / L, -(D[0] - A[0]) / L], t = Math.min(w, L * .8) / 2 / L, q = k => [A[0] + (D[0] - A[0]) * k + out[0] * .16, A[1] + (D[1] - A[1]) * k + out[1] * .16], h = t * 2 * L * .158; beam(s, q(.5 - t), q(.5 + t), y - .06, y + h + .06, .1, iron); const o = k => { const e = q(k); return [e[0] + out[0] * .12, e[1] + out[1] * .12]; }; g.panel(o(.5 + t), o(.5 - t), y, y + h, out, 'P_S' + i); };
    tag('Bank Mandiri', 6, 7, 2.4);
    const spot = (x, z, rad) => { for (let q = 0; q < 26; q += .6) for (let k = 0; k < 24; k++) { const X = x + Math.cos(k * TAU / 24) * q, Z = z + Math.sin(k * TAU / 24) * q; if (roadDist(X, Z) > rad + .35 && clear(X, Z, 3) && ![...have, ...extra].some(e => e.circle ? Math.hypot(e.circle[0] - X, e.circle[1] - Z) < rad + e.circle[2] + .3 : Math.abs(e.poly[0] - X) < 90 && (pointInPoly(X, Z, e.poly) || segD(X, Z, [...e.poly, e.poly[0], e.poly[1]]) < rad + .3)) && !map.buildings.some(b => Math.abs(b.p[0] - X) < 90 && (pointInPoly(X, Z, b.p) || segD(X, Z, [...b.p, b.p[0], b.p[1]]) < rad + .3)) && !map.trees.some(t => Math.hypot(t[0] - X, t[1] - Z) < rad + 1)) return [X, Z]; } return null; };
    const tv = spot(...AT.tv, .5); if (tv) { const [x, z] = tv, f = frame(x, z, Math.atan2(-560 - z, 380 - x) + Math.PI); s.limb([x, 0, z], [x, 6.2, z], .22, .2, 8, iron); s.bx(f, -.2, .2, -3.2, 3.2, 6, 9.8, dark, true); g.panel(f(-.22, -3.1), f(-.22, 3.1), 6.1, 9.7, nrm(f, -1, 0), 'P_LED'); g.panel(f(.22, 3.1), f(.22, -3.1), 6.1, 9.7, nrm(f, 1, 0), 'P_LED'); circle(x, z, .35); plan.tv = tv; map.trees = map.trees.filter(t => t[3] !== 2 || Math.hypot(t[0] - x, t[1] - z) > 26); }      // palem jangan menutupi layarnya
    plan.zero = AT.zero;
    S.add(s, matte); S.add(g, gloss, false);
  }

  /* ===== Tugu 0 km (Proliman), bentuknya di sudirman.js ===== */
  if (sud) buildTugu(AT.zero, kit, sud);

  /* ===== badan jalan: pulau tanaman, median bergentong, garis sepeda hijau ===== */
  {
    const pm = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .55, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), white = rgb('#f0f0ea'), green = rgb('#3fa67a'), Y = .056, up = [0, 1, 0], brick = rgb('#8f4630');
    const line = (b, f, a, d, w, c) => { const L = Math.hypot(d[0] - a[0], d[1] - a[1]), nx = -(d[1] - a[1]) / L * w, ny = (d[0] - a[0]) / L * w, P = (s0, d0) => { const q = f(s0, d0); return [q[0], Y, q[1]]; }; b.flat([P(a[0] - nx, a[1] - ny), P(d[0] - nx, d[1] - ny), P(d[0] + nx, d[1] + ny), P(a[0] + nx, a[1] + ny)], up, c); };
    for (const z0 of AT.pots) {
      const f = st(z0), o = f(0, 0), S = sector(o[0], o[1], 14), s = new Shape(), b = new Shape(), hex = [], in6 = []; for (let k = 0; k < 6; k++) { const a = k * TAU / 6, e = (u, v) => f(Math.cos(a) * u, Math.sin(a) * v); hex.push(...e(1.7, 1.25)); in6.push(...e(1.45, 1.02)); }
      s.prism(hex, 0, .75, brick); s.prism(in6, .75, .8, rgb('#5a4030')); const q = rng(Math.abs(z0)); for (let k = 0; k < 16; k++) { const p = f((q() - .5) * 2.2, (q() - .5) * 1.4); s.ball([p[0], .95 + q() * .25, p[1]], .3 + q() * .14, 6, 4, [rgb('#4f7d33'), rgb('#669a41'), rgb('#3f6b2b'), rgb('#e6dfe6')][k % 4]); }
      const v = (s0, d0) => f(s0, d0); s.bx(v, -.18, .18, -.62, .62, .9, 4.1, rgb('#eceae4'), true); for (const e of [-1, 1]) { const n = nrm(f, e, 0); s.panel(f(e * .2, e * .46), f(e * .2, -e * .46), 1.5, 3.8, n, 'W', rgb('#1c1e22')); }
      circle(o[0], o[1], 1.6); (map.islands ||= []).push({ x: o[0], z: o[1], r: 1.6 }); (map.noPass ||= []).push(o);
      // garis kejut putih meruncing di depan dan belakang pulau
      for (const e of [-1, 1]) { line(b, f, [e * 2.1, -1.5], [e * 8, 0], .07, white); line(b, f, [e * 2.1, 1.5], [e * 8, 0], .07, white); line(b, f, [e * 2.1, -1.5], [e * 2.1, 1.5], .07, white); for (const k of [3.2, 4.4, 5.6]) { const w = 1.5 * (8 - k) / 5.9; line(b, f, [e * (k - .9), 0], [e * k, w], .06, white); line(b, f, [e * (k - .9), 0], [e * k, -w], .06, white); } } S.add(s, matte); S.add(b, pm, false);
    }
    // median bergentong menjelang Tugu 0 km
    { const f = st(116), o = f(0, 0), S = sector(o[0], o[1], 16), s = new Shape(), b = new Shape(); s.bx(f, -8, 8, -.5, .5, 0, .2, rgb('#7a6a5c')); for (let k = 0; k < 16; k++) s.bx(f, -8 + k, -7 + k, -.53, .53, 0, .16, k % 2 ? rgb('#e0a81c') : dark); poly(quad(f, -8, 8, -.55, .55)); (map.noPass ||= []).push(f(-8, 0), o, f(8, 0));
      for (let k = 0; k < 5; k++) { const p = f(-6.6 + k * 3.2, 0); s.turn(p[0], p[1], [[.24, .2], [.3, .26], [.42, .7], [.36, 1.05], [.26, 1.2], [.36, 1.28], [0, 1.24]], seg(10), rgb('#6b3b27')); s.turn(p[0], p[1], [[.4, .62], [.44, .7], [.41, .8]], seg(10), gold); for (let i = 0; i < 6; i++) s.ball([p[0] + Math.cos(i * 1.2) * .22, 1.45 + (i % 3) * .22, p[1] + Math.sin(i * 1.2) * .22], .22, 5, 4, i % 2 ? rgb('#5f8c3a') : rgb('#8fae55')); if (k < 4) { const c = f(-5 + k * 3.2, 0); s.ball([c[0], .46, c[1]], .27, seg(9), 6, gold); } }
      const q = zebras.find(q => Math.hypot(q.x - o[0], q.z - o[1]) < 24 && Math.abs(q.uz) > .8); if (q) { const z1 = q.z - 1.4 - .8 - .6 - (q.table ? 1.3 : 0); const h = st(z1); const P = (u, d) => { const t = h(u, d); return [t[0], Y - .001, t[1]]; }; b.flat([P(-5.4, -HALF + .5), P(-.4, -HALF + .5), P(-.4, HALF - .5), P(-5.4, HALF - .5)], up, rgb('#a5463c')); } S.add(s, matte); S.add(b, pm, false); }
    // garis sepeda hijau di sisi timur, dengan kotak hijau berselang
    const { pts, N } = plan; for (let c0 = 0; c0 < pts.length - 1; c0 += 90) { const b = new Shape(), end = Math.min(pts.length - 1, c0 + 90), mid = pts[(c0 + end) >> 1]; for (let i = c0; i < end; i++) { const g = Math.sign(-N[i][0]) || 1, P = (k, d) => [pts[k][0] - N[k][0] * g * d, Y, pts[k][1] - N[k][1] * g * d], m = P(i, HALF); if (side(m[0], m[2]) < 1.2 || zebras.some(q => Math.hypot(q.x - m[0], q.z - m[2]) < 11)) continue; const D = HALF - 1.75; b.flat([P(i, D), P(i + 1, D), P(i + 1, D + .1), P(i, D + .1)], up, green); if (i % 32 === 6 || i % 32 === 7) b.flat([P(i, D + .1), P(i + 1, D + .1), P(i + 1, HALF - .5), P(i, HALF - .5)], up, green); } const S = sector(mid[0], mid[1], 100); S.add(b, pm, false); }
  }

  /* ===== gapura ujung utara dan patung pencak silat ===== */
  {
    const o = FG(0, 0), S = sector(o[0], o[1], 20), s = new Shape(), red = rgb('#b01f2b'), lime = rgb('#4fa52e'), bronze = rgb('#5a3a28'), wire = rgb('#6f757a');
    for (const e of [-1, 1]) {
      const f = (a, d) => FG(a, e * (HALF + d)), K = C.P_REDW, tex2 = (u, v) => [(K[0] + 2 + u * (K[2] - 4)) / 1024, 1 - (K[1] + K[3] - 2 - v * (K[3] - 4)) / 1024], P = (a, y, d) => { const p = f(a, d); return [p[0], y, p[1]]; };
      // tiang miring berpanel merah-putih
      const H = 8, hw = y => .82 - y * .03, mid = 1.2; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = nrm(f, a, b); for (let k = 0; k < 4; k++) { const y0 = k * 2, y1 = y0 + 2, Q = (y, t, x = 0) => a ? P(a * (hw(y) * .8 + x), y, mid + t * hw(y)) : P(t * hw(y) * .8, y, mid + b * (hw(y) + x)); s.face([Q(y0, -1), Q(y0, 1), Q(y1, 1), Q(y1, -1)], [n[0], .03, n[1]], [tex2(0, 0), tex2(1, 0), tex2(1, 1), tex2(0, 1)], WW); } }
      for (const a of [-1, 1]) for (const b of [-1, 1]) s.limb(P(a * hw(0) * .8, 0, mid + b * hw(0)), P(a * hw(H) * .8, H, mid + b * hw(H)), .07, .07, 4, red); s.bx(f, -.7, .7, mid - .8, mid + .8, H, H + .25, red, true);
      // sayap miring dengan lengkung hijau di atas trotoar
      const d0 = 1.95, d1 = 5.3, topY = d => 6 - (d - d0) * .82, c = 3.55, r0 = 1.15, open = d => Math.abs(d - c) >= r0 ? 0 : 1.7 + 1.1 * Math.sqrt(1 - ((d - c) / r0) ** 2), n = 16;
      for (const a of [-1, 1]) { const q = nrm(f, a, 0); for (let k = 0; k < n; k++) { const x0 = d0 + (d1 - d0) * k / n, x1 = d0 + (d1 - d0) * (k + 1) / n, m = (x0 + x1) / 2, inA = Math.abs(m - c) < r0; let y0 = inA ? open(x0) || 1.7 : 0, z0 = inA ? open(x1) || 1.7 : 0; while (y0 < topY(x0) - .02) { const y1 = Math.min(topY(x0), (Math.floor(y0 / 2 + .001) + 1) * 2), z1 = y1 === topY(x0) ? topY(x1) : y1 > topY(x1) ? topY(x1) : y1, u0 = (k % 8) / 8, vv = y => Math.min(1, Math.max(0, (y - Math.floor(y0 / 2 + .001) * 2) / 2)); s.face([P(a * .4, y0, x0), P(a * .4, z0, x1), P(a * .4, z1, x1), P(a * .4, y1, x0)], [q[0], 0, q[1]], [tex2(u0, vv(y0)), tex2(u0 + .125, vv(z0)), tex2(u0 + .125, vv(z1)), tex2(u0, vv(y1))], WW); y0 = y1; z0 = z1; } } }
      { const q = nrm(f, 0, 1), t = [q[0] * .6, .8, q[1] * .6]; s.flat([P(-.42, topY(d0), d0), P(.42, topY(d0), d0), P(.42, topY(d1), d1), P(-.42, topY(d1), d1)], t, red); s.flat([P(-.42, 0, d1), P(.42, 0, d1), P(.42, topY(d1), d1), P(-.42, topY(d1), d1)], [q[0], 0, q[1]], red); let a = null; for (let k = 0; k <= 12; k++) { const x = c - r0 + 2 * r0 * k / 12, y = Math.max(1.7, open(x)); if (a) { for (const w of [-.42, .42]) s.limb(P(w, a[1], a[0]), P(w, y, x), .09, .09, 5, lime); s.flat([P(-.42, a[1], a[0]), P(.42, a[1], a[0]), P(.42, y, x), P(-.42, y, x)], [0, -1, 0], lime); } a = [x, y]; } for (const x of [c - r0, c + r0]) { s.bx(f, -.45, .45, x - .07, x + .07, 0, 1.7, lime); } }
      poly(quad(f, -.7, .7, mid - .85, c - r0)); poly(quad(f, -.45, .45, c + r0, d1));
      for (const a of [-1, 1]) { const q = nrm(f, a, 0), A = f(a * .44, 2.05), D = f(a * .44, 4.05), fl = (A[0] * -q[1] + A[1] * q[0]) > (D[0] * -q[1] + D[1] * q[0]); s.panel(fl ? A : D, fl ? D : A, 3.25, 3.57, q, 'P_S9'); }
      // mahkota kawat
      const p0 = f(0, mid), prof = [[.2, H + .2], [.3, H + 1.2], [.75, H + 2.1], [1.55, H + 2.7]]; for (let k = 0; k < (lite ? 12 : 20); k++) { const a = k * TAU / (lite ? 12 : 20), c = Math.cos(a), q = Math.sin(a); for (let i = 0; i < 3; i++) s.limb([p0[0] + c * prof[i][0], prof[i][1], p0[1] + q * prof[i][0]], [p0[0] + c * prof[i + 1][0], prof[i + 1][1], p0[1] + q * prof[i + 1][0]], .025, .025, 3, wire); } for (const [w, y] of [[.32, 1.25], [.78, 2.13], [1.18, 2.43], [1.55, 2.7]]) s.turn(p0[0], p0[1], [[w - .03, H + y - .03], [w + .03, H + y], [w - .03, H + y + .03]], seg(16), wire);
      // patung pesilat perunggu di alas segi delapan, dikelilingi patok hitam-putih
      const h = f(-2.7, 1.3), k0 = nrm(FG, -1, 0), ang = Math.atan2(k0[1], k0[0]), b0 = frame(h[0], h[1], ang), B0 = (u, y, v) => { const p = b0(u, v * e); return [p[0], y, p[1]]; }; s.turn(h[0], h[1], [[.78, 0], [.72, .1], [.66, .95], [.74, 1], [.7, 1.12], [0, 1.14]], 8, k => k % 2 ? rgb('#2a2526') : rgb('#3a3130'));
      s.limb(B0(0, 1.14, 0), B0(.05, 1.6, 0), .09, .1, 6, bronze); s.limb(B0(.05, 1.6, 0), B0(0, 2.05, .04), .11, .14, 6, bronze); s.limb(B0(0, 2.05, .1), B0(.45, 2.2, .3), .14, .1, 6, bronze, true); s.limb(B0(.45, 2.2, .3), B0(.6, 1.75, .35), .1, .07, 6, bronze, true); s.limb(B0(0, 2, 0), B0(-.05, 2.62, 0), .2, .23, 8, bronze, true); s.limb(B0(0, 2.58, .22), B0(.42, 2.55, .42), .09, .07, 6, bronze, true); s.limb(B0(.42, 2.55, .42), B0(.75, 2.72, .3), .07, .05, 6, bronze, true); s.limb(B0(0, 2.58, -.22), B0(.35, 2.35, -.4), .09, .07, 6, bronze, true); s.limb(B0(.35, 2.35, -.4), B0(.6, 2.6, -.25), .07, .05, 6, bronze, true); s.ball(B0(0, 2.98, 0), .16, 8, 6, bronze, null, 1.15); circle(h[0], h[1], .8);
      for (let k = 0; k < 5; k++) { const a = ang + (k - 2) * .55, x = h[0] + Math.cos(a) * 1.35, z = h[1] + Math.sin(a) * 1.35; if (roadDist(x, z) < .25) continue; for (let i = 0; i < 5; i++) s.turn(x, z, [[.055, i * .19], [.055, i * .19 + .19]], 6, i % 2 ? W : dark); circle(x, z, .07); }
    }
    S.add(s, matte);
  }

  /* ===== jembatan penyeberangan bervideotron, kios, menara telekomunikasi, tulisan I ♥ MADIUN, kotak telepon merah ===== */
  {
    // FOTO: gawang kuning tua dari dua tiang kotak; lantai jembatan berpagar hitam menggantung di bawahnya, videotron berbingkai emas di tengah atas
    const o = FJ(0, 0), S = sector(o[0], o[1], 34), s = new Shape(), g = new Shape(), ink = new GeoBuf(true), ol = rgb('#b98a2c'), olD = rgb('#8c6720'), T0 = 5.5, T1 = 8.6, blk = rgb('#1f2124'), green = rgb('#17382f'), P = (a, y, d) => { const p = FJ(a, d); return [p[0], y, p[1]]; };
    s.bx(FJ, -.55, .55, -8.05, 8.05, T1, T1 + 1.35, ol, true); s.bx(FJ, -1, 1, -8.6, 8.6, T0, T0 + .16, blk, true); for (const a of [-1, 1]) { s.bx(FJ, a * 1 - .08, a * 1 + .08, -8.6, 8.6, T0 - .22, T0 + .24, ol, true); for (const y of [.72, 1.22]) s.bx(FJ, a - .025, a + .025, -8.6, 8.6, T0 + y, T0 + y + .05, blk, true); const m = lite ? 32 : 58; for (let k = 0; k <= m; k++) s.limb(P(a, T0 + .2, -8.6 + k * 17.2 / m), P(a, T0 + 1.24, -8.6 + k * 17.2 / m), .013, .013, 3, blk); }
    for (let k = 0; k < 12; k++) for (const a of [-.45, .45]) s.limb(P(a, k % 2 ? T1 : T1 - .55, -7.2 + k * 1.2), P(a, k % 2 ? T1 - .55 : T1, -6 + k * 1.2), .035, .035, 4, blk); for (const a of [-.45, .45]) s.limb(P(a, T1 - .55, -7.2), P(a, T1 - .55, 7.2), .04, .04, 4, blk);
    for (const e of [-1, 1]) {
      const D = (a, b) => [e * a, e * b].sort((x, y) => x - y); s.bx(FJ, -.55, .55, ...D(7.25, 8.05), 0, T1, ol); s.bx(FJ, -.75, .75, ...D(7.1, 8.2), 0, .25, olD); poly(quad(FJ, -.7, .7, ...D(7.15, 8.15))); for (const a of [-.5, .5]) s.limb(P(a, T0 - 1.5, e * 7.3), P(a, T0 - .1, e * 5.6), .08, .08, 4, ol);
      // papan bunga hijau tua membulat di sisi luar
      const c = e * 9.35, w = .95, y1 = 6.9, arc = [[-w, .4], [w, .4]]; for (let k = 0; k <= 8; k++) { const t = k / 8 * Math.PI; arc.push([Math.cos(t) * w, y1 + Math.sin(t) * w]); } for (const a of [-1.24, -1.12]) s.flat(arc.map(([d, y]) => P(a, y, c + d)), nrm(FJ, a < -1.2 ? -1 : 1, 0).flatMap((v, i) => i ? [0, v] : [v]), green);
      for (let k = 0; k < 7; k++) { const d = (k % 2 ? .45 : -.4) + (k % 3) * .08, y = 1 + k * .93; s.limb(P(-1.27, y - .5, c + d * .3), P(-1.27, y, c + d), .035, .025, 4, rgb('#4f8f4a')); for (let i = 0; i < 5; i++) { const t = i * TAU / 5; s.ball(P(-1.29, y + Math.sin(t) * .15, c + d + Math.cos(t) * .15), .1, 6, 4, rgb(['#d8455a', '#e98aa0', '#cf2f3c'][k % 3])); } s.ball(P(-1.33, y, c + d), .07, 5, 4, gold); }
      // tangga turun ke selatan di sisi luar trotoar
      const V = D(8.7, 10.1), n = 15; for (let k = 0; k < n; k++) { const u = 1 + k * .66, y = T0 + .16 - (k + 1) * (T0 + .16) / (n + 1); s.bx(FJ, u, u + .7, ...V, y - .1, y, rgb('#8f8d88'), true); if (k % 5 === 3) for (const v of V) s.limb(P(u, 0, v), P(u, y, v), .06, .06, 4, blk); }
      s.bx(FJ, -1, 1.05, ...D(8.6, 10.1), T0, T0 + .16, blk, true); for (const v of V) { for (const h of [0, .95]) s.limb(P(1, T0 + .16 + h, v), P(1 + n * .66, .2 + h, v), .045, .045, 4, h ? blk : ol); for (let k = 0; k <= n; k++) { const t = k / n, y = (T0 + .16) * (1 - t) + .2 * t; s.limb(P(1 + n * .66 * t, y, v), P(1 + n * .66 * t, y + .95, v), .014, .014, 3, blk); } }
      s.limb(P(-.8, 0, e * 10), P(-.8, T0, e * 10), .1, .1, 5, olD); poly(quad(FJ, 1, 1 + n * .66 + .3, ...V)); poly(quad(FJ, -1.3, -.65, ...D(8.4, 10.3)));
    }
    // videotron: bingkai emas berlubang-lubang
    s.bx(FJ, -.75, .75, -4.1, 4.1, T1 - .35, T1 + 4.5, rgb('#c08a38'), true); for (const a of [-1, 1]) { g.panel(FJ(a * .78, a * 3.55), FJ(a * .78, -a * 3.55), T1 + .2, T1 + 3.95, nrm(FJ, a, 0), 'P_LED'); if (!lite) for (let k = 0; k < 34; k++) for (const [d, y] of [[-3.9 + k * .236, T1 + 4.22], [-3.9 + k * .236, T1 - .08], ...(k < 17 ? [[-3.82, T1 + .15 + k * .236], [3.82, T1 + .15 + k * .236]] : [])]) s.bx((u, v) => FJ(a * .76 + u, d + v), -.012, .012, -.05, .05, y - .05, y + .05, rgb('#6b4715')); }
    for (let k = 0; k < 9; k++) { const p = P(-.8, T1 - .72, -4 + k); s.limb([p[0], T1 - .35, p[2]], [p[0], T1 - .5, p[2]], .015, .015, 3, blk); s.ball(p, .24, 8, 6, k % 2 ? W : rgb('#d0282f'), null, 1.1); }
    // dua kios biru di belakang trotoar timur
    for (const z of [-216, -209.5]) { const f = st(z), q = (a, d) => f(a, -d); s.bx(q, -2.4, 2.4, 12.4, 15, 0, 2.7, rgb('#2f86c9')); s.bx(q, -2.6, 2.6, 11.6, 15.2, 2.7, 2.85, rgb('#dfe6ea'), true); const n = nrm(q, 0, -1), A = q(-2.4, 12.38), D = q(2.4, 12.38); s.panel(D, A, 0, 2.7, n, 'P_KIOS'); poly(quad(q, -2.4, 2.4, 12.3, 15)); }
    // I ♥ MADIUN
    { const f = st(-190), q = (a, d) => f(a, -d), n = nrm(q, 0, -1), p = q(0, 11.6); s.bx(q, -4.6, 4.6, 11.4, 11.9, 0, .35, rgb('#55585c')); word(ink, 5, p[0], .35, p[1], n, 1.55); const b = q(0, 11.8); word(ink, 5, b[0], .35, b[1], n, 1.55, rgb('#8d8d8d')); poly(quad(q, -4.6, 4.6, 11.4, 11.9)); }
    // kotak telepon merah: sudut Plaza Lawu dan sudut timur laut Jl. Perintis Kemerdekaan
    const red = rgb('#c01c22'); for (const [x, z] of [st(-289)(0, -9.6), st(-484)(0, -9.7)]) { if (roadDist(x, z) < .8) continue; const f = frame(x, z, .13); s.bx(f, -.45, .45, -.45, .45, 0, 2.35, red); s.bx(f, -.5, .5, -.5, .5, 2.35, 2.5, red, true); s.turn(x, z, [[.6, 2.5], [.3, 2.68], [0, 2.72]], 4, red, null, 1, 0, .13 + Math.PI / 4); for (const [a, b] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const n = nrm(f, a, b); for (let i = 0; i < 4; i++) for (const k of [-.24, 0, .24]) { const P = (h, e) => f(a * h - b * e, b * h + a * e); g.panel(P(.46, k + .1), P(.46, k - .1), .5 + i * .42, .86 + i * .42, n, 'W', rgb('#b9c7cc')); } } poly(quad(f, -.48, .48, -.48, .48)); }
    S.add(s, matte); S.add(g, gloss, false); S.add(ink, huruf.m, false);
    // menara rangka baja merah-putih, 35 m (tinggi ditaksir dari foto)
    const [x, z] = AT.tower, R = sector(x, z, 60), lat = new GeoBuf(true), m = new Shape(), hw = y => y > 26 ? .8 : 2.6 - y * .069, cR = rgb('#c2352f'), ys = [0, 4.5, 9, 13, 17, 20.5, 23.5, 26, 29, 32];
    for (let i = 0; i < ys.length - 1; i++) { const a = hw(ys[i]), b = hw(ys[i + 1]), c = i % 2 ? W : cR, B2 = [[-1, -1], [1, -1], [1, 1], [-1, 1]]; for (let k = 0; k < 4; k++) { const p = B2[k], q = B2[(k + 1) % 4], n = [(p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2]; lat.face([[x + p[0] * a, ys[i], z + p[1] * a], [x + q[0] * a, ys[i], z + q[1] * a], [x + q[0] * b, ys[i + 1], z + q[1] * b], [x + p[0] * b, ys[i + 1], z + p[1] * b]], n, [[0, 0], [1, 0], [1, 1], [0, 1]], c); m.limb([x + p[0] * a, ys[i], z + p[1] * a], [x + p[0] * b, ys[i + 1], z + p[1] * b], .1, .09, 4, c); } }
    for (const [y, w] of [[25.8, 2.3], [31.6, 1.7]]) { m.turn(x, z, [[.4, y], [w, y], [w, y + .15], [.4, y + .15]], 10, cR); for (const h of [.6, 1.1]) m.turn(x, z, [[w - .03, y + h], [w + .03, y + h + .03], [w - .03, y + h + .06]], 10, cR); for (let k = 0; k < 10; k++) { const a = k * TAU / 10; m.limb([x + Math.cos(a) * w, y, z + Math.sin(a) * w], [x + Math.cos(a) * w, y + 1.1, z + Math.sin(a) * w], .04, .04, 3, cR); } } for (const a of [.4, 2.2, 4.4]) m.limb([x + Math.cos(a) * 1.7, 32.8, z + Math.sin(a) * 1.7], [x + Math.cos(a) * 2, 32.8, z + Math.sin(a) * 2], .55, .6, 10, W, false); m.limb([x, 32, z], [x, 36, z], .05, .03, 4, W);
    R.add(lat, lattice); R.add(m, matte); poly([x - 2.7, z - 2.7, x + 2.7, z - 2.7, x + 2.7, z + 2.7, x - 2.7, z + 2.7]);
  }

  const far = lite ? FAR.lo : FAR.hi;
  // yang jauh dari pemain dimatikan, jadi suasana alun-alun tidak bertambah berat
  extra.plan = plan;
  extra.update = (x, z) => { for (const q of sectors) { const on = Math.hypot(x - q.x, z - q.z) < q.rad + (q.near || far); if (q.g.visible !== on) q.g.visible = on; } };
  return extra;
}
// jarak ke tepi jalan lain yang memotong trotoar (jalan setapak dan pintu masuk tidak dihitung)
function buildRoadSides(map, axis) {
  const list = map.roads.filter(r => r.w >= 5 && !(r.n === 'Jalan Pahlawan' && r.t === 'primary') && r.p.some((_, i) => i % 2 === 0 && segD(r.p[i], r.p[i + 1], axis) < 60));
  return (x, z) => { let d = 99; for (const r of list) d = Math.min(d, segD(x, z, r.p) - r.w / 2); return d; };
}
