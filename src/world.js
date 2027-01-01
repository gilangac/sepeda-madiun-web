import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { jarak } from './ringan.js';
import { TAU, canvasTex, rng, noise, GeoBuf, ribbon, disc, polyFill, chunkify, inArea, clampArea, pointInPoly } from './geo.js';
import { buildKit } from './kit.js';
import { placeBumps, buildBumps } from './bumps.js';
import { buildRoute } from './route.js';
import { planSignals, buildSignals } from './signals.js';
import { wetRoad, weather, lawn } from './surface.js';
import { prepLandmarks, buildLandmarks } from './landmarks.js';
import { prepPahlawan, buildPahlawan } from './pahlawan.js';
import { prepJembatan, buildJembatan, liftLand, walkPlates } from './jembatan.js';
import { prepBantaran, buildBantaran } from './bantaran.js';
import { buildTrees, buildGrass, buildDrift, buildBirds } from './nature.js';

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
  const mark0 = prepLandmarks(map), pahlawan = prepPahlawan(map), bantaran = prepBantaran(map), jembatan = prepJembatan(map);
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
    // tanah di bawah jalur tambahan yang keluar dari lingkaran
    if (map.area.ext) {
      const p = map.area.ext.p, xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2), x0 = Math.min(...xs) - 260, x1 = Math.max(...xs) + 260, z0 = Math.min(...zs) - 260, z1 = Math.max(...zs), b = new GeoBuf();
      polyFill(b, [x0, z0, x1, z0, x1, z1, x0, z1], -.012, 1 / 18); const e = new THREE.Mesh(b.build(), m.material); e.receiveShadow = true; group.add(e);
    }
  }

  // area: rumput, air, halaman
  const grass = new GeoBuf(), water = new GeoBuf(), paved = new GeoBuf();
  for (const a of map.areas) {
    if (a.t === 'grass' || a.t === 'wood' || a.t === 'pitch') polyFill(grass, a.p, .012, 1 / 10);
    else if (a.t === 'asphalt') continue;
    else if (a.t === 'water') polyFill(water, a.p, .03, 1 / 10);
    else polyFill(paved, a.p, .01, 1 / 6);
  }
  for (const w of map.water) ribbon(water, w.p, -w.w / 2, w.w / 2, .03, 1 / 10);
  const mGrass = lawn(new THREE.MeshStandardMaterial({ map: T.grass, roughness: 1, envMapIntensity: .6 }));
  const mWater = new THREE.MeshStandardMaterial({ color: 0x3d5a55, roughness: .08, metalness: .2 });
  const mPaved = new THREE.MeshStandardMaterial({ map: T.concrete, roughness: .9, color: 0xd8d4ca });
  for (const [b, m] of [[grass, mGrass], [water, mWater], [paved, mPaved]]) {
    if (!b.i.length) continue;
    const mesh = new THREE.Mesh(b.build(), m); mesh.receiveShadow = true; group.add(mesh);
  }

  // jalan
  const asphalt = new GeoBuf(), pave = new GeoBuf(), dirt = new GeoBuf(), walk = new GeoBuf(), mark = new GeoBuf(), mYellow = new GeoBuf();
  for (const a of map.areas) if (a.t === 'asphalt') polyFill(asphalt, a.p, .024, 1 / 7);      // halaman beraspal
  const sorted = [...map.roads, ...(map.aprons || [])].sort((a, b) => a.r - b.r);     // aprons: aspal pelebaran simpang, bukan jalur kendaraan
  for (const r of sorted) {
    if (r.deck) continue;                                              // lantai jembatan digambar di jembatan.js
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
      else if (r.lanes) for (let k = 1; k < r.lanes; k++) dashes(mark, r.p, -r.w / 2 + k * r.w / r.lanes, .1, my, 3, 5);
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
    asphalt: wetRoad(new THREE.MeshStandardMaterial({ map: T.asphalt, roughness: .92 }), { mask: !opt.lite }),
    pave: wetRoad(new THREE.MeshStandardMaterial({ map: T.paving, roughness: .9 }), { puddle: .55, detail: 0, mask: !opt.lite }),
    dirt: new THREE.MeshStandardMaterial({ map: T.ground, color: 0xb9a888, roughness: 1 }),
    walk: wetRoad(new THREE.MeshStandardMaterial({ map: T.paving, roughness: .9, color: 0xe2dccf }), { puddle: .5, detail: 0, mask: !opt.lite }),
    mark: new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: .6 }),
    yellow: new THREE.MeshStandardMaterial({ color: 0xe8c33a, roughness: .6 }),
  };
  for (const [b, m] of [[walk, mats.walk], [asphalt, mats.asphalt], [pave, mats.pave], [dirt, mats.dirt], [mark, mats.mark], [mYellow, mats.yellow]]) {
    if (!b.i.length) continue;
    const mesh = new THREE.Mesh(b.build(), m); mesh.receiveShadow = true; group.add(mesh);
  }

  // bangunan, perabot jalan
  const roadDist = buildRoadDist(map);
  const kit = new THREE.Group(); group.add(kit);
  const extra = buildKit(map, kit, roadDist);
  if (mark0) { const lm = new THREE.Group(); group.add(lm); extra.push(...buildLandmarks(map, lm, { ...opt, roadDist })); }
  // tiang lampu merah: pohon dan lampu jalan yang menutupinya disingkirkan
  const sig = planSignals(map);
  const clear = (x, z, d) => !sig.list.some(q => { const a = (x - q.px) * q.ux + (z - q.pz) * q.uz, b = (z - q.pz) * q.ux - (x - q.px) * q.uz; return a > -14 && a < d && Math.abs(b) < d; }) && !sig.zebras.some(q => [q.a, q.b].some(e => Math.hypot(e[0] - x, e[1] - z) < 1.8));
  let street = null;
  if (pahlawan) { const g = new THREE.Group(); group.add(g); street = buildPahlawan(map, g, pahlawan, { ...opt, roadDist, extra, clear, zebras: sig.zebras }); extra.push(...street); }
  let riverside = null;
  if (bantaran) { const g = new THREE.Group(); group.add(g); riverside = buildBantaran(map, g, bantaran, { ...opt, roadDist, mats }); extra.push(...riverside); }
  let bridge = null;
  if (jembatan) { const g = bridge = new THREE.Group(); group.add(g); extra.push(...buildJembatan(map, g, { ...opt, mats })); map.plates = [...(map.plates || []), ...walkPlates()]; }
  map.trees = map.trees.filter(([x, z]) => clear(x, z, 4)); map.lamps = map.lamps.filter(([x, z]) => clear(x, z, 1.2) && roadDist(x, z) > -.05);   // tiang yang di peta berdiri di aspal ikut dibuang
  for (const q of sig.list) for (const [x, z] of [[q.px, q.pz], ...(q.more || [])]) extra.push({ circle: [x, z, q.fwd ? .2 : .14] });
  kit.traverse(o => { if (o.isMesh && o.material.vertexColors && !o.material.transparent && !o.material.alphaTest) weather(o.material); });
  buildKerbs(map, group, roadDist, sig.zebras, mark0);

  // pohon
  const trees = buildTrees(map.trees, opt.lite);
  group.add(trees);

  // lampu jalan & lampu lalu lintas
  group.add(buildLamps(map.lamps));
  const bumps = placeBumps(map); bumps.plates = map.plates; group.add(buildBumps(bumps, mats.asphalt));
  if (bridge) liftLand(map, group, kit, bridge);
  chunkify(group, opt.chunk || 128, opt.lite ? 6000 : 25000);
  // hiasan hidup di sekitar pemain
  const park = map.areas.filter(a => a.t === 'grass').sort((a, b) => b.p.length - a.p.length)[0];
  const drift = buildDrift(opt.lite ? 40 : 110), grassFx = opt.lite ? null : buildGrass(map);
  const signals = buildSignals(sig); group.add(signals);
  group.add(drift); if (grassFx) group.add(grassFx);
  const birds = buildBirds(park ? -20 : 0, 0, opt.lite ? 14 : 26); group.add(birds);
  const batas = opt.lite ? jarak(group, [drift, birds, signals]) : null;
  const update = (x, z, cam, tingkat) => { if (batas && tingkat) batas(cam.x, cam.z, tingkat); street?.update(cam.x, cam.z); riverside?.update(cam.x, cam.z); drift.userData.update(cam); if (grassFx) grassFx.userData.update(cam.x + (x - cam.x) * 1.5, cam.z + (z - cam.z) * 1.5); };

  const colliders = Object.assign(buildColliders(map, extra), { bumps });
  return { group, update, street: street?.plan, riverside, bumps, signals, sig, route: buildRoute(map, colliders), roadDist, buildRoadDist, colliders, roadIndex: buildRoadIndex(map) };
}

// kanstin hitam-putih di tepi jalan besar (kuning-hitam di sekitar alun-alun, pelangi di depan pendopo); terputus di persimpangan
function buildKerbs(map, group, roadDist, zebras, look) {
  const b = new GeoBuf(true), W = { r: .74, g: .73, b: .69 }, K = { r: .035, g: .035, b: .038 }, H = .13, D = .2, Y = { r: .78, g: .5, b: .03 };
  const RB = [[.7, .05, .06], [.85, .6, .05], [.12, .5, .12], [.05, .2, .6], [.75, .2, .45], [.8, .3, .04]].map(([r, g, b]) => ({ r, g, b }));
  for (const r of [...map.roads, ...(map.aprons || [])]) {
    if (!['trunk', 'primary', 'secondary', 'tertiary', 'apron'].includes(r.t) || r.deck) continue;
    const p = r.p;
    for (let i = 0; i < p.length - 2; i += 2) {
      const ax = p[i], az = p[i + 1], L = Math.hypot(p[i + 2] - ax, p[i + 3] - az); if (L < .5) continue;
      const ux = (p[i + 2] - ax) / L, uz = (p[i + 3] - az) / L, n = Math.max(1, Math.round(L / .8)), st = L / n;
      for (const sg of [-1, 1]) for (let k = 0; k < n; k++) {
        const s = (k + .5) * st, nx = -uz * sg, nz = ux * sg, o = r.w / 2, x = ax + ux * s + nx * o, z = az + uz * s + nz * o;
        if (!inArea(map.area, x, z) || roadDist(x + nx * .3, z + nz * .3) < .22) continue;
        if (zebras.some(q => Math.hypot(q.a[0] - x, q.a[1] - z) < 1.9 || Math.hypot(q.b[0] - x, q.b[1] - z) < 1.9)) continue;
        if ((map.mouths || []).some(q => pointInPoly(x, z, q))) continue;                                            // mulut masuk taman
        if ((map.plates || []).some(q => Math.hypot(x - q.p[8], z - q.p[9]) < 3.2 || pointInPoly(x + nx * .3, z + nz * .3, q.p))) continue;      // pelataran punya kanstin sendiri
        const h = st / 2, c = look?.rainbow(x, z) ? RB[k % 6] : k % 2 ? r.yk || look?.yellow(x, z) ? Y : W : K, P = (t, d, y) => [x + ux * t + nx * d, y, z + uz * t + nz * d], uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
        b.face([P(-h, 0, 0), P(h, 0, 0), P(h, .03, H), P(-h, .03, H)], [-nx, .15, -nz], uv, c);
        b.face([P(-h, .03, H), P(h, .03, H), P(h, D, H), P(-h, D, H)], [0, 1, 0], uv, c);
        b.face([P(-h, D, 0), P(h, D, 0), P(h, D, H), P(-h, D, H)], [nx, 0, nz], uv, c);
      }
    }
  }
  if (!b.i.length) return;
  const m = new THREE.Mesh(b.build(), weather(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6 })));
  m.receiveShadow = true; group.add(m);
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
    if (b.open) continue;                                            // beratap tanpa dinding: yang padat hanya tiangnya
    const xs = b.p.filter((_, i) => i % 2 === 0), zs = b.p.filter((_, i) => i % 2 === 1);
    add({ poly: b.p }, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs));
  }
  for (const [x, z, s] of map.trees) add({ circle: [x, z, .3 * s] }, x - 1, z - 1, x + 1, z + 1);
  for (const [x, z] of map.lamps) add({ circle: [x, z, .12] }, x - 1, z - 1, x + 1, z + 1);
  for (const e of extra) {
    if (e.circle) { const [x, z, r] = e.circle; add(e, x - r, z - r, x + r, z + r); }
    else { const xs = e.poly.filter((_, i) => i % 2 === 0), zs = e.poly.filter((_, i) => i % 2 === 1); add(e, Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)); }
  }
  if (map.meetTower) { const [x, z] = map.meetTower; add({ circle: [x, z, 2.4] }, x - 3, z - 3, x + 3, z + 3); }
  return {
    limit: (x, z) => clampArea(map.area, x, z, 4),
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
  [...map.roads, ...(map.aprons || [])].forEach(r => {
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
