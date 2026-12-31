import * as THREE from 'three';
import { TAU, GeoBuf, pointInPoly } from './geo.js';
import { Shape, rgb } from './landmarks.js';
import { weather } from './surface.js';

/* Jembatan Manguharjo: Jl. Urip Sumoharjo di atas Kali Madiun, tepat di selatan Taman Bantaran.
   Letak dan panjang dari OSM (berita: ±110 m, lebar ±8-10 m, dibangun 1972). Rupa dari foto DPUPR, ANTARA, Radar Madiun, dan
   Harian Bhirawa: gelagar beton bersirip, pilar berkepala lebar, pagar dan kanstin kuning-hitam, trotoar ubin, lampu bola.
   Jembatan aslinya memang menanjak cukup terasa (kata pemilik proyek, terlihat juga di foto).
   PERKIRAAN: tinggi punggung jembatan (tanah di permainan datar), letak kedua pilar, jarak dan tinggi lampu, ukuran pagar. */

const A = [-551.75, -1.9], B = [-447.45, 21.43], L = Math.hypot(B[0] - A[0], B[1] - A[1]), UX = (B[0] - A[0]) / L, UZ = (B[1] - A[1]) / L;
const RISE = 4.5, WEST = 50, TOP = 72, FOOT = 194, FLAT = 9.6, NORTH = 26, SOUTH = 30, ROAD = 9.8, HALF = ROAD / 2, WALK = 6.5, EDGE = 6.95, BASE = .048, KERB = .15;
export const at = (u, v) => [A[0] + UX * u - UZ * v, A[1] + UZ * u + UX * v];
const local = (x, z) => [(x - A[0]) * UX + (z - A[1]) * UZ, -(x - A[0]) * UZ + (z - A[1]) * UX];
const soft = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
// u = meter dari ujung barat jembatan. Dari timur tanjakannya mulai di lampu merah Jl. A. Yani (u = FOOT), jauh sebelum jembatan (u = L)
const rise = u => RISE * (u < TOP ? soft(u / WEST) : soft((FOOT - u) / (FOOT - TOP)));
const SHORE = [[-412.8, -43.1], [-454.8, 9.5], [-487, 32], [-546, 67]];
// tanah di kiri-kanan jalan menanjak ikut tinggi, lalu melandai ke taman (utara), ke kampung (selatan), dan ke tepi air
function landAt(x, z) {
  const [u, v] = local(x, z); if (u < 78 || u >= FOOT || v < -FLAT - NORTH || v > FLAT + SOUTH) return 0;
  const a = Math.abs(v); if (u >= L && a <= FLAT) return rise(u);
  let d = 1e9, land = true; for (let i = 0; i < SHORE.length - 1; i++) { const [p, q] = [SHORE[i], SHORE[i + 1]], dx = q[0] - p[0], dz = q[1] - p[1], t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz))), e = Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t); if (e < d) { d = e; land = dx * (z - p[1]) - dz * (x - p[0]) < 0; } }
  return land ? rise(Math.max(u, L)) * soft(1 - Math.max(0, a - FLAT) / (v < 0 ? NORTH : SOUTH)) * soft((d - .8) / 11) : 0;
}

// Jalan masuk car free day dari tikungan Jl. A. Yani: naik sampai setinggi tembok, melewatinya, lalu turun (dipakai bantaran.js)
export const WALL_H = 3.2, RAMP_HALF = 2.95, CREST = 66;
export const rampRise = s => WALL_H * (s < CREST - 6 ? soft((s - 8) / (CREST - 14)) : soft((106 - s) / (106 - CREST)));
let ramp = null; export const setRamp = p => { ramp = p; };
function rampAt(x, z) {
  let d = 1e9, at = 0; for (let i = 0, acc = 0; i < ramp.length - 2; i += 2) { const dx = ramp[i + 2] - ramp[i], dz = ramp[i + 3] - ramp[i + 1], D = Math.hypot(dx, dz), t = Math.max(0, Math.min(1, ((x - ramp[i]) * dx + (z - ramp[i + 1]) * dz) / (D * D))), e = Math.hypot(x - ramp[i] - dx * t, z - ramp[i + 1] - dz * t); if (e < d) { d = e; at = acc + D * t; } acc += D; }
  return d <= RAMP_HALF + .1 ? rampRise(at) : 0;
}

// tinggi jalan atau tanah di titik x, z (0 di luar jembatan dan tanjakannya)
export function deckAt(x, z) {
  if (ramp && x > -300 && x < -214 && z < -532 && z > -600) return rampAt(x, z);
  if (x < -560 || x > -350 || z < -40 || z > 85) return 0; const [u, v] = local(x, z);
  return u > 0 && u < L && Math.abs(v) <= EDGE ? rise(u) : landAt(x, z);
}

export function prepJembatan(map) {
  const r = map.roads.find(r => r.n === 'Jalan Jenderal Urip Sumoharjo' && Math.hypot(r.p[0] - A[0], r.p[1] - A[1]) < 1 && Math.hypot(r.p.at(-2) - B[0], r.p.at(-1) - B[1]) < 1); if (!r) return false;
  r.w = ROAD; r.deck = 1;                                             // aspal, marka, dan trotoarnya digambar di sini
  const near = (x, z) => { const [u, v] = local(x, z); return u > -3 && u < L + 3 && Math.abs(v) < 10; };
  map.trees = map.trees.filter(t => !near(t[0], t[1])); map.lamps = map.lamps.filter(t => !near(t[0], t[1]));
  (map.noPole || (map.noPole = [])).push([...at(-2, -14), ...at(L + 2, -14), ...at(L + 2, 14), ...at(-2, 14)]);
  return true;
}

/* Mengangkat semua yang sudah dibangun di daerah tanjakan (tanah, rumput, jalan, kanstin, tiang, pohon, perabot taman) mengikuti
   landAt. Permukaan datar dipecah dulu supaya melengkung halus; bangunan naik utuh di atas pondasi, tidak ikut miring. */
export function liftLand(map, root, kit, skip) {
  const box = (us, vs) => Math.max(...us) > 78 && Math.min(...us) < FOOT && Math.max(...vs) > -FLAT - NORTH && Math.min(...vs) < FLAT + SOUTH;
  const touch = (U, V, a, b, c) => Math.max(U[a], U[b], U[c]) > 78 && Math.min(U[a], U[b], U[c]) < FOOT && Math.max(V[a], V[b], V[c]) > -FLAT - NORTH && Math.min(V[a], V[b], V[c]) < FLAT + SOUTH;
  const homes = []; for (const b of map.buildings) { const q = []; for (let i = 0; i < b.p.length; i += 2) q.push([b.p[i], b.p[i + 1]]); const l = q.map(p => local(...p)); if (!box(l.map(p => p[0]), l.map(p => p[1]))) continue; const f = q.map((p, i) => [Math.abs(l[i][1]), landAt(...p)]).sort((a, b) => a[0] - b[0]), h = (f[0][1] + f[1][1]) / 2; if (h > .02) homes.push({ q, h, p: b.p }); }
  const home = (x, z) => { let best = 1.6, h = null; for (const o of homes) { if (Math.abs(x - o.q[0][0]) > 40 || Math.abs(z - o.q[0][1]) > 40) continue; if (pointInPoly(x, z, o.p)) return o.h; for (let i = 0; i < o.q.length; i++) { const [a, b] = [o.q[i], o.q[(i + 1) % o.q.length]], dx = b[0] - a[0], dz = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))), d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); if (d < best) { best = d; h = o.h; } } } return h; };
  const inKit = o => { for (; o; o = o.parent) if (o === kit) return true; return false; }, skipped = o => { for (; o; o = o.parent) if (o === skip) return true; return false; };
  const list = []; root.traverse(o => { if (o.isMesh && !skipped(o)) list.push(o); });
  const mat = new THREE.Matrix4(), I = new THREE.Matrix4();
  for (const o of list) {
    const K = inKit(o); o.updateMatrix();
    if (o.isInstancedMesh) { let hit = false; for (let i = 0; i < o.count; i++) { const e = i * 16, M = o.instanceMatrix.array, h = (K && home(M[e + 12], M[e + 14])) ?? landAt(M[e + 12], M[e + 14]); if (h) { M[e + 13] += h; hit = true; } } if (hit) { o.instanceMatrix.needsUpdate = true; o.boundingSphere = null; } continue; }
    if (!o.matrix.equals(I)) { const h = landAt(o.position.x, o.position.z); if (h) o.position.y += h; continue; }
    const g = o.geometry, names = Object.keys(g.attributes); if (!g.index || !g.attributes.position || names.some(n => g.attributes[n].isInterleavedBufferAttribute)) continue;
    const pos = g.attributes.position, pa = pos.array, src = g.index.array, big = !!g.parameters, n0 = pos.count, U = new Float32Array(n0), V = new Float32Array(n0); let any = false;
    for (let i = 0, e = 0; i < n0; i++, e += pos.itemSize) { const x = pa[e] - A[0], z = pa[e + 2] - A[1]; U[i] = x * UX + z * UZ; V[i] = z * UX - x * UZ; }
    for (let i = 0; i < src.length && !any; i += 3) any = touch(U, V, src[i], src[i + 1], src[i + 2]);
    if (!any) continue;                                               // sebagian besar kota tidak tersentuh
    // pecah segitiga datar yang besar
    const idx = [], at_ = names.map(n => ({ a: g.attributes[n], s: g.attributes[n].itemSize, more: [] })), PX = [], cache = new Map(), uv = [[], []]; let n = n0;
    const X = (v, q) => v < n0 ? pa[v * pos.itemSize + q] : PX[(v - n0) * 3 + q], u_ = v => v < n0 ? U[v] : uv[0][v - n0], v_ = v => v < n0 ? V[v] : uv[1][v - n0];
    const mid = (a, b) => { const k = a < b ? a * 4e6 + b : b * 4e6 + a; let j = cache.get(k); if (j !== undefined) return j; j = n++; cache.set(k, j); for (let q = 0; q < 3; q++) PX.push((X(a, q) + X(b, q)) / 2); uv[0].push((u_(a) + u_(b)) / 2); uv[1].push((v_(a) + v_(b)) / 2); for (const t of at_) { const G = (v, q) => v < n0 ? t.a.array[v * t.s + q] : t.more[(v - n0) * t.s + q]; for (let q = 0; q < t.s; q++) t.more.push((G(a, q) + G(b, q)) / 2); } return j; };
    const d = (p, q) => Math.hypot(X(p, 0) - X(q, 0), X(p, 2) - X(q, 2));
    const cut = (a, b, c) => {
      const ua = u_(a), ub = u_(b), uc = u_(c), va = v_(a), vb = v_(b), vc = v_(c);
      if (Math.max(ua, ub, uc) <= 78 || Math.min(ua, ub, uc) >= FOOT || Math.max(va, vb, vc) <= -FLAT - NORTH || Math.min(va, vb, vc) >= FLAT + SOUTH || Math.max(X(a, 1), X(b, 1), X(c, 1)) > .3) { idx.push(a, b, c); return; }
      const ab = d(a, b), bc = d(b, c), ca = d(c, a), m = Math.max(ab, bc, ca); if (m < 1.7) { idx.push(a, b, c); return; }
      if (m === ab) { const k = mid(a, b); cut(a, k, c); cut(k, b, c); } else if (m === bc) { const k = mid(b, c); cut(a, b, k); cut(a, k, c); } else { const k = mid(c, a); cut(a, b, k); cut(k, b, c); }
    };
    for (let i = 0; i < src.length; i += 3) cut(src[i], src[i + 1], src[i + 2]);
    const Y = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const x = X(i, 0), y = X(i, 1), z = X(i, 2), u = u_(i); let h = 0; if (u > 78 && u < FOOT && Math.abs(v_(i)) < 45) { h = (K && Math.abs(y - .016) > .001 ? home(x, z) : null) ?? landAt(x, z); if (big) h -= Math.min(.12, h * .5); } Y[i * 3] = x; Y[i * 3 + 1] = y + h; Y[i * 3 + 2] = z; }
    names.forEach((k, i) => { const t = at_[i]; if (k === 'position') g.setAttribute(k, new THREE.BufferAttribute(Y, 3)); else if (t.more.length) { const o = new t.a.array.constructor(n * t.s); o.set(t.a.array.subarray(0, n0 * t.s)); o.set(t.more, n0 * t.s); g.setAttribute(k, new THREE.BufferAttribute(o, t.s, t.a.normalized)); } });
    g.setIndex(idx); g.computeBoundingSphere(); if (g.boundingBox) g.computeBoundingBox();
  }
  const s = new Shape(), c = rgb('#a39c8c'); for (const o of homes) s.prism(o.p, 0, o.h + .03, c);
  const m = new THREE.Mesh(s.build(), weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .85 }))); m.receiveShadow = true; skip.add(m);
}

// trotoar yang lebih tinggi dari aspal, dipakai plateAt
export const walkPlates = () => [-1, 1].map(e => { const p = [...at(0, e * HALF), ...at(L, e * HALF), ...at(L, e * WALK), ...at(0, e * WALK)], X = [p[0], p[2], p[4], p[6]], Z = [p[1], p[3], p[5], p[7]]; return { p, h: KERB, b: [Math.min(...X), Math.max(...X), Math.min(...Z), Math.max(...Z)] }; });

export function buildJembatan(map, group, { lite, mats }) {
  const s = new Shape(), extra = [], c = h => rgb(h), Y = c('#dba51d'), K = c('#1f2124'), conc = c('#a8a294'), conc2 = c('#8f8a7d'), dark = c('#5d594f'), pole = c('#d9dcdd'), gold = c('#a8772c'), globe = c('#f4f1ff'), tile = c('#9b9a96');
  const P = (u, v, y) => { const q = at(u, v); return [q[0], BASE + rise(u) + y, q[1]]; };
  // batang memanjang mengikuti lengkung: v0..v1, y0..y1 dari permukaan aspal; warna k(i); floor = jangan lebih rendah dari tanah
  const N = Math.round(L / (lite ? 2.7 : 1.35)), st = L / N, nv = [-UZ, 0, UX];
  const bar = (v0, v1, y0, y1, k, { n = N, bottom = true, from = 0, to = L } = {}) => { const h = (to - from) / n; for (let i = 0; i < n; i++) { const a = from + i * h, b = a + h, col = typeof k === 'function' ? k(i) : k, lo = u => { const q = P(u, 0, y0)[1]; return q < 0 ? y0 - q : y0; }; if (P((a + b) / 2, 0, y1)[1] < .02) continue; const q = (u, v, t) => P(u, v, t ? y1 : Math.min(y1, lo(u)));
    s.flat([q(a, v0, 1), q(b, v0, 1), q(b, v1, 1), q(a, v1, 1)], [0, 1, 0], col); for (const [v, e] of [[v0, -1], [v1, 1]]) s.flat([q(a, v, 0), q(b, v, 0), q(b, v, 1), q(a, v, 1)], nv.map(t => t * e), col); if (bottom && P((a + b) / 2, 0, y0)[1] > .05) s.flat([q(a, v0, 0), q(b, v0, 0), q(b, v1, 0), q(a, v1, 0)], [0, -1, 0], col); } };

  /* permukaan: aspal, marka, trotoar ubin */
  const road = new GeoBuf(), mark = new GeoBuf(), yellow = new GeoBuf(), walk = new GeoBuf();
  const strip = (b, v0, v1, y, uv, from = 0, to = L) => { const n = Math.max(1, Math.round((to - from) / 1.8)), h = (to - from) / n; for (let i = 0; i < n; i++) { const a = from + i * h, e = a + h; b.face([P(a, v0, y), P(e, v0, y), P(e, v1, y), P(a, v1, y)], [0, 1, 0], [[a * uv, v0 * uv], [e * uv, v0 * uv], [e * uv, v1 * uv], [a * uv, v1 * uv]]); } };
  strip(road, -HALF, HALF, 0, 1 / 7); for (const e of [-1, 1]) { strip(mark, e * (HALF - .4) - .06, e * (HALF - .4) + .06, .007, .1); strip(walk, e < 0 ? -WALK : HALF + .22, e < 0 ? -HALF - .22 : WALK, KERB, 1 / 2); }
  for (let u = 2; u < L - 3; u += 8) strip(yellow, -.06, .06, .007, .1, u, u + 3);
  for (const [b, m] of [[road, mats.asphalt], [walk, mats.walk], [mark, mats.mark], [yellow, mats.yellow]]) { const o = new THREE.Mesh(b.build(), m); o.receiveShadow = true; group.add(o); }

  /* kanstin, pelat tepi, pagar */
  const M = Math.round(L / 1.1);
  for (const e of [-1, 1]) { const w = (a, b) => e < 0 ? [-b, -a] : [a, b];
    bar(...w(HALF, HALF + .22), 0, KERB + .01, i => i % 2 ? Y : K, { n: M, bottom: false });
    bar(...w(WALK, EDGE), -.38, .2, i => i % 4 === 1 ? c('#b79a45') : conc);                                         // tepi pelat, sebagian bercat kuning (foto)
    bar(...w(WALK + .03, WALK + .3), .92, 1.2, i => i % 2 ? Y : K, { n: M });
    const gap = lite ? .5 : .26; for (let u = .4, i = 0; u < L; u += gap, i++) { const p = P(u, e * (WALK + .16), 0), top = [p[0], p[1] + .94, p[2]]; p[1] += .18; s.limb(p, top, .022, .022, 3, i % 9 < 4 ? K : c('#6f7478'), false); }
    for (let u = .2, i = 0; u <= L; u += L / 40 - .01, i++) { const p = P(u, e * (WALK + .16), 0), q = at(u, 0); s.bx((a, b) => [p[0] + a * UX - b * UZ, p[2] + a * UZ + b * UX], -.1, .1, -.15, .15, p[1] + .15, p[1] + 1.21, i % 2 ? Y : K); }
    extra.push({ poly: [...at(-.1, e * WALK), ...at(L + .1, e * WALK), ...at(L + .1, e * EDGE), ...at(-.1, e * EDGE)] });
  }

  /* gelagar bersirip, balok melintang, pilar berkepala lebar */
  for (const v of [-4.9, -1.65, 1.65, 4.9]) bar(v - .28, v + .28, -1.55, -.3, conc2);
  bar(-WALK, WALK, -.4, -.3, dark);
  for (const e of [-1, 1]) for (let u = 6; u < L - 4; u += 4.8) { const y = BASE + rise(u); if (y < .5) continue; const q = at(u, e * 5.25); s.bx((a, b) => [q[0] + a * UX - b * UZ, q[1] + a * UZ + b * UX], -.14, .14, -.1, .1, Math.max(0, y - 1.5), y - .36, conc, true); }
  for (const u of [L / 3, L * 2 / 3]) { const y = BASE + rise(u) - 1.55, f = (a, b) => at(u + a, b); s.bx(f, -.75, .75, -5.4, 5.4, y - .55, y, conc, true); for (const v of [-2.9, 2.9]) { const q = at(u, v); s.turn(q[0], q[1], [[1.25, 0], [1.25, .16], [.78, .2], [.78, y - .5]], lite ? 10 : 16, conc); } }

  /* ujung timur: tembok penahan jalan menanjak dan pagarnya, sampai tanah di sampingnya sudah hampir setinggi jalan */
  for (const e of [-1, 1]) { const H = 1.5; let n = 0; for (let u = L; u < L + 45; u += H, n++) { const top = q => BASE + rise(q), low = q => landAt(...at(q, e * (FLAT + 1.6))), y = top(u) - low(u); if (y < .35) break; const q = (a, h) => { const t = at(a, e * FLAT); return [t[0], h, t[1]]; };
      s.flat([q(u, Math.max(0, low(u) - .3)), q(u + H, Math.max(0, low(u + H) - .3)), q(u + H, top(u + H)), q(u, top(u))], nv.map(t => t * e), n % 2 ? conc : conc2); if (map.buildings.some(b => pointInPoly(...at(u + .7, e * (FLAT + .8)), b.p))) continue;
      s.limb(q(u, top(u) + .95), q(u + H, top(u + H) + .95), .09, .09, 6, n % 2 ? Y : K); s.limb(q(u, top(u) - .1), q(u, top(u) + .95), .07, .07, 6, n % 2 ? K : Y); extra.push({ poly: [...at(u, e * (FLAT - .1)), ...at(u + H, e * (FLAT - .1)), ...at(u + H, e * (FLAT + .1)), ...at(u, e * (FLAT + .1))] }); }
    s.flat([[L, 0], [L, 1]].flatMap(([u], i) => { const a = at(u, e * EDGE), b = at(u, e * FLAT), y = i ? BASE + rise(u) : 0; return i ? [[b[0], y, b[1]], [a[0], y, a[1]]] : [[a[0], y, a[1]], [b[0], y, b[1]]]; }), [-UX, 0, -UZ], conc2); extra.push({ poly: [...at(L - .1, e * EDGE), ...at(L + .1, e * EDGE), ...at(L + .1, e * FLAT), ...at(L - .1, e * FLAT)] }); }
  (map.bare || (map.bare = [])).push([...at(80, -FLAT - NORTH), ...at(FOOT - 6, -FLAT - 14), ...at(FOOT - 6, FLAT), ...at(80, FLAT + SOUTH)]);      // helai rumput GPU tidak mengenal tanah miring

  /* lampu: tiang tinggi berhias dua atau tiga bola, diselingi tiang pendek berpita satu bola (foto) */
  const ns = lite ? 6 : 9, ball = (p, r) => { s.ball(p, r, ns, lite ? 5 : 7, globe); s.turn(p[0], p[2], [[.07, -r - .1], [.11, -r + .03]], 6, K, null, 1, p[1]); };
  for (const e of [-1, 1]) for (let i = 0, u = 3.2; u < L - 2; u += 4.6, i++) {
    const v = e * (EDGE + .02), p = P(u, v, -.05), [x, y, z] = p; s.bx((a, b) => at(u + a, v + b), -.16, .16, -.14, .14, y - .25, y + .12, conc, true);
    if (i % 2) { s.limb(p, [x, y + 3.1, z], .075, .065, 6, pole, false); if (!lite) for (let k = 0; k < 9; k++) { const a = k * 1.3, h = y + .9 + k * .22; s.limb([x + Math.cos(a) * .08, h, z + Math.sin(a) * .08], [x + Math.cos(a + 1.3) * .08, h + .22, z + Math.sin(a + 1.3) * .08], .018, .018, 3, c('#ffffff'), false); } ball([x, y + 3.32, z], .22); continue; }
    s.limb(p, [x, y + 5.1, z], .085, .06, 7, pole, false); s.turn(x, z, [[.06, 5.05], [.12, 5.15], [.06, 5.28], [.1, 5.42], [.02, 5.8]], 7, gold, null, 1, y); for (const h of [.9, 2.9, 3.1]) s.turn(x, z, [[.09, h], [.14, h + .06], [.09, h + .12]], 7, gold, null, 1, y);
    for (const k of [-1, 1]) { const q = (d, h) => [x + UX * d * k, y + h, z + UZ * d * k], C = [[0, 3], [.24, 3.35], [.38, 3.9], [.52, 4.55], [.82, 5.05], [.92, 5.5]]; for (let j = 0; j < C.length - 1; j++) s.limb(q(...C[j]), q(...C[j + 1]), .035, .032, 5, pole, false); ball(q(.92, 5.74), .22);
      const O = (d, h, r, n) => { for (let j = 0; j < n; j++) { const a = j / n * TAU, b = (j + 1) / n * TAU; s.limb(q(d + Math.cos(a) * r, h + Math.sin(a) * r), q(d + Math.cos(b) * r, h + Math.sin(b) * r), .018, .018, 3, gold, false); } }; O(.27, 4.55, .15, lite ? 5 : 8); O(.2, 4.12, .1, lite ? 5 : 7); O(.24, 2.95, .12, lite ? 5 : 7); s.limb(q(.02, 4.8), q(.6, 4.78), .02, .02, 3, gold, false); }
    if (i % 6 === 0) { s.limb([x, y + 5.7, z], [x, y + 6.1, z], .03, .03, 5, pole, false); ball([x, y + 6.34, z], .22); }
  }
  // sisa pondasi lama di tengah sungai, ditumbuhi semak (foto dan citra udara)
  { const x = -531, z = 42; s.turn(x, z, [[1.7, 0], [1.6, .9], [1.2, 1.1], [0, 1.15]], 8, dark); for (let k = 0; k < 7; k++) s.ball([x + Math.cos(k * 2.4) * (.4 + k * .16), 1.2, z + Math.sin(k * 2.4) * (.4 + k * .16)], .55, 6, 4, k % 2 ? c('#4a6a2c') : c('#6b7f3a')); extra.push({ circle: [x, z, 1.8] }); }

  const m = weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .75 })), o = new THREE.Mesh(s.build(), m); o.castShadow = o.receiveShadow = true; group.add(o);

  /* tepi sungai di sekitar jembatan: sepeda tidak bisa masuk ke air. Bagian yang dilintasi jalan dibiarkan terbuka */
  const seg = (x, z, a, b, d, e) => { const w = (d - a) ** 2 + (e - b) ** 2, t = w ? Math.max(0, Math.min(1, ((x - a) * (d - a) + (z - b) * (e - b)) / w)) : 0; return Math.hypot(x - a - (d - a) * t, z - b - (e - b) * t); };
  const onRoad = (x, z) => map.roads.some(r => { if (r.deck) return false; for (let i = 0; i < r.p.length - 2; i += 2) if (seg(x, z, r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3]) < r.w / 2 + .8) return true; return false; });
  const stop = (a, b, keep = () => true) => { const D = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(D / 3)); for (let i = 0; i < n; i++) { const p = k => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n], p0 = p(i), p1 = p(i + 1), x = (p0[0] + p1[0]) / 2, z = (p0[1] + p1[1]) / 2, [u, v] = local(x, z); if (Math.hypot(x, z) > map.area.r + 20 || !keep(x, z) || (u > -2 && u < L + 2 && Math.abs(v) < EDGE + .9) || onRoad(x, z)) continue; const nx = -(p1[1] - p0[1]) / D * n * .2, nz = (p1[0] - p0[0]) / D * n * .2; extra.push({ poly: [p0[0] - nx, p0[1] - nz, p1[0] - nx, p1[1] - nz, p1[0] + nx, p1[1] + nz, p0[0] + nx, p0[1] + nz] }); } };
  // hanya garis yang betul-betul memisahkan darat dan air: poligon sungai dari OSM dan dari taman saling menumpuk
  const rivers = map.areas.filter(a => a.t === 'water' && a.p.length > 90).map(a => a.p), wet = (x, z) => rivers.some(p => pointInPoly(x, z, p));
  for (const p of rivers) for (let i = 0; i < p.length; i += 2) { const a = [p[i], p[i + 1]], b = [p[(i + 2) % p.length], p[(i + 3) % p.length]], D = Math.hypot(b[0] - a[0], b[1] - a[1]); if (D < .1 || Math.min(Math.hypot(...a), Math.hypot(...b)) > map.area.r + 150) continue; const nx = -(b[1] - a[1]) / D * 1.2, nz = (b[0] - a[0]) / D * 1.2; stop(a, b, (x, z) => wet(x + nx, z + nz) !== wet(x - nx, z - nz)); }
  stop(at(L, -EDGE - .9), [-449, 11.5]); stop([-449, 11.5], [-454.8, 9.5]); 
  return extra;
}
