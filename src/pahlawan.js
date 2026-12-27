import * as THREE from 'three';
import { TAU, canvasTex, rng, noise, GeoBuf, polyFill, pointInPoly } from './geo.js';
import { wetRoad, weather } from './surface.js';
import { C, Shape, rgb } from './landmarks.js';

/* Jalan Pahlawan, Madiun: trotoar lebar, perabot jalan, Pahlawan Street Center, Pahlawan Religi Center, Taman Sumber Umis,
   Balai Kota, dan pusat belanja di sepanjang jalan. Menumpang di peta alun-alun: titik nol, skala, dan arah sama.

   Asal letak tiap tempat (x = timur, z = selatan, meter dari titik nol peta):
     OSM   = titik atau denah di OpenStreetMap
     KIRA  = letak perkiraan dari berita/foto; tidak ada di OSM
   Rinciannya, termasuk rujukan bentuk, ada di docs/jalan-pahlawan.md. */
const AT = {
  merlion: [428, -443],       // OSM  -7.625140, 111.520713
  eiffel: [245, -479.2],      // OSM  -7.624812, 111.519046; digeser 0,8 m supaya tepat di atas kali
  kabah: [308.7, -463.2],     // OSM  denah way 1038191863
  liberty: [398, -451.6],     // KIRA sisi selatan Balai Kota (DPUPR Kota Madiun)
  bigben: [205.5, -480.6],    // KIRA sebelah barat Eiffel
  windmill: [237, -466.5],    // KIRA sebelah barat Eiffel
  train: [449, -433.6],       // KIRA dekat Merlion (foto)
  tv: [387, -611],            // OSM  videotron; tiangnya digeser ke tepi jalan
  zero: [287, 146],           // OSM  Tugu 0 km; penandanya digeser ke trotoar
};
const HALF = 6, WALK = 4.5;   // setengah badan jalan (4 lajur @3 m) dan lebar trotoar (berita: 4,5-5 m)
const FAR = { hi: 420, lo: 300 };          // jarak (m) mulai digambar

/* ---------- peta ---------- */
// gabungkan peta tambahan (ujung utara jalan) ke peta alun-alun; urutan yang lama tidak berubah
export function joinMap(map, add) {
  if (!add) return map;
  const axis = map.roads.find(r => r.n === 'Jalan Pahlawan' && r.t === 'trunk');
  if (axis) map.area.ext = { p: axis.p, w: 42 };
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
  for (const r of main) { r.w = HALF * 2; r.lanes = 4; }                // OSM: 4 lajur searah
  // satu garis as jalan dari utara ke selatan
  main.sort((a, b) => a.p[1] - b.p[1]);
  const axis = []; for (const r of main) for (let i = 0; i < r.p.length; i += 2) if (axis.length < 2 || Math.hypot(r.p[i] - axis.at(-2), r.p[i + 1] - axis.at(-1)) > .5) axis.push(r.p[i], r.p[i + 1]);
  const B = { plaza: named(map, 'Plaza Madiun'), lawu: named(map, 'Lawu Plaza'), timbul: named(map, 'Timbul Jaya'), hall: named(map, 'Balai Kota Madiun'), church: named(map, 'Gereja Katolik Santo Cornelius'), kabah: named(map, "Ka'bah") };
  // denah Lawu Plaza di OSM menjorok ke badan jalan: sisi baratnya dipotong sampai batas trotoar
  if (B.lawu) { const p = B.lawu.p; p[0] = 348.6; p[1] = -237.1; p[2] = 355.8; p[3] = -291.9; B.lawu.h = 15.2; }
  for (const b of Object.values(B)) if (b) { b.skip = 1; b.k = 'custom'; }     // digambar di sini; urutan bangunan tetap
  // halaman dan pagar rumah di tepi jalan mundur sampai batas trotoar
  for (const b of map.buildings) {
    if (b.f == null || b.fd == null || b.skip) continue; const p = b.p, j = (b.f + 1) % (p.length / 2), d = segD((p[b.f * 2] + p[j * 2]) / 2, (p[b.f * 2 + 1] + p[j * 2 + 1]) / 2, axis);
    if (Math.abs(d - 7.1 - b.fd) < 1.5) b.fd = Math.max(0, d - HALF - WALK - .1);
  }
  // pelataran
  for (const a of map.areas) if (a.n === 'Pahlawan Street Center') a.t = 'paved';
  map.areas.push({ t: 'paved', p: PLAZA });
  // rumput tidak tumbuh di kali
  const canal = canalOf(map); if (canal) for (let i = 0; i < canal.length - 2; i += 2) { const L = Math.hypot(canal[i + 2] - canal[i], canal[i + 3] - canal[i + 1]) || 1, x = (canal[i + 3] - canal[i + 1]) / L * 1.9, z = -(canal[i + 2] - canal[i]) / L * 1.9; map.areas.push({ t: 'paved', p: [canal[i] + x, canal[i + 1] + z, canal[i + 2] + x, canal[i + 3] + z, canal[i + 2] - x, canal[i + 3] - z, canal[i] - x, canal[i + 1] - z] }); }
  const psc = map.areas.find(a => a.n === 'Pahlawan Street Center')?.p;
  const spots = [[...AT.merlion, 9], [...AT.eiffel, 8], [...AT.liberty, 7], [...AT.bigben, 5], [...AT.windmill, 7], [...AT.train, 10], [...AT.kabah, 26], [413, -481, 8]];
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
    const i = best[1], dx = axis[i + 2] - axis[i], dz = axis[i + 3] - axis[i + 1], L = Math.hypot(dx, dz); return { x, z, ux: dx / L, uz: dz / L, w: HALF * 2 };
  });
  return { axis, B, psc };
}

/* ---------- gambar bersama ---------- */
Object.assign(C, {
  P_BAND: [48, 0, 256, 40], P_BRICK: [312, 0, 256, 40], P_RAIL: [576, 0, 256, 40], P_FRZ: [840, 0, 176, 40],
  P_KDOOR: [0, 48, 96, 160], P_CLOCK: [104, 48, 128, 128], P_BBEN: [240, 48, 96, 256], P_TUD0: [344, 48, 200, 160], P_TUD1: [552, 48, 200, 160], P_TUD2: [760, 48, 200, 160],
  P_SCALE: [0, 216, 112, 112], P_RAIN: [120, 216, 48, 96], P_PED: [344, 216, 160, 128], P_GLASS: [512, 216, 200, 128], P_SHOP: [720, 216, 256, 96],
  P_MALL: [0, 352, 256, 128], P_ROSE: [264, 352, 96, 160], P_CWALL: [368, 352, 128, 160], P_OFFW: [504, 352, 256, 128], P_LED: [768, 352, 248, 140],
});
const SIGNS = [
  ['PLAZA MADIUN', '#ffffff', '#b3202a'], ['LAWU PLAZA', '#ffffff', '#1b3f8f'], ['TIMBUL JAYA PLAZA', '#fff3c4', '#9a1f1f'],
  ['MATAHARI', '#ffffff', '#c4242c'], ['HYPERMART', '#ffffff', '#c8102e'], ['BALAI KOTA MADIUN', '#2a2420', '#efe6d2'],
  ['BANK MANDIRI', '#ffcf3a', '#143a78'], ['TELKOM', '#c4242c', '#f4f4f2'], ['HOTEL MERDEKA', '#f6e3b0', '#5a1d1d'],
  ['PAHLAWAN STREET CENTER', '#ffe08a', '#1d2a3a'], ['PAHLAWAN RELIGI CENTER', '#ffe08a', '#17171a'], ['TAMAN SUMBER UMIS', '#ffffff', '#1f6a3f'],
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
    const tudor = (wall, wood, roof) => (w, h) => {
      fill(wall, w, h); g.fillStyle = roof; g.fillRect(-4, -4, w + 8, 26); for (let x = 0; x < w; x += 10) { g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x, 0, 1.6, 22); }
      for (const y of [24, 84, 90]) line(wood, 6, [0, y], [w, y]); for (let x = 3; x <= w; x += 39) line(wood, 6, [x, 22], [x, 88]);
      line(wood, 4, [6, 86], [40, 26]); line(wood, 4, [w - 6, 86], [w - 40, 26]);
      const win = (x, y, a, b) => { g.fillStyle = wood; g.fillRect(x - 3, y - 3, a + 6, b + 6); g.fillStyle = '#4f6470'; g.fillRect(x, y, a, b); line('#f2ead8', 2, [x + a / 2, y], [x + a / 2, y + b]); line('#f2ead8', 2, [x, y + b / 2], [x + a, y + b / 2]); };
      win(50, 38, 24, 34); win(88, 38, 24, 34); win(127, 38, 24, 34); win(12, 104, 44, 34); win(w - 56, 104, 44, 34);
      g.fillStyle = wood; g.fillRect(82, 98, 36, 66); g.fillStyle = '#7d3b22'; g.fillRect(86, 102, 28, 60); g.fillStyle = '#5b8a3a'; for (let i = 0; i < 40; i++) { g.beginPath(); g.arc(12 + r() * 44 + (i % 2) * (w - 68), 140 + r() * 6, 3, 0, TAU); g.fill(); }
    };
    cell('P_TUD0', tudor('#f0e6cf', '#4a2f1d', '#8a3b26')); cell('P_TUD1', tudor('#e7c98f', '#3b2a20', '#54585e')); cell('P_TUD2', tudor('#c9dbe0', '#523322', '#8a4a2c'));
    cell('P_SCALE', (w, h) => { fill('#e6e8e7', w, h); for (let y = 8; y >= 0; y--) for (let x = -1; x < 9; x++) { g.beginPath(); g.arc(x * 14 + (y % 2) * 7 + 7, y * 14, 8.4, 0, Math.PI); g.fillStyle = '#f7f8f6'; g.fill(); g.strokeStyle = '#a9b0b1'; g.lineWidth = 1.6; g.stroke(); } });
    cell('P_RAIN', (w, h) => { const q = g.createLinearGradient(0, 0, 0, h); ['#d13fd0', '#ff3b3b', '#ffb52e', '#4fdc4a', '#3bb6ff', '#5a55ff'].forEach((c, i, a) => q.addColorStop(i / (a.length - 1), c)); g.fillStyle = q; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = 'rgba(0,0,0,.35)'; for (let x = 0; x < w; x += 8) g.fillRect(x + 5, -4, 3, h + 8); });
    cell('P_PED', (w, h) => { fill('#b08a5c', w, h); for (let y = 0; y < 8; y++) for (let x = -1; x < 6; x++) { const v = r() * 24 - 12; g.fillStyle = `rgb(${172 + v},${133 + v},${88 + v})`; g.fillRect(x * 32 + (y % 2) * 16 + 1, y * 16 + 1, 30, 14); } for (const x of [22, 62, 102]) { g.fillStyle = '#e0c698'; g.fillRect(x - 5, 24, 46, 92); g.fillStyle = '#5b4229'; g.fillRect(x + 3, 34, 30, 82); g.beginPath(); g.arc(x + 18, 36, 15, Math.PI, 0); g.fill(); } g.fillStyle = '#e0c698'; g.fillRect(-4, 0, w + 8, 12); g.fillRect(-4, h - 8, w + 8, 12); });
    cell('P_GLASS', (w, h) => { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, '#9fc2d2'); q.addColorStop(.5, '#4f7486'); q.addColorStop(1, '#8fb3c2'); g.fillStyle = q; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = '#e4e8ea'; for (let x = 0; x <= w; x += 25) g.fillRect(x - 1.2, -4, 2.4, h + 8); for (let y = 0; y <= h; y += 32) g.fillRect(-4, y - 1.2, w + 8, 2.4); });
    cell('P_SHOP', (w, h) => { fill('#d9dadb', w, h); for (let i = 0; i < 4; i++) { const x = i * 64; g.fillStyle = ['#1d5fa8', '#c23a2a', '#2f8a52', '#d08a1e'][i]; g.fillRect(x + 3, 5, 58, 18); g.fillStyle = '#26343c'; g.fillRect(x + 4, 28, 56, 70); const q = g.createLinearGradient(x, 28, x + 60, 96); q.addColorStop(0, 'rgba(255,236,190,.55)'); q.addColorStop(1, 'rgba(140,180,200,.15)'); g.fillStyle = q; g.fillRect(x + 6, 30, 52, 66); line('#c9ced2', 2, [x + 32, 28], [x + 32, 98]); } });
    cell('P_MALL', (w, h) => { fill('#e2e2de', w, h); for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { const v = 214 + r() * 18; g.fillStyle = `rgb(${v},${v},${v - 3})`; g.fillRect(x * 32 + 1, y * 32 + 1, 30, 30); } });
    cell('P_ROSE', (w, h) => { fill('#efe8d8', w, h); g.fillStyle = '#6a5a44'; g.beginPath(); g.moveTo(14, h + 4); g.lineTo(14, 74); g.quadraticCurveTo(16, 24, 48, 8); g.quadraticCurveTo(80, 24, 82, 74); g.lineTo(82, h + 4); g.fill(); const cs = ['#a5342e', '#2f5fa8', '#d9a52e', '#3a8a55']; for (let y = 0; y < 8; y++) for (let x = 0; x < 3; x++) { g.fillStyle = cs[(x + y * 2) % 4]; g.fillRect(23 + x * 17, 34 + y * 16, 14, 13); } });
    cell('P_CWALL', (w, h) => { fill('#efe8d8', w, h); g.fillStyle = 'rgba(120,100,70,.28)'; g.fillRect(-4, h - 14, w + 8, 18); g.fillStyle = '#d6ccb4'; g.fillRect(0, 0, 10, h); g.fillStyle = '#7d6b52'; g.beginPath(); g.moveTo(44, 124); g.lineTo(44, 58); g.quadraticCurveTo(48, 30, 68, 20); g.quadraticCurveTo(88, 30, 92, 58); g.lineTo(92, 124); g.fill(); g.fillStyle = '#4b6f86'; g.fillRect(50, 58, 16, 62); g.fillRect(70, 58, 16, 62); });
    cell('P_OFFW', (w, h) => { fill('#f5f3ec', w, h); g.fillStyle = '#8f8b82'; g.fillRect(-4, h - 14, w + 8, 18); for (let i = 0; i < 4; i++) { const x = i * 64 + 12; g.fillStyle = '#6d4a2c'; g.fillRect(x, 32, 40, 62); g.fillStyle = '#364750'; g.fillRect(x + 4, 36, 14, 54); g.fillRect(x + 22, 36, 14, 54); g.fillStyle = '#e3ddcb'; g.fillRect(x - 4, 24, 48, 6); } });
    cell('P_LED', (w, h) => { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, '#0b2b57'); q.addColorStop(1, '#1f7fb4'); g.fillStyle = q; g.fillRect(-4, -4, w + 8, h + 8); g.fillStyle = 'rgba(255,255,255,.08)'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(40, 130, 40 + k * 36, 0, TAU); g.fill(); } text('JALAN PAHLAWAN', w / 2, 42, w - 24, 30, '#fff'); text('KOTA MADIUN', w / 2, 80, w - 60, 24, '#ffd447'); text('Hormati pejalan kaki', w / 2, 114, w - 40, 15, '#e6f3ff'); });
    SIGNS.forEach(([s, ink, bg], i) => cell('P_S' + i, (w, h) => { fill(bg, w, h); text(s, w / 2, h / 2 + 1, w - 20, 34, ink); }));
  }, false);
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
export function buildPahlawan(map, group, plan, { lite, roadDist, extra: have = [], clear = () => true }) {
  const { axis, B, psc } = plan, extra = [], sectors = [], Q = lite ? .6 : 1, seg = n => Math.max(6, Math.round(n * Q));
  const WW = rgb('#ffffff'), W = rgb('#f1efe8'), dark = rgb('#1b1c1f'), gold = rgb('#cf9d35'), iron = rgb('#24262a'), stone = rgb('#b9b6af');
  const tex = atlas(lite);
  const matte = weather(new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .74 }));
  const gloss = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .24, metalness: .15 });
  const cloth = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, roughness: .8, side: THREE.DoubleSide, emissive: 0x8f8a7c, emissiveIntensity: .55 });   // kain tembus cahaya
  const roofT = canvasTex(128, 128, (g, w, h) => { g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); for (let x = 0; x < 8; x++) { const q = g.createLinearGradient(x * 16, 0, x * 16 + 16, 0); q.addColorStop(0, 'rgba(0,0,0,.42)'); q.addColorStop(.45, 'rgba(255,255,255,.1)'); q.addColorStop(1, 'rgba(0,0,0,.36)'); g.fillStyle = q; g.fillRect(x * 16, 0, 16, h); } g.fillStyle = 'rgba(0,0,0,.26)'; for (let y = 0; y < 4; y++) g.fillRect(0, y * 32, w, 5); });
  const roofM = new THREE.MeshStandardMaterial({ map: roofT, vertexColors: true, roughness: .66, side: THREE.DoubleSide });
  // rangka baja: silang dengan lubang tembus
  const latT = canvasTex(128, 128, (g, w, h) => { g.clearRect(0, 0, w, h); g.strokeStyle = '#fff'; g.lineWidth = 13; g.strokeRect(0, 0, w, h); g.lineWidth = 9; g.beginPath(); g.moveTo(0, 0); g.lineTo(w, h); g.moveTo(w, 0); g.lineTo(0, h); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke(); });
  const lattice = new THREE.MeshStandardMaterial({ map: latT, vertexColors: true, roughness: .55, metalness: .35, side: THREE.DoubleSide, alphaTest: .4 });
  const r = rng(31);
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

  /* ===== perabot jalan ===== */
  {
    const inB = (x, z, d) => map.buildings.some(b => Math.abs(b.p[0] - x) < 120 && Math.abs(b.p[1] - z) < 120 && (pointInPoly(x, z, b.p) || segD(x, z, [...b.p, b.p[0], b.p[1]]) < d));
    const hits = (x, z, d) => [...have, ...extra].some(e => e.circle ? Math.hypot(e.circle[0] - x, e.circle[1] - z) < d + e.circle[2] : Math.abs(e.poly[0] - x) < 60 && Math.abs(e.poly[1] - z) < 60 && (pointInPoly(x, z, e.poly) || segD(x, z, [...e.poly, e.poly[0], e.poly[1]]) < d));
    const tree = (x, z, d) => map.trees.some(t => Math.hypot(t[0] - x, t[1] - z) < d);
    const zeb = (x, z) => map.crossings.some(c => Math.abs((x - c.x) * c.ux + (z - c.z) * c.uz) < 2.6 && Math.hypot(x - c.x, z - c.z) < 14);
    const ok = (x, z, d) => roadDist(x, z) > d + .1 && !inB(x, z, d + .15) && !hits(x, z, d + .2) && clear(x, z, 1.6) && !zeb(x, z);
    const put = { lamp: [], ball: [], bench: [], bin: [] }, { pts, N, D } = plan, step = lite ? 28 : 22;
    for (const sg of [1, -1]) {
      let next = sg > 0 ? 8 : 8 + step / 2;
      for (let i = 1; i < pts.length - 2; i++) {
        if (D[i] < next) continue; next += step;
        const ux = -N[i][1] * -1, uz = N[i][0] * -1, P = (d, s = 0) => [pts[i][0] + N[i][0] * sg * d + ux * s, pts[i][1] + N[i][1] * sg * d + uz * s], yaw = Math.atan2(-N[i][1] * -sg, N[i][0] * -sg);
        let p = P(HALF + .75); if (ok(...p, .25) && !tree(...p, 1.4)) { put.lamp.push([...p, yaw]); circle(...p, .17); for (const s of [-1.1, 1.1]) { p = P(HALF + .62, s); if (ok(...p, .28) && !tree(...p, 1)) { put.ball.push([...p, 0]); circle(...p, .27); } } }
        p = P(HALF + 3.75, step * .3); if (ok(...p, .75) && !tree(...p, 1.5)) { put.bench.push([...p, yaw]); poly(quad(frame(p[0], p[1], Math.atan2(uz, ux)), -.8, .8, -.28, .28)); const q = P(HALF + 3.75, step * .3 + 1.5); if (ok(...q, .3) && !tree(...q, 1)) { put.bin.push([...q, yaw]); circle(...q, .25); } }
        p = P(HALF + 1.05, step * .5); if (ok(...p, .4) && !tree(...p, 6.5)) map.trees.push([p[0], p[1], .8 + .18 * r(), 2]);     // palem, seperti di foto trotoarnya
      }
    }
    // lampu hias di pelataran Ka'bah dan Merlion
    { const f = frame(...AT.kabah, .173); for (const u of [10, 19, 28, 37]) for (const v of [-13.5, 13.5]) { const p = f(u, v); if (ok(...p, .25)) { put.lamp.push([...p, 0]); circle(...p, .17); } } }
    for (const p of [[416, -436.5], [421, -449.5], [437, -434.4], [440, -449], [409, -450.5], [388, -450.6], [470, -445.2]]) if (ok(...p, .25)) { put.lamp.push([...p, 0]); circle(...p, .17); }

    const g8 = seg(8), lamp = new Shape(), green = rgb('#164a34'), red = rgb('#9e2119'), glow = rgb('#fff0c8', 1.25);
    lamp.turn(0, 0, [[.17, 0], [.17, .22], [.11, .3], [.1, .75], [.13, .8], [.06, .9]], g8, green); lamp.turn(0, 0, [[.055, .9], [.05, 3.5]], g8, green);
    for (const y of [1.25, 2.1, 2.95]) lamp.turn(0, 0, [[.056, y], [.085, y + .04], [.085, y + .12], [.056, y + .16]], g8, y === 2.1 ? red : gold);
    const lan = (x, y, z) => { lamp.turn(x, z, [[.03, 0], [.1, .06], [.15, .32], [.13, .34]], 6, glow, null, 1, y); lamp.turn(x, z, [[.18, .34], [.1, .44], [0, .56]], 6, green, null, 1, y); };
    lan(0, 3.62, 0); for (let k = 0; k < 4; k++) { const a = k * TAU / 4, c = Math.cos(a), s = Math.sin(a); lamp.limb([0, 3.05, 0], [c * .32, 2.92, s * .32], .022, .022, 4, gold); lamp.limb([c * .32, 2.92, s * .32], [c * .55, 3.16, s * .55], .022, .022, 4, gold); lan(c * .55, 3.16, s * .55); }
    const ball = new Shape(); ball.turn(0, 0, [[.14, 0], [.14, .08]], g8, stone); ball.ball([0, .33, 0], .26, seg(10), seg(7), k => k % 4 < 2 ? rgb('#c9d42a') : rgb('#3f8f34'));
    const bench = new Shape(), id = (u, v) => [u, v], wood = rgb('#8a5430'); // menghadap +x setelah diputar
    for (const s of [-.62, .62]) { bench.bx(id, -.22, .24, s - .03, s + .03, 0, .42, iron); bench.limb([-.2, .42, s], [-.32, .86, s], .03, .03, 4, iron); bench.limb([.2, .42, s], [.2, .64, s], .025, .025, 4, iron); bench.limb([.22, .64, s], [-.24, .64, s], .025, .025, 4, iron); }
    for (let k = 0; k < 4; k++) bench.bx(id, -.2 + k * .115, -.1 + k * .115, -.75, .75, .42, .46, wood, true); for (let k = 0; k < 3; k++) bench.bx(id, -.27 - k * .035, -.235 - k * .035, -.75, .75, .53 + k * .13, .63 + k * .13, wood, true);
    const bin = new Shape(); bin.turn(0, 0, [[.2, 0], [.23, .7], [.25, .72], [.25, .78], [.1, .9], [0, .92]], g8, rgb('#2f6d46'));
    const m4 = new THREE.Matrix4();
    for (const [k, sh, mat, cast] of [['lamp', lamp, matte, true], ['ball', ball, gloss, false], ['bench', bench, matte, true], ['bin', bin, matte, false]]) {
      const geo = sh.build(), sets = new Map(); for (const q of put[k]) { const c = Math.floor((q[1] + 640) / 200); if (!sets.has(c)) sets.set(c, []); sets.get(c).push(q); }
      for (const list of sets.values()) { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach(([x, z, a], i) => { m4.makeRotationY(-a); m4.setPosition(x, .03, z); im.setMatrixAt(i, m4); }); im.castShadow = cast; im.receiveShadow = true; im.computeBoundingSphere(); const c = im.boundingSphere, g = new THREE.Group(); g.add(im); group.add(g); sectors.push({ g, x: c.center.x, z: c.center.z, rad: 100, near: lite ? 110 : 230 }); }
    }
    plan.count = Object.fromEntries(Object.entries(put).map(([k, v]) => [k, v.length]));
  }

  /* ===== Pahlawan Street Center: Merlion, Liberty, kereta cepat ===== */
  {
    const S = sector(425, -440, 60), s = new Shape(), g = new Shape(), fl = new GeoBuf(true);
    if (psc) polyFill(fl, psc, .02, 1 / 9); S.add(fl, floor(triT), false);
    // Merlion, 7 m, menyemburkan air ke kolam
    const [mx, mz] = AT.merlion, A = Math.PI * .86, f = frame(mx, mz, A), F = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; }, white = rgb('#f4f5f3'), shade = rgb('#dfe3e3');
    s.turn(mx, mz, [[3.5, 0], [3.5, .75], [3.65, .78], [3.65, .9], [3.3, .9], [3.3, .6]], seg(28), rgb('#1f2023'));
    g.turn(mx, mz, [[3.32, .72], [0, .73]], seg(24), rgb('#4d8a94'));
    s.turn(mx, mz, [[1.9, .6], [1.8, 1], [1.25, 1.5], [.7, 1.75]], seg(18), k => k % 2 ? rgb('#2a6fb4') : rgb('#eef4f7'));
    for (let k = 0; k < 9; k++) { const a = k * TAU / 9, c = Math.cos(a), q = Math.sin(a); s.limb([mx + c * 1.85, .8, mz + q * 1.85], [mx + c * 1.45, 1.5, mz + q * 1.45], .2, .1, 6, white); s.ball([mx + c * 1.35, 1.52, mz + q * 1.35], .14, 6, 5, white); }
    loft(s, f, [[-.5, 1.4, 0, .5, .62], [-.35, 1.9, 0, .74, .8], [-.05, 2.6, 0, .84, .88], [.12, 3.3, 0, .82, .86], [.12, 4, 0, .76, .82], [.05, 4.7, 0, .74, .82], [0, 5.2, 0, .72, .8]], seg(18), white, { k: 'P_SCALE', rep: 3, vRep: 3 });
    loft(s, f, [[0, 4.7, 0, .84, .92], [.02, 5.3, 0, 1, 1.06], [0, 5.9, 0, .98, 1.02], [-.06, 6.5, 0, .78, .82], [-.1, 6.9, 0, .4, .44], [-.1, 7, 0, .02, .02]], seg(20), (i, j) => j % 2 ? white : shade, { mod: (t, i) => 1 + .07 * Math.cos(t * 9 + i * 1.6) });     // surai
    loft(s, f, [[.62, 5.15, 0, .3, .42], [.8, 5.45, 0, .46, .52], [.82, 5.85, 0, .5, .56], [.72, 6.25, 0, .44, .52], [.55, 6.6, 0, .24, .36], [.5, 6.7, 0, .02, .02]], seg(14), white);           // wajah
    s.ball(F(1.2, 5.55, 0), .3, seg(10), 6, white, null, .72); s.ball(F(1.44, 5.68, 0), .1, 6, 5, shade); s.ball(F(1.14, 5.24, 0), .2, seg(8), 5, white, null, .6); s.ball(F(1.32, 5.38, 0), .13, 6, 4, rgb('#3a3230'), null, .6);
    for (const q of [-1, 1]) { s.ball(F(1.17, 5.98, q * .24), .085, 6, 5, rgb('#40464a')); s.limb(F(1.12, 6.12, q * .08), F(1.02, 6.2, q * .42), .07, .05, 5, white, true); s.ball(F(.25, 6.68, q * .62), .2, 6, 5, white); s.limb(F(.1, 3.7, q * .8), F(-.35, 3, q * 1.05), .2, .04, 6, shade, true); }
    let prev = F(1.4, 5.38, 0); for (let k = 1; k <= 8; k++) { const t = k / 8, p = F(1.4 + t * 1.55, 5.38 + t * .55 - t * t * 5.2, 0); g.limb(prev, p, .07 + t * .05, .08 + t * .06, 5, rgb('#e3f1f7')); prev = p; }
    circle(mx, mz, 3.6);
    for (let k = 0; k < 12; k++) { const a = k * TAU / 12 + TAU / 24, b = a + TAU / 12, R = 5.4; fence(s, [mx + Math.cos(a) * R, mz + Math.sin(a) * R], [mx + Math.cos(b) * R, mz + Math.sin(b) * R]); }
    // patung Liberty, 16,75 m bersama alasnya
    {
      const [x, z] = AT.liberty, f = frame(x, z, Math.PI * .75), F = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; }, mint = rgb('#7fbfa9'), mintD = rgb('#69a893'), tan = rgb('#c6a272'), n4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
      s.bx(f, -2.7, 2.7, -2.7, 2.7, 0, .5, tan); s.bx(f, -2.35, 2.35, -2.35, 2.35, .5, 1.1, rgb('#a8814f')); s.bx(f, -1.85, 1.85, -1.85, 1.85, 1.1, 4.7, tan);
      n4.forEach(n => { const a = f(n[0] * 1.88 - n[1] * 1.85, n[1] * 1.88 + n[0] * 1.85), b = f(n[0] * 1.88 + n[1] * 1.85, n[1] * 1.88 - n[0] * 1.85), m = nrm(f, ...n); s.panel(a, b, 1.1, 4.7, m, 'P_PED'); });
      s.bx(f, -2.15, 2.15, -2.15, 2.15, 4.7, 5.15, rgb('#d6b683'), true); s.bx(f, -1.55, 1.55, -1.55, 1.55, 5.15, 6.1, tan); s.bx(f, -1.7, 1.7, -1.7, 1.7, 6.1, 6.35, rgb('#d6b683'), true);
      loft(s, f, [[0, 6.35, 0, 1.12, 1.2], [0, 7.4, 0, 1, 1.08], [.02, 8.8, 0, .88, .96], [.04, 10, 0, .82, .9], [.03, 11, 0, .7, .84], [0, 11.8, 0, .56, .82], [0, 12.25, 0, .34, .56], [0, 12.4, 0, .16, .2]], seg(28), (i, j) => j % 4 === 1 ? mintD : mint, { mod: (t, i) => 1 + .075 * Math.max(0, 1 - i / 6) * Math.cos(t * 9) + .03 * Math.cos(t * 5 + 1) });
      loft(s, f, [[.3, 8.2, -.35, .5, .3], [.22, 10, .1, .62, .62], [.05, 11.7, .42, .5, .42]], seg(12), mintD, { mod: t => 1 + .07 * Math.cos(t * 7) });          // selempang
      s.limb(F(0, 12.3, 0), F(.04, 12.75, 0), .15, .14, 8, mint); s.ball(F(.08, 13.02, 0), .33, seg(12), 8, mint, null, 1.2); s.ball(F(.4, 13, 0), .06, 5, 4, mint); s.ball(F(-.12, 12.98, 0), .34, seg(10), 7, mintD, null, 1.05);
      const crown = F(.06, 0, 0); s.turn(crown[0], crown[2], [[.37, 13.2], [.4, 13.24], [.4, 13.4], [.34, 13.42]], seg(14), mint); for (let k = 0; k < 7; k++) { const t = -1.35 + k * .45, y = 13.42 + Math.cos(t) * .1; s.limb(F(.06 + Math.cos(t) * .3, 13.36, Math.sin(t) * .34), F(.1 + Math.cos(t) * .62, y + .42, Math.sin(t) * .84), .05, .008, 4, mint); }
      // lengan kanan mengangkat obor
      s.limb(F(0, 12, -.62), F(.1, 13.1, -1), .24, .2, 8, mint, true); s.limb(F(.1, 13.1, -1), F(.18, 14.6, -.96), .19, .11, 8, mint, true); s.ball(F(.18, 14.7, -.96), .13, 6, 5, mint);
      const T = F(.18, 0, -.96); s.turn(T[0], T[2], [[.06, 14.55], [.08, 15.15], [.3, 15.35], [.32, 15.5], [.2, 15.52], [.16, 15.75]], seg(10), mint); s.turn(T[0], T[2], [[.12, 15.72], [.2, 15.98], [.13, 16.3], [.02, 16.75]], 8, rgb('#e8b23a'));
      // lengan kiri memegang papan
      s.limb(F(0, 11.9, .64), F(.18, 10.9, .98), .23, .2, 8, mint, true); s.limb(F(.18, 10.9, .98), F(.62, 11, .92), .17, .12, 8, mint, true); const t0 = f(.62, .98); s.bx(frame(t0[0], t0[1], Math.PI * .75 + .25), -.34, .34, -.08, .08, 10.55, 11.95, mintD, true);
      poly(quad(f, -2.7, 2.7, -2.7, 2.7));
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
    board(s, 9, frame(383.5, -451.4, -Math.PI / 2 - .13), 6.2, 1.05); S.add(s, matte); S.add(g, gloss);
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
    board(s, 10, kf && frame(...kf(44.5, -9.5), Math.PI + .173), 6, 1.1);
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
    // Kampung Eropa: deretan muka rumah bergaya Tudor di tepi selatan taman
    for (let k = 0; k < 5; k++) { const f = frame(255.5 + k * 6.05, -449.4 + k * .98, .16); s.bx(f, -3, 3, -.12, .12, 0, 4.6, rgb('#7b5b42')); s.panel(f(3, -.14), f(-3, -.14), 0, 4.6, nrm(f, 0, -1), 'P_TUD' + k % 3); const m = nrm(f, 0, -1), A = f(-2, -.15), D = f(2, -.15), T = f(0, -.15), wood = rgb('#4a2f1d'); c.flat([[A[0], 4.6, A[1]], [D[0], 4.6, D[1]], [T[0], 6.3, T[1]]], [m[0], 0, m[1]], rgb('#f0e6cf')); for (const E of [A, D]) s.limb([E[0], 4.55, E[1]], [T[0], 6.35, T[1]], .1, .1, 4, wood, true); poly(quad(f, -3, 3, -.15, .15)); }
    board(s, 11, frame(300.5, -441.8, Math.PI / 2 + .15), 5, 1);
    S.add(s, matte); S.add(g, gloss, false); S.add(c, cloth); S.add(lat, lattice);
  }

  /* ===== Balai Kota: dinding putih, atap genteng jingga, menara di sisi barat ===== */
  if (B.hall) {
    const S = sector(438, -487, 45), s = new Shape(), rf = new GeoBuf(true), f = frame(410.6, -466.6, .1362), H = 4.8, tile = rgb('#d0622a'), white = rgb('#f5f3ec');
    walls(s, B.hall.p, 0, H, 'P_OFFW', 8, white); s.prism(B.hall.p, H - .02, H, white, rgb('#a9a59c'));
    for (const [a, b, c, d, y] of [[-1, 55.6, -13, 1.1, 8.6], [-8, 6, -36, -8.5, 8.4], [-1, 44, -50.4, -38, 8.3], [43, 55.6, -44.4, -11, 8.4], [14, 32, -39, -12, 8]]) hipOn(rf, f, a, b, c, d, H - .15, y, tile);
    // menara pandang berjam
    const tf = (u, v) => f(u + 3, v - 15), n4 = [[1, 0], [0, 1], [-1, 0], [0, -1]]; s.bx(tf, -2.4, 2.4, -2.4, 2.4, 0, 15, white); s.bx(tf, -2.9, 2.9, -2.9, 2.9, 15, 15.3, white, true); s.bx(tf, -2.1, 2.1, -2.1, 2.1, 15.3, 17.4, rgb('#4a5358')); for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) s.bx(tf, ...[a * 1.8, a * 2.3].sort((p, q) => p - q), ...[b * 1.8, b * 2.3].sort((p, q) => p - q), 15.3, 17.4, white); s.bx(tf, -3, 3, -3, 3, 17.4, 17.7, white, true); hipOn(rf, tf, -2.8, 2.8, -2.8, 2.8, 17.7, 18.9, tile);
    n4.forEach(n => { const m = nrm(tf, ...n), q = (h, e) => tf(n[0] * h + n[1] * e, n[1] * h - n[0] * e); s.panel(q(2.42, .9), q(2.42, -.9), 11.6, 13.4, m, 'P_CLOCK'); for (const y of [6.5, 9]) s.panel(q(2.42, .4), q(2.42, -.4), y, y + 1.4, m, 'W', rgb('#3d4b53')); });
    board(s, 5, frame(...f(27, 3.2), Math.PI / 2 * -1 + .1362 + Math.PI), 7, .7, undefined, false); S.add(s, matte); S.add(rf, roofM); poly(B.hall.p);
  }
  // dinding bergambar mengelilingi denah
  function walls(s, p, y0, y1, k, w, c) {
    const n = p.length / 2; let ar = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; ar += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
    for (let i = 0; i < n; i++) { const j = (i + 1) % n, a = [p[i * 2], p[i * 2 + 1]], b = [p[j * 2], p[j * 2 + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .05) continue; const g = Math.sign(ar), m = [(b[1] - a[1]) / L * g, -(b[0] - a[0]) / L * g]; s.panel(g > 0 ? b : a, g > 0 ? a : b, y0, y1, m, k, c, Math.max(1, Math.round(L / w))); }
  }

  /* ===== pusat belanja; denah dan jumlah lantai dari OSM, muka gedung dibuat umum karena belum ada foto rujukan ===== */
  const mall = (b, e, sign, tint, parts) => {
    const p = b.p, H = b.h, n = p.length / 2, S = sector(p.reduce((q, v, i) => i % 2 ? q : q + v, 0) / n, p.reduce((q, v, i) => i % 2 ? q + v : q, 0) / n, 65), s = new Shape(), g = new Shape();
    for (let y = 0; y < H - .1; y += 5.1) walls(s, p, y, Math.min(H, y + 5.1), 'P_MALL', 10, rgb(tint[0])); s.prism(p, H, H + .9, rgb(tint[1]), rgb('#8f8d88'));
    const A = [p[e * 2], p[e * 2 + 1]], D = [p[(e + 1) % n * 2], p[(e + 1) % n * 2 + 1]], L = Math.hypot(D[0] - A[0], D[1] - A[1]), a = Math.atan2(D[1] - A[1], D[0] - A[0]), mid = [p.reduce((q, v, i) => i % 2 ? q : q + v, 0) / n, p.reduce((q, v, i) => i % 2 ? q + v : q, 0) / n];
    const sg = (mid[0] - A[0]) * -Math.sin(a) + (mid[1] - A[1]) * Math.cos(a) > 0 ? -1 : 1, base = frame(A[0], A[1], a), f = (u, v) => base(u, v * sg), out = nrm(f, 0, 1);      // u sepanjang muka, v ke luar
    const face = (sh, u0, u1, v, y0, y1, k, c = WW, rep = 1) => { const q = [f(u0, v), f(u1, v)]; if (sg < 0) q.reverse(); sh.panel(...q, y0, y1, out, k, c, rep); };
    parts({ s, g, f, face, L, H, out }); S.add(s, matte); S.add(g, gloss); poly(p);
  };
  const front = (b, tx, tz) => { let best = 0, bd = 1e9; const p = b.p, n = p.length / 2; for (let i = 0; i < n; i++) { const j = (i + 1) % n, L = Math.hypot(p[j * 2] - p[i * 2], p[j * 2 + 1] - p[i * 2 + 1]), d = Math.hypot((p[i * 2] + p[j * 2]) / 2 - tx, (p[i * 2 + 1] + p[j * 2 + 1]) / 2 - tz) - L * .4; if (d < bd) { bd = d; best = i; } } return best; };
  if (B.plaza) mall(B.plaza, front(B.plaza, 357, -376), 0, ['#f4f1ea', '#c8372f'], ({ s, g, f, face, L, H }) => {
    face(g, 1, L - 1, .05, 0, 3.8, 'P_SHOP', WW, 9); s.bx(f, .5, L - .5, 0, 2.2, 3.8, 4.1, rgb('#c8372f'), true); s.bx(f, 0, L, 0, .25, 7.4, 8, rgb('#d9a53a'), true);
    const m = L / 2; s.bx(f, m - 12, m + 12, 0, 1.2, 4.1, H + 2.4, rgb('#eceae4')); face(g, m - 10.5, m + 10.5, 1.24, 4.4, 11.4, 'P_GLASS', WW, 3); s.bx(f, m - 7, m + 7, 0, 4.6, 4, 4.5, rgb('#ececec'), true); for (const u of [m - 6.4, m + 6.4]) { const p = f(u, 4.2); s.limb([p[0], 0, p[1]], [p[0], 4, p[1]], .22, .22, 8, W); circle(p[0], p[1], .26); }
    face(g, m - 11, m + 11, 1.26, 12.4, 15.9, 'P_S0'); face(g, 8, 24, .1, 10, 12.5, 'P_S3'); face(g, L - 26, L - 8, .1, 10, 12.8, 'P_S4');
  });
  if (B.lawu) mall(B.lawu, front(B.lawu, 343, -265), 1, ['#f0eee9', '#2e3f66'], ({ s, g, f, face, L, H }) => {
    face(g, 1, L - 1, .05, 0, 3.9, 'P_SHOP', WW, 5); s.bx(f, .5, L - .5, 0, 1.8, 3.9, 4.2, rgb('#2e3f66'), true); face(g, 6, L - 6, 1.84, 3.72, 4.72, 'P_S12', WW, 2);
    [['#d8432f', 1, .3], ['#e8a62c', .55, .22], ['#2f6fb0', .8, .36]].forEach(([c, k, d], i) => { const w = L / 3; s.bx(f, i * w + 1.2, (i + 1) * w - 1.2, 0, d, 5.4, 5.4 + (H - 5.4) * k + .8, rgb(c), true); });
    const m = L / 2; face(g, m - 6, m + 6, .32, 5.8, 10.2, 'P_GLASS', WW, 2); s.bx(f, m - 8.2, m + 8.2, 0, .8, 11.2, 14.2, rgb('#1b3f8f'), true); face(g, m - 8, m + 8, .84, 11.4, 14, 'P_S1');
  });
  if (B.timbul) mall(B.timbul, front(B.timbul, 310, -195), 2, ['#ece2cf', '#9a1f1f'], ({ s, g, f, face, L, H }) => { face(g, .6, L - .6, .05, 0, 3.6, 'P_SHOP', WW, 3); s.bx(f, 0, L, 0, 1.6, 3.6, 3.9, rgb('#9a1f1f'), true); face(g, L / 2 - 7, L / 2 + 7, .1, 4.8, 7, 'P_S2'); });

  /* ===== Gereja Santo Cornelius: denah OSM; bermenara dan bersalib (jurnal UNIPMA), rupa rincinya perkiraan ===== */
  if (B.church) {
    const S = sector(350, -583, 32), s = new Shape(), rf = new GeoBuf(true), a = Math.atan2(-573.5 + 575.7, 362 - 325.9), f = frame(349, -583, a), cream = rgb('#f3ecdc'), slate = rgb('#8a4a34'), P = (u, y, v) => { const p = f(u, v); return [p[0], y, p[1]]; };
    walls(s, B.church.p, 0, 6, 'P_CWALL', 4.4, WW); s.prism(B.church.p, 5.98, 6, cream, rgb('#a59f92'));
    const gable = (u0, u1, v0, v1, y0, y1, along) => { const n = (x, y, z) => { const q = nrm(f, x, z); return [q[0], y, q[1]]; }, k = v => v / 1.2, um = (u0 + u1) / 2, vm = (v0 + v1) / 2, w = along ? (v1 - v0) / 2 : (u1 - u0) / 2, h = y1 - y0, sl = Math.hypot(w, h), c = h / sl, d = w / sl;
      if (along) { for (const [v, e] of [[v0, -1], [v1, 1]]) rf.face([P(u0, y0, v), P(u1, y0, v), P(u1, y1, vm), P(u0, y1, vm)], n(0, d, e * c), [[k(u0), 0], [k(u1), 0], [k(u1), k(sl)], [k(u0), k(sl)]], slate); for (const [u, e] of [[u0, -1], [u1, 1]]) s.flat([P(u - e * .4, y0, v0 + .5), P(u - e * .4, y0, v1 - .5), P(u - e * .4, y1 - .3, vm)], n(e, 0, 0), cream); }
      else { for (const [u, e] of [[u0, -1], [u1, 1]]) rf.face([P(u, y0, v0), P(u, y0, v1), P(um, y1, v1), P(um, y1, v0)], n(e * c, d, 0), [[k(v0), 0], [k(v1), 0], [k(v1), k(sl)], [k(v0), k(sl)]], slate); for (const [v, e] of [[v0, -1], [v1, 1]]) s.flat([P(u0 + .5, y0, v - e * .4), P(u1 - .5, y0, v - e * .4), P(um, y1 - .3, v - e * .4)], n(0, 0, e), cream); } };
    gable(-22, 14.5, -10, 10, 6, 12.5, true); gable(8, 15.5, -12.2, 14.4, 6, 10.6, false); gable(-22.4, -12.2, -14.5, 10.5, 6, 10.4, false);
    // menara di sisi jalan
    s.bx((u, v) => f(u + 18.4, v + 3), -2.4, 2.4, -2.4, 2.4, 0, 14, cream); s.bx((u, v) => f(u + 18.4, v + 3), -2.65, 2.65, -2.65, 2.65, 14, 14.35, rgb('#d9cfb8'), true); hipOn(rf, (u, v) => f(u + 18.4, v + 3), -2.6, 2.6, -2.6, 2.6, 14.35, 19.6, slate);
    const top = f(18.4, 3), n = nrm(f, 1, 0); s.limb([top[0], 19.4, top[1]], [top[0], 21.6, top[1]], .07, .07, 5, W); const c0 = nrm(f, 0, 1); s.limb([top[0] - c0[0] * .55, 20.9, top[1] - c0[1] * .55], [top[0] + c0[0] * .55, 20.9, top[1] + c0[1] * .55], .07, .07, 5, W);
    s.panel(f(20.84, 4.5), f(20.84, 1.5), 7.4, 12.2, n, 'P_ROSE'); for (const v of [4.4, 1.6]) { const q = nrm(f, 0, v > 3 ? 1 : -1), w = 3 + (v > 3 ? 2.42 : -2.42); s.panel(f(17.4 + (v > 3 ? 0 : 2), w), f(19.4 - (v > 3 ? 0 : 2), w), 9.6, 12.6, q, 'P_ROSE'); }
    s.panel(f(22.9, 1.2), f(22.9, -1.2), 0, 3.4, n, 'W', rgb('#5a3a24')); board(s, 13, frame(...f(25.4, -9), Math.PI + a), 4.4, .9, undefined, false); S.add(s, matte); S.add(rf, roofM); poly(B.church.p);
  }

  /* ===== papan nama gedung lain, videotron simpang utara, penanda 0 km ===== */
  {
    const S = sector(345, -330, 330), s = new Shape(), g = new Shape();
    const tag = (n, i, w, y) => { const b = named(map, n); if (!b || b.f == null) return; const p = b.p, m = p.length / 2, j = (b.f + 1) % m, A = [p[b.f * 2], p[b.f * 2 + 1]], D = [p[j * 2], p[j * 2 + 1]], L = Math.hypot(D[0] - A[0], D[1] - A[1]), out = [(D[1] - A[1]) / L, -(D[0] - A[0]) / L], t = Math.min(w, L * .8) / 2 / L, q = k => [A[0] + (D[0] - A[0]) * k + out[0] * .16, A[1] + (D[1] - A[1]) * k + out[1] * .16], h = t * 2 * L * .158; beam(s, q(.5 - t), q(.5 + t), y - .06, y + h + .06, .1, iron); const o = k => { const e = q(k); return [e[0] + out[0] * .12, e[1] + out[1] * .12]; }; g.panel(o(.5 + t), o(.5 - t), y, y + h, out, 'P_S' + i); };
    tag('Bank Mandiri', 6, 7, 2.4); tag('Telkom Madiun', 7, 9, 9);
    const spot = (x, z, rad) => { for (let q = 0; q < 26; q += .6) for (let k = 0; k < 24; k++) { const X = x + Math.cos(k * TAU / 24) * q, Z = z + Math.sin(k * TAU / 24) * q; if (roadDist(X, Z) > rad + .35 && clear(X, Z, 3) && ![...have, ...extra].some(e => e.circle ? Math.hypot(e.circle[0] - X, e.circle[1] - Z) < rad + e.circle[2] + .3 : Math.abs(e.poly[0] - X) < 90 && (pointInPoly(X, Z, e.poly) || segD(X, Z, [...e.poly, e.poly[0], e.poly[1]]) < rad + .3)) && !map.buildings.some(b => Math.abs(b.p[0] - X) < 90 && (pointInPoly(X, Z, b.p) || segD(X, Z, [...b.p, b.p[0], b.p[1]]) < rad + .3)) && !map.trees.some(t => Math.hypot(t[0] - X, t[1] - Z) < rad + 1)) return [X, Z]; } return null; };
    const tv = spot(...AT.tv, .5); if (tv) { const [x, z] = tv, f = frame(x, z, Math.atan2(-560 - z, 380 - x) + Math.PI); s.limb([x, 0, z], [x, 6.2, z], .22, .2, 8, iron); s.bx(f, -.2, .2, -3.2, 3.2, 6, 9.8, dark, true); g.panel(f(-.22, -3.1), f(-.22, 3.1), 6.1, 9.7, nrm(f, -1, 0), 'P_LED'); g.panel(f(.22, 3.1), f(.22, -3.1), 6.1, 9.7, nrm(f, 1, 0), 'P_LED'); circle(x, z, .35); plan.tv = tv; map.trees = map.trees.filter(t => t[3] !== 2 || Math.hypot(t[0] - x, t[1] - z) > 26); }      // palem jangan menutupi layarnya
    const zero = spot(...AT.zero, .8); if (zero) { const [x, z] = zero, f = frame(x, z, Math.atan2(AT.zero[1] - z, AT.zero[0] - x) + Math.PI); s.bx(f, -.75, .75, -.75, .75, 0, .25, stone); s.bx(f, -.4, .4, -.4, .4, .25, 2, rgb('#efece3')); s.turn(x, z, [[.56, 2], [.4, 2.15], [.02, 2.9]], 4, gold, null, 1, 0, Math.atan2(AT.zero[1] - z, AT.zero[0] - x) + Math.PI / 4); g.panel(f(-.42, -.36), f(-.42, .36), 1.3, 1.62, nrm(f, -1, 0), 'P_S14'); poly(quad(f, -.75, .75, -.75, .75)); plan.zero = zero; }
    S.add(s, matte); S.add(g, gloss, false);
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
