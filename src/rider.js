import * as THREE from 'three';
import { loadGLTF } from './gltf.js';

// Pengendara dari segmen kaku (rider_v1.glb). Pose dihitung tiap frame dengan IK 2 tulang:
// kaki ke pedal, tangan ke grip, badan condong sampai tangan terjangkau.
// Ruang kerja = ruang lokal model sepeda (x depan, y atas, z kanan).

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const GROUND = .012;      // telapak di atas aspal (ruang model)

export const RIDER_DEFAULT = {
  height: 1.70, skin: '#b98a6a', hair: '#1d1915',
  jersey: '#1f3f7a', jersey_accent: '#f2f2f2', sleeve: 'short',
  shorts: '#1b1c1f', pants: 'short', socks: '#ededed',
  shoes: '#2a2b2e', sole: '#e8e6df', gloves: '#1b1c1f',
  helmet: true, helmet_color: '#f0f0f0', helmet_accent: '#1b1c1f',
  glasses: true, glasses_frame: '#151618', lens: '#202a30',
};

export async function loadRiderAssets(glbUrl, manifestUrl) {
  const manifest = await fetch(manifestUrl).then(r => r.json());
  const gltf = await loadGLTF(glbUrl);
  return { gltf, manifest };
}

function ik2(A, C, l1, l2, pole, outB) {
  const d0 = C.clone().sub(A), d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(l1 + l2 - 1e-3, d0.length()));
  const dir = d0.normalize();
  const a = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const n = pole.clone().addScaledVector(dir, -pole.dot(dir)).normalize();
  outB.copy(A).addScaledVector(dir, l1 * a).addScaledVector(n, l1 * Math.sqrt(Math.max(0, 1 - a * a)));
  return A.clone().addScaledVector(dir, d);           // ujung yang benar-benar tercapai
}

const _e = new THREE.Euler(), _m = new THREE.Matrix4(), _x = V(), _y = V(), _z = V();
// letakkan segmen: origin di A, sumbu -Y lokal menuju B (atau +Y bila up=true), +X sedekat mungkin ke front
function place(obj, A, B, front, up = false) {
  _y.subVectors(A, B); if (up) _y.negate(); _y.normalize();
  _x.copy(front).addScaledVector(_y, -front.dot(_y)).normalize();
  _z.crossVectors(_x, _y);
  _m.makeBasis(_x, _y, _z);
  obj.quaternion.setFromRotationMatrix(_m);
  obj.position.copy(A);
}

export class Rider {
  constructor({ gltf, manifest }, cfg) {
    this.dims = manifest.dims;
    this.group = new THREE.Group();
    this.p = {};
    this.mats = {};
    const scene = gltf.scene.clone(true);
    scene.traverse(n => {
      if (n.isMesh) {
        n.castShadow = true;
        n.material = n.material.clone();
        n.material.envMapIntensity = .55;
        (this.mats[n.material.name] = this.mats[n.material.name] || []).push(n.material);
      }
    });
    for (const c of [...scene.children]) { this.p[c.name] = c; this.group.add(c); }
    this.stop = 0; this.w = 0; this.gait = 0;
    this.applyCfg(cfg);
  }

  applyCfg(cfg) {
    const c = this.cfg = Object.assign({}, RIDER_DEFAULT, cfg || {});
    const set = (name, hex, rough) => { for (const m of this.mats[name] || []) { m.color.set(hex); if (rough != null) m.roughness = rough; } };
    set('MAT_R_Skin', c.skin); set('MAT_R_Hair', c.hair);
    set('MAT_R_Jersey', c.jersey); set('MAT_R_Jersey_Accent', c.jersey_accent);
    set('MAT_R_Arm_Lower', c.sleeve === 'long' ? c.jersey : c.skin);
    set('MAT_R_Shorts', c.shorts);
    set('MAT_R_Thigh_Lower', c.pants === 'short' ? c.skin : c.shorts);
    set('MAT_R_Shin_Upper', c.pants === 'long' ? c.shorts : c.skin);
    set('MAT_R_Socks', c.pants === 'long' ? c.shorts : c.socks);
    set('MAT_R_Shoe', c.shoes); set('MAT_R_Shoe_Sole', c.sole); set('MAT_R_Gloves', c.gloves);
    set('MAT_R_Helmet', c.helmet_color); set('MAT_R_Helmet_Accent', c.helmet_accent);
    set('MAT_R_Glasses', c.glasses_frame); set('MAT_R_Lens', c.lens);
    if (this.p.Rider_Helmet) this.p.Rider_Helmet.visible = !!c.helmet;
    if (this.p.Rider_Glasses) this.p.Rider_Glasses.visible = !!c.glasses;
    this.s = c.height / 1.70;
    for (const o of Object.values(this.p)) o.scale.setScalar(this.s);
  }

  // cari titik sadel & grip pada sepeda (dipanggil saat sepeda/varian berganti)
  attach(bike) {
    this.bike = bike;
    bike.model.add(this.group);
    bike.model.updateMatrixWorld(true);
    const inv = bike.model.matrixWorld.clone().invert();
    const vis = o => { for (let n = o; n && n !== bike.model; n = n.parent) if (!n.visible) return false; return true; };
    const v = V();
    let sad = null;
    this.grip = null;
    bike.model.traverse(n => {
      if (!n.isMesh || !vis(n)) return;
      const name = n.material && n.material.name, pos = n.geometry.attributes.position;
      if (name === 'MAT_Saddle' && !sad) {
        const b = new THREE.Box3();
        for (let i = 0; i < pos.count; i++) b.expandByPoint(v.fromBufferAttribute(pos, i));
        sad = { mesh: n, local: V((b.min.x + b.max.x) / 2, b.max.y, (b.min.z + b.max.z) / 2), box: b };
      } else if (name === 'MAT_Grips') {
        const acc = { L: V(), R: V(), nL: 0, nR: 0 };
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i);
          const m = v.clone().applyMatrix4(n.matrixWorld).applyMatrix4(inv);
          if (m.z < 0) { acc.L.add(v); acc.nL++; } else { acc.R.add(v); acc.nR++; }
        }
        if (acc.nL && acc.nR) this.grip = { mesh: n, L: acc.L.divideScalar(acc.nL), R: acc.R.divideScalar(acc.nR) };
      }
    });
    this.sad = sad;
  }

  saddlePoint() {
    if (!this.sad) return V(-.3, .88, 0);
    const p = this.sad.local.clone().applyMatrix4(this.sad.mesh.matrixWorld);
    const q = this.bike.model.worldToLocal(p);
    q.x -= .025; q.z = 0;
    return this.toBody(q);
  }

  gripPoints(outL, outR) {
    const g = this.grip, inv = this.bike.model.matrixWorld.clone().invert();
    outL.copy(g.L).applyMatrix4(g.mesh.matrixWorld).applyMatrix4(inv);
    outR.copy(g.R).applyMatrix4(g.mesh.matrixWorld).applyMatrix4(inv);
    this.toBody(outL); this.toBody(outR);
  }

  pedalPoint(name, out) {
    const p = this.bike.part[name];
    p.getWorldPosition(out);
    return this.toBody(this.bike.model.worldToLocal(out));
  }

  toBody(p) { const g = this.group; return g.rotation.x ? p.sub(g.position).applyEuler(_e.set(-g.rotation.x, 0, 0)) : p; }

  // walk: turun dan menuntun di sisi kiri sepeda; stand/dip: sikap saat melompat dan mendarat (lihat physics.js)
  update(dt, { v, pedalling, walk = false, stand = 0, dip = 0, tilt = 0, fall = null, rush = 0, sway = 0 }) {
    if (!this.bike || !this.grip) return;
    const s = this.s, D = this.dims, b = this.bike;
    // jatuh: pengendara lepas dari kemiringan sepeda, jadi ruang kerjanya diputar balik sebesar c (lihat Ride.stepFall)
    const f = fall ? fall.f : 0, m = b.model.position, G = this.group;
    if (fall) {
      G.rotation.x = -fall.a * fall.c;
      G.position.copy(m).applyEuler(G.rotation).sub(m).add(V(0, -fall.h * fall.c, 0).applyEuler(_e.set(-fall.a, 0, 0)));
    } else if (sway) {      // kayuh berdiri: sepeda bergoyang di bawah badan, badannya sendiri hampir tegak
      G.rotation.x = -.68 * sway; G.position.copy(m).applyEuler(G.rotation).sub(m);
    } else { G.rotation.x = 0; G.position.set(0, 0, 0); }
    const side0 = V(-.12, .13 * s, -.36);     // panggul saat tengkurap, di sisi kiri sepeda
    b.model.updateMatrixWorld(true);
    // berhenti: turun dari sadel ke top tube, kaki kiri menapak
    const wantStop = v < .35 && !pedalling && stand < .05 ? 1 : 0;
    this.stop += (wantStop - this.stop) * Math.min(1, dt * (wantStop ? 2.5 : stand > .05 ? 16 : 5));
    this.w += Math.max(-dt * 2.4, Math.min(dt * 2.2, (walk ? 1 : 0) - this.w));
    const w = this.w * this.w * (3 - 2 * this.w), wk = w, STEP = .27 * s;
    this.gait += v * dt / (STEP * 4);                    // satu putaran = dua langkah; mundur = diputar terbalik
    this.amp = (this.amp || 0) + (Math.min(1, Math.abs(v) / .6) * w - (this.amp || 0)) * Math.min(1, dt * 8);
    const st = this.stop * this.stop * (3 - 2 * this.stop);

    const hip = this.saddlePoint().add(V(-.005, .07 * s, 0));
    hip.add(V(.13 * st, -.2 * st, 0));
    hip.add(V(.10 * stand, (.10 * stand - .05 * dip) * s, 0));
    if (rush > 0) {
      const lv = Math.cos(b.crankA - b.crankLevel);        // ±1 = pedal rata, 0 = satu kaki lurus di bawah
      hip.add(V(.17 * rush, (.075 + .03 * lv * lv) * rush * s, 0)); hip.z *= 1 - .8 * rush; hip.z -= sway * .12;
    }
    if (tilt > 0) hip.x -= .05 * Math.min(1, tilt / .6);
    const g2 = this.gait * Math.PI * 2;
    if (w > 0) hip.lerp(V(-.02, (D.thigh + D.shin) * s * .965 + D.ankle_h * s + GROUND - .012 * this.amp * (1 + Math.cos(g2 * 2)), -.43), w);
    if (f > 0) hip.lerp(side0, f);
    // panggul condong ke depan; badan dicari agar tangan terjangkau
    const gL = V(), gR = V(); this.gripPoints(gL, gR);
    const handDir = V(.55, -.83, 0).lerp(V(1, -.08, 0), f).normalize();
    // menuntun: tangan kiri di setang, tangan kanan memegang sadel
    if (w > 0) gR.lerp(this.saddlePoint().add(V(.05, .02, -.05)), w);
    const wL = gL.clone().addScaledVector(handDir, -.075 * s), wR = gR.clone().addScaledVector(handDir, -.075 * s);
    if (f > 0) { wL.lerp(V(.50 * s, .05, side0.z - .36 * s), f); wR.lerp(V(.62 * s, .05, side0.z + .25 * s), f); }
    // kedua tangan harus terjangkau (saat setang dibelokkan grip luar maju jauh)
    const reach = (D.upper + D.fore) * s * .92, tl = (D.torso - .03) * s, shz = D.shoulder_half * s;
    const pelvisTilt = (.55 - .47 * w) * (1 - f) + 1.5 * f;
    const pelvisUp = V(Math.sin(pelvisTilt), Math.cos(pelvisTilt), 0);
    const waist = hip.clone().addScaledVector(pelvisUp, D.pelvis_to_waist * s);
    const far = m => {
      const x = waist.x + Math.sin(m) * tl, y = waist.y + Math.cos(m) * tl;
      return Math.max(Math.hypot(wL.x - x, wL.y - y, wL.z + shz - waist.z), Math.hypot(wR.x - x, wR.y - y, wR.z - shz - waist.z));
    };
    let lo = .05, hi = 1.45;
    for (let k = 0; k < 22; k++) {
      const m = (lo + hi) / 2;
      if (far(m) > reach) lo = m; else hi = m;
    }
    const phi = ((lo + hi) / 2 * (1 - w) + .13 * w) * (1 - f) + 1.53 * f, tDir = V(Math.sin(phi), Math.cos(phi), 0);
    const fwd = V(1, 0, 0), P = this.p;
    place(P.Rider_Pelvis, hip, hip.clone().addScaledVector(pelvisUp, -1), fwd);
    // badan: sumbu +Y = tDir, depan tegak lurus
    const tFront = V(Math.cos(phi), -Math.sin(phi), 0);
    place(P.Rider_Torso, waist, waist.clone().addScaledVector(tDir, -1), tFront);
    const neckBase = waist.clone().addScaledVector(tDir, (D.torso + .045) * s).addScaledVector(tFront, -.005 * s);
    const nDir = tDir.clone().lerp(UP, .55).normalize();
    place(P.Rider_Neck, neckBase, neckBase.clone().addScaledVector(nDir, -1), V(nDir.y, -nDir.x, 0));
    const headBase = neckBase.clone().addScaledVector(nDir, D.neck * s);
    const hDir = V(Math.sin(tilt * .85), Math.cos(tilt * .85), 0).lerp(tDir, .15).lerp(V(.72, .69, 0), f).normalize(), hFront = V(hDir.y, -hDir.x, 0);
    for (const k of ['Rider_Head', 'Rider_Hair', 'Rider_Helmet', 'Rider_Glasses']) if (P[k]) place(P[k], headBase, headBase.clone().addScaledVector(hDir, -1), hFront);

    // lengan
    const shMid = waist.clone().addScaledVector(tDir, tl);
    for (const [side, sg, w] of [['L', -1, wL], ['R', 1, wR]]) {
      const sh = shMid.clone().add(V(0, 0, sg * D.shoulder_half * s));
      const el = V();
      const pole = V(-.35, -.55, sg * .9 * (1 - .6 * wk)).lerp(V(0, .12, sg), f);
      const wr = ik2(sh, w, D.upper * s, D.fore * s, pole, el);
      place(P['Rider_UpperArm_' + side], sh, el, fwd);
      place(P['Rider_Forearm_' + side], el, wr, fwd);
      place(P['Rider_Hand_' + side], wr, wr.clone().add(handDir), V(.83, .55, 0));
    }

    // tungkai
    for (const [side, sg, ped] of [['L', -1, 'Pedal_Left'], ['R', 1, 'Pedal_Right']]) {
      const hp = hip.clone().add(V(0, 0, sg * D.hip_half * s));
      let ball, pitch;
      if (side === 'L' && st > .01) {
        const pp = this.pedalPoint(ped, V()).add(V(0, .016, 0));
        const ground = V(hip.x + .02, .02, -.3);
        ball = pp.lerp(ground, st); pitch = -.12 * (1 - st);
      } else {
        ball = this.pedalPoint(ped, V()).add(V(0, .016, 0));
        const ca = b.crankA + (side === 'L' ? Math.PI : 0);
        pitch = -.18 + .16 * Math.sin(ca + .6);
      }
      if (w > 0) {
        // melangkah: setengah putaran menapak (diam terhadap tanah), setengah lagi kaki diayun
        const p = ((this.gait + (side === 'L' ? 0 : .5)) % 1 + 1) % 1, sw = p > .5 ? (p - .5) * 2 : 0;
        const k = p <= .5 ? 1 - 4 * p : -Math.cos(sw * Math.PI), up = Math.sin(sw * Math.PI);
        const t = V(-.02 + D.ball_x * s * .55 + k * STEP * this.amp, GROUND + .075 * up * this.amp, -.43 + sg * .085 * s);
        ball.lerp(t, w);
        if (side === 'R') { const o = Math.sin(w * Math.PI); ball.x -= .42 * o; ball.y += .5 * o; }   // kaki kanan melewati belakang sadel
        pitch = pitch * (1 - w) + w * this.amp * (-.22 * up + .10 * k * (p <= .5 ? 1 : 0));
      }
      if (f > 0) { ball.lerp(V(side0.x - (side === 'L' ? .80 : .66) * s, .03, side0.z + sg * .17 * s), f); pitch = pitch * (1 - f) - 1.3 * f; }
      const fx = V(Math.cos(pitch), Math.sin(pitch), 0), fy = V(-Math.sin(pitch), Math.cos(pitch), 0);
      const ankle = ball.clone().addScaledVector(fx, -D.ball_x * s).addScaledVector(fy, D.ankle_h * s);
      const kn = V();
      const an = ik2(hp, ankle, D.thigh * s, D.shin * s, V(1, .15, sg * .12).lerp(V(.1, -.05, sg), f), kn);
      place(P['Rider_Thigh_' + side], hp, kn, fwd);
      place(P['Rider_Shin_' + side], kn, an, fwd);
      place(P['Rider_Foot_' + side], an, an.clone().addScaledVector(fy, -1), fx);
    }
    this.footDown = st * (1 - w);
  }
}
