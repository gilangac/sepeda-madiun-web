import * as THREE from 'three';
import { buildWorld } from './world.js';
import { Bike, loadBikeAssets } from './bike.js';
import { Ride } from './physics.js';
import { RideAudio } from './audio.js';
import { Rider, loadRiderAssets } from './rider.js';
import { Buddy, Trail, SLOTS, cloneBikeAssets, separate } from './group.js';

const $ = id => document.getElementById(id);
const MAP_URL = 'map/alun2.json';
const BIKE_GLB = 'assets/bikes/troy16/troy16_v5.glb';
const BIKE_MANIFEST = 'assets/bikes/troy16/troy16_v5_parts.json';
const RIDERS_URL = 'data/riders.json';
const RIDER_GLB = 'assets/riders/rider_v1.glb';
const RIDER_MANIFEST = 'assets/riders/rider_v1_parts.json';

/* ---------- renderer & suasana pagi ---------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.75));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const SKY_TOP = new THREE.Color('#6f9ccf'), SKY_HZ = new THREE.Color('#dfe6e6');
scene.fog = new THREE.Fog(SKY_HZ, 90, 620);
const camera = new THREE.PerspectiveCamera(62, 1, .1, 1500);

const sunDir = new THREE.Vector3(.72, .42, .3).normalize(); // pagi: matahari dari timur agak selatan
{
  const g = new THREE.SphereGeometry(1200, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: SKY_TOP }, hz: { value: SKY_HZ }, sun: { value: sunDir } },
    vertexShader: 'varying vec3 vd; void main(){ vd=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 top,hz,sun; varying vec3 vd;
      void main(){ float h=max(vd.y,0.); vec3 c=mix(hz,top,pow(h,.55));
        float s=max(dot(vd,sun),0.); c+=vec3(1.,.85,.6)*(pow(s,600.)*6.+pow(s,12.)*.25);
        if(vd.y<0.) c=mix(hz,vec3(.45,.43,.38),min(-vd.y*4.,1.));
        gl_FragColor=vec4(c,1.); }`,
  });
  scene.add(new THREE.Mesh(g, m));
}
{
  // environment untuk pantulan krom
  const es = new THREE.Scene();
  const g = new THREE.SphereGeometry(50, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: { top: { value: SKY_TOP }, hz: { value: SKY_HZ }, sun: { value: sunDir } },
    vertexShader: 'varying vec3 vd; void main(){ vd=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 top,hz,sun; varying vec3 vd;
      void main(){ float h=vd.y; vec3 c=h>0.?mix(hz,top,pow(h,.5))*1.3:mix(vec3(.35,.33,.3),vec3(.12,.11,.1),min(-h*3.,1.));
        float s=max(dot(vd,sun),0.); c+=vec3(1.,.9,.7)*pow(s,40.)*8.; gl_FragColor=vec4(c,1.); }`,
  });
  es.add(new THREE.Mesh(g, m));
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(es, .02).texture;
  scene.environmentIntensity = .9;
}
const sun = new THREE.DirectionalLight(0xfff0d8, 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -45, right: 45, top: 45, bottom: -45, near: 1, far: 260 });
sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xbcd2ec, 0x6b6253, .85));

/* ---------- input ---------- */
const keys = new Set();
const touch = { pedal: false, brake: false, left: false, right: false };
addEventListener('keydown', e => {
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
  keys.add(e.code);
  if (e.code === 'KeyE' || e.code === 'Equal' || e.code === 'NumpadAdd') shift(1);
  if (e.code === 'KeyQ' || e.code === 'Minus' || e.code === 'NumpadSubtract') shift(-1);
  if (e.code === 'KeyC') cycleCam();
  if (e.code === 'KeyM') toggleSound();
  if (e.code === 'KeyR') respawn();
  if (e.code === 'KeyF') toggleFull();
  if (e.code === 'KeyH') $('help').classList.toggle('hide');
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  audio.init();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function input() {
  const k = c => keys.has(c);
  const left = k('KeyA') || k('ArrowLeft') || touch.left, right = k('KeyD') || k('ArrowRight') || touch.right;
  return {
    pedal: k('KeyW') || k('ArrowUp') || touch.pedal,
    sprint: k('ShiftLeft') || k('ShiftRight'),
    brake: k('KeyS') || k('ArrowDown') || k('Space') || touch.brake,
    backpedal: k('KeyB'),
    steer: (left ? 1 : 0) - (right ? 1 : 0),
  };
}
document.querySelectorAll('[data-t]').forEach(b => {
  const on = e => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); touch[b.dataset.t] = true; b.classList.add('on'); audio.init(); };
  const off = () => { touch[b.dataset.t] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
});
$('gUp').onclick = () => shift(1);
$('gDown').onclick = () => shift(-1);
$('bCam').onclick = () => cycleCam();
$('bSound').onclick = () => toggleSound();
$('bMeet').onclick = () => { respawn(); $('bMeet').blur(); };
// tekan lama di HP: jangan munculkan menu salin/seleksi teks
for (const ev of ['contextmenu', 'selectstart', 'dragstart']) addEventListener(ev, e => { if (!/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) e.preventDefault(); });

/* ---------- layar penuh ---------- */
function toast(msg, ms = 4500) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms); }
const fsEl = () => document.fullscreenElement || document.webkitFullscreenElement;
async function toggleFull() {
  try {
    if (fsEl()) { await (document.exitFullscreen || document.webkitExitFullscreen).call(document); return; }
    const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!req) throw new Error('tidak didukung');
    await req.call(el, { navigationUI: 'hide' });
    try { await screen.orientation.lock('landscape'); } catch (_) {}
  } catch (_) {
    if (window.top !== window) toast('Browser tidak mengizinkan layar penuh di dalam halaman ini. Ketuk "Buka di tab baru", lalu tekan Layar penuh lagi.', 7000), $('bFull').textContent = 'Buka di tab baru', $('bFull').dataset.tab = 1;
    else toast('Layar penuh tidak didukung browser ini. Di iPhone: Bagikan → Tambahkan ke Layar Utama.', 7000);
  }
}
$('bFull').onclick = () => { if ($('bFull').dataset.tab) window.open(location.href, '_blank'); else toggleFull(); $('bFull').blur(); };
for (const ev of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(ev, () => {
  if (!$('bFull').dataset.tab) $('bFull').textContent = fsEl() ? 'Keluar layar penuh' : 'Layar penuh';
  setTimeout(resize, 120);
});

/* ---------- kamera ---------- */
const CAMS = [
  { name: 'Belakang', dist: 3.3, height: 1.85, look: 1.0, fov: 60 },
  { name: 'Dekat', dist: 2.1, height: .9, look: .55, fov: 58 },
  { name: 'Jauh', dist: 10.5, height: 4.4, look: .9, fov: 55 },
  { name: 'Samping', dist: 3.6, height: 1.05, look: .72, fov: 50, yaw: Math.PI / 2, snap: 9 },
  { name: 'Mata', dist: 0, height: 0, look: 1.05, fov: 72, fp: true },
];
let camMode = 0, orbit = 0, orbitHold = 0, zoom = 1;
function cycleCam() { camMode = (camMode + 1) % CAMS.length; $('bCam').textContent = 'Kamera: ' + CAMS[camMode].name; }
let drag = null;
canvas.addEventListener('pointerdown', e => { if (e.pointerType === 'mouse') { drag = e.clientX; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', e => { if (drag != null) { orbit += (e.clientX - drag) * .008; drag = e.clientX; orbitHold = 1.2; } });
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', e => { zoom = Math.max(.6, Math.min(2.2, zoom * (1 + Math.sign(e.deltaY) * .08))); e.preventDefault(); }, { passive: false });

/* ---------- suara ---------- */
const audio = new RideAudio();
function toggleSound() { const on = audio.toggle(); $('bSound').textContent = 'Suara: ' + (on ? 'nyala' : 'mati'); $('bSound').classList.toggle('on', on); }

/* ---------- muat ---------- */
let map, world, bike, ride, rider, riders = [];
let bikeAssets, pristine, riderAssets, buddies = [];
const trail = new Trail();
function shift(d) { if (!bike) return; bike.setGear(bike.gearTarget + d); }
function respawn() {
  if (!ride) return;
  const sp = map.spawn, lane = sp.lane ?? 2.2; // lajur kiri
  Object.assign(ride, { x: sp.x - Math.sin(sp.h) * lane, z: sp.z - Math.cos(sp.h) * lane, h: sp.h, v: 0, steer: 0, leanA: 0 });
  trail.reset(ride.x, ride.z, ride.h);
  placeBuddies();
}

/* ---------- rombongan ---------- */
function groupNames() {
  const me = riders[$('rider').value]?.name;
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('madiun_group')); } catch (_) {}
  return riders.map(r => r.name).filter(n => n !== me && (!Array.isArray(saved) || saved.includes(n))).slice(0, SLOTS.length);
}
function placeBuddies() {
  buddies.forEach((b, i) => {
    const [back, lat] = SLOTS[i], T = trail.at(ride.x, ride.z, ride.h, back);
    b.place(T[0] - T[3] * lat, T[1] + T[2] * lat, Math.atan2(-T[3], T[2]));
  });
}
function buildGroup() {
  for (const b of buddies) b.dispose(scene);
  buddies = groupNames().map(n => new Buddy(riders.find(r => r.name === n), cloneBikeAssets(pristine, bikeAssets.manifest), riderAssets, scene));
  if (ride) placeBuddies();
  $('bGroup').textContent = buddies.length ? `Rombongan: ${buddies.length} teman` : 'Rombongan: sendiri';
  drawGroupBox();
}
function drawGroupBox() {
  const box = $('groupBox'), me = riders[$('rider').value]?.name, on = new Set(buddies.map(b => b.name));
  box.innerHTML = '<div class="gt">Siapa yang ikut hari ini?</div>';
  for (const r of riders) {
    if (r.name === me) continue;
    const l = document.createElement('label'), c = document.createElement('input');
    c.type = 'checkbox'; c.checked = on.has(r.name);
    c.onchange = () => {
      const list = [...box.querySelectorAll('input')].filter(i => i.checked).map(i => i.dataset.n);
      try { localStorage.setItem('madiun_group', JSON.stringify(list)); } catch (_) {}
      buildGroup();
    };
    c.dataset.n = r.name; l.append(c, ' ' + r.name); box.append(l);
  }
}
$('bGroup').onclick = () => { $('groupBox').classList.toggle('open'); $('bGroup').blur(); };

async function start() {
  const prog = (t, f) => { $('loadTxt').textContent = t; $('loadFill').style.width = Math.round(f * 100) + '%'; };
  prog('Memuat peta Madiun…', .05);
  map = await fetch(MAP_URL).then(r => r.json());
  riders = await fetch(RIDERS_URL).then(r => r.ok ? r.json() : []).catch(() => []);
  prog('Membangun kota…', .15);
  await new Promise(r => setTimeout(r, 20));
  world = buildWorld(map, scene, renderer);
  prog('Memuat sepeda…', .3);
  const assets = bikeAssets = await loadBikeAssets(BIKE_GLB, BIKE_MANIFEST, f => prog('Memuat sepeda… ' + Math.round(f * 100) + '%', .3 + f * .65));
  pristine = assets.gltf.scene.clone(true);
  const sel = $('rider');
  riders.forEach((r, i) => sel.append(new Option(r.name, i)));
  const saved = +(localStorage.getItem('madiun_rider') || 0);
  sel.value = riders[saved] ? saved : 0;
  bike = new Bike(assets, riders[sel.value]?.cfg || {});
  scene.add(bike.root);
  prog('Memuat pengendara…', .96);
  const rAssets = riderAssets = await loadRiderAssets(RIDER_GLB, RIDER_MANIFEST);
  rider = new Rider(rAssets, riders[sel.value]?.rider);
  rider.attach(bike);
  sel.onchange = () => {
    const r = riders[sel.value];
    bike.applyCfg(r.cfg); bike.setGear(r.cfg.gear ?? 6);
    rider.applyCfg(r.rider); rider.attach(bike);
    try { localStorage.setItem('madiun_rider', sel.value); } catch (_) {}
    buildGroup();
    sel.blur();
  };
  ride = new Ride(map.spawn, bike);
  prog('Memanggil teman…', .98);
  buildGroup();
  respawn();
  $('area').textContent = map.area.label;
  $('attr').textContent = map.attribution;
  drawMinimapBase();
  if (map.meet) {
    const lb = labelSprite('Titik kumpul · ' + map.meet.label);
    lb.position.set(map.meet.x, 30, map.meet.z); scene.add(lb);
    $('bMeet').style.display = '';
  }
  $('load').style.display = 'none';
  requestAnimationFrame(loop);
}
start().catch(e => { $('loadTxt').textContent = 'Gagal memuat: ' + e.message; console.error(e); });

function labelSprite(text) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 160;
  const g = c.getContext('2d');
  g.font = '600 64px system-ui,-apple-system,Segoe UI,sans-serif';
  const tw = Math.min(1000, g.measureText(text).width + 110), x = (1024 - tw) / 2;
  g.fillStyle = 'rgba(14,17,22,.82)'; g.beginPath(); (g.roundRect ? g.roundRect(x, 24, tw, 112, 56) : g.rect(x, 24, tw, 112)); g.fill();
  g.fillStyle = '#ffcf70'; g.beginPath(); g.arc(x + 54, 80, 18, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#eef1f6'; g.textBaseline = 'middle'; g.fillText(text, x + 88, 84, tw - 110);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, fog: false }));
  sp.scale.set(24, 3.75, 1);
  return sp;
}

/* ---------- minimap ---------- */
const mm = $('mini'), mctx = mm.getContext('2d'), base = document.createElement('canvas');
const MS = 2.2; // piksel per meter di kanvas dasar
function drawMinimapBase() {
  const R = map.area.r + 40; base.width = base.height = Math.ceil(R * 2 * MS);
  const g = base.getContext('2d'), X = x => (x + R) * MS;
  g.fillStyle = '#2a2d2a'; g.fillRect(0, 0, base.width, base.height);
  const poly = (p, fill) => { g.beginPath(); for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(p[i]), X(p[i + 1])); g.closePath(); g.fillStyle = fill; g.fill(); };
  for (const a of map.areas) poly(a.p, a.t === 'water' ? '#3e6a7a' : a.t === 'grass' || a.t === 'wood' ? '#3f5a35' : '#3a3c3a');
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const w of map.water) { g.strokeStyle = '#3e6a7a'; g.lineWidth = w.w * MS; g.beginPath(); for (let i = 0; i < w.p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(w.p[i]), X(w.p[i + 1])); g.stroke(); }
  for (const b of map.buildings) poly(b.p, '#55524c');
  for (const r of [...map.roads].sort((a, b) => a.r - b.r)) {
    g.strokeStyle = r.r >= 5 ? '#f0d48a' : r.r >= 3 ? '#e8e6e0' : r.r >= 2 ? '#bdbab2' : '#8f8c84';
    g.lineWidth = Math.max(1.5, r.w * MS * .9);
    g.beginPath(); for (let i = 0; i < r.p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](X(r.p[i]), X(r.p[i + 1])); g.stroke();
  }
  if (map.meet) {
    g.fillStyle = '#ffcf70'; g.strokeStyle = '#1a1a1a'; g.lineWidth = 4;
    g.beginPath(); g.arc(X(map.meet.x), X(map.meet.z), 16, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = '#1a1a1a'; g.font = '700 20px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('M', X(map.meet.x), X(map.meet.z) + 1);
  }
}
function drawMinimap() {
  const W = mm.width, R = map.area.r + 40, s = W / 2;
  mctx.save(); mctx.clearRect(0, 0, W, W);
  mctx.beginPath(); mctx.arc(s, s, s - 2, 0, Math.PI * 2); mctx.clip();
  mctx.translate(s, s); mctx.rotate(ride.h - Math.PI / 2);
  const sc = .9;
  mctx.scale(sc, sc);
  mctx.drawImage(base, -(ride.x + R) * MS, -(ride.z + R) * MS);
  mctx.fillStyle = '#7fd1ff'; mctx.strokeStyle = '#10161c'; mctx.lineWidth = 2 / sc;
  for (const b of buddies) { mctx.beginPath(); mctx.arc((b.ride.x - ride.x) * MS, (b.ride.z - ride.z) * MS, 5 / sc, 0, Math.PI * 2); mctx.fill(); mctx.stroke(); }
  mctx.restore();
  mctx.fillStyle = '#ffcf70'; mctx.strokeStyle = '#1a1a1a'; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.moveTo(s, s - 9); mctx.lineTo(s + 6, s + 7); mctx.lineTo(s, s + 3); mctx.lineTo(s - 6, s + 7); mctx.closePath(); mctx.fill(); mctx.stroke();
  // penunjuk utara
  const a = ride.h - Math.PI, nx = s + Math.cos(a) * (s - 12), ny = s + Math.sin(a) * (s - 12);
  mctx.fillStyle = '#fff'; mctx.font = '600 12px system-ui'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.fillText('U', nx, ny);
}

/* ---------- loop ---------- */
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3();
let last = performance.now(), hud = 0, camInit = false;
function loop(t) {
  const dt = Math.min(.05, (t - last) / 1000); last = t;
  step(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
function step(dt) {
  const inp = input();
  const out = ride.step(dt, inp, world.colliders, map.area.r);
  trail.push(ride.x, ride.z);
  const others = [ride, ...buddies.map(b => b.ride)];
  buddies.forEach((b, i) => b.step(dt, ride, trail, SLOTS[i], world.colliders, map.area.r, others));
  separate(ride, buddies);
  bike.root.position.set(ride.x, 0, ride.z);
  bike.root.rotation.y = ride.h;
  bike.animate(dt, { wheelW: out.wheelW, frontW: out.frontW, crankW: out.crankW, steer: ride.steer * 1.4 });
  rider.update(dt, { v: ride.v, pedalling: inp.pedal || inp.backpedal });
  bike.lean.rotation.x = ride.leanA - .11 * rider.footDown;
  audio.update(ride.v, out.wheelW, out.crankW * bike.ratio, out.crankW < -.05);

  // kamera
  const C = CAMS[camMode];
  if (orbitHold > 0) orbitHold -= dt; else orbit *= Math.exp(-dt * 2.5);
  const fx = Math.cos(ride.h), fz = -Math.sin(ride.h);
  for (const k of ['Rider_Head', 'Rider_Hair', 'Rider_Helmet', 'Rider_Glasses', 'Rider_Neck']) if (rider.p[k]) rider.p[k].visible = !C.fp && (k !== 'Rider_Helmet' || rider.cfg.helmet) && (k !== 'Rider_Glasses' || rider.cfg.glasses);
  if (C.fp) {
    const up = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(fx, 0, fz), ride.leanA);
    rider.p.Rider_Head.getWorldPosition(camPos);
    camPos.addScaledVector(up, .13 * rider.s).add(new THREE.Vector3(fx * .09, 0, fz * .09));
    camLook.set(ride.x + fx * 8, .9, ride.z + fz * 8);
    camera.position.copy(camPos); camera.up.copy(up); camera.lookAt(camLook);
  } else {
    const a = ride.h + (C.yaw ?? Math.PI) + orbit, d = C.dist * zoom;
    tmp.set(ride.x + Math.cos(a) * d, C.height * (.6 + .4 * zoom), ride.z - Math.sin(a) * d);
    if (!camInit) { camPos.copy(tmp); camInit = true; }
    camPos.lerp(tmp, Math.min(1, dt * (C.snap || 4)));
    const ahead = C.yaw ? .1 : .6;
    camLook.set(ride.x + fx * ahead, C.look, ride.z + fz * ahead);
    camera.position.copy(camPos); camera.up.set(0, 1, 0); camera.lookAt(camLook);
  }
  if (camera.fov !== C.fov) { camera.fov += (C.fov - camera.fov) * Math.min(1, dt * 6); camera.updateProjectionMatrix(); }
  if (window.__freeCam) { const f = window.__freeCam; camera.position.set(...f.pos); camera.up.set(0, 1, 0); camera.lookAt(...f.look); }
  for (const b of buddies) { const d = camera.position.distanceTo(b.label.position); b.label.visible = d > 3 && d < 60; }
  sun.position.set(ride.x + sunDir.x * 120, sunDir.y * 120, ride.z + sunDir.z * 120);
  sun.target.position.set(ride.x, 0, ride.z);

  hud += dt;
  if (hud > .12) {
    hud = 0;
    $('spd').textContent = (ride.v * 3.6).toFixed(0);
    $('cad').textContent = Math.max(0, Math.round(out.crankW * 60 / (Math.PI * 2))) + ' rpm';
    $('gear').textContent = `Gigi ${bike.gearTarget + 1}/${bike.rig.cassette.length} · ${bike.ringN}×${bike.cog}T`;
    const r = world.roadIndex.nameAt(ride.x, ride.z);
    $('street').textContent = r ? r.n : '';
    const dm = map.meet ? Math.hypot(ride.x - map.meet.x, ride.z - map.meet.z) : 1e9;
    $('area').textContent = dm < 70 ? 'Titik kumpul · ' + map.meet.label : map.meet ? `${map.area.label} · ${Math.round(dm)} m ke titik kumpul` : map.area.label;
    drawMinimap();
  }
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
addEventListener('resize', resize); resize();
window.__game = { trail, SLOTS, get buddies() { return buddies; }, get rider() { return rider; }, get map() { return map; }, get ride() { return ride; }, get bike() { return bike; }, step, keys, touch, camera, renderer, scene };
