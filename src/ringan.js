import * as THREE from 'three';

/* Khusus HP: gambar yang sama dengan kerja jauh lebih sedikit, supaya HP lama kuat dan tidak cepat panas.
   1. Cahaya sekitar dihitung dengan rumus enam arah, bukan membaca peta pantulan berkali-kali di tiap piksel. Warnanya disalin
      dari peta pantulan game ini, jadi hampir tidak berbeda. Benda mengilap (genangan, kaca, krom) tetap memakai pantulan asli.
   2. Benda jauh yang sudah tertutup kabut tidak digambar; detail kecil (pagar, motor parkir, kabel) berhenti digambar lebih dekat.
   3. Pohon jauh memakai daun yang lebih sedikit.
   4. Tiga tingkat grafis. Ringan dan Sedang memakai 30 gambar per detik. */

export const HP = (() => { const q = new URLSearchParams(location.search).get('q'); return q ? q === 'lo' : matchMedia('(pointer:coarse)').matches || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent); })();

if (HP) {
  const C = THREE.ShaderChunk, ganti = (k, a, b) => { if (C[k].includes(a)) C[k] = C[k].replace(a, b); else console.warn('ringan: potongan shader berubah', k); };
  ganti('envmap_physical_pars_fragment', 'vec3 getIBLIrradiance(', `vec3 ambien( const in vec3 normal ) {
		vec3 n = inverseTransformDirection( normal, viewMatrix ), q = n * n;
		return ( q.x * ( n.x > 0. ? vec3( .49, .444, .418 ) : vec3( .317, .342, .388 ) ) + q.y * ( n.y > 0. ? vec3( .317, .344, .432 ) : vec3( .191, .176, .152 ) ) + q.z * ( n.z > 0. ? vec3( .398, .39, .4 ) : vec3( .378, .387, .415 ) ) ) * envMapIntensity;
	}
	vec3 getIBLIrradiance(`);
  ganti('lights_fragment_maps', 'iblIrradiance += getIBLIrradiance( geometryNormal );', 'vec3 amb = ambien( geometryNormal ); iblIrradiance += PI * amb;');
  ganti('lights_fragment_maps', 'radiance += getIBLRadiance( geometryViewDir, geometryNormal, material.roughness );', `vec3 pantul = ambien( reflect( - geometryViewDir, geometryNormal ) );
		if ( material.roughness < .5 ) pantul = mix( getIBLRadiance( geometryViewDir, geometryNormal, material.roughness ), pantul, smoothstep( .3, .5, material.roughness ) );
		radiance += pantul;`);
  ganti('lights_physical_pars_fragment', 'reflectedLight.directSpecular += irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );', 'if ( dotNL > 0. && material.roughness < .75 ) reflectedLight.directSpecular += smoothstep( .75, .5, material.roughness ) * irradiance * BRDF_GGX( directLight.direction, geometryViewDir, geometryNormal, material );');
}

/* ---------- tingkat grafis ---------- */
// dpr: ketajaman tertinggi dan terendah; fog: kabut mulai dan habis (meter); detail: pengali jarak benda kecil; orang: pejalan kaki di sekitar
export const TINGKAT = {
  ringan: { nama: 'Ringan', fps: 30, dpr: 1.25, min: 1, fog: [70, 185], detail: .65, orang: 9 },
  sedang: { nama: 'Sedang', fps: 30, dpr: 1.6, min: 1.25, fog: [110, 250], detail: 1, orang: 14 },
  tinggi: { nama: 'Tinggi', fps: 60, dpr: 2, min: 1.25, fog: [180, 340], detail: 1.5, orang: 14 },
};
const K = 'madiun_grafis';
export function pilihan() { try { const v = localStorage.getItem(K); return TINGKAT[v] ? v : null; } catch (_) { return null; } }
// ketukan di mana saja pada barisnya membuka daftar; browser tanpa showPicker tetap bisa lewat kotak pilihannya
export function bukaPilihan(e) { if (e.target.tagName !== 'SELECT') try { e.currentTarget.querySelector('select').showPicker(); } catch (_) {} }
export function simpan(v) { try { localStorage.setItem(K, v); } catch (_) {} }
// tebakan awal: memori atau inti sedikit, dan iPhone berlayar 2x (XR, 11, SE) mulai dari Ringan
export function tebak() { return (navigator.deviceMemory || 8) <= 4 || (navigator.hardwareConcurrency || 8) <= 4 || (/iPhone/.test(navigator.userAgent) && devicePixelRatio <= 2) ? 'ringan' : 'sedang'; }

/* ---------- jarak gambar ---------- */
// Memakai layers, bukan visible, karena visible sudah dipakai bagian lain untuk menyalakan dan mematikan kelompoknya sendiri.
export function jarak(root, lepas = []) {
  root.updateMatrixWorld(true); const list = [], c = new THREE.Vector3();
  const isi = o => {
    if (lepas.includes(o)) return;
    if ((o.isMesh || o.isLineSegments) && o.frustumCulled) {
      if (o.isInstancedMesh && !o.boundingSphere) o.computeBoundingSphere(); const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere();
      const s = o.boundingSphere || g.boundingSphere, k = o.matrixWorld.getMaxScaleOnAxis(); c.copy(s.center).applyMatrix4(o.matrixWorld);
      if (s.radius * k < 400) list.push({ o, x: c.x, z: c.z, r: s.radius * k, near: o.userData.dekat || 0, a: g, b: o.userData.jauh || null, on: true });
      if (!o.children.length) o.matrixWorldAutoUpdate = false;      // benda diam: posisinya tidak perlu dihitung ulang tiap gambar
    }
    for (const q of o.children) isi(q);
  };
  isi(root);
  let px = 1e9, pz = 1e9, T = null;
  return (x, z, t) => {                                               // dihitung ulang tiap pemain berpindah 6 meter
    if (t === T && Math.hypot(x - px, z - pz) < 6) return; px = x; pz = z; T = t;
    for (const q of list) {
      const d = Math.hypot(q.x - x, q.z - z) - q.r, on = d < (q.near ? Math.min(t.fog[1], q.near * t.detail) : t.fog[1]) + 6;
      if (on !== q.on) { q.on = on; on ? q.o.layers.enable(0) : q.o.layers.disable(0); }
      if (q.b && on) { const g = d > 38 * t.detail ? q.b : q.a; if (q.o.geometry !== g) q.o.geometry = g; }
    }
  };
}
