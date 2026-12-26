import * as THREE from 'three';
import { Bike } from './bike.js';
import { Rider } from './rider.js';
import { Ride } from './physics.js';

/* Rombongan: teman bersepeda mengikuti jejak pemain (bukan garis lurus), jadi ikut belok di jalan.
   Formasi: satu di samping kanan (arah tengah jalan, karena lajur kiri), lainnya berbaris di belakang.
   Mereka mengayuh, ganti gigi sendiri, mengerem, dan menapakkan kaki saat pemain berhenti. */

// [jarak di belakang pemain sepanjang jejak, geser ke kanan] (meter); barisan belakang di luar kamera belakang (3.3 m)
export const SLOTS = [[.4, 1.15], [4.1, .1], [4.4, 1.25], [6.6, .1], [6.9, 1.25], [9.1, .1]];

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

export class Buddy {
  constructor(person, bikeAssets, riderAssets, scene) {
    this.name = person.name;
    this.bike = new Bike(bikeAssets, person.cfg || {});
    scene.add(this.bike.root);
    this.rider = new Rider(riderAssets, person.rider);
    this.rider.attach(this.bike);
    this.ride = new Ride({ x: 0, z: 0, h: 0 }, this.bike);
    this.pedal = false; this.shiftT = 0;
    this.label = nameLabel(person.name);
    scene.add(this.label);
  }

  place(x, z, h) {
    Object.assign(this.ride, { x, z, h, v: 0, steer: 0, leanA: 0, crankW: 0 });
    this.rider.stop = 1; this.pedal = false;
    this.sync(0, 0);
  }

  dispose(scene) {
    scene.remove(this.bike.root); scene.remove(this.label);
    this.label.material.map.dispose(); this.label.material.dispose();
    this.bike.root.traverse(n => { if (n.isMesh) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose()); });
  }

  step(dt, lead, trail, slot, colliders, radius, others) {
    const r = this.ride, b = this.bike, [back, lat] = slot;
    const T = trail.at(lead.x, lead.z, lead.h, back);
    const tx = T[0] - T[3] * lat, tz = T[1] + T[2] * lat;
    const fx = Math.cos(r.h), fz = -Math.sin(r.h);

    // terlalu jauh tertinggal (mis. tersangkut): pindah ke tempatnya
    if (Math.hypot(tx - r.x, tz - r.z) > 30) {
      this.place(tx, tz, Math.atan2(-T[3], T[2])); r.v = lead.v; this.rider.stop = 0; return;
    }

    // kecepatan: kejar posisi di formasi
    const e = (tx - r.x) * fx + (tz - r.z) * fz;
    let vd = lead.v + Math.max(-3, Math.min(6, e)) * .75;
    vd = Math.min(vd, lead.v + Math.sqrt(2 * 3.5 * Math.max(0, e - .3)));   // sempat mengerem sebelum melewati tempatnya
    if (lead.v < .15 && e < .9) vd = 0;
    for (const o of others) {
      if (o === r) continue;
      const dx = o.x - r.x, dz = o.z - r.z, ahead = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
      if (ahead > 0 && ahead < 1.9 && side < .8) vd = Math.min(vd, o.v * (ahead < 1.1 ? .6 : .95));
    }
    vd = Math.max(0, Math.min(11, vd));
    const a = vd > r.v ? Math.min(1.6, (vd - r.v) * 1.5) : Math.max(-7, (vd - r.v) * 7);
    if (a > .05 || (vd > .5 && Math.abs(vd - r.v) < .35)) this.pedal = true;
    else if (a < -.25 || vd < .2) this.pedal = false;
    r.v = Math.max(0, r.v + a * dt);

    // kemudi: kejar titik di depan sepanjang jejak (pure pursuit)
    const Ld = Math.max(2.2, r.v * 1.1);
    const A = trail.at(lead.x, lead.z, lead.h, back - Ld);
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
    b.animate(dt, { wheelW, frontW: wheelW, crankW: r.crankW, steer: r.steer * 1.4 });
    this.rider.update(Math.max(dt, 1e-3), { v: r.v, pedalling: this.pedal });
    b.lean.rotation.x = r.leanA - .11 * (this.rider.footDown || 0);
    this.label.position.set(r.x, 2.05 * this.rider.s, r.z);
  }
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
