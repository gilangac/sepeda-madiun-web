import * as THREE from 'three';

// Bahan pengendara. Motif kaos, jahitan dan lipatan halus digambar shader dari posisi istirahat (vR), jadi tetap tajam dari dekat
// dan tidak butuh tekstur per orang. Atribut _data dari Blender: x = keterbukaan (AO), y/z/w = arti lain per bagian (lihat rider_v2.py).
const PARS_V = `uniform vec2 uW; attribute vec4 _data; varying vec4 vD; varying vec3 vR;`;
const PARS_F = `varying vec4 vD; varying vec3 vR; uniform vec3 uA; uniform vec3 uB; uniform vec4 uK; float kAO; float kH;
float kh(vec3 p){ return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
float kn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(mix(kh(i),kh(i+vec3(1,0,0)),f.x), mix(kh(i+vec3(0,1,0)),kh(i+vec3(1,1,0)),f.x), f.y), mix(mix(kh(i+vec3(0,0,1)),kh(i+vec3(1,0,1)),f.x), mix(kh(i+vec3(0,1,1)),kh(i+vec3(1,1,1)),f.x), f.y), f.z); }
float kl(float d, float w){ float a = max(fwidth(d), 1e-5); return 1. - smoothstep(w - a, w + a, abs(d)); }   // garis selebar w
float ks(float e, float d){ float a = max(fwidth(d), 1e-5); return smoothstep(e - a, e + a, d); }
vec3 kbump(vec3 n, float h, float fd){ vec3 p = -vViewPosition, dx = dFdx(p), dy = dFdy(p), r1 = cross(dy, n), r2 = cross(n, dx); float det = dot(dx, r1) * fd; vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2); return normalize(abs(det) * n - g); }`;

// color: mengubah diffuseColor/roughnessFactor/kH (tinggi relief, meter)
const CODE = {
  Skin: `diffuseColor.rgb *= smoothstep(.02, .34, kAO); diffuseColor.rgb = mix(diffuseColor.rgb, diffuse * uB, .38 * (1. - ks(uK.x, vR.y))); float hm = clamp(vD.y * 1.5 - .25 + (kn(vR * 420.) - .5) * .5, 0., 1.); diffuseColor.rgb = mix(diffuseColor.rgb, uA * (.65 + .7 * kn(vR * vec3(500., 160., 500.))), hm * .93); kRough = mix(.50 + .12 * kn(vR * 90.), .8, hm); kH = (kn(vR * 700.) - .5) * .00012 + hm * kn(vR * vec3(600., 200., 600.)) * .0012;`,
  // atasan: uK = (keliman, garis leher, motif, kancing polo)
  Top: `float dy = vR.y - uK.x, torso = 1. - ks(.5, vD.w), az = abs(vR.z), fr = ks(.0, vR.x) * torso, bk = (1. - ks(.0, vR.x)) * torso, nb = uK.y - .35 * vR.x - vR.y; float ink = 0.;
    if (uK.z > .5 && uK.z < 1.5) { vec2 q = vec2(vR.z + .078, dy - .435) / .021, q2 = q - vec2(1.05, -.25); ink = fr * max(1. - ks(.42, pow(abs(q.x) + .02, .55) * .62 + pow(abs(q.y) + .02, .55) * .62 - .22), 1. - ks(.36, pow(abs(q2.x) + .02, .55) * .62 + pow(abs(q2.y) + .02, .55) * .62 - .22)); }
    else if (uK.z > 1.5 && uK.z < 2.5) { float yy = dy - .33, r = length(vec2(vR.z, yy)); ink = bk * (kl(r - .088, .006) + (1. - ks(.070, r)) * ks(-.15, sin(yy * 330.)) ); ink = max(ink, fr * (1. - ks(.017, length(vec2(vR.z + .078, dy - .43))))); }
    else if (uK.z > 2.5 && uK.z < 3.5) { float row = floor((dy - .24) / .034), fy = fract((dy - .24) / .034), cx = vR.z / .030 + row * .37, w = kh(vec3(floor(cx), row, 3.)); ink = bk * step(0., row) * step(row, 3.) * (1. - ks(.115, az)) * step(.22, fy) * step(fy, .80) * step(.24, w) * step(.10, fract(cx)); ink = max(ink, fr * (1. - ks(.038, abs(vR.z + .080))) * kl(dy - .430, .0055)); }
    else if (uK.z > 3.5) { ink = ks(.1, sin((torso > .5 ? dy : vD.z) * 118.)); }
    diffuseColor.rgb = mix(diffuseColor.rgb, uA, clamp(ink, 0., 1.) * .95);
    float seam = max(kl(vD.w - .5, .05) * .5, kl(vD.z - .022, .0009) * .8); float rib = (1. - uK.w) * torso * (1. - ks(.019, nb)); seam = max(seam, (1. - uK.w) * torso * kl(nb - .020, .0011));
    float pl = uK.w * fr * step(dy, uK.y) * (1. - ks(.13, nb)); seam = max(seam, pl * max(kl(az - .014, .0011), kl(nb - .128, .0011) * (1. - ks(.014, az)))); float bt = pl * (1. - ks(.0052, length(vec2(vR.z, mod(nb - .012, .044) - .022))));
    diffuseColor.rgb *= 1. - .32 * seam - .10 * rib; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.55), bt * .6);
    kRough = .90; kH = (kn(vR * vec3(17., 34., 17.)) - .5) * .0050 + (kn(vR * vec3(48., 80., 48.)) - .5) * .0014 - seam * .0012 + rib * sin(atan(vR.z, vR.x) * 260.) * .0003 + (kn(vR * 900.) - .5) * .00012;`,
  Collar: `diffuseColor.rgb *= 1. - .25 * kl(vD.z - .006, .0011); kRough = .9; kH = (kn(vR * 60.) - .5) * .0010;`,
  Inner: `kRough = .88; kH = (kn(vR * vec3(30., 60., 30.)) - .5) * .0036 + (kn(vR * vec3(90., 160., 90.)) - .5) * .0008;`,
  // celana: uK = (motif tempel, -, tinggi pinggul, -); vD.w = saku kargo
  Shorts: `float dl = vR.y - uK.z, az = abs(vR.z), pk = vD.w; float seam = kl(vD.z - .024, .0011); seam = max(seam, kl(pk - .5, .22) * .9); float fl = vD.z; seam = max(seam, step(.5, pk) * kl(fl - .158, .0016)); seam = max(seam, kl(vR.x + .004, .0010) * step(.10, az) * (1. - step(.2, pk))); seam = max(seam, kl(vR.z, .0012) * step(.0, vR.x) * step(-.10, dl));
    diffuseColor.rgb *= 1. - .5 * seam; float bt = step(.5, pk) * (1. - ks(.006, length(vec2(fl - .172, vR.x - .012)))); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.35), bt);
    if (uK.x > .5) { vec2 q = vec2(vR.x - .055, dl + .055) / .034; float a = atan(q.y, q.x), r = length(q), pt = (1. - ks(.62 + .26 * sin(a * 5.), r)) * step(.08, -vR.z); diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.55, .02, .03), vec3(.82, .80, .76), ks(.52, r) + (1. - ks(.2, r))), pt); }
    kRough = .86; kH = (kn(vR * vec3(22., 34., 22.)) - .5) * .0046 + (kn(vR * vec3(60., 90., 60.)) - .5) * .0014 - seam * .0014;`,
  HairA: `if (uK.w > .5 && vR.y > uK.x + .012 + .10 * (vR.x - uK.y)) discard; diffuseColor.rgb *= .45 + 1.1 * kn(vR * vec3(380., 45., 380.)); kRough = .46; kH = (kn(vR * vec3(260., 60., 260.)) - .5) * .0010;`, HairB: `if (uK.w > .5 && vR.y > uK.x + .012 + .10 * (vR.x - uK.y)) discard; diffuseColor.rgb *= .5 + 1. * kn(vR * vec3(300., 120., 300.)); kRough = .55; kH = (kn(vR * vec3(240., 110., 240.)) - .5) * .0014;`,
  Lace: `diffuseColor.rgb = mix(diffuseColor.rgb, uA, step(.45, kn(vR * 330.)));`,
  Socks: `float t = vR.y - uK.x; float b = max(kl(t + .030, .0050), kl(t + .050, .0050)); diffuseColor.rgb = mix(diffuseColor.rgb, uA, b); kRough = .92; kH = sin(atan(vR.z, vR.x) * 90.) * .0002;`,
  Shoe: `float so = 1. - ks(.023 + .013 * smoothstep(.09, .165, vD.w), vD.z); vec3 up = diffuseColor.rgb; float sw = kl(vD.w - .035 - (vD.z - .03) * .9, .008) * step(.034, vD.z) * (1. - ks(.075, vD.z)), toe = ks(.165, vD.w), heel = 1. - ks(-.018, vD.w);
    float mesh = kn(vR * 650.); up *= .82 + .3 * mesh * (1. - toe); up = mix(up, uB, sw); up = mix(up, up * .7, max(toe, heel));
    diffuseColor.rgb = mix(up, uA * (vD.z < .009 ? .25 : 1.), so); kRough = mix(.68, .8, so); kH = (1. - so) * (mesh - .5) * .0006 + so * kl(fract(vD.w * 45.) - .5, .12) * -.0008 * step(vD.z, .012);`,
  Helmet: `float sd = ks(.44, vD.z + .10 * vR.x * 8. * .0) * (1. - ks(.86, vD.z)); float ln = kl(vD.w - .030 - .10 * vD.z, .0055);
    diffuseColor.rgb = mix(diffuseColor.rgb, uA, clamp(ln + kl(vD.z - .17, .014), 0., 1.)); float ve = smoothstep(.35, .75, vD.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.012), ve); kRough = mix(.24, .95, ve); kSpec = 1. - ve * .9;`,
  Eye: `float a = vUv2.y; float ir = 1. - smoothstep(.46, .50, a), pu = 1. - smoothstep(.17, .20, a); vec3 iris = mix(vec3(.12, .05, .02), vec3(.03, .012, .006), smoothstep(.36, .48, a)) * (.7 + .6 * kn(vec3(vUv2.x * 60., a * 6., 0.)));
    diffuseColor.rgb = mix(mix(vec3(.62, .57, .53) - vec3(0., .1, .1) * smoothstep(.7, 1.3, a), iris, ir), vec3(.004), pu); kRough = .08;`,
  Lens: `kRough = .06; diffuseColor.rgb = mix(diffuseColor.rgb, uA, .35 * smoothstep(0., 1., vUv2.y)); `,
};

const CLOTH = /Top|Inner|Collar|Shorts|Socks/, WIND = /Top|Shorts/;
// batas terang-gelap dihaluskan supaya bayangan tidak patah mengikuti segitiga
const LIGHT = THREE.ShaderChunk.lights_physical_pars_fragment.replace('float dotNL = saturate( dot( geometryNormal, directLight.direction ) );', 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) ); dotNL *= smoothstep( 0., .32, dotNL );');

// kain longgar berkibar dan mengembung ke belakang saat melaju; uW = (waktu, kencangnya angin), _data.y = longgarnya kain
const FLAP = `{ float fl = _data.y * uW.y; transformed += objectNormal * fl * .0075 * (sin(position.y * 42. + uW.x * 15. + position.x * 22.) * .6 + sin(position.z * 47. - uW.x * 23. + position.y * 17.) * .4); transformed.x -= fl * .020 * smoothstep(.02, -.10, position.x); }`;

function make(name, opt = {}, lite, wind) {
  const m = new THREE.MeshStandardMaterial({ roughness: .7, envMapIntensity: .55, ...opt }); m.name = 'MAT_R_' + name;
  const u = m.userData.u = { uA: { value: new THREE.Color('#fff') }, uB: { value: new THREE.Color('#222') }, uK: { value: new THREE.Vector4() }, uW: wind || { value: new THREE.Vector2() } }, code = CODE[name] || '', uv2 = /vUv2/.test(code);
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + PARS_V + (uv2 ? 'varying vec2 vUv2;' : '')).replace('#include <begin_vertex>', '#include <begin_vertex>\nvD = _data; vR = position;' + (uv2 ? 'vUv2 = uv;' : '') + (WIND.test(name) ? FLAP : ''));
    if (uv2) sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS_F + (uv2 ? 'varying vec2 vUv2;' : ''))
      .replace('#include <color_fragment>', `#include <color_fragment>\nfloat kRough = roughness, kSpec = 1.; kH = 0.; kAO = clamp(vD.x * 1.08, 0., 1.);\n{ ${code} }${CLOTH.test(name) ? ' diffuseColor.rgb = diffuseColor.rgb * .985 + .013;' : ''}`)
      .replace('#include <lights_physical_pars_fragment>', LIGHT)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = kRough;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${lite || !/kH =/.test(code) ? '' : 'normal = kbump(normal, kH, faceDirection);'}`)
      .replace('#include <aomap_fragment>', `reflectedLight.indirectDiffuse *= kAO; reflectedLight.indirectSpecular *= kAO * kAO * kSpec; reflectedLight.directSpecular *= kSpec; reflectedLight.directDiffuse *= mix(1., kAO, .45);
        ${name === 'Skin' ? 'reflectedLight.indirectDiffuse *= mix(vec3(1.06, .97, .93), vec3(1.), kAO);' : ''}`);
  };
  m.customProgramCacheKey = () => 'kit' + name + (lite ? 'l' : '');
  return m;
}

const SKIN_MEAN = new THREE.Color().setRGB(.745, .60, .515, THREE.SRGBColorSpace);   // warna rata-rata tekstur kulit
const PRINT = { star: 1, sun: 2, text: 3, stripes: 4 };
export function riderMaterials(tex, D, lite) {
  const M = {}, wind = { value: new THREE.Vector2() };
  const add = (n, o) => (M['MAT_R_' + n] = make(n, o, lite, wind));
  Object.defineProperty(M, 'wind', { value: wind.value });
  add('Skin', { map: tex.skin }); add('Eye', { envMapIntensity: 1 }); add('Brow', { map: tex.brow, alphaTest: .32, side: THREE.DoubleSide });
  add('HairA', { map: tex.hairA, alphaTest: .42, side: THREE.DoubleSide }); add('HairB', { map: tex.hairB, alphaTest: .42, side: THREE.DoubleSide });
  for (const n of ['Top', 'Collar', 'Inner', 'Shorts', 'Socks', 'Shoe']) add(n, { side: THREE.DoubleSide });
  add('Lace'); add('Helmet', { envMapIntensity: .8 }); add('Strap', { side: THREE.DoubleSide, roughness: .85 }); add('Glasses', { roughness: .35 }); add('Lens', { side: THREE.DoubleSide, envMapIntensity: 1.6, metalness: .55 });
  const get = n => M['MAT_R_' + n], A = (n, h) => get(n).userData.u.uA.value.set(h), B = (n, h) => get(n).userData.u.uB.value.set(h);
  Object.defineProperty(M, 'paint', { value: c => {
    const sk = new THREE.Color(c.skin); get('Skin').color.setRGB(sk.r / SKIN_MEAN.r, sk.g / SKIN_MEAN.g, sk.b / SKIN_MEAN.b); A('Skin', c.hair); get('Skin').userData.u.uB.value.copy(SKIN_MEAN); get('Skin').userData.u.uK.value.set(D.collar - .02, 0, 0, 0);
    get('Brow').color.set(c.hair);
    const K = (n, ...v) => get(n).userData.u.uK.value.set(...v);
    for (const n of ['HairA', 'HairB']) { get(n).color.set(c.hair).multiplyScalar(3.4); K(n, D.helmet_z, D.helmet_x, 0, c.helmet ? 1 : 0); }   // rambut di dalam helm tidak digambar
    get('Top').color.set(c.shirt); A('Top', c.print_color); K('Top', D.hem, D.neck_z, PRINT[c.print] || 0, c.top === 'polo' ? 1 : 0);
    get('Collar').color.set(c.shirt); get('Inner').color.set(c.inner || c.shirt);
    get('Shorts').color.set(c.shorts); K('Shorts', c.patch ? 1 : 0, 0, D.hip_z, 0);
    get('Socks').color.set(c.socks); A('Socks', c.sock_stripe || c.socks); K('Socks', D.sock_top, 0, 0, 0);
    get('Shoe').color.set(c.shoes); A('Shoe', c.sole); B('Shoe', c.shoe_accent || c.shoes); get('Lace').color.set(c.laces); A('Lace', c.laces2 || c.laces);
    get('Helmet').color.set(c.helmet_color); A('Helmet', c.helmet_accent); get('Strap').color.set('#141416');
    get('Glasses').color.set(c.glasses_frame); get('Lens').color.set(c.lens); A('Lens', c.lens2 || c.lens);
  } });
  return M;
}
