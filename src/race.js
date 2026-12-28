import * as THREE from 'three';
import { separate } from './group.js';

/* Balapan keliling alun-alun: lintasan dari peta (searah lalu lintas), gerbang, papan tikungan, hitung mundur, posisi, putaran, hasil dan rekor.
   Teman otomatis membalap dengan jalur dan laju sendiri. Main bareng: tuan ruang memulai lomba dan mengumpulkan waktu finis;
   tiap perangkat menghitung putaran pemainnya sendiri. */

const STEP = 2, KEY = 'madiun_balap';
// via: titik yang dilewati lintasan, jalan di antaranya dicari dari peta; oneway: hanya boleh searah lalu lintas; laps: pilihan putaran, yang pertama bawaan
const ROUTES = [
  { key: '', name: 'Alun-alun', oneway: true, laps: [2, 1, 3, 5], via: [[-88, 21], [-9, 91], [96, 40], [-1, -89]], info: 'Keliling alun-alun' },
  { key: 'p-', name: 'Panjang', laps: [1, 2, 3], via: [[-88, 21], [-1, -89], [154, -85], [314, -60], [289, 131], [219, 382], [149, 392], [156, 591], [-55, 594], [-216, 393], [-194, 211], [-59, 213], [16, 195], [12, 128], [-88, 83]],
    info: 'Lewat Semeru, Pahlawan, Batanghari, Citandui, Merpati, Kutilang, Nuri, Agus Salim' },
  // melewati simpang Tugu 0 km dua kali: pertama belok ke selatan (Whoosh, kereta Bogowonto), kedua ke utara menyusuri Jalan Pahlawan
  { key: 'l-', name: 'Landmark', laps: [1, 2, 3], via: [[-88, 21], [-9, 91], [78.7, 106.3], [260.8, 141.8], [285.4, 255.4], [54.3, 213], [16.4, 195], [12, 128], [77.2, 115.7], [260.8, 141.8], [334, -190], [364.6, -400], [386.9, -611], [68.2, -577.5], [76, -432.5], [97.4, -88.3], [-1, -89]],
    info: 'Masjid, Alun-alun, Tugu 0 km, Whoosh, kereta Bogowonto, lalu Jalan Pahlawan sampai gapura utara' },
];
const LEVELS = [['Santai', 6.7, 7.6], ['Seru', 8.3, 9.7], ['Ngebut', 9.9, 11.3]];   // laju teman (m/s) dari yang paling santai sampai paling semangat
const COUNT = 4.2;                                                  // detik dari garis start sampai mulai
const TAU = Math.PI * 2, ang = a => Math.atan2(Math.sin(a), Math.cos(a)), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const clock = s => { const c = Math.round(Math.max(0, s) * 100), m = Math.floor(c / 6000); return `${m}:${String(Math.floor(c / 100) % 60).padStart(2, '0')},${String(c % 100).padStart(2, '0')}`; };
const $ = id => document.getElementById(id);

/* ---------- lintasan ---------- */
function loop(map, { via: VIA, oneway }) {
  const N = new Map(), node = (x, z) => { const k = Math.round(x * 5) + ',' + Math.round(z * 5); if (!N.has(k)) N.set(k, { x, z, adj: [] }); return N.get(k); };
  for (const r of map.roads) {
    if (r.w < 5 || r.t === 'footway' || r.t === 'path') continue;
    for (let i = 0; i < r.p.length - 2; i += 2) { const a = node(r.p[i], r.p[i + 1]), b = node(r.p[i + 2], r.p[i + 3]); if (a === b) continue; a.adj.push({ n: b, w: r.w, n0: r.n }); if (!r.o || !oneway) b.adj.push({ n: a, w: r.w, n0: r.n }); }
  }
  const all = [...N.values()].filter(n => n.adj.length), D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const via = VIA.map(([x, z]) => all.reduce((m, n) => D(n, { x, z }) < D(m, { x, z }) ? n : m)), out = [];
  via.forEach((from, k) => {
    const to = via[(k + 1) % via.length], dist = new Map([[from, 0]]), prev = new Map(), open = new Set([from]);
    while (open.size) {
      let u = null; for (const q of open) if (!u || dist.get(q) < dist.get(u)) u = q; open.delete(u); if (u === to) break;
      for (const e of u.adj) { const d = dist.get(u) + D(u, e.n); if (d < (dist.get(e.n) ?? 1e9)) { dist.set(e.n, d); prev.set(e.n, { u, w: e.w, name: e.n0 }); open.add(e.n); } }
    }
    const leg = []; for (let n = to; n !== from;) { const p = prev.get(n); if (!p) throw new Error('lintasan terputus'); leg.unshift({ x: n.x, z: n.z, w: p.w, name: p.name }); n = p.u; }
    out.push(...leg);
  });
  return out;
}

export function buildCourse(map, world, route = ROUTES[0]) {
  const raw = loop(map, route), VIA = route.via, pts = []; let left = 0;
  // titik tiap 2 m, lalu sudutnya dibulatkan
  for (let i = 0; i < raw.length; i++) {
    const a = raw[i], b = raw[(i + 1) % raw.length], L = Math.hypot(b.x - a.x, b.z - a.z); let u = left;
    for (; u < L; u += STEP) pts.push({ x: a.x + (b.x - a.x) * u / L, z: a.z + (b.z - a.z) * u / L, w: b.w, name: b.name });
    left = u - L;
  }
  const n = pts.length, at = i => pts[(i % n + n) % n];
  for (let k = 0; k < 14; k++) { const q = pts.map((p, i) => [(at(i - 1).x + 2 * p.x + at(i + 1).x) / 4, (at(i - 1).z + 2 * p.z + at(i + 1).z) / 4]); q.forEach(([x, z], i) => { pts[i].x = x; pts[i].z = z; }); }
  // ruang ke kiri (lo) dan kanan (hi) dari garis tengah yang masih badan jalan dan bebas rintangan
  const ok = (p, l) => { const x = p.x - p.uz * l, z = p.z + p.ux * l; return world.route.free(x, z) && world.roadDist(x, z) < -.55; };
  pts.forEach((p, i) => { const a = at(i - 1), b = at(i + 1), L = Math.hypot(b.x - a.x, b.z - a.z); p.ux = (b.x - a.x) / L; p.uz = (b.z - a.z) / L; });
  // celah-celah bebas di tiap titik; dipilih rangkaian yang paling lega dan tidak melompati pulau atau median di tengah jalan
  const gaps = pts.map(p => {
    const m = Math.floor(p.w / .6), g = []; let a = null; for (let k = -m; k <= m + 1; k++) { const l = k * .3, y = k <= m && ok(p, l); if (y && a === null) a = l; if (!y && a !== null) { if (l - .3 - a > .8) g.push([a, l - .3]); a = null; } }
    if (!g.length) { let c = 0; for (let k = 1; k < 30 && !ok(p, c); k++) c = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * .3; g.push([c, c]); } return g;
  });
  { const i0 = Math.max(0, gaps.findIndex(g => g.length === 1)); let S = gaps[i0].map(() => 0); const from = [];
    for (let k = 1; k < n; k++) { const G = gaps[(i0 + k) % n], B = gaps[(i0 + k - 1) % n]; const F = [], T = G.map(([a, b], q) => { let m = -1e9; B.forEach(([c, d], e) => { const v = S[e] + (Math.min(b, d) - Math.max(a, c) < .8 ? -80 : 0); if (v > m) { m = v; F[q] = e; } }); return m + Math.min(5, b - a); }); from[k] = F; S = T; }
    let q = S.indexOf(Math.max(...S)); for (let k = n - 1; k >= 0; k--) { const p = pts[(i0 + k) % n]; [p.lo, p.hi] = gaps[(i0 + k) % n][q]; p.l = (p.lo + p.hi) / 2; if (k) q = from[k][q]; } }
  // benda keras (tugu, median, pulau) dijauhi lebih lebar daripada bibir jalan, supaya yang memotong tikungan tidak menyerempet
  const hard = (p, l) => world.roadDist(p.x - p.uz * l, p.z + p.ux * l) < -.55;
  for (const p of pts) { const m = clamp((p.hi - p.lo - 3) / 2, 0, .8), a = hard(p, p.lo - .3), b = hard(p, p.hi + .3); if (a) p.lo += m; if (b) p.hi -= m; p.l = (p.lo + p.hi) / 2; }
  // jalur balap: ditarik lurus dulu, lalu dilenturkan seperti bilah kayu supaya tikungannya selebar mungkin (luar, dalam, luar)
  const X = p => p.x - p.uz * p.l, Z = p => p.z + p.ux * p.l;
  for (let k = 0; k < 1100; k++) for (let i = 0; i < n; i++) {
    const p = pts[i], a = at(i - 1), b = at(i + 1), c = at(i - 2), e = at(i + 2), f = k < 150;
    const mx = (f ? (X(a) + X(b)) / 2 : (4 * (X(a) + X(b)) - X(c) - X(e)) / 6) - p.x, mz = (f ? (Z(a) + Z(b)) / 2 : (4 * (Z(a) + Z(b)) - Z(c) - Z(e)) / 6) - p.z;
    p.l += (clamp(-mx * p.uz + mz * p.ux, p.lo + .25, Math.max(p.lo + .25, p.hi - .25)) - p.l) * .9;
  }
  // laju aman di tiap titik: dibatasi tikungan, lalu jarak pengereman sebelum tikungan
  pts.forEach((p, i) => {
    const a = at(i - 3), b = at(i + 3), h1 = Math.atan2(Z(p) - Z(a), X(p) - X(a)), h2 = Math.atan2(Z(b) - Z(p), X(b) - X(p)), d = Math.hypot(X(b) - X(a), Z(b) - Z(a)) / 2;
    p.v = Math.sqrt(5.6 / Math.max(.02, Math.abs(ang(h2 - h1)) / d));
  });
  for (let k = 0; k < 2 * n; k++) { const i = (2 * n - 1 - k) % n; pts[i].v = Math.min(pts[i].v, Math.sqrt(at(i + 1).v ** 2 + 2 * 3 * STEP)); }
  // garis start: ruas lurus dekat titik kumpul yang tiang gerbangnya tidak kena pohon atau pagar
  const near = i => Math.hypot(at(i).x - VIA[0][0], at(i).z - VIA[0][1]), side = p => p.w / 2 + .75, clear = p => [-1, 1].every(s => world.route.free(p.x - p.uz * side(p) * s, p.z + p.ux * side(p) * s));
  let s0 = 0, bs = 1e9; for (let i = 0; i < n; i++) { const c = near(i) + (clear(at(i)) ? 0 : 60); if (c < bs) { bs = c; s0 = i; } }
  const P = pts.map((_, i) => at(i + s0));
  // jarak kumulatif sebenarnya (sudut yang dibulatkan sedikit lebih pendek dari 2 m)
  let s = 0; P.forEach((p, i) => { p.s = s; const b = P[(i + 1) % n]; s += p.len = Math.hypot(b.x - p.x, b.z - p.z); });
  const C = { P, n, L: s };
  // tikungan tajam: i = puncaknya, t = besar belokan (+ kiri), name = jalan sesudahnya
  const bend = i => { const a = P[(i - 6 + n) % n], b = P[(i + 6) % n]; return ang(Math.atan2(b.uz, b.ux) - Math.atan2(a.uz, a.ux)); }, T = P.map((_, i) => Math.abs(bend(i)));
  C.turns = []; for (let i = 0; i < n; i++) if (T[i] > .6 && !Array.from({ length: 17 }, (_, k) => T[(i + k - 8 + n) % n]).some((v, k) => v > T[i] || (v === T[i] && k < 8))) C.turns.push({ i, s: P[i].s, t: -bend(i), name: P[(i + 9) % n].name });
  C.i = d => { d = (d % s + s) % s; let a = 0, b = n - 1; while (a < b) { const m = (a + b + 1) >> 1; if (P[m].s <= d) a = m; else b = m - 1; } return a; };
  // titik di jarak d, bergeser l dari garis tengah (tanpa l: jalur balap)
  C.at = (d, dev = 0, l = null) => {
    const i = C.i(d), p = P[i], q = P[(i + 1) % n], k = clamp(((d % s + s) % s - p.s) / p.len, 0, 1), m = (a, b) => a + (b - a) * k;
    const ux = m(p.ux, q.ux), uz = m(p.uz, q.uz), o = l ?? clamp(m(p.l, q.l) + dev, m(p.lo, q.lo), m(p.hi, q.hi));
    return { x: m(p.x, q.x) - uz * o, z: m(p.z, q.z) + ux * o, h: Math.atan2(-uz, ux), v: p.v, l: o, line: m(p.l, q.l), lo: m(p.lo, q.lo), hi: m(p.hi, q.hi), w: p.w };
  };
  return C;
}

// perbarui jarak tempuh p.d dari letak sepeda; hanya bergerak lewat lintasan, jadi memotong lewat alun-alun tidak dihitung
export function track(C, p, x, z, span = 13) {
  const i0 = C.i(p.d); let bd = 1e9, bs = 0, bl = 0, bi = 0;
  for (let k = -span; k <= span; k++) {
    const i = ((i0 + k) % C.n + C.n) % C.n, a = C.P[i], b = C.P[(i + 1) % C.n], dx = b.x - a.x, dz = b.z - a.z, t = clamp(((x - a.x) * dx + (z - a.z) * dz) / (a.len * a.len), 0, 1), ex = x - a.x - dx * t, ez = z - a.z - dz * t, d = Math.hypot(ex, ez);
    if (d < bd) { bd = d; bs = a.s + t * a.len; bl = (-ex * dz + ez * dx) / a.len; bi = i; }
  }
  if (bd > C.P[bi].w / 2 + 5) return false;
  let g = bs - ((p.d % C.L) + C.L) % C.L; g -= Math.round(g / C.L) * C.L; p.d += g; p.l = bl; p.i = bi; return true;
}

/* ---------- gerbang dan papan ---------- */
function paint(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; f(c.getContext('2d')); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
function buildProps(C, world) {
  const G = new THREE.Group(), own = [], keep = o => (own.push(o), o), M = o => keep(new THREE.MeshStandardMaterial({ roughness: .62, ...o }));
  const p = C.P[0], h = Math.atan2(-p.uz, p.ux), W = p.w + 1.5, gate = new THREE.Group(); gate.position.set(p.x, 0, p.z); gate.rotation.y = h; G.add(gate);
  const add = (geo, mat, x, y, z, to = gate) => { const m = new THREE.Mesh(keep(geo), mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; to.add(m); return m; };
  const red = M({ color: '#c8202b' }), white = M({ color: '#f2f0ea' });
  for (const s of [-1, 1]) {
    for (let k = 0; k < 5; k++) add(new THREE.CylinderGeometry(.36, .36, 1, 18), k % 2 ? white : red, 0, .5 + k, s * W / 2);
    add(new THREE.CylinderGeometry(.55, .6, .22, 18), M({ color: '#2b2d31' }), 0, .11, s * W / 2);
  }
  const text = keep(paint(1024, 128, g => {
    g.fillStyle = '#c8202b'; g.fillRect(0, 0, 1024, 128); g.fillStyle = '#111'; for (const x of [0, 928]) for (let i = 0; i < 6; i++) for (let j = 0; j < 8; j++) { g.fillStyle = (i + j) % 2 ? '#fff' : '#111'; g.fillRect(x + i * 16, j * 16, 16, 16); }
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 62px system-ui,-apple-system,Segoe UI,sans-serif'; g.fillText('BALAPAN ALUN-ALUN MADIUN', 512, 68, 800);
  })), face = M({ map: text });
  add(new THREE.BoxGeometry(.55, 1.25, W + .72), [face, face, red, red, red, red], 0, 5.3, 0);
  const cells = Math.round(p.w * 2), chk = keep(paint(64, cells * 16, g => { for (let i = 0; i < 4; i++) for (let j = 0; j < cells; j++) { g.fillStyle = (i + j) % 2 ? '#f4f4f0' : '#17181a'; g.fillRect(i * 16, j * 16, 16, 16); } })); chk.magFilter = THREE.NearestFilter;
  const line = add(new THREE.PlaneGeometry(2, p.w - .3), M({ map: chk, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 0, .062, 0); line.rotation.x = -Math.PI / 2; line.castShadow = false;
  // papan panah di sisi luar tiap tikungan tajam
  const chev = dir => M({ map: keep(paint(256, 128, g => {
    g.fillStyle = '#f6f4ee'; g.fillRect(0, 0, 256, 128); g.strokeStyle = '#c8202b'; g.lineWidth = 26; g.lineJoin = 'miter';
    for (const x of [64, 134, 204]) { const s = dir > 0 ? -24 : 24; g.beginPath(); g.moveTo(x - s, 14); g.lineTo(x + s, 64); g.lineTo(x - s, 114); g.stroke(); }
  })) }), at = { 1: [], '-1': [] }, twin = [];
  for (const { i, t } of C.turns) {
    // simpang yang dilewati dua kali: papannya hanya muncul menjelang tikungannya sendiri
    const out = Math.sign(t), eye = C.P[(i - 12 + C.n) % C.n], o = C.P[i], own2 = C.P.some((q, k) => { const d = Math.abs(k - i); return Math.min(d, C.n - d) > 40 && Math.hypot(q.x - o.x, q.z - o.z) < 14; }), put = own2 ? [] : at[out]; if (own2) twin.push({ out, put, s: o.s });
    for (const k of [-3, 0, 3]) {
      const q = C.P[(i + k + C.n) % C.n]; let l = q.w / 2 + 1; const pos = () => [q.x - q.uz * l * out, q.z + q.ux * l * out];
      while (l < q.w / 2 + 9 && !(world.route.free(...pos()) && world.roadDist(...pos()) > .3)) l += .4; if (l >= q.w / 2 + 9) l = q.w / 2 + 1.5; if (!world.route.free(...pos())) continue;
      const [x, z] = pos(); put.push(new THREE.Matrix4().makeRotationY(Math.atan2(eye.x - x, eye.z - z)).setPosition(x, 0, z));
    }
  }
  const many = (geo, mat, list, to = G) => { if (!list.length) return; const m = new THREE.InstancedMesh(keep(geo), mat, list.length); list.forEach((q, i) => m.setMatrixAt(i, q)); m.castShadow = m.receiveShadow = true; m.computeBoundingSphere(); own.push(m); to.add(m); };
  const poles = (list, g) => { for (const x of [-.7, .7]) many(new THREE.BoxGeometry(.06, .75, .06).translate(x, .37, -.02), white, list, g); };
  for (const q of twin) { q.g = new THREE.Group(); G.add(q.g); many(new THREE.BoxGeometry(1.8, .9, .05).translate(0, 1.15, 0), chev(q.out), q.put, q.g); poles(q.put, q.g); }
  const show = d => { for (const q of twin) { const a = ((q.s - d) % C.L + C.L) % C.L; q.g.visible = a < 170 || a > C.L - 25; } }; show(0);
  for (const d of [1, -1]) many(new THREE.BoxGeometry(1.8, .9, .05).translate(0, 1.15, 0), chev(d), at[d]);
  poles([...at[1], ...at[-1]]);
  return { G, show, free: () => own.forEach(o => o.dispose()) };
}

/* ---------- lomba ---------- */
export class Race {
  // g: jembatan ke main.js (lihat pemakaiannya di sana)
  constructor(g) {
    this.g = g; this.state = 'off'; this.parts = new Map(); this.C = null; this.courses = []; this.gone = new Set(); this.pick = { n: 2, lv: 1, rt: 0 }; this.best = {};
    try { const s = JSON.parse(localStorage.getItem(KEY)) || {}; Object.assign(this.best, s.best); Object.assign(this.pick, s.pick); } catch (_) {}
    this.pick.n = clamp(this.pick.n | 0, 1, 5); this.pick.lv = clamp(this.pick.lv | 0, 0, 2); this.pick.rt = clamp(this.pick.rt | 0, 0, ROUTES.length - 1);
    $('bRace').onclick = () => { $('bRace').blur(); this.toggle(); }; $('raceHint').onclick = () => this.back();
  }
  get on() { return this.state !== 'off'; }
  done(id) { return this.on && this.parts.get(id)?.fin != null; }
  get locked() { return this.state === 'wait'; }
  course(k) { return this.courses[k] = this.courses[k] || buildCourse(this.g.map, this.g.world, ROUTES[k]); }
  get net() { const r = this.g.room(); return r?.inside ? r.net : null; }
  get myId() { return this.net ? this.net.id : 'p0'; }
  get me() { return this.parts.get(this.meId); }
  save() { try { localStorage.setItem(KEY, JSON.stringify({ best: this.best, pick: this.pick })); } catch (_) {} }

  toggle() {
    if (this.on) { if (this.net && !this.net.host) { this.gone.add(this.id); this.stop(); this.g.toast('Kamu keluar dari lomba.', 2500); } else this.stop(true); return; }
    if ($('raceBox').classList.contains('open')) return this.close();
    this.setup();
  }
  close() { $('raceBox').classList.remove('open'); this.panel = null; if (this.on && this.me?.fin != null) this.closed = true; }

  // tuan ruang atau main sendiri memulai lomba
  start() {
    if (this.net && !this.net.host) return;
    const room = this.g.room(), bots = this.g.buddies().map(b => 'b:' + b.name), men = this.net ? room.players.filter(q => q.id === this.net.id || room.remotes.get(q.id)?.ready).map(q => q.id) : ['p0'];
    this.save(); this.begin({ id: Math.floor(Math.random() * 1e9), n: this.pick.n, lv: this.pick.lv, rt: this.pick.rt, g: [...bots, ...men], left: COUNT });
    this.shout();
  }
  shout() { this.net?.race({ a: 's', id: this.id, left: -this.t, n: this.n, lv: this.lv, rt: this.rt, g: this.grid }); }

  begin({ id, n, lv, rt, g, left }) {
    if (this.on) this.stop(); this.rt = rt; this.key = ROUTES[rt].key; const at = performance.now(), C = this.C = this.course(rt); left -= (performance.now() - at) / 1000;   // lintasan dihitung sekali, bisa makan waktu di HP
    this.id = id; this.n = n; this.lv = lv; this.grid = g; this.t = -left; this.t0 = performance.now() + left * 1000; this.state = 'wait'; this.beep = Math.ceil(left); this.closed = false; this.sendT = 0; this.offT = this.wrongT = 0; this.lapT = 0; this.meId = this.myId; this.parts.clear();
    const list = new Map((this.net?.list || []).map(q => [q.id, q]));
    g.forEach((pid, k) => {
      const row = Math.floor(k / 3), d = -2.2 - row * 2.7 - (k % 3) * .75, bot = pid.startsWith('b:'), me = pid === this.meId;
      const buddy = bot && !(this.net && !this.net.host) ? this.g.buddies().find(b => 'b:' + b.name === pid) : null, l = (k % 3 - 1) * 1.7;
      const p = { id: pid, me, bot, buddy, d, l, i: C.i(d), fin: null, dev: 0, stuck: 0, name: me ? (this.net ? this.g.room().me().n : this.g.name()) : bot ? pid.slice(2) : list.get(pid)?.n || 'Pemain' };
      const q = C.at(d, 0, l); if (me) this.g.put(q.x, q.z, q.h);
      if (buddy) { buddy.place(q.x, q.z, q.h); buddy.hopQ.length = 0; const s = LEVELS[lv]; p.top = s[1] + (s[2] - s[1]) * clamp((buddy.zeal - .35) / .65 * .75 + Math.random() * .25, 0, 1); p.wait = .1 + Math.random() * .35; p.dev = l - q.line; }
      this.parts.set(pid, p);
    });
    this.props = buildProps(C, this.g.world); this.g.scene.add(this.props.G);
    document.body.classList.add('race'); document.body.classList.remove('menu'); $('raceBox').classList.remove('open'); this.panel = null; $('help').classList.add('hide'); $('bRace').textContent = 'Berhenti balapan'; $('bRace').classList.add('on');
    this.g.closed(true); this.hud();
  }

  stop(tell = false) {
    if (!this.on) return; if (tell && this.net?.host) this.net.race({ a: 'x', id: this.id });
    this.state = 'off'; this.g.scene.remove(this.props.G); this.props.free(); this.props = null;
    document.body.classList.remove('race', 'lost'); $('count').textContent = ''; $('raceHint').style.display = 'none'; $('bRace').textContent = 'Balapan'; $('bRace').classList.remove('on');
    if (this.panel === 'hasil') this.results();
    this.g.closed(false);
  }

  // pesan dari pemain lain; from = pengirim (di tuan ruang), kosong = dari tuan ruang
  hear(m, from) {
    if (!m || !Number.isFinite(m.id)) return;
    if (from) {
      const p = this.on && m.id === this.id && this.parts.get(from);
      if (p && m.a === 'f' && Number.isFinite(m.s)) { if (p.fin == null && this.t > 0) { p.fin = clamp(m.s, Math.max(1, this.t - 4), this.t); if (this.panel === 'hasil') this.results(); } this.tellResults(); }
      return;
    }
    if (m.a === 's' && Array.isArray(m.g) && Number.isFinite(m.left)) {
      const T = performance.now() + m.left * 1000;
      if (this.on && m.id === this.id) { if (T < this.t0) this.t0 = T; return; }
      const g = m.g.filter(q => typeof q === 'string').slice(0, 20); if (this.gone.has(m.id) || !g.includes(this.myId) || m.left > 10 || m.left < -6) return;
      this.begin({ id: m.id, n: clamp(m.n | 0, 1, 5), lv: clamp(m.lv | 0, 0, 2), rt: clamp(m.rt | 0, 0, ROUTES.length - 1), g, left: m.left });
    } else if (m.a === 'r' && m.f && this.on && m.id === this.id) {
      for (const k in m.f) { const p = this.parts.get(k); if (p && Number.isFinite(m.f[k])) { p.fin = m.f[k]; if (p.me) p.sure = true; } } if (this.panel === 'hasil') this.results();
    } else if (m.a === 'x' && this.on && m.id === this.id) { this.gone.add(m.id); if (this.me?.fin == null) this.g.toast('Lomba dihentikan tuan ruang.', 3000); this.stop(); }
  }
  tellResults() { if (this.net?.host) this.net.race({ a: 'r', id: this.id, f: Object.fromEntries([...this.parts.values()].filter(p => p.fin != null).map(p => [p.id, Math.round(p.fin * 1000) / 1000])) }); }

  // sepeda peserta di perangkat ini
  rideOf(p) { return p.me ? this.g.ride() : p.buddy ? p.buddy.ride : this.g.room()?.remotes.get(p.id)?.ride; }
  order() { return [...this.parts.values()].sort((a, b) => (a.fin ?? 1e9) - (b.fin ?? 1e9) || b.d - a.d); }

  // kembali ke lintasan di titik terakhir yang dihitung
  back() { const p = this.me; if (!p || this.state !== 'go') return; const q = this.C.at(p.d); this.g.put(q.x, q.z, q.h); this.offT = this.wrongT = 0; }

  step(dt) {
    if (!this.on) return; const C = this.C, net = this.net, me = this.me;
    this.t = net ? (performance.now() - this.t0) / 1000 : this.t + dt;
    if (this.state === 'wait') {
      const k = Math.ceil(-this.t); if (k !== this.beep) { this.beep = k; if (k > 0 && k <= 3) { this.say(k); this.g.audio.bell(1250, 1); } }
      if (this.t >= 0) { this.state = 'go'; this.say('MULAI!', 1); this.g.audio.bell(2500, 1); }
    }
    for (const p of this.parts.values()) {
      const r = this.rideOf(p); if (!r) { p.left = true; continue; } p.left = false; const was = p.d, ok = track(C, p, r.x, r.z, p.me || p.buddy ? 13 : 30);
      if (!ok && !p.me) {                                                // pemain lain sempat tidak terlihat: cari lagi di seluruh lintasan
        if ((p.lost = (p.lost || 0) + dt) > 2) { const q = { d: p.d }; if (track(C, q, r.x, r.z, Math.min(150, C.n >> 1)) || track(C, q, r.x, r.z, C.n >> 1)) p.d = q.d; p.lost = 0; }
      } else p.lost = 0;
      if (this.state !== 'go') continue;
      if ((p.me || p.buddy) && p.fin == null && p.d >= this.n * C.L) { p.fin = this.t - (p.d - this.n * C.L) / Math.max(1, r.v); this.finish(p); }
      if (p.me && p.fin == null) {
        const a = Math.floor(was / C.L), b = Math.floor(p.d / C.L); if (b > a && b > (p.lap || 0)) { p.lap = b; this.lap(this.t - this.lapT); this.lapT = this.t; }
        const q = C.P[p.i], face = Math.cos(r.h) * q.ux - Math.sin(r.h) * q.uz;
        this.offT = ok ? 0 : this.offT + dt; this.wrongT = ok && face < -.35 && r.v > 1 ? this.wrongT + dt : Math.max(0, this.wrongT - dt * 3);
      }
    }
    // kabari pemain lain
    if (net && (this.sendT -= dt) <= 0) {
      this.sendT = net.host ? .5 : 1;
      if (net.host) { if (this.t < 3) this.shout(); else if ((this.tick = (this.tick || 0) + 1) % 4 === 0) this.tellResults(); }
      else if (me?.fin != null && !me.sure) net.race({ a: 'f', id: this.id, s: me.fin });
    }
    if (this.closed && (!net || net.host) && ![...this.parts.values()].some(p => !p.bot && p.fin == null && !p.left)) this.stop(true);
    if ((this.hudT = (this.hudT || 0) - dt) <= 0) { this.hudT = .1; this.hud(); if (me) this.props?.show(me.d); }
  }

  lap(s) {
    const k = this.key + 'lap', rec = !(this.best[k] <= s); if (rec) { this.best[k] = s; this.save(); }
    if (this.me.lap < this.n) this.g.toast(`Putaran ${this.me.lap}: ${clock(s)}${rec ? ' · putaran tercepat!' : ''}`, 3000);
  }
  finish(p) {
    this.tellResults(); const place = this.order().indexOf(p) + 1;
    if (p.buddy) { if (place === 1) p.buddy.whT = 2.2; if (this.panel === 'hasil') this.results(); return; }
    this.lap(p.fin - this.lapT); const k = this.key + 't' + this.n; this.rec = !(this.best[k] <= p.fin); if (this.rec) { this.best[k] = p.fin; this.save(); }
    this.say(place === 1 && this.parts.size > 1 ? 'JUARA 1!' : 'FINIS!', 2.2); this.g.audio.bell(2500, 1); setTimeout(() => this.g.audio.bell(3000, .8), 220);
    const id = this.id; setTimeout(() => { if (this.on && this.id === id && !this.closed) this.results(true); }, 2200);
  }
  say(text, hold = .9) { const e = $('count'); e.textContent = text; e.classList.remove('pop'); void e.offsetWidth; e.classList.add('pop'); clearTimeout(this.sayT); this.sayT = setTimeout(() => { e.textContent = ''; }, hold * 1000); }

  /* ---------- teman membalap ---------- */
  bots(dt, colliders, radius, cam) {
    const C = this.C, ride = this.g.ride(), all = [...this.parts.values()], men = all.filter(p => !p.bot && !p.left), lead = men.length ? Math.max(...men.map(p => p.d)) : 0, end = this.n * C.L, order = this.order();
    for (const p of all) {
      const b = p.buddy; if (!b) continue; const r = b.ride; b.near = Math.hypot(r.x - cam.x, r.z - cam.z) < 14;
      r.ground(dt, colliders.bumps); if (r.walk) r.walk = false;
      if (r.falling) { r.stepRush(dt, 0); b.pedal = false; b.whT = 0; b.sync(dt, r.stepFall(dt, colliders, radius).wheelW); continue; }
      if (r.v > 3 && !r.hopping) for (const o of colliders.bumps || []) {   // polisi tidur dilompati
        const dx = o.x - r.x, dz = o.z - r.z, a = dx * Math.cos(r.h) - dz * Math.sin(r.h);
        if (a > 0 && a < r.v * .38 && Math.hypot(dx, dz) < o.hw + 4 && b.bumpSeen !== o) { b.bumpSeen = o; r.hop(1); }
      }
      b.whT = Math.max(0, b.whT - dt); r.stepHop(dt, b.whT > 0);
      const go = this.state === 'go' && this.t > p.wait, done = p.fin != null, q = C.at(p.d);
      let vd = 0;
      if (go && !done) {
        const surge = Math.sin(this.t * .21 + b.phase) * .03 + (end - p.d < 150 ? .04 : 0);
        vd = Math.min(p.top * (1 + surge - clamp((p.d - lead) / 60, -1, 1) * .07), q.v * (.93 + this.lv * .05));
      } else if (done) { const stop = end + 34 - order.indexOf(p) * 3.2; vd = Math.min(Math.sqrt(2 * 1.6 * Math.max(0, stop - p.d)), 6); if (vd < .4) vd = 0; }
      // ada yang lebih lambat di depan: pilih sisi yang longgar; tidak ada: kembali ke jalur balap
      let dev = done ? q.lo + .5 - q.line : 0;
      if (go && !done) for (const o of all) {
        if (o === p || o.left) continue; const e = this.rideOf(o), gap = o.d - p.d; if (gap < -.6 || gap > 3 + Math.max(0, r.v - e.v) * 2.4) continue;
        if (Math.abs(o.l - (q.line + dev)) > 1.15 && Math.abs(o.l - p.l) > 1.0) continue;
        const L = o.l - 1.35, R = o.l + 1.35, okL = L > q.lo, okR = R < q.hi, side = okL && okR ? (Math.abs(L - p.l) < Math.abs(R - p.l) ? L : R) : okL ? L : okR ? R : p.l; dev = side - q.line;
        if (gap > .4 && gap < 2.1 && Math.abs(o.l - p.l) < .75) vd = Math.min(vd, e.v * (gap < 1.2 ? .7 : .97));
      }
      p.dev += clamp(dev - p.dev, -1.7 * dt, 1.7 * dt);
      for (const o of all) { const e = o !== p && !o.left && this.rideOf(o); if (e && e.falling && o.d > p.d && o.d - p.d < 1.6 + r.v * r.v / 11 && Math.abs(o.l - p.l) < .9) vd = Math.min(vd, 1); }
      const Ld = Math.max(2.4, r.v * .75), A = C.at(p.d + Ld, p.dev), fx = Math.cos(r.h), fz = -Math.sin(r.h), lx = A.x - r.x, lz = A.z - r.z, alpha = Math.atan2(fz * lx - fx * lz, fx * lx + fz * lz);
      if (Math.abs(alpha) > .9) vd = Math.min(vd, 2.5);
      const a = r.air ? 0 : vd > r.v ? Math.min(.5 + 2.1 * Math.max(0, 1 - r.v / 9.5), (vd - r.v) * 2) : Math.max(-6, (vd - r.v) * 6);
      b.pedal = go && a > -.4 && vd > .5; r.v = Math.max(0, r.v + a * dt);
      r.stepRush(dt, b.pedal && b.whT <= 0 && !done && (this.t < 5 || end - p.d < 150 || vd - r.v > 1) ? .85 : 0);
      b.roll(dt, alpha, Math.max(Ld, Math.hypot(lx, lz)), colliders, radius);
      // tersangkut: letakkan lagi di jalur balap
      p.stuck = go && !done && r.v < .6 ? p.stuck + dt : 0; if (p.stuck > 4 || Math.hypot(r.x - q.x, r.z - q.z) > 14) { b.place(q.x, q.z, q.h); p.dev = 0; p.stuck = 0; }
    }
    separate(ride, all.filter(p => p.buddy).map(p => p.buddy));
  }

  /* ---------- layar ---------- */
  hud() {
    const me = this.me; if (!me) return; const o = this.order(), k = o.indexOf(me), C = this.C, up = o[k - 1], dn = o[k + 1], gap = (a, b) => Math.max(0, Math.round(a.d - b.d)) + ' m';
    $('rPos').textContent = `${k + 1}/${o.length}`; $('rLap').textContent = me.fin != null ? 'Finis' : `Putaran ${clamp(Math.floor(me.d / C.L) + 1, 1, this.n)}/${this.n}`;
    $('rTime').textContent = clock(me.fin ?? Math.max(0, this.t));
    const turn = me.fin == null && this.state === 'go' && C.turns.map(t => ({ t, a: (((t.s - me.d) % C.L) + C.L) % C.L })).filter(q => q.a > 4 && q.a < 90).sort((a, b) => a.a - b.a)[0];
    $('rGap').classList.toggle('turn', !!turn);
    $('rGap').textContent = turn ? `${turn.t.t > 0 ? '← Kiri' : '→ Kanan'} ${Math.round(turn.a / 5) * 5} m${turn.t.name ? ' · ' + turn.t.name.replace('Kyai Haji ', '').replace('Panglima Besar ', '') : ''}` : me.fin != null || this.state !== 'go' ? '' : up && up.fin == null ? `${up.name} ${gap(up, me)} di depan` : dn && dn.fin == null && k === 0 ? `${dn.name} ${gap(me, dn)} di belakang` : '';
    this.board(o, k);
    const off = this.offT > 1.2, bad = this.wrongT > .7, h = $('raceHint'), show = this.state === 'go' && me.fin == null && (off || bad); h.style.display = show ? '' : 'none'; document.body.classList.toggle('lost', show);
    h.textContent = (off ? 'Keluar lintasan' : 'Salah arah') + (this.g.hp ? ' · ketuk untuk kembali' : ' · tekan R untuk kembali');
  }
  // papan urutan: paling banyak 5 baris; pemimpin dan pemain ini selalu tampil
  board(o, k) {
    const B = $('raceBoard'), MAX = 5, C = this.C, from = clamp(k - 2, 1, Math.max(1, o.length - MAX + 1)), show = o.length <= MAX ? o : [o[0], ...o.slice(from, from + MAX - 1)], lead = o[0];
    while (B.children.length < show.length) { const li = this.el('li'); li.append(this.el('span', '', 'no'), this.el('span', '', 'who'), this.el('span', '', 'tm')); B.append(li); }
    while (B.children.length > show.length) B.lastChild.remove();
    show.forEach((p, i) => {
      const li = B.children[i], [no, who, tm] = li.children, put = (e, t) => { if (e.textContent !== t) e.textContent = t; };
      li.className = p.me ? 'me' : ''; put(no, String(o.indexOf(p) + 1)); put(who, p.name);
      put(tm, p.fin != null ? (p === lead ? clock(p.fin) : '+' + (p.fin - lead.fin).toFixed(1).replace('.', ',') + ' dtk') : p.left ? 'keluar' : p === lead ? `Ptr ${clamp(Math.floor(p.d / C.L) + 1, 1, this.n)}` : `+${Math.round(Math.max(0, Math.min(lead.d, this.n * C.L) - p.d))} m`);
    });
  }
  drawMap(g, x, z, MS, sc) {
    if (!this.on) return; const P = this.C.P; g.beginPath(); P.forEach((p, i) => g[i ? 'lineTo' : 'moveTo']((p.x - x) * MS, (p.z - z) * MS)); g.closePath(); g.strokeStyle = '#ff5a4d'; g.lineWidth = 4 / sc; g.lineJoin = 'round'; g.stroke();
    const a = P[0], w = a.w / 2 + 3; g.beginPath(); g.moveTo((a.x - a.uz * w - x) * MS, (a.z + a.ux * w - z) * MS); g.lineTo((a.x + a.uz * w - x) * MS, (a.z - a.ux * w - z) * MS); g.strokeStyle = '#fff'; g.lineWidth = 5 / sc; g.stroke();
  }

  /* ---------- panel ---------- */
  el(tag, txt, cls, fn) { const e = document.createElement(tag); if (txt != null) e.textContent = txt; if (cls) e.className = cls; if (fn) e.onclick = () => { e.blur(); fn(); }; return e; }
  open(kind, ...kids) { this.panel = kind; $('raceBox').replaceChildren(...kids); $('raceBox').classList.add('open'); document.body.classList.remove('menu'); $('groupBox').classList.remove('open'); $('roomBox').classList.remove('open'); }
  // pilihan rute, putaran dan kecepatan; redraw dipanggil setelah ada yang diubah (dipakai panel ini dan lobi)
  form(redraw) {
    const E = (...a) => this.el(...a), row = (label, list, cur, set) => { const r = E('div', null, 'seg'); r.setAttribute('role', 'group'); r.setAttribute('aria-label', label); list.forEach(([t, v]) => { const b = E('button', t, v === cur ? 'on' : '', () => { set(v); this.save(); redraw(); }); b.setAttribute('aria-pressed', v === cur); r.append(b); }); return [E('div', label, 'mut lb'), r]; };
    const R = ROUTES[this.pick.rt], km = (this.course(this.pick.rt).L * this.pick.n / 1000).toFixed(1).replace('.', ','), rec = this.best[R.key + 't' + this.pick.n], bots = this.g.buddies().length, kids = [...row('Rute', ROUTES.map((q, i) => [q.name, i]), this.pick.rt, v => { if (v !== this.pick.rt) { this.pick.rt = v; this.pick.n = ROUTES[v].laps[0]; } }), E('div', R.info, 'mut'), ...row('Jumlah putaran', [...R.laps].sort().map(v => [String(v), v]), this.pick.n, v => { this.pick.n = v; })];
    if (bots) kids.push(...row('Kecepatan teman', LEVELS.map((l, i) => [l[0], i]), this.pick.lv, v => { this.pick.lv = v; }));
    kids.push(E('div', `${km} km` + (bots ? ` · lawan ${bots} teman` : this.net ? '' : ' · sendiri, kejar waktu') + (rec ? ` · rekormu ${clock(rec)}` : ''), 'mut')); return kids;
  }
  setup() {
    if (this.net && !this.net.host) { this.g.toast('Lomba di ruang ini dimulai oleh tuan ruang.', 3000); return; }
    const E = (...a) => this.el(...a), r = E('div', null, 'row'); r.append(E('button', 'Mulai', 'on', () => this.start()), E('button', 'Batal', '', () => this.close())); this.open('atur', E('div', 'Balapan', 'gt'), ...this.form(() => this.setup()), r);
  }
  results(show = false) {
    if (!show && this.panel !== 'hasil') return; const E = (...a) => this.el(...a), me = this.me, o = this.order().filter(p => p.fin != null || !p.left), first = o[0]?.fin ?? 0, k = o.indexOf(me), list = E('ol');
    o.forEach((p, i) => { const li = E('li', null, p.me ? 'me' : ''); li.append(E('span', i + 1, 'no'), E('span', p.name + (p.me && p.name !== 'Kamu' ? ' (kamu)' : ''), 'who'), E('span', p.fin == null ? (this.on ? 'masih di jalan' : 'tidak finis') : i ? '+' + (p.fin - first).toFixed(2).replace('.', ',') : clock(p.fin), 'tm')); list.append(li); });
    const host = !this.net || this.net.host, row = E('div', null, 'row'); if (host) row.append(E('button', 'Balapan lagi', 'on', () => { this.stop(true); this.setup(); })); row.append(E('button', 'Tutup', host ? '' : 'on', () => this.close()));
    this.open('hasil', E('div', k === 0 && o.length > 1 ? 'Kamu juara 1!' : `Kamu finis ke-${k + 1}`, 'gt'), E('div', `Waktu ${clock(me.fin)}${this.rec ? ' · rekor baru!' : ` · rekormu ${clock(this.best[this.key + 't' + this.n] ?? me.fin)}`} · putaran tercepat ${clock(this.best[this.key + 'lap'] ?? 0)}`, 'mut'), list, row);
  }
}
