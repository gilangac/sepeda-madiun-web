import * as THREE from 'three';
import { Bike } from './bike.js';
import { Rider } from './rider.js';
import { Ride, WALK_MAX } from './physics.js';
import { dropShadows } from './hemat.js';

/* Rombongan: teman bersepeda mengikuti jejak pemain (bukan garis lurus), jadi ikut belok di jalan.
   Urutan hidup (lihat Group.act): siapa saja bisa menyalip satu atau beberapa orang termasuk pemain, memimpin di
   depan mengikuti bentuk jalan (route.js), kabur sebentar, menemani di samping pemain, mengendur, atau maju/mundur
   beramai-ramai. Saat pemain melambat/berhenti semua ikut berhenti; kalau pemain berbelok, yang di depan memutar balik.
   Mereka mengayuh, ganti gigi sendiri, mengerem, dan menapakkan kaki saat berhenti.
   Saat pemain melompat atau wheelie sebagian ikut; sesekali mereka juga wheelie atau melompat sendiri.
   Tumbukan yang cukup keras (dengan pemain, sesama teman, atau tembok) membuat mereka jatuh lalu bangkit lagi.
   Tombol "Semua turun" (Group.walk) membuat semuanya turun dan menuntun mengikuti pemain.
   Saat pemain menuntun mundur, mereka diam di tempat; pemain yang bergeser melewati mereka. */

// [jarak di belakang pemain sepanjang jejak, geser ke kanan] (meter); barisan belakang di luar kamera belakang (3.3 m)
export const BEHIND = [[.4, 1.15], [4.1, .1], [4.4, 1.25], [6.6, .1], [6.9, 1.25], [9.1, .1]];
// di depan pemain (jarak negatif); cukup untuk semua orang
export const AHEAD = [[-3.6, .15], [-4.1, 1.3], [-6.6, .1], [-7.1, 1.3], [-9.6, .2], [-10.1, 1.3]];
export const MAX_BUDDIES = BEHIND.length;

export function cloneBikeAssets(pristine, manifest) {
  const scene = pristine.clone(true);
  scene.traverse(n => { if (n.isMesh) n.material = Array.isArray(n.material) ? n.material.map(m => m.clone()) : n.material.clone(); });
  return { gltf: { scene }, manifest, simple: true };
}

export class Trail {
  constructor() { this.pts = []; this.route = null; }      // route: jalan di depan pemain (route.js)
  reset(x, z, h, len = 60) {
    this.pts = []; this.route = null;
    for (let d = len; d >= 0; d -= .5) this.pts.push([x - Math.cos(h) * d, z + Math.sin(h) * d]);
  }
  push(x, z, h = 0, v = 0) {
    // mundur: gulung kembali jejak yang sekarang ada di depan pemain
    if (v < 0) { const p = this.pts, c = Math.cos(h), s = -Math.sin(h); while (p.length > 2) { const [qx, qz] = p[p.length - 1]; if ((qx - x) * c + (qz - z) * s < 0) break; p.pop(); } return; }
    const l = this.pts[this.pts.length - 1];
    if (!l || Math.hypot(x - l[0], z - l[1]) > .3) { this.pts.push([x, z]); if (this.pts.length > 700) this.pts.shift(); }
  }
  // jarak titik ke jalur rombongan: jalan di depan pemain dan jejak di belakangnya
  off(x, z) {
    const P = this.route && this.route.pts; if (!P) return 0; let d = 1e9;
    for (let i = 1; i < P.length; i++) { const dx = P[i][0] - P[i - 1][0], dz = P[i][1] - P[i - 1][1], L = dx * dx + dz * dz, t = Math.max(0, Math.min(1, ((x - P[i - 1][0]) * dx + (z - P[i - 1][1]) * dz) / L)); d = Math.min(d, Math.hypot(x - P[i - 1][0] - t * dx, z - P[i - 1][1] - t * dz)); }
    for (let i = this.pts.length - 1; i >= 0 && d > 5; i -= 2) d = Math.min(d, Math.hypot(this.pts[i][0] - x, this.pts[i][1] - z));
    return d;
  }
  // titik sejauh d di belakang pemain (x,z,h) menurut jejak; d < 0 = di depan pemain. Hasil [x, z, arahX, arahZ]
  at(x, z, h, d) {
    const fx = Math.cos(h), fz = -Math.sin(h);
    if (d <= 0) {
      const P = this.route && this.route.pts; d = -d; if (!P || d < .01) return [x + fx * d, z + fz * d, fx, fz];
      let i = 1; while (i < P.length - 1 && P[i][2] < d) i++;
      const a = P[i - 1], b = P[i], L = b[2] - a[2], ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, t = d - a[2];
      return [a[0] + ux * t, a[1] + uz * t, ux, uz];
    }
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

export function nameLabel(text, color = '#eef1f6') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.font = '600 34px system-ui,-apple-system,Segoe UI,sans-serif';
  const w = Math.min(250, g.measureText(text).width + 36), x = (256 - w) / 2;
  g.fillStyle = 'rgba(14,17,22,.7)'; g.beginPath(); (g.roundRect ? g.roundRect(x, 8, w, 48, 24) : g.rect(x, 8, w, 48)); g.fill();
  g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 33);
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
    this.ride = new Ride({ x: 0, z: 0, h: 0 }, this.bike); this.ride.sure = true;
    this.pedal = false; this.shiftT = 0;
    this.slot = BEHIND[0]; this.lat = this.slot[1]; this.at = this.slot[0]; this.man = this.mood = null;
    this.zeal = .35 + seed(person.name) * .65;          // semangat menyalip
    this.phase = seed(person.name + '~') * 6.28;
    this.near = true;
    this.hopQ = []; this.whQ = []; this.whT = 0; this.trickT = 4 + Math.random() * 14;
    this.label = nameLabel(person.name);
    scene.add(this.label);
  }

  place(x, z, h) {
    Object.assign(this.ride, { x, z, h, v: 0, steer: 0, leanA: 0, crankW: 0, walk: false });
    this.ride.land(); this.hopQ.length = this.whQ.length = 0; this.whT = 0;
    this.rider.stop = 1; this.pedal = false; this.man = this.mood = null; this.lat = this.slot[1];
    this.sync(0, 0);
  }

  dispose(scene) {
    this.bike.merged?.free(); dropShadows(this.bike.root);
    scene.remove(this.bike.root); scene.remove(this.label);
    this.label.material.map.dispose(); this.label.material.dispose();
    this.bike.root.traverse(n => { if (n.isMesh) (Array.isArray(n.material) ? n.material : [n.material]).forEach(m => m.dispose()); });
  }

  step(dt, lead, trail, colliders, radius, others, t, onFoot = false) {
    const r = this.ride, b = this.bike, md = this.mood;
    // jarak ke tetangga berubah pelan supaya barisan tidak kaku
    const back = md ? md.back : this.slot[0] + (lead.v > 2 ? Math.sin(t * .23 + this.phase * 1.7) * .45 : 0);
    r.ground(dt, colliders.bumps);
    // ada polisi tidur di depan: sebagian memilih melompatinya
    if (r.v > 3 && !r.hopping && !r.walk) for (const o of colliders.bumps || []) {
      const dx = o.x - r.x, dz = o.z - r.z, a = dx * Math.cos(r.h) - dz * Math.sin(r.h);
      if (a < 0 || a > r.v * .38 || Math.hypot(dx, dz) > o.hw + 4 || this.bumpSeen === o) continue;
      this.bumpSeen = o; if (this.whT <= 0 && Math.random() < .45) r.hop(1);
    } else if (this.bumpSeen && Math.hypot(this.bumpSeen.x - r.x, this.bumpSeen.z - r.z) > 15) this.bumpSeen = null;
    if (r.falling) {
      r.stepRush(dt, 0); this.hopQ.length = this.whQ.length = 0; this.whT = 0; this.man = this.mood = null; this.pedal = false;
      return this.sync(dt, r.stepFall(dt, colliders, radius).wheelW);
    }
    this.hopQ = this.hopQ.map(q => q - dt).filter(q => q > 0 || (r.hop(.85 + this.zeal * .25), false));
    this.whQ = this.whQ.map(q => q - dt).filter(q => q > 0 || (this.whT = 1.6 + Math.random() * 2.8, false));
    this.whT = r.walk || lead.v < 1.5 ? 0 : Math.max(0, this.whT - dt);
    r.stepHop(dt, this.whT > 0);
    // turun / naik: masing-masing dengan jeda kecil supaya tidak serempak seperti robot
    this.footT = onFoot === r.walk ? .1 + ((this.phase * 7) % 1) * .7 : this.footT - dt;
    if (r.walk && !onFoot && this.footT <= 0) r.walk = false;
    else if (!r.walk && onFoot && this.footT <= 0 && r.v < .15 && !r.hopping) { r.startWalk(false); r.v = 0; }
    // geser lajur pelan-pelan (menyalip lewat kanan, lalu kembali ke tempatnya); sedikit goyang biar hidup
    const R = trail.route;
    let latT = (this.man ? this.man.lat : md ? md.lat : this.slot[1]) + (lead.v > 2 ? Math.sin(t * .37 + this.phase) * .12 : 0);
    if (R) latT = Math.max(-Math.max(0, R.left), Math.min(Math.max(.1, R.right), latT));      // tetap di badan jalan
    // ada bangunan/pagar/pohon di sisi itu: merapat ke jalur tengah rombongan
    if (trail.free && Math.abs(latT) > .2) for (const f of [0, 3, 6]) {
      const q = trail.at(lead.x, lead.z, lead.h, this.at - f), ok = l => { const x = q[0] - q[3] * l, z = q[1] + q[2] * l; return trail.free(x, z) && (!trail.cars || trail.cars.clear(x, z)); };
      while (Math.abs(latT) > .2 && !ok(latT)) latT -= Math.sign(latT) * Math.min(.4, Math.abs(latT));
    }
    this.lat += Math.max(-dt * 1.1, Math.min(dt * 1.1, latT - this.lat));
    const lat = this.lat;
    const T = trail.at(lead.x, lead.z, lead.h, back);
    const tx = T[0] - T[3] * lat, tz = T[1] + T[2] * lat;
    const fx = Math.cos(r.h), fz = -Math.sin(r.h);

    // terlalu jauh tertinggal (mis. tersangkut): pindah ke tempatnya
    if (!lead.walk && Math.hypot(tx - r.x, tz - r.z) > 34) {
      this.place(tx, tz, Math.atan2(-T[3], T[2])); r.v = lead.v; this.rider.stop = 0; return;
    }

    // kecepatan: kejar posisi di formasi; saat menyalip boleh lebih kencang
    const e = (tx - r.x) * fx + (tz - r.z) * fz;
    this.at = back + Math.max(-8, Math.min(12, e));                       // letaknya sekarang di jalur rombongan
    const up = this.man ? 7 : 5;
    let vd = lead.v + Math.max(-3, Math.min(up, e)) * (this.man ? .7 : .6);
    vd = Math.min(vd, lead.v + Math.sqrt(2 * 3.5 * Math.max(0, e - .3)));   // sempat mengerem sebelum melewati tempatnya
    if (lead.v < .15 && e < .9) vd = 0;
    // pemain tepat di belakang: jangan mengendur di depan rodanya, menyingkir dulu atau ikut memacu
    let press = false;
    if (lead.v > 1 && !lead.falling) {
      const dx = r.x - lead.x, dz = r.z - lead.z, c = Math.cos(lead.h), q = -Math.sin(lead.h), gap = dx * c + dz * q, side = Math.abs(dz * c - dx * q);
      if (gap > 0 && side < 1 && gap < 2.6 + Math.max(0, lead.v - r.v) * 1.6) { press = true; vd = Math.max(vd, lead.v + (gap < 2.2 ? .6 : 0)); }
    }
    for (const o of others) {
      if (o === r) continue;
      const dx = o.x - r.x, dz = o.z - r.z, ahead = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
      if (o.falling && ahead > 0 && side < .9 && ahead < 1.6 + r.v * r.v / 11) vd = 0;   // ada yang jatuh di depan: rem
      if (ahead > 0 && ahead < 1.9 && side < .75) vd = Math.min(vd, o.v * (ahead < 1.1 ? .6 : .95));
    }
    // titik yang dikejar ada di samping/belakang (mis. pemain berbelok): pelan dulu sambil memutar
    const Ld = Math.max(2.2, r.v * 1.1), A = trail.at(lead.x, lead.z, lead.h, back + Math.max(-4, e) - Ld);
    const lx = A[0] - A[3] * lat - r.x, lz = A[1] + A[2] * lat - r.z, alpha = Math.atan2(fz * lx - fx * lz, fx * lx + fz * lz);
    if (Math.abs(alpha) > .9 && lead.v > .5 && !press) vd = Math.min(Math.max(vd, 2.2), 3.2);
    // tikungan di depan (mis. belok di pertigaan): kurangi laju sesuai tajamnya
    if (r.v > 3 || vd > 3) {
      const at = this.at;
      let q = trail.at(lead.x, lead.z, lead.h, at);
      for (const f of [4, 8, 12]) {
        const n = trail.at(lead.x, lead.z, lead.h, at - f), k = Math.abs(Math.atan2(q[2] * n[3] - q[3] * n[2], q[2] * n[2] + q[3] * n[3])) / 5;
        if (k > .05) vd = Math.min(vd, Math.max(at < 1 ? lead.v + .2 : 0, Math.sqrt(Math.max(3.2, 3 / k) + 2 * 2.5 * (f - 4))));
        q = n;
      }
    }
    // tembok/pagar tepat di arah laju: rem sampai laju yang aman
    if (r.v > 2.2 && trail.free && trail.free(r.x, r.z)) for (let d = 1; d < 1 + r.v * r.v / 9; d += .8) if (!trail.free(r.x + fx * d, r.z + fz * d)) { vd = Math.min(vd, Math.sqrt(4.4 + 9 * Math.max(0, d - 1))); break; }
    if (trail.cars) vd = Math.min(vd, trail.cars.safe(r));                                     // kendaraan di depan
    vd = Math.max(0, Math.min(r.walk ? WALK_MAX : 12.8, vd));
    if (r.walk && (r.walkT += dt) < .45) vd = 0;
    if (onFoot && !r.walk) vd = 0;                      // berhenti dulu, baru turun
    const a = r.air ? 0 : vd > r.v ? Math.min(press ? 3.6 : lead.rush > .4 ? 2.8 : this.man ? 2.2 : 1.6, (vd - r.v) * (press ? 4 : 1.5)) : Math.max(-7, (vd - r.v) * 7);
    if (a > .05 || (vd > .5 && Math.abs(vd - r.v) < .35)) this.pedal = true;
    else if (a < -.25 || vd < .2) this.pedal = false;
    r.v = Math.max(0, r.v + a * dt);
    // berdiri di pedal saat mengejar, menyalip, atau mengimbangi pemain yang sedang kayuh berdiri
    if (this.pedal && r.v > 2 && (vd - r.v > 1.1 || (lead.rush > .4 && vd > lead.v - .5 && Math.sin(t * .5 + this.phase * 3) > -.4))) this.rushT = .7; else this.rushT = Math.max(0, (this.rushT || 0) - dt);
    r.stepRush(dt, this.rushT > 0 && this.whT <= 0 && !r.walk && a > -1 ? .6 + .3 * Math.min(1, this.zeal) : 0);

    this.roll(dt, alpha, Ld, colliders, radius);
  }

  // kemudi ke titik sejauh Ld di arah alpha (pure pursuit), maju, ganti gigi, engkol; dipakai juga saat balapan (race.js)
  roll(dt, alpha, Ld, colliders, radius) {
    const r = this.ride, b = this.bike;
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
    if (r.walk) { this.pedal = false; r.crankW = 0; }
    else if (r.hopping) r.crankW = r.levelCrank();
    else if (this.pedal) r.crankW = r.v / b.wheelR / b.ratio;
    else { r.crankW *= Math.exp(-dt * 4); if (Math.abs(r.crankW) < .05) r.crankW = 0; }
    this.sync(dt, r.v / b.wheelR);
  }

  sync(dt, wheelW) {
    const r = this.ride, b = this.bike;
    b.animate(dt, { wheelW, frontW: wheelW, crankW: r.crankW, steer: r.steer * 1.4, chain: this.near });
    this.rider.update(Math.max(dt, 1e-3), { v: r.v, pedalling: this.pedal, walk: r.walk || !!(r.fall && r.fall.t > .5), stand: r.stand, dip: r.dip, tilt: r.wp, fall: r.fall, rush: r.rush, sway: r.sway });
    r.pose(this.rider.footDown);
    this.label.position.set(r.x, 2.05 * this.rider.s + r.y - (r.fall ? r.fall.f * 1.1 : 0), r.z);
  }
}

// x di depan y menurut arah hadap y?
const aheadOf = (x, y) => (x.x - y.x) * Math.cos(y.h) - (x.z - y.z) * Math.sin(y.h);

/* Pengatur rombongan: menyimpan urutan (pemain = 'P') dan memutuskan siapa menyalip siapa. */
export class Group {
  constructor() { this.walk = false; this.list = []; this.order = ['P']; this.next = 6; this.t = 0; this.turn = 0; this.lastH = null; this.wave = []; this.passes = 0; }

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
  reset() { this.walk = false; this.order = ['P', ...this.list]; for (const b of this.list) b.man = b.mood = null; this.wave = []; this.assign(); }

  rideOf(o, lead) { return o === 'P' ? lead : o.ride; }

  move(b, to) {
    const o = this.order; o.splice(o.indexOf(b), 1); o.splice(to, 0, b); this.assign();
  }

  plan(dt, lead, trail) {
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
      if (done || m.time > 14 || lead.v < 1) { b.man = null; if (done && b.after) b.mood = { back: -(13 + Math.random() * 7), lat: .3, t: 5 + Math.random() * 4 }; b.after = null; }
    }
    for (const b of this.list) if (b.mood && ((b.mood.t -= dt) <= 0 || lead.v < 1)) b.mood = null;

    // pemain berbelok ke jalan lain, atau teman di depan sudah tidak di jalur pemain: ia kembali ke belakang pemain
    if (p > 0 && lead.v > 1) {
      const back = this.order.slice(0, p).filter(b => trail.route ? trail.off(b.ride.x, b.ride.z) > 5 : this.turn > .35);
      if (back.length) {
        this.order = [...this.order.filter(b => !back.includes(b))]; this.order.splice(this.order.indexOf('P') + 1, 0, ...back);
        for (const b of back) { b.mood = null; b.man = { target: 'P', lat: 1.9, drop: true, time: 0 }; }
        this.wave = []; this.assign(); return;
      }
    }

    // maju/mundur beramai-ramai, satu per satu
    for (let i = this.wave.length - 1; i >= 0; i--) if ((this.wave[i].t -= dt) <= 0) {
      const { b, front } = this.wave.splice(i, 1)[0], q = this.order.indexOf('P'), k = this.order.indexOf(b);
      if (front && k > q) this.pass(b, q); else if (!front && k < q) this.drop(b);
    }

    const cruising = lead.v > 2.4 && this.turn < .2 && !this.walk;
    if (!cruising) { this.next = Math.max(this.next, 1.5); if (lead.v < 1) this.wave = []; return; }
    this.next -= dt;
    if (this.next > 0 || this.wave.length || this.list.filter(b => b.man || b.mood).length > 1) return;
    this.next = 2 + Math.random() * 4.5;
    this.act(trail.route);
  }

  // salip semua orang dari urutan `to` sampai tepat di depan b, lewat kanan
  pass(b, to) {
    const i = this.order.indexOf(b), over = this.order.slice(to, i); if (!over.length) return;
    const lat = Math.max(b.lat, ...over.map(o => o === 'P' ? 0 : o.lat)) + 1.2;
    if (over.includes('P')) this.passes++;
    this.move(b, to); b.mood = null; b.man = { target: over[0], lat: Math.min(2.9, lat), time: 0 };
  }

  // mengendur sampai di belakang pemain
  drop(b) { this.move(b, this.order.indexOf('P')); b.mood = null; b.man = { target: 'P', lat: 1.9, drop: true, time: 0 }; }

  // pilih satu tingkah secara acak, yang bersemangat lebih sering kebagian
  act(R) {
    const o = this.order, p = o.indexOf('P'), free = b => !b.man && !b.mood && !b.ride.falling && !b.ride.walk && b.ride.v > 1.5;
    const pick = l => { let k = Math.random() * l.reduce((s, b) => s + b.zeal, 0); for (const b of l) if ((k -= b.zeal) <= 0) return b; return l[0]; };
    const back = o.slice(p + 1).filter(free), front = o.slice(0, p).filter(free), wide = !R || R.right > 1.1, opt = [];
    if (wide && back.length) {
      opt.push([3, () => this.pass(pick(back), p)]);                                                     // salip pemain
      opt.push([1.5, () => { const b = pick(back); this.pass(b, 0); b.after = 'kabur'; }]);              // serang dari belakang sampai paling depan
    }
    const inner = o.slice(1).filter((b, k) => b !== 'P' && o[k] !== 'P' && free(b));
    if (wide && inner.length) opt.push([1.6, () => { const b = pick(inner); this.pass(b, o.indexOf(b) - 1); }]);   // salip sesama teman
    if (wide && back.length > 2) opt.push([.9, () => { this.wave = back.map((b, k) => ({ b, front: true, t: k * (.8 + Math.random() * .7) })); }]);
    if (front.length) {
      opt.push([1.4, () => this.drop(pick(front))]);
      opt.push([1.3, () => { front[0].mood = { back: -(13 + Math.random() * 8), lat: .3, t: 6 + Math.random() * 5 }; }]);    // kabur
    }
    if (front.length > 2) opt.push([1.2, () => { this.wave = front.map((b, k) => ({ b, front: false, t: (front.length - 1 - k) * (.9 + Math.random() * .6) })); }]);
    const side = [R && R.left > 1.25 ? -1.25 : 0, wide ? 1.3 : 0].filter(Boolean);
    if (side.length && front.length + back.length) opt.push([1.3, () => { pick([...front.slice(-1), ...back.slice(0, 2)]).mood = { back: .1, lat: side[Math.floor(Math.random() * side.length)], t: 6 + Math.random() * 6 }; }]);   // menemani di samping pemain
    if (back.length > 1) opt.push([.7, () => { back[back.length - 1].mood = { back: 12 + Math.random() * 5, lat: .3, t: 5 + Math.random() * 4 }; }]);   // santai lalu mengejar
    let k = Math.random() * opt.reduce((s, q) => s + q[0], 0); for (const q of opt) if ((k -= q[0]) <= 0) { q[1](); break; }
  }

  // gaya: sebagian meniru lompatan/wheelie pemain, dan sesekali iseng sendiri (lebih sering wheelie daripada lompat)
  tricks(dt, lead) {
    const late = b => .12 + Math.max(0, b.slot[0]) / Math.max(4.5, lead.v) + Math.random() * .2;
    if (this.seenHops !== lead.hops) {
      const first = this.seenHops == null; this.seenHops = lead.hops;
      if (!first) for (const b of this.list) if (b.whT <= 0 && Math.random() < .5) b.hopQ.push(late(b));
    }
    const wh = lead.wp > .3;
    if (wh && !this.leadWh) for (const b of this.list) if (Math.random() < .55) b.whQ.push(late(b) + .2);
    this.leadWh = wh;
    if (lead.v < 2.2 || this.walk) return;
    const trick = (b, wait) => {
      if (b.whT > 0 || b.whQ.length || b.hopQ.length) return;
      if (Math.random() < .78) b.whQ.push(wait);
      else { b.hopQ.push(wait); if (Math.random() < .15) b.hopQ.push(wait + .85); }
    };
    for (const b of this.list) {
      if ((b.trickT -= dt) > 0) continue;
      b.trickT = 10 + Math.random() * 16 / b.zeal;
      trick(b, .01);
      const pal = this.list[Math.floor(Math.random() * this.list.length)];
      if (pal !== b && Math.random() < .35) trick(pal, .6);
    }
  }

  step(dt, lead, trail, colliders, radius, camPos) {
    this.t += dt;
    this.plan(dt, lead, trail);
    if (this.walk && !lead.walk && !lead.off && lead.v > 2.5) this.walk = false;   // pemain sudah melaju: semua naik lagi
    this.tricks(dt, lead);
    const others = [lead, ...this.list.map(b => b.ride)];
    for (const b of this.list) {
      b.near = !camPos || Math.hypot(b.ride.x - camPos.x, b.ride.z - camPos.z) < 14;
      b.step(dt, lead, trail, colliders, radius, others, this.t, this.walk);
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
      const k = (m - d) / d, wa0 = i === 0 ? (lead.walk && lead.v < 0 ? 1 : .2) : .5;
      let wa = wa0, wc = 1 - wa;
      if ((a.falling && c.y > .2) || (c.falling && a.y > .2)) continue;           // melompati yang jatuh
      if (a.falling !== c.falling) { wa = a.falling ? 0 : 1; wc = 1 - wa; }       // yang tergeletak tidak terdorong
      // kecepatan saling mendekat; yang menabrak jatuh, yang ditabrak kadang ikut jatuh
      const ux = dx / d, uz = dz / d, va = (Math.cos(a.h) * ux - Math.sin(a.h) * uz) * a.v, vc = -(Math.cos(c.h) * ux - Math.sin(c.h) * uz) * c.v;
      // teman yang bersenggolan saat menyusun barisan tidak langsung jatuh, dan teman tidak pernah menjatuhkan pemain
      const [s, o, oLead] = va >= vc ? [a, c, false] : [c, a, i === 0];
      if (va + vc > (s === lead ? (o.falling ? 2.4 : 3.4) : o.falling ? 3 : 4)) {
        const sv = s.v, ov = o.v;
        if (s.crash(sv * .3) && !o.falling && !oLead && Math.random() < .55) o.crash(ov * .5 + sv * .15);
      }
      a.x -= dx * k * wa; a.z -= dz * k * wa; c.x += dx * k * wc; c.z += dz * k * wc;
    }
  }
}
