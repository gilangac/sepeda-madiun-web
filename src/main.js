import { guide, hint, installed, iphone } from './pasang.js';
import * as THREE from 'three';
import { sunDir, uTime, buildSky } from './atmos.js';
import { Post } from './post.js';
import { joinMap } from './pahlawan.js';
import { buildWorld } from './world.js';
import { Bike, loadBikeAssets } from './bike.js';
import { Ride } from './physics.js';
import { RideAudio } from './audio.js';
import { Style } from './style.js';
import { People } from './people.js';
import { Traffic } from './traffic.js';
import { NAMES } from './vehicles.js';
import { Room, Remote } from './room.js';
import { cleanCode } from './net.js';
import { Race } from './race.js';
import { Lobby } from './lobi.js';
import { LobbyMusic } from './music.js';
import { Rider, loadRiderAssets } from './rider.js';
import { HP as RINGAN, TINGKAT, pilihan, simpan, tebak, bukaPilihan } from './ringan.js';
import { cacheShadows, lightShadows, pace, pacer } from './hemat.js';
import { Buddy, Trail, Group, nameLabel, MAX_BUDDIES, cloneBikeAssets } from './group.js';

const $ = id => document.getElementById(id);
const MAP_URL = 'map/alun2.json', MAP_ADD = 'map/pahlawan.json';     // peta tambahan: ujung utara Jalan Pahlawan
const BIKE_GLB = 'assets/bikes/troy16/troy16_v5.glb';
const BIKE_LITE = 'assets/bikes/troy16/troy16_v5_lite.glb', BIKE_HP = 'assets/bikes/troy16/troy16_v5_hp.glb', BIKE_MINI = 'assets/bikes/troy16/troy16_v5_mini.glb';
const BIKE_MANIFEST = 'assets/bikes/troy16/troy16_v5_parts.json';
const RIDERS_URL = 'data/riders.json';
const RIDER_GLB = 'assets/riders/rider_v2.glb';
const RIDER_LITE = 'assets/riders/rider_v2_lite.glb', RIDER_HP = 'assets/riders/rider_v2_hp.glb';
const PEOPLE_GLB = 'assets/riders/people_v1.glb';
const PEOPLE_MANIFEST = 'assets/riders/rider_v1_parts.json';
const RIDER_MANIFEST = 'assets/riders/rider_v2_parts.json';

/* ---------- kualitas: HP lebih ringan (bisa dipaksa ?q=hi / ?q=lo) ---------- */
const qp = new URLSearchParams(location.search).get('q');
const MOBILE = RINGAN;
let tingkat = pilihan() || tebak(), TK = TINGKAT[tingkat];      // tingkat grafis HP (ringan.js)
const Q = MOBILE
  ? { aa: true, dprMax: TK.dpr, dprMin: TK.min, shadow: 1024, shadowR: 28, fogNear: TK.fog[0], fogFar: TK.fog[1], far: 420, chunk: 160 }
  : { aa: false, dprMax: 1.25, dprMin: .9, shadow: 2048, shadowR: 60, fogNear: 420, fogFar: 1150, far: 1500 };
Q.chunk = +new URLSearchParams(location.search).get('chunk') || Q.chunk || 200;
let dpr = Math.min(devicePixelRatio || 1, Q.dprMax);

/* ---------- renderer & suasana pagi ---------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa, powerPreference: 'high-performance' });
renderer.setPixelRatio(dpr);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xdfe6e6, Q.fogNear, Q.fogFar);
const camera = new THREE.PerspectiveCamera(62, 1, .1, Q.far);

const sky = buildSky(scene, renderer, Q.far, MOBILE);
const post = MOBILE ? null : new Post(renderer, scene, camera);
const sun = new THREE.DirectionalLight(0xffc98c, 5.2);
sun.castShadow = true;
sun.shadow.mapSize.set(Q.shadow, Q.shadow);
Object.assign(sun.shadow.camera, { left: -Q.shadowR, right: Q.shadowR, top: Q.shadowR, bottom: -Q.shadowR, near: 1, far: 260 });
sun.shadow.bias = -.0004; sun.shadow.normalBias = .03;
scene.add(sun, sun.target);
scene.add(new THREE.HemisphereLight(0xd2d4d6, 0x8a7558, .55));

/* ---------- input ---------- */
// tulisan tombol menu "Nama: nilai"; nilainya diberi warna
function say(id, text) { const [a, b] = text.split(': '), e = (t, s) => Object.assign(document.createElement(t), { textContent: s }); $(id).replaceChildren(e('span', a), ...(b ? [e('i', ': '), e('b', b)] : [])); }
const keys = new Set();
const touch = { pedal: false, brake: false, left: false, right: false, wheelie: false, steer: 0 };   // steer: tuas analog, + = kiri
addEventListener('keydown', e => {
  if (e.target && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || lobby?.on) return;
  keys.add(e.code);
  if (e.code === 'Space' && !e.repeat) hop();
  if ((e.code === 'KeyW' || e.code === 'ArrowUp') && !e.repeat && ride) ride.tap();
  if (e.code === 'KeyE' || e.code === 'Equal' || e.code === 'NumpadAdd') shift(1);
  if (e.code === 'KeyQ' || e.code === 'Minus' || e.code === 'NumpadSubtract') shift(-1);
  if (e.code === 'KeyT' && !e.repeat) toggleWalk();
  if (e.code === 'KeyK' && !e.repeat) ringBell();
  if (e.code === 'KeyG' && !e.repeat) toggleAllWalk();
  if (e.code === 'KeyL' && !e.repeat) race?.toggle();
  if (e.code === 'KeyC') cycleCam();
  if (e.code === 'KeyM') toggleSound();
  if (e.code === 'KeyR') respawn();
  if (e.code === 'KeyF') toggleFull();
  if (e.code === 'KeyH' && !e.repeat && !HP) { const open = !menuOn() || $('keys').hidden; menu(open); showKeys(open); }
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  audio.init();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function input() {
  if (race.locked) return { steer: 0 };                              // hitung mundur balapan
  const k = c => keys.has(c);
  const left = k('KeyA') || k('ArrowLeft') || touch.left, right = k('KeyD') || k('ArrowRight') || touch.right;
  return {
    pedal: k('KeyW') || k('ArrowUp') || touch.pedal,
    sprint: k('ShiftLeft') || k('ShiftRight'),
    brake: k('KeyS') || k('ArrowDown') || touch.brake,
    backpedal: k('KeyB'),
    wheelie: k('KeyX') || touch.wheelie,
    steer: left || right ? (left ? 1 : 0) - (right ? 1 : 0) : touch.steer,
  };
}
document.querySelectorAll('[data-t]').forEach(b => {
  const on = e => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); touch[b.dataset.t] = true; if (b.dataset.t === 'pedal' && ride) ride.tap(); if (b.dataset.t === 'hop') hop(); if (b.dataset.t === 'walk') group.walk ? toggleAllWalk() : toggleWalk(); if (b.dataset.t === 'bell') ringBell(); if (b.dataset.t === 'gup') shift(1); if (b.dataset.t === 'gdown') shift(-1); b.classList.add('on'); audio.init(); };
  const off = () => { touch[b.dataset.t] = false; b.classList.remove('on'); };
  b.addEventListener('pointerdown', on); b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
});
/* ---------- HP: tuas analog untuk belok ---------- */
{
  const S = $('stick'), K = $('knob'); let id = null, x0 = 0;
  const move = e => {
    const r = S.getBoundingClientRect(), max = (r.width - K.offsetWidth) / 2 - 3, d = Math.max(-max, Math.min(max, e.clientX - x0)), k = Math.abs(d) / max;
    K.style.transform = `translateX(${d}px)`;
    touch.steer = k < .06 ? 0 : -Math.sign(d) * ((k - .06) / .94) ** 1.5;      // dekat tengah lebih halus, mentok = belok penuh
  };
  const end = e => { if (e && e.pointerId !== id) return; id = null; touch.steer = 0; K.style.transform = ''; S.classList.remove('on'); };
  S.addEventListener('pointerdown', e => {
    e.preventDefault(); if (id !== null) return; id = e.pointerId; S.setPointerCapture(id); S.classList.add('on'); audio.init();
    const r = S.getBoundingClientRect(), c = r.left + r.width / 2; x0 = Math.abs(e.clientX - c) < 24 ? e.clientX : c;      // jempol mendarat dekat tengah: titik itu jadi tengahnya
    move(e);
  });
  S.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) S.addEventListener(ev, end);
  addEventListener('blur', () => end());
  const set = on => { end(); document.body.classList.toggle('analog', on); say('bSteer', 'Belok: ' + (on ? 'analog' : 'tombol')); };
  let on = false; try { on = localStorage.getItem('madiun_setir') === 'analog'; } catch (_) {} set(on);      // bawaan: tombol kiri/kanan
  $('bSteer').onclick = () => { on = !on; set(on); try { localStorage.setItem('madiun_setir', on ? 'analog' : 'tombol'); } catch (_) {} $('bSteer').blur(); };
}
/* ---------- menu: satu panel di kanan, sama di PC dan HP ---------- */
const HP = matchMedia('(pointer:coarse)').matches, menuOn = () => document.body.classList.contains('menu');
function menu(on) { document.body.classList.toggle('menu', on); }
function showKeys(on) { $('keys').hidden = !on; $('bKeys').setAttribute('aria-expanded', on); if (on) $('bKeys').scrollIntoView({ block: 'start' }); }
// lobi dan balapan juga menutup menu lewat kelas body, jadi beres-beresnya di sini
let wasMenu = false;
new MutationObserver(() => {
  const on = menuOn(); if (on === wasMenu) return; wasMenu = on;
  $('bMenu').setAttribute('aria-expanded', on); $('bMenu').setAttribute('aria-label', on ? 'Tutup menu' : 'Menu');
  if (on) { $('help').classList.add('hide'); $('raceBox').classList.contains('open') && race.close(); return; }
  for (const id of ['groupBox', 'roomBox']) $(id).classList.remove('open');
  showKeys(false); if ($('bl').contains(document.activeElement)) document.activeElement.blur();
}).observe(document.body, { attributeFilter: ['class'] });
$('bMenu').onclick = () => { menu(!menuOn()); $('bMenu').blur(); };
$('bGo').onclick = () => menu(false);
$('bKeys').onclick = () => { showKeys($('keys').hidden); $('bKeys').blur(); };
addEventListener('pointerdown', e => { if (menuOn() && !e.target.closest?.('#bl,#bMenu')) menu(false); }, true);
for (const id of ['bWalk', 'bAllWalk', 'bMeet', 'bFull']) $(id).addEventListener('click', () => menu(false));
$('bWalk').onclick = () => group.walk ? toggleAllWalk() : toggleWalk();
// Tab membuka dan menutup; bila fokus sudah di dalam panel, Tab berpindah antar tombol seperti biasa
addEventListener('keydown', e => {
  if (!ride || lobby?.on) return;
  if (e.code === 'Escape') { if ($('raceBox').classList.contains('open')) race.close(); else menu(!menuOn()); }
  else if (e.code === 'Tab' && !e.repeat && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey && !$('bl').contains(document.activeElement) && !$('raceBox').classList.contains('open')) { e.preventDefault(); menu(!menuOn()); }
});
let autoGear = HP, gearT = 0;                                       // HP: gigi otomatis
say('bCam', 'Kamera: Belakang'); say('bSound', 'Suara: mati'); say('bGear', 'Gigi: otomatis');
if (HP) {
  $('mini').width = $('mini').height = 190;
  for (const id of ['bGear', 'bSteer']) $(id).style.display = '';
  $('bGear').onclick = () => { autoGear = !autoGear; say('bGear', 'Gigi: ' + (autoGear ? 'otomatis' : 'manual')); document.body.classList.toggle('manual', !autoGear); };
}
// kadens nyaman ~80 rpm, satu gigi tiap pindah
function stepGear(dt) {
  if (!autoGear || ride.walk || ride.falling || (gearT -= dt) > 0) return;
  const cs = bike.rig.cassette, want = Math.max(ride.v, 1.2) / bike.wheelR / 8.4; let best = 0;
  cs.forEach((c, i) => { if (Math.abs(bike.ringN / c - want) < Math.abs(bike.ringN / cs[best] - want)) best = i; });
  if (best !== bike.gearTarget) { shift(Math.sign(best - bike.gearTarget)); gearT = .5; }
}
$('gUp').onclick = () => shift(1);
$('gDown').onclick = () => shift(-1);
$('bCam').onclick = () => cycleCam();
$('bSound').onclick = () => toggleSound();
$('bMeet').onclick = () => { respawn(); $('bMeet').blur(); };
// halaman tidak boleh ikut zoom: Safari iPhone mengabaikan user-scalable=no, jadi cubitannya ditolak di sini
for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', e => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); }, { passive: false });
// Ketukan beruntun (tombol lalu bagian lain) dibaca Safari sebagai ketuk dua kali lalu halaman di-zoom; ditolak saat jari diangkat.
// Tombol bermain memakai pointer event, jadi tidak terganggu. Di tempat lain ketukan keduanya tetap diteruskan sebagai klik.
let tapAt = -1e9;
document.addEventListener('touchend', e => {
  const t = e.target, el = t.nodeType === 1 ? t : t.parentElement, fast = e.timeStamp - tapAt < 400; tapAt = e.timeStamp;
  if (!e.cancelable || !el) return;
  if (el.closest('#touch')) { e.preventDefault(); return; }
  if (!fast || el.closest('select,textarea,input:not([type=checkbox])')) return;
  e.preventDefault(); const q = e.changedTouches[0], hit = document.elementFromPoint(q.clientX, q.clientY), box = el.closest('button,label,a') || el;
  if (hit && box.contains(hit)) (el.closest('svg') ? box : el).click?.();
}, { passive: false });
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
$('bFull').onclick = () => { if (iphone) guide(); else if ($('bFull').dataset.tab) window.open(location.href, '_blank'); else toggleFull(); $('bFull').blur(); };
if (installed()) $('bFull').style.display = 'none';      // dibuka dari Layar Utama: sudah tanpa bilah alamat
hint(toast);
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
// geser layar (jari/mouse) memutar & memiringkan kamera, cubit/roda = zoom; tetap bertahan sampai ketuk 2x atau ganti kamera
const look = CAMS.map(() => ({ yaw: 0, pitch: 0, zoom: 1 }));
let camMode = 0;
function cycleCam() { camMode = (camMode + 1) % CAMS.length; Object.assign(look[camMode], { yaw: 0, pitch: 0, zoom: 1 }); say('bCam', 'Kamera: ' + CAMS[camMode].name); }
const ptrs = new Map();
let pinch = 0, lastTap = 0;
const clampLook = L => { L.pitch = Math.max(-.6, Math.min(1.1, L.pitch)); L.zoom = Math.max(.55, Math.min(2.4, L.zoom)); L.yaw = Math.atan2(Math.sin(L.yaw), Math.cos(L.yaw)); };
const pinchD = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
canvas.addEventListener('pointerdown', e => {
  ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now() });
  canvas.setPointerCapture?.(e.pointerId);
  if (ptrs.size === 2) pinch = pinchD();
  audio.init();
});
canvas.addEventListener('pointermove', e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  const L = look[camMode], k = e.pointerType === 'mouse' ? .007 : 1.3 * Math.PI / Math.max(innerWidth, 1);
  if (ptrs.size === 1) {
    L.yaw -= (e.clientX - p.x) * k * (CAMS[camMode].fp ? 1 : -1);
    L.pitch += (e.clientY - p.y) * k * (CAMS[camMode].fp ? -.8 : .8);
  }
  p.x = e.clientX; p.y = e.clientY;
  if (ptrs.size === 2) { const d = pinchD(); if (pinch > 0 && d > 0) L.zoom *= pinch / d; pinch = d; }
  clampLook(L);
});
const ptrUp = e => {
  const p = ptrs.get(e.pointerId); if (!p) return;
  ptrs.delete(e.pointerId); pinch = 0;
  // ketuk 2x tanpa geser: kamera kembali ke bawaan
  const now = performance.now();
  if (e.type === 'pointerup' && now - p.t < 250 && Math.hypot(p.x - p.x0, p.y - p.y0) < 12) {
    if (now - lastTap < 320) { Object.assign(look[camMode], { yaw: 0, pitch: 0, zoom: 1 }); toast('Kamera kembali ke posisi awal', 1500); lastTap = 0; }
    else lastTap = now;
  }
};
canvas.addEventListener('pointerup', ptrUp);
canvas.addEventListener('pointercancel', ptrUp);
canvas.addEventListener('wheel', e => { const L = look[camMode]; L.zoom *= 1 + Math.sign(e.deltaY) * .08; clampLook(L); e.preventDefault(); }, { passive: false });

/* ---------- suara ---------- */
const audio = new RideAudio(), music = new LobbyMusic(audio);
function toggleSound() { const on = audio.toggle(); music.sync(); try { localStorage.setItem('madiun_suara', on ? '1' : '0'); } catch (_) {} say('bSound', 'Suara: ' + (on ? 'nyala' : 'mati')); $('bSound').classList.toggle('on', on); }

/* ---------- muat ---------- */
let people = null, cars = null;
let map, world, bike, ride, rider, riders = [];
let bikeAssets, liteBike, pristine, riderAssets, liteRider, buddies = [];
const trail = new Trail(), group = new Group();
function shift(d) { if (!bike) return; bike.setGear(bike.gearTarget + d); }
// semua orang (pemain dan teman) turun lalu menuntun, atau semua naik lagi
function toggleAllWalk() {
  if (!ride) return;
  const on = group.walk = !group.walk;
  if (!on) ride.walk = ride.off = false;
  else if (ride.walk) ride.auto = false;
  else if (!ride.off) ride.toggleWalk();
}
/* ---------- kendaraan ---------- */
const CARS = [['ramai', 1], ['sepi', .4], ['mati', 0]];
let carMode = 0; try { carMode = Math.max(0, Math.min(2, +localStorage.getItem('madiun_kendaraan') || 0)); } catch (_) {}
function setCars(k) {
  carMode = k; cars?.setLevel(race?.on ? 0 : CARS[k][1]);            // jalan ditutup selama balapan
  try { localStorage.setItem('madiun_kendaraan', k); } catch (_) {}
  say('bCar', 'Kendaraan: ' + (room?.guest ? 'ikut ruang' : CARS[k][0]));
}
$('bCar').onclick = () => { if (race.on) toast('Jalan ditutup selama balapan.', 3000); else if (room?.guest) toast('Kendaraan di ruang ini diatur oleh tuan ruang.', 3000); else setCars((carMode + 1) % 3); $('bCar').blur(); };
/* ---------- hemat daya ---------- */
function setEco(on) { pace.eco = on; try { localStorage.setItem('madiun_hemat', on ? 1 : 0); } catch (_) {} say('bEco', 'Hemat daya: ' + (on ? 'nyala' : 'mati')); $('bEco').classList.toggle('on', on); }
// HP: tiga tingkat grafis menggantikan hemat daya
function setTingkat(k) {
  tingkat = k; TK = TINGKAT[k]; pace.eco = TK.fps === 30; Q.dprMax = perf.top = TK.dpr; Q.dprMin = TK.min; scene.fog.near = TK.fog[0]; scene.fog.far = TK.fog[1];
  Object.assign(perf, { acc: 0, n: 0, good: 0, warm: 2, tried: null, hold: 0, rose: false });
  dpr = Math.min(devicePixelRatio || 1, TK.dpr); renderer.setPixelRatio(dpr); resize(); $('grafis').value = k; if (people) people.base = TK.orang;
}
if (MOBILE) {
  $('bEco').style.display = 'none'; $('rGrafis').hidden = false; for (const k in TINGKAT) $('grafis').add(new Option(TINGKAT[k].nama, k));
  $('grafis').onchange = () => { const k = $('grafis').value; simpan(k); setTingkat(k); toast({ ringan: 'Ringan: paling dingin dan paling irit baterai.', sedang: 'Sedang: lebih tajam, tetap irit.', tinggi: 'Tinggi: paling halus dan tajam, tetapi HP lebih cepat panas.' }[k], 3500); $('grafis').blur(); };
  $('rGrafis').onclick = bukaPilihan;
}
$('bEco').onclick = () => { setEco(!pace.eco); toast(pace.eco ? 'Hemat daya nyala: 30 gambar per detik. Ketajaman tetap, perangkat lebih dingin.' : 'Hemat daya mati: gerakan paling halus.', 3500); $('bEco').blur(); };
{ let on = false; try { on = localStorage.getItem('madiun_hemat') === '1'; } catch (_) {} setEco(on); }
// sebelum kamera: gerakkan kendaraan, lalu cek tabrakan dengan sepeda di perangkat ini
function stepCars(dt) {
  if (room.state !== 'sambung' && !!cars.net !== room.guest) { cars.guest(room.guest); setCars(carMode); }
  const mine = [ride, ...buddies.map(b => b.ride)], far = room.bikes.map(b => b.ride);
  cars.step(dt, world.signals.userData.time(), [...mine, ...far], people.list, [ride, ...room.bikes.filter(b => !b.bot).map(b => b.ride)], camera.position, camera.getWorldDirection(tmp));
  for (const r of mine) cars.bump(r, r === ride ? 2.6 : 3.4);
  let near = null, nd = 40;
  for (const o of cars.shown) {
    const d = Math.hypot(o.x - ride.x, o.z - ride.z), k = NAMES[o.k]; if (o.horn) { o.horn = false; const v = 1 / (1 + d * .1); if (k === 'becak') audio.bell(1750, v * .8); else audio.horn(o.big, v); }
    if (d < nd && k !== 'becak') { nd = d; near = o; }
  }
  if (near) { const s = ((near.x - ride.x) * Math.sin(ride.h) + (near.z - ride.z) * Math.cos(ride.h)) / Math.max(3, nd); audio.engine((1 - nd / 40) ** 2 * (.45 + Math.min(.55, near.v / 14)), (near.big ? 42 : 66) + near.v * (near.big ? 4.5 : 8), s); } else audio.engine(0, 50);
}
$('bAllWalk').onclick = () => { toggleAllWalk(); $('bAllWalk').blur(); };
function toggleWalk() { if (ride) ride.toggleWalk(); }
function hop() { if (ride) ride.hop(); }
/* ---------- bel ---------- */
const style = new Style(), rings = [];      // rings: balasan teman yang menunggu giliran
const bubbles = new Map();                  // orang -> { sprite, t }
function bubble(who, text, color) {
  let b = bubbles.get(who); if (b) { scene.remove(b.s); b.s.material.map.dispose(); b.s.material.dispose(); }
  const s = nameLabel(text, color); scene.add(s); bubbles.set(who, b = { s, t: 1.5 });
}
function ringBell() {
  if (!ride || ride.falling || ringBell.t > uTime.value) return;
  ringBell.t = uTime.value + .9;
  audio.bell(); bubble(ride, 'ting!', '#ffcf70'); room?.net.bell();
  if (!audio.on && !ringBell.told) { ringBell.told = true; toast('Suara masih mati. Nyalakan Suara' + (HP ? ' di menu' : ' (M)') + ' supaya belnya terdengar.', 3500); }
  if (people) people.bell(ride);
  rings.length = 0;
  const near = buddies.filter(b => !b.ride.falling && Math.hypot(b.ride.x - ride.x, b.ride.z - ride.z) < 25).sort(() => Math.random() - .5);
  near.slice(0, 1 + Math.floor(Math.random() * 3)).forEach((b, i) => rings.push({ b, t: .9 + i * .55 + Math.random() * .3 }));
}
function stepBell(dt) {
  for (let i = rings.length - 1; i >= 0; i--) if ((rings[i].t -= dt) <= 0) {
    const { b } = rings.splice(i, 1)[0]; if (!buddies.includes(b)) continue;
    audio.bell(2050 + b.zeal * 700, .75 / (1 + Math.hypot(b.ride.x - ride.x, b.ride.z - ride.z) * .12));
    bubble(b.ride, 'ting!', '#bfe6ff');
  }
  for (const [r, b] of bubbles) {
    b.t -= dt; b.s.position.set(r.x, 2.32 + r.y + (1.5 - b.t) * .06, r.z); b.s.material.opacity = Math.min(1, b.t * 3); b.s.visible = !(r === ride && CAMS[camMode].fp);
    if (b.t <= 0) { scene.remove(b.s); b.s.material.map.dispose(); b.s.material.dispose(); bubbles.delete(r); }
  }
}
// nama pemain di atas kepala, warna emas supaya beda dari teman
let meLabel = null;
function setMyName() {
  if (meLabel) { scene.remove(meLabel); meLabel.material.map.dispose(); meLabel.material.dispose(); }
  meLabel = nameLabel(room.me().n, '#ffcf70'); scene.add(meLabel);
}
function respawn() {
  if (!ride) return;
  if (race.on) { race.back(); return; }                               // saat lomba: kembali ke lintasan
  const sp = map.spawn, lane = sp.lane ?? 2.2; // lajur kiri
  Object.assign(ride, { x: sp.x - Math.sin(sp.h) * lane, z: sp.z - Math.cos(sp.h) * lane, h: sp.h, v: 0, steer: 0, leanA: 0, walk: false, off: false }); ride.land();
  trail.reset(ride.x, ride.z, ride.h);
  cars?.sweep(ride.x, ride.z, 12); placeBuddies();
}

// bagian kecil (baut, rantai) tidak ikut pass bayangan: lebih kecil dari satu titik peta bayangan. HP: juga kabel dan reflektor
const CAST_MIN = MOBILE ? .12 : .03;
function slimShadows(b) {
  b.root.traverse(o => { if (o.isMesh && !o.userData.gabung) { const g = o.geometry; if (!g.boundingSphere) g.computeBoundingSphere(); if (g.boundingSphere.radius < CAST_MIN || o.isInstancedMesh) o.castShadow = false; } });
  b.merge(CAST_MIN); lightShadows(b.root);
}

/* ---------- rombongan ---------- */
function groupNames() {
  const me = riders[$('rider').value]?.name;
  if (room?.guest) return [];                                       // di ruang orang lain, teman otomatisnya milik tuan ruang
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem('madiun_group')); } catch (_) {}
  return riders.map(r => r.name).filter(n => n !== me && (!Array.isArray(saved) || saved.includes(n)) && !(room?.inside && room.human.has(n))).slice(0, MAX_BUDDIES);
}
function placeBuddies() {
  group.reset();
  for (const b of buddies) {
    const [back, lat] = b.slot, T = trail.at(ride.x, ride.z, ride.h, back);
    b.place(T[0] - T[3] * lat, T[1] + T[2] * lat, Math.atan2(-T[3], T[2]));
  }
}
let groupLate = false;
function buildGroup() {
  if (race.on) { groupLate = true; return; }                         // susunan teman diperbarui setelah lomba
  for (const b of buddies) b.dispose(scene);
  buddies = groupNames().map(n => new Buddy(riders.find(r => r.name === n), cloneBikeAssets(pristine, liteBike.manifest, MOBILE ? 'hp' : true), liteRider, scene));
  for (const b of buddies) slimShadows(b.bike);
  group.set(buddies);
  if (ride) placeBuddies();
  say('bGroup', room?.guest ? 'Rombongan: ikut ruang' : buddies.length ? `Rombongan: ${buddies.length}${HP ? '' : ' teman'}` : 'Rombongan: sendiri');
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
      buildGroup(); room?.hello();
    };
    c.dataset.n = r.name; l.append(c, ' ' + r.name); box.append(l);
  }
}
$('bGroup').onclick = () => { if (room?.guest) { toast('Teman otomatis di ruang ini diatur oleh tuan ruang.', 3000); return; } $('roomBox').classList.remove('open'); if ($('groupBox').classList.toggle('open')) $('groupBox').scrollIntoView({ block: 'nearest' }); $('bGroup').blur(); };

/* ---------- main bareng ---------- */
let room = null, race = null, lobby = null;
function put(x, z, h) { Object.assign(ride, { x, z, h, v: 0, steer: 0, leanA: 0, walk: false, off: false }); ride.land(); ride.inv = 1.5; ride.tapN = 0; trail.reset(x, z, h); camInit = false; }
function setupRace() {
  race = new Race({
    scene, map, world, hp: HP, toast, put, audio, room: () => room, ride: () => ride, buddies: () => buddies,
    closed: on => { people.hold = on; if (on) for (const p of people.list) if (p.cross) p.on = p.cross = false; setCars(carMode); if (!on) { group.reset(); if (groupLate) { groupLate = false; buildGroup(); room.hello(); } } },
  });
}
function goTo(x, z, h, n = 1) {                                    // pindah ke belakang orang lain, bergeser ke kanan bila genap
  const c = Math.cos(h), s = -Math.sin(h); let px = x, pz = z;
  for (const [back, lat] of [[1.5 + 2.2 * n, n % 2 ? .1 : 1.2], [2.5, 0], [-3, 0], [1.2, 0]]) { px = x - c * back - s * lat; pz = z - s * back + c * lat; if (world.route.free(px, pz)) break; }
  Object.assign(ride, { x: px, z: pz, h, v: 0, steer: 0, leanA: 0, walk: false, off: false }); ride.land(); ride.inv = 2; trail.reset(px, pz, h); cars.sweep(px, pz, 12); placeBuddies(); camInit = false;
}
function setupRoom() {
  room = new Room({
    scene, riders, hp: HP, toast, goTo, buddies: () => buddies, riderIndex: () => +$('rider').value || 0, riderName: () => riders[$('rider').value]?.name || 'Pemain',
    bots: () => buddies.map(b => ({ n: b.name, r: riders.findIndex(r => r.name === b.name) })),
    race, make: (id, person, bot) => { const r = new Remote(id, person, cloneBikeAssets(pristine, liteBike.manifest, MOBILE ? 'hp' : true), liteRider, scene); slimShadows(r.bike); if (!bot) { scene.remove(r.label); r.label.material.map.dispose(); r.label.material.dispose(); r.label = nameLabel(person.name, '#8fe3ff'); r.label.visible = false; scene.add(r.label); } return r; },
    regroup: () => { buildGroup(); setMyName(); }, named: setMyName, clock: v => world.signals.userData.sync(v), cars,
    ring: r => { const d = Math.hypot(r.ride.x - ride.x, r.ride.z - ride.z); if (d < 60) audio.bell(2300, .9 / (1 + d * .12)); bubble(r.ride, 'ting!', '#8fe3ff'); },
  });
  $('bRoom').onclick = () => { $('groupBox').classList.remove('open'); if ($('roomBox').classList.toggle('open')) $('roomBox').scrollIntoView({ block: 'nearest' }); $('bRoom').blur(); };
  const code = cleanCode(new URLSearchParams(location.search).get('ruang')); if (code.length === 5) room.want = code;
  room.draw();
}

/* ---------- lobi ---------- */
function setupLobby() {
  let told = false;
  lobby = new Lobby({
    scene, camera, toast, audio, style, race, people, cars, step, goTo, room: () => room, ride: () => ride, buddies: () => buddies, riders: () => riders, rider: () => riders[$('rider').value] || { name: 'Saya' }, sound: toggleSound, music,
    pick: i => { $('rider').value = i; $('rider').onchange(); },
    go: s => { if (!s) { respawn(); camInit = false; return; } put(...s); cars.sweep(ride.x, ride.z, 12); placeBuddies(); },
    begin: () => { camInit = false; last = performance.now(); if (HP && !told) toast('Tahan Kayuh untuk jalan, ketuk cepat berulang untuk kayuh berdiri dan ngebut. Geser layar untuk memutar kamera.', 5500); told = true; },
    draw: () => { renderer.shadowMap.needsUpdate = true; if (post) { post.speed = 0; for (let i = 0; i < 2; i++) post.render(uTime.value); } else renderer.render(scene, camera); },
    // gambar latar lobi hanya sekali, jadi boleh setajam layarnya
    sharp: on => { renderer.setPixelRatio(on ? Math.min(devicePixelRatio || 1, 2) : dpr); fit(on ? Math.min(devicePixelRatio || 1, 2) : dpr); },
  });
  $('bLobby').onclick = () => { $('bLobby').blur(); if (race.on) toast('Hentikan balapannya dulu, lalu kembali ke lobi.', 3000); else { race.close(); keys.clear(); lobby.open(); } };
  if (new URLSearchParams(location.search).get('lobi') !== '0') lobby.open(room.want ? 'bareng' : null);
}

async function start() {
  const prog = (t, f) => { $('loadTxt').textContent = t; $('loadFill').style.width = Math.round(f * 100) + '%'; };
  prog('Memuat peta Madiun…', .05);
  // semua berkas diminta sekaligus, jadi terunduh selagi kota dibangun
  let giliran = ''; const maju = (k, t, a, b) => f => { if (giliran === k) prog(t + ' ' + Math.round(f * 100) + '%', a + f * b); }, minta = p => { p.catch(() => {}); return p; };      // galatnya muncul saat ditunggu di bawah
  const mLite = minta(loadBikeAssets(MOBILE ? BIKE_MINI : BIKE_LITE, BIKE_MANIFEST, maju('teman', 'Memuat sepeda…', .3, MOBILE ? .4 : .3))), mBike = minta(loadBikeAssets(MOBILE ? BIKE_HP : BIKE_GLB, BIKE_MANIFEST, maju('sepeda', 'Memuat sepeda detail…', MOBILE ? .7 : .6, MOBILE ? .25 : .33)));
  const mRiderLite = minta(loadRiderAssets(MOBILE ? RIDER_HP : RIDER_LITE, RIDER_MANIFEST)), mRider = MOBILE ? mRiderLite : minta(loadRiderAssets(RIDER_GLB, RIDER_MANIFEST));
  const mPeople = minta(Promise.all([People.load(PEOPLE_GLB), fetch(PEOPLE_MANIFEST).then(r => r.json())])), mNames = fetch(RIDERS_URL).then(r => r.ok ? r.json() : []).catch(() => []);
  const [core, more] = await Promise.all([fetch(MAP_URL).then(r => r.json()), fetch(MAP_ADD).then(r => r.ok ? r.json() : null).catch(() => null)]);
  map = joinMap(core, more);
  riders = await mNames;
  prog('Membangun kota…', .15);
  await new Promise(r => setTimeout(r, 20));
  world = buildWorld(map, scene, renderer, { chunk: Q.chunk, lite: MOBILE });
  cacheShadows(renderer, scene, sun, world.group);
  prog('Memuat sepeda…', .3);
  // teman selalu pakai model ringan; pemain juga di HP
  giliran = 'teman'; liteBike = await mLite; giliran = 'sepeda';
  pristine = liteBike.gltf.scene.clone(true);
  const assets = bikeAssets = MOBILE ? { ...await mBike, simple: 'hp' } : await mBike; giliran = '';
  const sel = $('rider');
  riders.forEach((r, i) => sel.append(new Option(r.name, i)));
  const saved = +(localStorage.getItem('madiun_rider') || 0);
  sel.value = riders[saved] ? saved : 0;
  bike = new Bike(assets, riders[sel.value]?.cfg || {});
  scene.add(bike.root);
  prog('Memuat pengendara…', .96);
  liteRider = await mRiderLite;
  const rAssets = riderAssets = await mRider;
  rider = new Rider(rAssets, riders[sel.value]?.rider);
  rider.attach(bike);
  const [pg, pm] = await mPeople; people = new People({ ...pg, dims: pm.dims }, map, world, MOBILE ? { count: 14, far: 60, lite: true } : { count: 34, far: 95 });
  scene.add(people.group); if (MOBILE) people.base = TK.orang;
  cars = new Traffic(map, world, MOBILE ? { max: 13, far: 125, lite: true } : { max: 28, far: 185 }); trail.cars = cars; scene.add(cars.group);
  slimShadows(bike); lightShadows(people.group); lightShadows(cars.group);
  sel.onchange = () => {
    const r = riders[sel.value];
    bike.applyCfg(r.cfg); bike.setGear(r.cfg.gear ?? 6);
    rider.applyCfg(r.rider); rider.attach(bike);
    try { localStorage.setItem('madiun_rider', sel.value); } catch (_) {}
    buildGroup(); setMyName(); room.hello();
    sel.blur();
  };
  ride = new Ride(map.spawn, bike); setupRace(); setupRoom(); setCars(carMode);
  prog('Memanggil teman…', .98);
  buildGroup(); setMyName();
  respawn();
  $('area').textContent = map.area.label;
  $('attr').textContent = map.attribution;
  drawMinimapBase();
  if (map.meet) {
    const lb = labelSprite('Titik kumpul · ' + map.meet.label);
    lb.position.set(map.meet.x, 30, map.meet.z); scene.add(lb);
    $('bMeet').style.display = '';
  }
  setupLobby();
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
let baseAdd = null;                                                  // lembar kecil untuk jalur di luar lingkaran
function drawMinimapBase() {
  const R = map.area.r + 40, S = Math.ceil(R * 2 * MS); paintMap(base, 0, 0, S, S);
  if (!map.area.ext) return;
  const p = map.area.ext.p, xs = p.filter((_, i) => i % 2 === 0), zs = p.filter((_, i) => i % 2), m = 90, x0 = Math.floor((Math.min(...xs) - m + R) * MS), z0 = Math.floor((Math.min(...zs) - m + R) * MS);
  baseAdd = { cv: document.createElement('canvas'), x: x0, z: z0 }; paintMap(baseAdd.cv, x0, z0, Math.ceil((Math.max(...xs) + m + R) * MS) - x0, -z0);
}
// ox, oz: pojok lembar dalam piksel, dihitung dari pojok lembar dasar
function paintMap(cv, ox, oz, w, h) {
  cv.width = w; cv.height = h;
  const R = map.area.r + 40, g = cv.getContext('2d'), X = x => (x + R) * MS;
  g.fillStyle = '#2a2d2a'; g.fillRect(0, 0, w, h); g.translate(-ox, -oz);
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
  g.lineCap = 'butt'; g.lineWidth = 5; g.strokeStyle = '#ff9d2e';      // polisi tidur
  for (const b of world.bumps) { g.beginPath(); g.moveTo(X(b.x + b.uz * (b.hw + 1)), X(b.z - b.ux * (b.hw + 1))); g.lineTo(X(b.x - b.uz * (b.hw + 1)), X(b.z + b.ux * (b.hw + 1))); g.stroke(); }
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
  if (baseAdd && ride.z < -300) mctx.drawImage(baseAdd.cv, -(ride.x + R) * MS + baseAdd.x, -(ride.z + R) * MS + baseAdd.z);
  race.drawMap(mctx, ride.x, ride.z, MS, sc);
  mctx.fillStyle = '#f3efe6'; for (const o of cars.shown) { const w = (o.L > 3 ? 7 : 4) / sc; mctx.fillRect((o.x - ride.x) * MS - w / 2, (o.z - ride.z) * MS - w / 2, w, w); }
  mctx.fillStyle = '#7fd1ff'; mctx.strokeStyle = '#10161c'; mctx.lineWidth = 2 / sc;
  for (const b of buddies) { mctx.beginPath(); mctx.arc((b.ride.x - ride.x) * MS, (b.ride.z - ride.z) * MS, 5 / sc, 0, Math.PI * 2); mctx.fill(); mctx.stroke(); }
  for (const b of room.bikes) { mctx.fillStyle = b.bot ? '#7fd1ff' : '#ff8fc8'; mctx.beginPath(); mctx.arc((b.ride.x - ride.x) * MS, (b.ride.z - ride.z) * MS, (b.bot ? 5 : 7) / sc, 0, Math.PI * 2); mctx.fill(); mctx.stroke(); }
  mctx.restore();
  mctx.fillStyle = '#ffcf70'; mctx.strokeStyle = '#1a1a1a'; mctx.lineWidth = 2;
  mctx.beginPath(); mctx.moveTo(s, s - 9); mctx.lineTo(s + 6, s + 7); mctx.lineTo(s, s + 3); mctx.lineTo(s - 6, s + 7); mctx.closePath(); mctx.fill(); mctx.stroke();
  // penunjuk utara
  const a = ride.h - Math.PI, nx = s + Math.cos(a) * (s - 12), ny = s + Math.sin(a) * (s - 12);
  mctx.fillStyle = '#fff'; mctx.font = '600 12px system-ui'; mctx.textAlign = 'center'; mctx.textBaseline = 'middle'; mctx.fillText('U', nx, ny);
}

/* ---------- loop ---------- */
const camPos = new THREE.Vector3(), camWas = new THREE.Vector3(), camLook = new THREE.Vector3(), tmp = new THREE.Vector3();
let routeT = 0, helpT = 6, shake = 0;
let last = performance.now(), hud = 0, camInit = false;
// resolusi menyesuaikan: turun bila frame lambat, naik lagi bila longgar. Kalau turun tidak membuat lebih cepat
// (mis. HP dibatasi 30 fps oleh mode hemat daya), resolusi dikembalikan supaya gambar tidak buram percuma.
const perf = { acc: 0, n: 0, good: 0, warm: 2, tried: null, hold: 0, top: Q.dprMax };
function adapt(ms) {
  if (ms > 400) { perf.acc = perf.n = 0; return; }              // baru kembali dari tab lain
  perf.acc += ms; perf.n++;
  if (perf.acc < 1500) return;
  const avg = perf.acc / perf.n; perf.acc = perf.n = 0;
  if (perf.warm > 0) { perf.warm--; return; }
  const T = perf.tried, max = Math.min(devicePixelRatio || 1, perf.top); let nd = dpr; perf.tried = null;
  if (perf.hold > 0) perf.hold--;
  // HP belum kuat (resolusi sudah terendah, atau diturunkan pun tidak menolong) dan pemain belum memilih sendiri: pindah ke Ringan
  if (MOBILE && avg > 24 && tingkat !== 'ringan' && !pilihan() && (dpr <= Q.dprMin || (T && avg > T.avg * .93))) { setTingkat('ringan'); return; }
  if (T && avg > 21 && avg > T.avg * .93) { nd = T.dpr; perf.hold = 20; }
  else if (avg > 21 && !perf.hold) {
    perf.good = 0;
    if (dpr > Q.dprMin) { perf.tried = { dpr, avg }; if (perf.rose) { perf.top = Math.max(Q.dprMin, dpr - .125); perf.rose = false; } nd = Math.max(Q.dprMin, dpr - (avg > 30 ? .25 : .125)); }
  } else if (avg < 17.5 && dpr < max) { if (++perf.good >= 3) { nd = Math.min(max, dpr + .125); perf.good = 0; perf.rose = true; } }
  else perf.good = 0;
  if (post && avg > 26 && dpr <= Q.dprMin && post.level > 0) post.level = 0; // laptop lemah: matikan AO dan pantulan
  if (nd !== dpr) { dpr = nd; renderer.setPixelRatio(dpr); resize(); }
}
const skip = pacer();
/* Menu terbuka saat main sendiri: permainan berhenti dan gambar terakhir dibiarkan, jadi perangkat beristirahat.
   Tiap sentuhan atau tombol menjalankannya lagi sebentar supaya hasil pilihan di menu terlihat. Balapan dan main bareng jalan terus. */
let bangun = 0, diam = false;
for (const k of ['pointerdown', 'pointerup', 'keydown', 'change', 'resize']) addEventListener(k, () => { bangun = performance.now() + 1500; }, true);
function jeda(t) {
  const on = menuOn() && !race.on && !room.net.on && !keys.size && !ptrs.size && performance.now() > bangun;
  if (on && !diam) audio.update(0, 0, 0, false);                     // desir angin dan bunyi roda ikut berhenti
  return diam = on;
}
function loop(t) {
  requestAnimationFrame(loop);
  if (skip(t)) return;
  const ms = t - last, dt = Math.min(.05, ms / 1000); last = t;
  if (lobby.on) { lobby.tick(dt); return; }
  if (jeda(t)) return;
  if (!document.hidden && ms < 200) adapt(ms / pace.slow);          // sebelum menggambar: ganti resolusi menghapus kanvas
  step(dt);
  if (post) post.render(uTime.value); else renderer.render(scene, camera);
}
function step(dt) {
  uTime.value += dt;
  const inp = input();
  const out = ride.step(dt, inp, world.colliders, map.area.r);
  trail.push(ride.x, ride.z, ride.h, ride.v);
  stepGear(dt);
  if ((routeT -= dt) <= 0) { routeT = .12; trail.route = world.route(ride.x, ride.z, ride.h); trail.free = world.route.free; }
  if (race.on) race.bots(dt, world.colliders, map.area.r, camera.position); else group.step(dt, ride, trail, world.colliders, map.area.r, camera.position);
  room.step(dt, uTime.value, ride, world.signals.userData.time());
  race.step(dt);
  stepCars(dt);
  const all = [...buddies, ...room.bikes];                            // teman otomatis dan pemain lain
  bike.animate(dt, { wheelW: out.wheelW, frontW: out.frontW, crankW: out.crankW, steer: ride.steer * 1.4 });
  rider.update(dt, { v: ride.v, pedalling: ride.pedalling || inp.backpedal, walk: ride.walk || !!(ride.fall && ride.fall.t > .5), stand: ride.stand, dip: ride.dip, tilt: ride.wp, fall: ride.fall, rush: ride.rush, sway: ride.sway });
  ride.pose(rider.footDown);
  if (ride.landed && !ride.falling) audio.land(ride.landed); else if (ride.bumped > .15) { audio.land(ride.bumped * .7); shake = Math.max(shake, ride.bumped * .45); }
  style.step(dt, ride, all.map(b => b.ride)); stepBell(dt);
  for (const r of [ride, ...all.map(b => b.ride)]) if ((r.falls || 0) !== (r.heard || 0)) {
    r.heard = r.falls; const d = Math.hypot(r.x - ride.x, r.z - ride.z); audio.crash(r === ride ? 1 : .8 / (1 + d * .35)); if (r === ride) shake = 1;
  }
  audio.update(ride.v, out.wheelW, out.crankW * bike.ratio, out.crankW < -.05);

  // kamera
  const C = CAMS[camMode], L = look[camMode];
  const fx = Math.cos(ride.h), fz = -Math.sin(ride.h);
  if (rider.fp !== !!C.fp) rider.show(!!C.fp);
  if (C.fp) {
    const up = new THREE.Vector3(0, 1, 0).applyAxisAngle(new THREE.Vector3(fx, 0, fz), ride.leanA);
    rider.eyePoint(camPos).add(new THREE.Vector3(fx * .03, 0, fz * .03));
    const ah = ride.h + L.yaw, pe = Math.max(-1.1, Math.min(.9, -.09 + L.pitch));
    camLook.set(camPos.x + Math.cos(ah) * Math.cos(pe) * 8, camPos.y + Math.sin(pe) * 8, camPos.z - Math.sin(ah) * Math.cos(pe) * 8);
    camera.position.copy(camPos); camera.up.copy(up); camera.lookAt(camLook);
  } else {
    const a = ride.h + (C.yaw ?? Math.PI) + L.yaw;
    const el = Math.max(-.02, Math.min(1.35, Math.atan2(C.height - C.look, C.dist) + L.pitch));
    const R = Math.hypot(C.dist, C.height - C.look) * L.zoom, hd = R * Math.cos(el);
    tmp.set(ride.x + Math.cos(a) * hd, Math.max(.3, C.look + R * Math.sin(el)) + (ride.deck || 0), ride.z - Math.sin(a) * hd);
    if (!camInit) { camPos.copy(tmp); camWas.copy(tmp); camInit = true; }
    // mengikuti sasaran yang bergerak dengan rumus tepat: jarak kamera ke pengendara tidak bergantung pada jeda antar gambar.
    // (lerp biasa membuat pengendara tampak tersendat di HP yang jeda gambarnya tidak rata, padahal gedung mulus)
    const k = (C.snap || 4) * (ptrs.size ? 2.5 : 1) * dt, e = Math.exp(-k), w = k > 1e-6 ? (1 - e) / k : 1;
    camPos.sub(camWas).multiplyScalar(e).add(tmp).addScaledVector(camWas.sub(tmp), w); camWas.copy(tmp);
    const ahead = C.yaw ? .1 : .6;
    camLook.set(ride.x + fx * ahead, C.look + ride.y * .35 + (ride.deck || 0), ride.z + fz * ahead);
    camera.position.copy(camPos); camera.up.set(0, 1, 0); camera.lookAt(camLook);
  }
  // rasa kecepatan: sudut pandang melebar dan kamera sedikit bergetar
  const fast = Math.max(0, Math.min(1, (ride.v - 3) / 8)), fovT = C.fov + (C.yaw ? 3 : 11) * fast * fast * (3 - 2 * fast) + (C.yaw ? 0 : 4 * ride.rush);
  if (Math.abs(camera.fov - fovT) > .01) { camera.fov += (fovT - camera.fov) * Math.min(1, dt * 3); camera.updateProjectionMatrix(); }
  if (!C.yaw) { const u = uTime.value, k = .0016 * Math.min(1, ride.v / 6); camera.rotateX((Math.sin(u * 7.3) + Math.sin(u * 12.7)) * k); camera.rotateZ(-ride.leanA * .10 + Math.sin(u * 5.1) * k * .6); }
  if (shake > .01) { const u = uTime.value; camera.rotateX(Math.sin(u * 61) * .012 * shake); camera.rotateZ(Math.sin(u * 47) * .014 * shake); shake *= Math.exp(-dt * 6); }   // guncangan saat jatuh
  if (post) post.speed = fast;
  const f = lobby?.cam || window.__freeCam; if (f) { camera.position.set(...f.pos); camera.up.set(0, 1, 0); camera.lookAt(...f.look); if (f.fov) { camera.fov = f.fov; camera.updateProjectionMatrix(); } }
  for (const b of all) { const d = camera.position.distanceTo(b.label.position); b.near = d < 14; b.label.visible = d > 3 && d < (b.id && !b.bot ? 250 : 60);
    b.bike.root.visible = Math.hypot(camera.position.x - b.ride.x, camera.position.z - b.ride.z) > 1.7; } // teman yang menempel di kamera tidak menutupi layar
  meLabel.visible = !C.fp; meLabel.position.set(ride.x, 2.05 * rider.s + ride.y + (ride.gy || 0) - (ride.fall ? ride.fall.f * 1.1 : 0), ride.z);
  camera.updateMatrixWorld();
  world.signals.userData.step(dt, ride.x, ride.z);
  { const bikes = [ride, ...buddies.map(b => b.ride)]; for (const b of buddies) people.brake(b.ride, dt); people.step(dt, ride.x, ride.z, camera.position, camera.getWorldDirection(tmp), bikes, cars.shown); }
  cars.draw(camera.position, uTime.value, ride);
  sky.position.copy(camera.position);
  world.update(ride.x, ride.z, camera.position, MOBILE ? TK : null);
  // bayangan digeser ke depan (yang terlihat) dan dikunci ke petak supaya tepinya tidak berkedip
  const sx = Math.round((ride.x + fx * Q.shadowR * .55) / 2) * 2, sz = Math.round((ride.z + fz * Q.shadowR * .55) / 2) * 2;
  sun.position.set(sx + sunDir.x * 120, sunDir.y * 120, sz + sunDir.z * 120);
  sun.target.position.set(sx, 0, sz);

  if (helpT > 0 && ride.v > 1 && (helpT -= dt) <= 0) $('help').classList.add('hide'); // bantuan hilang sendiri; daftar lengkapnya di menu (H)
  hud += dt;
  if (hud > .12) {
    hud = 0;
    $('spd').textContent = Math.abs(ride.v * 3.6).toFixed(0);
    $('cad').textContent = Math.max(0, Math.round(out.crankW * 60 / (Math.PI * 2))) + ' rpm';
    $('gear').textContent = `Gigi ${bike.gearTarget + 1}/${bike.rig.cassette.length} · ${bike.ringN}×${bike.cog}T`;
    const r = world.roadIndex.nameAt(ride.x, ride.z);
    $('street').textContent = r ? r.n : '';
    const dm = map.meet ? Math.hypot(ride.x - map.meet.x, ride.z - map.meet.z) : 1e9;
    $('area').textContent = dm < 70 ? 'Titik kumpul · ' + map.meet.label : map.meet ? `${map.area.label} · ${Math.round(dm)} m ke titik kumpul` : map.area.label;
    const st = style.text; $('combo').className = st ? 'show ' + st[2] : '';
    if (st) { $('comboA').textContent = st[0]; $('comboB').textContent = st[1]; }
    $('style').textContent = HP ? style.summary.split(' · ')[0] : style.summary;
    $('bAllWalk').textContent = group.walk ? 'Semua naik' : 'Semua turun'; $('bAllWalk').classList.toggle('on', group.walk);
    $('bWalk').textContent = ride.walk ? 'Naik sepeda' : 'Turun sepeda'; document.body.classList.toggle('walk', !!ride.walk);
    drawMinimap();
  }
}

function fit(k) { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); if (post) post.setSize(w * k, h * k); camera.aspect = w / h; camera.updateProjectionMatrix(); }
function resize() { if (lobby?.on) lobby.dirty = true; else fit(dpr); }
addEventListener('resize', resize); resize(); if (MOBILE) setTingkat(tingkat);
window.__game = { music, get lobby() { return lobby; }, get cars() { return cars; }, get room() { return room; }, get race() { return race; }, goTo, adapt, perf, get people() { return people; }, style, audio, ringBell, bubbles, post, trail, group, get world() { return world; }, MOBILE, get dpr() { return dpr; }, get buddies() { return buddies; }, get meLabel() { return meLabel; }, get rider() { return rider; }, get map() { return map; }, get ride() { return ride; }, get bike() { return bike; }, step, keys, touch, camera, renderer, scene };
window.__siap = true;      // dibaca index.html: kalau tidak pernah terpasang, browsernya tidak bisa menjalankan game
