import * as THREE from 'three';
import { GeoBuf } from './geo.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* Lampu lalu lintas ala Indonesia: tiang di tepi kiri jalan sebelum garis berhenti; di jalan lebar ada lengan
   menjorok dengan lampu kedua, plus penghitung mundur. Letak dan arahnya dihitung dari titik lampu di OSM dan
   bentuk persimpangan. Tiap persimpangan punya dua fase yang bergantian. Penyeberangan (zebra) ikut lampunya. */

const GREEN = 15, YELLOW = 3, CLEAR = 2, HALF = GREEN + YELLOW + CLEAR, CYCLE = HALF * 2;
const VEH = new Set(['trunk', 'primary', 'primary_link', 'secondary', 'tertiary', 'residential']);
const ZW = 2.4;       // panjang garis zebra searah jalan

const inPoly = (x, z, p) => {
  let c = false;
  for (let i = 0, j = p.length / 2 - 1; i < p.length / 2; j = i++) {
    const xi = p[i * 2], zi = p[i * 2 + 1], xj = p[j * 2], zj = p[j * 2 + 1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c;
  }
  return c;
};

export function planSignals(map) {
  // graf jalan: simpul = titik yang dipakai bersama
  const N = new Map(), key = (x, z) => Math.round(x * 5) + ',' + Math.round(z * 5);
  const node = (x, z) => { const k = key(x, z); if (!N.has(k)) N.set(k, { k, x, z, adj: [] }); return N.get(k); };
  for (const r of map.roads) {
    if (!VEH.has(r.t) || r.w < 5) continue;
    for (let i = 0; i < r.p.length - 2; i += 2) {
      const a = node(r.p[i], r.p[i + 1]), b = node(r.p[i + 2], r.p[i + 3]); if (a === b) continue;
      a.adj.push({ n: b, r, out: true }); b.adj.push({ n: a, r, out: !r.o });     // out = boleh melaju dari simpul ini ke n
    }
  }
  const J = [...N.values()].filter(n => n.adj.length >= 3 && map.signals.some(s => Math.hypot(s[0] - n.x, s[1] - n.z) < 32));
  const groups = [];
  for (const n of J) { const g = groups.find(g => g.some(o => Math.hypot(o.x - n.x, o.z - n.z) < 40)); g ? g.push(n) : groups.push([n]); }

  const list = [];
  groups.forEach((g, gi) => {
    let axis = null;
    const arms = [];
    for (const n of g) for (const e of n.adj) {
      if (!(e.n.adj.find(q => q.n === n && q.r === e.r) || {}).out) continue;      // searah menjauhi simpang
      let half = 2.5; for (const q of n.adj) if (q !== e) {
        const c = Math.abs(((q.n.x - n.x) * (e.n.x - n.x) + (q.n.z - n.z) * (e.n.z - n.z)) / Math.hypot(q.n.x - n.x, q.n.z - n.z) / Math.hypot(e.n.x - n.x, e.n.z - n.z));
        if (c < .75) half = Math.max(half, q.r.w / 2);
      }
      // simpang lebar (Tugu 0 km): garis henti di titik lampu OSM, tiangnya di sudut simpang sesudah zebra
      const wide = map.wide && Math.hypot(map.wide.x - n.x, map.wide.z - n.z) < 1 ? map.wide.arms.find(q => { const L = Math.hypot(e.n.x - n.x, e.n.z - n.z); return ((e.n.x - n.x) * q.ux + (e.n.z - n.z) * q.uz) / L > .8; }) : null;
      const ds = wide?.ds || half + 5.2;
      // telusuri mundur sepanjang lengan sampai garis berhenti
      let a = n, b = e.n, len = 0, at = null, inner = false; const seen = new Set([n]);
      while (len < 34) {
        const L = Math.hypot(b.x - a.x, b.z - a.z);
        if (!at && len + L >= ds) { const t = (ds - len) / L; at = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, ux: (a.x - b.x) / L, uz: (a.z - b.z) / L }; }
        len += L; if (g.includes(b)) { inner = len < 34; break; }
        seen.add(b); const nx = b.adj.filter(q => !seen.has(q.n)); if (nx.length !== 1) break;
        a = b; b = nx[0].n;
      }
      if (!at || inner || len < ds + 2) continue;
      arms.push({ ...at, w: e.r.w, two: !e.r.o, big: e.r.w >= 9, gi, road: e.r, fwd: wide?.fwd || 0 });
    }
    arms.sort((p, q) => q.w - p.w);
    for (const s of arms) {
      if (list.some(o => Math.hypot(o.x - s.x, o.z - s.z) < 5 && o.ux * s.ux + o.uz * s.uz > .7)) continue;
      const ang = Math.atan2(s.uz, s.ux); if (axis == null) axis = ang;
      s.ph = Math.abs(Math.cos(ang - axis)) > .7 ? 0 : 1; s.off = gi * 7.3;
      // tiang di kiri (kanan arah jalan = (-uz, ux)); digeser merapat bila menabrak bangunan
      for (const m of [.8, .45]) { const l = s.w / 2 + m; s.px = s.x + s.uz * l; s.pz = s.z - s.ux * l; if (!map.buildings.some(b => Math.abs(b.p[0] - s.px) < 90 && inPoly(s.px, s.pz, b.p))) break; }
      if (s.fwd) {
        const busy = (x, z) => [...map.roads, ...(map.aprons || [])].some(r => r.w > 4 && r.p.some((_, i) => i % 2 === 0 && i < r.p.length - 2 && segD(x, z, r.p, i) < r.w / 2 + .55)), at = l => [s.x + s.ux * s.fwd + s.uz * l, s.z + s.uz * s.fwd - s.ux * l], find = q => { let l = s.w / 2 + 1; while (l < 14 && busy(...at(l * q))) l += .3; return l; };
        s.big = true; s.la = find(1); s.lb = find(-1); [s.px, s.pz] = at(s.la); s.more = [at(-s.lb)];
      }
      // tertutup bangunan dari arah datang: pakai lengan supaya lampunya terlihat di atas jalan
      for (let d = 6; d <= 24 && !s.big; d += 1.5) for (const k of [.35, .7]) {
        const ex = s.x - s.ux * d, ez = s.z - s.uz * d; if (map.buildings.some(b => Math.abs(b.p[0] - ex) < 90 && inPoly(ex + (s.px - ex) * k, ez + (s.pz - ez) * k, b.p))) { s.big = true; break; }
      }
      list.push(s);
    }
  });

  const zebras = list.map(s => { const zw = s.fwd ? 3.4 : ZW, d = (s.fwd ? 1.4 : .8) + zw / 2; return { ...zebra(s.x + s.ux * d, s.z + s.uz * d, s.ux, s.uz, s.w, s), zw }; });
  // satu penyeberangan tanpa lampu di jalan depan masjid, tak jauh dari titik mulai
  const sp = map.spawn, ux = Math.cos(sp.h), uz = -Math.sin(sp.h), own = map.roads.find(r => r.n === sp.road);
  for (let d = 14; d < 50; d += 2) {
    const x = sp.x + ux * d, z = sp.z + uz * d;
    if (map.roads.some(r => r.n !== sp.road && r.w > 2.2 && r.p.some((_, i) => i % 2 === 0 && i < r.p.length - 2 && segD(x, z, r.p, i) < r.w / 2 + 6.5))) continue;
    zebras.push(zebra(x, z, ux, uz, own ? own.w : 9, null)); break;
  }
  // penyeberangan lain dari peta, kecuali yang menempel pada lampu merah
  for (const c of map.crossings || []) if (!zebras.some(z => Math.hypot(z.x - c.x, z.z - c.z) < (c.own ? 6 : 14))) zebras.push({ ...zebra(c.x, c.z, c.ux, c.uz, c.w, null), gold: c.gold, table: c.table, bare: c.bare });
  return { list, zebras };
}

const segD = (x, z, p, i) => { const dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L = dx * dx + dz * dz, t = L ? Math.max(0, Math.min(1, ((x - p[i]) * dx + (z - p[i + 1]) * dz) / L)) : 0; return Math.hypot(x - p[i] - t * dx, z - p[i + 1] - t * dz); };
function zebra(x, z, ux, uz, w, sig) { const h = w / 2 + 1; return { x, z, ux, uz, w, sig, a: [x + uz * h, z - ux * h], b: [x - uz * h, z + ux * h], len: h * 2 }; }

// keadaan lampu sebuah lengan pada waktu t: c = 'r' | 'y' | 'g', left = sisa detik
export function phaseAt(s, t) {
  const q = (t + s.off + s.ph * HALF) % CYCLE;
  if (q < GREEN) return { c: 'g', left: GREEN - q };
  if (q < GREEN + YELLOW) return { c: 'y', left: GREEN + YELLOW - q };
  return { c: 'r', left: CYCLE - q };
}

export function buildSignals({ list, zebras }) {
  const g = new THREE.Group(), paint = new GeoBuf(true), WHITE = { r: 1, g: 1, b: 1 }, GOLD = { r: .95, g: .5, b: .06 };
  const quad = (o, s0, s1, t0, t1, y, c = WHITE) => { const P = (s, t) => [o.x + o.ux * s - o.uz * t, y, o.z + o.uz * s + o.ux * t]; paint.face([P(s0, t0), P(s1, t0), P(s1, t1), P(s0, t1)], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], c); };
  for (const z of zebras) { if (z.table) continue; const n = Math.floor((z.w - .5) / .9), w0 = -(n * .9 - .45) / 2; for (let i = 0; i < n; i++) for (const [a, b, c] of z.gold ? [[-ZW / 2, -.45], [-.45, .45, GOLD], [.45, ZW / 2]] : [[-(z.zw || ZW) / 2, (z.zw || ZW) / 2]]) quad(z, a, b, w0 + i * .9, w0 + i * .9 + .45, .056, c); }      // penyeberangan Jl. Pahlawan: tengahnya kuning
  for (const s of list) quad(s, -.15, .15, -s.w / 2 + .25, s.two ? -.1 : s.w / 2 - .25, .056);     // garis berhenti
  for (const z of zebras) if (!z.sig && !z.bare) for (const k of z.table ? [-1.62] : [-1, 1]) quad(z, k * 2.1 - .1, k * 2.1 + .1, -z.w / 2 + .25, z.w / 2 - .25, .056);
  if (paint.i.length) { const m = new THREE.Mesh(paint.build(), new THREE.MeshStandardMaterial({ color: 0xf2f2ee, vertexColors: true, roughness: .55 })); m.receiveShadow = true; g.add(m); }

  // sumbu lokal: +Z menghadap pengendara yang datang, +X ke kanan jalan dilihat dari pengendara
  const col = (geo, hex) => { const c = new THREE.Color(hex), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; };
  const box = (w, h, d, x, y, z, hex) => col(new THREE.BoxGeometry(w, h, d).translate(x, y, z), hex);
  const cyl = (r0, r1, h, x, y, z, hex, n = 12) => col(new THREE.CylinderGeometry(r0, r1, h, n).translate(x, y, z), hex);
  const visor = (x, y, z) => col(new THREE.CylinderGeometry(.185, .185, .22, 14, 1, true, Math.PI * .5, Math.PI).rotateX(Math.PI / 2).translate(x, y, z + .1), 0x101113);
  const GREY = 0x8b9196, BLK = 0x131416, HOT = 0xf0b51e;
  const headAt = (x, y) => [box(.46, 1.38, .2, x, y, 0, BLK), box(.64, 1.56, .03, x, y, -.09, 0xe9e7df), box(.58, 1.50, .034, x, y, -.088, BLK), ...[.44, 0, -.44].map(d => visor(x, y + d, .1))];
  const solid = [], lamps = {}, m4 = new THREE.Matrix4(), X = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3();
  const disc = r => new THREE.CircleGeometry(r, 18);
  const sets = new Map();
  // model kota: tiang hitam-emas, lampu mendatar di ujung lengan, tiang pendek kedua di sisi kanan
  const cityPole = (x, H) => [cyl(.06, .08, H, x, H / 2, -.16, 0x17181a), cyl(.15, .2, .5, x, .25, -.16, 0xb98a35), cyl(.13, .13, .16, x, 1.15, -.16, 0xc9983c), cyl(.11, .11, .14, x, 2.35, -.16, 0xc9983c), cyl(.02, .09, .4, x, H + .2, -.16, 0xc9983c)];
  const flatHead = (x, y) => [box(1.38, .46, .2, x, y, 0, BLK), box(1.5, .58, .034, x, y, -.088, BLK), ...[.44, 0, -.44].map(d => visor(x + d, y, .1))];
  for (const s of list) {
    const id = s.gi + ':' + s.ph, S = sets.get(id) || { s, r: [], y: [], g: [], n: [] }; sets.set(id, S);
    Z.set(-s.ux, 0, -s.uz); X.crossVectors(Y, Z); m4.makeBasis(X, Y, Z).setPosition(s.px, 0, s.pz);
    const parts = [], heads = [[0, 3.15]], H = s.big ? 6 : 4.2;
    if (s.fwd) {
      const reach = Math.max(3.6, s.la - 2.6), w = s.la + s.lb; parts.push(...cityPole(0, 6.4), ...cityPole(w, 3.9), col(new THREE.CylinderGeometry(.045, .06, reach + .9, 10).rotateZ(-Math.PI / 2).translate(reach / 2 - .1, 5.9, -.16), 0x17181a), cyl(.05, .05, .5, reach + .5, 5.9, -.16, 0xc9983c)); heads.push([w, 3.1]);
      parts.push(...flatHead(reach - .6, 5.9)); [['g', -.44], ['y', 0], ['r', .44]].forEach(([k, d]) => S[k].push(disc(.165).translate(reach - .6 + d, 5.9, .105).applyMatrix4(m4)));
    } else parts.push(cyl(.06, .085, H, 0, H / 2, -.16, GREY), cyl(.17, .19, .22, 0, .11, -.16, 0x9a978f));
    if (!s.fwd) for (let i = 0; i < 6; i++) parts.push(cyl(.092, .092, .22, 0, .33 + i * .22, -.16, i % 2 ? BLK : HOT));       // belang kuning-hitam di kaki tiang
    if (s.big && !s.fwd) {
      const reach = Math.min(4.6, s.w / 2 - .2) + .5, arm = new THREE.CylinderGeometry(.045, .06, reach, 10).rotateZ(-Math.PI / 2).translate(reach / 2, 5.85, -.16);
      parts.push(col(arm, GREY)); heads.push([reach - .25, 5.35]);
    }
    for (const [x, y] of heads) { parts.push(...headAt(x, y)); [['r', .44], ['y', 0], ['g', -.44]].forEach(([k, d]) => S[k].push(disc(.165).translate(x, y + d, .105).applyMatrix4(m4))); }
    const [cx, cy] = s.fwd ? [0, 4.28] : s.big ? [heads[1][0] - .68, 5.45] : [0, 4.28];      // penghitung mundur
    parts.push(box(.56, .5, .14, cx, cy, 0, BLK)); S.n.push(new THREE.PlaneGeometry(.48, .42).translate(cx, cy, .075).applyMatrix4(m4));
    for (const p of parts) solid.push((p.index ? p.toNonIndexed() : p).applyMatrix4(m4));
  }
  if (solid.length) { const m = new THREE.Mesh(mergeGeometries(solid), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .5, metalness: .15, side: THREE.DoubleSide })); m.castShadow = m.receiveShadow = true; g.add(m); }

  const COL = { r: 0xff1405, y: 0xff8c00, g: 0x00d84a };
  const units = [...sets.values()].map(S => {
    const u = { s: S.s, x: S.s.x, z: S.s.z, m: {}, g: new THREE.Group(), last: '' };
    for (const k of ['r', 'y', 'g']) { u.m[k] = new THREE.MeshStandardMaterial({ color: 0x050505, roughness: 1, envMapIntensity: .1, emissive: COL[k], emissiveIntensity: .03 }); u.g.add(new THREE.Mesh(mergeGeometries(S[k]), u.m[k])); }
    const c = u.cv = document.createElement('canvas'); c.width = 96; c.height = 84;
    u.tex = new THREE.CanvasTexture(c); u.tex.colorSpace = THREE.SRGBColorSpace;
    u.g.add(new THREE.Mesh(mergeGeometries(S.n), new THREE.MeshBasicMaterial({ map: u.tex, toneMapped: false })));
    g.add(u.g); return u;
  });
  let t = 0;
  g.userData.time = () => t;
  g.userData.sync = v => { if (Math.abs(v - t) > .4) t = v; };       // main bareng: ikut jam tuan ruang
  g.userData.step = (dt, px, pz) => {
    t += dt;
    for (const u of units) {
      u.g.visible = Math.hypot(u.x - px, u.z - pz) < 320; if (!u.g.visible) continue;
      const p = phaseAt(u.s, t), n = Math.ceil(p.left), k = p.c + n; if (k === u.last) continue; u.last = k;
      for (const c of ['r', 'y', 'g']) u.m[c].emissiveIntensity = c === p.c ? 1.5 : .03;
      const q = u.cv.getContext('2d'); q.fillStyle = '#060606'; q.fillRect(0, 0, 96, 84);
      if (p.c !== 'y') { q.fillStyle = p.c === 'r' ? '#ff3a2a' : '#2bf08a'; q.font = '700 72px "Courier New",monospace'; q.textAlign = 'center'; q.textBaseline = 'middle'; q.fillText(n, 48, 46); }
      u.tex.needsUpdate = true;
    }
  };
  return g;
}
