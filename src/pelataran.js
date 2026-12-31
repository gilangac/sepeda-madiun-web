import * as THREE from 'three';
import { TAU, GeoBuf, polyFill, canvasTex, rng, noise } from './geo.js';
import { Shape, rgb } from './landmarks.js';

/* Pelataran Pahlawan Street Center (Liberty dan Merlion): lantainya lebih tinggi dari jalan, berkanstin, dengan perabot
   seperti di foto: meja berpayung hitam, bangku, gentong bugenvil, pohon berjajar, gazebo putih di seberangnya. */
export const PLAT = .18;                        // tinggi lantai dari jalan (perkiraan dari foto; berita menyebut trotoar ±30 cm)
const RAMP = .45;                               // tepi yang menanjak untuk roda dan kaki

// ketinggian lantai di titik x, z
export function plateAt(list, x, z) {
  for (const { p, h, b } of list || []) {
    if (x < b[0] || x > b[1] || z < b[2] || z > b[3]) continue; let d = 1e9, c = false;
    for (let i = 0, j = p.length - 2; i < p.length; j = i, i += 2) {
      const ax = p[j], az = p[j + 1], bx = p[i], bz = p[i + 1], dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
      d = Math.min(d, Math.hypot(x - ax - t * dx, z - az - t * dz)); if ((bz > z) !== (az > z) && x < (ax - bx) * (z - bz) / (az - bz) + bx) c = !c;
    }
    if (c) return h * Math.min(1, d / RAMP);
  }
  return 0;
}

// batas lantai: tepi Jl. Pahlawan, sudut, lalu tepi selatan Jl. Perintis Kemerdekaan
export function planPelataran(map) {
  const r = map.roads.find(r => r.n === 'Jalan Perintis Kemerdekaan' && Math.hypot(r.p[0] - 367.82, r.p[1] + 466.03) < 1); if (!r) return null;
  const o = r.w / 2 - .02, q = r.p, north = []; let n0 = null;
  for (let i = 0; i < 8; i += 2) {
    const dx = q[i + 2] - q[i], dz = q[i + 3] - q[i + 1], L = Math.hypot(dx, dz), n = [-dz / L, dx / L], m = n0 ? [(n0[0] + n[0]) / 2, (n0[1] + n[1]) / 2] : n; n0 = n;
    const s = i ? 0 : 7.5; north.push([q[i] + dx / L * s + m[0] * o, q[i + 1] + dz / L * s + m[1] * o]);
  }
  north.push([478.6, -446.5]);
  const p = [[369.9, -436.4], [370.45, -440.9], [372.05, -452.6], [372.9, -459], [373.3, -460.6], ...north, [478.3, -440], [462.4, -440], [461.2, -426.8], [437.3, -430.3], [435.4, -424.3], [420, -424.3], [416.1, -429.3], [411.7, -433.1], [406.6, -434.8], [384, -434.6]].flat();
  const xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2);
  return { p, h: PLAT, b: [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)], road: 4 + north.length };      // road: banyak sisi yang menghadap jalan
}

export function buildPelataran(map, kit, plate, S) {
  const { floor, matte, frame, circle, poly, lite, st, walkM, triM } = kit, s = new Shape(), Y = PLAT, p = plate.p, n = p.length / 2;
  const black = rgb('#1c1d20'), white = rgb('#f3f2ec'), wood = rgb('#6b2a24'), gold = rgb('#cf9d35'), leaf = rgb('#4d7a30'), cream = rgb('#e9dfc8'), clay = rgb('#7a3f2a'), pink = rgb('#d9478a'), stone = rgb('#a9a59c');

  /* lantai dan kanstin */
  const dark = canvasTex(256, 256, (g, w, h) => { const r = rng(9); for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const v = 88 + r() * 14; g.fillStyle = `rgb(${v},${v + 1},${v + 4})`; g.fillRect(x * 64, y * 64, 64, 64); g.strokeStyle = 'rgba(20,20,24,.5)'; g.lineWidth = 2; g.strokeRect(x * 64, y * 64, 64, 64); } noise(g, w, h, 2500, 50, 140, r); });
  const base = new GeoBuf(true), tile = new GeoBuf(true), walk = new GeoBuf(true);
  polyFill(base, p, Y, 1 / 2.4); S.add(base, floor(dark), false);
  polyFill(tile, [478.6, -444.9, 428.7, -451.3, 402, -455.3, 386.6, -457.8, 379, -458, 377, -455.7, 375.2, -440.9, 406.6, -435.2, 411.7, -433.5, 416.3, -429.8, 420.2, -424.8, 435, -424.8, 437, -430.8, 460.8, -427.3, 462, -440.4, 478.3, -440.4], Y + .006, 1 / 9); S.add(tile, triM, false);
  for (let z = -458; z < -437; z += 2.1) { const a = st(z), b = st(z + 2.1), P = (f, d) => { const q = f(0, -d); return [q[0], Y + .009, q[1]]; }; walk.face([P(a, 6.15), P(b, 6.15), P(b, 10.4), P(a, 10.4)], [0, 1, 0], [[0, z / 4.5], [0, (z + 2.1) / 4.5], [1, (z + 2.1) / 4.5], [1, z / 4.5]], white); }
  S.add(walk, walkM, false);
  const ky = rgb('#e0a52a'), kk = rgb('#26272b'); let idx = 0, ar = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; ar += p[i * 2] * p[j * 2 + 1] - p[j * 2] * p[i * 2 + 1]; }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n, A = [p[i * 2], p[i * 2 + 1]], B = [p[j * 2], p[j * 2 + 1]], L = Math.hypot(B[0] - A[0], B[1] - A[1]), g = Math.sign(ar), out = [(B[1] - A[1]) / L * g, -(B[0] - A[0]) / L * g], m = Math.max(1, Math.round(L / .85)), road = i < plate.road;
    for (let k = 0; k < m; k++) { const P = (t, d, y) => [A[0] + (B[0] - A[0]) * t - out[0] * d, y, A[1] + (B[1] - A[1]) * t - out[1] * d], c = road ? (idx++ % 2 ? ky : kk) : stone, a = k / m, b = (k + 1) / m; s.flat([P(a, 0, 0), P(b, 0, 0), P(b, .03, Y + .015), P(a, .03, Y + .015)], [out[0], .15, out[1]], c); s.flat([P(a, .03, Y + .015), P(b, .03, Y + .015), P(b, .24, Y + .015), P(a, .24, Y + .015)], [0, 1, 0], c); }
  }

  /* perabot; f: u ke timur menyusuri tepi utara, v ke selatan */
  const f = frame(386.6, -458.7, Math.atan2(13.2, 92.8)), T = (x, z, prof, seg, c, y = Y) => s.turn(x, z, prof, seg, c, null, 1, y);
  const table = (u, v) => {
    const [x, z] = f(u, v); T(x, z, [[.32, 0], [.32, .05], [.05, .08], [.045, 2.5]], 8, black); T(x, z, [[.55, .72], [.57, .75], [.55, .78], [0, .78]], 12, clay);
    T(x, z, [[1.45, 2.02], [1.42, 2.12], [.95, 2.4], [.12, 2.72], [0, 2.8]], 12, k => k % 2 ? black : rgb('#2b2c30')); T(x, z, [[0, 2.36], [.9, 2.3], [1.44, 2.02]], 12, rgb('#3a3b40'));
    for (let k = 0; k < 4; k++) { const a = k * TAU / 4 + .5, X = x + Math.cos(a) * 1.02, Z = z + Math.sin(a) * 1.02; T(X, Z, [[.15, 0], [.05, .06], [.05, .4], [.2, .42], [.2, .47], [0, .48]], 8, wood); }
    circle(x, z, 1.15);
  };
  const pot = (u, v) => { const [x, z] = f(u, v), r = rng(Math.round(u * 7 + v)); T(x, z, [[.34, 0], [.36, .1], [.2, .14]], 10, clay); T(x, z, [[.26, .12], [.46, .32], [.52, .52], [.46, .74], [.38, .84], [.44, .9], [.36, .9], [0, .86]], 12, cream); for (const y of [.42, .62]) T(x, z, [[.5, y], [.53, y + .03], [.5, y + .06]], 12, clay); s.limb([x, Y + .85, z], [x + .05, Y + 1.5, z], .05, .035, 5, clay); for (let k = 0; k < 9; k++) { const a = r() * TAU, d = .12 + r() * .34; s.ball([x + Math.cos(a) * d, Y + 1.15 + r() * .75, z + Math.sin(a) * d], .17 + r() * .09, 6, 4, k % 3 ? leaf : k % 2 ? pink : rgb('#c93a4a')); } circle(x, z, .52); };
  const bench = (u, v, turn = 0) => { const o = f(u, v), a = Math.atan2(13.2, 92.8) + turn, q = frame(o[0], o[1], a); for (let k = 0; k < 4; k++) s.bx(q, -.85, .85, -.2 + k * .115, -.1 + k * .115, Y + .43, Y + .47, wood, true); for (let k = 0; k < 3; k++) s.bx(q, -.85, .85, -.28 - k * .035, -.24 - k * .035, Y + .55 + k * .13, Y + .65 + k * .13, wood, true); for (const e of [-.72, .72]) { const P = (v0, y) => { const w = q(e, v0); return [w[0], Y + y, w[1]]; }; s.limb(P(-.2, .43), P(-.36, .95), .025, .025, 4, black); let a0 = null; for (let k = 0; k <= 8; k++) { const t = k / 8 * TAU, b0 = P(.02 + Math.cos(t) * .25, .32 + Math.sin(t) * .3); if (a0) s.limb(a0, b0, .022, .022, 4, black); a0 = b0; } } poly([...q(-.88, -.36), ...q(.88, -.36), ...q(.88, .28), ...q(-.88, .28)]); };
  for (const u of [11, 19, 27, 61, 69, 77]) table(u, 3.4);
  for (const u of [7, 15, 23, 31, 57, 65, 73]) bench(u, 2.1);
  for (const u of [4.6, 13, 21, 29, 55, 63, 71, 81]) pot(u, 1.5);
  for (const u of [9, 17, 25, 33, 59, 67, 75]) { const q = f(u, 1.35); map.trees.push([...q, .72 + (u % 5) * .03, 0]); T(q[0], q[1], [[.62, 0], [.62, .1], [.5, .1], [0, .06]], 10, clay); }
  for (const [u, v] of [[13, 18.6], [19, 17.4], [45, 23.5]]) { bench(u, v, Math.PI); pot(u + 1.8, v); }
  // lampu tiang pendek hitam-emas di sudut penyeberangan (foto)
  for (const [x, z] of [[373.9, -449.2], [374.7, -457.2]]) { T(x, z, [[.17, 0], [.17, .12], [.09, .2], [.09, .95], [.13, 1], [.13, 1.12], [.07, 1.16], [0, 1.3]], 10, k => k % 2 ? gold : black); circle(x, z, .18); }
  // empat tempat sampah di tepi jalan, selatan Liberty
  ['#2f6d46', '#3a3c40', '#8d8f93', '#26282c'].forEach((k, i) => { const q = st(-441.6 + i * .62)(0, -7.1); T(q[0], q[1], [[.2, .1], [.23, .75], [.25, .8], [.25, .86], [.1, .98], [0, 1]], 9, rgb(k)); s.turn(q[0], q[1], [[.05, 0], [.05, .1]], 5, black, null, 1, Y); circle(q[0], q[1], .26); });
  // meja beton bundar berbunga dan tiang putih di sekitar kolam Merlion
  for (const a of [.5, 2.1, 3.9, 5.5]) { const x = 428 + Math.cos(a) * 6.5, z = -443 + Math.sin(a) * 6.5; T(x, z, [[.4, 0], [.22, .15], [.22, .62], [.72, .7], [.74, .78], [0, .78]], 14, rgb('#c9bda4')); T(x, z, [[.4, .78], [.44, .92], [0, .9]], 12, clay); for (let k = 0; k < 7; k++) { const t = k * TAU / 7; s.ball([x + Math.cos(t) * .24, Y + 1.02 + (k % 2) * .06, z + Math.sin(t) * .24], .15, 6, 4, [pink, rgb('#c9a0d8'), rgb('#efe6b0'), leaf][k % 4]); } circle(x, z, .75); const X = x + Math.cos(a + 1.6) * 1.1, Z = z + Math.sin(a + 1.6) * 1.1; T(X, Z, [[.11, 0], [.09, 1.2], [.13, 1.24], [.13, 1.32]], 8, white); s.ball([X, Y + 1.45, Z], .13, 8, 6, rgb('#c93434')); circle(X, Z, .14); }
  S.add(s, matte, !lite);

  /* gazebo putih di taman seberang utara, antara halaman Balai Kota dan Jl. Perintis Kemerdekaan */
  { const [x, z] = [391.5, -470.6], g = new Shape(), G = kit.sector(x, z, 6); g.turn(x, z, [[2.35, 0], [2.35, .16], [2.1, .16], [2.1, .3], [0, .3]], 20, rgb('#d8d3c6')); for (let k = 0; k < 8; k++) { const a = k * TAU / 8 + .2, X = x + Math.cos(a) * 1.8, Z = z + Math.sin(a) * 1.8; g.turn(X, Z, [[.18, .3], [.18, .45], [.12, .5], [.1, 2.7], [.17, 2.8], [.17, 2.9]], 8, white); circle(X, Z, .19); }
    g.turn(x, z, [[1.6, 2.9], [2.05, 2.9], [2.1, 3.02], [2.1, 3.3], [2.2, 3.38], [2.2, 3.46], [1.95, 3.5], [1.8, 3.95], [1.4, 4.45], [.8, 4.8], [.15, 4.95], [.12, 5.15], [0, 5.5]], lite ? 16 : 24, white); G.add(g, matte); }
}
