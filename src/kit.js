import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU, canvasTex, rng, hash, noise, GeoBuf, polyFill, ribbon, pointInPoly } from './geo.js';

/* Kit bangunan & perabot jalan khas Indonesia: ruko dengan rolling door, kanopi dan papan nama,
   rumah dengan keramik, teralis, teras dan pagar, tiang listrik dengan kabel, motor parkir,
   tenda pecel lele, gerobak, selokan. */

const WALL = ['#f3efe6', '#f4e9c8', '#e3eed8', '#d8e8ee', '#f6dcc6', '#efe1ee', '#f7ecae', '#d6ebdf', '#f3d0c0', '#e6e2da', '#cfe3d1', '#f1e6d0', '#e9f0f2', '#f5e0a8'];
const RUKO = ['#f4f1ea', '#f1e3c2', '#d9e6ee', '#f3d3b8', '#dfead6', '#f6e7a8', '#e8d5e8', '#cfe0f0', '#f2c9a0', '#e9eee8', '#f0f0f0', '#e0e7c8'];
const ROOF = ['#a5502f', '#b25a35', '#9a4527', '#8f4a30', '#b8653e', '#7d3f2a', '#6b6e72', '#5a4a40', '#4b4f55', '#a0472f'];
const KANOPI = [['#3d6fa8', 0], ['#2f7a52', 0], ['#a8432f', 0], ['#bdbdb5', 0], ['#7fb2d9', 1], ['#a7d6a0', 1], ['#ece6cf', 1], ['#e7b075', 1]];
const BARS = ['#1e1f22', '#1e1f22', '#2c4a36', '#e9e9e4', '#3a3330', '#7a1f1f'];
const MOTOR = ['#c81e25', '#1c1d20', '#eeeeee', '#1f4fa8', '#8a8f96', '#e6e1d2', '#5a1f6e', '#1d6b4a', '#d4c23a'];

const SIGN_LONG = [
  ['TOKO SUMBER REJEKI', 'Sembako · Grosir & Eceran'], ['BENGKEL MOTOR JAYA ABADI', 'Servis · Ganti Oli · Tambal Ban'],
  ['APOTEK SEHAT SENTOSA', 'Melayani Resep Dokter'], ['NASI PECEL MBOK SRI', 'Khas Madiun · Buka Pagi'],
  ['FOTOKOPI & ATK MANDIRI', 'Jilid · Laminating · Print'], ['TOKO BANGUNAN MAJU MAKMUR', 'Semen · Cat · Besi · Pipa'],
  ['TOKO EMAS CAHAYA', 'Jual Beli Perhiasan'], ['KONTER PULSA BAROKAH', 'Pulsa · Paket Data · Aksesoris HP'],
  ['RUMAH MAKAN SALERO MINANG', 'Masakan Padang'], ['TOKO SEPEDA SRIKANDI', 'Sepeda · Onderdil · Servis'],
  ['LAUNDRY KILAT BERSIH', 'Cuci · Setrika · Kiloan'], ['TOKO KUE SARI ROSO', 'Brem · Madumongso · Oleh-oleh Madiun'],
  ['OPTIK TERANG', 'Kacamata · Periksa Mata'], ['TOKO KELONTONG ARTO MORO', 'Kebutuhan Sehari-hari'],
  ['MEBEL JATI LESTARI', 'Kursi · Lemari · Pesanan'], ['SALON AYU', 'Potong · Creambath · Rias'],
];
const SIGN_SHORT = ['WARUNG', 'SERVIS HP', 'PULSA', 'TAMBAL BAN', 'ES TEH', 'SATE', 'BAKSO', 'FOTOKOPI', 'JAMU', 'TOKO', 'SOTO', 'KOPI', 'LAUNDRY', 'BENGKEL', 'BREM', 'PECEL'];
const SIGN_COL = [['#c8202a', '#ffe14d', '#ffffff'], ['#1d4fa0', '#ffffff', '#ffd23a'], ['#1f7a3f', '#ffffff', '#ffe14d'], ['#ffd23a', '#c8202a', '#1d1d1d'],
  ['#ffffff', '#1d4fa0', '#c8202a'], ['#151515', '#e9c46a', '#ffffff'], ['#e86a1a', '#ffffff', '#1d1d1d'], ['#6d2a8a', '#ffffff', '#ffd23a']];
const BANNER = [['PECEL LELE', 'Ayam · Bebek · Lalapan'], ['NASI GORENG', 'Mie Goreng · Capcay'], ['SATE AYAM MADURA', 'Sate Kambing · Gule'], ['PENYETAN', 'Tempe · Tahu · Terong']];

const FONT = '"Arial Black", "Helvetica Neue", Impact, sans-serif';

/* ---------- tekstur ---------- */
const TX = {};
function fit(g, text, x, y, maxW, size, weight = 900, font = FONT) {
  let s = size;
  do { g.font = `${weight} ${s}px ${font}`; s -= 1; } while (g.measureText(text).width > maxW && s > 8);
  g.fillText(text, x, y);
}
function glass(g, x, y, w, h, tone = '#2d3a42') {
  const gr = g.createLinearGradient(x, y, x + w, y + h);
  gr.addColorStop(0, '#6f8796'); gr.addColorStop(.35, tone); gr.addColorStop(1, '#1d2328');
  g.fillStyle = gr; g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,.08)'; g.beginPath(); g.moveTo(x, y + h * .7); g.lineTo(x + w * .45, y); g.lineTo(x + w * .6, y); g.lineTo(x, y + h); g.fill();
}
function teralis(g, x, y, w, h, col = '#f1f1ee') {
  g.strokeStyle = col; g.lineWidth = 2.5;
  for (let k = 1; k < 6; k++) { g.beginPath(); g.moveTo(x + w * k / 6, y); g.lineTo(x + w * k / 6, y + h); g.stroke(); }
  g.beginPath(); g.moveTo(x, y + h / 2); g.lineTo(x + w, y + h / 2); g.stroke();
  for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + w * (k + .5) / 6, y + h / 2, w / 18, 0, TAU); g.stroke(); }
}
function roster(g, x, y, cols, rows, s, wall = '#e9e5dc') {
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x + c * s, y + r * s, s - 2, s - 2);
    g.fillStyle = '#3a3a38'; g.fillRect(x + c * s + 3, y + r * s + 3, s - 8, s - 8);
    g.fillStyle = wall; g.beginPath(); g.arc(x + c * s + s / 2 - 1, y + r * s + s / 2 - 1, s / 4, 0, TAU); g.fill();
  }
}
function frameWin(g, x, y, w, h, panes, frame = '#6a4a34', tone) {
  g.fillStyle = frame; g.fillRect(x - 5, y - 5, w + 10, h + 10);
  const pw = (w - (panes - 1) * 4) / panes;
  for (let k = 0; k < panes; k++) glass(g, x + k * (pw + 4), y, pw, h, tone);
  g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x - 9, y + h + 5, w + 18, 6);
}
function stains(g, x, y, w, h, r) {
  for (let i = 0; i < 10; i++) {
    const sx = x + r() * w, sw = 6 + r() * 22, sh = h * (.2 + r() * .6);
    const gr = g.createLinearGradient(0, y, 0, y + sh);
    gr.addColorStop(0, `rgba(60,55,45,${.02 + r() * .035})`); gr.addColorStop(1, 'rgba(60,55,45,0)');
    g.fillStyle = gr; g.fillRect(sx, y, sw, sh);
  }
}

function textures() {
  if (TX.plain) return TX;
  const r = rng(77);
  // dinding polos 3 m × 3.4 m: plester, noda air, plin bawah dengan lumut
  TX.plain = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#f2efe8'; g.fillRect(0, 0, w, h); noise(g, w, h, 5000, 150, 250, r);
    stains(g, 0, 0, w, h, r);
    g.fillStyle = 'rgba(0,0,0,.13)'; g.fillRect(0, 0, w, 5);
    g.fillStyle = '#aaa69b'; g.fillRect(0, h - 20, w, 20); g.fillStyle = 'rgba(0,0,0,.12)'; g.fillRect(0, h - 21, w, 2);
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(${50 + r() * 30},${62 + r() * 30},40,${.03 + r() * .06})`; g.beginPath(); g.ellipse(r() * w, h - 4 - r() * 18, 3 + r() * 8, 1 + r() * 3, 0, 0, TAU); g.fill(); }
  });
  // ruko: 6 varian × (lantai atas | lantai dasar); 1 sel = 1 petak 4.2 m
  TX.ruko = canvasTex(1536, 512, (g) => {
    for (let k = 0; k < 6; k++) {
      const ox = k * 256;
      g.fillStyle = '#f3f0e9'; g.fillRect(ox, 0, 256, 512); 
      for (let i = 0; i < 1500; i++) { const v = 150 + r() * 100; g.fillStyle = `rgba(${v},${v},${v},.08)`; g.fillRect(ox + r() * 256, r() * 512, 2, 2); }
      stains(g, ox, 0, 256, 200, r);
      g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(ox, 240, 256, 10);  // lis lantai
      g.fillStyle = '#d9d5cc'; g.fillRect(ox, 250, 256, 6);
      g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(ox + 252, 0, 4, 512); g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(ox, 0, 3, 512);
      upperRuko(g, ox, k, r); groundRuko(g, ox, 256, k, r);
    }
  });
  // rumah: 4 varian × (lantai atas | lantai dasar); 1 sel = 1 modul 3 m × 3.4 m
  TX.house = canvasTex(1024, 512, (g) => {
    for (let k = 0; k < 4; k++) {
      const ox = k * 256;
      g.fillStyle = '#f3f0e9'; g.fillRect(ox, 0, 256, 512);
      for (let i = 0; i < 1500; i++) { const v = 150 + r() * 100; g.fillStyle = `rgba(${v},${v},${v},.08)`; g.fillRect(ox + r() * 256, r() * 512, 2, 2); }
      stains(g, ox, 0, 256, 170, r);
      g.fillStyle = 'rgba(0,0,0,.14)'; g.fillRect(ox, 0, 256, 6); g.fillRect(ox, 250, 256, 6);
      // keramik dinding depan (1 m)
      const ky = 512 - 75;
      g.fillStyle = '#d8d3c6'; g.fillRect(ox, ky, 256, 75);
      g.strokeStyle = 'rgba(90,80,70,.35)'; g.lineWidth = 1.5;
      for (let y = ky; y < 512; y += 25) { g.beginPath(); g.moveTo(ox, y); g.lineTo(ox + 256, y); g.stroke(); }
      for (let x = ox; x < ox + 256; x += 25) { g.beginPath(); g.moveTo(x, ky); g.lineTo(x, 512); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(ox, ky - 4, 256, 4);
      upperHouse(g, ox, k, r); groundHouse(g, ox, 256, k, r);
    }
  });
  TX.roof = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 16; y++) {
      g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(0, y * 16 + 13, w, 3);
      for (let x = 0; x < 16; x++) { g.fillStyle = `rgba(0,0,0,${.04 + r() * .12})`; g.fillRect(x * 16 + (y % 2) * 8, y * 16, 15, 13); }
    }
    for (let i = 0; i < 30; i++) { g.fillStyle = `rgba(20,25,15,${.05 + r() * .08})`; g.beginPath(); g.ellipse(r() * w, r() * h, 10 + r() * 30, 5 + r() * 12, 0, 0, TAU); g.fill(); }
  });
  TX.slab = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#a9a59c'; g.fillRect(0, 0, w, h); noise(g, w, h, 6000, 70, 220, r); stains(g, 0, 0, w, h, r); });
  TX.big = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#e8e6e0'; g.fillRect(0, 0, w, h); noise(g, w, h, 2000, 150, 250, r);
    glass(g, 28, 50, 200, 130, '#34424e');
    g.fillStyle = '#d6d3cc'; g.fillRect(124, 50, 8, 130); g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(20, 184, 216, 8);
  });
  TX.mosque = canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#f5f3ec'; g.fillRect(0, 0, w, h); noise(g, w, h, 3000, 170, 250, r);
    g.fillStyle = '#c9b98e'; g.fillRect(0, 40, w, 14); g.fillRect(0, h - 40, w, 40);
    g.fillStyle = '#3f7d5a'; g.fillRect(0, 26, w, 14);
    g.fillStyle = '#d8ccab'; g.beginPath(); g.moveTo(58, 420); g.lineTo(58, 200); g.arc(128, 200, 70, Math.PI, 0); g.lineTo(198, 420); g.closePath(); g.fill();
    g.fillStyle = '#2f3a3a'; g.beginPath(); g.moveTo(72, 410); g.lineTo(72, 205); g.arc(128, 205, 56, Math.PI, 0); g.lineTo(184, 410); g.closePath(); g.fill();
    g.strokeStyle = '#c9b98e'; g.lineWidth = 5; g.beginPath(); g.moveTo(128, 150); g.lineTo(128, 410); g.moveTo(72, 270); g.lineTo(184, 270); g.stroke();
  });
  // papan nama: 16 panjang (512×64) + 16 pendek (256×64); sisi abu di bawah
  TX.sign = canvasTex(1024, 1024, (g) => {
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    SIGN_LONG.forEach(([t, s], i) => {
      const x = (i % 2) * 512, y = Math.floor(i / 2) * 64, [bg, fg, ac] = SIGN_COL[i % SIGN_COL.length];
      g.fillStyle = bg; g.fillRect(x, y, 512, 64);
      g.fillStyle = ac; g.fillRect(x, y, 512, 4); g.fillRect(x, y + 60, 512, 4);
      g.fillStyle = fg; fit(g, t, x + 256, y + 36, 480, 30);
      g.fillStyle = ac; fit(g, s, x + 256, y + 55, 440, 14, 700, 'Helvetica, Arial, sans-serif');
    });
    SIGN_SHORT.forEach((t, i) => {
      const x = (i % 4) * 256, y = 512 + Math.floor(i / 4) * 64, [bg, fg, ac] = SIGN_COL[(i + 3) % SIGN_COL.length];
      g.fillStyle = bg; g.fillRect(x, y, 256, 64);
      g.fillStyle = ac; g.fillRect(x, y, 256, 4); g.fillRect(x, y + 60, 256, 4);
      g.fillStyle = fg; fit(g, t, x + 128, y + 46, 230, 38);
    });
    g.fillStyle = '#8a8a86'; g.fillRect(0, 900, 1024, 124);
  }, false);
  TX.banner = canvasTex(512, 512, (g) => {
    g.textAlign = 'center';
    BANNER.forEach(([t, s], i) => {
      const y = i * 128;
      g.fillStyle = i % 2 ? '#fff3c4' : '#ffffff'; g.fillRect(0, y, 512, 128);
      g.fillStyle = '#c8202a'; g.fillRect(0, y + 4, 512, 6); g.fillRect(0, y + 118, 512, 6);
      g.fillStyle = '#c8202a'; fit(g, t, 256, y + 72, 470, 58);
      g.fillStyle = '#1d4fa0'; fit(g, s, 256, y + 106, 430, 24, 800, 'Helvetica, Arial, sans-serif');
    });
  }, false);
  // pagar besi (alpha), gerbang
  TX.fence = canvasTex(256, 128, (g) => {
    g.clearRect(0, 0, 256, 128); g.fillStyle = '#ffffff';
    g.fillRect(0, 14, 256, 7); g.fillRect(0, 112, 256, 8);
    for (let x = 4; x < 256; x += 16) { g.fillRect(x, 6, 5, 114); g.beginPath(); g.moveTo(x - 2, 8); g.lineTo(x + 2.5, 0); g.lineTo(x + 7, 8); g.fill(); }
    g.lineWidth = 3; g.strokeStyle = '#fff';
    for (let x = 0; x < 256; x += 64) { g.beginPath(); g.arc(x + 32, 66, 14, 0, TAU); g.stroke(); }
  });
  TX.gate = canvasTex(256, 128, (g) => {
    g.clearRect(0, 0, 256, 128); g.fillStyle = '#ffffff';
    g.fillRect(0, 0, 256, 8); g.fillRect(0, 120, 256, 8); g.fillRect(0, 60, 256, 6); g.fillRect(0, 0, 8, 128); g.fillRect(248, 0, 8, 128);
    for (let x = 14; x < 250; x += 12) g.fillRect(x, 0, 4, 128);
  });
  TX.kanopi = canvasTex(128, 128, (g) => {
    for (let x = 0; x < 128; x++) { const v = 200 + 55 * Math.cos(x / 16 * TAU); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(x, 0, 1, 128); }
    for (let i = 0; i < 300; i++) { g.fillStyle = `rgba(60,50,40,${.04 + r() * .06})`; g.fillRect(r() * 128, r() * 128, 2 + r() * 6, 1 + r() * 3); }
  });
  TX.yard = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#d0cbc1'; g.fillRect(0, 0, w, h); noise(g, w, h, 3000, 120, 230, r);
    g.strokeStyle = 'rgba(80,75,65,.35)'; g.lineWidth = 2;
    for (let k = 0; k <= 256; k += 64) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k, h); g.moveTo(0, k); g.lineTo(w, k); g.stroke(); }
  });
  TX.got = canvasTex(64, 128, (g) => {
    g.fillStyle = '#b9b5ab'; g.fillRect(0, 0, 64, 128);
    g.fillStyle = '#26291f'; g.fillRect(14, 0, 36, 128);
    for (let y = 0; y < 128; y += 4) { g.fillStyle = `rgba(70,90,40,${.15 + r() * .25})`; g.fillRect(14 + r() * 30, y, 4 + r() * 8, 3); }
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(12, 0, 3, 128); g.fillRect(49, 0, 3, 128);
    for (let y = 0; y < 128; y += 32) { g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(0, y, 14, 2); g.fillRect(50, y, 14, 2); }
  });
  return TX;
}

function upperRuko(g, ox, k, r) {
  const wall = '#f3f0e9';
  if (k === 0) {
    frameWin(g, ox + 30, 70, 78, 100, 2, '#5a3d2c'); frameWin(g, ox + 148, 70, 78, 100, 2, '#5a3d2c');
    teralis(g, ox + 30, 70, 78, 100, '#1d1d1d'); teralis(g, ox + 148, 70, 78, 100, '#1d1d1d');
    g.fillStyle = '#f7f7f4'; g.fillRect(ox + 160, 186, 62, 36); g.fillStyle = '#9a9a96'; g.beginPath(); g.arc(ox + 178, 204, 13, 0, TAU); g.fill();
    g.strokeStyle = '#6d6d6a'; g.lineWidth = 2; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(ox + 198, 192 + i * 8); g.lineTo(ox + 218, 192 + i * 8); g.stroke(); }
  } else if (k === 1) {
    g.fillStyle = '#c9ced2'; g.fillRect(ox + 18, 60, 220, 120);
    for (let i = 0; i < 4; i++) glass(g, ox + 24 + i * 54, 66, 48, 108, '#284a4d');
    g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(ox + 10, 182, 236, 8);
  } else if (k === 2) {
    g.fillStyle = '#c9ced2'; g.fillRect(ox + 58, 40, 140, 170); glass(g, ox + 64, 46, 62, 164); glass(g, ox + 130, 46, 62, 164);
    g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(ox + 10, 212, 236, 14);
    g.fillStyle = '#ddd9d0'; g.fillRect(ox + 8, 206, 240, 8);
    g.fillStyle = '#1d1d1d'; g.fillRect(ox + 10, 140, 236, 6);
    for (let x = ox + 14; x < ox + 246; x += 12) g.fillRect(x, 140, 3, 68);
  } else if (k === 3) {
    roster(g, ox + 22, 60, 5, 5, 22, wall);
    frameWin(g, ox + 160, 80, 66, 90, 1, '#5a3d2c');
  } else if (k === 4) {
    for (const x of [ox + 36, ox + 150]) {
      g.fillStyle = '#4f3a2a'; g.fillRect(x - 6, 44, 82, 168);
      g.fillStyle = '#3f6f4d'; g.fillRect(x, 50, 34, 156); g.fillRect(x + 36, 50, 34, 156);
      g.fillStyle = 'rgba(0,0,0,.35)'; for (let y = 56; y < 204; y += 8) { g.fillRect(x + 3, y, 28, 3); g.fillRect(x + 39, y, 28, 3); }
      g.fillStyle = '#e8e2d2'; g.beginPath(); g.arc(x + 35, 44, 41, Math.PI, 0); g.fill();
      g.fillStyle = '#4f3a2a'; g.beginPath(); g.arc(x + 35, 44, 34, Math.PI, 0); g.fill();
    }
  } else {
    frameWin(g, ox + 80, 60, 96, 90, 2, '#5a3d2c');
    g.fillStyle = '#ffffff'; g.fillRect(ox + 56, 168, 144, 46); g.strokeStyle = '#c8202a'; g.lineWidth = 3; g.strokeRect(ox + 58, 170, 140, 42);
    g.fillStyle = '#c8202a'; g.textAlign = 'center'; fit(g, 'DISEWAKAN', ox + 128, 200, 128, 22);
  }
}
function groundRuko(g, ox, oy, k, r) {
  const x0 = ox + 14, x1 = ox + 242, y0 = oy + 46, y1 = oy + 256;
  g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(x0 - 4, y0 - 6, x1 - x0 + 8, 6);
  const slats = (col, dark) => {
    g.fillStyle = col; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    for (let y = y0; y < y1; y += 6) { g.fillStyle = dark; g.fillRect(x0, y, x1 - x0, 2); }
    g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x0, y1 - 10, x1 - x0, 10);
    g.fillStyle = 'rgba(0,0,0,.15)'; for (let i = 0; i < 8; i++) g.fillRect(x0 + r() * 200, y0 + r() * 150, 8 + r() * 30, 2 + r() * 20);
  };
  const interior = (top, bottom) => {
    const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, top); gr.addColorStop(1, bottom);
    g.fillStyle = gr; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    g.fillStyle = '#8f908c'; g.fillRect(x0, y0, x1 - x0, 14); for (let y = y0; y < y0 + 14; y += 4) { g.fillStyle = '#6f706c'; g.fillRect(x0, y, x1 - x0, 1); }
    g.fillStyle = '#fbfbf2'; g.fillRect(x0 + 40, y0 + 22, 150, 5); g.fillStyle = 'rgba(255,255,230,.12)'; g.fillRect(x0, y0 + 14, x1 - x0, 50);
    g.fillStyle = '#9b958a'; g.fillRect(x0, y1 - 16, x1 - x0, 16);
  };
  const goods = (x, y, w, rows) => {
    for (let s = 0; s < rows; s++) {
      const yy = y + s * 38;
      g.fillStyle = '#5a4b3c'; g.fillRect(x, yy + 30, w, 4);
      for (let xx = x; xx < x + w - 6;) { const bw = 6 + r() * 14, hh = 12 + r() * 16; g.fillStyle = `hsl(${r() * 360},${18 + r() * 30}%,${28 + r() * 20}%)`; g.fillRect(xx, yy + 30 - hh, bw - 1, hh); xx += bw; }
    }
  };
  if (k === 0) slats('#a9aaa6', '#8d8e8a');
  else if (k === 4) { slats('#5f8f6a', '#4d7657'); g.strokeStyle = '#2f4f37'; g.lineWidth = 3; g.strokeRect(ox + 100, oy + 120, 56, 126); g.fillStyle = '#c9a94a'; g.fillRect(ox + 146, oy + 180, 5, 10); }
  else if (k === 1) {
    interior('#3a3128', '#5a4c3e'); goods(x0 + 8, y0 + 30, 212, 4);
    g.fillStyle = 'rgba(160,200,210,.55)'; g.fillRect(x0 + 60, y1 - 70, 110, 54); g.fillStyle = '#7a6a58'; g.fillRect(x0 + 60, y1 - 18, 110, 4);
    goods(x0 + 64, y1 - 86, 100, 1);
  } else if (k === 2) {
    g.fillStyle = '#8f908c'; g.fillRect(x0, y0, x1 - x0, 16);
    g.fillStyle = '#c8ccd0'; g.fillRect(x0, y0 + 16, x1 - x0, y1 - y0 - 16);
    glass(g, x0 + 6, y0 + 22, 70, y1 - y0 - 36, '#3c5966'); glass(g, x0 + 82, y0 + 22, 64, y1 - y0 - 30, '#2f4650'); glass(g, x0 + 152, y0 + 22, 70, y1 - y0 - 36, '#3c5966');
    g.fillStyle = 'rgba(255,255,255,.2)'; goods(x0 + 10, y0 + 70, 60, 3); goods(x0 + 156, y0 + 70, 60, 3);
    g.fillStyle = '#d0d4d8'; g.fillRect(x0 + 138, y0 + 110, 4, 40);
  } else if (k === 3) {
    interior('#262626', '#3b3a36');
    for (let s = 0; s < 4; s++) for (let t = 0; t < 2; t++) { const cx = x0 + 30 + t * 40, cy = y1 - 32 - s * 34; g.fillStyle = '#141414'; g.beginPath(); g.ellipse(cx, cy, 18, 16, 0, 0, TAU); g.fill(); g.fillStyle = '#555'; g.beginPath(); g.ellipse(cx, cy, 7, 6, 0, 0, TAU); g.fill(); }
    g.fillStyle = '#7d7f80'; g.fillRect(x0 + 110, y0 + 40, 100, 60);
    g.strokeStyle = '#2b2b2b'; g.lineWidth = 3; for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(x0 + 118 + i * 11, y0 + 48); g.lineTo(x0 + 118 + i * 11, y0 + 70 + (i % 3) * 8); g.stroke(); }
    for (const [cx, c] of [[x0 + 140, '#1f4fa8'], [x0 + 185, '#b3261e']]) { g.fillStyle = c; g.fillRect(cx - 18, y1 - 76, 36, 60); g.fillStyle = 'rgba(0,0,0,.25)'; g.fillRect(cx - 18, y1 - 60, 36, 4); g.fillRect(cx - 18, y1 - 36, 36, 4); }
    g.fillStyle = 'rgba(0,0,0,.3)'; g.beginPath(); g.ellipse(x0 + 120, y1 - 8, 60, 6, 0, 0, TAU); g.fill();
  } else {
    interior('#4d3628', '#6a503c');
    g.fillStyle = '#ffffff'; g.fillRect(x0 + 30, y0 + 30, 170, 44); g.fillStyle = '#c8202a'; g.textAlign = 'center'; fit(g, 'MENU HARI INI', x0 + 115, y0 + 50, 150, 18);
    g.fillStyle = '#1d4fa0'; fit(g, 'Pecel · Rawon · Soto', x0 + 115, y0 + 68, 150, 13, 700, 'Helvetica, Arial, sans-serif');
    g.fillStyle = 'rgba(170,205,215,.6)'; g.fillRect(x0 + 24, y1 - 84, 180, 46);
    for (let i = 0; i < 6; i++) { g.fillStyle = ['#d97a2b', '#6b8e23', '#8b4513', '#e8c547', '#b5331f', '#efe6d0'][i]; g.fillRect(x0 + 30 + i * 29, y1 - 66, 24, 12); }
    g.fillStyle = '#8b6b4a'; g.fillRect(x0 + 24, y1 - 38, 180, 22);
    g.fillStyle = '#b8372f'; for (const sx of [x0 + 10, x0 + 214]) { g.fillRect(sx, y1 - 40, 16, 4); g.fillRect(sx + 2, y1 - 36, 3, 20); g.fillRect(sx + 11, y1 - 36, 3, 20); }
  }
}
function upperHouse(g, ox, k, r) {
  if (k === 0) { frameWin(g, ox + 68, 70, 120, 110, 2); teralis(g, ox + 68, 70, 120, 110, '#1d1d1d'); }
  else if (k === 1) { g.fillStyle = '#c9ced2'; g.fillRect(ox + 40, 62, 176, 126); glass(g, ox + 46, 68, 80, 114, '#2b474b'); glass(g, ox + 130, 68, 80, 114, '#2b474b'); }
  else if (k === 2) {
    frameWin(g, ox + 78, 40, 100, 200, 2);
    g.fillStyle = '#1d1d1d'; g.fillRect(ox + 20, 150, 216, 6); for (let x = ox + 24; x < ox + 236; x += 12) g.fillRect(x, 150, 3, 96);
  } else { roster(g, ox + 34, 80, 4, 4, 22); frameWin(g, ox + 150, 80, 70, 90, 1); }
}
function groundHouse(g, ox, oy, k, r) {
  const fl = oy + 256;
  if (k === 0) {
    roster(g, ox + 74, oy + 12, 5, 1, 22);
    g.fillStyle = '#5c3f2b'; g.fillRect(ox + 66, oy + 46, 124, fl - oy - 46);
    for (const x of [ox + 72, ox + 130]) { g.fillStyle = '#7a5236'; g.fillRect(x, oy + 52, 54, fl - oy - 58); g.fillStyle = 'rgba(0,0,0,.25)'; g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.strokeRect(x + 8, oy + 62, 38, 70); g.strokeRect(x + 8, oy + 142, 38, 50); }
    g.fillStyle = '#d6b25a'; g.fillRect(ox + 122, oy + 140, 4, 12); g.fillRect(ox + 132, oy + 140, 4, 12);
  } else if (k === 1) {
    roster(g, ox + 40, oy + 20, 8, 1, 22);
    frameWin(g, ox + 34, oy + 70, 188, 100, 3); teralis(g, ox + 34, oy + 70, 188, 100, r() > .5 ? '#f1f1ee' : '#1d1d1d');
  } else if (k === 2) {
    frameWin(g, ox + 56, oy + 66, 144, 104, 2, '#7a5236');
    g.fillStyle = 'rgba(235,220,190,.75)'; g.fillRect(ox + 56, oy + 66, 30, 104); g.fillRect(ox + 170, oy + 66, 30, 104);
    g.fillStyle = '#7a5236'; g.fillRect(ox + 50, oy + 58, 156, 6);
  } else {
    g.fillStyle = '#5c3f2b'; g.fillRect(ox + 28, oy + 48, 76, fl - oy - 48); g.fillStyle = '#7a5236'; g.fillRect(ox + 34, oy + 54, 64, fl - oy - 60);
    g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = 2; g.strokeRect(ox + 44, oy + 64, 44, 60); g.strokeRect(ox + 44, oy + 134, 44, 60);
    g.fillStyle = '#d6b25a'; g.fillRect(ox + 88, oy + 140, 4, 12);
    frameWin(g, ox + 140, oy + 74, 86, 92, 2); teralis(g, ox + 140, oy + 74, 86, 92, '#1d1d1d');
  }
  g.fillStyle = 'rgba(0,0,0,.2)'; g.fillRect(ox, fl - 4, 256, 4);
}

/* ---------- bangunan ---------- */
export function buildKit(map, group, roadDist) {
  const T = textures();
  const col = new THREE.Color();
  const tint = (hex, j, amt = .06) => { col.set(hex); const hsl = {}; col.getHSL(hsl); col.setHSL(hsl.h, hsl.s, Math.min(1, hsl.l * (1 - amt + 2 * amt * j))); return { r: col.r, g: col.g, b: col.b }; };
  const rgb = (hex) => { col.set(hex); return { r: col.r, g: col.g, b: col.b }; };
  const W = rgb('#ffffff');

  const B = {
    plain: new GeoBuf(true), ruko: new GeoBuf(true), house: new GeoBuf(true), big: new GeoBuf(true), mosque: new GeoBuf(true),
    roof: new GeoBuf(true), slab: new GeoBuf(true), sign: new GeoBuf(true), kanopi: new GeoBuf(true), kanopiT: new GeoBuf(true),
    fence: new GeoBuf(true), gate: new GeoBuf(true), yard: new GeoBuf(true), solid: new GeoBuf(true), banner: new GeoBuf(true), tarp: new GeoBuf(true),
  };
  const extra = [], tanks = [], domes = [], motors = [], carts = [];
  const bgrid = new Map(), cell = 20, key = (i, j) => i * 100003 + j;
  map.buildings.forEach((b, bi) => {
    const xs = b.p.filter((_, i) => i % 2 === 0), zs = b.p.filter((_, i) => i % 2 === 1);
    for (let i = Math.floor(Math.min(...xs) / cell); i <= Math.floor(Math.max(...xs) / cell); i++)
      for (let j = Math.floor(Math.min(...zs) / cell); j <= Math.floor(Math.max(...zs) / cell); j++) { const k = key(i, j); if (!bgrid.has(k)) bgrid.set(k, []); bgrid.get(k).push(bi); }
  });
  const inBuilding = (x, z, except = -1) => (bgrid.get(key(Math.floor(x / cell), Math.floor(z / cell))) || []).some(bi => bi !== except && pointInPoly(x, z, map.buildings[bi].p));
  const free = (x, z, me, pad = .3) => !inBuilding(x, z, me) && roadDist(x, z) > pad;

  const ATR = 1536, ATH = 1024;
  const rukoUV = (k, upper) => [(k * 256 + 3) / ATR, ((k + 1) * 256 - 3) / ATR, upper ? .502 : .002, upper ? .998 : .498];
  const houseUV = (k, upper) => [(k * 256 + 3) / ATH, ((k + 1) * 256 - 3) / ATH, upper ? .502 : .002, upper ? .998 : .498];

  for (let bi = 0; bi < map.buildings.length; bi++) {
    const b = map.buildings[bi], p = b.p, n = p.length / 2, h = b.h, j = b.c, kind = b.k;
    if (b.skip) continue;                                             // digambar oleh landmarks.js
    const pal = kind === 'ruko' ? RUKO : kind === 'worship' ? ['#ffffff'] : WALL;
    const wc = tint(pal[Math.floor(j * 997) % pal.length], (j * 13.7) % 1);
    const side = kind === 'ruko' && hash(bi, 2) < .55 ? tint('#c4bfb4', hash(bi, 3), .08) : wc;   // dinding samping ruko sering tanpa cat
    const gable = (kind === 'house' || kind === 'shed') && b.rf === 'hip' && b.ob && hash(bi, 4) < .38;
    let u = 0;
    for (let i = 0; i < n; i++) {
      const ax = p[i * 2], az = p[i * 2 + 1], bx = p[((i + 1) % n) * 2], bz = p[((i + 1) % n) * 2 + 1];
      const L = Math.hypot(bx - ax, bz - az); if (L < .05) continue;
      if (kind === 'big' || kind === 'worship') {
        const buf = kind === 'big' ? B.big : B.mosque, vs = kind === 'big' ? 1 / 3.8 : 1 / 5.5;
        const u1 = u + Math.max(1, Math.round(L / 3)); buf.wall(ax, az, bx, bz, 0, h, u, u1, 0, h * vs, wc); u = u1; continue;
      }
      if (i === b.f && (kind === 'ruko' || kind === 'house')) facade(bi, b, ax, az, bx, bz, L, wc);
      else B.plain.wall(ax, az, bx, bz, 0, h, u, u + L / 3, 0, h / 3.4, kind === 'ruko' ? side : wc);
      u += L / 3;
    }
    if (b.rf === 'hip' && b.ob) {
      const rc = tint(ROOF[Math.floor(j * 7919) % ROOF.length], (j * 31.3) % 1, .1);
      gable ? gableRoof(b.ob, h, rc, wc) : hipRoof(B.roof, b.ob, h, rc);
    } else {
      polyFill(B.slab, p, h, 1 / 4, tint('#b9b5ab', (j * 5.1) % 1, .12));
      const pc = kind === 'ruko' ? wc : wc;
      for (let i = 0; i < n; i++) {
        const ax = p[i * 2], az = p[i * 2 + 1], bx = p[((i + 1) % n) * 2], bz = p[((i + 1) % n) * 2 + 1];
        if (Math.hypot(bx - ax, bz - az) < .05) continue;
        const buf = kind === 'big' ? B.big : kind === 'worship' ? B.mosque : B.plain;
        buf.wall(ax, az, bx, bz, h, h + .6, 0, .01, .01, .02, pc);
        buf.wall(bx, bz, ax, az, h, h + .6, 0, .01, .01, .02, pc);
      }
      let cx = 0, cz = 0, ar = 0;
      for (let i = 0; i < n; i++) { cx += p[i * 2]; cz += p[i * 2 + 1]; const k = ((i + 1) % n) * 2; ar += p[i * 2] * p[k + 1] - p[k] * p[i * 2 + 1]; }
      cx /= n; cz /= n;
      if ((kind === 'ruko' || kind === 'house') && hash(bi, 7) < .6) tanks.push([cx + 1, h, cz, hash(bi, 8)]);
      if (kind === 'worship') {
        domes.push([cx, h, cz, Math.min(b.landmark ? 13 : 9, Math.sqrt(Math.abs(ar / 2)) / 3.2)]);
        if (b.landmark && map.spawn) {
          let bk = 0, bd = 1e9;
          for (let i = 0; i < n; i++) { const d = Math.hypot(p[i * 2] - map.spawn.x, p[i * 2 + 1] - map.spawn.z); if (d < bd) { bd = d; bk = i; } }
          const tx = p[bk * 2] + (cx - p[bk * 2]) * .06, tz = p[bk * 2 + 1] + (cz - p[bk * 2 + 1]) * .06;
          group.add(minaret(tx, tz)); map.meetTower = [tx, tz];
        }
      }
    }
  }

  function facade(bi, b, ax, az, bx, bz, L, wc) {
    const h = b.h, dx = (bx - ax) / L, dz = (bz - az) / L, nx = dz, nz = -dx;
    const at = (s, o = 0) => [ax + dx * s + nx * o, az + dz * s + nz * o];
    const fd = b.fd;
    if (b.k === 'ruko') {
      const nb = Math.max(1, Math.round(L / 4.2)), bw = L / nb;
      const g0 = Math.floor(hash(bi, 11) * 6), u0 = Math.floor(hash(bi, 12) * 6);
      const floors = [[0, 3.6, false]];
      for (let y = 3.6; y + 3.4 <= h - .2; y += 3.4) floors.push([y, y + 3.4, true]);
      const top = floors[floors.length - 1][1];
      for (let q = 0; q < nb; q++) {
        const [x0, z0] = at(q * bw), [x1, z1] = at((q + 1) * bw);
        for (const [y0, y1, up] of floors) {
          const k = up ? (hash(bi, 40 + q) < .75 ? u0 : Math.floor(hash(bi, 60 + q) * 6)) : (hash(bi, 20 + q) < .55 ? g0 : Math.floor(hash(bi, 30 + q) * 6));
          const [uu0, uu1, vv0, vv1] = rukoUV(k, up);
          B.ruko.wall(x0, z0, x1, z1, y0, y1, uu1, uu0, vv0, vv1, wc);
        }
        if (top < h) B.plain.wall(x0, z0, x1, z1, top, h, 0, bw / 3, top / 3.4, h / 3.4, wc);
      }
      // kanopi
      if (hash(bi, 5) < .85) {
        const [kc, trans] = KANOPI[Math.floor(hash(bi, 13) * KANOPI.length)];
        const buf = trans ? B.kanopiT : B.kanopi, c = tint(kc, hash(bi, 14), .05);
        const dk = 1.2 + hash(bi, 15) * .8, yw = 3.4, yo = 3.05;
        const A = at(.05, 0), Bp = at(L - .05, 0), C = at(L - .05, dk), D = at(.05, dk);
        const sl = Math.hypot(dk, yw - yo);
        buf.face([[A[0], yw, A[1]], [Bp[0], yw, Bp[1]], [C[0], yo, C[1]], [D[0], yo, D[1]]], [nx * .2, 1, nz * .2], [[0, 0], [L / 2, 0], [L / 2, sl / 2], [0, sl / 2]], c);
        buf.face([[D[0], yo - .18, D[1]], [C[0], yo - .18, C[1]], [C[0], yo, C[1]], [D[0], yo, D[1]]], [nx, 0, nz], [[0, 0], [L / 2, 0], [L / 2, .05], [0, .05]], c);
      }
      // papan nama
      if (hash(bi, 6) < .88) {
        const per = nb >= 3 && hash(bi, 16) < .45;
        const items = per ? Array.from({ length: nb }, (_, q) => [q * bw + bw * .07, bw * .86, q]) : [[(L - Math.min(L * .88, 10)) / 2, Math.min(L * .88, 10), 0]];
        const sh = floors.length > 2 ? 1 : .8, y0 = 3.55;
        for (const [s0, sw, q] of items) {
          if (sw < 1.8) continue;
          const long = sw / sh > 5.5, idx = Math.floor(hash(bi, 70 + q) * 16);
          const uv = long ? [(idx % 2) * 512, Math.floor(idx / 2) * 64, 512] : [(idx % 4) * 256, 512 + Math.floor(idx / 4) * 64, 256];
          const U0 = (uv[0] + 2) / 1024, U1 = (uv[0] + uv[2] - 2) / 1024, V1 = 1 - (uv[1] + 1) / 1024, V0 = 1 - (uv[1] + 63) / 1024;
          const [sx, sz] = at(s0 + sw / 2, .1);
          signBox(sx, sz, dx, dz, sw / 2, .08, y0, y0 + sh, [U0, U1, V0, V1]);
        }
      }
      // motor parkir & tenda
      if (fd >= 2.3) {
        const nm = Math.floor(hash(bi, 17) * 4);
        for (let m = 0; m < nm; m++) {
          const s = .9 + hash(bi, 80 + m) * Math.max(.1, L - 1.8), [mx, mz] = at(s, 1.15);
          if (!free(mx, mz, -1, .5)) continue;
          const a = Math.atan2(nz, nx) + (hash(bi, 90 + m) - .5) * .5 + (hash(bi, 95 + m) < .5 ? Math.PI : 0);
          motors.push([mx, mz, a, hash(bi, 100 + m)]); extra.push({ circle: [mx, mz, .55] });
        }
      }
      if (fd >= 3.2 && hash(bi, 18) < .1 && L > 3.5) tent(bi, at, L, Math.min(2.5, fd - .6), nx, nz, dx, dz);
    } else {
      const nm = Math.max(1, Math.round(L / 3)), mw = L / nm, two = h > 6;
      const door = nm === 1 ? 0 : Math.floor(hash(bi, 21) * nm);
      const gk = hash(bi, 22) < .5 ? 0 : 3, wk = hash(bi, 23) < .5 ? 1 : 2, uk = Math.floor(hash(bi, 24) * 4);
      for (let q = 0; q < nm; q++) {
        const [x0, z0] = at(q * mw), [x1, z1] = at((q + 1) * mw);
        const k = q === door ? gk : (hash(bi, 25 + q) < .8 ? wk : 3 - wk);
        const [uu0, uu1, vv0, vv1] = houseUV(k, false);
        B.house.wall(x0, z0, x1, z1, 0, Math.min(3.4, h), uu1, uu0, vv0, vv1, wc);
        if (two) { const [a0, a1, b0, b1] = houseUV(q === door && uk === 3 ? 2 : uk, true); B.house.wall(x0, z0, x1, z1, 3.4, Math.min(6.8, h), a1, a0, b0, b1, wc); }
        const top = two ? 6.8 : 3.4;
        if (h > top + .05) B.plain.wall(x0, z0, x1, z1, top, h, 0, mw / 3, top / 3.4, h / 3.4, wc);
      }
      // halaman berpagar
      let yard = 0;
      if (fd >= 2.2 && hash(bi, 26) < .8 && L > 2.5) {
        let o = Math.min(fd - .5, 5);
        for (let it = 0; it < 4 && o > 1.2; it++) {
          const A2 = at(0, o), B2 = at(L, o), M2 = at(L / 2, o);
          const d = Math.min(roadDist(...A2), roadDist(...B2), roadDist(...M2));
          if (d < .25) o -= .25 - d + .05; else break;
        }
        const A2 = at(0, o), B2 = at(L, o);
        if (o > 1.2 && !inBuilding(...A2, bi) && !inBuilding(...B2, bi) && !inBuilding(...at(L / 2, o * .5), bi)) {
          yard = o;
          const [x0, z0] = at(0), [x1, z1] = at(L);
          polyFill(B.yard, [x0, z0, x1, z1, B2[0], B2[1], A2[0], A2[1]], .03, 1 / 2, tint('#ffffff', hash(bi, 27), .1));
          const fc = hash(bi, 28) < .5 ? wc : tint(['#f2f2ee', '#c9c3b6', '#9a9285', '#e7d9c0'][Math.floor(hash(bi, 29) * 4)], .5);
          const bc = rgb(BARS[Math.floor(hash(bi, 30) * BARS.length)]);
          const gw = Math.min(3, L * .45), gs = (L - gw) * hash(bi, 31);
          fenceRun(at(0, o), at(gs, o), fc, bc, false);
          fenceRun(at(gs, o), at(gs + gw, o), fc, bc, true);
          fenceRun(at(gs + gw, o), at(L, o), fc, bc, false);
          fenceRun(at(0, .05), at(0, o), fc, bc, false);
          fenceRun(at(L, o), at(L, .05), fc, bc, false);
          extra.push({ poly: [x0, z0, x1, z1, B2[0], B2[1], A2[0], A2[1]] });
        }
      }
      // teras
      const space = yard ? yard - .5 : fd !== undefined ? fd - .4 : 1.6;
      if (hash(bi, 32) < .6 && space > 1.1) {
        const dk = Math.min(1.8, space), short = L < 6;
        const s0 = short ? .15 : L * (.1 + hash(bi, 33) * .2), s1 = short ? L - .15 : Math.min(L - .15, s0 + L * .55);
        const yw = Math.min(3.05, h - .3), yo = yw - .4;
        const rc = b.rf === 'hip' ? tint(ROOF[Math.floor(b.c * 7919) % ROOF.length], (b.c * 31.3) % 1, .1) : tint('#b9b5ab', .5);
        const A = at(s0 - .1, 0), Bq = at(s1 + .1, 0), C = at(s1 + .1, dk), D = at(s0 - .1, dk);
        const sl = Math.hypot(dk, .4), buf = b.rf === 'hip' ? B.roof : B.slab;
        buf.face([[A[0], yw, A[1]], [Bq[0], yw, Bq[1]], [C[0], yo, C[1]], [D[0], yo, D[1]]], [nx * .2, 1, nz * .2], [[0, 0], [(s1 - s0) / 2.2, 0], [(s1 - s0) / 2.2, sl / 2.2], [0, sl / 2.2]], rc);
        buf.face([[D[0], yo - .15, D[1]], [C[0], yo - .15, C[1]], [C[0], yo, C[1]], [D[0], yo, D[1]]], [nx, 0, nz], [[0, 0], [1, 0], [1, .05], [0, .05]], rc);
        const pc = tint('#f4f2ec', hash(bi, 34), .05);
        for (const s of [s0 + .1, s1 - .1]) { const [px, pz] = at(s, dk - .15); B.solid.box(px, pz, dx, dz, .1, .1, 0, yo, pc); }
        const [tx, tz] = at((s0 + s1) / 2, dk / 2);
        B.solid.box(tx, tz, dx, dz, (s1 - s0) / 2 + .1, dk / 2, 0, .18, tint('#cfc7b8', hash(bi, 35), .06));
      }
      if (fd >= 2 && !yard && hash(bi, 36) < .05) { const [cx, cz] = at(L * hash(bi, 37), 1); if (free(cx, cz, -1, .6)) { carts.push([cx, cz, Math.atan2(dz, dx), hash(bi, 38)]); extra.push({ circle: [cx, cz, .8] }); } }
    }
  }

  function signBox(cx, cz, ux, uz, hl, hw, y0, y1, [U0, U1, V0, V1]) {
    const vx = -uz, vz = ux, nx = uz, nz = -ux;  // normal depan = arah luar dinding
    const P = (s, t, y) => [cx + ux * s + nx * t, y, cz + uz * s + nz * t];
    const g = [.01, .01], gr = [[.02, .02], [.03, .02], [.03, .03], [.02, .03]];
    B.sign.face([P(-hl, hw, y0), P(hl, hw, y0), P(hl, hw, y1), P(-hl, hw, y1)], [nx, 0, nz], [[U1, V0], [U0, V0], [U0, V1], [U1, V1]], W);
    B.sign.face([P(-hl, -hw, y1), P(hl, -hw, y1), P(hl, hw, y1), P(-hl, hw, y1)], [0, 1, 0], gr, W);
    B.sign.face([P(-hl, -hw, y0), P(hl, -hw, y0), P(hl, hw, y0), P(-hl, hw, y0)], [0, -1, 0], gr, W);
    B.sign.face([P(hl, -hw, y0), P(hl, hw, y0), P(hl, hw, y1), P(hl, -hw, y1)], [ux, 0, uz], gr, W);
    B.sign.face([P(-hl, -hw, y0), P(-hl, hw, y0), P(-hl, hw, y1), P(-hl, -hw, y1)], [-ux, 0, -uz], gr, W);
    void vx; void vz; void g;
  }

  function fenceRun(P, Q, fc, bc, gate) {
    const L = Math.hypot(Q[0] - P[0], Q[1] - P[1]); if (L < .2) return;
    const ux = (Q[0] - P[0]) / L, uz = (Q[1] - P[1]) / L, mx = (P[0] + Q[0]) / 2, mz = (P[1] + Q[1]) / 2;
    if (gate) {
      B.gate.wall(P[0], P[1], Q[0], Q[1], .02, 1.6, 0, L / 1.6, 0, 1, bc);
    } else {
      B.solid.box(mx, mz, ux, uz, L / 2, .09, 0, .65, fc);
      B.fence.wall(P[0], P[1], Q[0], Q[1], .65, 1.5, 0, L / 1.6, 0, 1, bc);
      const np = Math.max(1, Math.round(L / 2.6));
      for (let k = 0; k <= np; k++) {
        const s = k / np * L, px = P[0] + ux * s, pz = P[1] + uz * s;
        B.solid.box(px, pz, ux, uz, .15, .15, 0, 1.62, fc); B.solid.box(px, pz, ux, uz, .19, .19, 1.62, 1.72, fc);
      }
    }
  }

  function tent(bi, at, L, dk, nx, nz, dx, dz) {
    const w = Math.min(3.2, L - .4), s0 = (L - w) * hash(bi, 41), o0 = .25;
    const tc = tint(['#2b6cb0', '#e26a1d', '#2f8f5b', '#c8202a'][Math.floor(hash(bi, 42) * 4)], .5);
    const pole = rgb('#5d5f61');
    const corners = [[s0, o0], [s0 + w, o0], [s0 + w, o0 + dk], [s0, o0 + dk]];
    for (const [s, o] of corners) { const [x, z] = at(s, o); B.solid.box(x, z, dx, dz, .03, .03, 0, 2.3, pole, .5, false); }
    const yr = 2.65, ye = 2.3, mid = o0 + dk / 2;
    const Pt = (s, o, y) => { const [x, z] = at(s, o); return [x, y, z]; };
    B.tarp.face([Pt(s0 - .1, o0 - .15, ye), Pt(s0 + w + .1, o0 - .15, ye), Pt(s0 + w + .1, mid, yr), Pt(s0 - .1, mid, yr)], [-nx, 1, -nz], [[0, 0], [1, 0], [1, 1], [0, 1]], tc);
    B.tarp.face([Pt(s0 - .1, o0 + dk + .15, ye), Pt(s0 + w + .1, o0 + dk + .15, ye), Pt(s0 + w + .1, mid, yr), Pt(s0 - .1, mid, yr)], [nx, 1, nz], [[0, 0], [1, 0], [1, 1], [0, 1]], tc);
    const bk = Math.floor(hash(bi, 43) * 4), V1 = 1 - bk * .25 - .004, V0 = V1 - .242;
    B.banner.face([Pt(s0, o0 + dk + .16, 1.72), Pt(s0 + w, o0 + dk + .16, 1.72), Pt(s0 + w, o0 + dk + .16, 2.3), Pt(s0, o0 + dk + .16, 2.3)], [nx, 0, nz], [[1, V0], [0, V0], [0, V1], [1, V1]], W);
    const [tx, tz] = at(s0 + w / 2, o0 + dk * .45);
    B.solid.box(tx, tz, dx, dz, w * .38, .35, 0, .72, rgb('#8b6b4a'));
    const poly = []; for (const [s, o] of corners) poly.push(...at(s, o));
    extra.push({ poly });
  }

  function gableRoof(ob, h, rc, wc) {
    let [cx, cz, L, Wd, a] = ob;
    let ux = Math.cos(a), uz = Math.sin(a);
    if (Wd > L) { [L, Wd] = [Wd, L]; [ux, uz] = [-uz, ux]; }
    const vx = -uz, vz = ux, hl = L / 2, hw = Wd / 2, ov = .35, ev = .45, t30 = Math.tan(30 * Math.PI / 180);
    const rh = Math.min(3, hw * t30), y0 = h - .1, yr = y0 + rh, ye = y0 - ev * t30;
    const P = (s, t, y) => [cx + ux * s + vx * t, y, cz + uz * s + vz * t];
    const sl = Math.hypot(hw + ev, rh + ev * t30) / 2.2;
    for (const sg of [1, -1]) {
      const nn = [vx * sg * t30, 1, vz * sg * t30];
      B.roof.face([P(-hl - ov, sg * (hw + ev), ye), P(hl + ov, sg * (hw + ev), ye), P(hl + ov, 0, yr), P(-hl - ov, 0, yr)], nn,
        [[0, 0], [(L + 2 * ov) / 2.2, 0], [(L + 2 * ov) / 2.2, sl], [0, sl]], rc);
      B.plain.face([P(sg * hl, -hw, h - .02), P(sg * hl, hw, h - .02), P(sg * hl, 0, yr)], [ux * sg, 0, uz * sg], [[0, h / 3.4], [Wd / 3, h / 3.4], [Wd / 6, yr / 3.4]], wc);
    }
  }

  /* ---------- tiang listrik, kabel, selokan ---------- */
  const poles = [], trafos = [], cable = [];
  const sag = (A, Bp, s) => {
    const N = 8;
    for (let k = 0; k < N; k++) {
      const t0 = k / N, t1 = (k + 1) / N;
      const f = (t) => [A[0] + (Bp[0] - A[0]) * t, A[1] + (Bp[1] - A[1]) * t - s * 4 * t * (1 - t), A[2] + (Bp[2] - A[2]) * t];
      cable.push(...f(t0), ...f(t1));
    }
  };
  const POLE_ROADS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'living_street', 'unclassified', 'service', 'trunk']);
  const GOT_ROADS = new Set(['tertiary', 'residential', 'living_street', 'unclassified', 'service']);
  const fronts = map.buildings.map((b, bi) => b.f === undefined ? null : bi);
  map.roads.forEach((r, ri) => {
    if (GOT_ROADS.has(r.t)) { ribbon(B.got || (B.got = new GeoBuf(true)), r.p, r.w / 2, r.w / 2 + .45, .016, 1 / 1.5, true); ribbon(B.got, r.p, -r.w / 2 - .45, -r.w / 2, .016, 1 / 1.5, true); }
    if (!POLE_ROADS.has(r.t)) return;
    const p = r.p, sg = hash(ri, 1) < .5 ? 1 : -1, off = r.w / 2 + .45, step = r.t === 'service' || r.t === 'living_street' ? 34 : 40;
    let carry = step * hash(ri, 2), prev = null;
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], L = Math.hypot(bx - ax, bz - az);
      if (L < .01) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz * sg, nz = ux * sg;
      let s = carry;
      while (s < L) {
        let placed = null;
        for (const dsh of [0, 3, -3, 6, -6]) {
          const ss = Math.min(L, Math.max(0, s + dsh)), x = ax + ux * ss + nx * off, z = az + uz * ss + nz * off;
          if (Math.hypot(x, z) < map.area.r && free(x, z, -1, .25) && !(map.noPole || []).some(p => pointInPoly(x, z, p))) { placed = [x, z, Math.atan2(nz, nx)]; break; }
        }
        if (placed) {
          const [x, z, a] = placed, cx = Math.cos(a), cz = Math.sin(a);
          poles.push(placed); extra.push({ circle: [x, z, .2] });
          if (hash(poles.length, 3) < .14) trafos.push(placed);
          if (prev && Math.hypot(prev[0] - x, prev[1] - z) < 60) {
            const pa = Math.cos(prev[2]), pb = Math.sin(prev[2]);
            for (const o of [-.62, .62]) sag([prev[0] + pa * o, 8.62, prev[1] + pb * o], [x + cx * o, 8.62, z + cz * o], .35);
            sag([prev[0] + pa * .2, 6.7, prev[1] + pb * .2], [x + cx * .2, 6.7, z + cz * .2], .7);
          }
          prev = placed;
          // sambungan ke rumah
          let nd = 0;
          for (const bi of new Set([...(bgrid.get(key(Math.floor(x / cell), Math.floor(z / cell))) || [])])) {
            if (nd >= 2 || fronts[bi] === null) continue;
            const b = map.buildings[bi], k = b.f, q = b.p, m = q.length / 2;
            const fx0 = q[k * 2], fz0 = q[k * 2 + 1], fx1 = q[((k + 1) % m) * 2], fz1 = q[((k + 1) % m) * 2 + 1];
            const tx = (fx0 + fx1) / 2, tz = (fz0 + fz1) / 2, d = Math.hypot(tx - x, tz - z);
            if (d > 3 && d < 16 && hash(bi, 50) < .6) { sag([x, 6.5, z], [tx, Math.min(b.h - .4, 3.3), tz], .25 + d * .02); nd++; }
          }
        }
        s += step * (.85 + hash(poles.length, 4) * .3);
      }
      carry = s - L;
    }
  });

  /* ---------- mesh ---------- */
  const mat = (o) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85, ...o });
  const add = (buf, m, cast = true, dekat = 0) => { if (!buf || !buf.i.length) return; const mesh = new THREE.Mesh(buf.build(), m); if (dekat) mesh.userData.dekat = dekat;      // dekat: di HP hanya digambar sampai jarak ini (ringan.js)
    mesh.castShadow = cast; mesh.receiveShadow = true; group.add(mesh); };
  add(B.plain, mat({ map: T.plain }));
  add(B.ruko, mat({ map: T.ruko }));
  add(B.house, mat({ map: T.house }));
  add(B.big, mat({ map: T.big }));
  add(B.mosque, mat({ map: T.mosque }));
  add(B.roof, mat({ map: T.roof, roughness: .75, side: THREE.DoubleSide }));
  add(B.slab, mat({ map: T.slab, roughness: .95, side: THREE.DoubleSide }));
  add(B.sign, mat({ map: T.sign, roughness: .5, emissive: 0xffffff, emissiveMap: T.sign, emissiveIntensity: .12 }), true, 150);
  add(B.kanopi, mat({ map: T.kanopi, roughness: .45, metalness: .3, side: THREE.DoubleSide }), true, 120);
  add(B.kanopiT, mat({ map: T.kanopi, roughness: .3, side: THREE.DoubleSide, transparent: true, opacity: .72, depthWrite: false }), false, 90);
  add(B.fence, mat({ map: T.fence, alphaTest: .5, side: THREE.DoubleSide, roughness: .5, metalness: .4 }), true, 90);
  add(B.gate, mat({ map: T.gate, alphaTest: .5, side: THREE.DoubleSide, roughness: .5, metalness: .4 }), true, 90);
  add(B.yard, mat({ map: T.yard, roughness: .9 }), false);
  add(B.solid, mat({ map: T.plain, roughness: .9 }));
  add(B.banner, mat({ map: T.banner, side: THREE.DoubleSide, roughness: .8 }), true, 120);
  add(B.tarp, mat({ roughness: .7, side: THREE.DoubleSide }), true, 120);
  add(B.got, mat({ map: T.got, roughness: .9 }), false, 60);

  if (tanks.length) {
    const g = new THREE.CylinderGeometry(.55, .55, 1.3, 16); g.translate(0, .65 + .3, 0);
    const im = new THREE.InstancedMesh(g, new THREE.MeshStandardMaterial({ roughness: .5 }), tanks.length);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    tanks.forEach(([x, y, z, k], i) => { m.makeTranslation(x, y, z); im.setMatrixAt(i, m); im.setColorAt(i, c.set(k < .45 ? '#2f5fa8' : k < .8 ? '#e0782c' : '#e9e9e4')); });
    im.castShadow = true; im.userData.dekat = 120; group.add(im);
  }
  const kecil = (o, d) => { o.traverse(q => { q.userData.dekat = d; }); group.add(o); };
  for (const [x, y, z, rr] of domes) {
    const d = new THREE.Mesh(new THREE.SphereGeometry(rr, 32, 16, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3f7d5a, roughness: .35, metalness: .3 }));
    d.position.set(x, y + .6, z); d.castShadow = true; group.add(d);
  }
  if (poles.length) kecil(buildPoles(poles, trafos), 130);
  if (cable.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(cable, 3));
    kecil(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0x151515 })), 110);
  }
  if (motors.length) kecil(buildMotors(motors), 70);
  if (carts.length) kecil(buildCarts(carts), 80);
  return extra;
}

function hipRoof(buf, ob, h, c) {
  let [cx, cz, L, W, a] = ob;
  const eave = .55;
  L += eave * 2; W += eave * 2;
  let ux = Math.cos(a), uz = Math.sin(a);
  if (W > L) { [L, W] = [W, L]; [ux, uz] = [-uz, ux]; }
  const vx = -uz, vz = ux;
  const rh = Math.min(3.2, W * .5 * Math.tan(28 * Math.PI / 180));
  const hl = L / 2, hw = W / 2, rl = Math.max(0, hl - hw);
  const P = (s, t, y) => [cx + ux * s + vx * t, y, cz + uz * s + vz * t];
  const y0 = h - .15;
  const c1 = P(-hl, -hw, y0), c2 = P(hl, -hw, y0), c3 = P(hl, hw, y0), c4 = P(-hl, hw, y0);
  const r1 = P(-rl, 0, y0 + rh), r2 = P(rl, 0, y0 + rh);
  const face = (pts) => {
    const [A, B, C] = pts;
    const e1 = new THREE.Vector3(B[0] - A[0], B[1] - A[1], B[2] - A[2]), e2 = new THREE.Vector3(C[0] - A[0], C[1] - A[1], C[2] - A[2]);
    const nn = e1.clone().cross(e2).normalize();
    if (nn.y < 0) { nn.negate(); pts = pts.slice().reverse(); }
    const ex = new THREE.Vector3(pts[1][0] - pts[0][0], 0, pts[1][2] - pts[0][2]).normalize();
    const ids = pts.map(q => {
      const uu = (q[0] * ex.x + q[2] * ex.z) / 2.2;
      const vv = (q[1] - y0) / Math.max(.2, nn.y > .99 ? 1 : Math.sqrt(1 - nn.y * nn.y)) / 2.2;
      return buf.vert(q[0], q[1], q[2], nn.x, nn.y, nn.z, uu, vv, c);
    });
    for (let k = 1; k < ids.length - 1; k++) buf.tri(ids[0], ids[k], ids[k + 1]);
  };
  face([c1, c2, r2, r1]); face([c3, c4, r1, r2]); face([c2, c3, r2]); face([c4, c1, r1]);
}

function minaret(x, z) {
  const g = new THREE.Group(), white = new THREE.MeshStandardMaterial({ color: 0xf1efe8, roughness: .7 }), green = new THREE.MeshStandardMaterial({ color: 0x3f7d5a, roughness: .35, metalness: .3 });
  const add = (geo, m, y) => { const o = new THREE.Mesh(geo, m); o.position.y = y; o.castShadow = true; g.add(o); return o; };
  add(new THREE.CylinderGeometry(2.2, 2.4, 4, 8), white, 2);
  add(new THREE.CylinderGeometry(1.5, 1.9, 30, 12), white, 19);
  add(new THREE.CylinderGeometry(2.4, 2.1, .9, 16), white, 30);
  add(new THREE.CylinderGeometry(1.2, 1.5, 6, 12), white, 34);
  add(new THREE.CylinderGeometry(1.9, 1.7, .6, 16), white, 37.2);
  add(new THREE.SphereGeometry(1.4, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), green, 37.5);
  add(new THREE.ConeGeometry(.25, 2.5, 8), new THREE.MeshStandardMaterial({ color: 0xd6b25a, metalness: .8, roughness: .3 }), 40);
  g.position.set(x, 0, z);
  return g;
}

// tiang beton 9 m; palang melintang (sumbu x lokal = arah tegak lurus jalan)
function buildPoles(list, trafos) {
  const g = new THREE.Group();
  const shaft = new THREE.CylinderGeometry(.085, .15, 9.2, 8); shaft.translate(0, 4.6, 0);
  const arm = new THREE.BoxGeometry(1.5, .09, .09); arm.translate(0, 8.55, 0);
  const ins = [-.62, 0, .62].map(o => { const c = new THREE.CylinderGeometry(.04, .05, .14, 6); c.translate(o, o === 0 ? 8.95 : 8.66, 0); return c; });
  const band = new THREE.CylinderGeometry(.13, .13, .25, 8); band.translate(0, 6.55, 0);
  const geo = mergeGeometries([shaft, arm, band, ...ins]);
  const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x9c9a93, roughness: .85 }), list.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
  list.forEach(([x, z, a], i) => { q.setFromAxisAngle(up, -a); m.compose(p.set(x, 0, z), q, one); im.setMatrixAt(i, m); });
  im.castShadow = true; g.add(im);
  if (trafos.length) {
    const tb = new THREE.BoxGeometry(.6, .9, .55); tb.translate(0, 5.4, .45);
    const fin = new THREE.BoxGeometry(.66, .7, .06); fin.translate(0, 5.4, .74);
    const tm = new THREE.InstancedMesh(mergeGeometries([tb, fin]), new THREE.MeshStandardMaterial({ color: 0x8e9396, roughness: .5, metalness: .4 }), trafos.length);
    trafos.forEach(([x, z, a], i) => { q.setFromAxisAngle(up, -a); m.compose(p.set(x, 0, z), q, one); tm.setMatrixAt(i, m); });
    tm.castShadow = true; g.add(tm);
  }
  return g;
}

// motor bebek/skuter sederhana: bagian berwarna + bagian hitam
function buildMotors(list) {
  const g = new THREE.Group();
  const box = (w, h, d, x, y, z, rz = 0) => { const b = new THREE.BoxGeometry(w, h, d); b.rotateZ(rz); b.translate(x, y, z); return b; };
  const body = mergeGeometries([box(.78, .36, .4, -.3, .62, 0), box(.12, .62, .46, .42, .66, 0, -.3), box(.16, .26, .2, .52, .98, 0), box(.34, .06, .14, .62, .52, 0), box(.3, .12, .34, -.62, .7, 0)]);
  const wheel = new THREE.CylinderGeometry(.24, .24, .1, 14); wheel.rotateX(Math.PI / 2);
  const w1 = wheel.clone(); w1.translate(.64, .24, 0); const w2 = wheel.clone(); w2.translate(-.62, .24, 0);
  const dark = mergeGeometries([w1, w2, box(.5, .07, .36, .1, .32, 0), box(.74, .1, .32, -.3, .85, 0), box(.07, .07, .64, .5, 1.1, 0), box(.05, .5, .05, .58, .55, 0, -.35), box(.4, .05, .05, -.75, .36, .12)]);
  const n = list.length;
  const ib = new THREE.InstancedMesh(body, new THREE.MeshStandardMaterial({ roughness: .35, metalness: .2 }), n);
  const id = new THREE.InstancedMesh(dark, new THREE.MeshStandardMaterial({ color: 0x18191b, roughness: .7 }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), c = new THREE.Color();
  const lean = new THREE.Quaternion();
  list.forEach(([x, z, a, k], i) => {
    q.setFromAxisAngle(up, -a); lean.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -.12); q.multiply(lean);
    m.compose(p.set(x, 0, z), q, new THREE.Vector3(1, 1, 1)); ib.setMatrixAt(i, m); id.setMatrixAt(i, m);
    ib.setColorAt(i, c.set(MOTOR[Math.floor(k * MOTOR.length)]));
  });
  ib.castShadow = id.castShadow = true; g.add(ib, id);
  return g;
}

// gerobak pedagang: kotak kayu, etalase kaca, atap, dua roda
function buildCarts(list) {
  const g = new THREE.Group();
  const box = (w, h, d, x, y, z) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); return b; };
  const wood = mergeGeometries([box(1.3, .55, .62, 0, .62, 0), box(1.42, .05, .74, 0, 1.92, 0), ...[[-.6, -.27], [.6, -.27], [-.6, .27], [.6, .27]].map(([x, z]) => box(.04, .55, .04, x, 1.62, z)), box(.5, .04, .04, -.9, .7, .2), box(.5, .04, .04, -.9, .7, -.2)]);
  const glassG = box(1.2, .42, .55, 0, 1.12, 0);
  const wheel = new THREE.CylinderGeometry(.3, .3, .06, 14); wheel.rotateX(Math.PI / 2);
  const wa = wheel.clone(); wa.translate(.2, .3, .36); const wb = wheel.clone(); wb.translate(.2, .3, -.36);
  const n = list.length;
  const iw = new THREE.InstancedMesh(wood, new THREE.MeshStandardMaterial({ roughness: .7 }), n);
  const ig = new THREE.InstancedMesh(glassG, new THREE.MeshStandardMaterial({ color: 0xcfe6ec, roughness: .1, transparent: true, opacity: .45 }), n);
  const iwh = new THREE.InstancedMesh(mergeGeometries([wa, wb]), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: .8 }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  list.forEach(([x, z, a, k], i) => {
    q.setFromAxisAngle(up, -a); m.compose(p.set(x, 0, z), q, one);
    iw.setMatrixAt(i, m); ig.setMatrixAt(i, m); iwh.setMatrixAt(i, m);
    iw.setColorAt(i, c.set(['#2f6fb0', '#c8402a', '#e9c84a', '#3d8a50', '#e9e4d6'][Math.floor(k * 5)]));
  });
  iw.castShadow = true; g.add(iw, ig, iwh);
  return g;
}
