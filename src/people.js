import { bumpAt } from './bumps.js';
import { plateAt } from './pelataran.js';
import { deckAt } from './jembatan.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loadGLTF } from './gltf.js';
import { phaseAt } from './signals.js';
import { rng, inArea } from './geo.js';

/* Pejalan kaki di sekitar pemain. Badannya memakai model pengendara yang diringankan (people_v1.glb), digambar
   dengan InstancedMesh per bagian; jilbab, rok/sarung, peci dan sanggul dibuat di sini.
   Mereka berjalan di trotoar, jalur alun-alun dan tepi gang, menyeberang di zebra saat lampu merah, dan menyingkir
   kalau ada sepeda mendekat atau dibel. Yang tertabrak keras jatuh lalu bangun lagi. */

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const STEP = 1.5, HIT_V = 2.4;
const SKIN = ['#b98a6a', '#a87755', '#c79a78', '#8f6446', '#d0a583'], HAIR = ['#1a1613', '#241d19', '#120f0e'];
const TOP = ['#e9e6dd', '#2f4f7d', '#7c2f33', '#3c6b52', '#c8a24a', '#46484d', '#a9c1d6', '#8a5a86', '#d98a5c', '#1f2226'];
const PANTS = ['#23262d', '#3b4658', '#5b5346', '#1a1b1e', '#6e6a60'], HIJ = ['#e6dccb', '#c98f97', '#30384d', '#86a08a', '#1d1d21', '#b9a2c9', '#a9704f'], SARUNG = ['#5a2f3a', '#28503f', '#2f3d66', '#6a4b2a'];
const SHOE = ['#1d1d1f', '#5a3f2b', '#e6e6e4', '#7a2a2a'];

function look(r) {
  const p = a => a[Math.floor(r() * a.length)], k = r(), o = { h: 1.6 + r() * .16, skin: p(SKIN), hair: p(HAIR), top: p(TOP), pants: p(PANTS), shoe: p(SHOE), long: true, sleeve: r() < .3 };
  if (k < .16) return { ...o, top: p(['#efece4', '#dfe6ea', '#e8dfc6']), sleeve: true, skirt: p(SARUNG), narrow: true, peci: true };     // sarungan dan peci
  if (k < .40) { const t = p(HIJ); return { ...o, h: 1.5 + r() * .12, hijab: t, skirt: p([...HIJ.slice(1), ...PANTS]), top: p([...TOP, ...HIJ]), sleeve: true }; }
  if (k < .52) return { ...o, h: 1.5 + r() * .13, hijab: p(HIJ), sleeve: true };
  if (k < .62) return { ...o, h: 1.5 + r() * .12, bun: true };
  if (k < .76) return { ...o, h: 1.12 + r() * .25, long: r() < .4 };          // anak-anak
  return { ...o, long: r() < .7 };
}

const lathe = (pts, n, a0 = 0, al = Math.PI * 2) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), n, a0, al);

export class People {
  static async load(url, dims) { const g = await loadGLTF(url); return { scene: g.scene, dims }; }

  constructor({ scene: src, dims }, map, world, { count, far, lite }) {
    const base = count; if (map.crowd) count += lite ? 8 : 24;            // tambahan yang hanya muncul di taman bantaran
    this.base = this.cap = base; this.crowd = map.crowd;
    this.D = dims; this.world = world; this.n = count; this.far = far; this.group = new THREE.Group(); this.r = rng(77); this.sets = [];
    const add = (part, slot, geo, shadow) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: slot === 'skin' ? .62 : .85, envMapIntensity: .5, side: THREE.DoubleSide }), count);
      m.frustumCulled = false; m.castShadow = shadow; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.group.add(m); this.sets.push({ part, slot, m });
    };
    const SLOT = { MAT_R_Skin: 'skin', MAT_R_Eye: 'eye', MAT_R_Hair: 'hair', MAT_R_Jersey: 'top', MAT_R_Jersey_Accent: 'top', MAT_R_Arm_Lower: 'sleeve', MAT_R_Gloves: 'skin', MAT_R_Shorts: 'pants', MAT_R_Thigh_Lower: 'leg', MAT_R_Shin_Upper: 'leg', MAT_R_Socks: 'leg', MAT_R_Shoe: 'shoe', MAT_R_Shoe_Sole: 'sole' };
    src.traverse(o => {
      if (!o.isMesh) return;
      let q = o; while (q && !/^Rider_/.test(q.name) && q.parent) q = q.parent;
      const part = (/^Rider_(Pelvis|Torso|Neck|Head|Hair|(?:UpperArm|Forearm|Hand|Thigh|Shin|Foot)_[LR])/.exec(q.name) || [])[1]; if (!part) return;
      const slot = part.startsWith('UpperArm') && o.material.name === 'MAT_R_Skin' ? 'sleeve' : SLOT[o.material.name]; if (!slot) return;
      add(part, slot, o.geometry, !lite && /Torso|Pelvis|Thigh|Shin|Head/.test(part) && slot !== 'eye');
    });
    // pakaian tambahan; hijab dan peci di ruang kepala (sumbu y ke atas, x ke depan), rok di ruang panggul
    const face = 1.75, hood = lathe([[.128, .02], [.126, .10], [.122, .16], [.106, .215], [.066, .252], [.001, .264]], 18, Math.PI / 2 + face / 2, Math.PI * 2 - face);
    const drape = lathe([[.205, -.17], [.185, -.09], [.135, -.02], [.118, .03]], 18);
    add('Hijab', 'hijab', mergeGeometries([hood, drape]).scale(1.0, 1, .93), !lite);
    add('Peci', 'peci', lathe([[.112, .165], [.108, .262], [.001, .268]], 16).scale(1.04, 1, .86), false);
    add('Bun', 'hair', new THREE.SphereGeometry(.055, 10, 8).translate(-.13, .15, 0), false);
    add('Skirt', 'skirt', lathe([[.262, -.80], [.228, -.45], [.185, -.10], [.128, .11]], 18).scale(.86, 1, 1), !lite);

    this.paths = this.buildPaths(map); this.index();
    this.list = Array.from({ length: count }, (_, i) => ({ i, look: look(this.r), on: false, g: this.r(), amp: 0, ox: 0, oz: 0, tx: 0, tz: 0, sideT: 0, down: null }));
    this.paint(); this.first = true; for (const q of this.sets) q.m.count = this.cap;
    this.zebras = world.sig.zebras;
  }

  paint() {
    const c = new THREE.Color();
    for (const { slot, m } of this.sets) {
      for (const p of this.list) { const L = p.look; c.set({ skin: L.skin, eye: '#17120f', hair: L.hair, top: L.top, sleeve: L.sleeve ? L.top : L.skin, pants: L.pants, leg: L.long ? L.pants : L.skin, shoe: L.shoe, sole: '#d9d6cd', hijab: L.hijab || '#fff', skirt: L.skirt || '#fff', peci: '#141416' }[slot]); m.setColorAt(p.i, c); }
      m.instanceColor.needsUpdate = true;
    }
  }

  /* ---------- jalur jalan kaki ---------- */
  buildPaths(map) {
    const big = map.roads.filter(r => ['trunk', 'primary', 'primary_link', 'secondary', 'tertiary'].includes(r.t)), onBig = this.world.buildRoadDist({ roads: big, aprons: map.aprons }), col = this.world.colliders;
    const free = (x, z) => {
      if (onBig(x, z) < .35 || !inArea(map.area, x, z, 12)) return false;
      for (const c of col.near(x, z)) {
        if (c.circle) { if (Math.hypot(x - c.circle[0], z - c.circle[1]) < c.circle[2] + .32) return false; continue; }
        const p = c.poly; let inside = false;
        for (let i = 0, j = p.length / 2 - 1; i < p.length / 2; j = i++) {
          const xi = p[i * 2], zi = p[i * 2 + 1], dx = p[j * 2] - xi, dz = p[j * 2 + 1] - zi, L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - xi) * dx + (z - zi) * dz) / L)) : 0;
          if (Math.hypot(x - xi - t * dx, z - zi - t * dz) < .35) return false;
          if ((zi > z) !== (p[j * 2 + 1] > z) && x < dx * (z - zi) / dz + xi) inside = !inside;
        }
        if (inside) return false;
      }
      return true;
    };
    const out = [];
    const trace = (p, off, w) => {
      let cur = [], carry = 0, lat = 0; const flush = () => { if (cur.length > 9) out.push({ p: cur, w }); cur = []; };
      for (let i = 0; i < p.length - 2; i += 2) {
        const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = Math.hypot(dx, dz); if (L < .01) continue; const ux = dx / L, uz = dz / L;
        let s = carry;
        for (; s < L; s += STEP) {
          let ok = null;
          for (const d of [lat, 0, .4, -.4, .75, -.75]) { const o = off + d * (off < 0 ? -1 : 1), x = p[i] + ux * s - uz * o, z = p[i + 1] + uz * s + ux * o; if (free(x, z)) { ok = [x, z]; lat = d; break; } }
          const l = cur[cur.length - 1]; if (!ok || (l && Math.hypot(ok[0] - l[0], ok[1] - l[1]) > 3)) flush(); if (ok) cur.push(ok);
        }
        carry = s - L;
      }
      flush();
    };
    for (const q of map.walks || []) trace(q.p, q.off, 4);
    for (const r of map.roads) {
      if (['trunk', 'primary', 'secondary'].includes(r.t)) for (const k of [-1, 1]) trace(r.p, k * (r.w / 2 + 1.1), 3);
      else if (['footway', 'pedestrian', 'path'].includes(r.t)) trace(r.p, 0, 4);
      else if (['residential', 'living_street'].includes(r.t)) for (const k of [-1, 1]) trace(r.p, k * (r.w / 2 - .35), 1);
    }
    return out;
  }

  index() {
    this.cell = 16; this.grid = new Map();
    this.paths.forEach((P, k) => P.p.forEach(([x, z], i) => { const c = Math.floor(x / 16) * 9973 + Math.floor(z / 16); let g = this.grid.get(c); if (!g) this.grid.set(c, g = []); g.push([k, i]); }));
  }

  /* ---------- muncul dan pindah ---------- */
  spawn(p, px, pz, cam, dir) {
    const R = this.r, hidden = (x, z) => { const dx = x - cam.x, dz = z - cam.z, d = Math.hypot(dx, dz); return this.first ? d > 7 : (dx * dir.x + dz * dir.z) / d < .25 ? d > 16 : d > (this.busy ? Math.max(40, this.far * .6) : this.far * .72); };
    Object.assign(p, { on: false, down: null, ox: 0, oz: 0, tx: 0, tz: 0, sideT: 0, z: null, idle: 0, sp: (p.look.h < 1.4 ? 1.0 : 1.05) + R() * .4 });
    for (const z of this.zebras) {
      if (Math.hypot(z.x - px, z.z - pz) > this.far || this.list.filter(o => o.on && o.z === z).length >= (z.sig ? 2 : 3)) continue;
      const side = R() < .5 ? 0 : 1, e = side ? z.b : z.a; if (!hidden(...e)) continue;
      Object.assign(p, { on: true, z, side, q: side ? z.len : 0, lat: (R() - .5) * 1.7, wait: 1 + R() * 4, cross: false }); this.zpos(p); return;
    }
    for (let k = 0; k < 10; k++) {
      const a = this.busy && R() < .75 ? Math.atan2(dir.z, dir.x) + (R() - .5) * 1.6 : R() * 6.283, d = (this.first ? 9 : 16) + R() * (this.far - 20), g = this.grid.get(Math.floor((px + Math.cos(a) * d) / 16) * 9973 + Math.floor((pz + Math.sin(a) * d) / 16)); if (!g) continue;
      const [pk, i] = g[Math.floor(R() * g.length)], P = this.paths[pk]; if (R() * 4 > P.w || !hidden(...P.p[i])) continue;
      if (this.list.some(o => o.on && Math.hypot(o.x - P.p[i][0], o.z0 - P.p[i][1]) < 1.6)) continue;
      Object.assign(p, { on: true, path: P.p, s: Math.min(i, P.p.length - 1.01), way: R() < .5 ? 1 : -1, idle: R() < .12 ? 5 + R() * 20 : 0 }); this.ppos(p); p.h = p.ht; return;
    }
  }

  ppos(p) {
    const i = Math.min(p.path.length - 2, Math.floor(p.s)), f = p.s - i, a = p.path[i], b = p.path[i + 1];
    p.x = a[0] + (b[0] - a[0]) * f; p.z0 = a[1] + (b[1] - a[1]) * f; p.ht = Math.atan2(-(b[1] - a[1]) * p.way, (b[0] - a[0]) * p.way);
  }
  zpos(p) {
    const z = p.z, k = p.q / z.len; p.x = z.a[0] + (z.b[0] - z.a[0]) * k + z.ux * p.lat; p.z0 = z.a[1] + (z.b[1] - z.a[1]) * k + z.uz * p.lat;
    p.ht = Math.atan2(-(z.b[1] - z.a[1]) * (p.side ? -1 : 1), (z.b[0] - z.a[0]) * (p.side ? -1 : 1)); if (p.h == null) p.h = p.ht;
  }

  // boleh menyeberang: lampu merah dengan sisa waktu cukup, atau (tanpa lampu) tidak ada sepeda yang mendekat
  mayCross(z, sp, bikes) {
    if (this.hold) return false;                                     // balapan: jalan ditutup
    if (z.sig) { const s = phaseAt(z.sig, this.world.signals.userData.time()); if (s.c !== 'r' || s.left < z.len / sp + .5) return false; }
    return !bikes.some(b => { const s = (b.x - z.x) * z.ux + (b.z - z.z) * z.uz, v = (Math.cos(b.h) * z.ux - Math.sin(b.h) * z.uz) * b.v; return Math.abs(b.v) > .6 && Math.abs(s) < 3 + Math.abs(b.v) * 3 && s * v < 0 && Math.hypot(b.x - z.x, b.z - z.z) < 26; });
  }

  // bel: yang ada di depan pemain menoleh dan menyingkir
  bell(r) {
    for (const p of this.list) { if (!p.on || p.down) continue; const dx = p.wx - r.x, dz = p.wz - r.z, d = Math.hypot(dx, dz); if (d < 16 && (dx * Math.cos(r.h) - dz * Math.sin(r.h)) / d > .55) { this.dodge(p, r, 2.2); p.look2 = 1.6; } }
  }
  dodge(p, b, t) {
    const rx = Math.sin(b.h), rz = Math.cos(b.h), l = (p.wx - b.x) * rx + (p.wz - b.z) * rz, k = Math.max(0, 1.35 - Math.abs(l)) * (l < 0 ? -1 : 1);
    if (p.sideT <= 0) { p.tx = rx * k; p.tz = rz * k; } p.sideT = t;
  }

  /* ---------- tiap frame ---------- */
  // cars: kendaraan; pejalan menunggu sampai aman sebelum menyeberang
  step(dt, px, pz, cam, dir, bikes, cars = []) {
    const movers = [...bikes, ...cars], cap = this.crowd?.(px, pz) ? this.n : this.base; if (cap !== this.cap) { this.cap = cap; for (const q of this.sets) q.m.count = cap; }
    // di taman yang ramai, yang sudah terlewati cepat dipindah ke depan supaya jalan di depan pemain tidak kosong
    this.busy = cap > this.base; const drop = this.busy ? .3 : .6;
    if (Math.hypot(px - this.lx, pz - this.lz) > 40) { this.first = true; for (const p of this.list) p.on = false; }          // pemain baru dipindahkan
    this.lx = px; this.lz = pz; let born = this.first ? 99 : 1;
    for (const p of this.list) {
      if (p.i >= cap) { p.on = false; p.wx = p.wz = 1e6; continue; }
      if (p.on) { const dx = p.wx - cam.x, dz = p.wz - cam.z, d = Math.hypot(dx, dz); if (d > this.far * 1.15 || (d > this.far * drop && (dx * dir.x + dz * dir.z) / d < 0)) p.on = false; }
      if (!p.on) { if (born-- > 0) this.spawn(p, px, pz, cam, dir); if (!p.on) { p.wx = p.wz = 1e6; continue; } }
      let v = 0;
      if (p.down) { p.down.t += dt; if (p.down.t > p.down.end) p.down = null; }
      else if (p.z) {
        const z = p.z;
        if (!p.cross) { if ((p.wait -= dt) <= 0 && this.mayCross(z, p.sp + .25, movers)) p.cross = true; }
        else {
          v = p.sp + .25;
          if (!z.sig && movers.some(b => Math.abs(b.v) > 1 && this.ahead(b, p, 1.1) )) v = 0;      // tahan langkah kalau sepeda nyelonong
          p.q += (p.side ? -1 : 1) * v * dt; if (p.q <= 0 || p.q >= z.len) { p.q = Math.max(0, Math.min(z.len, p.q)); p.side = p.side ? 0 : 1; p.cross = false; p.wait = 3 + this.r() * 7; v = 0; }
        }
        this.zpos(p);
      } else if (p.idle > 0) p.idle -= dt;
      else {
        v = p.sp; const i = Math.min(p.path.length - 2, Math.floor(p.s)), a = p.path[i], b = p.path[i + 1];
        p.s += p.way * v * dt / Math.max(.3, Math.hypot(b[0] - a[0], b[1] - a[1]));
        if (p.s <= 0 || p.s >= p.path.length - 1.001) { p.s = Math.max(0, Math.min(p.path.length - 1.001, p.s)); p.way *= -1; if (this.r() < .4) p.idle = 2 + this.r() * 6; }
        this.ppos(p);
      }
      // menyingkir dari sepeda
      if (!p.down) for (const b of bikes) if (Math.abs(b.v) > 1.2 && this.ahead(b, p, .95)) { this.dodge(p, b, 1.1); break; }
      if (!p.down && !p.cross) for (const c of cars) if (c.wait > 1.5 && c.why === 'orang' && Math.abs(c.x - p.wx) < 6 && Math.abs(c.z - p.wz) < 6 && this.ahead({ x: c.x, z: c.z, h: c.h, v: 3 }, p, 1.3)) { this.dodge(p, c, 2.5); break; }      // ditunggu kendaraan: menepi
      if ((p.sideT -= dt) <= 0) p.tx = p.tz = 0;
      const ex = p.tx - p.ox, ez = p.tz - p.oz, el = Math.hypot(ex, ez), mv = p.down ? 0 : Math.min(el, dt * (p.sideT > 0 ? 2.1 : .7)); if (el > 1e-4) { p.ox += ex / el * mv; p.oz += ez / el * mv; }
      p.wx = p.x + p.ox; p.wz = p.z0 + p.oz;
      if (!p.down) this.touch(p, bikes);
      const dh = Math.atan2(Math.sin(p.ht - p.h), Math.cos(p.ht - p.h)); p.h += dh * Math.min(1, dt * 6);
      p.v = v; const tot = Math.max(v, mv / Math.max(dt, 1e-3) * .8); p.g += tot * dt / (.27 * p.look.h / 1.7 * 4); p.amp += (Math.min(1, tot / .7) - p.amp) * Math.min(1, dt * 8);
      p.look2 = Math.max(0, (p.look2 || 0) - dt);
    }
    this.first = false; this.pose(cam, bikes[0]);
  }

  // sepeda b akan sampai ke p dalam ±1,3 detik pada jarak samping < w
  ahead(b, p, w) { const dx = p.wx - b.x, dz = p.wz - b.z, c = Math.cos(b.h), s = -Math.sin(b.h), a = dx * c + dz * s; return a > 0 && a < 1.2 + b.v * 1.3 && Math.abs(-dx * s + dz * c) < w; }

  touch(p, bikes) {
    for (const b of bikes) {
      if (b.y > .6 || b.falling) continue;
      const c = Math.cos(b.h), s = -Math.sin(b.h), a = Math.max(-.6, Math.min(.7, (p.wx - b.x) * c + (p.wz - b.z) * s)), dx = p.wx - b.x - c * a, dz = p.wz - b.z - s * a, d = Math.hypot(dx, dz) || .01;
      if (d > .46) continue;
      const cl = (c * dx + s * dz) / d * b.v;
      if (cl > HIT_V && !(b.inv > 0)) { p.down = { t: 0, lie: 1.3 + this.r() * .6, dx: c * Math.sign(b.v), dz: s * Math.sign(b.v) }; p.down.end = p.down.lie + 1.7; p.sideT = 0; this.hits = (this.hits || 0) + 1; b.crash(b.v * .35); return; }
      p.ox += dx / d * (.47 - d); p.oz += dz / d * (.47 - d); p.sideT = Math.max(p.sideT, .3); p.tx = p.ox; p.tz = p.oz;
    }
  }

  // sepeda teman mengerem kalau ada orang tepat di depannya
  brake(r, dt) { if (r.v > .4) for (const p of this.list) if (p.on && !p.down && Math.abs(p.wx - r.x) < 9 && Math.abs(p.wz - r.z) < 9) { const dx = p.wx - r.x, dz = p.wz - r.z, c = Math.cos(r.h), s = -Math.sin(r.h), a = dx * c + dz * s; if (a > 0 && a < 1.1 + r.v * r.v / 11 && Math.abs(-dx * s + dz * c) < .62) { r.v = Math.max(0, r.v - 8 * dt); return; } } }

  pose(cam, me) {
    const D = this.D, B = new THREE.Matrix4(), M = new THREE.Matrix4(), T = new THREE.Matrix4(), O = new THREE.Matrix4().makeScale(0, 0, 0), x = V(), y = V(), z = V(), sc = V(), UP = V(0, 1, 0);
    const fr = {};
    const seg = (name, A, E, front) => { y.subVectors(A, E).normalize(); x.copy(front).addScaledVector(y, -front.dot(y)).normalize(); z.crossVectors(x, y); (fr[name] = fr[name] || new THREE.Matrix4()).makeBasis(x, y, z).scale(sc).setPosition(A).premultiply(B); };
    for (const p of this.list) {
      if (p.i >= this.cap) continue;
      const L = p.look, s = L.h / 1.7;
      if (!p.on || Math.hypot(p.wx - cam.x, p.wz - cam.z) > this.far * 1.2) { for (const q of this.sets) q.m.setMatrixAt(p.i, O); continue; }
      sc.setScalar(s);
      let f = 0; if (p.down) { const q = p.down, e = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }; f = e(q.t / .45) * (1 - e((q.t - q.lie) / 1.4)); }
      B.makeRotationY(p.h).setPosition(p.wx, .03 + .12 * f + (p.z ? bumpAt(this.world.bumps, p.wx, p.wz) : 0) + plateAt(this.world.bumps.plates, p.wx, p.wz) + deckAt(p.wx, p.wz), p.wz);
      if (f > 0) { const ax = V(p.down.dz, 0, -p.down.dx).normalize(); T.makeRotationAxis(ax, f * 1.5); M.makeTranslation(-p.wx, 0, -p.wz); B.premultiply(M).premultiply(T).premultiply(M.makeTranslation(p.wx, 0, p.wz)); }
      const am = p.amp * (L.skirt ? .62 : 1), g = p.g * Math.PI * 2, fwd = V(1, 0, 0), st = .27 * s;
      const hip = V(0, (D.thigh + D.shin) * s * .975 + D.ankle_h * s - .012 * am * (1 + Math.cos(g * 2)), 0);
      seg('Pelvis', hip, V(hip.x - .04, hip.y - 1, 0), fwd);
      const waist = hip.clone().add(V(.003, D.pelvis_to_waist * s, 0)), td = V(.05 + .03 * am, 1, 0).normalize(), tf = V(td.y, -td.x, 0);
      seg('Torso', waist, waist.clone().sub(td), tf);
      const nb = waist.clone().addScaledVector(td, (D.torso + .045) * s); seg('Neck', nb, nb.clone().sub(UP), fwd);
      // kepala menoleh ke pemain saat dibel
      const hb = nb.clone().addScaledVector(UP, D.neck * s); let hy = 0;
      if (p.look2 > 0 && me) hy = Math.max(-1.1, Math.min(1.1, Math.atan2(Math.sin(Math.atan2(-(me.z - p.wz), me.x - p.wx) - p.h), Math.cos(Math.atan2(-(me.z - p.wz), me.x - p.wx) - p.h)))) * Math.min(1, p.look2 * 3);
      seg('Head', hb, hb.clone().sub(UP), V(Math.cos(hy), 0, -Math.sin(hy))); fr.Hair = fr.Hijab = fr.Peci = fr.Bun = fr.Head;
      const sm = waist.clone().addScaledVector(td, (D.torso - .03) * s);
      for (const [k, sg] of [['L', -1], ['R', 1]]) {
        const ph = ((p.g + (k === 'L' ? 0 : .5)) % 1 + 1) % 1, sw = Math.cos(ph * Math.PI * 2) * am;       // lengan berlawanan dengan kaki
        const sh = sm.clone().add(V(0, 0, sg * D.shoulder_half * s)), a = -sw * .42 + f * 1.2, u = V(Math.sin(a), -Math.cos(a), sg * (.13 + f * .5)).normalize(), el = sh.clone().addScaledVector(u, D.upper * s);
        const a2 = a + .22 + .22 * am, w = V(Math.sin(a2), -Math.cos(a2), sg * .03).normalize(), wr = el.clone().addScaledVector(w, D.fore * s);
        seg('UpperArm_' + k, sh, el, fwd); seg('Forearm_' + k, el, wr, fwd); seg('Hand_' + k, wr, wr.clone().add(w), fwd);
        const q = ph > .5 ? (ph - .5) * 2 : 0, fx = ph <= .5 ? 1 - 4 * ph : -Math.cos(q * Math.PI), up = Math.sin(q * Math.PI), pit = am * (-.25 * up + .10 * fx * (ph <= .5 ? 1 : 0));
        const hp = hip.clone().add(V(0, 0, sg * D.hip_half * s)), an = V(fx * st * am - .01, D.ankle_h * s + .075 * up * am, sg * .085 * s);
        const d = Math.min((D.thigh + D.shin) * s * .999, hp.distanceTo(an)), dr = an.clone().sub(hp).normalize(), l1 = D.thigh * s, l2 = D.shin * s, c = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), n = V(1, .1, 0).addScaledVector(dr, -V(1, .1, 0).dot(dr)).normalize();
        const kn = hp.clone().addScaledVector(dr, l1 * c).addScaledVector(n, l1 * Math.sqrt(Math.max(0, 1 - c * c))); an.copy(hp).addScaledVector(dr, d);
        seg('Thigh_' + k, hp, kn, fwd); seg('Shin_' + k, kn, an, fwd); seg('Foot_' + k, an, V(an.x + Math.sin(pit), an.y - Math.cos(pit), an.z), V(Math.cos(pit), Math.sin(pit), 0));
      }
      if (L.skirt) { const w = L.narrow ? .84 : 1; sc.set(s * w, s, s * w); seg('Skirt', hip, V(hip.x + Math.sin(g) * .05 * am, hip.y - 1, 0), fwd); sc.setScalar(s); }
      for (const q of this.sets) {
        const k = q.part, no = (k === 'Hijab' && !L.hijab) || (k === 'Peci' && !L.peci) || (k === 'Bun' && !L.bun) || (k === 'Hair' && L.hijab) || (k === 'Skirt' && !L.skirt) || (L.skirt && /^(Thigh|Shin)/.test(k));
        q.m.setMatrixAt(p.i, no ? O : fr[k]);
      }
    }
    for (const q of this.sets) q.m.instanceMatrix.needsUpdate = true;
  }
}
