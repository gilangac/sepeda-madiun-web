import * as THREE from 'three';
import { GeoBuf, canvasTex } from './geo.js';
import { Shape } from './landmarks.js';

/* Balai Kota Madiun (Raadhuis 1930): gedung utama menghadap barat ke Jl. Pahlawan, menara di sudut selatan, halaman
   aspal, dan pagar depan dengan dua jalan masuk. Denah dari OSM; tinggi dan pembagian muka diukur dari foto.
   Rujukan ada di docs/jalan-pahlawan.md. Kerangka F: u ke selatan sepanjang muka gedung, v ke luar menuju jalan. */

const NW = [408.6, -501.9], SW = [405.1, -477.2], IN = [430, -485];          // OSM: ujung utara dan selatan muka gedung
const W = 21.3, MID = 10.9, FENCE = 24.4, SIDE = 5.8;                         // lebar badan utama, sumbu pintu, letak pagar depan, jarak pagar selatan dari as jalan
const AXES = [2.78, 5.46, 8.18, MID, 13.55, 16.15, 18.75];                    // tujuh lajur jendela
const L = Math.hypot(SW[0] - NW[0], SW[1] - NW[1]), D = [(SW[0] - NW[0]) / L, (SW[1] - NW[1]) / L];
const at = (u, v) => [NW[0] + D[0] * u - D[1] * v * Math.sign(D[1]), NW[1] + D[1] * u + D[0] * v * Math.sign(D[1])];
const box = (u0, u1, v0, v1) => [...at(u0, v0), ...at(u1, v0), ...at(u1, v1), ...at(u0, v1)];
export const YARD = [box(-13, 29.5, 0, FENCE - .3), box(-13, 0, -7, 0), box(L, 34, -7, 0)];   // halaman aspal

const CELL = { SHUT: [0, 0, 128, 176], TWIN: [136, 0, 128, 104], SLIT: [272, 0, 48, 128], CLOCK: [328, 0, 128, 128], EMB: [464, 0, 160, 208], BAN: [632, 0, 256, 328], SIGN: [0, 344, 512, 128], DOOR: [896, 0, 120, 240] };
function picture(lite) {
  const k = lite ? .5 : 1;
  const map = canvasTex(1024 * k, 512 * k, g => {
    g.clearRect(0, 0, 1024, 512); g.scale(k, k);
    const cell = (n, f) => { const [x, y, w, h] = CELL[n]; g.save(); g.translate(x, y); f(w, h); g.restore(); }, R = (c, ...a) => { g.fillStyle = c; g.fillRect(...a); };
    const text = (s, x, y, size, c) => { g.font = `900 ${size}px "Arial Black", Arial, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = c; g.fillText(s, x, y); };
    cell('SHUT', (w, h) => { R('#fbfaf7', 0, 0, w, h); R('#d8d8d6', 0, 0, w, 3); for (const x of [12, 68]) { R('#8d9294', x, 12, 48, h - 24); for (let y = 14; y < h - 16; y += 8) { R('#c3c7c8', x + 4, y, 40, 4); R('#6c7274', x + 4, y + 4, 40, 2.5); } } });
    cell('TWIN', (w, h) => { for (const x of [2, 76]) { R('#fbfaf7', x, 0, 50, h); R('#cfcfcc', x, 0, 50, 3); R('#22292d', x + 10, 12, 30, h - 24); R('#48545a', x + 13, 15, 9, h - 30); } });
    cell('SLIT', (w, h) => { R('#fbfaf7', 0, 0, w, h); R('#22292d', 9, 9, w - 18, h - 18); R('#48545a', 12, 12, 9, h - 24); });
    cell('CLOCK', (w, h) => { R('#8f2a22', 0, 0, w, h); R('#33211d', 7, 7, w - 14, h - 14); g.fillStyle = '#f6f6f2'; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill(); g.strokeStyle = g.fillStyle = '#17181a'; const ln = (a, r0, r1, t) => { g.lineWidth = t; g.beginPath(); g.moveTo(64 + Math.sin(a) * r0, 64 - Math.cos(a) * r0); g.lineTo(64 + Math.sin(a) * r1, 64 - Math.cos(a) * r1); g.stroke(); }; for (let i = 0; i < 12; i++) ln(i * Math.PI / 6, 40, 50, i % 3 ? 4 : 7); ln(-1.45, -8, 28, 7); ln(-.35, -8, 41, 5); });
    // lambang kota disederhanakan: perisai hijau, padi-kapas emas, gunung dan air
    cell('EMB', (w, h) => { const sh = (d, c) => { g.fillStyle = c; g.beginPath(); g.moveTo(d, 36 + d * .4); g.lineTo(w - d, 36 + d * .4); g.lineTo(w - d, 120); g.quadraticCurveTo(w - d, 178 - d, w / 2, h - 2 - d * 1.2); g.quadraticCurveTo(d, 178 - d, d, 120); g.fill(); }; R('#f4f4f0', 14, 0, w - 28, 32); text('KOTA MADIUN', w / 2, 17, 15, '#1b1c1f'); sh(3, '#e9e4cf'); sh(8, '#12663a'); g.fillStyle = '#e2b93b'; for (const s of [-1, 1]) for (let i = 0; i < 8; i++) { const a = .35 + i * .3; g.beginPath(); g.ellipse(w / 2 + s * Math.sin(a) * 52, 112 + Math.cos(a) * 58, 9, 5, s * (.4 - a), 0, 7); g.fill(); } R('#e8c64a', 54, 72, 52, 30); g.fillStyle = '#2f8fc4'; g.beginPath(); g.moveTo(54, 102); g.lineTo(70, 82); g.lineTo(80, 94); g.lineTo(92, 80); g.lineTo(106, 102); g.fill(); R('#1c8a4c', 54, 102, 52, 16); g.fillStyle = '#f2f2ea'; g.beginPath(); g.moveTo(76, 92); g.lineTo(84, 92); g.lineTo(92, 138); g.lineTo(68, 138); g.fill(); });
    cell('BAN', (w, h) => { R('#2a0d0f', 0, 0, w, h); R('#c51f2d', 6, 6, w - 12, h - 12); g.save(); g.translate(w / 2, 0); g.transform(1, -.05, -.12, 1, 0, 0); text('BERANI', 22, 150, 48, '#fff'); text('JUJUR', 22, 208, 52, '#fff'); text('HEBAT!', 30, 268, 52, '#fff'); g.restore(); });
    cell('SIGN', (w, h) => { R('#1d1f20', 0, 0, w, h); for (let i = 0; i < 260; i++) R(`rgba(${130 + i % 90},${135 + i % 80},${130 + i % 70},.16)`, (i * 97) % w, (i * 53) % h, 3 + i % 7, 2); text('BALAI KOTA MADIUN', w / 2, h / 2 + 4, 41, '#d9ae45'); });
    cell('DOOR', (w, h) => { R('#24403a', 0, 0, w, h); R('#141b1d', 9, 9, w - 18, h - 9); R('#31464a', 14, 60, 42, h - 70); R('#31464a', 64, 60, 42, h - 70); R('#4d666a', 14, 14, w - 28, 38); });
  }, false);
  return new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: .6, alphaTest: .4 });
}

export function buildBalaikota(map, kit, p) {
  const { sector, facade, circle, poly, walls, hipOn, matte, roofM, lite } = kit, F = facade(NW, SW, IN), f = F.f, c = h => { const q = new THREE.Color(h); return { r: q.r, g: q.g, b: q.b }; };
  const white = c('#f6f5f1'), shade = c('#e4e3de'), marble = c('#24302d'), tile = c('#c9602e'), black = c('#1a1c1f'), gold = c('#c8973a'), leaf = c('#3f6a2c'), one = c('#ffffff'), iron = c('#4a241d');
  const S = sector(420, -487, 48), s = new Shape(), rf = new GeoBuf(true), pic = new GeoBuf(true), side = Q => (u0, u1, v, y0, y1, k) => {
    const [x, y, w, h] = CELL[k], e = .8, a = Q(u0, v), b = Q(u1, v), n = [-(b[1] - a[1]), b[0] - a[0]], o = Q((u0 + u1) / 2, v + 1), m = Math.sign(n[0] * (o[0] - (a[0] + b[0]) / 2) + n[1] * (o[1] - (a[1] + b[1]) / 2)) / Math.hypot(...n);
    pic.face([[a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]]], [n[0] * m, 0, n[1] * m], [[(x + e) / 1024, 1 - (y + h - e) / 512], [(x + w - e) / 1024, 1 - (y + h - e) / 512], [(x + w - e) / 1024, 1 - (y + e) / 512], [(x + e) / 1024, 1 - (y + e) / 512]], one);
  }, front = side(f);

  /* sayap satu lantai di belakang, mengelilingi taman tengah (denah OSM) */
  const H = 4.8, wing = p.slice(), g0 = kit.frame(410.6, -466.6, .1362); wing.splice(4, 4, ...f(L, -8), ...f(0, -8));
  walls(s, wing, 0, H, 'P_OFFW', 8, white); s.prism(wing, H - .02, H, white, c('#a9a59c'));
  for (const [a, b, d, e, y] of [[-1, 55.6, -13, 1.1, 8.6], [-1, 44, -50.4, -38, 8.3], [43, 55.6, -44.4, -11, 8.4], [14, 32, -39, -12, 8]]) hipOn(rf, g0, a, b, d, e, H - .15, y, tile);
  // serambi kedua sayap: atap datar putih, tiang marmer gelap
  for (const [A, B, cap] of [[[417.3, -515.5], [415.3, -501], 0], [[411.9, -476.3], [410.6, -466.6], 1]]) {
    const G = facade(A, B, IN), q = G.f, n = G.L; s.bx(q, .2, n - .2, 0, 3, 3.45, 3.8, white, true); if (cap) { s.bx(q, .9, n - .9, 2.5, 2.9, 3.8, 4.6, white); s.bx(q, 1.8, n - 1.8, 2.4, 2.8, 4.6, 5, white); }
    s.bx(q, 0, n, 0, .05, 0, 1.1, marble); for (const u of cap ? [.9, n / 2 - 1.2, n / 2 + 1.2, n - .9] : [.9, n * .36, n * .64, n - .9]) { s.bx(q, u - .28, u + .28, 2.2, 2.75, 0, 3.45, marble); const o = q(u, 2.5); circle(o[0], o[1], .36); }
  }

  /* badan utama tiga tingkat jendela */
  s.bx(f, 0, W, -12, 0, 0, 10.6, white); s.bx(f, -.04, W + .04, -12.04, .07, 0, 1.15, marble);
  s.bx(f, -.08, W + .08, -12.08, .08, 9.95, 10.08, shade); s.bx(f, -.14, W + .14, -12.14, .14, 10.3, 10.6, white); for (const u of [.25, W - .85]) { s.bx(f, u, u + .6, 0, .13, 1.15, 9.95, white); s.bx(f, u - .1, u + .7, 0, .24, 9.95, 10.3, white); }
  s.bx(f, -1.6, W + 1.6, -13.6, 1.6, 10.6, 10.94, white, true); hipOn(rf, f, -1.55, W + 1.55, -13.55, 1.55, 10.93, 14.4, tile);
  AXES.forEach((u, i) => {
    front(u - .62, u + .62, .03, 8.85, 9.7, 'TWIN');
    if (i !== 3) { front(u - .66, u + .66, .04, 6.6, 8.25, 'SHUT'); s.bx(f, u - .85, u + .85, 0, .12, 6.46, 6.6, white); }
    if (i < 2 || i > 4) front(u - .62, u + .62, .03, 4.0, 4.85, 'TWIN');
  });
  front(MID - .82, MID + .82, .1, 6.55, 8.68, 'EMB');
  // sisi utara gedung memakai pembagian jendela yang sama
  { const q = (u, v) => f(-v, -u), n = side(q); for (const u of [2.4, 6, 9.6]) { n(u - .62, u + .62, .03, 8.85, 9.7, 'TWIN'); n(u - .66, u + .66, .04, 6.6, 8.25, 'SHUT'); } }
  for (const u of [1.95, 4.35, 17.1, 19.4]) front(u - .66, u + .66, .08, 1.2, 3, 'SHUT');

  /* serambi masuk */
  s.bx(f, 0, W, 0, 1.4, 3.42, 3.62, white, true); s.bx(f, 5.9, 15.9, 0, 4.4, 3.6, 3.86, white, true);
  F.face(s, 6.9, 14.9, 3.6, 3.86, 4.9, 'P_BRICK', c('#c9786a'), 2); s.bx(f, 6.9, 14.9, 0, 3.58, 3.86, 4.9, c('#8a3b2a')); s.bx(f, 6.8, 15, 0, 3.7, 4.9, 5.02, c('#a04a36'));
  s.bx(f, 7.6, 9.3, 3.3, 3.75, 4.5, 5.8, black); s.bx(f, 12.6, 14.25, 3.3, 3.75, 4.35, 5.4, black); s.bx(f, 9, 12.8, 3.3, 3.95, 4.55, 5.55, black); front(9, 12.8, 3.97, 4.6, 5.5, 'SIGN');
  for (const u of [6.95, 7.75, 13.55, 14.35]) s.bx(f, u, u + .52, 2.9, 3.5, 0, 3.6, marble); poly([...f(6.9, 2.85), ...f(8.3, 2.85), ...f(8.3, 3.55), ...f(6.9, 3.55)]); poly([...f(13.5, 2.85), ...f(14.9, 2.85), ...f(14.9, 3.55), ...f(13.5, 3.55)]);
  s.bx(f, 6.2, 15.6, 0, 4.7, 0, .1, c('#5d6663')); s.bx(f, 6.6, 15.2, 0, 4.2, .1, .2, c('#77807c'));
  front(MID - .8, MID + .8, .1, .2, 3.2, 'DOOR'); for (const u of [9.15, 12.65]) front(u - .22, u + .22, .1, 1.3, 3, 'SLIT');

  /* menara: balok 5,5 m, pelat lebar, ruang pandang terbuka */
  const T0 = 19.45, T1 = L, V1 = -2.2, V0 = V1 - (T1 - T0), tu = (T0 + T1) / 2, tv = (V0 + V1) / 2, tf = (a, b) => f(tu + a, tv + b), h = (T1 - T0) / 2;
  s.bx(tf, -h, h, -h, h, 0, 16.9, white); s.bx(tf, -h - .04, h + .04, -h - .04, h + .04, 0, 1.15, marble); s.bx(tf, -h - .25, h + .25, -h - .25, h + .25, 16.6, 16.95, white, true); s.bx(tf, -h - 1.25, h + 1.25, -h - 1.25, h + 1.25, 16.95, 17.4, white, true);
  s.bx(tf, -2.15, 2.15, -2.15, 2.15, 17.4, 17.62, white); for (const a of [-1, 1]) for (const b of [-1, 1]) { s.bx(tf, ...[a * 1.5, a * 2.05].sort((x, y) => x - y), ...[b * 1.5, b * 2.05].sort((x, y) => x - y), 17.6, 19.5, white); }
  for (const e of [-1, 1]) for (const y of [17.95, 18.3]) { s.bx(tf, -1.5, 1.5, e * 1.85 - .025, e * 1.85 + .025, y, y + .05, shade); s.bx(tf, e * 1.85 - .025, e * 1.85 + .025, -1.5, 1.5, y, y + .05, shade); }
  s.bx(tf, -2.55, 2.55, -2.55, 2.55, 19.5, 19.85, white, true); s.bx(tf, -2.1, 2.1, -2.1, 2.1, 19.85, 20.05, white); { const q = tf(0, 0); s.limb([q[0], 20, q[1]], [q[0], 21.5, q[1]], .05, .02, 5, black); s.turn(q[0], q[1], [[.2, 20.05], [.2, 20.35], [0, 20.4]], 8, black); }
  for (const r of [[1, 0], [0, 1], [-1, 0], [0, -1]]) side((u, v) => tf(u * r[0] + v * r[1], v * r[0] - u * r[1]))(-.72, .72, h + .06, 14.75, 16.15, 'CLOCK');
  const tw = side(tf); tw(-1.4, 1.4, h + .1, 11.5, 14.6, 'BAN'); for (const [y, t] of [[4, .85], [6.9, 1.45], [8.85, .85]]) tw(.35, .85, h + .03, y, y + t, 'SLIT');

  /* tiang bendera dan bonsai di depan serambi */
  { const q = f(MID, 9.5); s.turn(q[0], q[1], [[.5, 0], [.5, .22], [.12, .24], [.12, .9], [0, .92]], 10, c('#b9b6af')); s.limb([q[0], .3, q[1]], [q[0], 11.6, q[1]], .05, .03, 6, c('#c9cdd0')); circle(q[0], q[1], .5);
    const P = (a, y) => { const o = f(MID + a, 9.5 + Math.sin(a * 2.6) * .12); return [o[0], y - a * .12, o[1]]; }, n = F.out; for (let i = 0; i < 5; i++) for (const [y0, y1, k] of [[10.75, 11.4, c('#d01f2c')], [10.1, 10.75, one]]) for (const e of [1, -1]) s.flat([P(.04 + i * .38, y0), P(.04 + i * .38 + .38, y0), P(.42 + i * .38, y1), P(.04 + i * .38, y1)].map(v => [v[0] + n[0] * e * .004, v[1], v[2] + n[1] * e * .004]), [n[0] * e, 0, n[1] * e], k); }
  const bonsai = (u, v, k = 1) => { const q = f(u, v), B = (a, b, y, r) => { const o = f(u + a * k, v + b * k); s.ball([o[0], y * k, o[1]], r * k, lite ? 7 : 10, 5, leaf, null, .55); }; s.turn(q[0], q[1], [[.32, 0], [.5, .5], [.46, .55], [0, .55]], 10, c('#e9e7e0')); const o = f(u + .15, v); s.limb([q[0], .5, q[1]], [o[0], 2.5 * k, o[1]], .1, .06, 6, c('#5b4634')); B(0, 0, 2.75, .62); B(.6, .1, 2.05, .55); B(-.6, -.1, 1.75, .6); B(.15, .4, 1.4, .6); circle(q[0], q[1], .5); };
  for (const [u, k] of [[-.9, 1.15], [4.4, 1], [17, 1], [22.4, 1.15]]) bonsai(u, 3.4, k);
  S.add(s, matte); S.add(rf, roofM); S.add(pic, picture(lite), false);

  /* pagar depan: pilar putih berbola emas, alas putih, terali besi rendah; dua celah untuk kendaraan; panggung bata di tengah */
  const Y = sector(410, -482, 58), y = new Shape(), brick = c('#d59a80');
  const pillar = (u, e = f, v = FENCE) => { const q = (a, b) => e(u + a, v + b), B = (r, a, b, k = white) => y.bx(q, -r, r, -r, r, a, b, k), o = q(0, 0); B(.34, 0, .3); B(.27, .3, .42); B(.2, .42, 1.25); B(.26, 1.25, 1.36); B(.33, 1.36, 1.52); B(.22, 1.52, 1.6); y.ball([o[0], 1.72, o[1]], .13, 8, 6, gold); circle(o[0], o[1], .36); };
  const run = (a, b, e = f, v = FENCE) => {
    y.bx(e, a, b, v - .15, v + .15, 0, .34, white); for (const [h0, t] of [[.44, .02], [.98, .022]]) y.bx(e, a, b, v - t, v + t, h0, h0 + .045, black);
    const n = Math.round((b - a) / (lite ? .3 : .17)); for (let i = 0; i < n; i++) { const q = e(a + (i + .5) * (b - a) / n, v); y.limb([q[0], .34, q[1]], [q[0], 1.12, q[1]], .012, .009, 3, i % 6 === 3 ? gold : black); }
    poly([...e(a, v - .15), ...e(b, v - .15), ...e(b, v + .15), ...e(a, v + .15)]);
    // perdu bunga di belakang terali
    const m = Math.round((b - a) / .8), cs = [leaf, c('#567f33'), c('#c9559a'), leaf, c('#e3a9c4'), c('#6b8f3a')]; for (let i = 0; i < m; i++) { const q = e(a + (i + .5) * (b - a) / m, v - .85 - (i % 3) * .12); y.ball([q[0], .42 + (i % 2) * .1, q[1]], .46, 7, 4, cs[(i * 5 + Math.round(a) + 60) % 6]); }
    y.bx(e, a, b, v - 1.5, v - .15, 0, .12, c('#6a4a35'));
  };
  const runs = [[-10.3, -4], [.9, 7.05], [14.75, 20.9], [26, 31], [31, 35.9]]; for (const [a, b] of runs) { run(a + .2, b - .2); pillar(a); if (b !== 31) pillar(b); }
  // pagar selatan: menyambung dari sudut depan, sejajar Jl. Perintis Kemerdekaan sampai ujung gedung
  const road = map.roads.find(r => r.n === 'Jalan Perintis Kemerdekaan' && Math.hypot(r.p[0] - 367.82, r.p[1] + 466.03) < 1);
  if (road) {
    const q = road.p, line = [f(35.9, FENCE)]; for (let i = 2; i < 8; i += 2) { const dx = q[i + 2] - q[i - 2], dz = q[i + 3] - q[i - 1], m = Math.hypot(dx, dz); line.push([q[i] + dz / m * SIDE, q[i + 1] - dx / m * SIDE]); }
    line[3] = [line[2][0] + (line[3][0] - line[2][0]) * 1.28, line[2][1] + (line[3][1] - line[2][1]) * 1.28];
    for (let i = 0; i < 3; i++) { const G = facade(line[i], line[i + 1], [430, -485]), n = Math.round(G.L / 6.3), k = G.L / n; for (let j = 0; j < n; j++) { run(j * k + .2, (j + 1) * k - .2, G.f, 0); pillar((j + 1) * k, G.f, 0); } }
  }
  y.bx(f, 7.05, 14.75, FENCE - 4.2, FENCE + .2, 0, .24, brick); F.face(y, 7.05, 14.75, FENCE + .22, 0, .24, 'P_BRICK', one, 3); poly([...f(7.05, FENCE - 4.2), ...f(14.75, FENCE - 4.2), ...f(14.75, FENCE + .2), ...f(7.05, FENCE + .2)]);
  const bench = (u, v, a) => { const o = f(u, v), q0 = f(u + Math.cos(a), v + Math.sin(a)), q1 = f(u - Math.sin(a), v + Math.cos(a)), q = (x, z) => [o[0] + (q0[0] - o[0]) * x + (q1[0] - o[0]) * z, o[1] + (q0[1] - o[1]) * x + (q1[1] - o[1]) * z]; y.bx(q, -.8, .8, -.25, .25, .66, .71, iron, true); y.bx(q, -.8, .8, -.28, -.23, 1.12, 1.18, iron); for (let i = 0; i <= 8; i++) { const e = q(-.78 + i * .195, -.26); y.limb([e[0], .7, e[1]], [e[0], 1.14, e[1]], .014, .014, 3, iron); } for (const x of [-.74, .74]) { y.bx(q, x - .03, x + .03, -.26, .26, .9, .95, iron); for (const w of [-.24, .22]) { const e = q(x, w), g = q(x, w * 1.15); y.limb([g[0], .24, g[1]], [e[0], w > 0 ? .92 : 1.15, e[1]], .025, .025, 4, iron); } } };
  bench(MID, FENCE - 3.4, 0); bench(8.7, FENCE - 2.2, -1.1); bench(13.1, FENCE - 2.2, 1.1);
  for (const u of [8.9, 12.9]) { const q = f(u, FENCE - 3.7); y.turn(q[0], q[1], [[.16, .24], [.16, .5], [.07, .6], [.06, 1.5], [.1, 1.55], [.05, 1.65], [.045, 2.5]], 8, i => i % 2 ? gold : black); y.turn(q[0], q[1], [[.08, 2.5], [.17, 2.85], [.2, 2.88], [.06, 3.05], [0, 3.15]], 6, c('#e2c987')); }
  for (const u of [6.2, 15.6]) { const q = f(u, FENCE - 2.4); y.turn(q[0], q[1], [[.2, 0], [.26, .1], [.42, .55], [.48, .85], [.4, .88], [0, .85]], 10, c('#5a2f22')); for (let i = 0; i < 4; i++) y.ball([q[0] + Math.cos(i * 1.6) * .26, 1.15 + (i % 2) * .16, q[1] + Math.sin(i * 1.6) * .26], .3, 7, 4, [leaf, c('#c9559a'), leaf, c('#d9728f')][i]); circle(q[0], q[1], .5); }
  Y.add(y, matte, !lite);
  for (const [u, k] of [[-7.2, 1], [3.6, .8], [18.2, .8], [29.2, 1]]) map.trees.push([...f(u, FENCE - 2.6), k, 0]);
}
