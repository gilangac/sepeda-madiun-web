import * as THREE from 'three';
import { GeoBuf } from './geo.js';

/* Polisi tidur: letaknya dihitung dari peta (jalan kampung dan jalan sekitar alun-alun), jauh dari persimpangan.
   Fisikanya di Ride.ground (physics.js): tiap roda naik-turun mengikuti bentuknya. */

export const BUMP_H = .07, BUMP_L = .32;      // tinggi dan setengah panjang (meter)
const SMALL = new Set(['residential', 'living_street', 'unclassified', 'tertiary']);
const RING = /al(o|u)o?n-al(o|u)o?n/i;

// ketinggian pada jarak s dari puncaknya
export const bumpH = s => Math.abs(s) < BUMP_L ? BUMP_H * Math.cos(s / BUMP_L * Math.PI / 2) ** 2 : 0;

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
  return out;
}

// garis kuning-hitam miring, digambar per petak
export function buildBumps(list) {
  const b = new GeoBuf(true), Y = { r: .80, g: .52, b: .05 }, K = { r: .03, g: .03, b: .033 }, N = 6;
  for (const o of list) {
    const P = (s, t) => [o.x + o.ux * s - o.uz * t, o.y + .004 + bumpH(s), o.z + o.uz * s + o.ux * t];
    const n = Math.max(4, Math.round(o.hw * 2 / .42)), st = o.hw * 2 / n;
    for (let k = 0; k < n; k++) for (let i = 0; i < N; i++) {
      const s0 = -BUMP_L + 2 * BUMP_L * i / N, s1 = -BUMP_L + 2 * BUMP_L * (i + 1) / N, m = (s0 + s1) / 2, sl = (bumpH(m + .01) - bumpH(m - .01)) / .02, l = Math.hypot(1, sl);
      const sk = s => k > 0 && k < n ? s * .35 : 0, sk1 = s => k + 1 < n ? s * .35 : 0, a = -o.hw + k * st, c = a + st;
      b.face([P(s0, a + sk(s0)), P(s1, a + sk(s1)), P(s1, c + sk1(s1)), P(s0, c + sk1(s0))], [-o.ux * sl / l, 1 / l, -o.uz * sl / l], [[0, 0], [1, 0], [1, 1], [0, 1]], k % 2 ? Y : K);
    }
  }
  const g = new THREE.Group(); if (!b.i.length) return g;
  const m = new THREE.Mesh(b.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .55 }));
  m.receiveShadow = true; g.add(m); return g;
}
