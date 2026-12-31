import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/* Model kendaraan Indonesia dari kode (tanpa merek). Sumbu lokal: +X depan, +Y atas, +Z kanan.
   Tiap jenis: paint = bagian yang diwarnai per kendaraan, solid = bagian berwarna tetap, wheels, lampu. */

const C = new THREE.Color();
function tone(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo, n = g.attributes.position.count, a = new Float32Array(n * 3); C.set(hex);
  for (let i = 0; i < n; i++) a.set([C.r, C.g, C.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.deleteAttribute('uv'); return g;
}
const box = (l, h, w, x, y, z, hex) => tone(new THREE.BoxGeometry(l, h, w).translate(x, y, z), hex);
const ball = (r, x, y, z, hex, sx = 1, sy = 1, sz = 1) => tone(new THREE.SphereGeometry(r, 14, 10).scale(sx, sy, sz).translate(x, y, z), hex);
// batang membulat dari a ke b
function limb(a, b, r0, r1, hex, n = 10) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), g = new THREE.CylinderGeometry(r1, r0, d.length(), n);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); const m = A.add(B).multiplyScalar(.5); return tone(g.translate(m.x, m.y, m.z), hex);
}
const shape = p => { const s = new THREE.Shape(); p.forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); return s; };
// siluet samping ditebalkan selebar w; nar(y) menyempitkan bagian atas
function hull(p, w, hex, b = .05, nar = null) {
  const g = new THREE.ExtrudeGeometry(shape(p), { depth: w - 2 * b, bevelEnabled: b > 0, bevelSize: b, bevelThickness: b, bevelSegments: 2, curveSegments: 4 }).translate(0, 0, -(w / 2 - b));
  if (nar) { const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setZ(i, q.getZ(i) * nar(q.getY(i))); g.computeVertexNormals(); }
  return tone(g, hex);
}
// panel datar di sisi kiri dan kanan (kaca samping, pintu)
function sides(p, z, hex, nar = () => 1, only = 0) {
  const out = [];
  for (const k of [-1, 1]) if (!only || only === k) {
    const g = new THREE.ShapeGeometry(shape(p)); if (k < 0) { const i = g.index; for (let j = 0; j < i.count; j += 3) { const t = i.getX(j); i.setX(j, i.getX(j + 1)); i.setX(j + 1, t); } }
    const q = g.attributes.position; for (let i = 0; i < q.count; i++) q.setZ(i, k * z * nar(q.getY(i))); g.computeVertexNormals(); out.push(tone(g, hex));
  }
  return out;
}
// kaca depan/belakang: bidang miring dari (x0,y0) ke (x1,y1), lebar w0 → w1
function pane(x0, y0, x1, y1, w0, w1, hex, front) {
  const g = new THREE.BufferGeometry(), a = [x0, y0, -w0 / 2], b = [x0, y0, w0 / 2], c = [x1, y1, w1 / 2], d = [x1, y1, -w1 / 2], t = front ? [a, d, c, a, c, b] : [a, c, d, a, b, c];
  g.setAttribute('position', new THREE.Float32BufferAttribute(t.flat(), 3)); g.computeVertexNormals(); return tone(g, hex);
}
const arch = (x, r, z) => [-1, 1].map(k => tone(new THREE.CylinderGeometry(r, r, .05, 18).rotateX(Math.PI / 2).translate(x, r * .93, k * z), 0x0d0e10));
const plate = (x, y, front) => [box(.02, .13, .42, x, y, 0, 0xe9e9e4), box(.022, .05, .3, x, y, 0, 0x26282b)];
const GLASS = 0x141c22, BLK = 0x17181a, TRIM = 0x2a2c30, SKIN = 0xb07a55, CHROME = 0xb9bec4, WHITE = 0xffffff;

function mpv() {
  const nar = y => y < 1 ? 1 : 1 - (y - 1) * .24, w = 1.68;
  const cab = [[1.28, .98], [.52, 1.56], [.2, 1.63], [-1.7, 1.63], [-2.02, 1.0]];
  return {
    L: 4.3, W: 1.7, H: 1.68, paint: [hull([[-2.06, .3], [2.0, .3], [2.1, .45], [2.08, .74], [1.95, .88], [1.22, 1.0], [-2.04, 1.02], [-2.1, .7]], w, WHITE, .06), hull(cab, w - .05, WHITE, .05, nar)],
    solid: [
      ...sides([[1.02, 1.04], [.5, 1.5], [.3, 1.53], [.3, 1.04]], .845, GLASS, nar), ...sides([[.22, 1.04], [.22, 1.53], [-.66, 1.53], [-.66, 1.04]], .845, GLASS, nar), ...sides([[-.74, 1.04], [-.74, 1.53], [-1.6, 1.53], [-1.86, 1.04]], .845, GLASS, nar),
      pane(1.36, .985, .6, 1.575, 1.46, 1.28, GLASS, true), pane(-2.105, 1.04, -1.8, 1.55, 1.42, 1.24, GLASS, false),
      ...arch(1.3, .36, .82), ...arch(-1.35, .36, .82), box(.08, .16, 1.2, 2.13, .58, 0, BLK), box(.1, .12, 1.5, 2.08, .36, 0, TRIM), box(.1, .14, 1.5, -2.1, .38, 0, TRIM), ...plate(2.18, .5), ...plate(-2.17, .72),
      box(.14, .13, .34, 2.06, .78, -.6, 0xf4f6f8), box(.14, .13, .34, 2.06, .78, .6, 0xf4f6f8), box(.05, .1, .16, .98, 1.08, -.92, BLK), box(.05, .1, .16, .98, 1.08, .92, BLK), box(3.6, .05, 1.64, 0, .3, 0, BLK),
      box(.16, .025, .02, .1, .88, .865, CHROME), box(.16, .025, .02, .1, .88, -.865, CHROME), box(.16, .025, .02, -.95, .88, .865, CHROME), box(.16, .025, .02, -.95, .88, -.865, CHROME),
      ball(.13, .15, 1.36, .36, 0x2b1d14), box(.26, .36, .42, .02, 1.1, .36, 0x4a5a6a),
    ],
    wheels: [[1.3, .31, -.77, .2], [1.3, .31, .77, .2], [-1.35, .31, -.77, .2], [-1.35, .31, .77, .2]], tail: [[-2.1, .9, -.68, .1, .2, .16], [-2.1, .9, .68, .1, .2, .16]], sein: [[2.1, .66, .74], [-2.12, .74, .7]],
    colors: [0xe8e9ea, 0xb9bdc2, 0x1d1f22, 0x7a1a1e, 0x3c4a58, 0xcfc8b8, 0x24384f],
  };
}
function angkot() {
  const nar = y => y < 1 ? 1 : 1 - (y - 1) * .13, w = 1.54, z = .775;
  const win = (a, b) => sides([[a, 1.06], [a, 1.58], [b, 1.58], [b, 1.06]], z, GLASS, nar);
  return {
    L: 3.8, W: 1.56, H: 1.9, paint: [hull([[-1.82, .32], [1.76, .32], [1.84, .5], [1.82, .98], [1.44, 1.74], [1.2, 1.82], [-1.7, 1.82], [-1.86, 1.6], [-1.88, .6]], w, WHITE, .06, nar)],
    solid: [
      ...sides([[1.52, 1.04], [1.24, 1.6], [.88, 1.6], [.88, 1.04]], z, GLASS, nar), ...win(-.02, -.8), ...win(-.88, -1.66), ...sides([[.8, 1.06], [.8, 1.58], [.06, 1.58], [.06, 1.06]], z, GLASS, nar, 1),
      ...sides([[.78, .42], [.78, 1.62], [.04, 1.62], [.04, .42]], z + .003, 0x0b0c0d, nar, -1), box(.7, .03, .3, .41, .44, -.66, 0x55585c),       // pintu samping selalu terbuka
      ...sides([[1.6, .74], [1.6, .86], [.84, .86], [.84, .74]], z + .004, 0xf1efe6), ...sides([[0, .74], [0, .86], [-1.8, .86], [-1.8, .74]], z + .004, 0xf1efe6),
      pane(1.886, 1.02, 1.566, 1.66, 1.34, 1.24, GLASS, true), pane(-1.945, 1.06, -1.925, 1.6, 1.3, 1.2, GLASS, false),
      ...arch(1.12, .33, .76), ...arch(-1.18, .33, .76), box(.08, .14, 1.44, 1.86, .4, 0, TRIM), box(.08, .14, 1.44, -1.9, .4, 0, TRIM), ...plate(1.91, .46), ...plate(-1.945, .62), box(3.3, .05, 1.48, 0, .31, 0, BLK),
      tone(new THREE.CylinderGeometry(.1, .1, .05, 16).rotateZ(Math.PI / 2).translate(1.88, .78, -.56), 0xf4f6f8), tone(new THREE.CylinderGeometry(.1, .1, .05, 16).rotateZ(Math.PI / 2).translate(1.88, .78, .56), 0xf4f6f8),
      box(.12, .2, .84, .95, 1.94, 0, 0xf6e27a), box(.125, .1, .6, .95, 1.94, 0, 0x1a1a1a), box(.05, .12, .14, 1.5, 1.14, -.785, BLK), box(.05, .12, .14, 1.5, 1.14, .785, BLK), ball(.12, .95, 1.35, .36, 0x2b1d14),
    ],
    wheels: [[1.12, .28, -.71, .17], [1.12, .28, .71, .17], [-1.18, .28, -.71, .17], [-1.18, .28, .71, .17]], tail: [[-1.92, .84, -.64, .06, .24, .12], [-1.92, .84, .64, .06, .24, .12]], sein: [[1.86, .64, .66], [-1.92, 1.0, .64]],
    colors: [0xe7b416, 0x2f6fb8, 0x2f8f57, 0xd9551e],
  };
}
function pikap() {
  const nar = y => y < 1.05 ? 1 : 1 - (y - 1.05) * .2, w = 1.62, sack = [0xd8cfb4, 0xcfc4a2, 0xe2dac2];
  const cargo = []; for (let i = 0; i < 9; i++) cargo.push(tone(new THREE.SphereGeometry(.3, 10, 7).scale(1.15, .62, .85).translate(-.35 - (i % 3) * .58, .98 + Math.floor(i / 6) * .3, ((Math.floor(i / 3) % 2) - .5) * .66 + (i > 5 ? .33 : 0)), sack[i % 3]));
  return {
    L: 4.3, W: 1.66, H: 1.82, paint: [hull([[.18, .42], [2.0, .42], [2.1, .56], [2.08, .96], [1.62, 1.1], [1.16, 1.74], [.96, 1.8], [.26, 1.8], [.18, 1.7]], w, WHITE, .06, nar), box(2.2, .38, .05, -1.0, .94, -.8, WHITE), box(2.2, .38, .05, -1.0, .94, .8, WHITE), box(.05, .38, 1.6, -2.1, .94, 0, WHITE)],
    solid: [
      ...sides([[1.5, 1.14], [1.1, 1.64], [.42, 1.64], [.42, 1.14]], .815, GLASS, nar), pane(1.7, 1.1, 1.235, 1.72, 1.4, 1.24, GLASS, true), pane(.115, 1.2, .115, 1.66, 1.2, 1.12, GLASS, false),
      box(2.2, .06, 1.62, -1.0, .74, 0, 0x55585c), ...cargo, box(4.0, .14, .8, 0, .5, 0, BLK), ...arch(1.32, .35, .795), box(.1, .14, 1.5, 2.1, .46, 0, TRIM), box(.06, .1, 1.5, -2.12, .6, 0, TRIM), ...plate(2.16, .58), ...plate(-2.16, .6),
      box(.1, .15, .3, 2.08, .8, -.58, 0xf4f6f8), box(.1, .15, .3, 2.08, .8, .58, 0xf4f6f8), box(.07, .1, .8, 2.1, .78, 0, BLK), box(.05, .18, .12, 1.42, 1.24, -.84, BLK), box(.05, .18, .12, 1.42, 1.24, .84, BLK), ball(.12, .72, 1.42, .36, 0x2b1d14), box(.24, .36, .4, .62, 1.16, .36, 0x3d5a46),
    ],
    wheels: [[1.32, .3, -.745, .19], [1.32, .3, .745, .19], [-1.25, .3, -.745, .19], [-1.25, .3, .745, .19]], tail: [[-2.14, .76, -.7, .05, .12, .16], [-2.14, .76, .7, .05, .12, .16]], sein: [[2.08, .66, .72], [-2.14, .64, .72]],
    colors: [0x1f2226, 0xe6e7e6, 0x9aa0a6, 0x2a4a7a],
  };
}
// orang duduk naik motor
function seated(x, y, { jacket, pants, helmet, hijab, grip, foot }) {
  const o = [], hip = [x, y + .1, 0], neck = [x + .1, y + .6, 0], S = .19;
  o.push(tone(new THREE.CylinderGeometry(.165, .155, .54, 12).scale(.8, 1, 1.12).rotateZ(-.18).translate(x + .05, y + .34, 0), jacket), ball(.16, x, y + .08, 0, pants, 1.15, .8, 1.1));
  o.push(limb(neck, [x + .13, y + .7, 0], .055, .055, SKIN), ball(.105, x + .16, y + .78, 0, SKIN));
  if (hijab) o.push(ball(.135, x + .13, y + .73, 0, hijab, 1, 1.15, 1), tone(new THREE.CylinderGeometry(.1, .23, .26, 12).translate(x + .08, y + .54, 0), hijab));
  o.push(tone(new THREE.SphereGeometry(.15, 16, 10, 0, Math.PI * 2, 0, Math.PI * .62).scale(1.12, 1.05, .98).translate(x + .15, y + .8, 0), helmet), tone(new THREE.SphereGeometry(.152, 12, 6, -.95 + Math.PI, 1.9, Math.PI * .34, Math.PI * .24).scale(1.12, 1.05, .98).translate(x + .155, y + .8, 0), 0x11161b));
  for (const k of [-1, 1]) {
    const sh = [x + .1, y + .54, k * S], el = [x + .27, y + .3, k * .27], hd = [grip[0], grip[1], k * grip[2]]; o.push(limb(sh, el, .058, .048, jacket), limb(el, hd, .048, .036, jacket), ball(.045, ...hd, SKIN));
    const kn = [x + .4, y + .06, k * .16], ft = [foot[0], foot[1], k * foot[2]]; o.push(limb([hip[0], hip[1] - .03, k * .09], kn, .085, .065, pants), limb(kn, ft, .062, .045, pants), box(.24, .07, .09, ft[0] + .06, ft[1] - .03, ft[2], 0x202124));
  }
  return o;
}
function bebek() {
  return {
    L: 1.9, W: .7, H: 1.6, paint: [hull([[.5, .42], [.62, .5], [.5, .98], [.4, 1.0], [.36, .6], [.05, .5], [-.1, .46], [.1, .36]], .2, WHITE, .03), hull([[-.05, .52], [-.2, .72], [-.75, .8], [-.86, .74], [-.5, .5]], .22, WHITE, .03), hull([[.88, .56], [.62, .64], [.4, .56], [.62, .58]], .13, WHITE, .02), ...[-1, 1].map(k => box(.06, .42, .14, .47, .66, k * .17, WHITE))],
    solid: [
      hull([[-.02, .72], [-.1, .8], [-.8, .85], [-.82, .79]], .25, BLK, .02), box(.5, .2, .2, .02, .32, 0, 0x4a4d52), limb([.62, .3, .07], [.44, 1.0, .07], .022, .022, CHROME), limb([.62, .3, -.07], [.44, 1.0, -.07], .022, .022, CHROME), limb([.42, 1.02, -.32], [.42, 1.02, .32], .017, .017, BLK),
      ball(.085, .55, .96, 0, 0xf4f6f8, .7, 1, 1.2), limb([-.1, .26, .14], [-.85, .36, .16], .035, .045, CHROME), limb([-.05, .3, -.1], [-.62, .3, -.1], .022, .022, 0x4a4d52), box(.2, .012, .14, -.93, .62, 0, BLK), box(.02, .13, .24, -.95, .56, 0, 0xe9e9e4), box(.022, .05, .17, -.952, .56, 0, 0x26282b),
      limb([.36, 1.03, -.26], [.34, 1.18, -.33], .008, .008, BLK), limb([.36, 1.03, .26], [.34, 1.18, .33], .008, .008, BLK), box(.015, .07, .1, .34, 1.2, -.34, BLK), box(.015, .07, .1, .34, 1.2, .34, BLK),
      ...seated(-.28, .84, { jacket: 0x2d4a3a, pants: 0x2a2e3a, helmet: 0x1b1c1f, grip: [.4, 1.03, .28], foot: [.12, .33, .17] }),
    ],
    wheels: [[.63, .3, 0, .08], [-.62, .3, 0, .09]], tail: [[-.88, .74, 0, .05, .08, .16]], sein: [[.52, .84, .17], [-.88, .7, .14]], colors: [0xb21d22, 0x1c1d20, 0x1f4fa8, 0xd8d9da, 0x1d6b4a],
  };
}
function skuter() {
  return {
    L: 1.85, W: .7, H: 1.6, paint: [hull([[.58, .3], [.7, .5], [.52, 1.0], [.4, 1.02], [.42, .62], [.36, .34]], .34, WHITE, .04), hull([[-.12, .3], [-.1, .68], [-.7, .78], [-.9, .7], [-.72, .42], [-.4, .32]], .3, WHITE, .04), hull([[.9, .5], [.66, .62], [.46, .5], [.66, .56]], .15, WHITE, .02)],
    solid: [
      box(.62, .07, .34, .14, .28, 0, TRIM), hull([[-.08, .72], [-.14, .8], [-.78, .86], [-.82, .8]], .27, BLK, .02), limb([.66, .28, .06], [.48, .7, .06], .022, .022, CHROME), limb([.42, 1.05, -.32], [.42, 1.05, .32], .017, .017, BLK), box(.06, .1, .2, .6, .84, 0, 0xf4f6f8), limb([-.3, .24, .16], [-.82, .32, .17], .04, .045, 0x3a3c40),
      box(.02, .13, .24, -.93, .56, 0, 0xe9e9e4), box(.022, .05, .17, -.932, .56, 0, 0x26282b), limb([.4, 1.06, -.26], [.36, 1.2, -.34], .008, .008, BLK), limb([.4, 1.06, .26], [.36, 1.2, .34], .008, .008, BLK), box(.015, .07, .1, .36, 1.22, -.35, BLK), box(.015, .07, .1, .36, 1.22, .35, BLK),
      ...seated(-.3, .84, { jacket: 0x7d3150, pants: 0x3a3f55, helmet: 0xe3dccb, hijab: 0xd9b7a4, grip: [.4, 1.05, .28], foot: [.14, .35, .12] }),
    ],
    wheels: [[.67, .25, 0, .1], [-.6, .25, 0, .11]], tail: [[-.9, .72, 0, .05, .08, .2]], sein: [[.62, .74, .16], [-.88, .66, .14]], colors: [0xd9d6cc, 0x8d1f2a, 0x23272e, 0x3f7c8c, 0xc99a3a],
  };
}
// becak Jawa: penumpang di depan, pengayuh di belakang
function becak() {
  const hood = new THREE.CylinderGeometry(.56, .56, .98, 14, 1, true, Math.PI * .5, Math.PI * .62).rotateX(Math.PI / 2), RED = 0xb3261e, FR = 0x1f3f7a;
  const s = [];
  for (const k of [-1, 1]) { s.push(limb([.5, .33, k * .56], [.5, .62, k * .5], .02, .02, CHROME), limb([-.05, .34, k * .16], [-1.05, .34, k * .05], .018, .018, FR), box(.86, .05, .04, .42, .88, k * .5, CHROME)); }
  s.push(box(.95, .06, .98, .45, .52, 0, FR), box(.5, .14, .9, .3, .66, 0, RED), box(.1, .5, .9, .02, .9, 0, RED), box(.36, .03, .9, 1.02, .34, 0, 0x7a5a3a), limb([.5, .33, -.56], [.5, .33, .56], .02, .02, CHROME),
    limb([-.02, .5, 0], [-.55, .36, 0], .024, .024, FR), limb([-.55, .36, 0], [-.72, .86, 0], .02, .02, FR), limb([-.72, .8, 0], [-1.05, .34, 0], .014, .014, FR), box(.28, .06, .18, -.76, .9, 0, 0x5a3b22), limb([-.08, 1.0, -.44], [-.08, 1.0, .44], .02, .02, CHROME),
    limb([-.55, .36, -.12], [-.55, .36, .12], .015, .015, CHROME), box(.03, .02, .1, -.4, .3, .16, BLK), box(.03, .02, .1, -.7, .42, -.16, BLK));
  // pengayuh: caping, kaus, celana pendek
  s.push(tone(new THREE.CylinderGeometry(.155, .14, .52, 12).scale(.8, 1, 1.1).rotateZ(-.2).translate(-.7, 1.2, 0), 0xd8d4c8), ball(.15, -.76, .96, 0, 0x3a3428, 1.1, .8, 1.1), limb([-.62, 1.45, 0], [-.6, 1.55, 0], .05, .05, SKIN), ball(.1, -.58, 1.62, 0, SKIN), tone(new THREE.ConeGeometry(.26, .17, 16).translate(-.58, 1.73, 0), 0xcdb27a));
  for (const k of [-1, 1]) {
    s.push(limb([-.64, 1.4, k * .18], [-.42, 1.18, k * .27], .048, .04, 0xd8d4c8), limb([-.42, 1.18, k * .27], [-.1, 1.02, k * .34], .036, .03, SKIN)); const kn = [k > 0 ? -.38 : -.36, k > 0 ? .8 : .92, k * .14], ft = [k > 0 ? -.4 : -.7, k > 0 ? .32 : .45, k * .16];
    s.push(limb([-.74, .94, k * .08], kn, .078, .06, 0x3a3428), limb(kn, ft, .052, .038, SKIN), box(.2, .05, .08, ft[0] + .05, ft[1], ft[2], 0x2a2320));
  }
  return { L: 2.4, W: 1.2, H: 1.85, paint: [tone(hood.translate(.36, 1.12, 0), WHITE), box(.9, .3, .04, .45, .68, -.5, WHITE), box(.9, .3, .04, .45, .68, .5, WHITE), box(.05, .3, .1, .92, .5, -.4, WHITE), box(.05, .3, .1, .92, .5, .4, WHITE)], solid: s, wheels: [[.5, .33, -.6, .05], [.5, .33, .6, .05], [-1.05, .33, 0, .05]], tail: [], sein: [], colors: [0x2b63b5, 0xc8322b, 0x2e8b57, 0xe0a81e] };
}

export const KINDS = { bebek, skuter, mpv, angkot, pikap, becak };
export const NAMES = Object.keys(KINDS);
// panjang dan lebar (m) untuk simulasi
for (const [n, l, w] of [['bebek', 1.9, .7], ['skuter', 1.85, .7], ['mpv', 4.3, 1.7], ['angkot', 3.8, 1.56], ['pikap', 4.3, 1.66], ['becak', 2.4, 1.2]]) KINDS[n].size = [l, w];

export class Fleet {
  constructor(max, lite) {
    this.group = new THREE.Group(); this.max = max; this.specs = NAMES.map(n => KINDS[n]()); this.kinds = this.specs.map(s => {
      const paintM = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: .34, metalness: .15, clearcoat: lite ? 0 : .7, clearcoatRoughness: .12, side: THREE.DoubleSide }), solidM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .42, metalness: .08 });
      const mk = (parts, mat, sh) => { const m = new THREE.InstancedMesh(mergeGeometries(parts), mat, max); m.count = 0; m.frustumCulled = false; m.castShadow = sh; m.receiveShadow = !lite; this.group.add(m); return m; };
      const p = mk(s.paint, paintM, true), d = mk(s.solid, solidM, !lite); for (let i = 0; i < max; i++) p.setColorAt(i, C.set(0xffffff)); return { p, d };
    });
    const tire = [tone(new THREE.TorusGeometry(.84, .16, 8, 22).scale(1, 1, 3.1), 0x141517), tone(new THREE.CylinderGeometry(.22, .22, .9, 10).rotateX(Math.PI / 2), 0x8d9298)];
    for (let i = 0; i < 5; i++) tire.push(tone(new THREE.BoxGeometry(.2, 1.5, .88).rotateZ(i * Math.PI / 5), 0x9aa0a6));
    this.wheel = new THREE.InstancedMesh(mergeGeometries(tire), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .6, metalness: .2 }), max * 4);
    this.lamp = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial(), max * 6); this.lamp.setColorAt(0, C.set(0));
    for (const m of [this.wheel, this.lamp]) { m.count = 0; m.frustumCulled = false; this.group.add(m); } this.wheel.castShadow = !lite;
    this.M = new THREE.Matrix4(); this.N = new THREE.Matrix4(); this.Q = new THREE.Quaternion(); this.E = new THREE.Euler(0, 0, 0, 'YXZ'); this.P = new THREE.Vector3(); this.S = new THREE.Vector3(1, 1, 1);
  }
  // list: { k jenis, col warna, x, z, h, v, lean, spin, brake, turn } yang terlihat
  draw(list, t, y0 = .034) {
    const n = this.kinds.map(() => 0), { M, N, Q, E, P, S } = this; let w = 0, l = 0; const one = new THREE.Vector3(1, 1, 1), blink = t % .7 < .38;
    for (const o of list) {
      const s = this.specs[o.k], K = this.kinds[o.k], i = n[o.k]; if (i >= this.max) continue; n[o.k]++;
      E.set(o.lean || 0, o.h, o.pitch || 0); M.compose(P.set(o.x, y0 + (o.y || 0), o.z), Q.setFromEuler(E), one); K.p.setMatrixAt(i, M); K.d.setMatrixAt(i, M); K.p.setColorAt(i, C.set(s.colors[o.col % s.colors.length]));
      for (const [x, r, z, b] of s.wheels) { N.compose(P.set(x, r, z), Q.setFromEuler(E.set(0, 0, -o.spin / r)), S.set(r, r, b)); this.wheel.setMatrixAt(w++, N.premultiply(M)); }
      Q.identity(); for (const [x, y, z, a, b, c] of s.tail) { N.compose(P.set(x, y, z), Q, S.set(a, b, c)); this.lamp.setMatrixAt(l, N.premultiply(M)); this.lamp.setColorAt(l++, C.set(o.brake ? 0xff2a18 : 0x6a0d0a)); }
      if (o.turn && blink) for (const [x, y, z] of s.sein) { N.compose(P.set(x, y, z * o.turn), Q, S.set(.07, .08, .1)); this.lamp.setMatrixAt(l, N.premultiply(M)); this.lamp.setColorAt(l++, C.set(0xff9a10)); }
    }
    this.kinds.forEach((K, i) => { for (const m of [K.p, K.d]) { m.count = n[i]; m.visible = n[i] > 0; m.instanceMatrix.needsUpdate = true; } K.p.instanceColor.needsUpdate = true; });
    this.wheel.count = w; this.lamp.count = l; for (const m of [this.wheel, this.lamp]) m.instanceMatrix.needsUpdate = true; this.lamp.instanceColor.needsUpdate = true;
  }
}
