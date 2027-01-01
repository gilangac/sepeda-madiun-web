import * as THREE from 'three';
import { loadGLTF } from './gltf.js';
import { mergeParts } from './hemat.js';

const TAU = Math.PI * 2;
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const FIN = {
  asli: {}, krom: { m: 1, r: .06 }, metalik: { m: 1, r: .26 }, glossy: { m: 0, r: .2 },
  doff: { m: 0, r: .68 }, anodize: { m: .75, r: .36 }, pelangi: { m: 1, r: .18, rb: true },
};
const ACC = [['Bell', ['Bell', 'Bell_Curved']], ['Wheel_Reflectors_Front'], ['Wheel_Reflectors_Rear'], ['Seatpost_Reflector'], ['Seatpost_Seal']];
const REAR_SPIN = /^(Tire_Rear|Hub_Rear|Rim_.*_Rear|Rotor_Rear|Wheel_Reflectors_Rear)$/;
const FRONT_SPIN = /^(Tire_Front|Hub_Front|Rim_.*_Front|Rotor_Front|Wheel_Reflectors_Front)$/;
const MAXL = 160;

function rbHook(sh) {
  sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  {
    float fr=1.0-abs(dot(normalize(normal),normalize(vViewPosition)));
    float k=fr*1.5+sin(vViewPosition.x*38.0+vViewPosition.y*21.0)*0.06;
    vec3 rb=0.5+0.5*cos(6.28318*(vec3(0.0,0.33,0.67)+k));
    diffuseColor.rgb=pow(rb,vec3(2.2))*0.95;
  }`);
}

function plateGeo(p, h, th, seg) {
  const r = h / 2, w = h * .36, s = new THREE.Shape();
  s.moveTo(0, -r);
  s.absarc(p, 0, r, -Math.PI / 2, Math.PI / 2, false);
  s.quadraticCurveTo(p / 2, w, 0, r);
  s.absarc(0, 0, r, Math.PI / 2, Math.PI * 1.5, false);
  s.quadraticCurveTo(p / 2, -w, p, -r);
  s.lineTo(0, -r);
  const g = new THREE.ExtrudeGeometry(s, { depth: th, bevelEnabled: false, curveSegments: seg });
  g.translate(0, 0, -th / 2);
  return g;
}

export async function loadBikeAssets(glbUrl, manifestUrl, onProgress) {
  const manifest = await fetch(manifestUrl).then(r => r.json());
  const gltf = await loadGLTF(glbUrl, onProgress);
  return { gltf, manifest };
}

// gambar dua mata rantai untuk pita rantai di HP
let LINK = null;
function linkTex() {
  if (LINK) return LINK; const c = document.createElement('canvas'); c.width = 64; c.height = 16; const g = c.getContext('2d');
  g.fillStyle = '#333'; g.fillRect(0, 0, 64, 16); for (const [x, s] of [[1, '#fff'], [33, '#aaa']]) { g.fillStyle = s; g.fillRect(x, 2, 29, 12); g.fillStyle = '#444'; g.beginPath(); g.arc(x + 7, 8, 3, 0, 7); g.arc(x + 22, 8, 3, 0, 7); g.fill(); }
  LINK = new THREE.CanvasTexture(c); LINK.wrapS = THREE.RepeatWrapping; LINK.colorSpace = THREE.SRGBColorSpace; LINK.anisotropy = 4; return LINK;
}

export class Bike {
  constructor({ gltf, manifest, simple = false }, cfg) {
    this.simple = simple;                // sepeda teman: lengkung mata rantai lebih sederhana (di layar hanya 1-2 piksel)
    this.manifest = manifest;
    this.rig = manifest.rig;
    this.cfg = cfg;
    this.root = new THREE.Group();      // posisi + arah hadap
    this.lean = new THREE.Group();      // miring di garis kontak ban
    this.model = gltf.scene;
    this.root.add(this.lean);
    this.lean.add(this.model);
    const r = this.rig;
    this.wheelbase = r.front[0] - r.rear[0];
    this.wheelR = r.wheel_r;
    this.model.position.set(-(r.front[0] + r.rear[0]) / 2, -r.front_contact[1], 0);
    this.index();
    this.buildChain();
    this.applyCfg(cfg);
    this.crankA = 0; this.chainS = 0;
    const pr = this.pos0.Pedal_Right; this.crankLevel = pr ? Math.atan2(pr.y, pr.x) : 0;   // sudut engkol saat kedua pedal rata
    this.gearPos = this.gearTarget = this.clampGear(cfg.gear ?? 6);
    this.key = '';
  }

  index() {
    this.matMap = {}; this.orig = {}; this.part = {}; this.pos0 = {};
    this.model.traverse(n => {
      const pk = (n.userData && n.userData.name) || n.name;
      if (pk && !this.part[pk]) { this.part[pk] = n; this.pos0[pk] = n.position.clone(); }
      if (n.isMesh) {
        n.castShadow = true;
        for (const mt of (Array.isArray(n.material) ? n.material : [n.material])) {
          if (!mt) continue;
          mt.envMapIntensity = 1.2;
          const nm = mt.name || '?';
          (this.matMap[nm] = this.matMap[nm] || []);
          if (!this.matMap[nm].includes(mt)) this.matMap[nm].push(mt);
          if (!this.orig[nm]) this.orig[nm] = { c: mt.color.clone(), m: mt.metalness, r: mt.roughness };
        }
      }
    });
    this.spinRear = []; this.spinFront = [];
    for (const [n, o] of Object.entries(this.part)) {
      if (REAR_SPIN.test(n)) this.spinRear.push(o);
      else if (FRONT_SPIN.test(n)) this.spinFront.push(o);
    }
  }

  selected(g) {
    const list = this.manifest.variant_groups[g] || [];
    return this.cfg.groups?.[g] || list.find(p => this.manifest.parts[p]?.default_visible) || list[0];
  }

  applyCfg(cfg) {
    this.cfg = cfg = Object.assign({ mats: {}, groups: {}, acc: {}, steer: 0, seat: 0, hp: 0, gear: 6 }, cfg);
    for (const [name, list] of Object.entries(this.matMap)) {
      const o = this.orig[name], s = cfg.mats[name], f = FIN[s ? s[1] : 'asli'] || FIN.asli;
      for (const m of list) {
        if (s) m.color.set(s[0]); else m.color.copy(o.c);
        m.metalness = f.m ?? o.m; m.roughness = f.r ?? o.r;
        const rb = !!f.rb;
        if (!!m.userData.rb !== rb) {
          m.userData.rb = rb; m.onBeforeCompile = rb ? rbHook : () => {};
          m.customProgramCacheKey = rb ? () => 'rb' : () => 'std'; m.needsUpdate = true;
        }
      }
    }
    for (const [g, list] of Object.entries(this.manifest.variant_groups)) {
      if (g === 'accessory') continue;
      const sel = this.selected(g);
      for (const p of list) if (this.part[p]) this.part[p].visible = p === sel;
    }
    for (const [k, names] of ACC) {
      const on = cfg.acc[k] ?? !!this.manifest.parts[k]?.default_visible;
      for (const p of (names || [k])) if (this.part[p]) this.part[p].visible = on;
    }
    const sp = this.part.Seatpost;
    if (sp) sp.position.copy(this.pos0.Seatpost).addScaledVector(V(...this.rig.seatpost_dir), cfg.seat / 1000);
    const top = this.part.Handlepost_Straight_Top, cab = this.part.Handlepost_Straight_Cables;
    const d = V(...this.rig.hp_dir), off = (cfg.hp || 0) / 1000;
    if (top) top.position.copy(this.pos0.Handlepost_Straight_Top).addScaledVector(d, off);
    if (cab) cab.scale.y = 1 + off * d.y / this.rig.hp_cable_h;
    const sel = this.selected('chainring') || 'Chainring_56T';
    const n = parseInt(sel.replace(/\D/g, ''), 10);
    this.ringN = this.rig.chainring_r[n] ? n : 56;
    this.key = '';
    if (this.merged) this.merge(this.castMin);
  }

  // gabung bagian yang bergerak bersama (sekitar 100 mesh menjadi belasan); diulang tiap warna atau varian diganti
  merge(castMin) {
    this.merged?.free(); this.castMin = castMin;
    const p = this.part, own = ['Crank_Right', 'Pedal_Right', 'Pedal_Left', 'Fork', 'RD_Knuckle', 'RD_Cage', 'Cassette', 'Jockey_Upper', 'Jockey_Lower'].map(k => p[k]).filter(Boolean);
    this.merged = mergeParts(this.model, new Set([...own, ...this.spinRear, ...this.spinFront]), [this.spinRear, this.spinFront], castMin);
  }

  clampGear(g) { return Math.max(0, Math.min(this.rig.cassette.length - 1, g)); }
  setGear(g) { this.gearTarget = this.clampGear(g); }
  get cog() { return this.rig.cassette[this.gearTarget]; }
  get ratio() { return this.crR && this.cogR ? this.crR / this.cogR : this.ringN / this.cog; }

  /* ---------- rantai dinamis (sama dengan penampil) ---------- */
  buildChain() {
    if (this.simple === 'hp') return this.buildStrap();
    const g = new THREE.Group(), p = this.rig.pitch;
    const mat = new THREE.MeshStandardMaterial({ name: 'MAT_Chain', color: new THREE.Color(.42, .42, .44), metalness: 1, roughness: .3, envMapIntensity: 1.2 });
    const rg = new THREE.CylinderGeometry(.0036, .0036, .0078, this.simple ? 6 : 10); rg.rotateX(Math.PI / 2);
    this.pO = new THREE.InstancedMesh(plateGeo(p, .0082, .0009, this.simple ? 2 : 6), mat, MAXL);
    this.pI = new THREE.InstancedMesh(plateGeo(p, .0088, .0009, this.simple ? 2 : 6), mat, MAXL);
    this.ro = new THREE.InstancedMesh(rg, mat, MAXL);
    for (const m of [this.pO, this.pI, this.ro]) { m.castShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); g.add(m); }
    this.matMap.MAT_Chain = [mat]; this.orig.MAT_Chain = { c: mat.color.clone(), m: 1, r: .3 };
    const blk = (this.matMap.MAT_Black_Parts || [])[0], met = (this.matMap.MAT_Drivetrain_Metal || [])[0];
    this.links = [[.0135, .0042, blk], [.0095, .003, met]].map(([h, t, m]) => {
      const bg = new THREE.BoxGeometry(1, h, t); bg.translate(.5, 0, 0);
      const ms = new THREE.Mesh(bg, m || new THREE.MeshStandardMaterial({ color: 0x111111 })); ms.castShadow = true; ms.userData.lepas = true; g.add(ms); return ms;
    });
    this.model.add(g);
    this.pins = Array.from({ length: MAXL + 1 }, () => new THREE.Vector3());
  }

  // HP: rantai berupa satu pita yang mengikuti jalurnya; hanya dihitung ulang saat pindah gigi
  buildStrap() {
    const mat = new THREE.MeshStandardMaterial({ name: 'MAT_Chain', color: new THREE.Color(.42, .42, .44), metalness: 1, roughness: .3, envMapIntensity: 1.2, side: THREE.DoubleSide, map: linkTex() }), n = this.strapN = 56, I = [], U = [];
    for (let i = 0; i <= n; i++) for (let k = 0; k < 4; k++) U.push(i / n * 56, k % 3 ? 1 : 0);
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { const a = i * 4 + k, b = i * 4 + (k + 1) % 4; I.push(a, b, a + 4, b, b + 4, a + 4); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 12), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((n + 1) * 12), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); g.setIndex(I);
    this.strap = new THREE.Mesh(g, mat); this.strap.frustumCulled = false; this.strap.userData.lepas = true; this.model.add(this.strap);
    this.matMap.MAT_Chain = [mat]; this.orig.MAT_Chain = { c: mat.color.clone(), m: 1, r: .3 }; this.links = []; this.pins = [V(), V()];
  }
  updateStrap() {
    const n = this.strapN, P = this.strap.geometry.attributes.position, N = this.strap.geometry.attributes.normal, [a, b] = this.pins, L = this.path.len;
    for (let i = 0; i <= n; i++) {
      this.sampleAt(i / n * L, a); this.sampleAt(i / n * L + .004, b); const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, nx = -(b.y - a.y) / l, ny = (b.x - a.x) / l;
      [[1, 1], [1, -1], [-1, -1], [-1, 1]].forEach(([e, f], k) => { P.setXYZ(i * 4 + k, a.x + nx * e * .0042, a.y + ny * e * .0042, a.z + f * .0042); N.setXYZ(i * 4 + k, nx * e * .5, ny * e * .5, f * .85); });
    }
    P.needsUpdate = N.needsUpdate = true;
  }

  pathBuild(crR, cogR, uj, lj, zRing, zCog) {
    const bb = this.rig.bb, re = this.rig.rear, JR = this.rig.jockey_r;
    const C = [[bb[0], bb[1], crR, 1, zRing], [re[0], re[1], cogR, 1, zCog], [uj[0], uj[1], JR, -1, zCog], [lj[0], lj[1], JR, 1, zCog]];
    const tang = [];
    for (let i = 0; i < 4; i++) {
      const A = C[i], B = C[(i + 1) % 4], rsa = A[2] * A[3], rsb = B[2] * B[3];
      const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy), hx = dx / L, hy = dy / L;
      const ph = Math.acos(Math.max(-1, Math.min(1, (rsa - rsb) / L)));
      let best = null;
      for (const sg of [1, -1]) {
        const a = sg * ph, nx = hx * Math.cos(a) - hy * Math.sin(a), ny = hx * Math.sin(a) + hy * Math.cos(a);
        if (dx * (-ny) + dy * nx > 0) best = [nx, ny];
      }
      tang.push([[A[0] + rsa * best[0], A[1] + rsa * best[1]], [B[0] + rsb * best[0], B[1] + rsb * best[1]]]);
    }
    const P = [];
    for (let i = 0; i < 4; i++) {
      const [cx, cy, r, w, z] = C[i], ar = tang[(i + 3) % 4][1], dp = tang[i][0];
      const a0 = Math.atan2(ar[1] - cy, ar[0] - cx), a1 = Math.atan2(dp[1] - cy, dp[0] - cx);
      const da = w > 0 ? ((a1 - a0) % TAU + TAU) % TAU : -(((a0 - a1) % TAU + TAU) % TAU);
      const n = Math.max(4, Math.ceil(Math.abs(da) * r / .003));
      for (let k = 0; k <= n; k++) { const a = a0 + da * k / n; P.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r, z); }
      const zn = C[(i + 1) % 4][4], [p0, p1] = tang[i];
      for (let k = 1; k < 12; k++) { const t = k / 12; P.push(p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t, z + (zn - z) * t); }
    }
    P.push(P[0], P[1], P[2]);
    const n = P.length / 3, cum = new Float32Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(P[i * 3] - P[i * 3 - 3], P[i * 3 + 1] - P[i * 3 - 2], P[i * 3 + 2] - P[i * 3 - 1]);
    return { P, cum, len: cum[n - 1] };
  }

  solve() {
    const r = this.rig, cs = r.cassette, pos = this.gearPos;
    const i0 = Math.max(0, Math.min(cs.length - 1, Math.floor(pos))), i1 = Math.min(cs.length - 1, i0 + 1), f = pos - i0;
    const rad = n => r.pitch / (2 * Math.sin(Math.PI / n));
    const cogR = rad(cs[i0]) * (1 - f) + rad(cs[i1]) * f, cogZ = r.cog_z[cs[i0]] * (1 - f) + r.cog_z[cs[i1]] * f;
    const crR = r.chainring_r[this.ringN], L = r.chain_len[this.ringN];
    const d = cogR + r.rd_gap, uj = [r.rear[0] + Math.cos(r.rd_ang) * d, r.rear[1] + Math.sin(r.rd_ang) * d];
    const lj = p => [uj[0] + Math.cos(p) * r.cage_l, uj[1] + Math.sin(p) * r.cage_l];
    let lo = -185 * Math.PI / 180, hi = -30 * Math.PI / 180;
    for (let k = 0; k < 26; k++) {
      const mid = (lo + hi) / 2;
      if (this.pathBuild(crR, cogR, uj, lj(mid), r.ring_z, cogZ).len > L) lo = mid; else hi = mid;
    }
    this.phi = (lo + hi) / 2; this.uj = uj; this.cogZ = cogZ; this.cogR = cogR; this.crR = crR;
    this.path = this.pathBuild(crR, cogR, uj, lj(this.phi), r.ring_z, cogZ);
    this.N = Math.min(MAXL, Math.round(L / r.pitch));
  }

  sampleAt(s, out) {
    const { P, cum, len } = this.path; s = ((s % len) + len) % len;
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / Math.max(1e-9, cum[hi] - cum[lo]);
    return out.set(P[lo * 3] + (P[hi * 3] - P[lo * 3]) * t, P[lo * 3 + 1] + (P[hi * 3 + 1] - P[lo * 3 + 1]) * t, P[lo * 3 + 2] + (P[hi * 3 + 2] - P[lo * 3 + 2]) * t);
  }

  updateChain() {
    if (this.strap) { if (this.strapKey !== this.key) { this.strapKey = this.key; this.updateStrap(); } return; }
    const N = this.N, sp = this.path.len / N, pins = this.pins, m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s1 = V(1, 1, 1), z = V(0, 0, 1);
    for (let i = 0; i <= N; i++) this.sampleAt(this.chainS + i * sp, pins[i]);
    let no = 0, ni = 0;
    for (let i = 0; i < N; i++) {
      const a = pins[i], b = pins[i + 1];
      q.setFromAxisAngle(z, Math.atan2(b.y - a.y, b.x - a.x));
      const outer = i % 2 === 0, off = outer ? .0044 : .0032, mesh = outer ? this.pO : this.pI;
      for (const sg of [-1, 1]) { p.set(a.x, a.y, a.z + sg * off); m4.compose(p, q, s1); mesh.setMatrixAt(outer ? no++ : ni++, m4); }
      p.copy(a); m4.compose(p, q, s1); this.ro.setMatrixAt(i, m4);
    }
    this.pO.count = no; this.pI.count = ni; this.ro.count = N;
    this.pO.instanceMatrix.needsUpdate = this.pI.instanceMatrix.needsUpdate = this.ro.instanceMatrix.needsUpdate = true;
  }

  updateRD() {
    const r = this.rig, uj = this.uj, k = this.part.RD_Knuckle, c = this.part.RD_Cage, p0 = this.pos0.RD_Knuckle;
    if (k && p0) k.position.set(p0.x + uj[0] - r.uj0[0], p0.y + uj[1] - r.uj0[1], p0.z + this.cogZ - r.uj0[2]);
    if (c) c.rotation.z = this.phi - r.phi0;
    const x = V(1, 0, 0);
    if (this.links.length) r.rd_mount.forEach((m, i) => {
      const ko = r.k_off[i], a = V(...m), b = V(uj[0] + ko[0], uj[1] + ko[1], this.cogZ + r.k_z);
      const d = b.clone().sub(a), ln = d.length(), l = this.links[i];
      l.position.copy(a); l.quaternion.setFromUnitVectors(x, d.divideScalar(ln)); l.scale.set(ln, 1, 1);
    });
  }

  /* ---------- animasi per frame ---------- */
  animate(dt, { wheelW, frontW, crankW, steer, chain = true }) {
    this.crankA += crankW * dt;
    for (const o of this.spinRear) o.rotation.z -= wheelW * dt;
    for (const o of this.spinFront) o.rotation.z -= frontW * dt;
    if (this.part.Crank_Right) this.part.Crank_Right.rotation.z = -this.crankA;
    for (const p of ['Pedal_Right', 'Pedal_Left']) if (this.part[p]) this.part[p].rotation.z = this.crankA;
    if (this.part.Fork) this.part.Fork.quaternion.setFromAxisAngle(V(...this.rig.steer_axis).normalize(), steer);
    const gp = this.gearPos, gt = this.gearTarget;
    if (Math.abs(gt - gp) > 1e-3) this.gearPos += Math.sign(gt - gp) * Math.min(Math.abs(gt - gp), dt * 3.2);
    else this.gearPos = gt;
    const key = this.ringN + ':' + this.gearPos.toFixed(3);
    if (key !== this.key) { this.key = key; this.solve(); this.updateRD(); this.chainDirty = true; }
    const v = crankW * this.crR;
    this.chainS -= v * dt;
    if (v !== 0) this.chainDirty = true;
    if (this.part.Cassette) this.part.Cassette.rotation.z -= v / this.cogR * dt;
    if (this.part.Jockey_Upper) this.part.Jockey_Upper.rotation.z += v / this.rig.jockey_r * dt;
    if (this.part.Jockey_Lower) this.part.Jockey_Lower.rotation.z -= v / this.rig.jockey_r * dt;
    if (this.chainDirty && chain) { this.updateChain(); this.chainDirty = false; }
  }
}
