import * as THREE from 'three';

export const TAU = Math.PI * 2;

export function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
export function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
export function hash(a, b = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul((b | 0) + 1, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise(g, w, h, n, a, b, r) {
  for (let i = 0; i < n; i++) {
    const v = a + (b - a) * r();
    g.fillStyle = `rgba(${v},${v},${v},${.05 + .1 * r()})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 3);
  }
}

export class GeoBuf {
  constructor(color = false) { this.p = []; this.n = []; this.uv = []; this.c = color ? [] : null; this.i = []; }
  vert(x, y, z, nx, ny, nz, u, v, col) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.uv.push(u, v);
    if (this.c) this.c.push(col.r, col.g, col.b);
    return this.p.length / 3 - 1;
  }
  tri(a, b, c) { this.i.push(a, b, c); }
  // poligon datar (3D) dengan normal n; urutan titik dibalik bila perlu agar menghadap n
  face(pts, n, uvs, col) {
    const [a, b, c] = pts;
    const cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    const cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    const cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const ids = pts.map((q, k) => this.vert(q[0], q[1], q[2], n[0], n[1], n[2], uvs[k][0], uvs[k][1], col));
    const flip = cx * n[0] + cy * n[1] + cz * n[2] < 0;
    for (let k = 1; k < ids.length - 1; k++) flip ? this.tri(ids[0], ids[k + 1], ids[k]) : this.tri(ids[0], ids[k], ids[k + 1]);
  }
  // dinding tegak dari (ax,az) ke (bx,bz), normal ke kanan arah jalan titik (sisi luar poligon CCW)
  wall(ax, az, bx, bz, y0, y1, u0, u1, v0, v1, col) {
    const L = Math.hypot(bx - ax, bz - az) || 1, nx = (bz - az) / L, nz = -(bx - ax) / L;
    const a = this.vert(ax, y0, az, nx, 0, nz, u0, v0, col), b = this.vert(bx, y0, bz, nx, 0, nz, u1, v0, col);
    const c = this.vert(bx, y1, bz, nx, 0, nz, u1, v1, col), d = this.vert(ax, y1, az, nx, 0, nz, u0, v1, col);
    this.tri(a, c, b); this.tri(a, d, c);
  }
  // balok tegak: pusat (cx,cz), sumbu panjang (ux,uz), setengah panjang hl, setengah tebal hw
  box(cx, cz, ux, uz, hl, hw, y0, y1, col, uvs = .5, top = true) {
    const vx = -uz, vz = ux;
    const P = (s, t, y) => [cx + ux * s + vx * t, y, cz + uz * s + vz * t];
    const side = (s0, t0, s1, t1, n, len) => this.face([P(s0, t0, y0), P(s1, t1, y0), P(s1, t1, y1), P(s0, t0, y1)], n,
      [[0, y0 * uvs], [len * uvs, y0 * uvs], [len * uvs, y1 * uvs], [0, y1 * uvs]], col);
    side(-hl, hw, hl, hw, [vx, 0, vz], hl * 2); side(hl, -hw, -hl, -hw, [-vx, 0, -vz], hl * 2);
    side(hl, hw, hl, -hw, [ux, 0, uz], hw * 2); side(-hl, -hw, -hl, hw, [-ux, 0, -uz], hw * 2);
    if (top) this.face([P(-hl, -hw, y1), P(hl, -hw, y1), P(hl, hw, y1), P(-hl, hw, y1)], [0, 1, 0],
      [[0, 0], [hl * 2 * uvs, 0], [hl * 2 * uvs, hw * 2 * uvs], [0, hw * 2 * uvs]], col);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

// pita sepanjang polyline (jalan, sungai, marka); uv planar (meter) atau sepanjang garis
export function ribbon(buf, pts, w0, w1, y, uvScale = .25, along = false) {
  const n = pts.length / 2;
  if (n < 2) return;
  const L = [], R = [];
  let acc = 0;
  const dist = [0];
  for (let i = 1; i < n; i++) { acc += Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]); dist.push(acc); }
  for (let i = 0; i < n; i++) {
    const x = pts[i * 2], z = pts[i * 2 + 1];
    let dx0 = 0, dz0 = 0, dx1 = 0, dz1 = 0;
    if (i > 0) { dx0 = x - pts[i * 2 - 2]; dz0 = z - pts[i * 2 - 1]; const l = Math.hypot(dx0, dz0) || 1; dx0 /= l; dz0 /= l; }
    if (i < n - 1) { dx1 = pts[i * 2 + 2] - x; dz1 = pts[i * 2 + 3] - z; const l = Math.hypot(dx1, dz1) || 1; dx1 /= l; dz1 /= l; }
    if (i === 0) { dx0 = dx1; dz0 = dz1; } if (i === n - 1) { dx1 = dx0; dz1 = dz0; }
    let mx = -(dz0 + dz1), mz = dx0 + dx1; const ml = Math.hypot(mx, mz) || 1; mx /= ml; mz /= ml;
    const cos = Math.max(.35, mx * -dz1 + mz * dx1);
    L.push([x + mx * w0 / cos, z + mz * w0 / cos]); R.push([x + mx * w1 / cos, z + mz * w1 / cos]);
  }
  const white = { r: 1, g: 1, b: 1 };
  let prev = null;
  for (let i = 0; i < n; i++) {
    const a = L[i], b = R[i];
    const ua = along ? [0, dist[i] * uvScale] : [a[0] * uvScale, a[1] * uvScale];
    const ub = along ? [1, dist[i] * uvScale] : [b[0] * uvScale, b[1] * uvScale];
    const ia = buf.vert(a[0], y, a[1], 0, 1, 0, ua[0], ua[1], white);
    const ib = buf.vert(b[0], y, b[1], 0, 1, 0, ub[0], ub[1], white);
    if (prev) { buf.tri(prev[0], prev[1], ia); buf.tri(prev[1], ib, ia); }
    prev = [ia, ib];
  }
}
export function disc(buf, x, z, r, y, uvScale) {
  const seg = 14, w = { r: 1, g: 1, b: 1 };
  const c = buf.vert(x, y, z, 0, 1, 0, x * uvScale, z * uvScale, w);
  const ids = [];
  for (let k = 0; k < seg; k++) { const a = k / seg * TAU, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; ids.push(buf.vert(px, y, pz, 0, 1, 0, px * uvScale, pz * uvScale, w)); }
  for (let k = 0; k < seg; k++) buf.tri(c, ids[(k + 1) % seg], ids[k]);
}
export function polyFill(buf, flat, y, uvScale, col) {
  const pts = [];
  for (let i = 0; i < flat.length; i += 2) pts.push(new THREE.Vector2(flat[i], flat[i + 1]));
  if (THREE.ShapeUtils.isClockWise(pts)) pts.reverse();
  const tris = THREE.ShapeUtils.triangulateShape(pts, []);
  const base = buf.p.length / 3;
  for (const p of pts) buf.vert(p.x, y, p.y, 0, 1, 0, p.x * uvScale, p.y * uvScale, col || { r: 1, g: 1, b: 1 });
  // ShapeUtils bekerja di bidang xy; di dunia kita y-bidang = z, jadi urutan dibalik agar menghadap atas
  for (const t of tris) buf.tri(base + t[0], base + t[2], base + t[1]);
}
// pecah mesh/instanced berat per petak, agar frustum culling (layar dan bayangan) membuang yang tak terlihat;
// yang ringan dibiarkan utuh supaya jumlah draw call tidak membengkak
export function chunkify(root, cell = 128, minTris = 25000) {
  const jobs = [];
  root.traverse(o => {
    if (!o.isMesh || !o.parent) return;
    const g = o.geometry, t = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1);
    if (t >= minTris) jobs.push(o);
  });
  for (const o of jobs) o.isInstancedMesh ? splitInstanced(o, cell) : splitMesh(o, cell);
}
const key = (x, z, cell) => Math.floor(x / cell) + ',' + Math.floor(z / cell);
function copyFlags(a, b) { b.castShadow = a.castShadow; b.receiveShadow = a.receiveShadow; b.renderOrder = a.renderOrder; b.name = a.name; Object.assign(b.userData, a.userData); }
function splitMesh(o, cell) {
  const g = o.geometry;
  o.updateMatrix();
  if (!g.index || !o.matrix.equals(new THREE.Matrix4())) return;
  if (!g.boundingSphere) g.computeBoundingSphere();
  if (g.boundingSphere.radius < cell * .75) return;
  const idx = g.index.array, pos = g.attributes.position.array, buckets = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const k = key((pos[a] + pos[b] + pos[c]) / 3, (pos[a + 2] + pos[b + 2] + pos[c + 2]) / 3, cell);
    let arr = buckets.get(k); if (!arr) buckets.set(k, arr = []);
    arr.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  if (buckets.size < 2) return;
  const names = Object.keys(g.attributes);
  for (const tri of buckets.values()) {
    const remap = new Map(), out = {}, ni = new Array(tri.length);
    for (const n of names) out[n] = [];
    for (let i = 0; i < tri.length; i++) {
      const v = tri[i];
      let j = remap.get(v);
      if (j === undefined) {
        j = remap.size; remap.set(v, j);
        for (const n of names) { const A = g.attributes[n], s = A.itemSize; for (let q = 0; q < s; q++) out[n].push(A.array[v * s + q]); }
      }
      ni[i] = j;
    }
    const ng = new THREE.BufferGeometry();
    for (const n of names) { const A = g.attributes[n]; ng.setAttribute(n, new THREE.BufferAttribute(new A.array.constructor(out[n]), A.itemSize, A.normalized)); }
    ng.setIndex(ni); ng.computeBoundingSphere();
    const m = new THREE.Mesh(ng, o.material); copyFlags(o, m); o.parent.add(m);
  }
  o.parent.remove(o); g.dispose();
}
function splitInstanced(o, cell) {
  if (o.count < 24) return;
  const m = new THREE.Matrix4(), buckets = new Map();
  for (let i = 0; i < o.count; i++) {
    o.getMatrixAt(i, m);
    const k = key(m.elements[12], m.elements[14], cell);
    let arr = buckets.get(k); if (!arr) buckets.set(k, arr = []); arr.push(i);
  }
  if (buckets.size < 2) return;
  const c = new THREE.Color();
  for (const list of buckets.values()) {
    const im = new THREE.InstancedMesh(o.geometry, o.material, list.length);
    list.forEach((i, j) => { o.getMatrixAt(i, m); im.setMatrixAt(j, m); if (o.instanceColor) { o.getColorAt(i, c); im.setColorAt(j, c); } });
    im.position.copy(o.position); im.quaternion.copy(o.quaternion); im.scale.copy(o.scale);
    copyFlags(o, im); im.computeBoundingSphere(); o.parent.add(im);
  }
  o.parent.remove(o);
}

export function pointInPoly(x, z, p) {
  let c = false;
  for (let i = 0, j = p.length / 2 - 1; i < p.length / 2; j = i++) {
    const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
}

// apakah titik ini bagian dari peta yang boleh dijelajahi: lingkaran kawasan, ditambah jalur di sepanjang garis ext bila ada
export function inArea(area, x, z, m = 0) { return Math.hypot(x, z) < area.r - m || (!!area.ext && nearLine(area.ext.p, x, z).d < area.ext.w - m); }
function nearLine(p, x, z) {
  const o = { d: 1e9, x: 0, z: 0 };
  for (let i = 0; i < p.length - 2; i += 2) {
    const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / L)) : 0, X = p[i] + t * dx, Z = p[i + 1] + t * dz, d = Math.hypot(x - X, z - Z);
    if (d < o.d) { o.d = d; o.x = X; o.z = Z; }
  }
  return o;
}
// titik terdekat yang masih di dalam kawasan, atau null bila sudah di dalam
export function clampArea(area, x, z, m) {
  if (inArea(area, x, z, m)) return null;
  const d = Math.hypot(x, z), over = d - area.r + m, q = area.ext && nearLine(area.ext.p, x, z), w = q && area.ext.w - m;
  if (q && q.d - w < over) return [q.x + (x - q.x) * w / q.d, q.z + (z - q.z) * w / q.d];
  return [x * (area.r - m) / d, z * (area.r - m) / d];
}
