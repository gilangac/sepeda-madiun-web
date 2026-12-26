import * as THREE from 'three';
import { Bike } from './bike.js';
import { Rider } from './rider.js';
import { Ride } from './physics.js';

/* Rombongan: teman bersepeda mengikuti jejak pemain (bukan garis lurus), jadi ikut belok di jalan.
   Urutan hidup: sesekali ada yang menyalip teman di depannya, menyalip pemain lalu memimpin di depan,
   atau mengendur kembali ke belakang. Saat pemain melambat/berhenti semua ikut berhenti.
   Mereka mengayuh, ganti gigi sendiri, mengerem, dan menapakkan kaki saat berhenti. */

// [jarak di belakang pemain sepanjang jejak, geser ke kanan] (meter); barisan belakang di luar kamera belakang (3.3 m)
export const BEHIND = [[.4, 1.15], [4.1, .1], [4.4, 1.25], [6.6, .1], [6.9, 1.25], [9.1, .1]];
// di depan pemain (jarak negatif), paling banyak 3 orang
export const AHEAD = [[-3.4, .15], [-3.7, 1.25], [-5.9, .6]];
export const MAX_BUDDIES = BEHIND.length;

export function cloneBikeAssets(pristine, manifest) {
  const scene = pristine.clone(true);
  scene.traverse(n => { if (n.isMesh) n.material = Array.isArray(n.material) ? n.material.map(m => m.clone()) : n.material.clone(); });
  return { gltf: { scene }, manifest };
}

export class Trail {
  constructor() { this.pts = []; }
  reset(x, z, h, len = 60) {
    this.pts = [];
    for (let d = len; d >= 0; d -= .5) this.pts.push([x - Math.cos(h) * d, z + Math.sin(h) * d]);
  }
  push(x, z) {
    const l = this.pts[this.pts.length - 1];
    if (!l || Math.hypot(x - l[0], z - l[1]) > .3) { this.pts.push([x, z]); if (this.pts.length > 700) this.pts.shift(); }
  }
  // titik sejauh d di belakang pemain (x,z,h) menurut jejak; d < 0 = di depan pemain. Hasil [x, z, arahX, arahZ]
  at(x, z, h, d) {
    const fx = Math.cos(h), fz = -Math.sin(h);
    if (d <= 0) return [x - fx * d, z - fz * d, fx, fz];
    let px = x, pz = z, acc = 0, hx = fx, hz = fz;
    for (let i = this.pts.length - 1; i >= 0; i--) {
      const [qx, qz] = this.pts[i], L = Math.hypot(px - qx, pz - qz);
      if (L < 1e-6) continue;
      hx = (px - qx) / L; hz = (pz - qz) / L;
      if (acc + L >= d) { const t = (d - acc) / L; return [px + (qx - px) * t, pz + (qz - pz) * t, hx, hz]; }
      acc += L; px = qx; pz = qz;
    }
    return [px - hx * (d - acc), pz - hz * (d - acc), hx, hz];
  }
}

function nameLabel(text) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '600 34px system-ui,-apple-system,Segoe UI,sans-serif';
  const w = Math.min(250, g.measureText(text).width + 36), x = (256 - w) / 2;
  g.fillStyle = 'rgba(14,17,22,.7)'; g.beginPath(); (g.roundRect ? g.roundRect(x, 8, w, 48, 24) : g.rect(x, 8, w, 48)); g.fill();
  g.fillStyle = '#eef1f6'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 33);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, sizeAttenuation: false }));
  sp.scale.set(.12, .03, 1);
  return sp;
}

// angka acak tetap per nama (watak: suka ngebut atau santai)
function seed(name) { let h = 2166136261; for (const ch of name) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return (h >>> 0) / 4294967296; }

export class Buddy {
  constructor(person, bikeAssets, riderAssets, scene) {
    this.name = person.name;
    this.bike = new Bike(bikeAssets, person.cfg || {});
    scene.add(this.bike.root);
    this.rider = new Rider(riderAssets, person.rider);
    this.rider.attach(this.bike);
    this.ride = new Ride({ x: 0, z: 0, h: 0 }, this.bike);
    this.pedal = false; this.shiftT = 0;
    this.slot = BEHIND[0]; this.lat = this.slot[1]; this.man = null;
    this.zeal = .35 + seed(person.name) * .65;          // semangat menyalip
    this.phase = seed(person.name + '~') * 6.28;
    this.near = true;
    this.label = nameLabel(person.name);
    scene.add(this.label);
  }

  place(x, z, h) {
    Object.assign(this.ride, { x, z, h, v: 0, steer: 0, leanA: 0, crankW: 0 });
    this.rider.stop = 1; this.pedal = false; this.man = null; this.lat = this.slot[1];
    this.sync(0, 0);
  }

  dispose(scene) {
    scene.remove(this.bike.root); scene.remove(this.label);
    this.label.material.map.dispose(); this.label.material.dispose();
    this.bike.root.traverse(n => { if (n.isMesh) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose()); });
  }

  step(dt, lead, trail, colliders, radius, others, t) {
    const r = this.ride, b = this.bike, back = this.slot[0];
    // geser lajur pelan-pelan (menyalip lewat kanan, lalu kembali ke tempatnya); sedikit goyang biar hidup
    const latT = (this.man ? this.man.lat : this.slot[1]) + (lead.v > 2 ? Math.sin(t * .37 + this.phase) * .12 : 0);
    this.lat += Math.max(-dt * 1.1, Math.min(dt * 1.1, latT - this.lat));
    const lat = this.lat;
    const T = trail.at(lead.x, lead.z, lead.h, back);
    const tx = T[0] - T[3] * lat, tz = T[1] + T[2] * lat;
    const fx = Math.cos(r.h), fz = -Math.sin(r.h);

    // terlalu jauh tertinggal (mis. tersangkut): pindah ke tempatnya
    if (Math.hypot(tx - r.x, tz - r.z) > 30) {
      this.place(tx, tz, Math.atan2(-T[3], T[2])); r.v = lead.v; this.rider.stop = 0; return;
    }

    // kecepatan: kejar posisi di formasi; saat menyalip boleh lebih kencang
    const e = (tx - r.x) * fx + (tz - r.z) * fz;
    const up = this.man ? 7 : 5;
    let vd = lead.v + Math.max(-3, Math.min(up, e)) * (this.man ? .7 : .6);
    vd = Math.min(vd, lead.v + Math.sqrt(2 * 3.5 * Math.max(0, e - .3)));   // sempat mengerem sebelum melewati tempatnya
    if (lead.v < .15 && e < .9) vd = 0;
    for (const o of others) {
      if (o === r) continue;
      const dx = o.x - r.x, dz = o.z - r.z, ahead = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
      if (ahead > 0 && ahead < 1.9 && side < .75) vd = Math.min(vd, o.v * (ahead < 1.1 ? .6 : .95));
    }
    vd = Math.max(0, Math.min(11.5, vd));
    const a = vd > r.v ? Math.min(this.man ? 2.2 : 1.6, (vd - r.v) * 1.5) : Math.max(-7, (vd - r.v) * 7);
    if (a > .05 || (vd > .5 && Math.abs(vd - r.v) < .35)) this.pedal = true;
    else if (a < -.25 || vd < .2) this.pedal = false;
    r.v = Math.max(0, r.v + a * dt);

    // kemudi: kejar titik di depan dirinya sendiri sepanjang jejak (pure pursuit); posisinya ≈ back + e
    const Ld = Math.max(2.2, r.v * 1.1);
    const A = trail.at(lead.x, lead.z, lead.h, back + Math.max(-4, e) - Ld);
    const lx = A[0] - A[3] * lat - r.x, lz = A[1] + A[2] * lat - r.z;
    const alpha = Math.atan2(fz * lx - fx * lz, fx * lx + fz * lz);
    const cmd = r.v > .2 ? Math.max(-.5, Math.min(.5, Math.atan(2 * b.wheelbase * Math.sin(alpha) / Ld))) : r.steer * .9;
    r.steer += (cmd - r.steer) * Math.min(1, dt * 6);
    const yaw = r.v * Math.tan(r.steer) / b.wheelbase;
    r.h += yaw * dt;
    r.leanA += (-Math.atan(r.v * yaw / 9.81) - r.leanA) * Math.min(1, dt * 5);
    r.x += Math.cos(r.h) * r.v * dt; r.z += -Math.sin(r.h) * r.v * dt;
    r.collide(colliders, radius);

    // gigi otomatis: kadens ~80 rpm
    this.shiftT -= dt;
    if (r.v > 1.5 && this.shiftT <= 0) {
      const want = r.v / b.wheelR / 8.4, cs = b.rig.cassette;
      let best = b.gearTarget, bd = 1e9;
      cs.forEach((c, i) => { const d = Math.abs(b.ringN / c - want); if (d < bd) { bd = d; best = i; } });
      if (best !== b.gearTarget) { b.setGear(b.gearTarget + Math.sign(best - b.gearTarget)); this.shiftT = .9; }
    }
    if (this.pedal) r.crankW = r.v / b.wheelR / b.ratio;
    else { r.crankW *= Math.exp(-dt * 4); if (Math.abs(r.crankW) < .05) r.crankW = 0; }
    this.sync(dt, r.v / b.wheelR);
  }

  sync(dt, wheelW) {
    const r = this.ride, b = this.bike;
    b.root.position.set(r.x, 0, r.z); b.root.rotation.y = r.h;
    b.animate(dt, { wheelW, frontW: wheelW, crankW: r.crankW, steer: r.steer * 1.4, chain: this.near });
    this.rider.update(Math.max(dt, 1e-3), { v: r.v, pedalling: this.pedal });
    b.lean.rotation.x = r.leanA - .11 * (this.rider.footDown || 0);
    this.label.position.set(r.x, 2.05 * this.rider.s, r.z);
  }
}

// x di depan y menurut arah hadap y?
const aheadOf = (x, y) => (x.x - y.x) * Math.cos(y.h) - (x.z - y.z) * Math.sin(y.h);

/* Pengatur rombongan: menyimpan urutan (pemain = 'P') dan memutuskan siapa menyalip siapa. */
export class Group {
  constructor() { this.list = []; this.order = ['P']; this.next = 6; this.t = 0; this.turn = 0; this.lastH = null; }

  set(buddies) {
    this.list = buddies.slice(0, MAX_BUDDIES);
    this.order = ['P', ...this.list];
    this.next = 5 + Math.random() * 4;
    this.assign();
  }

  assign() {
    const p = this.order.indexOf('P');
    this.order.slice(0, p).reverse().forEach((b, k) => { b.slot = AHEAD[k]; });
    this.order.slice(p + 1).forEach((b, k) => { b.slot = BEHIND[k]; });
  }

  // urutan kembali ke awal (titik kumpul)
  reset() { this.order = ['P', ...this.list]; for (const b of this.list) b.man = null; this.assign(); }

  rideOf(o, lead) { return o === 'P' ? lead : o.ride; }

  move(b, to) {
    const o = this.order; o.splice(o.indexOf(b), 1); o.splice(to, 0, b); this.assign();
  }

  plan(dt, lead) {
    // seberapa tajam pemain berbelok (rad/detik, dihaluskan)
    if (this.lastH != null) {
      let dh = lead.h - this.lastH; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      this.turn += (Math.abs(dh) / Math.max(dt, 1e-3) - this.turn) * Math.min(1, dt * 4);
    }
    this.lastH = lead.h;
    const p = this.order.indexOf('P');

    // selesaikan manuver yang sedang jalan
    for (const b of this.list) {
      const m = b.man; if (!m) continue;
      m.time += dt;
      const tr = this.rideOf(m.target, lead);
      const done = m.drop ? aheadOf(b.ride, tr) < -1.4 : aheadOf(b.ride, tr) > 1.6;
      if (done || m.time > 14 || lead.v < 1) b.man = null;
    }

    // pemain menikung: yang di depan tidak tahu belokannya, jadi mundur ke belakang pemain
    if (p > 0 && this.turn > .35 && lead.v > 1) {
      const front = this.order.slice(0, p);
      this.order = ['P', ...front, ...this.order.slice(p + 1)];
      for (const b of front) b.man = { target: 'P', lat: 1.9, drop: true, time: 0 };
      this.assign();
      return;
    }

    const cruising = lead.v > 2.6 && this.turn < .12;
    if (!cruising) { this.next = Math.max(this.next, 2.5); return; }
    this.next -= dt;
    if (this.next > 0 || this.list.some(b => b.man)) return;
    this.next = 5 + Math.random() * 9;

    const r = Math.random();
    if (p > 0 && r < .3) {
      // yang memimpin di depan mengendur ke belakang pemain
      const b = this.order[p - 1];
      this.move(b, p);
      b.man = { target: 'P', lat: 1.9, drop: true, time: 0 };
      return;
    }
    // pilih yang menyalip (yang bersemangat lebih sering), lalu salip satu orang di depannya
    const cand = this.list.filter(b => {
      const i = this.order.indexOf(b), front = this.order[i - 1];
      if (!front) return false;
      if (front === 'P' && p >= AHEAD.length) return false;
      return b.ride.v > 1.5;
    });
    if (!cand.length) return;
    let sum = cand.reduce((s, b) => s + b.zeal, 0), pick = Math.random() * sum, b = cand[0];
    for (const c of cand) { pick -= c.zeal; if (pick <= 0) { b = c; break; } }
    const i = this.order.indexOf(b), front = this.order[i - 1];
    const fl = front === 'P' ? 0 : front.lat;
    this.move(b, i - 1);
    b.man = { target: front, lat: Math.min(2.6, Math.max(fl, b.lat) + 1.25), time: 0 };
  }

  step(dt, lead, trail, colliders, radius, camPos) {
    this.t += dt;
    this.plan(dt, lead);
    const others = [lead, ...this.list.map(b => b.ride)];
    for (const b of this.list) {
      b.near = !camPos || Math.hypot(b.ride.x - camPos.x, b.ride.z - camPos.z) < 14;
      b.step(dt, lead, trail, colliders, radius, others, this.t);
    }
    separate(lead, this.list);
  }

  get leaders() { return this.order.indexOf('P'); }
}

// dorong saling menjauh bila terlalu dekat (pemain digeser lebih sedikit)
export function separate(lead, buddies) {
  const all = [lead, ...buddies.map(b => b.ride)];
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const a = all[i], c = all[j], dx = c.x - a.x, dz = c.z - a.z, d = Math.hypot(dx, dz), m = .95;
    if (d < m && d > 1e-6) {
      const k = (m - d) / d, wa = i === 0 ? .2 : .5, wc = 1 - wa;
      a.x -= dx * k * wa; a.z -= dz * k * wa; c.x += dx * k * wc; c.z += dz * k * wc;
    }
  }
}
