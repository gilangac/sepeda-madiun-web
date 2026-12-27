/* Perkiraan jalan di depan pemain: ikut bentuk jalan dari peta, lurus terus di persimpangan, belok kalau jalannya habis.
   Dipakai teman yang memimpin di depan supaya ikut tikungan, bukan garis lurus dari arah sepeda pemain. */

// apakah ada ruang untuk sepeda di titik ini (di peta, sebagian bangunan dan pagar menjorok ke badan jalan)
export function clearance(colliders, m = .9) {
  const memo = new Map();
  const test = (x, z) => {
    for (const c of colliders.near(x, z)) {
      if (c.circle) { if (Math.hypot(x - c.circle[0], z - c.circle[1]) < m + c.circle[2]) return false; continue; }
      const p = c.poly, n = p.length / 2; let inside = false;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = p[i * 2], zi = p[i * 2 + 1], dx = p[j * 2] - xi, dz = p[j * 2 + 1] - zi, L = dx * dx + dz * dz;
        if ((zi > z) !== (zi + dz > z) && x < dx * (z - zi) / dz + xi) inside = !inside;
        const t = L ? Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / L)) : 0; if (Math.hypot(x - xi - t * dx, z - zi - t * dz) < m) return false;
      }
      if (inside) return false;
    }
    return true;
  };
  return (x, z) => { const i = Math.round(x * 4), j = Math.round(z * 4), k = i * 100003 + j; let v = memo.get(k); if (v === undefined) { if (memo.size > 60000) memo.clear(); memo.set(k, v = test(i / 4, j / 4)); } return v; };
}

export function buildRoute(map, colliders) {
  const free = clearance(colliders);
  const N = new Map(), node = (x, z) => { const k = Math.round(x * 5) + ',' + Math.round(z * 5); if (!N.has(k)) N.set(k, { x, z, adj: [] }); return N.get(k); };
  const cell = 24, grid = new Map(), key = (i, j) => i * 100003 + j;
  for (const r of map.roads) {
    if (r.w < 2.4 || r.t === 'footway' || r.t === 'path') continue;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const a = node(r.p[i], r.p[i + 1]), b = node(r.p[i + 2], r.p[i + 3]); if (a === b) continue;
      a.adj.push({ n: b, r }); b.adj.push({ n: a, r });
      const s = { a, b, r }, m = r.w / 2 + 3;
      for (let u = Math.floor((Math.min(a.x, b.x) - m) / cell); u <= Math.floor((Math.max(a.x, b.x) + m) / cell); u++)
        for (let v = Math.floor((Math.min(a.z, b.z) - m) / cell); v <= Math.floor((Math.max(a.z, b.z) + m) / cell); v++) { const k = key(u, v); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(s); }
    }
  }
  let last = null;
  // di ujung jalan (sedang berbelok) belum ada ruas yang searah: pakai sisa jalur sebelumnya
  const rest = (x, z) => {
    if (!last) return null; const P = last.pts; let k = 0, bd = 4.5;
    for (let i = 0; i < P.length; i++) { const d = Math.hypot(P[i][0] - x, P[i][1] - z); if (d < bd) { bd = d; k = i; } }
    if (bd === 4.5 || k > P.length - 4) return last = null;
    const pts = [[x, z, 0]]; for (let i = k + 2; i < P.length; i++) { const a = pts[pts.length - 1], d = Math.hypot(P[i][0] - a[0], P[i][1] - a[1]); if (d > .3) pts.push([P[i][0], P[i][1], a[2] + d]); }
    return pts.length < 2 ? (last = null) : (last = { ...last, pts, dir: Math.atan2(z - pts[1][1], pts[1][0] - x) });
  };
  // hasil: { pts: [[x, z, jarak], …], dir: arah jalan (rad), right, left: ruang ke tepi jalan } atau null bila tidak di jalan
  const route = (x, z, h, len = 34) => {
    const c = Math.cos(h), s = -Math.sin(h); let best = null, bs = 1e9;
    for (const q of grid.get(key(Math.floor(x / cell), Math.floor(z / cell))) || []) {
      const dx = q.b.x - q.a.x, dz = q.b.z - q.a.z, L = Math.hypot(dx, dz), k = (dx * c + dz * s) / L; if (Math.abs(k) < .55) continue;
      const t = Math.max(0, Math.min(1, ((x - q.a.x) * dx + (z - q.a.z) * dz) / L / L)), px = q.a.x + dx * t, pz = q.a.z + dz * t, d = Math.hypot(x - px, z - pz);
      if (d > q.r.w / 2 + 2.5) continue; const score = d - q.r.w * .15 + (1 - Math.abs(k)) * 5; if (score < bs) { bs = score; best = { q, px, pz, fwd: k > 0, ux: dx / L * Math.sign(k), uz: dz / L * Math.sign(k) }; }
    }
    if (!best) return rest(x, z);
    const { q, px, pz, ux, uz } = best, l0 = -(x - px) * uz + (z - pz) * ux;      // geser pemain dari as jalan, + = kanan
    let from = best.fwd ? q.a : q.b, to = best.fwd ? q.b : q.a, r = q.r, cx = px, cz = pz, dx = ux, dz = uz, acc = 0;
    const raw = [];
    const put = (X, Z, w) => {
      const m = w / 2 - .6, want = Math.max(-m, Math.min(m, l0)); let l = want;
      for (let k = 0; k < 30; k++) { const c = want + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * .4; if (Math.abs(c) <= m && free(X - dz * c, Z + dx * c)) { l = c; break; } }
      raw.push([X, Z, dx, dz, want, l - want]);
    };
    for (let g = 0; g < 40 && acc < len; g++) {
      const L = Math.hypot(to.x - cx, to.z - cz);
      if (L > .01) { dx = (to.x - cx) / L; dz = (to.z - cz) / L; for (let u = 2; u < L; u += 2) put(cx + dx * u, cz + dz * u, r.w); put(to.x, to.z, r.w); acc += L; }
      let nx = null, nb = -.6; for (const e of to.adj) { if (e.n === from) continue; const M = Math.hypot(e.n.x - to.x, e.n.z - to.z), k = ((e.n.x - to.x) * dx + (e.n.z - to.z) * dz) / M + (e.r.n && e.r.n === r.n ? .25 : 0); if (k > nb) { nb = k; nx = e; } }
      if (!nx) break; cx = to.x; cz = to.z; from = to; to = nx.n; r = nx.r;
    }
    // geseran menghindari rintangan dilandaikan ke titik-titik di sekitarnya, titik yang menghindar sendiri tetap
    const P = [[x, z], ...raw.map((q, i) => {
      let g = 0; raw.forEach((o, k) => { const v = Math.abs(o[5]) - .5 * Math.abs(i - k); if (v > Math.abs(g)) g = Math.sign(o[5]) * v; });
      return [q[0] - q[3] * (q[4] + g), q[1] + q[2] * (q[4] + g)];
    })];
    // buang titik yang mundur, lalu hitung jarak kumulatif
    const out = [[x, z, 0]];
    for (let i = 1; i < P.length; i++) { const a = out[out.length - 1], d = Math.hypot(P[i][0] - a[0], P[i][1] - a[1]); if (d < .8 || (out.length < 3 && (P[i][0] - x) * ux + (P[i][1] - z) * uz < .8)) continue; out.push([P[i][0], P[i][1], a[2] + d]); }
    if (out.length < 2) return rest(x, z);
    return last = { pts: out, dir: Math.atan2(-uz, ux), right: q.r.w / 2 - l0 - .45, left: q.r.w / 2 + l0 - .45 };
  };
  route.free = free;
  return route;
}
