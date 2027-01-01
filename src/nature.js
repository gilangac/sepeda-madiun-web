import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU, canvasTex, rng, hash } from './geo.js';
import { uTime } from './atmos.js';

/* Pohon dari kartu daun (3 jenis: peneduh, trembesi, palem), rumput di sekitar kamera, daun jatuh, dan burung. */

const lin = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

function leafTexture() {
  // kiri: ranting berdaun; kanan: pelepah palem
  const r = rng(23);
  const t = canvasTex(1024, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const leaf = (x, y, a, l, wd, c) => {
      g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = c;
      g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * .45, -wd, l, 0); g.quadraticCurveTo(l * .45, wd, 0, 0); g.fill();
      g.strokeStyle = 'rgba(255,255,220,.22)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(l * .9, 0); g.stroke(); g.restore();
    };
    for (let k = 0; k < 330; k++) {
      const a = r() * TAU, d = Math.pow(r(), .62) * 205, x = 256 + Math.cos(a) * d, y = 256 + Math.sin(a) * d;
      const L = 40 + r() * 42;
      leaf(x, y, a + (r() - .5) * 2.2, 30 + r() * 20, 7 + r() * 5, `hsl(${74 + r() * 30},${34 + r() * 20}%,${L}%)`);
    }
    g.strokeStyle = '#8a8a4c'; g.lineWidth = 5; g.beginPath(); g.moveTo(768, 512); g.lineTo(768, 6); g.stroke();
    for (let y = 500; y > 8; y -= 6.5) for (const s of [-1, 1]) {
      const f = 1 - y / 512, l = 225 * Math.sin(Math.PI * Math.min(1, .12 + f * .86)) ** .7;
      leaf(768, y, s > 0 ? -.55 - r() * .12 : Math.PI + .55 + r() * .12, l, 5.5, `hsl(${76 + r() * 18},${36 + r() * 16}%,${42 + r() * 28}%)`);
    }
  }, false);
  t.anisotropy = 4;
  return t;
}

class Cards {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  quad(P, N, uv, col) {
    const b = this.p.length / 3;
    P.forEach((q, k) => { this.p.push(q.x, q.y, q.z); this.n.push(N[k].x, N[k].y, N[k].z); this.uv.push(...uv[k]); this.c.push(...col[k]); });
    this.i.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  build() {
    const g = new THREE.BufferGeometry(), A = (n, a, s) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, s));
    A('position', this.p, 3); A('normal', this.n, 3); A('uv', this.uv, 2); A('color', this.c, 3); g.setIndex(this.i); return g;
  }
}

function canopy(blobs, count, size, seed, base) {
  const r = rng(seed), C = new Cards(), V = (x, y, z) => new THREE.Vector3(x, y, z);
  let lo = 1e9, hi = -1e9; for (const b of blobs) { lo = Math.min(lo, b[1] - b[4]); hi = Math.max(hi, b[1] + b[4]); }
  const mid = V(0, lo + (hi - lo) * .25, 0), vol = blobs.reduce((s, b) => s + b[3] * b[3], 0);
  for (const [x, y, z, rx, ry] of blobs) for (let k = 0, n = Math.round(count * rx * rx / vol); k < n; k++) {
    const u = r() * 2 - 1, a = r() * TAU, q = Math.sqrt(1 - u * u), d = V(q * Math.cos(a), u, q * Math.sin(a)), rad = .62 + .40 * Math.sqrt(r());
    const p = V(x + d.x * rx * rad, y + d.y * ry * rad, z + d.z * rx * rad);
    const f = d.clone().add(V(r() - .5, r() - .5, r() - .5).multiplyScalar(1.5)).normalize();
    const e1 = V(r() - .5, r() - .5, r() - .5).cross(f).normalize(), e2 = f.clone().cross(e1), s = size * (.75 + r() * .5) / 2;
    const P = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => p.clone().addScaledVector(e1, i * s).addScaledVector(e2, j * s));
    const N = P.map(v => v.clone().sub(mid).normalize().multiplyScalar(.7).add(d.clone().multiplyScalar(.5)).add(V(0, .2, 0)).normalize());
    const o = (.42 + .58 * (p.y - lo) / (hi - lo)) * (.55 + .45 * (rad - .62) / .4) * (.85 + r() * .3);
    const c = [base[0] * o, base[1] * o, base[2] * o];
    C.quad(P, N, [[.01, .01], [.49, .01], [.49, .99], [.01, .99]], [c, c, c, c]);
  }
  return C.build();
}

function limb(ax, ay, az, bx, by, bz, r0, r1, seg = 7) {
  const d = new THREE.Vector3(bx - ax, by - ay, bz - az), g = new THREE.CylinderGeometry(r1, r0, d.length(), seg, 1, true);
  g.translate(0, d.length() / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(ax, ay, az);
  return g;
}

function species(lite) {
  const k = lite ? .5 : 1, sz = lite ? 1.35 : 1;
  const shade = {
    leaf: canopy([[0, 5.3, 0, 2.2, 1.9], [1.5, 4.7, .7, 1.5, 1.2], [-1.4, 4.9, -.8, 1.6, 1.3], [.3, 6.5, -.4, 1.5, 1.2], [-.6, 4.6, 1.5, 1.4, 1.1], [1, 5.6, -1.4, 1.4, 1.2]], 230 * k, 1.35 * sz, 5, lin('#a3bf58')),
    wood: mergeGeometries([limb(0, -.1, 0, .05, 2.9, 0, .25, .17), limb(.05, 2.8, 0, 1.3, 4.7, .6, .13, .05), limb(.05, 2.7, 0, -1.2, 4.8, -.7, .13, .05), limb(.05, 2.8, 0, .2, 5.8, -.2, .14, .05), limb(.05, 2.9, 0, -.5, 4.6, 1.2, .1, .04)]),
  };
  const B = [[0, 6.6, 0, 2.6, 1]]; for (let i = 0; i < 9; i++) { const a = i / 9 * TAU + .3, d = i % 2 ? 3.4 : 2.7; B.push([Math.cos(a) * d, 5.9 + (i % 3) * .3, Math.sin(a) * d, 1.75, .85]); }
  const W = [limb(0, -.1, 0, 0, 2.3, 0, .42, .3, 9)];
  for (let i = 0; i < 7; i++) { const a = i / 7 * TAU, m = [Math.cos(a) * 1.3, 4.1, Math.sin(a) * 1.3]; W.push(limb(0, 2.1, 0, ...m, .2, .13), limb(...m, Math.cos(a + .15) * 3.1, 5.8, Math.sin(a + .15) * 3.1, .13, .05)); }
  const rain = { leaf: canopy(B, 330 * k, 1.55 * sz, 9, lin('#98b554')), wood: mergeGeometries(W) };
  // palem
  const C = new Cards(), r = rng(31), V = (x, y, z) => new THREE.Vector3(x, y, z), base = lin('#a5bd5c');
  const top = V(.35, 6.6, 0);
  for (let i = 0; i < 15; i++) {
    const a = i / 15 * TAU + r() * .3, up = i % 3 === 0 ? 1.05 : i % 3 === 1 ? .6 : .2, L = 2.7 + r() * .5, dir = V(Math.cos(a), 0, Math.sin(a)), side = V(-dir.z, 0, dir.x);
    const at = t => top.clone().addScaledVector(dir, L * t * Math.cos(up * .7)).add(V(0, L * (Math.sin(up) * t - .95 * t * t), 0));
    const S = 4;
    for (let s = 0; s < S; s++) {
      const t0 = s / S, t1 = (s + 1) / S, p0 = at(t0), p1 = at(t1), w = .62, N = V(dir.x * .3, 1, dir.z * .3).normalize(), c = base.map(q => q * (.65 + .4 * t1));
      C.quad([p0.clone().addScaledVector(side, -w), p0.clone().addScaledVector(side, w), p1.clone().addScaledVector(side, w), p1.clone().addScaledVector(side, -w)], [N, N, N, N], [[.51, t0], [.99, t0], [.99, t1], [.51, t1]], [c, c, c, c]);
    }
  }
  const palm = { leaf: C.build(), wood: mergeGeometries([limb(0, -.1, 0, .12, 2.4, 0, .2, .15), limb(.12, 2.4, 0, .22, 4.6, 0, .15, .13), limb(.22, 4.6, 0, .35, 6.7, 0, .13, .12)]) };
  if (lite) for (const t of [shade, rain]) t.far = tipis(t.leaf);
  return [shade, rain, palm];
}

// daun untuk pohon jauh: sepertiga helai, tiap helai dibesarkan supaya tajuknya tetap rimbun
function tipis(g) {
  const p = g.attributes.position, ix = g.index.array, n = Math.floor(ix.length / 6), I = [], P = p.array.slice();
  for (let q = 0; q < n; q += 3) { const f = [...ix.slice(q * 6, q * 6 + 6)], v = [...new Set(f)], c = [0, 1, 2].map(k => v.reduce((s, i) => s + p.array[i * 3 + k], 0) / v.length); for (const i of v) for (let k = 0; k < 3; k++) P[i * 3 + k] = c[k] + (p.array[i * 3 + k] - c[k]) * 1.55; I.push(...f); }
  const o = g.clone(); o.setAttribute('position', new THREE.BufferAttribute(P, 3)); o.setIndex(I); return o;
}

export function buildTrees(list, lite) {
  const g = new THREE.Group(), kinds = species(lite), tex = leafTexture();
  const leafM = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, alphaTest: .42, side: THREE.DoubleSide, roughness: .62, envMapIntensity: .55 });
  leafM.onBeforeCompile = sh => {
    sh.uniforms.uTime = uTime;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
      { vec2 o=instanceMatrix[3].xz; float k=max(position.y-2.5,0.);
        transformed.x+=sin(uTime*1.1+o.x*.3+position.y*.5)*.022*k+sin(uTime*3.7+position.x*3.+position.z*2.+o.y)*.018;
        transformed.y+=sin(uTime*3.1+position.z*3.+o.x)*.018;
        transformed.z+=cos(uTime*.9+o.y*.3+position.y*.4)*.018*k; }
      #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 td=fwidth(vMapUv)*512.; diffuseColor.a*=1.+max(0.,log2(max(td.x,td.y)))*.30; }`)
      .replace('#include <normal_fragment_maps>', 'normal=normalize(vNormal);')
      .replace('#include <opaque_fragment>', `
        { vec3 L=directionalLights[0].direction; float tr=pow(max(dot(-normalize(vViewPosition),L),0.),3.);
          outgoingLight+=diffuseColor.rgb*vec3(1.1,1.15,.5)*(tr*1.5+.10)*directionalLights[0].color*.35; }
        #include <opaque_fragment>`);
  };
  leafM.customProgramCacheKey = () => 'leaf';
  const woodM = new THREE.MeshStandardMaterial({ color: 0x5a4a3b, roughness: .95 });
  const sets = [[], [], []];
  list.forEach(([x, z, s, jenis], i) => { const h = hash(i, 77); sets[jenis ?? (s > 1.15 && h < .55 ? 1 : s < 1.1 && h > .86 ? 2 : 0)].push([x, z, s, i]); });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), S = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  sets.forEach((set, k) => {
    if (!set.length) return;
    const a = new THREE.InstancedMesh(kinds[k].leaf, leafM, set.length), b = new THREE.InstancedMesh(kinds[k].wood, woodM, set.length);
    set.forEach(([x, z, s, i], j) => {
      q.setFromAxisAngle(up, hash(i, 5) * TAU); const sc = Math.max(.82, k === 1 ? s * .92 : s) * (.9 + hash(i, 6) * .25);
      S.set(sc, sc * (.92 + hash(i, 7) * .2), sc); m.compose(p.set(x, 0, z), q, S); a.setMatrixAt(j, m); b.setMatrixAt(j, m);
      c.setRGB(.85 + hash(i, 8) * .4, .9 + hash(i, 9) * .22, .75 + hash(i, 10) * .3); a.setColorAt(j, c);
    });
    a.castShadow = b.castShadow = true; a.receiveShadow = b.receiveShadow = true; if (kinds[k].far) a.userData.jauh = kinds[k].far; g.add(a, b);
  });
  return g;
}

/* rumput: petak yang mengikuti kamera (melingkar), hanya tumbuh di area rumput menurut peta topeng */
export function buildGrass(map, count = 15000, span = 46) {
  const R = map.area.r + 20, N = 2048, cv = document.createElement('canvas'); cv.width = cv.height = N;
  const g = cv.getContext('2d'), X = v => (v + R) / (2 * R) * N;
  const path = p => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(p[i]), X(p[i + 1])); };
  g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
  g.fillStyle = '#fff'; for (const a of map.areas) if (['grass', 'wood', 'pitch'].includes(a.t)) { path(a.p); g.closePath(); g.fill(); }
  g.fillStyle = g.strokeStyle = '#000'; g.lineCap = 'round';
  for (const a of map.areas) if (!['grass', 'wood', 'pitch'].includes(a.t)) { path(a.p); g.closePath(); g.fill(); }
  for (const b of map.buildings) { path(b.p); g.closePath(); g.fill(); }
  for (const r of map.roads) { path(r.p); g.lineWidth = (r.w + (r.r >= 5 ? 4.8 : .9)) / (2 * R) * N; g.stroke(); }
  for (const p of map.bare || []) { path(p); g.closePath(); g.fill(); }                    // lantai, pasir, dan tembok di dalam taman
  const mask = new THREE.CanvasTexture(cv); mask.flipY = false; mask.generateMipmaps = false; mask.minFilter = THREE.LinearFilter;
  const r = rng(3), P = [], Nn = [], H = [], ix = [];
  for (let k = 0; k < 6; k++) {
    const a = r() * TAU, d = r() * .11, x = Math.cos(a) * d, z = Math.sin(a) * d, b = r() * TAU, w = .009 + r() * .006, h = .07 + r() * .10, l = .03 + r() * .06, i = P.length / 3;
    P.push(x - Math.cos(b) * w, 0, z - Math.sin(b) * w, x + Math.cos(b) * w, 0, z + Math.sin(b) * w, x - Math.sin(b) * l, h, z + Math.cos(b) * l);
    Nn.push(0, 1, 0, 0, 1, 0, 0, 1, 0); H.push(0, 0, 1); ix.push(i, i + 1, i + 2);
  }
  const geo = new THREE.InstancedBufferGeometry(); geo.setIndex(ix);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(Nn, 3)); geo.setAttribute('aH', new THREE.Float32BufferAttribute(H, 1));
  const off = new Float32Array(count * 3); for (let i = 0; i < count; i++) { off[i * 3] = r() * span; off[i * 3 + 1] = r() * span; off[i * 3 + 2] = r(); }
  geo.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3)); geo.instanceCount = count;
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .75, side: THREE.DoubleSide, envMapIntensity: .5 });
  const uC = { value: new THREE.Vector2() };
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uTime, uC, uMask: { value: mask } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aH; attribute vec3 aOff; uniform float uTime; uniform vec2 uC; uniform sampler2D uMask; varying float vH; varying float vR;')
      .replace('#include <begin_vertex>', `vec3 transformed;
      { const float SP=${span.toFixed(1)}; vec2 b=mod(aOff.xy-uC+SP*.5,SP)-SP*.5; vec2 w=uC+b;
        float gm=step(.5,texture2D(uMask,(w+${R.toFixed(1)})/${(2 * R).toFixed(1)}).r);
        float s=gm*(.65+aOff.z*.8)*(1.-smoothstep(SP*.33,SP*.49,length(b)));
        float an=aOff.z*40.; mat2 ro=mat2(cos(an),-sin(an),sin(an),cos(an));
        transformed=vec3(w.x,0.,w.y)+vec3((ro*position.xz).x,position.y,(ro*position.xz).y)*s;
        transformed.x+=aH*sin(uTime*1.7+w.x*.8+w.y*.5)*.025*s; transformed.y+=.012; vH=aH; vR=aOff.z; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vH; varying float vR;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb=mix(vec3(.045,.075,.018),mix(vec3(.16,.23,.05),vec3(.27,.26,.09),vR*vR),vH);')
      .replace('#include <normal_fragment_maps>', 'normal=normalize(vNormal);');
  };
  m.customProgramCacheKey = () => 'grass';
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.receiveShadow = true;
  mesh.userData.update = (x, z) => uC.value.set(x, z);
  return mesh;
}

/* daun kering melayang di sekitar pemain */
export function buildDrift(count = 110) {
  const r = rng(41), geo = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(.075, .038));
  const off = new Float32Array(count * 4); for (let i = 0; i < off.length; i++) off[i] = r();
  geo.setAttribute('aO', new THREE.InstancedBufferAttribute(off, 4)); geo.instanceCount = count;
  const uP = { value: new THREE.Vector3() };
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime, uP },
    vertexShader: `attribute vec4 aO; uniform float uTime; uniform vec3 uP; varying vec3 vC;
      void main(){ vec3 S=vec3(26.,6.,26.); vec3 b=aO.xyz*S+vec3(uTime*(.5+aO.w*.6),-uTime*(.35+aO.w*.35),sin(uTime*.7+aO.w*20.)*.8);
        b.xz=mod(b.xz-uP.xz+13.,26.)-13.+uP.xz; b.y=mod(b.y,S.y);
        float a=uTime*(1.5+aO.w*2.)+aO.x*20., c=cos(a), s=sin(a); vec3 p=position; p.yz=mat2(c,-s,s,c)*p.yz; p.xz=mat2(c,s,-s,c)*p.xz;
        vC=mix(vec3(.42,.27,.07),vec3(.30,.33,.09),step(.5,aO.w))*(.6+.6*abs(c)); p*=smoothstep(2.2,4.5,distance(b,uP)); gl_Position=projectionMatrix*viewMatrix*vec4(b+p,1.); }`,
    fragmentShader: 'varying vec3 vC; void main(){ gl_FragColor=vec4(vC,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  });
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; mesh.userData.update = p => uP.value.copy(p);
  return mesh;
}

/* kawanan burung berputar di atas alun-alun */
export function buildBirds(cx, cz, count = 26) {
  const r = rng(8), geo = new THREE.InstancedBufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, .16, 0, 0, -.16, .46, 0, -.06, 0, 0, .16, -.46, 0, -.06, 0, 0, -.16], 3));
  const o = new Float32Array(count * 4); for (let i = 0; i < o.length; i++) o[i] = r();
  geo.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 4)); geo.instanceCount = count;
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime },
    vertexShader: `attribute vec4 aO; uniform float uTime;
      void main(){ float g=floor(aO.w*3.), a=uTime*(.10+.03*g)+g*2.1+aO.x*.35, R=48.+g*26.+aO.y*9.;
        vec3 c=vec3(${cx.toFixed(1)}+cos(a)*R,21.+g*6.+aO.z*4.+sin(uTime*.6+aO.x*9.),${cz.toFixed(1)}+sin(a)*R);
        vec3 f=vec3(-sin(a),0.,cos(a)), s=vec3(cos(a),0.,sin(a)); float fl=sin(uTime*(8.+aO.x*3.)+aO.y*20.)*step(.25,fract(uTime*.13+aO.z));
        vec3 p=c+f*position.z+s*position.x+vec3(0.,abs(position.x)*(.25+fl*.8),0.); gl_Position=projectionMatrix*viewMatrix*vec4(p,1.); }`,
    fragmentShader: 'void main(){ gl_FragColor=vec4(.045,.045,.05,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  });
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; return mesh;
}
