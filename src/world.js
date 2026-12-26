import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU, canvasTex, rng, noise, GeoBuf, ribbon, disc, polyFill, chunkify } from './geo.js';
import { buildKit } from './kit.js';

const TEX = {};
function textures() {
  if (TEX.asphalt) return TEX;
  const r = rng(11);
  TEX.asphalt = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#4a4b4e'; g.fillRect(0, 0, w, h); noise(g, w, h, 26000, 20, 140, r);
    for (let i = 0; i < 14; i++) { g.fillStyle = `rgba(20,20,22,${.03 + .04 * r()})`; g.beginPath(); g.ellipse(r() * w, r() * h, 30 + r() * 80, 12 + r() * 40, r() * 3, 0, TAU); g.fill(); }
  });
  TEX.paving = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8c8a84'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const v = 138 + r() * 18; g.fillStyle = `rgb(${v},${v - 5},${v - 12})`;
      g.fillRect(x * 32 + (y % 2) * 16 + 1, y * 32 + 1, 30, 30);
    }
    noise(g, w, h, 4000, 60, 200, r);
  });
  TEX.ground = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#7a7362'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 300; i++) { const gg = r(); g.fillStyle = gg > .5 ? `rgba(92,110,60,${.15 + .25 * r()})` : `rgba(120,108,88,${.2 * r()})`; g.beginPath(); g.arc(r() * w, r() * h, 6 + r() * 30, 0, TAU); g.fill(); }
    noise(g, w, h, 20000, 40, 180, r);
  });
  TEX.grass = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#5d7a37'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) { g.fillStyle = `hsla(${78 + r() * 30},${35 + r() * 25}%,${20 + r() * 25}%,.5)`; g.fillRect(r() * w, r() * h, 1, 2 + r() * 4); }
  });
  TEX.concrete = canvasTex(256, 256, (g, w, h) => { g.fillStyle = '#a9a59c'; g.fillRect(0, 0, w, h); noise(g, w, h, 6000, 70, 220, r); });
  return TEX;
}

/* ---------- dunia ---------- */
export function buildWorld(map, scene, renderer, opt = {}) {
  const T = textures();
  const R = map.area.r;
  const group = new THREE.Group();
  scene.add(group);
  const col = new THREE.Color();
  const tint = (hex, j, amt = .06) => { col.set(hex); const hsl = {}; col.getHSL(hsl); col.setHSL(hsl.h, hsl.s, Math.min(1, hsl.l * (1 - amt + 2 * amt * j))); return { r: col.r, g: col.g, b: col.b }; };

  // tanah
  {
    const g = new THREE.CircleGeometry(R + 400, 64); g.rotateX(-Math.PI / 2);
    const uv = g.attributes.uv, p = g.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 18, p.getZ(i) / 18);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: T.ground, roughness: .95 }));
    m.receiveShadow = true; group.add(m);
  }

  // area: rumput, air, halaman
  const grass = new GeoBuf(), water = new GeoBuf(), paved = new GeoBuf();
  for (const a of map.areas) {
    if (a.t === 'grass' || a.t === 'wood' || a.t === 'pitch') polyFill(grass, a.p, .012, 1 / 10);
    else if (a.t === 'water') polyFill(water, a.p, .03, 1 / 10);
    else polyFill(paved, a.p, .01, 1 / 6);
  }
  for (const w of map.water) ribbon(water, w.p, -w.w / 2, w.w / 2, .03, 1 / 10);
  const mGrass = new THREE.MeshStandardMaterial({ map: T.grass, roughness: 1 });
  const mWater = new THREE.MeshStandardMaterial({ color: 0x3d5a55, roughness: .08, metalness: .2 });
  const mPaved = new THREE.MeshStandardMaterial({ map: T.concrete, roughness: .9, color: 0xd8d4ca });
  for (const [b, m] of [[grass, mGrass], [water, mWater], [paved, mPaved]]) {
    if (!b.i.length) continue;
    const mesh = new THREE.Mesh(b.build(), m); mesh.receiveShadow = true; group.add(mesh);
  }

  // jalan
  const asphalt = new GeoBuf(), pave = new GeoBuf(), dirt = new GeoBuf(), walk = new GeoBuf(), mark = new GeoBuf(), mYellow = new GeoBuf();
  const sorted = [...map.roads].sort((a, b) => a.r - b.r);
  for (const r of sorted) {
    const y = .02 + r.r * .004;
    const foot = r.t === 'footway' || r.t === 'path' || r.t === 'pedestrian' || r.s === 'paving';
    const buf = foot ? pave : r.s === 'dirt' ? dirt : asphalt;
    const uvs = foot ? 1 / 2 : 1 / 7;
    ribbon(buf, r.p, -r.w / 2, r.w / 2, y, uvs);
    if (r.w > 2.5) {
      const n = r.p.length / 2;
      for (let i = 0; i < n; i++) disc(buf, r.p[i * 2], r.p[i * 2 + 1], r.w / 2, y - .001, uvs);
    }
    if (['trunk', 'primary', 'secondary'].includes(r.t)) {
      ribbon(walk, r.p, r.w / 2, r.w / 2 + 2, .014, 1 / 2);
      ribbon(walk, r.p, -r.w / 2 - 2, -r.w / 2, .014, 1 / 2);
    }
    // marka
    if (['trunk', 'primary', 'secondary', 'tertiary'].includes(r.t)) {
      const my = y + .006;
      if (!r.o) dashes(r.t === 'trunk' ? mYellow : mark, r.p, 0, .12, my, 3, 5);
      else if (r.w > 8) { dashes(mark, r.p, -r.w / 6, .1, my, 3, 5); dashes(mark, r.p, r.w / 6, .1, my, 3, 5); }
      if (r.t !== 'tertiary') { ribbon(mark, r.p, r.w / 2 - .45, r.w / 2 - .33, my, .1); ribbon(mark, r.p, -r.w / 2 + .33, -r.w / 2 + .45, my, .1); }
    }
  }
  function dashes(buf, p, off, w, y, dash, gap) {
    let carry = 0;
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], L = Math.hypot(bx - ax, bz - az);
      if (L < .01) continue;
      const nx = -(bz - az) / L, nz = (bx - ax) / L;
      let s = carry;
      while (s < L) {
        const e = Math.min(L, s + dash);
        const x0 = ax + (bx - ax) * s / L + nx * off, z0 = az + (bz - az) * s / L + nz * off;
        const x1 = ax + (bx - ax) * e / L + nx * off, z1 = az + (bz - az) * e / L + nz * off;
        ribbon(buf, [x0, z0, x1, z1], -w / 2, w / 2, y, .1);
        s += dash + gap;
      }
      carry = s - L;
    }
  }
  const mats = {
    asphalt: new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: .92 }),
    pave: new THREE.MeshStandardMaterial({ map: T.paving, roughness: .9 }),
    dirt: new THREE.MeshStandardMaterial({ map: T.ground, color: 0xb9a888, roughness: 1 }),
    walk: new THREE.MeshStandardMaterial({ map: T.paving, roughness: .9, color: 0xe2dccf }),
    mark: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: .6 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe8c33a, roughness: .6 }),
  };
  for (const [b, m] of [[walk, mats.walk], [asphalt, mats.asphalt], [pave, mats.pave], [dirt, mats.dirt], [mark, mats.mark], [mYellow, mats.yellow]]) {
    if (!b.i.length) continue;
    const mesh = new THREE.Mesh(b.build(), m); mesh.receiveShadow = true; group.add(mesh);
  }

  // bangunan, perabot jalan
  const roadDist = buildRoadDist(map);
  const extra = buildKit(map, group, roadDist);

  // pohon
  const trees = buildTrees(map.trees, opt.lite ? 1 : 2);
  group.add(trees);

  // lampu jalan & lampu lalu lintas
  group.add(buildLamps(map.lamps));
  group.add(buildSignals(map.signals));
  chunkify(group, opt.chunk || 128);

  return { group, colliders: buildColliders(map, extra), roadIndex: buildRoadIndex(map) };
}

function buildTrees(list, detail = 2) {
  const g = new THREE.Group();
  const trunkG = new THREE.CylinderGeometry(.16, .26, 3.2, 7); trunkG.translate(0, 1.6, 0);
  const blobs = [];
  const r = rng(5);
  for (const [x, y, z, s] of [[0, 4.7, 0, 2.3], [1.5, 4.2, .7, 1.7], [-1.4, 4.4, -.8, 1.8], [.3, 5.7, -.4, 1.6], [-.6, 4.1, 1.4, 1.5], [1, 5.2, -1.2, 1.4], [-1.2, 5.4, .6, 1.3]]) {
    let b = new THREE.IcosahedronGeometry(s, detail);
    b.deleteAttribute('normal'); b.deleteAttribute('uv'); b = mergeVertices(b);
    const p = b.attributes.position, uv = [];
    for (let i = 0; i < p.count; i++) {
      const vx = p.getX(i), vy = p.getY(i), vz = p.getZ(i);
      const k = 1 + .16 * Math.sin(vx * 2.7 + vz * 1.9) * Math.cos(vy * 3.1 + vx) + (r() - .5) * .12;
      p.setXYZ(i, vx * k, vy * k * .82, vz * k);
      uv.push(Math.atan2(vz, vx) / TAU * 3 + .5, vy / s * .8 + .5);
    }
    b.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    b.computeVertexNormals();
    b.translate(x, y, z); blobs.push(b);
  }
  const canopyG = mergeGeometries(blobs);
  const leaf = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#9aa88a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      const l = 40 + r() * 70; g.fillStyle = `hsl(${70 + r() * 40},${20 + r() * 30}%,${l}%)`;
      g.beginPath(); g.ellipse(r() * w, r() * h, 2 + r() * 5, 1 + r() * 3, r() * 3, 0, TAU); g.fill();
    }
    for (let i = 0; i < 500; i++) { g.fillStyle = 'rgba(10,20,5,.35)'; g.beginPath(); g.arc(r() * w, r() * h, 1 + r() * 3, 0, TAU); g.fill(); }
  });
  const n = list.length;
  const trunk = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x4e3f32, roughness: 1 }), n);
  const canopy = new THREE.InstancedMesh(canopyG, new THREE.MeshStandardMaterial({ color: 0xffffff, map: leaf, bumpMap: leaf, bumpScale: 2, roughness: .85 }), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
  list.forEach(([x, z, sc], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * TAU);
    s.setScalar(sc * (.85 + r() * .3)); p.set(x, 0, z);
    m.compose(p, q, s); trunk.setMatrixAt(i, m); canopy.setMatrixAt(i, m);
    c.setHSL(.24 + r() * .07, .5 + r() * .2, .3 + r() * .1); canopy.setColorAt(i, c);
  });
  trunk.castShadow = canopy.castShadow = true; canopy.receiveShadow = true;
  g.add(trunk, canopy);
  return g;
}

function buildLamps(list) {
  const pole = new THREE.CylinderGeometry(.06, .09, 7, 8); pole.translate(0, 3.5, 0);
  const arm = new THREE.BoxGeometry(1.6, .07, .07); arm.translate(.8, 6.9, 0);
  const head = new THREE.BoxGeometry(.55, .12, .26); head.translate(1.55, 6.82, 0);
  const geo = mergeGeometries([pole, arm, head]);
  const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x6d7378, metalness: .6, roughness: .45 }), list.length);
  const m = new THREE.Matrix4();
  list.forEach(([x, z, a], i) => { m.makeRotationY(-a); m.setPosition(x, 0, z); im.setMatrixAt(i, m); });
  im.castShadow = true;
  return im;
}

function buildSignals(list) {
  const g = new THREE.Group();
  if (!list.length) return g;
  const pole = new THREE.CylinderGeometry(.07, .07, 3.4, 8); pole.translate(0, 1.7, 0);
  const box = new THREE.BoxGeometry(.32, .9, .3); box.translate(0, 3.6, 0);
  const im = new THREE.InstancedMesh(mergeGeometries([pole, box]), new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: .5 }), list.length);
  const lightG = new THREE.SphereGeometry(.1, 10, 8);
  const lights = [[0xff3b2f, 3.88], [0xffc23a, 3.6], [0x34d058, 3.32]].map(([c, y]) => {
    const l = new THREE.InstancedMesh(lightG, new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: y > 3.8 ? 2.2 : .15 }), list.length);
    l.userData.y = y; return l;
  });
  const m = new THREE.Matrix4();
  list.forEach(([x, z], i) => {
    m.makeTranslation(x, 0, z); im.setMatrixAt(i, m);
    for (const l of lights) { m.makeTranslation(x, l.userData.y, z + .16); l.setMatrixAt(i, m); }
  });
  g.add(im, ...lights);
  return g;
}

/* ---------- tabrakan & pencarian jalan ---------- */
function buildColliders(map, extra = []) {
  const cell = 16, grid = new Map();
  const key = (i, j) => i * 100003 + j;
  const add = (item, x0, z0, x1, z1) => {
    for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
      for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
        const k = key(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(item);
      }
  };
  for (const b of map.buildings) {
    const xs = b.p.filter((_, i) => i % 2 === 0), zs = b.p.filter((_, i) => i % 2 === 1);
    add({ poly: b.p }, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
  }
  for (const [x, z, s] of map.trees) add({ circle: [x, z, .3 * s] }, x - 1, z - 1, x + 1, z + 1);
  for (const [x, z] of map.lamps) add({ circle: [x, z, .12] }, x - 1, z - 1, x + 1, z + 1);
  for (const [x, z] of map.signals) add({ circle: [x, z, .12] }, x - 1, z - 1, x + 1, z + 1);
  for (const e of extra) {
    if (e.circle) { const [x, z, r] = e.circle; add(e, x - r, z - r, x + r, z + r); }
    else { const xs = e.poly.filter((_, i) => i % 2 === 0), zs = e.poly.filter((_, i) => i % 2 === 1); add(e, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)); }
  }
  if (map.meetTower) { const [x, z] = map.meetTower; add({ circle: [x, z, 2.4] }, x - 3, z - 3, x + 3, z + 3); }
  return {
    near(x, z) {
      const out = new Set();
      for (let i = Math.floor((x - 2) / cell); i <= Math.floor((x + 2) / cell); i++)
        for (let j = Math.floor((z - 2) / cell); j <= Math.floor((z + 2) / cell); j++) for (const it of grid.get(key(i, j)) || []) out.add(it);
      return out;
    },
  };
}

// jarak titik ke tepi jalan terdekat (negatif = di atas jalan)
function buildRoadDist(map) {
  const cell = 20, grid = new Map();
  const key = (i, j) => i * 100003 + j;
  map.roads.forEach(r => {
    const p = r.p;
    for (let k = 0; k < p.length - 2; k += 2) {
      const m = r.w / 2 + 2;
      for (let i = Math.floor((Math.min(p[k], p[k + 2]) - m) / cell); i <= Math.floor((Math.max(p[k], p[k + 2]) + m) / cell); i++)
        for (let j = Math.floor((Math.min(p[k + 1], p[k + 3]) - m) / cell); j <= Math.floor((Math.max(p[k + 1], p[k + 3]) + m) / cell); j++) {
          const kk = key(i, j); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push([r, k]);
        }
    }
  });
  return (x, z) => {
    let bd = 99;
    for (const [r, k] of grid.get(key(Math.floor(x / cell), Math.floor(z / cell))) || []) {
      const p = r.p, ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, L = dx * dx + dz * dz;
      const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0;
      bd = Math.min(bd, Math.hypot(x - ax - t * dx, z - az - t * dz) - r.w / 2);
    }
    return bd;
  };
}

function buildRoadIndex(map) {
  const cell = 25, grid = new Map();
  const key = (i, j) => i * 100003 + j;
  map.roads.forEach(r => {
    if (!r.n) return;
    const p = r.p;
    for (let k = 0; k < p.length - 2; k += 2) {
      const x0 = Math.min(p[k], p[k + 2]) - 10, x1 = Math.max(p[k], p[k + 2]) + 10, z0 = Math.min(p[k + 1], p[k + 3]) - 10, z1 = Math.max(p[k + 1], p[k + 3]) + 10;
      for (let i = Math.floor(x0 / cell); i <= Math.floor(x1 / cell); i++)
        for (let j = Math.floor(z0 / cell); j <= Math.floor(z1 / cell); j++) {
          const kk = key(i, j); if (!grid.has(kk)) grid.set(kk, []); grid.get(kk).push([r, k]);
        }
    }
  });
  return {
    nameAt(x, z) {
      let best = null, bd = 1e9;
      for (const [r, k] of grid.get(key(Math.floor(x / cell), Math.floor(z / cell))) || []) {
        const p = r.p, ax = p[k], az = p[k + 1], dx = p[k + 2] - ax, dz = p[k + 3] - az, L = dx * dx + dz * dz;
        const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L)) : 0;
        const d = Math.hypot(x - ax - t * dx, z - az - t * dz) - r.w / 2;
        if (d < bd) { bd = d; best = r; }
      }
      return bd < 6 ? best : null;
    },
  };
}
