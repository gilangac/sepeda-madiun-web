import { bumpAt } from './bumps.js';
import { deckAt } from './jembatan.js';
import { clearance } from './route.js';
import { Fleet, KINDS, NAMES } from './vehicles.js';
import { phaseAt } from './signals.js';
import { inArea } from './geo.js';

/* Lalu lintas: kendaraan melaju di lajur kiri mengikuti jalan OSM (searah dipatuhi), berhenti di garis lampu merah,
   pelan di tikungan dan polisi tidur, menjaga jarak, memberi jalan ke pejalan kaki, dan menyalip sepeda lewat kanan
   bila lajur lawan kosong. Saat main bareng, tuan ruang yang menjalankannya; tamu hanya menampilkan. */

const BIG = new Set(['trunk', 'primary', 'primary_link', 'secondary', 'tertiary', 'residential']);
// laju nyaman (m/s), percepatan, setengah lebar ruang gerak, porsi kemunculan
const DRIVE = { bebek: [9.5, 2.4, .5, 5], skuter: [8.6, 2.2, .5, 4], mpv: [8.4, 1.6, 1.0, 3], angkot: [7, 1.4, .95, 1.6], pikap: [7.4, 1.3, 1.0, 1.2], becak: [2.9, .7, .75, 1.5] };
const ROAD_V = { trunk: 1.15, primary: 1.05, primary_link: .8, secondary: 1, tertiary: .85, residential: .62, living_street: .5 };
const STEP = 1.5, AHEAD = 48, ang = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Traffic {
  constructor(map, world, { max, far, lite }) {
    this.map = map; this.world = world; this.far = far; this.max = max; this.fleet = new Fleet(max * 2, lite); this.group = this.fleet.group;
    this.list = []; this.ids = 0; this.level = 1; this.t = 0; this.first = true; this.shown = []; this.net = null; this.stat = { red: 0, spawn: 0, give: 0 };
    this.free = { b: clearance(world.colliders, 1.02), s: clearance(world.colliders, .6) };
    this.R = map.area.r - 6; this.graph(map);
  }

  graph(map) {
    const N = new Map(), node = (x, z) => { const k = Math.round(x * 5) + ',' + Math.round(z * 5); if (!N.has(k)) N.set(k, { x, z, out: [], w: 0 }); return N.get(k); };
    this.edges = []; const sig = this.world.sig.list, bumps = this.world.bumps || [];
    const add = (a, b, r) => {
      const L = Math.hypot(b.x - a.x, b.z - a.z), e = { a, b, r, L, ux: (b.x - a.x) / L, uz: (b.z - a.z) / L, two: !r.o, small: !BIG.has(r.t) || r.w < 5, stops: [], bumps: [] };
      const on = (o, lim) => { const t = (o.x - a.x) * e.ux + (o.z - a.z) * e.uz, d = Math.abs(-(o.x - a.x) * e.uz + (o.z - a.z) * e.ux); return t >= 0 && t <= L && d < lim ? t : -1; };
      for (const s of sig) if (s.ux * e.ux + s.uz * e.uz > .9 && on(s, 2) >= 0) e.stops.push({ t: on(s, 2), s });
      for (const o of bumps) if (Math.abs(o.ux * e.ux + o.uz * e.uz) > .9 && on(o, 1.5) >= 0) e.bumps.push(on(o, 1.5));
      a.out.push(e); this.edges.push(e); a.w = Math.max(a.w, r.w); b.w = Math.max(b.w, r.w);
    };
    for (const r of map.roads) {
      if (!(BIG.has(r.t) && r.w >= 5) && r.t !== 'living_street') continue; if (r.s === 'dirt') continue;
      for (let i = 0; i < r.p.length - 2; i += 2) { const a = node(r.p[i], r.p[i + 1]), b = node(r.p[i + 2], r.p[i + 3]); if (a === b) continue; add(a, b, r); if (!r.o) add(b, a, r); }
    }
    this.edges = this.edges.filter(e => e.L > 3);
  }

  /* ---------- jalur ---------- */
  // geser lajur dari as jalan (+ = kanan); lane 0 = paling kiri
  lat(e, big, lane) { const w = e.r.w, room = e.two ? w / 2 : w, n = Math.max(1, Math.floor(room / (big ? 3 : 2.4))), k = Math.min(lane, n - 1); return -w / 2 + (k + .5) * room / n + (big ? 0 : -Math.min(.35, room / n * .15)); }
  // titik-titik ruas untuk kelas ini; null bila ada bangunan yang menutup
  line(e, big, lane) {
    const key = (big ? 'b' : 's') + Math.min(lane, 2), c = e.c = e.c || {}; if (key in c) return c[key]; if (big && e.small) return c[key] = null;
    const l0 = this.lat(e, big, lane), m = e.r.w / 2 - (big ? .85 : .5), F = big ? this.free.b : this.free.s, P = [];
    for (let i = 0, n = Math.max(1, Math.round(e.L / STEP)); i <= n; i++) {
      const t = e.L * i / n, x = e.a.x + e.ux * t, z = e.a.z + e.uz * t; let ok = null, l1 = l0;
      // pulau di tengah jalan: menepi pelan-pelan mengikuti garis kejutnya
      for (const q of this.map.islands || []) { const s = Math.abs((q.x - x) * e.ux + (q.z - z) * e.uz), c = -(q.x - x) * e.uz + (q.z - z) * e.ux; if (s > 11 || Math.abs(c) > 4.8) continue; const need = (q.r + (big ? 1.2 : .8)) * Math.min(1, (11 - s) / 7.5), sd = l0 > c ? 1 : -1; if ((l0 - c) * sd < need) l1 = c + sd * need; }
      for (let k = 0; k < 26; k++) { const l = l1 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * .35; if (Math.abs(l) <= m && F(x - e.uz * l, z + e.ux * l)) { ok = l; break; } }
      if (ok === null || (e.two && ok > (big ? .7 : 1.2))) return c[key] = null; P.push([t, ok]);
    }
    for (let i = P.length - 2; i >= 0; i--) P[i][1] = Math.max(P[i + 1][1] - .5, Math.min(P[i + 1][1] + .5, P[i][1])); for (let i = 1; i < P.length; i++) P[i][1] = Math.max(P[i - 1][1] - .5, Math.min(P[i - 1][1] + .5, P[i][1]));
    return c[key] = P.map(([t, l]) => [e.a.x + e.ux * t - e.uz * l, e.a.z + e.uz * t + e.ux * l, t]);
  }
  next(o, e) {
    const c = []; let sum = 0;
    for (const n of e.b.out) {
      if (n.b === e.a || !this.line(n, o.big, o.lane)) continue; const k = e.ux * n.ux + e.uz * n.uz; if (k < -.75) continue;
      const end = !n.b.out.some(q => q.b !== n.a) && inArea(this.map.area, n.b.x, n.b.z, 36); const w = (Math.exp(k * 1.6) + (n.r.n && n.r.n === e.r.n ? 1.5 : 0)) * (end ? .02 : 1) * (n.small ? .35 : 1) * this.toward(e.b, n) + 1e-6; c.push([n, w]); sum += w;
    }
    let q = Math.random() * sum; for (const [n, w] of c) if ((q -= w) <= 0) return n; return c.length ? c[0][0] : null;
  }
  // kendaraan yang jauh cenderung memilih jalan ke arah pemain, supaya jalan di sekitarnya hidup
  toward(b, n) { let c = null, d = 1e9; for (const q of this.centers || []) { const k = Math.hypot(q.x - b.x, q.z - b.z); if (k < d) { d = k; c = q; } } return !c || d < 35 ? 1 : 1 + 1.6 * Math.max(0, ((c.x - b.x) * n.ux + (c.z - b.z) * n.uz) / d); }
  push(o, x, z, v) { const l = o.P[o.P.length - 1], s = l ? l.s + Math.hypot(x - l.x, z - l.z) : 0; if (l && s - l.s < .15) return; o.P.push({ x, z, s, v }); }
  // tambah ruas berikutnya, dengan belokan melengkung di simpul
  grow(o) {
    while (!o.end && (o.P.length ? o.P[o.P.length - 1].s : 0) - o.s < AHEAD) {
      const e = o.nx, L = this.line(e, o.big, o.lane), n = this.next(o, e), th = n ? Math.abs(ang(Math.atan2(n.uz, n.ux) - Math.atan2(e.uz, e.ux))) : 0;
      const cut = !n ? 0 : Math.min(e.L * .46, n.L * .46, th < .3 ? 1.5 : e.b.w / 2 + 1.2), vR = DRIVE[NAMES[o.k]][0] * (ROAD_V[e.r.t] || .7) * o.mood;
      for (const p of L) if (p[2] >= o.from && p[2] <= e.L - cut) this.push(o, p[0], p[1], vR);
      const near = t => { const x = e.a.x + e.ux * t, z = e.a.z + e.uz * t; let b = o.P[o.P.length - 1], d = 1e9; for (let i = o.P.length - 1; i >= 0 && i > o.P.length - 200; i--) { const p = o.P[i], q = (p.x - x) * e.ux + (p.z - z) * e.uz; if (Math.abs(q) < d) { d = Math.abs(q); b = p; } } return b.s; };
      for (const q of e.stops) if (q.t >= o.from) o.stops.push({ s: near(q.t), sig: q.s });
      for (const t of e.bumps) if (t >= o.from) o.bumps.push(near(t));
      if (!n) { o.end = true; o.P[o.P.length - 1].v = vR; return; }
      if (th > .3) o.turns.push({ s0: o.P[o.P.length - 1].s, s1: 0, side: Math.sign(e.ux * n.uz - e.uz * n.ux) });
      const M = this.line(n, o.big, o.lane), a = o.P[o.P.length - 1], b = M.find(p => p[2] >= cut) || M[M.length - 1], cr = e.ux * n.uz - e.uz * n.ux; let cx = (a.x + b[0]) / 2, cz = (a.z + b[1]) / 2;
      if (Math.abs(cr) > .3) { const t = ((b[0] - a.x) * n.uz - (b[1] - a.z) * n.ux) / cr; if (t > 0 && t < 30) { cx = a.x + e.ux * t; cz = a.z + e.uz * t; } }
      const D = Math.hypot(b[0] - a.x, b[1] - a.z), m = Math.max(2, Math.ceil(D / 1.1)), vt = Math.min(vR, Math.sqrt(2.1 * Math.max(2.2, D / Math.max(.3, th))));
      for (let i = 1; i <= m; i++) { const t = i / m, u = 1 - t; this.push(o, u * u * a.x + 2 * u * t * cx + t * t * b[0], u * u * a.z + 2 * u * t * cz + t * t * b[1], vt); }
      if (th > .3) o.turns[o.turns.length - 1].s1 = o.P[o.P.length - 1].s;
      o.nx = n; o.from = b[2] + .3;
    }
  }
  at(o, s) {
    const P = o.P; let i = Math.min(o.i, P.length - 2); while (i > 0 && P[i].s > s) i--; while (i < P.length - 2 && P[i + 1].s < s) i++;
    const a = P[i], b = P[i + 1], L = b.s - a.s, t = (s - a.s) / L; return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, ux: (b.x - a.x) / L, uz: (b.z - a.z) / L, i, v: a.v };
  }

  /* ---------- muncul dan hilang ---------- */
  spawn(cs, cam, dir) {
    const tot = NAMES.reduce((s, n) => s + DRIVE[n][3], 0); let q = Math.random() * tot, k = 0; while ((q -= DRIVE[NAMES[k]][3]) > 0) k++;
    const name = NAMES[k], big = DRIVE[name][2] > .9, c = cs[Math.floor(Math.random() * cs.length)], lane = name === 'becak' ? 0 : Math.random() < .45 ? 1 : 0;
    for (let n = 0; n < 40; n++) {
      const e = this.edges[Math.floor(Math.random() * this.edges.length)]; if (n < 28 && Math.hypot(e.a.x - c.x, e.a.z - c.z) > 100) continue; if (Math.abs(e.a.x - c.x) > this.far + 60 || Math.abs(e.a.z - c.z) > this.far + 60) continue;
      if (e.L < 6 || (e.small && Math.random() < .8) || (big && e.small) || (name === 'becak' && e.r.t === 'trunk')) continue; const t = Math.random() * e.L * .4, x = e.a.x + e.ux * t, z = e.a.z + e.uz * t;
      if (n < 28 && Math.hypot(x - c.x, z - c.z) > 95) continue;
      if (cs.some(o => { const d = Math.hypot(o.x - x, o.z - z); return d < (this.first ? 22 : 42); }) || !cs.some(o => Math.hypot(o.x - x, o.z - z) < this.far)) continue;
      const dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz); if (!this.first && d < this.far * .72 && (dx * dir.x + dz * dir.z) / d > .3) continue;       // jangan muncul di depan mata
      if (this.list.some(o => Math.hypot(o.x - x, o.z - z) < 13) || !this.line(e, big, lane)) continue;
      const o = { id: ++this.ids % 60000, k, col: Math.floor(Math.random() * 9), big, lane, r2: 2, mood: .88 + Math.random() * .26, P: [], stops: [], bumps: [], turns: [], s: 0, i: 0, v: 0, lat: 0, latT: 0, spin: 0, lean: 0, wait: 0, ghost: 0, honk: 0, x, z, h: Math.atan2(-e.uz, e.ux), nx: e, from: t, end: false, L: KINDS_L[k], W: KINDS_W[k] };
      this.grow(o); if (o.P.length < 4) continue; o.s = Math.min(o.L * .5, o.P[o.P.length - 1].s * .3); o.v = o.P[0].v * .7; this.place(o, 0); this.list.push(o); this.stat.spawn++; return;
    }
  }
  place(o, dt) {
    const half = o.L * .3, f = this.at(o, Math.min(o.s + half, o.P[o.P.length - 1].s)), b = this.at(o, Math.max(o.P[0].s, o.s - half)), m = this.at(o, o.s); o.i = m.i;
    const fx = f.x - f.uz * o.lat, fz = f.z + f.ux * o.lat, bx = b.x - b.uz * o.lat, bz = b.z + b.ux * o.lat; o.x = (fx + bx) / 2; o.z = (fz + bz) / 2;
    const h = Math.atan2(-(fz - bz), fx - bx) - (o.latV || 0) / Math.max(3, o.v) * .8, dh = ang(h - o.h); o.h += dt ? dh * Math.min(1, dt * 9) : dh; o.yaw = dt ? dh * Math.min(1, dt * 9) / dt : 0;
    const lt = o.big ? Math.max(-.03, Math.min(.03, o.v * o.yaw * .006)) : NAMES[o.k] === 'becak' ? 0 : -Math.max(-.5, Math.min(.5, Math.atan(o.v * o.yaw / 9.81))); o.lean += (lt - o.lean) * Math.min(1, dt * 6);
  }

  /* ---------- satu langkah ---------- */
  // bikes: sepeda (x z h v), people: pejalan (wx wz v), centers: titik yang harus ramai
  step(dt, clock, bikes, people, centers, cam, dir) {
    this.t += dt; this.clock = clock; this.centers = centers;
    if (this.net) return this.follow(dt);
    const want = Math.min(this.max * 2, Math.round(this.max * this.level * (1 + .45 * (centers.length - 1))));
    for (let i = this.list.length - 1; i >= 0; i--) {
      const o = this.list[i], d = Math.min(...centers.map(c => Math.hypot(c.x - o.x, c.z - o.z))), seen = Math.hypot(o.x - cam.x, o.z - cam.z) < this.far * .8;
      if (d > this.far * 1.2 || o.dead || (o.stuck > 25 && !seen) || o.stuck > 60 || (this.list.length > want && !seen)) this.list.splice(i, 1);
    }
    if (this.first) { for (let i = 0; i < want * 3 && this.list.length < want; i++) this.spawn(centers, cam, dir); this.first = false; } else for (let i = 0; i < 2 && this.list.length < want; i++) this.spawn(centers, cam, dir);
    // semua benda sebagai lingkaran: { x z r vx vz o }
    const D = [];
    for (const o of this.list) { const c = Math.cos(o.h), s = -Math.sin(o.h), e = Math.max(0, o.L / 2 - o.W / 2); for (const k of o.big ? [-e, 0, e] : [-e * .8, e * .8]) D.push({ x: o.x + c * k, z: o.z + s * k, r: o.W / 2, vx: c * o.v, vz: s * o.v, o }); }
    for (const b of bikes) { const c = Math.cos(b.h), s = -Math.sin(b.h); for (const k of b.falling ? [-.5, .5] : [-.35, .4]) D.push({ x: b.x + c * k, z: b.z + s * k, r: b.falling ? .7 : .38, vx: c * b.v, vz: s * b.v, b }); }
    for (const p of people) if (p.on && p.wx < 1e5) D.push({ x: p.wx, z: p.wz, r: .3, vx: 0, vz: 0, p });
    for (const o of this.list) this.drive(o, dt, D);
    // lingkaran saling menunggu (A menunggu B menunggu A): yang nomornya terkecil jalan duluan
    for (const o of this.list) {
      if (o.wait < 1.6 || !o.block || o.thru) continue; let q = o.block, n = 0, min = o.id; while (q && q !== o && n++ < 10) { min = Math.min(min, q.id); q = q.v < .3 ? q.block : null; }
      if (q === o && min === o.id) { o.thru = o.block; o.ghost = 7; this.stat.give++; }
    }
    for (const o of this.list) this.move(o, dt);
    this.shown = this.list;
  }

  drive(o, dt, D) {
    const spec = DRIVE[NAMES[o.k]], hw = o.W / 2, front = o.s + o.L / 2; this.grow(o);
    let v0 = o.P[Math.min(o.i, o.P.length - 1)].v, a = 1e9; o.why = '';
    const stopAt = (gap, vs, why) => {           // jaga jarak ke sesuatu yang bergerak vs searah kita (IDM)
      const g = Math.max(.05, gap), dv = o.v - vs, want = 1.1 + o.v * .85 + Math.max(0, o.v * dv / (2 * Math.sqrt(spec[1] * 3.2))), q = spec[1] * (1 - (want / g) ** 2); if (q < a) { a = q; o.why = why; }
    };
    // tikungan dan polisi tidur di depan
    for (let i = o.i; i < o.P.length && o.P[i].s < o.s + 26; i++) { const p = o.P[i]; if (p.v < o.v) { const lim = Math.sqrt(p.v * p.v + 2 * 1.7 * Math.max(0, p.s - front)); v0 = Math.min(v0, lim); } else v0 = Math.min(v0, Math.sqrt(p.v * p.v + 2 * 1.7 * Math.max(0, p.s - o.s))); }
    for (const s of o.bumps) if (s > o.s - o.L / 2 - .3 && s < o.s + 24) v0 = Math.min(v0, Math.sqrt((o.big ? 2.6 : 3.6) ** 2 + 2 * 1.6 * Math.max(0, s - front)));
    // lampu
    for (const q of o.stops) { const g = q.s - front; if (g < -.6 || g > 45) continue; const ph = phaseAt(q.sig, this.clock); if (ph.c === 'r' || (ph.c === 'y' && g > o.v * o.v / 6)) stopAt(g + .5, 0, 'lampu'); }
    // benda di jalur
    const near = []; const X = o.x, Z = o.z, c0 = Math.cos(o.h), s0 = -Math.sin(o.h), rng = 14 + o.v * 3.2;
    for (const d of D) {
      if (d.o === o || Math.abs(d.x - X) > 50 || Math.abs(d.z - Z) > 50) continue; const f = (d.x - X) * c0 + (d.z - Z) * s0; if (f < -9 || f > 50) continue;
      let bs = 1e9, S = 0, l = 0, j = 0;
      for (let i = Math.max(0, o.i - 6); i < o.P.length - 1 && o.P[i].s < o.s + 48; i++) { const p = o.P[i], q = o.P[i + 1], L = q.s - p.s, ux = (q.x - p.x) / L, uz = (q.z - p.z) / L, t = Math.max(0, Math.min(L, (d.x - p.x) * ux + (d.z - p.z) * uz)), dx = d.x - p.x - ux * t, dz = d.z - p.z - uz * t, e = dx * dx + dz * dz; if (e < bs) { bs = e; S = p.s + t; l = -dx * uz + dz * ux; j = i; } }
      if (bs > 36) continue; const p = o.P[j], q = o.P[j + 1], L = q.s - p.s, ux = (q.x - p.x) / L, uz = (q.z - p.z) / L;
      near.push({ d, s: S, l, vs: d.vx * ux + d.vz * uz, vl: -d.vx * uz + d.vz * ux, r: d.r });
    }
    const m = o.big ? .32 : .22; let slow = null; o.block = null;
    for (const n of near) {
      const gap = n.s - n.r - front; if (n.s < o.s + .2 || gap > rng) continue; const d = n.d; if (d.o && d.o === o.thru) continue;
      const T = Math.min(1.6, Math.max(0, gap) / Math.max(1.5, o.v)); let hit = Math.abs(n.l - o.lat) < hw + n.r + (d.p ? .08 : m);
      if (!hit && Math.abs(n.vl) > .8 && gap < 14) hit = Math.abs(n.l + n.vl * T - o.lat) < hw + n.r + .1;                       // memotong jalur kita
      if (!hit && d.p?.cross && gap < 12) hit = Math.abs(n.l - o.lat) < hw + 1.3;                                               // orang menyeberang
      if (!hit) continue; const onc = n.vs < -.6;
      if ((d.b || (d.p && !d.p.cross)) && o.latT > .2 && o.v < 1.7 && !onc && gap > .35 && Math.abs(n.l - o.latT) >= hw + n.r + m) { v0 = Math.min(v0, 1.4); slow = slow || { gap, n }; continue; }      // merayap keluar dari belakang sepeda yang diam
      stopAt(gap - (d.p ? .9 : d.b ? 1.2 : .3), onc ? 0 : Math.max(0, n.vs), d.o ? 'kendaraan' : d.b ? 'sepeda' : 'orang');
      if (!d.p?.cross && !onc && n.vs < v0 * .75 && gap < 22 && (!slow || gap < slow.gap)) slow = { gap, n }; if (gap < 5 && d.o) o.block = d.o;
    }
    // menyalip lewat kanan bila longgar; kembali ke lajur setelah lewat
    if ((o.think = (o.think || 0) - dt) <= 0) {
      o.think = .35; const F = o.big ? this.free.b : this.free.s, turning = o.turns.some(t => t.s0 < o.s + 16 && t.s1 > o.s), red = o.why === 'lampu';
      // yang dilewati sekaligus: serombongan sepeda atau orang yang lambat di jalur kita
      const slowish = n => !n.d.o && !n.d.p?.cross && n.vs > -.6 && n.vs < v0 * .75 && n.s > o.s - 1, pack = slow ? near.filter(n => slowish(n) && n.s < slow.n.s + 13 && n.l > -o.r2 && n.l < 2.6) : [];
      const ok = l => {
        for (let k = 0; k <= 20; k += 2.5) { const q = this.at(o, Math.min(o.s + k, o.P[o.P.length - 1].s)); const x = q.x - q.uz * l, z = q.z + q.ux * l; if (!F(x, z) || this.world.roadDist(x, z) > -hw + .1) return false; }
        return !near.some(n => { const g = n.s - o.s; if (Math.abs(n.l - l) > hw + n.r + .3) return false; if (n.vs < -.6) return g > -4 && g < 16 + (o.v + 3 - n.vs) * 3.6; return g > -o.L - 2 - Math.max(0, n.vs - o.v) * 2 && g < 9 && n.d !== slow?.n.d && !pack.includes(n); });
      };
      const isle = (this.map.noPass || []).some(q => { const f = (q[0] - X) * c0 + (q[1] - Z) * s0; return f > -7 && f < 34 && Math.abs((q[1] - Z) * c0 - (q[0] - X) * s0) < 8; });      // dekat median atau pulau: jangan menyalip
      if (slow && !isle && !turning && !red && o.k !== NAMES.indexOf('becak')) { const need = Math.max(...[slow.n, ...pack].map(n => n.l + n.r)) + hw + .45; o.latT = need > .2 && need < 5 && ok(need) ? need : o.lat > .3 && ok(o.lat) ? o.lat : 0; if (o.latT > .2) this.stat.pass = (this.stat.pass || 0) + dt; }
      else if (o.latT > 0 && (turning || isle || !near.some(n => !n.d.p && n.s > o.s - o.L * .5 - n.r - 1.2 && n.s < o.s + 16 && n.vs > -.6 && Math.abs(n.l) < hw + n.r + .3))) o.latT = 0;
      // jangan kembali ke lajur bila ada median atau pulau di antaranya
      if (o.latT === 0 && o.lat > .3) out: for (let k = -o.L / 2 - .5; k <= 7; k += 1.2) { const q = this.at(o, Math.max(o.P[0].s, Math.min(o.s + k, o.P[o.P.length - 1].s))); for (let l = o.lat; l > 0; l -= .5) if (!F(q.x - q.uz * l, q.z + q.ux * l)) { o.latT = o.lat; break out; } }
    }
    o.a = Math.max(-7, Math.min(a, v0 >= o.v ? spec[1] * (1 - (o.v / Math.max(.5, v0)) ** 4) : -Math.min(4, (o.v - v0) * 2)));
    if (o.end && o.P[o.P.length - 1].s - front < 1) o.dead = true;
    if (o.thru && (o.ghost -= dt) <= 0) o.thru = null; const halt = o.v < .25 && o.why !== 'lampu'; o.wait = halt ? o.wait + dt : 0; o.stuck = halt ? (o.stuck || 0) + dt : 0;
    if (halt && o.why === 'sepeda' && o.wait > 2.2 && o.honk < this.t) { o.honk = this.t + 5 + Math.random() * 4; o.horn = true; }
  }

  move(o, dt) {
    o.v = Math.max(0, o.v + o.a * dt); if (o.v < .03 && o.a <= 0) o.v = 0; o.s += o.v * dt; o.spin += o.v * dt;
    const want = Math.max(-1, Math.min(1, (o.latT - o.lat) * 1.3)) * Math.min(1.5, o.v * (o.v < 2 ? 1.1 : .35)); o.latV = want; o.lat += want * dt;
    while (o.P.length > 6 && o.P[2].s < o.s - o.L) { o.P.shift(); o.i = Math.max(0, o.i - 1); } o.stops = o.stops.filter(q => q.s > o.s - 1); o.bumps = o.bumps.filter(s => s > o.s - o.L); o.turns = o.turns.filter(t => t.s1 > o.s - 1);
    this.place(o, dt); o.brake = o.a < -.6 || o.v < .1; const t = o.turns.find(t => t.s0 < o.s + 18); o.turn = t ? t.side : o.latT > .5 && o.lat < o.latT - .4 ? 1 : 0;
  }

  /* ---------- sepeda bertemu kendaraan ---------- */
  // jarak titik ke badan kendaraan dan arah keluarnya
  gap(o, x, z) {
    const c = Math.cos(o.h), s = -Math.sin(o.h), dx = x - o.x, dz = z - o.z, f = dx * c + dz * s, r = -dx * s + dz * c, hl = o.L / 2, hw = o.W / 2, qf = Math.max(-hl, Math.min(hl, f)), qr = Math.max(-hw, Math.min(hw, r));
    let nf = f - qf, nr = r - qr, d = Math.hypot(nf, nr); if (d < 1e-6) { const a = hl - Math.abs(f), b = hw - Math.abs(r); if (a < b) { nf = Math.sign(f) || 1; nr = 0; d = -a; } else { nr = Math.sign(r) || 1; nf = 0; d = -b; } } else { nf /= d; nr /= d; }
    return { d, nx: c * nf - s * nr, nz: s * nf + c * nr };
  }
  clear(x, z, m = .55) { return !this.shown.some(o => Math.abs(o.x - x) < 5 && Math.abs(o.z - z) < 5 && this.gap(o, x, z).d < m); }
  // dorong keluar; tumbukan keras menjatuhkan pesepeda. Mengembalikan kendaraan yang ditabrak
  bump(r, hard = 2.6) {
    let hit = null; if (r.y > 1.2) return null;
    for (const o of this.shown) {
      if (Math.abs(o.x - r.x) > 5 || Math.abs(o.z - r.z) > 5) continue;
      for (const k of [.45, -.35]) {
        const c = Math.cos(r.h), s = -Math.sin(r.h), g = this.gap(o, r.x + c * k, r.z + s * k); if (g.d >= .3) continue;
        r.x += g.nx * (.3 - g.d); r.z += g.nz * (.3 - g.d); const vx = Math.cos(o.h) * o.v - c * r.v, vz = -Math.sin(o.h) * o.v - s * r.v, cl = vx * g.nx + vz * g.nz;
        if (cl > hard && r.crash(r.v * .3)) { hit = o; if (!this.net) { o.v *= .3; o.horn = true; } } else if (cl > 0) r.v *= Math.max(0, 1 - cl * .12);
      }
    }
    return hit;
  }
  sweep(x, z, d = 9) { if (!this.net) this.list = this.list.filter(o => Math.hypot(o.x - x, o.z - z) > d); }

  /* ---------- main bareng ---------- */
  pack() { const q = v => Math.round(v * 100) / 100; return this.list.flatMap(o => [o.id, o.k * 16 + o.col, q(o.x), q(o.z), q(o.h), q(o.v), (o.brake ? 1 : 0) | (o.turn > 0 ? 2 : o.turn < 0 ? 4 : 0)]); }
  guest(on) { if (!!this.net === on) return; this.net = on ? { q: [], off: null, lag: 420 } : null; this.list = []; this.shown = []; this.first = true; }
  take(T, a) {
    const N = this.net; if (!N || !Array.isArray(a) || a.length % 7 || a.length > 700 || !a.every(Number.isFinite)) return; const now = performance.now(), d = now - T, l = N.q[N.q.length - 1]; if (l && T <= l.T) return;
    N.off = N.off === null || Math.abs(d - N.off) > 4000 ? d : Math.min(d, N.off + 1); const m = new Map(); for (let i = 0; i < a.length; i += 7) if (a[i + 1] >= 0 && a[i + 1] < NAMES.length * 16) m.set(a[i], a.slice(i, i + 7)); if (l) { const need = Math.min(1500, (T - l.T) + Math.max(0, d - N.off) + 60); N.lag = Math.max(260, need > N.lag ? N.lag + (need - N.lag) * .4 : N.lag + (need - N.lag) * .03); }
    N.q.push({ T, m }); if (N.q.length > 12) N.q.shift();
  }
  follow(dt) {
    const N = this.net, q = N.q; if (!q.length) { this.shown = []; return; } const T = performance.now() - N.off - N.lag; while (q.length > 2 && q[1].T <= T) q.shift(); const A = q[0], B = q[1] || A, k = B.T > A.T ? Math.max(0, Math.min(1.6, (T - A.T) / (B.T - A.T))) : 0, out = [], keep = N.keep = N.keep || new Map();
    for (const [id, b] of B.m) {
      const a = A.m.get(id) || b, o = keep.get(id) || { id, spin: 0, lean: 0, x: b[2], z: b[3] }; const kd = b[1] | 0; o.k = kd >> 4; o.col = kd & 15; o.L = KINDS_L[o.k]; o.W = KINDS_W[o.k]; const h = a[4] + ang(b[4] - a[4]) * k, w = o.h === undefined || !dt ? 0 : ang(h - o.h) / dt;
      o.x = a[2] + (b[2] - a[2]) * k; o.z = a[3] + (b[3] - a[3]) * k; o.h = h; o.v = Math.max(0, a[5] + (b[5] - a[5]) * Math.min(1, k)); o.spin += o.v * dt; o.brake = b[6] & 1; o.turn = b[6] & 2 ? 1 : b[6] & 4 ? -1 : 0; if (W_BIG[o.k] === 0) o.lean += (-Math.max(-.5, Math.min(.5, Math.atan(o.v * w / 9.81))) - o.lean) * Math.min(1, dt * 5); out.push(o); keep.set(id, o);
    }
    for (const id of keep.keys()) if (!B.m.has(id)) keep.delete(id); this.shown = out;
  }

  setLevel(k) { this.level = k; if (!k && !this.net) this.list = this.shown = []; }
  // kendaraan yang menelan kamera atau berada di antara kamera dekat dan pemain tidak digambar
  draw(cam, t, me) {
    const f = this.far * 1.25, d = Math.hypot(cam.x - me.x, cam.z - me.z), pts = cam.y - deckAt(cam.x, cam.z) < 2.4 && d < 6 ? [0, .35, .65].map(k => [cam.x + (me.x - cam.x) * k, cam.z + (me.z - cam.z) * k]) : [];
    for (const o of this.shown) {      // roda depan dan belakang naik-turun di polisi tidur
      const onDeck = deckAt(o.x, o.z) > 0;
      if (!onDeck && (Math.abs(o.x - cam.x) > 60 || Math.abs(o.z - cam.z) > 60)) { o.y = o.pitch = 0; continue; }
      const w = o.L * .3, c = Math.cos(o.h) * w, s = -Math.sin(o.h) * w, a = bumpAt(this.world.bumps, o.x + c, o.z + s) + deckAt(o.x + c, o.z + s), b = bumpAt(this.world.bumps, o.x - c, o.z - s) + deckAt(o.x - c, o.z - s); o.y = (a + b) / 2; o.pitch = Math.atan2(a - b, w * 2);
    }
    this.fleet.draw(this.shown.filter(o => Math.abs(o.x - cam.x) < f && Math.abs(o.z - cam.z) < f && !(Math.abs(o.x - cam.x) < 6 && Math.abs(o.z - cam.z) < 6 && pts.some(p => this.gap(o, p[0], p[1]).d < .3))), t);
  }
  // laju aman bagi sepeda r supaya tidak menabrak kendaraan di depannya
  safe(r) {
    let v = 99; const c = Math.cos(r.h), s = -Math.sin(r.h);
    for (const o of this.shown) {
      const dx = o.x - r.x, dz = o.z - r.z; if (Math.abs(dx) > 26 || Math.abs(dz) > 26) continue; const co = Math.cos(o.h), so = -Math.sin(o.h), vf = (co * c + so * s) * o.v, vr = (-co * s + so * c) * o.v;
      for (const k of o.big === false || o.L < 2 ? [-.6, .6] : [-o.L / 2 + .5, 0, o.L / 2 - .5]) {
        const f = dx * c + dz * s + (co * c + so * s) * k, l = -dx * s + dz * c + (-co * s + so * c) * k, g = f - o.W / 2 - .85; if (f < .3 || g > 16) continue;
        const T = Math.min(1.4, Math.max(0, g) / Math.max(1.5, r.v)); if (Math.min(Math.abs(l), Math.abs(l + vr * T)) > o.W / 2 + .5 && l * (l + vr * T) > 0) continue;
        v = Math.min(v, Math.max(0, vf) + Math.sqrt(2 * 3.5 * Math.max(0, g - .5)));
      }
    }
    return v;
  }
}
const SP = NAMES.map(n => KINDS[n].size), KINDS_L = SP.map(s => s[0]), KINDS_W = SP.map(s => s[1]), W_BIG = NAMES.map(n => n === 'bebek' || n === 'skuter' ? 0 : 1);
