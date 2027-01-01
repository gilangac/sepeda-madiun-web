import * as THREE from 'three';

/* Penghematan kerja tanpa mengubah gambar.
   1. Bayangan benda diam (gedung, pohon, tiang) disimpan; tiap frame hanya benda bergerak yang digambar di atasnya.
   2. Bagian sepeda yang bergerak bersama digabung menjadi satu mesh.
   3. Bayangan benda bergerak memakai versi mesh yang disederhanakan: detail di bawah 1,2 cm hilang di peta bayangan yang satu titiknya sekitar 6 cm.
   4. Tepi bayangan dihitung dengan 9 kali baca tekstur, bukan 17, dengan hasil yang sama.
   5. Layar 120 Hz ke atas tidak digambar lebih sering daripada yang perlu. */

/* ---------- tepi bayangan ---------- */
// PCF bawaan three.js membaca 17 titik, padahal hanya mengenai 3x3 titik peta; di sini tiap titik dibaca sekali dengan bobot yang sama.
// Sisi yang membelakangi matahari tidak menerima cahaya langsung, jadi bayangannya tidak perlu dibaca.
{
  const C = THREE.ShaderChunk, a = C.shadowmap_pars_fragment, i = a.indexOf('vec2 texelSize', a.indexOf('SHADOWMAP_TYPE_PCF )')), j = a.indexOf('#elif defined( SHADOWMAP_TYPE_PCF_SOFT )', i), call = '( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]';
  if (i > 0 && j > i && C.lights_fragment_begin.includes(call)) {
    C.shadowmap_pars_fragment = a.slice(0, i) + `
      vec2 sp = shadowCoord.xy * shadowMapSize, sf = fract( sp ); ivec2 sc = ivec2( floor( sp ) ), sm = ivec2( shadowMapSize ) - 1;
      vec3 wx = sf.x < .5 ? vec3( 1., 2., 0. ) : vec3( 0., 2., 1. ), wy = sf.y < .5 ? vec3( 1., 2., 0. ) : vec3( 0., 2., 1. );
      shadow = 0.;
      for ( int y = 0; y < 3; y ++ ) for ( int x = 0; x < 3; x ++ )
        shadow += step( shadowCoord.z, unpackRGBAToDepth( texelFetch( shadowMap, clamp( sc + ivec2( x - 1, y - 1 ), ivec2( 0 ), sm ), 0 ) ) ) * ( wx[ x ] * wy[ y ] + ( x == 1 && y == 1 ? 0. : 1. ) );
      shadow /= 17.;
    ` + a.slice(j);
    C.lights_fragment_begin = C.lights_fragment_begin.replace(call, `( directLight.visible && receiveShadow && dot( geometryNormal, directLight.direction ) > 0. ) ? getShadow( directionalShadowMap[ i ]`);
  }
}

/* ---------- mesh sederhana untuk bayangan ---------- */
const swap = new Map(), made = new WeakMap(), CELL = .012;           // mesh -> geometri bayangannya
function coarse(g, count = Infinity) {
  const p = g.attributes.position, ix = g.index, n = Math.min(count, ix ? ix.count : p.count), rep = new Uint32Array(p.count), seen = new Map(), I = [], tris = new Set(), f = v => Math.round(v / CELL) + 2048;
  for (let i = 0; i < p.count; i++) { const k = (f(p.getX(i)) * 4096 + f(p.getY(i))) * 4096 + f(p.getZ(i)); let r = seen.get(k); if (r === undefined) seen.set(k, r = i); rep[i] = r; }
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = [0, 1, 2].map(k => rep[ix ? ix.getX(i + k) : i + k]); if (a === b || b === c || a === c) continue;
    const k = [a, b, c].sort((x, y) => x - y).join(); if (!tris.has(k)) { tris.add(k); I.push(a, b, c); }
  }
  const o = new THREE.BufferGeometry(); for (const k of ['position', 'skinIndex', 'skinWeight']) if (g.attributes[k]) o.setAttribute(k, g.attributes[k]);
  o.setIndex(I); o.boundingSphere = g.boundingSphere; return o;
}
// satu material bayangan per jenis mesh; kalau dipakai bergantian, three.js menyiapkan ulang shadernya tiap kali jenisnya berganti
const DEPTH = {};
function depthFor(o) { if (o.isMesh && o.castShadow && !Array.isArray(o.material) && !o.material.alphaTest) o.customDepthMaterial = DEPTH[o.isSkinnedMesh ? 's' : o.isInstancedMesh ? o.instanceColor ? 'c' : 'i' : 'm'] ??= new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); }
export function lightShadows(root) {
  root.traverse(o => {
    if (!o.isMesh || !o.castShadow || swap.has(o) || Array.isArray(o.material) || o.material.alphaTest) return;
    depthFor(o);
    const g = o.geometry; if ((g.index || g.attributes.position).count < 600) return;
    if (!g.boundingSphere) g.computeBoundingSphere();
    if (!made.has(g)) made.set(g, coarse(g)); swap.set(o, made.get(g));
  });
}
export function dropShadows(root) { root.traverse(o => swap.delete(o)); }

/* ---------- bayangan benda diam ---------- */

export function cacheShadows(renderer, scene, light, fixed) {
  const sm = renderer.shadowMap, orig = sm.render, gl = renderer.getContext(), S = light.shadow, size = S.mapSize;
  const rt = () => new THREE.WebGLRenderTarget(size.x, size.y, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const still = rt(), live = rt(), last = new THREE.Vector3(Infinity), hidden = [];
  S.camera.updateProjectionMatrix();                                // biasanya dilakukan three.js saat membuat peta sendiri
  const fb = t => renderer.properties.get(t).__webglFramebuffer;
  const run = (map, lights, sc, cam) => { S.map = map; sm.needsUpdate = true; orig.call(sm, lights, sc, cam); };
  // salin warna dan kedalaman bayangan benda diam ke peta yang dipakai, sebagai ganti mengosongkannya
  const blit = () => {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb(still));
    gl.blitFramebuffer(0, 0, size.x, size.y, 0, 0, size.x, size.y, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb(live));
  };
  sm.render = function (lights, sc, cam) {
    if (sc !== scene || !lights.length || (!sm.autoUpdate && !sm.needsUpdate)) return orig.call(sm, lights, sc, cam);
    if (!last.equals(light.position)) {
      last.copy(light.position);
      for (const o of scene.children) if (o !== fixed && o.visible) { o.visible = false; hidden.push(o); }
      run(still, lights, sc, cam);
      for (const o of hidden) o.visible = true; hidden.length = 0;
    }
    const clear = renderer.clear, vis = fixed.visible;
    fixed.visible = false; renderer.clear = blit;
    for (const [m, g] of swap) { m.userData.full = m.geometry; m.geometry = g; }
    try { run(live, lights, sc, cam); } finally {
      fixed.visible = vis; renderer.clear = clear;
      for (const m of swap.keys()) m.geometry = m.userData.full;
    }
  };
  // benda diam tidak perlu dihitung ulang posisinya
  fixed.updateMatrixWorld(true); fixed.traverse(o => { o.matrixAutoUpdate = false; depthFor(o); });
}

/* ---------- gabung mesh sepeda ---------- */
// warna, logam, kekasaran, dan lapisan bening dititipkan di titik mesh, jadi satu material cukup untuk semua bagian
function shared(m) {
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec4 aMR; varying vec4 vMR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvMR=aMR;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec4 vMR;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vMR.x;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=vMR.y;')
      .replace('#include <lights_physical_fragment>', THREE.ShaderChunk.lights_physical_fragment.replace('material.clearcoat = clearcoat;', 'material.clearcoat = vMR.z;').replace('material.clearcoatRoughness = clearcoatRoughness;', 'material.clearcoatRoughness = vMR.w;'));
  };
  m.customProgramCacheKey = () => 'gabung';
  return m;
}
const base = { vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 1.2 };
const STD = shared(new THREE.MeshStandardMaterial(base)), PHY = shared(new THREE.MeshPhysicalMaterial({ ...base, clearcoat: 1 }));
const plain = m => !Array.isArray(m) && m.isMeshStandardMaterial && !m.userData.rb && !m.map && !m.transparent && !m.vertexColors && m.side === THREE.DoubleSide && m.emissive.getHex() === 0 && (!m.isMeshPhysicalMaterial || m.ior === 1.5);

// root: model sepeda; moving: simpul yang digerakkan tiap frame; twins: kelompok simpul yang selalu berputar bersama; minR: jari-jari bagian terkecil yang ikut bayangan
export function mergeParts(root, moving, twins, minR) {
  const lead = new Map(), sets = new Map(), out = [], q = new THREE.Matrix4();
  for (const list of twins) { const a = list.find(o => shown(o, root)); if (a) for (const o of list) if (o.parent === a.parent && Math.hypot(o.position.x - a.position.x, o.position.y - a.position.y) < 1e-6 && Math.abs(o.rotation.z - a.rotation.z) < 1e-9 && !o.rotation.x && !o.rotation.y) lead.set(o, a); }
  root.updateMatrixWorld(true);
  const jobs = []; root.traverse(o => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.userData.lepas && shown(o, root) && plain(o.material)) jobs.push(o); });
  for (const o of jobs) {
    let n = o; while (n !== root && !moving.has(n)) n = n.parent; n = lead.get(n) || n;
    const phy = !!o.material.isMeshPhysicalMaterial; let s = sets.get(n); if (!s) sets.set(n, s = [[], []]); s[+phy].push(o);
  }
  for (const [n, pair] of sets) {
    const inv = n.matrixWorld.clone().invert();
    pair.forEach((list, phy) => {
      if (!list.length) return;
      const small = o => { const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); return g.boundingSphere.radius < minR; };
      list.sort((a, b) => small(a) - small(b));                      // yang ikut bayangan di depan
      let nv = 0, ni = 0, cast = 0; for (const o of list) { nv += o.geometry.attributes.position.count; ni += o.geometry.index.count; if (!small(o)) cast = ni; }
      const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), C = new Float32Array(nv * 3), M = new Float32Array(nv * 4), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let v = 0, i = 0;
      for (const o of list) {
        const g = o.geometry.clone().applyMatrix4(q.multiplyMatrices(inv, o.matrixWorld)), m = o.material, c = g.attributes.position.count, ix = g.index.array, flip = q.determinant() < 0, p = g.attributes.position, n3 = g.attributes.normal;
        for (let j = 0, k = v; j < c; j++, k++) { P[k * 3] = p.getX(j); P[k * 3 + 1] = p.getY(j); P[k * 3 + 2] = p.getZ(j); N[k * 3] = n3.getX(j); N[k * 3 + 1] = n3.getY(j); N[k * 3 + 2] = n3.getZ(j); C[k * 3] = m.color.r; C[k * 3 + 1] = m.color.g; C[k * 3 + 2] = m.color.b; M[k * 4] = m.metalness; M[k * 4 + 1] = m.roughness; M[k * 4 + 2] = m.clearcoat || 0; M[k * 4 + 3] = m.clearcoatRoughness || 0; }
        for (let k = 0; k < ix.length; k++) I[i + k] = v + ix[flip ? k - k % 3 + 2 - k % 3 : k];
        v += c; i += ix.length; o.layers.disableAll();                // aslinya tetap ada (dipakai mencari titik sadel dan setang), hanya tidak digambar
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('aMR', new THREE.BufferAttribute(M, 4)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, phy ? PHY : STD); mesh.userData.gabung = true; mesh.castShadow = cast > 0; if (cast) { swap.set(mesh, coarse(g, cast)); depthFor(mesh); }
      n.add(mesh); out.push(mesh);
    });
  }
  // bagian asli yang sudah digabung dan varian yang tidak dipakai dicabut dari model, supaya posisinya tidak dihitung ulang tiap gambar.
  // Sadel dan setang tetap di tempat: letaknya dibaca pengendara (rider.js)
  const lepas = []; root.traverse(o => { if (o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && !o.userData.lepas && !o.userData.gabung && !o.children.length && !moving.has(o) && !/Saddle|Grips/.test(o.material.name) && (o.layers.mask === 0 || !shown(o, root))) lepas.push([o, o.parent]); });
  for (const [o, p] of lepas) p.remove(o);
  return { free() { for (const [o, p] of lepas) p.add(o); for (const m of out) { swap.get(m)?.dispose(); swap.delete(m); m.parent?.remove(m); m.geometry.dispose(); } for (const o of jobs) o.layers.set(0); } };
}
function shown(o, root) { for (let n = o; n && n !== root; n = n.parent) if (!n.visible) return false; return true; }

/* ---------- irama gambar ---------- */
// true bila giliran layar ini dilewati. Layar 120 Hz digambar 60 kali, 144 Hz 72 kali, 90 Hz dan 60 Hz tetap penuh.
// Hemat daya (pilihan pemain) atau jendela sedang tidak dipakai: sekitar 30 kali; tiap gambarnya tetap sama.
export const pace = { eco: false, slow: 1 };                         // slow: berapa kali lebih jarang daripada biasanya, dipakai pengatur resolusi
// Yang dihitung waktunya, bukan giliran layarnya: HP yang butuh 25 ms per gambar sudah kehilangan satu giliran, dan kalau giliran
// berikutnya ikut dilompati hasilnya 20 gambar per detik yang tersendat, bukan 30.
export function pacer() {
  let last = 0, drawn = 0, hz = 60; const gaps = [];
  return t => {
    const g = t - last; last = t;
    if (g > 0 && g < 100 && gaps.push(g) >= 40) { gaps.sort((a, b) => a - b); hz = Math.max(60, 1000 / gaps[12]); gaps.length = 0; }   // layar di bawah 60 Hz = gambar yang lambat, bukan layarnya
    const full = Math.max(1, Math.floor(hz / 58)), n = pace.eco || !document.hasFocus() ? Math.max(full, Math.round(hz / 30)) : full; pace.slow = n / full;
    if (t - drawn < (n - .5) * 1000 / hz) return true;
    drawn = t; return false;
  };
}
