import * as THREE from 'three';
import { loadGLTF } from './gltf.js';
import { riderMaterials } from './kitshader.js';

// Pengendara v2: satu tubuh utuh berkulit (rider_v2.glb, dibuat tools/blender/rider_v2.py). Tulangnya datar, tanpa induk:
// tiap frame posisi dan arah tiap tulang dihitung dengan IK 2 tulang (kaki ke pedal, tangan ke grip, badan condong sampai
// tangan terjangkau), lalu kulit dan kain mengikuti lewat bobot sendi.
// Ruang kerja = ruang lokal model sepeda (x depan, y atas, z kanan).

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const GROUND = .004;      // telapak di atas aspal (ruang model)

export const RIDER_DEFAULT = {
  height: 1.70, skin: '#b98a6a', hair: '#1d1915',
  top: 'tee', shirt: '#e9e7e0', print: null, print_color: '#1b1c1f',      // top: tee, boxy (lebar, lengan sampai siku), long (lengan panjang), polo; print: star, sun, text, stripes, sunopen
  necklace: false,        // kalung bandul bulu, pas di atas kaos boxy
  inner: null,            // warna dalaman lengan panjang di balik kaos pendek; null = tanpa dalaman
  shorts: '#1b1c1f', pants: 'cargo', patch: false,                         // pants: cargo atau short
  socks: '#f0f0ee', sock_stripe: '#1b1c1f', shoes: '#2a2b2e', shoe_accent: null, shoe_stripes: false, sole: '#e8e6df', laces: '#e8e6df', laces2: null,
  hair_style: 'curtain',  // curtain, messy, short
  helmet: true, helmet_color: '#f0f0f0', helmet_accent: '#1b1c1f',
  glasses: false, glasses_frame: '#151618', lens: '#202a30', lens2: null,
  face: null,             // ragam wajah [bulat, tirus, kotak], masing-masing 0..1
};

export async function loadRiderAssets(glbUrl, manifestUrl) {
  const tex = u => new THREE.TextureLoader().loadAsync(u), base = manifestUrl.replace(/_parts\.json$/, ''), lite = /_(lite|hp)\./.test(glbUrl);
  const [manifest, gltf, skin, brow, hairA, hairB] = await Promise.all([fetch(manifestUrl).then(r => r.json()), loadGLTF(glbUrl), tex(base + (lite ? '_skin_lite.jpg' : '_skin.jpg')), tex(base + '_brow.png'), tex(base + '_hair_a.png'), tex(base + '_hair_b.png')]);
  for (const t of [hairA, hairB]) { t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = lite ? 2 : 8; }
  skin.colorSpace = brow.colorSpace = THREE.SRGBColorSpace; skin.flipY = brow.flipY = false; skin.anisotropy = lite ? 2 : 8;
  // posisi istirahat tiap tulang
  manifest.bones.forEach(b => {
    const x = V(...b.x), y = V(...b.y), z = V().crossVectors(x, y); b.P = V(...b.p); b.X = x; b.Y = y; b.Z = z;
    b.inv = new THREE.Matrix4().makeBasis(x, y, z).setPosition(b.P).invert();
  });
  const at = n => manifest.bones.find(b => b.name === n), R = {};
  for (const s of 'LR') { const f = at('Forearm_' + s), h = at('Hand_' + s); R[s] = Math.atan2(h.X.dot(f.Z), h.X.dot(f.X)); }
  manifest.twist = R;
  return { gltf, manifest, tex: { skin, brow, hairA, hairB }, lite };
}

// soft: mendekati lurus, jangkauannya dipendekkan berangsur (paling banyak sekitar 1 cm) supaya lutut tidak tersentak
function ik2(A, C, l1, l2, pole, outB, soft = 0) {
  const d0 = C.clone().sub(A), L = l1 + l2, h = soft * L; let d = d0.length();
  if (h && d > L - h) d = L - h * Math.exp((L - h - d) / h);
  d = Math.max(Math.abs(l1 - l2) + 1e-3, Math.min(L - 1e-3, d));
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

const SHADOW = /Head|Limbs|Tee|Inner|Pants|Shoes|Helmet|Hair/;

export class Rider {
  constructor({ gltf, manifest, tex, lite }, cfg) {
    this.dims = manifest.dims; this.twist = manifest.twist;
    this.group = new THREE.Group();
    this.p = {}; this.m = {};
    this.mats = riderMaterials(tex, manifest.dims, lite);
    const bones = manifest.bones.map(b => { const o = new THREE.Bone(); o.name = 'Rider_' + b.name; this.p[o.name] = o; this.group.add(o); return o; });
    this.skeleton = new THREE.Skeleton(bones, manifest.bones.map(b => b.inv));
    gltf.scene.traverse(n => {
      if (!n.isMesh) return;
      const o = new THREE.SkinnedMesh(n.geometry, this.mats[n.material.name]);
      o.name = n.name; o.bind(this.skeleton, new THREE.Matrix4());
      o.boundingSphere = new THREE.Sphere(V(0, .9, 0), 1.5); o.castShadow = SHADOW.test(n.name); o.receiveShadow = true;
      this.m[n.name.replace(/^R_/, '')] = o; this.group.add(o);
    });
    this.stop = 0; this.w = 0; this.gait = 0; this.t = Math.random() * 20; this.yaw = 0; this.glance = 0; this.nextG = 4 + Math.random() * 8; this.fp = false;
    this.applyCfg(cfg);
  }

  applyCfg(cfg) {
    const c = this.cfg = Object.assign({}, RIDER_DEFAULT, cfg || {});
    this.mats.paint(c);
    this.s = c.height / 1.70;
    const f = c.face || [0, 0, 0];
    for (const o of Object.values(this.m)) if (o.morphTargetInfluences) o.morphTargetInfluences.forEach((_, i, a) => { a[i] = i === 3 ? +!!c.helmet : f[i] || 0; });
    for (const o of this.skeleton.bones) o.scale.setScalar(this.s);
    this.show();
  }

  // bagian yang tampak; fp = kamera mata, kepala disembunyikan supaya tidak menutupi pandangan
  show(fp = this.fp) {
    const c = this.cfg, m = this.m; this.fp = fp;
    m.Tee_long.visible = c.top === 'long'; m.Tee_boxy.visible = c.top === 'boxy'; m.Tee_short.visible = c.top !== 'long' && c.top !== 'boxy'; m.Necklace.visible = !!c.necklace; m.Collar.visible = c.top === 'polo'; m.Inner.visible = !!c.inner && c.top !== 'long';
    for (const k of ['cargo', 'short']) m['Pants_' + k].visible = c.pants === k || (k === 'cargo' && !m['Pants_' + c.pants]);
    for (const k of ['Head', 'Eyes', 'Brows']) m[k].visible = !fp;
    for (const k of ['curtain', 'messy']) m['Hair_' + k].visible = !fp && c.hair_style === k;
    for (const k of ['Helmet', 'Liner', 'Straps']) m[k].visible = !fp && !!c.helmet;
    for (const k of ['Glasses', 'Lens']) m[k].visible = !fp && !!c.glasses;
  }

  eyePoint(out) { const e = this.dims.eye; return this.p.Rider_Head.localToWorld(out.set(e[0], e[1], 0)); }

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
    const s = this.s, D = this.dims, b = this.bike; pedalling = !!pedalling;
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
      hip.add(V(.17 * rush, (.045 + .03 * lv * lv) * rush * s, 0)); hip.z *= 1 - .8 * rush; hip.z -= sway * .12;
    }
    if (tilt > 0) hip.x -= .05 * Math.min(1, tilt / .6);
    const g2 = this.gait * Math.PI * 2;
    if (w > 0) hip.lerp(V(-.02, (D.thigh + D.shin) * s * .965 + D.ankle_h * s + GROUND - .012 * this.amp * (1 + Math.cos(g2 * 2)), -.43), w);
    if (f > 0) hip.lerp(side0, f);
    // panggul condong ke depan; badan dicari agar tangan terjangkau
    const gL = V(), gR = V(); this.gripPoints(gL, gR);
    const handDir = V(.64, -.77, 0).lerp(V(1, -.08, 0), f).normalize();
    // menuntun: tangan kiri di setang, tangan kanan memegang sadel
    if (w > 0) gR.lerp(this.saddlePoint().add(V(.05, .02, -.05)), w);
    const wL = gL.clone().addScaledVector(handDir, -D.grip * s), wR = gR.clone().addScaledVector(handDir, -D.grip * s);
    if (f > 0) { wL.lerp(V(.50 * s, .05, side0.z - .36 * s), f); wR.lerp(V(.62 * s, .05, side0.z + .25 * s), f); }
    // kedua tangan harus terjangkau (saat setang dibelokkan grip luar maju jauh)
    this.t += dt; this.mats.wind.set(this.t, Math.min(1.1, Math.abs(v) / 8)); const breath = Math.sin(this.t * (v > 5 ? 3.1 : 1.9)), rock = pedalling ? Math.sin(b.crankA) * (1 - f) * (1 - w) : 0;
    const reach = (D.upper + D.fore) * s * .945, shz = D.shoulder_half * s, P = this.p;
    const pelvisTilt = (.50 - .42 * w) * (1 - f) + 1.5 * f;
    const turn = (a, x, y, o) => V(o.x + (x * Math.cos(a) + y * Math.sin(a)) * s, o.y + (y * Math.cos(a) - x * Math.sin(a)) * s, o.z);   // titik (depan, atas) pada badan yang condong sebesar a
    const waist = turn(pelvisTilt, 0, D.pelvis_to_waist, hip);
    // tangan terjauh yang menentukan, dengan peralihan halus: tanpa itu badan memantul tajam tiap sepeda digoyang dari satu sisi ke sisi lain
    const soft = .006 + .07 * rush;
    const far = m => { const q = turn(m, ...D.shoulder, waist); const l = Math.hypot(wL.x - q.x, wL.y - q.y, wL.z + shz - q.z), r = Math.hypot(wR.x - q.x, wR.y - q.y, wR.z - shz - q.z); return (l + r + Math.hypot(l - r, soft)) / 2; };
    let lo = .05, hi = 1.45;
    for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (far(m) > reach) lo = m; else hi = m; }
    const phi = ((lo + hi) / 2 * (1 - w) + .10 * w) * (1 - f) + 1.53 * f;
    const fwd = V(1, 0, 0), side = V(0, 0, 1);
    const axis = (a, roll = 0) => V(Math.sin(a), Math.cos(a), 0).applyAxisAngle(fwd, roll), put = (n, o, a, yaw = 0, roll = 0) => place(P[n], o, o.clone().sub(axis(a, roll)), V(Math.cos(a), -Math.sin(a), 0).applyAxisAngle(axis(a), -yaw));
    put('Rider_Pelvis', hip, pelvisTilt, 0, rock * .035);
    // punggung melengkung: dada lebih rebah daripada pinggang, bahu tetap di tempat yang terjangkau tangan
    const curl = .30 * Math.min(1, phi) * (1 - f), chestA = phi + curl, shMid = turn(phi, ...D.shoulder, waist);
    shMid.y += breath * .0022; shMid.z += rock * .010;
    const chest = turn(chestA, D.chest[0] - D.shoulder[0], D.chest[1] - D.shoulder[1], shMid);
    put('Rider_Chest', chest, chestA, rock * .04, rock * .03);
    const s1 = turn(pelvisTilt, D.spine[0], D.spine[1], waist), s2 = turn(chestA, D.spine[0] - D.chest[0], D.spine[1] - D.chest[1], chest);
    put('Rider_Spine', s1.lerp(s2, .5), (pelvisTilt + chestA) / 2);
    // kepala: menoleh ke arah belokan, sesekali melirik ke samping
    if ((this.nextG -= dt) < 0) { this.glance = this.glance ? 0 : (Math.random() < .5 ? -1 : 1) * (.25 + Math.random() * .4); this.nextG = this.glance ? .7 + Math.random() : 5 + Math.random() * 10; }
    const wantYaw = (Math.max(-.7, Math.min(.7, Math.atan2(gL.x - gR.x, Math.abs(gR.z - gL.z)) * 1.1 * (1 - w))) + this.glance) * (1 - f);
    this.yaw += (wantYaw - this.yaw) * Math.min(1, dt * 5);
    const neckBase = turn(chestA, D.neck_base[0] - D.shoulder[0], D.neck_base[1] - D.shoulder[1], shMid);
    const headA = (.10 + .10 * phi + tilt * .85 + breath * .006) * (1 - f) + .8 * f, neckA = chestA * .42 + headA * .58 + .12 * (1 - f);
    put('Rider_Neck', neckBase, neckA, this.yaw * .45);
    put('Rider_Head', turn(neckA, 0, D.neck, neckBase), headA, this.yaw);

    // lengan
    for (const [sd, sg, w] of [['L', -1, wL], ['R', 1, wR]]) {
      const sh = shMid.clone(); sh.z += sg * shz;
      const el = V(), pole = V(-.30, -.62, sg * .85 * (1 - .6 * wk)).lerp(V(0, .12, sg), f);
      sh.addScaledVector(el.subVectors(w, sh).normalize(), .014 * s);                       // tulang belikat ikut maju
      const cl = turn(chestA, D.clav[0] - D.shoulder[0], D.clav[1] - D.shoulder[1], shMid); cl.z += sg * D.clav[2] * s;
      place(P['Rider_Clav_' + sd], cl, sh, V(Math.cos(chestA * .7), -Math.sin(chestA * .7), 0));
      const wr = ik2(sh, w, D.upper * s, D.fore * s, pole, el);
      const u = V().subVectors(wr, sh).normalize(), inn = sh.clone().addScaledVector(u, V().subVectors(el, sh).dot(u)).sub(el).normalize().addScaledVector(pole.normalize(), -.15);
      const F = P['Rider_Forearm_' + sd], H = P['Rider_Hand_' + sd], T = P['Rider_ForeTwist_' + sd];
      place(P['Rider_UpperArm_' + sd], sh, el, inn); place(F, el, wr, inn);
      const hf = V(-handDir.y, handDir.x, 0); place(H, wr, V().addVectors(wr, handDir), hf);
      // puntiran tangan dibagi ke lengan bawah supaya pergelangan tidak terpilin
      const fx = V(1, 0, 0).applyQuaternion(F.quaternion), fz = V(0, 0, 1).applyQuaternion(F.quaternion), hx = V(1, 0, 0).applyQuaternion(H.quaternion);
      let a = Math.atan2(hx.dot(fz), hx.dot(fx)) - this.twist[sd]; a = Math.atan2(Math.sin(a), Math.cos(a)) * .55;
      place(T, el.clone().lerp(wr, .5), wr, fx.multiplyScalar(Math.cos(a)).addScaledVector(fz, Math.sin(a)));
    }

    // tungkai
    for (const [side, sg, ped] of [['L', -1, 'Pedal_Left'], ['R', 1, 'Pedal_Right']]) {
      const hp = hip.clone().add(V(0, 0, sg * D.hip_half * s));
      let ball, pitch;
      if (side === 'L' && st > .01) {
        const pp = this.pedalPoint(ped, V()).add(V(0, .009, 0));
        const ground = V(hip.x + .02, .02, -.3);
        ball = pp.lerp(ground, st); pitch = -.12 * (1 - st);
      } else {
        ball = this.pedalPoint(ped, V()).add(V(0, .009, 0));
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
      const an = ik2(hp, ankle, D.thigh * s, D.shin * s, V(1, .15, sg * .12).lerp(V(.1, -.05, sg), f), kn, .035 * rush);
      const knF = f > 0 ? V(1, 0, 0).lerp(V(.1, -1, 0), f) : fwd;        // tengkurap: lutut menghadap aspal
      place(P['Rider_Thigh_' + side], hp, kn, knF);
      place(P['Rider_Shin_' + side], kn, an, knF);
      place(P['Rider_Foot_' + side], an, an.clone().addScaledVector(fy, -1), fx);
    }
    this.footDown = st * (1 - w);
  }
}
