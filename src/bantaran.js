import * as THREE from 'three';
import { TAU, GeoBuf, canvasTex, rng, noise, ribbon, polyFill, pointInPoly } from './geo.js';
import { Shape, rgb } from './landmarks.js';
import { wetRoad, weather } from './surface.js';
import { WALL_H, CREST, rampRise, setRamp, at as urip } from './jembatan.js';

/* Taman Bantaran Kali Madiun, dari Jl. Urip Sumoharjo sampai ujung utara dekat Jl. Ahmad Yani, dalam suasana car free day
   Minggu pagi. Denah jalan, patung MiG-17, food court, rumah merpati, dan kolam pancing dari OSM; tepi sungai, pelataran
   menara, dan lebar jalan dari citra udara; rupa menara, tembok mozaik, kanstin, lapak, pagar, gazebo, dan bangku dari foto.
   PERKIRAAN (belum ada foto yang jelas): bentuk pesawat dan alasnya, food court, lapangan, arena skateboard, letak gazebo
   dan mainan anak. Tanah di permainan datar, jadi turunan masuk dan tanggulnya hanya berupa tembok. Rinciannya di docs/taman-bantaran.md. */

const FAR = { hi: [380, 210], lo: [260, 130] };      // jarak mulai digambar: bangunan, lapak
// tepi sungai di sisi taman (batas taman di OSM) dan di seberangnya (citra udara), dari jembatan Jl. Urip Sumoharjo ke hilir
const NEAR = [[-449, 11.5], [-454.8, 9.5], [-412.8, -43.1], [-401.8, -58.4], [-396, -67], [-383, -78], [-354, -101], [-306, -172], [-299, -209], [-292, -218], [-295, -308], [-312, -375], [-320, -443], [-334, -505], [-340.4, -571.1], [-335.2, -612], [-321.6, -646.4], [-308.8, -665.5], [-289, -681.8], [-258.1, -694], [-225.5, -697.3], [-202, -693.1], [-118.6, -669.9], [-35.2, -623.3], [-20.2, -614.9], [39.5, -602.8]];
const FARB = [[-527, -5.5], [-469, -59], [-440, -95], [-388, -142], [-363, -189], [-342, -236], [-340, -295], [-351, -354], [-369, -412], [-381, -471], [-393, -530], [-398, -577], [-389, -624], [-378, -648], [-360, -683], [-339, -706], [-298, -729], [-250, -745], [-203, -745], [-144, -727], [-91, -701], [-50, -651], [4, -652], [51, -662]];
const PLAZA = [-218, -609.8, 8.3], MIG = [-343, -58], POND = [-202.5, -677.2, -131.6, -654.8, -135.8, -641.8, -206.6, -664.3];
const TANGGUL = { x0: -213, x1: -52, z: -584.4, top: -579.8, foot: -575.4, h: WALL_H };
const DOVE = [[-418, 0], [-414, 9.5], [-425, 6]];                       // OSM

const pairs = p => { const o = []; for (let i = 0; i < p.length; i += 2) o.push([p[i], p[i + 1]]); return o; };
const frame = (x, z, a) => { const c = Math.cos(a), s = Math.sin(a); return (u, v) => [x + u * c - v * s, z + u * s + v * c]; };
const facing = (nx, nz) => Math.atan2(-nx, nz);                         // arah v+ (depan) menghadap n
const near = (a, b, d = 1.5) => Math.hypot(a[0] - b[0], a[1] - b[1]) < d;

// pintu selatan di Jl. Kolonel Marhadi, dalam meter sepanjang jalan (u) dan melintang (v, utara negatif); menurut foto Street View Juni 2025
const MOUTH = [[124, -8.7], [157, -8.7], [157, -14], [161, -22], [162.5, -34], [158, -46], [152, -46], [146, -38], [141, -27], [139.5, -19.5]], spot = p => p.flatMap(q => urip(...q));

export function prepBantaran(map) {
  const find = (a, z) => map.roads.find(r => near([r.p[0], r.p[1]], a) && near([r.p.at(-2), r.p.at(-1)], z));
  const main = find([-290.8, -158.8], [-26.9, -593.4]), loop = find([-290.2, -596], [-94, -593.3]), river = find([-383.2, -52], [-290.8, -158.8]), east = find([-290.8, -158.8], [-363.1, -8.8]), gate = find([-411.7, 29.7], [-383.2, -52]), cut = find([-389.1, -8.4], [-363.1, -8.8]), ramp = find([-289, -536.5], [-221.1, -595]);
  if (![main, loop, river, east, gate, cut, ramp].every(Boolean)) return null;
  // lebar menurut citra udara; jalan penghubung digeser 2 m menjauhi Jl. A. Yani, yang di permainan lebih lebar dari aslinya
  const q = pairs(main.p), k = q.findIndex(p => p[1] < -593.5);
  for (let i = 1; i <= 5; i++) q[i][0] -= 2;
  const S = 'Taman Bantaran', N = 'Taman Lalu Lintas Bantaran', set = (r, w, n) => Object.assign(r, { t: 'park', w, r: 2, n });
  set(main, 5, S).p = q.slice(0, k + 1).flat();
  const cfd = { t: 'park', w: 9, r: 2, n: N, p: q.slice(k).flat() }; map.roads.push(cfd);
  set(loop, 6, N); set(river, 5, S); set(east, 4.6, S); set(gate, 5.4, S); set(cut, 4.4, S); set(ramp, 5.4, N); ramp.deck = 1;
  for (let k = 0; k < 3; k++) { const p = pairs(ramp.p), o = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const [a, b] = [p[i], p[i + 1]]; if (i) o.push([a[0] * .75 + b[0] * .25, a[1] * .75 + b[1] * .25]); if (i < p.length - 2) o.push([a[0] * .25 + b[0] * .75, a[1] * .25 + b[1] * .75]); } o.push(p.at(-1)); ramp.p = o.flat(); }      // tikungan dihaluskan
  { const m = spot([[124.5, -3], [157, -3], [157, -12], [124.5, -12]]); map.mouths = [m]; (map.noPole || (map.noPole = [])).push(m); for (const r of map.roads) if (r.n === 'Jalan Jenderal Urip Sumoharjo' && near([r.p[0], r.p[1]], [-447.45, 21.43])) r.yk = 1; }
  setRamp(ramp.p); delete river.o; delete east.o;
  // sungai selebar aslinya
  const bank = [...NEAR, ...[...FARB].reverse()].flat(); map.areas.push({ t: 'water', p: bank });
  map.areas.push({ t: 'paved', p: [-112, -632, -90, -626, -88, -613.5, -110, -616] });       // parkir utara (OSM + citra)
  const park = map.areas.find(a => a.t === 'grass' && near([a.p[0], a.p[1]], [-340.4, -571.1])); if (!park) return null;
  // bangunan di dalam taman dibuat rendah di modul ini
  const huts = map.buildings.filter(b => { const c = pairs(b.p).reduce((s, v) => [s[0] + v[0] * 2 / b.p.length, s[1] + v[1] * 2 / b.p.length], [0, 0]); return pointInPoly(...c, park.p); });
  for (const b of huts) { b.skip = 1; b.k = 'custom'; b.h = 3.2; const X = b.p[0], Z = b.p[1]; if (X > -50 && Z > -606 && Z < -580) { const zs = b.p.filter((_, i) => i % 2), lo = Math.min(...zs), hi = Math.max(...zs), d = lo + hi > -1186.8 ? Math.max(0, -588.1 - lo) : Math.min(0, -598.6 - hi); b.p = b.p.map((v, i) => i % 2 ? v + d : v); } if (near([b.p[0], b.p[1]], [-315, -573], 3)) b.open = 1; }
  // jalur pejalan kaki; tengah jalan dibiarkan lega untuk sepeda
  map.walks = [[cfd, 3], [cfd, -3], [cfd, 2.2], [cfd, -2.2], [loop, 2], [loop, -2], [main, 1.8], [main, -1.8], [river, 1.8], [river, -1.8], [east, 1.6], [gate, 1.9], [gate, -1.9]].map(([r, off]) => ({ p: r.p, off }));
  map.crowd = (x, z) => x > -440 && x < 0 && z < 25 && z > -690 && (pointInPoly(x, z, park.p) || pointInPoly(x + 14, z, park.p));
  return { main, cfd, loop, river, east, gate, cut, ramp, park: park.p, huts };
}

/* ---------- gambar ---------- */
const FOOD = [['NASI PECEL', '#c62a22', '#ffe14a'], ['CIMOL', '#f2b21c', '#b3201c'], ['SOTO AYAM', '#f5e9c4', '#b3201c'], ['DIMSUM', '#1f5ea8', '#fff'], ['ES TEH', '#1d8a5b', '#fff'], ['PENTOL', '#e8662a', '#fff'], ['CORNDOG', '#f7f4ec', '#c62a22'], ['TELUR GULUNG', '#7b2a86', '#ffe14a'], ['KOPI', '#3b2a20', '#f3d9a4'], ['BUAH SEGAR', '#3f8f2f', '#fff'], ['SATE', '#a51f1f', '#fff'], ['LONTONG TAHU', '#ffd84a', '#30322f']];
const CELL = { PARK: [0, 200, 640, 74], TLL: [0, 280, 640, 74], CFD: [0, 360, 640, 74], CLOTH: [650, 200, 180, 110], FRUIT: [836, 200, 180, 110], HUT: [650, 316, 240, 120], TILE: [900, 316, 120, 120], GOAL: [0, 440, 200, 70], HAZ: [210, 440, 240, 60], KUTHA: [0, 520, 640, 236], MASJID: [650, 520, 120, 236], ARAH: [780, 520, 190, 80], BELOK: [780, 610, 90, 90] }, AH = 768;
FOOD.forEach((_, i) => { CELL['F' + i] = [(i % 6) * 170, Math.floor(i / 6) * 50, 166, 46]; });
for (let i = 0; i < 8; i++) CELL['R' + i] = [i * 90, 104, 86, 86];
function picture(lite) {
  const k = lite ? .5 : 1;
  return canvasTex(1024 * k, AH * k, g => {
    g.clearRect(0, 0, 1024, AH); g.scale(k, k); const r = rng(5);
    const cell = (n, f) => { const [x, y, w, h] = CELL[n]; g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.translate(x, y); f(w, h); g.restore(); }, R = (c, ...a) => { g.fillStyle = c; g.fillRect(...a); };
    const text = (s, x, y, size, c, max) => { g.font = `900 ${size}px "Arial Black", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(s, x, y, max); };
    FOOD.forEach(([t, a, b], i) => cell('F' + i, (w, h) => { R(a, 0, 0, w, h); R(b, 0, h - 5, w, 3); text(t, w / 2, h / 2 - 1, 25, b, w - 14); }));
    // rambu: dilarang masuk, dilarang parkir, wajib kiri, penyeberangan, lampu lalu lintas, tikungan, batas laju, jalur sepeda
    const disc = (w, c, c2) => { g.fillStyle = c; g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 2, 0, TAU); g.fill(); if (c2) { g.fillStyle = c2; g.beginPath(); g.arc(w / 2, w / 2, w / 2 - 11, 0, TAU); g.fill(); } }, dia = w => { g.fillStyle = '#15171a'; g.beginPath(); g.moveTo(w / 2, 1); g.lineTo(w - 1, w / 2); g.lineTo(w / 2, w - 1); g.lineTo(1, w / 2); g.fill(); g.fillStyle = '#f4bd1b'; g.beginPath(); g.moveTo(w / 2, 6); g.lineTo(w - 6, w / 2); g.lineTo(w / 2, w - 6); g.lineTo(6, w / 2); g.fill(); };
    const line = (c, w, ...p) => { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); p.forEach((q, i) => g[i ? 'lineTo' : 'moveTo'](...q)); g.stroke(); };
    cell('R0', w => { disc(w, '#c4231d'); R('#fff', 16, 36, 54, 14); }); cell('R1', w => { disc(w, '#c4231d', '#f6f6f2'); text('P', w / 2, w / 2 + 2, 42, '#17191c', 40); line('#c4231d', 8, [20, 20], [66, 66]); });
    cell('R2', w => { disc(w, '#1c5fae'); line('#fff', 9, [62, 24], [28, 58]); line('#fff', 9, [26, 32], [26, 60], [54, 60]); }); cell('R3', w => { R('#1c5fae', 3, 3, w - 6, w - 6); g.fillStyle = '#fff'; g.beginPath(); g.moveTo(w / 2, 12); g.lineTo(74, 72); g.lineTo(12, 72); g.fill(); R('#17191c', 40, 30, 7, 24); line('#17191c', 6, [43, 50], [34, 66]); line('#17191c', 6, [43, 50], [54, 66]); });
    cell('R4', w => { dia(w); ['#c4231d', '#e9e13a', '#2d9a48'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(w / 2, 27 + i * 16, 7, 0, TAU); g.fill(); }); }); cell('R5', w => { dia(w); line('#15171a', 8, [36, 64], [36, 42], [54, 26]); });
    cell('R6', w => { disc(w, '#c4231d', '#f6f6f2'); text('20', w / 2, w / 2 + 2, 34, '#17191c', 50); }); cell('R7', w => { disc(w, '#1c5fae'); g.strokeStyle = '#fff'; g.lineWidth = 5; for (const x of [28, 58]) { g.beginPath(); g.arc(x, 52, 12, 0, TAU); g.stroke(); } line('#fff', 5, [28, 52], [38, 34], [54, 34], [58, 52], [44, 52], [38, 34]); });
    cell('PARK', (w, h) => text('TAMAN BANTARAN', w / 2, h / 2 + 3, 62, '#1d1f22', w - 16));
    cell('TLL', (w, h) => { R('#e6ded0', 0, 0, w, h); text('TAMAN LALU LINTAS', w / 2, h / 2 + 3, 54, '#e0642a', w - 24); });
    cell('CFD', (w, h) => { R('#1d4f9c', 0, 0, w, h); R('#f4bd1b', 0, 0, w, 6); R('#f4bd1b', 0, h - 6, w, 6); text('CAR FREE DAY', w / 2, h / 2 + 3, 50, '#fff', w - 30); });
    // gantungan baju, tumpukan buah, muka warung, ubin mozaik
    cell('CLOTH', (w, h) => { g.clearRect(0, 0, w, h); R('#8b8f93', 0, 4, w, 4); for (let x = 2; x < w - 8; x += 15) { g.fillStyle = `hsl(${r() * 360},${25 + r() * 50}%,${28 + r() * 45}%)`; const l = 60 + r() * 42; g.beginPath(); g.moveTo(x + 5, 7); g.lineTo(x + 16, 14); g.lineTo(x + 14, l); g.lineTo(x, l); g.lineTo(x - 2, 14); g.fill(); } });
    cell('FRUIT', (w, h) => { R('#cfc7b4', 0, 0, w, h); const C = ['#e58a1c', '#d8b51e', '#5f9a2c', '#b6231f', '#7a9a35', '#e0d9c8']; for (let i = 0; i < 6; i++) { const X = (i % 3) * 60 + 4, Y = Math.floor(i / 3) * 55 + 4; R('#efece2', X, Y, 52, 47); for (let j = 0; j < 26; j++) { g.fillStyle = C[i]; g.beginPath(); g.arc(X + 6 + r() * 40, Y + 6 + r() * 35, 6, 0, TAU); g.fill(); g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.stroke(); } } });
    cell('HUT', (w, h) => { R('#efe6d3', 0, 0, w, h); R('#b5563a', 0, h - 26, w, 26); R('#3a4247', 12, 26, 92, 62); R('#8c5a35', 8, 86, 100, 8); for (let i = 0; i < 5; i++) R(['#c62a22', '#f2b21c', '#1f5ea8', '#3f8f2f', '#e8662a'][i], 18 + i * 17, 64, 12, 22); R('#5c4029', 130, 24, 34, 96); R('#4e6c78', 182, 34, 44, 40); R('#fff', 203, 34, 3, 40); R('#e0b23a', 0, 0, w, 10); });
    cell('TILE', (w, h) => { const C = ['#c8402f', '#e6a326', '#2f7fa3', '#3f8f5a', '#e6ded0', '#7a4a86']; R('#d8d2c4', 0, 0, w, h); for (let y = 0; y < 6; y++) for (let x = 0; x < 6; x++) R(C[Math.floor(r() * 6)], x * 20 + 1, y * 20 + 1, 18, 18); });
    cell('GOAL', (w, h) => { g.clearRect(0, 0, w, h); for (let x = 0; x < w; x += 12) R('#e8e8e4', x, 0, 2, h); for (let y = 0; y < h; y += 12) R('#e8e8e4', 0, y, w, 2); });
    // huruf KUTHA MADIUN NGANGENI dengan sosok pesilat sebagai huruf A, papan arah masjid, larangan belok (foto Street View Juni 2025)
    cell('KUTHA', (w, h) => { g.clearRect(0, 0, w, h); const T = (t, x, y, al) => { g.font = 'italic 900 88px "Arial Black", Arial, sans-serif'; g.textAlign = al; g.textBaseline = 'middle'; for (const [d, k] of [[5, '#6d7072'], [0, '#f1f1ee']]) { g.fillStyle = k; g.fillText(t, x + d, y + d, 240); } }; T('KUTHA M', 268, 66, 'right'); T('DIUN', 385, 66, 'left'); T('NG', 262, 166, 'right'); T('NGENI', 385, 166, 'left');
      line('#1b1d20', 30, [322, 74], [318, 142]); line('#1b1d20', 17, [322, 84], [284, 112], [262, 96]); line('#1b1d20', 17, [326, 84], [364, 104], [388, 86]); line('#1b1d20', 21, [318, 142], [282, 182], [258, 212]); line('#1b1d20', 21, [320, 142], [364, 172], [390, 208]); line('#f1f1ee', 7, [302, 134], [338, 140]); g.fillStyle = '#c8926b'; g.beginPath(); g.arc(323, 44, 18, 0, TAU); g.fill(); g.fillStyle = '#f1f1ee'; g.beginPath(); g.moveTo(300, 40); g.lineTo(328, 4); g.lineTo(346, 40); g.fill(); });
    cell('MASJID', (w, h) => { R('#e6c53a', 0, 0, w, 78); R('#2f8f4e', 0, 78, w, 118); R('#b93a6a', 0, 196, w, 40); text('MASJID', w / 2, 24, 24, '#23603a', w - 10); text('SITI AISYAH', w / 2, 54, 20, '#23603a', w - 10); for (let y = 92; y < 190; y += 13) R('rgba(255,255,255,.65)', 14, y, w - 28 - (y % 3) * 9, 4); });
    cell('ARAH', (w, h) => { g.clearRect(0, 0, w, h); g.fillStyle = '#c3272b'; g.beginPath(); g.moveTo(2, 12); g.lineTo(140, 12); g.lineTo(w - 2, h / 2); g.lineTo(140, h - 12); g.lineTo(2, h - 12); g.fill(); text('400 M', 76, h / 2 + 2, 32, '#fff', 126); });
    cell('BELOK', w => { disc(w, '#c4231d', '#f6f6f2'); line('#17191c', 8, [36, 68], [36, 40], [56, 40]); g.fillStyle = '#17191c'; g.beginPath(); g.moveTo(54, 27); g.lineTo(70, 40); g.lineTo(54, 53); g.fill(); line('#c4231d', 7, [22, 22], [68, 68]); });
    cell('HAZ', (w, h) => { R('#17181b', 0, 0, w, h); g.fillStyle = '#e8b71f'; for (let x = -h; x < w; x += 30) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + h, 0); g.lineTo(x + h + 13, 0); g.lineTo(x + 13, h); g.fill(); } });
  }, false);
}
// tembok batu dengan potongan ubin warna-warni; berulang mendatar
const mosaic = () => canvasTex(512, 256, (g, w, h) => {
  const r = rng(17), C = ['#c8543c', '#d9a23c', '#4a86a0', '#5f9163', '#c9bfae', '#8d5f86', '#b8aa92', '#9c9483']; g.fillStyle = '#6d675d'; g.fillRect(0, 0, w, h);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 13; x++) { const X = x * 40 + (y % 2) * 20, Y = y * 32, q = () => (r() - .5) * 9; for (const o of [0, -w]) { g.fillStyle = C[Math.floor(r() * (y > 5 ? 8 : 7))]; g.beginPath(); g.moveTo(X + o + 3 + q(), Y + 3); g.lineTo(X + o + 37, Y + 3 + q() * .4); g.lineTo(X + o + 38, Y + 28); g.lineTo(X + o + 20 + q(), Y + 30); g.lineTo(X + o + 3, Y + 27); g.fill(); } }
  noise(g, w, h, 5000, 40, 220, r);
});
// bata jingga-cokelat bernat putih seperti gambar Tembok Cina di tembok Jl. A. Yani (foto Sinergia, Agustus 2025)
const brickT = () => canvasTex(512, 256, (g, w, h) => { const r = rng(41); g.fillStyle = '#cdbfae'; g.fillRect(0, 0, w, h); for (let y = 0; y < 10; y++) for (let x = 0; x < 11; x++) { const X = x * 46.55 + (y % 2) * 23.3, v = r(), k = v < .1 ? [62, 56, 58] : [150 + r() * 34, 84 + r() * 24, 54 + r() * 18]; g.fillStyle = `rgb(${k})`; for (const o of [0, -w]) g.fillRect(X + o + 1.5, y * 25.6 + 1.5, 43.5, 22.6); } noise(g, w, h, 5000, 40, 220, r); });
// paving kubus merah, abu-abu, hitam di pintu selatan (foto Street View); satu petak = 3 m
const cubeT = () => canvasTex(512, 512, (g, w, h) => { const r = rng(12), a = w / 7, b = h / 12, K = [[158, 96, 84], [168, 163, 155], [74, 74, 80]]; for (let j = -1; j < 9; j++) for (let i = -1; i < 8; i++) { const X = (i + (j & 1) * .5) * a, Y = j * 1.5 * h / 12 * 1; const C = [X + a / 2, Y + b]; const V = [[X + a / 2, Y], [X + a, Y + b / 2], [X + a, Y + b * 1.5], [X + a / 2, Y + b * 2], [X, Y + b * 1.5], [X, Y + b / 2]]; [[0, 1, 5], [1, 2, 3], [5, 3, 4]].forEach((q, n) => { const P = n === 0 ? [V[0], V[1], C, V[5]] : n === 1 ? [V[1], V[2], V[3], C] : [V[5], C, V[3], V[4]], d = 1; g.fillStyle = `rgb(${K[n].map(v => v * d)})`; g.beginPath(); P.forEach((p, m) => g[m ? 'lineTo' : 'moveTo'](...p)); g.closePath(); g.fill(); g.strokeStyle = 'rgba(40,36,34,.55)'; g.lineWidth = 1.6; g.stroke(); }); } noise(g, w, h, 7000, 60, 220, r); });
const leafT = () => canvasTex(256, 256, (g, w, h) => { const r = rng(52); g.fillStyle = '#4c4c46'; g.fillRect(0, 0, w, h); for (let i = 0; i < 900; i++) { const v = 110 + r() * 145, x = r() * w, y = r() * h, a = r() * TAU, l = 9 + r() * 7; g.fillStyle = `rgb(${v},${v},${v * .92})`; for (const X of [x, x - w, x + w]) for (const Y of [y, y - h, y + h]) { g.beginPath(); g.ellipse(X, Y, l, l * .42, a, 0, TAU); g.fill(); } } });
const stoneT = () => canvasTex(256, 256, (g, w, h) => { const r = rng(29); g.fillStyle = '#5f5b53'; g.fillRect(0, 0, w, h); for (let i = 0; i < 260; i++) { const v = 105 + r() * 60, x = r() * w, y = r() * h, s = 9 + r() * 12; for (const [a, b] of [[0, 0], [-w, 0], [0, -h], [-w, -h]]) { g.fillStyle = `rgb(${v},${v - 5},${v - 13})`; g.beginPath(); for (let k = 0; k < 6; k++) { const t = k / 6 * TAU + i; g[k ? 'lineTo' : 'moveTo'](x + a + s + Math.cos(t) * s * .8, y + b + s + Math.sin(t) * s * .65); } g.fill(); } } noise(g, w, h, 3000, 40, 200, r); });
const plazaT = () => canvasTex(512, 512, (g, w, h) => { const r = rng(8), C = ['#e9e7df', '#cfd9da', '#9cc0c4', '#e9e7df', '#5f97a8', '#dfe3df']; for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) for (const k of [0, 1]) { g.fillStyle = C[Math.floor(r() * 6)]; const X = x * 64, Y = y * 64; g.beginPath(); g.moveTo(X + (k ? 64 : 0), Y + (k ? 64 : 0)); g.lineTo(X + 64, Y); g.lineTo(X, Y + 64); g.fill(); } noise(g, w, h, 6000, 80, 230, r); });

/* ---------- pembangunan ---------- */
export function buildBantaran(map, group, P, { lite, roadDist, mats }) {
  const bare = map.bare = [], round = (x, z, q, n = 16) => bare.push(Array.from({ length: n }, (_, i) => [x + Math.cos(i / n * TAU) * q, z + Math.sin(i / n * TAU) * q]).flat());
  const extra = [], sectors = [], r = rng(63), c = h => rgb(h), WW = c('#ffffff'), seg = n => lite ? Math.max(6, Math.round(n * .6)) : n;
  const pic = picture(lite), matte = weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .74 })), cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .8, side: THREE.DoubleSide });
  const pm = new THREE.MeshStandardMaterial({ map: pic, vertexColors: true, roughness: .6, alphaTest: .4, side: THREE.DoubleSide });
  const sector = (x, z, rad, k = 0) => { const g = new THREE.Group(); group.add(g); sectors.push({ g, x, z, rad, far: FAR[lite ? 'lo' : 'hi'][k] }); return { s: new Shape(), t: new Shape(), p: new GeoBuf(true), add(b, m, cast = true) { if (!b.i.length) return; const o = new THREE.Mesh(b.build(), m); o.castShadow = cast; o.receiveShadow = true; g.add(o); }, done(cast = true) { this.add(this.s, matte, cast); this.add(this.t, cloth, cast); this.add(this.p, pm, false); } }; };
  const taken = [], circle = (x, z, q) => { extra.push({ circle: [x, z, q] }); taken.push([x, z, q]); }, poly = p => extra.push({ poly: p });
  const quad = (f, u0, u1, v0, v1) => [...f(u0, v0), ...f(u1, v0), ...f(u1, v1), ...f(u0, v1)], hold = (x, z, q) => taken.push([x, z, q]);
  const inHut = (x, z, d) => P.huts.some(b => { const q = pairs(b.p), xs = q.map(v => v[0]), zs = q.map(v => v[1]); return x > Math.min(...xs) - d && x < Math.max(...xs) + d && z > Math.min(...zs) - d && z < Math.max(...zs) + d; });
  const ok = (x, z, d) => roadDist(x, z) > d && pointInPoly(x, z, P.park) && !inHut(x, z, d) && !taken.some(q => Math.hypot(q[0] - x, q[1] - z) < q[2] + d);
  // gambar tegak selebar w dengan alas di (x, y0, z), menghadap n
  const show = (b, k, x, z, y0, y1, w, n, col = WW) => { const l = Math.hypot(...n), rx = n[1] / l * w / 2, rz = -n[0] / l * w / 2, [cx, cy, cw, ch] = CELL[k], U = [(cx + 1) / 1024, (cx + cw - 1) / 1024], V = [1 - (cy + ch - 1) / AH, 1 - (cy + 1) / AH]; b.face([[x - rx, y0, z - rz], [x + rx, y0, z + rz], [x + rx, y1, z + rz], [x - rx, y1, z - rz]], [n[0] / l, 0, n[1] / l], [[U[0], V[0]], [U[1], V[0]], [U[1], V[1]], [U[0], V[1]]], col); };
  const lay = (b, k, f, u0, u1, v0, v1, y) => { const [cx, cy, cw, ch] = CELL[k], U = [cx / 1024, (cx + cw) / 1024], V = [1 - (cy + ch) / AH, 1 - cy / AH], q = (u, v) => { const a = f(u, v); return [a[0], y, a[1]]; }; b.face([q(u0, v0), q(u1, v0), q(u1, v1), q(u0, v1)], [0, 1, 0], [[U[0], V[0]], [U[1], V[0]], [U[1], V[1]], [U[0], V[1]]], WW); };
  const pole = (s, x, z, y0, y1, q, k, n = 6) => s.limb([x, y0, z], [x, y1, z], q, q, n, k);
  // titik tiap st meter sepanjang jalan: [x, z, ux, uz, jarak]
  const along = (p, st, from = 0) => { const q = pairs(p), o = []; let left = from, acc = 0; for (let i = 0; i < q.length - 1; i++) { const dx = q[i + 1][0] - q[i][0], dz = q[i + 1][1] - q[i][1], L = Math.hypot(dx, dz); if (L < .01) continue; for (; left < L; left += st) o.push([q[i][0] + dx * left / L, q[i][1] + dz * left / L, dx / L, dz / L, acc + left]); left -= L; acc += L; } return o; };
  const Ye = c('#e2ab22'), Bk = c('#232528'), white = c('#ece9e1'), steel = c('#8d9296'), wood = c('#7b4c2c'), leaf = c('#4a7a30'), leaf2 = c('#6c9a3b'), red = c('#c23127'), org = c('#e0742a'), conc = c('#aaa69b'), terra = c('#a94a30');

  /* ===== marka, kanstin kuning-hitam, penyeberangan ===== */
  {
    const mk = new GeoBuf(true), y = .036, W = c('#e9e9e4');
    for (const R of [P.cfd, P.loop]) { for (const e of [-1, 1]) ribbon(mk, R.p, e * (R.w / 2 - .4) - .05, e * (R.w / 2 - .4) + .05, y, .1); for (const [x, z, ux, uz] of along(R.p, 7, 2)) if (roadDist(x, z) > -R.w / 2 - .2) ribbon(mk, [x, z, x + ux * 2.6, z + uz * 2.6], -.06, .06, y, .1); }
    for (const [x, z, a, w] of [[-207, -594.8, 0, 9], [-229.5, -595.1, 0, 9], [-150, -594.1, 0, 9], [-219, -623.3, .2, 6]]) { const f = frame(x, z, a); for (let v = -w / 2 + .5; v < w / 2 - .3; v += .95) { const q = (u, t) => { const o = f(u, t); return [o[0], y + .002, o[1]]; }; mk.face([q(-1.5, v), q(1.5, v), q(1.5, v + .5), q(-1.5, v + .5)], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], W); } }
    const m = new THREE.Mesh(mk.build(), new THREE.MeshStandardMaterial({ color: 0xe9e9e4, roughness: .7 })); m.receiveShadow = true; group.add(m);
    const st = lite ? 1.6 : 1, parts = [sector(-270, -606, 60), sector(-175, -606, 60), sector(-80, -600, 60)];
    for (const R of [P.cfd, P.loop]) along(R.p, st, st / 2).forEach(([x, z, ux, uz], i) => { for (const e of [-1, 1]) { const o = R.w / 2 + .1, X = x - uz * e * o, Z = z + ux * e * o; if (roadDist(X - uz * e * .1, Z + ux * e * .1) < .1) continue; parts[X < -222 ? 0 : X < -128 ? 1 : 2].s.bx(frame(X, Z, Math.atan2(uz, ux)), -st / 2, st / 2, -.09, .09, 0, .14, i % 2 ? Ye : Bk); } });
    parts.forEach(q => q.done(false));
  }

  /* ===== pelataran bulat dan menara tiang warna-warni (foto) ===== */
  {
    const [x, z, R] = PLAZA, S = sector(x, z, 12), s = S.s, d = new GeoBuf(true), n = 40; hold(x, z, R + .6); round(x, z, R + .3, 28);
    const o = d.vert(x, .05, z, 0, 1, 0, .5, .5, WW); for (let i = 0; i <= n; i++) { const a = i / n * TAU; d.vert(x + Math.cos(a) * R, .05, z + Math.sin(a) * R, 0, 1, 0, .5 + Math.cos(a) * .5, .5 + Math.sin(a) * .5, WW); if (i) d.tri(o, o + i + 1, o + i); }
    S.add(d, wetRoad(new THREE.MeshStandardMaterial({ map: plazaT(), vertexColors: true, roughness: .8 }), { puddle: .5, detail: 0, mask: !lite }), false);
    s.turn(x, z, [[R + .28, 0], [R + .28, .12], [R, .12], [R, .05]], n, i => i % 2 ? org : white);
    const col = [red, org, Ye];
    s.turn(x, z, [[2.2, .05], [2.2, .3], [1.9, .34], [0, .34]], seg(20), conc);
    for (let k = 0; k < 6; k++) { const a = k * TAU / 6, C = Math.cos(a), D = Math.sin(a); for (const e of [-.16, .16]) { const X = x + C * 1.35 - D * e, Z = z + D * 1.35 + C * e; s.limb([X, .3, Z], [x + C * 1.12 - D * e, 8.4 + (k % 2) * .6, z + D * 1.12 + C * e], .11, .11, seg(8), col[(k + (e > 0 ? 1 : 0)) % 3], false); } s.limb([x + C * 1.12, 7.9, z + D * 1.12], [x + C * .12, 11.4, z + D * .12], .09, .07, 6, col[k % 3]); { const h = x + C * 1.5, j = z + D * 1.5; s.ball([h, 8.3, j], .2, 8, 5, steel); } }
    for (const y of [2.6, 5.2, 7.8]) for (let k = 0; k < 6; k++) { const a = k * TAU / 6, b = a + TAU / 6, q = 1.33 - y * .025; s.limb([x + Math.cos(a) * q, y, z + Math.sin(a) * q], [x + Math.cos(b) * q, y, z + Math.sin(b) * q], .05, .05, 5, k % 2 ? Ye : red); }
    pole(s, x, z, 11.2, 13.4, .035, steel); circle(x, z, 2.2); S.done();
  }

  const tileM = weather(new THREE.MeshStandardMaterial({ map: mosaic(), vertexColors: true, roughness: .8 })); let gm, soilM;
  /* ===== tanggul bertembok mozaik di sisi Jl. A. Yani, tangga, motor parkir di atasnya (foto) ===== */
  {
    const { x0, x1, z, top, foot, h } = TANGGUL, wall = new GeoBuf(true), grass = new GeoBuf(true), S = sector((x0 + x1) / 2, z, (x1 - x0) / 2), s = S.s, step = 4;
    for (let x = x0; x < x1; x += step) { const e = Math.min(x1, x + step); wall.face([[x, 0, z], [e, 0, z], [e, h, z], [x, h, z]], [0, 0, -1], [[-x / 5, 0], [-e / 5, 0], [-e / 5, 1.3], [-x / 5, 1.3]], WW); grass.face([[x, h, z], [e, h, z], [e, h, top], [x, h, top]], [0, 1, 0], [[x / 4, 0], [e / 4, 0], [e / 4, 1], [x / 4, 1]], c('#8f8a7e')); const L = Math.hypot(h, foot - top); grass.face([[x, h, top], [e, h, top], [e, .01, foot], [x, .01, foot]], [0, (foot - top) / L, h / L], [[x / 4, 0], [e / 4, 0], [e / 4, 1], [x / 4, 1]], c('#6c8a45')); }
    for (const [x, n] of [[x0, -1], [x1, 1]]) wall.face([[x, 0, z], [x, h, z], [x, h, top], [x, 0, foot]], [n, 0, 0], [[0, 0], [0, 1.3], [.9, 1.3], [1.8, 0]], WW);
    gm = canvasTex(128, 128, (g, w, t) => { g.fillStyle = '#c9c9c4'; g.fillRect(0, 0, w, t); noise(g, w, t, 3000, 90, 255, rng(4)); });
    S.add(wall, tileM); S.add(grass, soilM = new THREE.MeshStandardMaterial({ map: gm, vertexColors: true, roughness: 1 }), false);
    s.bx((u, v) => [u, v], x0, x1, z - .12, z + .22, h, h + .12, conc); poly([x0, z, x1, z, x1, foot, x0, foot]); bare.push([x0, z, x1, z, x1, foot, x0, foot]);
    for (const y of [h + .55, h + 1]) s.limb([x0, y, z + .1], [x1, y, z + .1], .035, .035, 5, y > h + .8 ? Ye : c('#cfcac0')); for (let x = x0, i = 0; x <= x1; x += 2.3, i++) pole(s, x, z + .1, h, h + 1.02, .045, i % 2 ? Ye : Bk, 5);
    // tangga beton dengan pegangan kuning-hitam
    for (const x of [-168, -96]) { for (let k = 0; k < 11; k++) s.bx((u, v) => [u, v], x - 1.6, x + 1.6, z - 3.1 + k * .28, z, k * h / 11, (k + 1) * h / 11, k % 2 ? c('#c06a55') : c('#c9a489')); for (const e of [-1.7, 1.7]) { s.limb([x + e, 1, z - 3.1], [x + e, h + 1, z], .04, .04, 5, Ye); for (const [q, y] of [[-3.1, 0], [-1.5, h * .5], [0, h]]) pole(s, x + e, z + q, y, y + 1, .045, Bk, 5); } poly([x - 1.7, z - 3.15, x + 1.7, z - 3.15, x + 1.7, z, x - 1.7, z]); hold(x, z - 1.5, 3); }
    // motor parkir berjajar
    const mc = ['#1f2226', '#a82620', '#e6e6e2', '#25406f', '#3a3d42']; for (let x = x0 + 5; x < x1 - 5; x += lite ? 1.9 : 1.05) { if (Math.abs(x + 168) < 3 || Math.abs(x + 96) < 3 || r() < .22) continue; motor(s, x, h, z + 1.9, 1.5 + (r() - .5) * .2, c(mc[Math.floor(r() * 5)])); }
    S.done();
    // papan huruf jingga di atas alas warna-warni
    const Q = sector(-196, -587, 9), q = Q.s, bz = z - .9; q.bx((u, v) => [u, v], -207, -193, bz - .35, bz + .35, 0, .7, c('#4a86a0')); for (let i = 0; i < 7; i++) q.bx((u, v) => [u, v], -207 + i * 2, -206 + i * 2, bz - .37, bz + .37, 0, .72, [red, Ye, leaf2][i % 3]); show(Q.p, 'TLL', -200, bz - .1, .85, 2.3, 13, [0, -1]); for (const x of [-206, -200, -194]) pole(q, x, bz, .7, 2.2, .05, Bk); poly([-207, bz - .4, -193, bz - .4, -193, bz + .4, -207, bz + .4]); for (let x = -206; x < -192; x += 3) hold(x, bz, 1.6); Q.done();
  }
  function motor(s, x, y, z, a, k) { const f = frame(x, z, a), q = (u, v, h) => { const e = f(u, v); return [e[0], y + h, e[1]]; }; for (const u of [-.6, .6]) s.turn(...f(u, 0), [[0, .02], [.05, .1], [.05, .5], [0, .56]], 5, Bk, null, 1, y); s.limb(q(-.75, 0, .72), q(.1, 0, .7), .13, .12, 5, Bk); s.limb(q(-.6, 0, .5), q(.5, 0, .45), .13, .14, 5, k); s.limb(q(.35, 0, .4), q(.52, 0, 1), .12, .07, 5, k); s.limb(q(.45, -.3, 1), q(.45, .3, 1), .025, .025, 4, steel); }

  /* ===== jalan masuk dari tikungan Jl. A. Yani: naik melewati tembok lalu turun ke car free day. Tembok di
     kiri-kanan: MadiunToday 29 Juli 2025 menulis tepi jalan masuknya dibuat menyerupai Tembok Cina; belum ada fotonya, jadi warna
     batanya mengikuti mural di Jl. A. Yani. Tinggi dan panjang tanjakannya perkiraan ===== */
  const yani = map.roads.find(q => q.n === 'Jalan Jenderal Achmad Yani' && q.p[0] < -300);
  const toYani = (x, z) => { let d = 1e9, b = null; const p = yani.p; for (let i = 0; i < p.length - 2; i += 2) { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], t = Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / (dx * dx + dz * dz))), X = p[i] + dx * t, Z = p[i + 1] + dz * t, e = Math.hypot(x - X, z - Z); if (e < d) { d = e; b = [(X - x) / (e || 1), (Z - z) / (e || 1)]; } } return [d, b]; };
  // tembok berlapis mozaik di kedua muka, mengikuti titik-titik p: [x, z, tinggi]
  const wallRun = (p, W, s, { hazard, u0 = 0 } = {}) => { let D = u0; for (let i = 0; i < p.length - 1; i++) { const [a, b] = [p[i], p[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < .05) continue; const nx = -(b[1] - a[1]) / L, nz = (b[0] - a[0]) / L, q = (v, e, y) => [v[0] + nx * e * .18, y, v[1] + nz * e * .18];
    for (const e of [-1, 1]) wall2(W, q(a, e, 0), q(b, e, 0), 0, 0, a[2], b[2], [nx * e, 0, nz * e], D, L);
    s.flat([q(a, -1.35, a[2]), q(b, -1.35, b[2]), q(b, 1.35, b[2]), q(a, 1.35, a[2])], [0, 1, 0], conc); for (const e of [-1, 1]) s.flat([q(a, e * 1.35, a[2] - .14), q(b, e * 1.35, b[2] - .14), q(b, e * 1.35, b[2]), q(a, e * 1.35, a[2])], [nx * e, 0, nz * e], conc);
    poly([a[0] - nx * .2, a[1] - nz * .2, b[0] - nx * .2, b[1] - nz * .2, b[0] + nx * .2, b[1] + nz * .2, a[0] + nx * .2, a[1] + nz * .2]); hold((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, L / 2 + .3); D += L; } return D; };
  const wall2 = (W, a, b, ya, yb, Ya, Yb, n, D, L) => W.face([[a[0], ya, a[2]], [b[0], yb, b[2]], [b[0], Yb, b[2]], [a[0], Ya, a[2]]], n, [[D / 5, ya / 2.47], [(D + L) / 5, yb / 2.47], [(D + L) / 5, Yb / 2.47], [D / 5, Ya / 2.47]], WW);
  const leftWall = [];
  {
    const S = sector(-256, -570, 46), s = S.s, W = new GeoBuf(true), soil = new GeoBuf(true), road = new GeoBuf(), line = new GeoBuf(), Br = new GeoBuf(true), raw = along(P.ramp.p, 1.2), n = raw.length;
    const pt = raw.map((q, i) => { const a = raw[Math.max(0, i - 2)], b = raw[Math.min(n - 1, i + 2)], L = Math.hypot(b[0] - a[0], b[1] - a[1]); return { x: q[0], z: q[1], ux: (b[0] - a[0]) / L, uz: (b[1] - a[1]) / L, s: q[4], h: rampRise(q[4]) }; }), off = (q, o) => [q.x - q.uz * o, q.z + q.ux * o], P3 = (q, o, y) => { const e = off(q, o); return [e[0], y, e[1]]; };
    // balok tembok bata: muka dalam a-b, muka luar c-d, dari tinggi y0 ke y1 di kedua ujung
    const block = (a, b, c, d, y0, y1, D) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || .01, w = Math.hypot(c[0] - a[0], c[1] - a[1]) || .01, n = [(c[0] - a[0]) / w, 0, (c[1] - a[1]) / w], t = [(b[0] - a[0]) / L, 0, (b[1] - a[1]) / L], V = (p, y) => [p[0], y, p[1]], m = v => v.map(q => -q); wall2(Br, V(a), V(b), y0[0], y0[1], y1[0], y1[1], m(n), D, L); wall2(Br, V(c), V(d), y0[0], y0[1], y1[0], y1[1], n, D, L); wall2(Br, V(a), V(c), y0[0], y0[0], y1[0], y1[0], m(t), 0, w); wall2(Br, V(b), V(d), y0[1], y0[1], y1[1], y1[1], t, 0, w); Br.face([V(a, y1[0]), V(b, y1[1]), V(d, y1[1]), V(c, y1[0])], [0, 1, 0], [[0, .01], [L / 5, .01], [L / 5, .07], [0, .07]], c4); }, c4 = c('#d8c6b4');
    const RIGHT = [];
    for (let i = 0; i < n - 1; i++) {
      const a = pt[i], b = pt[i + 1], L = Math.hypot(b.x - a.x, b.z - a.z), y = q => q.h + (q.s > 107 ? .0275 : .031), up = (B, o0, o1, dy, k) => B.face([P3(a, o0, y(a) + dy), P3(b, o0, y(b) + dy), P3(b, o1, y(b) + dy), P3(a, o1, y(a) + dy)], [0, 1, 0], [[a.s * k, o0 * k], [b.s * k, o0 * k], [b.s * k, o1 * k], [a.s * k, o1 * k]]);
      up(road, -2.95, 2.95, 0, 1 / 7); if (a.s > 13 && a.s < 104) for (const e of [-1, 1]) up(line, e * 2.45 - .05, e * 2.45 + .05, .008, .1);
      const l = [-a.uz, 0, a.ux];
      if (a.s > 12 && a.s < 104) {                                      // sisi kiri: tembok taman, muka dalamnya bata bergerigi
        const top = q => q.s < CREST ? Math.max(WALL_H, q.h + .95) : q.h + .95; leftWall.push([...off(a, -3.13), top(a)]); if (b.s >= 104) leftWall.push([...off(b, -3.13), top(b)]);
        const A = P3(a, -2.92, 0), B = P3(b, -2.92, 0); wall2(Br, A, B, a.h, b.h, top(a), top(b), l, a.s, L); if (a.s >= CREST) wall2(Br, P3(a, -3.34, 0), P3(b, -3.34, 0), 0, 0, top(a), top(b), l.map(v => -v), a.s, L);
        if (i % 2) block(off(a, -2.95), off(b, -2.95), off(a, -3.31), off(b, -3.31), [top(a), top(b)], [top(a) + .45, top(b) + .45], a.s);      // gigi tembok
      }
      if (a.s > 9 && a.s < 99) RIGHT.push({ I: off(a, 2.98), lo: a.h, hi: a.s < CREST ? a.h : WALL_H });
    }
    leftWall.unshift([-293.6, -543.5, WALL_H]);
    RIGHT.push({ I: [-223.6, -583.2], lo: 0, hi: WALL_H }, { I: [-219.2, -584.4], lo: 0, hi: WALL_H }, { I: [TANGGUL.x0, TANGGUL.z], lo: 0, hi: WALL_H });
    // sisi kanan: tanah melandai ke Jl. A. Yani; sesudah puncak menjadi tanggul setinggi tembok
    let D = 0; const sec = RIGHT.map(q => { const [d, v] = toYani(...q.I), g = Math.max(0, Math.min(9, d - 9.4)); return { ...q, d, v, g, T: [q.I[0] + v[0] * g * .5, q.I[1] + v[1] * g * .5], O: [q.I[0] + v[0] * g, q.I[1] + v[1] * g] }; });
    for (let i = 0; i < sec.length - 1; i++) { const a = sec[i], b = sec[i + 1], L = Math.hypot(b.I[0] - a.I[0], b.I[1] - a.I[1]), nx = (b.I[1] - a.I[1]) / L, nz = -(b.I[0] - a.I[0]) / L, V3 = (p, y) => [p[0], y, p[1]];
      if (Math.max(a.hi - a.lo, b.hi - b.lo) > .02) wall2(W, V3(a.I), V3(b.I), a.lo, b.lo, a.hi, b.hi, [nx, 0, nz], D, L);
      if (Math.min(a.g, b.g) < .4) { if (Math.max(a.hi, b.hi) > .05) wall2(W, V3(a.I), V3(b.I), 0, 0, a.hi, b.hi, [-nx, 0, -nz], D, L); }
      else { const uv = [[0, 0], [L / 4, 0], [L / 4, 1], [0, 1]]; soil.face([V3(a.I, a.hi), V3(b.I, b.hi), V3(b.T, b.hi), V3(a.T, a.hi)], [0, 1, 0], uv, c('#8f8a7e')); soil.face([V3(a.T, a.hi), V3(b.T, b.hi), V3(b.O, .012), V3(a.O, .012)], [a.v[0] * .5, .86, a.v[1] * .5], uv, c('#6c8a45')); bare.push([...a.I, ...b.I, ...b.O, ...a.O]); }
      if (Math.max(a.hi, b.hi) > .4) { const e = Math.max(.3, Math.min(a.g, b.g)); poly([...a.I, ...b.I, b.I[0] + b.v[0] * e, b.I[1] + b.v[1] * e, a.I[0] + a.v[0] * e, a.I[1] + a.v[1] * e]); for (const k of [.5, 1]) if (a.g > 1) hold(a.I[0] + a.v[0] * a.g * k * .8, a.I[1] + a.v[1] * a.g * k * .8, 1.9);
}
      if (a.d > 9.1 && b.d > 9.1) { const o = p => [p.I[0] + nx * -.36, p.I[1] + nz * -.36], hi = [a.hi, b.hi], up = [a.hi + .95, b.hi + .95]; block(a.I, b.I, o(a), o(b), hi, up, D); if (i % 2) block(a.I, b.I, o(a), o(b), up, up.map(v => v + .45), D); poly([...a.I, ...b.I, ...o(b), ...o(a)]); }
      D += L; }
    wallRun(leftWall, W, s); S.add(Br, weather(new THREE.MeshStandardMaterial({ map: brickT(), vertexColors: true, roughness: .85 }))); S.add(W, tileM); S.add(soil, soilM, false); S.add(road, mats.asphalt, false); S.add(line, mats.mark, false); S.done();
  }

  /* ===== tepi sungai ===== */
  {
    // yang tidak boleh dilewati sepeda: garis air di sisi taman
    for (let i = 0; i < NEAR.length - 1; i++) { const [a, b] = [NEAR[i], NEAR[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), f = frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0])); if (i) poly(quad(f, -L / 2, L / 2, -.25, .25)); }
    // lereng batu dan undakan beton tempat duduk-duduk
    const S = sector(-365, -95, 72), s = S.s, st = new GeoBuf(true), edge = NEAR.slice(2, 8), in_ = along(P.river.p, 6).filter(q => q[4] < 116).map(([x, z, ux, uz]) => [x + uz * 3.4, z - ux * 3.4]);
    const stone = [...edge, ...in_.reverse()].flat(); bare.push(stone); polyFill(st, stone, .021, 1 / 3.2); S.add(st, new THREE.MeshStandardMaterial({ map: stoneT(), vertexColors: true, roughness: .95 }), false);
    for (let i = 0; i < edge.length - 1; i++) { const [a, b] = [edge[i], edge[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), f = frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0])), e = f(0, 1), sg = pointInPoly(...e, P.park) ? 1 : -1; for (const [v, h, k] of [[.35, .42, conc], [1.1, .22, c('#989387')]]) s.bx((u, w) => f(u, w * sg), -L / 2, L / 2, v - .35, v + .4, 0, h, k); poly(quad((u, w) => f(u, w * sg), -L / 2, L / 2, 0, 1.45)); for (let u = -L / 2 + 3; u < L / 2 - 2; u += 5 + r() * 6) { const q = f(u, sg * .55); sitter(s, q[0], .42, q[1], Math.atan2(-(f(0, -sg)[1] - f(0, 0)[1]), f(0, -sg)[0] - f(0, 0)[0])); } }
    // bendung kecil
    const w = [[-401.8, -58.4], [-405.6, -61.2], [-417, -46.3], [-460.5, -79.4], [-448.7, -94.8]]; for (let i = 0; i < w.length - 1; i++) { const [a, b] = [w[i], w[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]); s.bx(frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0])), -L / 2, L / 2, -.6, .6, 0, .45, c('#c9c6bc')); }
    S.done();
    // pagar pipa warna-warni bertiang beton kuning-hitam di sepanjang jalan penghubung
    const pipe = ['#4aa84f', '#3c79c4', '#d9c23a', '#d8d4ca', '#c9604f'].map(c), pts = along(P.main.p, 2.4, 10).map(([x, z, ux, uz, d]) => { const sg = 1; return [x + uz * 3.9 * sg, z - ux * 3.9 * sg, d]; });
    for (let k = 0; k < pts.length - 1; k += 48) { const part = pts.slice(k, k + 49), mid = part[Math.floor(part.length / 2)], Q = sector(mid[0], mid[1], 62); part.forEach((a, i) => { const good = q => roadDist(q[0], q[1]) > .6 && !inHut(q[0], q[1], .5); if (!good(a)) return; Q.s.bx(frame(a[0], a[1], 0), -.1, .1, -.1, .1, 0, .5, Ye); Q.s.bx(frame(a[0], a[1], 0), -.1, .1, -.1, .1, .5, 1.02, Bk); circle(a[0], a[1], .14); const b = part[i + 1]; if (!b || !good(b)) return; for (const [y, o] of [[.45, 0], [.85, 2]]) Q.s.limb([a[0], y, a[1]], [b[0], y, b[1]], .035, .035, 5, pipe[(i + k + o) % 5]); const f = frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0])); extra.push({ poly: quad(f, -1.2, 1.2, -.05, .05) }); }); Q.done(); }
    // tembok mozaik di sepanjang Jl. A. Yani, dari jalan masuk di tikungan sampai dekat pintu selatan (keterangan pemilik proyek)
    let part = [], u0 = 0; const flush = () => { if (part.length > 1) { const m = part[Math.floor(part.length / 2)], Q = sector(m[0], m[1], 64), W = new GeoBuf(true); u0 = wallRun(part, W, Q.s, { u0 }); Q.add(W, tileM); Q.done(); } part = part.slice(-1); }, gaps = [];
    part.push([...urip(190.6, -14.2), WALL_H]);
    for (const [x, z, ux, uz] of along(yani.p, 3)) { if (z < -538) break; const q = [x + uz * 9.7, z - ux * 9.7]; if (roadDist(...q) < (z > 0 ? 2.4 : .3) || inHut(...q, .3)) { if (z < 0) { gaps.push(q); flush(); part = []; } continue; } part.push([...q, WALL_H]); if (part.length > 36) flush(); }
    part.push([-293.6, -543.5, WALL_H]); flush(); extra.gaps = gaps;
  }
  // orang duduk dan penjual: sosok sederhana tanpa wajah
  function person(s, x, y, z, a, top, h = 1.55, low = c('#3a3d44')) { const k = Math.floor(r() * 5), n = lite ? 5 : 7, skin = c('#a87755'), sc = h / 1.55; s.turn(x, z, [[.15 * sc, 0], [.17 * sc, .75 * sc]], n, low, null, 1, y); s.turn(x, z, [[.18 * sc, .72 * sc], [.2 * sc, 1 * sc], [.17 * sc, 1.24 * sc], [.06, 1.33 * sc]], n, top, null, 1, y); const f = frame(x, z, -a); for (const e of [-1, 1]) { const p = f(.02, e * .2 * sc), q = f(.26 * sc, e * .17 * sc); s.limb([p[0], y + 1.2 * sc, p[1]], [q[0], y + .92 * sc, q[1]], .05, .04, 4, top); } s.ball([x, y + 1.45 * sc, z], .105, n, 5, skin); if (k < 3) { const q = f(-.03, 0); s.turn(q[0], q[1], [[.2, 1.18 * sc], [.14, 1.34 * sc], [.135, 1.48 * sc], [.08, 1.59 * sc], [0, 1.61 * sc]], n, c(['#e6dccb', '#c98f97', '#30384d'][k]), null, 1, y); } else { const q = f(-.015, 0); s.ball([q[0], y + 1.485 * sc, q[1]], .112, n, 4, c('#1a1613')); } }
  function sitter(s, x, y, z, a) { const top = c(['#e9e6dd', '#2f4f7d', '#7c2f33', '#c8a24a', '#a9c1d6', '#8a5a86'][Math.floor(r() * 6)]), f = frame(x, z, -a), low = c('#33363d'); for (const e of [-.09, .09]) { const p = f(0, e), q = f(.42, e), t = f(.46, e); s.limb([p[0], y + .1, p[1]], [q[0], y + .12, q[1]], .08, .07, 5, low); s.limb([q[0], y + .12, q[1]], [t[0], Math.max(.02, y - .32), t[1]], .06, .05, 5, low); } s.turn(x, z, [[.17, 0], [.19, .3], [.16, .52], [.05, .6]], 6, top, null, 1, y); s.ball([x, y + .73, z], .105, 6, 5, c('#a87755')); s.turn(...f(-.03, 0), [[.17, .5], [.14, .68], [.09, 1.3], [0, .87]], 6, c(['#c98f97', '#30384d', '#1a1613', '#86a08a'][Math.floor(r() * 4)]), null, 1, y); }

  /* ===== pintu selatan di Jl. Kolonel Marhadi (foto Street View Juni 2025): mulut lebar berpaving kubus, bak tanaman bata merah,
     undakan ke meja berpayung, lampu hias, huruf KUTHA MADIUN NGANGENI. Ukurannya ditaksir dari foto ===== */
  {
    const S = sector(...urip(155, -22), 48), s = S.s, U = urip, A0 = U(0, 0), A1 = U(0, 1), N = [A1[0] - A0[0], A1[1] - A0[1]], brick = c('#9c4636'), brick2 = c('#b25844'), W3 = (u, v, y) => { const q = U(u, v); return [q[0], y, q[1]]; };
    const bar = (u0, u1, v0, v1, y0, y1, k) => { const n = Math.max(1, Math.round((u1 - u0) / 2.4)), d = (u1 - u0) / n; for (let i = 0; i < n; i++) s.bx(U, u0 + i * d, u0 + (i + 1) * d, v0, v1, y0, y1, k); }, solid = (u0, u1, v0, v1) => poly(quad(U, u0, u1, v0, v1)), flat = (u0, u1, v0, v1, y, k) => s.flat([W3(u0, v0, y), W3(u1, v0, y), W3(u1, v1, y), W3(u0, v1, y)], [0, 1, 0], k);
    // lantai paving, jalur beton di tepi aspal, garis tepi kuning-hitam
    const P0 = spot(MOUTH), pv = new GeoBuf(true); polyFill(pv, P0, .036, 1 / 3); S.add(pv, wetRoad(new THREE.MeshStandardMaterial({ map: cubeT(), vertexColors: true, roughness: .88 }), { puddle: .35, detail: 0, mask: !lite }), false); bare.push(P0);
    for (let u = 122; u < 157; u += 2.5) flat(u, Math.min(157, u + 2.5), -8.55, -6.72, .04, c('#c2c0b8'));
    const edge = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.round(L / .6), p = U(...a), q = U(...b), f = frame(p[0], p[1], Math.atan2(q[1] - p[1], q[0] - p[0])); for (let i = 0; i < n; i++) s.bx(f, i * L / n, (i + 1) * L / n, -.09, .09, .02, .055, i % 2 ? Ye : Bk); }; edge([122, -8.62], [157, -8.62]); MOUTH.forEach((a, i) => { if (i) edge(a, MOUTH[(i + 1) % MOUTH.length]); });
    for (const [u, v, q] of [[130, -10, 4], [137, -12, 5.5], [145, -14, 7], [152.5, -14, 6], [147, -24, 6.5], [156, -25, 6], [153, -36, 7], [157, -42, 4]]) hold(...U(u, v), q);
    // tonggak pemisah masuk-keluar
    { const q = U(149.8, -11.2); for (let i = 0; i < 5; i++) pole(s, ...q, i * .28, (i + 1) * .28, .075, [Bk, Ye, Bk, white, Ye][i], 8); s.bx(frame(...q, .22), -.2, .2, -.2, .2, 0, .08, conc); for (const [e, k] of [[-.28, 'R2'], [.28, 'R0']]) { const p = U(149.8 + e, -11.1); show(S.p, k, p[0], p[1], 1.35, 1.87, .52, N); } circle(...q, .2); }
    // pulau pohon di tengah pelataran
    for (const [a, b] of [[-1, -1], [1, 1]]) { bar(157.2 - 1.1, 157.2 + 1.1, -27 + a * 1.1 - .1, -27 + a * 1.1 + .1, 0, .2, Ye); s.bx(U, 157.2 + b * 1.1 - .1, 157.2 + b * 1.1 + .1, -28, -26, 0, .2, Bk); } solid(156.1, 158.3, -28.1, -25.9);
    // motor parkir di sisi sungai
    { const mc = ['#1f2226', '#a82620', '#e6e6e2', '#25406f', '#3a3d42']; for (let k = 0; k < 7; k++) { const q = U(142.2 + k * .46, -26.6 - k * 1.05); motor(s, q[0], 0, q[1], .45, c(mc[k % 5])); } const a = U(142.2, -26.2), b = U(145, -33.3); poly([a[0] - .7, a[1] - .3, a[0] + .7, a[1] + .3, b[0] + .7, b[1] + .3, b[0] - .7, b[1] - .3]); }
    // tonggak kuning-hitam berpipa di tepi sungai
    { const [a, b] = [NEAR[1], NEAR[2]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), f = frame(a[0], a[1], Math.atan2(b[1] - a[1], b[0] - a[0])); for (let u = 16; u < L - 1; u += 2.4) { const p = f(u, 1.5), q = f(u + 2.4, 1.5); s.bx(frame(...p, 0), -.1, .1, -.1, .1, 0, .6, Ye); s.bx(frame(...p, 0), -.1, .1, -.1, .1, .6, .9, Bk); if (u + 2.4 < L - 1) s.limb([p[0], .7, p[1]], [q[0], .7, q[1]], .035, .035, 5, Ye); } }
    // pilar batu di sudut kanan
    s.bx(U, 157.4, 158.2, -10.4, -9.6, 0, 2, c('#77787a')); s.bx(U, 157.32, 158.28, -10.48, -9.52, 2, 2.75, c('#e4dcc4')); for (const y of [2.18, 2.42]) s.bx(U, 157.28, 158.32, -10.52, -9.48, y, y + .07, c('#8d8878')); s.bx(U, 157.2, 158.4, -10.6, -9.4, 2.75, 2.88, white);
    // ubin trotoar merah, abu-abu, krem
    { const rd = c('#93392d'), gy = c('#7f868a'), cr = c('#d9cdb4'); for (let u = 157.2; u < 189; u += 3.2) { const e = Math.min(189, u + 3.2), m = Math.min(e, u + .8); flat(u, m, -9.35, -6.98, .03, cr); if (e - m < 1) continue; flat(m, e, -7.4, -6.98, .03, rd); flat(m, e, -9.35, -8.93, .03, rd); flat(m, m + .4, -8.93, -7.4, .03, rd); flat(m + .4, e, -8.93, -7.4, .03, gy); } }
    // bak tanaman bata merah, semak, undakan, teras, tembok rendah di belakang
    const hedge = new GeoBuf(true), bush = (u0, u1, h, k, k2, fl) => {                 // gundukan berdaun: badan bertekstur, helai daun mencuat di permukaannya
      const st = lite ? .7 : .4, n = Math.round((u1 - u0 - .3) / st), S0 = [[-9.7, .3], [-9.48, .3 + h * .5], [-9.72, .3 + h * .92], [-10.3, .3 + h * 1.04], [-10.9, .3 + h * .92], [-11.14, .3 + h * .5], [-11.05, .3]], ring = [], dark = q => ({ r: q.r * .6, g: q.g * .62, b: q.b * .58 });
      const at = (i, m) => { const q = ring[i][m], a = ring[Math.max(0, i - 1)][m], b = ring[Math.min(n, i + 1)][m], e = ring[i][Math.max(0, m - 1)], g = ring[i][Math.min(6, m + 1)], A = b.map((v, j) => v - a[j]), C = g.map((v, j) => v - e[j]), N = [A[1] * C[2] - A[2] * C[1], A[2] * C[0] - A[0] * C[2], A[0] * C[1] - A[1] * C[0]], l = Math.hypot(...N) * (N[1] < -.001 ? -1 : 1) || 1; return N.map(v => v / l); };
      for (let i = 0; i <= n; i++) { const t = i === 0 || i === n ? .62 : 1, w = .86 + r() * .26, d = (r() - .5) * .1; ring.push(S0.map(([v, y], m) => W3(u0 + .15 + i * (u1 - u0 - .3) / n, -10.3 + (v + 10.3) * (t < 1 ? .8 : 1) + (m && m < 6 ? d : 0), .3 + (y - .3) * w * t))); }
      const id = ring.map((R, i) => R.map((q, m) => { const N = at(i, m), g = m === 0 || m === 6 ? dark(k) : r() < .5 ? k : k2; return hedge.vert(q[0], q[1], q[2], N[0], N[1], N[2], i * st / 1.1, m * .36, g); })); for (let i = 0; i < n; i++) for (let m = 0; m < 6; m++) { const [a, b, d, e] = [id[i][m], id[i + 1][m], id[i + 1][m + 1], id[i][m + 1]]; hedge.tri(a, b, d); hedge.tri(a, d, e); }
      for (const i of [0, n]) { const o = ring[i]; for (let m = 1; m < 6; m++) { const x = o.map((q, m) => hedge.vert(...q, 0, .8, 0, S0[m][0] / 1.1, S0[m][1] / 1.1, m === 0 || m === 6 ? dark(k) : k2)); hedge.tri(x[0], x[m], x[m + 1] ?? x[m]); } }
      for (let z = 0, c = Math.round((u1 - u0) * (lite ? 22 : 70)); z < c; z++) { const i = Math.floor(r() * n), m = Math.floor(r() * 5.99), f = r(), g = r(), a = ring[i][m], b = ring[i + 1][m], d = ring[i][m + 1], e = ring[i + 1][m + 1], p = a.map((v, j) => (v * (1 - f) + b[j] * f) * (1 - g) + (d[j] * (1 - f) + e[j] * f) * g), N = at(i, m), T = [r() - .5, r() * .7, r() - .5], q = .09 + r() * .07, o = [T[2], 0, -T[0]].map(v => v * .55), tip = N.map((v, j) => p[j] + (v * .8 + T[j]) * q * 1.3), mid = N.map((v, j) => p[j] + (v * .8 + T[j]) * q * .6), col = r() < .35 ? dark(k) : r() < .5 ? k : k2; hedge.face([p, mid.map((v, j) => v + o[j] * q), tip, mid.map((v, j) => v - o[j] * q)], N, [[.1, .1], [.12, .1], [.12, .12], [.1, .12]], col); if (fl && z % 7 === 0) { const e = N.map((v, j) => p[j] + v * .06); s.ball(e, .065, 5, 3, fl); } } };
    for (const [u0, u1, h, a, b, fl] of [[158.5, 165, 1.45, '#3f6b2c', '#4d7a33', '#f2f0e4'], [165.3, 173.8, .75, '#a3b56a', '#8aa553', null], [175.6, 183.6, .8, '#46663a', '#3b5a35', '#7a6fb8'], [185.3, 190.2, .75, '#8aa553', '#a3b56a', null]]) { bar(u0, u1, -9.62, -9.4, 0, .42, brick); bar(u0, u1, -9.68, -9.36, .42, .5, brick2); for (const u of [u0, u1 - .2]) s.bx(U, u, u + .2, -11.2, -9.6, 0, .5, brick); bar(u0 + .2, u1 - .2, -11.2, -9.62, 0, .34, c('#5b4632')); bush(u0, u1, h, c(a), c(b), fl && c(fl)); }
    for (const u of [173.8, 183.6]) for (let k = 0; k < 3; k++) s.bx(U, u, u + 1.75, -11.2, -9.5 - k * .55, k * .15, (k + 1) * .15, k % 2 ? c('#a9a59a') : c('#bdb8ab'));
    bar(158.5, 190.5, -14, -11.2, 0, .46, c('#a79f93')); bar(158.5, 190.5, -14.3, -14, 0, 1.2, brick); bar(158.5, 190.5, -14.36, -13.94, 1.2, 1.28, c('#7b7e80')); for (const [a, b] of [[176, 181], [186, 190.4]]) bar(a, b, -13.99, -13.95, .6, 1.2, c('#33363a')); s.bx(U, 158.3, 158.5, -14.3, -11.2, 0, 1.2, brick);
    solid(157.3, 190.6, -14.35, -9.35); bare.push(quad(U, 157, 190.8, -14.5, -9)); for (let u = 159; u < 191; u += 3) hold(...U(u, -11.8), 2.6);
    // meja berpayung sirap
    for (const u of [167, 174.7, 184.5]) { const q = U(u, -12.6), f = frame(...q, .22); pole(s, ...q, .46, 3, .06, Bk, 7); s.turn(...q, [[1.75, 2.45], [1.1, 2.78], [.1, 3.2], [0, 3.3]], seg(12), i => i % 3 ? c('#8a5140') : c('#7a4536')); s.turn(...q, [[.06, 2.72], [1.72, 2.42]], seg(12), c('#4a342b')); s.bx(f, -.5, .5, -.5, .5, 1.12, 1.24, brick2, true); for (const e of [-1, 1]) s.bx(f, e * 1 - .2, e * 1 + .2, -.55, .55, .8, .88, Bk, true), s.bx(f, e * 1 - .05, e * 1 + .05, -.4, .4, .46, .8, Bk); }
    // lampu hias: tiang hitam, cincin warna-warni, lengan lengkung berlentera
    const teal = c('#2f7f86'), gold = c('#c9983c'), cream = c('#e8dcbc'), glass = c('#f4efdc');
    for (const u of [166, 173, 179.5, 187.5]) { const [x, z] = U(u, -10.3); s.turn(x, z, [[.17, .3], [.13, .4], [.12, .95], [.17, 1], [.2, 1.1], [.12, 1.2]], 8, teal); s.turn(x, z, [[.13, 1.2], [.18, 1.32], [.11, 1.45]], 8, cream); s.turn(x, z, [[.11, 1.45], [.17, 1.56], [.08, 1.7]], 8, red); pole(s, x, z, 1.7, 4.7, .06, Bk, 7); s.turn(x, z, [[.06, 2.9], [.1, 2.96], [.1, 3.04], [.06, 3.1]], 7, i => i % 2 ? red : cream); s.turn(x, z, [[.06, 4.1], [.1, 4.3], [.07, 4.75]], 7, gold); s.turn(x, z, [[.07, 4.75], [.11, 4.9], [0, 5.2]], 7, red);
      for (let k = 0; k < 5; k++) { const a = k * TAU / 5 + .3, C = Math.cos(a), D = Math.sin(a), R = .95, p = (o, y) => [x + C * o, y, z + D * o]; s.limb(p(.05, 4.15), p(.4, 4.6), .028, .028, 4, k % 2 ? gold : Bk); s.limb(p(.4, 4.6), p(.75, 4.66), .028, .028, 4, Bk); s.limb(p(.75, 4.66), p(R, 4.3), .028, .028, 4, Bk); const l = p(R, 0); s.turn(l[0], l[2], [[.17, 4.2], [.12, 4.3], [0, 4.36]], 7, gold); s.turn(l[0], l[2], [[.08, 3.86], [.14, 4.2]], 7, glass); s.turn(l[0], l[2], [[0, 3.74], [.1, 3.86]], 7, gold); } }
    // huruf di atas tembok rendah, papan arah masjid, larangan belok
    { const q = U(169.9, -13.85), b = U(169.9, -13.95); show(S.p, 'KUTHA', q[0], q[1], 1.4, 3.45, 5.55, N); for (const u of [167.5, 169.9, 172.3]) pole(s, ...U(u, -14), 1.2, 3, .035, Bk, 5); for (const y of [1.75, 2.85]) s.limb(W3(167.4, -14, y), W3(172.4, -14, y), .025, .025, 4, Bk); }
    { const q = U(161.2, -11.6); for (const e of [-.62, .62]) pole(s, ...U(161.2 + e, -11.7), .4, 5, .05, steel, 6); for (const e of [1, -1]) show(S.p, 'MASJID', q[0] + N[0] * .06 * e, q[1] + N[1] * .06 * e, 2.4, 5, 1.32, N.map(v => v * e)); const a = U(162.75, -11.55); show(S.p, 'ARAH', a[0], a[1], 4.2, 4.95, 1.75, N); }
    { const q = U(158.6, -7.5), g = [-A1[1] + A0[1], A1[0] - A0[0]]; pole(s, ...q, 0, 2.7, .035, steel, 6); const W = U(158.54, -7.5), d = [W[0] - q[0], W[1] - q[1]]; show(S.p, 'BELOK', W[0], W[1], 2.05, 2.7, .65, d); circle(...q, .1); }
    S.add(hedge, new THREE.MeshStandardMaterial({ map: leafT(), vertexColors: true, roughness: .85, side: THREE.DoubleSide }));
    S.done();
  }

  /* ===== taman selatan ===== */
  const roofHex = (s, x, z, R, y, h, k, n = 6) => { s.turn(x, z, [[R, y], [R * .55, y + h * .55], [.18, y + h]], n, k); s.turn(x, z, [[.05, y - .05], [R, y - .02]], n, c('#6a4a34')); s.turn(x, z, [[.18, y + h], [.12, y + h + .35], [0, y + h + .5]], 6, k); };
  const pavilion = (S, x, z, a, w, d, h, roof, counter) => {                 // beratap pelana di atas tiang, terbuka
    const f = frame(x, z, a), s = S.s, q = (u, v, y) => { const e = f(u, v); return [e[0], y, e[1]]; }, o = .55; s.bx(f, -w / 2, w / 2, -d / 2, d / 2, 0, .07, c('#b9a994'));
    const m = Math.max(1, Math.round(w / 5)); for (let i = 0; i <= m; i++) for (const v of [-d / 2 + .25, d / 2 - .25]) { const u = -w / 2 + .25 + i * (w - .5) / m, p = f(u, v); pole(s, p[0], p[1], 0, h, .08, c('#5a5f63')); circle(p[0], p[1], .12); }
    const n = f(0, 1), z0 = f(0, 0), N = [n[0] - z0[0], n[1] - z0[1]], R = h + d * .22; for (const e of [1, -1]) { S.t.flat([q(-w / 2 - o, e * (d / 2 + o), h - .1), q(w / 2 + o, e * (d / 2 + o), h - .1), q(w / 2 + o, 0, R), q(-w / 2 - o, 0, R)], [N[0] * e * .4, .9, N[1] * e * .4], roof); }
    for (const e of [-1, 1]) S.t.flat([q(e * w / 2, -d / 2, h), q(e * w / 2, d / 2, h), q(e * w / 2, 0, R - .12)], [Math.cos(a) * e, 0, Math.sin(a) * e], white);
    if (counter) { s.bx(f, -w / 2 + .5, w / 2 - .5, -d / 2 + .5, -d / 2 + 1.3, 0, .95, c('#c98a4a')); const g = f(0, -d / 2 + 1.33), k = Math.floor((w - 1) / 2.6); for (let i = 0; i < k; i++) { const t = f(-w / 2 + 1.8 + i * 2.6, -d / 2 + 1.34); show(S.p, 'F' + ((i * 5 + Math.round(Math.abs(x))) % 12), t[0], t[1], .2, .85, 2.3, N); const e = f(-w / 2 + 1.8 + i * 2.6, -d / 2 + .25); if (i % 2) person(s, e[0], 0, e[1], -a - Math.PI / 2 + Math.PI, c(['#7c2f33', '#3c6b52', '#c8a24a'][i % 3])); } poly(quad(f, -w / 2 + .4, w / 2 - .4, -d / 2 + .4, -d / 2 + 1.35)); for (let i = 0; i < Math.floor(w / 3.4); i++) { const t = f(-w / 2 + 2.2 + i * 3.4, d / 2 - 2); s.turn(t[0], t[1], [[.3, 0], [.06, .05], [.06, .7], [.6, .72], [.6, .77], [0, .77]], 10, c('#d9d4c8')); for (let j = 0; j < 4; j++) { const b = j * TAU / 4 + .7; s.turn(t[0] + Math.cos(b) * .95, t[1] + Math.sin(b) * .95, [[.15, 0], [.17, .44], [0, .45]], 6, [red, c('#2b66b0'), leaf2, Ye][j]); } circle(t[0], t[1], 1); } }
    hold(x, z, Math.hypot(w, d) / 2); bare.push(quad(f, -w / 2, w / 2, -d / 2, d / 2));
  };
  {
    /* patung pesawat MiG-17 di atas kolam ikan (letak OSM; bentuk alasnya perkiraan) */
    const S = sector(MIG[0], MIG[1], 14), s = S.s, [x, z] = MIG, pool = new GeoBuf(true), n = seg(28);
    s.turn(x, z, [[4.7, 0], [4.7, .55], [4.35, .55], [4.35, .2]], n, i => i % 4 < 2 ? c('#e59a78') : c('#6fb3a4')); const o = pool.vert(x, .3, z, 0, 1, 0, 0, 0, c('#3f6b62')); for (let i = 0; i <= n; i++) { const a = i / n * TAU; pool.vert(x + Math.cos(a) * 4.4, .3, z + Math.sin(a) * 4.4, 0, 1, 0, 0, 0, c('#3f6b62')); if (i) pool.tri(o, o + i + 1, o + i); }
    S.add(pool, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .08, metalness: .2 }), false); s.turn(x, z, [[1.5, .2], [1.5, 1], [1.1, 1.15], [.85, 1.2]], 8, c('#6fb3a4')); s.turn(x, z, [[.85, 1.2], [.42, 4.6], [.3, 5.1]], 8, white); circle(x, z, 4.75); hold(x, z, 13); round(x, z, 4.8);
    const a = 2.5, T = .2, F = (u, v, y) => { const X = u * Math.cos(T) - y * Math.sin(T), Y = u * Math.sin(T) + y * Math.cos(T); return [x + X * Math.cos(a) - v * Math.sin(a), 5.6 + Y, z + X * Math.sin(a) + v * Math.cos(a)]; }, sil = c('#dfe2e2'), dk = c('#2b2e31'), ring = [[5.4, .42], [4.6, .6], [2.6, .72], [0, .74], [-2.6, .62], [-4.6, .42]], m = seg(12), nrm = (p, q, t) => { const A = q.map((v, i) => v - p[i]), B = t.map((v, i) => v - p[i]), N = [A[1] * B[2] - A[2] * B[1], A[2] * B[0] - A[0] * B[2], A[0] * B[1] - A[1] * B[0]], L = Math.hypot(...N) || 1; return N.map(v => v / L); };
    for (let i = 0; i < ring.length - 1; i++) for (let k = 0; k < m; k++) { const A = k / m * TAU, B = (k + 1) / m * TAU, [u0, q0] = ring[i], [u1, q1] = ring[i + 1], p = [F(u0, Math.cos(A) * q0, Math.sin(A) * q0), F(u0, Math.cos(B) * q0, Math.sin(B) * q0), F(u1, Math.cos(B) * q1, Math.sin(B) * q1), F(u1, Math.cos(A) * q1, Math.sin(A) * q1)], M = (A + B) / 2, C = F(0, 0, 0), D = F(0, Math.cos(M), Math.sin(M)); s.flat(p, D.map((v, j) => v - C[j]), i === 3 && k % 3 === 0 ? c('#c9cdcd') : sil); }
    s.ball(F(5.38, 0, 0), .4, 8, 5, dk); s.ball(F(-4.62, 0, 0), .4, 8, 5, dk); { const p = F(1.9, 0, .72); s.ball(p, .5, 8, 5, c('#5e7f8c')); }
    const plate = (P4, t) => { const up = P4.map(q => F(q[0], q[1], q[2] + t)), dn = P4.map(q => F(q[0], q[1], q[2] - t)); S.t.flat(up, nrm(up[0], up[1], up[2]).map((v, i, N) => N[1] < 0 ? -v : v), sil); S.t.flat(dn, [0, -1, 0], c('#b9bdbd')); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; S.t.flat([up[i], up[j], dn[j], dn[i]], [0, 0, 1], sil); } };
    for (const e of [-1, 1]) { plate([[1.9, e * .5, -.1], [-1.1, e * .5, -.1], [-3.4, e * 4.9, -.28], [-2.1, e * 4.9, -.28]], .07); plate([[-3.9, 0, 1.55], [-4.9, 0, 1.55], [-5.9, e * 1.7, 1.6], [-5.2, e * 1.7, 1.6]], .05); }
    { const f = [F(-2.4, .05, .6), F(-4.7, .05, .4), F(-5.7, .05, 2.6), F(-4.6, .05, 2.6)]; for (const e of [1, -1]) S.t.flat(f, nrm(f[0], f[1], f[2]).map(v => v * e), sil); } S.done();
  }
  {
    const S = sector(-378, -15, 42), s = S.s, p = S.p;
    /* gazebo besar beratap genteng dengan dinding rendah jingga (foto) */
    { const [x, z] = [-366, -43]; s.turn(x, z, [[4.6, 0], [4.6, .3], [0, .3]], 8, c('#b9a994')); for (let k = 0; k < 8; k++) { const a = k * TAU / 8, X = x + Math.cos(a) * 4.1, Z = z + Math.sin(a) * 4.1; pole(s, X, Z, .3, 3.05, .11, c('#8a4a30')); if (k % 2) { const b = a + TAU / 8, f = frame(x + Math.cos((a + b) / 2) * 3.8, z + Math.sin((a + b) / 2) * 3.8, (a + b) / 2 + Math.PI / 2); s.bx(f, -1.45, 1.45, -.12, .12, .3, .95, org); } } roofHex(s, x, z, 5.3, 3, 2.2, terra, 8); circle(x, z, 4.6); round(x, z, 4.7); }
    /* mainan anak: ayunan, perosotan, komidi putar (foto); letaknya perkiraan */
    { const g = new GeoBuf(true), [x, z] = [-373, -22.5]; polyFill(g, Array.from({ length: 18 }, (_, i) => [x + Math.cos(i / 18 * TAU) * 7.4, z + Math.sin(i / 18 * TAU) * 7]).flat(), .02, 1 / 4, c('#a5835c')); S.add(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }), false);
      for (const [dx, dz, a, k] of [[-3.6, -1, 1.2, red], [-1.4, -3.4, 1.2, leaf2]]) { const f = frame(x + dx, z + dz, a), q = (u, v, y) => { const e = f(u, v); return [e[0], y, e[1]]; }; for (const u of [-1.5, 1.5]) for (const v of [-.9, .9]) s.limb(q(u, v, 0), q(u, 0, 2.3), .05, .05, 5, k); s.limb(q(-1.5, 0, 2.3), q(1.5, 0, 2.3), .05, .05, 5, Ye); for (const u of [-.75, .75]) { for (const e of [-.2, .2]) s.limb(q(u + e, 0, 2.3), q(u + e, .15, .5), .012, .012, 3, steel); s.bx((a1, b1) => f(u + a1, .15 + b1), -.24, .24, -.1, .1, .45, .5, c('#2b66b0'), true); } poly(quad(f, -1.6, 1.6, -.9, .9)); }
      { const f = frame(x + 3, z - 2, .5), q = (u, v, y) => { const e = f(u, v); return [e[0], y, e[1]]; }; s.bx(f, -.6, .6, -.5, .5, 1.45, 1.52, Ye, true); for (const u of [-.55, .55]) for (const v of [-.45, .45]) s.limb(q(u, v, 0), q(u, v, 2.2), .045, .045, 5, red); S.t.flat([q(.6, -.35, 1.5), q(.6, .35, 1.5), q(3.1, .35, .25), q(3.1, -.35, .25)], [.4, .9, 0], c('#2b86c4')); for (const v of [-.37, .37]) s.limb(q(.6, v, 1.65), q(3.1, v, .4), .05, .05, 5, Ye); for (let k = 0; k < 5; k++) s.limb(q(-.7, -.4, .28 * k + .2), q(-.7, .4, .28 * k + .2), .025, .025, 4, Ye); poly(quad(f, -.8, 3.2, -.6, .6)); }
      { const X = x + 1.6, Z = z + 3.4; s.turn(X, Z, [[1.25, .28], [1.25, .36], [0, .36]], seg(14), i => i % 2 ? c('#d9632b') : c('#3f9a5a')); pole(s, X, Z, 0, 1.1, .06, steel); for (let k = 0; k < 5; k++) { const a = k * TAU / 5; s.limb([X, 1.05, Z], [X + Math.cos(a) * 1.15, .9, Z + Math.sin(a) * 1.15], .025, .025, 4, Ye); s.limb([X + Math.cos(a) * 1.15, .36, Z + Math.sin(a) * 1.15], [X + Math.cos(a) * 1.15, .9, Z + Math.sin(a) * 1.15], .025, .025, 4, Ye); } circle(X, Z, 1.3); } hold(x, z, 7.4); round(x, z, 7.4); }
    /* jalur refleksi batu */
    { const f = frame(-357, -29, .9); s.bx(f, -4, 4, -1, 1, 0, .05, conc); for (let i = 0; i < (lite ? 40 : 90); i++) { const q = f(-3.8 + r() * 7.6, -.85 + r() * 1.7); s.ball([q[0], .05, q[1]], .07 + r() * .06, 5, 3, c(['#6d6a63', '#a29c8e', '#d6d0c2'][i % 3])); } for (const v of [-1.05, 1.05]) { const a = f(-4, v), b = f(4, v); s.limb([a[0], .85, a[1]], [b[0], .85, b[1]], .03, .03, 5, steel); for (const u of [-4, 0, 4]) { const q = f(u, v); pole(s, q[0], q[1], 0, .85, .03, steel, 5); circle(q[0], q[1], .06); } } hold(-357, -29, 4); bare.push(quad(f, -4, 4, -1.1, 1.1)); }
    /* lapangan basket dan futsal anak, arena skateboard: disebut Disperkim, letak dan ukurannya perkiraan */
    { const f = frame(-377, 11.5, .3), g = new GeoBuf(true), lay2 = (u0, u1, v0, v1, y, k) => { const q = (u, v) => { const e = f(u, v); return [e[0], y, e[1]]; }; g.face([q(u0, v0), q(u1, v0), q(u1, v1), q(u0, v1)], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], k); }; lay2(-8, 8, -4.6, 4.6, .024, c('#3d7a5c')); lay2(-7.4, 7.4, -4, 4, .03, c('#a8502f')); for (const [a, b, d, e] of [[-7.4, 7.4, -4, -3.92], [-7.4, 7.4, 3.92, 4], [-7.4, -7.32, -4, 4], [7.32, 7.4, -4, 4], [-.04, .04, -4, 4]]) lay2(a, b, d, e, .037, white); S.add(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }), false);
      for (const e of [-1, 1]) { const q = (u, v) => f(e * u, v), A = q(8, 0), n = [q(0, 0)[0] - A[0], q(0, 0)[1] - A[1]]; pole(s, A[0], A[1], 0, 3, .09, c('#2b66b0')); const b = q(7.5, 0); s.limb([A[0], 2.9, A[1]], [b[0], 3, b[1]], .06, .06, 5, c('#2b66b0')); s.bx(frame(b[0], b[1], .3), -.04, .04, -.8, .8, 2.6, 3.6, white, true); const h = q(7.15, 0); s.turn(h[0], h[1], [[.24, 2.78], [.27, 2.8], [.24, 2.82]], 10, org); circle(A[0], A[1], .15); for (const v of [-1.5, 1.5]) { const m = q(7.35, v); pole(s, m[0], m[1], 0, 2, .05, white); circle(m[0], m[1], .08); } const x0 = q(7.35, -1.5), x1 = q(7.35, 1.5); s.limb([x0[0], 2, x0[1]], [x1[0], 2, x1[1]], .05, .05, 5, white); const m = q(7.7, 0); show(p, 'GOAL', m[0], m[1], 0, 1.95, 3, n); } hold(-377, 11.5, 8); bare.push(quad(f, -8, 8, -4.6, 4.6)); }
    { const f = frame(-403, -31, .7), q = (u, v, y) => { const e = f(u, v); return [e[0], y, e[1]]; }, k = c('#b5b1a8'), k2 = c('#8f8b82'); s.bx(f, -5.2, 5.2, -3, 3, 0, .04, c('#c4c0b6')); for (const e of [-1, 1]) { s.flat([q(e * 2.6, -2.4, .04), q(e * 2.6, 2.4, .04), q(e * 4.6, 2.4, 1), q(e * 4.6, -2.4, 1)], [-e * .45, .9, 0], k); s.bx((u, v) => f(e * 4.9 + u, v), -.3, .3, -2.4, 2.4, 0, 1, [red, c('#2b86c4')][e > 0 ? 1 : 0]); for (const v of [-2.4, 2.4]) s.flat([q(e * 2.6, v, .04), q(e * 4.6, v, .04), q(e * 4.6, v, 1)], [0, 0, Math.sign(v)], k2); poly(quad(f, e > 0 ? 2.6 : -5.2, e > 0 ? 5.2 : -2.6, -2.4, 2.4)); } s.bx(f, -.9, .9, -.4, .4, .04, .4, k2); poly(quad(f, -.9, .9, -.4, .4)); hold(-403, -31, 5.6); bare.push(quad(f, -5.2, 5.2, -3, 3)); }
    /* huruf hitam TAMAN BANTARAN di tepi sungai, dekat pintu selatan (foto) */
    { const f = frame(...urip(120.4, -51), Math.atan2(-52.6, 42)), n = f(0, 1), o = f(0, 0), N = [n[0] - o[0], n[1] - o[1]], g = f(0, .05); s.bx(f, -4.6, 4.6, -.3, .3, 0, .75, white); s.bx(f, -4.7, 4.7, -.36, .36, .75, .85, terra); show(p, 'PARK', g[0], g[1], .88, 1.85, 8.6, N); poly(quad(f, -4.7, 4.7, -.36, .36)); for (let u = -4.2; u <= 4.2; u += .8) { const q = f(u, .75); s.ball([q[0], .22, q[1]], .34, 6, 4, Math.round(u) % 2 ? leaf : leaf2); } for (const u of [-3, 0, 3]) hold(...f(u, 0), 1.8); }
    S.done();
    const E = sector(-354, 8.5, 12); pavilion(E, -357.5, 7.5, .3, 11, 6.5, 2.9, c('#a9adb0'), true); E.done();
    /* sisi barat: rumah merpati bertingkat di atas tiang, payung, kantin (OSM, foto Panoramax) */
    const D = sector(-424, 0, 20), d = D.s; for (const [x, z] of DOVE) { pole(d, x, z, 0, 5.2, .09, Bk, 8); for (let k = 0; k < 4; k++) { const y = 5 + k * .42, R = .72 - k * .13; d.turn(x, z, [[R * .62, y], [R * .62, y + .28]], 8, c('#3b3f45')); d.turn(x, z, [[R, y + .26], [R * .5, y + .44]], 8, k % 2 ? c('#2b5d8a') : c('#26292d')); } d.turn(x, z, [[.3, 6.6], [0, 7.1]], 8, c('#2b5d8a')); circle(x, z, .14); for (let k = 0; k < 4; k++) { const a = r() * 6, q = [x + Math.cos(a) * (1 + r() * 2), z + Math.sin(a) * (1 + r() * 2)]; d.ball([q[0], .1, q[1]], .08, 5, 4, c(['#8f959c', '#e6e4de', '#5e646c'][k % 3])); d.ball([q[0] + .07, .19, q[1]], .045, 5, 3, c('#5b6b66')); } }
    d.turn(-423, -4.5, [[1.7, 2.1], [0, 2.75]], 8, i => i % 2 ? red : white); pole(d, -423, -4.5, 0, 2.7, .05, steel); circle(-423, -4.5, .3); hold(-423, -4.5, 1.6); pavilion(D, -431, -5, -.88, 6, 4, 2.5, c('#b0683f'), true); D.done();
  }

  /* ===== bangunan kecil di dalam taman (denah OSM; rupa perkiraan, atap putih/genteng menurut citra udara) ===== */
  {
    const hut = b => { const q = pairs(b.p), n = q.length, m = q.reduce((s, v) => [s[0] + v[0] / n, s[1] + v[1] / n], [0, 0]), S = sector(m[0], m[1], 12), s = S.s, big = near(m, [-225, -634], 6) || near(m, [-303.7, -498], 6) || near(m, [-306, -565], 6), H = b.open ? 3 : 3.1, roof = big ? c('#d9dcdc') : terra;
      if (m[1] > -582 && m[0] > -110 && m[0] < -90 || near(m, [-225, -578], 4)) return;                                   // di dalam tanggul
      if (!b.open) { s.prism(b.p, 0, H, c('#efe6d3'), white); for (let i = 0; i < n; i++) { const A = q[i], B = q[(i + 1) % n], L = Math.hypot(B[0] - A[0], B[1] - A[1]); if (L < 2.5) continue; let N = [(B[1] - A[1]) / L, -(B[0] - A[0]) / L]; const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]; if ((M[0] - m[0]) * N[0] + (M[1] - m[1]) * N[1] < 0) N = [-N[0], -N[1]]; const k = Math.max(1, Math.round(L / 5)); for (let j = 0; j < k; j++) { const t = (j + .5) / k; show(S.p, 'HUT', A[0] + (B[0] - A[0]) * t + N[0] * .04, A[1] + (B[1] - A[1]) * t + N[1] * .04, 0, H - .1, L / k * .98, N); } } }
      else q.forEach(v => { const x = v[0] + (m[0] - v[0]) * .05, z = v[1] + (m[1] - v[1]) * .05; pole(s, x, z, 0, H, .1, steel); circle(x, z, .13); });
      const O = q.map(v => [v[0] + (v[0] - m[0]) * .12, v[1] + (v[1] - m[1]) * .12]), I = q.map(v => [v[0] + (m[0] - v[0]) * .62, v[1] + (m[1] - v[1]) * .62]), y1 = H + (big ? 1.1 : 1.7); for (let i = 0; i < n; i++) { const j = (i + 1) % n, M = [(O[i][0] + O[j][0]) / 2 - m[0], (O[i][1] + O[j][1]) / 2 - m[1]], l = Math.hypot(...M) || 1; S.t.flat([[O[i][0], H - .1, O[i][1]], [O[j][0], H - .1, O[j][1]], [I[j][0], y1, I[j][1]], [I[i][0], y1, I[i][1]]], [M[0] / l * .5, .86, M[1] / l * .5], roof); } s.prism(I.flat(), y1 - .1, y1, roof); S.done(); };
    P.huts.forEach(hut);
    // bangsal besar beratap putih di utara jalan melingkar, dan kolam pancing bertepi beton dengan payung pemancing
    const S = sector(-163, -632, 16); pavilion(S, -163.5, -631, .25, 18, 7, 3.2, c('#dfe2e2'), true); S.done();
    const K = sector(-169, -660, 42), q = pairs(POND); q.forEach((a, i) => { const b = q[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), f = frame((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.atan2(b[1] - a[1], b[0] - a[0])); K.s.bx(f, -L / 2 - .4, L / 2 + .4, -.45, .45, 0, .32, conc); poly(quad(f, -L / 2, L / 2, -.45, .45)); if (i === 2) for (let u = -L / 2 + 5; u < L / 2; u += 9) { const p = f(u, .9), e = f(u, 4); if (r() < .75) { sitter(K.s, ...[f(u + .5, 0)[0], .32, f(u + .5, 0)[1]], Math.atan2(-(e[1] - p[1]), e[0] - p[0]) + Math.PI); K.s.turn(p[0], p[1], [[1.1, 1.9], [0, 2.35]], 8, j => j % 2 ? [red, c('#2b66b0'), leaf2][Math.abs(Math.round(u)) % 3] : Ye); pole(K.s, p[0], p[1], 0, 2.3, .03, steel, 4); } } }); K.done();
  }

  /* ===== perabot sepanjang jalan taman: lampu, bangku warna-warni, rambu, pot bunga, pergola ===== */
  {
    const S = new Map(), at = (x, z) => { const k = Math.floor(x / 90) + ',' + Math.floor(z / 90); if (!S.has(k)) S.set(k, sector((Math.floor(x / 90) + .5) * 90, (Math.floor(z / 90) + .5) * 90, 64, 1)); return S.get(k); };
    const gap = q => Math.hypot(q[0] - PLAZA[0], q[1] + 595) > 0; const cols = ['#8a6ab0', '#e58a5c', '#4a9a86', '#d9b23a', '#c8503f', '#4a86c0'].map(c);
    // spanduk car free day melintang di atas jalan
    { const x = -262, z = -595.6, B = sector(x, z, 8), s = B.s; for (const e of [-6, 6]) { pole(s, x, z + e, 0, 4.6, .07, steel); circle(x, z + e, .12); } for (const e of [-1, 1]) show(B.p, 'CFD', x + e * .03, z, 3.2, 4.5, 11.8, [e, 0]); B.done(); }
    for (const [R, off, st, k0] of [[P.cfd, 5.35, 24, 0], [P.loop, 3.7, 24, 1], [P.main, 3.2, 30, 2], [P.river, 3.2, 22, 3], [P.east, 3, 22, 4], [P.gate, 3.4, 18, 5]]) along(R.p, st / 2, 4).forEach(([x, z, ux, uz], i) => {
      const e = i % 2 ? 1 : -1, X = x - uz * off * e, Z = z + ux * off * e, n = [uz * e, -ux * e], a = facing(...n); if (!gap([X, Z])) return;
      if (i % 4 === k0 % 4) { if (!ok(X, Z, .3)) return; const s = at(X, Z).s; pole(s, X, Z, 0, 4.2, .06, c('#2c3a34'), 6); s.turn(X, Z, [[.16, 0], [.13, .5], [.06, .6]], 8, c('#2c3a34')); s.ball([X, 4.4, Z], .24, seg(9), 6, c('#fff6e0')); circle(X, Z, .16); }
      else if ((R === P.cfd || R === P.loop) && i % 4 === (k0 + 2) % 4) { if (!ok(X, Z, .3)) return; const q = at(X, Z); pole(q.s, X, Z, 0, 2.5, .035, white, 5); show(q.p, 'R' + (i / 2 + k0 * 3 & 7), X + ux * -.05 * e, Z + uz * -.05 * e, 1.8, 2.5, .7, [-ux, -uz]); circle(X, Z, .1); }
      else { const X2 = X - uz * .6 * e, Z2 = Z + ux * .6 * e; if (!ok(X2, Z2, 1)) return; const q = at(X2, Z2), f = frame(X2, Z2, a), k = cols[(i + k0) % 6]; q.s.bx(f, -.85, .85, -.24, .24, .38, .5, k, true); for (const u of [-.75, .75]) q.s.bx(f, u - .1, u + .1, -.22, .22, 0, .38, cols[(i + k0 + 1) % 6]); if (i % 3 === 0) sitter(q.s, ...[f(.3, .05)[0], .5, f(.3, .05)[1]], -a + -Math.PI / 2); poly(quad(f, -.85, .85, -.24, .24)); hold(X2, Z2, 1); }
    });
    // pergola kayu di antara dua jalan utara; petak bunga
    for (const [x, z] of [[-140, -603.8], [-124, -603.4], [-250, -605.5]]) { if (!ok(x, z, 2.2)) continue; const q = at(x, z), f = frame(x, z, 0); for (const u of [-2.4, 2.4]) for (const v of [-1.2, 1.2]) { const p = f(u, v); pole(q.s, p[0], p[1], 0, 2.4, .06, Bk); circle(p[0], p[1], .1); } for (let u = -2.7; u <= 2.7; u += .6) q.s.bx(f, u - .04, u + .04, -1.6, 1.6, 2.4, 2.5, org, true); for (const v of [-1.2, 1.2]) q.s.bx(f, -2.8, 2.8, v - .04, v + .04, 2.3, 2.4, Bk, true); hold(x, z, 3); }
    for (let i = 0; i < 90; i++) { const x = -318 + r() * 230, z = -622 + r() * 26, w = 1.1 + r(); if (!ok(x, z, w + .8)) continue; const q = at(x, z), k = ['#d9478a', '#f0c23a', '#e8622f', '#f2f0ea', '#a34ab0'][i % 5]; q.s.turn(x, z, [[w, 0], [w, .16], [w - .12, .18], [0, .24]], 9, j => j % 2 ? Ye : Bk); for (let j = 0; j < (lite ? 7 : 13); j++) { const a = r() * TAU, d = Math.sqrt(r()) * (w - .2); q.s.ball([x + Math.cos(a) * d, .32, z + Math.sin(a) * d], .17, 5, 3, j % 3 ? leaf : c(k)); } circle(x, z, w); }
    // tonggak kuning-hitam berantai di ujung-ujung jalan (foto)
    for (const [a, b] of [[[-317, -588], [-306, -588.6]], [[-51, -599.2], [-30, -599.2]]]) { const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2.6), q = at(...a); for (let i = 0; i <= n; i++) { const X = a[0] + (b[0] - a[0]) * i / n, Z = a[1] + (b[1] - a[1]) * i / n; if (!ok(X, Z, .15)) continue; pole(q.s, X, Z, 0, .4, .06, Ye); pole(q.s, X, Z, .4, .8, .06, Bk); circle(X, Z, .1); if (i < n) { const X2 = X + (b[0] - a[0]) / n, Z2 = Z + (b[1] - a[1]) / n, M = [(X + X2) / 2, .45, (Z + Z2) / 2]; q.s.limb([X, .72, Z], M, .015, .015, 3, steel); q.s.limb(M, [X2, .72, Z2], .015, .015, 3, steel); } } }
    for (const q of S.values()) q.done();
  }

  /* ===== lapak car free day ===== */
  const stalls = [];
  {
    const S = new Map(), at = (x, z) => { const k = Math.floor(x / 48) + ',' + Math.floor(z / 48); if (!S.has(k)) S.set(k, sector((Math.floor(x / 48) + .5) * 48, (Math.floor(z / 48) + .5) * 48, 34, 1)); return S.get(k); };
    const CL = ['#c62a22', '#1f5ea8', '#2f8f5a', '#e8a21c', '#efece4', '#7b3f98', '#e06a2a', '#3fa0b0'].map(c), RB = ['#d8342a', '#f0c02a', '#2f9a4a', '#2b66b8', '#e8772e', '#f0ede4', '#8a3f98', '#2fa3b0'].map(c), pick = a => a[Math.floor(r() * a.length)];
    const canopy = (q, f, w, d, y, k) => { const s = q.s, e = (u, v, h) => { const o = f(u, v); return [o[0], h, o[1]]; }, C = e(0, 0, y + .75), V = [[-w, -d], [w, -d], [w, d], [-w, d]]; for (let i = 0; i < 4; i++) { const A = V[i], B = V[(i + 1) % 4], M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], o = f(0, 0), m = f(...M), l = Math.hypot(m[0] - o[0], m[1] - o[1]), N = [(m[0] - o[0]) / l, (m[1] - o[1]) / l]; q.t.flat([e(...A, y), e(...B, y), C], [N[0] * .5, .86, N[1] * .5], k); q.t.flat([e(...A, y - .24), e(...B, y - .24), e(...B, y), e(...A, y)], [N[0], 0, N[1]], k); const p = f(...A); pole(s, p[0], p[1], 0, y, .025, c('#d5d8da'), 4); } };
    const umbrella = (q, x, z, R, y, k) => { q.t.turn(x, z, [[R, y], [R * .55, y + .3], [0, y + .48]], 8, k); q.t.turn(x, z, [[R, y - .14], [R, y]], 8, k); pole(q.s, x, z, 0, y + .5, .028, c('#e6e6e2'), 5); };
    const stool = (s, p, k) => s.turn(p[0], p[1], [[.17, 0], [.13, .42], [0, .43]], 6, k), sell = (q, f, u, v, back) => { const p = f(u, v); person(q.s, p[0], 0, p[1], back, pick(CL)); };
    const make = (x, z, n, type) => {
      const q = at(x, z), a = facing(...n), f = frame(x, z, a), s = q.s, ya = -Math.atan2(n[1], n[0]), sign = 'F' + Math.floor(r() * 12), front = (u, v, y0, y1, w, k = sign) => { const p = f(u, v); show(q.p, k, p[0], p[1], y0, y1, w, n); };
      if (type === 0) { canopy(q, f, 1.4, 1.15, 2.15, pick(CL)); s.bx(f, -1.25, 1.25, .35, .95, 0, .82, pick(CL)); front(0, .97, .12, .76, 2.4); front(0, 1.17, 1.93, 2.13, 1.6); for (let i = 0; i < (lite ? 3 : 6); i++) s.bx(f, -1.1 + i * .38, -.82 + i * .38, .45, .8, .82, .95 + r() * .22, pick(RB)); sell(q, f, -.3, -.2, ya); }
      else if (type === 1) { umbrella(q, ...f(0, -.1), 1.45, 2.1, i => RB[i]); s.bx(f, -.85, .85, -.1, .6, .35, 1, pick(CL)); s.bx(f, -.8, .8, -.05, .5, 1, 1.5, c('#b9cdd2')); front(0, .62, .4, .96, 1.65); for (const u of [-.6, .6]) { const w = f(u, .25); s.turn(w[0], w[1], [[0, 0], [.05, .06], [.05, .5], [0, .56]], 6, Bk); } sell(q, f, .2, -.6, ya); stool(s, f(-1.3, .2), pick(CL)); stool(s, f(1.3, .1), pick(CL)); }
      else if (type === 2) { const k = pick(CL); s.bx(f, -.9, .9, -.4, .5, .35, .95, k); for (const u of [-.85, 1.3]) for (const v of [-.35, .45]) { const p = f(u, v); pole(s, p[0], p[1], .9, 2, .03, wood, 4); } s.bx(f, -1.05, 1.05, -.55, .7, 2, 2.08, k, true); front(0, .72, 2.05, 2.5, 2); front(0, .52, .4, .9, 1.7); s.bx(f, -.7, .7, -.2, .3, .95, 1.4, c('#c4d3d6')); for (const u of [-.6, .6]) { const w = f(u, .1); s.turn(w[0], w[1], [[0, 0], [.06, .06], [.06, .6], [0, .66]], 7, Bk); } sell(q, f, 0, -.75, ya); stool(s, f(1.4, .3), red); }
      else if (type === 3) { canopy(q, f, 1.5, 1.1, 2.2, pick(CL)); front(0, .8, .75, 1.95, 2.7, 'CLOTH'); { const p = f(0, -.5); show(q.p, 'CLOTH', p[0], p[1], .75, 1.95, 2.7, n); } for (const e of [-1, 1]) { const p = f(e * 1.35, .2), m = [n[1] * e, -n[0] * e]; show(q.p, 'CLOTH', p[0], p[1], .75, 1.95, 1.5, m); } sell(q, f, .9, -.75, ya); }
      else { const m = f(0, 0); lay(q.p, 'FRUIT', f, -1.2, 1.2, -.7, .8, .3); s.bx(f, -1.22, 1.22, -.72, .82, 0, .28, c('#d9d4c6')); umbrella(q, ...f(-.9, -.8), 1.5, 2.15, () => CL[Math.abs(Math.round(m[0])) % 3 ? 0 : 3]); front(.5, .84, .03, .27, 1.3, 'F9'); sell(q, f, .4, -1, ya); }
      poly(quad(f, -1.3, 1.3, -.9, 1)); hold(x, z, 1.75); stalls.push([x, z]);
    };
    const row = (R, sg, st, from, to, d0 = 0) => along(R.p, st, d0).forEach(([x, z, ux, uz, d]) => { if (d < from || d > to) return; const o = R.w / 2 + 1.45 + r() * .25, X = x - uz * sg * o, Z = z + ux * sg * o, n = [uz * sg, -ux * sg]; if (Math.hypot(X - PLAZA[0], Z - PLAZA[1]) < 13 || [[-207, -594.8], [-229.5, -595], [-150, -594]].some(q => Math.abs(q[0] - X) < 2.6 && Math.abs(q[1] - Z) < 8)) return; if (!ok(X, Z, 1.35)) return; const t = r(); make(X, Z, n, t < .3 ? 0 : t < .55 ? 1 : t < .72 ? 2 : t < .86 ? 3 : 4); });
    row(P.cfd, 1, 4, 8, 285); row(P.cfd, -1, 4, 5, 285, 2); row(P.main, -1, 6, 285, 430); row(P.main, 1, 6, 285, 430, 3); row(P.river, 1, 6.5, 12, 118); row(P.river, -1, 7.5, 8, 110, 3); row(P.gate, 1, 7, 22, 60); row(P.loop, -1, 9, 90, 190, 4);
    for (const q of S.values()) q.done();
  }

  /* ===== pohon: yang menimpa jalan, lapak, dan perabot disingkirkan; peneduh besar ditambah di selatan dan sepanjang jalan ===== */
  {
    const inWater = pointInPoly, bank = [...NEAR, ...[...FARB].reverse()].flat(), T = TANGGUL;
    map.trees = map.trees.filter(([x, z, s]) => !inWater(x, z, bank) && (!pointInPoly(x, z, P.park) || (ok(x, z, .5) && !(x > T.x0 && x < T.x1 && z > T.z - 1 && z < T.top + 1))));
    map.trees = map.trees.filter(([x, z]) => !(x > -300 && x < -205 && z < -535 && z > -590) || !taken.some(q => Math.hypot(q[0] - x, q[1] - z) < q[2] + .3));
    const free = (x, z, d) => ok(x, z, 1) && !map.trees.some(t => Math.hypot(t[0] - x, t[1] - z) < d), put = (n, x0, x1, z0, z1, d, k, s0) => { for (let i = 0, c = 0; i < n * 14 && c < n; i++) { const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0); if (!free(x, z, d)) continue; map.trees.push([x, z, s0 + r() * .3, k]); c++; } };
    put(lite ? 14 : 22, -425, -325, -92, 20, 8.5, 1, 1.15); put(lite ? 10 : 16, -345, -280, -150, -20, 8, 0, 1.05); put(lite ? 12 : 20, -315, -95, -621, -599, 7, 0, .85); put(lite ? 8 : 14, -335, -300, -580, -230, 9, 0, .95); put(lite ? 6 : 12, -300, -60, -690, -625, 9, 0, .9); put(8, -300, -60, -640, -600, 9, 2, .9);
  }
  { const m = spot([[110, -4], [191, -4], [191, -12], [110, -12]]); map.trees = map.trees.filter(([x, z]) => !pointInPoly(x, z, m)); }
  for (const [u, v, q] of [[157.2, -27, 1.05], [126.5, -17.2, 1.35]]) map.trees.push([...urip(u, v), q, 1]);      // trembesi di pelataran dan di lereng rumput (foto)
  extra.update = (x, z) => { for (const q of sectors) { const on = Math.hypot(x - q.x, z - q.z) < q.rad + q.far; if (q.g.visible !== on) q.g.visible = on; } };
  extra.stalls = stalls; extra.taken = taken;
  return extra;
}
