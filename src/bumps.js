import * as THREE from 'three';
import { GeoBuf } from './geo.js';

/* Polisi tidur: letaknya dihitung dari peta (jalan kampung dan jalan sekitar alun-alun), jauh dari persimpangan.
   Fisikanya di Ride.ground (physics.js): tiap roda naik-turun mengikuti bentuknya. */

export const BUMP_H = .07, BUMP_L = .32;      // tinggi dan setengah panjang (meter)
const SMALL = new Set(['residential', 'living_street', 'unclassified', 'tertiary']);
const RING = /al(o|u)o?n-al(o|u)o?n/i;

// penyeberangan yang ditinggikan: tinggi, setengah bagian datar, panjang tanjakan
export const TABLE_H = .1, TABLE_TOP = 1.5, TABLE_RAMP = 1.5, TABLE_L = TABLE_TOP + TABLE_RAMP;

// ketinggian pada jarak s dari puncaknya; o.table = penyeberangan yang ditinggikan
export const bumpH = (s, o) => { s = Math.abs(s); return o?.table ? TABLE_H * Math.max(0, Math.min(1, (TABLE_L - s) / TABLE_RAMP)) : s < BUMP_L ? BUMP_H * Math.cos(s / BUMP_L * Math.PI / 2) ** 2 : 0; };
// ketinggian di titik x, z
export function bumpAt(list, x, z) {
  for (const o of list) { const dx = x - o.x, dz = z - o.z; if (Math.abs(dx) > 9 || Math.abs(dz) > 9 || Math.abs(dz * o.ux - dx * o.uz) > o.hw) continue; const h = bumpH(dx * o.ux + dz * o.uz, o); if (h) return h; }
  return 0;
}
// polisi tidur melintang tepat di depan sepeda r, yang pantas dilompati
export function bumpAhead(r, o) {
  if (o.table) return false; const c = Math.cos(r.h), s = -Math.sin(r.h), dx = o.x - r.x, dz = o.z - r.z, a = dx * c + dz * s;
  return a > 0 && a < r.v * .38 && Math.abs(c * o.ux + s * o.uz) > .5 && Math.abs(dz * o.ux - dx * o.uz) < o.hw + .5;
}

const segDist = (x, z, p) => {
  let d = 1e9;
  for (let i = 0; i < p.length - 2; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / L)) : 0;
    d = Math.min(d, Math.hypot(x - p[i] - t * dx, z - p[i + 1] - t * dz));
  }
  return d;
};

export function placeBumps(map) {
  const out = [], sp = map.spawn;
  for (const r of map.roads) {
    const ring = RING.test(r.n || '');
    if (r.w < 3 || !(SMALL.has(r.t) || ring) || r.s === 'dirt') continue;
    const p = r.p, gap = ring ? 95 : 140; let acc = 0, next = ring ? 40 : 45;
    for (let i = 0; i < p.length - 2; i += 2) {
      const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = Math.hypot(dx, dz);
      while (next < acc + L) {
        const t = (next - acc) / L, x = p[i] + dx * t, z = p[i + 1] + dz * t; next += 12;
        if (Math.hypot(x, z) > map.area.r - 25 || Math.hypot(x - sp.x, z - sp.z) < 30) continue;
        if (out.some(b => Math.hypot(b.x - x, b.z - z) < gap * .7)) continue;
        if (map.roads.some(o => o !== r && o.w >= 2.5 && segDist(x, z, o.p) < o.w / 2 + r.w / 2 + 5)) continue;
        out.push({ x, z, ux: dx / L, uz: dz / L, hw: r.w / 2 - .15, y: .02 + r.r * .004 }); next += gap - 12;
      }
      acc += L;
    }
  }
  return [...out, ...(map.humps || [])];      // humps: letaknya dari foto (pahlawan.js)
}

// garis kuning-hitam miring, digambar per petak; o.rubber = karet dengan petak lurus; asphalt = bahan badan penyeberangan
export function buildBumps(list, asphalt) {
  const b = new GeoBuf(true), Y = { r: .80, g: .52, b: .05 }, K = { r: .03, g: .03, b: .033 }, N = 6;
  for (const o of list) {
    if (o.table) continue;
    const P = (s, t) => [o.x + o.ux * s - o.uz * t, o.y + .004 + bumpH(s), o.z + o.uz * s + o.ux * t];
    const n = Math.max(4, Math.round(o.hw * 2 / (o.rubber ? .9 : .42))), st = o.hw * 2 / n;
    for (let k = 0; k < n; k++) for (let i = 0; i < N; i++) {
      const s0 = -BUMP_L + 2 * BUMP_L * i / N, s1 = -BUMP_L + 2 * BUMP_L * (i + 1) / N, m = (s0 + s1) / 2, sl = (bumpH(m + .01) - bumpH(m - .01)) / .02, l = Math.hypot(1, sl);
      const sk = s => !o.rubber && k > 0 && k < n ? s * .35 : 0, sk1 = s => !o.rubber && k + 1 < n ? s * .35 : 0, a = -o.hw + k * st, c = a + st;
      b.face([P(s0, a + sk(s0)), P(s1, a + sk(s1)), P(s1, c + sk1(s1)), P(s0, c + sk1(s0))], [-o.ux * sl / l, 1 / l, -o.uz * sl / l], [[0, 0], [1, 0], [1, 1], [0, 1]], k % 2 ? Y : K);
    }
  }
  const body = new GeoBuf(); for (const o of list) if (o.table) buildTable(body, b, o);
  const g = new THREE.Group(); if (!b.i.length) return g;
  if (body.i.length && asphalt) { const m = new THREE.Mesh(body.build(), asphalt); m.receiveShadow = true; g.add(m); }
  const m = new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55 }));
  m.receiveShadow = true; g.add(m); return g;
}

// penyeberangan yang ditinggikan: badan aspal, zebra putih di atasnya, dua panah kuning di tiap tanjakan
function buildTable(body, paint, o) {
  const W = { r: .86, g: .86, b: .83 }, Y = { r: .86, g: .5, b: .04 }, S = [-TABLE_L, -TABLE_TOP, TABLE_TOP, TABLE_L];
  const P = (s, t, up = 0) => [o.x + o.ux * s - o.uz * t, o.y + .006 + bumpH(s, o) + up, o.z + o.uz * s + o.ux * t], uv = p => [p[0] / 7, p[2] / 7];
  const slope = s => Math.abs(s) < TABLE_TOP ? 0 : -Math.sign(s) * TABLE_H / TABLE_RAMP, nor = s => { const k = slope(s), l = Math.hypot(1, k); return [-o.ux * k / l, 1 / l, -o.uz * k / l]; };
  for (let i = 0; i < 3; i++) { const q = [P(S[i], -o.hw), P(S[i + 1], -o.hw), P(S[i + 1], o.hw), P(S[i], o.hw)]; body.face(q, nor((S[i] + S[i + 1]) / 2), q.map(uv)); }
  for (const e of [-1, 1]) { const q = S.map(s => P(s, e * o.hw)); body.face([q[0], q[1], q[2], q[3]], [-o.uz * e, 0, o.ux * e], q.map(uv)); }
  const draw = (pts, c) => paint.face(pts.map(p => P(p[0], p[1], .008)), nor(pts.reduce((a, p) => a + p[0], 0) / pts.length), pts.map(() => [0, 0]), c);
  const n = Math.floor((o.hw * 2 - .3) / .9), w0 = -(n * .9 - .45) / 2;
  for (let i = 0; i < n; i++) { const t = w0 + i * .9; draw([[-1.2, t], [1.2, t], [1.2, t + .45], [-1.2, t + .45]], W); }
  for (const e of [-1, 1]) for (const t of [-o.hw / 2, o.hw / 2]) {      // ujung panah searah arus
    const c = e * (TABLE_TOP + TABLE_RAMP / 2);
    for (const k of [-1, 1]) draw([[c + .6, t], [c - .15, t + k * 1.15], [c - .55, t + k * 1.15], [c + .2, t]], Y);
    draw([[c - .05, t], [c - .5, t - .42], [c - .5, t + .42]], Y);
  }
}
